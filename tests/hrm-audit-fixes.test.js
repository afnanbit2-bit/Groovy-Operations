/* ───────────────────────────────────────────────────────────
   HRM audit fixes (Ammar, 16 Dec 2026) — js/hrm.js. Four items from a read-only audit of origin/main:
   1. advance approval is ONE transaction that re-reads the request and the employee;
   2. the employee form never writes advanceBalance / loanBalance;
   3. staff-controlled text is escaped wherever it is interpolated into HTML;
   4. the monthly attendance count does not charge absences for days before a real join date.

   Each section was run once against the OLD js/hrm.js (git show HEAD:js/hrm.js) and failed there.
   FAKE names and amounts only — this repo is public. No real Firestore or RTDB.
   ─────────────────────────────────────────────────────────── */
'use strict';
const {loadApp,suite}=require('./harness');
const {makeDb,makeRtdb}=require('./hrm-fake-db');

const OWNER={uid:'u1',name:'Afnan',u:'afnan',title:'Co-Founder',role:'owner',email:'afnan@groovy.op'};
const OWNER2={uid:'u2',name:'Ammar',u:'ammar',title:'Co-Founder',role:'owner',email:'ammar@groovy.op'};
const QUIET={log(){},warn(){},error(){},info(){}};
const clone=x=>JSON.parse(JSON.stringify(x));

// ── item 1 ──────────────────────────────────────────────────
function advRig(db,sess){
  const employees=[{_id:'E1',name:'Fake One',username:'f1',status:'active',designation:'Tester',paygrade:'P1',basicSalary:30000,advanceBalance:1000}];
  const advances=[{_id:'A1',id:'A1',employeeId:'E1',employeeName:'Fake One',amount:5000,reason:'test',requestedBy:'Someone',requestedAt:1000,status:'pending',approvedBy:'',approvedAt:0,rejectionReason:'',paidVia:'',paidOn:'',paidBy:'',monthDeductionPlan:1,remainingBalance:5000}];
  const globals=Object.assign({},db.api,{console:QUIET,hrmPolicies:null,_advTab:'all',_icon:()=>'',allEmployees:employees,allAdvances:advances,allHRMNotifs:[],storeNotifications:[],
    prompt:()=>'cash'});
  const app=loadApp({files:['js/hrm.js'],session:sess,currentPage:'hrm-advances',globals});
  return{app,employees,advances,toasts:()=>app.state.toasts};
}

