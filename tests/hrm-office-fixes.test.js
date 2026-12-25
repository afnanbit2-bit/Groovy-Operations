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

module.exports=async function(){
  const s=suite('hrm-office-fixes');
  await loader(s);
  await dismiss(s);
  return s;
};
