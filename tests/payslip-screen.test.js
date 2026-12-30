/* ───────────────────────────────────────────────────────────
   The payslip screen (Dec 2026, Phase B, B3): js/payslip-screen.js, driven over the REAL js/hrm.js and js/payroll-core.js, the in-memory
   Firestore of tests/hrm-fake-db.js and tests/ph-dom.js's small real DOM. The clock is fixed: Thursday 2026-12-10, 13:00 in Pakistan.
   All people, ids and amounts are FAKE (this repo is public).

   The WRITERS (js/payroll-individual.js, written elsewhere) are SPIES in nearly every section: each records its arguments and
   simulates what the real one does (it calculates the document with the real pcoreComputeSlip and keeps allPayslips in step), so what is
   asserted is HOW THE SCREEN CALLS THEM and what it does with the answer. The last section loads the REAL writers instead and drives
   a preview all the way to a paid payslip over the fake database.

   Held here:
     · preview -> approve -> mark paid: the writer arguments (employee, period start, the five typed values, approve, expectedRev), the
       screen redrawn from what was stored, status chips, the buttons of each status
     · the Time block for ignored / partly / counted attendance: chips, counted and uncounted dates, tiles and deductions only where a
       day was counted, the unpaid-days field only for the days not counted and capped at their working days, attendance read ONLY for
       the counted days (an ignored window reads nothing)
     · the typed values are checked before any call: unpaid days over the cap / not in halves, a note required for unpaid days and for an
       "other" amount, a bad variable-loan amount; each leaves the writers untouched and says why
     · read-only: a worker's own slip (Print and Close only, no input, NO network read or write), a paid slip, a payslip paid outside
     · a stale balance warning that switches the inputs, Save and Approve off until Recalculate
     · failed attendance days switch Approve off (Save stays); a refusal from a writer is shown and the modal stays open
     · mark paid: the inline form's checks (future date, before the period, empty / too long "handed over by") and its single call
     · hostile names and notes appear as TEXT; the file's own shape (prefixes, no database write of its own, no dialogs)
   Guards were reverted one at a time in a scratch copy (PSLIP_SRC) and a named assertion watched failing (see the report).
   Not proven: real Firestore/SDK behaviour, a real screen or phone, the live data. ─────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const {loadApp,suite}=require('./harness');
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const domkit=require('./ph-dom');
const J=JSON.stringify;

const ROOT=path.join(__dirname,'..');
const SRC=process.env.PSLIP_SRC||path.join(ROOT,'js','payslip-screen.js');    // a scratch copy can be tested (the revert checks)
const NOW=Date.UTC(2026,11,10,8,0,0);   // Thu 2026-12-10 08:00 UTC = 13:00 PKT
const TODAY='2026-12-10';
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const MANAGER={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const ADVISOR={uid:'u5',name:'Manager Two',u:'arfat',role:'manager',email:'arfat@groovy.op'};
const WORKER={uid:'u4',name:'Worker One',u:'zed',role:'worker',email:'zed@groovy.op'};
const POLICY={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3};
const USERS=[{u:'afnan',name:'Owner One',role:'owner'},{u:'ammar',name:'Owner Two',role:'owner'},{u:'mustafa',name:'Manager One',role:'manager'}];

// Employee A: monthly, 26000 a month, 26 working days (1000 a day), an advance of 5000 and a loan of 8000 at 1000 a month
const EMP=(id,name,x)=>Object.assign({_id:id,id,name,username:'user-'+id,designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,
  status:'active',k40UserId:'11',payCycle:'monthly',advanceBalance:5000,loanBalance:8000,loanMonthlyDeduction:1000,purchasingDeduction:0},x||{});
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async n=>{for(let i=0;i<(n||30);i++)await tick();};

// Nov 2026 punches for k40 '11': present every Mon-Sat except the days in `skip`
function novDays(skip){
  const days={};
  for(let d=1;d<=30;d++){
    const k='2026-11-'+String(d).padStart(2,'0');
    if(new Date(Date.UTC(2026,10,d)).getUTCDay()===0)continue;
    if((skip||[]).indexOf(k)>=0)continue;
    days[k]={'11':{p1:{time:'09:00',type:'in',timestamp:k+'T09:00:00'}}};
  }
  return days;
}

/* A fresh app: the real js/hrm.js + js/payroll-core.js (+ the file under test) over a fresh fake Firestore and RTDB.
   o.employees / o.slips / o.loans seed BOTH the database and the page's memory. o.policy adds policy keys. o.real loads the REAL
   js/payroll-individual.js; otherwise the four writers are spies (see stubWriters). */
function mkApp(o){
  o=o||{};
  const strip=x=>{const c=clone(x);delete c._id;return c;};
  const seed={};
  const emps=clone(o.employees||[EMP('e1','Employee A')]);
  emps.forEach(e=>{seed['employees/'+e._id]=strip(e);});
  const slips=clone(o.slips||[]);
  slips.forEach(x=>{seed['payslips/'+(x._id||x.id)]=strip(x);});
  const loans=clone(o.loans||[]);
  loans.forEach(l=>{seed['loans/'+l._id]=strip(l);});
  let x;
  const base=hrmAllow(()=>x.app.ctx.session.u);
  const db=makeDb(seed,{allow:(op,p)=>base(op,p)});
  const rt=makeRtdb(o.days||{},{failDays:o.failDays});
  const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{
    Date:fixedDate(o.now||NOW),console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:Object.assign({},POLICY,o.policy||{}),allEmployees:emps,allPayrollRuns:[],
    allPayslips:slips.map(s=>Object.assign({},s,{_id:s._id||s.id})),allLoans:loans,allAdvances:[],allIncrementLogs:[],USER_DEFS:USERS,
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,_payrollMonth:'2026-12',
    hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',_icon:()=>'',auth:{currentUser:null},
    confirm:()=>{throw new Error('the screen must not use a native dialog');},prompt:()=>{throw new Error('the screen must not use a native dialog');}
  },o.globals||{});
  const app=loadApp({files:['js/hrm.js','js/payroll-core.js'],session:o.session||OWNER,currentPage:o.page||'dashboard',globals,payCheckGate:!!o.payCheckGate});
  if(o.real)vm.runInContext(fs.readFileSync(path.join(ROOT,'js','payroll-individual.js'),'utf8'),app.ctx,{filename:'payroll-individual.js'});
  vm.runInContext(fs.readFileSync(SRC,'utf8'),app.ctx,{filename:'payslip-screen.js'});
  const dom=domkit.install(app.ctx);
  const F=app.ctx;
  const calls={print:[],save:[],approve:[],unapprove:[],paid:[]};
  F.window.downloadPayslipPDF=(a,b)=>{calls.print.push([a,b]);};
  x={app,F,db,rt,dom,calls,
    st:()=>app.run('_pslipState'),
    modal:()=>dom.find('hrm-modal-back'),
    byId:id=>dom.find(id),
    text:id=>{const n=dom.find(id);return n?n.textContent:null;},
    btn:act=>{const m=dom.find('hrm-modal-back');return m?dom.all(m,n=>n.getAttribute&&n.getAttribute('data-act')===act)[0]||null:null;},
    acts:()=>{const m=dom.find('hrm-modal-back');return m?dom.all(m,n=>n.getAttribute&&n.getAttribute('data-act')).map(n=>n.getAttribute('data-act')):[];},
    html:()=>{const m=dom.find('hrm-modal-back');return m?domkit.toHtml(m):'';},
    all:()=>{const m=dom.find('hrm-modal-back');return m?m.textContent:'';},
    open:async opts=>{const r=await F.pslipOpen(opts);await settle();return r;},
    click:async act=>{const b=x.btn(act);if(!b)throw new Error('no button '+act);dom.click(b);await settle();},
    type:async(id,v)=>{const n=dom.find(id);if(!n)throw new Error('no field '+id);n.value=String(v);dom.dispatch(n,'input');await settle(2);},
    money:n=>F._hrmFmtPKR(n),
    toasts:()=>app.state.toasts
  };
  if(!o.real)stubWriters(x,o);
  return x;
}

/* The writers as spies. Each records its call and simulates the real writer on this page's memory: a save calculates the document with
   the real pcoreComputeSlip (attendance as x.simAtt, none by default) and stores it with rev + 1; approve / unapprove / paid move the
   status. x.fail = {save:{...},approve:{...},...} makes that writer answer a refusal instead. */
