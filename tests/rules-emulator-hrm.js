/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-hrm.js — the Phase A (Dec 2026) HRM rules, run in the
   REAL Firestore emulator:

     employees        DELETE narrowed to owners (create / update unchanged)
     payslips         the single write rule split into create / update /
                      delete, so an EXTERNALLY paid slip ("record an earlier
                      payment", paidExternally == true) is owners-only to
                      create, never updatable, owners-only to delete
     staff_directory  new, small, non-sensitive mirror of the employee record
     payslips (B)     Phase B (Dec 2026): a PAID ordinary slip is never updated
                      again (part 3d); draft -> approved -> paid is unchanged

   Not a *.test.js on purpose: it needs firebase-tools, the emulator and Java,
   and CI installs nothing (the zero-new-deps line), so tests/run.js must not
   pick it up. Run it by hand whenever those rules change:

     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null
     npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules \
       /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-hrm "node tests/rules-emulator-hrm.js"

   Environment:
     RULES_FILE=<path>      test a different ruleset (used for revert checks)
     PHIST_SRC=<path>       a scratch copy of js/payroll-history.js (revert checks of part 3c)
     OLD_RULES_FILE=<path>  the ruleset the differential compares against;
                            without it, `git show 47d5543:firestore.rules`
                            (main before Phase A). If neither is readable the
                            differential part is SKIPPED and says so.

   The demo- project id keeps the emulator offline: nothing here can reach
   groovy-gatepass. All names are invented ("Employee A", usernames emp-a):
   the repository is public and no real person appears here.

   Directory entries and the earlier-payment payslip are built by the small
   builders below, which follow the decisions document field for field. When
   js/staff-directory.js exists, part 3b ALSO builds an entry with the app's
   own sdEntryFor and requires the rules to accept it (skipped, and said, when
   the file is absent), so the rule and the client that has to satisfy it are
   tested together. Part 3c does the same for the earlier-payment slip: it is
   built by js/payroll-history.js's own payEarlierCheck (over the real
   js/hrm.js), so a field change there fails here, not only in production.

   This checks the rules FILE. What the Firebase Console has published is a
   separate question only the human can answer.
   ───────────────────────────────────────────────────────────────────────── */
const fs=require('fs');
const path=require('path');
const {execSync}=require('child_process');
const REPO=path.join(__dirname,'..');
// The emulator packages live outside the repo (see above); resolve them from
// EMU_DEPS, else from wherever the command is run.
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc,getDoc,deleteDoc,getDocs,collection,writeBatch,runTransaction}=dep('firebase/firestore');

const P=(uid,u)=>({uid:'u-'+uid,email:u+'@groovy.op',u,name:u.toUpperCase()});
const AFNAN=P('afnan','afnan'),AMMAR=P('ammar','ammar');                  // owners
const MUSTAFA=P('mustafa','mustafa'),ARFAT=P('arfat','arfat');            // managers (Mustafa also pays slips)
const UMAIR=P('umair','umair');                                           // the one non-owner who reads the directory
const UZAIB=P('uzaib','uzaib');                                           // a viewer-role person (cutting floor)
const RAEES=P('raees','raees');                                           // the store role
const WORKER=P('worker','emp-a');                                         // an ordinary worker account
const QA={uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op',u:'claude',name:'Claude'};
const OWNERS=[AFNAN,AMMAR],MANAGERS=[MUSTAFA,ARFAT];
const OTHERS=[UMAIR,UZAIB,RAEES,WORKER];                                  // signed in, neither owner nor manager

let pass=0,fail=0;
async function t(name,fn){
  try{await fn();pass++;console.log('  ok   '+name);}
  catch(e){fail++;console.log('  FAIL '+name+'\n       '+String(e&&e.message||e).split('\n')[0]);}
}
const hostOpt=()=>({host:process.env.FIRESTORE_EMULATOR_HOST?process.env.FIRESTORE_EMULATOR_HOST.split(':')[0]:'127.0.0.1',port:process.env.FIRESTORE_EMULATOR_HOST?Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]):8080});

/* ── builders ─────────────────────────────────────────────────────────── */
// An employee record, shaped like the app's (fields the directory mirrors + the sensitive ones it must not).
const EMP=(over)=>Object.assign({name:'Employee A',username:'emp-a',department:'Dept X',designation:'Role Y',paygrade:'G1',
  status:'active',basicSalary:30000,cnic:'00000-0000000-0',phone:'0300-0000000',bankAccount:'ACCT-0000',payCycle:'monthly'},over||{});
// A directory entry exactly as the decisions document builds it (sdEntryFor): all strings via String(x==null?'':x),
// active = status!=='inactive', grade = the employee's stored paygrade as-is.
const SDE=(id,emp,byU,over)=>Object.assign({employeeId:id,name:String(emp.name==null?'':emp.name),department:String(emp.department==null?'':emp.department),
  designation:String(emp.designation==null?'':emp.designation),grade:String(emp.paygrade==null?'':emp.paygrade),active:emp.status!=='inactive',
  updatedAt:1790000000000,updatedBy:byU},over||{});
// An ordinary payslip (the shape processing writes: no paidExternally).
const SLIP=(id,over)=>Object.assign({id,employeeId:'e1',employeeName:'Employee A',status:'draft',cycle:'monthly',periodStart:'2026-11-01',periodEnd:'2026-11-30',
  grossSalary:30000,totalDeductions:0,netPayable:30000,advanceDeduction:0,loanDeduction:0},over||{});
// An earlier-payment (paidExternally) payslip as the decisions document writes it. Whole rupees:
// gross = basic - absent, net = gross - other deductions (checked by the rule).
const EXT=(id,u,over)=>Object.assign({id,payrollRunId:'monthly_2026-10',month:'2026-10',cycle:'monthly',periodStart:'2026-10-01',periodEnd:'2026-10-31',
  periodLabel:'October 2026',employeeId:'e1',employeeName:'Employee A',basicSalary:30000,monthlyBasic:30000,absentDeduction:0,grossSalary:30000,
  advanceDeduction:0,loanDeduction:0,loanVariable:false,purchasingDeduction:0,otherDeductions:2000,totalDeductions:2000,netPayable:28000,
  status:'paid',paidVia:'outside',paidOn:'2026-11-03',paidBy:'Someone',paidAt:1790000000000,notes:'Paid in cash by hand',manualAdjustments:[],
  appliedLoans:[],appliedAdvances:[],applied:{at:1790000000000,by:u,advance:0,loan:0},paidExternally:true,recordedBy:u,recordedAt:1790000000000},over||{});
