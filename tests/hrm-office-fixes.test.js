/* ───────────────────────────────────────────────────────────
   Office fixes (Dec 2026): js/hrm.js, js/shared.js, js/notes.js, js/hrm-leave.js, js/payslip-screen.js.
   One section per fault the office check found. Each section was run once against the unfixed code and failed there.
   FAKE names and amounts only: this repo is public. No real Firestore (tests/hrm-fake-db.js).
   ─────────────────────────────────────────────────────────── */
'use strict';
const {loadApp,suite}=require('./harness');
const {makeDb,makeRtdb,fixedDate,clone}=require('./hrm-fake-db');

const J=JSON.stringify,QUIET={log(){},warn(){},error(){},info(){}};
const NOW=Date.UTC(2026,11,17,10,30,0);          // Thu 17 Dec 2026, 15:30 PKT
const who=(u,role)=>({uid:'uid-'+u,name:u[0].toUpperCase()+u.slice(1),u,title:'T',role,email:u+'@groovy.op'});
const AFNAN=who('afnan','owner'),AMMAR=who('ammar','owner'),MUSTAFA=who('mustafa','manager'),WORKER=who('zed','worker'),STORE=who('stan','store'),FULFIL=who('fay','fulfillment');
const EMP=(id,name,x)=>Object.assign({name,username:id.toLowerCase(),status:'active',department:'Office',basicSalary:26000,joinDate:'2024-01-01',k40UserId:'',phone:'',cnic:'',bankAccount:'',
  payCycle:'monthly',payType:'fixed',onPayroll:true,advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0},x||{});
const settle=async()=>{for(let i=0;i<40;i++)await new Promise(r=>setImmediate(r));};

// One page (one signed-in person) over a shared fake database. `deny(path)` = the reads the rules refuse this person.
function page(db,session,o){
  o=o||{};
  const denied=p=>{const e=new Error('Missing or insufficient permissions.');e.code='permission-denied';e.path=p;return e;};
  const rec={reads:[]};
  const api=Object.assign({},db.api);
  if(o.deny){
    const g=api.getDoc,gs=api.getDocs;
    api.getDoc=async r=>{rec.reads.push(r.path);if(o.deny(r.path))throw denied(r.path);return g(r);};
    api.getDocs=async q=>{const k=q.path+(q.wh&&q.wh.length?'?'+q.wh.map(w=>w.join('')).join('&'):'');rec.reads.push(k);if(o.deny(k))throw denied(k);return gs(q);};
  }
  const rt=makeRtdb(o.days||{},{});
  const emps=clone(o.employees||[]);
  const app=loadApp({files:o.files||['js/hrm.js'],session:clone(session),currentPage:o.page||'x',globals:Object.assign({},api,{db:{},hdb:{},rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet,
    console:QUIET,Date:fixedDate(o.now||NOW),_icon:()=>'',hrmPolicies:o.policies===undefined?null:o.policies,allEmployees:emps,allAdvances:clone(o.advances||[]),allLoans:clone(o.loans||[]),allPayslips:clone(o.slips||[]),allPayrollRuns:[],
    allIncrementLogs:[],allPolicyChanges:[],allHRMNotifs:clone(o.notices||[]),storeNotifications:[],hrmDataLoaded:false,hrmS4DataLoaded:false,payrollDataLoaded:false,monthlyAttendanceCache:{},
    _empFilterQ:'',_empFilterDept:'',_empFilterPay:'',_empFilterPending:false,_empViewingId:null,_advTab:'all',_loanFilter:'active',navigator:{onLine:o.online!==false}},o.globals||{})});
  return{app,rec,emps,run:c=>app.run(c),toasts:app.state.toasts,set:v=>Object.keys(v).forEach(k=>{app.el(k).value=String(v[k]);})};
}
const listOf=(db,col)=>[...db.docs.keys()].filter(p=>p.indexOf(col+'/')===0).map(p=>Object.assign({_id:p.split('/')[1]},db.get(p)));

