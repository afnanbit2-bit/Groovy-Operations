/* ─────────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-hrm-cap.js: the 50% deduction cap override (Dec 2026), the rules patch hrm-portal/rules/cap-override.edits.json, in the REAL Firestore emulator.

   What it judges: payslips/{id}.deductionDetail.capOverride (what js/payroll-core.js and hrm-portal/src/logic/payrollCore.ts record when an owner skips the cap).
     - set, change or remove it: owners only (isOwner(): afnan, ammar). Mustafa (a manager) and Arfat cannot; a write that leaves it as it was is judged as before.
     - when present it is a map of only `on` (bool, default true) and `reason` (string, 300 characters at most); `on` true (or absent) needs a reason with a visible character.
     - EVERYTHING ELSE about payslips is unchanged: Mustafa still creates and updates ordinary slips, Arfat still cannot, a paid slip is still frozen, paidExternally stays owners-only.
   The slip with the override is built by the app's OWN engine (js/payroll-core.js pcoreComputeSlip with input.capOverride), not typed by hand.

   Not a *.test.js on purpose (needs firebase-tools, the emulator and Java; CI installs nothing). Run by hand:
     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null && npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-groovy-ops "node tests/rules-emulator-hrm-cap.js"
   (or `npm run emulators` in one terminal and run the node line with FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 in another).
   Ruleset under test: RULES_FILE=<path> if given; else the LIVE text (git show origin/rules-live-log:live/LATEST.rules, treated as unverified) with the patch applied; if neither
   is available the repo's firestore.rules is used and the patch is NOT applied (the run says so and the "after the patch" tests are skipped).
   Options: PATCH=0 judges the live text WITHOUT the patch (the "before" picture: the cases that the patch changes are reported as expected-to-differ);
   T_ONLY=<regex>; D_FAILFAST=1. Project id demo-* keeps the emulator offline.
   ───────────────────────────────────────────────────────────────────────────── */
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const cp=require('child_process');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,deleteDoc}=dep('firebase/firestore');
const {loadApp}=require('./harness');

const P=(u)=>({uid:'u-'+u,email:u+'@groovy.op',u});
const AFNAN=P('afnan'),AMMAR=P('ammar'),MUSTAFA=P('mustafa'),ARFAT=P('arfat'),WORKER=P('emp-a'),OTHER=P('daniyal');
let pass=0,fail=0;
const T_ONLY=process.env.T_ONLY?new RegExp(process.env.T_ONLY,'i'):null;
async function t(name,fn){
  if(T_ONLY&&!T_ONLY.test(name))return;
  try{await fn();pass++;console.log('  ok   '+name);}
  catch(e){fail++;console.log('  FAIL '+name+'\n       '+String(e&&e.message||e).split('\n')[0]);if(process.env.D_FAILFAST){console.log('FAILFAST: stopped at the first failure');process.exit(1);}}
}
const hostOpt=()=>({host:process.env.FIRESTORE_EMULATOR_HOST?process.env.FIRESTORE_EMULATOR_HOST.split(':')[0]:'127.0.0.1',port:process.env.FIRESTORE_EMULATOR_HOST?Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]):8080});

// The ruleset: a file, else the live text + the patch.
function rulesText(){
  if(process.env.RULES_FILE)return {text:fs.readFileSync(process.env.RULES_FILE,'utf8'),patched:true,src:process.env.RULES_FILE};
  let live=null;
  try{live=cp.execFileSync('git',['show','origin/rules-live-log:live/LATEST.rules'],{cwd:REPO,encoding:'utf8',maxBuffer:1<<26});}catch(e){}
  if(!live)return {text:fs.readFileSync(path.join(REPO,'firestore.rules'),'utf8'),patched:false,src:'firestore.rules (the live text is not fetched; the patch is not applied)'};
  const edits=JSON.parse(fs.readFileSync(path.join(REPO,'hrm-portal/rules/cap-override.edits.json'),'utf8'));
  if(process.env.PATCH==='0')return {text:live,patched:false,src:'LIVE text without the patch'};
  let out=live;
  for(const e of edits){if(out.split(e.old_text).length!==2)throw new Error('patch anchor is not exactly once in the live text: '+e.label);out=out.replace(e.old_text,()=>e.new_text);}
  return {text:out,patched:true,src:'LIVE text + hrm-portal/rules/cap-override.edits.json'};
}

