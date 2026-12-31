/* ───────────────────────────────────────────────────────────
   Payroll History tab and "Record an earlier payment" (Dec 2026, Phase A): js/payroll-history.js, driven over the REAL js/hrm.js
   and the in-memory Firestore of tests/hrm-fake-db.js (real batches, an OPTIMISTIC runTransaction), and tests/ph-dom.js's small real
   DOM. The clock is fixed: Thursday 2026-12-10, 13:00 in Pakistan. All people, ids and amounts are FAKE (this repo is public).

   Held here:
     · the pure check payEarlierCheck: every refusal by its code, in the documented order, nothing ever rounded; the document it
       builds equals hrm.js's _paySlipData keys + the earlier-payment markers, and satisfies what the rules require of it
     · the writer: ONE transaction, only payslips/{normal id} is written (no run, no employee, loan or advance), the second attempt
       is refused (already-paid), a draft, a paid overlap of ANY cycle, an unreadable server list, offline and a non-owner are refused;
       the overlap is judged on the SERVER's slips (a slip the page never saw still refuses), also one that lands during the call
     · the real processPayroll afterwards keeps the earlier payment byte for byte and never makes a second payable slip; mark-paid
       treats it as a paid overlapping slip
     · the History view: filters (person / cycle / month / status), legacy slips with no cycle fields, an unreadable period last, a
       failed read says so with a Retry (never "No payslips yet"), an offline copy says so, "Paid by" fallback order, Reprint passes the
       slip id and employee id, 100 rows then "Show 100 more", owners-only button, a hostile name stays text
   Guards were reverted one at a time in a scratch copy and a named assertion watched failing (see the report).
   Not proven: real Firestore/SDK behaviour, a real screen, the live data. ─────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const {loadApp,suite}=require('./harness');
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const domkit=require('./ph-dom');
const J=JSON.stringify;

const SRC=process.env.PHIST_SRC||path.join(__dirname,'..','js','payroll-history.js');   // a scratch copy can be tested (the revert checks)
const NOW=Date.UTC(2026,11,10,8,0,0);   // Thu 2026-12-10 08:00 UTC = 13:00 PKT
const TODAY='2026-12-10';
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const OWNER2={uid:'u2',name:'Owner Two',u:'ammar',role:'owner',email:'ammar@groovy.op'};
const MANAGER={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const ADVISOR={uid:'u5',name:'Manager Two',u:'arfat',role:'manager',email:'arfat@groovy.op'};
const WORKER={uid:'u4',name:'Worker One',u:'zed',role:'worker',email:'zed@groovy.op'};
const POLICY={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3};
const USERS=[{u:'afnan',name:'Owner One',role:'owner'},{u:'ammar',name:'Owner Two',role:'owner'},{u:'mustafa',name:'Manager One',role:'manager'}];

const EMP=(id,name,x)=>Object.assign({_id:id,id,name,username:'user-'+id,designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,
  status:'active',k40UserId:'',payCycle:'fortnightly',advanceBalance:5000,loanBalance:8000,loanMonthlyDeduction:1000,purchasingDeduction:0},x||{});
// a payslip of any period; defaults = a DRAFT 1-15 Dec 15-day slip with gross 13000
const SL=(e,x)=>{
  const o=Object.assign({cycle:'fortnightly',periodStart:'2026-12-01',periodEnd:'2026-12-15',periodLabel:'1–15 Dec 2026',month:'2026-12'},x||{});
  const rid=o.cycle+'_'+o.periodStart;
  return Object.assign({id:rid+'_'+e,payrollRunId:rid,employeeId:e,employeeName:({e1:'Employee A',e2:'Employee B',e3:'Employee C'})[e]||('Employee '+e),designation:'Tester',department:'Ops',paygrade:'P1',
    basicSalary:13000,monthlyBasic:26000,workingDays:26,presentDays:10,lateDays:0,lateAbsentEquivalent:0,effectiveAbsentDays:0,actualAbsentDays:0,dailyRate:1000,
    absentDeduction:0,grossSalary:13000,advanceDeduction:0,loanDeduction:0,loanVariable:false,purchasingDeduction:0,otherDeductions:0,totalDeductions:0,netPayable:13000,
    status:'draft',paidVia:'',paidOn:'',paidBy:'',notes:'',manualAdjustments:[]},o);
};
const idOf=x=>x._id||x.id;
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async n=>{for(let i=0;i<(n||25);i++)await tick();};

/* A fresh app: the real js/hrm.js + js/payroll-history.js over a fresh fake Firestore. o.slips seeds BOTH the database and the page's memory;
   o.dbSlips seeds the database only (the page has not seen them); o.flags false = no payslipsLoadError/payslipsFromCache globals (an older hrm.js). */
function mkApp(o){
  o=o||{};
  const strip=x=>{const c=clone(x);delete c._id;return c;};
  const seed={};
  const emps=clone(o.employees||[EMP('e1','Employee A'),EMP('e2','Employee B')]);
  emps.forEach(e=>{if(!e.__memOnly)seed['employees/'+e._id]=strip(e);});
  (o.slips||[]).concat(o.dbSlips||[]).forEach(x=>{seed['payslips/'+idOf(x)]=strip(x);});
  (o.loans||[]).forEach(l=>{seed['loans/'+l._id]=strip(l);});
  const base=hrmAllow(()=>app.ctx.session.u);
  const db=makeDb(seed,{allow:(op,p)=>base(op,p)});
  const rt=makeRtdb(o.days||{});
  const calls=[];
  const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{
    Date:fixedDate(o.now||NOW),console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:POLICY,allEmployees:emps,allPayrollRuns:[],
    allPayslips:clone(o.slips||[]).map(x=>Object.assign({_id:idOf(x)},x)),
    allLoans:[],allAdvances:[],allIncrementLogs:[],USER_DEFS:USERS,
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,_payrollMonth:'2026-12',
    hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',_icon:()=>'',auth:{currentUser:null}
  },o.globals||{});
  const vm=require('vm');
  let app;
  if(o.oldHrm){ // an hrm.js from before the load flags existed: the same file with its two flag declarations removed
    app=loadApp({files:[],session:o.session||OWNER,currentPage:o.page||'dashboard',globals});
    const src=fs.readFileSync(path.join(__dirname,'..','js','hrm.js'),'utf8').replace(/^let payslipsLoadError=null,payslipsFromCache=false;$/m,'');
    if(src.indexOf('let payslipsLoadError')>=0)throw new Error('the old-hrm.js scratch copy still declares the flags');
    vm.runInContext(src,app.ctx,{filename:'hrm-old.js'});
  }else app=loadApp({files:['js/hrm.js'],session:o.session||OWNER,currentPage:o.page||'dashboard',globals});
  // the History file under test: the repo's, or a scratch copy with one guard reverted
  if(o.err)app.run('payslipsLoadError='+JSON.stringify(o.err));
  if(o.cacheFlag)app.run('payslipsFromCache=true');
  vm.runInContext(fs.readFileSync(SRC,'utf8'),app.ctx,{filename:'payroll-history.js'});
  app.ctx.window.downloadPayslipPDF=(a,b)=>{calls.push([a,b]);};
  const dom=domkit.install(app.ctx);
  return{app,db,rt,F:app.ctx,dom,calls,w:n=>app.ctx.window[n],run:c=>app.run(c)};
}
const lastToast=x=>x.app.state.toasts[x.app.state.toasts.length-1]||'';
const writes=x=>x.db.log.writes.concat(x.db.log.plain);
const paths=x=>writes(x).map(w=>w.path);
const host=x=>{const h=x.dom.mk('div');x.dom.body.appendChild(h);return h;};
const texts=(x,root,cls)=>x.dom.byClass(root,cls).map(n=>n.textContent);
const rowsOf=(x,h)=>x.dom.byClass(h,'phist-row');
const cellsOf=(x,row)=>x.dom.byClass(row,'phist-td').map(n=>n.textContent);

// the input of a correct earlier payment: Employee A, 1-15 Dec (15-day), basic 13000, nothing deducted, paid on 5 Dec
const GOOD=(x)=>Object.assign({employeeId:'e1',cycle:'fortnightly',day:'2026-12-05',basic:'13000',absent:'0',other:'0',net:'13000',paidOn:'2026-12-05',note:'Paid by hand, signed by the owner'},x||{});