async function loader(s){
  s.section('staff load: a refused pay-rule read costs nobody their notices, own record or payslips');
  const n=(id,x)=>Object.assign({id,title:id,forUser:'',forRole:'',readBy:[],createdAt:1},x);
  const seed={'hrm_policies/main':{workingDaysPerMonth:30},'hrm_public/shifts':{defaultShiftStart:'10:00',lateGraceMinutes:5},'hrm_policy_public/leave':{leaveActive:true,leaveDaysAnnual:14,leaveHolidays:['2026-12-25']},
    'employees/ZED':EMP('ZED','Zed Worker',{username:'zed',basicSalary:30000}),'employees/E2':EMP('E2','Other Person'),
    'payslips/P1':{employeeId:'ZED',status:'paid',month:'2026-11',netPayable:30000},'payslips/P2':{employeeId:'E2',status:'paid',month:'2026-11',netPayable:26000},
    'hrm_notifications/n1':n('n1',{forUser:'zed'}),'hrm_notifications/n2':n('n2',{forRole:'all'}),'hrm_notifications/n3':n('n3',{forRole:'worker'}),'hrm_notifications/n4':n('n4',{forUser:'e2',message:'advance 5,000'}),
    'hrm_notifications/n5':n('n5',{forRole:'store'}),'hrm_notifications/n6':n('n6',{forRole:'owner'})};
  // what firestore.rules refuses anyone who is not an owner or a manager
  const deny=p=>/^(hrm_policies|increment_logs|advance_requests|loans|policy_change_log|payroll_runs)/.test(p)||p==='employees'||p==='payslips';
  let x=page(makeDb(seed),WORKER,{deny});
  await x.run('loadHRMData()');await settle();
  s.eq('a worker is marked loaded',x.run('hrmDataLoaded'),true);
  s.eq('his own record only',x.run('allEmployees.map(e=>e._id).join()'),'ZED');
  s.eq('his own payslips only',x.run('allPayslips.map(e=>e._id).join()'),'P1');
  s.eq('his notices: by name, for all, for workers',x.run('_myHRMNotifs().map(n=>n._id).sort().join()'),'n1,n2,n3');
  s.eq('nobody else\'s notice reaches the page',x.run('allHRMNotifs.map(n=>n._id).sort().join()'),'n1,n2,n3');
  s.eq('nothing the rules refuse was asked for',J(x.rec.reads.filter(deny)),'[]');
  s.eq('the shift copy staff may read is used',x.run('hrmPolicies.defaultShiftStart+hrmPolicies.lateGraceMinutes'),'10:005');
  s.eq('the leave copy is used',x.run('hrmPolicies.leaveActive+","+hrmPolicies.leaveDaysAnnual+","+hrmPolicies.holidays[0].date'),'true,14,2026-12-25');
  s.eq('the page knows it does not hold the pay rules',x.run('_hrmPolicyFull()'),false);
  x=page(makeDb(seed),WORKER,{deny:p=>deny(p)||/public/.test(p)||p.indexOf('forRole')>0});
  await x.run('loadHRMData()');await settle();
  s.eq('both copies unreadable: still loaded, on the defaults',x.run('hrmDataLoaded+","+hrmPolicies.defaultShiftStart+","+_hrmPolicyFull()'),'true,09:00,false');
  s.eq('one failed notice read costs only its own notices',x.run('_myHRMNotifs().map(n=>n._id).join()'),'n1');
  x=page(makeDb(seed),STORE,{deny});
  await x.run('loadHRMData()');await settle();
  s.eq('the store login gets its notices',x.run('_myHRMNotifs().map(n=>n._id).sort().join()'),'n2,n5');
  x=page(makeDb(seed),FULFIL,{deny});
  await x.run('loadHRMSession4Data()');
  s.eq('the fulfilment login gets its notices without any staff read',x.run('_myHRMNotifs().map(n=>n._id).join()')+'|'+x.rec.reads.some(p=>/^employees/.test(p)),'n2|false');
  // two callers at once
  x=page(makeDb(seed),WORKER,{deny});
  await Promise.all([x.run('loadHRMData()'),x.run('loadHRMData()')]);await settle();
  s.eq('two callers at once make one load',x.rec.reads.filter(p=>/^employees/.test(p)).length,1);
  // owners
  x=page(makeDb(seed),AFNAN,{deny:()=>false});
  await x.run('loadHRMData()');await settle();
  s.eq('an owner still reads everything, and the real rules',x.run('allEmployees.length+","+allPayslips.length+","+(allHRMNotifs.length>=6)+","+hrmPolicies.workingDaysPerMonth+","+_hrmPolicyFull()'),'2,2,true,30,true');
  x=page(makeDb(seed),AFNAN,{deny:p=>/^hrm_policies/.test(p)});
  await x.run('loadHRMData()');await settle();
  s.eq('an owner whose rules did not load: no staff list to work pay out on default rules, but the notices are there',x.run('hrmDataLoaded+","+allEmployees.length+","+allHRMNotifs.length'),'false,0,6');
  const auth=require('fs').readFileSync(require('path').join(__dirname,'..','js/auth.js'),'utf8');
  s.ok('sign-in starts the load for the store and the notices for the fulfilment login',/role==='store'\)\{\s*loadStoreData\(\);\s*if\(typeof loadHRMData==='function'\)loadHRMData\(\);/.test(auth)&&/role==='fulfillment'\)\{[\s\S]{0,140}loadHRMSession4Data\(\);/.test(auth));
}

