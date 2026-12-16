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

module.exports=async function(){
  const s=suite('hrm-audit-fixes');
  await item1(s);
  return s.done?s.done():s;
};
