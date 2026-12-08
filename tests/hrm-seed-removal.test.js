/* ───────────────────────────────────────────────────────────
   HRM Phase A, the js/hrm.js half (Dec 2026).

   1. The employee SEED is gone. Until now `loadHRMData` ran `seedEmployeesIfEmpty` first, which wrote 31 auto-id
      employee documents whenever a plain `getDocs(employees)` came back empty (no `fromCache` check): an empty
      offline copy, or several devices racing on an empty collection, each added a full set. Held here:
        - neither the seed list's name nor the function exists in ANY js/*.js;
        - `loadHRMData` on an EMPTY employees collection (server answer, offline-copy answer, or a failed read)
          writes NOTHING to `employees` and does not throw; a non-empty collection is left alone;
        - the policies seed is unchanged (one fixed id, written only when absent).
   2. The staff-directory / cleanup / history HOOKS in hrm.js: every call is typeof-guarded, best effort, and can
      never fail or delay the employee save it follows; buttons draw only for afnan/ammar and only when the
      function exists; the Payroll page tab strip (Pay run / History); `loadPayrollData` makes a failed or
      offline-copy payslips read visible WITHOUT changing what it resolves to; a payslip paid outside the app
      (null attendance) renders with dashes and a label and prints with `paidOutside`; the live preview leaves out
      a person already paid for exactly that period.
   (The sdSync/sdRemove functions themselves, the cleanup tool and the History view are other files' tests.)

   FAKE names and amounts only — this repo is public. Nothing here talks to a real Firestore.
   ─────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),path=require('path');
const harness=require('./harness');
const {loadApp,suite}=harness;
const {makeDb,makeRtdb,fixedDate,clone}=require('./hrm-fake-db');
const ROOT=path.join(__dirname,'..');
const J=JSON.stringify;

const NOW=Date.UTC(2026,11,10,8,0,0);   // Thu 2026-12-10, 13:00 PKT
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const OWNER2={uid:'u2',name:'Owner Two',u:'ammar',role:'owner',email:'ammar@groovy.op'};
const MANAGER={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const MANAGER2={uid:'u5',name:'Manager Two',u:'arfat',role:'manager',email:'arfat@groovy.op'};
const WORKER={uid:'u4',name:'Worker One',u:'zed',role:'worker',email:'zed@groovy.op'};
const POLICY={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3};
const EMP=(id,name,extra)=>Object.assign({_id:id,id,name,username:id.toLowerCase(),designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,
  status:'active',k40UserId:'',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0},extra||{});

function mkApp(o){
  o=o||{};
  const seed={};
  const emps=clone(o.employees||[]);
  emps.forEach(e=>{seed['employees/'+e._id]=e;});
  (o.runs||[]).forEach(r=>{seed['payroll_runs/'+(r._id||r.id)]=r;});
  (o.slips||[]).forEach(x=>{seed['payslips/'+(x._id||x.id)]=x;});
  Object.keys(o.seed||{}).forEach(k=>{seed[k]=o.seed[k];});
  const db=makeDb(seed,{allow:o.allow});
  const rt=makeRtdb(o.days||{},{});
  const logs=[];
  const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{
    Date:fixedDate(o.now||NOW),
    console:{log:(...a)=>logs.push(a),warn(){},error(){},info(){}},
    hrmPolicies:o.policies===undefined?POLICY:o.policies,
    allEmployees:emps,
    allPayrollRuns:clone(o.runs||[]).map(r=>Object.assign({_id:r._id||r.id},r)),
    allPayslips:clone(o.slips||[]).map(x=>Object.assign({_id:x._id||x.id},x)),
    allLoans:[],allAdvances:[],allIncrementLogs:[],
    monthlyAttendanceCache:{},payrollDataLoaded:o.payrollLoaded!==false,hrmDataLoaded:o.hrmLoaded!==false,hrmS4DataLoaded:true,
    _empFilterQ:'',_empFilterDept:'',_empFilterPay:'',_empFilterPending:false,_empViewingId:null,
    _payrollComputed:null,_payslipViewingId:null,_payrollMonth:'2026-12',
    _icon:()=>'',auth:{currentUser:null}
  },o.globals||{});
  const app=loadApp({files:['js/hrm.js'],session:o.session||OWNER,currentPage:o.page||'hrm-employees',globals});
  // Phase B: the page opens on Due; these tests drive the old run view, which is the Period sheet now (o.view:'default' keeps the real default)
  if(o.view!=='default')app.run("_payrollView='sheet'");
  return{app,db,rt,logs,F:app.ctx,run:c=>app.run(c),w:n=>app.ctx.window[n],toasts:app.state.toasts};
}
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async()=>{for(let i=0;i<6;i++)await tick();};
const employeeWrites=x=>x.db.log.plain.filter(w=>/^employees\//.test(w.path)).concat(x.db.log.writes.filter(w=>/^employees\//.test(w.path)));
const setVals=(x,v)=>Object.keys(v).forEach(k=>{x.app.el(k).value=v[k];});

module.exports=async function(){
  const s=suite('hrm-seed-removal');

  // ═══════════════ 1. THE SEED IS GONE ═══════════════
  s.section('no js file carries the seed list or the seeding function');
  try{
    const dir=path.join(ROOT,'js');
    const files=fs.readdirSync(dir).filter(f=>/\.js$/.test(f));
    // CODE only: a comment may still explain the history (js/hrm-cleanup.js does), so block and line comments are
    // stripped first. A name left inside a string would still be found (the strip only removes comments).
    const code=t=>t.replace(/\/\*[\s\S]*?\*\//g,'').replace(/(^|[^:'"`\\])\/\/[^\n]*/g,'$1');
    const hits=(re)=>files.filter(f=>re.test(code(fs.readFileSync(path.join(dir,f),'utf8'))));
    s.ok('js/ has files to scan',files.length>20,files.length);
    s.ok('(the comment stripper works: it hides a name in a comment and not one in code)',!/seedX/.test(code('/* seedX */ // seedX\nlet a;'))&&/seedX/.test(code('let seedX;')));
    s.eq('no file contains "seedEmployeesIfEmpty"',J(hits(/seedEmployeesIfEmpty/)),'[]');
    s.eq('no file contains "EMPLOYEES_SEED"',J(hits(/EMPLOYEES_SEED/)),'[]');
    const src=fs.readFileSync(path.join(dir,'hrm.js'),'utf8');
    s.ok('loadHRMData no longer starts with an employee seed call',!/async function loadHRMData\(\)\{\s*try\{\s*await seed(?!HRMPolicies)/.test(src));
    s.ok('...but still seeds the policies (the fixed-id, overwrite-safe seed)',/async function seedHRMPoliciesIfEmpty\(\)/.test(src)&&/await seedHRMPoliciesIfEmpty\(\);/.test(src));
    s.ok('the policy defaults constant is still there',/const HRM_DEFAULT_POLICIES=\{/.test(src));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('loadHRMData on an EMPTY employees collection writes nothing to employees');
  try{
    for(const mode of ['server','offline-copy','read failed']){
      const x=mkApp({page:'hrm-employees',hrmLoaded:false,policies:null});
      if(mode==='offline-copy')x.db.fail.fromCache=true;
      if(mode==='read failed')x.db.fail.getDocs=p=>p==='employees'?new Error('permission-denied'):null;
      let threw=null;
      try{await x.F.loadHRMData();}catch(e){threw=e;}
      await settle();
      s.ok(mode+': does not throw',!threw,threw&&threw.message);
      s.eq(mode+': zero writes to any employees/ path (plain, batch or transaction)',J(employeeWrites(x)),'[]');
      s.eq(mode+': no employee document exists afterwards',J(x.db.ids('employees')),'[]');
      s.eq(mode+': no batch was committed at all',x.db.log.batches,0);
      if(mode!=='read failed')s.eq(mode+': allEmployees is an empty list',x.run('allEmployees.length'),0);
    }
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('loadHRMData leaves a non-empty collection exactly as it is');
  try{
    const x=mkApp({page:'hrm-employees',hrmLoaded:false,policies:null,employees:[EMP('E1','Employee A'),EMP('E2','Employee B',{status:'inactive'})]});
    const before=J(['E1','E2'].map(id=>x.db.get('employees/'+id)));
    await x.F.loadHRMData();await settle();
    s.eq('both documents unchanged',J(['E1','E2'].map(id=>x.db.get('employees/'+id))),before);
    s.eq('both loaded into memory',x.run('allEmployees.length'),2);
    s.eq('no write touched employees',J(employeeWrites(x)),'[]');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('F4 (Phase D review): a REFUSED employees read does not stop the rest of the HRM data (Umair\'s notification bell)');
  try{
    const UMAIR={uid:'u9',name:'Umair',u:'umair',role:'fulfillment',email:'umair@groovy.op'};
    const NOTIF={forUser:'umair',title:'Overdue ERP purchases',message:'1 purchase waits',createdAt:5,readBy:[]};
    const deny=x=>{x.db.fail.getDocs=p=>p==='employees'?Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'}):null;};
    const x=mkApp({session:UMAIR,page:'fulfillment',hrmLoaded:false,policies:null,seed:{'hrm_notifications/n1':NOTIF,'employees/E1':Object.assign({},EMP('E1','Employee A'),{_id:undefined})},globals:{hrmS4DataLoaded:false,allHRMNotifs:[]}});
    deny(x);
    let threw=null;
    try{await x.F.loadHRMData();}catch(e){threw=e;}
    await settle();await settle();
    s.ok('it does not throw',!threw,threw&&threw.message);
    s.eq('Session 4 data loaded anyway: his notification is in memory (the bell has something to show)',x.run('allHRMNotifs.length'),1);
    s.eq('hrmS4DataLoaded is true',x.run('hrmS4DataLoaded'),true);
    s.eq('the employee list was NOT read: still empty, and hrmDataLoaded stays false (a refused read is never "loaded, and empty")',x.run('allEmployees.length')+','+x.run('hrmDataLoaded'),'0,false');
    s.ok('the failure is recorded, not hidden',/permission/i.test(x.run('hrmEmployeesLoadError')||''));
    s.eq('...and nothing was written to employees',J(employeeWrites(x)),'[]');
    // a manager whose read WORKS: unchanged (loaded, no error recorded)
    const y=mkApp({session:MANAGER,page:'dashboard',hrmLoaded:false,policies:null,employees:[EMP('E1','Employee A')],globals:{hrmS4DataLoaded:false}});
    await y.F.loadHRMData();await settle();
    s.eq('a working read: hrmDataLoaded true, the list loaded, no error',[y.run('hrmDataLoaded'),y.run('allEmployees.length'),y.run('hrmEmployeesLoadError')].join(),'true,1,');
    // a previously loaded list is not wiped by a later refused read
    const z=mkApp({session:MANAGER,page:'dashboard',hrmLoaded:true,policies:null,employees:[EMP('E1','Employee A')]});
    deny(z);
    await z.F.loadHRMData();await settle();
    s.eq('a later refused read keeps the list already in memory',z.run('allEmployees.length'),1);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the policies seed is unchanged: one fixed id, only when absent');
  try{
    const x=mkApp({page:'hrm-employees',hrmLoaded:false,policies:null});
    await x.F.loadHRMData();await settle();
    const p=x.db.get('hrm_policies/main');
    s.ok('hrm_policies/main was written',!!p);
    s.eq('...with the defaults',p&&p.workingDaysPerMonth,30);
    s.eq('...as exactly one write',J(x.db.log.plain.filter(w=>/^hrm_policies\//.test(w.path))),J([{op:'set',path:'hrm_policies/main'}]));
    s.eq('...and nothing else was written at all',x.db.log.plain.length,1);
    // a second load finds it and writes nothing
    const n=x.db.log.plain.length;
    x.run('hrmDataLoaded=false');await x.F.loadHRMData();await settle();
    s.eq('a second load writes nothing',x.db.log.plain.length,n);
    // an existing policy document is never overwritten
    const y=mkApp({page:'hrm-employees',hrmLoaded:false,policies:null,seed:{'hrm_policies/main':{workingDaysPerMonth:26,custom:true}}});
    await y.F.loadHRMData();await settle();
    s.eq('an existing policy document is left alone',J(y.db.get('hrm_policies/main')),J({workingDaysPerMonth:26,custom:true}));
    s.eq('...and no write happened',y.db.log.plain.length,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═══════════════ 2. THE STAFF-DIRECTORY HOOKS (hrmSaveEmployee, dedupe, delete) ═══════════════
  const form=(extra)=>Object.assign({'ef-name':'Employee C','ef-username':'emp-c','ef-designation':'Tester','ef-department':'Ops','ef-paygrade':'P1','ef-salary':'30000',
    'ef-join':'2026-01-05','ef-k40':'','ef-shift-start':'','ef-shift-end':'','ef-phone':'','ef-cnic':'','ef-bank':'','ef-status':'active','ef-adv':'0','ef-loan':'0',
    'ef-loanmd':'0','ef-purch':'0','ef-address':'','ef-notes':''},extra||{});
  const sdStub=(behaviour)=>{
    const calls={sync:[],remove:[]};
    return{calls,
      sdSync:(id,emp)=>{calls.sync.push({id,emp:clone(emp)});return behaviour.sync?behaviour.sync(id,emp):Promise.resolve({ok:true});},
      sdRemove:(id)=>{calls.remove.push(id);return behaviour.remove?behaviour.remove(id):Promise.resolve({ok:true});}};
  };

  s.section('saving an employee: the directory is synced AFTER the employee write, with the saved record');
  try{
    const stub=sdStub({});
    const x=mkApp({session:OWNER,employees:[EMP('E1','Employee A')],globals:{sdSync:stub.sdSync,sdRemove:stub.sdRemove}});
    // create
    setVals(x,form());
    await x.w('hrmSaveEmployee')('');await settle();
    s.eq('create: one employee document was written',x.db.ids('employees').length,2);
    s.eq('create: sdSync called once',stub.calls.sync.length,1);
    const newId=stub.calls.sync[0].id;
    s.ok('create: it was called with the NEW document id',x.db.ids('employees').includes(newId));
    s.eq('create: with the saved record (name, status)',[stub.calls.sync[0].emp.name,stub.calls.sync[0].emp.status].join('|'),'Employee C|active');
    s.eq('create: the employee write came first (it exists when sdSync runs)',!!x.db.get('employees/'+newId),true);
    // edit
    stub.calls.sync.length=0;
    setVals(x,form({'ef-name':'Employee A2','ef-username':'e1','ef-department':'Cutting','ef-paygrade':'P2'}));
    await x.w('hrmSaveEmployee')('E1');await settle();
    s.eq('edit: sdSync called once',stub.calls.sync.length,1);
    s.eq('edit: with the id',stub.calls.sync[0].id,'E1');
    s.eq('edit: with the MERGED record (new name, new department; Phase B: the grade is the STORED one - an edit never changes it, the form no longer has a grade field)',[stub.calls.sync[0].emp.name,stub.calls.sync[0].emp.department,stub.calls.sync[0].emp.paygrade].join('|'),'Employee A2|Cutting|P1');
    // deactivate and reactivate are status edits through the same form
    stub.calls.sync.length=0;
    setVals(x,form({'ef-name':'Employee A2','ef-username':'e1','ef-status':'inactive'}));
    await x.w('hrmSaveEmployee')('E1');await settle();
    s.eq('deactivate: synced with status inactive',stub.calls.sync.map(c=>c.emp.status).join(),'inactive');
    setVals(x,form({'ef-name':'Employee A2','ef-username':'e1','ef-status':'active'}));
    await x.w('hrmSaveEmployee')('E1');await settle();
    s.eq('reactivate: synced with status active',stub.calls.sync.map(c=>c.emp.status).join(),'inactive,active');
    s.eq('a refused SAVE (no name) syncs nothing',(()=>{const n=stub.calls.sync.length;return n;})(),2);
    setVals(x,form({'ef-name':''}));
    const n0=stub.calls.sync.length;
    await x.w('hrmSaveEmployee')('E1');await settle();
    s.eq('...validation refusal: no sdSync',stub.calls.sync.length,n0);
    // a non-employee-manager cannot save, so nothing syncs
    const w=mkApp({session:WORKER,employees:[EMP('E1','Employee A')],globals:{sdSync:stub.sdSync}});
    const n1=stub.calls.sync.length;
    setVals(w,form());await w.w('hrmSaveEmployee')('E1');await settle();
    s.eq('a worker is refused and nothing syncs',stub.calls.sync.length,n1);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('a failing, throwing, slow or absent directory NEVER fails or delays the employee save');
  try{
    // not ok -> the employee is saved, the success toast is first, then ONE explanatory toast
    const bad=sdStub({sync:()=>Promise.resolve({ok:false,code:'permission-denied',error:'Missing or insufficient permissions.'})});
    const x=mkApp({session:OWNER,employees:[EMP('E1','Employee A')],globals:{sdSync:bad.sdSync}});
    setVals(x,form({'ef-name':'Employee A3','ef-username':'e1'}));
    await x.w('hrmSaveEmployee')('E1');await settle();
    s.eq('not ok: the employee document is updated',x.db.get('employees/E1').name,'Employee A3');
    s.eq('not ok: the success toast came first',x.toasts[0],'Employee updated ✓');
    s.ok('not ok: then a toast saying the directory was not updated, with the reason',/Saved\. Staff directory not updated: Missing or insufficient permissions\./.test(x.toasts[1]||''),x.toasts[1]);
    s.ok('...and pointing at the rebuild BUTTON (Employees ▸ Rebuild staff directory), not at Clean up',/Rebuild it from Employees ▸ Rebuild staff directory\./.test(x.toasts[1]||'')&&!/Clean up/.test(x.toasts[1]||''),x.toasts[1]);
    s.eq('...exactly two toasts',x.toasts.length,2);
    // throws synchronously
    const th=sdStub({sync:()=>{throw new Error('kaboom');}});
    const y=mkApp({session:OWNER,employees:[EMP('E1','Employee A')],globals:{sdSync:th.sdSync}});
    setVals(y,form({'ef-name':'Employee A4','ef-username':'e1'}));
    let threw=null;try{await y.w('hrmSaveEmployee')('E1');}catch(e){threw=e;}await settle();
    s.ok('throws: hrmSaveEmployee does not throw',!threw,threw&&threw.message);
    s.eq('throws: the employee is saved',y.db.get('employees/E1').name,'Employee A4');
    s.ok('throws: the reason is toasted',y.toasts.some(t=>/Staff directory not updated: kaboom/.test(t)));
    // rejects
    const unh=[],onUnh=e=>unh.push(e);process.on('unhandledRejection',onUnh);
    const rj=sdStub({sync:()=>Promise.reject(new Error('nope'))});
    const z=mkApp({session:OWNER,employees:[EMP('E1','Employee A')],globals:{sdSync:rj.sdSync}});
    setVals(z,form({'ef-name':'Employee A5','ef-username':'e1'}));
    await z.w('hrmSaveEmployee')('E1');await settle();
    await settle();process.off('unhandledRejection',onUnh);
    s.ok('rejects: saved, and toasted',z.db.get('employees/E1').name==='Employee A5'&&z.toasts.some(t=>/not updated: nope/.test(t)));
    s.eq('rejects: no unhandled rejection escapes',unh.length,0);
    // never settles: the save still completes (it is never awaited)
    const hang=sdStub({sync:()=>new Promise(()=>{})});
    const h=mkApp({session:OWNER,employees:[EMP('E1','Employee A')],globals:{sdSync:hang.sdSync}});
    setVals(h,form({'ef-name':'Employee A6','ef-username':'e1'}));
    let done=false;
    h.w('hrmSaveEmployee')('E1').then(()=>{done=true;});await settle();
    s.ok('a directory write that never settles does not hold the save',done);
    s.eq('...the employee is saved and the modal closed path ran (success toast)',h.toasts[0],'Employee updated ✓');
    // absent
    const a=mkApp({session:OWNER,employees:[EMP('E1','Employee A')]});
    s.eq('no sdSync defined at all (older build): typeof is guarded',a.run('typeof sdSync'),'undefined');
    setVals(a,form({'ef-name':'Employee A7','ef-username':'e1'}));
    let t2=null;try{await a.w('hrmSaveEmployee')('E1');}catch(e){t2=e;}await settle();
    s.ok('absent: no throw, employee saved, no extra toast',!t2&&a.db.get('employees/E1').name==='Employee A7'&&a.toasts.length===1,t2&&t2.message);
    // a create with a failing directory
    const c=mkApp({session:OWNER,employees:[],globals:{sdSync:bad.sdSync}});
    setVals(c,form());await c.w('hrmSaveEmployee')('');await settle();
    s.ok('create + failing directory: employee created, toast says so',c.db.ids('employees').length===1&&c.toasts.some(t=>/Staff directory not updated/.test(t)));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('deactivate duplicates syncs each deactivated record; delete removes the directory entry');
  try{
    const stub=sdStub({});
    const dupes=[
      EMP('D1','Employee D',{username:'emp-d',k40UserId:'7',joinDate:'2026-02-01',updatedAt:5}),
      EMP('D2','Employee D',{username:'emp-d',joinDate:'2026-12-10',updatedAt:1}),
      EMP('D3','Employee D',{username:'emp-d',joinDate:'2026-12-10',updatedAt:2})
    ];
    const x=mkApp({session:OWNER,employees:dupes,globals:{sdSync:stub.sdSync,sdRemove:stub.sdRemove}});
    await x.w('hrmDeactivateDuplicates')();await settle();
    const inactive=x.db.ids('employees').filter(id=>x.db.get('employees/'+id).status==='inactive').sort();
    s.eq('two duplicates were deactivated (the keeper stays)',J(inactive),J(['D2','D3']));
    s.eq('sdSync called for each deactivated record, not the keeper',J(stub.calls.sync.map(c=>c.id).sort()),J(['D2','D3']));
    s.ok('...each with status inactive',stub.calls.sync.every(c=>c.emp.status==='inactive'));
    // failure: ONE toast for the whole set
    const bad=sdStub({sync:()=>Promise.resolve({ok:false,error:'denied'})});
    const y=mkApp({session:OWNER,employees:dupes,globals:{sdSync:bad.sdSync}});
    await y.w('hrmDeactivateDuplicates')();await settle();
    s.eq('a failing directory: the dedupe still happened',y.db.ids('employees').filter(id=>y.db.get('employees/'+id).status==='inactive').length,2);
    const dt=y.toasts.filter(t=>/Staff directory not updated/.test(t));
    s.eq('...and says so ONCE',dt.length,1);
    s.ok('...naming how many records',/\(2 records\)/.test(dt[0]||''),dt[0]);
    // the owner-only guard is unchanged: a manager is refused and nothing syncs
    const m=mkApp({session:MANAGER,employees:dupes,globals:{sdSync:stub.sdSync}});
    const n=stub.calls.sync.length;
    await m.w('hrmDeactivateDuplicates')();await settle();
    s.eq('a manager is refused: nothing synced',stub.calls.sync.length,n);
    // delete
    const d=sdStub({});
    const e1=mkApp({session:OWNER,employees:[EMP('E9','Employee Nine')],globals:{sdSync:d.sdSync,sdRemove:d.sdRemove}});
    await e1.w('hrmDeleteEmployee')('E9');
    // the native prompt must answer DELETE: the harness prompt returns the default; override
    s.eq('(precondition) the typed word is asked for: a wrong word deletes nothing',e1.db.ids('employees').length,1);
    s.eq('...and removes no directory entry',d.calls.remove.length,0);
    const e2=mkApp({session:OWNER,employees:[EMP('E9','Employee Nine')],globals:{sdSync:d.sdSync,sdRemove:d.sdRemove,prompt:()=> 'DELETE'}});
    await e2.w('hrmDeleteEmployee')('E9');await settle();
    s.eq('typed DELETE: the employee is gone',e2.db.ids('employees').length,0);
    s.eq('...sdRemove called with its id, after the delete',J(d.calls.remove),J(['E9']));
    // a failing remove still reports success for the delete and toasts
    const fr=sdStub({remove:()=>Promise.resolve({ok:false,error:'rule said no'})});
    const e3=mkApp({session:OWNER,employees:[EMP('E9','Employee Nine')],globals:{sdSync:fr.sdSync,sdRemove:fr.sdRemove,prompt:()=> 'DELETE'}});
    await e3.w('hrmDeleteEmployee')('E9');await settle();
    s.ok('failing remove: the employee is still deleted',e3.db.ids('employees').length===0);
    s.ok('...and a toast says the directory entry was not removed',e3.toasts.some(t=>/Staff directory entry not removed: rule said no/.test(t)));
    s.ok('...and that toast points at Employees ▸ Rebuild staff directory, not at Clean up',e3.toasts.some(t=>/Staff directory entry not removed: rule said no\. Rebuild it from Employees ▸ Rebuild staff directory\./.test(t)&&!/Clean up/.test(t)),J(e3.toasts));
    const e4=mkApp({session:OWNER,employees:[EMP('E9','Employee Nine')],globals:{prompt:()=> 'DELETE'}});
    let t4=null;try{await e4.w('hrmDeleteEmployee')('E9');}catch(e){t4=e;}await settle();
    s.ok('no sdRemove defined: the delete still works',!t4&&e4.db.ids('employees').length===0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the paths that change no directory field do not call the directory');
  try{
    const stub=sdStub({});
    const x=mkApp({session:OWNER,employees:[EMP('E1','Employee A')],globals:{sdSync:stub.sdSync,sdRemove:stub.sdRemove}});
    // an advance repayment / increment write the employee doc but never name a directory field
    const src=fs.readFileSync(path.join(ROOT,'js/hrm.js'),'utf8');
    const callers=(src.match(/_hrmASdSync\(|sdSync\(/g)||[]).length;
    s.ok('sdSync is reached only through the one guarded helper and the three guarded call sites',callers>=4&&callers<=8,callers);
    s.ok('no payroll / mark-paid / advance / loan function mentions sdSync',!/function _payMarkPaidTx[\s\S]{0,6000}sdSync/.test(src)&&!/window\.markPayslipPaid[\s\S]{0,2000}sdSync/.test(src));
    s.eq('(nothing called yet in this section)',stub.calls.sync.length,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═══════════════ 3. THE EMPLOYEES-PAGE BUTTONS ═══════════════
  s.section('Employees page: cleanup and rebuild buttons — only afnan/ammar, only when the function exists');
  try{
    const has=(html,id)=>html.indexOf('id="'+id+'"')>=0;
    const fns={hclOpen:()=>{},sdRebuildOpen:()=>{}};
    const mk=(sess,g)=>mkApp({session:sess,employees:[EMP('E1','Employee A')],globals:g||{}}).F.renderHRMEmployeesPage();
    let h=mk(OWNER);
    s.ok('no hclOpen / sdRebuildOpen defined: neither button (an older build)',!has(h,'hrm-clean-btn')&&!has(h,'hrm-sd-rebuild-btn'));
    // define on the window object after load
    const o1=mkApp({session:OWNER,employees:[EMP('E1','Employee A')]});
    o1.F.window.hclOpen=()=>{};o1.F.window.sdRebuildOpen=()=>{};
    h=o1.F.renderHRMEmployeesPage();
    s.ok('afnan: both buttons',has(h,'hrm-clean-btn')&&has(h,'hrm-sd-rebuild-btn'));
    s.ok('...handlers are the static window calls',/onclick="window\.hclOpen\(\)"/.test(h)&&/onclick="window\.sdRebuildOpen\(\)"/.test(h));
    s.ok('...labelled as specified',/Clean up duplicate records/.test(h)&&/Rebuild staff directory/.test(h));
    const o2=mkApp({session:OWNER2,employees:[EMP('E1','Employee A')]});o2.F.window.hclOpen=()=>{};o2.F.window.sdRebuildOpen=()=>{};
    h=o2.F.renderHRMEmployeesPage();
    s.ok('ammar: both buttons',has(h,'hrm-clean-btn')&&has(h,'hrm-sd-rebuild-btn'));
    for(const [nm,sess] of [['mustafa (manager)',MANAGER],['arfat (manager)',MANAGER2]]){
      const o=mkApp({session:sess,employees:[EMP('E1','Employee A')]});o.F.window.hclOpen=()=>{};o.F.window.sdRebuildOpen=()=>{};
      h=o.F.renderHRMEmployeesPage();
      s.ok(nm+': page renders, neither button',has(h,'hrm-employees')||/Employees/.test(h),'');
      s.ok(nm+': no cleanup / rebuild button',!has(h,'hrm-clean-btn')&&!has(h,'hrm-sd-rebuild-btn'));
    }
    // an owner ROLE that is not afnan/ammar (a hypothetical third owner) gets nothing: by username, not role
    const third=mkApp({session:{uid:'u9',name:'Owner Three',u:'owner3',role:'owner',email:'owner3@groovy.op'},employees:[EMP('E1','Employee A')]});
    third.F.window.hclOpen=()=>{};third.F.window.sdRebuildOpen=()=>{};
    h=third.F.renderHRMEmployeesPage();
    s.ok('a third owner role gets neither (by username)',!has(h,'hrm-clean-btn')&&!has(h,'hrm-sd-rebuild-btn'));
    // only one of the two defined
    const one=mkApp({session:OWNER,employees:[EMP('E1','Employee A')]});one.F.window.hclOpen=()=>{};
    h=one.F.renderHRMEmployeesPage();
    s.ok('only hclOpen defined: only the cleanup button',has(h,'hrm-clean-btn')&&!has(h,'hrm-sd-rebuild-btn'));
    s.ok('the existing + Add Employee and Deactivate-duplicates controls are untouched',/window\.hrmAddEmployee\(\)/.test(h));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═══════════════ 4. loadPayrollData: failure and cache are visible ═══════════════
  s.section('loadPayrollData records a failed or offline-copy payslips read WITHOUT changing what it resolves to');
  try{
    const slip=(id,extra)=>Object.assign({id,employeeId:'E1',status:'paid',month:'2026-11',netPayable:1000},extra||{});
    // normal
    const a=mkApp({payrollLoaded:false,slips:[slip('S1')]});
    const ret=await a.F.loadPayrollData();
    s.eq('resolves to undefined as before',ret,undefined);
    s.eq('loaded flag set',a.run('payrollDataLoaded'),true);
    s.eq('payslips loaded',a.run('allPayslips.length'),1);
    s.eq('no error recorded',a.run('payslipsLoadError'),null);
    s.eq('not from cache',a.run('payslipsFromCache'),false);
    // failed read
    const b=mkApp({payrollLoaded:false,slips:[slip('S1')]});
    b.db.fail.getDocs=p=>p==='payslips'?new Error('Missing or insufficient permissions.'):null;
    const rb=await b.F.loadPayrollData();
    s.eq('failed read: still resolves to undefined',rb,undefined);
    s.eq('failed read: payrollDataLoaded still set (existing semantics)',b.run('payrollDataLoaded'),true);
    s.eq('failed read: allPayslips is the empty list (as before)',b.run('allPayslips.length'),0);
    s.eq('failed read: the message is recorded',b.run('payslipsLoadError'),'Missing or insufficient permissions.');
    s.eq('failed read: not flagged as cache',b.run('payslipsFromCache'),false);
    // cache-only
    const c=mkApp({payrollLoaded:false,slips:[slip('S1')]});
    c.db.fail.fromCache=true;
    await c.F.loadPayrollData();
    s.eq('cache answer: data still assigned',c.run('allPayslips.length'),1);
    s.eq('cache answer: flagged',c.run('payslipsFromCache'),true);
    s.eq('cache answer: no error',c.run('payslipsLoadError'),null);
    // a later good read clears both
    c.db.fail.fromCache=false;await c.F.loadPayrollData();
    s.eq('a later good read clears the cache flag',c.run('payslipsFromCache'),false);
    b.db.fail.getDocs=null;await b.F.loadPayrollData();
    s.eq('...and the error',b.run('payslipsLoadError'),null);
    s.eq('...and loads the payslips',b.run('allPayslips.length'),1);
    // a failing RUNS read alone is swallowed as before and is not a payslips error
    const d=mkApp({payrollLoaded:false,slips:[slip('S1')]});
    d.db.fail.getDocs=p=>p==='payroll_runs'?new Error('runs denied'):null;
    await d.F.loadPayrollData();
    s.ok('a failed runs read: payslips still load, no payslips error',d.run('allPayslips.length')===1&&d.run('payslipsLoadError')===null);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═══════════════ 5. THE PAYROLL TAB STRIP ═══════════════
  s.section('Payroll page: Due / All staff / History / Period sheet strip (Phase B; was Pay run / History)');
  try{
    const mk=(sess,g)=>mkApp({session:sess||OWNER,page:'hrm-payroll',employees:[EMP('E1','Employee A')],globals:g||{},view:'default'});
    const x=mk();
    let h=x.F.renderPayrollPage();
    s.ok('the strip has the four tabs, in the order Due, All staff, History, Period sheet',(h.match(/id="payroll-tab-(\w+)"/g)||[]).map(m=>m.slice(16,-1)).join()==='due,staff,history,sheet'&&/>Due<[\s\S]*>All staff<[\s\S]*>History<[\s\S]*>Period sheet</.test(h));
    s.ok('Due is the default and selected',/id="payroll-tab-due"[^>]*aria-selected="true"/.test(h)&&/class="gp-tab active" id="payroll-tab-due"/.test(h));
    s.ok('the Due view has its host and none of the old run page: no cycle/period selectors, no process button, no table',/id="payroll-due-host"/.test(h)&&!/id="payroll-cycle"/.test(h)&&!/window\.processPayroll/.test(h)&&!/id="payroll-tbody"/.test(h));
    s.ok('the strip comes first',h.indexOf('payroll-view-strip')>=0&&h.indexOf('payroll-view-strip')<h.indexOf('payroll-due-host'));
    s.ok('no earlier-payment button in the Due view',h.indexOf('payroll-earlier-btn')<0);
    x.F.window.payrollSetView('sheet');
    h=x.F.renderPayrollPage();
    s.ok('the Period sheet is the old run view, read-only: cycle + period selectors and the table, but no process button',/class="gp-tab active" id="payroll-tab-sheet"/.test(h)&&/id="payroll-cycle"/.test(h)&&/id="payroll-month"/.test(h)&&/id="payroll-tbody"/.test(h)&&!/window\.processPayroll/.test(h)&&!/window\.markAllPaid/.test(h));
    s.ok('the strip comes first on the Period sheet too',h.indexOf('payroll-view-strip')<h.indexOf('class="page-head"'));
    s.eq('the old name "run" still selects the Period sheet',(x.F.window.payrollSetView('run'),x.run('_payrollView')),'sheet');
    // switch
    x.F.window.payrollSetView('history');
    s.eq('payrollSetView(history) sets the view',x.run('_payrollView'),'history');
    h=x.F.renderPayrollPage();
    s.ok('History: selected tab and a host element',/class="gp-tab active" id="payroll-tab-history"/.test(h)&&/id="payroll-history-host"/.test(h));
    s.ok('History: no Period sheet controls (no table, no selectors)',!/window\.processPayroll/.test(h)&&!/id="payroll-tbody"/.test(h)&&!/id="payroll-cycle"/.test(h));
    s.ok('an unknown view name falls back to Due',(x.F.window.payrollSetView('nonsense'),x.run('_payrollView')==='due'));
    // history without phistRender
    x.F.window.payrollSetView('history');
    await x.F._payrollAfterRender();
    const host=x.app.el('payroll-history-host');
    s.ok('no phistRender: a clear "History is not available" note, not a blank host',/History is not available/.test(host.innerHTML)||host.childNodes.some(n=>/History is not available/.test(n.textContent||'')),host.innerHTML);
    // with phistRender
    const calls=[];
    const y=mk(OWNER,{phistRender:async el=>{calls.push(el);}});
    y.F.window.payrollSetView('history');await settle();
    s.ok('payrollSetView(history) itself repaints the page, which calls phistRender',calls.length>=1);
    calls.length=0;await y.F._payrollAfterRender();
    s.eq('phistRender is called once with the host element',calls.length,1);
    s.ok('...the element is #payroll-history-host',calls[0]===y.app.el('payroll-history-host'));
    // a throwing renderer is said on the page
    const z=mk(OWNER,{phistRender:async()=>{throw new Error('render broke');}});
    z.F.window.payrollSetView('history');await z.F._payrollAfterRender();
    const zh=z.app.el('payroll-history-host');
    s.ok('a failing renderer is said on the page',/render broke/.test(zh.innerHTML)||zh.childNodes.some(n=>/render broke/.test(n.textContent||'')));
    // in the Due view phistRender is never called
    const pc=[];
    const r=mk(OWNER,{phistRender:async el=>{pc.push(1);}});
    await r.F._payrollAfterRender();
    s.eq('the Due view never calls phistRender',pc.length,0);
    // audience
    const mg=mk(MANAGER);
    s.ok('mustafa sees the strip (same audience as the page)',/id="payroll-tab-history"/.test(mg.F.renderPayrollPage()));
    mg.F.window.payrollSetView('history');
    s.ok('mustafa: History has NO "Record earlier payment" button even when the function exists',(()=>{mg.F.window.payRecordEarlierPayment=()=>{};return mg.F.renderPayrollPage().indexOf('payroll-earlier-btn')<0;})());
    const wk=mk(WORKER);
    s.ok('a worker still gets the restricted page, no strip',/restricted/.test(wk.F.renderPayrollPage())&&wk.F.renderPayrollPage().indexOf('payroll-view-strip')<0);
    wk.F.window.payrollSetView('history');
    s.eq('...and cannot switch the view',wk.run('_payrollView'),'due');
    // the earlier-payment button
    const o=mk(OWNER);o.F.window.payrollSetView('history');
    s.ok('owner, function missing: no button',o.F.renderPayrollPage().indexOf('payroll-earlier-btn')<0);
    o.F.window.payRecordEarlierPayment=()=>{};
    h=o.F.renderPayrollPage();
    s.ok('owner, History view, function present: "Record earlier payment" calls payRecordEarlierPayment',/id="payroll-earlier-btn" onclick="window\.payRecordEarlierPayment\(\)"/.test(h)&&/Record earlier payment/.test(h));
    o.F.window.payrollSetView('sheet');
    s.ok('...not shown in the Period sheet',o.F.renderPayrollPage().indexOf('payroll-earlier-btn')<0);
    const am=mk(OWNER2);am.F.window.payRecordEarlierPayment=()=>{};am.F.window.payrollSetView('history');
    s.ok('ammar sees it too',am.F.renderPayrollPage().indexOf('payroll-earlier-btn')>=0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═══════════════ 6. A PAYSLIP PAID OUTSIDE THE APP ═══════════════
  const OUTSLIP=(extra)=>Object.assign({_id:'monthly_2026-11-01_E1',id:'monthly_2026-11-01_E1',payrollRunId:'monthly_2026-11-01',month:'2026-11',cycle:'monthly',periodStart:'2026-11-01',periodEnd:'2026-11-30',
    periodLabel:'November 2026',employeeId:'E1',employeeName:'Employee A',designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:20000,monthlyBasic:26000,
    workingDays:null,presentDays:null,lateDays:null,lateAbsentEquivalent:null,effectiveAbsentDays:null,actualAbsentDays:null,dailyRate:null,
    absentDeduction:0,grossSalary:20000,advanceDeduction:0,loanDeduction:0,loanVariable:false,purchasingDeduction:0,otherDeductions:500,totalDeductions:500,netPayable:19500,
    status:'paid',paidVia:'outside',paidOn:'2026-11-20',paidBy:'Owner One',paidAt:1,notes:'Bank transfer, ref 1234',manualAdjustments:[],appliedLoans:[],appliedAdvances:[],
    applied:{at:1,by:'afnan',advance:0,loan:0},paidExternally:true,recordedBy:'afnan',recordedAt:1},extra||{});
  const RUN=()=>({_id:'monthly_2026-11-01',id:'monthly_2026-11-01',month:'2026-11',cycle:'monthly',periodStart:'2026-11-01',periodEnd:'2026-11-30',periodLabel:'November 2026',status:'processed',processedBy:'Owner One',processedAt:1,totalEmployees:1});

  s.section('a payslip paid outside the app (null attendance) renders without throwing, with dashes and a label');
  try{
    const x=mkApp({page:'hrm-payroll',employees:[EMP('E1','Employee A')],runs:[RUN()],slips:[OUTSLIP()]});
    x.run("_payrollCycle='monthly';_payrollPeriodKey='2026-11-01'");
    x.F.renderPayrollPage();
    let threw=null;try{await x.F._payrollAfterRender();}catch(e){threw=e;}
    s.ok('the run page renders: no throw',!threw,threw&&threw.message);
    const rows=x.app.el('payroll-tbody').innerHTML;
    s.ok('the row is there with the label "Paid outside the app"',/Employee A/.test(rows)&&/Paid outside the app/.test(rows));
    s.ok('...no plain "PAID" badge for it',!/>PAID</.test(rows));
    s.ok('...the Days / Present / Absent cells are dashes, not 30 / 0 / 0',(rows.match(/>—</g)||[]).length>=3&&!/color:var\(--accent-success\);font-weight:600">0</.test(rows)&&!/>30</.test(rows));
    s.ok('...the note is in the label\'s title, escaped',/title="Bank transfer, ref 1234"/.test(rows));
    s.ok('...the net figure is shown',/19,500/.test(rows));
    const hostile=OUTSLIP({notes:'"><img src=x onerror=alert(1)>'});
    const y=mkApp({page:'hrm-payroll',employees:[EMP('E1','Employee A')],runs:[RUN()],slips:[hostile]});
    y.run("_payrollCycle='monthly';_payrollPeriodKey='2026-11-01'");y.F.renderPayrollPage();await y.F._payrollAfterRender();
    s.ok('a hostile note cannot break out of the title attribute',!/<img src=x/.test(y.app.el('payroll-tbody').innerHTML));
    // an ordinary paid slip is drawn exactly as before
    const ord=OUTSLIP({paidExternally:undefined,paidVia:undefined,notes:'',workingDays:26,presentDays:24,lateDays:0,lateAbsentEquivalent:0,effectiveAbsentDays:2,actualAbsentDays:2,dailyRate:1000,absentDeduction:2000,grossSalary:18000,totalDeductions:500,netPayable:17500});
    delete ord.paidExternally;delete ord.paidVia;
    const z=mkApp({page:'hrm-payroll',employees:[EMP('E1','Employee A')],runs:[RUN()],slips:[ord]});
    z.run("_payrollCycle='monthly';_payrollPeriodKey='2026-11-01'");z.F.renderPayrollPage();await z.F._payrollAfterRender();
    const zr=z.app.el('payroll-tbody').innerHTML;
    s.ok('an ordinary paid slip still shows PAID and its real day counts',/>PAID</.test(zr)&&/>26</.test(zr)&&/>24</.test(zr)&&!/Paid outside the app/.test(zr));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the payslip modal for a payment recorded outside the app');
  try{
    const x=mkApp({page:'hrm-payroll',employees:[EMP('E1','Employee A')],runs:[RUN()],slips:[OUTSLIP()]});
    let threw=null;try{x.F.window.openPayslip('monthly_2026-11-01_E1','E1');}catch(e){threw=e;}
    s.ok('opens without throwing',!threw,threw&&threw.message);
    const html=x.app.bodyHtml('hrm-modal-back');
    s.ok('says "Paid outside the app" with the paid-on date and the recorder',/Paid outside the app<\/strong> on 2026-11-20 · recorded by Owner One/.test(html),html.slice(0,0));
    s.ok('...and the note',/Bank transfer, ref 1234/.test(html));
    s.ok('attendance tiles show dashes, not zeros',(html.match(/>—<\/div><div style="font-size:11px/g)||[]).length===4);
    s.ok('the absent deduction line has no "days × rate" text',/Absent Deduction<\/td>/.test(html)&&!/days ×/.test(html));
    s.ok('no "undefined" / "NaN" anywhere in the modal',!/undefined|NaN/.test(html));
    s.ok('no Edit / Mark Paid buttons on a paid slip',!/window\.editPayslip/.test(html)&&!/window\.markPayslipPaid/.test(html));
    const hs=mkApp({page:'hrm-payroll',employees:[EMP('E1','Employee A')],runs:[RUN()],slips:[OUTSLIP({notes:'<script>alert(1)</script>',paidBy:'<b>x</b>'})]});
    hs.F.window.openPayslip('monthly_2026-11-01_E1','E1');
    const hh=hs.app.bodyHtml('hrm-modal-back');
    s.ok('hostile note and recorder name are escaped',!/<script>/.test(hh)&&!/<b>x<\/b>/.test(hh)&&/&lt;script&gt;/.test(hh));
    // an ordinary paid slip's modal is unchanged
    const ord=OUTSLIP({workingDays:26,presentDays:24,lateDays:1,lateAbsentEquivalent:0,effectiveAbsentDays:2,actualAbsentDays:2,dailyRate:1000,absentDeduction:2000});
    delete ord.paidExternally;delete ord.paidVia;
    const o=mkApp({page:'hrm-payroll',employees:[EMP('E1','Employee A')],runs:[RUN()],slips:[ord]});
    o.F.window.openPayslip('monthly_2026-11-01_E1','E1');
    const oh=o.app.bodyHtml('hrm-modal-back');
    s.ok('an ordinary paid slip: real attendance, "days × rate", "Paid on … by …"',/>24<\/div>/.test(oh)&&/\(2 days × /.test(oh)&&/Paid on 2026-11-20 by Owner One/.test(oh)&&!/Paid outside the app/.test(oh));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('downloadPayslipPDF passes paidOutside to the print engine, and only for those slips');
  try{
    const mkPdf=slips=>{
      const calls=[];
      const x=mkApp({page:'hrm-payroll',employees:[EMP('E1','Employee A')],runs:[RUN()],slips});
      x.F.window.jspdf={};x.F.window.__usePrintEngine=true;
      x.F.window.printDocument=d=>{calls.push(d);return Promise.resolve();};
      return{x,calls};
    };
    const o=mkPdf([OUTSLIP()]);
    o.x.F.window.downloadPayslipPDF('monthly_2026-11-01_E1','E1');
    const d=o.calls[0]&&o.calls[0].data;
    s.eq('one document was printed',o.calls.length,1);
    s.eq('type payslip',o.calls[0]&&o.calls[0].type,'payslip');
    s.eq('paidOutside === true',d&&d.paidOutside,true);
    s.eq('paidOutsideNote carries the stored note',d&&d.paidOutsideNote,'Bank transfer, ref 1234');
    s.eq('paidOn and paidBy are passed (the engine prints "Paid outside the app on <paidOn>. Recorded by <paidBy>.")',d&&[d.paidOn,d.paidBy].join('|'),'2026-11-20|Owner One');
    s.eq('the absent-deduction label has no "0 days" text',J((d.deductions||[]).map(r=>r[0])),J([]).replace('[]','["Other / Purchasing"]'));
    s.eq('status paid',d&&d.status,'paid');
    s.eq('the file name is the normal one',o.calls[0]&&o.calls[0].filename.indexOf('Payslip-Employee-A-'),0);
    // ordinary paid slip: no new keys at all
    const ord=OUTSLIP({workingDays:26,presentDays:24,lateDays:0,lateAbsentEquivalent:0,effectiveAbsentDays:0,actualAbsentDays:0,dailyRate:1000});
    delete ord.paidExternally;delete ord.paidVia;
    const p=mkPdf([ord]);p.x.F.window.downloadPayslipPDF('monthly_2026-11-01_E1','E1');
    const pd=p.calls[0].data;
    s.ok('an ordinary payslip carries NEITHER paidOutside NOR paidOutsideNote',!('paidOutside' in pd)&&!('paidOutsideNote' in pd),J(Object.keys(pd)));
    s.eq('...and its keys are the ones it always had, in order',Object.keys(pd).join(),'employeeName,employeeId,department,designation,paygrade,monthLabel,basicSalary,grossSalary,netPayable,presentDays,lateDays,lateAbsentEquivalent,actualAbsentDays,earnings,deductions,status,paidOn,paidBy,id');
    // an absent deduction on an ordinary slip keeps its old "days × rate" label
    const ad=OUTSLIP({workingDays:26,presentDays:24,lateDays:0,lateAbsentEquivalent:0,effectiveAbsentDays:2,actualAbsentDays:2,dailyRate:1000,absentDeduction:2000});
    delete ad.paidExternally;delete ad.paidVia;
    const q=mkPdf([ad]);q.x.F.window.downloadPayslipPDF('monthly_2026-11-01_E1','E1');
    s.ok('an ordinary slip keeps "Absent Deduction (2 days × …)"',/^Absent Deduction \(2 days × /.test(q.calls[0].data.deductions[0][0]),q.calls[0].data.deductions[0][0]);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the live preview leaves out a person already paid for exactly this period');
  try{
    const period=(x)=>x.F._payPeriodOf('monthly','2026-11-01');
    const emps=[EMP('E1','Employee A'),EMP('E2','Employee B')];
    const mk=()=>{const x=mkApp({page:'hrm-payroll',employees:emps,slips:[OUTSLIP()]});x.run('_computeMonthlyAttendance=async()=>({byEmp:{}})');return x;};
    const x=mk();
    const paid=x.F.allPayslips.filter(s=>s.status==='paid');
    let calc=await x.F._computePayrollForPeriod(period(x),{paidSlips:paid});
    s.eq('without the opt-in (the processing path): both people are rows, as before',calc.rows.map(r=>r.employeeId).join(),'E1,E2');
    s.eq('...and nobody skipped',calc.skipped.length,0);
    calc=await x.F._computePayrollForPeriod(period(x),{paidSlips:paid,skipPaidSamePeriod:true});
    s.eq('with the preview opt-in: only Employee B is a row',calc.rows.map(r=>r.employeeId).join(),'E2');
    s.eq('...Employee A is skipped with reason "paid"',J(calc.skipped.map(k=>[k.employeeId,k.reason])),J([['E1','paid']]));
    s.eq('...naming the period',calc.skipped[0].overlaps[0].periodLabel,'November 2026');
    s.eq('...totals follow the rows',calc.totals.gross,26000);
    // another period is not affected
    const dec=x.F._payPeriodOf('monthly','2026-12-01');
    calc=await x.F._computePayrollForPeriod(dec,{paidSlips:paid,skipPaidSamePeriod:true});
    s.eq('a different period: both are rows, nothing skipped',calc.rows.length+':'+calc.skipped.length,'2:0');
    // an unpaid (draft) same-period slip does not skip
    const d=mkApp({page:'hrm-payroll',employees:emps,slips:[OUTSLIP({status:'draft',paidVia:undefined,paidExternally:undefined})]});d.run('_computeMonthlyAttendance=async()=>({byEmp:{}})');
    calc=await d.F._computePayrollForPeriod(period(d),{paidSlips:d.F.allPayslips,skipPaidSamePeriod:true});   // the draft is passed IN: only the status check keeps it from counting
    s.eq('a draft slip does not skip anyone',calc.rows.length,2);
    // an overlapping paid slip of ANOTHER period keeps its old (overlap) entry, without a reason
    const fort=OUTSLIP({_id:'fn',id:'fn',cycle:'fortnightly',periodStart:'2026-11-16',periodEnd:'2026-11-30',periodLabel:'16–30 Nov 2026',month:'2026-11',paidExternally:undefined,paidVia:undefined});
    const f=mkApp({page:'hrm-payroll',employees:emps,slips:[fort]});f.run('_computeMonthlyAttendance=async()=>({byEmp:{}})');
    calc=await f.F._computePayrollForPeriod(period(f),{paidSlips:f.F.allPayslips.filter(s=>s.status==='paid'),skipPaidSamePeriod:true});
    s.ok('an overlap with another period still uses the old entry (no reason field)',calc.skipped.length===1&&calc.skipped[0].reason===undefined&&calc.skipped[0].overlaps[0].periodLabel==='16–30 Nov 2026',J(calc.skipped));
    // the page: no run for the period -> preview uses the opt-in; the warning says why
    const pg=mk();pg.run("_payrollCycle='monthly';_payrollPeriodKey='2026-11-01'");pg.F.renderPayrollPage();await pg.F._payrollAfterRender();
    s.ok('Phase B: the Period sheet shows Employee B as a "not created" preview row, and Employee A as the STORED paid-outside row (no preview row for A, no duplicate)',(()=>{const t=pg.app.el('payroll-tbody').innerHTML;return/Employee B/.test(t)&&/not created/.test(t)&&/Paid outside the app/.test(t)&&(t.match(/Employee A/g)||[]).length===1&&(t.match(/not created/g)||[]).length===1;})(),pg.app.el('payroll-tbody').innerHTML);
    s.ok('...and the warning names Employee A as already paid for this period',/Skipped — already paid for this period: Employee A\./.test(pg.app.el('payroll-warnings').innerHTML),pg.app.el('payroll-warnings').innerHTML);
    // processing does NOT use the opt-in: a processed period keeps the paid slip and counts it
    const pr=mk();pr.run("_payrollCycle='monthly';_payrollPeriodKey='2026-11-01'");
    pr.db.put('employees/E1',emps[0]);pr.db.put('employees/E2',emps[1]);
    pr.db.put('payslips/monthly_2026-11-01_E1',OUTSLIP());
    await pr.w('processPayroll')();await settle();
    const kept=pr.db.get('payslips/monthly_2026-11-01_E1');
    s.eq('processPayroll keeps the outside slip exactly as it was (paid, outside, note)',J([kept.status,kept.paidVia,kept.notes,kept.netPayable]),J(['paid','outside','Bank transfer, ref 1234',19500]));
    s.eq('...the run holds exactly one payslip per person (the outside slip is the normal id, never duplicated)',J(pr.db.ids('payslips').sort()),J(['monthly_2026-11-01_E1','monthly_2026-11-01_E2']));
    s.ok('...and writes a draft for Employee B only',!!pr.db.get('payslips/monthly_2026-11-01_E2')&&pr.db.get('payslips/monthly_2026-11-01_E2').status!=='paid');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═══════════════ 7. STRICT "PAID OUTSIDE" PREDICATE (R5) + SINGLE ENTRY POINTS (B2, A2) ═══════════════
  s.section('paid outside the app means paidExternally === true and nothing else (the rules\' and History\'s key)');
  try{
    const base=(extra)=>{const o=OUTSLIP({workingDays:26,presentDays:24,lateDays:0,lateAbsentEquivalent:0,effectiveAbsentDays:2,actualAbsentDays:2,dailyRate:1000,absentDeduction:2000},null);return Object.assign(o,extra||{});};
    const variants=[['paidExternally:"true" (a string)',{paidExternally:'true',paidVia:''}],['paidExternally:1',{paidExternally:1,paidVia:''}],['paidVia:"outside" with NO flag',{paidExternally:undefined,paidVia:'outside'}],['paidExternally:"true" and paidVia:"outside"',{paidExternally:'true',paidVia:'outside'}]];
    for(const [nm,ex] of variants){
      const sl=base(ex);if(sl.paidExternally===undefined)delete sl.paidExternally;
      const x=mkApp({page:'hrm-payroll',employees:[EMP('E1','Employee A')],runs:[RUN()],slips:[sl]});
      x.run("_payrollCycle='monthly';_payrollPeriodKey='2026-11-01'");x.F.renderPayrollPage();await x.F._payrollAfterRender();
      const rows=x.app.el('payroll-tbody').innerHTML;
      s.ok(nm+': the run table shows an ordinary PAID row with real day counts, NOT "Paid outside the app"',/>PAID</.test(rows)&&/>24</.test(rows)&&!/Paid outside the app/.test(rows),rows.slice(0,200));
      x.F.window.openPayslip('monthly_2026-11-01_E1','E1');
      const html=x.app.bodyHtml('hrm-modal-back');
      s.ok(nm+': the modal shows real attendance and "days × rate", not the outside block',/\(2 days × /.test(html)&&!/Paid outside the app/.test(html));
      const calls=[];x.F.window.jspdf={};x.F.window.__usePrintEngine=true;x.F.window.printDocument=d=>{calls.push(d);return Promise.resolve();};
      x.F.window.downloadPayslipPDF('monthly_2026-11-01_E1','E1');
      const pd=calls[0]&&calls[0].data;
      s.ok(nm+': the PDF data carries no paidOutside key',!!pd&&!('paidOutside' in pd)&&!('paidOutsideNote' in pd),pd&&J(Object.keys(pd)));
    }
    // the one true form still works (control)
    const t=mkApp({page:'hrm-payroll',employees:[EMP('E1','Employee A')],runs:[RUN()],slips:[OUTSLIP()]});
    t.run("_payrollCycle='monthly';_payrollPeriodKey='2026-11-01'");t.F.renderPayrollPage();await t.F._payrollAfterRender();
    s.ok('control: paidExternally:true is labelled "Paid outside the app"',/Paid outside the app/.test(t.app.el('payroll-tbody').innerHTML));
    s.ok('the predicate itself is exactly "=== true" in the source (no paidVia clause)',/function _payIsOutside\(s\)\{return!!s&&s\.paidExternally===true;\}/.test(fs.readFileSync(path.join(ROOT,'js/hrm.js'),'utf8')));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('one entry point each: rebuild only on the Employees page; "Record earlier payment" only in the strip');
  try{
    const src=fs.readFileSync(path.join(ROOT,'js/hrm.js'),'utf8');
    s.eq('hrm.js draws exactly one rebuild control (the Employees-page button)',(src.match(/sdRebuildOpen\(\)/g)||[]).length,1);
    s.eq('...and it is the id hrm-sd-rebuild-btn',(src.match(/id="hrm-sd-rebuild-btn"/g)||[]).length,1);
    s.eq('no other line in hrm.js has an onclick that mentions a rebuild (only the Employees button)',src.split('\n').filter(l=>/onclick=/.test(l)&&/ebuild/.test(l)).length,1);
    s.eq('hrm.js draws exactly one "Record earlier payment" button (the strip\'s, id payroll-earlier-btn)',(src.match(/Record earlier payment<\/button>/g)||[]).length,1);
    // History view: owner sees exactly one such button in the page markup (the strip's); D's own stands in only when the strip's is absent
    const o=mkApp({session:OWNER,page:'hrm-payroll',employees:[EMP('E1','Employee A')]});o.F.window.payRecordEarlierPayment=()=>{};o.F.window.payrollSetView('history');
    const h=o.F.renderPayrollPage();
    s.eq('owner, History view: the page markup carries exactly one earlier-payment button',(h.match(/payRecordEarlierPayment\(\)/g)||[]).length,1);
    s.eq('...and it is in the strip, above the history host',h.indexOf('id="payroll-earlier-btn"')>=0&&h.indexOf('id="payroll-earlier-btn"')<h.indexOf('id="payroll-history-host"'),true);
    // the History file defers to the strip's button by id: that contract is what makes it one button
    const hist=fs.readFileSync(path.join(ROOT,'js/payroll-history.js'),'utf8');
    s.ok('payroll-history.js draws its own only when #payroll-earlier-btn is absent',/!document\.getElementById\('payroll-earlier-btn'\)/.test(hist));
    // ...and the strip's button still works if History omits its own: it calls the one writer entry directly
    s.ok('the strip button calls window.payRecordEarlierPayment() directly (needs nothing from the History view)',/id="payroll-earlier-btn" onclick="window\.payRecordEarlierPayment\(\)"/.test(h));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s;
};