async function dismiss(s){
  s.section('a notice for everyone, dismissed by two people, stays dismissed for both');
  const n={title:'x',forRole:'all',readBy:[],createdAt:1};
  const db=makeDb({'hrm_notifications/n1':n});
  const mem=[Object.assign({_id:'n1'},n)];
  const a=page(db,AFNAN,{notices:mem}),b=page(db,MUSTAFA,{notices:mem});   // both pages opened before either dismissed it
  await a.run("window.hrmDismissNotif('n1')");await b.run("window.hrmDismissNotif('n1')");
  s.eq('both names are on it',J(db.get('hrm_notifications/n1').readBy),J(['afnan','mustafa']));
  s.eq('gone from the second page',b.run('_myHRMNotifs().length'),0);
  await b.run("window.hrmDismissNotif('n1')");
  s.eq('pressing twice adds nobody twice',J(db.get('hrm_notifications/n1').readBy),J(['afnan','mustafa']));
}

async function figures(s){
  s.section('salary figures: the payslip\'s own, or the basic salary, never a third sum');
  const files=['js/payroll-core.js','js/hrm.js'],e=EMP('ZED','Zed Worker',{_id:'ZED',username:'zed',basicSalary:26000,loanMonthlyDeduction:1000});
  const asked=[],prev=over=>({pslipPreviewFor:async(emp,per)=>{asked.push(emp._id+' '+per.periodStart+'..'+per.periodEnd);return Object.assign({unread:'',doc:{employeeId:emp._id,netPayable:22222,presentDays:9,absentDeduction:0,totalDeductions:3778}},over||{});}});
  let x=page(makeDb({}),MUSTAFA,{files,employees:[e],policies:{workingDaysPerMonth:26},globals:prev()});
  s.eq('the estimate is the payslip for the running month',(await x.run("_hrmEstimate(allEmployees[0],{present:9,late:0,absent:4})")).net+' '+asked[0],'22222 ZED 2026-12-01..2026-12-31');
  x=page(makeDb({}),MUSTAFA,{files,employees:[e],policies:{workingDaysPerMonth:26},globals:prev({unread:'read failed'})});
  s.eq('a figure that could not be read in full is not shown',await x.run("_hrmEstimate(allEmployees[0],{absent:4})"),null);
  x=page(makeDb({}),WORKER,{files,employees:[e],policies:{staffCopy:true},globals:prev()});
  s.eq('a login that may not read the pay rules gets no estimate',await x.run("_hrmEstimate(allEmployees[0],{absent:4})"),null);
  // the period sheet
  x=page(makeDb({}),AFNAN,{files,employees:[e,EMP('E2','Two',{_id:'E2'})],policies:{workingDaysPerMonth:26,attendanceCountsFrom:'2026-12-10'},globals:{
    pslipPreviewFor:async emp=>({unread:emp._id==='E2'?'read failed':'',doc:{netPayable:emp._id==='E2'?1:22222,status:'draft'}})}});
  x.run("globalThis.R=[{employeeId:'ZED',employeeName:'Zed Worker',netPayable:5,_notCreated:true},{employeeId:'E2',employeeName:'Two',netPayable:5,_notCreated:true}]");
  s.eq('a person with no payslip yet: the payslip figures; the one not read in full is named',J(await x.run("_paySheetSlipFigures(R,_payPeriodOf('monthly','2026-12-01'))"))+' '+x.run("R.map(r=>r.netPayable+''+r._notCreated).join()"),'["Two"] 22222true,1true');
  const w=x.run("_paySheetWarn({today:'2026-12-17',noPunchDays:['2026-12-03','2026-12-11','2026-12-17'],failedDays:['2026-12-04','2026-12-12']},_payPeriodOf('monthly','2026-12-01'))");
  s.eq('warned about counted days only, never today',J([w.noPunchDays,w.failedDays]),J([['2026-12-11'],['2026-12-12']]));
  // the attendance card on the Me page
  for(const [label,who,emps,want] of [['a manager',MUSTAFA,[EMP('MUSTAFA','Mustafa',{_id:'MUSTAFA',username:'mustafa'})],'K40 ID not set'],['a login with no staff record',FULFIL,[],'No staff record for this login']]){
    x=page(makeDb({}),who,{files,employees:emps,policies:{staffCopy:true},page:'me',globals:{hrmDataLoaded:true}});
    x.app.el('wrk-att-label').textContent='Loading…';
    await x.run('_populateWorkerHRMWidget()');
    s.eq('the Me card does not stay on Loading: '+label,x.app.el('wrk-att-label').textContent,want);
  }
}