function stubWriters(x,o){
  const F=x.F,calls=x.calls;
  x.fail={};
  const mem=id=>F.allPayslips.find(s=>s._id===id);
  F.pindSaveSlip=async(empId,periodStart,input,opts)=>{
    calls.save.push({empId,periodStart,input:clone(input),opts:clone(opts)});
    if(x.fail.save)return x.fail.save;
    const emp=F.allEmployees.find(e=>e._id===empId),period=F._payPeriodOf(F._payCycleOf(emp),periodStart);
    const ex=F.allPayslips.find(s=>s.employeeId===empId&&F._paySamePeriod(F._payDocPeriod(s),period));
    const id=ex?ex._id:F._paySlipId(F._payRunId(period),empId);
    const doc=Object.assign({},F.pcoreComputeSlip(emp,x.simAtt||null,F.pcorePolicy(F.hrmPolicies),period,input,{today:TODAY,loans:F.allLoans,user:{u:F.session.u,name:F.session.name},now:NOW,
      rev:(ex&&ex.rev||0)+1,existing:ex?Object.assign({},ex):null,slipId:id}));
    if(opts.approve){doc.status='approved';doc.approvedBy=F.session.u;doc.approvedByName=F.session.name;doc.approvedAt=NOW;}
    const rec=Object.assign({},doc,{_id:id});
    const i=F.allPayslips.findIndex(s=>s._id===id);if(i>=0)F.allPayslips[i]=rec;else F.allPayslips.push(rec);
    return{ok:true,code:'ok',message:'Saved.',id,rev:doc.rev,status:doc.status,slip:doc};
  };
  F.pindApprove=async(id,opts)=>{calls.approve.push({id,opts:clone(opts)});return x.fail.approve||{ok:false,code:'failed',message:'not used by the screen'};};
  F.pindUnapprove=async(id,opts)=>{
    calls.unapprove.push({id,opts:clone(opts)});
    if(x.fail.unapprove)return x.fail.unapprove;
    const m=mem(id);Object.assign(m,{status:'draft',approvedBy:null,approvedByName:null,approvedAt:null,rev:(m.rev||0)+1});
    return{ok:true,code:'ok',message:'Back to a draft.',id,rev:m.rev,status:'draft'};
  };
  F.pindMarkPaid=async(id,opts)=>{
    calls.paid.push({id,opts:clone(opts)});
    if(x.fail.paid)return x.fail.paid;
    const m=mem(id);Object.assign(m,{status:'paid',paidOn:opts.paidOn,paidBy:F.session.name,paidAt:NOW,handedOverBy:opts.handedOverBy,applied:{at:NOW,by:F.session.u,advance:m.advanceDeduction,loan:m.loanDeduction}});
    return{ok:true,code:'ok',message:'Paid.',id,slip:m,notes:[]};
  };
}

// a stored payslip built by the REAL core (so its shape is the real one): employee, period, typed input, status and the attendance it was made with
function stored(x,empId,periodStart,input,status,att,extra){
  const F=x.F,emp=F.allEmployees.find(e=>e._id===empId),period=F._payPeriodOf(F._payCycleOf(emp),periodStart);
  const id=F._paySlipId(F._payRunId(period),empId);
  const doc=Object.assign({},F.pcoreComputeSlip(Object.assign({},emp,{provisional:true}),att||null,F.pcorePolicy(F.hrmPolicies),period,input||{},
    {today:TODAY,loans:F.allLoans,user:{u:'afnan',name:'Owner One'},now:NOW,rev:1,slipId:id}));
  if(status==='approved'){doc.status='approved';doc.approvedBy='afnan';doc.approvedByName='Owner One';doc.approvedAt=NOW;}
  if(status==='paid'){Object.assign(doc,{status:'paid',paidOn:'2026-12-07',paidBy:'Owner One',paidAt:NOW,handedOverBy:'Cashier One',applied:{at:NOW,by:'afnan',advance:doc.advanceDeduction,loan:doc.loanDeduction}});}
  Object.assign(doc,extra||{});            // the caller's fields win, also over the ones a paid / approved status sets
  const rec=Object.assign({},doc,{_id:id});
  F.allPayslips.push(rec);
  x.db.put('payslips/'+id,doc);
  return rec;
}

