/* ───────────────────────────────────────────────────────────
   HRM pay cycles, step 2 (Dec 2026): js/hrm.js — what happens when a payslip is MARKED PAID, how a payslip is EDITED, and the
   Loans page for loans with no fixed installment.
   What this drives: the REAL js/hrm.js over the in-memory Firestore of tests/hrm-fake-db.js — real batches, an OPTIMISTIC
   runTransaction (a commit whose reads moved runs the callback again), and "rules" that refuse payroll_runs to anyone but the
   owners (Mustafa writes payslips, employees, loans and advance requests, not runs). The clock is fixed: Thursday 2026-12-10,
   13:00 in Pakistan. All people, ids and amounts are FAKE (this repo is public).

   Held here (each guard was reverted once and a named assertion failed — the list is in the report):
     · one transaction per payslip: employee balances, loans (oldest first, completed at zero, a paymentHistory entry the Loans page
       reads) and advance requests (eligibility: approved or already handed over, money left, approved after the last "Clear active
       advances", never a removed/rejected/pending one) move together or not at all
     · a payslip is applied ONCE: twice in a row, "Mark all" after a single pay, two calls at the same moment, a payslip paid on
       another device while this page still shows it unpaid
     · a balance that moved since processing is never taken below zero (the payslip says X, the balance holds Y -> Y, and the toast says so)
     · an overlapping PAID payslip refuses the payment (read from the server now, and re-read inside the transaction)
     · Mustafa pays one payslip and edits one, and neither writes payroll_runs; he cannot mark all
     · "Mark all": one payment per payslip, the summary names who was skipped and why, the run is written paid only when every
       payslip is paid, with totals from ALL its payslips
     · the payslip edit: recalculated from the period pay, the daily rate from the MONTHLY figure, capped by the balances and the
       pay, a variable installment typed in, refused on a paid payslip, a reason required
     · the Loans page: "Installment: variable", no "0 of 0 months", a New Loan without a monthly deduction, the history's period
   Not proven: real Firestore/SDK behaviour, a real screen, the live data. ─────────────────────────────────────────────────── */
'use strict';
const {loadApp,suite}=require('./harness');
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const J=JSON.stringify;