// The staff form as a person leaves it: what the form showed (the record on this page), with `x` typed over it.
function typeForm(p,emp,x){
  const v=k=>emp[k]==null?'':emp[k];
  p.set(Object.assign({'ef-name':v('name'),'ef-username':v('username'),'ef-designation':v('designation'),'ef-department':v('department'),'ef-salary':v('basicSalary'),'ef-join':v('joinDate'),'ef-k40':v('k40UserId'),
    'ef-shift-start':v('shiftStart'),'ef-shift-end':v('shiftEnd'),'ef-phone':v('phone'),'ef-cnic':v('cnic'),'ef-bank':v('bankAccount'),'ef-status':v('status')||'active','ef-address':v('address'),'ef-notes':v('notes'),
    'ef-paycycle':v('payCycle')||'monthly','ef-paytype':v('payType')||'fixed'},x||{}));
  p.app.el('ef-onpayroll').checked=emp.onPayroll!==false;
}
async function staffForm(s){
  s.section('staff form: only what the person changed is saved');
  const e=EMP('E1','Fake One',{username:'f1',basicSalary:52000,phone:'1',bankAccount:'OLD',department:'Stores'});
  const db=makeDb({'employees/E1':e}),mem=[Object.assign({_id:'E1'},e)];
  let m=page(db,MUSTAFA,{employees:mem});
  m.run("window.hrmEditEmployee('E1')");
  await db.api.updateDoc(db.api.doc({},'employees','E1'),{basicSalary:60000,bankAccount:'NEW'});     // an owner, while the form is open
  typeForm(m,mem[0],{'ef-phone':'0300'});
  await m.run("window.hrmSaveEmployee('E1')");
  let r=db.get('employees/E1');
  s.eq('the phone is saved; the raise and the new bank account stay',[r.phone,r.basicSalary,r.bankAccount].join(),'0300,60000,NEW');
  s.eq('the page now knows the raise',m.emps.length&&m.run('allEmployees[0].basicSalary'),60000);
  s.eq('one update, the phone and the time only',J(db.log.writes.filter(w=>w.op==='update'&&w.path==='employees/E1'&&w.via==='tx').map(w=>Object.keys(w.data).sort())),'[["phone","updatedAt"]]');
  // the same field
  m=page(db,MUSTAFA,{employees:[Object.assign({_id:'E1'},r)]});
  m.run("window.hrmEditEmployee('E1')");
  await db.api.updateDoc(db.api.doc({},'employees','E1'),{basicSalary:65000});
  typeForm(m,r,{'ef-salary':'62000','ef-notes':'x'});
  await m.run("window.hrmSaveEmployee('E1')");
  s.eq('both changed the salary: nothing is saved',db.get('employees/E1').basicSalary+'|'+db.get('employees/E1').notes,'65000|undefined');
  s.ok('and the person is told which field and the new value',/someone else changed the basic salary to PKR 65,000/.test(J(m.toasts)),J(m.toasts));
  await m.run("window.hrmSaveEmployee('E1')");
  s.eq('a second press is a choice: the typed value is saved',db.get('employees/E1').basicSalary+'|'+db.get('employees/E1').notes,'62000|x');
  // nothing changed
  const n=db.log.writes.length;
  m=page(db,MUSTAFA,{employees:[Object.assign({_id:'E1'},db.get('employees/E1'))]});
  m.run("window.hrmEditEmployee('E1')");typeForm(m,db.get('employees/E1'));
  await m.run("window.hrmSaveEmployee('E1')");
  s.eq('nothing changed: nothing written',db.log.writes.length-n,0);

  s.section('new staff: one press, one person; one username, one person');
  const db2=makeDb({'employees/E1':EMP('E1','Fake One',{username:'f1'}),'employees/E2':EMP('E2','Gone Two',{username:'g2',status:'inactive'})});
  const all=()=>listOf(db2,'employees').map(x=>x.name).sort().join();
  let a=page(db2,AFNAN,{employees:listOf(db2,'employees')});
  const add=async(name,user)=>{a.run('window.hrmAddEmployee()');typeForm(a,EMP('',name),{'ef-username':user});await Promise.all([a.run("window.hrmSaveEmployee('')"),a.run("window.hrmSaveEmployee('')")]);};
  await add('New Three','n3');
  s.eq('a double press makes one person',all(),'Fake One,Gone Two,New Three');
  await add('Other','F1');
  s.eq('a username in use is refused, capitals or not',all()+'|'+/already used by Fake One/.test(J(a.toasts)),'Fake One,Gone Two,New Three|true');
  a.run('globalThis.confirm=()=>false');
  await add('Back Two','g2');
  s.eq('a username of somebody who left: asked, and No saves nothing',all(),'Fake One,Gone Two,New Three');
  a.run('globalThis.confirm=()=>true');
  await add('Back Two','g2');
  s.eq('Yes saves it',all(),'Back Two,Fake One,Gone Two,New Three');
  a=page(db2,AFNAN,{employees:[]});                                        // a page opened before New Three existed
  await add('Four','n3');
  s.eq('the server is asked too, not only this page',all(),'Back Two,Fake One,Gone Two,New Three');
}

