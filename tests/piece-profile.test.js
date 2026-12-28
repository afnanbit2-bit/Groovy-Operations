/* ───────────────────────────────────────────────────────────
   Payroll Phase E, task E4 (employee profile): the cutting master name and the reference income in js/piece-rates.js (Dec 2026).
   What this drives: the REAL js/payroll-policy.js (grade bands, ppolGradeFor / ppolGradeEffects), js/hrm.js (the employee form and its save),
   js/policy-engine-c.js, js/piece-core.js (ppieceReferenceIncome, ppieceAliasMap) and js/piece-rates.js, over the in-memory Firestore of
   tests/hrm-fake-db.js (optimistic transactions with retries, all-or-nothing commits, the role gate of the rules by path + user).
   The js/hrm.js hook is HELD (the Phase D fixer is editing hrm.js), so it is tested here by applying the SAME exact-once string edits that
   are delivered as the unified diff `phaseE-hrm-hook.diff` to a scratch copy of js/hrm.js (an anchor that moves fails by name) and loading that.
   Everything is FAKE: people ('Employee A'), slips, figures. Clock: Thursday 2026-12-10, 13:00 in Pakistan.

   Held here: the alias is trimmed / collapsed, refused over 40 characters, matched case-insensitively, and an alias shared by two ACTIVE PIECE
   people is a conflict (inactive and fixed-pay people do not count); a manager's save carries no owner-only key at all (rules 4.3) and an owner's
   carries the alias only when it changed; a piece person's save is always weekly; "Update reference income" reads the person, the slips and the
   policy from the SERVER, refuses on an offline copy, previews the Phase C grade effects, and writes in ONE transaction that re-reads the person,
   the policy and every slip used (a change anywhere since the preview is `stale`, nothing written); fewer than 4 paid weeks needs an owner value
   with a reason, 4 or more uses the average; the grade moves only when it differs and the person is active; the staff directory is synced after
   the commit and never rolls it back; the activity row holds no money.
   To run it against a scratch copy of the module with one guard removed: PRATE_FILE=<path> node tests/run.js piece-profile

   Not proven: real Firestore / SDK behaviour, the rules text (task E5), a real screen or phone, the hrm.js hook as a merged file.
   ─────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),os=require('os'),path=require('path');
const {loadApp,suite}=require('./harness');
const {makeDb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const ROOT=path.join(__dirname,'..');
const J=JSON.stringify;

const NOW=Date.UTC(2026,11,10,8,0,0);
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const MANAGER={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const PRATE_FILE=()=>process.env.PRATE_FILE?path.relative(ROOT,path.resolve(process.env.PRATE_FILE)):'js/piece-rates.js';

// The intended js/hrm.js hook, exactly as delivered in phaseE-hrm-hook.diff: [name, find, replace], each found exactly once.
const HRM_EDITS=[
['view: reference income + cutting master name',
"      ${_payTypeOf(e)==='piece'?`<div class=\"hrm-kv\"><span class=\"k\">Reference income</span><span class=\"v\">${_HRM_REF_INCOME_NOTE}</span></div>`:''}\n",
"      ${_payTypeOf(e)==='piece'?`<div class=\"hrm-kv\"><span class=\"k\">Reference income</span><span class=\"v\">${typeof ppieceReferenceViewHTML==='function'?ppieceReferenceViewHTML(e):_HRM_REF_INCOME_NOTE}</span></div>`:''}\n      ${_payTypeOf(e)==='piece'&&typeof ppieceAliasViewHTML==='function'?ppieceAliasViewHTML(e):''}\n"],
['form: reference line + alias field',
"<div id=\"ef-refincome\" style=\"font-size:13px;color:var(--muted)\">${pt==='piece'?_HRM_REF_INCOME_NOTE:''}</div></div>\n    </div>`;",
"<div id=\"ef-refincome\" style=\"font-size:13px;color:var(--muted)\">${pt==='piece'?(typeof ppieceReferenceLineText==='function'?_hrmEsc(ppieceReferenceLineText(e)):_HRM_REF_INCOME_NOTE):''}</div></div>\n      ${typeof ppieceProfileFormHTML==='function'?ppieceProfileFormHTML(e):''}\n    </div>`;"],
['form: pay type changed',
"  line.textContent=piece?_HRM_REF_INCOME_NOTE:'';\n};",
"  line.textContent=piece?_HRM_REF_INCOME_NOTE:'';\n  if(typeof ppieceProfileSync==='function')ppieceProfileSync(piece,_hrmFormEmpId);\n};"],
// anchor moved 17 Dec 2026 (699f295 put the 'Employee form checks' block between this function and hrmSaveEmployee)
['form: opened',
"  document.body.appendChild(back);\n}\n\n// Employee form checks (Ammar, 17 Dec 2026).",
"  document.body.appendChild(back);\n  if(typeof ppieceProfileSync==='function'){const _ps=document.getElementById('ef-paytype');ppieceProfileSync(!!_ps&&_ps.value==='piece',_hrmFormEmpId);}\n}\n\n// Employee form checks (Ammar, 17 Dec 2026)."],
['save: payload',
"  data.onPayroll=opEl?opEl.checked!==false:true;\n",
"  data.onPayroll=opEl?opEl.checked!==false:true;\n  // Phase E: a piece person is paid weekly; only an OWNER's save may carry the cutting master name (js/piece-rates.js, owner-only fields)\n  if(typeof ppieceProfilePayload==='function'){const _pp=ppieceProfilePayload(id);if(_pp&&_pp.error)return showToast(_pp.error,true);if(_pp&&_pp.data)Object.assign(data,_pp.data);}\n"]
];
// Two modes (8 Dec 2026, E5). Once the hook is COMMITTED, js/hrm.js already holds every replacement, so the anchors are gone and the old check
// failed for good. So: when the file under test already holds each replacement exactly once, the markers are asserted
// present exactly once each and the file is used as it stands ('already-patched'). The original behaviour (apply the five edits in memory to a
// pre-hook file) stays reachable with PIECE_HRM_PRE=<path-to-the-pre-hook-hrm.js> (for example `git show defe37e:js/hrm.js > /tmp/hrm-pre.js`).
// A file with SOME of the hook and not all of it, or an anchor that moved, is still `bad` and fails by name.
function patchedHrm(){
  const pre=process.env.PIECE_HRM_PRE;
  let t=fs.readFileSync(pre?path.resolve(pre):path.join(ROOT,'js/hrm.js'),'utf8'),bad=[];
  const cnt=(h,n)=>h.split(n).length-1;
  if(!pre){
    const done=HRM_EDITS.filter(([n,f,r])=>cnt(t,r)===1).length;   // (an anchor may survive inside its own replacement, e.g. the payload edit, so only the replacement is counted)
    if(done===HRM_EDITS.length){
      if(process.env.PIECE_HRM_PATCHED_OUT)fs.writeFileSync(process.env.PIECE_HRM_PATCHED_OUT,t);
      return{file:'js/hrm.js',text:t,mode:'already-patched'};
    }
  }
  HRM_EDITS.forEach(([n,f,r])=>{const c=cnt(t,f);if(c!==1)bad.push(n+' x'+c+(cnt(t,r)?' (its replacement is already present x'+cnt(t,r)+')':''));else t=t.replace(f,()=>r);});
  if(bad.length)return{bad};
  const file=path.join(os.tmpdir(),'piece-profile-hrm-'+process.pid+'.js');
  fs.writeFileSync(file,t);
  if(process.env.PIECE_HRM_PATCHED_OUT)fs.writeFileSync(process.env.PIECE_HRM_PATCHED_OUT,t);
  return{file:path.relative(ROOT,file),text:t,mode:'applied'};
}

const PAYGRADES=()=>({
  P1:{label:'P1',salaryMin:0,salaryMax:35000,incrementPercent:8,active:false},
  P2:{label:'P2',salaryMin:35001,salaryMax:50000,incrementPercent:10,active:false},
  P3:{label:'P3',salaryMin:50001,salaryMax:70000,incrementPercent:12,active:false},
  P4:{label:'P4',salaryMin:70001,salaryMax:100000,incrementPercent:15,active:false},
  P5:{label:'P5',salaryMin:100001,salaryMax:999999,incrementPercent:20,active:false}
});
const POLICY=()=>({workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3,
  payrollStartDate:'2026-11-01',attendanceCountsFrom:'',payDayMonthly:5,payDayFortnightlyFirst:15,payDayFortnightlySecond:5,payDayWeeklyWeekday:2,
  autoIncrementActive:false,lateCutoffActive:true,paygrades:PAYGRADES(),lastUpdatedBy:'seed',lastUpdatedAt:1});
const EMP=(id,name,x)=>Object.assign({_id:id,id,name,username:id,designation:'Tester',department:'Ops',paygrade:'P2',basicSalary:0,
  status:'active',payCycle:'weekly',payType:'piece',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0},x||{});
const strip=x=>{const c=clone(x);delete c._id;return c;};
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async()=>{for(let i=0;i<10;i++)await tick();};
const countOf=(s,re)=>(s.match(re)||[]).length;
// n paid weekly piece slips for one person, newest last week of November: gross = g (or a list)
function SLIPS(emp,n,g,start){
  const out=[];let d=Date.UTC(2026,9,5)+(start||0)*7*86400000;
  for(let i=0;i<n;i++){
    const a=new Date(d+i*7*86400000),b=new Date(d+i*7*86400000+6*86400000),f=x=>x.toISOString().slice(0,10);
    out.push({id:'s'+emp+'-'+f(a),employeeId:emp,status:'paid',cycle:'weekly',payType:'piece',periodStart:f(a),periodEnd:f(b),grossSalary:Array.isArray(g)?g[i]:g});
  }
  return out;
}

function mkApp(o){
  o=o||{};
  const emps=clone(o.employees||[EMP('eA','Employee A')]);
  const seed={};
  emps.forEach(e=>{seed['employees/'+e._id]=strip(e);});
  (o.slips||[]).forEach(r=>{seed['payslips/'+r.id]=strip(r);});
  (o.loans||[]).forEach(r=>{seed['loans/'+r.id]=strip(r);});
  seed['hrm_policies/main']=clone(o.policyDoc||POLICY());
  const user=()=>app.ctx.session.u;
  const base=hrmAllow(user);
  const allow=(op,p)=>{
    const col=p.split('/')[0],owner=['afnan','ammar'].includes(user());
    if(col==='pay_rates')return owner;
    if(col==='hrm_policies'||col==='policy_change_log')return owner;
    return base(op,p);
  };
  const db=makeDb(seed,{allow});
  const rec={activity:[],reads:[],updates:[],sync:[]};
  const api=Object.assign({},db.api,{
    getDocs:async q=>{
      rec.reads.push(q.path);
      if(o.readFails&&o.readFails.indexOf(q.path)>=0)throw new Error('network down');
      const r=await db.api.getDocs(q);
      if(o.afterRead&&o.afterRead[q.path])o.afterRead[q.path](db);
      return r;
    },
    getDoc:async r=>{
      rec.reads.push(r.path);
      if(o.readFails&&o.readFails.indexOf(r.path)>=0)throw new Error('network down');
      const s=await db.api.getDoc(r);
      if(o.cacheDocs&&o.cacheDocs.indexOf(r.path)>=0)s.metadata={fromCache:true};
      if(o.afterRead&&o.afterRead[r.path])o.afterRead[r.path](db);
      return s;
    },
    updateDoc:async(r,d)=>{rec.updates.push({path:r.path,data:clone(d)});return db.api.updateDoc(r,d);},
    // an update inside a transaction is an update of the document too
    runTransaction:(d,fn)=>db.api.runTransaction(d,tx=>fn(Object.assign({},tx,{update:(r,x)=>{rec.updates.push({path:r.path,data:clone(x)});return tx.update(r,x);}}))),
    setDoc:async(r,d)=>{rec.updates.push({path:r.path,data:clone(d),set:true});return db.api.setDoc(r,d);}
  });
  const globals=Object.assign({},api,{
    Date:fixedDate(NOW),console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:clone(o.policyDoc||POLICY()),allEmployees:emps,allPayrollRuns:[],allPayslips:[],allLoans:[],allAdvances:[],allIncrementLogs:[],
    allPolicyChanges:[],allHRMNotifs:[],monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,hrmS4DataLoaded:true,
    _payrollComputed:null,_payslipViewingId:null,_payrollMonth:'2026-12',_loanFilter:'all',_advTab:'all',
    logActivity:async(a,d)=>{rec.activity.push([a,d]);},
    _icon:()=>'',auth:{currentUser:null}
  },o.globals||{});
  if(o.passes)globals.allPasses=clone(o.passes);
  if(o.sync==='ok')globals.sdSync=async(id,emp)=>{rec.sync.push({id,emp:clone(emp),dbRef:(db.get('employees/'+id)||{}).referenceIncome});return{ok:true};};
  if(o.sync==='fail')globals.sdSync=async(id,emp)=>{rec.sync.push({id,emp:clone(emp)});return{ok:false,code:'write-failed',error:'nope'};};
  if(o.sync==='throw')globals.sdSync=async()=>{throw new Error('boom');};
  const hrmFile=o.hrmFile||'js/hrm.js';
  const files=['js/payroll-policy.js',hrmFile,'js/policy-engine-c.js'].concat(o.noCore?[]:['js/piece-core.js']).concat(o.noModule?[]:[PRATE_FILE()]);
  const app=loadApp({files,session:o.session||OWNER,currentPage:o.page||'hrm-policy',globals});
  const x={app,db,rec,F:app.ctx,w:n=>app.ctx.window[n],run:c=>app.run(c),f:n=>app.ctx[n]};
  x.set=(id,v)=>{app.el(id).value=v;};
  x.toast=()=>app.state.toasts[app.state.toasts.length-1]||'';
  x.modal=()=>app.bodyHtml('hrm-modal-back');
  x.emp=id=>db.get('employees/'+id);
  return x;
}
const OWNER_KEYS=['cutMasterAlias','referenceIncome','referenceIncomeBasis','referenceIncomeWeeks','referenceIncomeFromSlips','referenceIncomeSetAt','referenceIncomeSetBy','referenceIncomeNote'];
// the edit form's inputs, as the save reads them
function fillForm(x,v){
  const d=Object.assign({'ef-name':'Employee A','ef-username':'eA','ef-salary':'0','ef-status':'active','ef-paytype':'piece','ef-paycycle':'weekly','ef-cutalias':''},v||{});
  Object.keys(d).forEach(k=>x.set(k,d[k]));
}

module.exports=async function(){
  const s=suite('piece-profile');
  const srcRaw=fs.readFileSync(path.join(ROOT,PRATE_FILE()),'utf8');
  const code=srcRaw.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
  const P=patchedHrm();

  // ═════════════ 0. THE hrm.js HOOK ═════════════
  s.section('the js/hrm.js hook: already in the file (each marker exactly once), or every anchor found exactly once in a pre-hook file (PIECE_HRM_PRE)');
  s.ok('all '+HRM_EDITS.length+' edits are in js/hrm.js ('+(P.bad?P.bad.join('; '):P.mode)+')',!P.bad,P.bad?J(P.bad):undefined);
  if(P.bad)return s;
  s.ok('the patched file parses',(()=>{try{new Function(P.text);return true;}catch(e){return false;}})());
  s.ok('every added line that calls a ppiece function has a typeof guard for it on the same line (a build without js/piece-rates.js is untouched)',(()=>{
    const added=HRM_EDITS.map(e=>e[2].split('\n').filter(l=>!e[1].split('\n').includes(l)).join('\n')).join('\n').split('\n');
    const calls=added.filter(l=>/ppiece\w+\(/.test(l));
    return calls.length>=5&&calls.every(l=>(l.match(/ppiece\w+(?=\()/g)||[]).every(n=>l.indexOf("typeof "+n+"==='function'")>=0));
  })());

  // ═════════════ 1. THE NAME ═════════════
  s.section('the cutting master name: cleaned, 40 characters, matched case-insensitively');
  try{
    const x=mkApp();const C=x.f('ppieceAliasClean');
    s.ok('spaces collapsed and trimmed; the key is lower-case',(()=>{const r=C('  Master   B ');return r.ok&&r.alias==='Master B'&&r.key==='master b';})());
    s.ok('blank is allowed (no alias): alias "" and key ""',C('   ').ok&&C('   ').alias===''&&C('   ').key===''&&C(null).alias===''&&C(undefined).alias==='');
    s.ok('40 characters is fine, 41 is refused (never cut silently)',C('x'.repeat(40)).ok&&!C('x'.repeat(41)).ok&&C('x'.repeat(41)).code==='bad-alias');
    s.ok('the key is the core\'s ppieceKey (the same key the weekly counting uses)',(()=>{
      const k=x.f('ppieceKey'),rnd=['Master B','  mAsTeR   b ','MASTER\tB','Ali  Raza','x'.repeat(40),'Éa  ß'];
      return rnd.every(n=>{const r=C(n);return!r.ok||r.key===k(r.alias);});
    })());
    s.ok('two spellings of one name have one key (case, spaces)',C('Master B').key===C(' master   b').key&&C('MASTER B').key===C('master b').key);
    s.ok('a number or an object typed in does not throw',(()=>{try{C(42);C({});C([]);return true;}catch(e){return false;}})());

    // live matching
    const emps=[EMP('eA','Employee A',{cutMasterAlias:'Master B'}),EMP('eB','Employee B',{cutMasterAlias:'master b'}),EMP('eC','Employee C',{cutMasterAlias:'Master C'}),
      EMP('eD','Employee D',{cutMasterAlias:'Master D',status:'inactive'}),EMP('eE','Employee E',{cutMasterAlias:'Master E',payType:'fixed'}),EMP('eF','Employee F')];
    const K=x.f('ppieceAliasCheck');
    const r1=K('MASTER B','eC',emps);
    s.ok('typing a name another ACTIVE PIECE person holds is a conflict, naming both holders (eA and eB)',r1.ok&&r1.conflicts.map(c=>c.id).sort().join()==='eA,eB'&&r1.conflicts.every(c=>/Employee/.test(c.name)),J(r1));
    s.ok('the person themself is not a conflict with their own saved name',K('Master B','eA',[emps[0],emps[2]]).conflicts.length===0);
    s.ok('a name only an INACTIVE person holds is free',K('Master D','eF',emps).conflicts.length===0);
    s.ok('a name only a FIXED-pay person holds is free',K('Master E','eF',emps).conflicts.length===0);
    s.ok('an unused name has no conflict; a blank name has none',K('Master Z','eF',emps).conflicts.length===0&&K('','eF',emps).conflicts.length===0);
    s.ok('a new person (no id) is checked the same way',K('master c','',emps).conflicts.map(c=>c.id).join()==='eC');
    s.ok('a too-long name is returned as refused, not checked',!K('x'.repeat(41),'eF',emps).ok);
    s.ok('without the core the conflict list is null (unknown), never an empty "all clear", and the key still works',(()=>{
      const y=mkApp({noCore:true});const r=y.f('ppieceAliasCheck')('Master B','eC',emps);
      return r.ok&&r.conflicts===null&&r.key==='master b'&&r.passes===null;
    })());
    // passes in the last 8 weeks: Monday weeks, this one included (Mon 2026-12-07 minus 49 days = 2026-10-19)
    const gp=(d,m,x2)=>Object.assign({gpType:'fabric',cutMaster:m||'master b',date:d},x2||{});
    const passes=[gp('2026-10-19'),gp('2026-10-18'),gp('2026-12-10'),gp('2026-12-11'),gp('2026-11-20','MASTER   B'),gp('2026-11-21','Master C'),gp('2026-11-22',null,{gpType:'sale'}),{gpType:'fabric',cutMaster:'Master B',ts:Date.UTC(2026,10,30,20,0,0)}];
    const rp=K('Master B','eF',[],passes);
    s.eq('counts fabric passes using the name: the first day of the window and today count, the day before and tomorrow do not, case/spacing ignored, other masters and sales ignored, a pass with only a timestamp is dated by its Pakistan day',rp.passes,4);
    s.ok('without passes loaded the count is null (not 0)',K('Master B','eF',[],null).passes===null&&K('Master B','eF',[],undefined).passes===null);
    s.ok('the status text says what was found and never calls an unknown count zero',(()=>{
      const t=mkApp();const box='ef-cutalias-status';
      t.app.ctx.allPasses=null;t.app.ctx.allEmployees=emps;t.set('ef-cutalias','master b');
      t.w('prateAliasInput')();
      const a=t.app.el(box).textContent;
      t.app.ctx.allPasses=passes;t.w('prateAliasInput')();
      const b=t.app.el(box).textContent;
      return /not checked/.test(a)&&!/0 fabric/.test(a)&&/Another active piece person already has this name/.test(a)&&/4 fabric issues use this name in the last 8 weeks/.test(b);
    })());
  }catch(e){s.ok('name: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 2. THE FORM PAYLOAD (owner-only fields) ═════════════
  s.section('the employee form payload: owner-only keys only from an owner, only when changed; piece = weekly');
  try{
    const owner=mkApp({employees:[EMP('eA','Employee A',{cutMasterAlias:'Master B'})]});
    const pay=id=>owner.f('ppieceProfilePayload')(id);
    owner.set('ef-paytype','piece');owner.set('ef-cutalias','Master B');
    s.ok('owner, name unchanged: no owner key in the payload (an unchanged value is not sent)',!('cutMasterAlias' in pay('eA').data)&&pay('eA').data.payCycle==='weekly');
    owner.set('ef-cutalias','  Master   C ');
    s.eq('owner, changed: the cleaned name is sent',pay('eA').data.cutMasterAlias,'Master C');
    owner.set('ef-cutalias','');
    s.ok('owner clears the name: an empty string is sent (the change is real)',pay('eA').data.cutMasterAlias==='');
    owner.set('ef-cutalias','x'.repeat(41));
    s.ok('owner, too long: an error and nothing to merge',typeof pay('eA').error==='string'&&!pay('eA').data);
    owner.set('ef-cutalias','Master N');
    s.eq('a NEW person (no id) with a name: it is sent',owner.f('ppieceProfilePayload')('').data.cutMasterAlias,'Master N');
    owner.set('ef-cutalias','');
    s.ok('a NEW person with no name: nothing is sent',!('cutMasterAlias' in owner.f('ppieceProfilePayload')('').data));
    owner.set('ef-paytype','fixed');owner.set('ef-cutalias','');
    s.ok('a fixed-pay person: no payCycle is forced',!('payCycle' in pay('eA').data));
    owner.set('ef-paytype','piece');

    const mgr=mkApp({session:MANAGER,employees:[EMP('eA','Employee A',{cutMasterAlias:'Master B'})]});
    mgr.set('ef-paytype','piece');mgr.set('ef-cutalias','Master Z');
    const pm=mgr.f('ppieceProfilePayload')('eA');
    s.ok('Mustafa: a changed name is NOT sent, whatever the input says (rules 4.3)',!('cutMasterAlias' in pm.data)&&!pm.error);
    s.ok('Mustafa: no owner-only key of any kind in the payload',OWNER_KEYS.every(k=>!(k in pm.data)));
    s.eq('but a piece person is still forced to weekly for him',pm.data.payCycle,'weekly');
    const arf=mkApp({session:{uid:'u9',name:'Arfat',u:'arfat',role:'manager',email:'arfat@groovy.op'}});
    arf.set('ef-cutalias','Master Z');
    s.ok('Arfat (manager, not in the owner list): no alias either',!('cutMasterAlias' in arf.f('ppieceProfilePayload')('eA').data));
    s.eq('ppiecePayCycle: piece is weekly, anything else keeps its cycle',owner.f('ppiecePayCycle')('piece','monthly')+'|'+owner.f('ppiecePayCycle')('fixed','monthly'),'weekly|monthly');
  }catch(e){s.ok('payload: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 3. THE FORM AND THE VIEW ═════════════
  s.section('the form and the profile view');
  try{
    const o=mkApp({employees:[EMP('eA','Employee A',{cutMasterAlias:'Master B'})]});
    const h=o.f('ppieceProfileFormHTML')(o.app.ctx.allEmployees[0]);
    s.ok('owner: an input holding the name, a status line, the 40-character limit',/id="ef-cutalias"/.test(h)&&/value="Master B"/.test(h)&&/maxlength="40"/.test(h)&&/id="ef-cutalias-status"/.test(h)&&/oninput="window\.prateAliasInput\(\)"/.test(h));
    const m=mkApp({session:MANAGER,employees:[EMP('eA','Employee A',{cutMasterAlias:'Master B'})]});
    const hm=m.f('ppieceProfileFormHTML')(m.app.ctx.allEmployees[0]);
    s.ok('Mustafa: the name is read-only text with "Only an owner can change this", and there is NO input to send',/Master B/.test(hm)&&/Only an owner can change this/.test(hm)&&!/id="ef-cutalias"/.test(hm)&&!/<input/.test(hm));
    s.ok('hidden when the person is not piece, shown when they are',/id="ef-cutalias-wrap"[^>]*display:none/.test(o.f('ppieceProfileFormHTML')(EMP('eX','X',{payType:'fixed'})))&&!/id="ef-cutalias-wrap"[^>]*display:none/.test(h));
    const bad='"><img src=x onerror=alert(1)>';
    const hb=o.f('ppieceProfileFormHTML')(EMP('eX','X',{cutMasterAlias:bad}));
    s.ok('a hostile stored name cannot leave the attribute',!/<img/.test(hb)&&/&quot;&gt;&lt;img/.test(hb));
    s.ok('the view row escapes it too',!/<img/.test(o.f('ppieceAliasViewHTML')(EMP('eX','X',{cutMasterAlias:bad}))));
    s.ok('the view row shows — when there is none',/—/.test(o.f('ppieceAliasViewHTML')(EMP('eX','X'))));

    // ppieceProfileSync: weekly forced, previous cycle restored
    o.set('ef-paycycle','monthly');o.f('ppieceProfileSync')(true,'eA');
    s.ok('piece: the cycle select is forced to weekly and disabled, the name field is shown',o.app.el('ef-paycycle').value==='weekly'&&o.app.el('ef-paycycle').disabled===true&&o.app.el('ef-cutalias-wrap').style.display==='');
    o.f('ppieceProfileSync')(false,'eA');
    s.ok('back to fixed: the cycle select is enabled again with the cycle it had (monthly), the name field is hidden',o.app.el('ef-paycycle').value==='monthly'&&o.app.el('ef-paycycle').disabled===false&&o.app.el('ef-cutalias-wrap').style.display==='none');
    o.f('ppieceProfileSync')(true,'eA');o.f('ppieceProfileSync')(true,'eA');o.f('ppieceProfileSync')(false,'eA');
    s.eq('repeated syncs do not lose the original cycle',o.app.el('ef-paycycle').value,'monthly');
  }catch(e){s.ok('form: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 4. THE SAVE THROUGH THE REAL hrm.js (patched) ═════════════
  s.section('the real employee save with the hook: what is written, for an owner and for Mustafa');
  try{
    const run=async(sess,emp,form,extra)=>{
      const x=mkApp(Object.assign({hrmFile:P.file,session:sess,employees:[emp||EMP('eA','Employee A',{cutMasterAlias:'Master B',payCycle:'monthly'})]},extra||{}));
      x.w('hrmEditEmployee')('eA');
      fillForm(x,form);
      await x.w('hrmSaveEmployee')('eA');
      return x;
    };
    // the form opened through the hook
    const f=mkApp({hrmFile:P.file});f.set('ef-paytype','piece');f.w('hrmEditEmployee')('eA');
    s.ok('the form shows the cutting master name field and the reference line from the module',/id="ef-cutalias"/.test(f.modal())&&/id="ef-refincome"/.test(f.modal())&&/Not set yet/.test(f.modal())&&!/coming later/.test(f.modal()));
    s.ok('opening it with pay type piece forced the cycle to weekly and disabled the select',f.app.el('ef-paycycle').value==='weekly'&&f.app.el('ef-paycycle').disabled===true);
    const g=mkApp({hrmFile:P.file,noModule:true});g.w('hrmEditEmployee')('eA');
    s.ok('without the module the form is the old one (the "coming later" line, no name field)',/coming later/.test(g.modal())&&!/ef-cutalias/.test(g.modal()));

    const a=await run(OWNER,null,{'ef-cutalias':'Master C'});
    s.ok('owner changes the name: ONE update, carrying cutMasterAlias and weekly',a.rec.updates.length===1&&a.rec.updates[0].data.cutMasterAlias==='Master C'&&a.rec.updates[0].data.payCycle==='weekly',J(a.rec.updates.map(u=>Object.keys(u.data))));
    s.ok('it was stored; memory follows',a.emp('eA').cutMasterAlias==='Master C'&&a.app.ctx.allEmployees[0].cutMasterAlias==='Master C'&&/Employee updated/.test(a.toast()),J([a.emp('eA').cutMasterAlias,a.app.ctx.allEmployees[0].cutMasterAlias,a.toast()]));
    const b=await run(OWNER,null,{'ef-cutalias':'Master B'});
    s.ok('owner leaves the name alone: the update carries NO owner-only key',b.rec.updates.length===1&&OWNER_KEYS.every(k=>!(k in b.rec.updates[0].data)),J(Object.keys(b.rec.updates[0].data)));
    const c=await run(MANAGER,null,{'ef-cutalias':'Master Z'});
    s.ok('Mustafa tries to type a new name: the update carries NO owner-only key and the stored name is unchanged',c.rec.updates.length===1&&OWNER_KEYS.every(k=>!(k in c.rec.updates[0].data))&&c.emp('eA').cutMasterAlias==='Master B',J(Object.keys(c.rec.updates[0].data)));
    s.eq('and Mustafa\'s piece person is stored weekly (was monthly)',c.emp('eA').payCycle,'weekly');
    const d=await run(OWNER,null,{'ef-cutalias':'y'.repeat(41)});
    s.ok('a name over 40 characters: the save is refused with a toast and nothing is written',d.rec.updates.length===0&&/40 characters/.test(d.toast()),d.toast());
    const e2=await run(OWNER,null,{'ef-cutalias':''});
    s.ok('the owner clears the name: stored as an empty string (no alias)',e2.emp('eA').cutMasterAlias==='');
    // a fixed-pay person: the save is exactly what it was without the hook
    const fixedEmp=EMP('eA','Employee A',{payType:'fixed',payCycle:'monthly',basicSalary:30000,paygrade:'P1'});
    const withHook=await run(OWNER,fixedEmp,{'ef-paytype':'fixed','ef-paycycle':'monthly','ef-salary':'30000'});
    const orig=mkApp({noModule:true,employees:[clone(fixedEmp)]});orig.w('hrmEditEmployee')('eA');fillForm(orig,{'ef-paytype':'fixed','ef-paycycle':'monthly','ef-salary':'30000'});await orig.w('hrmSaveEmployee')('eA');
    s.ok('a fixed-pay person\'s save with the module is byte-identical to the unpatched hrm.js without it',J(withHook.rec.updates[0].data)===J(orig.rec.updates[0].data),J(withHook.rec.updates[0].data)+' vs '+J(orig.rec.updates[0].data));
    // a new piece person
    const nx=mkApp({hrmFile:P.file,employees:[]});nx.w('hrmAddEmployee')();fillForm(nx,{'ef-name':'Employee N','ef-username':'eN','ef-paycycle':'monthly','ef-cutalias':'Master N'});
    await nx.w('hrmSaveEmployee')('');
    const created=nx.rec.updates.find(u=>u.set);
    s.ok('a NEW piece person is created weekly with the name',created&&created.data.cutMasterAlias==='Master N'&&created.data.payCycle==='weekly'&&created.data.payType==='piece',J(created&&created.data));
    // a manager creating one
    const nm=mkApp({hrmFile:P.file,employees:[],session:MANAGER});nm.w('hrmAddEmployee')();fillForm(nm,{'ef-name':'Employee N','ef-username':'eN','ef-cutalias':'Master N'});
    await nm.w('hrmSaveEmployee')('');
    const cm=nm.rec.updates.find(u=>u.set);
    s.ok('a manager creating a piece person: weekly, and NO alias key',cm&&!('cutMasterAlias' in cm.data)&&cm.data.payCycle==='weekly');
    // the view
    const v=mkApp({hrmFile:P.file,employees:[EMP('eA','Employee A',{cutMasterAlias:'Master B',referenceIncome:52000,referenceIncomeBasis:'auto8',referenceIncomeSetAt:NOW})]});
    v.w('hrmViewEmployee')&&v.w('hrmViewEmployee')('eA');
    const vh=v.app.bodyHtml('hrm-modal-back');
    s.ok('the profile view shows the stored reference income with its basis and an Update button for an owner, and the name',/PKR 52,000 a month/.test(vh)&&/average of the last 8 paid weeks/.test(vh)&&/prateRefOpen\('eA'\)/.test(vh)&&/Cutting master name/.test(vh)&&/Master B/.test(vh),vh.slice(0,200));
    const vm=mkApp({hrmFile:P.file,session:MANAGER,employees:[EMP('eA','Employee A',{cutMasterAlias:'Master B',referenceIncome:52000,referenceIncomeBasis:'auto8',referenceIncomeSetAt:NOW})]});
    vm.w('hrmViewEmployee')('eA');
    s.ok('Mustafa sees the figure but no Update button',/PKR 52,000 a month/.test(vm.app.bodyHtml('hrm-modal-back'))&&!/prateRefOpen/.test(vm.app.bodyHtml('hrm-modal-back')));
  }catch(e){s.ok('save: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 5. REFERENCE INCOME: STATUS (pure) ═════════════
  s.section('reference income: stored, derived, out of date, needs an owner');
  try{
    const x=mkApp();const St=x.f('ppieceReferenceStatus');
    const e0=EMP('eA','Employee A');
    const none=St(e0,SLIPS('eA',3,12000));
    s.ok('3 paid weeks: nothing derived, an owner must type a value',none.ok&&none.needsOwner&&none.derived.amount===null&&none.derived.weeks===3&&!none.outOfDate);
    const four=St(e0,SLIPS('eA',4,12000));
    s.ok('4 paid weeks: Rs 12,000 a week = Rs 52,000 a month, basis auto, not yet stored so out of date',four.derived.amount===52000&&four.derived.basis==='auto'&&four.outOfDate&&!four.needsOwner);
    const eight=St(EMP('eA','Employee A',{referenceIncome:52000}),SLIPS('eA',8,12000));
    s.ok('8 paid weeks, stored figure equal: not out of date',eight.derived.basis==='auto8'&&!eight.outOfDate&&eight.stored.amount===52000);
    const old=St(EMP('eA','Employee A',{referenceIncome:40000}),SLIPS('eA',8,12000));
    s.ok('stored 40,000 against a derived 52,000: out of date (the Due list line)',old.outOfDate&&old.derived.amount===52000);
    s.ok('only the newest 8 paid weeks count; draft, fixed and monthly slips are ignored',(()=>{
      const sl=SLIPS('eA',10,[100,100,12000,12000,12000,12000,12000,12000,12000,12000]);
      sl.push(Object.assign({},SLIPS('eA',1,999999,20)[0],{status:'draft',id:'d1'}),Object.assign({},SLIPS('eA',1,999999,21)[0],{payType:'fixed',id:'d2'}),Object.assign({},SLIPS('eA',1,999999,22)[0],{cycle:'monthly',id:'d3'}));
      return St(e0,sl).derived.amount===52000&&St(e0,sl).derived.weeks===8;
    })());
    s.ok('stored figures are read safely (a string, a float, a negative are "not set")',[ '52000',52000.5,-1,null,undefined,0].every(v=>x.f('ppieceReferenceStored')({referenceIncome:v}).amount===null));
    s.eq('the line text for none / auto8 / owner',x.f('ppieceReferenceLineText')(EMP('a','a'))+'|'+x.f('ppieceReferenceLineText')(EMP('a','a',{referenceIncome:52000,referenceIncomeBasis:'auto8',referenceIncomeSetAt:NOW})).replace(/, set.*/,'')+'|'+x.f('ppieceReferenceLineText')(EMP('a','a',{referenceIncome:30000,referenceIncomeBasis:'owner',referenceIncomeNote:'new starter',referenceIncomeSetAt:NOW})).replace(/, set.*/,''),
      'Not set yet. It is worked out from paid weekly piece payslips (at least 4 weeks), or typed by an owner.|PKR 52,000 a month — the average of the last 8 paid weeks|PKR 30,000 a month — typed by an owner (new starter)');
    s.ok('without the core the status says it could not be worked out (ok false), never a made-up figure',(()=>{const y=mkApp();y.run('ppieceReferenceIncome=undefined');const r=y.f('ppieceReferenceStatus')(e0,SLIPS('eA',8,12000));return!r.ok&&r.derived===null;})());
  }catch(e){s.ok('status: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 6. THE PREVIEW ═════════════
  s.section('the preview: server reads, the Phase C grade effects, a signature');
  try{
    const slips=SLIPS('eA',8,12000);
    const x=mkApp({slips,loans:[{id:'l1',employeeId:'eA',status:'active',calcInstallment:99999}]});
    const pv=await x.f('ppieceReferencePreview')('eA');
    s.ok('an owner previews the average: Rs 52,000, 8 weeks, basis auto8, grade P2 -> P3',pv.ok&&pv.amount===52000&&pv.basis==='auto8'&&pv.weeks===8&&pv.from==='P2'&&pv.to==='P3'&&pv.gradeChanges&&pv.mode==='auto',J(pv));
    s.ok('it carries the slips used (the newest 8, newest first), the stored (none) and the derived value',pv.slipIds.length===8&&pv.slipIds[0]>pv.slipIds[7]&&pv.stored.amount===null&&pv.derived.amount===52000);
    s.ok('the effects are the Phase C ones: loan limit, cap and discount before and after (P3 row, 2 x basis)',pv.effectsAfter.loanLimitAfter===104000&&pv.effectsAfter.discountAfter===20&&pv.effectsBefore.loanLimitBefore===null,J([pv.effectsBefore,pv.effectsAfter]));
    s.ok('an active loan over the new cap is flagged (from the loans read)',pv.effectsAfter.activeLoanOverCap===true&&pv.loansRead===true);
    s.ok('the reads were the person, the payslips of THAT person, the policy and the loans, all from the server',J(x.rec.reads.slice().sort())===J(['employees/eA','hrm_policies/main','loans','payslips'].sort()),J(x.rec.reads));
    s.eq('previewing wrote nothing',x.db.log.writes.length+x.db.log.plain.length,0);
    const pv2=await x.f('ppieceReferencePreview')('eA');
    s.eq('the same data gives the same signature',pv2.signature,pv.signature);

    // the soft read
    const sl=mkApp({slips,readFails:['loans']});
    const ps=await sl.f('ppieceReferencePreview')('eA');
    s.ok('a failed LOANS read does not stop the preview, it says the loan warnings are missing',ps.ok&&ps.loansRead===false);
    // refusals
    const mg=mkApp({slips,session:MANAGER});
    const pm=await mg.f('ppieceReferencePreview')('eA');
    s.ok('Mustafa: forbidden, no read',!pm.ok&&pm.code==='forbidden'&&mg.rec.reads.length===0);
    const fc=mkApp({slips});fc.db.fail.fromCache=true;
    s.ok('payslips answered from this device\'s copy: unread',(await fc.f('ppieceReferencePreview')('eA')).code==='unread');
    const cd=mkApp({slips,cacheDocs:['employees/eA']});
    s.ok('the employee answered from this device\'s copy: unread',(await cd.f('ppieceReferencePreview')('eA')).code==='unread');
    const cp=mkApp({slips,cacheDocs:['hrm_policies/main']});
    s.ok('the policy from this device\'s copy: unread',(await cp.f('ppieceReferencePreview')('eA')).code==='unread');
    s.ok('a read that fails is unread (never a throw)',(await mkApp({slips,readFails:['payslips']}).f('ppieceReferencePreview')('eA')).code==='unread');
    s.ok('a person that does not exist / a bad id is missing',(await x.f('ppieceReferencePreview')('nobody')).code==='missing'&&(await x.f('ppieceReferencePreview')('a/b')).code==='missing');
    const fx=mkApp({employees:[EMP('eA','Employee A',{payType:'fixed'})],slips});
    s.ok('a fixed-pay person is refused: not-piece',(await fx.f('ppieceReferencePreview')('eA')).code==='not-piece');
    // fewer than 4 weeks
    const few=mkApp({slips:SLIPS('eA',3,12000)});
    const pf=await few.f('ppieceReferencePreview')('eA');
    s.ok('3 paid weeks: the preview asks for an amount (needsAmount) and has nothing to sign',pf.ok&&pf.needsAmount===true&&pf.mode==='owner'&&pf.needsOwner&&!pf.signature);
    const forcedAuto=await few.f('ppieceReferencePreview')('eA',{mode:'auto'});
    s.ok('asking for the average with 3 weeks is refused (need-owner)',!forcedAuto.ok&&forcedAuto.code==='need-owner');
    const forcedOwner=await x.f('ppieceReferencePreview')('eA',{mode:'owner'});
    s.ok('asking to type a value when 8 weeks exist is refused (use-auto)',!forcedOwner.ok&&forcedOwner.code==='use-auto');
    const typed=await few.f('ppieceReferencePreview')('eA',{mode:'owner',amount:'45000'});
    s.ok('a typed value previews: Rs 45,000 -> grade P2 (no move from P2), basis owner, 0 weeks, no slips',typed.ok&&typed.amount===45000&&typed.basis==='owner'&&typed.weeks===0&&typed.slipIds.length===0&&typed.to==='P2'&&!typed.gradeChanges&&!!typed.signature,J(typed));
    const badAmt=async v=>(await few.f('ppieceReferencePreview')('eA',{mode:'owner',amount:v})).code;
    s.eq('typed amounts that are refused: 0, -5, 12.5, 1e5, "abc", "12 000", 10000001, NaN',[await badAmt('0'),await badAmt('-5'),await badAmt('12.5'),await badAmt('1e5'),await badAmt('abc'),await badAmt('12 000'),await badAmt(10000001),await badAmt(NaN)].join(','),
      'bad-amount,bad-amount,bad-amount,bad-amount,bad-amount,bad-amount,bad-amount,bad-amount');
    s.ok('10,000,000 and 1 are the limits that pass',(await few.f('ppieceReferencePreview')('eA',{mode:'owner',amount:'10000000'})).ok&&(await few.f('ppieceReferencePreview')('eA',{mode:'owner',amount:1})).ok);
    // an inactive person: the amount previews but the grade does not move
    const ia=mkApp({employees:[EMP('eA','Employee A',{status:'inactive'})],slips});
    const pi=await ia.f('ppieceReferencePreview')('eA');
    s.ok('an inactive person: the figure previews, the grade stays P2',pi.ok&&pi.amount===52000&&pi.to==='P2'&&!pi.gradeChanges);
    const noMove=mkApp({employees:[EMP('eA','Employee A',{paygrade:'P3'})],slips});
    s.ok('a person already in the right grade: no grade change',!(await noMove.f('ppieceReferencePreview')('eA')).gradeChanges);
  }catch(e){s.ok('preview: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 7. APPLY ═════════════
  s.section('apply: ONE transaction, the reference fields (+ the grade when it moves), re-reading everything');
  try{
    const slips=SLIPS('eA',8,12000);
    const fresh=(o)=>mkApp(Object.assign({slips:clone(slips),sync:'ok'},o||{}));
    const x=fresh();
    const pv=await x.f('ppieceReferencePreview')('eA');
    const r=await x.f('ppieceReferenceApply')({employeeId:'eA',mode:'auto',expect:pv.signature});
    s.ok('an owner applies the average',r.ok&&r.amount===52000&&r.basis==='auto8'&&r.weeks===8&&r.gradeChanged&&r.from==='P2'&&r.to==='P3'&&r.synced,J(r));
    const e=x.emp('eA');
    s.ok('stored: the reference fields, with who and when and an empty note',e.referenceIncome===52000&&e.referenceIncomeBasis==='auto8'&&e.referenceIncomeWeeks===8&&e.referenceIncomeSetAt===NOW&&e.referenceIncomeSetBy==='afnan'&&e.referenceIncomeNote==='',J(e));
    s.ok('stored: the slips used, the newest 8',J(e.referenceIncomeFromSlips)===J(pv.slipIds)&&e.referenceIncomeFromSlips.length===8);
    s.ok('stored: the Phase C grade fields, basis reference',e.paygrade==='P3'&&e.paygradeBasis==='reference'&&e.paygradeFrom==='P2'&&e.paygradeSetAt===NOW&&e.paygradeSetBy==='afnan');
    s.eq('exactly ONE write, an update of employees/eA, in one transaction',x.db.log.writes.map(w=>w.op+' '+w.path).join(',')+'|'+x.db.log.txCommits,'update employees/eA|1');
    const keys=Object.keys(x.db.log.writes[0].data).sort();
    s.ok('its keys are exactly the owner keys (minus the name) + updatedAt + the five grade keys',J(keys)===J(OWNER_KEYS.filter(k=>k!=='cutMasterAlias').concat(['updatedAt','paygrade','paygradeBasis','paygradeFrom','paygradeSetAt','paygradeSetBy']).sort()),J(keys));
    s.ok('no salary, loan, payslip, policy or advance was written',x.db.log.writes.every(w=>w.path==='employees/eA')&&!('basicSalary' in x.db.log.writes[0].data));
    s.ok('memory follows (the employee list the page holds)',x.app.ctx.allEmployees[0].referenceIncome===52000&&x.app.ctx.allEmployees[0].paygrade==='P3');
    s.ok('the staff directory was synced AFTER the commit, with the new grade',x.rec.sync.length===1&&x.rec.sync[0].id==='eA'&&x.rec.sync[0].emp.paygrade==='P3'&&x.rec.sync[0].dbRef===52000);
    s.ok('one activity row: names the person, basis, weeks and the grade move, and holds no money',x.rec.activity.length===1&&x.rec.activity[0][0]==='Reference income updated'&&/Employee A/.test(x.rec.activity[0][1])&&/auto8, 8 weeks/.test(x.rec.activity[0][1])&&/P2 → P3/.test(x.rec.activity[0][1])&&!/52000|52,000|12000/.test(x.rec.activity[0][1]),J(x.rec.activity));
    const st2=x.f('ppieceReferenceStatus')(x.app.ctx.allEmployees[0],slips);
    s.ok('after the update the stored figure equals the derived one (not out of date)',!st2.outOfDate);
    const again=await x.f('ppieceReferenceApply')({employeeId:'eA',mode:'auto',expect:pv.signature});
    s.ok('a second apply of the same preview is stale and writes nothing',!again.ok&&again.code==='stale'&&x.db.log.writes.length===1,J(again));

    // no grade change: only the reference fields
    const ng=fresh({employees:[EMP('eA','Employee A',{paygrade:'P3'})]});
    const pg=await ng.f('ppieceReferencePreview')('eA');
    const rg=await ng.f('ppieceReferenceApply')({employeeId:'eA',mode:'auto',expect:pg.signature});
    s.ok('already P3: the grade fields are NOT written',rg.ok&&!rg.gradeChanged&&!('paygrade' in ng.db.log.writes[0].data)&&!('paygradeSetAt' in ng.db.log.writes[0].data)&&ng.emp('eA').referenceIncome===52000);
    // inactive
    const ia=fresh({employees:[EMP('eA','Employee A',{status:'inactive'})]});
    const pi=await ia.f('ppieceReferencePreview')('eA');
    const ri=await ia.f('ppieceReferenceApply')({employeeId:'eA',mode:'auto',expect:pi.signature});
    s.ok('an inactive person: the figure is stored, the grade is left alone',ri.ok&&!ri.gradeChanged&&ia.emp('eA').paygrade==='P2'&&ia.emp('eA').referenceIncome===52000);

    // owner typed
    const few=mkApp({slips:SLIPS('eA',3,12000),sync:'ok'});
    const p3=await few.f('ppieceReferencePreview')('eA',{mode:'owner',amount:'60000'});
    const noReason=await few.f('ppieceReferenceApply')({employeeId:'eA',mode:'owner',amount:60000,expect:p3.signature});
    s.ok('a typed value needs a reason: refused, nothing read or written',!noReason.ok&&noReason.code==='reason'&&few.db.log.writes.length===0);
    const long=await few.f('ppieceReferenceApply')({employeeId:'eA',mode:'owner',amount:60000,reason:'x'.repeat(301),expect:p3.signature});
    s.eq('a reason over 300 characters is refused',long.code,'reason');
    const rt=await few.f('ppieceReferenceApply')({employeeId:'eA',mode:'owner',amount:60000,reason:'  new   starter, 2 weeks of work ',expect:p3.signature});
    const et=few.emp('eA');
    s.ok('typed: basis owner, 0 weeks, no slips, the reason stored as the note, grade P2 -> P3',rt.ok&&et.referenceIncome===60000&&et.referenceIncomeBasis==='owner'&&et.referenceIncomeWeeks===0&&et.referenceIncomeFromSlips.length===0&&et.referenceIncomeNote==='new starter, 2 weeks of work'&&et.paygrade==='P3',J(et));
    const wrongAmt=await few.f('ppieceReferenceApply')({employeeId:'eA',mode:'owner',amount:70000,reason:'x',expect:p3.signature});
    s.ok('applying a different amount than the one previewed is stale',!wrongAmt.ok&&wrongAmt.code==='stale');
    // typed value then the average: the note is cleared
    const mix=mkApp({slips:SLIPS('eA',8,12000),employees:[EMP('eA','Employee A',{referenceIncome:30000,referenceIncomeBasis:'owner',referenceIncomeNote:'old note'})]});
    const pmx=await mix.f('ppieceReferencePreview')('eA');
    await mix.f('ppieceReferenceApply')({employeeId:'eA',mode:'auto',expect:pmx.signature});
    s.ok('the average replaces a typed value and clears its note',mix.emp('eA').referenceIncome===52000&&mix.emp('eA').referenceIncomeNote===''&&mix.emp('eA').referenceIncomeBasis==='auto8');
    const useAuto=await x.f('ppieceReferenceApply')({employeeId:'eA',mode:'owner',amount:1000,reason:'x',expect:'rf1:x'});
    s.ok('typing a value when enough weeks exist is refused (use-auto)',!useAuto.ok&&useAuto.code==='use-auto');
    const needOwner=await few.f('ppieceReferenceApply')({employeeId:'eA',mode:'auto',expect:'rf1:x'});
    s.ok('using the average with 3 weeks is refused (need-owner)',!needOwner.ok&&needOwner.code==='need-owner');
    const typedBad=await few.f('ppieceReferenceApply')({employeeId:'eA',mode:'owner',amount:'0',reason:'x',expect:'rf1:x'});
    s.eq('a typed 0 is refused (bad-amount)',typedBad.code,'bad-amount');
  }catch(e){s.ok('apply: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 8. STALE: everything is re-read ═════════════
  s.section('stale: a change anywhere since the preview is refused, nothing written');
  try{
    const slips=SLIPS('eA',8,12000);
    const stale=async(label,mut,codes)=>{
      const x=mkApp({slips:clone(slips)});
      const pv=await x.f('ppieceReferencePreview')('eA');
      mut(x);
      const r=await x.f('ppieceReferenceApply')({employeeId:'eA',mode:'auto',expect:pv.signature});
      s.ok(label+' -> '+(codes||['stale']).join(' or ')+', nothing written',!r.ok&&(codes||['stale']).indexOf(r.code)>=0&&x.db.log.writes.length===0&&x.emp('eA').referenceIncomeFromSlips===undefined&&x.emp('eA').referenceIncomeBasis===undefined,J(r));
      return x;
    };
    const lastId=slips[7].id;
    await stale('a used slip\'s gross was edited',x=>x.db.put('payslips/'+lastId,Object.assign({},x.db.get('payslips/'+lastId),{grossSalary:13000})));
    await stale('a used slip was un-paid',x=>x.db.put('payslips/'+lastId,Object.assign({},x.db.get('payslips/'+lastId),{status:'draft'})));
    await stale('a newer paid week appeared',x=>x.db.put('payslips/new1',{id:'new1',employeeId:'eA',status:'paid',cycle:'weekly',payType:'piece',periodStart:'2026-12-07',periodEnd:'2026-12-13',grossSalary:12000}));
    await stale('the person\'s pay type changed',x=>x.db.put('employees/eA',Object.assign({},x.db.get('employees/eA'),{payType:'fixed'})),['not-piece']);
    await stale('the person\'s grade changed (another owner)',x=>x.db.put('employees/eA',Object.assign({},x.db.get('employees/eA'),{paygrade:'P4'})));
    await stale('the person was made inactive',x=>x.db.put('employees/eA',Object.assign({},x.db.get('employees/eA'),{status:'inactive'})));
    await stale('the grade bands moved',x=>{const p=x.db.get('hrm_policies/main');p.paygrades.P2.salaryMax=45000;p.paygrades.P3.salaryMin=45001;x.db.put('hrm_policies/main',p);});
    await stale('the reference income was set by someone else',x=>x.db.put('employees/eA',Object.assign({},x.db.get('employees/eA'),{referenceIncome:50000,referenceIncomeSetAt:1})));
    // in-transaction: a change AFTER apply's own server reads, before the commit
    const mid=async(label,path,mut)=>{
      let fired=false;
      const x=mkApp({slips:clone(slips),afterRead:{loans:db=>{if(fired)return;fired=true;mut(db);}}});
      // the preview also reads loans: let it pass, arm the change for the APPLY's read
      fired=true;
      const pv=await x.f('ppieceReferencePreview')('eA');
      fired=false;
      const r=await x.f('ppieceReferenceApply')({employeeId:'eA',mode:'auto',expect:pv.signature});
      s.ok(label+': changed between the reads and the commit -> the transaction refuses (stale), nothing written',!r.ok&&r.code==='stale'&&x.db.log.writes.length===0&&x.emp('eA').referenceIncome===undefined,J(r));
    };
    await mid('a used slip edited','payslips',db=>db.put('payslips/'+lastId,Object.assign({},db.get('payslips/'+lastId),{grossSalary:1})));
    await mid('the person edited','employees',db=>db.put('employees/eA',Object.assign({},db.get('employees/eA'),{basicSalary:777})));
    await mid('the bands moved','hrm_policies',db=>{const p=db.get('hrm_policies/main');p.paygrades.P3.salaryMax=65000;p.paygrades.P4.salaryMin=65001;db.put('hrm_policies/main',p);});
    // a refused or absent preview
    const x=mkApp({slips:clone(slips)});
    s.eq('no expect: invalid, nothing read',(await x.f('ppieceReferenceApply')({employeeId:'eA',mode:'auto'})).code+'|'+x.rec.reads.length,'invalid|0');
    s.eq('an unknown mode is invalid',(await x.f('ppieceReferenceApply')({employeeId:'eA',mode:'both',expect:'x'})).code,'invalid');
    s.ok('junk args never throw',await(async()=>{try{for(const a of [null,undefined,42,'x',[],{}])await x.f('ppieceReferenceApply')(a);return true;}catch(e){return false;}})());
    const xs=mkApp({slips:clone(slips),session:MANAGER});
    const rm=await xs.f('ppieceReferenceApply')({employeeId:'eA',mode:'auto',expect:'x'});
    s.ok('Mustafa: forbidden, nothing read or written',!rm.ok&&rm.code==='forbidden'&&xs.rec.reads.length===0&&xs.db.log.writes.length===0);
    const off=mkApp({slips:clone(slips),globals:{navigator:{onLine:false}}});
    s.eq('offline is refused out loud, nothing read',(await off.f('ppieceReferenceApply')({employeeId:'eA',mode:'auto',expect:'x'})).code+'|'+off.rec.reads.length,'offline|0');
    const fc=mkApp({slips:clone(slips)});
    const pvf=await fc.f('ppieceReferencePreview')('eA');
    fc.db.fail.fromCache=true;
    const rf=await fc.f('ppieceReferenceApply')({employeeId:'eA',mode:'auto',expect:pvf.signature});
    s.ok('payslips answered from this device\'s copy at apply time: unread, nothing written',!rf.ok&&rf.code==='unread'&&fc.db.log.writes.length===0);
    // two applies at once
    const dbl=mkApp({slips:clone(slips),sync:'ok'});
    const pvd=await dbl.f('ppieceReferencePreview')('eA');
    const [a1,a2]=await Promise.all([dbl.f('ppieceReferenceApply')({employeeId:'eA',mode:'auto',expect:pvd.signature}),dbl.f('ppieceReferenceApply')({employeeId:'eA',mode:'auto',expect:pvd.signature})]);
    s.ok('two applies at once: one saves, the other is busy; one write',[a1,a2].filter(r=>r.ok).length===1&&[a1,a2].some(r=>r.code==='busy')&&dbl.db.log.writes.length===1,J([a1.code,a2.code]));
    // a rules refusal
    const gate=mkApp({slips:clone(slips),session:MANAGER});gate.run('_canEditPolicy=function(){return true;}');gate.app.ctx.hrmAllow=null;
    const pvg=await gate.f('ppieceReferencePreview')('eA');
    const rgate=await gate.f('ppieceReferenceApply')({employeeId:'eA',mode:'auto',expect:pvg.signature});
    s.ok('the database refusing an employee write for the owner-only fields would come back as `permission`; here the rules simulation lets Mustafa write employees, so the write lands (the OWNER-key refusal is the emulator\'s, task E5)',rgate.ok||rgate.code==='permission');
  }catch(e){s.ok('stale: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 9. SYNC AND SIDE EFFECTS ═════════════
  s.section('after the commit: the staff directory, memory, the activity log — none can undo it');
  try{
    const slips=SLIPS('eA',8,12000);
    for(const mode of ['fail','throw']){
      const x=mkApp({slips:clone(slips),sync:mode});
      const pv=await x.f('ppieceReferencePreview')('eA');
      const r=await x.f('ppieceReferenceApply')({employeeId:'eA',mode:'auto',expect:pv.signature});
      s.ok('a '+mode+'ing staff-directory sync does not roll the update back; the result says it',r.ok&&r.syncFailed===true&&r.synced===false&&x.emp('eA').referenceIncome===52000,J(r));
    }
    const none=mkApp({slips:clone(slips)});
    const pvn=await none.f('ppieceReferencePreview')('eA');
    const rn=await none.f('ppieceReferenceApply')({employeeId:'eA',mode:'auto',expect:pvn.signature});
    s.ok('a build without the staff directory: the update still works and nothing claims a failure',rn.ok&&rn.syncFailed===false);
    const act=mkApp({slips:clone(slips),globals:{logActivity:async()=>{throw new Error('log down');}}});
    const pva=await act.f('ppieceReferencePreview')('eA');
    const ra=await act.f('ppieceReferenceApply')({employeeId:'eA',mode:'auto',expect:pva.signature});
    s.ok('a failing activity log does not undo it',ra.ok&&act.emp('eA').referenceIncome===52000);
  }catch(e){s.ok('sync: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 10. THE OWNER'S SCREEN ═════════════
  s.section('the owner\'s Update screen');
  try{
    const slips=SLIPS('eA',8,12000);
    const x=mkApp({slips:clone(slips),sync:'ok',employees:[EMP('eA','Employee <b>A</b>')]});
    await x.w('prateRefOpen')('eA');
    const m=x.modal();
    s.ok('it shows the person (escaped), the worked-out figure and the grade move',/Employee &lt;b&gt;A&lt;\/b&gt;/.test(m)&&!/<b>A/.test(m)&&/Worked out from 8 paid weeks/.test(m)&&/PKR 52,000/.test(m)&&/Grade P2 → P3/.test(m),m.slice(0,300));
    s.ok('it shows the loan limit / cap / discount line and says nothing is automatic',/Loan limit/.test(m)&&/Discount/.test(m)&&/never changed automatically/.test(m));
    s.ok('the button says Update reference income',/Update reference income<\/button>/.test(m));
    await x.w('prateRefGo')();
    s.ok('pressing it applies: stored, a toast naming the grade move, the modal closed',x.emp('eA').referenceIncome===52000&&/Reference income updated\. Grade P2 → P3/.test(x.toast())&&x.modal()==='');
    // typed flow
    const y=mkApp({slips:SLIPS('eA',2,12000),sync:'ok'});
    await y.w('prateRefOpen')('eA');
    s.ok('with 2 paid weeks: it asks for an amount and a reason, the button says Preview',/prate-r-amount/.test(y.modal())&&/prate-r-reason/.test(y.modal())&&/Preview<\/button>/.test(y.modal())&&/nothing to average/.test(y.modal()));
    y.set('prate-r-amount','abc');y.set('prate-r-reason','new starter');
    await y.w('prateRefGo')();
    s.ok('a bad amount: a toast, the form stays, nothing written',/whole number of rupees/.test(y.toast())&&y.db.log.writes.length===0);
    y.set('prate-r-amount','75000');y.set('prate-r-reason','new starter');
    await y.w('prateRefGo')();
    s.ok('a good amount: the second screen shows the grade effect and the button says Save this value',/Grade P2 → P4/.test(y.modal())&&/Save this value/.test(y.modal())&&/value="75000"/.test(y.modal())&&y.db.log.writes.length===0,y.modal().slice(0,300));
    y.set('prate-r-amount','75000');y.set('prate-r-reason','');
    await y.w('prateRefGo')();
    s.ok('Save with no reason: refused with a toast, nothing written',/reason is required/i.test(y.toast())&&y.db.log.writes.length===0);
    y.set('prate-r-reason','new starter, two weeks');
    await y.w('prateRefGo')();
    s.ok('Save with a reason stores basis owner and the note',y.emp('eA').referenceIncome===75000&&y.emp('eA').referenceIncomeBasis==='owner'&&y.emp('eA').referenceIncomeNote==='new starter, two weeks'&&y.emp('eA').paygrade==='P4');
    // a refused read shows the problem and no figure
    const z=mkApp({slips:clone(slips),readFails:['payslips']});
    await z.w('prateRefOpen')('eA');
    s.ok('a failed read: the screen says so and offers only Close (no figure, no Update)',/network down|Could not read/.test(z.modal())&&!/Update reference income<\/button>/.test(z.modal())&&/Close/.test(z.modal()));
    const mg=mkApp({slips:clone(slips),session:MANAGER});
    await mg.w('prateRefOpen')('eA');
    s.ok('Mustafa: Owners only, no modal, no read',/Owners only/.test(mg.toast())&&mg.app.state.body.length===0&&mg.rec.reads.length===0);
  }catch(e){s.ok('screen: no throw',false,String(e&&e.stack||e));}

  return s;
};
