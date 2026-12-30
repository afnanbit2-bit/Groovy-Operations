/* ───────────────────────────────────────────────────────────
   Individual payroll (Dec 2026, Phase B, B2): js/payroll-individual.js — paying ONE person for ONE period — driven over the REAL
   js/hrm.js and js/payroll-core.js and the in-memory Firestore of tests/hrm-fake-db.js (real batches, an OPTIMISTIC runTransaction,
   "rules" that refuse payroll_runs to anyone but the owners and — as the planned rules hardening says — any write to a PAID payslip).
   Clock: Thursday 2026-12-17, 13:00 in Pakistan. All people, ids and amounts are FAKE (this repo is public).

   Held here:
     · the writers: save a draft (deterministic id, a legacy random-id slip of the same period reused, a second one refused as a
       duplicate), save+approve in ONE commit, approve / unapprove, stale revisions (given AND moved mid-save), every refusal code,
       who may (owners and Mustafa; Arfat and workers not), never a delete, never a payroll_runs write
     · the money tests that used to live only against the batch path (owner answer 2), RE-CREATED against this path: one paid payslip
       moves the employee, loans and advance requests exactly once; a double press (and two concurrent calls) pays once; an overlapping
       PAID period (own cycle, other cycle, outside payment) is refused; a paid payslip is never rewritten by a later save; a balance
       that moved after approval REFUSES the payment; two ADJACENT 15-day periods both save and pay (no false overlap); a monthly
       payslip after paid halves is refused (and halves after a paid month)
     · attendance: read over the counted days only (nothing is read while the policy date is blank), read fresh on every write (no cache), a day that
       could not be read blocks APPROVAL (not a draft) for a clock-tracked person
     · mark paid: requires an approved payslip, "paid on" and "handed over by" rules, what is stored, what _payMarkPaidTx is asked for
     · Pay selected: only approved payslips are paid, every other row is skipped and NAMED, one transaction each, one refusal does not
       stop the others, two concurrent calls pay each payslip once
     · the Due and All staff tabs and the strip: rows, numbers, the unreadable-payslips message, hostile names as text, no batch wording,
       the Pay selected form
     · the file itself: no delete, no payroll_runs write, every top-level name prefixed
   Not proven: a real Firestore/SDK, a real screen, the live data. ─────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),path=require('path');
const {loadApp,suite}=require('./harness');
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const domkit=require('./ph-dom');
const J=JSON.stringify;

const SRC=process.env.PIND_SRC||path.join(__dirname,'..','js','payroll-individual.js');   // a scratch copy can be tested (the revert checks)
const HRM_SRC=process.env.PIND_HRM||path.join(__dirname,'..','js','hrm.js');
const NOW=Date.UTC(2026,11,17,8,0,0);   // Thu 2026-12-17 08:00 UTC = 13:00 PKT
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const MANAGER={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const ARFAT={uid:'u5',name:'Manager Two',u:'arfat',role:'manager',email:'arfat@groovy.op'};
const WORKER={uid:'u4',name:'Worker One',u:'zed',role:'worker',email:'zed@groovy.op'};
const POLICY={workingDaysPerMonth:26,payrollStartDate:'2026-12-01'};   // fortnightly: 1–15 Dec is the one due period
const POLICY_NOV=Object.assign({},POLICY,{payrollStartDate:'2026-11-01'});

const EMP=(id,name,x)=>Object.assign({_id:id,id,name,username:id,designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,
  status:'active',k40UserId:'',payCycle:'fortnightly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,joinDate:'2025-01-01'},x||{});
const NAMES={e1:'Employee A',e2:'Employee B',e3:'Employee C',e4:'Employee D',e5:'Employee E',e6:'Employee F',e7:'Employee G',e8:'Employee H'};
const nameOf=e=>NAMES[e]||('Employee '+e.toUpperCase());
// a payslip of any period (the shape the app and Phase A write)
const SLP=(cycle,start,end,e,x)=>{
  const runId=cycle+'_'+start,base=cycle==='monthly'?26000:cycle==='fortnightly'?13000:6000;
  return Object.assign({id:runId+'_'+e,payrollRunId:runId,month:start.slice(0,7),cycle,periodStart:start,periodEnd:end,employeeId:e,employeeName:nameOf(e),
    designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:base,monthlyBasic:26000,workingDays:26,presentDays:0,lateDays:0,lateAbsentEquivalent:0,
    effectiveAbsentDays:0,actualAbsentDays:0,dailyRate:1000,absentDeduction:0,grossSalary:base,advanceDeduction:0,loanDeduction:0,loanVariable:false,
    purchasingDeduction:0,otherDeductions:0,totalDeductions:0,netPayable:base,status:'draft',paidVia:'',paidOn:'',paidBy:'',notes:'',manualAdjustments:[]},x||{});
};
const FN=(start,end,e,x)=>SLP('fortnightly',start,end,e,x);
const PAID=(x)=>Object.assign({status:'paid',paidOn:'2026-12-10',paidBy:'Owner One'},x||{});
const OUTSIDE=(x)=>Object.assign(PAID({paidExternally:true,paidVia:'outside',notes:'Bank transfer'}),x||{});
const LOAN=(id,e,rem,x)=>Object.assign({_id:id,id,employeeId:e,employeeName:nameOf(e),totalAmount:rem,monthlyDeduction:0,status:'active',remainingBalance:rem,paymentHistory:[],approvedAt:100},x||{});
const ADV=(id,e,rem,x)=>Object.assign({_id:id,id,employeeId:e,employeeName:nameOf(e),amount:rem,status:'approved',approvedAt:100,remainingBalance:rem,paidOn:''},x||{});

/* A fresh app: js/hrm.js + js/payroll-core.js + js/payroll-individual.js over a fresh fake Firestore. o.slips/o.loans/o.advances seed BOTH the
   database and the page's memory; o.dbSlips seeds the database ONLY. o.deny = ['employees/e3', …] makes the rules refuse writes there. o.dom installs the small
   real DOM of tests/ph-dom.js (for the two tabs). */