async function advances(s){
  s.section('advances entered by an owner: nothing lost, doubled or below zero');
  const db=makeDb({'employees/E1':EMP('E1','Fake One')}),emps=[Object.assign({_id:'E1'},EMP('E1','Fake One'))];
  const a=page(db,AFNAN,{employees:emps}),b=page(db,AMMAR,{employees:emps});       // both pages opened at balance 0
  const ask=(p,amt)=>{p.set({'adv-emp':'E1','adv-amt':amt,'adv-reason':'x','adv-plan':'1','adv-notes':''});return p.run('window.advSubmitRequest()');};
  const now=()=>db.get('employees/E1').advanceBalance+'/'+listOf(db,'advance_requests').length;
  await ask(a,3000);await ask(b,1000);
  s.eq('two owners, one with an old page: both amounts are owed',now(),'4000/2');
  await Promise.all([ask(a,500),ask(a,500)]);
  s.eq('a double press is one advance',now(),'4500/3');
  for(const x of ['-2000','0.4','2.5','0'])await ask(a,x);
  s.eq('a minus, a part of a rupee or zero is refused',now(),'4500/3');
  s.ok('and says why',/whole number of rupees/.test(J(a.toasts)));
  const db2=makeDb({}),c=page(db2,AFNAN,{employees:emps});
  await ask(c,100);
  s.eq('no staff record on the server: no request is left behind without its balance',listOf(db2,'advance_requests').length,0);
}
async function twoLoans(s){
  s.section('an old employee with two loans: pausing one leaves the other running');
  const L=(id,m,x)=>Object.assign({employeeId:'E1',employeeName:'Fake One',status:'active',monthlyDeduction:m,totalAmount:m*5,remainingBalance:m*5,approvedAt:1},x||{});
  const db=makeDb({'employees/E1':EMP('E1','Fake One',{loanMonthlyDeduction:3000}),'loans/L1':L('L1',2000),'loans/L2':L('L2',1000),'loans/L3':L('L3',700,{status:'completed'}),'loans/L4':L('L4',900,{employeeId:'E2'})});
  const p=page(db,AFNAN,{employees:[Object.assign({_id:'E1'},db.get('employees/E1'))],loans:listOf(db,'loans')});
  p.run('globalThis.confirm=()=>true');
  const st=()=>['L1','L2'].map(i=>db.get('loans/'+i).status).join()+' '+db.get('employees/E1').loanMonthlyDeduction+' '+p.run('allEmployees[0].loanMonthlyDeduction');
  await p.run("window.loanPause('L2')");s.eq('pause the 1,000 one',st(),'active,paused 2000 2000');
  await p.run("window.loanPause('L1')");s.eq('pause the other: nothing is taken',st(),'paused,paused 0 0');
  await p.run("window.loanResume('L1')");await p.run("window.loanResume('L2')");s.eq('resume both: 3,000 again',st(),'active,active 3000 3000');
  await db.api.updateDoc(db.api.doc({},'loans','L2'),{status:'completed'});         // finished meanwhile, this page does not know
  await p.run("window.loanPause('L2')");s.eq('a loan that finished meanwhile is not touched',db.get('loans/L2').status+db.get('employees/E1').loanMonthlyDeduction,'completed3000');
  s.ok('and the person is told',/already completed/.test(J(p.toasts)),J(p.toasts));
}