// Phase B: an INDIVIDUAL payslip, a plain object that mirrors the plan's section 2g schema field for field (the existing
// _paySlipData keys plus rev, createdVia, createdBy/At, updatedBy/At, payDay, payType, approvedBy/ByName/At, handedOverBy,
// otherNote, and the attendance / deductionDetail maps). Hand-built here; the REAL app-built slip (pcoreComputeSlip over js/hrm.js)
// is written through these rules at integration, once js/payroll-core.js exists.
const INDIV=(id,over)=>Object.assign({id,payrollRunId:'fortnightly_2026-12-01',month:'2026-12',cycle:'fortnightly',periodStart:'2026-12-01',periodEnd:'2026-12-15',
  periodLabel:'1\u201315 Dec 2026',employeeId:'e1',employeeName:'Employee A',basicSalary:15000,monthlyBasic:30000,absentDeduction:0,manualDeduction:1000,grossSalary:14000,
  advanceDeduction:2000,loanDeduction:3000,loanVariable:false,purchasingDeduction:500,otherDeductions:250,totalDeductions:5750,netPayable:8250,
  status:'draft',rev:1,createdVia:'individual',createdBy:'afnan',createdAt:1790000000000,updatedBy:'afnan',updatedAt:1790000000000,payDay:'2026-12-15',payType:'fixed',
  approvedBy:null,approvedByName:'',approvedAt:null,handedOverBy:'',otherNote:'Sample note',
  attendance:{treatment:'ignored',countsFrom:'',countedFrom:'',countedTo:'',uncountedFrom:'2026-12-01',uncountedTo:'2026-12-14',tracked:true,manualDays:1,manualNote:'One day unpaid',manualDeduction:1000,failedDays:[]},
  deductionDetail:{advance:{balanceBefore:5000,deducted:2000,balanceAfter:3000,carried:3000},loan:{installment:3000,balanceBefore:9000,balanceAfter:6000,monthsLeft:2,legacy:true,variable:false},
    purchases:{flat:500,items:[]},other:{amount:250,note:'Sample note'}},
  manualAdjustments:[],appliedLoans:[],appliedAdvances:[]},over||{});
const APPROVED=(over)=>Object.assign({status:'approved',rev:2,approvedBy:'afnan',approvedByName:'AFNAN',approvedAt:1790000100000,updatedBy:'afnan',updatedAt:1790000100000},over||{});
const PAID=(over)=>Object.assign({status:'paid',rev:3,paidVia:'cash',paidOn:'2026-12-15',paidBy:'AFNAN',paidAt:1790000200000,handedOverBy:'Employee B',
  applied:{at:1790000200000,by:'afnan',advance:2000,loan:3000},updatedBy:'afnan',updatedAt:1790000200000},over||{});

