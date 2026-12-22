/* ───────────────────────────────────────────────────────────
   Payslip money under the deduction policy (Dec 2026, Phase C, C2): the NEW ctx branch of pcoreComputeSlip (js/payroll-core.js), the
   writer's ctx (js/payroll-individual.js) and the payslip screen's account of it (js/payslip-screen.js), driven over the REAL js/hrm.js,
   js/payroll-core.js and js/payroll-policy.js, the in-memory Firestore of tests/hrm-fake-db.js and tests/ph-dom.js's small real DOM.
   Every expected figure is worked out by hand (the working is in the label or in a comment), never read off the code. Fake people only.

   Held here:
     1. GOLDEN. Without ctx.deductionPolicy — and with it when js/payroll-policy.js is not loaded — pcoreComputeSlip is byte-for-byte
        Phase B's: 200 generated cases over all three cycles are compared, whole document and problems, with a verbatim copy of the
        Phase B file (tests/fixtures/payroll-core-phaseb.js, = d9c9435). pcoreSeenOf of a Phase B payslip is still exactly nine keys.
     2. The order. "Other" is taken first, then the policy's order of advance / loan / purchases; with enough pay the order changes
        nothing, with a short pay it decides who is paid; what could not be taken is `short` and flagged.
     3. Carry-over (catch-up): the loan is due its installment plus the last paid payslip's shortfall, never above the balance and never
        above the pay; purchases likewise; garbage carry-ins are nothing.
     4. Loans: a legacy loan keeps the Phase B installment source and rounding to the rupee; a calculated loan uses its calcInstallment
        (prorated once per cycle); mixed; a pending loan is not counted; a PAUSED loan takes nothing and is not "variable" (loans loaded),
        but the old rule holds when the loans are not loaded or there is no record at all.
     5. The flat purchasing figure is retired (and kept again with ctx.flatPurchasing); itemised purchases and carry are taken.
     6. The writer: the carry-in comes from the SERVER's list, the legacy-loan money equals Phase B's, an approval is judged on the carried
        shortfalls (seen), approving a stored draft is refused when an earlier payslip was paid since, mark paid takes exactly the taken
        figures and never more than the balance, a paid payslip is never rewritten.
     7. The screen: the order, the carried-in / due / short lines, "calculated loan" / "legacy loan", the policy's suggestion beside a legacy
        loan with no installment, "retired", the earlier-unpaid warning, a payslip from before Phase C shown as it always was.
   Guards were reverted one at a time in scratch copies (PC2_CORE / PC2_IND / PC2_SCR) and a named assertion watched failing (see the report).
   Not proven: real Firestore/SDK, a real screen or phone, live data. ─────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const {loadApp,suite}=require('./harness');
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const domkit=require('./ph-dom');
const J=JSON.stringify;

const ROOT=path.join(__dirname,'..');
const CORE=process.env.PC2_CORE||path.join(ROOT,'js','payroll-core.js');          // a scratch copy can be tested (the revert checks)
const IND=process.env.PC2_IND||path.join(ROOT,'js','payroll-individual.js');
const SCR=process.env.PC2_SCR||path.join(ROOT,'js','payslip-screen.js');
const POLSRC=path.join(ROOT,'js','payroll-policy.js');
const PHASEB=path.join(__dirname,'fixtures','payroll-core-phaseb.js');             // js/payroll-core.js as Phase B shipped it (d9c9435)

const NOW=Date.UTC(2026,11,17,8,0,0);   // Thu 2026-12-17 08:00 UTC = 13:00 PKT
const TODAY='2026-12-17';
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const POL={payrollStartDate:'2026-11-01',attendanceCountsFrom:'',workingDaysPerMonth:26};
const USERS=[{u:'afnan',name:'Owner One',role:'owner'},{u:'ammar',name:'Owner Two',role:'owner'},{u:'mustafa',name:'Manager One',role:'manager'}];
const EMP=(x)=>Object.assign({_id:'e1',id:'e1',name:'Employee A',designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,status:'active',k40UserId:'',
  payCycle:'monthly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,joinDate:'2025-01-01'},x||{});
const LEGACY=(x)=>Object.assign({_id:'L1',employeeId:'e1',status:'active',totalAmount:8000,remainingBalance:8000,monthlyDeduction:1000,approvedAt:100},x||{});
const CALC=(x)=>Object.assign({_id:'L2',employeeId:'e1',status:'active',totalAmount:24000,remainingBalance:20000,monthlyDeduction:4000,calcInstallment:4000,calcMonths:6,
  gradeAtApproval:'P3',approvedAt:200},x||{});
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async n=>{for(let i=0;i<(n||30);i++)await tick();};

function mkCore(src,withPolicy){
  const app=loadApp({files:['js/hrm.js'],session:OWNER,currentPage:'dashboard',
    globals:{hrmPolicies:{},allEmployees:[],allPayslips:[],allPayrollRuns:[],allLoans:[],allAdvances:[],_icon:()=>''}});
  vm.runInContext(fs.readFileSync(src,'utf8'),app.ctx,{filename:'payroll-core.js'});
  if(withPolicy)vm.runInContext(fs.readFileSync(POLSRC,'utf8'),app.ctx,{filename:'payroll-policy.js'});
  return app;
}

module.exports=async function(){
  const s=suite('payroll-phasec-slip');
  const C=mkCore(CORE,true), F=C.ctx;                       // the file under test + the policy core
  const B=mkCore(PHASEB,false), FB=B.ctx;                   // Phase B's payroll core, verbatim
  const N=mkCore(CORE,false), FN_=N.ctx;                    // the file under test WITHOUT js/payroll-policy.js
  const P=(c,d)=>F._payPeriodOf(c,d);
  const PD=F.ppolPolicy({});                                // the decided policy: order advance, loan, purchases
  const PD_LOAN_FIRST=F.ppolPolicy({deductionOrder:['loan','advance','purchases']});
  const PD_PUR_FIRST=F.ppolPolicy({deductionOrder:['purchases','advance','loan']});
  const NOV=P('monthly','2026-11-01');
  const slip=(e,ctx,input,period)=>F.pcoreComputeSlip(e,null,POL,period||NOV,input||{},Object.assign({today:TODAY},ctx||{}));
  const slipC=(e,ctx,input,period,pd)=>slip(e,Object.assign({deductionPolicy:pd||PD},ctx||{}),input,period);
  const slipB=(e,ctx,input,period)=>FB.pcoreComputeSlip(e,null,POL,FB._payPeriodOf((period||NOV).cycle,(period||NOV).periodStart),input||{},Object.assign({today:TODAY},ctx||{}));
  const money=d=>[d.advanceDeduction,d.loanDeduction,d.purchasingDeduction,d.otherDeductions,d.totalDeductions,d.netPayable].join();

  // ═════════════════════ 1. GOLDEN: WITHOUT THE POLICY, PHASE B'S MONEY ═════════════════════
  s.section('golden: no ctx.deductionPolicy (or no policy file) = Phase B, byte for byte');
  try{
    let seed=20261207;
    const rnd=n=>{seed=(seed+0x6D2B79F5)|0;let t=Math.imul(seed^(seed>>>15),1|seed);t=(t+Math.imul(t^(t>>>7),61|t))^t;return(((t^(t>>>14))>>>0)%n);};   // mulberry32: every combination turns up
    const cycles=['monthly','fortnightly','weekly'];
    const starts={monthly:'2026-11-01',fortnightly:'2026-11-16',weekly:'2026-11-23'};
    let shortN=0,probN=0,varN=0,mismatch=0,mismatchN=0,mismatchPlain=0,probMis=0,total=0,seenMis=0,shapeMis=0;
    for(let i=0;i<200;i++){
      const cyc=cycles[rnd(3)];
      const e=EMP({payCycle:cyc,basicSalary:[0,5000,9999,26000,31000,77777][rnd(6)],advanceBalance:[0,700,5000,40000][rnd(4)],loanBalance:[0,800,8000,50000][rnd(4)],
        loanMonthlyDeduction:[0,500,1000,4000,999][rnd(5)],purchasingDeduction:[0,300,2000,9000][rnd(4)]});
      const input={other:[0,0,250,4000][rnd(4)],otherNote:'x',loanDeduction:[undefined,'',0,1500,'abc'][rnd(5)]};
      const loans=[[],[LEGACY()],[CALC()],undefined,[LEGACY({status:'paused'})]][rnd(5)];
      const ctx={today:TODAY,loans,user:{u:'afnan',name:'Owner One'},now:NOW,rev:1};
      const per=FB._payPeriodOf(cyc,starts[cyc]);
      const b=FB.pcoreComputeSlip(e,null,POL,per,input,Object.assign({},ctx));
      // (a) the same call to the file under test, no policy anywhere
      const a=F.pcoreComputeSlip(e,null,POL,F._payPeriodOf(cyc,starts[cyc]),input,Object.assign({},ctx));
      // (b) a deductionPolicy handed over but the policy file NOT loaded: still Phase B
      const n=FN_.pcoreComputeSlip(e,null,POL,FN_._payPeriodOf(cyc,starts[cyc]),input,Object.assign({},ctx,{deductionPolicy:PD,carryIn:{loan:900,purchases:900}}));
      total++;
      if(b.netPayable===0&&b.grossSalary>0)shortN++;
      if(b.problems.length)probN++;
      if(b.deductionDetail.loan.variable)varN++;
      if(J(a)!==J(b))mismatchPlain++;
      if(J(n)!==J(b))mismatchN++;
      if(J(a.problems)!==J(b.problems)||J(n.problems)!==J(b.problems))probMis++;
      if(J(F.pcoreSeenOf(a))!==J(FB.pcoreSeenOf(b)))seenMis++;
      if(Object.keys(a).join()!==Object.keys(b).join()||Object.keys(a.deductionDetail.loan).join()!==Object.keys(b.deductionDetail.loan).join())shapeMis++;
    }
    s.eq('200 generated cases (3 cycles, balances, installments, flat purchasing, other, typed loan): the whole document is Phase B\'s',mismatchPlain,0);
    s.eq('the same 200 with a deductionPolicy handed over but js/payroll-policy.js NOT loaded: still Phase B\'s (typeof-guarded)',mismatchN,0);
    s.eq('problems (other-over-pay, loan-typed-invalid ...) are the same list',probMis,0);
    s.eq('key order of the document and of deductionDetail.loan is unchanged',shapeMis,0);
    s.eq('pcoreSeenOf of those documents equals Phase B\'s',seenMis,0);
    s.ok('the generator really covered the cases (200)',total===200);
    s.ok('and they are not all alike: short pays, typed loans and over-pay problems all occur ('+shortN+' short pay, '+probN+' with a problem, '+varN+' variable)',shortN>=15&&probN>=10&&varN>=10);
    const old=slipB(EMP({advanceBalance:500}),{});
    s.eq('a Phase B payslip: pcoreSeenOf is exactly the nine keys (no loanShort / purchasesShort)',Object.keys(F.pcoreSeenOf(old)).join(),'grossSalary,absentDeduction,manualDeduction,advanceDeduction,loanDeduction,purchasingDeduction,otherDeductions,totalDeductions,netPayable');
    s.ok('a Phase B payslip has no deductionDetail.order / flags / carryIn',old.deductionDetail.order===undefined&&old.deductionDetail.flags===undefined&&old.deductionDetail.carryIn===undefined);
  }catch(e){s.ok('golden section ran: '+e.message,false);}

  // ═════════════════════ 2. THE ORDER ═════════════════════
  s.section('with the policy: plenty of pay changes nothing but the retired flat purchasing; the figures are hand-computed');
  try{
    // Employee A: 26,000 a month, advance 5,000, loan balance 8,000 at 1,000 a month, a stored flat purchasing figure of 2,000
    const e=EMP({advanceBalance:5000,loanBalance:8000,loanMonthlyDeduction:1000,purchasingDeduction:2000});
    const b=slipB(e,{loans:[LEGACY()]});
    s.eq('Phase B: advance 5000 + loan 1000 + purchasing 2000 = 8000, net 18000',money(b),'5000,1000,2000,0,8000,18000');
    const c=slipC(e,{loans:[LEGACY()],carryIn:{loan:0,purchases:0,fromSlipId:''}});
    s.eq('Phase C: the flat figure is retired: advance 5000 + loan 1000 = 6000, net 20000',money(c),'5000,1000,0,0,6000,20000');
    s.eq('the legacy loan installment is the Phase B one (1000)',[c.deductionDetail.loan.installment,b.deductionDetail.loan.installment].join(),'1000,1000');
    const dd=c.deductionDetail;
    s.eq('the snapshot names the order, advance / loan / purchases, and no flags',J([dd.order,dd.flags]),J([['advance','loan','purchases'],[]]));
    s.eq('purchases: flat 0, retired, nothing due, nothing short',J(dd.purchases),J({flat:0,flatRetired:true,items:[],carriedIn:0,due:0,short:0}));
    s.eq('loan: scheduled 1000, carried in 0, due 1000, short 0, legacy, not calculated, source profile',
      J([dd.loan.scheduled,dd.loan.carriedIn,dd.loan.due,dd.loan.short,dd.loan.legacy,dd.loan.calc,dd.loan.source]),J([1000,0,1000,0,true,false,'profile']));
    s.eq('advance: due 5000, short 0',J([dd.advance.due,dd.advance.short]),J([5000,0]));
    s.eq('the document\'s money fields are the taken figures',[c.advanceDeduction,c.loanDeduction,c.purchasingDeduction,c.netPayable].join(),'5000,1000,0,20000');
    // the policy object may be the raw hrm_policies too; an invalid order falls back to the default
    const c2=slipC(e,{loans:[LEGACY()]},{},NOV,F.ppolPolicy({deductionOrder:['advance','advance','loan']}));
    s.eq('an invalid stored order is the default order (advance, loan, purchases)',J(c2.deductionDetail.order),J(['advance','loan','purchases']));
  }catch(e){s.ok('plenty-of-pay section ran: '+e.message,false);}

  s.section('with the policy: a short pay is shared out in the policy\'s order, "other" first');
  try{
    // Employee A: basic 6,000 a month (gross 6,000), advance 5,000, loan balance 10,000 at 3,000 a month, an "other" of 500
    const e=EMP({basicSalary:6000,advanceBalance:5000,loanBalance:10000,loanMonthlyDeduction:3000});
    const loans=[LEGACY({remainingBalance:10000,monthlyDeduction:3000})];
    const oth={other:500,otherNote:'Uniform'};
    // available = 6000 - 500 (other first) = 5500
    const a=slipC(e,{loans},oth);
    s.eq('advance, loan, purchases: advance 5000 (due 5000), loan 500 (due 3000, short 2500), purchases 0; total 5000+500+500 = 6000, net 0',money(a),'5000,500,0,500,6000,0');
    s.eq('flags: only the loan is short',J(a.deductionDetail.flags),J(['loan-short']));
    s.eq('loan: due 3000, short 2500, balance after 9500',J([a.deductionDetail.loan.due,a.deductionDetail.loan.short,a.deductionDetail.loan.balanceAfter]),J([3000,2500,9500]));
    s.eq('the seen figures carry the shortfall (loanShort 2500, purchasesShort 0)',J([F.pcoreSeenOf(a).loanShort,F.pcoreSeenOf(a).purchasesShort]),J([2500,0]));
    const l=slipC(e,{loans},oth,NOV,PD_LOAN_FIRST);
    s.eq('loan, advance, purchases: loan 3000 first, then advance 2500 (due 5000, short 2500); total 3000+2500+500 = 6000',money(l),'2500,3000,0,500,6000,0');
    s.eq('order recorded; flags: the advance is carried',J([l.deductionDetail.order,l.deductionDetail.flags,l.deductionDetail.advance.carried]),J([['loan','advance','purchases'],['advance-carried'],2500]));
    s.eq('the advance carried is the stored advance short',l.deductionDetail.advance.short,2500);
    // purchases first with 4,000 of itemised purchases due: purchases 4000, advance 1500 (short 3500), loan 0 (short 3000)
    const p=slipC(e,{loans,purchasesDue:4000},oth,NOV,PD_PUR_FIRST);
    s.eq('purchases, advance, loan: purchases 4000, advance 1500, loan 0 = 5500 + other 500',money(p),'1500,0,4000,500,6000,0');
    s.eq('both short lines are flagged',J(p.deductionDetail.flags),J(['advance-carried','loan-short']));
    s.eq('their shortfalls: advance 3500, loan 3000',J([p.deductionDetail.advance.short,p.deductionDetail.loan.short]),J([3500,3000]));
    // "other" is taken before all three: other 5800 on a 6000 pay leaves 200
    const o=slipC(e,{loans},{other:5800,otherNote:'Damage'});
    s.eq('other 5800 first: only 200 is left, advance takes 200 (short 4800), loan 0 (short 3000)',money(o),'200,0,0,5800,6000,0');
    s.eq('Phase B on the same typed input: the flat purchasing and "other" were judged together',slipB(e,{loans},{other:5800,otherNote:'Damage'}).otherDeductions,5800);
    // an "other" over the whole pay is refused (a problem) and clamped to the pay
    const over=slipC(e,{loans},{other:7000,otherNote:'Too much'});
    s.eq('other 7000 on a 6000 pay: clamped to 6000 and a problem is raised',[over.otherDeductions,over.problems.map(x=>x.code).join()].join('|'),'6000|other-over-pay');
    s.ok('the message no longer talks about purchases (they come after "other")',over.problems[0].message.indexOf('purchases')<0&&/6000/.test(over.problems[0].message));
    // "other" is judged against the pay BEFORE purchases now: 5500 on a 6000 pay with a stored flat figure of 2000 is fine in Phase C
    const ef=EMP({basicSalary:6000,advanceBalance:5000,purchasingDeduction:2000});
    const pf=slipC(ef,{},{other:5500,otherNote:'Damage'});
    s.eq('Phase C: other 5500 on a 6000 pay (the retired flat 2000 is not in the way): no problem, the advance takes the 500 left',[pf.problems.length,money(pf)].join('|'),'0|500,0,0,5500,6000,0');
    s.eq('Phase B on the same data refuses it (the flat 2000 came off first: only 4000 was left for "other")',slipB(ef,{},{other:5500,otherNote:'Damage'}).problems.map(x=>x.code).join(),'other-over-pay');
    // exactly enough pay: nothing is short
    const ok=slipC(EMP({basicSalary:9000,advanceBalance:5000,loanBalance:10000,loanMonthlyDeduction:4000}),{loans:[LEGACY({monthlyDeduction:4000})]});
    s.eq('exactly enough (5000 + 4000 = 9000 of 9000): nothing short, no flags',[ok.netPayable,J(ok.deductionDetail.flags)].join('|'),'0|[]');
  }catch(e){s.ok('short-pay section ran: '+e.message,false);}

  // ═════════════════════ 3. CARRY-OVER ═════════════════════
  s.section('carry-over: catch-up of the last paid payslip\'s shortfall, never above the balance or the pay');
  try{
    const e=EMP({loanBalance:10000,loanMonthlyDeduction:3000});
    const loans=[LEGACY({remainingBalance:10000,monthlyDeduction:3000})];
    const c=slipC(e,{loans,carryIn:{loan:2500,purchases:0,fromSlipId:'s0'}});
    s.eq('3000 scheduled + 2500 carried = 5500 due and taken; net 26000 - 5500 = 20500',[c.loanDeduction,c.netPayable,c.deductionDetail.loan.carriedIn,c.deductionDetail.loan.due,c.deductionDetail.loan.short].join(),'5500,20500,2500,5500,0');
    s.eq('the carry source is recorded',J(c.deductionDetail.carryIn),J({loan:2500,purchases:0,fromSlipId:'s0'}));
    const b=slipC(EMP({loanBalance:4000,loanMonthlyDeduction:3000}),{loans:[LEGACY({remainingBalance:4000,monthlyDeduction:3000})],carryIn:{loan:2500}});
    s.eq('balance 4000: due min(4000, 5500) = 4000; the loan is cleared, never over-taken',[b.loanDeduction,b.deductionDetail.loan.balanceAfter,b.deductionDetail.loan.due].join(),'4000,0,4000');
    const p=slipC(EMP({basicSalary:3000,loanBalance:10000,loanMonthlyDeduction:3000}),{loans,carryIn:{loan:2500}});
    s.eq('pay 3000: due 5500 but only 3000 is there: taken 3000, short 2500, net 0',[p.loanDeduction,p.deductionDetail.loan.short,p.netPayable].join(),'3000,2500,0');
    s.eq('the shortfall (2500) is what the NEXT payslip will pick up: it equals due - taken',p.deductionDetail.loan.due-p.loanDeduction,p.deductionDetail.loan.short);
    const pur=slipC(e,{loans,purchasesDue:1500,carryIn:{loan:0,purchases:700}});
    s.eq('purchases: itemised 1500 + carried 700 = 2200 due and taken (the profile\'s flat figure is not part of it)',[pur.purchasingDeduction,pur.deductionDetail.purchases.due,pur.deductionDetail.purchases.carriedIn].join(),'2200,2200,700');
    const stored=slipC(EMP({loanBalance:10000,loanMonthlyDeduction:3000,purchasingDeduction:900}),{loans,carryIn:{loan:0,purchases:0}});
    s.eq('a stored flat figure of 900 does not reach the payslip',stored.purchasingDeduction,0);
    ['x',-5,NaN,null,undefined,1e400,'12.9'].forEach((g,i)=>{
      const r=slipC(e,{loans,carryIn:{loan:g,purchases:g}});
      const want=g==='12.9'?13:0;           // a figure that can be read is rounded to the rupee; the rest is nothing
      s.eq('garbage carry-in #'+i+' ('+String(g)+') is '+want+', never a negative or non-number deduction',[r.deductionDetail.loan.carriedIn,r.deductionDetail.purchases.carriedIn].join(),want+','+want);
    });
    s.eq('no carryIn at all is nothing carried',slipC(e,{loans}).deductionDetail.carryIn.loan,0);
    // a variable loan: the typed amount is the scheduled figure, the carry still joins it
    const ev=EMP({loanBalance:8000,loanMonthlyDeduction:0});
    const v=slipC(ev,{loans:[LEGACY({monthlyDeduction:0})],carryIn:{loan:500}},{loanDeduction:1500});
    s.eq('a variable (legacy) loan: typed 1500 + carried 500 = 2000 taken',[v.loanDeduction,v.deductionDetail.loan.scheduled,v.deductionDetail.loan.variable,v.deductionDetail.loan.entered].join(),'2000,1500,true,true');
    const bad=slipC(ev,{loans:[LEGACY({monthlyDeduction:0})]},{loanDeduction:'abc'});
    s.eq('a typed installment that is not a number: one problem, nothing taken',[bad.problems.map(x=>x.code).join(),bad.loanDeduction].join('|'),'loan-typed-invalid|0');
    const none=slipC(ev,{loans:[LEGACY({monthlyDeduction:0})]},{});
    s.eq('nothing typed: not entered, so the flag stays on the payslip (Mark all skips it)',[none.loanVariable,none.deductionDetail.loan.entered,none.loanDeduction].join(),'true,false,0');
  }catch(e){s.ok('carry-over section ran: '+e.message,false);}

  // ═════════════════════ 4. LOANS ═════════════════════
  s.section('loans: a legacy loan keeps its source and rounding, a calculated loan uses its calcInstallment');
  try{
    // every cycle, a legacy loan: the installment is Phase B's to the rupee (999 a month: 500 a fortnight = round(499.5), 230 a week = round(230.54))
    ['monthly','fortnightly','weekly'].forEach(cyc=>{
      const st={monthly:'2026-11-01',fortnightly:'2026-11-16',weekly:'2026-11-23'}[cyc];
      const e=EMP({payCycle:cyc,loanBalance:8000,loanMonthlyDeduction:999});
      const per=P(cyc,st);
      const b=slipB(e,{loans:[LEGACY({monthlyDeduction:999})]},{},per),c=slipC(e,{loans:[LEGACY({monthlyDeduction:999})]},{},per);
      s.eq(cyc+': the legacy installment is Phase B\'s: '+b.loanDeduction,c.loanDeduction,b.loanDeduction);
    });
    s.eq('999 a month is 999 / 500 / 231 for the three cycles (hand: 999 x 1/2 = 499.5 -> 500; 999 x 12/52 = 230.54 -> 231)',
      ['monthly','fortnightly','weekly'].map(cyc=>slipC(EMP({payCycle:cyc,loanBalance:8000,loanMonthlyDeduction:999}),{loans:[LEGACY({monthlyDeduction:999})]},{},P(cyc,{monthly:'2026-11-01',fortnightly:'2026-11-16',weekly:'2026-11-23'}[cyc])).loanDeduction).join(),'999,500,231');
    // a calculated loan: the employee field is stale (999) but the loan says 4000
    const e=EMP({loanBalance:20000,loanMonthlyDeduction:999});
    const c=slipC(e,{loans:[CALC()]});
    s.eq('calculated loan, monthly: 4000 from calcInstallment (the stale profile 999 is not used); months left ceil(16000 / 4000) = 4',
      [c.loanDeduction,c.deductionDetail.loan.source,c.deductionDetail.loan.calc,c.deductionDetail.loan.legacy,c.deductionDetail.loan.monthsLeft].join(),'4000,calc,true,false,4');
    s.eq('Phase B on the same data would have taken the profile\'s 999',slipB(e,{loans:[CALC()]}).loanDeduction,999);
    const f=slipC(EMP({payCycle:'fortnightly',loanBalance:20000,loanMonthlyDeduction:999}),{loans:[CALC()]},{},P('fortnightly','2026-11-16'));
    s.eq('calculated loan, fortnightly: round(4000 x 1/2) = 2000, prorated once',f.loanDeduction,2000);
    const w=slipC(EMP({payCycle:'weekly',loanBalance:20000,loanMonthlyDeduction:999}),{loans:[CALC()]},{},P('weekly','2026-11-23'));
    s.eq('calculated loan, weekly: round(4000 x 12/52 = 923.08) = 923',w.loanDeduction,923);
    const m=slipC(e,{loans:[CALC(),LEGACY({_id:'L1',monthlyDeduction:1000})]});
    s.eq('a calculated and a legacy loan together: 4000 + 1000 = 5000, source "mixed", not "legacy"',[m.loanDeduction,m.deductionDetail.loan.source,m.deductionDetail.loan.legacy].join(),'5000,mixed,false');
    s.eq('loans not loaded: the profile figure, as always (999), not "calculated"',[slipC(e,{}).loanDeduction,slipC(e,{}).deductionDetail.loan.calc].join(),'999,false');
    s.eq('a PENDING calculated loan is not deducted: the profile figure',slipC(e,{loans:[CALC({status:'pending'})]}).loanDeduction,999);
    s.eq('a calculated loan\'s installment is still capped by the balance (3000 left)',slipC(EMP({loanBalance:3000,loanMonthlyDeduction:999}),{loans:[CALC({remainingBalance:3000})]}).loanDeduction,3000);
    s.eq('another person\'s calculated loan in the list is ignored',slipC(e,{loans:[CALC({employeeId:'zz'})]}).loanDeduction,999);
  }catch(e){s.ok('loan section ran: '+e.message,false);}

  s.section('a PAUSED loan takes nothing and is no longer "variable" (decision D12) — when the loans are loaded');
  try{
    const e=EMP({loanBalance:8000,loanMonthlyDeduction:0});      // pausing writes loanMonthlyDeduction 0 and keeps the balance
    const pausedL=[LEGACY({status:'paused',monthlyDeduction:1000})];
    const b=slipB(e,{loans:pausedL});
    s.eq('Phase B: the paused loan flags the payslip "variable"',[b.loanVariable,b.deductionDetail.loan.variable].join(),'true,true');
    const c=slipC(e,{loans:pausedL});
    s.eq('Phase C, loans loaded: not variable, nothing taken, flagged paused',[c.loanVariable,c.deductionDetail.loan.variable,c.loanDeduction,c.deductionDetail.loan.paused].join(),'false,false,0,true');
    s.eq('a typed installment is not read for a paused loan',slipC(e,{loans:pausedL},{loanDeduction:900}).loanDeduction,0);
    const cc=slipC(e,{loans:pausedL,carryIn:{loan:1500}});
    s.eq('a shortfall carried into a paused loan is not asked for now (nothing taken) but is kept for the resume (short 1500)',[cc.loanDeduction,cc.deductionDetail.loan.short,cc.deductionDetail.loan.due].join(),'0,1500,0');
    s.eq('the kept shortfall never exceeds the balance',slipC(EMP({loanBalance:800,loanMonthlyDeduction:0}),{loans:pausedL,carryIn:{loan:1500}}).deductionDetail.loan.short,800);
    s.eq('loans NOT loaded: the old rule holds (variable)',slipC(e,{}).loanVariable,true);
    s.eq('loans loaded but this person has no record at all (a balance with no loan): variable, so the owner can type it',slipC(e,{loans:[]}).loanVariable,true);
    s.eq('an active legacy loan with no installment: variable',slipC(e,{loans:[LEGACY({monthlyDeduction:0})]}).loanVariable,true);
    s.eq('only a completed loan on record but a balance left: variable (never silently ignored)',slipC(e,{loans:[LEGACY({status:'completed'})]}).loanVariable,true);
    s.eq('no balance, no loan: not variable',slipC(EMP({}),{loans:[]}).loanVariable,false);
  }catch(e){s.ok('paused section ran: '+e.message,false);}

  // ═════════════════════ 5. FLAT PURCHASING ═════════════════════
  s.section('the flat purchasing figure: retired by default (D1), kept with ctx.flatPurchasing');
  try{
    const e=EMP({purchasingDeduction:2000});
    const r=slipC(e,{});
    s.eq('default: nothing taken, "retired" recorded, the profile figure is untouched on the employee',[r.purchasingDeduction,r.deductionDetail.purchases.flatRetired,e.purchasingDeduction].join(),'0,true,2000');
    const k=slipC(e,{flatPurchasing:true});
    s.eq('flatPurchasing true: 2000 is due and taken (monthly), not "retired"',[k.purchasingDeduction,k.deductionDetail.purchases.flat,k.deductionDetail.purchases.flatRetired,k.deductionDetail.purchases.due].join(),'2000,2000,false,2000');
    const kf=slipC(EMP({payCycle:'fortnightly',purchasingDeduction:2000}),{flatPurchasing:true},{},P('fortnightly','2026-11-16'));
    s.eq('kept, fortnightly: prorated like Phase B (1000)',[kf.purchasingDeduction,slipB(EMP({payCycle:'fortnightly',purchasingDeduction:2000}),{},{},P('fortnightly','2026-11-16')).purchasingDeduction].join(),'1000,1000');
    const ko=slipC(EMP({basicSalary:6000,advanceBalance:5000,purchasingDeduction:2000}),{flatPurchasing:true},{other:500,otherNote:'x'},NOV,PD_PUR_FIRST);
    s.eq('kept and ordered first: purchases 2000, then the advance takes the 3500 left (due 5000, short 1500)',money(ko),'3500,0,2000,500,6000,0');
  }catch(e){s.ok('flat purchasing section ran: '+e.message,false);}

  // ═════════════════════ 4b. THE CALCULATED PART NEVER EXCEEDS WHAT THE LOANS CAN TAKE (third review, finding 1) ═════════════════════
  s.section('calculated loans: the loan side is capped at what the active loan records still owe; the leftover on the employee balance stays unasked');
  try{
    const CALCL=(x)=>CALC(Object.assign({totalAmount:10000,remainingBalance:3332,monthlyDeduction:3334,calcInstallment:3334,calcMonths:3,gradeAtApproval:'P1'},x||{}));
    const dd=r=>[r.loanDeduction,r.deductionDetail.loan.due,r.deductionDetail.loan.short,r.deductionDetail.loan.source].join();
    // the reported case: last installment 3334 asked, the loan owes 3332, the employee balance stands at 5332 (a removed legacy loan left 2000)
    const e=EMP({basicSalary:30000,loanBalance:5332,loanMonthlyDeduction:3334});
    const r=slipC(e,{loans:[CALCL(),LEGACY({_id:'L0',status:'removed',remainingBalance:2000,monthlyDeduction:1000})]});
    s.eq('monthly: asked 3334 but the loan owes 3332: 3332 is withheld (due 3332, short 0), source calc — Phase B would take 3334',dd(r),'3332,3332,0,calc');
    s.eq('Phase B on the same data took the profile figure 3334 (unchanged, no policy)',slipB(e,{loans:[CALCL()]}).loanDeduction,3334);
    s.eq('a loan that owes more than the installment: the plain installment (3334)',slipC(e,{loans:[CALCL({remainingBalance:6000})]}).loanDeduction,3334);
    s.eq('a loan owing exactly the installment: 3334',slipC(EMP({basicSalary:30000,loanBalance:3334,loanMonthlyDeduction:3334}),{loans:[CALCL({remainingBalance:3334})]}).loanDeduction,3334);
    s.eq('a record with no remainingBalance owes its total (10000): the plain installment',slipC(e,{loans:[CALCL({remainingBalance:undefined})]}).loanDeduction,3334);
    s.eq('an active calculated loan with nothing left: nothing is withheld for it (and it is not "variable")',[slipC(e,{loans:[CALCL({remainingBalance:0})]}).loanDeduction,slipC(e,{loans:[CALCL({remainingBalance:0})]}).loanVariable].join(),'0,false');
    // other cycles: the cap applies to the prorated installment
    const ef=EMP({basicSalary:30000,payCycle:'fortnightly',loanBalance:5332,loanMonthlyDeduction:3334});
    s.eq('fortnightly: installment 3334/2 = 1667 asked, the loan owes 1000: 1000; owing 5000: 1667',[slipC(ef,{loans:[CALCL({remainingBalance:1000})]},{},P('fortnightly','2026-11-16')).loanDeduction,slipC(ef,{loans:[CALCL({remainingBalance:5000})]},{},P('fortnightly','2026-11-16')).loanDeduction].join(),'1000,1667');
    const ew=EMP({basicSalary:30000,payCycle:'weekly',loanBalance:5332,loanMonthlyDeduction:3334});
    s.eq('weekly: the prorated installment capped by 300 owed',slipC(ew,{loans:[CALCL({remainingBalance:300})]},{},P('weekly','2026-11-23')).loanDeduction,300);
    // carry: what an earlier payslip left is added to the due, but never above what the loans owe
    s.eq('calculated, installment 3334, 2000 carried in, the loan owes 4000: due 4000 (not 5334), taken 4000',dd(slipC(EMP({basicSalary:30000,loanBalance:9000,loanMonthlyDeduction:3334}),{loans:[CALCL({remainingBalance:4000})],carryIn:{loan:2000,purchases:0,fromSlipId:'x'}})),'4000,4000,0,calc');
    // mixed: the legacy installment is not touched by the calculated cap; the calculated part loses its 2, the legacy part stays 1000
    const em=EMP({basicSalary:30000,loanBalance:12000,loanMonthlyDeduction:4334});
    s.eq('calculated (3334, owes 3332) + an active legacy loan (1000): 4332 = 3332 + 1000, source mixed — nothing is shifted onto the legacy loan',dd(slipC(em,{loans:[CALCL(),LEGACY({_id:'L0',monthlyDeduction:1000,remainingBalance:5000})]})),'4332,4332,0,mixed');
    s.eq('a legacy-only person is not touched by the cap (profile figure, balance-capped): 1000',slipC(EMP({basicSalary:30000,loanBalance:5000,loanMonthlyDeduction:1000}),{loans:[LEGACY({monthlyDeduction:1000,remainingBalance:2000})]}).loanDeduction,1000);
    // the invariant over 1,500 generated cases: with active calculated loans the loan deduction never exceeds what the active records owe
    let seed=12345;const rnd=n=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed%n;};
    let bad=0,capped=0,n=0;const badEx=[];
    for(let i=0;i<1500;i++){
      const cyc=['monthly','fortnightly','weekly'][rnd(3)];
      const per=P(cyc,{monthly:'2026-11-01',fortnightly:'2026-11-16',weekly:'2026-11-23'}[cyc]);
      const loans=[],k=1+rnd(2);
      for(let j=0;j<k;j++)loans.push(CALC({_id:'C'+j,calcInstallment:100+rnd(5000),remainingBalance:rnd(6)===0?undefined:rnd(8000),totalAmount:rnd(9000),status:rnd(7)===0?'paused':'active'}));
      if(rnd(3)===0)loans.push(LEGACY({_id:'G',monthlyDeduction:rnd(2000),remainingBalance:rnd(5000)}));
      const emp=EMP({payCycle:cyc,basicSalary:2000+rnd(60000),loanBalance:rnd(12000),loanMonthlyDeduction:rnd(4000),advanceBalance:rnd(3000)});
      const carry=rnd(3)===0?{loan:rnd(3000),purchases:rnd(500),fromSlipId:'z'}:undefined;
      const d=slipC(emp,{loans,carryIn:carry},{},per);
      const act=loans.filter(l=>l.status==='active');
      const owe=l=>{const r=l.remainingBalance===undefined?l.totalAmount:l.remainingBalance;const v=Math.round(Number(r));return isFinite(v)&&v>0?v:0;};
      const calcOwed=act.filter(l=>l.calcInstallment!==undefined).reduce((a,l)=>a+owe(l),0),legOwed=act.filter(l=>l.calcInstallment===undefined).reduce((a,l)=>a+owe(l),0);
      if(!act.some(l=>l.calcInstallment!==undefined))continue;
      n++;
      if(d.loanDeduction>calcOwed+legOwed||d.deductionDetail.loan.due>calcOwed+legOwed||d.loanDeduction>emp.loanBalance){bad++;if(badEx.length<2)badEx.push(J([d.loanDeduction,d.deductionDetail.loan.due,calcOwed,legOwed,emp.loanBalance]));}
      if(!legOwed&&d.loanDeduction>calcOwed){bad++;}
      if(d.loanDeduction<Math.min(emp.loanBalance,calcOwed+legOwed)&&d.deductionDetail.loan.short>0)capped++;
    }
    s.ok('over '+n+' generated cases with an active calculated loan: the loan deduction never exceeds what the active records owe, nor the employee balance ('+capped+' were short on pay)',n>=700&&bad===0,J([n,bad,badEx]));
  }catch(e){s.ok('calculated cap section ran: '+e.message,false,e&&e.stack);}

  // ═════════════════════ 6. THE WRITER ═════════════════════
  s.section('the writer (pindSaveSlip): the carry-in comes from the SERVER\'s list, with the same money as Phase B for a legacy loan');
  try{
    // these sections test the carry mechanics of short pay with figures above half of the pay, so the deduction cap (tests/payroll-cap.test.js) is switched off in their stored policy
    const POLW={workingDaysPerMonth:26,payrollStartDate:'2026-12-01',deductionCapOn:false};     // fortnightly: 1-15 Dec is the one due period
    const SLP=(cycle,start,end,e,x)=>{
      const runId=cycle+'_'+start,base=cycle==='fortnightly'?13000:26000;
      return Object.assign({id:runId+'_'+e,payrollRunId:runId,month:start.slice(0,7),cycle,periodStart:start,periodEnd:end,employeeId:e,employeeName:'Employee A',
        designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:base,monthlyBasic:26000,workingDays:26,presentDays:0,lateDays:0,lateAbsentEquivalent:0,
        effectiveAbsentDays:0,actualAbsentDays:0,dailyRate:1000,absentDeduction:0,grossSalary:base,advanceDeduction:0,loanDeduction:0,loanVariable:false,
        purchasingDeduction:0,otherDeductions:0,totalDeductions:0,netPayable:base,status:'draft',paidVia:'',paidOn:'',paidBy:'',notes:'',manualAdjustments:[]},x||{});
    };
    const PRIOR=(short,pshort)=>SLP('fortnightly','2026-11-16','2026-11-30','e1',{status:'paid',paidOn:'2026-12-05',paidBy:'Owner One',
      deductionDetail:{advance:{balanceBefore:0,deducted:0,balanceAfter:0,carried:0},loan:{installment:2000,short:short,balanceBefore:9000,balanceAfter:8000},purchases:{flat:0,items:[],short:pshort||0},order:['advance','loan','purchases'],flags:[]}});
    function mkW(o){
      o=o||{};
      const strip=x=>{const c=clone(x);delete c._id;return c;};
      const seed={};
      const emps=[EMP(Object.assign({payCycle:'fortnightly',loanBalance:8000,loanMonthlyDeduction:4000},o.emp||{}))];
      emps.forEach(e=>{seed['employees/'+e._id]=strip(e);});
      (o.slips||[]).concat(o.dbSlips||[]).forEach(x=>{seed['payslips/'+(x._id||x.id)]=strip(x);});
      (o.loans||[LEGACY({monthlyDeduction:4000,remainingBalance:8000})]).forEach(l=>{seed['loans/'+l._id]=strip(l);});
      const db=makeDb(seed,{allow:hrmAllow(()=>OWNER.u)});
      const rt=makeRtdb({},{});
      const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{Date:fixedDate(NOW),console:{log(){},warn(){},error(){},info(){}},
        hrmPolicies:clone(POLW),allEmployees:emps,allPayrollRuns:[],allPayslips:clone(o.slips||[]).map(x=>Object.assign({_id:x._id||x.id},x)),
        allLoans:clone(o.loans||[LEGACY({monthlyDeduction:4000,remainingBalance:8000})]),allAdvances:[],allIncrementLogs:[],USER_DEFS:USERS,
        monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',_icon:()=>'',auth:{currentUser:null}});
      const app=loadApp({files:['js/hrm.js'],session:OWNER,currentPage:'hrm-payroll',globals});
      vm.runInContext(fs.readFileSync(CORE,'utf8'),app.ctx,{filename:'payroll-core.js'});
      if(o.policyFile!==false)vm.runInContext(fs.readFileSync(POLSRC,'utf8'),app.ctx,{filename:'payroll-policy.js'});
      vm.runInContext(fs.readFileSync(IND,'utf8'),app.ctx,{filename:'payroll-individual.js'});
      return{app,db,F:app.ctx,run:c=>app.run(c)};
    }
    // the prior payslip (1 Nov half, paid) carried a loan shortfall of 500 and a purchases shortfall of 200; the PAGE has not loaded it (db only)
    const x=mkW({dbSlips:[PRIOR(500,200)]});
    const r=await x.F.pindSaveSlip('e1','2026-12-01',{});
    s.ok('the payslip was saved: '+(r&&r.message),r&&r.ok===true);
    const d=r.slip;
    s.eq('15-day period: loan installment 4000 x 1/2 = 2000 + 500 carried = 2500 due and taken; purchases 200 carried and taken',[d.loanDeduction,d.purchasingDeduction,d.totalDeductions,d.netPayable].join(),'2500,200,2700,10300');
    s.eq('the carry source is the server\'s paid payslip (its id is recorded) though the page\'s list was empty',d.deductionDetail.carryIn.fromSlipId,'fortnightly_2026-11-16_e1');
    s.eq('it is stored in the database as such',x.db.get('payslips/fortnightly_2026-12-01_e1').deductionDetail.loan.carriedIn,500);
    // Phase B parity, legacy loan, nothing short: with and without the policy file the money is the same
    const y=mkW({policyFile:false}),z=mkW({});
    const ry=await y.F.pindSaveSlip('e1','2026-12-01',{}),rz=await z.F.pindSaveSlip('e1','2026-12-01',{});
    s.eq('legacy loan, no shortfall: with the policy file the money is Phase B\'s (loan 2000, net 11000)',[rz.slip.loanDeduction,rz.slip.netPayable].join(),[ry.slip.loanDeduction,ry.slip.netPayable,].join());
    s.eq('...and it is 2000 / 11000 by hand (4000 x 1/2 = 2000; 13000 - 2000)',[rz.slip.loanDeduction,rz.slip.netPayable].join(),'2000,11000');
    s.ok('without the policy file the payslip has no Phase C fields',ry.slip.deductionDetail.order===undefined);
    // a later PAID payslip written by a different device is picked up because the writer reads the server
    const w=mkW({});
    const first=await w.F.pindSaveSlip('e1','2026-12-01',{});
    s.eq('first save: nothing carried',first.slip.deductionDetail.loan.carriedIn,0);
    w.db.put('payslips/fortnightly_2026-11-16_e1',PRIOR(300,0));
    const second=await w.F.pindSaveSlip('e1','2026-12-01',{});
    s.eq('an earlier payslip paid meanwhile (only on the server): the next save carries its 300',[second.slip.deductionDetail.loan.carriedIn,second.slip.loanDeduction].join(),'300,2300');
  }catch(e){s.ok('writer section ran: '+e.message,false);console.log(e.stack);}

  s.section('the writer: an approval is judged on the carried shortfall too; a stored draft is not approved over a newly paid earlier payslip');
  try{
    const POLW={workingDaysPerMonth:26,payrollStartDate:'2026-12-01',deductionCapOn:false};
    const mk=(extraDb)=>{
      const strip=x=>{const c=clone(x);delete c._id;return c;};
      const e=EMP({payCycle:'fortnightly',basicSalary:4000,loanBalance:8000,loanMonthlyDeduction:4000});     // pay 2000 a fortnight, installment 2000
      const seed={'employees/e1':strip(e),'loans/L1':strip(LEGACY({monthlyDeduction:4000,remainingBalance:8000}))};
      const db=makeDb(seed,{allow:hrmAllow(()=>OWNER.u)});
      const rt=makeRtdb({},{});
      const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{Date:fixedDate(NOW),console:{log(){},warn(){},error(){},info(){}},
        hrmPolicies:clone(POLW),allEmployees:[e],allPayrollRuns:[],allPayslips:[],allLoans:[LEGACY({monthlyDeduction:4000,remainingBalance:8000})],allAdvances:[],allIncrementLogs:[],USER_DEFS:USERS,
        monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',_icon:()=>'',auth:{currentUser:null}});
      const app=loadApp({files:['js/hrm.js'],session:OWNER,currentPage:'hrm-payroll',globals});
      [CORE,POLSRC,IND].forEach(f=>vm.runInContext(fs.readFileSync(f,'utf8'),app.ctx,{filename:path.basename(f)}));
      return{app,db,F:app.ctx};
    };
    const PRIOR=(short)=>({id:'fortnightly_2026-11-16_e1',payrollRunId:'fortnightly_2026-11-16',month:'2026-11',cycle:'fortnightly',periodStart:'2026-11-16',periodEnd:'2026-11-30',employeeId:'e1',
      employeeName:'Employee A',status:'paid',paidOn:'2026-12-05',paidBy:'Owner One',netPayable:0,deductionDetail:{loan:{short},purchases:{short:0}}});
    const x=mk();
    const seen0={grossSalary:2000,absentDeduction:0,manualDeduction:0,advanceDeduction:0,loanDeduction:2000,purchasingDeduction:0,otherDeductions:0,totalDeductions:2000,netPayable:0,loanShort:0,purchasesShort:0};
    x.db.put('payslips/fortnightly_2026-11-16_e1',PRIOR(500));   // paid on the server after the screen calculated
    const r=await x.F.pindSaveSlip('e1','2026-12-01',{},{approve:true,seen:seen0});
    s.eq('the money is identical (the pay is 2000, the loan takes all of it) but the shortfall carried on moved 0 -> 500: refused "changed"',[r.ok,r.code].join(),'false,changed');
    const seen1=Object.assign({},seen0,{loanShort:500});
    const r2=await x.F.pindSaveSlip('e1','2026-12-01',{},{approve:true,seen:seen1});
    s.eq('with the seen figures it saw now (loanShort 500) it is approved',[r2.ok,r2.status,r2.slip.deductionDetail.loan.short].join(),'true,approved,500');
    s.eq('pcoreSeenOf of that payslip carries loanShort / purchasesShort',[x.F.pcoreSeenOf(r2.slip).loanShort,x.F.pcoreSeenOf(r2.slip).purchasesShort].join(),'500,0');
    // approving a stored draft (pindApprove)
    const y=mk();
    const sv=await y.F.pindSaveSlip('e1','2026-12-01',{});
    const id=sv.id;
    s.ok('a Phase C draft is stored with its carry-in (0)',sv.ok&&sv.slip.deductionDetail.carryIn.loan===0);
    const okSame=await y.F.pindApprove(id,{expectedRev:sv.rev});
    s.eq('nothing changed since: the stored draft is approved',[okSame.ok,okSame.status].join(),'true,approved');
    const z=mk();
    const sv2=await z.F.pindSaveSlip('e1','2026-12-01',{});
    z.db.put('payslips/fortnightly_2026-11-16_e1',PRIOR(300));
    const bad=await z.F.pindApprove(sv2.id,{expectedRev:sv2.rev});
    s.eq('an earlier payslip was paid since: the stored draft is NOT approved ("changed")',[bad.ok,bad.code].join(),'false,changed');
    s.ok('the message names the cause',/earlier payslip was paid/.test(bad.message||''));
    s.eq('and the draft stays a draft',z.db.get('payslips/'+sv2.id).status,'draft');
  }catch(e){s.ok('approval section ran: '+e.message,false);console.log(e.stack);}

  s.section('mark paid takes exactly the taken figures, never more than the balance; a paid payslip is never rewritten');
  try{
    const POLW={workingDaysPerMonth:26,payrollStartDate:'2026-12-01',deductionCapOn:false};
    const strip=x=>{const c=clone(x);delete c._id;return c;};
    const mk=(emp,loan,extra)=>{
      const e=EMP(Object.assign({payCycle:'fortnightly'},emp));
      const seed={'employees/e1':strip(e),'loans/L1':strip(loan)};
      Object.keys(extra||{}).forEach(k=>{seed[k]=extra[k];});
      const db=makeDb(seed,{allow:hrmAllow(()=>OWNER.u)});
      const rt=makeRtdb({},{});
      const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{Date:fixedDate(NOW),console:{log(){},warn(){},error(){},info(){}},
        hrmPolicies:clone(POLW),allEmployees:[e],allPayrollRuns:[],allPayslips:[],allLoans:[loan],allAdvances:[],allIncrementLogs:[],USER_DEFS:USERS,
        monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',_icon:()=>'',auth:{currentUser:null}});
      const app=loadApp({files:['js/hrm.js'],session:OWNER,currentPage:'hrm-payroll',globals});
      [CORE,POLSRC,IND].forEach(f=>vm.runInContext(fs.readFileSync(f,'utf8'),app.ctx,{filename:path.basename(f)}));
      return{app,db,F:app.ctx};
    };
    const prior=short=>({id:'fortnightly_2026-11-16_e1',payrollRunId:'fortnightly_2026-11-16',month:'2026-11',cycle:'fortnightly',periodStart:'2026-11-16',periodEnd:'2026-11-30',employeeId:'e1',
      employeeName:'Employee A',status:'paid',paidOn:'2026-12-05',paidBy:'Owner One',netPayable:0,deductionDetail:{loan:{short},purchases:{short:0}}});
    // balance 8000, installment 4000 a month = 2000 a fortnight, carry 500: due 2500 taken 2500; balance after 5500
    const x=mk({loanBalance:8000,loanMonthlyDeduction:4000},LEGACY({monthlyDeduction:4000,remainingBalance:8000}),{'payslips/fortnightly_2026-11-16_e1':prior(500)});
    const sv=await x.F.pindSaveSlip('e1','2026-12-01',{},{approve:true});
    const pd=await x.F.pindMarkPaid(sv.id,{paidOn:'2026-12-17',handedOverBy:'Cashier One'});
    s.ok('paid: '+(pd&&pd.message),pd&&pd.ok===true);
    s.eq('the employee\'s loan balance fell by exactly the taken 2500 (8000 -> 5500) and the loan record the same',[x.db.get('employees/e1').loanBalance,x.db.get('loans/L1').remainingBalance].join(),'5500,5500');
    s.eq('the paid payslip keeps its stored figures',[x.db.get('payslips/'+sv.id).loanDeduction,x.db.get('payslips/'+sv.id).status].join(),'2500,paid');
    const again=await x.F.pindSaveSlip('e1','2026-12-01',{});
    s.eq('a paid payslip is never rewritten (refused already-paid)',[again.ok,again.code].join(),'false,already-paid');
    // catch-up never above the balance: balance 800, installment 4000 a month, carry 500: due min(800, 2000 + 500) = 800
    const y=mk({loanBalance:800,loanMonthlyDeduction:4000},LEGACY({monthlyDeduction:4000,remainingBalance:800,totalAmount:800}),{'payslips/fortnightly_2026-11-16_e1':prior(500)});
    const sy=await y.F.pindSaveSlip('e1','2026-12-01',{},{approve:true});
    s.eq('balance 800: due and taken 800 (not 2500)',[sy.slip.loanDeduction,sy.slip.deductionDetail.loan.balanceAfter].join(),'800,0');
    const py=await y.F.pindMarkPaid(sy.id,{paidOn:'2026-12-17',handedOverBy:'Cashier One'});
    s.eq('paid: balance 0 and the loan completed',[py.ok,y.db.get('employees/e1').loanBalance,y.db.get('loans/L1').remainingBalance,y.db.get('loans/L1').status].join(),'true,0,0,completed');
    // an approved payslip of Phase B (stored figures with a flat purchasing deduction) is paid as stored: nothing is recomputed
    const bs={id:'fortnightly_2026-12-01_e1',payrollRunId:'fortnightly_2026-12-01',month:'2026-12',cycle:'fortnightly',periodStart:'2026-12-01',periodEnd:'2026-12-15',employeeId:'e1',
      employeeName:'Employee A',designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:13000,monthlyBasic:26000,workingDays:26,grossSalary:13000,advanceDeduction:0,loanDeduction:2000,
      loanVariable:false,purchasingDeduction:1000,otherDeductions:0,totalDeductions:3000,netPayable:10000,status:'approved',rev:3,approvedBy:'afnan',approvedByName:'Owner One',approvedAt:5,
      deductionDetail:{advance:{balanceBefore:0,deducted:0,balanceAfter:0,carried:0},loan:{installment:2000,balanceBefore:8000,balanceAfter:6000,monthsLeft:3,legacy:true,variable:false},purchases:{flat:1000,items:[]},other:{amount:0,note:''}},
      attendance:{treatment:'ignored',tracked:false,manualDays:0,manualDeduction:0,failedDays:[]}};
    const z=mk({loanBalance:8000,loanMonthlyDeduction:4000,purchasingDeduction:2000},LEGACY({monthlyDeduction:4000,remainingBalance:8000}),{'payslips/fortnightly_2026-12-01_e1':bs});
    z.F.allPayslips.push(Object.assign({},bs,{_id:bs.id}));
    const pz=await z.F.pindMarkPaid(bs.id,{paidOn:'2026-12-17',handedOverBy:'Cashier One'});
    s.eq('a Phase B approved payslip is paid with ITS stored figures: loan 2000 off the balance, purchasing 1000 stays on the payslip',
      [pz.ok,z.db.get('employees/e1').loanBalance,z.db.get('payslips/'+bs.id).purchasingDeduction,z.db.get('payslips/'+bs.id).netPayable].join(),'true,6000,1000,10000');
  }catch(e){s.ok('mark-paid section ran: '+e.message,false);console.log(e.stack);}

  // ═════════════════════ 6b. THE CARRY AT PAYMENT (review finding 1) ═════════════════════
  s.section('mark paid re-checks the carried shortfall: two open periods carry the SAME earlier shortfall, the second one is refused once the first is paid');
  try{
    const POLC={workingDaysPerMonth:26,payrollStartDate:'2026-11-01',deductionCapOn:false};
    const strip=x=>{const c=clone(x);delete c._id;return c;};
    // Employee A, fortnightly, basic 26000 (13000 a fortnight), loan 20000 at 4000 a month = 2000 a fortnight
    const EMPC=(x)=>EMP(Object.assign({payCycle:'fortnightly',loanBalance:20000,loanMonthlyDeduction:4000},x||{}));
    const LOANC=(x)=>LEGACY(Object.assign({totalAmount:20000,remainingBalance:20000,monthlyDeduction:4000},x||{}));
    // Z: 16-31 Oct, PAID, left 1000 of the loan unpaid
    const Z=(short)=>({id:'fortnightly_2026-10-16_e1',payrollRunId:'fortnightly_2026-10-16',month:'2026-10',cycle:'fortnightly',periodStart:'2026-10-16',periodEnd:'2026-10-31',employeeId:'e1',
      employeeName:'Employee A',status:'paid',paidOn:'2026-11-02',netPayable:0,deductionDetail:{loan:{short:short},purchases:{short:0},order:['advance','loan','purchases']}});
    function mkC(o){
      o=o||{};
      const seed={};
      const emps=[o.emp||EMPC()];
      emps.forEach(e=>{seed['employees/'+e._id]=strip(e);});
      (o.slips||[]).forEach(x=>{seed['payslips/'+(x._id||x.id)]=strip(x);});
      (o.loans||[LOANC()]).forEach(l=>{seed['loans/'+l._id]=strip(l);});
      const db=makeDb(seed,{allow:hrmAllow(()=>OWNER.u)});
      const rt=makeRtdb({},{});
      const hit=[];
      const globals=Object.assign({},db.api,{getDocs:async q=>{
          hit.push(q.path);
          if(o.beforeGetDocs)o.beforeGetDocs(q.path,db,hit);
          const r=await db.api.getDocs(q);
          if(o.afterGetDocs)o.afterGetDocs(q.path,db,hit);
          return(o.cacheLoans&&q.path==='loans')?Object.assign({},r,{metadata:{fromCache:true}}):r;}},
        {rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{Date:fixedDate(NOW),console:{log(){},warn(){},error(){},info(){}},
        hrmPolicies:clone(POLC),allEmployees:emps,allPayrollRuns:[],allPayslips:clone(o.slips||[]).map(x=>Object.assign({_id:x._id||x.id},x)),
        allLoans:clone(o.pageLoans||o.loans||[LOANC()]),allAdvances:[],allIncrementLogs:[],USER_DEFS:USERS,
        monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',_icon:()=>'',auth:{currentUser:null}});
      const app=loadApp({files:['js/hrm.js'],session:OWNER,currentPage:'hrm-payroll',globals});
      vm.runInContext(fs.readFileSync(CORE,'utf8'),app.ctx,{filename:'payroll-core.js'});
      if(o.policyFile!==false)vm.runInContext(fs.readFileSync(POLSRC,'utf8'),app.ctx,{filename:'payroll-policy.js'});
      vm.runInContext(fs.readFileSync(IND,'utf8'),app.ctx,{filename:'payroll-individual.js'});
      return{app,db,F:app.ctx,hit};
    }
    const PAY=(x,id)=>x.F.pindMarkPaid(id,{paidOn:'2026-12-17',handedOverBy:'Cashier One'});
    const wr=x=>x.db.log.writes.length+x.db.log.plain.length;

    // ── the reported case ──
    const x=mkC({slips:[Z(1000)]});
    const a=await x.F.pindSaveSlip('e1','2026-11-01',{}),b=await x.F.pindSaveSlip('e1','2026-11-16',{});
    s.eq('both open periods carry the same 1000 from Z (2000 installment + 1000 = 3000 each)',[a.slip.deductionDetail.loan.carriedIn,b.slip.deductionDetail.loan.carriedIn,a.slip.loanDeduction,b.slip.loanDeduction].join(),'1000,1000,3000,3000');
    const apA=await x.F.pindApprove(a.id,{expectedRev:a.rev}),apB=await x.F.pindApprove(b.id,{expectedRev:b.rev});
    s.ok('both are approved (nothing is paid yet, so nothing has changed): the approve layer cannot see this case',apA.ok&&apB.ok,J([apA.code,apB.code]));
    const pa=await PAY(x,a.id);
    s.ok('the earlier period is paid: 3000 off the loan (20000 -> 17000)',pa.ok&&x.db.get('employees/e1').loanBalance===17000&&x.db.get('loans/L1').remainingBalance===17000,J([pa.code,x.db.get('employees/e1').loanBalance]));
    const w0=wr(x),bal0=x.db.get('employees/e1').loanBalance;
    const pb=await PAY(x,b.id);
    s.eq('the later period would carry the same 1000 again: refused "carry-changed"',[pb.ok,pb.code].join(),'false,carry-changed');
    s.ok('the message says what to do (set it back to a draft, recalculate, approve again) and that nothing was paid',/Nothing was paid/.test(pb.message||'')&&/set it back to a draft, recalculate it and approve it again/.test(pb.message||'')&&/loan PKR 1,000/.test(pb.message||'')&&/now leaves loan PKR 0/.test(pb.message||''),pb.message);
    s.ok('nothing was written: the slip is still approved, the balance and the loan record are as they were, no document at all moved',x.db.get('payslips/'+b.id).status==='approved'&&x.db.get('employees/e1').loanBalance===bal0&&x.db.get('loans/L1').remainingBalance===bal0&&wr(x)===w0,J([x.db.get('payslips/'+b.id).status,wr(x)-w0]));
    // the way out the message names: back to a draft, recalculate (the carry is now A's 0), approve, pay
    const un=await x.F.pindUnapprove(b.id,{expectedRev:b.rev+1});
    s.ok('unapprove gives a draft',un.ok&&un.status==='draft',J([un.code,un.message]));
    const b2=await x.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    s.eq('recalculated and approved: the carry is now 0 (A took all 3000) and the installment alone is 2000',[b2.ok,b2.slip.deductionDetail.loan.carriedIn,b2.slip.loanDeduction,b2.status].join(),'true,0,2000,approved');
    const pb2=await PAY(x,b2.id);
    s.eq('paid: 5000 in all over the two periods (= 2000 + 2000 + Z\'s 1000), the loan is at 15000 — Z\'s shortfall was collected ONCE',[pb2.ok,x.db.get('employees/e1').loanBalance,x.db.get('loans/L1').remainingBalance].join(),'true,15000,15000');

    // ── no false refusal: the same carry on both sides is paid ──
    const y=mkC({emp:EMPC({basicSalary:4000}),slips:[Z(1000)]});     // pay 2000 a fortnight: every period takes 2000 and leaves 1000 short
    const ya=await y.F.pindSaveSlip('e1','2026-11-01',{},{approve:true}),yb=await y.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    s.eq('both carry 1000 and leave 1000 short (due 3000, only 2000 of pay)',[ya.slip.deductionDetail.loan.short,yb.slip.deductionDetail.loan.short,ya.slip.loanDeduction,yb.slip.loanDeduction].join(),'1000,1000,2000,2000');
    const ypa=await PAY(y,ya.id),ypb=await PAY(y,yb.id);
    s.ok('A leaves exactly the 1000 B carries: B is paid (the figures are equal, so there is nothing to recalculate)',ypa.ok&&ypb.ok,J([ypa.code,ypb.code]));
    s.eq('4000 taken in all',y.db.get('employees/e1').loanBalance,16000);

    // ── the mirror: the earlier open period is itself short, so the later one would lose that shortfall ──
    const m=mkC({emp:EMPC({basicSalary:4000}),slips:[]});
    const ma=await m.F.pindSaveSlip('e1','2026-11-01',{other:1500,otherNote:'bought'},{approve:true}),mb=await m.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    s.eq('A: pay 2000, other 1500 taken first, the loan takes 500 and is short 1500; B carries nothing (A is not paid yet)',[ma.slip.loanDeduction,ma.slip.deductionDetail.loan.short,mb.slip.deductionDetail.loan.carriedIn,mb.slip.loanDeduction].join(),'500,1500,0,2000');
    const mpa=await PAY(m,ma.id);
    const mpb=await PAY(m,mb.id);
    s.ok('A paid; B would have missed A\'s 1500 shortfall: refused',mpa.ok&&mpb.ok===false&&mpb.code==='carry-changed'&&/loan PKR 0 and purchases PKR 0, but .* now leaves loan PKR 1,500/.test(mpb.message||''),J([mpa.code,mpb.code,mpb.message]));
    const mb2=await (async()=>{await m.F.pindUnapprove(mb.id,{expectedRev:mb.rev});return m.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});})();
    s.eq('recalculated: it now carries 1500 and is due 3500 (takes 2000, short 1500)',[mb2.slip.deductionDetail.loan.carriedIn,mb2.slip.deductionDetail.loan.due,mb2.slip.loanDeduction].join(),'1500,3500,2000');
    const mpb2=await PAY(m,mb2.id);
    s.ok('and then it is paid',mpb2.ok,J(mpb2.code));

    // ── an earlier period paid by ANOTHER tab between the read and the commit is seen inside the transaction ──
    const t=mkC({slips:[Z(1000)],afterGetDocs:(path,db,hit)=>{
      // the last read before the transaction is the advance requests; right after it another tab pays period A
      if(path==='advance_requests'&&t&&t.armed){t.armed=false;
        const cur=db.get('payslips/'+t.aId);db.put('payslips/'+t.aId,Object.assign({},cur,{status:'paid',paidOn:'2026-12-17',deductionDetail:Object.assign({},cur.deductionDetail,{loan:Object.assign({},cur.deductionDetail.loan,{short:0})})}));}
    }});
    const ta=await t.F.pindSaveSlip('e1','2026-11-01',{},{approve:true}),tb=await t.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    t.aId=ta.id;t.armed=true;
    const tp=await PAY(t,tb.id);
    s.eq('A was paid elsewhere after the server read but before the commit: B is refused inside the transaction',[tp.ok,tp.code].join(),'false,carry-changed');
    s.eq('B stays approved, the employee is unchanged',[t.db.get('payslips/'+tb.id).status,t.db.get('employees/e1').loanBalance].join(),'approved,20000');

    // ── only the PURCHASES figure moved: the loan figures are equal, the carried purchases are not ──
    const pu=mkC({emp:EMPC({loanBalance:0,loanMonthlyDeduction:0}),loans:[],slips:[Object.assign(Z(0),{deductionDetail:{loan:{short:0},purchases:{short:700},order:['advance','loan','purchases']}})]});
    const pua=await pu.F.pindSaveSlip('e1','2026-11-01',{},{approve:true}),pub=await pu.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    s.eq('both open periods carry purchases 700 (and no loan): each takes 700 from the pay',[pua.slip.deductionDetail.purchases.carriedIn,pub.slip.deductionDetail.purchases.carriedIn,pua.slip.purchasingDeduction,pub.slip.purchasingDeduction].join(),'700,700,700,700');
    const pupa=await PAY(pu,pua.id),pupb=await PAY(pu,pub.id);
    s.ok('A is paid; B would take the same 700 again (purchases only, the loan figures are both 0): refused "carry-changed"',pupa.ok&&pupb.ok===false&&pupb.code==='carry-changed'&&/purchases PKR 700, but .* leaves loan PKR 0 and purchases PKR 0/.test(pupb.message||''),J([pupa.code,pupb.code,pupb.message]));

    // ── an earlier period paid elsewhere is seen whichever way the page knows it ──
    // (a) the page does not hold the earlier payslip at all; its id is the deterministic one
    const ca=mkC({slips:[Z(1000)],afterGetDocs:(path,db)=>{
      if(path==='advance_requests'&&ca&&ca.armed){ca.armed=false;const cur=db.get('payslips/'+ca.aId);db.put('payslips/'+ca.aId,Object.assign({},cur,{status:'paid',paidOn:'2026-12-17',deductionDetail:Object.assign({},cur.deductionDetail,{loan:Object.assign({},cur.deductionDetail.loan,{short:0})})}));}}});
    const caa=await ca.F.pindSaveSlip('e1','2026-11-01',{},{approve:true}),cab=await ca.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    ca.F.allPayslips=ca.F.allPayslips.filter(sl=>sl._id!==caa.id);ca.aId=caa.id;ca.armed=true;
    const cap=await PAY(ca,cab.id);
    s.eq('(a) the page has never seen the earlier payslip (only the deterministic id can find it): refused inside the transaction',[cap.ok,cap.code].join(),'false,carry-changed');
    // (b) the earlier payslip has an old-style random id: only the page's own list names it
    const LEGA={id:'oldA',payrollRunId:'fortnightly_2026-11-01',month:'2026-11',cycle:'fortnightly',periodStart:'2026-11-01',periodEnd:'2026-11-15',employeeId:'e1',employeeName:'Employee A',status:'draft',
      grossSalary:13000,netPayable:13000,loanDeduction:0,deductionDetail:{loan:{short:0},purchases:{short:0},order:['advance','loan','purchases']}};
    const cb=mkC({slips:[Z(1000),LEGA],afterGetDocs:(path,db)=>{
      if(path==='advance_requests'&&cb&&cb.armed){cb.armed=false;db.put('payslips/oldA',Object.assign({},db.get('payslips/oldA'),{status:'paid',paidOn:'2026-12-17'}));}}});
    const cbb=await cb.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    cb.armed=true;
    const cbp=await PAY(cb,cbb.id);
    s.eq('(b) the earlier payslip has a random old id (only this page\'s list names it): refused inside the transaction',[cbp.ok,cbp.code].join(),'false,carry-changed');

    // ── a payslip made BEFORE the deduction policy (no order stored) is never judged on the carry, even with the policy file loaded ──
    const ph=mkC({policyFile:false,slips:[Z(1000)]});
    const pha=await ph.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});
    vm.runInContext(fs.readFileSync(POLSRC,'utf8'),ph.F,{filename:'payroll-policy.js'});      // the policy file arrives after the payslip was made
    const php=await PAY(ph,pha.id);
    s.ok('a Phase B approved payslip is paid as stored although Z carries 1000 now (no order, no carry check)',php.ok&&ph.db.get('employees/e1').loanBalance===18000,J([php.code,php.message]));

    // ── OUT OF ORDER (second review, finding 1): a later period is not paid while an earlier one is not, when a carried amount is in play ──
    const oo=mkC({slips:[Z(1000)]});
    const ooa=await oo.F.pindSaveSlip('e1','2026-11-01',{},{approve:true}),oob=await oo.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    const oow0=wr(oo);
    const oopb=await PAY(oo,oob.id);
    s.eq('B paid before A: refused "earlier-unpaid"',[oopb.ok,oopb.code].join(),'false,earlier-unpaid');
    s.ok('the message names the earlier period and says nothing was paid',/1–15 Nov 2026 is not paid yet/.test(oopb.message||'')&&/Nothing was paid/.test(oopb.message||'')&&/Pay 1–15 Nov 2026 first/.test(oopb.message||''),oopb.message);
    s.ok('nothing was written: B is still approved, the loan balance is 20000, no document moved',oo.db.get('payslips/'+oob.id).status==='approved'&&oo.db.get('employees/e1').loanBalance===20000&&wr(oo)===oow0,J([wr(oo)-oow0]));
    const oopa=await PAY(oo,ooa.id);
    s.ok('A is paid (3000, Z\'s 1000 included)',oopa.ok&&oo.db.get('employees/e1').loanBalance===17000);
    const oopb2=await PAY(oo,oob.id);
    s.eq('B is now refused for its stale carry (A left nothing)',[oopb2.ok,oopb2.code].join(),'false,carry-changed');
    await oo.F.pindUnapprove(oob.id,{expectedRev:oob.rev});
    const oob2=await oo.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    const oopb3=await PAY(oo,oob2.id);
    s.eq('recalculated and paid: 5000 in all, Z\'s shortfall once (loan 15000), in whichever order the owner tried',[oopb3.ok,oo.db.get('employees/e1').loanBalance].join(),'true,15000');
    // the mirror: the later period is paid first while the earlier one is itself short
    const om=mkC({emp:EMPC({basicSalary:4000}),slips:[]});
    const oma=await om.F.pindSaveSlip('e1','2026-11-01',{other:1500,otherNote:'bought'},{approve:true}),omb=await om.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    const ompb=await PAY(om,omb.id);
    s.eq('mirror: B (later) first while A (earlier, short 1500) is open: refused, so A\'s shortfall cannot be skipped',[ompb.ok,ompb.code].join(),'false,earlier-unpaid');
    // a period with NO payslip yet counts as unpaid (the plan lists it): B is saved and approved, A never was
    const np=mkC({slips:[Z(1000)]});
    const npb=await np.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    const nppb=await PAY(np,npb.id);
    s.ok('B paid while 1–15 Nov has no payslip at all: refused, and it names that period',nppb.ok===false&&nppb.code==='earlier-unpaid'&&/1–15 Nov 2026/.test(nppb.message||''),J([nppb.code,nppb.message]));
    // a person's first period: nothing earlier, nothing to refuse
    const fi=mkC({slips:[]});
    const fia=await fi.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});
    const fip=await PAY(fi,fia.id);
    s.ok('the first period of the person (a loan, nothing before it) is paid',fip.ok&&fi.db.get('employees/e1').loanBalance===18000,J([fip.code,fip.message]));
    // NOTHING IN PLAY: a person with no loan, no advance and no purchases is not blocked from paying a later period first
    const free=mkC({emp:EMPC({loanBalance:0,loanMonthlyDeduction:0}),loans:[],slips:[]});
    const fra=await free.F.pindSaveSlip('e1','2026-11-01',{},{approve:true}),frb=await free.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    const frpb=await PAY(free,frb.id);
    s.ok('nothing to deduct anywhere (no balance, no carried amount): the later period is paid first, no refusal (nothing could be taken twice or lost)',frpb.ok===true&&free.db.get('payslips/'+frb.id).status==='paid',J([frpb.code,frpb.message]));
    const frpa=await PAY(free,fra.id);
    s.ok('and the earlier one afterwards',frpa.ok);
    // an advance balance alone IS in play
    const adv=mkC({emp:EMPC({loanBalance:0,loanMonthlyDeduction:0,advanceBalance:3000}),loans:[],slips:[]});
    await adv.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});const advb=await adv.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    const advp=await PAY(adv,advb.id);
    s.eq('an advance balance on the person: out-of-order is refused',[advp.ok,advp.code].join(),'false,earlier-unpaid');
    // a person whose only balance is a PAUSED calculated loan (this slip takes nothing, carries nothing) is still in play: the balance can come back
    const pz=mkC({emp:EMPC({payCycle:'fortnightly',loanBalance:12000,loanMonthlyDeduction:0}),loans:[LEGACY({status:'paused',monthlyDeduction:1000,totalAmount:12000,remainingBalance:12000})],slips:[]});
    await pz.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});const pzb=await pz.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    s.eq('B slip due nothing (loan paused), but a loan balance stands: out-of-order is refused',[pzb.slip.deductionDetail.loan.due,(await PAY(pz,pzb.id)).code].join(),'0,earlier-unpaid');
    // _pindInPlay, the rule itself
    const IP=(dd,emp,early)=>pz.F._pindInPlay(dd,emp,early||[]);
    s.eq('in play: a carried loan, a carried purchases amount, any due, any short',[IP({carryIn:{loan:5}},null),IP({carryIn:{purchases:5}},null),IP({advance:{due:1}},null),IP({loan:{due:1}},null),IP({purchases:{due:1}},null),IP({loan:{short:1}},null),IP({purchases:{short:1}},null)].join(),'true,true,true,true,true,true,true');
    s.eq('in play: a loan or advance balance on the person',[IP({},{loanBalance:1}),IP({},{advanceBalance:1})].join(),'true,true');
    s.eq('not in play: nothing carried, nothing due, no balance (and zero figures, and a null employee)',[IP({carryIn:{loan:0,purchases:0},advance:{due:0},loan:{due:0,short:0},purchases:{due:0,short:0}},{loanBalance:0,advanceBalance:0}),IP({},null),IP(undefined,null)].join(),'false,false,false');
    // Pay selected: the page believes the earlier period is paid, the server does not: a SKIP, not a failure
    const ps=mkC({slips:[Z(1000)]});
    const psa=await ps.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});await ps.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    ps.F.allPayslips.forEach(sl=>{if(sl._id===psa.id)sl.status='paid';});
    const pss=await ps.F.pindPaySelected(['e1'],{paidOn:'2026-12-17',handedOverBy:'Cashier One'});
    s.ok('Pay selected reaches B first: skipped with the code earlier-unpaid and the short reason, nothing failed, nothing paid',pss.paid.length===0&&pss.failed.length===0&&pss.skipped.length===1&&pss.skipped[0].code==='earlier-unpaid'&&/is not paid yet/.test(pss.skipped[0].reason||''),J([pss.skipped,pss.failed]));
    // classic "Mark all" lists it under SKIPPED (the short reason), not failed (the long message)
    const ma2=mkC({slips:[Z(1000)]});
    const ma2a=await ma2.F.pindSaveSlip('e1','2026-11-01',{},{approve:true}),ma2b=await ma2.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    ma2.F.allPayrollRuns.push({_id:'fortnightly_2026-11-16',id:'fortnightly_2026-11-16',cycle:'fortnightly',periodStart:'2026-11-16',periodEnd:'2026-11-30',month:'2026-11',status:'processed',totalEmployees:1});
    ma2.app.run("_payrollCycle='fortnightly';_payrollPeriodKey='2026-11-16'");
    await ma2.F.window.markAllPaid();
    const lt=ma2.app.state.toasts[ma2.app.state.toasts.length-1]||'';
    s.ok('classic Mark all, B alone in its period with A unpaid: "not paid" carries the SHORT reason (a skip), not the long message (a failure)',/not paid: Employee A \(.*is not paid yet — pay the earlier period first\)/.test(lt)&&!/Nothing was paid/.test(lt),lt);

    // ── the loan changed after the payslip was made (second review, note 3) ──
    const CALCL=(x)=>CALC(Object.assign({totalAmount:12000,remainingBalance:12000,monthlyDeduction:4000,calcInstallment:4000,calcMonths:3,gradeAtApproval:'P1'},x||{}));
    const lc=mkC({emp:EMPC({payCycle:'monthly',loanBalance:12000,loanMonthlyDeduction:4000}),loans:[CALCL()],slips:[]});
    const lca=await lc.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});
    s.eq('the payslip withholds 4000 against the calculated loan',[lca.slip.loanDeduction,lca.slip.deductionDetail.loan.calc].join(),'4000,true');
    lc.db.put('loans/L2',Object.assign({},lc.db.get('loans/L2'),{status:'paused'}));        // paused AFTER the payslip was approved
    const lw0=wr(lc);
    const lcp=await PAY(lc,lca.id);
    s.eq('mark paid: refused "loan-changed" (the money would land on no loan)',[lcp.ok,lcp.code].join(),'false,loan-changed');
    s.ok('the message says the loan was paused, finished or reduced and what to do; nothing written',/no active loan to go on any more/.test(lcp.message||'')&&/recalculate it and approve it again/.test(lcp.message||'')&&wr(lc)===lw0&&lc.db.get('payslips/'+lca.id).status==='approved'&&lc.db.get('employees/e1').loanBalance===12000,J([lcp.message,wr(lc)-lw0]));
    // the loan record owes less than the payslip withholds: refused too
    const lr=mkC({emp:EMPC({payCycle:'monthly',loanBalance:12000,loanMonthlyDeduction:4000}),loans:[CALCL()],slips:[]});
    const lra=await lr.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});
    lr.db.put('loans/L2',Object.assign({},lr.db.get('loans/L2'),{remainingBalance:1000}));
    const lrp=await PAY(lr,lra.id);
    s.eq('the active loan has only 1000 left but 4000 is withheld: refused "loan-changed" (3000 would have no record)',[lrp.ok,lrp.code,lr.db.get('employees/e1').loanBalance].join(),'false,loan-changed,12000');
    // Pay selected reports it as a skip, not a failure
    const lps=mkC({emp:EMPC({payCycle:'monthly',loanBalance:12000,loanMonthlyDeduction:4000}),loans:[CALCL()],slips:[]});
    await lps.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});
    lps.db.put('loans/L2',Object.assign({},lps.db.get('loans/L2'),{status:'paused'}));
    const lpr=await lps.F.pindPaySelected(['e1'],{paidOn:'2026-12-17',handedOverBy:'Cashier One'});
    s.ok('Pay selected, loan paused since the payslip was made: skipped with code loan-changed and the short reason, nothing failed',lpr.paid.length===0&&lpr.failed.length===0&&lpr.skipped.length===1&&lpr.skipped[0].code==='loan-changed'&&/loan changed since the payslip was made/.test(lpr.skipped[0].reason||''),J([lpr.skipped,lpr.failed]));
    // recalculation after the pause: nothing is deducted, and it pays
    await lc.F.pindUnapprove(lca.id,{expectedRev:lca.rev});
    const lcb=await lc.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});
    const lcq=await PAY(lc,lcb.id);
    s.eq('set back to a draft, recalculated (the paused loan takes 0) and paid',[lcb.slip.loanDeduction,lcq.ok,lc.db.get('employees/e1').loanBalance].join(),'0,true,12000');
    // a normal calculated-loan payment is unchanged; a LEGACY loan with no active record still pays with the old note
    const ok1=mkC({emp:EMPC({payCycle:'monthly',loanBalance:12000,loanMonthlyDeduction:4000}),loans:[CALCL()],slips:[]});
    const ok1a=await ok1.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});const ok1p=await PAY(ok1,ok1a.id);
    s.ok('an unchanged calculated loan: paid, 4000 off the loan (12000 -> 8000)',ok1p.ok&&ok1.db.get('loans/L2').remainingBalance===8000&&ok1.db.get('employees/e1').loanBalance===8000,J(ok1p.code));
    const lg=mkC({emp:EMPC({payCycle:'monthly',loanBalance:4000,loanMonthlyDeduction:1000}),loans:[],slips:[]});
    const lga=await lg.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});const lgp=await PAY(lg,lga.id);
    s.ok('a payslip made with NO calculated loan (the balance has no loan record) is paid as before, with the "no active loan record" note',lgp.ok&&lgp.result.loanRest===1000&&lg.db.get('employees/e1').loanBalance===3000,J([lgp.code,lgp.result&&lgp.result.loanRest]));

    // ── third review, finding 1: a loan balance above the loan records no longer blocks the payment for good ──
    const CALCD=(x)=>CALC(Object.assign({totalAmount:10000,remainingBalance:3332,monthlyDeduction:3334,calcInstallment:3334,calcMonths:3,gradeAtApproval:'P1'},x||{}));
    const dcase=mkC({emp:EMPC({payCycle:'monthly',basicSalary:30000,loanBalance:5332,loanMonthlyDeduction:3334}),
      loans:[CALCD(),LEGACY({_id:'L0',status:'removed',totalAmount:4000,remainingBalance:2000,monthlyDeduction:1000})],slips:[]});
    const da=await dcase.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});
    s.eq('the payslip withholds 3332 (what the loan owes), not 3334',[da.ok,da.slip.loanDeduction,da.slip.deductionDetail.loan.due].join(),'true,3332,3332');
    const dp=await PAY(dcase,da.id);
    s.ok('and it is PAID: nothing lands on no loan record (loanRest 0)',dp.ok&&dp.result.loanRest===0,J([dp.code,dp.message]));
    s.eq('the loan is completed (3332 -> 0); the 2000 the employee balance holds above the records is left alone (5332 -> 2000)',[dcase.db.get('loans/L2').remainingBalance,dcase.db.get('loans/L2').status,dcase.db.get('employees/e1').loanBalance].join(),'0,completed,2000');
    s.eq('the removed legacy loan was not touched',[dcase.db.get('loans/L0').status,dcase.db.get('loans/L0').remainingBalance].join(),'removed,2000');
    // the approve-what-you-saw check agrees with the capped amount (no endless "changed")
    const dseen=mkC({emp:EMPC({payCycle:'monthly',basicSalary:30000,loanBalance:5332,loanMonthlyDeduction:3334}),loans:[CALCD()],slips:[]});
    const dsv=await dseen.F.pindSaveSlip('e1','2026-11-01',{});
    const dsa=await dseen.F.pindSaveSlip('e1','2026-11-01',{},{approve:true,seen:dseen.F.pcoreSeenOf(dsv.slip)});
    s.ok('approving with the figures seen on the draft (loan 3332) is accepted, not refused as "changed"',dsa.ok&&dsa.status==='approved',J([dsa.code,dsa.message]));
    // a genuinely paused loan is still refused (the cap does not weaken loan-changed)
    const dpz=mkC({emp:EMPC({payCycle:'monthly',basicSalary:30000,loanBalance:12000,loanMonthlyDeduction:4000}),loans:[CALCD({remainingBalance:12000,totalAmount:12000,calcInstallment:4000})],slips:[]});
    const dpa=await dpz.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});
    dpz.db.put('loans/L2',Object.assign({},dpz.db.get('loans/L2'),{status:'paused'}));
    s.eq('a loan paused after the payslip was made is still refused loan-changed',(await PAY(dpz,dpa.id)).code,'loan-changed');

    // ── third review, note 4: the message is role-aware ──
    const oo2=mkC({slips:[Z(1000)]});
    await oo2.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});const oo2b=await oo2.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    const own=await PAY(oo2,oo2b.id);
    s.ok('an owner is told "(or record it as paid)"',own.code==='earlier-unpaid'&&/Pay 1–15 Nov 2026 first \(or record it as paid\), then come back/.test(own.message||''),own.message);
    const mu=mkC({slips:[Z(1000)]});
    await mu.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});const mub=await mu.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    mu.F.session={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
    const mup=await PAY(mu,mub.id);
    s.ok('Mustafa (cannot record a payment) is told to ask an owner to record it, not to record it himself',mup.code==='earlier-unpaid'&&/Pay 1–15 Nov 2026 first, or ask an owner to record it as paid, then come back/.test(mup.message||'')&&!/\(or record it as paid\)/.test(mup.message||''),mup.message);

    // ── third review, note 3: the earlier-periods check never fails open ──
    const ur=mkC({slips:[Z(1000)]});
    await ur.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});const urb=await ur.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    const ursave=ur.F.allEmployees.slice();
    ur.F.allEmployees.length=0;                                         // the employee is missing from this page's list
    const w1=wr(ur),urp=await PAY(ur,urb.id);
    s.ok('the employee missing from the page list: refused "unread", nothing written, a plain message',urp.ok===false&&urp.code==='unread'&&/earlier periods could not be checked/.test(urp.message||'')&&/Nothing was paid/.test(urp.message||'')&&wr(ur)===w1&&ur.db.get('payslips/'+urb.id).status==='approved',J([urp.code,urp.message,wr(ur)-w1]));
    ursave.forEach(e=>ur.F.allEmployees.push(e));
    ur.app.run("pcorePersonPlan=function(){throw new Error('plan failed')}");
    const urp2=await PAY(ur,urb.id);
    s.ok('the plan throwing: refused "unread" too, nothing written',urp2.ok===false&&urp2.code==='unread'&&ur.db.get('payslips/'+urb.id).status==='approved',J([urp2.code,urp2.message]));
    // Pay selected lists it as a skip? (code unread is a refusal the screen shows as failed: it is a read problem, not a skip)
    // a Phase B style payslip (no stored order) is never judged on any of this
    const ub=mkC({policyFile:false,slips:[]});
    const uba=await ub.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});
    vm.runInContext(fs.readFileSync(POLSRC,'utf8'),ub.F,{filename:'payroll-policy.js'});
    ub.F.allEmployees.length=0;
    const ubp=await PAY(ub,uba.id);
    s.ok('a payslip with no stored order is paid as before even with the employee missing from the page list (the record is read from the database)',ubp.ok===true,J([ubp.code,ubp.message]));

    // ── Phase B and older payslips behave exactly as before ──
    const o=mkC({policyFile:false,slips:[Z(1000)]});
    const oa=await o.F.pindSaveSlip('e1','2026-11-01',{},{approve:true}),ob=await o.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    s.ok('without the policy file the payslips have no order or carry-in',oa.slip.deductionDetail.order===undefined&&oa.slip.deductionDetail.carryIn===undefined);
    const opa=await PAY(o,oa.id),opb=await PAY(o,ob.id);
    s.ok('both are paid in order, no carry check (Phase B arithmetic: 2000 each)',opa.ok&&opb.ok&&o.db.get('employees/e1').loanBalance===16000,J([opa.code,opb.code,o.db.get('employees/e1').loanBalance]));
    // a Phase C payslip whose carry matches is paid whatever the page list holds; the old Phase C slip with no carryIn stored counts as 0
    const nc=mkC({slips:[Z(0)]});
    const nca=await nc.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});
    const stored=nc.db.get('payslips/'+nca.id);delete stored.deductionDetail.carryIn;nc.db.put('payslips/'+nca.id,stored);
    const ncp=await PAY(nc,nca.id);
    s.ok('a Phase C payslip with no stored carryIn is read as carrying 0: paid when nothing is carried now',ncp.ok,J([ncp.code,ncp.message]));
    const nd=mkC({slips:[Z(700)]});
    const nda=await nd.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});
    const st2=nd.db.get('payslips/'+nda.id);delete st2.deductionDetail.carryIn;nd.db.put('payslips/'+nda.id,st2);
    const ndp=await PAY(nd,nda.id);
    s.eq('...and refused when 700 is carried now (stored as none)',[ndp.ok,ndp.code].join(),'false,carry-changed');

    // ── the approve layer: a stored draft is not approved after an earlier payslip was paid; save + approve recalculates ──
    const q=mkC({slips:[Z(1000)]});
    const qa=await q.F.pindSaveSlip('e1','2026-11-01',{}),qb=await q.F.pindSaveSlip('e1','2026-11-16',{});
    await q.F.pindApprove(qa.id,{expectedRev:qa.rev});
    await PAY(q,qa.id);
    const qba=await q.F.pindApprove(qb.id,{expectedRev:qb.rev});
    s.eq('A paid, B (a stored draft carrying 1000) is not approved: "changed"',[qba.ok,qba.code].join(),'false,changed');
    s.ok("the message says what changed (A took money, so the balance moved first; the carry check is the second line, held by the stored-draft test above)",/Balances changed|earlier payslip was paid/.test(qba.message||""),J(qba));
    const qbs=await q.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    s.eq('saving it again recalculates (carry 0) and approves',[qbs.ok,qbs.status,qbs.slip.deductionDetail.loan.carriedIn].join(),'true,approved,0');

    // ── "Pay selected" reports it as a skip, not a failure ──
    const g2=mkC({slips:[Z(1000)]});
    const g2a=await g2.F.pindSaveSlip('e1','2026-11-01',{},{approve:true}),g2b=await g2.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    await PAY(g2,g2a.id);
    // the page now shows A as paid, so B is the earliest due payslip
    const gs2=await g2.F.pindPaySelected(['e1'],{paidOn:'2026-12-17',handedOverBy:'Cashier One'});
    s.ok('B reached first: reported as a skip with the code carry-changed and the short reason, nothing failed, nothing paid',gs2.paid.length===0&&gs2.failed.length===0&&gs2.skipped.length===1&&gs2.skipped[0].code==='carry-changed'&&/carried amount changed/.test(gs2.skipped[0].reason||''),J([gs2.skipped,gs2.failed]));
  }catch(e){s.ok('carry-at-payment section ran: '+e.message,false);console.log(e.stack);}

  // ═════════════════════ 6c. THE LOANS COME FROM THE SERVER (review finding 2) ═════════════════════
  s.section('a save reads the person\'s loans from the server: a loan paused on another device is not deducted');
  try{
    const POLC={workingDaysPerMonth:26,payrollStartDate:'2026-11-01',deductionCapOn:false};
    const strip=x=>{const c=clone(x);delete c._id;return c;};
    const EMPM=(x)=>EMP(Object.assign({payCycle:'monthly',loanBalance:12000,loanMonthlyDeduction:4000},x||{}));
    const CALCM=(x)=>CALC(Object.assign({totalAmount:12000,remainingBalance:12000,monthlyDeduction:4000,calcInstallment:4000,calcMonths:3,gradeAtApproval:'P1'},x||{}));
    function mkL(o){
      o=o||{};
      const emp=o.emp||EMPM();
      const seed={'employees/e1':strip(emp)};
      (o.serverLoans||[]).forEach(l=>{seed['loans/'+l._id]=strip(l);});
      const db=makeDb(seed,{allow:hrmAllow(()=>OWNER.u)});
      const rt=makeRtdb({},{});
      const hit=[];
      const globals=Object.assign({},db.api,{getDocs:async q=>{
          hit.push(q.path);
          if(o.failLoans&&q.path==='loans')throw new Error('network down');
          const r=await db.api.getDocs(q);
          if(o.afterLoansRead&&q.path==='loans')o.afterLoansRead(db);
          return(o.cacheLoans&&q.path==='loans')?Object.assign({},r,{metadata:{fromCache:true}}):r;}},
        {rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{Date:fixedDate(NOW),console:{log(){},warn(){},error(){},info(){}},
        hrmPolicies:clone(POLC),allEmployees:[emp],allPayrollRuns:[],allPayslips:[],allLoans:clone(o.pageLoans||[]),allAdvances:[],allIncrementLogs:[],USER_DEFS:USERS,
        monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',_icon:()=>'',auth:{currentUser:null}});
      const app=loadApp({files:['js/hrm.js'],session:OWNER,currentPage:'hrm-payroll',globals});
      [CORE,POLSRC,IND].forEach(f=>vm.runInContext(fs.readFileSync(f,'utf8'),app.ctx,{filename:path.basename(f)}));
      return{app,db,F:app.ctx,hit};
    }
    // the page still holds the calculated loan as ACTIVE; on the server it is PAUSED and the profile installment is 0 (what loanPause writes)
    const x=mkL({emp:EMPM({loanMonthlyDeduction:0}),serverLoans:[CALCM({status:'paused'})],pageLoans:[CALCM()]});
    const r=await x.F.pindSaveSlip('e1','2026-11-01',{});
    s.ok('saved',r.ok,J([r.code,r.message]));
    s.eq('the paused loan takes nothing (the page\'s stale "active" copy is not used), it is flagged paused and is not "variable"',[r.slip.loanDeduction,r.slip.deductionDetail.loan.paused,r.slip.loanVariable,r.slip.deductionDetail.loan.source].join(),'0,true,false,profile');
    s.ok('the loans were read from the server',x.hit.indexOf('loans')>=0);
    const ap=await x.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});
    const pd=await x.F.pindMarkPaid(ap.id,{paidOn:'2026-12-17',handedOverBy:'Cashier One'});
    s.eq('paid: no loan money moved (the balance stays 12000, the loan stays paused with 12000 left)',[pd.ok,x.db.get('employees/e1').loanBalance,x.db.get('loans/L2').status,x.db.get('loans/L2').remainingBalance].join(),'true,12000,paused,12000');
    // the opposite: the page holds NO loan (list not loaded / empty) but the server has an active calculated one: it is used
    const y=mkL({serverLoans:[CALCM()],pageLoans:[]});
    const ry=await y.F.pindSaveSlip('e1','2026-11-01',{});
    s.eq('a calculated loan the page does not hold is deducted (4000, source calc)',[ry.slip.loanDeduction,ry.slip.deductionDetail.loan.source].join(),'4000,calc');
    // it is paused AFTER the read, before the commit: the transaction judges the loan it reads itself
    const z=mkL({emp:EMPM({loanMonthlyDeduction:4000}),serverLoans:[CALCM()],pageLoans:[CALCM()],afterLoansRead:db=>{db.put('loans/L2',Object.assign(strip(CALCM()),{status:'paused'}));}});
    const rz=await z.F.pindSaveSlip('e1','2026-11-01',{});
    s.eq('paused between the read and the commit: the transaction re-reads it, nothing is deducted for it',[rz.ok,rz.slip.loanDeduction,rz.slip.deductionDetail.loan.paused].join(),'true,0,true');
    // an unreadable or offline answer refuses; it never falls back to the page's list
    const f1=mkL({serverLoans:[CALCM()],pageLoans:[CALCM()],failLoans:true});
    const rf1=await f1.F.pindSaveSlip('e1','2026-11-01',{});
    s.ok('a failed loans read: refused "unread", nothing written, the page\'s list is not used',rf1.ok===false&&rf1.code==='unread'&&/loans/.test(rf1.message||'')&&f1.db.log.writes.length===0&&!f1.db.get('payslips/monthly_2026-11-01_e1'),J([rf1.code,rf1.message]));
    const f2=mkL({serverLoans:[CALCM()],pageLoans:[CALCM()],cacheLoans:true});
    const rf2=await f2.F.pindSaveSlip('e1','2026-11-01',{});
    s.ok('an offline copy of the loans: refused "unread", nothing written',rf2.ok===false&&rf2.code==='unread'&&/offline/.test(rf2.message||'')&&f2.db.log.writes.length===0,J([rf2.code,rf2.message]));
    const f3=mkL({serverLoans:[CALCM()],pageLoans:[CALCM()],failLoans:true});
    const rf3=await f3.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});
    s.ok('and approving through a save too',rf3.ok===false&&rf3.code==='unread'&&f3.db.log.writes.length===0);
    // somebody else's loan in the same collection is never read for this person
    const w=mkL({serverLoans:[CALCM(),CALCM({_id:'L9',employeeId:'e2'})],pageLoans:[]});
    const rw=await w.F.pindSaveSlip('e1','2026-11-01',{});
    s.eq('only this person\'s loans count (4000, not 8000)',rw.slip.loanDeduction,4000);
  }catch(e){s.ok('loans-from-the-server section ran: '+e.message,false);console.log(e.stack);}

  // ═════════════════════ 7. THE SCREEN ═════════════════════
  s.section('the screen: the order, the carried lines, the loan\'s source, retired purchases, the earlier-unpaid warning');
  try{
    const POLS={workingDaysPerMonth:26,attendanceCountsFrom:'',deductionCapOn:false};     // an ignored attendance window: nothing is read
    const strip=x=>{const c=clone(x);delete c._id;return c;};
    function mkS(o){
      o=o||{};
      const emps=clone(o.employees||[EMP({advanceBalance:5000,loanBalance:10000,loanMonthlyDeduction:3000,basicSalary:6000})]);
      const seed={};
      emps.forEach(e=>{seed['employees/'+e._id]=strip(e);});
      (o.dbSlips||[]).concat(o.slips||[]).forEach(x=>{seed['payslips/'+(x._id||x.id)]=strip(x);});
      const loans=clone(o.loans||[LEGACY({monthlyDeduction:3000,remainingBalance:10000})]);
      loans.forEach(l=>{seed['loans/'+l._id]=strip(l);});
      const db=makeDb(seed,{allow:hrmAllow(()=>OWNER.u)});
      const rt=makeRtdb({},{});
      const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{Date:fixedDate(NOW),console:{log(){},warn(){},error(){},info(){}},
        hrmPolicies:Object.assign({},POLS,o.policy||{}),allEmployees:emps,allPayrollRuns:[],allPayslips:clone(o.slips||[]).map(x=>Object.assign({_id:x._id||x.id},x)),allLoans:loans,
        allAdvances:[],allIncrementLogs:[],USER_DEFS:USERS,monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,
        _payrollMonth:'2026-12',hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',_icon:()=>'',auth:{currentUser:null},
        confirm:()=>{throw new Error('no native dialog');},prompt:()=>{throw new Error('no native dialog');}});
      const app=loadApp({files:['js/hrm.js'],session:OWNER,currentPage:'dashboard',globals});
      vm.runInContext(fs.readFileSync(CORE,'utf8'),app.ctx,{filename:'payroll-core.js'});
      if(o.policyFile!==false)vm.runInContext(fs.readFileSync(POLSRC,'utf8'),app.ctx,{filename:'payroll-policy.js'});
      vm.runInContext(fs.readFileSync(IND,'utf8'),app.ctx,{filename:'payroll-individual.js'});
      vm.runInContext(fs.readFileSync(SCR,'utf8'),app.ctx,{filename:'payslip-screen.js'});
      const dom=domkit.install(app.ctx);
      const Fx=app.ctx;
      const x={app,Fx,db,dom,
        byId:id=>dom.find(id),
        text:id=>{const n=dom.find(id);return n?n.textContent:null;},
        all:()=>{const m=dom.find('hrm-modal-back');return m?m.textContent:'';},
        open:async opts=>{const r=await Fx.pslipOpen(opts);await settle();return r;},
        btn:act=>{const m=dom.find('hrm-modal-back');return m?dom.all(m,n=>n.getAttribute&&n.getAttribute('data-act')===act)[0]||null:null;},
        click:async act=>{const b=x.btn(act);if(!b)throw new Error('no button '+act);dom.click(b);await settle();},
        money:n=>Fx._hrmFmtPKR(n),
        blocks:()=>{const d=dom.find('ps-deductions');return d?dom.all(d,n=>/^ps-(advance|loan|purchases|other)$/.test(n.id||'')).map(n=>n.id):[];}
      };
      return x;
    }
    // Employee A: pay 6000, advance 5000, loan 10000 at 3000 a month: advance 5000, loan 1000 (short 2000), purchases 0
    const x=mkS({});
    await x.open({employeeId:'e1',periodStart:'2026-11-01'});
    s.eq('the blocks are in the order they are taken: other, advance, loan, purchases',x.blocks().join(),'ps-other,ps-advance,ps-loan,ps-purchases');
    s.eq('the order is said in words',x.text('ps-order'),'Taken in this order when the pay is short: Other, then Advance, then Loan, then Purchases.');
    s.ok('the shortfall is said: loan 2,000 carried to the next payslip',/Carried to the next payslip: loan /.test(x.text('ps-carry-note')||'')&&(x.text('ps-carry-note')||'').indexOf(x.money(2000))>0);
    s.ok('the loan block says how much could not be taken and that it carries on',(x.text('ps-loan-short')||'').indexOf(x.money(2000))===0&&/carried to the next payslip/.test(x.text('ps-loan-short')||''));
    s.ok('the loan is tagged legacy, not calculated',x.byId('ps-legacy-loan')!==null&&x.byId('ps-calc-loan')===null);
    s.eq('the purchases block says the flat deduction is retired',x.text('ps-purchases-retired'),'Flat purchasing deduction retired. It is no longer taken from the payslip.');
    s.ok('the net is 0 (the whole pay goes to advance 5000 + loan 1000)',x.text('ps-net')===x.money(0));
    // a custom order is followed: loan, advance, purchases
    const y=mkS({policy:{deductionOrder:['loan','advance','purchases']}});
    await y.open({employeeId:'e1',periodStart:'2026-11-01'});
    s.eq('a custom policy order: other, loan, advance, purchases',y.blocks().join(),'ps-other,ps-loan,ps-advance,ps-purchases');
    s.ok('and said so: Other, then Loan, then Advance, then Purchases',/Other, then Loan, then Advance, then Purchases/.test(y.text('ps-order')||''));
    // a calculated loan
    const c=mkS({employees:[EMP({basicSalary:26000,loanBalance:20000,loanMonthlyDeduction:999})],loans:[CALC()]});
    await c.open({employeeId:'e1',periodStart:'2026-11-01'});
    s.ok('a calculated loan: tagged "calculated loan" and its source is said',c.byId('ps-calc-loan')!==null&&c.byId('ps-legacy-loan')===null&&/calculated when the loan was approved/.test(c.text('ps-loan-source')||''));
    s.ok('its installment is the calcInstallment (4000) not the profile figure',(c.text('ps-loan')||'').indexOf(c.money(4000))>=0&&(c.text('ps-loan')||'').indexOf(c.money(999))<0);
    s.eq('nothing is short: no carry note, no short line',[c.byId('ps-carry-note'),c.byId('ps-loan-short')].map(n=>n===null).join(),'true,true');
    // a legacy loan with no installment: the typed box stays, with the policy's suggestion beside it
    // Employee A: 30000 a month = P1 (cap 20% = 6000, max 6 months): remaining 12000 -> ceil(12000/6) = 2000 a month, 6 months
    const v=mkS({employees:[EMP({basicSalary:30000,loanBalance:12000,loanMonthlyDeduction:0})],loans:[LEGACY({monthlyDeduction:0,remainingBalance:12000,totalAmount:12000})]});
    await v.open({employeeId:'e1',periodStart:'2026-11-01'});
    s.ok('the typed box for the variable installment is still there',v.byId('pslip-loan-typed')!==null);
    s.eq('"Policy suggests" 2,000 a month over 6 months, next to it',v.text('ps-loan-suggest'),'Policy suggests '+v.money(2000)+' a month (6 months).');
    // a paused loan says so
    const pz=mkS({employees:[EMP({basicSalary:26000,loanBalance:8000,loanMonthlyDeduction:0})],loans:[LEGACY({status:'paused',monthlyDeduction:1000})]});
    await pz.open({employeeId:'e1',periodStart:'2026-11-01'});
    s.ok('a paused loan: a "paused" line and no "variable" flag',pz.byId('ps-loan-paused')!==null&&pz.byId('ps-variable-flag')===null&&pz.byId('pslip-loan-typed')===null);
    // an earlier payslip of the person is not paid yet
    const eu=mkS({slips:[{_id:'fortnightly_x',id:'fortnightly_x',employeeId:'e1',cycle:'monthly',periodStart:'2026-10-01',periodEnd:'2026-10-31',month:'2026-10',status:'draft',employeeName:'Employee A'}]});
    await eu.open({employeeId:'e1',periodStart:'2026-11-01'});
    s.ok('an earlier unpaid payslip is warned about, with its period, and told to pay it first',/An earlier payslip is not paid yet \(October 2026\)\. Pay it first: a payslip that carries loan or advance money cannot be paid before it/.test(eu.text('ps-earlier-unpaid')||''));
    const nu=mkS({});
    await nu.open({employeeId:'e1',periodStart:'2026-11-01'});
    s.ok('no earlier unpaid payslip: no warning',nu.byId('ps-earlier-unpaid')===null);
    // a payslip from before Phase C is shown exactly as it was: stored approved, old order, no Phase C lines
    const old={_id:'monthly_2026-11-01_e1',id:'monthly_2026-11-01_e1',payrollRunId:'monthly_2026-11-01',month:'2026-11',cycle:'monthly',periodStart:'2026-11-01',periodEnd:'2026-11-30',periodLabel:'November 2026',
      employeeId:'e1',employeeName:'Employee A',designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,monthlyBasic:26000,workingDays:26,presentDays:26,lateDays:0,
      lateAbsentEquivalent:0,effectiveAbsentDays:0,actualAbsentDays:0,dailyRate:1000,absentDeduction:0,grossSalary:26000,advanceDeduction:0,loanDeduction:1000,loanVariable:false,
      purchasingDeduction:2000,otherDeductions:0,totalDeductions:3000,netPayable:23000,status:'approved',rev:2,approvedBy:'afnan',approvedByName:'Owner One',approvedAt:5,payDay:'2026-12-05',
      deductionDetail:{advance:{balanceBefore:0,deducted:0,balanceAfter:0,carried:0},loan:{installment:1000,balanceBefore:8000,balanceAfter:7000,monthsLeft:7,legacy:true,variable:false},purchases:{flat:2000,items:[]},other:{amount:0,note:''}},
      attendance:{treatment:'ignored',tracked:false,manualDays:0,manualDeduction:0,failedDays:[]}};
    const ob=mkS({employees:[EMP({basicSalary:26000,loanBalance:8000,loanMonthlyDeduction:1000,purchasingDeduction:2000})],slips:[old],loans:[LEGACY({monthlyDeduction:1000})]});
    await ob.open({slipId:old._id});
    s.eq('a Phase B payslip: the blocks are in the old order (advance, loan, purchases, other)',ob.blocks().join(),'ps-advance,ps-loan,ps-purchases,ps-other');
    s.ok('no order line, no carry note, no retired line',ob.byId('ps-order')===null&&ob.byId('ps-carry-note')===null&&ob.byId('ps-purchases-retired')===null);
    s.ok('its stored figures are shown as stored: net 23,000 with the flat purchasing 2,000',ob.text('ps-net')===ob.money(23000)&&/Flat purchasing deduction \(from the profile, prorated\)/.test(ob.text('ps-purchases')||'')&&ob.byId('ps-purchases-retired')===null);
    // Recalculate re-reads the person's payslips from the server: the carry shows up
    const rc=mkS({dbSlips:[{id:'monthly_2026-10-01_e1',payrollRunId:'monthly_2026-10-01',month:'2026-10',cycle:'monthly',periodStart:'2026-10-01',periodEnd:'2026-10-31',employeeId:'e1',
      employeeName:'Employee A',status:'paid',paidOn:'2026-11-05',paidBy:'Owner One',deductionDetail:{loan:{short:700},purchases:{short:0}}}],
      employees:[EMP({basicSalary:26000,loanBalance:8000,loanMonthlyDeduction:1000})],loans:[LEGACY({monthlyDeduction:1000})]});
    await rc.open({employeeId:'e1',periodStart:'2026-11-01'});
    s.ok('the page did not know the October payslip: nothing carried in yet',rc.byId('ps-loan-carried-in')===null);
    await rc.click('recalc');
    s.ok('after Recalculate (a server read) 700 is carried in from October 2026 and 1700 is taken',/Carried in from the last payslip \(from October 2026\)/.test(rc.text('ps-loan-carried-in')||'')&&(rc.text('ps-loan')||'').indexOf(rc.money(1700))>=0);
  }catch(e){s.ok('screen section ran: '+e.message,false);console.log(e.stack);}

  // ═════════════════════ 8. THE FILES ═════════════════════
  s.section('the files: no new top-level name outside the prefixes, no native dialog, no money logic in the screen');
  try{
    const scr=fs.readFileSync(SCR,'utf8'),ind=fs.readFileSync(IND,'utf8'),core=fs.readFileSync(CORE,'utf8');
    s.ok('payslip-screen.js: no confirm( / prompt( / alert(',!/\b(confirm|prompt|alert)\(/.test(scr.replace(/\/\*[\s\S]*?\*\//g,'')));
    s.ok('payslip-screen.js does not compute a deduction (no ppolAllocate / ppolLoanPlan call)',!/ppolAllocate|ppolLoanPlan\(/.test(scr));
    s.ok('payroll-core.js stays pure (no document / window / Date.now / Firestore)',!/\bdocument\.|\bwindow\.|Date\.now\(|\bgetDocs\(|\bsetDoc\(/.test(core.replace(/\/\*[\s\S]*?\*\//g,'')));
    s.ok('payroll-core.js reaches js/payroll-policy.js only through typeof-guarded names',/typeof ppolAllocate!=='function'/.test(core)&&!/\bppolPolicy\(|\bppolCarryIn\(/.test(core.replace(/\/\*[\s\S]*?\*\//g,'')));
    s.ok('payroll-individual.js: no deleteDoc / tx.delete call',!/deleteDoc\(|tx\.delete\(/.test(ind.replace(/\/\*[\s\S]*?\*\//g,'')));
    const tops=(src)=>(src.match(/^(?:function|const|let|var) +([A-Za-z_$][\w$]*)/gm)||[]).map(x=>x.replace(/^(?:function|const|let|var) +/,''));
    s.eq('payroll-core.js: every top-level name is pcore / _pcore / PCORE',tops(core).filter(n=>!/^_?(pcore|PCORE)/i.test(n)).join(),'');
    s.eq('payslip-screen.js: every top-level name is pslip / _pslip / PSLIP',tops(scr).filter(n=>!/^_?pslip/i.test(n)).join(),'');
  }catch(e){s.ok('file section ran: '+e.message,false);}

  return s;
};