async function bugLists(s){
  s.section('bug reports: a comment or a vote keeps the others');
  const db=makeDb({'bug_reports/B1':{title:'x',comments:[],upvotes:[]}}),bug={_id:'B1',title:'x',comments:[],upvotes:[]};
  const p=who=>{const x=page(db,who,{files:['js/shared.js']});x.run('session='+J(who)+';allBugs='+J([bug]));return x;},a=p(AFNAN),b=p(MUSTAFA);     // both pages opened before either wrote
  for(const [x,t] of [[a,'one'],[b,'two']]){x.set({'bug-comment-B1':t});await x.run("window.bugAddComment('B1')");await x.run("window.bugUpvote('B1')");}
  s.eq('both comments',db.get('bug_reports/B1').comments.map(c=>c.text).join(),'one,two');
  s.eq('both votes',db.get('bug_reports/B1').upvotes.join(),'afnan,mustafa');
  await b.run("window.bugUpvote('B1')");
  s.eq('taking a vote back takes only that one',db.get('bug_reports/B1').upvotes.join(),'afnan');
}
async function offline(s){
  s.section('a save without a connection says so');
  const app=loadApp({files:['js/shared.js'],globals:{navigator:{onLine:false}}}),wait=ms=>new Promise(r=>setTimeout(r,ms));
  const said=()=>/No internet\. Your change is not saved yet/.test(app.el('toast').textContent||'');
  app.run('_gvLastInput=0;_gvQuietUntil=0;_gvWriteStart()');await wait(320);
  s.eq('a save the app makes by itself says nothing',said(),false);
  app.run('_gvWriteStop();_gvLastInput=Date.now();_gvWriteStart()');await wait(320);
  s.eq('a save somebody made: words, not only the logo',said(),true);
  app.run('_gvWriteStop()');
  app.run("navigator.onLine=true;document.getElementById('toast').textContent='';_gvLastInput=Date.now();_gvWriteStart()");await wait(320);
  s.eq('with a connection: no words',said(),false);
  app.run('navigator.onLine=false;_gvWriteOfflineNote()');
  s.eq('the connection goes while it saves: said then',said(),true);
  app.run('_gvWriteStop()');
}
async function notesLeave(s){
  s.section('notes: the last second of typing survives a reload');
  const mem={},store={getItem:k=>k in mem?mem[k]:null,setItem:(k,v)=>{mem[k]=String(v);},removeItem:k=>{delete mem[k];}};
  const P={title:'T',visibility:'shared',ownerUid:'uid-afnan',updatedAt:5,blocks:[{id:'a',type:'paragraph',text:'hello'}]};
  const db=makeDb({'notes_pages/N1':P}),open=who=>page(db,who||AFNAN,{files:['js/notes.js'],globals:{localStorage:store}});
  const type=(p,t)=>p.run(`_notesEditPage={id:'N1',title:'T',visibility:'shared',ownerUid:'uid-afnan',updatedAt:5};_notesEditBlocks=[{id:'a',type:'paragraph',text:${J(t)}}];_notesSaveDebounced()`);
  let p=open();
  type(p,'hello more');
  p.run('updateDoc=()=>new Promise(()=>{})');                                   // the page goes before the write gets out
  p.run('_notesFlush()');
  s.eq('the write did not get out',db.get('notes_pages/N1').blocks[0].text,'hello');
  let q=open(MUSTAFA);await q.run('loadNotesData()');
  s.eq('somebody else on this device does not get it',db.get('notes_pages/N1').blocks[0].text,'hello');
  q=open();await q.run('loadNotesData()');
  s.eq('the next load finishes the save',db.get('notes_pages/N1').blocks[0].text+'|'+q.run('notesPages[0].blocks[0].text')+'|'+Object.keys(mem).length,'hello more|hello more|0');
  // a save that landed, or somebody else's, is never written over
  p=open();type(p,'old words');p.run('updateDoc=()=>new Promise(()=>{});_notesFlush()');
  q=open();await q.run('loadNotesData()');
  s.eq('the page was saved since: it stays, the old words are dropped',db.get('notes_pages/N1').blocks[0].text+'|'+Object.keys(mem).length,'hello more|0');
  p=open();type(p,'landed');await p.run('_notesFlush()');await settle();
  s.eq('a save that gets through leaves nothing behind',db.get('notes_pages/N1').blocks[0].text+'|'+Object.keys(mem).length,'landed|0');
  p.run('_notesFlush()');
  s.eq('nothing waiting: leaving writes nothing',Object.keys(mem).length,0);
}