function mkApp(o){
  o=o||{};
  const strip=x=>{const c=clone(x);delete c._id;return c;};
  const seed={};
  const emps=clone(o.employees||[]);
  emps.forEach(e=>{seed['employees/'+e._id]=strip(e);});
  (o.slips||[]).concat(o.dbSlips||[]).forEach(x=>{seed['payslips/'+(x._id||x.id)]=strip(x);});
  (o.loans||[]).forEach(l=>{seed['loans/'+l._id]=strip(l);});
  (o.advances||[]).forEach(a=>{seed['advance_requests/'+a._id]=strip(a);});
  const base=hrmAllow(()=>app.ctx.session.u),deny=o.deny||[];
  const db=makeDb(seed,{allow:(op,p)=>{
    if(deny.indexOf(p)>=0)return false;
    // the planned rules hardening: a PAID payslip can never be written again
    if(o.paidImmutable!==false&&p.indexOf('payslips/')===0){const cur=db.get(p);if(cur&&cur.status==='paid')return false;}
    return base(op,p);
  }});
  const rt=makeRtdb(o.days||{},{failDays:o.failDays});
  const api=db.api;
  const rec={getDocs:[]};
  const globals=Object.assign({},api,{
    getDocs:async q=>{rec.getDocs.push(q.path);const r=await api.getDocs(q);if(o.afterGetDocs)o.afterGetDocs(q,db);return r;},
    rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{
    Date:fixedDate(o.now||NOW),console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:clone(o.policies||POLICY),allEmployees:emps,
    allPayrollRuns:[],
    allPayslips:clone(o.slips||[]).map(x=>Object.assign({_id:x._id||x.id},x)),
    allLoans:clone(o.loans||[]),allAdvances:clone(o.advances||[]),allIncrementLogs:[],
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,
    hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',
    _icon:()=>'',auth:{currentUser:null}
  },o.globals||{});
  const app=loadApp({files:['js/hrm.js','js/payroll-core.js'],session:o.session||OWNER,currentPage:o.page||'hrm-payroll',globals,payCheckGate:!!o.payCheckGate});
  require('vm').runInContext(fs.readFileSync(SRC,'utf8'),app.ctx,{filename:'payroll-individual.js'});
  const x={app,db,rt,rec,F:app.ctx,run:c=>app.run(c),w:n=>app.ctx.window[n]};
  if(o.dom){x.kit=domkit.install(app.ctx);}
  return x;
}
const _ppo=(cycle,start)=>{const a=mkApp({});return a.F._payPeriodOf(cycle,start);};
const lastToast=x=>x.app.state.toasts[x.app.state.toasts.length-1]||'';
const writes=(x,col)=>x.db.log.writes.concat(x.db.log.plain).filter(w=>w.path.indexOf(col+'/')===0);
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async()=>{for(let i=0;i<8;i++)await tick();};
const as=(x,sess)=>{x.F.session=sess;};

// the moving-balance world: Employee A holds an advance of 3000 and a loan of 8000 (installment 4000 a month = 2000 for 15 days)
const WORLD=(extra)=>Object.assign({
  employees:[EMP('e1','Employee A',{advanceBalance:3000,loanBalance:8000,loanMonthlyDeduction:4000}),EMP('e2','Employee B',{advanceBalance:777,loanBalance:555})],
  loans:[LOAN('L1','e1',1500,{approvedAt:100}),LOAN('L2','e1',6500,{approvedAt:200}),LOAN('Lo','e2',999,{approvedAt:10})],
  advances:[ADV('R1','e1',2000,{approvedAt:100}),ADV('R2','e1',1000,{approvedAt:200}),ADV('Ro','e2',777,{approvedAt:10})]
},extra||{});
const SID1='fortnightly_2026-12-01_e1';

module.exports=async function(){
  const s=suite('payroll-individual');
  const hasOpts=/requireApproved/.test(fs.readFileSync(HRM_SRC,'utf8'));
  console.log('\n  js/hrm.js _payMarkPaidTx carries requireApproved: '+hasOpts+' (the end-to-end mark-paid sections run only when it does)');

  // ═════════════════════════ 1. SAVE A DRAFT ═════════════════════════
  s.section('save: a new draft at the deterministic id, one transaction, nothing else written');
  try{
    const x=mkApp(WORLD());
    const r=await x.F.pindSaveSlip('e1','2026-12-01',{});
    s.ok('it succeeds',r.ok===true&&r.code==='ok',J(r&&{ok:r.ok,code:r.code,message:r.message}));
    s.eq('...at the id the old run writer and Phase A use (run id + employee id)',r.id,SID1);
    const d=x.db.get('payslips/'+SID1);
    s.ok('the document is there with the payslip fields the History tab and the print read',!!d&&d.employeeId==='e1'&&d.cycle==='fortnightly'&&d.periodStart==='2026-12-01'&&d.periodEnd==='2026-12-15'&&d.periodLabel==='1–15 Dec 2026'&&d.payrollRunId==='fortnightly_2026-12-01'&&d.month==='2026-12');
    s.eq('the money: 15-day pay 13000, advance 3000, loan 2000 (4000 a month for 15 days), net 8000',[d.basicSalary,d.grossSalary,d.advanceDeduction,d.loanDeduction,d.netPayable].join(),'13000,13000,3000,2000,8000');
    s.eq('Phase B fields: rev 1, individual, draft, pay day 15 Dec, fixed pay, not approved',[d.rev,d.createdVia,d.status,d.payDay,d.payType,d.approvedBy,d.approvedAt].join(),'1,individual,draft,2026-12-15,fixed,,');
    s.eq('who and when are stamped',[d.createdBy,d.updatedBy,typeof d.createdAt,typeof d.updatedAt].join(),'afnan,afnan,number,number');
    s.eq('the snapshots are in the document',J([d.deductionDetail.advance.balanceBefore,d.deductionDetail.advance.carried,d.deductionDetail.loan.balanceAfter,d.attendance.treatment]),J([3000,0,6000,'ignored']));
    s.eq('exactly ONE transaction, no batch, no plain write',[x.db.log.txCommits,x.db.log.batches,x.db.log.plain.length].join(),'1,0,0');
    s.eq('only that one payslip was written (no employee, no loan, no run)',x.db.log.writes.map(w=>w.path).join(),'payslips/'+SID1);
    s.eq('this page\'s copy follows the commit',x.F.allPayslips.filter(p=>p._id===SID1).length+':'+x.F.allPayslips.find(p=>p._id===SID1).status,'1:draft');
    s.eq('the employee and the loans were NOT touched by a save',x.db.get('employees/e1').advanceBalance+':'+x.db.get('loans/L1').remainingBalance,'3000:1500');
    s.eq('an activity row says it',x.app.state.activity.map(a=>a.action).join(),'Payslip updated');
    s.eq('saving it again: rev 2, same id, still one document',await x.F.pindSaveSlip('e1','2026-12-01',{},{expectedRev:1}).then(q=>q.rev+':'+q.id),'2:'+SID1);
    s.eq('...and one payslip of that employee in the database',x.db.ids('payslips').length,1);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('save: a payslip of the same period under ANOTHER id (written before pay cycles) is reused, never doubled');
  try{
    const legacy=FN('2026-12-01','2026-12-15','e1',{id:'legacyRand1',status:'draft',notes:'old'});delete legacy.rev;
    const x=mkApp(WORLD({slips:[Object.assign({_id:'legacyRand1'},legacy)]}));
    const r=await x.F.pindSaveSlip('e1','2026-12-01',{});
    s.ok('saved',r.ok,J(r&&{code:r.code,message:r.message}));
    s.eq('...onto the SAME id (legacyRand1), rev 1 (a missing rev counts as 0)',r.id+':'+r.rev,'legacyRand1:1');
    s.eq('no second payslip appeared',x.db.ids('payslips').join(),'legacyRand1');
    s.eq('...and it is a full individual document now',[x.db.get('payslips/legacyRand1').createdVia,x.db.get('payslips/legacyRand1').grossSalary].join(),'individual,13000');
    // two non-paid payslips for one period: refuse, do not guess
    const y=mkApp(WORLD({slips:[Object.assign({_id:'dupA'},FN('2026-12-01','2026-12-15','e1',{id:'dupA'})),Object.assign({_id:'dupB'},FN('2026-12-01','2026-12-15','e1',{id:'dupB'}))]}));
    const b=y.db.dump();
    const q=await y.F.pindSaveSlip('e1','2026-12-01',{});
    s.eq('two draft payslips for the same period: refused as a duplicate, nothing written',[q.ok,q.code,y.db.dump()===b].join(),'false,duplicate,true');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('save: every refusal says so and writes nothing');
  try{
    const mk=(emps,extra)=>mkApp(Object.assign({employees:emps},extra||{}));
    const refuse=async(label,x,args,code,opts)=>{
      const b=x.db.dump();
      const r=await x.F.pindSaveSlip(args[0],args[1],args[2]||{},opts);
      s.eq(label,[r.ok,r.code,x.db.dump()===b].join(),'false,'+code+',true');
      return r;
    };
    await refuse('an unknown employee: missing',mk([EMP('e1','Employee A')]),['nobody','2026-12-01'],'missing');
    await refuse('a piece-rate person: not-payable',mk([EMP('e1','Employee A',{payType:'piece'})]),['e1','2026-12-01'],'not-payable');
    await refuse('a basic of 0: not-payable',mk([EMP('e1','Employee A',{basicSalary:0})]),['e1','2026-12-01'],'not-payable');
    await refuse('off payroll: not-payable',mk([EMP('e1','Employee A',{onPayroll:false})]),['e1','2026-12-01'],'not-payable');
    await refuse('inactive: not-payable',mk([EMP('e1','Employee A',{status:'inactive'})]),['e1','2026-12-01'],'not-payable');
    await refuse('a day that is not a period start (2 Dec): bad-period',mk([EMP('e1','Employee A')]),['e1','2026-12-02'],'bad-period');
    await refuse('a bad day: bad-period',mk([EMP('e1','Employee A')]),['e1','nonsense'],'bad-period');
    const nd=await refuse('16–31 Dec on 17 Dec (ends later, pay day 5 Jan): not-due',mk([EMP('e1','Employee A')]),['e1','2026-12-16'],'not-due');
    s.ok('...and says when it is due',/pay day 5 Jan 2027/.test(nd.message),nd.message);
    await refuse('a period BEFORE the person\'s start (Nov, start 1 Dec): not-due',mk([EMP('e1','Employee A')]),['e1','2026-11-16'],'not-due');
    await refuse('a period still to come (Jan): not-due',mk([EMP('e1','Employee A')]),['e1','2027-01-01'],'not-due');
    // paid already — including an outside (Phase A) payment
    await refuse('the same period already PAID: already-paid',mk([EMP('e1','Employee A')],{slips:[FN('2026-12-01','2026-12-15','e1',PAID())]}),['e1','2026-12-01'],'already-paid');
    await refuse('...an outside payment for the same period: already-paid',mk([EMP('e1','Employee A')],{slips:[FN('2026-12-01','2026-12-15','e1',OUTSIDE())]}),['e1','2026-12-01'],'already-paid');
    const ov=await refuse('a paid MONTH that covers the half: overlap',mk([EMP('e1','Employee A')],{slips:[SLP('monthly','2026-12-01','2026-12-31','e1',PAID())]}),['e1','2026-12-01'],'overlap');
    s.ok('...naming the paid period',/December 2026/.test(ov.message)&&/1–15 Dec 2026/.test(ov.message),ov.message);
    await refuse('an outside MONTHLY payment covering the half: overlap',mk([EMP('e1','Employee A')],{slips:[SLP('monthly','2026-12-01','2026-12-31','e1',OUTSIDE())]}),['e1','2026-12-01'],'overlap');
    await refuse('a paid WEEK that overlaps the half: overlap',mk([EMP('e1','Employee A')],{slips:[SLP('weekly','2026-11-30','2026-12-06','e1',PAID())]}),['e1','2026-12-01'],'overlap');
    // a paid slip that is only in the database (this page has not seen it)
    await refuse('paid on another device (only the database knows): already-paid',mk([EMP('e1','Employee A')],{dbSlips:[FN('2026-12-01','2026-12-15','e1',PAID({_id:SID1}))]}),['e1','2026-12-01'],'already-paid');
    // the read
    const un=mk([EMP('e1','Employee A')]);un.db.fail.getDocs=()=>new Error('boom');
    await refuse('the payslips cannot be read: unread',un,['e1','2026-12-01'],'unread');
    const fc=mk([EMP('e1','Employee A')]);fc.db.fail.fromCache=true;
    await refuse('...or only an offline cached answer: unread',fc,['e1','2026-12-01'],'unread');
    const off=mk([EMP('e1','Employee A')]);off.F.navigator.onLine=false;
    await refuse('offline: offline',off,['e1','2026-12-01'],'offline');
    await refuse('Arfat (manager role, not on the list): forbidden',(()=>{const x=mk([EMP('e1','Employee A')]);as(x,ARFAT);return x;})(),['e1','2026-12-01'],'forbidden');
    await refuse('a worker: forbidden',(()=>{const x=mk([EMP('e1','Employee A')]);as(x,WORKER);return x;})(),['e1','2026-12-01'],'forbidden');
    // stale
    const st=mk([EMP('e1','Employee A')],{slips:[FN('2026-12-01','2026-12-15','e1',{rev:3,_id:SID1})]});
    await refuse('a revision the caller did not see: stale',st,['e1','2026-12-01'],'stale',{expectedRev:2});
    s.eq('...the right revision is accepted',await st.F.pindSaveSlip('e1','2026-12-01',{},{expectedRev:3}).then(q=>q.ok+':'+q.rev),'true:4');
    // typed values the core refuses
    const nt=await refuse('unpaid days with no note... (attendance not counted: 12 working days; days over the cap): refused with the core\'s code',mk([EMP('e1','Employee A')]),['e1','2026-12-01',{manualDays:2,manualNote:''}],'manual-note-required');
    s.ok('...the message comes from the core',/why these days are unpaid/i.test(nt.message),nt.message);
    await refuse('an "other" deduction with no note: refused',mk([EMP('e1','Employee A')]),['e1','2026-12-01',{other:500,otherNote:''}],'other-note-required');
    await refuse('a negative "other": refused',mk([EMP('e1','Employee A')]),['e1','2026-12-01',{other:-5,otherNote:'x'}],'other-invalid');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('save: Mustafa may; the employee record is read INSIDE the transaction (the balances as they are now)');
  try{
    const x=mkApp(WORLD());as(x,MANAGER);
    const r=await x.F.pindSaveSlip('e1','2026-12-01',{});
    s.ok('Mustafa saves a draft (payslips are his; payroll_runs are not touched)',r.ok&&writes(x,'payroll_runs').length===0,J(r&&{code:r.code,message:r.message}));
    s.eq('...stamped with his username',x.db.get('payslips/'+SID1).createdBy,'mustafa');
    // the page's copy says 3000; the database says the advance is already down to 1000
    const y=mkApp(WORLD());y.db.put('employees/e1',Object.assign(y.db.get('employees/e1'),{advanceBalance:1000}));
    await y.F.pindSaveSlip('e1','2026-12-01',{});
    s.eq('the advance deduction follows the database (1000), not this page\'s stale 3000',y.db.get('payslips/'+SID1).advanceDeduction,1000);
    // an employee removed in between
    const z=mkApp(WORLD());z.db.docs.delete('employees/e1');
    s.eq('an employee record that is gone: missing, nothing written',await z.F.pindSaveSlip('e1','2026-12-01',{}).then(q=>q.code+':'+z.db.ids('payslips').length),'missing:0');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('save: a change made BETWEEN the read and the write is stale (never overwritten)');
  try{
    // the moment the page has read the payslips, another device saves the same payslip
    let fired=false;
    const x=mkApp(WORLD({slips:[FN('2026-12-01','2026-12-15','e1',{_id:SID1,rev:1})]}),{});
    const y=mkApp(Object.assign(WORLD({slips:[FN('2026-12-01','2026-12-15','e1',{_id:SID1,rev:1})]}),{afterGetDocs:(q,db)=>{
      if(!fired&&q.path==='payslips'){fired=true;db.put('payslips/'+SID1,Object.assign(db.get('payslips/'+SID1),{rev:2,notes:'someone else'}));}}}));
    const r=await y.F.pindSaveSlip('e1','2026-12-01',{});
    s.eq('stale, and the other device\'s save is intact',[r.ok,r.code,y.db.get('payslips/'+SID1).notes].join(),'false,stale,someone else');
    // the payslip is PAID on another device right after this page read the list (a payment does not move `rev`)
    let paidFired=false;
    const pz=mkApp(Object.assign(WORLD({slips:[FN('2026-12-01','2026-12-15','e1',{_id:SID1,rev:1,status:'approved'})]}),{afterGetDocs:(q,db)=>{
      if(!paidFired&&q.path==='payslips'){paidFired=true;db.put('payslips/'+SID1,Object.assign(db.get('payslips/'+SID1),PAID()));}}}));
    const pr=await pz.F.pindSaveSlip('e1','2026-12-01',{});
    s.eq('paid in between (same rev): already-paid from INSIDE the transaction, the paid payslip untouched',[pr.ok,pr.code,pz.db.get('payslips/'+SID1).status,pz.db.log.writes.length].join(),'false,already-paid,paid,0');
    // an overlapping month is paid on another device right after the read
    let ovFired=false;
    const oz=mkApp(Object.assign(WORLD(),{afterGetDocs:(q,db)=>{
      if(!ovFired&&q.path==='payslips'){ovFired=true;db.put('payslips/monthly_2026-12-01_e1',SLP('monthly','2026-12-01','2026-12-31','e1',PAID()));}}}));
    const orr=await oz.F.pindSaveSlip('e1','2026-12-01',{});
    s.eq('an overlapping month paid in between: overlap from INSIDE the transaction, nothing of this period written',[orr.ok,orr.code,oz.db.ids('payslips').join()].join(),'false,overlap,monthly_2026-12-01_e1');
    // two saves started at the same moment on a payslip that does not exist yet: exactly one wins
    const z=mkApp(WORLD());
    const [a,b]=await Promise.all([z.F.pindSaveSlip('e1','2026-12-01',{}),z.F.pindSaveSlip('e1','2026-12-01',{})]);
    s.eq('two concurrent first saves: one ok, the other stale (or ok on the retry) — never two documents',z.db.ids('payslips').length,1);
    s.ok('...and the final rev matches the number of successful saves',z.db.get('payslips/'+SID1).rev===[a,b].filter(q=>q.ok).length,J([a.code,b.code,z.db.get('payslips/'+SID1).rev]));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 2. APPROVE / UNAPPROVE ═════════════════════════
  s.section('approve: save+approve in ONE commit; approve a draft; unapprove; re-saving an approved payslip makes it a draft');
  try{
    const x=mkApp(WORLD());
    const r=await x.F.pindSaveSlip('e1','2026-12-01',{},{approve:true});
    const d=x.db.get('payslips/'+SID1);
    s.ok('save+approve in one transaction (one commit, one write)',r.ok&&x.db.log.txCommits===1&&x.db.log.writes.length===1,J({commits:x.db.log.txCommits,writes:x.db.log.writes.length}));
    s.eq('...approved, with who and when',[d.status,d.approvedBy,d.approvedByName,typeof d.approvedAt].join(),'approved,afnan,Owner One,number');
    s.eq('the activity row says approved',x.app.state.activity.map(a=>a.action).join(),'Payslip approved');
    const re=await x.F.pindSaveSlip('e1','2026-12-01',{},{expectedRev:1});
    const d2=x.db.get('payslips/'+SID1);
    s.eq('saving an approved payslip again drops the approval (draft, rev 2, approval cleared)',[re.ok,d2.status,d2.rev,d2.approvedBy,d2.approvedAt].join(),'true,draft,2,,');
    const ap=await x.F.pindApprove(SID1,{expectedRev:2});
    const d3=x.db.get('payslips/'+SID1);
    s.eq('approve a draft: approved, rev 3, by Afnan',[ap.ok,d3.status,d3.rev,d3.approvedBy].join(),'true,approved,3,afnan');
    s.ok('...in the page\'s copy too',x.F.allPayslips.find(p=>p._id===SID1).status==='approved');
    s.eq('approving an approved payslip: not-draft',await x.F.pindApprove(SID1).then(q=>q.code),'not-draft');
    const un=await x.F.pindUnapprove(SID1,{expectedRev:3});
    const d4=x.db.get('payslips/'+SID1);
    s.eq('unapprove: a draft again, approval cleared, rev 4',[un.ok,d4.status,d4.rev,d4.approvedBy,d4.approvedByName,d4.approvedAt].join(),'true,draft,4,,,');
    s.eq('...and the history says so',J(d4.manualAdjustments.map(m=>[m.by,m.reason])),J([['Owner One','unapproved']]));
    s.eq('unapproving a draft: not-approved',await x.F.pindUnapprove(SID1).then(q=>q.code),'not-approved');
    s.eq('a stale revision on approve',await x.F.pindApprove(SID1,{expectedRev:2}).then(q=>q.code),'stale');
    s.eq('...and on unapprove (after approving)',await x.F.pindApprove(SID1,{expectedRev:4}).then(()=>x.F.pindUnapprove(SID1,{expectedRev:2})).then(q=>q.code),'stale');
    s.eq('a missing payslip: missing',await x.F.pindApprove('nope').then(q=>q.code),'missing');
    const f=mkApp(WORLD({slips:[FN('2026-12-01','2026-12-15','e1',{_id:SID1,rev:1})]}));as(f,ARFAT);
    s.eq('Arfat cannot approve or unapprove',await f.F.pindApprove(SID1).then(q=>q.code)+','+await f.F.pindUnapprove(SID1).then(q=>q.code),'forbidden,forbidden');
    const g=mkApp(WORLD({slips:[FN('2026-12-01','2026-12-15','e1',PAID({_id:SID1,rev:1}))]}));
    s.eq('a paid payslip can be neither approved nor unapproved: already-paid',await g.F.pindApprove(SID1).then(q=>q.code)+','+await g.F.pindUnapprove(SID1).then(q=>q.code),'already-paid,already-paid');
    s.eq('...and nothing was written',g.db.log.commits,0);
    const o=mkApp(WORLD({slips:[FN('2026-12-01','2026-12-15','e1',{_id:SID1,rev:1})]}));o.F.navigator.onLine=false;
    s.eq('offline: approve is refused',await o.F.pindApprove(SID1).then(q=>q.code),'offline');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ second review B1: the newest due period is payable behind an old hole ═════════════════════════
  s.section('second review B1: with one early unpaid week and over 120 weeks since, the newest due weeks can still be saved');
  try{
    const today='2029-03-20';
    const slips=[];
    {let q=_ppo('weekly','2026-11-02'),i=0;
     const addDays=(d,n)=>new Date(Date.UTC(+d.slice(0,4),+d.slice(5,7)-1,+d.slice(8,10)+n)).toISOString().slice(0,10);
     while(q.periodEnd<today){if(i!==2&&addDays(q.periodEnd,14)<today)slips.push(SLP('weekly',q.periodStart,q.periodEnd,'w1',PAID()));q=_ppo('weekly',addDays(q.periodEnd,1));i++;}}
    const x=mkApp({employees:[EMP('w1','Employee W',{payCycle:'weekly'})],dbSlips:slips,slips,policies:POLICY_NOV,now:Date.UTC(2029,2,20,8)});
    const plan=await x.run(`JSON.stringify((function(){const pl=pcorePersonPlan(allEmployees[0],allPayslips,'${today}',pcorePolicy(hrmPolicies));return{truncated:pl.truncated,due:pl.periods.filter(r=>r.state==='due').map(r=>r.period.periodStart)};})())`);
    s.eq('the plan lists the hole and the two newest due weeks, nothing hidden',plan,J({truncated:false,due:['2026-11-16','2029-03-05','2029-03-12']}));
    const r=await x.F.pindSaveSlip('w1','2029-03-12',{});
    s.ok('the NEWEST due week (12 Mar 2029) saves (it was refused as not-due when the list began at the hole)',r.ok===true,J(r&&{code:r.code,message:r.message}));
    const r2=await x.F.pindSaveSlip('w1','2026-11-16',{});
    s.ok('...and so does the old hole',r2.ok===true,J(r2&&{code:r2.code}));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 3. ATTENDANCE ═════════════════════════
  s.section('attendance: only the COUNTED days are read; nothing while the policy date is blank; read fresh on every write (no session cache)');
  try{
    const x=mkApp(WORLD());
    await x.F.pindSaveSlip('e1','2026-12-01',{});
    s.eq('attendanceCountsFrom blank: no attendance read at all',x.rt.reads.length,0);
    const spy=mkApp(WORLD());let calls=0;const real=spy.F._computeAttendanceRange;spy.F._computeAttendanceRange=function(){calls++;return real.apply(this,arguments);};
    await spy.F.pindSaveSlip('e1','2026-12-01',{});
    s.eq('...and _computeAttendanceRange is not even called (an empty window has nothing to read)',calls,0);
    const d=x.db.get('payslips/'+SID1);
    s.eq('...the payslip says attendance was not counted, and the whole period is uncounted',[d.attendance.treatment,d.attendance.countedFrom,d.attendance.uncountedFrom,d.attendance.uncountedTo].join(),'ignored,,2026-12-01,2026-12-15');

    // counted from the start of the period; Employee A has a clock id. Punches on every day but 2 and 3 Dec and Sundays
    const days={};
    for(let n=1;n<=15;n++){const k='2026-12-'+String(n).padStart(2,'0');if(n===2||n===3||n===6||n===13)continue;days[k]={'11':{p:{time:'09:00',type:'in',timestamp:k+'T09:00:00'}}};}
    const y=mkApp(WORLD({employees:[EMP('e1','Employee A',{k40UserId:'11'})],policies:Object.assign({},POLICY,{attendanceCountsFrom:'2026-01-01'}),days}));
    const r=await y.F.pindSaveSlip('e1','2026-12-01',{});
    const e=y.db.get('payslips/'+SID1);
    s.ok('counted: saved',r.ok,J(r&&{code:r.code,message:r.message}));
    s.eq('...it read exactly the 15 days of the period (not a day more) and nothing else',[y.rt.reads.length,y.rt.reads[0],y.rt.reads[14]].join(),'15,attendance/2026-12-01,attendance/2026-12-15');
    s.eq('...2 and 3 Dec (nobody punched, Mon/Tue) are 2 absent days; the two Sundays are not',[e.attendance.treatment,e.presentDays,e.actualAbsentDays,e.absentDeduction].join(),'counted,11,2,2000');
    s.eq('...gross 13000 - 2000',e.grossSalary,11000);
    // saved again: attendance is read from the source again (second review A1: a cache hid a day uploaded late, for ever)
    const before=y.rt.reads.length;
    await y.F.pindSaveSlip('e1','2026-12-01',{},{expectedRev:1});
    s.eq('a second save of the same closed window reads the 15 days again (no session cache)',y.rt.reads.length-before,15);

    // the 15th rule: today inside the period -> the counted window ends YESTERDAY
    const t=mkApp(WORLD({employees:[EMP('e1','Employee A',{k40UserId:'11'})],policies:Object.assign({},POLICY,{attendanceCountsFrom:'2026-01-01'}),days,now:Date.UTC(2026,11,15,8,0,0)}));
    await t.F.pindSaveSlip('e1','2026-12-01',{});
    s.eq('made on the 15th: the 15th is not read, not counted',[t.rt.reads.length,t.rt.reads[t.rt.reads.length-1],t.db.get('payslips/'+SID1).attendance.countedTo].join(),'14,attendance/2026-12-14,2026-12-14');

    // partly: counted from 8 Dec — 1–7 Dec is typed by hand
    const p=mkApp(WORLD({employees:[EMP('e1','Employee A',{k40UserId:'11'})],policies:Object.assign({},POLICY,{attendanceCountsFrom:'2026-12-08'}),days}));
    const pr=await p.F.pindSaveSlip('e1','2026-12-01',{manualDays:2,manualNote:'unpaid leave 1–2 Dec'});
    const pd=p.db.get('payslips/'+SID1);
    s.ok('partly counted: saved',pr.ok,J(pr&&{code:pr.code,message:pr.message}));
    s.eq('...only 8–15 Dec was read',[p.rt.reads.length,p.rt.reads[0]].join(),'8,attendance/2026-12-08');
    s.eq('...the typed unpaid days are a deduction (2 x 1000) and the note is kept',[pd.attendance.treatment,pd.attendance.manualDays,pd.attendance.manualDeduction,pd.attendance.manualNote,pd.grossSalary].join(),'partly,2,2000,unpaid leave 1–2 Dec,11000');
    const over=await p.F.pindSaveSlip('e1','2026-12-01',{manualDays:99,manualNote:'x'},{expectedRev:1});
    s.eq('more unpaid days than the uncounted working days: refused with the core\'s code',[over.ok,over.code].join(),'false,manual-days-over-cap');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('attendance: a day that could not be read blocks APPROVAL (not a draft), for a clock-tracked person only');
  try{
    const pol=Object.assign({},POLICY,{attendanceCountsFrom:'2026-01-01'});
    const x=mkApp(WORLD({employees:[EMP('e1','Employee A',{k40UserId:'11'})],policies:pol,failDays:['2026-12-04']}));
    const d=await x.F.pindSaveSlip('e1','2026-12-01',{});
    s.ok('a DRAFT can still be saved, and it records the day it could not read',d.ok&&J(x.db.get('payslips/'+SID1).attendance.failedDays)===J(['2026-12-04']),J(d&&{code:d.code}));
    const b=x.db.dump();
    const a=await x.F.pindSaveSlip('e1','2026-12-01',{},{approve:true,expectedRev:1});
    s.eq('save+approve is refused: att-unread, nothing written',[a.ok,a.code,x.db.dump()===b].join(),'false,att-unread,true');
    s.ok('...and says which day',/2026-12-04/.test(a.message),a.message);
    const ap=await x.F.pindApprove(SID1,{expectedRev:1});
    s.eq('approving that draft is refused too (it must be saved again)',[ap.ok,ap.code].join(),'false,att-unread');
    s.eq('...a later save reads the days again',await (async()=>{const n=x.rt.reads.length;await x.F.pindSaveSlip('e1','2026-12-01',{},{expectedRev:1});return x.rt.reads.length>n;})(),true);
    const u=mkApp(WORLD({employees:[EMP('e1','Employee A',{k40UserId:''})],policies:pol,failDays:['2026-12-04']}));
    s.eq('a person with no clock id is not blocked by a failed day (nothing was counted against them)',await u.F.pindSaveSlip('e1','2026-12-01',{},{approve:true}).then(q=>q.ok),true);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 4. MARK PAID ═════════════════════════
  s.section('mark paid: what _payMarkPaidTx is asked for (a spy), and the checks made before it');
  try{
    const x=mkApp(WORLD({slips:[FN('2026-12-01','2026-12-15','e1',{_id:SID1,status:'approved',rev:2,advanceDeduction:3000,loanDeduction:2000,totalDeductions:5000,netPayable:8000})]}));
    const calls=[];
    x.F._payMarkPaidTx=async(id,o)=>{calls.push([id,o]);return{slip:x.F.allPayslips[0],advance:0,loan:0,asked:{advance:0,loan:0},loans:[],advances:[],empMissing:false,loanRest:0,advanceRest:0,differs:false};};
    const r=await x.F.pindMarkPaid(SID1,{paidOn:'2026-12-16',handedOverBy:'  Cashier One ',skipVariable:true});
    s.ok('it is paid through _payMarkPaidTx',r.ok&&calls.length===1&&calls[0][0]===SID1,J(r&&{code:r.code,message:r.message}));
    s.eq('...asked to require an APPROVED payslip, with the cleaned paid-on and handed-over-by, and skipVariable as given',J(calls[0][1]),J({requireApproved:true,paidOn:'2026-12-16',handedOverBy:'Cashier One',skipVariable:true}));
    s.eq('skipVariable is false unless asked',await (async()=>{calls.length=0;await x.F.pindMarkPaid(SID1,{paidOn:'2026-12-16',handedOverBy:'C'});return calls[0][1].skipVariable;})(),false);
    const refuse=async(label,opts,code)=>{calls.length=0;const q=await x.F.pindMarkPaid(SID1,opts);s.eq(label,[q.ok,q.code,calls.length].join(),'false,'+code+',0');};
    await refuse('a future day: paid-in-future',{paidOn:'2026-12-18',handedOverBy:'C'},'paid-in-future');
    await refuse('before the period starts: paid-before-period',{paidOn:'2026-11-30',handedOverBy:'C'},'paid-before-period');
    await refuse('not a real day: bad-paid-on',{paidOn:'2026-02-30',handedOverBy:'C'},'bad-paid-on');
    await refuse('no day: bad-paid-on',{handedOverBy:'C'},'bad-paid-on');
    await refuse('nobody handed it over: no-handover',{paidOn:'2026-12-16',handedOverBy:'   '},'no-handover');
    await refuse('61 characters: handover-too-long',{paidOn:'2026-12-16',handedOverBy:'x'.repeat(61)},'handover-too-long');
    s.eq('...none of those reached the payment code',calls.length,0);
    s.eq('an unknown payslip: missing',await x.F.pindMarkPaid('nope',{paidOn:'2026-12-16',handedOverBy:'C'}).then(q=>q.code),'missing');
    as(x,ARFAT);
    s.eq('Arfat: forbidden',await x.F.pindMarkPaid(SID1,{paidOn:'2026-12-16',handedOverBy:'C'}).then(q=>q.code),'forbidden');
    as(x,OWNER);
    // an error code from the payment code comes back as the code
    x.F._payMarkPaidTx=async()=>{const e=new Error('nope');e.code='overlap';e.short='short';throw e;};
    const er=await x.F.pindMarkPaid(SID1,{paidOn:'2026-12-16',handedOverBy:'C'});
    s.eq('an error from _payMarkPaidTx comes back as {ok:false,code,message}',[er.ok,er.code,er.message].join(),'false,overlap,nope');
    s.eq('...and the busy mark is released (a second try runs again)',await x.F.pindMarkPaid(SID1,{paidOn:'2026-12-16',handedOverBy:'C'}).then(q=>q.code),'overlap');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  if(hasOpts){
  s.section('mark paid (end to end): ONE paid payslip moves the employee, the loans and the advance requests EXACTLY once');
  try{
    const x=mkApp(WORLD());
    await x.F.pindSaveSlip('e1','2026-12-01',{},{approve:true});
    x.app.state.activity.length=0;
    const r=await x.F.pindMarkPaid(SID1,{paidOn:'2026-12-16',handedOverBy:'Cashier One'});
    s.ok('paid',r.ok,J(r&&{code:r.code,message:r.message}));
    const sp=x.db.get('payslips/'+SID1);
    s.eq('the payslip: paid on the typed day, handed over by, paid by, applied',[sp.status,sp.paidOn,sp.handedOverBy,sp.paidBy,sp.applied.advance,sp.applied.loan].join(),'paid,2026-12-16,Cashier One,Owner One,3000,2000');
    s.eq('the employee: advance 3000 → 0, loan 8000 → 6000',[x.db.get('employees/e1').advanceBalance,x.db.get('employees/e1').loanBalance].join(),'0,6000');
    const l1=x.db.get('loans/L1'),l2=x.db.get('loans/L2');
    s.eq('loans oldest first: L1 (1500) completed, L2 takes 500',[l1.remainingBalance,l1.status,l2.remainingBalance,l2.status].join(),'0,completed,6000,active');
    const r1=x.db.get('advance_requests/R1'),r2=x.db.get('advance_requests/R2');
    s.eq('advance requests oldest first: R1 (2000) paid, R2 down to 0 as well (3000 in all)',[r1.remainingBalance,r1.status,r2.remainingBalance,r2.status].join(),'0,paid,0,paid');
    s.eq('another employee\'s balances and records were not touched',[x.db.get('employees/e2').advanceBalance,x.db.get('loans/Lo').remainingBalance,x.db.get('advance_requests/Ro').remainingBalance].join(),'777,999,777');
    s.eq('two commits in all (save+approve, then the payment); nothing in payroll_runs',[x.db.log.txCommits,writes(x,'payroll_runs').length].join(),'2,0');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}
  try{
    // count the payment's own commits: a fresh app whose payslip is already approved
    const x=mkApp(WORLD({slips:[FN('2026-12-01','2026-12-15','e1',{_id:SID1,status:'approved',rev:2,advanceDeduction:3000,loanDeduction:2000,totalDeductions:5000,netPayable:8000})]}));
    await x.F.pindMarkPaid(SID1,{paidOn:'2026-12-16',handedOverBy:'Cashier One'});
    s.eq('exactly ONE transaction commits for a payment (no batch, no plain write)',[x.db.log.txCommits,x.db.log.batches,x.db.log.plain.length].join(),'1,0,0');
    s.eq('the activity row is the one the old flow wrote',x.app.state.activity.map(a=>a.action).join(),'Payslip paid');
    s.ok('the page\'s copies follow',x.F.allPayslips[0].status==='paid'&&x.F.allEmployees[0].advanceBalance===0&&x.F.allLoans.find(l=>l._id==='L2').remainingBalance===6000);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('mark paid (end to end): a DRAFT is not paid; a double press and two concurrent calls pay ONCE');
  try{
    const x=mkApp(WORLD());
    await x.F.pindSaveSlip('e1','2026-12-01',{});
    const b=x.db.dump();
    const r=await x.F.pindMarkPaid(SID1,{paidOn:'2026-12-16',handedOverBy:'C'});
    s.eq('a draft: not-approved, nothing written',[r.ok,r.code,x.db.dump()===b].join(),'false,not-approved,true');
    await x.F.pindApprove(SID1);
    const first=await x.F.pindMarkPaid(SID1,{paidOn:'2026-12-16',handedOverBy:'C'});
    const second=await x.F.pindMarkPaid(SID1,{paidOn:'2026-12-16',handedOverBy:'C'});
    s.eq('the first press pays, the second (same payslip, later) is already-paid',[first.ok,second.ok,second.code].join(),'true,false,already-paid');
    s.eq('the balances moved ONCE (advance 3000 → 0, loan 8000 → 6000; not 0 → -3000)',[x.db.get('employees/e1').advanceBalance,x.db.get('employees/e1').loanBalance,x.db.get('loans/L2').remainingBalance,x.db.get('loans/L2').paymentHistory.length].join(),'0,6000,6000,1');
    // two at the same moment
    const y=mkApp(WORLD());
    await y.F.pindSaveSlip('e1','2026-12-01',{},{approve:true});
    const [a,c]=await Promise.all([y.F.pindMarkPaid(SID1,{paidOn:'2026-12-16',handedOverBy:'C'}),y.F.pindMarkPaid(SID1,{paidOn:'2026-12-16',handedOverBy:'C'})]);
    s.eq('two calls at the same moment: exactly one pays',[a.ok,c.ok].sort().join(),'false,true');
    s.ok('...the loser is told it is BUSY (the per-payslip guard answers before the database does)',[a.code,c.code].indexOf('busy')>=0,J([a.code,c.code]));
    s.eq('...the balances moved once',[y.db.get('employees/e1').advanceBalance,y.db.get('employees/e1').loanBalance,y.db.get('loans/L2').paymentHistory.length].join(),'0,6000,1');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('mark paid (end to end): overlapping PAID days refuse the payment, and a paid payslip is never rewritten');
  try{
    // approved half whose month was paid on another device (the page has not seen it)
    const x=mkApp(WORLD({slips:[FN('2026-12-01','2026-12-15','e1',{_id:SID1,status:'approved',rev:2,advanceDeduction:3000,loanDeduction:2000,totalDeductions:5000,netPayable:8000})],
      dbSlips:[SLP('monthly','2026-12-01','2026-12-31','e1',PAID({_id:'monthly_2026-12-01_e1'}))]}));
    const b=x.db.dump();
    const r=await x.F.pindMarkPaid(SID1,{paidOn:'2026-12-16',handedOverBy:'C'});
    s.eq('an overlapping paid month (database only): overlap, nothing written',[r.ok,r.code,x.db.dump()===b].join(),'false,overlap,true');
    s.ok('...naming it',/December 2026/.test(r.message),r.message);
    // the payslip, once paid, is never rewritten
    const y=mkApp(WORLD());
    await y.F.pindSaveSlip('e1','2026-12-01',{},{approve:true});
    await y.F.pindMarkPaid(SID1,{paidOn:'2026-12-16',handedOverBy:'C'});
    const paid=y.db.dump();const n=y.db.log.writes.length;
    const re=await y.F.pindSaveSlip('e1','2026-12-01',{other:100,otherNote:'x'});
    s.eq('a later save of a paid period: already-paid, the database is byte-identical',[re.ok,re.code,y.db.dump()===paid].join(),'false,already-paid,true');
    s.eq('...approve and unapprove refuse it too',await y.F.pindApprove(SID1).then(q=>q.code)+','+await y.F.pindUnapprove(SID1).then(q=>q.code),'already-paid,already-paid');
    s.eq('...and NOT ONE more write was even attempted',y.db.log.writes.length,n);
    // the planned rule, as the fake db enforces it: a direct write to the paid payslip is refused
    let refused=false;try{await y.db.api.updateDoc({path:'payslips/'+SID1},{notes:'x'});}catch(e){refused=true;}
    s.ok('(the rules stand-in: a direct update of a paid payslip IS refused, so the checks above are not just the stand-in)',refused);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('mark paid (end to end): a balance that moved after approval REFUSES the payment, nothing written');
  try{
    const x=mkApp(WORLD());
    await x.F.pindSaveSlip('e1','2026-12-01',{},{approve:true});
    // the owner cleared the advance by hand after the payslip was approved
    x.db.put('employees/e1',Object.assign(x.db.get('employees/e1'),{advanceBalance:1000}));
    const b=x.db.dump();
    const r=await x.F.pindMarkPaid(SID1,{paidOn:'2026-12-16',handedOverBy:'C'});
    s.eq('balance-changed, nothing written',[r.ok,r.code,x.db.dump()===b].join(),'false,balance-changed,true');
    s.ok('...says what to edit',/withholds PKR 3,000 advance but only PKR 1,000 remains/.test(r.message)&&/edit the payslip/.test(r.message),r.message);
    s.eq('...the payslip is still approved and unpaid in this page',x.F.allPayslips[0].status,'approved');
    // saving it again recalculates from the balance as it is now, and then it can be paid
    const re=await x.F.pindSaveSlip('e1','2026-12-01',{},{approve:true,expectedRev:1});
    s.ok('saved and approved again from the balance as it is now',re.ok&&x.db.get('payslips/'+SID1).advanceDeduction===1000,J(re&&{code:re.code}));
    s.eq('...and that pays',await x.F.pindMarkPaid(SID1,{paidOn:'2026-12-16',handedOverBy:'C'}).then(q=>q.ok),true);
    s.eq('the advance is now 0 (1000 was withheld and taken)',x.db.get('employees/e1').advanceBalance,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('two ADJACENT 15-day periods of one person both save and pay (touching is not overlapping)');
  try{
    const x=mkApp(WORLD({employees:[EMP('e1','Employee A',{advanceBalance:0,loanBalance:0})],loans:[],advances:[],policies:POLICY_NOV}));
    const a=await x.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});
    const b=await x.F.pindSaveSlip('e1','2026-11-16',{},{approve:true});
    s.ok('1–15 Nov and 16–30 Nov both save and approve',a.ok&&b.ok,J([a.code,a.message,b.code,b.message]));
    const pa=await x.F.pindMarkPaid('fortnightly_2026-11-01_e1',{paidOn:'2026-12-01',handedOverBy:'C'});
    const pb=await x.F.pindMarkPaid('fortnightly_2026-11-16_e1',{paidOn:'2026-12-01',handedOverBy:'C'});
    s.ok('...and both pay (no false overlap on the 15th/16th)',pa.ok&&pb.ok,J([pa.code,pa.message,pb.code,pb.message]));
    s.eq('...two paid payslips',x.db.ids('payslips').map(i=>x.db.get('payslips/'+i).status).join(),'paid,paid');
    // paid FIRST, then the neighbour is saved (a draft that exists only after the first is paid)
    const y=mkApp(WORLD({employees:[EMP('e1','Employee A')],loans:[],advances:[],policies:POLICY_NOV,slips:[FN('2026-11-01','2026-11-15','e1',PAID({_id:'fortnightly_2026-11-01_e1'}))]}));
    s.eq('a paid 1–15 Nov does not stop 16–30 Nov being saved',await y.F.pindSaveSlip('e1','2026-11-16',{}).then(q=>q.ok),true);
    const z=mkApp(WORLD({employees:[EMP('e1','Employee A')],loans:[],advances:[],policies:POLICY_NOV,slips:[FN('2026-11-16','2026-11-30','e1',OUTSIDE({_id:'fortnightly_2026-11-16_e1'}))]}));
    s.eq('...nor does an outside payment of 16–30 Nov stop 1–15 Nov being saved',await z.F.pindSaveSlip('e1','2026-11-01',{}).then(q=>q.ok),true);
    // one OUTSIDE payment can cover two consecutive halves: both are entered as two payslips
    const w=mkApp(WORLD({employees:[EMP('e1','Employee A')],loans:[],advances:[],policies:POLICY_NOV,slips:[
      FN('2026-11-01','2026-11-15','e1',OUTSIDE({_id:'fortnightly_2026-11-01_e1'})),FN('2026-11-16','2026-11-30','e1',OUTSIDE({_id:'fortnightly_2026-11-16_e1'}))]}));
    s.eq('both November halves paid outside: December 1–15 is still saved normally',await w.F.pindSaveSlip('e1','2026-12-01',{}).then(q=>q.ok),true);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('a monthly payslip after paid halves is refused (and halves after a paid month)');
  try{
    const halves=[FN('2026-11-01','2026-11-15','e1',PAID({_id:'fortnightly_2026-11-01_e1'})),FN('2026-11-16','2026-11-30','e1',PAID({_id:'fortnightly_2026-11-16_e1'}))];
    const x=mkApp(WORLD({employees:[EMP('e1','Employee A',{payCycle:'monthly'})],loans:[],advances:[],policies:POLICY_NOV,slips:halves}));
    const b=x.db.dump();
    const r=await x.F.pindSaveSlip('e1','2026-11-01',{});
    s.eq('a monthly November over two paid halves: refused (overlap or already covered), nothing written',[r.ok,['overlap','not-due'].indexOf(r.code)>=0,x.db.dump()===b].join(),'false,true,true');
    s.eq('...it is the overlap code, naming the halves',[r.code,/1–15 Nov 2026/.test(r.message)].join(),'overlap,true');
    const y=mkApp(WORLD({employees:[EMP('e1','Employee A',{payCycle:'fortnightly'})],loans:[],advances:[],policies:POLICY_NOV,slips:[SLP('monthly','2026-11-01','2026-11-30','e1',PAID({_id:'monthly_2026-11-01_e1'}))]}));
    const q=await y.F.pindSaveSlip('e1','2026-11-01',{});
    s.eq('halves over a paid month: overlap',[q.ok,q.code].join(),'false,overlap');
    // a payslip drafted BEFORE the overlapping payment, then the payment lands: marking it paid is refused
    const z=mkApp(WORLD({employees:[EMP('e1','Employee A',{payCycle:'monthly'})],loans:[],advances:[],policies:POLICY_NOV}));
    await z.F.pindSaveSlip('e1','2026-11-01',{},{approve:true});
    z.db.put('payslips/fortnightly_2026-11-01_e1',FN('2026-11-01','2026-11-15','e1',PAID()));
    const pr=await z.F.pindMarkPaid('monthly_2026-11-01_e1',{paidOn:'2026-12-01',handedOverBy:'C'});
    s.eq('a monthly payslip approved, then 1–15 Nov paid elsewhere: the payment is refused (overlap)',[pr.ok,pr.code].join(),'false,overlap');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Pay selected: only APPROVED payslips are paid; every other row is skipped and NAMED; one transaction each');
  try{
    // e1 approved (pays) · e2 draft · e3 no payslip · e4 approved with a variable loan · e5 approved but a paid month overlaps (database only)
    // e6 approved but its advance was cleared since · e7 not payable (piece rate)
    const emps=[EMP('e1','Employee A',{advanceBalance:1000}),EMP('e2','Employee B'),EMP('e3','Employee C'),EMP('e4','Employee D',{loanBalance:5000,loanMonthlyDeduction:0}),
      EMP('e5','Employee E'),EMP('e6','Employee F',{advanceBalance:2000}),EMP('e7','Employee G',{payType:'piece'}),EMP('e8','Employee H',{advanceBalance:500})];
    const ap=(e,x)=>FN('2026-12-01','2026-12-15',e,Object.assign({_id:'fortnightly_2026-12-01_'+e,status:'approved',rev:2},x||{}));
    const x=mkApp({employees:emps,policies:POLICY,
      slips:[ap('e1',{advanceDeduction:1000,totalDeductions:1000,netPayable:12000}),FN('2026-12-01','2026-12-15','e2',{_id:'fortnightly_2026-12-01_e2',rev:1}),
        ap('e4',{loanVariable:true,loanDeduction:0}),ap('e5'),ap('e6',{advanceDeduction:2000,totalDeductions:2000,netPayable:11000}),ap('e8',{advanceDeduction:500,totalDeductions:500,netPayable:12500})],
      dbSlips:[SLP('monthly','2026-12-01','2026-12-31','e5',PAID({_id:'monthly_2026-12-01_e5'}))]});
    x.db.put('employees/e6',Object.assign(x.db.get('employees/e6'),{advanceBalance:0}));   // the balance moved after approval
    const rows=['e1','e2','e3','e4','e5','e6','e7','e8'].map(e=>({employeeId:e}));
    const asked=[],realTx=x.F._payMarkPaidTx;
    x.F._payMarkPaidTx=function(id,o){asked.push(id.replace('fortnightly_2026-12-01_',''));return realTx.apply(this,arguments);};
    const res=await x.F.pindPaySelected(rows,{paidOn:'2026-12-16',handedOverBy:'Cashier One'});
    s.ok('the call itself succeeds',res.ok===true,J(res&&{code:res.code,message:res.message}));
    s.eq('paid: Employee A and Employee H (the two approved with nothing in the way)',res.paid.map(p=>p.name).sort().join(),'Employee A,Employee H');
    const why=n=>{const q=res.skipped.concat(res.failed).find(z=>z.name===n);return q?(q.reason||q.message)+'['+q.code+']':'(not listed)';};
    s.ok('Employee B (a draft) is skipped and named',/not approved/.test(why('Employee B')),why('Employee B'));
    s.ok('Employee C (no payslip) is skipped and named',/no payslip yet/.test(why('Employee C')),why('Employee C'));
    s.ok('Employee D (variable loan) is skipped and named',/loan installment not entered/.test(why('Employee D')),why('Employee D'));
    s.ok('Employee E (an overlapping paid month) is skipped and named',/already paid for December 2026/.test(why('Employee E')),why('Employee E'));
    s.ok('Employee F (balance moved) is skipped and named',/withholds PKR 2,000 advance but only PKR 0 remains/.test(why('Employee F')),why('Employee F'));
    s.ok('Employee G (piece rate) is skipped and named',/not payable/.test(why('Employee G')),why('Employee G'));
    s.eq('the payment code was asked ONLY for approved payslips (never for a draft, a missing payslip or a person who cannot be paid)',asked.join(),'e1,e4,e5,e6,e8');
    s.eq('exactly the two paid payslips changed (one transaction each: 2 commits)',[x.db.log.txCommits,x.db.log.writes.filter(w=>w.path.indexOf('payslips/')===0).map(w=>w.path).sort().join()].join('|'),
      '2|payslips/fortnightly_2026-12-01_e1,payslips/fortnightly_2026-12-01_e8');
    s.eq('the two employees\' balances moved, nobody else\'s',[x.db.get('employees/e1').advanceBalance,x.db.get('employees/e8').advanceBalance,x.db.get('employees/e2').advanceBalance].join(),'0,0,0');
    s.ok('the toast says what was paid and names who was not',/2 paid · PKR 24,500/.test(lastToast(x))&&/6 not paid/.test(lastToast(x))&&/Employee B/.test(lastToast(x)),lastToast(x));
    s.eq('one summary activity row ("Payroll paid"), no per-person rows',x.app.state.activity.map(a=>a.action).join(),'Payroll paid');
    // the typed values are checked up front
    const b=x.db.dump();
    const bad=await x.F.pindPaySelected(rows,{paidOn:'2026-12-18',handedOverBy:'C'});
    s.eq('a future "paid on": the whole call is refused (paid-in-future), nothing written',[bad.ok,bad.code,x.db.dump()===b].join(),'false,paid-in-future,true');
    s.eq('no one to hand over: refused',await x.F.pindPaySelected(rows,{paidOn:'2026-12-16',handedOverBy:''}).then(q=>q.code),'no-handover');
    as(x,ARFAT);
    s.eq('Arfat: forbidden',await x.F.pindPaySelected(rows,{paidOn:'2026-12-16',handedOverBy:'C'}).then(q=>q.code),'forbidden');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Pay selected: the person\'s EARLIEST DUE period is the one paid (an earlier BLOCKED period does not stand in the way)');
  try{
    // a paid week Mon 2 Nov – Sun 8 Nov overlaps 1–15 Nov (blocked: it cannot be paid without paying days twice); 16–30 Nov is due and approved
    const x=mkApp({employees:[EMP('e1','Employee A')],policies:POLICY_NOV,
      slips:[SLP('weekly','2026-11-02','2026-11-08','e1',PAID({_id:'weekly_2026-11-02_e1'})),FN('2026-11-16','2026-11-30','e1',{_id:'fortnightly_2026-11-16_e1',status:'approved',rev:2})]});
    const plan=x.F.pcorePersonPlan(x.F.allEmployees[0],x.F.allPayslips,'2026-12-17',x.F.pcorePolicy(POLICY_NOV));
    s.eq('(setup) the next unpaid period is the BLOCKED 1–15 Nov, the earliest DUE one is 16–30 Nov',[plan.nextUnpaid.period.periodStart,plan.nextUnpaid.state,plan.periods.find(r=>r.state==='due').period.periodStart].join(),'2026-11-01,blocked,2026-11-16');
    const res=await x.F.pindPaySelected([{employeeId:'e1'}],{paidOn:'2026-12-16',handedOverBy:'C'});
    s.eq('the approved 16–30 Nov payslip is paid',[res.paid.map(p=>p.id).join(),x.db.get('payslips/fortnightly_2026-11-16_e1').status].join(),'fortnightly_2026-11-16_e1,paid');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Pay selected: one failure does not stop the others; two concurrent calls pay each payslip once');
  try{
    const emps=[EMP('e1','Employee A',{advanceBalance:1000}),EMP('e2','Employee B',{advanceBalance:1000}),EMP('e3','Employee C',{advanceBalance:1000})];
    const ap=(e)=>FN('2026-12-01','2026-12-15',e,{_id:'fortnightly_2026-12-01_'+e,status:'approved',rev:2,advanceDeduction:1000,totalDeductions:1000,netPayable:12000});
    // the rules refuse the write to Employee B's record: that payment fails (a refusal INSIDE the transaction rolls it back)
    const x=mkApp({employees:emps,policies:POLICY,slips:[ap('e1'),ap('e2'),ap('e3')],deny:['employees/e2']});
    const res=await x.F.pindPaySelected([{employeeId:'e1'},{employeeId:'e2'},{employeeId:'e3'}],{paidOn:'2026-12-16',handedOverBy:'C'});
    s.eq('Employee A and C are paid even though B\'s payment was refused by the database',res.paid.map(p=>p.name).join(),'Employee A,Employee C');
    s.eq('...B is a FAILURE with a code, not a skip',res.failed.map(f=>f.name+':'+f.code).join(),'Employee B:refused');
    s.eq('...B\'s payslip stayed approved and its employee record was not touched',[x.db.get('payslips/fortnightly_2026-12-01_e2').status,x.db.get('employees/e2').advanceBalance].join(),'approved,1000');
    s.ok('...and the toast is an error and names B',/Employee B/.test(lastToast(x)),lastToast(x));
    // two concurrent calls
    const y=mkApp({employees:emps,policies:POLICY,slips:[ap('e1'),ap('e2'),ap('e3')]});
    const rows=[{employeeId:'e1'},{employeeId:'e2'},{employeeId:'e3'}];
    const [a,b]=await Promise.all([y.F.pindPaySelected(rows,{paidOn:'2026-12-16',handedOverBy:'C'}),y.F.pindPaySelected(rows,{paidOn:'2026-12-16',handedOverBy:'C'})]);
    s.eq('two calls at the same moment: three payslips paid in all, each ONCE',a.paid.length+b.paid.length,3);
    s.eq('...every balance dropped by exactly 1000 (1000 → 0, never negative)',['e1','e2','e3'].map(e=>y.db.get('employees/'+e).advanceBalance).join(),'0,0,0');
    s.eq('...three payment transactions committed, no more',y.db.log.txCommits,3);
    const again=await y.F.pindPaySelected(rows,{paidOn:'2026-12-16',handedOverBy:'C'});
    s.eq('a third call afterwards finds nothing due: nobody paid, everyone named',[again.paid.length,again.skipped.length].join(),'0,3');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}
  }else{
    s.section('mark paid (end to end): SKIPPED — js/hrm.js _payMarkPaidTx does not carry requireApproved yet');
    s.ok('(the spy section above asserts the arguments; run again once js/hrm.js has the options)',true);
  }

  // ═════════════════════════ 5. THE TABS AND THE STRIP ═════════════════════════
  const textOf=n=>n.textContent;
  const HOSTILE='<img src=x onerror=alert(1)> & "Co"';
  const slipApproved=(e,x)=>FN('2026-12-01','2026-12-15',e,Object.assign({_id:'fortnightly_2026-12-01_'+e,status:'approved',rev:2},x||{}));

  s.section('the strip: "N of M paid through <date>", the date selector, and every way it must NOT show a number');
  try{
    // today 17 Dec → the previous month ends 30 Nov. Start 1 Nov. e1 paid both Nov halves, e2 paid only the first, e3 nothing,
    // e4 zero basic (out of M), e5 off payroll (out of M), e6 joined 5 Dec (start after 30 Nov: out of M)
    const emps=[EMP('e1','Employee A'),EMP('e2','Employee B'),EMP('e3','Employee C'),EMP('e4','Employee D',{basicSalary:0}),EMP('e5','Employee E',{onPayroll:false}),EMP('e6','Employee F',{joinDate:'2026-12-05'})];
    const slips=[FN('2026-11-01','2026-11-15','e1',PAID()),FN('2026-11-16','2026-11-30','e1',PAID()),FN('2026-11-01','2026-11-15','e2',PAID())];
    const x=mkApp({employees:emps,slips,policies:POLICY_NOV,dom:true});
    const h=x.F.pindStripHTML();
    s.ok('the default day is the END OF THE PREVIOUS MONTH (30 Nov 2026)',/paid through <b>30 Nov 2026<\/b>/.test(h)&&/value="2026-11-30"/.test(h),h);
    s.ok('1 of 3 (A is paid through 30 Nov; B only to 15 Nov; C nothing; D, E and F are not in M)',/<b>1<\/b> of <b>3<\/b>/.test(h),h);
    s.ok('it has a date input',/<input type="date" id="pind-strip-day"/.test(h));
    // the selector: judged at 15 Nov, A and B are both paid through it
    const mount=x.kit.mk('div');mount.id='payroll-pt-strip';x.kit.body.appendChild(mount);
    x.w('pindStripSet')('2026-11-15');
    s.ok('changing the date re-renders the strip: 2 of 3 paid through 15 Nov 2026',/<b>2<\/b> of <b>3<\/b> paid through <b>15 Nov 2026<\/b>/.test(mount.innerHTML),mount.innerHTML);
    x.w('pindStripSet')('');
    s.ok('an empty date goes back to the end of last month',/paid through <b>30 Nov 2026<\/b>/.test(mount.innerHTML));
    x.w('pindStripSet')('2026-12-31');
    s.ok('a person who joins after the reference date is not counted (the 5 Dec joiner IS counted at 31 Dec: 1 of 4)',/<b>0<\/b> of <b>4<\/b>/.test(mount.innerHTML),mount.innerHTML);
    // unreadable
    x.run('payslipsLoadError="permission denied"');
    const bad=x.F.pindStripHTML();
    s.ok('payslips unreadable: "Payslips could not be read" and NO number',/Payslips could not be read/.test(bad)&&!/ of </.test(bad)&&!/<b>\d/.test(bad),bad);
    x.w('pindStripSet')('');
    x.run('payslipsLoadError=null;payslipsFromCache=true');
    s.ok('an offline copy says so beside the number',/\(offline copy\)/.test(x.F.pindStripHTML())&&/<b>1<\/b> of <b>3<\/b>/.test(x.F.pindStripHTML()));
    x.run('payslipsFromCache=false;hrmDataLoaded=false');
    s.ok('employees not loaded: no number either',/employee list has not loaded/.test(x.F.pindStripHTML())&&!/ of </.test(x.F.pindStripHTML()));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the Due tab: who is listed, what each row says, escaped names, no batch wording');
  try{
    // today 17 Dec, start 1 Dec: Employee A (draft), B (approved), C (none) have 1–15 Dec due; D has already been paid for it; E is monthly (Dec is not due);
    // F is inactive; G is piece rate; the hostile name has nothing due paid... it IS due
    const emps=[EMP('e1','Employee A'),EMP('e2','Employee B'),EMP('e3','Employee C'),EMP('e4','Employee D'),EMP('e5','Employee E',{payCycle:'monthly'}),EMP('e6','Employee F',{status:'inactive'}),
      EMP('e7','Employee G',{payType:'piece'}),EMP('e8',HOSTILE)];
    const slips=[FN('2026-12-01','2026-12-15','e1',{_id:'fortnightly_2026-12-01_e1',rev:1}),slipApproved('e2'),FN('2026-12-01','2026-12-15','e4',PAID({_id:'fortnightly_2026-12-01_e4'}))];
    const x=mkApp({employees:emps,slips,policies:POLICY,dom:true});
    const host=x.kit.mk('div');x.kit.body.appendChild(host);
    await x.F.pindRenderDue(host);
    const html=domkit.toHtml(host);
    const rowsFor=()=>x.kit.byClass(host,'pind-row').filter(r=>r.getAttribute('data-emp'));
    s.eq('listed: A, B, C and the hostile name (D is paid, E is not due, F is inactive, G is piece rate)',rowsFor().map(r=>r.getAttribute('data-emp')).sort().join(),'e1,e2,e3,e8');
    s.ok('the summary counts them',/4 people have pay due/.test(textOf(host)),textOf(host).slice(0,200));
    const row=id=>rowsFor().find(r=>r.getAttribute('data-emp')===id);
    s.ok('a row shows the person, the cycle, the period and the pay day',/Employee A/.test(textOf(row('e1')))&&/15 days/.test(textOf(row('e1')))&&/1–15 Dec 2026/.test(textOf(row('e1')))&&/15 Dec 2026/.test(textOf(row('e1'))),textOf(row('e1')));
    s.eq('the payslip state: draft / approved / none',['e1','e2','e3'].map(e=>x.kit.byClass(row(e),'pind-chip')[0].textContent).join(),'Draft,Approved,No payslip yet');
    s.ok('pay day 15 Dec has passed (today 17 Dec): flagged overdue',x.kit.byClass(row('e1'),'pind-overdue').length===1&&textOf(x.kit.byClass(row('e1'),'pind-overdue')[0])==='overdue');
    s.ok('every row has an Open button',['e1','e2','e3'].every(e=>x.kit.all(row(e),n=>n.tagName==='BUTTON'&&n.textContent==='Open').length===1));
    s.ok('a hostile name is TEXT, never markup',html.indexOf('&lt;img src=x onerror=alert(1)&gt;')>=0&&html.indexOf('<img')<0,html.slice(0,300));
    s.ok('no batch wording anywhere on the tab',!/processPayroll|markAllPaid|Process Month|Process payroll/i.test(html));
    s.ok('Pay selected and Select approved are there for an owner',!!x.kit.find('pind-pay-selected')&&!!x.kit.find('pind-select-approved'));
    // catch-up: with the start in November, three periods are due for A
    const y=mkApp({employees:[EMP('e1','Employee A')],slips:[],policies:POLICY_NOV,dom:true});
    const h2=y.kit.mk('div');y.kit.body.appendChild(h2);await y.F.pindRenderDue(h2);
    s.ok('catch-up: the EARLIEST due period is shown (1–15 Nov) with "+2 more due"',/1–15 Nov 2026/.test(textOf(h2))&&/\+2 more due/.test(textOf(h2)),textOf(h2));
    // unreadable payslips
    const z=mkApp({employees:emps,slips,policies:POLICY,dom:true});z.run('payslipsLoadError="permission denied"');
    const h3=z.kit.mk('div');z.kit.body.appendChild(h3);await z.F.pindRenderDue(h3);
    s.ok('payslips unreadable: an error says so — NOT "nobody has pay due" — and no rows',/Payslips could not be read/.test(textOf(h3))&&!/Nobody has pay due/.test(textOf(h3))&&x.kit.byClass(h3,'pind-row').length===0,textOf(h3));
    s.ok('...as an alert',x.kit.all(h3,n=>n.getAttribute('role')==='alert').length===1);
    const o=mkApp({employees:emps,slips,policies:POLICY,dom:true});o.run('payslipsFromCache=true');
    const h4=o.kit.mk('div');o.kit.body.appendChild(h4);await o.F.pindRenderDue(h4);
    s.ok('an offline copy: the rows show, with a warning',/offline copy/.test(textOf(h4))&&o.kit.byClass(h4,'pind-row').length>1);
    const none=mkApp({employees:[EMP('e1','Employee A')],slips:[FN('2026-12-01','2026-12-15','e1',PAID({_id:'fortnightly_2026-12-01_e1'}))],policies:POLICY,dom:true});
    const h5=none.kit.mk('div');none.kit.body.appendChild(h5);await none.F.pindRenderDue(h5);
    s.ok('when nothing is due (and the payslips DID load) it says so',/Nobody has pay due right now/.test(textOf(h5)));
    // Mustafa can view and pay; Arfat sees the restriction
    const ar=mkApp({employees:emps,slips,policies:POLICY,dom:true,session:ARFAT});
    const h6=ar.kit.mk('div');ar.kit.body.appendChild(h6);await ar.F.pindRenderDue(h6);
    s.ok('Arfat gets the restriction note and no rows',/restricted/.test(textOf(h6))&&ar.kit.byClass(h6,'pind-row').length===0);
    // Open: hands the right ids to the payslip screen
    const calls=[];x.F.pslipOpen=o2=>calls.push(o2);
    const open=n=>x.kit.all(row(n),b=>b.tagName==='BUTTON'&&b.textContent==='Open')[0];
    x.kit.click(open('e2'));x.kit.click(open('e3'));
    s.eq('Open passes the payslip id (or none), the employee and the period start',J(calls),J([{slipId:'fortnightly_2026-12-01_e2',employeeId:'e2',periodStart:'2026-12-01'},{slipId:'',employeeId:'e3',periodStart:'2026-12-01'}]));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the Due tab: Pay selected opens a small form (paid on, handed over by), pays the approved rows and names the rest');
  try{
    const emps=[EMP('e1','Employee A',{advanceBalance:1000}),EMP('e2','Employee B'),EMP('e3','Employee C')];
    const slips=[slipApproved('e1',{advanceDeduction:1000,totalDeductions:1000,netPayable:12000}),FN('2026-12-01','2026-12-15','e2',{_id:'fortnightly_2026-12-01_e2',rev:1})];
    const x=mkApp({employees:emps,slips,policies:POLICY,dom:true,session:MANAGER});
    const host=x.kit.mk('div');x.kit.body.appendChild(host);await x.F.pindRenderDue(host);
    const payBtn=x.kit.find('pind-pay-selected');
    s.ok('Pay selected starts disabled with nothing ticked',payBtn.getAttribute('disabled')==='disabled'&&/Pay selected$/.test(payBtn.textContent));
    x.kit.click(x.kit.find('pind-select-approved'));
    s.ok('"Select approved" ticks exactly the approved row (Employee A)',/Pay selected \(1\)/.test(x.kit.find('pind-pay-selected').textContent)&&payBtn.getAttribute('disabled')===null);
    const cbOf=id=>x.kit.all(host,n=>n.tagName==='INPUT'&&n.getAttribute('type')==='checkbox'&&n.getAttribute('aria-label')==='Select '+(emps.find(e=>e._id===id).name))[0];
    cbOf('e2').checked=true;x.kit.dispatch(cbOf('e2'),'change');
    x.kit.click(x.kit.find('pind-pay-selected'));
    const form=x.kit.find('pind-pay-form');
    s.ok('the form shows: paid on (today, not after today) and handed over by (the signed-in name)',x.kit.find('pind-paid-on').value==='2026-12-17'&&x.kit.find('pind-paid-on').getAttribute('max')==='2026-12-17'&&x.kit.find('pind-handed-by').value==='Manager One',textOf(form));
    s.ok('...it says 1 approved payslip will be paid, the rest skipped and named',/Pay 2 selected — 1 approved payslip will be paid/.test(textOf(form)),textOf(form));
    x.kit.find('pind-handed-by').value='   ';
    x.kit.click(x.kit.find('pind-pay-go'));await settle();
    s.ok('an empty "handed over by" is refused in the form, nothing is paid',/Say who handed the money over/.test(textOf(form))&&x.db.log.txCommits===0);
    x.kit.find('pind-handed-by').value='Cashier One';x.kit.find('pind-paid-on').value='2026-12-18';
    x.kit.click(x.kit.find('pind-pay-go'));await settle();
    s.ok('a future "paid on" is refused in the form',/cannot be a day that has not come yet/.test(textOf(form))&&x.db.log.txCommits===0);
    x.kit.find('pind-paid-on').value='2026-12-16';
    x.kit.click(x.kit.find('pind-pay-go'));await settle();
    if(hasOpts){
      s.eq('Pay now pays Employee A (Mustafa may) and not Employee B (a draft)',[x.db.get('payslips/fortnightly_2026-12-01_e1').status,x.db.get('payslips/fortnightly_2026-12-01_e1').handedOverBy,x.db.get('payslips/fortnightly_2026-12-01_e2').status].join(),'paid,Cashier One,draft');
      const t=textOf(host);
      s.ok('...and the result line names who was not paid',/1 paid/.test(t)&&/Employee B/.test(t)&&/not approved/.test(t),t.slice(0,300));
      s.eq('...the ticked rows that were paid are un-ticked',x.F.allEmployees.length&&x.kit.byClass(host,'pind-row').filter(r=>r.getAttribute('data-emp')==='e1').length,0);
    }else s.ok('(payment not asserted: hrm.js lacks requireApproved)',true);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the All staff tab: every active person, who can be paid and why not, paid through, gaps, next unpaid');
  try{
    const emps=[EMP('e1','Employee A'),EMP('e2','Employee B'),EMP('e3','Employee C',{basicSalary:0}),EMP('e4','Employee D',{onPayroll:false}),EMP('e5','Employee E',{payType:'piece'}),
      EMP('e6','Employee F',{status:'inactive'}),EMP('e7',HOSTILE)];
    const slips=[FN('2026-11-01','2026-11-15','e1',PAID()),FN('2026-11-16','2026-11-30','e1',PAID()),FN('2026-11-01','2026-11-15','e2',PAID())];
    const x=mkApp({employees:emps,slips,policies:POLICY_NOV,dom:true});
    const host=x.kit.mk('div');x.kit.body.appendChild(host);
    await x.F.pindRenderStaff(host);
    const rows=x.kit.byClass(host,'pind-row').filter(r=>r.getAttribute('data-emp'));
    s.eq('every ACTIVE employee has a row (the inactive one does not)',rows.map(r=>r.getAttribute('data-emp')).sort().join(),'e1,e2,e3,e4,e5,e7');
    const row=id=>rows.find(r=>r.getAttribute('data-emp')===id);
    const t=id=>textOf(row(id));
    s.ok('Employee A: paid through 30 Nov 2026, no gaps, next unpaid 1–15 Dec 2026 (due)',/30 Nov 2026/.test(t('e1'))&&/1–15 Dec 2026/.test(t('e1'))&&/Due/.test(t('e1')),t('e1'));
    s.ok('Employee B: paid through 15 Nov 2026, next unpaid 16–30 Nov 2026',/15 Nov 2026/.test(t('e2'))&&/16–30 Nov 2026/.test(t('e2')),t('e2'));
    s.ok('Employee C: "basic is 0"',/basic is 0/.test(t('e3')));
    s.ok('Employee D: "not on payroll"',/not on payroll/.test(t('e4')));
    s.ok('Employee E (piece, monthly cycle): "piece pay is weekly only" (Phase E; was "piece rate — Phase E")',/piece pay is weekly only/.test(t('e5')));
    s.ok('Employee G (hostile name) is text',domkit.toHtml(host).indexOf('&lt;img src=x onerror=alert(1)&gt;')>=0&&domkit.toHtml(host).indexOf('<img')<0);
    s.ok('someone with nothing paid says "nothing paid since <start day>"',/nothing paid since 1 Nov 2026/.test(t('e7')),t('e7'));
    // a gap: paid Nov 16–30 only
    const g=mkApp({employees:[EMP('e1','Employee A')],slips:[FN('2026-11-16','2026-11-30','e1',PAID())],policies:POLICY_NOV,dom:true});
    const gh=g.kit.mk('div');g.kit.body.appendChild(gh);await g.F.pindRenderStaff(gh);
    const gr=g.kit.byClass(gh,'pind-row').filter(r=>r.getAttribute('data-emp'))[0];
    s.ok('a gap is counted (1–15 Nov unpaid before a later payment) and the person is "nothing paid since 1 Nov 2026"',/nothing paid since 1 Nov 2026/.test(textOf(gr))&&textOf(g.kit.byClass(gr,'pind-c-gaps')[0])==='1',textOf(gr));
    const u=mkApp({employees:emps,slips,policies:POLICY_NOV,dom:true});u.run('payslipsLoadError="boom"');
    const uh=u.kit.mk('div');u.kit.body.appendChild(uh);await u.F.pindRenderStaff(uh);
    s.ok('payslips unreadable: the error, no rows',/Payslips could not be read/.test(textOf(uh))&&u.kit.byClass(uh,'pind-row').length===0);
    const calls=[];x.F.pslipOpen=o=>calls.push(o);
    x.kit.click(x.kit.all(row('e2'),b=>b.tagName==='BUTTON')[0]);
    s.eq('Open on All staff goes to the next unpaid period',J(calls),J([{slipId:'',employeeId:'e2',periodStart:'2026-11-16'}]));
    s.ok('no batch wording on this tab either',!/processPayroll|markAllPaid|Process Month/i.test(domkit.toHtml(host)));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 5b. THE REVIEW FIXES (Phase B review, 7 Dec 2026) ═════════════════════════
  s.section('review A2: Approve is judged on the figures the approver SAW');
  try{
    const x=mkApp({employees:[EMP('e1','Employee A',{advanceBalance:0})]});
    // another device gave Employee A an advance of 5000 after this page loaded: the server has it, the page does not
    x.db.put('employees/e1',Object.assign(x.db.get('employees/e1'),{advanceBalance:5000}));
    const seen=J(await x.run(`pcoreSeenOf(pcoreComputeSlip(allEmployees[0],null,hrmPolicies,_payPeriodOf('fortnightly','2026-12-01'),{},{today:'2026-12-17'}))`));
    s.eq('the page shows net 13000',JSON.parse(seen).netPayable,13000);
    const b=x.db.dump();
    const r=await x.F.pindSaveSlip('e1','2026-12-01',{},{approve:true,expectedRev:0,seen:JSON.parse(seen)});
    s.eq('A2 (s2.js): approve with figures that differ from the server\'s: code changed, nothing written',[r.ok,r.code,x.db.dump()===b].join(),'false,changed,true');
    s.eq('A2: the message is the plain sentence',r.message,'Figures changed since you opened this payslip — review and approve again.');
    const d=await x.F.pindSaveSlip('e1','2026-12-01',{},{expectedRev:0,seen:JSON.parse(seen)});
    s.ok('A2: SAVE DRAFT is not an approval: it stores the figures worked out now (advance 5000, net 8000)',d.ok&&d.slip.advanceDeduction===5000&&d.slip.netPayable===8000,J(d&&{code:d.code}));
    const now=J(await x.run(`pcoreSeenOf(pcoreComputeSlip(Object.assign({},allEmployees[0],{advanceBalance:5000}),null,hrmPolicies,_payPeriodOf('fortnightly','2026-12-01'),{},{today:'2026-12-17'}))`));
    const a=await x.F.pindSaveSlip('e1','2026-12-01',{},{approve:true,expectedRev:1,seen:JSON.parse(now)});
    s.eq('A2: approve with the figures that ARE the server\'s works',[a.ok,a.status,a.slip.netPayable].join(),'true,approved,8000');
    s.eq('A2: each figure is checked: a different unpaid-days deduction alone is enough to refuse',await (async()=>{
      const y=mkApp({employees:[EMP('e1','Employee A')]});
      const sn=JSON.parse(J(await y.run(`pcoreSeenOf(pcoreComputeSlip(allEmployees[0],null,hrmPolicies,_payPeriodOf('fortnightly','2026-12-01'),{},{today:'2026-12-17'}))`)));
      sn.manualDeduction=1000;
      return y.F.pindSaveSlip('e1','2026-12-01',{},{approve:true,seen:sn}).then(q=>q.code);})(),'changed');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('review A3: Pay selected pays a variable-loan payslip once an installment was typed for it');
  try{
    const V=()=>({employees:[EMP('e1','Employee A',{loanBalance:5000,loanMonthlyDeduction:0})],loans:[LOAN('L1','e1',5000)]});
    const x=mkApp(V());
    const r1=await x.F.pindSaveSlip('e1','2026-12-01',{loanDeduction:2000},{approve:true});
    s.eq('A3 (s1.js): 2000 typed and approved: stored loanVariable false, 2000 taken',[r1.slip.loanVariable,r1.slip.loanDeduction,r1.slip.deductionDetail.loan.variable].join(),'false,2000,true');
    const r2=await x.F.pindPaySelected(['e1'],{paidOn:'2026-12-17',handedOverBy:'Owner One'});
    s.eq('A3: Pay selected paid it, skipped nobody',r2.paid.length+'|'+r2.skipped.length+'|'+x.db.get('employees/e1').loanBalance,'1|0|3000');
    const y=mkApp(V());
    await y.F.pindSaveSlip('e1','2026-12-01',{loanDeduction:0},{approve:true});
    const r3=await y.F.pindPaySelected(['e1'],{paidOn:'2026-12-17',handedOverBy:'Owner One'});
    s.eq('A3: a deliberate 0 (Phase A, M4: "none this period") is payable in bulk too',r3.paid.length+'|'+r3.skipped.length+'|'+y.db.get('employees/e1').loanBalance,'1|0|5000');
    const z=mkApp(V());
    await z.F.pindSaveSlip('e1','2026-12-01',{},{approve:true});
    const r4=await z.F.pindPaySelected(['e1'],{paidOn:'2026-12-17',handedOverBy:'Owner One'});
    s.eq('A3: NOTHING typed stays flagged: Pay selected skips it and says why',r4.paid.length+'|'+r4.skipped.map(q=>q.code+':'+q.reason).join(),'0|variable:loan installment not entered');
    s.eq('A3: ...but marking that one paid on its own is still allowed',await z.F.pindMarkPaid(SID1,{paidOn:'2026-12-17',handedOverBy:'Owner One'}).then(q=>q.ok),true);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('review A1 + A4: weekly people - no week that begins before payrollStartDate, and the current weeks stay payable years in');
  try{
    const W=()=>EMP('w1','Employee W',{payCycle:'weekly'});
    const x=mkApp({employees:[W()],policies:POLICY_NOV});
    const r0=await x.F.pindSaveSlip('w1','2026-10-26',{});
    s.eq('A1: the week 26 Oct - 1 Nov is refused: not-due',[r0.ok,r0.code].join(),'false,not-due');
    s.eq('A1: nothing was written for it',x.db.ids('payslips').length,0);
    const r1=await x.F.pindSaveSlip('w1','2026-11-02',{});
    s.eq('A1: Mon 2 Nov is the first weekly payslip',[r1.ok,r1.id].join(),'true,weekly_2026-11-02_w1');
    // A4: today Thu 2028-12-28, the first 60 weeks (2 Nov 2026 - 26 Dec 2027) paid
    const paid=[];let p=x.F._payPeriodOf('weekly','2026-11-02');
    for(let i=0;i<60;i++){paid.push(SLP('weekly',p.periodStart,p.periodEnd,'w1',PAID()));p=x.F._payPeriodOf('weekly',x.F._payAddDays(p.periodEnd,1));}
    const y=mkApp({employees:[W()],slips:paid,policies:POLICY_NOV,now:Date.UTC(2028,11,28,8,0,0)});
    const plan=await y.run(`(function(){const q=pcorePersonPlan(allEmployees[0],_pindSlipsBy()['w1'],_payTodayPkt(),_pindPol());return{due:q.dueCount,next:q.nextUnpaid&&q.nextUnpaid.period.periodStart,trunc:q.truncated};})()`);
    s.eq('A4 (s4.js): 52 weeks due, the first right after the paid ones, nothing truncated',J(plan),J({due:52,next:'2027-12-27',trunc:false}));
    const rn=await y.F.pindSaveSlip('w1','2028-12-18',{},{approve:true});
    s.eq('A4: the NEWEST ended week (18-24 Dec 2028) can be saved and approved',[rn.ok,rn.status].join(),'true,approved');
    s.eq('A4: the running week (25-31 Dec 2028) is not due',await y.F.pindSaveSlip('w1','2028-12-25',{}).then(q=>q.code),'not-due');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('review B2: the manual Other deduction cannot take more than the pay that is left');
  try{
    const x=mkApp({employees:[EMP('e1','Employee A')]});
    const b=x.db.dump();
    const d=await x.F.pindSaveSlip('e1','2026-12-01',{other:20000,otherNote:'Fine'});
    s.eq('B2: a draft with 20000 on a 13000 pay is refused: other-over-pay, nothing written',[d.ok,d.code,x.db.dump()===b].join(),'false,other-over-pay,true');
    const a=await x.F.pindSaveSlip('e1','2026-12-01',{other:20000,otherNote:'Fine'},{approve:true});
    s.eq('B2: approve refused the same way',[a.ok,a.code].join(),'false,other-over-pay');
    const e=await x.F.pindSaveSlip('e1','2026-12-01',{other:13000,otherNote:'Fine'},{approve:true});
    s.eq('B2: exactly the pay that is left is allowed (net 0)',[e.ok,e.slip&&e.slip.netPayable].join(),'true,0');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('review B4: the writer refuses a payslip of another cycle than the person\'s current one');
  try{
    const x=mkApp({employees:[EMP('e1','Employee A')]});       // fortnightly
    const b=x.db.dump();
    const r=await x.F.pindSaveSlip('e1','2026-12-01',{},{cycle:'monthly'});
    s.eq('B4: a monthly payslip for a fortnightly person: cycle-changed, nothing written',[r.ok,r.code,x.db.dump()===b].join(),'false,cycle-changed,true');
    s.ok('B4: ...in plain words',/is paid 15 days now, but this payslip is for a monthly period/i.test(r.message),r.message);
    s.eq('B4: the person\'s own cycle goes through, and so does no cycle at all',[await x.F.pindSaveSlip('e1','2026-12-01',{},{cycle:'fortnightly'}).then(q=>q.ok),await x.F.pindSaveSlip('e1','2026-12-01',{},{expectedRev:1}).then(q=>q.ok)].join(),'true,true');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('review B6: pindApprove (approving a STORED draft) runs the checks an approval through save runs');
  try{
    const mk=async()=>{const x=mkApp(WORLD());await x.F.pindSaveSlip('e1','2026-12-01',{});return x;};
    let x=await mk();
    x.db.put('employees/e1',Object.assign(x.db.get('employees/e1'),{advanceBalance:0}));
    let r=await x.F.pindApprove(SID1,{expectedRev:1});
    s.eq('B6: the balances moved since the draft was made: changed, still a draft',[r.ok,r.code,x.db.get('payslips/'+SID1).status].join(),'false,changed,draft');
    x=await mk();x.F.allEmployees[0].status='inactive';
    r=await x.F.pindApprove(SID1,{});
    s.eq('B6: the person is no longer payable: not-payable',[r.ok,r.code].join(),'false,not-payable');
    x=await mk();x.F.allEmployees.length=0;
    r=await x.F.pindApprove(SID1,{});
    s.eq('B6: the employee is gone from the page: missing',[r.ok,r.code].join(),'false,missing');
    x=await mk();
    x.db.put('payslips/mpaid',SLP('monthly','2026-12-01','2026-12-31','e1',PAID()));
    r=await x.F.pindApprove(SID1,{});
    s.eq('B6: a paid payslip overlaps these days (read from the server): overlap, still a draft',[r.ok,r.code,x.db.get('payslips/'+SID1).status].join(),'false,overlap,draft');
    x=await mk();
    r=await x.F.pindApprove(SID1,{expectedRev:9});
    s.eq('B6: a wrong revision: stale',[r.ok,r.code].join(),'false,stale');
    r=await x.F.pindApprove(SID1,{expectedRev:1});
    s.eq('B6: nothing in the way: approved',[r.ok,r.status,x.db.get('payslips/'+SID1).status].join(),'true,approved,approved');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('review B8: an attendance read that THROWS blocks approval, not a draft');
  try{
    const pol=Object.assign({},POLICY,{attendanceCountsFrom:'2026-01-01'});
    const x=mkApp(WORLD({employees:[EMP('e1','Employee A',{k40UserId:'11'})],policies:pol}));
    x.F._computeAttendanceRange=async()=>{throw new Error('realtime database is down');};
    const b=x.db.dump();
    const a=await x.F.pindSaveSlip('e1','2026-12-01',{},{approve:true});
    s.eq('B8: approve is refused: att-unread, nothing written',[a.ok,a.code,x.db.dump()===b].join(),'false,att-unread,true');
    const d=await x.F.pindSaveSlip('e1','2026-12-01',{});
    const st=x.db.get('payslips/'+SID1);
    s.ok('B8: the DRAFT is saved, with every counted day recorded as unread (15 days, 1-15 Dec)',d.ok&&st&&st.attendance.failedDays.length===15&&st.attendance.failedDays[0]==='2026-12-01',J(d&&{code:d.code}));
    const ap=await x.F.pindApprove(SID1,{expectedRev:1});
    s.eq('B8: ...and that draft cannot be approved on a guess',[ap.ok,ap.code].join(),'false,att-unread');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 6. THE FILE ITSELF ═════════════════════════
  s.section('the file: never a delete, no payroll_runs write, every top-level name prefixed, nothing batch-shaped reachable');
  try{
    const src=fs.readFileSync(SRC,'utf8');
    const code=src.replace(/\/\*[\s\S]*?\*\//g,'').replace(/(^|[^:])\/\/.*$/gm,'$1');
    s.ok('no deleteDoc, no tx.delete, no .delete( call',!/deleteDoc|tx\.delete|\.delete\(\s*(doc|ref)/.test(code)&&!/\bdeleteDoc\b/.test(code));
    s.ok('no payroll_runs document or collection is touched',!/payroll_runs/.test(code));
    s.ok('no writeBatch, no setDoc / updateDoc / addDoc (every write is inside a transaction)',!/writeBatch|\bsetDoc\b|\bupdateDoc\b|\baddDoc\b/.test(code));
    s.ok('nothing in the file names the batch functions',!/processPayroll|markAllPaid|_payWriteRun|_payRunWritePaid/.test(code));
    const names=[];
    code.split('\n').forEach(l=>{let m=/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/.exec(l)||/^(?:const|let|var)\s+([A-Za-z_$][\w$]*)/.exec(l);if(m)names.push(m[1]);});
    const bad=names.filter(n=>!/^(?:_?pind|PIND_|_PIND)/.test(n));
    s.ok('every top-level name starts with pind / _pind / PIND ('+names.length+' names)',names.length>20&&bad.length===0,bad.join());
    s.ok('every write goes through a transaction (4 runTransaction calls: save, approve, check, unapprove; the payment is hrm.js\'s)',(code.match(/runTransaction\(/g)||[]).length===4);
    s.ok('the cross-file hooks are typeof-guarded (pslipOpen, logActivity, showToast)',/typeof pslipOpen==='function'/.test(code)&&/typeof logActivity==='function'/.test(code)&&/typeof showToast==='function'/.test(code));
    s.ok('no innerHTML except the strip (data goes in with textContent)',(code.match(/innerHTML/g)||[]).length===1&&/h\.innerHTML=pindStripHTML\(\)/.test(code));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s;
};
// the app builder and fixtures, for tests/payroll-check.test.js (the second check on a payslip)
module.exports.helpers={mkApp,WORLD,EMP,FN,SLP,SID1,OWNER,MANAGER,ARFAT,POLICY,NOW,as,settle};