async function item1(s){
  s.section('1. advance approval: two stale copies approve the same request');
  try{
    const db=makeDb({
      'advance_requests/A1':{id:'A1',employeeId:'E1',employeeName:'Fake One',amount:5000,status:'pending',approvedBy:'',approvedAt:0},
      'employees/E1':{name:'Fake One',username:'f1',advanceBalance:1000}
    });
    const a=advRig(db,OWNER),b=advRig(db,OWNER2);   // both load the request as pending, the balance as 1000
    await a.app.run("window.advApprove('A1')");
    await b.app.run("window.advApprove('A1')");
    s.eq('the balance was added ONCE (1000 + 5000)',db.get('employees/E1').advanceBalance,6000);
    s.eq('the request is approved, by the first approver',db.get('advance_requests/A1').approvedBy,'Afnan');
    s.ok('the second approver gets a clear refusal toast',b.toasts().some(t=>/already approved/i.test(t)&&/nothing was changed/i.test(t)),JSON.stringify(b.toasts()));
    s.ok('the second approver did not get a success toast',!b.toasts().some(t=>/Advance approved ✓/.test(t)));
    s.eq('the first approver got the success toast',a.toasts().filter(t=>/Advance approved ✓/.test(t)).length,1);
    s.eq('one approval activity row only',a.app.state.activity.length+b.app.state.activity.length,1);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('1. the balance used is the one re-read, not the in-memory copy');
  try{
    const db=makeDb({
      'advance_requests/A1':{id:'A1',employeeId:'E1',employeeName:'Fake One',amount:5000,status:'pending'},
      'employees/E1':{name:'Fake One',username:'f1',advanceBalance:1000}
    });
    const a=advRig(db,OWNER);
    db.put('employees/E1',{name:'Fake One',username:'f1',advanceBalance:3000});   // another writer moved it after this tab loaded
    await a.app.run("window.advApprove('A1')");
    s.eq('3000 (re-read) + 5000, not 1000 (stale) + 5000',db.get('employees/E1').advanceBalance,8000);
    s.eq('the in-memory employee follows',a.employees[0].advanceBalance,8000);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('1. a failed commit writes neither document');
  try{
    const db=makeDb({
      'advance_requests/A1':{id:'A1',employeeId:'E1',employeeName:'Fake One',amount:5000,status:'pending'},
      'employees/E1':{name:'Fake One',username:'f1',advanceBalance:1000}
    },{allow:(op,p)=>p!=='employees/E1'});
    const a=advRig(db,OWNER);
    await a.app.run("window.advApprove('A1')");
    s.eq('the request is still pending',db.get('advance_requests/A1').status,'pending');
    s.eq('the balance is unchanged',db.get('employees/E1').advanceBalance,1000);
    s.ok('a failure toast',a.toasts().some(t=>/Approve failed/.test(t)));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}
}

// ── item 2 ──────────────────────────────────────────────────
function empRig(db,employees,sess,extra){
  const globals=Object.assign({},db.api,{console:QUIET,hrmPolicies:null,_icon:()=>'',allEmployees:employees,allAdvances:[],allLoans:[],allIncrementLogs:[],allHRMNotifs:[],storeNotifications:[],
    _empFilterQ:'',_empFilterDept:'',_empFilterPay:'',_empFilterPending:false},extra||{});
  return loadApp({files:['js/hrm.js'],session:sess||OWNER,currentPage:'hrm-employees',globals});
}
const fillForm=(app,v)=>Object.keys(v).forEach(k=>{app.el(k).value=String(v[k]);});

async function item2(s){
  s.section('2. the employee form: advance and loan balance are display-only');
  try{
    const db=makeDb({'employees/E1':{name:'Fake One',username:'f1',status:'active',basicSalary:30000,advanceBalance:7000,loanBalance:9000,loanMonthlyDeduction:500}});
    const emps=[Object.assign({_id:'E1'},db.get('employees/E1'))];
    const app=empRig(db,emps);
    app.run("window.hrmEditEmployee('E1')");
    const h=app.bodyHtml('hrm-modal-back');
    s.ok('no editable input for the advance balance',!/<input[^>]*id="ef-adv"/.test(h));
    s.ok('no editable input for the loan balance',!/<input[^>]*id="ef-loan"/.test(h));
    s.ok('the stored figures are still shown (7,000 and 9,000)',/id="ef-adv-ro"[^>]*>[^<]*7,000/.test(h)&&/id="ef-loan-ro"[^>]*>[^<]*9,000/.test(h),h.match(/id="ef-adv-ro"[^>]*>[^<]*/)+'');
    // an old page still open, or a console, could leave values in elements with the old ids: they must not be read
    fillForm(app,{'ef-name':'Fake One','ef-username':'f1','ef-salary':'31000','ef-adv':'1','ef-loan':'2'});
    await app.run("window.hrmSaveEmployee('E1')");
    s.ok('the edit saved (salary changed)',db.get('employees/E1').basicSalary===31000,JSON.stringify(app.state.toasts));
    s.eq('advanceBalance in the database is unchanged',db.get('employees/E1').advanceBalance,7000);
    s.eq('loanBalance in the database is unchanged',db.get('employees/E1').loanBalance,9000);
    s.eq('advanceBalance in the page state is unchanged',emps[0].advanceBalance,7000);
    s.eq('loanBalance in the page state is unchanged',emps[0].loanBalance,9000);
    s.eq('loanMonthlyDeduction is still untouched',db.get('employees/E1').loanMonthlyDeduction,500);
    const upd=db.log.plain.filter(w=>w.op==='update'&&w.path==='employees/E1').length;
    s.ok('the save was a plain update of the employee',upd===1);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('2. a new employee starts at 0 and 0');
  try{
    const db=makeDb({});
    const emps=[];
    const app=empRig(db,emps);
    app.run('window.hrmAddEmployee()');
    fillForm(app,{'ef-name':'Fake New','ef-username':'fnew','ef-salary':'20000','ef-adv':'555','ef-loan':'666'});
    await app.run("window.hrmSaveEmployee('')");
    const id=db.ids('employees')[0];
    s.ok('the employee was created',!!id,JSON.stringify(app.state.toasts));
    const d=id?db.get('employees/'+id):{};
    s.eq('advanceBalance starts at 0',d.advanceBalance,0);
    s.eq('loanBalance starts at 0',d.loanBalance,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}
}

module.exports=async function(){
  const s=suite('hrm-audit-fixes');
  await item1(s);
  await item2(s);
  return s.done?s.done():s;
};
