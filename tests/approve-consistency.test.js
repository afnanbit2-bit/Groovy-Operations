/* Groovy Operations — approve-time consistency check: refuse to approve a saved draft when the person's pay type or pay basis changed since it was prepared.
   Drives the REAL js/hrm.js, js/payroll-core.js, js/payroll-individual.js over the in-memory Firestore of tests/hrm-fake-db.js. All people and amounts are FAKE (public repo).
   Clock: Thursday 2026-12-17, 13:00 in Pakistan. */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const {loadApp,suite}=require('./harness');
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const J=JSON.stringify;

const ROOT=path.join(__dirname,'..');
const NOW=Date.UTC(2026,11,17,8,0,0);
const TODAY='2026-12-17';
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const USERS=[{u:'afnan',name:'Owner One',role:'owner'},{u:'ammar',name:'Owner Two',role:'owner'},{u:'mustafa',name:'Manager One',role:'manager'}];
const POLM={workingDaysPerMonth:26,payrollStartDate:'2026-11-01'};
const NOV='2026-11-01';
const ID='monthly_'+NOV+'_e1';
const EMP=x=>Object.assign({_id:'e1',id:'e1',name:'Employee A',designation:'Cutter',department:'Cutting',paygrade:'P2',basicSalary:26000,status:'active',k40UserId:'',
  payType:'fixed',payCycle:'monthly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,joinDate:'2025-01-01'},x||{});
const L=(variant,qty,price)=>({variant,qty,price});
const strip=x=>{const c=clone(x);delete c._id;delete c.id;return c;};
const silent={log(){},warn(){},error(){},info(){}};

function mkW(o){
  o=o||{};
  let x;
  const allow=hrmAllow(()=>x.F.session.u);
  const db=makeDb({},{allow});
  const rt=makeRtdb({},{});
  const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{Date:fixedDate(NOW),console:silent,
    hrmPolicies:Object.assign({},POLM,{deductionCapOn:false},o.policy||{}),allEmployees:[],allPayrollRuns:[],allPayslips:[],allLoans:[],allAdvances:[],allIncrementLogs:[],USER_DEFS:USERS,
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',
    _icon:()=>'',auth:{currentUser:null},confirm:()=>{throw new Error('no native dialog');},prompt:()=>{throw new Error('no native dialog');}});
  const app=loadApp({files:[],session:OWNER,currentPage:'hrm-payroll',globals});
  const load=f=>vm.runInContext(fs.readFileSync(path.join(ROOT,f),'utf8'),app.ctx,{filename:path.basename(f)});
  load('js/hrm.js');
  app.ctx._payCheckGate=()=>null;
  ['js/payroll-core.js','js/payroll-individual.js','js/payslip-screen.js','js/payroll-policy.js','js/purchases-core.js'].forEach(load);
  const F=app.ctx;
  x={app,F,db,
    seed(emps,slips){
      (emps||[]).forEach(e=>{db.put('employees/'+e._id,strip(e));F.allEmployees.push(clone(e));});
      (slips||[]).forEach(sl=>{db.put('payslips/'+(sl._id||sl.id),strip(sl));F.allPayslips.push(Object.assign({},clone(sl),{_id:sl._id||sl.id}));});
    },
    /* the person is changed on the server only: this tab's own list still shows the old record (an open page) */
    setEmpServer:(id,patch)=>{db.put('employees/'+id,Object.assign({},db.get('employees/'+id),patch));},
    /* a page opened after the change */
    reload(){
      F.allEmployees.length=0;F.allPayslips.length=0;
      db.ids('employees').forEach(id=>F.allEmployees.push(Object.assign({_id:id},db.get('employees/'+id))));
      db.ids('payslips').forEach(id=>F.allPayslips.push(Object.assign({_id:id},db.get('payslips/'+id))));
    },
    slip:id=>db.get('payslips/'+id)
  };
  x.seed(o.employees);
  return x;
}

module.exports=async function(){
  const s=suite('approve-consistency');

  s.section('main app, an open page: a saved-and-approved fixed payslip for a person who was switched to old-style piece pay after the page loaded');
  try{
    const w=mkW({employees:[EMP({payCycle:'weekly'})],policy:{payrollStartDate:'2026-12-01'}});
    w.setEmpServer('e1',{payType:'piece',cutMasterAlias:'Master B'});           // the server has the new type; this page's list still says fixed
    const r=await w.F.pindSaveSlip('e1','2026-12-07',{},{approve:true});
    s.eq('the approve is refused (nothing is written)',J([r.ok,r.code]),J([false,'stale']));
    s.eq('no payslip was written',w.db.ids('payslips').length,0);
  }catch(e){s.ok('section ran without throwing: '+e.message,false);}

  s.section('main app, stored draft: the basic salary changed since the draft was made');
  try{
    const w=mkW({employees:[EMP()]});
    const r0=await w.F.pindSaveSlip('e1',NOV,{},{});
    s.ok('a draft is saved',r0.ok&&w.slip(ID).status==='draft',r0.message);
    w.setEmpServer('e1',{basicSalary:31000});w.reload();
    const r=await w.F.pindApprove(ID,{});
    s.eq('approving the stored draft is refused as "changed"',J([r.ok,r.code]),J([false,'changed']));
    s.eq('the draft is untouched',w.slip(ID).status,'draft');
    const r2=await w.F.pindSaveSlip('e1',NOV,{},{approve:true});
    s.ok('saving again (recalculating from the person as they are now) and approving still works',r2.ok&&w.slip(ID).status==='approved'&&w.slip(ID).grossSalary===31000,r2.message);
  }catch(e){s.ok('section ran without throwing: '+e.message,false);}

  s.section('main app, stored draft: nothing changed means it is approved as before');
  try{
    const w=mkW({employees:[EMP()]});
    await w.F.pindSaveSlip('e1',NOV,{},{});
    const r=await w.F.pindApprove(ID,{});
    s.ok('an unchanged person: approved',r.ok&&w.slip(ID).status==='approved',J(r));
  }catch(e){s.ok('section ran without throwing: '+e.message,false);}

  s.section('mark paid: a simple piece payslip of PKR 0 is paid only with its reason');
  try{
    const w=mkW({employees:[EMP({payType:'piecesimple',basicSalary:0})]});
    const r0=await w.F.pindSaveSlip('e1',NOV,{pieceSimpleLines:[L('Hoodie',0,'5')],zeroPayReason:'No pieces cut this month'},{approve:true});
    s.ok('a zero slip with a reason is approved',r0.ok&&w.slip(ID).status==='approved',r0.message);
    const noReason=Object.assign({},w.slip(ID));delete noReason.zeroPayReason;w.db.put('payslips/'+ID,noReason);w.reload();
    let r=await w.F.pindMarkPaid(ID,{paidOn:TODAY,handedOverBy:'Cashier One'});
    s.eq('an approved zero slip with no reason is refused',J([r.ok,r.code]),J([false,'zero-pay-reason']));
    s.eq('...and stays approved',w.slip(ID).status,'approved');
    w.db.put('payslips/'+ID,Object.assign({},w.slip(ID),{zeroPayReason:'No pieces cut this month'}));w.reload();
    r=await w.F.pindMarkPaid(ID,{paidOn:TODAY,handedOverBy:'Cashier One'});
    s.ok('with the reason it is paid as before',r.ok&&w.slip(ID).status==='paid',r.message);
    const v=mkW({employees:[EMP({payType:'piecesimple',basicSalary:0})]});
    await v.F.pindSaveSlip('e1',NOV,{pieceSimpleLines:[L('Hoodie',10,'5')]},{approve:true});
    r=await v.F.pindMarkPaid(ID,{paidOn:TODAY,handedOverBy:'Cashier One'});
    s.ok('a piece slip with pay needs no reason',r.ok&&v.slip(ID).status==='paid',r.message);
    const f=mkW({employees:[EMP()]});
    await f.F.pindSaveSlip('e1',NOV,{},{approve:true});
    r=await f.F.pindMarkPaid(ID,{paidOn:TODAY,handedOverBy:'Cashier One'});
    s.ok('a fixed slip is paid as before',r.ok&&f.slip(ID).status==='paid',r.message);
  }catch(e){s.ok('section ran without throwing: '+e.message,false);}

  console.log('\n'+'─'.repeat(60));
  return s;
};