module.exports=async function(){
  const s=suite('payroll-history');
  const A0=mkApp();const F=A0.F;
  const chk=(input,ctx)=>F.payEarlierCheck(input,Object.assign({emp:A0.F.allEmployees[0],today:TODAY,now:NOW},ctx||{}));

  // ═════════════════════════ 1. THE PURE CHECK ═════════════════════════
  s.section('payEarlierCheck: a correct input builds the document');
  try{
    const r=chk(GOOD());
    s.ok('a correct input is accepted',r.ok===true&&r.doc&&r.code==='',J(r.code));
    s.eq('the normal deterministic id (<cycle>_<periodStart>_<employeeId>)',r.doc.id,'fortnightly_2026-12-01_e1');
    s.eq('payrollRunId is the run id the pay run would use',r.doc.payrollRunId,'fortnightly_2026-12-01');
    s.eq('the period is the canonical one for the day typed (1-15 Dec)',[r.doc.periodStart,r.doc.periodEnd,r.doc.periodLabel,r.doc.month,r.doc.cycle].join('|'),'2026-12-01|2026-12-15|1–15 Dec 2026|2026-12|fortnightly');
    const d=r.doc;
    s.eq('snapshots of the employee',[d.employeeId,d.employeeName,d.designation,d.department,d.paygrade].join('|'),'e1|Employee A|Tester|Ops|P1');
    s.eq('money: basic typed, monthlyBasic from the employee, gross, deductions, net',[d.basicSalary,d.monthlyBasic,d.absentDeduction,d.grossSalary,d.otherDeductions,d.totalDeductions,d.netPayable].join(),'13000,26000,0,13000,0,0,13000');
    s.eq('no advance, loan or purchasing deduction; loan not variable',[d.advanceDeduction,d.loanDeduction,d.purchasingDeduction,d.loanVariable].join(),'0,0,0,false');
    s.ok('attendance fields are null, not 0 ("nobody counted these days")',['workingDays','presentDays','lateDays','lateAbsentEquivalent','effectiveAbsentDays','actualAbsentDays','dailyRate'].every(k=>d[k]===null));
    s.eq('status paid, outside, dated the typed day, by the owner\'s display name',[d.status,d.paidVia,d.paidOn,d.paidBy].join('|'),'paid|outside|2026-12-05|Owner One');
    s.eq('paidAt = recordedAt = the time given',[d.paidAt,d.recordedAt].join(),[NOW,NOW].join());
    s.eq('note kept (trimmed), no manual adjustments, nothing applied',[d.notes,J(d.manualAdjustments),J(d.appliedLoans),J(d.appliedAdvances)].join('|'),'Paid by hand, signed by the owner|[]|[]|[]');
    s.eq('applied = {at,by:username,advance:0,loan:0}',J(d.applied),J({at:NOW,by:'afnan',advance:0,loan:0}));
    s.eq('the markers: paidExternally true, recordedBy the USERNAME',[d.paidExternally,d.recordedBy].join(),'true,afnan');
    s.eq('the note is trimmed',chk(GOOD({note:'   hand   '})).doc.notes,'hand');
    // key list: exactly hrm.js's own payslip keys + the earlier-payment markers (so a new field in _paySlipData cannot be forgotten here)
    const row=Object.assign({employeeId:'e1',employeeName:'x',designation:'',department:'',paygrade:'',basicSalary:1,monthlyBasic:1,workingDays:1,presentDays:1,lateDays:0,lateAbsentEquivalent:0,
      effectiveAbsentDays:0,actualAbsentDays:0,dailyRate:1,absentDeduction:0,grossSalary:1,advanceDeduction:0,loanDeduction:0,loanVariable:false,purchasingDeduction:0,otherDeductions:0,totalDeductions:0,netPayable:1});
    const ref=Object.keys(F._paySlipData(row,F._payPeriodOf('fortnightly','2026-12-05'),'fortnightly_2026-12-01','x')).sort();
    const extra=['appliedLoans','appliedAdvances','applied','paidAt','paidExternally','recordedBy','recordedAt'];
    s.eq('the key set = every _paySlipData key + the seven earlier-payment keys',Object.keys(d).sort().join(),ref.concat(extra).sort().join());
    // what the rules (psExtOk) require of the document
    const okRules=x=>x.id==='fortnightly_2026-12-01_e1'&&x.status==='paid'&&x.recordedBy==='afnan'&&x.advanceDeduction===0&&x.loanDeduction===0
      &&Number.isInteger(x.grossSalary)&&Number.isInteger(x.totalDeductions)&&Number.isInteger(x.netPayable)&&x.netPayable>=0
      &&x.netPayable===x.grossSalary-x.totalDeductions&&/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(x.paidOn);
    s.ok('the document satisfies the rule conditions (id, paid, recordedBy, no advance/loan, integer net = gross - deductions, a day)',okRules(d));
    const r2=chk(GOOD({absent:'3000',other:'1000',net:'9000'}));
    s.eq('absent and other deductions: gross = basic - absent, net = gross - other',r2.ok&&[r2.doc.grossSalary,r2.doc.totalDeductions,r2.doc.netPayable].join(),'10000,1000,9000');
    s.eq('commas and spaces in a typed amount are read; blank absent/other = 0',chk(GOOD({basic:' 13,000 ',absent:'',other:undefined,net:'13000'})).ok,true);
    s.eq('the day may be ANY day of the period (the 14th still means 1-15 Dec)',chk(GOOD({day:'2026-12-14'})).doc.periodStart,'2026-12-01');
    s.eq('another cycle: monthly gives the whole month and its id',chk(GOOD({cycle:'monthly',day:'2026-11-20',paidOn:'2026-11-28'})).doc.id,'monthly_2026-11-01_e1');
    s.eq('weekly: Monday-Sunday and its id',chk(GOOD({cycle:'weekly',day:'2026-12-02',paidOn:'2026-12-03'})).doc.id,'weekly_2026-11-30_e1');
    s.eq('no cycle given = the person\'s own (15 days)',chk(GOOD({cycle:undefined})).doc.cycle,'fortnightly');
    s.eq('a paid-on day equal to the period start and to today are both fine',chk(GOOD({paidOn:'2026-12-01'})).ok&&chk(GOOD({paidOn:TODAY})).ok,true);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('payEarlierCheck: every refusal, by its code');
  try{
    const code=(input,ctx)=>chk(input,ctx).code;
    const say=(label,input,want,ctx)=>s.eq(label,code(input,ctx),want);
    say('Mustafa (a manager) is refused: forbidden',GOOD(),'forbidden',{user:MANAGER});
    say('the other manager and a worker too',GOOD(),'forbidden',{user:ADVISOR});
    say('no signed-in user at all',GOOD(),'forbidden',{user:{u:'',name:''}});
    say('no employee: missing',GOOD(),'missing',{emp:null});
    say('an unknown cycle: bad-cycle',GOOD({cycle:'yearly'}),'bad-cycle');
    say('"constructor" is not a cycle',GOOD({cycle:'constructor'}),'bad-cycle');
    say('no day: bad-day',GOOD({day:''}),'bad-day');
    say('an impossible day (31 Nov): bad-day',GOOD({day:'2026-11-31'}),'bad-day');
    say('a decimal basic is refused, never rounded: bad-amount',GOOD({basic:'13000.5',net:'13000'}),'bad-amount');
    say('a negative figure: bad-amount',GOOD({absent:'-5'}),'bad-amount');
    say('text where a figure goes: bad-amount',GOOD({other:'ten'}),'bad-amount');
    say('a blank basic (it is required): bad-amount',GOOD({basic:''}),'bad-amount');
    say('a blank net (it is required): bad-amount',GOOD({net:''}),'bad-amount');
    say('NaN and Infinity are not rupees',GOOD({basic:NaN}),'bad-amount');
    say('a float number is refused too',GOOD({net:13000.25}),'bad-amount');
    say('"1e3" is not whole rupees',GOOD({basic:'1e3'}),'bad-amount');
    say('the absent deduction cannot exceed the basic: bad-gross',GOOD({absent:'13001',net:'0'}),'bad-gross');
    say('net must equal gross - deductions: bad-net (too high)',GOOD({net:'13001'}),'bad-net');
    say('bad-net (too low)',GOOD({net:'12999'}),'bad-net');
    say('bad-net when other deductions exceed the pay',GOOD({other:'20000',net:'0'}),'bad-net');
    say('a period that has not started: future-period',GOOD({day:'2026-12-16',paidOn:TODAY}),'future-period');
    say('a period starting tomorrow is future too',GOOD({cycle:'weekly',day:'2026-12-14',paidOn:TODAY,basic:'6000',net:'6000'}),'future-period');
    say('a paid-on that is not a day: bad-paid-on',GOOD({paidOn:''}),'bad-paid-on');
    say('a paid-on that is not a real day: bad-paid-on',GOOD({paidOn:'2026-02-30'}),'bad-paid-on');
    say('paid before the period began: paid-before-period',GOOD({paidOn:'2026-11-30'}),'paid-before-period');
    say('paid in the future: paid-in-future',GOOD({paidOn:'2026-12-11'}),'paid-in-future');
    say('no note: no-note',GOOD({note:'   '}),'no-note');
    say('no note at all',GOOD({note:undefined}),'no-note');
    say('a note over 500 characters: note-too-long',GOOD({note:'x'.repeat(501)}),'note-too-long');
    s.eq('exactly 500 characters is allowed',chk(GOOD({note:'x'.repeat(500)})).ok,true);
    // the documented ORDER: owner, employee, cycle, day, amounts, gross, net, future period, paid-on, note
    say('order: a bad amount is reported before a future period',GOOD({day:'2026-12-16',basic:'x'}),'bad-amount');
    say('order: a future period is reported before a bad paid-on',GOOD({day:'2026-12-16',paidOn:''}),'future-period');
    say('order: bad-net before future-period',GOOD({day:'2026-12-16',net:'1'}),'bad-net');
    say('order: a bad paid-on before a missing note',GOOD({paidOn:'',note:''}),'bad-paid-on');
    say('order: forbidden before everything',GOOD({basic:'x',note:''}),'forbidden',{user:MANAGER});
    s.ok('a refusal carries a message and NO document',(r=>r.message.length>5&&r.doc===null)(chk(GOOD({net:'1'}))));
    s.ok('nothing is rounded: the source has no Math.round / toFixed in the check',!/Math\.(round|floor|ceil)|toFixed/.test(fs.readFileSync(SRC,'utf8').split('async function phistRecordEarlier')[0].split('function payEarlierCheck')[1]||''));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 2. THE WRITER ═════════════════════════
  s.section('the writer: one transaction, one document, nothing else');
  try{
    const x=mkApp();
    const emp0=J(x.db.get('employees/e1'));
    const res=await x.F.phistRecordEarlier(GOOD());
    s.ok('the payment is recorded',res.ok===true&&res.slip&&res.slip._id==='fortnightly_2026-12-01_e1',J(res.code||res.message));
    s.eq('exactly one write, to payslips/<the normal id>',J(paths(x)),J(['payslips/fortnightly_2026-12-01_e1']));
    s.eq('it was ONE transaction commit (not a plain write)',[x.db.log.txCommits,x.db.log.plain.length,x.db.log.batches].join(),'1,0,0');
    s.ok('no payroll_runs document was written',!paths(x).some(p=>p.indexOf('payroll_runs/')===0)&&x.db.ids('payroll_runs').length===0);
    s.eq('the employee document is byte for byte unchanged (balances untouched)',J(x.db.get('employees/e1')),emp0);
    s.ok('no loan, advance request or other employee was touched',!paths(x).some(p=>/^(loans|advance_requests|employees)\//.test(p)));
    const stored=x.db.get('payslips/fortnightly_2026-12-01_e1');
    s.eq('what is stored equals the document the check builds',J(stored),J(x.F.payEarlierCheck(GOOD(),{emp:x.F.allEmployees[0],today:TODAY,now:NOW}).doc));
    s.ok('the page\'s own payslip list now holds it, paid',x.F.allPayslips.some(p=>p._id==='fortnightly_2026-12-01_e1'&&p.status==='paid'&&p.paidExternally===true));
    const act=x.app.state.activity;
    s.eq('one activity row, the "paid" verb, period and net, no person name',J(act.map(a=>a.action)),J(['Earlier payment recorded as paid']));
    s.ok('the detail names the period and the net but not the person',/1–15 Dec 2026, net PKR 13,000/.test(act[0].detail)&&!/Employee A/.test(act[0].detail),act[0].detail);
    s.ok('the Money bucket regex in Monitor would catch the verb ("paid")',/paid/i.test(act[0].action));
    // idempotent
    const again=await x.F.phistRecordEarlier(GOOD());
    s.ok('the same period again is refused: already-paid',again.ok===false&&again.code==='already-paid',J(again.code));
    s.eq('...and writes nothing more',x.db.log.txCommits,1);
    s.eq('...the stored slip is unchanged',J(x.db.get('payslips/fortnightly_2026-12-01_e1')),J(stored));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the writer: the refusals that need the database');
  try{
    // an owner other than the one who first recorded it
    {
      const x=mkApp({session:OWNER2});
      const r=await x.F.phistRecordEarlier(GOOD());
      s.ok('the second owner can record too, stamped with their own username',r.ok&&x.db.get('payslips/fortnightly_2026-12-01_e1').recordedBy==='ammar');
    }
    // a draft already exists for that period
    {
      const x=mkApp({slips:[SL('e1')]});
      const before=J(x.db.get('payslips/fortnightly_2026-12-01_e1'));
      const r=await x.F.phistRecordEarlier(GOOD());
      s.ok('a draft for the period exists: draft-exists, with the way out in the message',r.ok===false&&r.code==='draft-exists'&&/open it on the Due tab/.test(r.message)&&!/pay run/.test(r.message),J(r.code));
      s.eq('...the draft is left exactly as it was and nothing was written',[J(x.db.get('payslips/fortnightly_2026-12-01_e1'))===before,writes(x).length].join(),'true,0');
    }
    // a draft the PAGE has never seen
    {
      const x=mkApp({dbSlips:[SL('e1')]});
      const r=await x.F.phistRecordEarlier(GOOD());
      s.eq('a draft that is only in the database (a stale page) still refuses',r.code,'draft-exists');
    }
    // overlap with a paid slip of every other cycle
    const paid=(e,o)=>SL(e,Object.assign({status:'paid',paidOn:'2026-12-08',paidBy:'Owner One',paidVia:''},o));
    const WEEK=paid('e1',{cycle:'weekly',periodStart:'2026-12-07',periodEnd:'2026-12-13',periodLabel:'7–13 Dec 2026',month:'2026-12'});
    const MONTH=paid('e1',{cycle:'monthly',periodStart:'2026-12-01',periodEnd:'2026-12-31',periodLabel:'December 2026',month:'2026-12'});
    const HALF2=paid('e1',{periodStart:'2026-12-16',periodEnd:'2026-12-31',periodLabel:'16–31 Dec 2026'});
    for(const[label,sl,input]of[
      ['a paid WEEKLY slip over days of the period',WEEK,GOOD()],
      ['a paid MONTHLY slip over the whole period',MONTH,GOOD()],
      ['a paid 15-day slip of the other half, for a monthly payment',HALF2,GOOD({cycle:'monthly',day:'2026-12-05',basic:'26000',net:'26000'})]
    ]){
      const x=mkApp({slips:[sl]});
      const r=await x.F.phistRecordEarlier(input);
      s.ok(label+': overlap, naming the other slip\'s period',r.ok===false&&r.code==='overlap'&&r.message.indexOf(sl.periodLabel)>=0,J(r.code)+' '+r.message);
      s.eq('...nothing was written',writes(x).length,0);
    }
    // the overlapping paid slip exists only in the database (the page never saw it)
    {
      const x=mkApp({dbSlips:[WEEK]});
      const r=await x.F.phistRecordEarlier(GOOD());
      s.eq('an overlap the page has never seen is still refused (judged on the SERVER)',r.code,'overlap');
    }
    // a paid slip of ANOTHER period does not block
    {
      const x=mkApp({slips:[paid('e1',{periodStart:'2026-11-16',periodEnd:'2026-11-30',periodLabel:'16–30 Nov 2026',month:'2026-11'})]});
      s.eq('a paid slip of a neighbouring period does not block',(await x.F.phistRecordEarlier(GOOD())).ok,true);
    }
    // another person's paid slip does not block
    {
      const x=mkApp({slips:[paid('e2',{})]});
      s.eq('another person\'s paid slip for the same period does not block',(await x.F.phistRecordEarlier(GOOD())).ok,true);
    }
    // an UNPAID slip of an overlapping other-cycle period does not block (only paid ones count)
    {
      const x=mkApp({slips:[SL('e1',{cycle:'weekly',periodStart:'2026-12-07',periodEnd:'2026-12-13',periodLabel:'7–13 Dec 2026'})]});
      s.eq('a DRAFT weekly slip over the same days does not block (it is not paid)',(await x.F.phistRecordEarlier(GOOD())).ok,true);
    }
    // legacy slips: a random id, no cycle fields, a month
    {
      const legacy=Object.assign(SL('e1',{status:'paid',paidOn:'2026-12-03'}),{id:'LEGACYRAND1'});
      delete legacy.cycle;delete legacy.periodStart;delete legacy.periodEnd;delete legacy.periodLabel;
      const x=mkApp({slips:[Object.assign({},legacy,{_id:'LEGACYRAND1'})]});
      const r=await x.F.phistRecordEarlier(GOOD({cycle:'monthly',day:'2026-12-05',basic:'26000',net:'26000'}));
      s.eq('a paid legacy slip (random id, no cycle) for the same month: already-paid',r.code,'already-paid');
      const y=mkApp({slips:[Object.assign({},legacy,{_id:'LEGACYRAND1'})]});
      s.eq('a paid legacy monthly slip overlapping a 15-day payment: overlap',(await y.F.phistRecordEarlier(GOOD())).code,'overlap');
      const lg2=Object.assign({},legacy,{_id:'LEGACYRAND2',status:'draft'});
      const z=mkApp({slips:[lg2]});
      s.eq('a draft legacy slip for the same month: draft-exists',(await z.F.phistRecordEarlier(GOOD({cycle:'monthly',day:'2026-12-05',basic:'26000',net:'26000'}))).code,'draft-exists');
    }
    // unreadable server list
    {
      const x=mkApp();x.db.fail.getDocs=p=>p==='payslips'?new Error('boom'):null;
      const r=await x.F.phistRecordEarlier(GOOD());
      s.ok('a failing server read: unread, nothing written',r.code==='unread'&&writes(x).length===0,J(r.code));
      const y=mkApp();y.db.fail.fromCache=true;
      const r2=await y.F.phistRecordEarlier(GOOD());
      s.ok('an offline-cache answer is not an answer: unread, nothing written',r2.code==='unread'&&writes(y).length===0,J(r2.code));
      // ...and the PAYSLIP list alone being a cache answer (the employee list is a server answer) is refused too
      const z=mkApp();const zo=z.F.getDocs;z.F.getDocs=async q=>{const rr=await zo(q);if(q.path==='payslips')rr.metadata={fromCache:true};return rr;};
      const r3=await z.F.phistRecordEarlier(GOOD());
      s.ok('a cached payslip list on its own: unread (the payslip guard, not masked by the employee-list one), nothing written',r3.code==='unread'&&/payslips/.test(r3.message)&&writes(z).length===0,J(r3.code)+' '+r3.message);
    }
    // offline
    {
      const x=mkApp({globals:{navigator:{onLine:false}}});
      const r=await x.F.phistRecordEarlier(GOOD());
      s.ok('offline: refused out loud, nothing written',r.code==='offline'&&writes(x).length===0,J(r.code));
    }
    // non-owners
    for(const[who,U]of[['Mustafa',MANAGER],['Arfat',ADVISOR],['a worker',WORKER]]){
      const x=mkApp({session:U});
      const r=await x.F.phistRecordEarlier(GOOD());
      s.ok(who+' is refused (forbidden), nothing written, no activity row',r.code==='forbidden'&&writes(x).length===0&&x.app.state.activity.length===0,J(r.code));
    }
    // the employee is gone
    {
      const x=mkApp({employees:[EMP('e1','Employee A',{__memOnly:true}),EMP('e2','Employee B')]});
      const r=await x.F.phistRecordEarlier(GOOD());
      s.ok('an employee the page knows but the database no longer has: missing, nothing written',r.code==='missing'&&writes(x).length===0,J(r.code));
      const y=mkApp();
      s.eq('an employee id the page does not know: missing',(await y.F.phistRecordEarlier(GOOD({employeeId:'nobody'}))).code,'missing');
    }
    // the document is built from the employee as the SERVER has it now
    {
      const x=mkApp();
      x.db.put('employees/e1',Object.assign(x.db.get('employees/e1'),{name:'Employee A (renamed)',designation:'Lead'}));
      const r=await x.F.phistRecordEarlier(GOOD());
      s.eq('the snapshots come from the live employee document, not the page\'s copy',[r.slip.employeeName,r.slip.designation].join('|'),'Employee A (renamed)|Lead');
    }
    // a rules refusal
    {
      const x=mkApp();x.db.fail.commit=()=>new Error('Missing or insufficient permissions.');
      const r=await x.F.phistRecordEarlier(GOOD());
      s.ok('a refused write: permission, nothing saved, the page list unchanged',r.code==='permission'&&!x.F.allPayslips.some(p=>p._id==='fortnightly_2026-12-01_e1'),J(r.code));
    }
    // a validation refusal from the pre-check writes nothing
    {
      const x=mkApp();
      const r=await x.F.phistRecordEarlier(GOOD({net:'1'}));
      s.ok('a bad figure is refused before any read or write',r.code==='bad-net'&&writes(x).length===0&&x.db.log.attempts===0,J(r.code));
    }
    // two presses at the same moment
    {
      const x=mkApp();
      const [a,b]=await Promise.all([x.F.phistRecordEarlier(GOOD()),x.F.phistRecordEarlier(GOOD())]);
      s.eq('two presses at once: exactly one wins, one document',[a.ok,b.ok].filter(Boolean).length+':'+x.db.ids('payslips').length,'1:1');
      s.eq('...and the second press is turned away at the door (busy), not left to race',[a.code||'ok',b.code||'ok'].join(),'ok,busy');
    }
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the writer: nothing is trusted from the page — the transaction re-reads');
  try{
    // an overlapping paid slip lands AFTER the pre-transaction read and before the commit
    const x=mkApp();
    const orig=x.F.getDocs;
    x.F.getDocs=async q=>{
      const r=await orig(q);
      if(q.path==='payslips')x.db.put('payslips/weekly_2026-12-07_e1',SL('e1',{cycle:'weekly',periodStart:'2026-12-07',periodEnd:'2026-12-13',periodLabel:'7–13 Dec 2026',status:'paid',paidOn:'2026-12-09'}));
      return r;
    };
    const r=await x.F.phistRecordEarlier(GOOD());
    s.ok('a paid slip that appears between the server read and the commit still refuses (overlap)',r.code==='overlap'&&!x.db.get('payslips/fortnightly_2026-12-01_e1'),J(r.code));
    // the same period gets paid by another tab in that window
    const y=mkApp();
    const orig2=y.F.getDocs;
    y.F.getDocs=async q=>{const rr=await orig2(q);if(q.path==='payslips')y.db.put('payslips/fortnightly_2026-12-01_e1',SL('e1',{status:'paid',paidOn:'2026-12-09'}));return rr;};
    const r2=await y.F.phistRecordEarlier(GOOD());
    s.ok('the same period paid in that window: already-paid, the paid slip is untouched',r2.code==='already-paid'&&y.db.get('payslips/fortnightly_2026-12-01_e1').paidOn==='2026-12-09',J(r2.code));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 3. LATER PAYROLL, MARK PAID ═════════════════════════
  s.section('a later processPayroll keeps the earlier payment and makes no second payable slip');
  try{
    const x=mkApp({employees:[EMP('e1','Employee A'),EMP('e2','Employee B')]});
    const rec=await x.F.phistRecordEarlier(GOOD());
    s.ok('recorded',rec.ok===true);
    const keep=J(x.db.get('payslips/fortnightly_2026-12-01_e1'));
    x.run(`_payrollCycle='fortnightly';_payrollPeriodKey='2026-12-01'`);
    x.app.state.toasts.length=0;x.app.state.confirms.length=0;
    await x.w('processPayroll')();
    s.ok('the pay run for that period went ahead for the other employee',x.db.get('payslips/fortnightly_2026-12-01_e2')!==undefined&&x.db.get('payslips/fortnightly_2026-12-01_e2').status==='draft',lastToast(x));
    s.eq('the earlier payment is byte for byte as it was, still paid',J(x.db.get('payslips/fortnightly_2026-12-01_e1')),keep);
    const mine=x.db.ids('payslips').filter(i=>x.db.get('payslips/'+i).employeeId==='e1');
    s.eq('there is exactly ONE payslip for Employee A and period (no second payable one)',J(mine),J(['fortnightly_2026-12-01_e1']));
    const runDoc=x.db.get('payroll_runs/fortnightly_2026-12-01');
    s.ok('the run exists and counts it among its payslips (the design accepts this, Q10 #11)',!!runDoc&&runDoc.totalEmployees>=1);
    s.eq('the employee balances were never moved by any of it',J([x.db.get('employees/e1').advanceBalance,x.db.get('employees/e1').loanBalance]),J([5000,8000]));
    // Re-process once more: still untouched
    x.app.state.toasts.length=0;await x.w('processPayroll')();
    s.eq('re-processing again leaves it untouched too',J(x.db.get('payslips/fortnightly_2026-12-01_e1')),keep);
    // mark-paid for an overlapping weekly draft of the same person is refused (it is a paid overlapping slip)
    const wk=Object.assign(SL('e1',{cycle:'weekly',periodStart:'2026-12-07',periodEnd:'2026-12-13',periodLabel:'7–13 Dec 2026',basicSalary:6000}),{_id:'weekly_2026-12-07_e1'});
    x.db.put('payslips/weekly_2026-12-07_e1',wk);x.F.allPayslips.push(wk);
    let err=null;try{await x.F._payMarkPaidTx('weekly_2026-12-07_e1');}catch(e){err=e;}
    s.ok('marking an overlapping weekly slip paid is refused: an earlier payment counts as a paid overlapping slip',!!err&&err.code==='overlap'&&err.message.indexOf('1–15 Dec 2026')>=0,err&&(err.code+' '+err.message));
    // and the other way round (already covered above): a monthly slip paid normally blocks a later earlier-payment
    const m=mkApp({slips:[SL('e1',{cycle:'monthly',periodStart:'2026-11-01',periodEnd:'2026-11-30',periodLabel:'November 2026',month:'2026-11',status:'paid',paidOn:'2026-11-30'})]});
    s.eq('a normally paid monthly slip blocks an earlier payment inside its month',(await m.F.phistRecordEarlier(GOOD({day:'2026-11-20',paidOn:'2026-11-25'}))).code,'overlap');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 4. THE HISTORY VIEW ═════════════════════════
  const PAID=(e,o)=>SL(e,Object.assign({status:'paid',paidOn:'2026-12-08',paidBy:'Stored Name',applied:{at:1,by:'afnan',advance:0,loan:0}},o));
  s.section('History: columns, filters, sorting and legacy slips');
  try{
    const NOV=o=>Object.assign({cycle:'monthly',periodStart:'2026-11-01',periodEnd:'2026-11-30',periodLabel:'November 2026',month:'2026-11'},o||{});
    const WKY={cycle:'weekly',periodStart:'2026-12-07',periodEnd:'2026-12-13',periodLabel:'7–13 Dec 2026',month:'2026-12'};
    const legacy=Object.assign(SL('e2',{status:'paid',paidOn:'2026-10-31',paidBy:'Old Name'}),{id:'LEGACYX',_id:'LEGACYX',month:'2026-10'});
    delete legacy.cycle;delete legacy.periodStart;delete legacy.periodEnd;delete legacy.periodLabel;delete legacy.payrollRunId;
    const unknown={_id:'NOPERIOD',id:'NOPERIOD',employeeId:'e1',employeeName:'Employee A',status:'draft',grossSalary:1,totalDeductions:0,netPayable:1};
    const slips=[PAID('e1'),SL('e2',{}),PAID('e1',NOV()),PAID('e2',Object.assign({},WKY)),legacy,unknown];
    const x=mkApp({slips});
    const h=host(x);
    x.F.phistRender(h);
    const rows=rowsOf(x,h);
    s.eq('one row per payslip',rows.length,6);
    const names=rows.map(r=>cellsOf(x,r)[1]);
    s.eq('newest period first, unknown period last, a legacy slip at its month',J(names),J(['7–13 Dec 2026','1–15 Dec 2026','1–15 Dec 2026','November 2026','October 2026','Unknown period']));
    const first=cellsOf(x,rows[0]);
    s.eq('columns: person, period, cycle, status, paid on, paid by, gross, deductions, net',J(first.slice(0,9)),J(['Employee B','7–13 Dec 2026','Weekly','Paid','2026-12-08','Owner One','PKR 13,000','PKR 0','PKR 13,000']));
    s.ok('the same period sorts by person name: Employee A before Employee B',cellsOf(x,rows[1])[0]==='Employee A'&&cellsOf(x,rows[2])[0]==='Employee B');
    const draft=cellsOf(x,rows[2]);
    s.eq('a draft reads Draft, no paid-on date, no paid-by',J([draft[3],draft[4],draft[5]]),J(['Draft','—','—']));
    const leg=cellsOf(x,rows.find(r=>cellsOf(x,r)[1]==='October 2026'));
    s.eq('a legacy slip (no cycle fields, no applied) is Monthly, its month is its period, paid-by is the stored name',J([leg[2],leg[1],leg[5]]),J(['Monthly','October 2026','Old Name']));
    s.eq('a slip with no readable period: label Unknown period, last',cellsOf(x,rows[5])[1],'Unknown period');
    s.eq('money is shown as PKR, and a figure that is not a number is a dash, never PKR 0',J([cellsOf(x,rows[5]).slice(6,9),x.run('_phistMoneyText(undefined)'),x.run('_phistMoneyText("12")'),x.run('_phistMoneyText(NaN)')]),J([['PKR 1','PKR 0','PKR 1'],'—','—','—']));
    // filters
    const sel=id=>x.dom.find(id);
    const pick=(id,v)=>{const el=sel(id);el.value=v;x.dom.dispatch(el,'change');return rowsOf(x,h);};
    s.eq('Person: Employee A\'s three slips',pick('phist-f-person','e1').length,3);
    s.eq('Person + Cycle (Monthly): the November slip and the one with no readable period (read as monthly)',pick('phist-f-cycle','monthly').length,2);
    s.eq('...and Month 2026-11: just the November slip; 2026-12: none',[pick('phist-f-month','2026-11').length,pick('phist-f-month','2026-12').length].join(),'1,0');
    s.ok('an empty result says so (not "No payslips yet")',/No payslips match these filters/.test(h.textContent)&&h.textContent.indexOf('No payslips yet')<0);
    pick('phist-f-person','');pick('phist-f-cycle','');pick('phist-f-month','');
    s.eq('Status Paid: 4 of 6',pick('phist-f-status','paid').length,4);
    s.eq('Status Not paid: 2 of 6',pick('phist-f-status','unpaid').length,2);
    pick('phist-f-status','');
    s.eq('Cycle 15 days: the two 1-15 Dec slips and nothing else',pick('phist-f-cycle','fortnightly').length,2);
    s.eq('Cycle Monthly includes the legacy slip, the November slip and the period-less one',pick('phist-f-cycle','monthly').length,3);
    s.eq('Cycle Weekly: one',pick('phist-f-cycle','weekly').length,1);
    pick('phist-f-cycle','');
    s.eq('Month 2026-10 is the legacy slip',pick('phist-f-month','2026-10').length,1);
    pick('phist-f-month','');
    s.eq('with everything cleared all six are back',rowsOf(x,h).length,6);
    const opts=id=>x.dom.all(sel(id),n=>n.tagName==='OPTION').map(o=>o._text||o.textContent);
    s.eq('the Month list is built from the data, newest first',J(opts('phist-f-month')),J(['All months','December 2026','November 2026','October 2026']));
    s.ok('the Person list names the latest snapshot plus the current username',opts('phist-f-person').indexOf('Employee A (user-e1)')>=0&&opts('phist-f-person').indexOf('Employee B (user-e2)')>=0,J(opts('phist-f-person')));
    // the sort's tie-breakers: period, then person NAME, then id
    {
      const z=mkApp({slips:[PAID('e5',{employeeName:'Zed Name'}),PAID('e6',{employeeName:'Alpha Name'}),PAID('e7',{employeeName:'Same Name',id:'b-id',_id:'b-id'}),PAID('e8',{employeeName:'Same Name',id:'a-id',_id:'a-id'})]});
      const hz=host(z);z.F.phistRender(hz);
      s.eq('the same period sorts by person NAME (not by id), then by id for the same name',J(rowsOf(z,hz).map(r=>cellsOf(z,r)[0]+'#'+z.dom.byClass(r,'phist-reprint').length)),J(['Alpha Name#1','Same Name#1','Same Name#1','Zed Name#1']));
      z.dom.click(z.dom.byClass(hz,'phist-reprint')[1]);
      s.eq('...and the two of the same name come in id order (a-id first)',z.calls[0][0],'a-id');
    }
    // a remembered filter whose value vanished does not hide everything
    pick('phist-f-month','2026-10');
    x.F.allPayslips.splice(0,x.F.allPayslips.length,PAID('e1'));
    const h2=host(x);x.F.phistRender(h2);
    s.eq('a remembered filter that no longer matches anything in the data is dropped, the rows show',rowsOf(x,h2).length,1);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('History: "paid by", the outside label, the note');
  try{
    const ext=Object.assign(PAID('e1',{notes:'Handed over in cash, receipt signed',applied:{at:1,by:'ammar',advance:0,loan:0}}),{paidExternally:true,recordedBy:'ammar',paidVia:'outside'});
    const byRec=Object.assign(PAID('e1',{periodStart:'2026-11-16',periodEnd:'2026-11-30',periodLabel:'16–30 Nov 2026',month:'2026-11'}),{recordedBy:'mustafa'});delete byRec.applied;
    const byName=PAID('e1',{periodStart:'2026-11-01',periodEnd:'2026-11-15',periodLabel:'1–15 Nov 2026',month:'2026-11',paidBy:'Legacy Display'});delete byName.applied;
    const none=PAID('e1',{periodStart:'2026-10-16',periodEnd:'2026-10-31',periodLabel:'16–31 Oct 2026',month:'2026-10',paidBy:''});delete none.applied;
    const unknownUser=PAID('e1',{periodStart:'2026-10-01',periodEnd:'2026-10-15',periodLabel:'1–15 Oct 2026',month:'2026-10',applied:{at:1,by:'gone-user',advance:0,loan:0}});
    const x=mkApp({slips:[ext,byRec,byName,none,unknownUser]});
    const h=host(x);x.F.phistRender(h);
    const rows=rowsOf(x,h);
    const by=l=>cellsOf(x,rows.find(r=>cellsOf(x,r)[1]===l));
    s.eq('applied.by (a username) shows the CURRENT display name',by('1–15 Dec 2026')[5],'Owner Two');
    s.eq('no applied.by: recordedBy is resolved the same way',by('16–30 Nov 2026')[5],'Manager One');
    s.eq('neither: the stored paidBy (a display name) as it is',by('1–15 Nov 2026')[5],'Legacy Display');
    s.eq('nothing at all: a dash',by('16–31 Oct 2026')[5],'—');
    s.eq('a username with no account in USER_DEFS shows as itself, not blank',by('1–15 Oct 2026')[5],'gone-user');
    s.eq('an outside payment says "Paid outside the app" (not just Paid)',by('1–15 Dec 2026')[3].indexOf('Paid outside the app')===0,true);
    const row=rows.find(r=>cellsOf(x,r)[1]==='1–15 Dec 2026');
    s.ok('its note is shown on the row and as a hover title',/Handed over in cash/.test(row.textContent)&&x.dom.byClass(row,'phist-td').some(td=>td.getAttribute('title')==='Handed over in cash, receipt signed'));
    s.ok('an ordinary paid slip carries no outside label',by('16–30 Nov 2026')[3]==='Paid');
    // a DRAFT with a stray paidExternally flag is a draft, not "paid outside"
    const odd=Object.assign(SL('e2',{}),{paidExternally:true});
    const y=mkApp({slips:[odd]});const h3=host(y);y.F.phistRender(h3);
    s.eq('a draft is never labelled paid outside, whatever flag it carries',cellsOf(y,rowsOf(y,h3)[0])[3],'Draft');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('History: a failed read is not an empty history');
  try{
    // 1. the loader says it failed
    const x=mkApp({slips:[],err:'Missing or insufficient permissions.'});
    const h=host(x);x.F.phistRender(h);
    s.ok('the error is shown, with the reason',/Payslips could not be read: Missing or insufficient permissions\./.test(h.textContent),h.textContent);
    s.ok('an error that already ends in a full stop is not given a second one',h.textContent.indexOf('..')<0&&/permissions\.(?!\.)/.test(h.textContent),h.textContent);
    s.ok('it does NOT say "No payslips yet"',h.textContent.indexOf('No payslips yet')<0);
    s.ok('there is a Retry button and no table',x.dom.byClass(h,'phist-retry').length===1&&rowsOf(x,h).length===0);
    // Retry reads the server again; success replaces the list and clears the error
    x.db.put('payslips/fortnightly_2026-12-01_e1',PAID('e1'));
    x.dom.click(x.dom.byClass(h,'phist-retry')[0]);
    await settle();
    s.ok('Retry re-reads: the slip appears, the error is gone',rowsOf(x,h).length===1&&h.textContent.indexOf('could not be read')<0,h.textContent);
    s.ok('allPayslips was refreshed (Reprint finds it)',x.F.allPayslips.some(p=>p._id==='fortnightly_2026-12-01_e1'));
    s.eq('the load-error flags were cleared',x.run('payslipsLoadError')+'|'+x.run('payslipsFromCache'),'null|false');
    // 2. Retry that fails again stays an error
    const y=mkApp({slips:[],err:'Missing or insufficient permissions.'});
    y.db.fail.getDocs=p=>p==='payslips'?new Error('unavailable'):null;
    const h2=host(y);y.F.phistRender(h2);
    y.dom.click(y.dom.byClass(h2,'phist-retry')[0]);await settle();
    s.ok('a Retry that fails says the new reason and keeps the Retry button',/could not be read: unavailable\./.test(h2.textContent)&&y.dom.byClass(h2,'phist-retry').length===1,h2.textContent);
    // 3. Retry answered from the offline cache is NOT success
    const z=mkApp({slips:[],err:'x'});z.db.fail.fromCache=true;
    const h3=host(z);z.F.phistRender(h3);z.dom.click(z.dom.byClass(h3,'phist-retry')[0]);await settle();
    s.ok('an offline-cache answer to Retry is still an error',/could not be read: only an offline copy/.test(h3.textContent)&&z.F.allPayslips.length===0,h3.textContent);
    // 4. an older hrm.js (no flags at all): Retry still works and the view's own state stands in
    const w=mkApp({slips:[],oldHrm:true});
    const h4=host(w);w.F.phistRender(h4);
    s.ok('without any load flags and without data, the view says "No payslips yet."',/No payslips yet\./.test(h4.textContent)&&w.dom.byClass(h4,'phist-retry').length===0);
    w.db.fail.getDocs=p=>p==='payslips'?new Error('boom'):null;
    // not reachable from the empty state; drive the retry directly and repaint
    await w.w('phistRetry')();
    s.ok('with no flags from hrm.js the view\'s own failed Retry is shown',/Payslips could not be read: boom\./.test(h4.textContent),h4.textContent);
    // 5. the data has not loaded at all
    const n=mkApp({slips:[],globals:{payrollDataLoaded:false}});const h5=host(n);n.F.phistRender(h5);
    s.ok('payslips not loaded yet is said, with Retry (never "No payslips yet")',/have not loaded yet/.test(h5.textContent)&&h5.textContent.indexOf('No payslips yet')<0&&n.dom.byClass(h5,'phist-retry').length===1);
    // 6. the offline copy line
    const c=mkApp({slips:[PAID('e1')],cacheFlag:true});const h6=host(c);c.F.phistRender(h6);
    s.ok('an offline copy: an amber line, and the rows still show',/Offline copy — may be out of date\./.test(h6.textContent)&&rowsOf(c,h6).length===1);
    const ok=mkApp({slips:[PAID('e1')]});const h7=host(ok);ok.F.phistRender(h7);
    s.ok('a clean read shows neither line',h7.textContent.indexOf('Offline copy')<0&&h7.textContent.indexOf('could not be read')<0);
    // 7. truly empty
    const e0=mkApp({slips:[]});const h8=host(e0);e0.F.phistRender(h8);
    s.ok('a clean, empty read says "No payslips yet."',/No payslips yet\./.test(h8.textContent));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('History: reprint, paging, audience and escaping');
  try{
    const x=mkApp({slips:[PAID('e1'),PAID('e2',{cycle:'weekly',periodStart:'2026-12-07',periodEnd:'2026-12-13',periodLabel:'7–13 Dec 2026'})]});
    const h=host(x);x.F.phistRender(h);
    const rows=rowsOf(x,h);
    const btns=x.dom.byClass(h,'phist-reprint');
    s.eq('one Reprint per row',btns.length,2);
    x.dom.click(btns[0]);
    s.eq('Reprint calls downloadPayslipPDF(slipId, employeeId) of THAT row',J(x.calls),J([['weekly_2026-12-07_e2','e2']]));
    x.dom.click(btns[1]);
    s.eq('...and of the other row',J(x.calls[1]),J(['fortnightly_2026-12-01_e1','e1']));
    // an older build with no printer
    const np=mkApp({slips:[PAID('e1')]});np.app.ctx.window.downloadPayslipPDF=undefined;
    const hn=host(np);np.F.phistRender(hn);np.app.state.toasts.length=0;np.dom.click(np.dom.byClass(hn,'phist-reprint')[0]);
    s.ok('no PDF function: a message, no throw',/not available/.test(lastToast(np)));
    // paging: 100 rows, then 100 more
    const many=[];for(let i=0;i<230;i++)many.push(PAID('e1',{cycle:'weekly',periodStart:'2026-12-07',periodEnd:'2026-12-13',periodLabel:'7–13 Dec 2026',id:'w'+String(i).padStart(3,'0'),_id:'w'+String(i).padStart(3,'0')}));
    const pg=mkApp({slips:many});const hp=host(pg);pg.F.phistRender(hp);
    s.eq('230 payslips show 100 rows first',rowsOf(pg,hp).length,100);
    const more=pg.dom.byClass(hp,'phist-more');
    s.ok('"Show 100 more" is offered, and the count says what is shown',more.length===1&&/Show 100 more/.test(more[0].textContent)&&/Showing 100 of 230 payslips/.test(hp.textContent));
    pg.dom.click(more[0]);
    s.eq('one click: 200 rows',rowsOf(pg,hp).length,200);
    pg.dom.click(pg.dom.byClass(hp,'phist-more')[0]);
    s.ok('another: all 230 and no more button',rowsOf(pg,hp).length===230&&pg.dom.byClass(hp,'phist-more').length===0);
    // audience
    const mg=mkApp({session:MANAGER,slips:[PAID('e1')]});const hm=host(mg);mg.F.phistRender(hm);
    s.ok('Mustafa sees the history and can reprint, but has no "Record" button',rowsOf(mg,hm).length===1&&mg.dom.byClass(hm,'phist-reprint').length===1&&mg.dom.byClass(hm,'phist-record').length===0);
    const ow=mkApp({slips:[PAID('e1')]});const ho=host(ow);ow.F.phistRender(ho);
    s.eq('an owner has the "Record an earlier payment" button',ow.dom.byClass(ho,'phist-record').length,1);
    let opened=0;ow.F.payRecordEarlierPayment=()=>{opened++;};
    ow.dom.click(ow.dom.byClass(ho,'phist-record')[0]);
    s.eq('...and it opens the dialog',opened,1);
    // hrm.js's own strip shows a "Record earlier payment" button for owners: this view does not draw a second one beside it
    const dup=mkApp({slips:[PAID('e1')]});
    const strip=dup.dom.mk('button');strip.setAttribute('id','payroll-earlier-btn');dup.dom.body.appendChild(strip);
    const hd=host(dup);dup.F.phistRender(hd);
    s.eq('with hrm.js\'s own button on the page there is no duplicate button in the view',dup.dom.byClass(hd,'phist-record').length,0);
    dup.run("_payrollView='history'");
    s.ok('hrm.js\'s History strip points at the global payRecordEarlierPayment (the hook contract)',/payRecordEarlierPayment\(\)/.test(dup.run('_hrmAPayrollTabsHTML()'))&&dup.run('typeof payRecordEarlierPayment')==='function');
    const af=mkApp({session:ADVISOR,slips:[PAID('e1')]});const ha=host(af);af.F.phistRender(ha);
    s.ok('Arfat (a manager outside the payroll audience) sees no history and no data',rowsOf(af,ha).length===0&&/is for Afnan, Ammar and Mustafa/.test(ha.textContent)&&ha.textContent.indexOf('Employee')<0);
    const wk=mkApp({session:WORKER,slips:[PAID('e1')]});const hw=host(wk);wk.F.phistRender(hw);
    s.ok('a worker sees nothing',rowsOf(wk,hw).length===0);
    // hostile text
    const EVIL='<img src=x onerror=alert(1)>Employee A';
    const hx=mkApp({slips:[Object.assign(PAID('e1',{employeeName:EVIL,notes:'<script>alert(2)</script>'}),{paidExternally:true,recordedBy:'afnan',paidBy:'<b>x</b>'})],
      employees:[EMP('e1','<i>Bad</i>',{username:'<u>name</u>'}),EMP('e2','Employee B')]});
    const hh=host(hx);hx.F.phistRender(hh);
    const all=hx.dom.all(hh,n=>true).map(n=>n.tagName);
    s.ok('a hostile name or note creates no element (no IMG, SCRIPT, B, I, U)',['IMG','SCRIPT','B','I','U'].every(t=>all.indexOf(t)<0),J(all.filter((v,i,a)=>a.indexOf(v)===i)));
    s.ok('...and it is on the page as plain text',hh.textContent.indexOf(EVIL)>=0&&hh.textContent.indexOf('<script>alert(2)</script>')>=0);
    s.ok('the source builds no HTML string from data (no innerHTML / outerHTML / insertAdjacentHTML / document.write / eval)',!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(fs.readFileSync(SRC,'utf8').replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'')));
    // the hook contract
    s.ok('the three hook names are plain global functions',['phistRender','payRecordEarlierPayment'].every(n=>x.run(`typeof ${n}`)==='function'));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 5. THE DIALOG ═════════════════════════
  s.section('the dialog: opens for owners only, fills sensibly, saves through the writer');
  try{
    // Mustafa: refused, no modal
    const mg=mkApp({session:MANAGER});
    mg.F.payRecordEarlierPayment();
    s.ok('Mustafa: a refusal toast and no dialog',/Only Afnan or Ammar/.test(lastToast(mg))&&!mg.dom.find('phist-earlier-back'));
    const x=mkApp({employees:[EMP('e1','Employee A'),EMP('e2','Employee B',{payCycle:'monthly',status:'inactive'}),EMP('e3','<img src=x onerror=alert(1)>',{username:'bad<b>'})]});
    x.F.payRecordEarlierPayment();
    const back=x.dom.find('phist-earlier-back');
    s.ok('an owner gets the dialog',!!back);
    const ins=x.dom.byClass(back,'phist-in');
    const [empSel,cycSel,dayIn,basicIn,absentIn,otherIn,netIn,paidIn,noteIn]=ins;
    s.eq('nine inputs: employee, cycle, day, basic, absent, other, net, paid on, note',ins.length,9);
    const optTexts=x.dom.all(empSel,n=>n.tagName==='OPTION').map(o=>o._text);
    // (changed with review finding R1: an inactive record with no active twin is a real former employee, labelled so; it was "— inactive")
    s.ok('the active ones are offered, the inactive one with no active twin marked as a former employee',optTexts.indexOf('Employee B (user-e2) — former employee')>=0&&optTexts.indexOf('Employee A (user-e1)')>=0,J(optTexts));
    s.ok('a hostile employee name is an option\'s TEXT, not markup',optTexts.some(t=>t.indexOf('<img src=x onerror=alert(1)>')===0)&&x.dom.all(back,n=>n.tagName==='IMG').length===0);
    const fire=(el,v)=>{if(v!==undefined)el.value=v;x.dom.dispatch(el,'change');};
    fire(empSel,'e1');
    s.eq('choosing a person selects THEIR cycle',cycSel.value,'fortnightly');
    s.eq('...and suggests that cycle\'s period pay as the basic (26000 / 2)',basicIn.value,'13000');
    fire(dayIn,'2026-12-05');
    s.ok('a day shows the canonical period',/Period: 1–15 Dec 2026 \(2026-12-01 to 2026-12-15\)/.test(back.textContent),back.textContent.slice(0,300));
    fire(cycSel,'monthly');
    s.ok('a cycle that is not the person\'s shows a warning (not a refusal)',/is on the 15 days cycle; you chose Monthly/.test(back.textContent));
    s.eq('...and the suggested basic follows the cycle until it has been typed',basicIn.value,'26000');
    fire(cycSel,'fortnightly');
    basicIn.value='13000';x.dom.dispatch(basicIn,'input');
    fire(empSel,'e2');
    s.eq('a typed basic is not overwritten by another cycle suggestion until another person is chosen',cycSel.value,'monthly');
    fire(empSel,'e1');
    fire(netIn,'13000');fire(paidIn,'2026-12-05');fire(noteIn,'  Paid in cash by the owner  ');
    s.ok('the hint shows what the net should be',/Basic − Absent − Other = PKR 13,000/.test(back.textContent));
    const save=x.dom.byClass(back,'phist-save')[0];
    // a refusal is shown inside the dialog and nothing is written
    fire(netIn,'12999');
    x.dom.click(save);await settle();
    const errBox=x.dom.byClass(back,'phist-error')[0];
    s.ok('a bad net is explained in the dialog (alert), nothing written, no confirm asked',/Net paid must equal/.test(errBox.textContent)&&writes(x).length===0&&x.app.state.confirms.length===0,errBox.textContent);
    fire(netIn,'13000');
    // declining the confirm writes nothing
    x.F.confirm=()=>false;
    x.dom.click(save);await settle();
    s.eq('declining the confirmation writes nothing and keeps the dialog',[writes(x).length,!!x.dom.find('phist-earlier-back')].join(),'0,true');
    // accepted
    let asked='';x.F.confirm=m=>{asked=m;return true;};
    x.dom.click(save);await settle(60);
    s.ok('the confirmation says what it does: paid outside, no balance/loan/advance changed, net and date',/PAID OUTSIDE THE APP/.test(asked)&&/does not move any advance, loan or other balance/.test(asked)&&/PKR 13,000/.test(asked)&&/2026-12-05/.test(asked),asked);
    s.eq('accepted: exactly one write, the payslip',J(paths(x)),J(['payslips/fortnightly_2026-12-01_e1']));
    s.ok('the dialog closed and a toast said what happened',!x.dom.find('phist-earlier-back')&&/1–15 Dec 2026 paid outside the app/.test(lastToast(x)),lastToast(x));
    s.eq('the note was trimmed on its way in',x.db.get('payslips/fortnightly_2026-12-01_e1').notes,'Paid in cash by the owner');
    // the same again shows the refusal inside the dialog
    x.F.payRecordEarlierPayment();
    const b2=x.dom.find('phist-earlier-back'),i2=x.dom.byClass(b2,'phist-in');
    const f2=(el,v)=>{el.value=v;x.dom.dispatch(el,'change');};
    f2(i2[0],'e1');f2(i2[2],'2026-12-05');f2(i2[6],'13000');f2(i2[7],'2026-12-05');f2(i2[8],'again');
    x.dom.click(x.dom.byClass(b2,'phist-save')[0]);await settle(60);
    s.ok('a second record of the same period is refused INSIDE the dialog (already paid), which stays open',/already has a paid payslip for 1–15 Dec 2026/.test(x.dom.byClass(b2,'phist-error')[0].textContent)&&!!x.dom.find('phist-earlier-back'));
    x.dom.click(x.dom.all(b2,n=>n.tagName==='BUTTON'&&n.textContent==='Cancel')[0]);
    s.ok('Cancel closes it',!x.dom.find('phist-earlier-back'));
    // the backdrop closes it
    x.F.payRecordEarlierPayment();const b3=x.dom.find('phist-earlier-back');x.dom.dispatch(b3,'click',{target:b3});
    s.ok('a click on the backdrop closes it',!x.dom.find('phist-earlier-back'));
    // no employee list
    const nl=mkApp({globals:{hrmDataLoaded:false}});nl.F.payRecordEarlierPayment();
    s.ok('an employee list that has not loaded: a message, no dialog',/has not loaded/.test(lastToast(nl))&&!nl.dom.find('phist-earlier-back'));
    // after a record, the History view (when mounted) shows the new row
    const hv=mkApp({slips:[]});const hh=host(hv);hv.F.phistRender(hh);
    await hv.F.phistRecordEarlier(GOOD());
    hv.F.phistRender(hh);
    s.ok('the History view shows the recorded payment as "Paid outside the app"',rowsOf(hv,hh).length===1&&/Paid outside the app/.test(hh.textContent));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}


  // ═════════════════════════ 5b. INACTIVE COPIES (review finding R1) ═════════════════════════
  // Payroll's double-pay guards are per employeeId; the employee list holds many inactive copies of people who also have an active
  // record. A payment recorded on a copy would be drafted and paid again on the active record, so a copy is never offered or accepted
  // while an active record shares its login name.
  s.section('R1: the earlier-payment list offers active records first and never an inactive copy of an active person');
  try{
    const E=(id,name,username,status)=>EMP(id,name,{username,status:status||'active'});
    const emps=[
      E('zz9','Employee G','user-g','inactive'),E('c1','Employee A','user-e1','inactive'),E('g0','Employee G','user-g'),
      E('c2','Employee A',' USER-E1 ','inactive'),E('e1','Employee A','user-e1'),
      E('g1','Employee G','user-g','inactive'),E('g2','Employee G','user-g','inactive'),E('g3','Employee G','User-G','inactive'),
      E('h1','Employee H','user-h','inactive'),E('h3','Employee H','user-h','inactive'),E('h2','Employee H','user-h','inactive'),   // no active H: real former employee x3
      E('f1','Employee F','user-f','inactive'),
      E('m0','Employee M','','active'),E('n1','Employee N','','inactive'),   // no username: no twin by the rule (even beside an active record with none), so offered
      E('t1','Employee T','user-t','inactive'),E('t2','Employee T','user-t','inactive')   // twins of each other, none active: both offered
    ];
    const x=mkApp({employees:emps});
    x.F.payRecordEarlierPayment();
    const back=x.dom.find('phist-earlier-back');
    const sel=x.dom.byClass(back,'phist-in')[0];
    const opts=x.dom.all(sel,n=>n.tagName==='OPTION').map(o=>({v:o.value,t:o._text}));
    const vals=opts.slice(1).map(o=>o.v);
    s.eq('the list: active records first (by name, then id), then the former employees (by name, then id), nothing else',J(vals),J(['e1','g0','m0','f1','h1','h2','h3','n1','t1','t2']));
    s.ok('an inactive copy whose login name matches an active record is not offered, however the case or spaces differ',['c1','c2','zz9','g1','g2','g3'].every(id=>vals.indexOf(id)<0),J(vals));
    s.ok('an inactive record with no active twin is still offered, labelled as a former employee',opts.some(o=>o.v==='f1'&&o.t==='Employee F (user-f) — former employee'),J(opts));
    s.ok('three identical-looking inactive records with no active twin are all offered (nothing says which is real), in id order',J(vals.filter(v=>/^h/.test(v)))===J(['h1','h2','h3']));
    s.ok('two inactive records that are only each other\'s twins are both offered',vals.indexOf('t1')>=0&&vals.indexOf('t2')>=0);
    s.ok('an inactive record with no username has no twin by the rule and is offered',vals.indexOf('n1')>=0);
    s.eq('only ONE "Employee G" entry although six records carry that name (the active one)',opts.filter(o=>/^Employee G /.test(o.t)).map(o=>o.v).join(),'g0');
    s.ok('no active record is labelled former, and no inactive one is offered unlabelled',opts.slice(1).every(o=>(/ — former employee$/.test(o.t))===(['f1','h1','h2','h3','n1','t1','t2'].indexOf(o.v)>=0)),J(opts));
    // the pure list helper on its own: junk input is harmless
    s.eq('the list helper copes with a non-list and with holes',[J(x.F._phistEarlierPeople(null)),x.F._phistEarlierPeople([null,{},{_id:'a',name:'N'}]).length].join('|'),'[]|1');
    // a value that is not on the list cannot be saved through the dialog
    const fire=(el,v)=>{el.value=v;x.dom.dispatch(el,'change');};
    fire(sel,'c1');
    const ins=x.dom.byClass(back,'phist-in');
    fire(ins[2],'2026-12-05');fire(ins[3],'13000');fire(ins[6],'13000');fire(ins[7],'2026-12-05');fire(ins[8],'by hand');
    x.F.confirm=()=>true;
    let crashed='';const onRej=e=>{crashed=String(e&&e.message||e);};process.on('unhandledRejection',onRej);   // a broken handler must fail an assertion, not end the run
    x.dom.click(x.dom.byClass(back,'phist-save')[0]);await settle(40);
    process.removeListener('unhandledRejection',onRej);
    s.ok('typing the id of a hidden copy into the select does not select it: "Choose an employee", nothing written, nothing thrown',/Choose an employee/.test(x.dom.byClass(back,'phist-error')[0].textContent)&&writes(x).length===0&&crashed==='',x.dom.byClass(back,'phist-error')[0].textContent+' '+crashed);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('R1: the pure check refuses an inactive copy of an active person');
  try{
    const act=EMP('e1','Employee A',{username:'user-e1',payCycle:'fortnightly'});
    const copy=EMP('c1','Employee A',{username:'user-e1',status:'inactive'});
    const copyCase=EMP('c2','Employee A',{username:'  USER-E1',status:'inactive'});
    const former=EMP('f1','Employee F',{username:'user-f',status:'inactive'});
    const list=[act,copy,copyCase,former,EMP('e2','Employee B')];
    const x_twin=(emp,list)=>F._phistActiveTwin(emp,list);
    const run=(emp,employees,input)=>F.payEarlierCheck(input||GOOD({employeeId:emp._id}),{emp,employees,today:TODAY,now:NOW});
    const r=run(copy,list);
    s.ok('an inactive copy with an active twin: refused, code inactive-copy',r.ok===false&&r.code==='inactive-copy'&&r.doc===null,J(r.code));
    s.ok('...the message tells the owner to pick the person\'s active record',/active record/.test(r.message)&&/Employee A/.test(r.message),r.message);
    s.eq('the same with different case and spaces in the login name',run(copyCase,list).code,'inactive-copy');
    s.ok('a real former employee (no active twin) is accepted',run(former,list).ok===true);
    s.ok('the active record itself is accepted although copies exist',run(act,list).ok===true);
    s.ok('an inactive record whose only twins are inactive is accepted',run(copy,[copy,copyCase]).ok===true);
    s.ok('the helper: an active record is never its own twin, and two records with no login name are not twins',x_twin(act,[act])===null&&x_twin(EMP('n1','Employee N',{username:'',status:'inactive'}),[EMP('m0','Employee M',{username:''})])===null,'');
    s.ok('an inactive record with no username is accepted',run(EMP('n1','Employee N',{username:'',status:'inactive'}),[act,EMP('n1','Employee N',{username:'',status:'inactive'})]).ok===true);
    s.ok('without a list to look in the check does not judge copies (the older callers are unchanged)',F.payEarlierCheck(GOOD({employeeId:'c1'}),{emp:copy,today:TODAY,now:NOW}).ok===true);
    // order: the owner and the employee come first; the inactive-copy check comes before the cycle, day and amounts
    s.eq('a non-owner is refused as forbidden before the copy is looked at',F.payEarlierCheck(GOOD(),{emp:copy,employees:list,user:{u:'mustafa',name:'M'},today:TODAY,now:NOW}).code,'forbidden');
    s.eq('a copy is refused before a bad cycle / bad amount is reported',run(copy,list,GOOD({cycle:'nope',basic:'x'})).code,'inactive-copy');
    s.eq('no employee is still "missing"',F.payEarlierCheck(GOOD(),{emp:null,employees:list,today:TODAY,now:NOW}).code,'missing');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('R1: the writer refuses an inactive copy even when the dialog is bypassed');
  try{
    const E=(id,name,username,status)=>EMP(id,name,{username,status:status||'active'});
    const base=()=>[E('e1','Employee A','user-e1'),E('c1','Employee A','user-e1','inactive'),E('f1','Employee F','user-f','inactive'),E('e2','Employee B','user-e2')];
    // 1. called directly with the copy's id: refused by the code, nothing written
    {
      const x=mkApp({employees:base()});
      const r=await x.F.phistRecordEarlier(GOOD({employeeId:'c1'}));
      s.ok('the copy\'s id sent straight to the writer: refused inactive-copy',r.ok===false&&r.code==='inactive-copy'&&/active record/.test(r.message),J(r.code)+' '+r.message);
      s.ok('...nothing was written (no transaction, no payslip, no activity row) and the page list was not touched',writes(x).length===0&&x.db.ids('payslips').length===0&&x.app.state.activity.length===0&&x.F.allPayslips.length===0);
      s.eq('...the same period can then be recorded on the ACTIVE record (the success path is unchanged)',[(await x.F.phistRecordEarlier(GOOD({employeeId:'e1'}))).ok,J(paths(x))].join('|'),'true|'+J(['payslips/fortnightly_2026-12-01_e1']));
    }
    // 2. the page's list is stale: it does not hold the active record, the database does
    {
      const x=mkApp({employees:base()});
      const i=x.F.allEmployees.findIndex(e=>e._id==='e1');x.F.allEmployees.splice(i,1);
      s.eq('(setup) the page list no longer holds the active record',x.F.allEmployees.some(e=>e._id==='e1'),false);
      const r=await x.F.phistRecordEarlier(GOOD({employeeId:'c1'}));
      s.ok('the active twin is found in the list the writer re-reads from the SERVER: inactive-copy, nothing written',r.code==='inactive-copy'&&writes(x).length===0,J(r.code));
    }
    // 3. the page copy of the record says active but the database says inactive (the page is stale the other way)
    {
      const x=mkApp({employees:base()});
      x.db.put('employees/e1',Object.assign(x.db.get('employees/e1'),{status:'inactive'}));   // the person was deactivated: no active twin any more
      const r=await x.F.phistRecordEarlier(GOOD({employeeId:'c1'}));
      s.ok('the page list still shows an active twin, so the quick refusal stands (conservative; reload the page)',r.code==='inactive-copy'&&writes(x).length===0,J(r.code));
    }
    // 4. the twin turns active between the list read and the commit: the transaction's own reads catch it
    {
      const x=mkApp({employees:base().map(e=>e._id==='e1'?Object.assign(e,{status:'inactive'}):e)});
      const i=x.F.allEmployees.findIndex(e=>e._id==='e1');x.F.allEmployees.splice(i,1);   // the page does not know it either
      const orig=x.F.getDocs;
      x.F.getDocs=async q=>{const rr=await orig(q);if(q.path==='employees')x.db.put('employees/e1',Object.assign(x.db.get('employees/e1'),{status:'active'}));return rr;};
      const r=await x.F.phistRecordEarlier(GOOD({employeeId:'c1'}));
      s.ok('a twin that becomes active after the list read is still caught inside the transaction: inactive-copy, nothing written',r.code==='inactive-copy'&&writes(x).length===0&&x.db.ids('payslips').length===0,J(r.code));
    }
    // 5. a real former employee is accepted through the writer
    {
      const x=mkApp({employees:base()});
      const r=await x.F.phistRecordEarlier(GOOD({employeeId:'f1'}));
      s.ok('a real former employee (inactive, no active record with that login) is recorded',r.ok===true&&J(paths(x))===J(['payslips/fortnightly_2026-12-01_f1']),J(r.code));
    }
    // 6. an active record with copies is unaffected
    {
      const x=mkApp({employees:base()});
      const r=await x.F.phistRecordEarlier(GOOD({employeeId:'e1'}));
      s.ok('the active record of a person who also has copies is recorded normally',r.ok===true&&x.db.log.txCommits===1,J(r.code));
    }
    // 7. the employee list read: unread when it fails or is an offline cache answer, before anything is written
    {
      const x=mkApp({employees:base()});x.db.fail.getDocs=p=>p==='employees'?new Error('boom'):null;
      const r=await x.F.phistRecordEarlier(GOOD({employeeId:'e1'}));
      s.ok('a failing employee-list read: unread, nothing written',r.code==='unread'&&/employee list/.test(r.message)&&writes(x).length===0,J(r.code)+' '+r.message);
      const y=mkApp({employees:base()});
      const o=y.F.getDocs;y.F.getDocs=async q=>{const rr=await o(q);if(q.path==='employees')rr.metadata={fromCache:true};return rr;};
      const r2=await y.F.phistRecordEarlier(GOOD({employeeId:'e1'}));
      s.ok('an offline-cache answer for the employee list is not an answer: unread, nothing written',r2.code==='unread'&&writes(y).length===0,J(r2.code));
    }
    // 8. the refusal text is what the dialog shows
    {
      const x=mkApp({employees:base()});
      const r=await x.F.phistRecordEarlier(GOOD({employeeId:'c1'}));
      s.ok('the writer\'s refusal is the check\'s message (one wording)',r.message===x.F.payEarlierCheck(GOOD({employeeId:'c1'}),{emp:x.F.allEmployees.find(e=>e._id==='c1'),employees:x.F.allEmployees,today:TODAY,now:NOW}).message,r.message);
    }
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 5c. ADJACENT AND OVERLAPPING PERIODS (11 Nov outside payments) ═════════════════════════
  // One outside payment can cover two consecutive 15-day periods, so the owner enters TWO earlier-payment payslips for the SAME
  // person. Periods that touch on consecutive days (15 Nov | 16 Nov) are NOT overlapping; a period that shares even one day is.
  // These drive the REAL check path: payEarlierCheck + phistRecordEarlier over hrm.js's _payOverlap / _payOverlapSlipIds and the
  // in-memory Firestore (real optimistic transactions). Today is 2026-12-10, so every November period is in the past.
  s.section('adjacent periods: two 15-day halves of one person both save; a period sharing a day is refused');
  try{
    const NOVH1=GOOD({day:'2026-11-05',paidOn:'2026-11-20'});                    // 1-15 Nov (15-day cycle)
    const NOVH2=GOOD({day:'2026-11-20',paidOn:'2026-11-30'});                    // 16-30 Nov
    const NOVM=GOOD({cycle:'monthly',day:'2026-11-10',basic:'26000',net:'26000',paidOn:'2026-11-30'});   // 1-30 Nov
    const WK=(day)=>GOOD({cycle:'weekly',day,basic:'6000',net:'6000',paidOn:day});   // the Mon-Sun week holding `day`, paid that day
    const ID1='fortnightly_2026-11-01_e1',ID2='fortnightly_2026-11-16_e1';
    // the pure check builds both halves with the periods the owner expects, and never looks at the other half
    {
      const c1=F.payEarlierCheck(NOVH1,{emp:A0.F.allEmployees[0],today:TODAY,now:NOW}),c2=F.payEarlierCheck(NOVH2,{emp:A0.F.allEmployees[0],today:TODAY,now:NOW});
      s.eq('the pure check: 1-15 Nov and 16-30 Nov are two different canonical periods that touch',[c1.ok,c2.ok,c1.doc.periodStart,c1.doc.periodEnd,c2.doc.periodStart,c2.doc.periodEnd,c1.doc.id,c2.doc.id].join('|'),
        ['true','true','2026-11-01','2026-11-15','2026-11-16','2026-11-30',ID1,ID2].join('|'));
    }
    // 1. H1 then H2, the SAME person, the SAME app (the page's list and the database both hold the first when the second is recorded)
    {
      const x=mkApp();
      const r1=await x.F.phistRecordEarlier(NOVH1);
      const r2=await x.F.phistRecordEarlier(NOVH2);
      s.ok('1-15 Nov then 16-30 Nov for the same person: BOTH are recorded (no overlap refusal between touching periods)',r1.ok===true&&r2.ok===true,J([r1.code,r1.message,r2.code,r2.message]));
      s.eq('...two transaction commits, two payslips, no other write',[x.db.log.txCommits,J(paths(x).sort())].join('|'),'2|'+J([ID1,ID2].map(i=>'payslips/'+i).sort()));
      const a=x.db.get('payslips/'+ID1),b=x.db.get('payslips/'+ID2);
      s.ok('...both stored paid, outside the app, each its own period',a.status==='paid'&&b.status==='paid'&&a.paidExternally===true&&b.paidExternally===true&&a.periodEnd==='2026-11-15'&&b.periodStart==='2026-11-16');
      s.eq('...the page\'s list holds both',x.F.allPayslips.filter(p=>p.employeeId==='e1'&&p.status==='paid').map(p=>p._id).sort().join(),[ID1,ID2].sort().join());
      s.eq('...the employee, loans and advances were not touched',paths(x).filter(p=>/^(employees|loans|advance_requests|payroll_runs)\//.test(p)).length,0);
      // a third attempt at the first half is still the same period, not an overlap
      s.eq('...the same half again is refused as already-paid (a same period, not "overlap")',(await x.F.phistRecordEarlier(NOVH1)).code,'already-paid');
    }
    // 2. H2 then H1 (the opposite order)
    {
      const x=mkApp();
      const r2=await x.F.phistRecordEarlier(NOVH2),r1=await x.F.phistRecordEarlier(NOVH1);
      s.ok('16-30 Nov then 1-15 Nov: both are recorded too',r1.ok===true&&r2.ok===true,J([r2.code,r2.message,r1.code,r1.message]));
    }
    // 3. the database holds the first half and the page has never seen it (a second tab / another owner): still no false refusal
    {
      const c1=F.payEarlierCheck(NOVH1,{emp:A0.F.allEmployees[0],today:TODAY,now:NOW}).doc;
      const x=mkApp({dbSlips:[Object.assign({_id:c1.id},c1)]});
      const r=await x.F.phistRecordEarlier(NOVH2);
      s.ok('the first half exists only in the database (a stale page): the second half still saves',r.ok===true,J([r.code,r.message]));
    }
    // 4. a different person is never affected
    {
      const x=mkApp();
      await x.F.phistRecordEarlier(NOVH1);await x.F.phistRecordEarlier(NOVH2);
      const r=await x.F.phistRecordEarlier(GOOD({employeeId:'e2',day:'2026-11-05',paidOn:'2026-11-20'}));
      s.ok('another person\'s 1-15 Nov is not blocked by the first person\'s two halves',r.ok===true,J([r.code,r.message]));
    }
    // 5. a period across a month boundary touches, it does not overlap: 16-31 Oct | 1-15 Nov | 16-30 Nov, and 30 Nov weeks
    {
      const x=mkApp();
      const o2=await x.F.phistRecordEarlier(GOOD({day:'2026-10-20',paidOn:'2026-10-31'}));
      const n1=await x.F.phistRecordEarlier(NOVH1),n2=await x.F.phistRecordEarlier(NOVH2);
      s.ok('16-31 Oct, 1-15 Nov and 16-30 Nov in a row for one person: all three are recorded',o2.ok&&n1.ok&&n2.ok,J([o2.code,n1.code,n2.code]));
    }
    // 6. GENUINE overlaps are still refused, and the message names the period it overlaps
    {
      const x=mkApp();await x.F.phistRecordEarlier(NOVH1);
      const wk=await x.F.phistRecordEarlier(WK('2026-11-12'));             // Mon 9 - Sun 15 Nov, inside 1-15 Nov
      s.ok('a week inside the recorded half (9-15 Nov after 1-15 Nov) is refused: overlap, naming 1–15 Nov 2026',wk.ok===false&&wk.code==='overlap'&&wk.message.indexOf('1–15 Nov 2026')>=0,J([wk.code,wk.message]));
      s.eq('...nothing more was written',x.db.log.txCommits,1);
      const mo=await x.F.phistRecordEarlier(NOVM);
      s.ok('the whole month after the first half: overlap',mo.ok===false&&mo.code==='overlap'&&mo.message.indexOf('1–15 Nov 2026')>=0,J([mo.code,mo.message]));
      const wk2=await x.F.phistRecordEarlier(WK('2026-11-17'));              // Mon 16 - Sun 22 Nov: touches 1-15 Nov, so it is allowed
      s.ok('the week right after the first half (16-22 Nov) touches it and is recorded',wk2.ok===true,J([wk2.code,wk2.message]));
      const h2=await x.F.phistRecordEarlier(NOVH2);                          // 16-30 Nov overlaps the week 16-22 Nov just recorded
      s.ok('...and now the second half overlaps that week: overlap, naming 16–22 Nov 2026',h2.ok===false&&h2.code==='overlap'&&h2.message.indexOf('16–22 Nov 2026')>=0,J([h2.code,h2.message]));
    }
    // 7. the case "11-10..11-20 after 11-01..11-15": no canonical period is 10-20, so seed a paid slip with exactly those dates
    //    (legacy / hand-made periods are read as stored) and require BOTH halves to be refused, and a slip 11-15..11-29 too
    {
      const mid=Object.assign(SL('e1',{status:'paid',paidOn:'2026-11-22',paidBy:'Owner One',periodStart:'2026-11-10',periodEnd:'2026-11-20',periodLabel:'10–20 Nov 2026',month:'2026-11'}),{id:'odd_2026-11-10_e1'});
      const x=mkApp({slips:[Object.assign({_id:'odd_2026-11-10_e1'},mid)]});
      const r1=await x.F.phistRecordEarlier(NOVH1),r2=await x.F.phistRecordEarlier(NOVH2);
      s.ok('a paid 10-20 Nov slip blocks 1-15 Nov (shares 10-15) AND 16-30 Nov (shares 16-20)',r1.code==='overlap'&&r2.code==='overlap'&&writes(x).length===0,J([r1.code,r2.code,writes(x).length]));
      const edge=Object.assign(SL('e1',{status:'paid',paidOn:'2026-11-22',paidBy:'Owner One',periodStart:'2026-11-15',periodEnd:'2026-11-29',periodLabel:'15–29 Nov 2026',month:'2026-11'}),{id:'odd_2026-11-15_e1'});
      const y=mkApp({slips:[Object.assign({_id:'odd_2026-11-15_e1'},edge)]});
      s.eq('a paid slip that shares exactly ONE day (15 Nov) with 1-15 Nov is an overlap',(await y.F.phistRecordEarlier(NOVH1)).code,'overlap');
      const z=mkApp({slips:[Object.assign({_id:'odd_2026-11-16_e1'},Object.assign({},edge,{id:'odd_2026-11-16_e1',periodStart:'2026-11-16',periodEnd:'2026-11-29',periodLabel:'16–29 Nov 2026'}))]});
      s.eq('a paid slip that starts the day AFTER 1-15 Nov ends does not block it',(await z.F.phistRecordEarlier(NOVH1)).ok,true);
    }
    // 8. a monthly payment against the two halves, in every order
    {
      const x=mkApp();await x.F.phistRecordEarlier(NOVM);
      const a=await x.F.phistRecordEarlier(NOVH1),b=await x.F.phistRecordEarlier(NOVH2);
      s.ok('the month first, then either half: both halves are refused (overlap, naming November 2026)',a.code==='overlap'&&b.code==='overlap'&&a.message.indexOf('November 2026')>=0&&x.db.log.txCommits===1,J([a.code,b.code,x.db.log.txCommits]));
      const y=mkApp();await y.F.phistRecordEarlier(NOVH1);
      s.eq('the first half, then the month: overlap',(await y.F.phistRecordEarlier(NOVM)).code,'overlap');
      const z=mkApp();await z.F.phistRecordEarlier(NOVH2);
      s.eq('the second half, then the month: overlap',(await z.F.phistRecordEarlier(NOVM)).code,'overlap');
      const w=mkApp();await w.F.phistRecordEarlier(NOVH1);await w.F.phistRecordEarlier(NOVH2);
      s.eq('both halves, then the month: overlap, and the month is not written',[(await w.F.phistRecordEarlier(NOVM)).code,w.db.log.txCommits].join(),'overlap,2');
      const v=mkApp();
      const dec=await v.F.phistRecordEarlier(GOOD({cycle:'monthly',day:'2026-10-10',basic:'26000',net:'26000',paidOn:'2026-10-31'}));
      s.ok('a monthly payment for October does not block the November halves (it touches 1 Nov)',dec.ok&&(await v.F.phistRecordEarlier(NOVH1)).ok&&(await v.F.phistRecordEarlier(NOVH2)).ok);
    }
    // 9. weekly weeks that touch (Mon-Sun): all five November weeks, and the week that spans the month boundary
    {
      const x=mkApp();
      const days=['2026-10-28','2026-11-04','2026-11-11','2026-11-18','2026-11-25','2026-12-02'];   // 26 Oct-1 Nov | 2-8 | 9-15 | 16-22 | 23-29 | 30 Nov-6 Dec
      const res=[];for(const d of days)res.push(await x.F.phistRecordEarlier(WK(d)));
      s.ok('six weeks in a row (26 Oct-1 Nov ... 30 Nov-6 Dec, one crossing the month end) are all recorded for one person',res.every(r=>r.ok),J(res.map(r=>r.code||'ok')));
      s.eq('...six commits, six payslips',[x.db.log.txCommits,x.db.ids('payslips').length].join(),'6,6');
      const again=await x.F.phistRecordEarlier(WK('2026-11-11'));
      s.eq('...the same week again is already-paid (same period)',again.code,'already-paid');
      const half=await x.F.phistRecordEarlier(NOVH1);
      s.ok('...and a 15-day half over those weeks is an overlap, naming a week',half.code==='overlap'&&/Nov 2026/.test(half.message),J([half.code,half.message]));
    }
    // 10. the building block itself: touching periods do not overlap, one shared day does (hrm.js's _payOverlap)
    {
      const P=(c,d)=>A0.F._payPeriodOf(c,d);
      s.eq('_payOverlap: 1-15 Nov and 16-30 Nov (touching) do not overlap, either way round',[A0.F._payOverlap(P('fortnightly','2026-11-05'),P('fortnightly','2026-11-20')),A0.F._payOverlap(P('fortnightly','2026-11-20'),P('fortnightly','2026-11-05'))].join(),'false,false');
      s.eq('_payOverlap: a month overlaps each of its halves; a week 9-15 Nov overlaps 1-15 Nov but 16-22 Nov does not',
        [A0.F._payOverlap(P('monthly','2026-11-10'),P('fortnightly','2026-11-05')),A0.F._payOverlap(P('monthly','2026-11-10'),P('fortnightly','2026-11-20')),A0.F._payOverlap(P('weekly','2026-11-12'),P('fortnightly','2026-11-05')),A0.F._payOverlap(P('weekly','2026-11-17'),P('fortnightly','2026-11-05'))].join(),'true,true,true,false');
      const ids=A0.F._payOverlapSlipIds('e1',P('fortnightly','2026-11-05'));
      s.ok('_payOverlapSlipIds for 1-15 Nov lists the monthly and the weekly ids, never the next half, never itself',ids.indexOf('monthly_2026-11-01_e1')>=0&&ids.indexOf('weekly_2026-11-09_e1')>=0&&ids.indexOf(ID2)<0&&ids.indexOf(ID1)<0&&ids.indexOf('weekly_2026-11-16_e1')<0,J(ids));
    }
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 6. INVARIANTS ═════════════════════════
  s.section('invariants: who may, names, the one collection');
  try{
    const src=fs.readFileSync(SRC,'utf8');
    const same=['afnan','ammar','mustafa','arfat','zed','','nobody'].map(u=>{
      const a=mkApp({session:{uid:'x',name:'n',u,role:'owner',email:u+'@groovy.op'}});
      return[a.run('_phistIsOwner()'),a.run('_canProcessPayroll()'),a.run('_phistCanSee()'),a.run('_canViewPayroll()')];
    });
    s.ok('"may record" equals hrm.js\'s _canProcessPayroll and "may see" equals _canViewPayroll for every user tried',same.every(r=>r[0]===r[1]&&r[2]===r[3]),J(same));
    s.eq('only afnan and ammar may record, by username',J(['afnan','ammar','mustafa','arfat','zed'].filter((u,i)=>same[i][0])),J(['afnan','ammar']));
    s.ok('the only collection written is payslips (no payroll_runs/employees/loans/advance_requests write call in the file)',
      (src.match(/doc\(db,'([a-z_]+)'/g)||[]).map(m=>m.slice(8,-1)).filter((v,i,a)=>a.indexOf(v)===i).sort().join()==='employees,payslips'&&!/tx\.(set|update|delete)\(doc\(db,'employees'/.test(src)&&(src.match(/tx\.(set|update|delete)\(/g)||[]).length===1);
    s.ok('the one write is tx.set of a payslip document',/tx\.set\(doc\(db,'payslips',targetId\),chk\.doc\)/.test(src));
    s.ok('no write outside a transaction (no setDoc/updateDoc/addDoc/deleteDoc/writeBatch)',!/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch)\(/.test(src));
    // top-level names unique across js/
    const top=[];src.replace(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|^(?:const|let|var)\s+([A-Za-z_$][\w$]*)/gm,(m,a,b)=>{top.push(a||b);return m;});
    const clash=[];
    fs.readdirSync(path.join(__dirname,'..','js')).filter(f=>f.endsWith('.js')&&f!=='payroll-history.js').forEach(f=>{
      const o=fs.readFileSync(path.join(__dirname,'..','js',f),'utf8');
      top.forEach(n=>{if(new RegExp('^(?:async\\s+)?function\\s+'+n.replace(/\$/g,'\\$')+'\\b|^(?:const|let|var)\\s+'+n.replace(/\$/g,'\\$')+'\\b','m').test(o))clash.push(f+':'+n);});
    });
    s.ok('every top-level name in the file ('+top.length+') is declared nowhere else in js/',clash.length===0,clash.join());
    s.ok('every top-level name carries the file prefix, apart from the two the design names',top.every(n=>/^_?phist/i.test(n)||/^_PHIST/.test(n)||n==='payEarlierCheck'||n==='payRecordEarlierPayment'),J(top.filter(n=>!/^_?phist/i.test(n)&&!/^_PHIST/.test(n))));
    s.ok('no window.X= names a top-level function of the file',!top.some(n=>new RegExp('window\\.'+n+'\\s*=').test(src)));
    s.ok('no literal colour in the file',!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(src.replace(/\/\*[\s\S]*?\*\//g,'')));
    s.ok('"use strict"-free classic script: no import/export',!/^\s*(import|export)\b/m.test(src));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('History: the "Paid without a check" chip lists slips paid with a reason (owners and Mustafa only)');
  try{
    const NC={paidWithoutCheck:true,paidWithoutCheckReason:'Both owners away on pay day',paidWithoutCheckBy:'mustafa',paidWithoutCheckByName:'Manager One',paidWithoutCheckAt:Date.UTC(2026,11,16,9,0,0)};
    const slips=[PAID('e1',NC),PAID('e2'),SL('e2',{periodStart:'2026-11-01',periodEnd:'2026-11-30',periodLabel:'November 2026',month:'2026-11',cycle:'monthly'})];
    for(const [nm,u] of [['Mustafa',MANAGER],['an owner',OWNER]]){
      const x=mkApp({session:u,slips:slips.map(clone)});const h=host(x);x.F.phistRender(h);
      s.eq(nm+': three rows before the chip',rowsOf(x,h).length,3);
      s.eq(nm+': the paid-with-reason row carries the amber tag and the reason, who and when (under the person, so a phone sees it)',x.dom.byClass(h,'phist-nocheck').length+'|'+x.dom.byClass(h,'phist-nocheck-why').map(n=>n.textContent).join(),'1|Both owners away on pay day · by Manager One on 16/12/2026');
      const chip=x.dom.find('phist-f-nocheck');
      s.eq(nm+': the chip counts them and starts unpressed',[chip.textContent,chip.getAttribute('aria-pressed')].join('|'),'Paid without a check (1)|false');
      x.dom.click(chip);
      s.eq(nm+': pressed, only that slip is listed',[rowsOf(x,h).length,(cellsOf(x,rowsOf(x,h)[0])[0].indexOf('Employee A')===0?'Employee A':'?'),x.dom.find('phist-f-nocheck').getAttribute('aria-pressed')].join('|'),'1|Employee A|true');
      x.dom.click(x.dom.find('phist-f-nocheck'));
      s.eq(nm+': pressed again, all three are back',rowsOf(x,h).length,3);
    }
    const none=mkApp({session:MANAGER,slips:[PAID('e1')]});const hn=host(none);none.F.phistRender(hn);
    none.dom.click(none.dom.find('phist-f-nocheck'));
    s.ok('no such slip: the list says no payslips match, never a blank',/No payslips match these filters/.test(hn.textContent));
    const wk=mkApp({session:WORKER,slips:slips.map(clone)});const hw=host(wk);wk.F.phistRender(hw);
    s.ok('a worker sees nothing of it (no rows, no chip, no reason)',rowsOf(wk,hw).length===0&&!wk.dom.find('phist-f-nocheck')&&hw.textContent.indexOf('Both owners away')<0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s;
};