const NOW=Date.UTC(2026,11,10,8,0,0);   // Thu 2026-12-10 08:00 UTC = 13:00 PKT
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const MANAGER={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const WORKER={uid:'u4',name:'Worker One',u:'zed',role:'worker',email:'zed@groovy.op'};
const POLICY={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3};
const RID='fortnightly_2026-12-01';
const NAME={e1:'Employee A',e2:'Employee B',e3:'Employee C',e4:'Employee D',e5:'Employee E',e6:'Employee F',e7:'Employee G',e9:'Employee Z',ghost:'Employee Ghost'};
const nameOf=e=>NAME[e]||('Employee '+e.toUpperCase());

const EMP=(id,name,x)=>Object.assign({_id:id,id,name,username:id,designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,
  status:'active',k40UserId:'',payCycle:'fortnightly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0},x||{});
// a payslip of the 1–15 Dec run: gross 13000 (nobody absent), no deductions unless the test says so
const SL=(e,x)=>Object.assign({id:RID+'_'+e,payrollRunId:RID,month:'2026-12',cycle:'fortnightly',periodStart:'2026-12-01',periodEnd:'2026-12-15',
  periodLabel:'1–15 Dec 2026',employeeId:e,employeeName:nameOf(e),designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:13000,
  monthlyBasic:26000,workingDays:26,presentDays:10,lateDays:0,lateAbsentEquivalent:0,effectiveAbsentDays:0,actualAbsentDays:0,dailyRate:1000,absentDeduction:0,
  grossSalary:13000,advanceDeduction:0,loanDeduction:0,loanVariable:false,purchasingDeduction:0,otherDeductions:0,totalDeductions:0,netPayable:13000,status:'draft',
  paidVia:'',paidOn:'',paidBy:'',notes:'',manualAdjustments:[]},x||{});
const RUN=(x)=>Object.assign({id:RID,month:'2026-12',year:2026,monthName:'December',cycle:'fortnightly',periodStart:'2026-12-01',periodEnd:'2026-12-15',
  periodLabel:'1–15 Dec 2026',status:'processed',processedBy:'Owner One',processedAt:1000,totalEmployees:1,totalGrossSalary:13000,totalDeductions:0,
  totalNetPayable:13000,totalAdvanceCleared:0,totalLoanCleared:0,notes:''},x||{});
const LOAN=(id,e,rem,x)=>Object.assign({_id:id,id,employeeId:e,employeeName:nameOf(e),totalAmount:rem,monthlyDeduction:0,startMonth:'',endMonth:'',
  totalMonths:0,status:'active',remainingBalance:rem,paymentHistory:[],approvedAt:100,source:'salary_sheet'},x||{});
const ADV=(id,e,rem,x)=>Object.assign({_id:id,id,employeeId:e,employeeName:nameOf(e),amount:rem,status:'approved',approvedAt:100,
  remainingBalance:rem,paidOn:'',source:'salary_sheet'},x||{});

/* A fresh app: the real js/hrm.js over a fresh fake Firestore. o.runs/o.slips/o.loans/o.advances seed BOTH the database and the page's memory;
   o.dbSlips seeds the database ONLY (the page has not seen them); o.deny = ['employees/e3', …] makes the rules refuse writes to those paths. */
function mkApp(o){
  o=o||{};
  const strip=x=>{const c=clone(x);delete c._id;return c;};
  const seed={};
  const emps=clone(o.employees||[]);
  emps.forEach(e=>{seed['employees/'+e._id]=strip(e);});
  (o.runs||[]).forEach(r=>{seed['payroll_runs/'+(r._id||r.id)]=strip(r);});
  (o.slips||[]).concat(o.dbSlips||[]).forEach(x=>{seed['payslips/'+(x._id||x.id)]=strip(x);});
  (o.loans||[]).forEach(l=>{seed['loans/'+l._id]=strip(l);});
  (o.advances||[]).forEach(a=>{seed['advance_requests/'+a._id]=strip(a);});
  const base=hrmAllow(()=>app.ctx.session.u),deny=o.deny||[];
  const db=makeDb(seed,{allow:(op,p)=>deny.indexOf(p)>=0?false:base(op,p)});
  const rt=makeRtdb(o.days||{});
  const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{
    Date:fixedDate(o.now||NOW),console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:POLICY,allEmployees:emps,
    allPayrollRuns:clone(o.runs||[]).map(r=>Object.assign({_id:r._id||r.id},r)),
    allPayslips:clone(o.slips||[]).map(x=>Object.assign({_id:x._id||x.id},x)),
    allLoans:clone(o.loans||[]),allAdvances:clone(o.advances||[]),allIncrementLogs:[],
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,_payrollMonth:'2026-12',
    hrmS4DataLoaded:o.s4===undefined?true:o.s4,_loanFilter:'all',_advTab:'all',
    _icon:()=>'',auth:{currentUser:null}
  },o.globals||{});
  const app=loadApp({files:['js/hrm.js'],session:o.session||OWNER,currentPage:o.page||'hrm-payroll',globals});
  return{app,db,rt,F:app.ctx,run:c=>app.run(c),w:n=>app.ctx.window[n]};
}
const lastToast=x=>x.app.state.toasts[x.app.state.toasts.length-1]||'';
const clearState=x=>{x.app.state.toasts.length=0;x.app.state.confirms.length=0;x.app.state.activity.length=0;};
const sel=(x,cycle,key)=>{x.app.run(`_payrollCycle=${J(cycle)};_payrollPeriodKey=${J(key||'')}`);};
const writes=(x,col)=>x.db.log.writes.concat(x.db.log.plain).filter(w=>w.path.indexOf(col+'/')===0);

module.exports=async function(){
  const s=suite('hrm-payroll-pay');

  // ═════════════════════════ 1. THE PURE HELPERS ═════════════════════════
  const A0=mkApp();const F=A0.F;
  s.section('allocating a deduction to loan and advance records');
  try{
    const l=(id,rem,at,x)=>LOAN(id,'e1',rem,Object.assign({approvedAt:at},x||{}));
    const t=F._payLoanTargets([l('L2',500,200),l('L1',300,100),l('Lp',900,50,{status:'paused'}),l('Lr',900,60,{status:'removed'}),l('Lc',0,40,{status:'completed'}),
      l('Lz',0,70),LOAN('Lo','e2',999,{approvedAt:10}),l('Lb',200,100)],'e1');
    s.eq('loan targets: this employee\'s ACTIVE loans with money left, oldest first, a tie broken by id',t.map(x=>x._id).join(),'L1,Lb,L2');
    const adv=(id,rem,at,x)=>ADV(id,'e1',rem,Object.assign({approvedAt:at},x||{}));
    const a=F._payAdvanceTargets([adv('R2',500,200),adv('R1',300,100),adv('Rp',400,150,{status:'paid',paidOn:'2026-11-01'}),adv('Rr',900,60,{status:'rejected'}),adv('Rq',900,60,{status:'pending'}),
      adv('Rx',900,60,{status:'removed'}),adv('Rz',0,70),ADV('Ro','e2',999),adv('Rn',250,0)],'e1',0);
    s.eq('advance targets (never cleared): approved, and "paid" with money left; not rejected/pending/removed/empty/other people; a missing approval date counts as the oldest',a.map(x=>x._id).join(),'Rn,R1,Rp,R2');
    const a2=F._payAdvanceTargets([adv('R1',300,100),adv('R2',500,200),adv('R3',700,300)],'e1',200);
    s.eq('after a "Clear active advances" at 200: a request approved AT 200 or before is ignored (strictly after counts)',a2.map(x=>x._id).join(),'R3');
    s.eq('the latest clear in an employee\'s history is the marker',F._payClearedAt({advanceClears:[{at:100},{at:900},{at:300}]}),900);
    s.eq('no clears = 0',F._payClearedAt({})+F._payClearedAt(null),0);
    const al=F._payAllocate([LOAN('A','e1',1500),LOAN('B','e1',6500)],2000);
    s.eq('allocation: oldest first up to what each has left',al.parts.map(p=>p.doc._id+':'+p.amount+':'+p.remainingAfter).join(),'A:1500:0,B:500:6000');
    s.eq('...nothing left over',al.rest,0);
    const al2=F._payAllocate([LOAN('A','e1',700)],2000);
    s.eq('allocation: what no record can take is reported as the rest',al2.parts.length+':'+al2.rest,'1:1300');
    s.eq('allocation of nothing / of a negative / of junk gives nothing',[0,-5,NaN,'x'].map(v=>F._payAllocate([LOAN('A','e1',100)],v).parts.length).join(),'0,0,0,0');
    s.eq('allocation with no records: all of it is the rest',F._payAllocate([],300).rest,300);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('run totals and the ids a payslip of another cycle could have');
  try{
    const sl=[SL('e1',{status:'paid',advanceDeduction:1000,totalDeductions:1000,netPayable:12000,applied:{advance:700,loan:0}}),SL('e2',{advanceDeduction:500,totalDeductions:500,netPayable:12500}),
      SL('e3',{status:'paid',loanDeduction:200,totalDeductions:200,netPayable:12800})];
    const t=F._payRunTotals(sl);
    s.eq('totals count every payslip',[t.totalEmployees,t.totalGrossSalary,t.totalDeductions,t.totalNetPayable].join(),'3,39000,1700,37300');
    s.eq('"cleared" counts the PAID ones only, and what was really applied when the payslip says so',[t.totalAdvanceCleared,t.totalLoanCleared].join(),'700,200');
    s.eq('an empty run is all zeros',J(F._payRunTotals([])),J({totalEmployees:0,totalGrossSalary:0,totalDeductions:0,totalNetPayable:0,totalAdvanceCleared:0,totalLoanCleared:0}));
    const ids=F._payOverlapSlipIds('e1',F._payPeriodOf('fortnightly','2026-12-05'));
    s.eq('a 15-day period overlaps the month and the three weeks that touch it (not itself)',ids.slice().sort().join(),['monthly_2026-12-01_e1','weekly_2026-11-30_e1','weekly_2026-12-07_e1','weekly_2026-12-14_e1'].join());
    const idm=F._payOverlapSlipIds('e1',F._payPeriodOf('monthly','2026-12-05'));
    s.ok('a month overlaps both halves and its weeks, not itself',idm.indexOf('fortnightly_2026-12-01_e1')>=0&&idm.indexOf('fortnightly_2026-12-16_e1')>=0&&idm.indexOf('weekly_2026-11-30_e1')>=0&&idm.indexOf('weekly_2026-12-28_e1')>=0&&idm.indexOf('monthly_2026-12-01_e1')<0);
    s.ok('a week touching two months finds both months and the halves',F._payOverlapSlipIds('e1',F._payPeriodOf('weekly','2026-12-02')).indexOf('monthly_2026-11-01_e1')>=0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 2. ONE PAYSLIP: WHAT IT MOVES ═════════════════════════
  const scenario=(extra)=>Object.assign({
    employees:[EMP('e1','Employee A',{advanceBalance:5000,loanBalance:8000}),EMP('e2','Employee B',{advanceBalance:777,loanBalance:555})],
    runs:[RUN({totalEmployees:1})],
    slips:[SL('e1',{advanceDeduction:3000,loanDeduction:2000,totalDeductions:5000,netPayable:8000})],
    loans:[LOAN('L1','e1',1500,{approvedAt:100}),LOAN('L2','e1',6500,{approvedAt:200}),LOAN('Lp','e1',500,{approvedAt:50,status:'paused'}),LOAN('Lr','e1',700,{approvedAt:60,status:'removed'}),
      LOAN('Lc','e1',0,{approvedAt:40,status:'completed'}),LOAN('Lo','e2',999,{approvedAt:10})],
    advances:[ADV('R1','e1',2000,{approvedAt:100}),ADV('R2','e1',3000,{approvedAt:200}),ADV('Rx','e1',900,{approvedAt:20,status:'rejected'}),ADV('Rq','e1',800,{approvedAt:0,status:'pending'}),
      ADV('Rg','e1',400,{approvedAt:10,status:'removed'}),ADV('Ro','e2',777,{approvedAt:10})]
  },extra||{});
  const SID=RID+'_e1';

  s.section('marking one payslip paid moves the employee, the loans and the advance requests in ONE transaction');
  try{
    const x=mkApp(scenario());
    clearState(x);
    await x.w('markPayslipPaid')(SID);
    s.eq('exactly ONE transaction committed (no batch, no plain write)',[x.db.log.txCommits,x.db.log.batches,x.db.log.plain.length].join(),'1,0,0');
    const sp=x.db.get('payslips/'+SID);
    s.eq('the payslip is paid, on the Pakistan day, by the signed-in owner',[sp.status,sp.paidOn,sp.paidBy,typeof sp.paidAt].join(),'paid,2026-12-10,Owner One,number');
    s.eq('the employee: advance 5000 - 3000, loan 8000 - 2000',[x.db.get('employees/e1').advanceBalance,x.db.get('employees/e1').loanBalance].join(),'2000,6000');
    const l1=x.db.get('loans/L1'),l2=x.db.get('loans/L2');
    s.eq('loans go oldest first: L1 (1500) is paid off and completed, L2 takes the other 500',[l1.remainingBalance,l1.status,typeof l1.completedAt,l2.remainingBalance,l2.status].join(),'0,completed,number,6000,active');
    s.eq('the history entry has the shape the Loans page reads, plus the period and the payslip',J(l2.paymentHistory),J([{month:'2026-12',period:'1–15 Dec 2026',slipId:SID,amountDeducted:500,remainingAfter:6000}]));
    s.eq('...and L1\'s',J(l1.paymentHistory),J([{month:'2026-12',period:'1–15 Dec 2026',slipId:SID,amountDeducted:1500,remainingAfter:0}]));
    s.eq('a paused, a removed, a completed loan and another employee\'s loan are NOT touched',
      ['Lp','Lr','Lc','Lo'].map(i=>{const d=x.db.get('loans/'+i);return d.remainingBalance+':'+d.status+':'+d.paymentHistory.length;}).join(),'500:paused:0,700:removed:0,0:completed:0,999:active:0');
    const r1=x.db.get('advance_requests/R1'),r2=x.db.get('advance_requests/R2');
    s.eq('advance requests oldest first: R1 (2000) settled -> remaining 0, status paid, repaidAt, paidOn filled',[r1.remainingBalance,r1.status,typeof r1.repaidAt,r1.paidOn].join(),'0,paid,number,2026-12-10');
    s.eq('...R2 takes the other 1000 and stays approved',[r2.remainingBalance,r2.status,r2.repaidAt].join(),'2000,approved,');
    s.eq('rejected, pending, removed requests and another employee\'s request are NOT touched',['Rx','Rq','Rg','Ro'].map(i=>x.db.get('advance_requests/'+i).remainingBalance+':'+x.db.get('advance_requests/'+i).status).join(),'900:rejected,800:pending,400:removed,777:approved');
    s.eq('the payslip records what it was applied to',J([sp.appliedLoans,sp.appliedAdvances]),J([[{loanId:'L1',amount:1500},{loanId:'L2',amount:500}],[{requestId:'R1',amount:2000},{requestId:'R2',amount:1000}]]));
    s.eq('...and how much, and who',[sp.applied.advance,sp.applied.loan,sp.applied.by,typeof sp.applied.at].join(),'3000,2000,afnan,number');
    s.eq('nothing else was written: no payroll_runs, no other employee',writes(x,'payroll_runs').length+':'+writes(x,'employees').map(w=>w.path).join(),'0:employees/e1');
    s.ok('the page memory follows the commit: employee, loans, requests, payslip',
      x.F.allEmployees[0].advanceBalance===2000&&x.F.allLoans.find(l=>l._id==='L2').remainingBalance===6000&&x.F.allLoans.find(l=>l._id==='L2').paymentHistory.length===1&&
      x.F.allAdvances.find(a=>a._id==='R1').status==='paid'&&x.F.allPayslips[0].status==='paid');
    s.eq('the activity verb is unchanged',x.app.state.activity.map(a=>a.action).join(),'Payslip paid');
    s.ok('the toast says what was applied',/Employee A marked paid ✓ · advance − PKR 3,000 · loan − PKR 2,000 · 2 loan records updated \(completed\) · 2 advance requests paid down \(settled\)/.test(lastToast(x)),lastToast(x));
    s.ok('the confirm named the period and the amounts',/Mark Employee A paid for 1–15 Dec 2026\?\nNet: PKR 8,000\nAdvance cleared: PKR 3,000\nLoan cleared: PKR 2,000/.test(x.app.state.confirms[0]));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('advance requests: after "Clear active advances", and a request already handed over');
  try{
    const x=mkApp(scenario({
      employees:[EMP('e1','Employee A',{advanceBalance:2500,loanBalance:0,advanceClears:[{at:150,by:'afnan',amount:9999,reason:'clean slate'}]})],
      slips:[SL('e1',{advanceDeduction:2000,totalDeductions:2000,netPayable:11000})],
      loans:[],
      advances:[ADV('Rold','e1',5000,{approvedAt:100}),                                   // approved BEFORE the clear: ignored
                ADV('Rpaid','e1',1200,{approvedAt:200,status:'paid',paidOn:'2026-11-20'}),  // cash already handed over, money still owed: eligible
                ADV('Rnew','e1',3000,{approvedAt:300})]
    }));
    await x.w('markPayslipPaid')(SID);
    s.eq('the request cleared by hand (approved before the clear) is untouched',x.db.get('advance_requests/Rold').remainingBalance,5000);
    const rp=x.db.get('advance_requests/Rpaid'),rn=x.db.get('advance_requests/Rnew');
    s.eq('a request with status "paid" (cash handed over) and money left stays eligible: settled, its paidOn is kept',[rp.remainingBalance,rp.status,rp.paidOn,typeof rp.repaidAt].join(),'0,paid,2026-11-20,number');
    s.eq('the next request takes the rest',rn.remainingBalance,2200);
    s.eq('the employee balance dropped by the 2000 withheld',x.db.get('employees/e1').advanceBalance,500);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('a remainder no record can take lowers only the employee balance; a missing employee record changes nothing');
  try{
    const x=mkApp(scenario({loans:[LOAN('L1','e1',1000,{approvedAt:100})],advances:[],
      employees:[EMP('e1','Employee A',{advanceBalance:4000,loanBalance:8000})]}));
    await x.w('markPayslipPaid')(SID);
    s.eq('loan 2000 asked, the only loan record holds 1000: the record is completed, the employee balance drops by 2000',[x.db.get('loans/L1').remainingBalance,x.db.get('loans/L1').status,x.db.get('employees/e1').loanBalance].join(),'0,completed,6000');
    s.ok('the toast says part of the loan and of the advance had no record to go on',/PKR 1,000 of the loan had no active loan record/.test(lastToast(x))&&/PKR 3,000 of the advance had no open advance request/.test(lastToast(x)),lastToast(x));
    const g=mkApp({employees:[EMP('e9','Employee Z')],runs:[RUN()],slips:[SL('ghost',{advanceDeduction:100,totalDeductions:100,netPayable:12900})]});
    await g.w('markPayslipPaid')(RID+'_ghost');
    s.eq('a payslip whose employee record is gone is still marked paid',g.db.get('payslips/'+RID+'_ghost').status,'paid');
    s.eq('...no employee was written',writes(g,'employees').length,0);
    s.ok('...and the toast says no balance was changed',/the employee record was not found, so no balance was changed/.test(lastToast(g)),lastToast(g));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('a balance that moved since processing is never taken below zero');
  try{
    const x=mkApp(scenario());
    // after processing, a clean slate was recorded: the employee now holds 1000 advance and 500 loan
    x.db.put('employees/e1',Object.assign(x.db.get('employees/e1'),{advanceBalance:1000,loanBalance:500}));
    await x.w('markPayslipPaid')(SID);
    const e=x.db.get('employees/e1'),sp=x.db.get('payslips/'+SID);
    s.eq('the balances went to 0, not below',[e.advanceBalance,e.loanBalance].join(),'0,0');
    s.eq('the payslip records what was really applied (1000 and 500), not what it asked (3000, 2000)',[sp.applied.advance,sp.applied.loan,sp.advanceDeduction,sp.loanDeduction].join(),'1000,500,3000,2000');
    s.eq('loans only got the 500 (L1 first, completed)',[x.db.get('loans/L1').remainingBalance,x.db.get('loans/L1').status,x.db.get('loans/L2').remainingBalance].join(),'1000,active,6500');
    s.ok('the toast says it differs from the payslip',/NOTE: the payslip asked for advance PKR 3,000 and loan PKR 2,000, but their balances had changed, so PKR 1,000 and PKR 500 were applied/.test(lastToast(x)),lastToast(x));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('end to end: the pay does not cover the advance -> the balance drops only by what was withheld');
  try{
    const x=mkApp({employees:[EMP('e3','Employee C',{advanceBalance:20000,loanBalance:3000,loanMonthlyDeduction:2000})],
      loans:[LOAN('L1','e3',3000,{monthlyDeduction:2000})],advances:[ADV('R1','e3',20000)]});
    sel(x,'fortnightly','');clearState(x);
    await x.w('processPayroll')();
    const sp0=x.db.get('payslips/'+RID+'_e3');
    s.eq('processing took 13000 of the advance (all the pay) and nothing of the loan',[sp0.grossSalary,sp0.advanceDeduction,sp0.loanDeduction,sp0.netPayable].join(),'13000,13000,0,0');
    await x.w('markPayslipPaid')(RID+'_e3');
    s.eq('the employee: advance 20000 - 13000; the loan is untouched',[x.db.get('employees/e3').advanceBalance,x.db.get('employees/e3').loanBalance].join(),'7000,3000');
    s.eq('the request: 20000 - 13000',x.db.get('advance_requests/R1').remainingBalance,7000);
    s.eq('the loan record: nothing was taken',x.db.get('loans/L1').remainingBalance+':'+x.db.get('loans/L1').paymentHistory.length,'3000:0');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 3. ONLY ONCE ═════════════════════════
  s.section('a payslip is applied ONCE: twice, after "Mark all", at the same moment, and from a page that does not know');
  try{
    const x=mkApp(scenario());
    await x.w('markPayslipPaid')(SID);
    const dump=x.db.dump();clearState(x);
    await x.w('markPayslipPaid')(SID);
    s.ok('the second press: "Already paid.", nothing written, nothing asked',lastToast(x)==='Already paid.'&&x.db.dump()===dump&&x.app.state.confirms.length===0);

    // two calls at the same moment (two tabs): one applies, the other finds it paid inside the transaction
    const y=mkApp(scenario());
    const both=await Promise.all([y.F._payMarkPaidTx(SID).then(()=>'ok',e=>e.code),y.F._payMarkPaidTx(SID).then(()=>'ok',e=>e.code)]);
    s.eq('exactly one of two simultaneous calls succeeds, the other is told it is already paid',both.slice().sort().join(),'already-paid,ok');
    s.ok('...the contended transaction really ran again (more attempts than commits)',y.db.log.attempts>y.db.log.txCommits,y.db.log.attempts+' attempts, '+y.db.log.txCommits+' commits');
    s.eq('...the balances moved ONCE',[y.db.get('employees/e1').advanceBalance,y.db.get('employees/e1').loanBalance].join(),'2000,6000');
    s.eq('...the loan has ONE history entry',y.db.get('loans/L2').paymentHistory.length,1);

    // two button presses at the same moment: the second never reaches the database
    const z=mkApp(scenario());
    await Promise.all([z.w('markPayslipPaid')(SID),z.w('markPayslipPaid')(SID)]);
    s.eq('a double press pays once (one confirm, one commit)',[z.app.state.confirms.length,z.db.log.txCommits].join(),'1,1');

    // "Mark all" after a single pay does not apply that payslip again
    const m=mkApp({employees:[EMP('e1','Employee A',{advanceBalance:3000}),EMP('e2','Employee B',{advanceBalance:3000})],runs:[RUN({totalEmployees:2})],
      slips:[SL('e1',{advanceDeduction:1000,totalDeductions:1000,netPayable:12000}),SL('e2',{advanceDeduction:1000,totalDeductions:1000,netPayable:12000})],advances:[ADV('R1','e1',3000),ADV('R2','e2',3000)]});
    sel(m,'fortnightly','');
    await m.w('markPayslipPaid')(RID+'_e1');
    await m.w('markAllPaid')();
    s.eq('Employee A was paid once (3000 - 1000), Employee B once',[m.db.get('employees/e1').advanceBalance,m.db.get('employees/e2').advanceBalance].join(),'2000,2000');
    s.eq('...and so were their requests',[m.db.get('advance_requests/R1').remainingBalance,m.db.get('advance_requests/R2').remainingBalance].join(),'2000,2000');
    s.ok('the confirm of "Mark all" counted only the unpaid payslip',/Mark all 1 employees paid for 1–15 Dec 2026\?/.test(m.app.state.confirms[m.app.state.confirms.length-1]));

    // paid on another device while this page still shows it unpaid
    const st=mkApp(scenario());
    st.db.put('payslips/'+SID,Object.assign(st.db.get('payslips/'+SID),{status:'paid',paidOn:'2026-12-09',applied:{at:1,by:'ammar',advance:3000,loan:2000}}));
    const before=st.db.dump();clearState(st);
    await st.w('markPayslipPaid')(SID);
    s.ok('a payslip paid elsewhere is refused inside the transaction: nothing written, the page is told',st.db.dump()===before&&/Already paid/.test(lastToast(st)),lastToast(st));
    s.eq('...and the page now shows what the server has: paid, by whom',[st.F.allPayslips[0].status,st.F.allPayslips[0].applied.by].join(),'paid,ammar');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('a payslip that cannot be marked: refused with nothing written');
  try{
    const bad=(label,o,sess,expect)=>{
      return(async()=>{
        const x=mkApp(Object.assign(scenario(),o||{},{session:sess||OWNER}));
        const b=x.db.dump();clearState(x);
        await x.w('markPayslipPaid')(SID);
        s.ok(label,x.db.dump()===b&&x.db.log.commits===0&&expect.test(lastToast(x)),lastToast(x));
        return x;
      })();
    };
    await bad('a worker is refused',{},WORKER,/Owners and Mustafa only/);
    const oc=mkApp(scenario());oc.db.fail.fromCache=true;clearState(oc);
    await oc.w('markPayslipPaid')(SID);
    s.ok('an offline (cached) answer for the paid payslips is refused: nothing written',oc.db.log.commits===0&&/couldn't read the latest payslips/.test(lastToast(oc)),lastToast(oc));
    const fr=mkApp(scenario());fr.db.fail.commit=()=>new Error('commit exploded');clearState(fr);
    const b2=fr.db.dump();
    await fr.w('markPayslipPaid')(SID);
    s.ok('a failed commit: nothing written, memory unchanged, the toast says so',fr.db.dump()===b2&&/Mark paid failed: commit exploded/.test(lastToast(fr))&&fr.F.allPayslips[0].status==='draft'&&fr.F.allEmployees[0].advanceBalance===5000&&fr.F.allLoans.find(l=>l._id==='L1').remainingBalance===1500,lastToast(fr));
    const c=mkApp(scenario());c.app.ctx.confirm=m=>{c.app.state.confirms.push(m);return false;};
    await c.w('markPayslipPaid')(SID);
    s.ok('answering No in the confirm writes nothing',c.db.log.commits===0&&c.F.allPayslips[0].status==='draft');
    const nf=mkApp(scenario());
    await nf.w('markPayslipPaid')('no-such-slip');
    s.ok('an unknown payslip id does nothing',nf.db.log.commits===0&&nf.app.state.confirms.length===0);

    // loans and advances not loaded yet
    const u1=mkApp(scenario({s4:false}));
    u1.app.ctx.loadHRMSession4Data=async()=>{};   // the load never finishes setting the flag
    await u1.w('markPayslipPaid')(SID);
    s.ok('loans and advances still loading and the load does not finish: refused, nothing written',u1.db.log.commits===0&&/haven't loaded yet/.test(lastToast(u1)),lastToast(u1));
    const u2=mkApp(scenario({s4:false}));
    u2.app.ctx.loadHRMSession4Data=async()=>{u2.app.ctx.hrmS4DataLoaded=true;};
    await u2.w('markPayslipPaid')(SID);
    s.ok('...but if the load finishes first, the payment goes ahead',u2.db.log.txCommits===1,lastToast(u2));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 4. OVERLAP AT PAYMENT TIME ═════════════════════════
  s.section('a PAID payslip for overlapping days refuses the payment (read from the server, re-read inside the transaction)');
  try{
    const paidMonth=(x)=>Object.assign({id:'LP',month:'2026-12',employeeId:'e1',employeeName:'Employee A',status:'paid',paidOn:'2026-12-05',netPayable:26000,basicSalary:26000},x||{});
    const x=mkApp(scenario({dbSlips:[paidMonth()]}));   // the page has never seen it; only the server has
    const b=x.db.dump();clearState(x);
    await x.w('markPayslipPaid')(SID);
    s.ok('a paid MONTHLY payslip (written before pay cycles) found on the server refuses the 15-day payment, naming both periods',
      x.db.dump()===b&&/Mark paid failed: Employee A already has a paid payslip for December 2026, which overlaps 1–15 Dec 2026/.test(lastToast(x)),lastToast(x));

    // it becomes paid AFTER the read of the paid payslips and BEFORE the commit: the deterministic id is re-read inside the transaction
    const r=mkApp(scenario());
    const real=r.app.ctx.getDocs;let fired=false;
    r.app.ctx.getDocs=async q=>{const res=await real(q);if(q.path==='payslips'&&!fired){fired=true;r.db.put('payslips/monthly_2026-12-01_e1',paidMonth({id:'monthly_2026-12-01_e1',cycle:'monthly',periodStart:'2026-12-01',periodEnd:'2026-12-31',periodLabel:'December 2026'}));}return res;};
    const b2=r.db.dump();
    const code=await r.F._payMarkPaidTx(SID).then(()=>'paid',e=>e.code);
    s.ok('a payslip of another cycle paid in that gap is caught by the re-read inside the transaction (deterministic id)',code==='overlap'&&r.db.get('employees/e1').advanceBalance===5000&&r.db.get('payslips/'+SID).status==='draft'&&fired,code);
    s.ok('...and nothing of the payment was written (the loan, the request, the employee and the payslip are as they were)',r.db.get('loans/L2').paymentHistory.length===0&&r.db.get('advance_requests/R1').remainingBalance===2000&&r.db.get('loans/L1').status==='active'&&b2.length>0);

    // the same for a legacy payslip with a random id the page already holds as a draft
    const l=mkApp(scenario({slips:[SL('e1',{advanceDeduction:3000,loanDeduction:2000,totalDeductions:5000,netPayable:8000}),paidMonth({id:'LS9',_id:'LS9',status:'draft'})]}));
    const real2=l.app.ctx.getDocs;let fired2=false;
    l.app.ctx.getDocs=async q=>{const res=await real2(q);if(q.path==='payslips'&&!fired2){fired2=true;l.db.put('payslips/LS9',paidMonth({id:'LS9'}));}return res;};
    const code2=await l.F._payMarkPaidTx(SID).then(()=>'paid',e=>e.code);
    s.eq('a legacy (random id) draft the page holds that is paid in that gap is caught too',code2,'overlap');

    // not a conflict
    const d=mkApp(scenario({slips:[SL('e1',{advanceDeduction:3000,loanDeduction:2000,totalDeductions:5000,netPayable:8000}),paidMonth({id:'monthly_2026-12-01_e1',_id:'monthly_2026-12-01_e1',cycle:'monthly',periodStart:'2026-12-01',periodEnd:'2026-12-31',status:'draft'})]}));
    await d.w('markPayslipPaid')(SID);
    s.eq('an UNPAID draft of another cycle over the same days does not block the payment',d.db.get('payslips/'+SID).status,'paid');
    const adj=mkApp(scenario({dbSlips:[paidMonth({id:'fortnightly_2026-12-16_e1',cycle:'fortnightly',periodStart:'2026-12-16',periodEnd:'2026-12-31',month:'2026-12'})]}));
    await adj.w('markPayslipPaid')(SID);
    s.eq('a paid payslip for the NEXT half (no common day) does not block it',adj.db.get('payslips/'+SID).status,'paid');
    const oth=mkApp(scenario({dbSlips:[paidMonth({employeeId:'e2',id:'LPo'})]}));
    await oth.w('markPayslipPaid')(SID);
    s.eq('another employee\'s paid payslip is no conflict',oth.db.get('payslips/'+SID).status,'paid');
    const wk=mkApp(scenario({dbSlips:[paidMonth({id:'weekly_2026-12-07_e1',cycle:'weekly',periodStart:'2026-12-07',periodEnd:'2026-12-13',month:'2026-12'})]}));
    clearState(wk);await wk.w('markPayslipPaid')(SID);
    s.ok('a paid WEEK inside the half refuses it too',wk.db.get('payslips/'+SID).status==='draft'&&/7–13 Dec 2026/.test(lastToast(wk)),lastToast(wk));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 5. WHO MAY ═════════════════════════
  s.section('Mustafa pays one payslip (no payroll_runs write) but cannot mark all; a worker can do neither');
  try{
    const x=mkApp(scenario({session:MANAGER}));
    clearState(x);
    await x.w('markPayslipPaid')(SID);
    s.eq('Mustafa\'s single payment succeeds completely',[x.db.get('payslips/'+SID).status,x.db.get('employees/e1').advanceBalance,x.db.get('loans/L2').remainingBalance,x.db.get('advance_requests/R2').remainingBalance].join(),'paid,2000,6000,2000');
    s.eq('...and wrote no payroll run',writes(x,'payroll_runs').length,0);
    s.ok('...no failure toast',/marked paid ✓/.test(lastToast(x))&&!/failed/i.test(lastToast(x)),lastToast(x));
    const b=x.db.dump();clearState(x);
    await x.w('markAllPaid')();
    s.ok('Mustafa cannot mark all: refused, nothing written, nothing asked',x.db.dump()===b&&/Only Afnan or Ammar/.test(lastToast(x))&&x.app.state.confirms.length===0);
    const w=mkApp(scenario({session:WORKER}));clearState(w);
    await w.w('markPayslipPaid')(SID);await w.w('markAllPaid')();
    s.ok('a worker can do neither',w.db.log.commits===0&&w.app.state.confirms.length===0);
    // the rules really do refuse a run write for him (the premise of the test above)
    const r=mkApp(scenario({session:MANAGER}));
    let err=null;try{await r.app.ctx.updateDoc(r.app.ctx.doc(r.app.ctx.db,'payroll_runs',RID),{status:'paid'});}catch(e){err=e;}
    s.ok('(premise) the fake rules refuse Mustafa a write to payroll_runs',!!err&&/permissions/.test(err.message));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 6. MARK ALL ═════════════════════════
  const mixed=()=>({
    employees:[EMP('e1','Employee A',{advanceBalance:1000}),EMP('e2','Employee B',{loanBalance:4000}),EMP('e3','Employee C'),EMP('e4','Employee D'),EMP('e5','Employee E'),EMP('e6','Employee F',{advanceBalance:0})],
    runs:[RUN({totalEmployees:6})],
    slips:[SL('e1',{advanceDeduction:1000,totalDeductions:1000,netPayable:12000}),
           SL('e2',{loanVariable:true}),
           SL('e3'),SL('e4'),SL('e5'),
           SL('e6',{status:'paid',paidOn:'2026-12-08',paidBy:'Owner One',paidAt:5,advanceDeduction:700,totalDeductions:700,netPayable:12300,applied:{at:5,by:'afnan',advance:700,loan:0}})],
    advances:[ADV('R1','e1',1000)],
    // Employee C was already paid for the whole month before pay cycles; Employee D was paid on another device after this page loaded
    dbSlips:[{id:'LP3',month:'2026-12',employeeId:'e3',employeeName:'Employee C',status:'paid',paidOn:'2026-12-02'}]
  });

  s.section('Mark all: each payslip on its own; the summary names who was left out and why; the run is NOT written paid');
  try{
    const o=mixed();
    const x=mkApp(o);
    // Employee D is paid in the database behind this page's back
    x.db.put('payslips/'+RID+'_e4',Object.assign(x.db.get('payslips/'+RID+'_e4'),{status:'paid',paidOn:'2026-12-09',paidBy:'Owner Two',applied:{at:9,by:'ammar',advance:0,loan:0}}));
    sel(x,'fortnightly','');clearState(x);
    await x.w('markAllPaid')();
    const c=x.app.state.confirms[0],t=lastToast(x);
    s.ok('the confirm: 4 payslips to pay (A, C, D, E), names the period, and names the one NOT included (variable installment)',/^Mark all 4 employees paid for 1–15 Dec 2026\?/.test(c)&&/NOT included — loan installment not entered: Employee B/.test(c),c);
    s.ok('the summary: 2 paid, 1 already paid (Employee D), 2 not paid with their reasons',
      /^2 paid · PKR 25,000/.test(t)&&/1 already paid: Employee D/.test(t)&&/2 not paid: Employee B \(loan installment not entered\); Employee C \(already paid for December 2026, which overlaps this period\)/.test(t),t);
    s.eq('paid: A and E',['e1','e2','e3','e4','e5','e6'].map(e=>x.db.get('payslips/'+RID+'_'+e).status).join(),'paid,draft,draft,paid,paid,paid');
    s.eq('Employee A\'s advance balance moved once (1000 -> 0) and the request settled',[x.db.get('employees/e1').advanceBalance,x.db.get('advance_requests/R1').remainingBalance,x.db.get('advance_requests/R1').status].join(),'0,0,paid');
    s.eq('Employee B (variable) and Employee C (overlap) were not touched',[x.db.get('employees/e2').loanBalance,x.db.get('payslips/'+RID+'_e2').status,x.db.get('payslips/'+RID+'_e3').status].join(),'4000,draft,draft');
    s.eq('some payslips are left, so the RUN is not written paid (and nothing wrote payroll_runs)',[x.db.get('payroll_runs/'+RID).status,writes(x,'payroll_runs').length].join(),'processed,0');
    s.ok('...and the page shows "Partly paid", derived from the payslips',x.F._payRunStatus(x.F._payrollRunForPeriod(x.F._payCurrentPeriod()))==='partial');
    s.eq('the activity verb is unchanged and counts only the payments made',x.app.state.activity.map(a=>a.action+'|'+a.detail).join(),'Payroll paid|1–15 Dec 2026 — 2 employees · PKR 25,000 net');
    s.eq('each payment was its own transaction',x.db.log.txCommits,2);
    s.ok('the toast has no spurious run note: the run write was never even attempted',!/run record|run stays open/.test(t));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Mark all: when every payslip is paid the run is written paid, with totals from ALL its payslips');
  try{
    const x=mkApp({employees:[EMP('e1','Employee A',{advanceBalance:1000}),EMP('e4','Employee D'),EMP('e5','Employee E',{loanBalance:600}),EMP('e6','Employee F')],
      runs:[RUN({totalEmployees:4})],
      slips:[SL('e1',{advanceDeduction:1000,totalDeductions:1000,netPayable:12000}),SL('e4'),SL('e5',{loanDeduction:400,totalDeductions:400,netPayable:12600}),
        SL('e6',{status:'paid',paidOn:'2026-12-08',paidAt:5,advanceDeduction:700,totalDeductions:700,netPayable:12300,applied:{at:5,by:'afnan',advance:700,loan:0}})],
      loans:[LOAN('L5','e5',600)]});
    x.db.put('payslips/'+RID+'_e4',Object.assign(x.db.get('payslips/'+RID+'_e4'),{status:'paid',paidOn:'2026-12-09',applied:{at:9,by:'ammar',advance:0,loan:0}}));   // paid elsewhere
    sel(x,'fortnightly','');clearState(x);
    await x.w('markAllPaid')();
    const r=x.db.get('payroll_runs/'+RID);
    s.eq('the run is paid, by the owner, with a time',[r.status,r.paidBy,typeof r.paidAt].join(),'paid,Owner One,number');
    s.eq('its totals come from all four payslips: gross, deductions, net',[r.totalEmployees,r.totalGrossSalary,r.totalDeductions,r.totalNetPayable].join(),'4,52000,2100,49900');
    s.eq('"cleared" = what the paid payslips really applied (1000 + 0 + 0 + 700 advance, 400 loan)',[r.totalAdvanceCleared,r.totalLoanCleared].join(),'1700,400');
    s.eq('exactly one write to payroll_runs',writes(x,'payroll_runs').length,1);
    s.ok('the toast reports 2 paid and the one that was already paid, no problem',/^2 paid · PKR 24,600 · 1 already paid: Employee D$/.test(lastToast(x)),lastToast(x));
    s.eq('memory: the stale payslip was refreshed from the server, the run is paid',[x.F.allPayslips.find(p=>p.employeeId==='e4').status,x.F.allPayrollRuns[0].status].join(),'paid,paid');
    s.eq('the page status is paid and the page is locked',x.F._payRunStatus(x.F.allPayrollRuns[0]),'paid');
    s.eq('Employee E\'s loan record took the 400',[x.db.get('loans/L5').remainingBalance,x.db.get('loans/L5').paymentHistory[0].amountDeducted].join(),'200,400');
    clearState(x);await x.w('markAllPaid')();
    s.ok('Mark all again: "already paid", nothing asked, nothing written',/already paid/.test(lastToast(x))&&x.app.state.confirms.length===0);
    // no run
    const n=mkApp({employees:[EMP('e1','Employee A')]});sel(n,'fortnightly','');await n.w('markAllPaid')();
    s.eq('no run on a 15-day period: "Process the period first." (the word follows the cycle; changed in step 3 from "month")',lastToast(n),'Process the period first.');
    // only variable payslips
    const v=mkApp({employees:[EMP('e2','Employee B',{loanBalance:100})],runs:[RUN()],slips:[SL('e2',{loanVariable:true})]});sel(v,'fortnightly','');clearState(v);
    await v.w('markAllPaid')();
    s.ok('only variable payslips: nothing to mark, says why and how to fix it, asks nothing',/Nothing was marked: 1 payslip needs a loan installment typed in first \(Employee B\)/.test(lastToast(v))&&v.app.state.confirms.length===0&&v.db.log.commits===0,lastToast(v));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Mark all: what the SERVER says decides (a payslip the page does not know about, a flag the page does not know about, two presses)');
  try{
    // the page's copy of Employee B's payslip is not flagged; the server's is: the transaction refuses it
    const vl=mkApp({employees:[EMP('e1','Employee A'),EMP('e2','Employee B',{loanBalance:100})],runs:[RUN({totalEmployees:2})],slips:[SL('e1'),SL('e2')],loans:[LOAN('LV','e2',100)]});
    vl.db.put('payslips/'+RID+'_e2',Object.assign(vl.db.get('payslips/'+RID+'_e2'),{loanVariable:true}));
    sel(vl,'fortnightly','');clearState(vl);
    await vl.w('markAllPaid')();
    s.ok('a payslip flagged "variable" on the server only is still skipped, inside the transaction, and named',
      vl.db.get('payslips/'+RID+'_e1').status==='paid'&&vl.db.get('payslips/'+RID+'_e2').status==='draft'&&/1 not paid: Employee B \(loan installment not entered\)/.test(lastToast(vl)),lastToast(vl));

    // a third payslip of the run exists on the server but this page never loaded it: the run is not written paid
    const nk=mkApp({employees:[EMP('e1','Employee A'),EMP('e2','Employee B')],runs:[RUN({totalEmployees:3})],slips:[SL('e1'),SL('e2')],dbSlips:[SL('e3')]});
    sel(nk,'fortnightly','');clearState(nk);
    await nk.w('markAllPaid')();
    s.ok('the run is written paid only after the SERVER\'s payslips are all paid: here one is not, so the run stays "processed" and the toast says why',
      nk.db.get('payroll_runs/'+RID).status==='processed'&&writes(nk,'payroll_runs').length===0&&/\(the run stays open: not every payslip of this run is paid yet\)/.test(lastToast(nk))&&!/shows as paid/.test(lastToast(nk)),lastToast(nk));
    s.eq('...and the two payslips it did know are paid',['e1','e2'].map(e=>nk.db.get('payslips/'+RID+'_'+e).status).join(),'paid,paid');

    // two presses of the button at the same moment: one run of it
    const dp=mkApp({employees:[EMP('e1','Employee A',{advanceBalance:100}),EMP('e2','Employee B')],runs:[RUN({totalEmployees:2})],slips:[SL('e1',{advanceDeduction:100,totalDeductions:100}),SL('e2')],advances:[ADV('R1','e1',100)]});
    sel(dp,'fortnightly','');clearState(dp);
    await Promise.all([dp.w('markAllPaid')(),dp.w('markAllPaid')()]);
    s.eq('a double press of "Mark all" asks once and pays each payslip once',[dp.app.state.confirms.length,dp.db.log.txCommits,dp.db.get('employees/e1').advanceBalance].join(),'1,2,0');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Mark all: one refused payment does not stop the others, and rolls back only itself');
  try{
    const x=mkApp({employees:[EMP('e1','Employee A',{advanceBalance:1000}),EMP('e2','Employee B',{advanceBalance:1000}),EMP('e3','Employee C',{advanceBalance:1000})],runs:[RUN({totalEmployees:3})],
      slips:[SL('e1',{advanceDeduction:500,totalDeductions:500}),SL('e2',{advanceDeduction:500,totalDeductions:500}),SL('e3',{advanceDeduction:500,totalDeductions:500})],
      advances:[ADV('R1','e1',1000),ADV('R2','e2',1000),ADV('R3','e3',1000)],deny:['employees/e2']});
    sel(x,'fortnightly','');clearState(x);
    await x.w('markAllPaid')();
    s.eq('A and C paid; B\'s whole transaction rolled back (slip still draft, its request untouched)',
      ['e1','e2','e3'].map(e=>x.db.get('payslips/'+RID+'_'+e).status).join()+'|'+x.db.get('advance_requests/R2').remainingBalance+'|'+x.db.get('employees/e2').advanceBalance,'paid,draft,paid|1000|1000');
    s.ok('the summary names Employee B and the reason; the run is not written paid',/1 not paid: Employee B \(Missing or insufficient permissions\.\)/.test(lastToast(x))&&x.db.get('payroll_runs/'+RID).status==='processed',lastToast(x));
    // the run write itself fails: the payslips are paid, the page still shows paid, and it says so
    const y=mkApp({employees:[EMP('e1','Employee A')],runs:[RUN()],slips:[SL('e1')]});
    y.db.docs.delete('payroll_runs/'+RID);
    sel(y,'fortnightly','');clearState(y);
    await y.w('markAllPaid')();
    s.ok('a run record that cannot be written: the payslip IS paid and the toast says the run record was not updated',y.db.get('payslips/'+RID+'_e1').status==='paid'&&/the run record was not updated/.test(lastToast(y)),lastToast(y));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 7. EDITING A PAYSLIP ═════════════════════════
  const editApp=(o)=>mkApp(Object.assign({
    employees:[EMP('e2','Employee B',{advanceBalance:5000,loanBalance:4000}),EMP('e7','Employee G',{basicSalary:25001})],
    runs:[RUN({totalEmployees:3})],
    slips:[SL('e2'),SL('e4'),SL('e7',{basicSalary:12501,monthlyBasic:25001,grossSalary:12501,netPayable:12501,totalDeductions:0})]},o||{}));
  const fill=(x,v)=>{const m={'ps-present':10,'ps-late':0,'ps-absent':0,'ps-adv':0,'ps-loan':0,'ps-other':0,'ps-bonus':0,'ps-reason':'because'};Object.keys(Object.assign(m,v)).forEach(k=>{x.app.el(k).value=String(m[k]);});};
  const edit=async(x,slipId,v)=>{x.w('editPayslip')(slipId);fill(x,v);clearState(x);await x.w('savePayslipEdit')(slipId);};

  s.section('editing: recalculated from the PERIOD pay, a day costs the MONTHLY figure over the working days');
  try{
    const x=editApp();
    await edit(x,RID+'_e2',{'ps-absent':2,'ps-bonus':500});
    const p=x.db.get('payslips/'+RID+'_e2');
    s.eq('2 absent days = 2000 off the 13000 period pay, +500 bonus -> gross 11500',[p.absentDeduction,p.grossSalary,p.netPayable,p.totalDeductions].join(),'2000,11500,11500,0');
    s.ok('the override is logged with who, when, why and what changed',p.manualAdjustments.length===1&&p.manualAdjustments[0].reason==='because'&&p.manualAdjustments[0].by==='Owner One'&&p.manualAdjustments[0].changes.effectiveAbsentDays.new===2&&p.manualAdjustments[0].changes.bonus.new===500);
    s.eq('the activity verb is unchanged',x.app.state.activity.map(a=>a.action).join(),'Payslip override');
    s.eq('toast',lastToast(x),'Override saved ✓');
    // an odd salary: a payslip written with pay cycles is calculated exactly as processing does (rate not rounded)
    await edit(x,RID+'_e7',{'ps-absent':3});
    const q=x.db.get('payslips/'+RID+'_e7');
    s.eq('odd basic 25001: 3 days x 25001/26 = 2884.7 -> 2885 (the rate is NOT rounded first), gross 12501 - 2885',[q.absentDeduction,q.grossSalary].join(),'2885,9616');
    // ...which is the figure a fresh calculation gives
    s.eq('...the same as the processing row for the same inputs',x.F._computeOneRow(EMP('e7','Employee G',{basicSalary:25001}),{present:10,late:0,absent:3},POLICY,x.F._payPeriodOf('fortnightly','2026-12-05')).absentDeduction,2885);
    // a payslip written before pay cycles (no monthlyBasic) keeps the formula it always had
    const l=mkApp({employees:[EMP('e1','Employee A',{basicSalary:25001,payCycle:'monthly'})],runs:[{_id:'LR',id:'LR',month:'2026-11',status:'processed'}],
      slips:[{_id:'LS1',id:'LS1',payrollRunId:'LR',month:'2026-11',employeeId:'e1',employeeName:'Employee A',basicSalary:25001,workingDays:26,status:'draft',netPayable:25001,grossSalary:25001,advanceDeduction:0,loanDeduction:0,totalDeductions:0}]});
    await edit(l,'LS1',{'ps-absent':3});
    s.eq('a legacy payslip (no monthlyBasic) rounds the rate first, exactly as before: 3 x 962 = 2886, gross 22115',[l.db.get('payslips/LS1').absentDeduction,l.db.get('payslips/LS1').grossSalary].join(),'2886,22115');
    await edit(l,'LS1',{'ps-absent':30});
    s.eq('...and has no cap on the absence, as before (gross still floors at 0)',[l.db.get('payslips/LS1').absentDeduction,l.db.get('payslips/LS1').grossSalary].join(),'28860,0');
    // the new payslip's absence is capped at the period pay
    await edit(x,RID+'_e2',{'ps-absent':20});
    s.eq('a new payslip: 20 days x 1000 is capped at the 13000 period pay',[x.db.get('payslips/'+RID+'_e2').absentDeduction,x.db.get('payslips/'+RID+'_e2').grossSalary].join(),'13000,0');
    // the run's totals follow (owner)
    const r=x.db.get('payroll_runs/'+RID);
    s.eq('the owner\'s edit also refreshed the run totals from ALL its payslips (e2 0, e4 13000, e7 9616)',[r.totalEmployees,r.totalGrossSalary,r.totalNetPayable].join(),'3,22616,22616');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('editing: the deductions are capped by the balances and by the pay that is left');
  try{
    const x=editApp();
    const refuse=async(label,v,re)=>{
      const b=x.db.dump();await edit(x,RID+'_e2',v);
      s.ok(label,x.db.dump()===b&&re.test(lastToast(x)),lastToast(x));
    };
    await refuse('advance more than the employee\'s advance balance (5000)',{'ps-adv':5001},/advance deduction \(PKR 5,001\) is more than Employee B's advance balance \(PKR 5,000\)/);
    await refuse('loan more than the loan balance (4000)',{'ps-loan':4001},/loan deduction \(PKR 4,001\) is more than Employee B's loan balance \(PKR 4,000\)/);
    x.F.allEmployees.find(e=>e._id==='e2').advanceBalance=20000;x.F.allEmployees.find(e=>e._id==='e2').loanBalance=20000;
    await refuse('advance more than the pay that is left (13000 - 10000 other = 3000)',{'ps-adv':3001,'ps-other':10000},/advance deduction \(PKR 3,001\) is more than the pay that is left \(PKR 3,000\)/);
    await refuse('loan more than what is left after the advance (13000 - 5000)',{'ps-adv':5000,'ps-loan':8001},/loan deduction \(PKR 8,001\) is more than the pay that is left after the advance \(PKR 8,000\)/);
    await edit(x,RID+'_e2',{'ps-adv':5000,'ps-loan':8000});
    const p=x.db.get('payslips/'+RID+'_e2');
    s.eq('exactly at the caps is accepted: net 0',[p.advanceDeduction,p.loanDeduction,p.totalDeductions,p.netPayable].join(),'5000,8000,13000,0');
    // an absent day reduces the pay, so the same deductions no longer fit
    await refuse('an absence that shrinks the pay below the deductions is refused',{'ps-adv':5000,'ps-loan':8000,'ps-absent':1},/loan deduction .* is more than the pay that is left after the advance \(PKR 7,000\)/);
    await refuse('a negative number is refused',{'ps-adv':-1},/Enter numbers of zero or more/);
    await refuse('a reason is required',{'ps-reason':''},/Reason is required/);
    s.ok('and a refused edit leaves memory as it was',x.F.allPayslips.find(q=>q._id===RID+'_e2').advanceDeduction===5000);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('editing: a variable loan installment is typed in on the payslip');
  try{
    const x=mkApp({employees:[EMP('e2','Employee B',{loanBalance:8000})],runs:[RUN()],slips:[SL('e2',{loanVariable:true})],loans:[LOAN('LV','e2',8000)]});
    x.w('openPayslip')(RID+'_e2','e2');
    const modal=x.app.bodyHtml('hrm-modal-back');
    s.ok('the payslip modal says "Loan installment: variable — enter it"',/id="ps-variable-flag"[^>]*>Loan installment: variable — enter it \(use Edit\)</.test(modal));
    x.w('editPayslip')(RID+'_e2');
    const f=x.app.bodyHtml('hrm-modal-back');
    s.ok('the edit form too: a labelled field and the note',/Loan Deduction \(variable — enter it\)/.test(f)&&/Loan installment: variable — enter it above/.test(f)&&/Advance balance PKR 0 · Loan balance PKR 8,000/.test(f));
    const n=mkApp({employees:[EMP('e2','Employee B',{loanBalance:8000})],runs:[RUN()],slips:[SL('e2')]});
    n.w('openPayslip')(RID+'_e2','e2');n.w('editPayslip')(RID+'_e2');
    s.ok('an ordinary payslip shows neither',!/variable/.test(n.app.bodyHtml('hrm-modal-back')));
    // typing 0 keeps it variable; typing an amount clears it
    await edit(x,RID+'_e2',{});
    s.eq('saving with no installment keeps the flag',x.db.get('payslips/'+RID+'_e2').loanVariable,true);
    await edit(x,RID+'_e2',{'ps-loan':2000});
    const p=x.db.get('payslips/'+RID+'_e2');
    s.eq('saving an installment clears "variable" and sets the loan deduction and the net',[p.loanVariable,p.loanDeduction,p.netPayable].join(),'false,2000,11000');
    // the whole flow: a mark-all skips it before, takes it after
    const y=mkApp({employees:[EMP('e2','Employee B',{loanBalance:8000}),EMP('e3','Employee C')],runs:[RUN({totalEmployees:2})],slips:[SL('e2',{loanVariable:true}),SL('e3')],loans:[LOAN('LV','e2',8000)]});
    sel(y,'fortnightly','');clearState(y);
    await y.w('markAllPaid')();
    s.ok('Mark all pays Employee C and leaves the variable one, naming it',y.db.get('payslips/'+RID+'_e3').status==='paid'&&y.db.get('payslips/'+RID+'_e2').status==='draft'&&/1 not paid: Employee B \(loan installment not entered\)/.test(lastToast(y)),lastToast(y));
    await edit(y,RID+'_e2',{'ps-loan':2000});
    clearState(y);await y.w('markAllPaid')();
    s.eq('after the installment is typed in, Mark all takes it: the loan record and the employee drop by 2000',[y.db.get('loans/LV').remainingBalance,y.db.get('employees/e2').loanBalance,y.db.get('payroll_runs/'+RID).status].join(),'6000,6000,paid');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('a single Mark paid on a payslip whose installment was never entered asks a second, explicit question');
  try{
    const mk=()=>mkApp({employees:[EMP('e2','Employee B',{loanBalance:8000})],runs:[RUN()],slips:[SL('e2',{loanVariable:true})],loans:[LOAN('LV','e2',8000)]});
    const x=mk();
    x.app.ctx.confirm=m=>{x.app.state.confirms.push(m);return !/Loan installment not entered/.test(m);};
    await x.w('markPayslipPaid')(RID+'_e2');
    s.ok('two questions were asked; the second names the amount; answering No pays nothing',x.app.state.confirms.length===2&&/Loan installment not entered for Employee B — PKR 0 will be deducted from their loan for 1–15 Dec 2026/.test(x.app.state.confirms[1])&&x.db.log.commits===0&&x.F.allPayslips[0].status==='draft');
    const y=mk();
    await y.w('markPayslipPaid')(RID+'_e2');
    s.ok('answering Yes pays it: PKR 0 off the loan, the loan record untouched',y.db.get('payslips/'+RID+'_e2').status==='paid'&&y.db.get('loans/LV').remainingBalance===8000&&y.db.get('employees/e2').loanBalance===8000);
    const z=mkApp({employees:[EMP('e3','Employee C')],runs:[RUN()],slips:[SL('e3')]});
    await z.w('markPayslipPaid')(RID+'_e3');
    s.eq('an ordinary payslip asks only the one question',z.app.state.confirms.length,1);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('a PAID payslip cannot be edited; Mustafa\'s edit writes only the payslip');
  try{
    const x=editApp({slips:[SL('e2',{status:'paid',paidOn:'2026-12-08',paidBy:'Owner One',paidAt:5,applied:{at:5,by:'afnan',advance:0,loan:0}}),SL('e4')]});
    clearState(x);
    x.w('editPayslip')(RID+'_e2');
    s.ok('the edit form does not open on a paid payslip, and says why',x.app.bodyHtml('hrm-modal-back')===''&&/A paid payslip can't be edited/.test(lastToast(x)),lastToast(x));
    fill(x,{'ps-absent':3});const b=x.db.dump();clearState(x);
    await x.w('savePayslipEdit')(RID+'_e2');
    s.ok('a save called directly on a paid payslip is refused too, nothing written',x.db.dump()===b&&/A paid payslip can't be edited/.test(lastToast(x)));
    x.w('openPayslip')(RID+'_e2','e2');
    const paidModal=x.app.bodyHtml('hrm-modal-back');
    s.ok('the paid payslip\'s modal has no Edit and no Mark Paid button, but Download and Close',!/window\.editPayslip/.test(paidModal)&&!/window\.markPayslipPaid/.test(paidModal)&&/downloadPayslipPDF/.test(paidModal)&&/hrmCloseModal/.test(paidModal));
    x.w('openPayslip')(RID+'_e4','e4');
    const openModal=x.app.bodyHtml('hrm-modal-back');
    s.ok('an unpaid payslip\'s modal has both',/window\.editPayslip\('fortnightly_2026-12-01_e4'\)/.test(openModal)&&/window\.markPayslipPaid\('fortnightly_2026-12-01_e4'\)/.test(openModal));

    // paid on another device while the edit form is open: the transaction reads the status
    const y=editApp();
    y.w('editPayslip')(RID+'_e2');fill(y,{'ps-absent':3});
    y.db.put('payslips/'+RID+'_e2',Object.assign(y.db.get('payslips/'+RID+'_e2'),{status:'paid'}));
    const b2=y.db.dump();clearState(y);
    await y.w('savePayslipEdit')(RID+'_e2');
    s.ok('a payslip paid elsewhere while the form was open: refused inside the transaction, nothing written',y.db.dump()===b2&&/was marked paid while you were editing it/.test(lastToast(y)),lastToast(y));

    // Mustafa
    const m=editApp({session:MANAGER});
    await edit(m,RID+'_e2',{'ps-absent':2});
    s.eq('Mustafa\'s edit fully succeeds: the payslip is updated',[m.db.get('payslips/'+RID+'_e2').grossSalary,m.db.get('payslips/'+RID+'_e2').manualAdjustments[0].by].join(),'11000,Manager One');
    s.eq('...it wrote the payslip and nothing else (no payroll_runs)',writes(m,'payroll_runs').length+':'+m.db.log.txCommits,'0:1');
    s.eq('...and says it saved, not "Save failed"',lastToast(m),'Override saved ✓');
    s.eq('...the run is as it was (the owners refresh its totals)',m.db.get('payroll_runs/'+RID).totalGrossSalary,13000);
    s.eq('...but this page\'s memory has the new payslip',m.F.allPayslips.find(q=>q._id===RID+'_e2').grossSalary,11000);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 8. WHAT THE EMPLOYEE'S OWN BALANCES SAY ═════════════════════════
  s.section('the date written on a payment is the Pakistan day');
  try{
    const late=mkApp(Object.assign(scenario(),{now:Date.UTC(2026,11,10,20,30,0)}));   // 01:30 PKT on the 11th
    await late.w('markPayslipPaid')(SID);
    s.eq('20:30 UTC on the 10th is the 11th in Pakistan',late.db.get('payslips/'+SID).paidOn,'2026-12-11');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 9. THE LOANS PAGE ═════════════════════════
  s.section('the Loans page: a loan with no fixed installment says "Installment: variable"');
  try{
    const x=mkApp({employees:[EMP('e1','Employee A',{payCycle:'monthly'})]});
    const card=l=>x.F._loanCardHTML(l);
    const v=card(LOAN('V1','e1',20000,{totalAmount:20000,remainingBalance:20000}));
    s.ok('"Installment: variable", no "Monthly deduction", no "Started —", no "of 0 months"',/Installment: variable/.test(v)&&!/Monthly deduction/.test(v)&&!/Started/.test(v)&&!/Ends/.test(v)&&!/of 0 months/.test(v)&&!/NaN|undefined/.test(v),v.replace(/<[^>]+>/g,' ').replace(/\s+/g,' '));
    s.ok('...shows "0 payments · PKR 0 repaid of PKR 20,000"',/0 payments · PKR 0 repaid of PKR 20,000/.test(v));
    const h1=card(LOAN('V2','e1',15000,{totalAmount:20000,paymentHistory:[{month:'2026-12',period:'1–15 Dec 2026',slipId:'s',amountDeducted:5000,remainingAfter:15000}]}));
    s.ok('one payment: "1 payment · PKR 5,000 repaid of PKR 20,000"',/1 payment · PKR 5,000 repaid of PKR 20,000/.test(h1)&&!/1 payments/.test(h1));
    const h2=card(LOAN('V3','e1',0,{totalAmount:20000,status:'completed',completedAt:1,paymentHistory:[{amountDeducted:12000},{amountDeducted:8000}]}));
    s.ok('a completed variable loan: "2 payments · PKR 20,000 repaid of PKR 20,000"',/2 payments · PKR 20,000 repaid of PKR 20,000/.test(h2)&&/Installment: variable/.test(h2));
    const f=card(LOAN('F1','e1',20000,{totalAmount:20000,monthlyDeduction:5000,startMonth:'2026-05',endMonth:'2026-08',totalMonths:4}));
    s.ok('a loan WITH an installment reads exactly as before: "0 of 4 months", "Monthly deduction: PKR 5,000 · Started 2026-05 · Ends 2026-08"',/0 of 4 months/.test(f)&&/Monthly deduction: PKR 5,000 · Started 2026-05 · Ends 2026-08/.test(f)&&/Paid PKR 0/.test(f)&&/Total PKR 20,000/.test(f)&&!/variable/.test(f));
    const f2=card(LOAN('F2','e1',10000,{totalAmount:20000,monthlyDeduction:5000,startMonth:'2026-05',endMonth:'2026-08',totalMonths:4,paymentHistory:[{amountDeducted:5000},{amountDeducted:5000}]}));
    s.ok('2 payments of a 4-month loan: "2 of 4 months"',/2 of 4 months/.test(f2));
    const f3=card(LOAN('F3','e1',0,{totalAmount:20000,monthlyDeduction:5000,startMonth:'2026-05',endMonth:'2026-08',totalMonths:4,status:'completed',paymentHistory:[1,2,3,4,5,6,7,8].map(()=>({amountDeducted:2500}))}));
    s.ok('more payments than months (weekly payments of a monthly installment): "8 payments", never "8 of 4 months"',/8 payments/.test(f3)&&!/8 of 4 months/.test(f3));
    // the page and its tiles
    x.app.run("_loanFilter='all'");
    x.F.allLoans.push(LOAN('Vend','e1',5000,{totalAmount:5000,endMonth:'2026-12'}),LOAN('V1','e1',20000,{totalAmount:20000}),LOAN('F1','e1',20000,{totalAmount:20000,monthlyDeduction:5000,startMonth:'2026-05',endMonth:'2026-12',totalMonths:8}),
      LOAN('VC','e1',0,{totalAmount:6000,status:'completed',completedAt:Date.UTC(2026,5,5,8)}),LOAN('FC','e1',0,{totalAmount:4000,status:'completed',monthlyDeduction:1000,endMonth:'2026-03',totalMonths:4}));
    const page=x.F.renderLoansPage();
    const tile=n=>new RegExp(n+'</div><div style="font-size:\\d+px;font-weight:700;[^"]*">([^<]+)<').exec(page)[1];
    s.eq('Active Loans counts the three active loans',tile('Active Loans'),'3');
    s.eq('"Completing This Month" counts the fixed loan that ends this month and NOT a variable one (not even one that carries an end month)',tile('Completing This Month'),'1');
    s.eq('"Cleared YTD" counts a completed variable loan by the month it was completed, and a fixed one by its end month',tile('Cleared YTD'),'PKR 10,000');
    s.ok('the page has no NaN or undefined',!/NaN|undefined/.test(page));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the Loans page: History shows the period; New Loan without a monthly deduction');
  try{
    const x=mkApp({employees:[EMP('e1','Employee A',{payCycle:'monthly',loanBalance:1000,loanMonthlyDeduction:300}),EMP('e2','Employee B',{payCycle:'monthly'})],
      loans:[LOAN('V1','e1',4000,{totalAmount:5000,paymentHistory:[{month:'2026-11',amountDeducted:500,remainingAfter:4500},{month:'2026-12',period:'1–15 Dec 2026',slipId:'s',amountDeducted:500,remainingAfter:4000}]})]});
    x.w('loanShowHistory')('V1');
    const h=x.app.bodyHtml('hrm-modal-back');
    s.ok('an old entry prints its month, a new one its period; the heading says Period',/<th[^>]*>Period<\/th>/.test(h)&&/>2026-11</.test(h)&&/>1–15 Dec 2026</.test(h));
    s.ok('the header line says "Installment: variable"',/Installment: variable/.test(h));
    const e=mkApp({employees:[EMP('e1','Employee A')],loans:[LOAN('V1','e1',1000,{paymentHistory:[{month:'<b>x</b>',amountDeducted:1,remainingAfter:1}]})]});
    e.w('loanShowHistory')('V1');
    s.ok('a stored period or month is escaped',!/<b>x<\/b>/.test(e.app.bodyHtml('hrm-modal-back')));

    x.w('loanNew')();
    const form=x.app.bodyHtml('hrm-modal-back');
    s.ok('the form: the monthly deduction is optional, and says what blank means',/Monthly Deduction \(PKR\) — optional/.test(form)&&/Installment: variable — you type it on each payslip/.test(form)&&!/Monthly Deduction \(PKR\) \*/.test(form));
    const el=(id,v)=>{x.app.el(id).value=String(v);};
    el('ln-total',9000);el('ln-monthly','');x.w('_loanCalcMonths')();
    s.eq('blank monthly: the preview says variable',x.app.el('ln-calc').textContent,'Installment: variable — you type it on each payslip');
    el('ln-monthly',3000);x.w('_loanCalcMonths')();
    s.ok('with a monthly figure: the old preview',/Total months: 3 \(PKR 3,000\/mo for 3 months = PKR 9,000\)/.test(x.app.el('ln-calc').textContent));

    // create a variable loan
    el('ln-emp','e1');el('ln-total',9000);el('ln-monthly','');el('ln-start','2026-12');el('ln-reason','test');
    clearState(x);
    await x.w('loanSubmit')();
    const id=x.db.ids('loans').find(i=>/^auto/.test(i));
    const d=x.db.get('loans/'+id);
    s.eq('a variable loan is stored like the ones already in the system: installment 0, no months, no start, no end',[d.monthlyDeduction,d.totalMonths,J(d.startMonth),J(d.endMonth),d.status,d.remainingBalance,d.totalAmount].join(),'0,0,"","",active,9000,9000');
    s.eq('the employee: the balance grows by the loan; their own installment (set by another loan) is NOT overwritten',[x.db.get('employees/e1').loanBalance,x.db.get('employees/e1').loanMonthlyDeduction].join(),'10000,300');
    s.eq('the activity verb is unchanged, the text says variable',x.app.state.activity.map(a=>a.action+'|'+a.detail).join(),'Loan created|Employee A · PKR 9,000 · variable installment');
    s.eq('toast',lastToast(x),'Loan created ✓');
    const note=x.db.ids('hrm_notifications').map(i=>x.db.get('hrm_notifications/'+i))[0];
    s.ok('the employee is told, without a made-up "0 months"',!!note&&/PKR 9,000 has been recorded\. The installment is set on each payslip\./.test(note.message)&&!/0 months/.test(note.message),note&&note.message);
    // 0 is the same as blank
    el('ln-emp','e2');el('ln-total',2000);el('ln-monthly','0');
    await x.w('loanSubmit')();
    s.eq('a monthly deduction of 0 is a variable loan too, and an employee with no installment keeps 0',[x.db.get('employees/e2').loanBalance,x.db.get('employees/e2').loanMonthlyDeduction].join(),'2000,0');
    // a fixed loan is unchanged
    el('ln-emp','e2');el('ln-total',9000);el('ln-monthly',4000);el('ln-start','2026-12');
    await x.w('loanSubmit')();
    const fixed=x.db.ids('loans').map(i=>x.db.get('loans/'+i)).find(l=>l.monthlyDeduction===4000);
    s.eq('a loan with a monthly deduction is stored exactly as before: 3 months, ends 2027-02',[fixed.totalMonths,fixed.startMonth,fixed.endMonth].join(),'3,2026-12,2027-02');
    s.eq('...and sets the employee\'s installment',[x.db.get('employees/e2').loanBalance,x.db.get('employees/e2').loanMonthlyDeduction].join(),'11000,4000');
    // refusals
    const n=x.db.dump();clearState(x);
    el('ln-emp','e2');el('ln-total',0);el('ln-monthly','');
    await x.w('loanSubmit')();
    s.ok('no total: refused, nothing written',x.db.dump()===n&&/Employee and total amount are needed/.test(lastToast(x)));
    el('ln-total',500);el('ln-monthly',-5);
    await x.w('loanSubmit')();
    s.ok('a negative monthly deduction: refused, nothing written',x.db.dump()===n&&/can't be negative/.test(lastToast(x)));
    el('ln-monthly',100);el('ln-start','');
    await x.w('loanSubmit')();
    s.ok('a monthly deduction without a start month: refused, nothing written',x.db.dump()===n&&/start month is needed/.test(lastToast(x)));
    const w=mkApp({session:WORKER,employees:[EMP('e1','Employee A')]});w.app.el('ln-emp').value='e1';w.app.el('ln-total').value='1';
    await w.w('loanSubmit')();
    s.ok('a worker cannot create a loan',w.db.log.plain.length===0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s;
};