async function leaveBalances(s){
  s.section('leave balances count the days payroll took by itself');
  const days={},P={'7':{p1:{time:'09:00',type:'in',timestamp:'2026-12-01T09:00:00'}}};
  for(let d=1;d<=17;d++)days['2026-12-'+String(d).padStart(2,'0')]=[3,4,8].includes(d)?{}:P;        // three working days without a punch
  const pol={leaveActive:true,leaveAutoDeduct:true,leaveFrom:'2026-12-01',leaveDaysAnnual:2,leaveDaysCasual:7,leaveDaysSick:7,leaveAnnualAfterMonths:0};
  const e=EMP('E1','Fake One',{_id:'E1',k40UserId:'7',joinDate:'2020-01-01'});
  const seed={'employees/E1':e,'leave_adjustments/E1_2026-12-08':{employeeId:'E1',date:'2026-12-08',type:'casual',reason:'machine'}};
  const go=async(x)=>{const p=page(makeDb(seed),AFNAN,Object.assign({files:['js/payroll-core.js','js/hrm.js','js/hrm-leave.js'],employees:[e],policies:pol,days},x));
    p.run('_hleavePaint=()=>{}');await p.run("_hleaveAutoLoad('2026',_hleavePolicyNow())");return p;};
  let p=await go();
  s.eq('read, and ready',p.run('_hleaveUi.auto.status'),'ready');
  s.eq('two off annual, the reversed day given back',p.run("(b=>b.annual.remaining+' '+b.annual.auto+' '+b.casual.remaining)(hleaveBalance(_hleavePolicyNow(),[],'E1','2026',_hleaveAutoOf('E1','2026'),''))"),'0 2 7');
  s.eq('the same days the payslip attendance took',J(await p.run("_computeAttendanceRange('2026-12-01','2026-12-16',{today:'2026-12-17'}).then(r=>r.byEmp.E1.leaveDays.filter(x=>x.auto).map(x=>x.d+x.t))")),J(['2026-12-03annual','2026-12-04annual']));
  p=await go({globals:{rtdbGet:async()=>{throw new Error('off');}}});
  s.eq('attendance that could not be read is said, never counted as no days',p.run("_hleaveUi.auto.status+' '+_hleaveAutoOf('E1','2026')"),'unread undefined');
  const src=require('fs').readFileSync(require('path').join(__dirname,'..','js/hrm-leave.js'),'utf8');
  s.ok('the Balances tab and the request form both use them',/hleaveBalance\(pol,u\.rows,e\._id,u\.year,_hleaveAutoOf\(/.test(src)&&/hleaveBalance\(pol,u\.rows,emp1\._id,fy,_hleaveAutoOf\(/.test(src));
}

module.exports=async function(){
  const s=suite('hrm-office-fixes');
  await loader(s);
  await dismiss(s);
  await figures(s);
  await staffForm(s);
  await advances(s);
  await twoLoans(s);
  await bugLists(s);
  await offline(s);
  await notesLeave(s);
  await leaveBalances(s);
  return s;
};