(async()=>{
  const RULES=fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8');
  const env=await initializeTestEnvironment({projectId:'demo-hrm',firestore:Object.assign({rules:RULES},hostOpt())});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const seed=(p,data)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),data);});
  const read=async p=>{let out=null;await env.withSecurityRulesDisabled(async c=>{const s=await getDoc(doc(c.firestore(),...p.split('/')));out=s.exists()?s.data():null;});return out;};
  const reset=()=>env.clearFirestore();
  const ID='e1';
  const seedEmp=(over,id)=>seed('employees/'+(id||ID),EMP(over));

  /* ═══ 1 · staff_directory ═══ */
  console.log('1 · staff_directory — who may read');
  for(const w of [AFNAN,AMMAR,UMAIR])
    await t(w.u+' reads an entry (get) and lists the collection',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
      await assertSucceeds(getDoc(doc(as(w),'staff_directory',ID)));await assertSucceeds(getDocs(collection(as(w),'staff_directory')));});
  await t('QA reads (get + list) — the QA read-everything policy; the entry holds no salary',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
    await assertSucceeds(getDoc(doc(as(QA),'staff_directory',ID)));await assertSucceeds(getDocs(collection(as(QA),'staff_directory')));});
  for(const w of [MUSTAFA,ARFAT,UZAIB,RAEES,WORKER,'anon'])
    await t((w.u||'signed-out')+' cannot read an entry or list the collection',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
      await assertFails(getDoc(doc(as(w),'staff_directory',ID)));await assertFails(getDocs(collection(as(w),'staff_directory')));});

  console.log('1 · staff_directory — who may write a TRUE mirror');
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT])
    await t(w.u+' (owner/manager) creates then updates an entry that mirrors the employee',async()=>{await reset();await seedEmp();
      await assertSucceeds(setDoc(doc(as(w),'staff_directory',ID),SDE(ID,EMP(),w.u)));
      await assertSucceeds(setDoc(doc(as(w),'staff_directory',ID),SDE(ID,EMP(),w.u,{updatedAt:1790000009999})));
      const s=await read('staff_directory/'+ID);if(!s||s.updatedBy!==w.u||s.updatedAt!==1790000009999)throw new Error('stored entry wrong');});
  for(const w of [UMAIR,UZAIB,RAEES,WORKER,'anon'])
    await t((w.u||'signed-out')+' cannot write an entry (not owner/manager) — Umair reads only',async()=>{await reset();await seedEmp();
      await assertFails(setDoc(doc(as(w),'staff_directory',ID),SDE(ID,EMP(),w.u||'x')));});
  await t('QA cannot create, update or delete an entry',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
    await assertFails(setDoc(doc(as(QA),'staff_directory','e2'),SDE('e2',EMP(),'claude')));await seedEmp({},'e2');
    await assertFails(setDoc(doc(as(QA),'staff_directory','e2'),SDE('e2',EMP(),'claude')));
    await assertFails(updateDoc(doc(as(QA),'staff_directory',ID),{updatedAt:1790000000001}));await assertFails(deleteDoc(doc(as(QA),'staff_directory',ID)));});
  await t('the entry carries the identity but NOT the salary: the allowed shape has exactly eight keys',async()=>{await reset();await seedEmp();
    const e=SDE(ID,EMP(),'afnan');if(Object.keys(e).length!==8)throw new Error('builder drifted: '+Object.keys(e).join());
    await assertSucceeds(setDoc(doc(as(AFNAN),'staff_directory',ID),e));});

  console.log('1 · staff_directory — tampering with the content (an owner, hand-written calls)');
  const lie=async(w,entry,why,empOver)=>{await reset();await seedEmp(empOver);await assertFails(setDoc(doc(as(w),'staff_directory',ID),entry));};
  for(const w of [AFNAN,MUSTAFA]){
    await t(w.u+': an extra key (basicSalary) is refused',()=>lie(w,SDE(ID,EMP(),w.u,{basicSalary:30000}),'extra'));
    await t(w.u+': an extra key (cnic) is refused',()=>lie(w,SDE(ID,EMP(),w.u,{cnic:'00000-0000000-0'}),'extra'));
    await t(w.u+': a missing key (no grade) is refused',()=>{const e=SDE(ID,EMP(),w.u);delete e.grade;return lie(w,e,'missing');});
    await t(w.u+': a missing key (no updatedAt) is refused',()=>{const e=SDE(ID,EMP(),w.u);delete e.updatedAt;return lie(w,e,'missing');});
    await t(w.u+': a wrong name is refused',()=>lie(w,SDE(ID,EMP(),w.u,{name:'Employee B'}),'name'));
    await t(w.u+': a wrong department is refused',()=>lie(w,SDE(ID,EMP(),w.u,{department:'Dept Z'}),'dept'));
    await t(w.u+': a wrong designation is refused',()=>lie(w,SDE(ID,EMP(),w.u,{designation:'Role Q'}),'desig'));
    await t(w.u+': a wrong grade (not the stored paygrade) is refused',()=>lie(w,SDE(ID,EMP(),w.u,{grade:'G9'}),'grade'));
    await t(w.u+': active:true for an INACTIVE employee is refused',()=>lie(w,SDE(ID,EMP({status:'inactive'}),w.u,{active:true}),'active',{status:'inactive'}));
    await t(w.u+': active:false for an ACTIVE employee is refused',()=>lie(w,SDE(ID,EMP(),w.u,{active:false}),'active'));
    await t(w.u+': updatedBy someone else is refused (the entry must name the caller)',()=>lie(w,SDE(ID,EMP(),w.u===AFNAN.u?'ammar':'afnan'),'by'));
    await t(w.u+': updatedBy the full email instead of the username is refused',()=>lie(w,SDE(ID,EMP(),w.email),'by'));
    await t(w.u+': employeeId that is not the document id is refused',()=>lie(w,SDE('e9',EMP(),w.u),'id'));
    await t(w.u+': updatedAt that is not a whole number (string / fraction) is refused',async()=>{await lie(w,SDE(ID,EMP(),w.u,{updatedAt:'1790000000000'}),'t');await lie(w,SDE(ID,EMP(),w.u,{updatedAt:1790000000000.5}),'t');});
    await t(w.u+': active that is not a boolean is refused',()=>lie(w,SDE(ID,EMP(),w.u,{active:'true'}),'bool'));
  }
  await t('an employee with NO status field mirrors as active:true (and active:false is refused)',async()=>{await reset();const e=EMP();delete e.status;await seed('employees/'+ID,e);
    await assertFails(setDoc(doc(as(AFNAN),'staff_directory',ID),SDE(ID,e,'afnan',{active:false})));await assertSucceeds(setDoc(doc(as(AFNAN),'staff_directory',ID),SDE(ID,e,'afnan')));});
  await t('an employee with NO paygrade mirrors as grade "" (and a made-up grade is refused)',async()=>{await reset();const e=EMP();delete e.paygrade;await seed('employees/'+ID,e);
    await assertFails(setDoc(doc(as(AFNAN),'staff_directory',ID),SDE(ID,e,'afnan',{grade:'G1'})));await assertSucceeds(setDoc(doc(as(AFNAN),'staff_directory',ID),SDE(ID,e,'afnan')));});
  await t('a legacy NON-STRING employee field (number name) cannot be mirrored — that one sync fails, visibly',async()=>{await reset();await seedEmp({name:12345});
    await assertFails(setDoc(doc(as(AFNAN),'staff_directory',ID),SDE(ID,{name:12345,department:'Dept X',designation:'Role Y',paygrade:'G1'},'afnan')));});
  await t('a partial update of one field to a lie is refused; to the truth, allowed',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
    await assertFails(updateDoc(doc(as(AFNAN),'staff_directory',ID),{name:'Employee B'}));await assertFails(updateDoc(doc(as(AFNAN),'staff_directory',ID),{basicSalary:1}));
    await assertSucceeds(updateDoc(doc(as(AFNAN),'staff_directory',ID),{updatedAt:1790000000002,updatedBy:'afnan'}));});
  await t('an entry follows the employee: after the employee is renamed the OLD copy is refused, the new copy allowed',async()=>{await reset();await seedEmp();
    await seed('employees/'+ID,EMP({name:'Employee A2'}));
    await assertFails(setDoc(doc(as(AFNAN),'staff_directory',ID),SDE(ID,EMP(),'afnan')));await assertSucceeds(setDoc(doc(as(AFNAN),'staff_directory',ID),SDE(ID,EMP({name:'Employee A2'}),'afnan')));});

  console.log('1 · staff_directory — the employee must exist; the id pattern');
  await t('no employee record => refused (an entry for a person who does not exist)',async()=>{await reset();await assertFails(setDoc(doc(as(AFNAN),'staff_directory','ghost'),SDE('ghost',EMP(),'afnan')));});
  await t('an id outside [A-Za-z0-9_-]{1,64} is refused even when such an employee doc exists (space, dot, 65 chars)',async()=>{await reset();
    for(const id of ['bad id','a.b','x'.repeat(65)]){await seedEmp({},id);await assertFails(setDoc(doc(as(AFNAN),'staff_directory',id),SDE(id,EMP(),'afnan')));}});
  await t('a 64-character id and an id with _ and - are accepted',async()=>{await reset();
    for(const id of ['x'.repeat(64),'emp_a-1']){await seedEmp({},id);await assertSucceeds(setDoc(doc(as(AFNAN),'staff_directory',id),SDE(id,EMP(),'afnan')));}});

  console.log('1 · staff_directory — delete only once the employee is gone, owners only');
  await t('an owner cannot delete an entry while the employee still exists',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
    await assertFails(deleteDoc(doc(as(AFNAN),'staff_directory',ID)));await assertFails(deleteDoc(doc(as(AMMAR),'staff_directory',ID)));});
  for(const w of OWNERS)
    await t(w.u+' deletes the entry AFTER the employee is gone',async()=>{await reset();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
      await assertSucceeds(deleteDoc(doc(as(w),'staff_directory',ID)));if(await read('staff_directory/'+ID))throw new Error('still there');});
  for(const w of [MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot delete an entry even when the employee is gone',async()=>{await reset();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
      await assertFails(deleteDoc(doc(as(w),'staff_directory',ID)));});
  await t('an owner deletes employee AND entry in ONE writeBatch (existsAfter)',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
    const db=as(AFNAN),b=writeBatch(db);b.delete(doc(db,'employees',ID));b.delete(doc(db,'staff_directory',ID));
    await assertSucceeds(b.commit());if(await read('employees/'+ID)||await read('staff_directory/'+ID))throw new Error('not both deleted');});
  await t('an owner deletes employee AND entry in ONE runTransaction (existsAfter)',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
    const db=as(AFNAN);await assertSucceeds(runTransaction(db,async tx=>{await tx.get(doc(db,'employees',ID));tx.delete(doc(db,'employees',ID));tx.delete(doc(db,'staff_directory',ID));}));
    if(await read('employees/'+ID)||await read('staff_directory/'+ID))throw new Error('not both deleted');});
  await t('a batch that deletes ONLY the entry (employee untouched) is refused',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
    const db=as(AFNAN),b=writeBatch(db);b.delete(doc(db,'staff_directory',ID));await assertFails(b.commit());});
  await t('a MANAGER batch (employee + entry delete) is refused as a whole — employees delete is owners only',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
    const db=as(MUSTAFA),b=writeBatch(db);b.delete(doc(db,'employees',ID));b.delete(doc(db,'staff_directory',ID));await assertFails(b.commit());
    if(!await read('employees/'+ID)||!await read('staff_directory/'+ID))throw new Error('something was deleted');});

  console.log('1 · staff_directory — batch size (rules cap document accesses per request)');
  // The rules language caps document accesses (exists/get/getAfter) per batched write or transaction (20 at the
  // time of writing, per the Firestore docs). A directory write costs one get() on the employee; a directory
  // delete costs one existsAfter(). This MEASURES the real ceiling in the emulator, so the app's chunk sizes
  // (rebuild, cleanup) can be held against it: a chunk bigger than the ceiling is refused as a whole.
  const SIZES=[1,5,10,11,15,19,20,21,25,50,100,400];
  async function probe(n,kind,viaTx){await reset();
    await env.withSecurityRulesDisabled(async c=>{const d=c.firestore(),b=writeBatch(d);
      for(let i=0;i<n;i++){if(kind!=='deleteEntry')b.set(doc(d,'employees','p'+i),EMP());if(kind!=='write')b.set(doc(d,'staff_directory','p'+i),SDE('p'+i,EMP(),'afnan'));}
      await b.commit();});
    const db=as(AFNAN);
    const ops=x=>{for(let i=0;i<n;i++){if(kind==='write')x.set(doc(db,'staff_directory','p'+i),SDE('p'+i,EMP(),'afnan'));
      else if(kind==='deleteEntry')x.delete(doc(db,'staff_directory','p'+i));else{x.delete(doc(db,'employees','p'+i));x.delete(doc(db,'staff_directory','p'+i));}}};
    try{if(viaTx)await runTransaction(db,async tx=>{ops(tx);});else{const b=writeBatch(db);ops(b);await b.commit();}return true;}catch(e){return false;}}
  const limits={};
  for(const [kind,viaTx] of [['write',false],['write',true],['deleteEntry',false],['deletePair',false],['deletePair',true]]){
    let best=0;for(const n of SIZES){if(await probe(n,kind,viaTx))best=n;else break;}limits[kind+(viaTx?'-tx':'')]=best;}
  console.log('       measured largest working size (of '+SIZES.join(',')+'): '+JSON.stringify(limits));
  await t('a batch of 5 directory writes, 5 entry-only deletes and 5 employee+entry deletes all work',async()=>{
    if(limits.write<5||limits.deleteEntry<5||limits.deletePair<5)throw new Error('limits '+JSON.stringify(limits));});
  await t('CEILING: directory writes work up to 20 per batch and per transaction (one document access each) — the app must chunk at <= 20, NOT 400',async()=>{
    if(limits.write<20||limits['write-tx']<20)throw new Error('ceiling is '+limits.write+' (batch) / '+limits['write-tx']+' (tx), expected >= 20');});
  await t('CEILING: deleting entries of employees that are already gone works up to 20 per batch',async()=>{
    if(limits.deleteEntry<20)throw new Error('ceiling is '+limits.deleteEntry);});
  await t('CEILING: deleting employee + entry together (existsAfter sees the same commit) works for the cleanup tool\'s 100-employee chunk',async()=>{
    if(limits.deletePair<100||limits['deletePair-tx']<100)throw new Error('ceiling is '+limits.deletePair+' (batch) / '+limits['deletePair-tx']+' (tx)');});

  /* ═══ 2 · employees ═══ */
  console.log('2 · employees');
  for(const w of OWNERS)
    await t(w.u+' creates, updates and DELETES an employee',async()=>{await reset();await assertSucceeds(setDoc(doc(as(w),'employees','n1'),EMP()));await assertSucceeds(updateDoc(doc(as(w),'employees','n1'),{phone:'x'}));await assertSucceeds(deleteDoc(doc(as(w),'employees','n1')));});
  for(const w of MANAGERS)
    await t(w.u+' (manager) still creates and updates an employee, but can NOT delete one',async()=>{await reset();await assertSucceeds(setDoc(doc(as(w),'employees','n1'),EMP()));await assertSucceeds(updateDoc(doc(as(w),'employees','n1'),{advanceBalance:5}));
      await assertFails(deleteDoc(doc(as(w),'employees','n1')));if(!await read('employees/n1'))throw new Error('was deleted');});
  for(const w of OTHERS.concat(['anon']))
    await t((w.u||'signed-out')+' cannot create, update or delete an employee',async()=>{await reset();await seedEmp();
      await assertFails(setDoc(doc(as(w),'employees','n2'),EMP()));await assertFails(updateDoc(doc(as(w),'employees',ID),{phone:'x'}));await assertFails(deleteDoc(doc(as(w),'employees',ID)));});
  await t('any signed-in user still READS employees (worker widget) and QA reads; signed-out does not; QA cannot write',async()=>{await reset();await seedEmp();
    for(const w of [WORKER,UMAIR,UZAIB,RAEES,MUSTAFA,AFNAN,QA]){await assertSucceeds(getDoc(doc(as(w),'employees',ID)));await assertSucceeds(getDocs(collection(as(w),'employees')));}
    await assertFails(getDoc(doc(as('anon'),'employees',ID)));
    await assertFails(setDoc(doc(as(QA),'employees','n3'),EMP()));await assertFails(updateDoc(doc(as(QA),'employees',ID),{phone:'x'}));await assertFails(deleteDoc(doc(as(QA),'employees',ID)));});

  /* ═══ 3 · payslips ═══ */
  console.log('3 · payslips — ordinary slips behave exactly as before');
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t(w.u+' creates, updates and deletes an ORDINARY payslip',async()=>{await reset();await assertSucceeds(setDoc(doc(as(w),'payslips','s1'),SLIP('s1')));await assertSucceeds(updateDoc(doc(as(w),'payslips','s1'),{status:'paid',paidVia:'cash'}));await assertSucceeds(deleteDoc(doc(as(w),'payslips','s1')));});
  for(const w of [ARFAT,UMAIR,UZAIB,RAEES,WORKER,'anon'])
    await t((w.u||'signed-out')+' cannot create, update or delete an ordinary payslip',async()=>{await reset();await seed('payslips/s1',SLIP('s1'));
      await assertFails(setDoc(doc(as(w),'payslips','s2'),SLIP('s2')));await assertFails(updateDoc(doc(as(w),'payslips','s1'),{status:'paid'}));await assertFails(deleteDoc(doc(as(w),'payslips','s1')));});
  await t('any signed-in user still reads payslips; QA reads; signed-out does not; QA cannot write',async()=>{await reset();await seed('payslips/s1',SLIP('s1'));
    for(const w of [WORKER,UMAIR,ARFAT,MUSTAFA,AFNAN,QA])await assertSucceeds(getDoc(doc(as(w),'payslips','s1')));await assertFails(getDoc(doc(as('anon'),'payslips','s1')));
    await assertFails(setDoc(doc(as(QA),'payslips','s9'),SLIP('s9')));await assertFails(updateDoc(doc(as(QA),'payslips','s1'),{status:'paid'}));await assertFails(deleteDoc(doc(as(QA),'payslips','s1')));});
  await t('paidExternally:false and a non-boolean paidExternally are ORDINARY slips (today\'s behaviour), allowed to Mustafa',async()=>{await reset();
    await assertSucceeds(setDoc(doc(as(MUSTAFA),'payslips','s1'),SLIP('s1',{paidExternally:false})));await assertSucceeds(setDoc(doc(as(MUSTAFA),'payslips','s2'),SLIP('s2',{paidExternally:'true'})));
    await assertSucceeds(updateDoc(doc(as(MUSTAFA),'payslips','s1'),{status:'paid'}));});

  console.log('3 · payslips — creating an earlier-payment (paidExternally) slip');
  await t('an owner creates a valid externally paid slip (the full documented shape)',async()=>{await reset();for(const w of OWNERS){await assertSucceeds(setDoc(doc(as(w),'payslips','x_'+w.u),EXT('x_'+w.u,w.u)));}
    const s=await read('payslips/x_afnan');if(!s||s.paidExternally!==true||s.netPayable!==28000)throw new Error('stored wrong');});
  await t('the SAME valid slip is refused to Mustafa and Arfat, and to everyone else',async()=>{await reset();
    for(const w of [MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,'anon'])await assertFails(setDoc(doc(as(w),'payslips','x1'),EXT('x1',w.u||'x')));});
  await t('QA cannot create one',async()=>{await reset();await assertFails(setDoc(doc(as(QA),'payslips','x1'),EXT('x1','claude')));});
  const badExt=(name,over,del)=>t('owner: '+name+' is refused',async()=>{await reset();const d=EXT('x1','afnan',over);(del||[]).forEach(k=>delete d[k]);await assertFails(setDoc(doc(as(AFNAN),'payslips','x1'),d));});
  await badExt('recordedBy spoofed to another username',{recordedBy:'ammar'});
  await badExt('recordedBy missing',{},['recordedBy']);
  await badExt('id that is not the document id',{id:'other'});
  await badExt('id missing',{},['id']);
  await badExt('status draft',{status:'draft'});
  await badExt('status missing',{},['status']);
  await badExt('a non-zero advance deduction',{advanceDeduction:500,totalDeductions:2500,netPayable:27500});
  await badExt('a non-zero loan deduction',{loanDeduction:500,totalDeductions:2500,netPayable:27500});
  await badExt('advanceDeduction missing',{},['advanceDeduction']);
  await badExt('loanDeduction missing',{},['loanDeduction']);
  await badExt('net that is not gross minus deductions',{netPayable:28001});
  await badExt('a negative net',{grossSalary:1000,totalDeductions:2000,netPayable:-1000});
  await badExt('a fractional gross (not whole rupees)',{grossSalary:30000.5,netPayable:28000.5});
  await badExt('a string net',{netPayable:'28000'});
  await badExt('a string totalDeductions',{totalDeductions:'2000'});
  await badExt('grossSalary missing',{},['grossSalary']);
  await badExt('paidOn not YYYY-MM-DD (3 Nov 2026)',{paidOn:'3 Nov 2026'});
  await badExt('paidOn with trailing junk',{paidOn:'2026-11-03T10:00'});
  await badExt('paidOn missing',{},['paidOn']);
  await badExt('paidOn a number',{paidOn:20261103});
  await t('owner: a document id that differs from d.id for a path with a different id is refused',async()=>{await reset();await assertFails(setDoc(doc(as(AFNAN),'payslips','x2'),EXT('x1','afnan')));});
  await t('owner: net 0 (everything deducted outside) is allowed — net >= 0',async()=>{await reset();await assertSucceeds(setDoc(doc(as(AFNAN),'payslips','x1'),EXT('x1','afnan',{totalDeductions:30000,otherDeductions:30000,netPayable:0})));});

  console.log('3 · payslips — an externally paid slip is never rewritten; delete is the owners\' correction');
  const seedExt=()=>seed('payslips/x1',EXT('x1','afnan'));
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT])
    await t(w.u+' cannot UPDATE an externally paid slip (not even the note)',async()=>{await reset();await seedExt();
      await assertFails(updateDoc(doc(as(w),'payslips','x1'),{notes:'edited'}));await assertFails(updateDoc(doc(as(w),'payslips','x1'),{netPayable:1}));
      await assertFails(setDoc(doc(as(w),'payslips','x1'),EXT('x1',w.u,{notes:'overwrite'})));if((await read('payslips/x1')).notes!=='Paid in cash by hand')throw new Error('changed');});
  await t('an owner cannot clear the marker to turn it into an ordinary slip, and Mustafa cannot either',async()=>{await reset();await seedExt();
    for(const w of [AFNAN,MUSTAFA]){await assertFails(updateDoc(doc(as(w),'payslips','x1'),{paidExternally:false}));await assertFails(updateDoc(doc(as(w),'payslips','x1'),{paidExternally:null}));}});
  await t('nobody can turn an ORDINARY slip into an external one by update (owner or Mustafa)',async()=>{await reset();await seed('payslips/s1',SLIP('s1'));
    for(const w of [AFNAN,MUSTAFA])await assertFails(updateDoc(doc(as(w),'payslips','s1'),{paidExternally:true,recordedBy:w.u}));});
  for(const w of OWNERS)
    await t(w.u+' DELETES an externally paid slip (a mistaken record)',async()=>{await reset();await seedExt();await assertSucceeds(deleteDoc(doc(as(w),'payslips','x1')));if(await read('payslips/x1'))throw new Error('still there');});
  for(const w of [MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot delete an externally paid slip',async()=>{await reset();await seedExt();await assertFails(deleteDoc(doc(as(w),'payslips','x1')));if(!await read('payslips/x1'))throw new Error('was deleted');});
  await t('Mustafa can still delete an ORDINARY paid slip (unchanged)',async()=>{await reset();await seed('payslips/s1',SLIP('s1',{status:'paid'}));await assertSucceeds(deleteDoc(doc(as(MUSTAFA),'payslips','s1')));});
  await t('a slip whose id is recorded is re-created only after an owner deleted it (delete then create)',async()=>{await reset();await seedExt();
    await assertFails(setDoc(doc(as(AFNAN),'payslips','x1'),EXT('x1','afnan',{notes:'again'})));await assertSucceeds(deleteDoc(doc(as(AFNAN),'payslips','x1')));
    await assertSucceeds(setDoc(doc(as(AFNAN),'payslips','x1'),EXT('x1','afnan',{notes:'again'})));});

  /* ═══ 3d · Phase B — a PAID ordinary slip is never updated again ═══ */
  console.log('3d · payslips — Phase B: individual slips move draft -> approved -> paid, and a paid ordinary slip is frozen');
  for(const w of [AFNAN,AMMAR,MUSTAFA]){
    await t(w.u+': an individual draft (rev, createdVia, approvedBy.., attendance and deductionDetail maps, handedOverBy) is CREATED',async()=>{await reset();
      await assertSucceeds(setDoc(doc(as(w),'payslips','i1'),INDIV('i1',{createdBy:w.u,updatedBy:w.u})));
      const d=await read('payslips/i1');if(!d||d.createdVia!=='individual'||d.attendance.treatment!=='ignored'||d.deductionDetail.loan.legacy!==true||d.rev!==1)throw new Error('stored wrong');});
    await t(w.u+': draft -> approved (updateDoc) then approved -> paid (updateDoc) are both allowed',async()=>{await reset();await seed('payslips/i1',INDIV('i1'));
      await assertSucceeds(updateDoc(doc(as(w),'payslips','i1'),APPROVED({approvedBy:w.u})));
      if((await read('payslips/i1')).status!=='approved')throw new Error('not approved');
      await assertSucceeds(updateDoc(doc(as(w),'payslips','i1'),PAID({paidBy:w.u})));
      const d=await read('payslips/i1');if(d.status!=='paid'||d.handedOverBy!=='Employee B'||d.paidOn!=='2026-12-15')throw new Error('not paid');});
    await t(w.u+': a draft is re-saved as a draft (rev + 1) and an approved slip is un-approved back to draft',async()=>{await reset();await seed('payslips/i1',INDIV('i1'));
      await assertSucceeds(updateDoc(doc(as(w),'payslips','i1'),{rev:2,otherDeductions:300,updatedAt:1790000050000}));
      await assertSucceeds(updateDoc(doc(as(w),'payslips','i1'),APPROVED({approvedBy:w.u})));
      await assertSucceeds(updateDoc(doc(as(w),'payslips','i1'),{status:'draft',rev:3,approvedBy:null,approvedByName:'',approvedAt:null}));
      if((await read('payslips/i1')).status!=='draft')throw new Error('not back to draft');});
    await t(w.u+': a draft goes to paid in ONE update (the existing "mark paid" path) and in one runTransaction (read then set-merge)',async()=>{await reset();
      await seed('payslips/i1',INDIV('i1'));await seed('payslips/i2',INDIV('i2'));
      await assertSucceeds(updateDoc(doc(as(w),'payslips','i1'),PAID({paidBy:w.u})));
      const db=as(w);await assertSucceeds(runTransaction(db,async tx=>{const ref=doc(db,'payslips','i2');const sn=await tx.get(ref);if(sn.data().status==='paid')throw new Error('already');tx.update(ref,PAID({paidBy:w.u}));}));});
    await t(w.u+': an UPDATE of a PAID ordinary slip is REFUSED (a note, the net, the status, the handed-over name) and nothing changes',async()=>{await reset();
      await seed('payslips/i1',INDIV('i1',Object.assign(APPROVED(),PAID())));const before=JSON.stringify(await read('payslips/i1'));
      for(const upd of [{otherNote:'edited'},{netPayable:1},{status:'draft'},{status:'approved'},{handedOverBy:'Employee C'},{paidOn:'2026-12-16'},{rev:4}])
        await assertFails(updateDoc(doc(as(w),'payslips','i1'),upd));
      if(JSON.stringify(await read('payslips/i1'))!==before)throw new Error('a paid slip changed');});
    await t(w.u+': a set (overwrite) and a set-merge over an existing PAID ordinary slip are REFUSED too (a set on an existing document is an update)',async()=>{await reset();
      await seed('payslips/i1',INDIV('i1',Object.assign(APPROVED(),PAID())));
      await assertFails(setDoc(doc(as(w),'payslips','i1'),INDIV('i1',{otherNote:'overwrite'})));
      await assertFails(setDoc(doc(as(w),'payslips','i1'),{otherNote:'merge'},{merge:true}));
      if((await read('payslips/i1')).otherNote!=='Sample note')throw new Error('changed');});
    await t(w.u+': a transaction and a batch that update a PAID ordinary slip are REFUSED',async()=>{await reset();await seed('payslips/i1',INDIV('i1',Object.assign(APPROVED(),PAID())));
      const db=as(w);await assertFails(runTransaction(db,async tx=>{await tx.get(doc(db,'payslips','i1'));tx.update(doc(db,'payslips','i1'),{otherNote:'tx'});}));
      const b=writeBatch(db);b.update(doc(db,'payslips','i1'),{otherNote:'batch'});await assertFails(b.commit());
      if((await read('payslips/i1')).otherNote!=='Sample note')throw new Error('changed');});
    await t(w.u+': a legacy paid ordinary slip (no createdVia, old shape) is frozen too; create of a NEW slip and delete of a paid ordinary slip are unchanged',async()=>{await reset();
      await seed('payslips/s1',SLIP('s1',{status:'paid',paidVia:'cash'}));
      await assertFails(updateDoc(doc(as(w),'payslips','s1'),{notes:'x'}));await assertFails(updateDoc(doc(as(w),'payslips','s1'),{status:'paid',paidVia:'bank'}));
      await assertSucceeds(setDoc(doc(as(w),'payslips','s2'),SLIP('s2',{status:'paid'})));          // create of a paid ordinary slip: unchanged
      await assertSucceeds(deleteDoc(doc(as(w),'payslips','s1')));await assertSucceeds(deleteDoc(doc(as(w),'payslips','s2')));});
  }
  await t('an ordinary slip with NO status field is treated as a draft (get default): update allowed; once it is paid it is frozen',async()=>{await reset();
    const d=SLIP('s1');delete d.status;await seed('payslips/s1',d);
    await assertSucceeds(updateDoc(doc(as(MUSTAFA),'payslips','s1'),{status:'paid'}));await assertFails(updateDoc(doc(as(MUSTAFA),'payslips','s1'),{notes:'x'}));});
  await t('a status that is not exactly "paid" (e.g. "Paid", "processed", "approved") is NOT frozen — only the literal paid slip is',async()=>{await reset();
    for(const st of ['Paid','processed','approved','draft']){await seed('payslips/s1',SLIP('s1',{status:st}));await assertSucceeds(updateDoc(doc(as(AFNAN),'payslips','s1'),{notes:'n-'+st}));}});
  for(const w of [ARFAT,UMAIR,UZAIB,RAEES,WORKER,'anon'])
    await t((w.u||'signed-out')+' cannot create, approve or mark paid an individual slip (refused as before)',async()=>{await reset();await seed('payslips/i1',INDIV('i1'));
      await assertFails(setDoc(doc(as(w),'payslips','i2'),INDIV('i2')));await assertFails(updateDoc(doc(as(w),'payslips','i1'),APPROVED()));await assertFails(updateDoc(doc(as(w),'payslips','i1'),PAID()));
      await assertFails(deleteDoc(doc(as(w),'payslips','i1')));if((await read('payslips/i1')).status!=='draft')throw new Error('changed');});
  await t('QA is refused every write on an individual slip (create, approve, pay, delete) but reads it',async()=>{await reset();await seed('payslips/i1',INDIV('i1'));
    await assertSucceeds(getDoc(doc(as(QA),'payslips','i1')));await assertFails(setDoc(doc(as(QA),'payslips','i2'),INDIV('i2')));
    await assertFails(updateDoc(doc(as(QA),'payslips','i1'),APPROVED()));await assertFails(updateDoc(doc(as(QA),'payslips','i1'),PAID()));await assertFails(deleteDoc(doc(as(QA),'payslips','i1')));});
  await t('external slips are unchanged by Phase B: an owner still creates one, nobody updates it, an owner deletes it, Mustafa cannot create or delete it',async()=>{await reset();
    await assertSucceeds(setDoc(doc(as(AFNAN),'payslips','x1'),EXT('x1','afnan')));await assertFails(setDoc(doc(as(MUSTAFA),'payslips','x2'),EXT('x2','mustafa')));
    for(const w of [AFNAN,AMMAR,MUSTAFA])await assertFails(updateDoc(doc(as(w),'payslips','x1'),{notes:'e'}));
    await assertFails(deleteDoc(doc(as(MUSTAFA),'payslips','x1')));await assertSucceeds(deleteDoc(doc(as(AFNAN),'payslips','x1')));});
  await t('an owner can still turn nothing into an external slip: an individual draft cannot be marked paidExternally by update (owner or Mustafa)',async()=>{await reset();await seed('payslips/i1',INDIV('i1'));
    for(const w of [AFNAN,MUSTAFA])await assertFails(updateDoc(doc(as(w),'payslips','i1'),{paidExternally:true,recordedBy:w.u}));});

  /* ═══ 3b · app-built entry (only when the file exists) ═══ */
  console.log('3b · an entry built by the app\'s own sdEntryFor');
  const SDFILE=path.join(REPO,'js','staff-directory.js');
  if(!fs.existsSync(SDFILE)) console.log('  SKIP js/staff-directory.js does not exist in this checkout — the app-built cross-check did not run');
  else {
    await t('sdEntryFor output (several shapes) is accepted by the rules for an owner and a manager',async()=>{
      const harness=require('./harness.js');
      const app=harness.loadApp({files:['js/shared.js','js/auth.js','js/staff-directory.js'],globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
      for(const [id,emp] of [[ 'e1',EMP()],['e2',EMP({status:'inactive',paygrade:'G3'})],['e3',(()=>{const e=EMP();delete e.paygrade;delete e.designation;return e;})()],['e4',EMP({department:'Dépt'})]]){
        await seed('employees/'+id,emp);
        for(const w of [AFNAN,MUSTAFA]){
          const r=JSON.parse(app.run('JSON.stringify(sdEntryFor('+JSON.stringify(id)+','+JSON.stringify(emp)+','+JSON.stringify(w.u)+'))'));
          r.updatedAt=Date.now();
          await assertSucceeds(setDoc(doc(as(w),'staff_directory',id),r));
        }
      }
    });
  }

  /* ═══ 3c · earlier-payment slip built by the app's own payEarlierCheck (only when the files exist) ═══ */
  console.log('3c · an earlier-payment slip built by the app\'s own payEarlierCheck (js/payroll-history.js over the real js/hrm.js)');
  const PHFILE=path.join(REPO,'js','payroll-history.js');
  if(!fs.existsSync(PHFILE)) console.log('  SKIP js/payroll-history.js does not exist in this checkout — the app-built slip cross-check did not run');
  else {
    // The document the app writes is the one payEarlierCheck(...).doc returns (phistRecordEarlier passes exactly that to tx.set).
    // Nothing here hand-builds it: the app produces it, JSON round-tripped (the emulator client refuses a foreign-realm object),
    // then ONE field is tampered per refusal case. Money is whole rupees; the clock and the "owner" are passed in explicitly.
    const harness=require('./harness.js');
    const app=harness.loadApp({files:['js/hrm.js',path.relative(REPO,process.env.PHIST_SRC||PHFILE)],   // PHIST_SRC: a scratch copy with one guard reverted
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    const NOWMS=1790000000000;
    const appSlip=(empId,emp,input,user)=>{
      const r=JSON.parse(app.run('JSON.stringify(payEarlierCheck('+JSON.stringify(Object.assign({employeeId:empId},input))+',{emp:'+JSON.stringify(Object.assign({_id:empId},emp))+
        ',user:'+JSON.stringify({u:user.u,name:user.name})+',today:"2026-12-10",now:'+NOWMS+'}))'));
      if(!r.ok)throw new Error('the app refused its own input: '+r.code+' '+r.message);
      return r.doc;
    };
    const ECYC=(cycle,over)=>Object.assign({name:'Employee A',designation:'Role Y',department:'Dept X',paygrade:'G1',basicSalary:30000,payCycle:cycle},over||{});
    // [label, employee, input]: monthly with deductions, fortnightly, weekly, absent deduction, net 0, an employee with no optional fields.
    const SHAPES=[
      ['monthly, other deductions',ECYC('monthly'),{cycle:'monthly',day:'2026-10-15',basic:'30000',absent:'0',other:'2000',net:'28000',paidOn:'2026-11-03',note:'Paid by hand'}],
      ['fortnightly',ECYC('fortnightly'),{cycle:'fortnightly',day:'2026-11-05',basic:'15000',absent:'0',other:'0',net:'15000',paidOn:'2026-11-20',note:'Paid by hand'}],
      ['weekly',ECYC('weekly'),{cycle:'weekly',day:'2026-11-04',basic:'6923',absent:'0',other:'0',net:'6923',paidOn:'2026-11-12',note:'Paid by hand'}],
      ['monthly, absent deduction and other deductions',ECYC('monthly'),{cycle:'monthly',day:'2026-09-10',basic:'30000',absent:'1000',other:'500',net:'28500',paidOn:'2026-10-02',note:'n'}],
      ['monthly, net 0',ECYC('monthly'),{cycle:'monthly',day:'2026-09-10',basic:'30000',absent:'0',other:'30000',net:'0',paidOn:'2026-10-02',note:'n'}],
      ['employee with no designation, department or grade',ECYC('monthly',{designation:undefined,department:undefined,paygrade:undefined}),{cycle:'monthly',day:'2026-08-10',basic:'30000',absent:'0',other:'0',net:'30000',paidOn:'2026-09-02',note:'n'}]
    ];
    let appDocs=[];
    for(const [label,emp,input] of SHAPES){
      await t('app-built slip ('+label+'): an owner creates it; Mustafa and Arfat cannot; nobody else can',async()=>{
        await reset();
        const d=appSlip('e1',emp,input,AFNAN);appDocs.push(d);
        if(d.paidExternally!==true||d.id.indexOf('e1')<0)throw new Error('the app produced an unexpected document');
        for(const w of [MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])await assertFails(setDoc(doc(as(w),'payslips',d.id),Object.assign({},d,{recordedBy:w.u||'x'})));
        await assertSucceeds(setDoc(doc(as(AFNAN),'payslips',d.id),d));
        const d2=appSlip('e1',emp,input,AMMAR);await reset();
        await assertSucceeds(setDoc(doc(as(AMMAR),'payslips',d2.id),d2));
        const stored=await read('payslips/'+d2.id);if(!stored||stored.paidExternally!==true||stored.recordedBy!=='ammar')throw new Error('stored wrong');
      });
    }
    // The same slip from the app, tampered in ONE field, written by an owner: every one must be refused.
    const base=()=>appSlip('e1',ECYC('monthly'),SHAPES[0][2],AFNAN);
    const tamper=(name,mut,pathOverride)=>t('app-built slip, tampered ('+name+') is refused to an owner',async()=>{await reset();const d=base();const at=pathOverride||d.id;   // the path is taken BEFORE the tamper, so a changed d.id really differs from it
      mut(d);await assertFails(setDoc(doc(as(AFNAN),'payslips',at),d));});
    await tamper('recordedBy spoofed to the other owner',d=>{d.recordedBy='ammar';});
    await tamper('recordedBy removed',d=>{delete d.recordedBy;});
    await tamper('id differs from the document path',d=>{d.id='other';});
    await tamper('written at a path that is not its own id',d=>{},'somewhere_else');
    await tamper('status draft',d=>{d.status='draft';});
    await tamper('status removed',d=>{delete d.status;});
    await tamper('an advance deduction',d=>{d.advanceDeduction=500;d.totalDeductions+=500;d.netPayable-=500;});
    await tamper('a loan deduction',d=>{d.loanDeduction=500;d.totalDeductions+=500;d.netPayable-=500;});
    await tamper('net off by one rupee',d=>{d.netPayable+=1;});
    await tamper('negative net',d=>{d.totalDeductions=d.grossSalary+1000;d.netPayable=-1000;});
    await tamper('fractional gross',d=>{d.grossSalary+=0.5;d.netPayable+=0.5;});
    await tamper('fractional net',d=>{d.netPayable+=0.5;});
    await tamper('string net',d=>{d.netPayable=String(d.netPayable);});
    await tamper('string gross',d=>{d.grossSalary=String(d.grossSalary);});
    await tamper('string totalDeductions',d=>{d.totalDeductions=String(d.totalDeductions);});
    await tamper('netPayable removed',d=>{delete d.netPayable;});
    await tamper('grossSalary removed',d=>{delete d.grossSalary;});
    await tamper('totalDeductions removed',d=>{delete d.totalDeductions;});
    await tamper('advanceDeduction removed',d=>{delete d.advanceDeduction;});
    await tamper('loanDeduction removed',d=>{delete d.loanDeduction;});
    await tamper('paidOn in words',d=>{d.paidOn='3 Nov 2026';});
    await tamper('paidOn with a time',d=>{d.paidOn='2026-11-03T10:00';});
    await tamper('paidOn a number',d=>{d.paidOn=20261103;});
    await tamper('paidOn removed',d=>{delete d.paidOn;});
    // A tamper that makes it an ORDINARY slip is not external any more: the rules treat it as today's ordinary slip. Recorded, not hidden.
    await t('app-built slip with paidExternally removed is an ordinary slip (the rules key on == true): an owner may write it, Mustafa too',async()=>{
      await reset();const d=base();delete d.paidExternally;await assertSucceeds(setDoc(doc(as(AFNAN),'payslips',d.id),d));
      await reset();await assertSucceeds(setDoc(doc(as(MUSTAFA),'payslips',d.id),d));});
    // Update / delete on the app-built document, stored first with the rules disabled (so the case does not depend on the create rule).
    const seedApp=async()=>{await reset();const d=base();await seed('payslips/'+d.id,d);return d;};
    for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT])
      await t(w.u+' cannot UPDATE the app-built earlier-payment slip (note, net, marker, or a full rewrite)',async()=>{const d=await seedApp();
        await assertFails(updateDoc(doc(as(w),'payslips',d.id),{notes:'edited'}));await assertFails(updateDoc(doc(as(w),'payslips',d.id),{netPayable:1}));
        await assertFails(updateDoc(doc(as(w),'payslips',d.id),{paidExternally:false}));
        await assertFails(setDoc(doc(as(w),'payslips',d.id),Object.assign({},d,{notes:'rewrite',recordedBy:w.u})));
        if((await read('payslips/'+d.id)).notes!==d.notes)throw new Error('changed');});
    for(const w of OWNERS)
      await t(w.u+' DELETES the app-built earlier-payment slip',async()=>{const d=await seedApp();await assertSucceeds(deleteDoc(doc(as(w),'payslips',d.id)));if(await read('payslips/'+d.id))throw new Error('still there');});
    for(const w of [MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
      await t((w.u||'signed-out')+' cannot delete the app-built earlier-payment slip',async()=>{const d=await seedApp();await assertFails(deleteDoc(doc(as(w),'payslips',d.id)));if(!await read('payslips/'+d.id))throw new Error('was deleted');});
    // 11 Nov payments: one outside payment can cover two consecutive 15-day periods, so the owner records TWO slips for one person.
    // Different ids (<cycle>_<periodStart>_<employeeId>): the rules must accept both. Whether periods overlap is judged by the app's
    // transaction (tests/payroll-history.test.js), never by the rules; the third case records that, it is not a feature of the rules.
    await t('two ADJACENT app-built 15-day slips for one person (1-15 Nov and 16-30 Nov) are both accepted for an owner',async()=>{
      await reset();
      const E=ECYC('fortnightly');
      const h1=appSlip('e1',E,{cycle:'fortnightly',day:'2026-11-05',basic:'15000',absent:'0',other:'0',net:'15000',paidOn:'2026-11-20',note:'Paid by hand'},AFNAN);
      const h2=appSlip('e1',E,{cycle:'fortnightly',day:'2026-11-20',basic:'15000',absent:'0',other:'0',net:'15000',paidOn:'2026-11-30',note:'Paid by hand'},AFNAN);
      if(h1.id===h2.id||h1.periodEnd!=='2026-11-15'||h2.periodStart!=='2026-11-16')throw new Error('unexpected periods '+h1.id+' '+h2.id);
      await assertSucceeds(setDoc(doc(as(AFNAN),'payslips',h1.id),h1));
      await assertSucceeds(setDoc(doc(as(AFNAN),'payslips',h2.id),h2));
      for(const d of [h1,h2]){const st=await read('payslips/'+d.id);if(!st||st.paidExternally!==true)throw new Error('not stored: '+d.id);}
      // Mustafa still cannot record either half
      await reset();
      await assertFails(setDoc(doc(as(MUSTAFA),'payslips',h1.id),Object.assign({},h1,{recordedBy:'mustafa'})));
      await assertFails(setDoc(doc(as(MUSTAFA),'payslips',h2.id),Object.assign({},h2,{recordedBy:'mustafa'})));
    });
    await t('RECORDED, not a rules feature: the rules do not judge overlap (a week inside 1-15 Nov is accepted by them); the app refuses it',async()=>{
      await reset();
      const E=ECYC('fortnightly');
      const h1=appSlip('e1',E,{cycle:'fortnightly',day:'2026-11-05',basic:'15000',absent:'0',other:'0',net:'15000',paidOn:'2026-11-20',note:'Paid by hand'},AFNAN);
      const wk=appSlip('e1',E,{cycle:'weekly',day:'2026-11-12',basic:'6923',absent:'0',other:'0',net:'6923',paidOn:'2026-11-20',note:'Paid by hand'},AFNAN);
      await assertSucceeds(setDoc(doc(as(AFNAN),'payslips',h1.id),h1));
      await assertSucceeds(setDoc(doc(as(AFNAN),'payslips',wk.id),wk));
    });
    await t('the app-built slips of all six shapes were produced (the loop above did run)',async()=>{if(appDocs.length!==SHAPES.length)throw new Error('only '+appDocs.length);});
  }

  /* ═══ 4 · differential against the OLD rules ═══ */
  console.log('4 · differential — everything that is not Phase A\'s change is byte-for-byte the same answer');
  let OLD=null;
  try{OLD=process.env.OLD_RULES_FILE?fs.readFileSync(process.env.OLD_RULES_FILE,'utf8'):execSync('git show '+(process.env.BASE_REF||'47d5543')+':firestore.rules',{cwd:REPO,encoding:'utf8',maxBuffer:1<<26,stdio:['ignore','pipe','ignore']});}catch(e){OLD=null;}
  if(!OLD) console.log('  SKIP the old ruleset is unavailable (set OLD_RULES_FILE) — the differential did not run');
  else {
    const envO=await initializeTestEnvironment({projectId:'demo-hrm-old',firestore:Object.assign({rules:OLD},hostOpt())});
    const asE=(e,w)=>w==='anon'?e.unauthenticatedContext().firestore():e.authenticatedContext(w.uid,{email:w.email}).firestore();
    const seedE=(e,p,data)=>e.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),data);});
    const ok=async fn=>{try{await fn();return 'ok';}catch(e){return 'no';}};
    const personas=[AFNAN,AMMAR,MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'];
    const label=w=>w.u||'signed-out';
    // Outcomes for get / list / create / update / delete on one path, in one environment.
    async function cells(e,w,coll,id,mk,upd){
      await e.clearFirestore();
      await seedE(e,coll+'/'+id,mk(id));
      const db=()=>asE(e,w);const r=[];
      r.push(await ok(()=>getDoc(doc(db(),coll,id))));
      r.push(await ok(()=>getDocs(collection(db(),coll))));
      r.push(await ok(()=>setDoc(doc(db(),coll,id+'_new'),mk(id+'_new'))));
      r.push(await ok(()=>updateDoc(doc(db(),coll,id),upd)));
      r.push(await ok(()=>deleteDoc(doc(db(),coll,id))));
      return r.join(',');
    }
    const paths=[['employees','e1',()=>EMP(),{phone:'x'}],['payslips','s1',id=>SLIP(id),{status:'paid'}],
      ['payslips','s2',id=>SLIP(id,{status:'paid',paidVia:'cash',paidExternally:false}),{notes:'n'}]];
    let nCells=0;const diffs=[];
    for(const [coll,id,mk,upd] of paths)for(const w of personas){
      const o=await cells(envO,w,coll,id,mk,upd),n=await cells(env,w,coll,id,mk,upd);nCells+=5;
      const intended=coll==='employees'&&(w===MUSTAFA||w===ARFAT);                    // delete narrowed to owners
      const frozen=coll==='payslips'&&id==='s2'&&(w===AFNAN||w===AMMAR||w===MUSTAFA);  // Phase B: a PAID ordinary slip is no longer updatable
      if(intended){if(o!=='ok,ok,ok,ok,ok'||n!=='ok,ok,ok,ok,no')diffs.push(coll+' '+label(w)+' (intended change): old['+o+'] new['+n+']');}
      else if(frozen){if(o!=='ok,ok,ok,ok,ok'||n!=='ok,ok,ok,no,ok')diffs.push(coll+'/'+id+' '+label(w)+' (Phase B intended change): old['+o+'] new['+n+']');}
      else if(o!==n)diffs.push(coll+'/'+id+' as '+label(w)+': old['+o+'] new['+n+']');
    }
    await t('zero unintended differences across '+nCells+' (persona × path × operation) cells for employees and ordinary payslips (the two intended changes: employees delete, paid ordinary payslip update)',async()=>{if(diffs.length)throw new Error(diffs.length+' differ: '+diffs.join(' ;; '));});
    await t('the old rules had NO staff_directory block (default deny) — and had NO external-slip rule: Mustafa could create one',async()=>{
      await envO.clearFirestore();
      await assertFails(getDoc(doc(asE(envO,AFNAN),'staff_directory','e1')));
      await assertSucceeds(setDoc(doc(asE(envO,MUSTAFA),'payslips','x1'),EXT('x1','mustafa')));});
    await envO.cleanup();
  }

  await env.cleanup();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})().catch(e=>{console.error('CRASH',e);process.exit(2);});