(async()=>{
  const R=rulesText();
  console.log('ruleset: '+R.src+' ('+R.text.length+' bytes)');
  const env=await initializeTestEnvironment({projectId:process.env.EMU_PROJECT||'demo-groovy-ops',firestore:Object.assign({rules:R.text},hostOpt())});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const seed=(p,data)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),data);});
  const read=async p=>{let out=null;await env.withSecurityRulesDisabled(async c=>{const s=await getDoc(doc(c.firestore(),...p.split('/')));out=s.exists()?s.data():null;});return out;};
  const reset=()=>env.clearFirestore();
  const put=(w,id,data)=>setDoc(doc(as(w),'payslips',id),data);

  // The slips come from the app's own engine (js/payroll-core.js), once without and once with an owner's override.
  const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
  const app=loadApp({files:['js/hrm.js'],session:OWNER,currentPage:'dashboard',globals:{hrmPolicies:{},allEmployees:[],allPayslips:[],allPayrollRuns:[],allLoans:[],allAdvances:[],_icon:()=>''}});
  ['js/payroll-core.js','js/payroll-policy.js'].forEach(f=>vm.runInContext(fs.readFileSync(path.join(REPO,f),'utf8'),app.ctx,{filename:f}));
  const F=app.ctx;
  const NOV=F._payPeriodOf('monthly','2026-11-01');
  const EMP={_id:'e1',id:'e1',name:'Employee A',designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,status:'active',k40UserId:'',payCycle:'monthly',
    advanceBalance:9000,loanBalance:20000,loanMonthlyDeduction:6000,purchasingDeduction:0,joinDate:'2025-01-01'};
  const engine=(input)=>JSON.parse(JSON.stringify(F.pcoreComputeSlip(EMP,null,{payrollStartDate:'2026-11-01',attendanceCountsFrom:'',workingDaysPerMonth:26},NOV,input||{},
    {today:'2026-12-17',deductionPolicy:F.ppolPolicy({}),capDeductions:true,purchasesDue:5000})));
  const base=engine({});
  const over=engine({capOverride:{on:true,reason:'Medical emergency, owner approved'}});
  if(base.deductionDetail.capOverride!==undefined||!over.deductionDetail.capOverride||over.deductionDetail.capOverride.reason!=='Medical emergency, owner approved')throw new Error('the engine did not produce what this suite expects');
  const SLIP=(id,o)=>Object.assign({id,employeeId:'e1',employeeName:'Employee A',status:'draft',cycle:'monthly',periodStart:'2026-11-01',periodEnd:'2026-11-30',
    grossSalary:26000,totalDeductions:13000,netPayable:13000,advanceDeduction:9000,loanDeduction:4000},o||{});
  const plain=(id)=>SLIP(id,{deductionDetail:base.deductionDetail});
  const withOv=(id,ov,extra)=>SLIP(id,Object.assign({deductionDetail:Object.assign({},base.deductionDetail,{capOverride:ov})},extra||{}));
  const engineOv=(id)=>SLIP(id,{deductionDetail:over.deductionDetail,advanceDeduction:over.advanceDeduction,loanDeduction:over.loanDeduction,purchasingDeduction:over.purchasingDeduction});
  const OWNERS=[AFNAN,AMMAR];
  const P_ONLY=R.patched?t:async(n)=>console.log('  skip '+n+' (the patch is not in this ruleset)');

  console.log('owners set the override');
  for(const w of OWNERS){
    await P_ONLY(w.u+' creates a slip carrying the ENGINE\'s own override ({reason}): accepted',async()=>{await reset();await assertSucceeds(put(w,'s1',engineOv('s1')));});
    await P_ONLY(w.u+' creates it with on:true and a reason: accepted',async()=>{await reset();await assertSucceeds(put(w,'s1',withOv('s1',{on:true,reason:'Owner approved'})));});
    await P_ONLY(w.u+' creates it with on:true and NO reason: refused',async()=>{await reset();await assertFails(put(w,'s1',withOv('s1',{on:true})));});
  }
  await P_ONLY('a reason of 1 character and one of exactly 300 are accepted, 301 is refused',async()=>{await reset();
    await assertSucceeds(put(AFNAN,'s1',withOv('s1',{on:true,reason:'x'})));await assertSucceeds(put(AFNAN,'s2',withOv('s2',{on:true,reason:'y'.repeat(300)})));await assertFails(put(AFNAN,'s3',withOv('s3',{on:true,reason:'z'.repeat(301)})));});
  await P_ONLY('an empty, spaces-only or newline-only reason is refused (with on:true and with on left out)',async()=>{await reset();
    for(const reason of ['','   ','\n','\t \r\n'])for(const on of [true,undefined]){const v=on===undefined?{reason}:{on,reason};await assertFails(put(AFNAN,'s1',withOv('s1',v)));}});
  await P_ONLY('a reason with text and a newline is accepted',async()=>{await reset();await assertSucceeds(put(AFNAN,'s1',withOv('s1',{on:true,reason:'line one\nline two'})));});
  await P_ONLY('a reason that is not a string (number, null, list) is refused',async()=>{await reset();for(const reason of [5,null,['a'],{a:1}])await assertFails(put(AFNAN,'s1',withOv('s1',{on:true,reason})));});
  await P_ONLY('an `on` that is not a boolean, or another key inside capOverride, is refused',async()=>{await reset();
    await assertFails(put(AFNAN,'s1',withOv('s1',{on:'yes',reason:'ok'})));await assertFails(put(AFNAN,'s1',withOv('s1',{on:1,reason:'ok'})));
    await assertFails(put(AFNAN,'s1',withOv('s1',{on:true,reason:'ok',approvedBy:'afnan'})));await assertFails(put(AFNAN,'s1',withOv('s1',{reason:'ok',by:'x'})));});
  await P_ONLY('capOverride that is not a map (string, true, list, empty map) is refused; on:false is accepted',async()=>{await reset();
    for(const v of ['yes',true,['a'],{}])await assertFails(put(AFNAN,'s1',withOv('s1',v)));await assertSucceeds(put(AFNAN,'s2',withOv('s2',{on:false})));});
  await P_ONLY('an owner sets, changes and removes it on an existing draft',async()=>{await reset();await seed('payslips/s1',plain('s1'));
    await assertSucceeds(put(AFNAN,'s1',withOv('s1',{on:true,reason:'first reason'})));
    await assertSucceeds(put(AMMAR,'s1',withOv('s1',{on:true,reason:'second reason'})));
    await assertFails(put(AMMAR,'s1',withOv('s1',{on:true,reason:' '})));
    await assertSucceeds(put(AFNAN,'s1',plain('s1')));});

  console.log('who else cannot');
  await P_ONLY('Mustafa cannot create a slip carrying an override (engine shape or any other)',async()=>{await reset();
    await assertFails(put(MUSTAFA,'s1',engineOv('s1')));await assertFails(put(MUSTAFA,'s2',withOv('s2',{on:true,reason:'Owner approved'})));await assertFails(put(MUSTAFA,'s3',withOv('s3',{on:false})));});
  await P_ONLY('Mustafa cannot ADD an override to an existing slip',async()=>{await reset();await seed('payslips/s1',plain('s1'));await assertFails(put(MUSTAFA,'s1',withOv('s1',{on:true,reason:'Owner approved'})));});
  await P_ONLY('Mustafa cannot CHANGE or REMOVE an override an owner set',async()=>{await reset();await seed('payslips/s1',withOv('s1',{on:true,reason:'Owner approved'}));
    await assertFails(put(MUSTAFA,'s1',withOv('s1',{on:true,reason:'Mustafa edited it'})));await assertFails(put(MUSTAFA,'s1',plain('s1')));await assertFails(put(MUSTAFA,'s1',withOv('s1',{on:false})));});
  await t('Mustafa CAN still update the slip around an override that stays exactly as the owner set it',async()=>{await reset();await seed('payslips/s1',withOv('s1',{reason:'Owner approved'}));
    await assertSucceeds(put(MUSTAFA,'s1',withOv('s1',{reason:'Owner approved'},{notes:'checked by Mustafa'})));});
  for(const w of [ARFAT,WORKER,OTHER,'anon'])
    await t((w.u||'a signed-out visitor')+' cannot write a slip with or without an override (unchanged: owners and Mustafa only)',async()=>{await reset();await seed('payslips/s9',plain('s9'));
      await assertFails(put(w,'s1',plain('s1')));await assertFails(put(w,'s1',engineOv('s1')));await assertFails(put(w,'s9',withOv('s9',{reason:'x'})));await assertFails(deleteDoc(doc(as(w),'payslips','s9')));});

  console.log('everything else about payslips is unchanged');
  await t('Mustafa creates an ordinary slip (with and without deductionDetail) and edits a draft',async()=>{await reset();
    await assertSucceeds(put(MUSTAFA,'s1',plain('s1')));await assertSucceeds(put(MUSTAFA,'s2',SLIP('s2')));
    await assertSucceeds(put(MUSTAFA,'s1',Object.assign(plain('s1'),{notes:'edited'})));});
  await t('Mustafa: a deductionDetail that is not a map, or an old slip with no deductionDetail at all, is judged as before (accepted)',async()=>{await reset();
    await assertSucceeds(put(MUSTAFA,'s1',SLIP('s1',{deductionDetail:'legacy'})));await assertSucceeds(put(MUSTAFA,'s2',SLIP('s2',{deductionDetail:null})));
    await seed('payslips/s3',SLIP('s3'));await assertSucceeds(put(MUSTAFA,'s3',SLIP('s3',{notes:'x'})));});
  await t('a PAID slip is still frozen for everyone (override or not)',async()=>{await reset();await seed('payslips/p1',withOv('p1',{reason:'Owner approved'},{status:'paid'}));
    for(const w of [AFNAN,MUSTAFA])await assertFails(put(w,'p1',withOv('p1',{reason:'Owner approved'},{status:'paid',notes:'late edit'})));
    await assertFails(deleteDoc(doc(as(AFNAN),'payslips','p1')));});
  await t('paidExternally stays owners-only to create; Mustafa still cannot',async()=>{await reset();
    const ext=(id)=>({id,payrollRunId:'monthly_2026-10',month:'2026-10',cycle:'monthly',periodStart:'2026-10-01',periodEnd:'2026-10-31',employeeId:'e1',employeeName:'Employee A',grossSalary:30000,
      advanceDeduction:0,loanDeduction:0,totalDeductions:2000,netPayable:28000,status:'paid',paidOn:'2026-11-03',paidExternally:true,recordedBy:'afnan'});
    await assertFails(put(MUSTAFA,'x1',Object.assign(ext('x1'),{recordedBy:'mustafa'})));await assertSucceeds(put(AFNAN,'x1',ext('x1')));});
  await t('delete of a draft: owners and Mustafa still can, Arfat still cannot',async()=>{await reset();for(const id of ['d1','d2','d3'])await seed('payslips/'+id,withOv(id,{reason:'Owner approved'}));
    await assertSucceeds(deleteDoc(doc(as(AFNAN),'payslips','d1')));await assertSucceeds(deleteDoc(doc(as(MUSTAFA),'payslips','d2')));await assertFails(deleteDoc(doc(as(ARFAT),'payslips','d3')));});
  await t('reads are unchanged: owner, Mustafa and Arfat read a slip; a worker reads only their own',async()=>{await reset();await seed('payslips/s1',withOv('s1',{reason:'Owner approved'}));
    await seed('employees/e1',{name:'Employee A',username:'emp-a',status:'active'});
    for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT])await assertSucceeds(getDoc(doc(as(w),'payslips','s1')));await assertFails(getDoc(doc(as(OTHER),'payslips','s1')));await assertFails(getDoc(doc(as('anon'),'payslips','s1')));});

  if(!R.patched&&process.env.PATCH==='0'){
    console.log('before the patch (this run is WITHOUT it): Mustafa could write an override');
    await t('BEFORE: Mustafa creates a slip with an override (this is what the patch closes)',async()=>{await reset();await assertSucceeds(put(MUSTAFA,'s1',engineOv('s1')));});
    await t('BEFORE: an owner writes an override with no reason (this is what the patch closes)',async()=>{await reset();await assertSucceeds(put(AFNAN,'s1',withOv('s1',{on:true})));});
  }

  await env.cleanup();
  console.log('\n'+pass+' passed, '+fail+' failed');
  process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