module.exports=async function(){
  const s=suite('payslip-screen');
  const NOV='2026-11-01';
  const ALL=pol=>Object.assign({},POLICY,pol||{});
  const COUNTED=ALL({attendanceCountsFrom:'2026-11-01'}),PARTLY=ALL({attendanceCountsFrom:'2026-11-16'}),IGNORED=ALL({attendanceCountsFrom:''});

  // ═════════════════════ 1. PREVIEW -> APPROVE -> MARK PAID ═════════════════════
  s.section('preview -> approve -> mark paid: what the screen sends and how it redraws');
  try{
    const x=mkApp({policy:IGNORED});
    const opened=await x.open({employeeId:'e1',periodStart:NOV});
    s.ok('a preview opens (no slip stored for Employee A / Nov 2026)',opened===true&&!!x.modal());
    s.eq('status chip says Preview',x.text('ps-status'),'Preview');
    s.eq('the header names the person, designation and period',[x.all().indexOf('Employee A')>=0,x.all().indexOf('Tester')>=0,x.text('ps-period')].join(),'true,true,November 2026');
    s.eq('cycle and pay day (the 5th of the next month)',[x.text('ps-cycle'),x.text('ps-payday')].join(' | '),'Pay cycle: Monthly | Pay day: 5 Dec 2026 (overdue)');
    s.eq('Print is not offered for a preview (nothing is stored)',x.acts().join(),'save,approve,recalc,close');
    s.ok('a preview note says nothing is saved yet',/nothing is saved/.test(x.text('ps-preview-note')||''));
    s.eq('net = 26000 - advance 5000 - loan 1000 (the money of pcoreComputeSlip)',x.text('ps-net'),x.money(20000));
    s.eq('no attendance was read for an ignored window',x.rt.reads.length,0);
    // typed values: 2 unpaid days with a note and an "other" amount with a note
    await x.type('pslip-unpaid-days','2');
    s.ok('a missing note is flagged at once, and no writer was called',/why these days are unpaid/i.test(x.text('ps-problems')||'')&&x.calls.save.length===0);
    await x.type('pslip-unpaid-note','Left early, two days');
    await x.type('pslip-other-amount','500');
    await x.type('pslip-other-note','Uniform');
    s.ok('no problems left',x.byId('ps-problems')===null);
    s.eq('the figures follow the typed values: 26000 - 2000 unpaid - 5000 - 1000 - 500 = 17500',x.text('ps-net'),x.money(17500));
    await x.click('approve');
    s.eq('Approve = ONE call of pindSaveSlip, nothing else',[x.calls.save.length,x.calls.approve.length,x.calls.unapprove.length,x.calls.paid.length].join(),'1,0,0,0');
    const c=x.calls.save[0];
    s.eq('arguments: employee id, the period start',[c.empId,c.periodStart].join(),'e1,2026-11-01');
    s.eq('the typed input: exactly five keys, numbers as numbers, a blank loan box is blank (not entered, review A3)',J(c.input),J({manualDays:2,manualNote:'Left early, two days',other:500,otherNote:'Uniform',loanDeduction:''}));
    s.eq('options: approve true, expectedRev 0 (nothing was stored), the payslip\'s own cycle, and the figures that were on screen (net 17500)',
      J(Object.assign({},c.opts,{seen:undefined}))+'|'+(c.opts.seen&&c.opts.seen.netPayable)+'|'+(c.opts.seen&&c.opts.seen.manualDeduction),J({approve:true,expectedRev:0,cycle:'monthly'})+'|17500|2000');
    s.eq('the screen is redrawn from the stored payslip: chip Approved',x.text('ps-status'),'Approved');
    s.eq('approved: Unapprove, Check slip and Mark paid, no Save / Approve / Recalculate',x.acts().join(),'unapprove,check,markpaid,print,close');
    s.ok('the approver is named',/Approved by Owner One/.test(x.all()));
    s.eq('the stored net is shown',x.text('ps-net'),x.money(17500));
    s.ok('inputs are gone once approved',x.byId('pslip-unpaid-days')===null&&x.byId('pslip-other-amount')===null);

    // Mark paid: one small form, no call until it validates
    await x.click('markpaid');
    s.ok('the inline form opens with today (PKT) and the signed-in name',!!x.byId('pslip-paidform')&&x.byId('pslip-paid-on').value===TODAY&&x.byId('pslip-handed-by').value==='Owner One');
    s.eq('opening the form calls nothing',x.calls.paid.length,0);
    x.byId('pslip-paid-on').value='2026-12-09';x.byId('pslip-handed-by').value='  Cashier One ';
    await x.click('paid-confirm');
    s.eq('Mark paid = ONE call of pindMarkPaid with the cleaned values',x.calls.paid.length+':'+J(x.calls.paid[0].opts),'1:'+J({paidOn:'2026-12-09',handedOverBy:'Cashier One'}));
    s.eq('the slip id passed is the stored one',x.calls.paid[0].id,'monthly_2026-11-01_e1');
    s.eq('paid: chip Paid, only Print and Close',[x.text('ps-status'),x.acts().join()].join(' | '),'Paid | print,close');
    s.ok('"Paid on … by … · handed over by …" is shown',/Paid on 2026-12-09 by Owner One · handed over by Cashier One/.test(x.all()));
    s.ok('a success toast was shown',x.toasts().some(t=>/marked paid/.test(t)));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════ 2. SAVE DRAFT, UNAPPROVE, RECALCULATE ═════════════════════
  s.section('save draft, unapprove, recalculate: the calls and what follows');
  try{
    const x=mkApp({policy:IGNORED});
    await x.open({employeeId:'e1',periodStart:NOV});
    await x.click('save');
    s.eq('Save draft = pindSaveSlip with approve false',J(x.calls.save[0].opts),J({approve:false,expectedRev:0,cycle:'monthly'}));
    s.eq('the screen shows the stored draft: chip Draft, still editable',[x.text('ps-status'),x.acts().join(),!!x.byId('pslip-other-amount')].join(' | '),'Draft | save,approve,recalc,print,close | true');
    await x.type('pslip-other-amount','300');await x.type('pslip-other-note','Fine');
    await x.click('approve');
    s.eq('a stored draft is saved + approved with ITS rev as expectedRev (1)',J(Object.assign({},x.calls.save[1].opts,{seen:undefined})),J({approve:true,expectedRev:1,cycle:'monthly'}));
    s.eq('approved now',x.text('ps-status'),'Approved');
    await x.click('unapprove');
    s.eq('Unapprove = pindUnapprove(slip id, expectedRev = its rev 2)',J(x.calls.unapprove[0]),J({id:'monthly_2026-11-01_e1',opts:{expectedRev:2}}));
    s.eq('back to a draft with the form open again',[x.text('ps-status'),x.acts().join()].join(' | '),'Draft | save,approve,recalc,print,close');
    s.eq('the typed other amount survived the round trip',[x.byId('pslip-other-amount').value,x.byId('pslip-other-note').value].join('|'),'300|Fine');
    // Recalculate re-reads from the current employee and keeps what was typed
    const e=x.F.allEmployees[0];e.advanceBalance=1000;
    await x.click('recalc');
    s.ok('Recalculate says it did not save',/Press Save draft to keep it/.test(x.text('pslip-msg')||''));
    s.eq('Recalculate calls no writer',x.calls.save.length,2);
    s.eq('the advance now follows the CURRENT balance (1000): 26000 - 1000 - 1000 - 300 = 23700',x.text('ps-net'),x.money(23700));
    s.eq('typed values kept after Recalculate',x.byId('pslip-other-amount').value,'300');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════ 3. THE TIME BLOCK ═════════════════════
  s.section('Time block: ignored / partly / counted attendance');
  try{
    // IGNORED: nothing counted, a field for the whole period (25 working days: Nov has 5 Sundays)
    let x=mkApp({policy:IGNORED,days:novDays(['2026-11-05','2026-11-06'])});
    await x.open({employeeId:'e1',periodStart:NOV});
    s.eq('ignored: chip',x.text('ps-time-chip'),'Attendance not counted');
    s.ok('ignored: the uncounted dates are the whole month',/Days not counted: 1 Nov 2026 – 30 Nov 2026/.test(x.all()));
    s.ok('ignored: no tiles, no absent deduction',x.dom.byClass(x.modal(),'pslip-tile').length===0&&!/Absent deduction/.test(x.all()));
    s.eq('ignored: the field is capped at the 25 working days',[x.byId('pslip-unpaid-days').getAttribute('max'),x.byId('pslip-unpaid-days').getAttribute('step'),x.byId('pslip-unpaid-days').getAttribute('min')].join(),'25,0.5,0');
    s.eq('ignored: ZERO attendance reads',x.rt.reads.length,0);

    // COUNTED: attendance from the first day; 2 absent days (5 and 6 Nov) -> 2 x 1000
    x=mkApp({policy:COUNTED,days:novDays(['2026-11-05','2026-11-06'])});
    await x.open({employeeId:'e1',periodStart:NOV});
    s.eq('counted: chip',x.text('ps-time-chip'),'Attendance counted');
    s.ok('counted: the counted dates are the whole month',/Counted days: 1 Nov 2026 – 30 Nov 2026/.test(x.all()));
    const tiles=x.dom.byClass(x.modal(),'pslip-tile').map(t=>t.textContent);
    s.eq('counted: tiles Present 23 (25 working days - 2 absent) / Late 0 / Late→Abs 0 / Absent 2',tiles.join(' | '),'23Present | 0Late | 0Late→Abs | 2Absent');
    s.ok('counted: the absent deduction line is 2 days x PKR 1,000 = 2000',x.all().indexOf('Absent deduction (2 days × '+x.money(1000)+')')>=0&&x.all().indexOf('- '+x.money(2000))>=0);
    s.eq('counted: there is NO unpaid-days field (every day was counted)',[x.byId('pslip-unpaid-days'),x.byId('pslip-unpaid-note')].join(),',');
    s.eq('counted: net = 26000 - 2000 - 5000 - 1000',x.text('ps-net'),x.money(18000));
    s.eq('counted: attendance was read once per counted day (30 days)',x.rt.reads.length,30);

    // PARTLY: counted from 16 Nov: counted 16-30, uncounted 1-15 (12 working days: Sundays 1, 8, 15)
    // a day nobody punched (two people on the clock): the machine was off, or a holiday nobody entered
    const TWO=[EMP('e1','Employee A'),EMP('e2','Employee B',{k40UserId:'12'})],both=novDays(['2026-11-20']);
    both['2026-11-06']={'12':both['2026-11-06']['11']};
    x=mkApp({policy:COUNTED,days:both,employees:TWO});
    await x.open({employeeId:'e1',periodStart:'2026-11-01'});
    s.ok('a day with no punch from anybody is named before approval',/Nobody at all has a punch on .*20.*Was the machine off/.test(x.text('ps-nopunch')||''),x.text('ps-nopunch'));
    s.eq('a warning only: the absences are counted as before (6 and 20 Nov)',x.st().att.absent,2);
    await x.click('save');const kept=x.F.allPayslips[0];
    await x.open({slipId:kept._id});
    s.ok('a stored draft says it too',/20/.test(x.text('ps-nopunch')||''),x.st().kind+' '+x.text('ps-nopunch'));
    x=mkApp({policy:COUNTED,days:novDays()});
    await x.open({employeeId:'e1',periodStart:'2026-11-01'});
    s.eq('punches on every working day: no warning',x.text('ps-nopunch'),null);
    x=mkApp({policy:PARTLY,days:novDays(['2026-11-17'])});
    await x.open({employeeId:'e1',periodStart:NOV});
    s.eq('partly: chip names the day it counts from',x.text('ps-time-chip'),'Attendance counted from 16 Nov 2026');
    s.ok('partly: both ranges are said',/Counted days: 16 Nov 2026 – 30 Nov 2026/.test(x.all())&&/Days not counted: 1 Nov 2026 – 15 Nov 2026/.test(x.all()));
    s.eq('partly: only the counted days were read (15 reads, 16 Nov first, 30 Nov last)',x.rt.reads.length+':'+x.rt.reads[0]+':'+x.rt.reads[x.rt.reads.length-1],'15:attendance/2026-11-16:attendance/2026-11-30');
    s.eq('partly: tiles show the counted half only (Absent 1: the 17th)',x.dom.byClass(x.modal(),'pslip-tile').map(t=>t.textContent).join(' | '),'12Present | 0Late | 0Late→Abs | 1Absent');
    s.eq('partly: the field is capped at the 12 working days of the uncounted half',x.byId('pslip-unpaid-days').getAttribute('max'),'12');
    await x.type('pslip-unpaid-days','1.5');await x.type('pslip-unpaid-note','Sick');
    s.eq('partly: 1.5 unpaid days x 1000 = 1500 and 1 absent day = 1000 -> net 26000-1500-1000-5000-1000',x.text('ps-net'),x.money(17500));
    s.ok('partly: the unpaid line is shown',x.all().indexOf('Unpaid days (1.5 × '+x.money(1000)+')')>=0);

    // a person the clock does not track: nothing is read, no absences
    x=mkApp({policy:COUNTED,employees:[EMP('e1','Employee A',{k40UserId:''})]});
    await x.open({employeeId:'e1',periodStart:NOV});
    s.ok('untracked: no read, said on screen',x.rt.reads.length===0&&/Not tracked by the clock/.test(x.all()));

    // the 15th rule: a 1-15 slip for a 15-day person on the 15th does not count the 15th
    x=mkApp({policy:COUNTED,employees:[EMP('e1','Employee A',{payCycle:'fortnightly'})],now:Date.UTC(2026,11,15,8,0,0)});
    await x.open({employeeId:'e1',periodStart:'2026-12-01'});
    s.ok('the 15th: counted dates end on the 14th',/Counted days: 1 Dec 2026 – 14 Dec 2026/.test(x.all()),x.all().slice(0,300));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════ 4. TYPED VALUES ARE CHECKED BEFORE ANY CALL ═════════════════════
  s.section('typed values: caps, halves and required notes stop the call');
  try{
    const x=mkApp({policy:PARTLY});          // 12 working days not counted
    await x.open({employeeId:'e1',periodStart:NOV});
    const attempt=async(label,fields,expect)=>{
      for(const k of Object.keys(fields))await x.type(k,fields[k]);
      const before=x.calls.save.length;
      await x.click('save');
      s.ok(label+': no writer call',x.calls.save.length===before);
      s.ok(label+': says why ('+expect+')',expect.test(x.text('pslip-msg')||''),J(x.text('pslip-msg')));
    };
    await attempt('13 unpaid days (cap 12)',{'pslip-unpaid-days':'13','pslip-unpaid-note':'x'},/cannot be more than the 12 working day/);
    await attempt('1.3 days (halves only)',{'pslip-unpaid-days':'1.3','pslip-unpaid-note':'x'},/halves/);
    await attempt('-1 days',{'pslip-unpaid-days':'-1'},/0 or more/);
    await attempt('unpaid days with no note',{'pslip-unpaid-days':'2','pslip-unpaid-note':'   '},/Say why these days are unpaid/);
    await attempt('an other amount with no note',{'pslip-unpaid-days':'0','pslip-unpaid-note':'','pslip-other-amount':'400','pslip-other-note':''},/Say what the other deduction is for/);
    await attempt('a negative other amount',{'pslip-other-amount':'-5','pslip-other-note':'x'},/Other deduction must be 0 or more/);
    await x.type('pslip-other-amount','0');
    // approve takes the same road
    await x.type('pslip-unpaid-days','2');await x.type('pslip-unpaid-note','');
    const n0=x.calls.save.length;
    await x.click('approve');
    s.ok('Approve with a missing note: no writer call, the reason is shown',x.calls.save.length===n0&&/Say why these days are unpaid/.test(x.text('pslip-msg')));
    await x.type('pslip-unpaid-note','Sick');
    await x.click('save');
    s.eq('with the note the same Save goes through: 1 call with halves kept as typed',x.calls.save.length+':'+x.calls.save[x.calls.save.length-1].input.manualDays,(n0+1)+':2');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('a variable loan: the installment is typed on the screen');
  try{
    const x=mkApp({policy:IGNORED,employees:[EMP('e1','Employee A',{loanBalance:8000,loanMonthlyDeduction:0,advanceBalance:0})]});
    await x.open({employeeId:'e1',periodStart:NOV});
    s.ok('variable loan: the flag and the input are there',/variable: enter it below/.test(x.text('ps-variable-flag')||'')&&!!x.byId('pslip-loan-typed'));
    s.eq('nothing typed: net = the whole 26000',x.text('ps-net'),x.money(26000));
    await x.type('pslip-loan-typed','2500');
    s.eq('typed 2500: the loan line and the net follow',[x.text('ps-loan-sum'),x.text('ps-net')].join(' | '),'Loan- '+x.money(2500)+' | '+x.money(23500));
    await x.type('pslip-loan-typed','abc');
    await x.click('save');
    s.ok('a non-number installment is refused before any call',x.calls.save.length===0&&/installment must be 0 or more|0 or more/.test(x.text('pslip-msg')||''),J(x.text('pslip-msg')));
    await x.type('pslip-loan-typed','2500');
    await x.click('save');
    s.eq('the typed installment goes in the loanDeduction key',x.calls.save[0].input.loanDeduction,2500);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════ 5. THE DEDUCTION DETAILS ═════════════════════
  s.section('deductions: advance / loan / purchases / other as collapsed details with the amounts');
  try{
    const x=mkApp({policy:IGNORED,employees:[EMP('e1','Employee A',{purchasingDeduction:700,advanceBalance:5000,loanBalance:3500,loanMonthlyDeduction:1000})]});
    await x.open({employeeId:'e1',periodStart:NOV});
    const det=['ps-advance','ps-loan','ps-purchases','ps-other'].map(id=>x.byId(id));
    s.ok('four <details>, none open by default',det.every(d=>d&&d.tagName==='DETAILS'&&!d.open&&d.getAttribute('open')===null));
    s.eq('the summaries carry the amounts',['ps-advance-sum','ps-loan-sum','ps-purchases-sum','ps-other-sum'].map(i=>x.text(i)).join(' | '),['Advance- '+x.money(5000),'Loan- '+x.money(1000),'Purchases- '+x.money(700),'Other- '+x.money(0)].join(' | '));
    const adv=x.text('ps-advance'),loan=x.text('ps-loan'),pur=x.text('ps-purchases');
    s.ok('advance: before 5000, deducted 5000, after 0, nothing carried',adv.indexOf('Balance before'+x.money(5000))>=0&&adv.indexOf('Balance after'+x.money(0))>=0&&adv.indexOf('Carried')<0,adv);
    s.ok('loan: installment 1000, before 3500, after 2500, months left 3 (ceil(2500/1000)), tagged legacy only with a loan record',loan.indexOf('Installment'+x.money(1000))>=0&&loan.indexOf('Balance before'+x.money(3500))>=0&&loan.indexOf('Balance after'+x.money(2500))>=0&&loan.indexOf('Months left3')>=0,loan);
    s.ok('purchases: the flat line and the text that itemised purchases come later',pur.indexOf('Flat purchasing deduction')>=0&&pur.indexOf(x.money(700))>=0&&pur.indexOf('Itemised purchases arrive with the purchases module.')>=0,pur);
    // a carried advance: an advance bigger than the pay left
    const y=mkApp({policy:IGNORED,employees:[EMP('e1','Employee A',{advanceBalance:40000,loanBalance:0,loanMonthlyDeduction:0})]});
    await y.open({employeeId:'e1',periodStart:NOV});
    s.ok('an advance bigger than the pay: 26000 is taken, 14000 is carried to the next payslip',y.text('ps-advance').indexOf('Carried to the next payslip'+y.money(14000))>=0,y.text('ps-advance'));
    // the legacy tag: an active loan record on a payslip makes the flag
    const z=mkApp({policy:IGNORED,loans:[{_id:'l1',employeeId:'e1',status:'active',totalAmount:8000,remainingBalance:8000}]});
    await z.open({employeeId:'e1',periodStart:NOV});
    s.ok('"legacy loan" shows when every active loan record has no calculated-installment fields',!!z.byId('ps-legacy-loan')&&z.text('ps-legacy-loan')==='legacy loan');
    const w=mkApp({policy:IGNORED,loans:[{_id:'l1',employeeId:'e1',status:'active',totalAmount:8000,remainingBalance:8000,calcInstallment:900}]});
    await w.open({employeeId:'e1',periodStart:NOV});
    s.ok('a loan with a calculated installment is not tagged',w.byId('ps-legacy-loan')===null);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════ 6. READ-ONLY VIEWS ═════════════════════
  s.section('a worker opening their own slip: Print and Close only, nothing is read or written');
  try{
    const probe=async(kind,label)=>{
      const x=mkApp({session:WORKER,policy:IGNORED});
      const slip=stored(x,'e1',NOV,{manualDays:0},kind==='draft'?'draft':kind,null);
      x.db.log.writes.length=0;x.db.log.plain.length=0;
      let reads=0;const gd=x.F.getDocs,gdoc=x.F.getDoc;
      x.F.getDocs=async(...a)=>{reads++;return gd(...a);};x.F.getDoc=async(...a)=>{reads++;return gdoc(...a);};
      await x.open({slipId:slip._id,employeeId:'e1'});
      s.ok(label+': the screen opens',!!x.modal()&&x.text('ps-status')===PSTAT[kind]);
      s.eq(label+': only Print and Close',x.acts().join(),'print,close');
      s.ok(label+': no input, no writer button',x.dom.all(x.modal(),n=>n.tagName==='INPUT').length===0&&!x.btn('save')&&!x.btn('approve')&&!x.btn('markpaid')&&!x.btn('unapprove')&&!x.btn('recalc'));
      s.ok(label+': no database or attendance read, no write, no writer call',reads===0&&x.rt.reads.length===0&&x.db.log.writes.length===0&&x.db.log.plain.length===0&&x.calls.save.length+x.calls.approve.length+x.calls.unapprove.length+x.calls.paid.length===0);
      s.ok(label+': the figures are still there',x.text('ps-net')===x.money(slip.netPayable)&&!!x.byId('ps-advance'));
      {const st=x.st();await x.F._pslipSave(st,false);await x.F._pslipSave(st,true);await x.F._pslipUnapprove(st);await x.F._pslipConfirmPaid(st);await x.F._pslipRecalc(st);await settle();
       s.ok(label+': the handlers called directly reach no writer and no database',x.calls.save.length+x.calls.approve.length+x.calls.unapprove.length+x.calls.paid.length===0&&x.db.log.writes.length===0&&x.db.log.plain.length===0);}
      await x.click('print');
      s.eq(label+': Print passes the slip id and the employee id',J(x.calls.print),J([[slip._id,'e1']]));
      return x;
    };
    const PSTAT={draft:'Draft',approved:'Approved',paid:'Paid'};
    await probe('draft','worker / draft');
    await probe('approved','worker / approved');
    const px=await probe('paid','worker / paid');
    s.ok('worker / paid: the "paid on … handed over by …" line',/Paid on 2026-12-07 by Owner One · handed over by Cashier One/.test(px.all()));
    // a non-manager manager-role (Arfat) is read-only too
    const a=mkApp({session:ADVISOR,policy:IGNORED});const sl=stored(a,'e1',NOV,{},'draft',null);
    await a.open({slipId:sl._id,employeeId:'e1'});
    s.eq('Arfat (manager role, not on the payslip list): read-only',a.acts().join(),'print,close');
    // no slip at all for a non-manager: refused, not a preview
    const b=mkApp({session:WORKER,policy:IGNORED});
    const r=await b.open({employeeId:'e1',periodStart:NOV});
    s.ok('a worker cannot open a preview: toast, no modal, no read',r===false&&!b.modal()&&b.toasts().indexOf('Payslip not found.')>=0&&b.rt.reads.length===0);
    // a missing slip id
    const c=mkApp({policy:IGNORED});
    s.ok('an unknown slip id: "Payslip not found."',(await c.open({slipId:'nope',employeeId:'e1'}))===false&&c.toasts().indexOf('Payslip not found.')>=0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('a paid payslip, and one paid outside the app: read-only for everyone');
  try{
    const x=mkApp({policy:IGNORED});
    const slip=stored(x,'e1',NOV,{},'paid',null);
    await x.open({slipId:slip._id,employeeId:'e1'});
    s.eq('an owner sees a paid payslip with Print and Close only',[x.text('ps-status'),x.acts().join(),x.dom.all(x.modal(),n=>n.tagName==='INPUT').length].join(' | '),'Paid | print,close | 0');
    // the handlers themselves refuse: a paid / outside slip and a worker never reach a writer, even when the function is called directly
    const callAll=async z=>{const st=z.st();await z.F._pslipSave(st,false);await z.F._pslipSave(st,true);await z.F._pslipUnapprove(st);await z.F._pslipConfirmPaid(st);await z.F._pslipRecalc(st);await settle();
      return z.calls.save.length+z.calls.approve.length+z.calls.unapprove.length+z.calls.paid.length;};
    s.eq('paid: Save / Approve / Unapprove / Mark paid called directly reach no writer',await callAll(x),0);
    s.ok('the "applied when paid" block is there',x.dom.byClass(x.modal(),'pslip-applied').some(n=>/ps-applied/.test(n.innerHTML||'')),'');
    // outside
    const y=mkApp({policy:IGNORED});
    const out=stored(y,'e1',NOV,{},'paid',null,{paidExternally:true,paidVia:'outside',paidBy:'Owner One',paidOn:'2026-11-30',notes:'Cash at the gate',
      presentDays:null,lateDays:null,lateAbsentEquivalent:null,effectiveAbsentDays:null,actualAbsentDays:null,dailyRate:null,attendance:null,deductionDetail:null,handedOverBy:undefined});
    await y.open({slipId:out._id,employeeId:'e1'});
    s.eq('outside: chip',y.text('ps-status'),'Paid outside the app');
    s.ok('outside: the line with the day, who recorded it and the note',/Paid outside the app on 2026-11-30 · recorded by Owner One/.test(y.text('ps-outside')||'')&&/Cash at the gate/.test(y.text('ps-outside')||''));
    s.eq('outside: the attendance tiles are dashes, not zeros',y.dom.byClass(y.modal(),'pslip-tile').map(t=>t.textContent.replace(/(Present|Late→Abs|Late|Absent)/,'')).join(','),'—,—,—,—');
    s.eq('outside: the handlers called directly reach no writer',await callAll(y),0);
    s.ok('outside: read-only (Print and Close, no input)',y.acts().join()==='print,close'&&y.dom.all(y.modal(),n=>n.tagName==='INPUT').length===0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════ 7. STALE BALANCES ═════════════════════
  s.section('balances changed since the payslip was made: warn, switch the figures off, Recalculate fixes it');
  try{
    const x=mkApp({policy:IGNORED});
    const slip=stored(x,'e1',NOV,{},'draft',null);          // made with advance 5000 / loan 8000
    await x.open({slipId:slip._id,employeeId:'e1'});
    s.ok('nothing changed: no warning, inputs on',x.byId('ps-stale')===null&&x.byId('pslip-other-amount').disabled===false&&x.btn('approve').disabled===false);
    x.F.allEmployees[0].advanceBalance=3000;            // the advance was paid down since
    await x.open({slipId:slip._id,employeeId:'e1'});
    s.eq('the warning, in the owner\'s words',x.text('ps-stale'),'Balances changed since this payslip was made. Recalculate.');
    s.ok('Save, Approve and every input are OFF; Recalculate, Print and Close are on',x.btn('save').disabled===true&&x.btn('approve').disabled===true&&x.byId('pslip-other-amount').disabled===true&&x.byId('pslip-unpaid-days').disabled===true&&x.btn('recalc').disabled===false);
    await x.click('approve');
    s.eq('a click on Approve while stale calls nothing',x.calls.save.length,0);
    s.eq('the figures on screen are still the stored ones (no auto change): advance 5000',x.text('ps-advance-sum'),'Advance- '+x.money(5000));
    await x.click('recalc');
    s.ok('after Recalculate: the warning is gone, the inputs are back, the advance follows the balance (3000)',x.byId('ps-stale')===null&&x.byId('pslip-other-amount').disabled===false&&x.btn('approve').disabled===false&&x.text('ps-advance-sum')==='Advance- '+x.money(3000));
    // an approved slip
    const y=mkApp({policy:IGNORED});
    const ap=stored(y,'e1',NOV,{},'approved',null);
    y.F.allEmployees[0].loanBalance=7000;
    await y.open({slipId:ap._id,employeeId:'e1'});
    s.ok('approved + stale: warns (Unapprove first) and offers no Recalculate',/Balances changed since this payslip was made. Unapprove it, then Recalculate\./.test(y.text('ps-stale')||'')&&y.acts().indexOf('recalc')<0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════ 7b. THE SECOND CHECK ═════════════════════
  s.section('second check: Check slip and Mark paid on an approved payslip (the gate switched ON)');
  try{
    const MGR={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
    // approved by mustafa, looked at by afnan (OWNER): Check slip is on, Mark paid is off until it is checked
    const x=mkApp({policy:IGNORED,real:true,payCheckGate:true});
    const sl=stored(x,'e1',NOV,{},'approved',null,{approvedBy:'mustafa',approvedByName:'Manager One',createdVia:'individual'});
    await x.open({slipId:sl._id,employeeId:'e1'});
    s.eq('buttons: unapprove, check, markpaid, print, close',x.acts().join(),'unapprove,check,markpaid,print,close');
    s.eq('Check slip on, Mark paid ON (CHANGED: it was off; now a reason opens the way) with its hint',[x.btn('check').disabled,x.btn('markpaid').disabled,x.btn('markpaid').title].join('|'),'false|false|Not checked: a reason is needed to pay it anyway');
    s.eq('the screen says it is waiting',x.text('ps-check-info'),'Waiting for check');
    await x.click('check');
    s.eq('after Check slip: checked by the owner, the check button is gone, Mark paid is on',[x.text('ps-check-info').indexOf('Checked by Owner One')===0,x.acts().indexOf('check')<0,x.btn('markpaid').disabled].join(),'true,true,false');
    s.eq('the database holds the check',[x.db.get('payslips/'+sl._id).checkedBy,x.db.get('payslips/'+sl._id).checkedNet].join(),'afnan,'+sl.netPayable);
    // Mustafa sees Check slip greyed with the reason
    const y=mkApp({policy:IGNORED,real:true,payCheckGate:true,session:MGR});
    const sy=stored(y,'e1',NOV,{},'approved',null,{approvedBy:'mustafa',approvedByName:'Manager One',createdVia:'individual'});
    await y.open({slipId:sy._id,employeeId:'e1'});
    s.eq('Mustafa: Check slip off ("Someone else must check this."), Mark paid ON (CHANGED: was off)',[y.btn('check').disabled,y.btn('check').title,y.btn('markpaid').disabled].join('|'),'true|Someone else must check this.|false');
    // Mustafa opens the pay form on the unchecked slip: amber notice, a required reason, Confirm off until it is typed
    await y.click('markpaid');
    s.ok('the form shows the amber notice and the reason field',y.text('pslip-nocheck-note')==='This slip has not been checked by Afnan or Ammar.'&&/pslip-warn/.test(y.byId('pslip-nocheck-note').className)&&!!y.byId('pslip-nocheck-reason'));
    s.eq('Confirm is off with no reason',y.btn('paid-confirm').disabled,true);
    await y.type('pslip-nocheck-reason','abc');
    s.eq('Confirm stays off for 3 characters',y.btn('paid-confirm').disabled,true);
    await y.type('pslip-nocheck-reason','  both owners are away  ');
    s.eq('Confirm is on once a real reason is typed',y.btn('paid-confirm').disabled,false);
    y.byId('pslip-paid-on').value=TODAY;y.byId('pslip-handed-by').value='Cashier One';
    await y.click('paid-confirm');
    const dy=y.db.get('payslips/'+sy._id);
    s.eq('paid with the reason: flagged on the slip (real writers)',[dy.status,dy.paidWithoutCheck,dy.paidWithoutCheckReason,dy.paidWithoutCheckBy].join('|'),'paid|true|both owners are away|mustafa');
    s.ok('the paid slip shows the amber "Paid without check" tag with reason, who and when',/Paid without check/.test(y.text('ps-nocheck')||'')&&/both owners are away/.test(y.text('ps-nocheck')||'')&&/by Manager One/.test(y.text('ps-nocheck')||''),y.text('ps-nocheck'));
    // a checked slip's form has no notice and no reason field
    const x2=mkApp({policy:IGNORED,real:true,payCheckGate:true,session:MGR});
    const s2=stored(x2,'e1',NOV,{},'approved',null,{approvedBy:'mustafa',approvedByName:'Manager One',createdVia:'individual',checkedBy:'afnan',checkedByName:'Owner One',checkedAt:2000,checkedNet:stored(mkApp({policy:IGNORED}),'e1',NOV,{},'approved').netPayable});
    await x2.open({slipId:s2._id,employeeId:'e1'});
    await x2.click('markpaid');
    s.ok('checked slip: no notice, no reason field, Confirm on',!x2.byId('pslip-nocheck-note')&&!x2.byId('pslip-nocheck-reason')&&x2.btn('paid-confirm').disabled===false);
    // a user who may not manage payslips never sees the tag on a slip paid without a check
    const w=mkApp({policy:IGNORED,real:true,payCheckGate:true,session:{uid:'u9',name:'Worker One',u:'worker1',role:'worker',email:'w@groovy.op'}});
    const sw=stored(w,'e1',NOV,{},'paid',null,{paidOn:'2026-11-30',paidBy:'Manager One',paidWithoutCheck:true,paidWithoutCheckReason:'secret reason',paidWithoutCheckBy:'mustafa',paidWithoutCheckByName:'Manager One',paidWithoutCheckAt:5000});
    await w.open({slipId:sw._id,employeeId:'e1'});
    s.ok('a person who cannot manage payslips: no "Paid without check" line, the reason is not on the screen',!w.byId('ps-nocheck')&&!/secret reason/.test(w.all()));
    // the approver (afnan) cannot check his own approval
    const z=mkApp({policy:IGNORED,real:true,payCheckGate:true});
    const sz=stored(z,'e1',NOV,{},'approved',null,{createdVia:'individual'});
    await z.open({slipId:sz._id,employeeId:'e1'});
    s.eq('afnan approved it himself: Check slip off with the reason',[z.btn('check').disabled,z.btn('check').title].join('|'),'true|Someone else must check this.');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════ 8. FAILED ATTENDANCE, REFUSALS, BUSY ═════════════════════
  s.section('attendance days that could not be read: Approve is off, Save stays');
  try{
    const x=mkApp({policy:COUNTED,days:novDays(),failDays:['2026-11-10','2026-11-11']});
    await x.open({employeeId:'e1',periodStart:NOV});
    s.ok('the message names the days and says what is off',/could not be read for 2 day\(s\): 2026-11-10, 2026-11-11/.test(x.all())&&/Approve is off/.test(x.all()));
    s.eq('Approve is disabled, Save is not',[x.btn('approve').disabled,x.btn('save').disabled].join(),'true,false');
    await x.click('approve');
    s.ok('a click on Approve still calls nothing',x.calls.save.length===0&&/cannot be approved yet/.test(x.text('pslip-msg')));
    await x.click('save');
    s.eq('Save draft still works',x.calls.save.length,1);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('a refusal from a writer is shown, the modal stays open, the buttons come back');
  try{
    const x=mkApp({policy:IGNORED});
    await x.open({employeeId:'e1',periodStart:NOV});
    x.fail.save={ok:false,code:'stale',message:'This payslip was changed by someone else while you were saving. Reload it and try again.'};
    await x.click('approve');
    s.ok('the writer\'s message is on screen (alert), the modal is still there',x.text('pslip-msg')===x.fail.save.message&&x.byId('pslip-msg').className.indexOf('pslip-msg-bad')>=0&&!!x.modal());
    s.eq('still a preview, buttons enabled again',[x.text('ps-status'),x.btn('approve').disabled,x.btn('save').disabled].join(),'Preview,false,false');
    x.fail.save=null;
    await x.click('approve');
    s.eq('the next press goes through',x.text('ps-status'),'Approved');
    // unapprove / paid refusals
    x.fail.unapprove={ok:false,code:'already-paid',message:'This payslip is already paid.'};
    await x.click('unapprove');
    s.ok('an Unapprove refusal is shown and the slip stays approved',x.text('pslip-msg')==='This payslip is already paid.'&&x.text('ps-status')==='Approved');
    await x.click('markpaid');
    x.fail.paid={ok:false,code:'balance-changed',message:'Employee A\'s payslip withholds PKR 5,000 advance but only PKR 0 remains — edit the payslip\'s advance deduction, then mark it paid.'};
    await x.click('paid-confirm');
    s.ok('a mark-paid refusal is shown INSIDE the form, which stays open',x.text('pslip-paid-err')===x.fail.paid.message&&!!x.byId('pslip-paidform')&&x.text('ps-status')==='Approved');
    s.ok('the confirm button is back on',x.btn('paid-confirm').disabled===false);
    // a thrown error is shown too
    x.F.pindMarkPaid=async()=>{throw new Error('boom');};
    await x.click('paid-confirm');
    s.eq('a writer that throws: its message is shown',x.text('pslip-paid-err'),'boom');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('a double press makes one call; a missing writer says so');
  try{
    const x=mkApp({policy:IGNORED});
    await x.open({employeeId:'e1',periodStart:NOV});
    let release;const gate=new Promise(r=>{release=r;});
    const orig=x.F.pindSaveSlip;
    x.F.pindSaveSlip=async(...a)=>{await gate;return orig(...a);};
    const b=x.btn('approve');
    x.dom.click(b);x.dom.click(b);x.dom.click(x.btn('save'));
    await settle(3);
    s.ok('while the call is in flight every button is disabled',x.btn('approve').disabled===true&&x.btn('save').disabled===true&&x.btn('recalc').disabled===true);
    release();await settle();
    s.eq('two presses and a Save during the call = ONE call',x.calls.save.length,1);
    // missing writers
    const y=mkApp({policy:IGNORED});
    await y.open({employeeId:'e1',periodStart:NOV});
    delete y.F.pindSaveSlip;
    await y.click('approve');
    s.eq('no pindSaveSlip: "Individual payslips are not available."',y.text('pslip-msg'),'Individual payslips are not available.');
    // and the screen closes
    await y.click('close');
    s.ok('Close removes the modal',y.modal()===null&&y.st()===null);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════ 9. MARK PAID: THE FORM'S CHECKS ═════════════════════
  s.section('Mark paid: future date, before the period, empty or too long "handed over by"');
  try{
    const x=mkApp({policy:IGNORED});
    const slip=stored(x,'e1',NOV,{},'approved',null);
    await x.open({slipId:slip._id,employeeId:'e1'});
    await x.click('markpaid');
    const tryIt=async(label,on,by,expect)=>{
      x.byId('pslip-paid-on').value=on;x.byId('pslip-handed-by').value=by;
      await x.click('paid-confirm');
      s.ok(label+': refused with its message, no call',x.calls.paid.length===0&&expect.test(x.text('pslip-paid-err')||''),J(x.text('pslip-paid-err')));
    };
    await tryIt('a future date','2026-12-11','Cashier One',/has not come yet/);
    await tryIt('before the period starts','2026-10-31','Cashier One',/before the period starts \(2026-11-01\)/);
    await tryIt('not a date','','Cashier One',/real date/);
    await tryIt('an empty handed-over-by','2026-12-09','   ',/Say who handed the money over/);
    await tryIt('a handed-over-by of 61 characters','2026-12-09','x'.repeat(61),/too long/);
    x.byId('pslip-paid-on').value='2026-12-10';x.byId('pslip-handed-by').value='x'.repeat(60);
    await x.click('paid-confirm');
    s.eq('today and a 60-character name are accepted',x.calls.paid.length+':'+x.calls.paid[0].opts.paidOn+':'+x.calls.paid[0].opts.handedOverBy.length,'1:2026-12-10:60');
    // cancel closes the form without a call
    const y=mkApp({policy:IGNORED});const s2=stored(y,'e1',NOV,{},'approved',null);
    await y.open({slipId:s2._id,employeeId:'e1'});await y.click('markpaid');await y.click('paid-cancel');
    s.ok('Cancel closes the form and calls nothing',y.byId('pslip-paidform')===null&&y.calls.paid.length===0&&y.acts().indexOf('markpaid')>=0);
    // a variable loan with no installment typed: the form says so
    const z=mkApp({policy:IGNORED,employees:[EMP('e1','Employee A',{loanBalance:8000,loanMonthlyDeduction:0,advanceBalance:0})]});
    const s3=stored(z,'e1',NOV,{},'approved',null);
    await z.open({slipId:s3._id,employeeId:'e1'});await z.click('markpaid');
    s.ok('the form warns that no variable installment was entered',/No loan installment was entered/.test(z.text('pslip-paidform')||''));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════ 10. TEXT, NOT MARKUP ═════════════════════
  s.section('hostile names and notes are text');
  try{
    const BAD='<img src=x onerror=alert(1)>';
    const x=mkApp({policy:PARTLY,employees:[EMP('e1',BAD,{designation:'<b>boss</b>',paygrade:'"><script>1</script>'})]});
    await x.open({employeeId:'e1',periodStart:NOV});
    await x.type('pslip-unpaid-days','1');await x.type('pslip-unpaid-note','</div><script>alert(2)</script>');
    await x.type('pslip-other-amount','10');await x.type('pslip-other-note','<svg onload=alert(3)>');
    const html=x.html();
    s.ok('the name, designation and grade appear escaped',html.indexOf('&lt;img src=x onerror=alert(1)&gt;')>=0&&html.indexOf('&lt;b&gt;boss&lt;/b&gt;')>=0&&html.indexOf('&quot;&gt;&lt;script&gt;')>=0);
    s.ok('no element was created from them',x.dom.all(x.modal(),n=>['IMG','SCRIPT','SVG','B'].indexOf(n.tagName)>=0).length===0&&html.indexOf('<img')<0&&html.indexOf('<script')<0&&html.indexOf('<svg')<0);
    await x.click('save');
    const sv=x.st();
    s.ok('the unpaid-days note is shown back as text after a save',x.all().indexOf('Note: </div><script>alert(2)</script>')>=0,x.all().slice(0,40));
    const html2=x.html();
    s.ok('and no element was made from it or from the other note after the save',html2.indexOf('<script')<0&&html2.indexOf('<svg')<0&&html2.indexOf('&lt;/div&gt;&lt;script&gt;alert(2)')>=0);
    s.eq('the other-deduction note is held in its field as the typed text',x.byId('pslip-other-note').value,'<svg onload=alert(3)>');
    // read-only (a worker sees the same stored slip): the other note is drawn as TEXT too
    const w=mkApp({policy:IGNORED,session:WORKER,employees:[EMP('e1','Employee A',{username:'zed'})]});
    const ws=stored(w,'e1',NOV,{other:10,otherNote:'<svg onload=alert(3)>'},'draft',null);
    await w.open({slipId:ws._id,employeeId:'e1'});
    s.ok('worker view: the other note is text, and no element came from it',w.all().indexOf('<svg onload=alert(3)>')>=0&&w.dom.all(w.modal(),n=>n.tagName==='SVG').length===0&&w.html().indexOf('<svg')<0,w.all().slice(-300));
    // the stored applied block: every stored string goes through _hrmEsc
    const y=mkApp({policy:IGNORED});
    const slip=stored(y,'e1',NOV,{},'paid',null,{applied:{at:NOW,by:BAD,advance:5000,loan:1000},paidBy:BAD,handedOverBy:'<i>x</i>',employeeName:BAD});
    await y.open({slipId:slip._id,employeeId:'e1'});
    const ap=y.dom.byClass(y.modal(),'pslip-applied')[0];
    s.ok('the applied block has no raw tag from a stored string',ap&&ap.innerHTML.indexOf('<img')<0&&ap.innerHTML.indexOf('&lt;img')>=0,ap&&ap.innerHTML.slice(0,200));
    s.ok('paid-by and handed-over-by are text',y.html().indexOf('<img')<0&&y.html().indexOf('&lt;i&gt;x&lt;/i&gt;')>=0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════ 11. OPENING: WHICH PERIOD, WHICH SLIP ═════════════════════
  s.section('opening: by period, by slip id, a person who cannot be paid');
  try{
    let x=mkApp({policy:IGNORED});
    const draft=stored(x,'e1',NOV,{},'draft',null);
    await x.open({employeeId:'e1',periodStart:NOV});
    s.ok('no slip id but a stored draft for that period: the draft opens, not a preview',x.text('ps-status')==='Draft'&&x.st().slipId===draft._id);
    await x.open({employeeId:'e1'});
    s.eq('no period either: the next unpaid period (Nov 2026 for a monthly person starting 1 Nov)',x.text('ps-period'),'November 2026');
    // a person who cannot be paid
    x=mkApp({policy:IGNORED,employees:[EMP('e1','Employee A',{payType:'piece'}),EMP('e2','Employee B',{basicSalary:0}),EMP('e3','Employee C',{onPayroll:false}),EMP('e4','Employee D',{status:'inactive'})]});
    for(const [id,why] of [['e1',/piece/],['e2',/no basic salary/],['e3',/not on payroll/],['e4',/not an active/]]){
      const r=await x.open({employeeId:id,periodStart:NOV});
      s.ok(id+': refused with the reason, no modal',r===false&&!x.modal()&&why.test(x.toasts()[x.toasts().length-1]||''),x.toasts()[x.toasts().length-1]);
    }
    // a weekly person: the period label and the pay day (Tuesday after the Sunday)
    x=mkApp({policy:IGNORED,employees:[EMP('e1','Employee A',{payCycle:'weekly'})]});
    await x.open({employeeId:'e1',periodStart:'2026-11-30'});
    s.eq('weekly: period label and pay day',[x.text('ps-period'),x.text('ps-payday'),x.text('ps-cycle')].join(' | '),'30 Nov – 6 Dec 2026 | Pay day: 8 Dec 2026 (overdue) | Pay cycle: Weekly');
    s.ok('weekly: the basic note names 12/52 of the monthly basic',/12\/52 of the monthly basic/.test(x.text('ps-basic-note')||''));
    // a not-due period carries a note (the writer is the judge)
    x=mkApp({policy:IGNORED,employees:[EMP('e1','Employee A',{payCycle:'fortnightly'})]});
    await x.open({employeeId:'e1',periodStart:'2026-12-16'});
    s.ok('a period that has not started: a "not due yet" note',/not due yet/.test(x.text('ps-due-note')||''),J(x.text('ps-due-note')));
    // an earlier payslip (no attendance map, no deduction detail): the screen still draws it
    x=mkApp({policy:IGNORED});
    const legacy={_id:'old1',id:'old1',employeeId:'e1',employeeName:'Employee A',designation:'Tester',paygrade:'P1',month:'2026-10',status:'paid',paidOn:'2026-11-03',paidBy:'Owner One',
      basicSalary:26000,monthlyBasic:26000,workingDays:26,presentDays:24,lateDays:3,lateAbsentEquivalent:1,effectiveAbsentDays:3,actualAbsentDays:2,dailyRate:1000,absentDeduction:3000,
      grossSalary:23000,advanceDeduction:1000,loanDeduction:0,purchasingDeduction:0,otherDeductions:200,totalDeductions:1200,netPayable:21800};
    x.F.allPayslips.push(legacy);
    await x.open({slipId:'old1',employeeId:'e1'});
    s.ok('an earlier payslip (no cycle fields): October 2026, the old tiles, the net',x.text('ps-period')==='October 2026'&&x.dom.byClass(x.modal(),'pslip-tile').map(t=>t.textContent).join('|')==='24Present|3Late|1Late→Abs|2Absent'&&x.text('ps-net')===x.money(21800));
    s.ok('and it says its attendance is from an earlier payslip',/Attendance \(earlier payslip\)/.test(x.all()));
    // hrm.js's openPayslip hands over to this screen
    const y=mkApp({policy:IGNORED});const sl=stored(y,'e1',NOV,{},'approved',null);
    y.F.window.openPayslip(sl._id,'e1');await settle();
    s.ok('window.openPayslip(slipId,employeeId) opens this screen',!!y.modal()&&y.text('ps-status')==='Approved');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════ 12. THE REAL WRITERS ═════════════════════
  s.section('integration: the REAL js/payroll-individual.js, preview -> approve -> paid over the fake database');
  try{
    const x=mkApp({policy:IGNORED,real:true});
    s.ok('the real writers are loaded',['pindSaveSlip','pindApprove','pindUnapprove','pindMarkPaid'].every(n=>typeof x.F[n]==='function'));
    await x.open({employeeId:'e1',periodStart:NOV});
    await x.type('pslip-other-amount','250');await x.type('pslip-other-note','Cap');
    await x.click('save');
    const id='monthly_2026-11-01_e1';
    let doc=x.db.get('payslips/'+id);
    s.ok('Save draft wrote the payslip at the deterministic id: draft, rev 1, other 250 and its note',!!doc&&doc.status==='draft'&&doc.rev===1&&doc.otherDeductions===250&&doc.otherNote==='Cap',J(doc&&[doc.status,doc.rev,doc.otherDeductions]));
    s.eq('the screen shows the stored draft',[x.text('ps-status'),x.text('ps-net')].join(' | '),'Draft | '+x.money(19750));
    await x.click('approve');
    doc=x.db.get('payslips/'+id);
    s.ok('Approve (a stored draft): approved by the signed-in person, rev 2',doc.status==='approved'&&doc.approvedBy==='afnan'&&doc.rev===2,J([doc.status,doc.approvedBy,doc.rev]));
    s.eq('the screen shows Approved',x.text('ps-status'),'Approved');
    await x.click('unapprove');
    doc=x.db.get('payslips/'+id);
    s.ok('Unapprove: a draft again, rev 3, approval cleared',doc.status==='draft'&&doc.approvedBy===null&&doc.rev===3);
    await x.click('approve');
    await x.click('markpaid');
    x.byId('pslip-paid-on').value='2026-12-08';x.byId('pslip-handed-by').value='Cashier One';
    await x.click('paid-confirm');
    doc=x.db.get('payslips/'+id);
    s.ok('Mark paid: paid on the typed day, handed over by the typed name, balances applied',doc.status==='paid'&&doc.paidOn==='2026-12-08'&&doc.handedOverBy==='Cashier One'&&doc.applied&&doc.applied.advance===5000&&doc.applied.loan===1000,J(doc&&[doc.status,doc.paidOn,doc.handedOverBy,doc.applied]));
    s.eq('the employee balances moved by exactly what the payslip took',[x.db.get('employees/e1').advanceBalance,x.db.get('employees/e1').loanBalance].join(),'0,7000');
    s.eq('the screen shows Paid, read-only',[x.text('ps-status'),x.acts().join()].join(' | '),'Paid | print,close');
    s.ok('a second open of the paid payslip: still read-only, no writer button',(await x.open({slipId:id,employeeId:'e1'}))===true&&x.acts().join()==='print,close');
    // a refusal from the REAL writer is shown: Employee B's draft was changed by someone else (rev moved)
    const y=mkApp({policy:IGNORED,real:true});
    await y.open({employeeId:'e1',periodStart:NOV});
    await y.click('save');                                    // rev 1 stored, screen holds rev 1
    y.db.put('payslips/'+id,Object.assign(y.db.get('payslips/'+id),{rev:7}));
    await y.type('pslip-other-amount','5');await y.type('pslip-other-note','x');
    await y.click('save');
    s.ok('the real writer\'s "changed since you opened it" is on screen and the modal stays',/changed since you opened it/.test(y.text('pslip-msg')||'')&&!!y.modal(),J(y.text('pslip-msg')));
    // Mustafa (on the payslip list) can do the whole flow too
    const m=mkApp({policy:IGNORED,real:true,session:MANAGER});
    await m.open({employeeId:'e1',periodStart:NOV});
    await m.click('approve');
    s.eq('Mustafa approves through the same screen',[m.text('ps-status'),m.db.get('payslips/'+id).approvedBy].join(' | '),'Approved | mustafa');
    // the rules (simulated) refuse Arfat's write; the screen for him is read-only anyway
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════ 12b. THE REVIEW FIXES, through the screen and the REAL writers ═════════════════════
  s.section('review A2: Approve sends the figures that were on screen; when they are not what the writer works out, nothing is approved and the screen shows the new ones');
  try{
    const x=mkApp({policy:IGNORED,real:true});
    await x.open({employeeId:'e1',periodStart:NOV});
    s.eq('the preview shows net 20000 (26000 - advance 5000 - loan 1000)',x.text('ps-net'),x.money(20000));
    // another device settles 3000 of the advance after this page loaded: the server has it, the page does not
    x.db.put('employees/e1',Object.assign(x.db.get('employees/e1'),{advanceBalance:2000}));
    await x.click('approve');
    const id='monthly_2026-11-01_e1';
    s.eq('A2: NOTHING was approved or stored',x.db.get('payslips/'+id)===undefined,true);
    s.ok('A2: the refusal is on screen in plain words, and the modal stays',/Figures changed since you opened this payslip — review and approve again\./.test(x.text('pslip-msg')||'')&&!!x.modal(),J(x.text('pslip-msg')));
    s.eq('A2: the screen now shows the NEW figures (advance 2000, net 23000), so the next Approve is judged against what the owner sees',[x.text('ps-net'),x.text('ps-advance-sum')].join(' | '),x.money(23000)+' | Advance- '+x.money(2000));
    s.eq('A2: the buttons came back (still a preview)',x.acts().join(),'save,approve,recalc,close');
    await x.click('approve');
    const doc=x.db.get('payslips/'+id);
    s.ok('A2: approving what is now on screen works: approved, advance 2000, net 23000',!!doc&&doc.status==='approved'&&doc.advanceDeduction===2000&&doc.netPayable===23000,J(doc&&[doc.status,doc.advanceDeduction,doc.netPayable]));
    // Save draft is not an approval: it keeps recomputing and stores the new figures
    const y=mkApp({policy:IGNORED,real:true});
    await y.open({employeeId:'e1',periodStart:NOV});
    y.db.put('employees/e1',Object.assign(y.db.get('employees/e1'),{advanceBalance:2000}));
    await y.click('save');
    const d2=y.db.get('payslips/'+id);
    s.ok('A2: Save draft stores the recomputed figures without refusing',!!d2&&d2.status==='draft'&&d2.advanceDeduction===2000,J(d2&&[d2.status,d2.advanceDeduction]));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('review B4: saving a stored payslip never writes a period of the person\'s CURRENT cycle under its heading');
  try{
    const x=mkApp({policy:IGNORED,real:true});
    const sl=stored(x,'e1',NOV,{},'draft',null);          // a monthly November draft
    x.F.allEmployees[0].payCycle='fortnightly';x.db.put('employees/e1',Object.assign(x.db.get('employees/e1'),{payCycle:'fortnightly'}));
    await x.open({slipId:sl._id,employeeId:'e1'});
    s.eq('B4: the screen shows the stored period, November 2026',x.text('ps-period'),'November 2026');
    await x.click('save');
    s.eq('B4 (review): nothing new was written - the database still holds the one monthly draft',x.db.ids('payslips').join(),sl._id);
    s.ok('B4: the refusal says the cycle changed, on screen',/paid .* now, but this payslip is for a .* period/i.test(x.text('pslip-msg')||''),J(x.text('pslip-msg')));
    await x.click('approve');
    s.eq('B4: Approve is refused the same way',x.db.ids('payslips').join()+'|'+x.db.get('payslips/'+sl._id).status,sl._id+'|draft');
    // the writer sees the screen's own cycle
    const y=mkApp({policy:IGNORED,real:true});
    await y.open({employeeId:'e1',periodStart:NOV});
    let seen=null;const real=y.F.pindSaveSlip;y.F.pindSaveSlip=async(a,b,c,d)=>{seen=d;return real(a,b,c,d);};
    await y.click('save');
    s.eq('B4: the screen passes the payslip\'s own cycle to the writer',seen&&seen.cycle,'monthly');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('review A3: a typed installment (a deliberate 0 too) clears the variable-loan flag, a blank box does not');
  try{
    const V=()=>[EMP('e1','Employee A',{loanBalance:8000,loanMonthlyDeduction:0,advanceBalance:0})];
    const id='monthly_2026-11-01_e1';
    const x=mkApp({policy:IGNORED,real:true,employees:V()});
    await x.open({employeeId:'e1',periodStart:NOV});
    await x.click('approve');
    s.eq('A3: a blank box: stored flagged (loanVariable true), nothing taken',[x.db.get('payslips/'+id).loanVariable,x.db.get('payslips/'+id).loanDeduction].join(),'true,0');
    const y=mkApp({policy:IGNORED,real:true,employees:V()});
    await y.open({employeeId:'e1',periodStart:NOV});
    await y.type('pslip-loan-typed','2500');
    await y.click('approve');
    s.eq('A3: 2500 typed: stored NOT flagged, 2500 taken',[y.db.get('payslips/'+id).loanVariable,y.db.get('payslips/'+id).loanDeduction].join(),'false,2500');
    const r=await y.F.pindPaySelected(['e1'],{paidOn:TODAY,handedOverBy:'Owner One'});
    s.eq('A3 (s1.js): Pay selected pays it - nothing is skipped as "installment not entered"',r.paid.length+'|'+r.skipped.length+'|'+y.db.get('employees/e1').loanBalance,'1|0|5500');
    const z=mkApp({policy:IGNORED,real:true,employees:V()});
    await z.open({employeeId:'e1',periodStart:NOV});
    await z.type('pslip-loan-typed','0');
    await z.click('save');
    s.eq('A3: a deliberate 0 saved as a draft: not flagged, and the box shows the 0 again (so saving once more keeps it entered)',[z.db.get('payslips/'+id).loanVariable,z.db.get('payslips/'+id).deductionDetail.loan.entered,z.byId('pslip-loan-typed').value].join(),'false,true,0');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════ second review A1: a late attendance upload must not block approval for ever ═════════════
  s.section('second review A1: the writer reads attendance fresh, so a day uploaded late does not make Approve refuse again and again');
  try{
    const both=skip=>{const d={};for(let n=1;n<=30;n++){const k='2026-11-'+String(n).padStart(2,'0');
      if(new Date(Date.UTC(2026,10,n)).getUTCDay()===0||skip.indexOf(k)>=0)continue;
      d[k]={'11':{p1:{time:'09:00',type:'in',timestamp:k+'T09:00:00'}},'12':{p1:{time:'09:00',type:'in',timestamp:k+'T09:00:00'}}};}return d;};
    const days=both(['2026-11-05']);
    const x=mkApp({policy:COUNTED,real:true,days,employees:[
      EMP('e1','Employee A',{advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0}),
      EMP('e2','Employee B',{k40UserId:'12',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0})]});
    const idOf=e=>x.F._paySlipId(x.F._payRunId(x.F._payPeriodOf('monthly',NOV)),e);
    // 1. a draft for B is saved while 5 Nov has no punches (24 present, 1 absent day)
    const d1=await x.F.pindSaveSlip('e2',NOV,{});
    s.eq('B draft saved with 5 Nov unpunched: 24 present, 1 absent',[d1.ok,x.db.get('payslips/'+idOf('e2')).presentDays,x.db.get('payslips/'+idOf('e2')).actualAbsentDays].join(),'true,24,1');
    // 2. the device uploads 5 Nov late
    days['2026-11-05']=both([])['2026-11-05'];
    // 3. A's screen reads attendance (fresh) and Approve is pressed: the writer must see the same figures
    await x.open({employeeId:'e1',periodStart:NOV});
    s.eq('the screen shows A with no absent deduction (5 Nov counted)',x.text('ps-net'),x.money(26000));
    await x.click('approve');
    const a=x.db.get('payslips/'+idOf('e1'));
    s.eq('Approve works the FIRST time: approved, net 26000, 25 present',[a&&a.status,a&&a.netPayable,a&&a.presentDays].join(),'approved,26000,25');
    // 4. B saved again stores the fresh attendance, not the old figures
    await x.F.pindSaveSlip('e2',NOV,{},{expectedRev:1});
    const b=x.db.get('payslips/'+idOf('e2'));
    s.eq('a second Save draft stores the new attendance too: 25 present, 0 absent',[b.presentDays,b.actualAbsentDays].join(),'25,0');
    s.ok('the file keeps no attendance cache of its own any more',!/_pindAttCache/.test(fs.readFileSync(path.join(ROOT,'js','payroll-individual.js'),'utf8')));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════ 13. THE FILE ITSELF ═════════════════════
  s.section('the file: prefixes, no database write of its own, no dialogs, no raw HTML from data');
  try{
    const src=fs.readFileSync(SRC,'utf8');
    const code=src.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
    const tops=[...code.matchAll(/^(?:async\s+function|function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)].map(m=>m[1]);
    s.ok('every top-level name is prefixed pslip / _pslip / PSLIP ('+tops.length+' names)',tops.every(n=>/^_?(pslip|PSLIP)/.test(n)),tops.filter(n=>!/^_?(pslip|PSLIP)/.test(n)).join());
    s.ok('every class it draws starts with pslip- (or is one of the app\'s existing modal classes)',[...code.matchAll(/_pslipEl\('(?:[a-z]+)','([^']*)'/g)].map(m=>m[1]).join(' ').split(/\s+/).filter(Boolean).every(c=>/^(pslip-|hrm-modal|paygrade-badge)/.test(c)||/^[a-z0-9-]+$/.test(c)&&['p1','p2','p3','p4','p5',''].indexOf(c)>=0||false),
      [...code.matchAll(/_pslipEl\('(?:[a-z]+)','([^']*)'/g)].map(m=>m[1]).join(' ').split(/\s+/).filter(c=>c&&!/^(pslip-|hrm-modal|paygrade-badge)/.test(c)).join());
    s.ok('no Firestore write of its own: no setDoc / updateDoc / addDoc / deleteDoc / writeBatch / runTransaction / tx.',!/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction)\b|\btx\./.test(code));
    s.ok('no native dialog (confirm / prompt / alert)',!/\b(confirm|prompt|alert)\s*\(/.test(code));
    const inner=code.match(/\.innerHTML\s*=/g)||[];
    s.eq('exactly one innerHTML assignment (the applied block, escaped by hrm.js)',inner.length,1);
    s.ok('and it is that one',/ap\.innerHTML=_payAppliedBlockHTML\(st\.slip\)/.test(code));
    s.ok('no outerHTML / insertAdjacentHTML / document.write',!/outerHTML|insertAdjacentHTML|document\.write/.test(code));
    s.ok('no literal colour in the file',!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(code));
    s.ok('the entry is global',typeof mkApp().F.pslipOpen==='function');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s;
};
