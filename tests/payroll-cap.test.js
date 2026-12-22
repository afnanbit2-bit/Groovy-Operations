/* Groovy Operations — the payslip deduction cap (js/payroll-core.js pcoreComputeSlip with ctx.capDeductions, js/payroll-policy.js ppolCapLimit).
   Advance + loan + purchases together never take more than deductionCapPct (default 50) percent of the slip's grossSalary; "other" and the absence
   deductions are outside it; what the cap cuts is cut in the policy's order and lands in `short` (nothing is lost); an owner override
   (input.capOverride {on:true,reason}) skips it and is recorded. The cap is opt-in per call (ctx.capDeductions), so the frozen golden fixtures stay
   byte for byte; the two writers (js/payroll-individual.js, js/payslip-screen.js) always opt in (checked below). The portal has the same cases in
   hrm-portal/tests/payroll.cap.test.ts, run against the TypeScript port. Clocks are pinned (TODAY). */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const {loadApp,suite}=require('./harness');

const ROOT=path.join(__dirname,'..');
const TODAY='2026-12-17';
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const POL={payrollStartDate:'2026-11-01',attendanceCountsFrom:'',workingDaysPerMonth:26};
const EMP=x=>Object.assign({_id:'e1',id:'e1',name:'Employee A',designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,status:'active',k40UserId:'',
  payCycle:'monthly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,joinDate:'2025-01-01'},x||{});

module.exports=async function(){
  const s=suite('payroll-cap');
  const app=loadApp({files:['js/hrm.js'],session:OWNER,currentPage:'dashboard',
    globals:{hrmPolicies:{},allEmployees:[],allPayslips:[],allPayrollRuns:[],allLoans:[],allAdvances:[],_icon:()=>''}});
  ['js/payroll-core.js','js/payroll-policy.js'].forEach(f=>vm.runInContext(fs.readFileSync(path.join(ROOT,f),'utf8'),app.ctx,{filename:f}));
  const F=app.ctx;
  const NOV=F._payPeriodOf('monthly','2026-11-01'),DEC=F._payPeriodOf('monthly','2026-12-01');
  const PD=F.ppolPolicy({});
  const slip=(e,o)=>{o=o||{};
    return F.pcoreComputeSlip(e,null,POL,o.period||NOV,o.input||{},Object.assign({today:TODAY,deductionPolicy:o.pd||PD,capDeductions:o.cap!==false},o.ctx||{}));};
  const t=d=>[d.advanceDeduction,d.loanDeduction,d.purchasingDeduction].join();
  // 26,000 gross: the cap is 13,000. Advance 9,000 + loan 6,000 + purchases 5,000 = 20,000 due.
  const BIG=()=>EMP({advanceBalance:9000,loanBalance:20000,loanMonthlyDeduction:6000});
  const PUR={purchasesDue:5000};

  s.section('policy: the two new keys');
  s.eq('defaults: on, 50',[PD.deductionCapOn,PD.deductionCapPct].join(),'true,50');
  s.eq('PPOL_DEFAULTS carries them',(d=>[d.deductionCapOn,d.deductionCapPct].join())(vm.runInContext('PPOL_DEFAULTS',F)),'true,50');
  const bad=F.ppolPolicy({deductionCapOn:'yes',deductionCapPct:0});
  s.eq('a bad stored value falls back to the default and is named',[bad.deductionCapOn,bad.deductionCapPct,bad.invalidKeys.join('+')].join('|'),'true|50|deductionCapOn+deductionCapPct');
  s.eq('stored off / 30 are kept',(p=>[p.deductionCapOn,p.deductionCapPct].join())(F.ppolPolicy({deductionCapOn:false,deductionCapPct:30})),'false,30');
  s.eq('ppolValidate: 40 ok, 0 / 101 / 12.5 refused, a boolean for the switch',[F.ppolValidate('deductionCapPct',40).ok,F.ppolValidate('deductionCapPct',0).ok,F.ppolValidate('deductionCapPct',101).ok,F.ppolValidate('deductionCapPct',12.5).ok,F.ppolValidate('deductionCapOn',false).ok,F.ppolValidate('deductionCapOn','no').ok].join(),'true,false,false,false,true,false');
  s.eq('ppolCapLimit: floor(gross x pct / 100) (1001 -> 500), a policy with no cap keys = on at 50',[F.ppolCapLimit(1001,PD).limit,F.ppolCapLimit(26000,{normalised:true,bands:[]}).limit,F.ppolCapLimit(0,PD).limit].join(),'500,13000,0');

  s.section('under the cap: the slip is exactly what it was');
  {
    const e=EMP({advanceBalance:3000,loanBalance:10000,loanMonthlyDeduction:2000});
    const on=slip(e,{ctx:{purchasesDue:1000}}),off=slip(e,{cap:false,ctx:{purchasesDue:1000}});
    s.eq('3,000 + 2,000 + 1,000 = 6,000 of a 13,000 cap',t(on),'3000,2000,1000');
    const strip=d=>{const c=JSON.parse(JSON.stringify(d));delete c.deductionDetail.cap;return JSON.stringify(c);};
    s.eq('the whole document equals the one made without the cap (bar deductionDetail.cap)',strip(on),strip(off));
    s.eq('cap recorded: limit 13000, not applied, nothing cut, no flag',JSON.stringify([on.deductionDetail.cap,on.deductionDetail.flags]),JSON.stringify([{limit:13000,pct:50,applied:false,cutAmount:0},[]]));
    s.eq('no capOverride key',on.deductionDetail.capOverride===undefined,true);
    s.eq('without ctx.capDeductions there is no cap key at all',off.deductionDetail.cap===undefined,true);
  }

  s.section('over the cap with all three: cut from the end of the order, the cut is carried');
  {
    const d=slip(BIG(),{ctx:PUR});
    s.eq('advance 9,000, loan 4,000 (short 2,000), purchases 0 (short 5,000): 13,000 = half of 26,000',t(d),'9000,4000,0');
    s.eq('total deductions 13,000, net 13,000',[d.totalDeductions,d.netPayable].join(),'13000,13000');
    const dd=d.deductionDetail;
    s.eq('shorts: advance 0, loan 2,000, purchases 5,000',[dd.advance.short,dd.loan.short,dd.purchases.short].join(),'0,2000,5000');
    s.eq('cap block: limit 13,000, applied, cut 7,000',JSON.stringify(dd.cap),JSON.stringify({limit:13000,pct:50,applied:true,cutAmount:7000}));
    s.eq('flags name the short lines and the cap',dd.flags.join(),'loan-short,purchases-short,cap-applied');
    s.eq('the loan balance drops only by what was taken (20,000 - 4,000)',dd.loan.balanceAfter,16000);
    s.eq('no problems',d.problems.length,0);
  }

  s.section('the cut order follows deductionOrder');
  {
    const lf=F.ppolPolicy({deductionOrder:['loan','purchases','advance']});
    const d=slip(BIG(),{pd:lf,ctx:PUR});
    s.eq('loan 6,000, purchases 5,000, advance 2,000 (short 7,000)',[t(d),d.deductionDetail.advance.short].join('|'),'2000,6000,5000|7000');
    s.eq('the advance balance stays as the balance (9,000 - 2,000 = 7,000 carried)',[d.deductionDetail.advance.balanceAfter,d.deductionDetail.advance.carried].join(),'7000,7000');
    const pf=F.ppolPolicy({deductionOrder:['purchases','advance','loan']});
    const p=slip(BIG(),{pd:pf,ctx:PUR});
    s.eq('purchases 5,000, advance 8,000 of 9,000, loan 0',t(p),'8000,0,5000');
  }

  s.section('carry-over: the next payslip picks up the short; balances drop only by what was deducted');
  {
    const d1=slip(BIG(),{ctx:PUR});
    const paid=Object.assign({},JSON.parse(JSON.stringify(d1)),{status:'paid',_id:d1.id});
    const carry=F.ppolCarryIn([paid],{periodStart:'2026-12-01',employeeId:'e1'});
    s.eq('ppolCarryIn reads loan 2,000 and purchases 5,000',[carry.loan,carry.purchases].join(),'2000,5000');
    // December: no advance left to take (it was paid in full), loan balance 16,000, installment 6,000 + 2,000 carried = 8,000; purchases 5,000 carried
    const e2=EMP({advanceBalance:0,loanBalance:16000,loanMonthlyDeduction:6000});
    const d2=slip(e2,{period:DEC,ctx:{carryIn:carry}});
    s.eq('8,000 + 5,000 = 13,000 fits the cap exactly: loan 8,000, purchases 5,000, nothing cut',[t(d2),d2.deductionDetail.cap.applied].join('|'),'0,8000,5000|false');
    const d3=slip(Object.assign({},e2,{loanBalance:16000}),{period:DEC,ctx:{carryIn:{loan:2000,purchases:9000,fromSlipId:'x'}}});
    s.eq('with 9,000 carried in purchases: loan 8,000, purchases 5,000 of 9,000 (cut 4,000), carried again',[t(d3),d3.deductionDetail.purchases.short,d3.deductionDetail.cap.cutAmount].join('|'),'0,8000,5000|4000|4000');
  }

  s.section('cap off, another percent, other and absences outside the cap');
  {
    const off=slip(BIG(),{pd:F.ppolPolicy({deductionCapOn:false}),ctx:PUR});
    s.eq('cap off: 9,000 + 6,000 + 5,000 all taken (20,000 of 26,000)',t(off),'9000,6000,5000');
    s.eq('cap off: no cap block',off.deductionDetail.cap===undefined,true);
    const p30=slip(BIG(),{pd:F.ppolPolicy({deductionCapPct:30}),ctx:PUR});
    s.eq('30%: limit 7,800, advance takes 7,800',[t(p30),p30.deductionDetail.cap.limit].join('|'),'7800,0,0|7800');
    const oth=slip(EMP({advanceBalance:20000}),{input:{other:5000,otherNote:'fine'}});
    s.eq('"other" 5,000 is taken first and is not in the cap: advance 13,000, total 18,000, net 8,000',[oth.advanceDeduction,oth.otherDeductions,oth.totalDeductions,oth.netPayable].join(),'13000,5000,18000,8000');
    const abs=F.pcoreComputeSlip(EMP({advanceBalance:20000}),{present:13,late:0,absent:13},Object.assign({},POL,{attendanceCountsFrom:'2026-11-01'}),NOV,{},{today:'2026-12-01',deductionPolicy:PD,capDeductions:true});
    s.ok('absences really lowered the gross ('+abs.grossSalary+')',abs.grossSalary<26000&&abs.absentDeduction>0);
    s.eq('the cap is half of THIS slip\'s gross (pay after absences), not of the salary',[abs.grossSalary,abs.advanceDeduction,abs.deductionDetail.cap.limit].join(),[abs.grossSalary,Math.floor(abs.grossSalary/2),Math.floor(abs.grossSalary/2)].join());
  }

  s.section('owner override');
  {
    const ov=slip(BIG(),{ctx:PUR,input:{capOverride:{on:true,reason:'  Medical emergency, owner approved  '}}});
    s.eq('with a reason: nothing cut, 9,000 + 6,000 + 5,000 taken',t(ov),'9000,6000,5000');
    s.eq('recorded: capOverride.reason (trimmed), cap not applied',JSON.stringify([ov.deductionDetail.capOverride,ov.deductionDetail.cap.applied,ov.deductionDetail.cap.cutAmount]),JSON.stringify([{reason:'Medical emergency, owner approved'},false,0]));
    s.eq('no cap-applied flag',ov.deductionDetail.flags.indexOf('cap-applied'),-1);
    ['',' ',undefined].forEach(r=>{
      const d=slip(BIG(),{ctx:PUR,input:{capOverride:{on:true,reason:r}}});
      s.eq('an empty reason ('+JSON.stringify(r)+') does not override',[t(d),d.deductionDetail.capOverride===undefined].join('|'),'9000,4000,0|true');
    });
    const noOn=slip(BIG(),{ctx:PUR,input:{capOverride:{reason:'x'}}});
    s.eq('on must be true',t(noOn),'9000,4000,0');
    const off=slip(BIG(),{pd:F.ppolPolicy({deductionCapOn:false}),ctx:PUR,input:{capOverride:{on:true,reason:'x'}}});
    s.eq('cap off: an override is not recorded (there was nothing to skip)',off.deductionDetail.capOverride===undefined,true);
  }

  s.section('piece worker, 0 gross, rounding');
  {
    const L=(amt)=>({articleCode:'GST001',rateId:'r',ratePaisa:200,unit:'piece',effectiveFrom:'2026-11-01',rateScope:'generic',qty:amt/2,amount:amt,passes:[]});
    const wk=F._payPeriodOf('weekly','2026-11-02');
    const pe=EMP({payType:'piece',payCycle:'weekly',basicSalary:0,advanceBalance:1000,cutMasterAlias:'Master B'});
    const d=F.pcoreComputeSlip(pe,null,POL,wk,{},{today:TODAY,deductionPolicy:PD,capDeductions:true,piece:{lines:[L(400)],passIds:[],unrated:[],attention:[],aliasKey:'master b',aliasMap:null,adjustment:null}});
    s.eq('piece gross 400: cap 200, the advance takes 200 and carries 800',[d.grossSalary,d.advanceDeduction,d.deductionDetail.cap.limit,d.deductionDetail.advance.carried,d.netPayable].join(),'400,200,200,800,200');
    const z=slip(EMP({basicSalary:0,advanceBalance:500}));
    s.eq('0 gross: limit 0, nothing taken, the advance is carried whole',[z.grossSalary,z.advanceDeduction,z.deductionDetail.cap.limit,z.deductionDetail.cap.applied,z.deductionDetail.advance.carried].join(),'0,0,0,false,500');
    const r=slip(EMP({basicSalary:1001,advanceBalance:800}));
    s.eq('gross 1,001: limit floor(500.5) = 500, never rounded up',[r.grossSalary,r.advanceDeduction,r.deductionDetail.cap.limit,r.deductionDetail.cap.cutAmount].join(),'1001,500,500,300');
    const ex=slip(EMP({basicSalary:1000,advanceBalance:500}));
    s.eq('exactly at the cap (500 of 1,000): not applied',[ex.advanceDeduction,ex.deductionDetail.cap.applied].join(),'500,false');
  }

  s.section('the writers opt in');
  ['js/payroll-individual.js','js/payslip-screen.js'].forEach(f=>{
    const src=fs.readFileSync(path.join(ROOT,f),'utf8');
    s.ok(f+' hands the engine capDeductions:true with the deduction policy',/return\{deductionPolicy:ppolPolicy\(src\),capDeductions:true,/.test(src));
  });
  return s;
};
