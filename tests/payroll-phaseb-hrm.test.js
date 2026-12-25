/* ───────────────────────────────────────────────────────────
   Payroll Phase B, js/hrm.js side (Dec 2026): the policy keys, the pay structure on the profile, the four-tab Payroll page and the
   Period sheet, _payMarkPaidTx's new options, the payslip-screen delegation, the individual payslip PDF keys, the due-count KPI.
   What this drives: the REAL js/hrm.js over the in-memory Firestore of tests/hrm-fake-db.js. The other Phase B files (payroll-core,
   payroll-individual, payslip-screen) are written elsewhere: every hook into them is a small STUB passed in as a global, so what is
   asserted here is how hrm.js calls them and what it does when they are missing. All people, ids and amounts are FAKE.
   Clock: Thursday 2026-12-10, 13:00 in Pakistan.

   GOLDENS (tests/fixtures/payroll-phaseb-hrm-golden.json): the print-engine data of a payslip WITHOUT createdVia and the documents a
   default mark-paid leaves behind, captured from the UNCHANGED js/hrm.js (e0614b2). To re-capture from another file:
   PHASEB_WRITE_GOLDEN=1 PHASEB_OLD_HRM=<path to that hrm.js> node tests/run.js payroll-phaseb-hrm
   To run the whole suite against another copy of hrm.js (a scratch copy with one guard removed): PHASEB_HRM_FILE=<path>.

   Not proven: real Firestore/SDK behaviour, a real screen, a real printer, the other Phase B files themselves, the live data.
   ─────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),path=require('path');
const {loadApp,suite}=require('./harness');
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const ROOT=path.join(__dirname,'..');
const J=JSON.stringify;
const GOLDEN_PATH=path.join(__dirname,'fixtures','payroll-phaseb-hrm-golden.json');

const NOW=Date.UTC(2026,11,10,8,0,0);   // Thu 2026-12-10 08:00 UTC = 13:00 PKT
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const MANAGER={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const WORKER={uid:'u4',name:'Worker One',u:'zed',role:'worker',email:'zed@groovy.op'};
const POLICY={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3,
  paygrades:{P1:{label:'P1',salaryMin:0,salaryMax:35000,incrementPercent:8,active:false},P2:{label:'P2',salaryMin:35001,salaryMax:50000,incrementPercent:10,active:false}}};

const EMP=(id,name,x)=>Object.assign({_id:id,id,name,username:id,designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,
  status:'active',k40UserId:'',payCycle:'monthly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0},x||{});
const NM={e1:'A',e2:'B',e3:'C'};
const nameOf=e=>'Employee '+(NM[e]||e.toUpperCase());
const BASE={employeeName:'Employee A',designation:'Tester',department:'Ops',paygrade:'P1',workingDays:26,presentDays:10,lateDays:0,lateAbsentEquivalent:0,
  effectiveAbsentDays:0,actualAbsentDays:0,dailyRate:1000,absentDeduction:0,advanceDeduction:0,loanDeduction:0,loanVariable:false,purchasingDeduction:0,
  otherDeductions:0,totalDeductions:0,status:'draft',paidVia:'',paidOn:'',paidBy:'',notes:'',manualAdjustments:[]};
const SLIP=(cycle,start,end,e,x)=>{
  const runId=cycle+'_'+start,base=cycle==='monthly'?26000:cycle==='fortnightly'?13000:6000;
  return Object.assign({},BASE,{id:runId+'_'+e,payrollRunId:runId,month:start.slice(0,7),cycle,periodStart:start,periodEnd:end,employeeId:e,
    employeeName:nameOf(e),basicSalary:base,monthlyBasic:26000,grossSalary:base,netPayable:base},x||{});
};
const LOAN=(id,e,total,rem,x)=>Object.assign({_id:id,id,employeeId:e,employeeName:nameOf(e),totalAmount:total,monthlyDeduction:0,startMonth:'',endMonth:'',
  totalMonths:0,status:'active',remainingBalance:rem,paymentHistory:[],approvedAt:100},x||{});
const ADV=(id,e,amount,rem,x)=>Object.assign({_id:id,id,employeeId:e,employeeName:nameOf(e),amount,reason:'',status:'approved',approvedAt:100,
  remainingBalance:rem,paidOn:''},x||{});

const HRM_FILE=()=>process.env.PHASEB_HRM_FILE?path.relative(ROOT,path.resolve(process.env.PHASEB_HRM_FILE)):'js/hrm.js';

/* A fresh app: the real js/hrm.js over a fresh fake Firestore. o.slips/o.runs/o.loans/o.advances seed BOTH the database and the page's
   memory. o.globals adds or overrides any global (the stubs for the other Phase B files, prompt, ...). */
function mkApp(o){
  o=o||{};
  const strip=x=>{const c=clone(x);delete c._id;return c;};
  const seed={};
  const emps=clone(o.employees||[]);
  emps.forEach(e=>{seed['employees/'+e._id]=strip(e);});
  (o.runs||[]).forEach(r=>{seed['payroll_runs/'+(r._id||r.id)]=strip(r);});
  (o.slips||[]).forEach(x=>{seed['payslips/'+(x._id||x.id)]=strip(x);});
  (o.loans||[]).forEach(l=>{seed['loans/'+l._id]=strip(l);});
  (o.advances||[]).forEach(a=>{seed['advance_requests/'+a._id]=strip(a);});
  if(o.policyDoc!==false)seed['hrm_policies/main']=clone(o.policyDoc||POLICY);
  const db=makeDb(seed,{allow:hrmAllow(()=>app.ctx.session.u)});
  const rt=makeRtdb(o.days||{});
  const rec={print:[],pdf:[],saved:[],updates:[]};
  const api=db.api;
  const globals=Object.assign({},api,{
    updateDoc:async(r,d)=>{rec.updates.push({path:r.path,data:clone(d)});return api.updateDoc(r,d);},
    // an update inside a transaction is an update of the document too
    runTransaction:(d,fn)=>api.runTransaction(d,tx=>fn(Object.assign({},tx,{update:(r,x)=>{rec.updates.push({path:r.path,data:clone(x)});return tx.update(r,x);}}))),
    rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{
    Date:fixedDate(o.now||NOW),console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:clone(o.policies||POLICY),allEmployees:emps,
    allPayrollRuns:clone(o.runs||[]).map(r=>Object.assign({_id:r._id||r.id},r)),
    allPayslips:clone(o.slips||[]).map(x=>Object.assign({_id:x._id||x.id},x)),
    allLoans:clone(o.loans||[]),allAdvances:clone(o.advances||[]),allIncrementLogs:[],allPolicyChanges:[],
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,_payrollMonth:'2026-12',
    hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',
    _icon:()=>'',auth:{currentUser:null}
  },o.globals||{});
  const app=loadApp({files:[o.file||HRM_FILE()],session:o.session||OWNER,currentPage:o.page||'hrm-payroll',globals});
  const W=app.ctx.window;
  W.__usePrintEngine=o.engine===undefined?true:o.engine;
  W.printDocument=spec=>{rec.print.push(clone(spec));};
  W.jspdf={jsPDF:function(){
    const calls=[];rec.pdf.push(calls);
    ['setFont','setFontSize','text','setFillColor','setTextColor','rect','addPage','roundedRect','setDrawColor','line','setLineWidth'].forEach(n=>{this[n]=(...a)=>{calls.push([n].concat(a));};});
    this.save=name=>{calls.push(['save',name]);rec.saved.push(name);};
  }};
  return{app,db,rt,rec,F:app.ctx,run:c=>app.run(c),w:n=>W[n]};
}
const lastToast=x=>x.app.state.toasts[x.app.state.toasts.length-1]||'';
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async()=>{for(let i=0;i<6;i++)await tick();};
const setVals=(x,v)=>Object.keys(v).forEach(k=>{x.app.el(k).value=v[k];});
const FORM=(over)=>Object.assign({'ef-name':'Employee A','ef-username':'e1','ef-designation':'Tester','ef-department':'Ops','ef-salary':'26000','ef-join':'','ef-k40':'','ef-shift-start':'',
  'ef-shift-end':'','ef-phone':'','ef-cnic':'','ef-bank':'','ef-status':'active','ef-adv':'0','ef-loan':'0','ef-loanmd':'0','ef-purch':'0','ef-address':'','ef-notes':'',
  'ef-paycycle':'monthly','ef-paytype':'fixed'},over||{});
const policyField=(x,key,val)=>{x.app.el('pol-'+key).value=val;};

// ── the goldens: what an UNCHANGED hrm.js produces ──────────────────────────────
// payslips WITHOUT createdVia, as print-engine data; and the documents a default mark-paid leaves behind
const OLD_SLIPS=()=>({
  monthlyOrdinary:SLIP('monthly','2026-11-01','2026-11-30','e1',{_id:'S-m',id:'S-m',status:'paid',paidOn:'2026-12-05',paidBy:'Owner One',presentDays:22,lateDays:3,lateAbsentEquivalent:1,
    effectiveAbsentDays:2,actualAbsentDays:1,dailyRate:1000,absentDeduction:2000,grossSalary:24000,advanceDeduction:3000,loanDeduction:2000,purchasingDeduction:500,otherDeductions:250,totalDeductions:5750,netPayable:18250}),
  fortnightlyDraft:SLIP('fortnightly','2026-12-01','2026-12-15','e2',{_id:'S-f',id:'S-f',employeeName:'Employee B',purchasingDeduction:400,totalDeductions:400,netPayable:12600}),
  weekly:SLIP('weekly','2026-11-30','2026-12-06','e3',{_id:'S-w',id:'S-w',employeeName:'Employee C',status:'paid',paidOn:'2026-12-08',paidBy:'Manager One'}),
  outside:SLIP('monthly','2026-11-01','2026-11-30','e1',{_id:'S-o',id:'S-o',status:'paid',paidExternally:true,paidVia:'outside',paidOn:'2026-11-30',paidBy:'Owner One',notes:'Bank transfer, ref 1234',
    presentDays:null,lateDays:null,lateAbsentEquivalent:null,effectiveAbsentDays:null,actualAbsentDays:null,dailyRate:null,absentDeduction:0}),
  legacy:Object.assign({},BASE,{_id:'L1',id:'L1',payrollRunId:'LR-2026-10',month:'2026-10',employeeId:'e1',employeeName:'Employee A',basicSalary:26000,grossSalary:26000,netPayable:26000,otherDeductions:300,totalDeductions:300})
});
async function captureGoldenPdf(file){
  const out={};
  const slips=OLD_SLIPS();
  const x=mkApp({file,employees:[EMP('e1','Employee A'),EMP('e2','Employee B',{payCycle:'fortnightly'}),EMP('e3','Employee C',{payCycle:'weekly'})],slips:Object.values(slips)});
  for(const k of Object.keys(slips)){x.rec.print.length=0;x.w('downloadPayslipPDF')(slips[k]._id,slips[k].employeeId);out[k]=x.rec.print[0]||null;}
  // a preview row (no payslip id): comes from _payrollComputed
  x.rec.print.length=0;
  x.run("_payrollComputed={rows:[Object.assign({},"+J({employeeId:'e1',employeeName:'Employee A',designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,grossSalary:26000,netPayable:26000,presentDays:5,month:'2026-12',cycle:'monthly'})+")],totals:{},monthKey:'2026-12',cycle:'monthly'}");
  x.w('downloadPayslipPDF')('','e1');out.preview=x.rec.print[0]||null;
  // the jsPDF fallback (no print engine): every call, in order
  const y=mkApp({file,engine:false,employees:[EMP('e1','Employee A')],slips:[slips.monthlyOrdinary]});
  y.w('downloadPayslipPDF')('S-m','e1');out.fallbackCalls=y.rec.pdf[0]||null;
  return out;
}
// one default mark-paid, in a world with a loan and an advance request, and what it leaves in the database
async function captureGoldenMarkPaid(file,opts){
  const slip=SLIP('monthly','2026-12-01','2026-12-31','e1',{_id:'MP1',id:'MP1',advanceDeduction:2000,loanDeduction:1000,totalDeductions:3000,netPayable:23000});
  const x=mkApp({file,employees:[EMP('e1','Employee A',{advanceBalance:2000,loanBalance:4000,loanMonthlyDeduction:1000})],slips:[slip],
    loans:[LOAN('L1','e1',4000,4000)],advances:[ADV('A1','e1',2000,2000)]});
  let err=null;
  try{await x.F._payMarkPaidTx('MP1',opts);}catch(e){err=e;}
  return{err:err&&err.code,slip:x.db.get('payslips/MP1'),emp:x.db.get('employees/e1'),loan:x.db.get('loans/L1'),adv:x.db.get('advance_requests/A1'),commits:x.db.log.commits};
}

module.exports=async function(){
  const s=suite('payroll-phaseb-hrm');

  // ═════════════ 0. regenerate the goldens (only when asked) ═════════════
  if(process.env.PHASEB_WRITE_GOLDEN){
    const old=process.env.PHASEB_OLD_HRM?path.relative(ROOT,path.resolve(process.env.PHASEB_OLD_HRM)):'js/hrm.js';
    const g={source:'captured from the unchanged js/hrm.js (e0614b2) by PHASEB_WRITE_GOLDEN',pdf:await captureGoldenPdf(old),markPaid:await captureGoldenMarkPaid(old)};
    fs.mkdirSync(path.dirname(GOLDEN_PATH),{recursive:true});
    fs.writeFileSync(GOLDEN_PATH,JSON.stringify(g,null,1));
    s.ok('golden written to '+path.relative(ROOT,GOLDEN_PATH),true);
    return s;
  }
  const GOLD=JSON.parse(fs.readFileSync(GOLDEN_PATH,'utf8'));

  // ═════════════════════════ 1. THE SIX POLICY KEYS ═════════════════════════
  s.section('policy keys: defaults, the Policy Engine cards, validation, and the change log');
  try{
    const x=mkApp();
    const D=x.run('HRM_DEFAULT_POLICIES');
    s.eq('defaults: payrollStartDate 2026-11-01',D.payrollStartDate,'2026-11-01');
    s.eq('defaults: attendanceCountsFrom ships BLANK (no absence deducted until an owner sets it)',D.attendanceCountsFrom,'');
    s.eq('defaults: pay days 5 / 15 / 5 and weekly Tuesday (2)',[D.payDayMonthly,D.payDayFortnightlyFirst,D.payDayFortnightlySecond,D.payDayWeeklyWeekday].join(),'5,15,5,2');
    const defs=x.run('POLICY_DEFS').filter(d=>/^(payrollStartDate|attendanceCountsFrom|payDay)/.test(d.key));
    s.eq('POLICY_DEFS has the six new entries',defs.map(d=>d.key).join(),'payrollStartDate,attendanceCountsFrom,payDayMonthly,payDayFortnightlyFirst,payDayFortnightlySecond,payDayWeeklyWeekday');
    s.eq('...two dates, four whole-number pay days',defs.map(d=>d.type).join(),'date,date,number,number,number,number');
    s.eq('...ranges 1-28, 15-28, 1-28, 0-6',defs.slice(2).map(d=>d.min+'-'+d.max).join(),'1-28,15-28,1-28,0-6');
    s.ok('...only attendanceCountsFrom may be blank',defs.filter(d=>d.blank).map(d=>d.key).join()==='attendanceCountsFrom');
    s.eq('a stored policy document without the keys reads the defaults',[x.run("_policyValue('payrollStartDate')"),x.run("_policyValue('attendanceCountsFrom')"),x.run("_policyValue('payDayWeeklyWeekday')")].join('|'),'2026-11-01||2');
    // the cards
    const h=x.F.renderPolicyEnginePage();
    s.ok('payrollStartDate is a date input holding the default',/<input type="date" id="pol-payrollStartDate" value="2026-11-01"/.test(h));
    s.ok('attendanceCountsFrom is a date input, blank',/<input type="date" id="pol-attendanceCountsFrom" value=""/.test(h));
    s.ok('pay days are number inputs carrying their range',/id="pol-payDayMonthly" value="5" min="1" max="28"/.test(h)&&/id="pol-payDayFortnightlyFirst" value="15" min="15" max="28"/.test(h)&&/id="pol-payDayWeeklyWeekday" value="2" min="0" max="6"/.test(h));
    s.ok('the older cards are untouched (Working Days has no min/max)',/id="pol-workingDaysPerMonth" value="26" /.test(h)||/id="pol-workingDaysPerMonth" value="30" /.test(h));
    const mg=mkApp({session:MANAGER});
    s.ok('a manager sees the date inputs disabled',/id="pol-payrollStartDate" value="2026-11-01" disabled/.test(mg.F.renderPolicyEnginePage()));

    // saving
    const saveOk=async(key,val,reason)=>{
      const a=mkApp({globals:{prompt:()=>reason||'test reason'}});
      a.app.run("document.getElementById('pol-"+key+"');");
      policyField(a,key,val);
      await a.w('policySave')(key);await settle();
      return a;
    };
    let a=await saveOk('payrollStartDate','2026-12-01','new start');
    s.eq('a valid start date is written to hrm_policies/main',a.db.get('hrm_policies/main').payrollStartDate,'2026-12-01');
    let lg=a.db.ids('policy_change_log').map(i=>a.db.get('policy_change_log/'+i));
    s.eq('...and logged in policy_change_log (key, old, new, by, reason)',J([lg[0]&&lg[0].policyKey,lg[0]&&lg[0].oldValue,lg[0]&&lg[0].newValue,lg[0]&&lg[0].changedBy,lg[0]&&lg[0].reason]),J(['payrollStartDate','2026-11-01','2026-12-01','Owner One','new start']));
    s.ok('...with an activity row ("Policy changed") and a notification',a.app.state.activity.some(r=>r.action==='Policy changed'&&/payrollStartDate/.test(r.detail))&&a.db.ids('hrm_notifications').length===1);
    a=await saveOk('attendanceCountsFrom','2026-12-16','counting from mid December');
    s.eq('attendanceCountsFrom: a date is accepted',a.db.get('hrm_policies/main').attendanceCountsFrom,'2026-12-16');
    // blank allowed: first put a date in, then clear it
    const b=mkApp({policies:Object.assign({},POLICY,{attendanceCountsFrom:'2026-12-16'}),policyDoc:Object.assign({},POLICY,{attendanceCountsFrom:'2026-12-16'}),globals:{prompt:()=>'stop counting'}});
    policyField(b,'attendanceCountsFrom','');await b.w('policySave')('attendanceCountsFrom');await settle();
    s.eq('attendanceCountsFrom may be cleared back to blank',b.db.get('hrm_policies/main').attendanceCountsFrom,'');
    lg=b.db.ids('policy_change_log').map(i=>b.db.get('policy_change_log/'+i));
    s.eq('...and the log says 2026-12-16 -> blank',J([lg[0]&&lg[0].oldValue,lg[0]&&lg[0].newValue]),J(['2026-12-16','']));
    // no change
    const nc=mkApp({globals:{prompt:()=>'x'}});policyField(nc,'attendanceCountsFrom','');await nc.w('policySave')('attendanceCountsFrom');
    s.ok('blank over blank: "No change.", nothing written',lastToast(nc)==='No change.'&&nc.db.ids('policy_change_log').length===0&&!nc.rec.updates.length);
    // refusals
    const bad=async(key,val,why)=>{
      const r=mkApp({globals:{prompt:()=>'because'}});policyField(r,key,val);
      await r.w('policySave')(key);await settle();
      const untouched=r.db.get('hrm_policies/main')[key]===undefined||r.db.get('hrm_policies/main')[key]===POLICY[key];
      s.ok(why+': refused with a toast, nothing written',untouched&&r.db.ids('policy_change_log').length===0&&!r.rec.updates.length&&lastToast(r)!==''&&/Policy saved/.test(lastToast(r))===false,lastToast(r));
    };
    await bad('payrollStartDate','2026-02-30','a date that does not exist');
    await bad('payrollStartDate','','a blank payroll start date');
    await bad('payrollStartDate','01/12/2026','a date in the wrong shape');
    await bad('attendanceCountsFrom','not-a-date','a non-date for attendanceCountsFrom');
    await bad('payDayMonthly','0','monthly pay day 0');
    await bad('payDayMonthly','29','monthly pay day 29');
    await bad('payDayMonthly','5.5','a fractional pay day');
    await bad('payDayMonthly','','an empty pay day');
    await bad('payDayFortnightlyFirst','14','first-half pay day 14 (must be 15-28)');
    await bad('payDayFortnightlyFirst','29','first-half pay day 29');
    await bad('payDayFortnightlySecond','0','second-half pay day 0');
    await bad('payDayFortnightlySecond','29','second-half pay day 29');
    await bad('payDayWeeklyWeekday','7','weekday 7');
    await bad('payDayWeeklyWeekday','-1','weekday -1');
    // edges that pass
    const edges=[['payDayMonthly','1'],['payDayMonthly','28'],['payDayFortnightlyFirst','28'],['payDayFortnightlySecond','1'],['payDayFortnightlySecond','28'],['payDayWeeklyWeekday','0'],['payDayWeeklyWeekday','6']];
    for(const[k,v] of edges){const r=await saveOk(k,v,'edge');s.eq('the edge value '+k+'='+v+' is accepted',r.db.get('hrm_policies/main')[k],Number(v));}
    const mw=mkApp({session:MANAGER,globals:{prompt:()=>'x'}});policyField(mw,'payrollStartDate','2026-12-01');await mw.w('policySave')('payrollStartDate');
    s.ok('a manager cannot save a policy (owners only), nothing written',lastToast(mw)==='Owners only.'&&mw.db.get('hrm_policies/main').payrollStartDate===undefined);
    // an older policy still goes through the same path
    const old=mkApp({globals:{prompt:()=>'older'}});policyField(old,'lateGraceMinutes','45');await old.w('policySave')('lateGraceMinutes');await settle();
    s.eq('an older number policy (no range) is saved as before',old.db.get('hrm_policies/main').lateGraceMinutes,45);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 2. PAY STRUCTURE ON THE PROFILE ═════════════════════════
  s.section('profile form: pay type, cycle, read-only grade, on payroll');
  try{
    const x=mkApp({employees:[EMP('e1','Employee A',{paygrade:'P3'})],page:'hrm-employees'});
    x.w('hrmAddEmployee')();
    let h=x.app.bodyHtml('hrm-modal-back');
    s.ok('Add: a Pay structure section with pay type, pay cycle, grade and on-payroll',/Pay structure/.test(h)&&/id="ef-paytype"/.test(h)&&/id="ef-paycycle"/.test(h)&&/id="ef-grade"/.test(h)&&/id="ef-onpayroll"/.test(h));
    s.ok('the grade select is GONE (no ef-paygrade anywhere)',!/ef-paygrade/.test(h));
    s.ok('the grade note says "Grade updates automatically from Phase C."',/Grade updates automatically from Phase C\./.test(h));
    s.ok('pay type: Fixed is selected, Piece is offered',/<option value="fixed" selected>Fixed salary/.test(h)&&/<option value="piece" >Piece rate/.test(h));
    s.ok('pay cycle: Monthly selected, inside the Pay structure section',/<select id="ef-paycycle">[\s\S]*?value="monthly" selected/.test(h)&&h.indexOf('id="ef-paycycle"')>h.indexOf('Pay structure'));
    s.ok('on payroll is ticked for a new employee',/id="ef-onpayroll" checked/.test(h));
    s.ok('no reference income line for fixed pay',!/Calculated from piece payslips/.test(h)&&/id="ef-refincome-wrap" style="display:none"/.test(h));
    x.w('hrmEditEmployee')('e1');h=x.app.bodyHtml('hrm-modal-back');
    s.ok('Edit: the stored grade is shown read-only as text',/id="ef-grade"[^>]*>P3</.test(h)&&!/<select id="ef-paygrade"/.test(h));
    // piece + off payroll
    const p=mkApp({employees:[EMP('e1','Employee A',{payType:'piece',onPayroll:false})],page:'hrm-employees'});
    p.w('hrmEditEmployee')('e1');h=p.app.bodyHtml('hrm-modal-back');
    s.ok('a piece-pay employee opens on Piece rate with the reference-income line',/<option value="piece" selected>Piece rate/.test(h)&&/Calculated from piece payslips - coming later/.test(h)&&!/id="ef-refincome-wrap" style="display:none"/.test(h));
    s.ok('an employee stored off payroll opens unticked',!/id="ef-onpayroll" checked/.test(h)&&/id="ef-onpayroll"/.test(h));
    // the toggle
    p.app.el('ef-paytype').value='fixed';p.w('hrmPayTypeChanged')();
    s.ok('switching to Fixed hides and empties the line',p.app.el('ef-refincome-wrap').style.display==='none'&&p.app.el('ef-refincome').textContent==='');
    p.app.el('ef-paytype').value='piece';p.w('hrmPayTypeChanged')();
    s.ok('switching to Piece shows the line',p.app.el('ef-refincome-wrap').style.display===''&&p.app.el('ef-refincome').textContent==='Calculated from piece payslips - coming later');
    // legacy docs: no field at all
    const lg=mkApp({employees:[EMP('e1','Employee A')],page:'hrm-employees'});
    lg.w('hrmEditEmployee')('e1');h=lg.app.bodyHtml('hrm-modal-back');
    s.ok('a stored employee with neither field reads fixed and on payroll (nothing is migrated)',/<option value="fixed" selected>/.test(h)&&/id="ef-onpayroll" checked/.test(h)&&lg.run("[_payTypeOf({}),_onPayrollOf({}),_payTypeOf({payType:'bogus'}),_onPayrollOf({onPayroll:false}),_onPayrollOf({onPayroll:0})].join()")==='fixed,true,fixed,false,true');
    // the view modal
    lg.w('hrmViewEmployee')('e1');h=lg.app.bodyHtml('hrm-modal-back');
    s.ok('View: Pay structure rows (Pay Type, Pay Cycle, On payroll, Grade), no reference income for fixed',/Pay structure/.test(h)&&/Pay Type<\/span><span class="v">Fixed salary/.test(h)&&/Pay Cycle<\/span><span class="v">Monthly/.test(h)&&/On payroll<\/span><span class="v">Yes/.test(h)&&/Grade<\/span><span class="v">P1/.test(h)&&!/Reference income/.test(h));
    p.w('hrmViewEmployee')('e1');h=p.app.bodyHtml('hrm-modal-back');
    s.ok('View, piece employee: Piece rate, On payroll No, and the reference-income row',/Pay Type<\/span><span class="v">Piece rate/.test(h)&&/On payroll<\/span><span class="v">No/.test(h)&&/Reference income<\/span><span class="v">Calculated from piece payslips - coming later/.test(h));
    // hostile grade is escaped in the form and the view
    const ev=mkApp({employees:[EMP('e1','Employee A',{paygrade:'<img src=x onerror=1>'})],page:'hrm-employees'});
    ev.w('hrmEditEmployee')('e1');
    s.ok('a hostile stored grade is escaped in the form',!/<img src=x/.test(ev.app.bodyHtml('hrm-modal-back'))&&/&lt;img/.test(ev.app.bodyHtml('hrm-modal-back')));
    ev.w('hrmViewEmployee')('e1');
    s.ok('...and in the view modal\'s new Pay structure Grade row',/Grade<\/span><span class="v">&lt;img src=x/.test(ev.app.bodyHtml('hrm-modal-back')));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('profile save: an edit never touches the grade; a new employee gets one from the bands; the directory mirror follows');
  try{
    const calls=[];
    const sd={sdSync:async(id,emp)=>{calls.push({id,emp:clone(emp)});return{ok:true};}};
    const x=mkApp({employees:[EMP('e1','Employee A',{paygrade:'P3'})],page:'hrm-employees',globals:sd});
    x.w('hrmEditEmployee')('e1');
    setVals(x,FORM({'ef-department':'Stores','ef-paytype':'piece'}));
    x.app.el('ef-onpayroll').checked=false;
    await x.w('hrmSaveEmployee')('e1');await settle();
    const doc=x.db.get('employees/e1');
    s.eq('edit: the stored grade P3 is still there (an edit does not wipe it)',doc.paygrade,'P3');
    s.ok('edit: the update payload has no paygrade key',x.rec.updates.length===1&&!('paygrade' in x.rec.updates[0].data),J(Object.keys(x.rec.updates[0]&&x.rec.updates[0].data||{})));
    s.eq('edit: payType piece and onPayroll false were written',[doc.payType,doc.onPayroll].join(),'piece,false');
    s.eq('edit: the directory mirror got the stored grade P3',calls.length===1&&calls[0].emp.paygrade+'|'+calls[0].emp.department,'P3|Stores');
    // ticked box
    x.w('hrmEditEmployee')('e1');setVals(x,FORM({'ef-department':'Stores','ef-paytype':'fixed'}));x.app.el('ef-onpayroll').checked=true;
    await x.w('hrmSaveEmployee')('e1');await settle();
    s.eq('edit: back to fixed and on payroll',[x.db.get('employees/e1').payType,x.db.get('employees/e1').onPayroll,x.db.get('employees/e1').paygrade].join(),'fixed,true,P3');
    // a form whose controls report nothing (checked undefined) still means "on payroll"
    const y=mkApp({employees:[EMP('e1','Employee A')],page:'hrm-employees'});
    y.w('hrmEditEmployee')('e1');setVals(y,FORM());await y.w('hrmSaveEmployee')('e1');await settle();
    s.eq('an unreported checkbox means on payroll, an unreported pay type means fixed',[y.db.get('employees/e1').onPayroll!==false,y.db.get('employees/e1').payType||'fixed'].join(),'true,fixed');
    // create: grade from the bands (stub of payroll-core)
    const gcalls=[];
    const cg=mkApp({employees:[],page:'hrm-employees',globals:Object.assign({},sd,{pcoreGradeFor:(amt,bands)=>{gcalls.push({amt,bands:Object.keys(bands||{}).join()});return amt>35000?'P2':'P1';}})});
    cg.w('hrmAddEmployee')();setVals(cg,FORM({'ef-name':'Employee New','ef-username':'new1','ef-salary':'45000'}));
    calls.length=0;await cg.w('hrmSaveEmployee')('');await settle();
    const nid=cg.db.ids('employees')[0];
    s.eq('create: paygrade comes from pcoreGradeFor(basic, the policy bands)',[cg.db.get('employees/'+nid).paygrade,J(gcalls)].join('|'),'P2|'+J([{amt:45000,bands:'P1,P2'}]));
    s.eq('create: payType fixed, onPayroll true, payCycle monthly',[cg.db.get('employees/'+nid).payType,cg.db.get('employees/'+nid).onPayroll,cg.db.get('employees/'+nid).payCycle].join(),'fixed,true,monthly');
    s.eq('create: the directory mirror got the computed grade',calls.length===1&&calls[0].emp.paygrade,'P2');
    // create with no payroll-core: blank grade, nothing thrown
    const np=mkApp({employees:[],page:'hrm-employees'});
    np.w('hrmAddEmployee')();setVals(np,FORM({'ef-name':'Employee New','ef-username':'new2','ef-salary':'45000'}));await np.w('hrmSaveEmployee')('');await settle();
    s.eq('create without payroll-core: paygrade is blank (never a made-up grade)',np.db.get('employees/'+np.db.ids('employees')[0]).paygrade,'');
    // a piece employee is created with the right type
    const pc=mkApp({employees:[],page:'hrm-employees'});
    pc.w('hrmAddEmployee')();setVals(pc,FORM({'ef-name':'Employee New','ef-username':'new3','ef-paytype':'piece','ef-paycycle':'weekly'}));pc.app.el('ef-onpayroll').checked=false;
    await pc.w('hrmSaveEmployee')('');await settle();
    const pdoc=pc.db.get('employees/'+pc.db.ids('employees')[0]);
    s.eq('create: piece pay, weekly, off payroll',[pdoc.payType,pdoc.payCycle,pdoc.onPayroll].join(),'piece,weekly,false');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 3. THE FOUR-TAB PAYROLL PAGE ═════════════════════════
  s.section('payroll page: strip order, default tab, hosts, the hooks into payroll-individual');
  try{
    const calls={due:[],staff:[]};
    const hooks={pindRenderDue:async el=>{calls.due.push(el);},pindRenderStaff:async el=>{calls.staff.push(el);},pindStripHTML:()=>'<div id="pind-strip">3 of 5 paid through 30 Nov 2026</div>'};
    const x=mkApp({globals:hooks,employees:[EMP('e1','Employee A')]});
    s.eq('the page opens on Due',x.run('_payrollView'),'due');
    let h=x.F.renderPayrollPage();
    s.eq('the tabs, in order: Due, All staff, History, Period sheet',(h.match(/id="payroll-tab-(\w+)"/g)||[]).map(m=>m.slice(16,-1)).join(),'due,staff,history,sheet');
    s.ok('...with those labels',/>Due<\/button><button[^>]*>All staff<\/button><button[^>]*>History<\/button><button[^>]*>Period sheet<\/button>/.test(h));
    s.ok('Due is selected',/class="gp-tab active" id="payroll-tab-due"/.test(h)&&/aria-selected="true"/.test(h));
    s.ok('the Due host is on the page, no old run controls',/id="payroll-due-host"/.test(h)&&!/id="payroll-tbody"/.test(h)&&!/id="payroll-cycle"/.test(h));
    s.ok('the paid-through strip (pindStripHTML) sits ABOVE the tabs on Due',h.indexOf('pind-strip')>=0&&h.indexOf('pind-strip')<h.indexOf('payroll-view-strip'));
    await x.F._payrollAfterRender();
    s.ok('pindRenderDue got the Due host element, once',calls.due.length===1&&calls.due[0]===x.app.el('payroll-due-host')&&calls.staff.length===0);
    x.F.window.payrollSetView('staff');await settle();
    h=x.F.renderPayrollPage();
    s.ok('All staff: its host, the strip above the tabs, selected',/id="payroll-staff-host"/.test(h)&&/class="gp-tab active" id="payroll-tab-staff"/.test(h)&&h.indexOf('pind-strip')<h.indexOf('payroll-view-strip'));
    s.ok('...pindRenderStaff got the staff host',calls.staff.length>=1&&calls.staff[calls.staff.length-1]===x.app.el('payroll-staff-host'));
    x.F.window.payrollSetView('history');
    h=x.F.renderPayrollPage();
    s.ok('History: no strip, no due/staff host',h.indexOf('pind-strip')<0&&!/payroll-due-host|payroll-staff-host/.test(h)&&/id="payroll-history-host"/.test(h));
    x.F.window.payrollSetView('sheet');
    h=x.F.renderPayrollPage();
    s.ok('Period sheet: no strip, no due/staff host, the old table and selectors',h.indexOf('pind-strip')<0&&!/payroll-due-host|payroll-staff-host/.test(h)&&/id="payroll-tbody"/.test(h)&&/id="payroll-cycle"/.test(h)&&/id="payroll-month"/.test(h));
    s.eq('the old name "run" selects the Period sheet',(x.F.window.payrollSetView('run'),x.run('_payrollView')),'sheet');
    s.eq('an unknown name falls back to Due',(x.F.window.payrollSetView('zzz'),x.run('_payrollView')),'due');
    // missing / failing hooks are SAID
    const nh=mkApp({employees:[EMP('e1','Employee A')]});
    h=nh.F.renderPayrollPage();
    s.ok('no payroll-individual.js: no strip, a Due host',h.indexOf('payroll-pt-strip')<0&&/id="payroll-due-host"/.test(h));
    await nh.F._payrollAfterRender();
    s.ok('...and the host says "This view is not available."',/This view is not available\./.test(nh.app.el('payroll-due-host').innerHTML)||nh.app.el('payroll-due-host').childNodes.some(n=>/This view is not available\./.test(n.textContent||'')));
    nh.F.window.payrollSetView('staff');await nh.F._payrollAfterRender();
    s.ok('...same for All staff',nh.app.el('payroll-staff-host').childNodes.some(n=>/This view is not available\./.test(n.textContent||''))||/This view is not available\./.test(nh.app.el('payroll-staff-host').innerHTML));
    const th=mkApp({globals:{pindRenderDue:async()=>{throw new Error('due broke');}}});
    await th.F._payrollAfterRender();
    s.ok('a throwing Due renderer is said on the page, with its message',th.app.el('payroll-due-host').childNodes.some(n=>/due broke/.test(n.textContent||''))||/due broke/.test(th.app.el('payroll-due-host').innerHTML));
    const ts=mkApp({globals:{pindStripHTML:()=>{throw new Error('strip broke');}}});
    s.ok('a throwing strip never breaks the page',/id="payroll-due-host"/.test(ts.F.renderPayrollPage()));
    // audience
    const wk=mkApp({session:WORKER,globals:hooks});
    s.ok('a worker gets the restricted page, no strip, no tabs',/restricted/.test(wk.F.renderPayrollPage())&&wk.F.renderPayrollPage().indexOf('pind-strip')<0&&wk.F.renderPayrollPage().indexOf('payroll-view-strip')<0);
    wk.F.window.payrollSetView('staff');
    s.eq('...and cannot switch the view',wk.run('_payrollView'),'due');
    const mg=mkApp({session:MANAGER,globals:hooks});
    s.ok('mustafa sees the four tabs',(mg.F.renderPayrollPage().match(/id="payroll-tab-/g)||[]).length===4);
    // the earlier-payment button stays History-only, owners-only
    const eo=mkApp({globals:Object.assign({},hooks,{payRecordEarlierPayment:()=>{}})});
    s.ok('no "Record earlier payment" on Due',eo.F.renderPayrollPage().indexOf('payroll-earlier-btn')<0);
    eo.F.window.payrollSetView('history');
    s.ok('...it is on History for an owner',eo.F.renderPayrollPage().indexOf('payroll-earlier-btn')>=0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the batch is reachable from no screen: no rendered view, no onclick string, and the dead functions say so');
  try{
    const src=fs.readFileSync(path.join(ROOT,HRM_FILE()),'utf8');
    for(const fn of['async function _payWriteRun(','window.processPayroll=async function(','window.markAllPaid=async function(','async function _payRunWritePaid(']){
      const i=src.indexOf(fn);
      const body=i<0?'':src.slice(i+fn.length,i+fn.length+400).replace(/^[^\n]*\n/,'');
      s.ok(fn.replace(/\($/,'')+': the FIRST line of the body is the DEPRECATED (Phase B) comment',i>=0&&/^  \/\/ DEPRECATED \(Phase B\): kept for a later cleanup PR; reachable from no screen\.\n/.test(body),body.slice(0,120));
    }
    s.eq('exactly four DEPRECATED (Phase B) markers',(src.match(/DEPRECATED \(Phase B\)/g)||[]).length,4);
    const calls=src.split('\n').filter(l=>/processPayroll|markAllPaid/.test(l)&&!/^\s*\/\//.test(l));
    s.ok('the only lines naming processPayroll / markAllPaid are their definitions',calls.length===2&&calls.every(l=>/^window\.(processPayroll|markAllPaid)=async function\(\)\{$/.test(l)),J(calls));
    s.ok('no onclick/handler string anywhere in hrm.js names them',!/on(click|change|input)\s*=\s*"[^"]*(processPayroll|markAllPaid)/.test(src));
    // every view, rendered
    const slip=SLIP('monthly','2026-12-01','2026-12-31','e1',{status:'approved'});
    const hooks={pindRenderDue:async()=>{},pindRenderStaff:async()=>{},pindStripHTML:()=>'<b>strip</b>'};
    const emps=[EMP('e1','Employee A'),EMP('e2','Employee B',{payCycle:'fortnightly'})];
    for(const cyc of['monthly','fortnightly','weekly']){
      for(const view of['due','staff','history','sheet']){
        for(const withRun of[false,true]){
          const x=mkApp({employees:emps,slips:[slip],runs:withRun?[{_id:'monthly_2026-12-01',id:'monthly_2026-12-01',cycle:'monthly',periodStart:'2026-12-01',periodEnd:'2026-12-31',month:'2026-12',status:'processed'}]:[],globals:hooks});
          x.run("_computeMonthlyAttendance=async()=>({byEmp:{}});_computeAttendanceRange=async()=>({byEmp:{},noPunchDays:[],failedDays:[]})");
          x.run("_payrollView="+J(view)+";_payrollCycle="+J(cyc)+";_payrollPeriodKey=''");
          const h=x.F.renderPayrollPage();await x.F._payrollAfterRender();
          const all=h+(x.app.el('payroll-tbody')?x.app.el('payroll-tbody').innerHTML:'')+(x.app.el('payroll-tfoot')?x.app.el('payroll-tfoot').innerHTML:'');
          if(/processPayroll|markAllPaid|Re-process|>Process |Mark \w+ as Paid/.test(all))s.ok('view '+view+' / '+cyc+' / run '+withRun+' names no batch action',false,all.match(/processPayroll|markAllPaid|Re-process|>Process |Mark \w+ as Paid/)[0]);
        }
      }
    }
    s.ok('none of the 24 renderings (4 views x 3 cycles x with/without a run) names processPayroll, markAllPaid, Process or Mark ... as Paid',true);
    // the old wordings are gone from the sheet
    const x=mkApp({employees:emps,globals:hooks});x.run("_payrollView='sheet'");
    const h=x.F.renderPayrollPage();
    s.ok('the sheet subtitle is "Pay each person for their period"',/<div class="page-sub">Pay each person for their period<\/div>/.test(h)&&!/Process and manage/.test(h));
    s.ok('the heading above the warnings says "Check before paying"',/Check before paying/.test(x.F._payWarningsHTML(['x']))&&!/Check before processing/.test(x.F._payWarningsHTML(['x'])));
    s.ok('"Try again before processing" is now "Try again before paying"',/Try again before paying\./.test(x.F._payWarningLines(x.F._payPeriodOf('monthly','2026-12-01'),{failedDays:['2026-12-03']}).join(' ')));
    s.eq('_payProcessFirst names the period: "Nothing to export for <label>."',x.F._payProcessFirst({label:'December 2026'}),'Nothing to export for December 2026.');
    x.w('exportPayrollExcel')();
    s.eq('exporting with nothing loaded toasts that sentence',lastToast(x),'Nothing to export for December 2026.');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 4. THE PERIOD SHEET ═════════════════════════
  s.section('Period sheet: read-only; with no run it shows stored payslips (any status) plus "not created" preview rows');
  try{
    const emps=[EMP('e1','Employee A'),EMP('e2','Employee B'),EMP('e3','Employee C')];
    const stored=SLIP('monthly','2026-12-01','2026-12-31','e1',{_id:'monthly_2026-12-01_e1',status:'approved',netPayable:25000});
    const paid=SLIP('monthly','2026-12-01','2026-12-31','e3',{_id:'monthly_2026-12-01_e3',employeeName:'Employee C',status:'paid',paidOn:'2026-12-05',paidBy:'Owner One',netPayable:24000});
    const x=mkApp({employees:emps,slips:[stored,paid]});
    x.run("_payrollView='sheet';_computeMonthlyAttendance=async()=>({byEmp:{},noPunchDays:[],failedDays:[]})");
    x.F.renderPayrollPage();await x.F._payrollAfterRender();
    const body=x.app.el('payroll-tbody').innerHTML;
    s.ok('no run: A (approved) and C (paid) come from their stored payslips, B is a preview row',/Employee A/.test(body)&&/Employee B/.test(body)&&/Employee C/.test(body));
    s.ok('...A is marked APPROVED, C PAID, B "not created", each once',(body.match(/APPROVED/g)||[]).length===1&&(body.match(/>PAID</g)||[]).length===1&&(body.match(/not created/g)||[]).length===1);
    s.eq('the summary counts three rows',x.app.el('pr-sum-count').textContent,3);
    s.eq('the net total is the stored nets plus the preview',x.app.el('pr-sum-net').textContent,'PKR '+(25000+24000+26000).toLocaleString('en-US'));
    s.ok('stored rows open their own payslip; the preview row opens with no id',/openPayslip\('monthly_2026-12-01_e1','e1'\)/.test(body)&&/openPayslip\('monthly_2026-12-01_e3','e3'\)/.test(body)&&/openPayslip\('','e2'\)/.test(body));
    s.eq('_payrollComputed carries the three rows for the exports',[x.F._payrollComputed.rows.length,x.F._payrollComputed.rows.filter(r=>r._notCreated).length].join(),'3,1');
    s.ok('nothing was written by looking at the sheet',x.db.log.commits===0&&x.db.log.plain.length===0&&x.rec.updates.length===0);
    // a person who cannot be paid gets no preview row (payroll-core)
    const y=mkApp({employees:emps,slips:[stored],globals:{pcorePayable:e=>e._id==='e2'?{ok:false,reason:'off-payroll'}:{ok:true}}});
    y.run("_payrollView='sheet';_computeMonthlyAttendance=async()=>({byEmp:{},noPunchDays:[],failedDays:[]})");
    y.F.renderPayrollPage();await y.F._payrollAfterRender();
    const yb=y.app.el('payroll-tbody').innerHTML;
    s.ok('pcorePayable ok:false (off payroll) leaves B out of the preview; A and C stay',!/Employee B/.test(yb)&&/Employee A/.test(yb)&&/Employee C/.test(yb));
    // nothing stored: exactly the old preview, with no "not created" noise on the totals
    const z=mkApp({employees:emps});
    z.run("_payrollView='sheet';_computeMonthlyAttendance=async()=>({byEmp:{},noPunchDays:[],failedDays:[]})");
    z.F.renderPayrollPage();await z.F._payrollAfterRender();
    s.eq('nothing stored: all three are preview rows',(z.app.el('payroll-tbody').innerHTML.match(/not created/g)||[]).length,3);
    s.eq('...and the totals are the preview totals',z.app.el('pr-sum-net').textContent,'PKR 78,000');
    // the status badge follows the stored slips when there is no run
    const stOf=h=>/text-transform:uppercase;letter-spacing:\.05em">([^<]+)<\/span>/.exec(h)[1];
    s.eq('no run, one paid and one approved stored slip: "Partly paid"',stOf(x.F.renderPayrollPage()),'Partly paid');
    const allp=mkApp({employees:[EMP('e1','Employee A')],slips:[SLIP('monthly','2026-12-01','2026-12-31','e1',{status:'paid',paidOn:'2026-12-05'})]});allp.run("_payrollView='sheet'");
    s.eq('no run, every stored slip paid: "Paid"',stOf(allp.F.renderPayrollPage()),'Paid');
    const dr=mkApp({employees:[EMP('e1','Employee A')],slips:[SLIP('monthly','2026-12-01','2026-12-31','e1')]});dr.run("_payrollView='sheet'");
    s.eq('no run, only a draft stored: "Draft"',stOf(dr.F.renderPayrollPage()),'Draft');
    // the warning block still says why people were skipped
    s.ok('the warnings block still renders (Check before paying)',/Check before paying|id="payroll-warnings"/.test(x.F.renderPayrollPage()));
    // exports are still on the sheet for an owner
    s.ok('the owner keeps Export PDF / Excel on the sheet; a manager has neither',/window\.exportPayrollPDF/.test(x.F.renderPayrollPage())&&!/window\.exportPayrollPDF/.test((()=>{const m=mkApp({session:MANAGER,employees:emps});m.run("_payrollView='sheet'");return m.F.renderPayrollPage();})()));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 5. _payMarkPaidTx: NEW OPTIONS, OLD DEFAULTS ═════════════════════════
  s.section('_payMarkPaidTx: with no options it is byte-for-byte what it was');
  try{
    const g=GOLD.markPaid;
    for(const[label,opts] of[['no options',undefined],['an empty options object',{}]]){
      const r=await captureGoldenMarkPaid(undefined,opts);
      s.eq(label+': the payslip, employee, loan, advance request and commit count equal the unchanged code\'s',J(r),J(g));
    }
    s.eq('the golden really paid something (balances moved, a loan and an advance were applied)',[g.emp.advanceBalance,g.emp.loanBalance,g.loan.remainingBalance,g.slip.status,g.slip.applied.advance,g.slip.applied.loan].join(),'0,3000,3000,paid,2000,1000');
    s.ok('...and the default paid slip carries no handedOverBy key',!('handedOverBy' in g.slip)&&g.slip.paidOn==='2026-12-10');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('_payMarkPaidTx: requireApproved, paidOn, handedOverBy');
  try{
    const mk=(slipX,o)=>mkApp(Object.assign({employees:[EMP('e1','Employee A',{advanceBalance:2000,loanBalance:4000,loanMonthlyDeduction:1000})],
      slips:[SLIP('monthly','2026-12-01','2026-12-31','e1',Object.assign({_id:'MP1',id:'MP1',advanceDeduction:2000,loanDeduction:1000,totalDeductions:3000,netPayable:23000},slipX||{}))],
      loans:[LOAN('L1','e1',4000,4000)],advances:[ADV('A1','e1',2000,2000)]},o||{}));
    const tryPay=async(x,opts)=>{try{return{ok:true,r:await x.F._payMarkPaidTx('MP1',opts)};}catch(e){return{ok:false,code:e.code,msg:e.message};}};
    // requireApproved
    let x=mk({status:'draft'});let r=await tryPay(x,{requireApproved:true});
    s.ok('requireApproved on a draft: refused "not-approved", nothing written',!r.ok&&r.code==='not-approved'&&x.db.log.commits===0&&x.db.get('payslips/MP1').status==='draft');
    x=mk({status:undefined});delete x.F.allPayslips[0].status;
    r=await tryPay(x,{requireApproved:true});
    s.ok('...a legacy slip with no status is not approved either',!r.ok&&r.code==='not-approved'&&x.db.log.commits===0);
    let reads=0;
    x=mk({status:'draft'},{globals:{getDocs:async q=>{reads++;return x.db.api.getDocs(q);}}});r=await tryPay(x,{requireApproved:true});
    s.ok('...and it is refused BEFORE any server read (no query was made)',!r.ok&&r.code==='not-approved'&&reads===0);
    x=mk({status:'approved'});r=await tryPay(x,{requireApproved:true});
    s.ok('requireApproved on an approved slip: paid, balances moved exactly as the default does',r.ok&&x.db.get('payslips/MP1').status==='paid'&&x.db.get('employees/e1').advanceBalance===0&&x.db.get('employees/e1').loanBalance===3000&&x.db.get('loans/L1').remainingBalance===3000);
    x=mk({status:'approved'});x.db.put('payslips/MP1',Object.assign(x.db.get('payslips/MP1'),{status:'draft'}));   // un-approved by another tab after this page loaded it
    r=await tryPay(x,{requireApproved:true});
    s.ok('approved in memory but a draft on the server: refused INSIDE the transaction, nothing written',!r.ok&&r.code==='not-approved'&&x.db.get('payslips/MP1').status==='draft'&&x.db.get('employees/e1').advanceBalance===2000);
    x=mk({status:'paid',paidOn:'2026-12-01'});r=await tryPay(x,{requireApproved:true});
    s.ok('an already-paid slip is "already-paid", not "not-approved"',!r.ok&&r.code==='already-paid');
    x=mk({status:'draft'});r=await tryPay(x);
    s.ok('without the option a draft is still payable (the old flow)',r.ok&&x.db.get('payslips/MP1').status==='paid');
    // paidOn
    x=mk({status:'approved'});r=await tryPay(x,{requireApproved:true,paidOn:'2026-12-05'});
    s.eq('paidOn: the given day is written on the payslip',x.db.get('payslips/MP1').paidOn,'2026-12-05');
    s.eq('...and on the settled advance request (its paidOn follows the slip)',x.db.get('advance_requests/A1').paidOn,'2026-12-05');
    s.ok('...and the in-memory slip shows it',x.F.allPayslips[0].paidOn==='2026-12-05');
    for(const bad of['2026-02-30','2026-12-5','tomorrow',5,{},true]){
      x=mk({status:'approved'});r=await tryPay(x,{requireApproved:true,paidOn:bad});
      s.ok('paidOn '+J(bad)+': refused "invalid", nothing written',!r.ok&&r.code==='invalid'&&x.db.log.commits===0&&x.db.get('payslips/MP1').status==='approved');
    }
    x=mk({status:'approved'});r=await tryPay(x,{paidOn:null});
    s.eq('paidOn null/undefined means today in Pakistan',x.db.get('payslips/MP1').paidOn,'2026-12-10');
    // handedOverBy
    x=mk({status:'approved'});r=await tryPay(x,{handedOverBy:'  Employee H  '});
    s.eq('handedOverBy is trimmed and written on the payslip',x.db.get('payslips/MP1').handedOverBy,'Employee H');
    for(const none of[undefined,null,'','   ']){
      x=mk({status:'approved'});r=await tryPay(x,{handedOverBy:none});
      s.ok('handedOverBy '+J(none)+': the key is not written at all',r.ok&&!('handedOverBy' in x.db.get('payslips/MP1')));
    }
    // the money is the same with or without the options
    const a=mk({status:'approved'}),b=mk({status:'approved'});
    await tryPay(a,{});await tryPay(b,{requireApproved:true,paidOn:'2026-12-02',handedOverBy:'Employee H'});
    const money=y=>J([y.db.get('employees/e1'),y.db.get('loans/L1'),y.db.get('advance_requests/A1').remainingBalance,y.db.get('payslips/MP1').applied.advance,y.db.get('payslips/MP1').applied.loan]);
    s.eq('with every option set, the balances, loan record and advance request equal the default flow\'s',money(b),money(a));
    // forbidden stays forbidden
    const w=mk({status:'approved'},{session:WORKER});r=await tryPay(w,{requireApproved:true});
    s.ok('a worker is still refused ("forbidden")',!r.ok&&r.code==='forbidden');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 6. openPayslip → the payslip screen ═════════════════════════
  s.section('openPayslip hands over to pslipOpen; the old modal is only the fallback');
  try{
    const got=[];
    const x=mkApp({employees:[EMP('e1','Employee A')],slips:[SLIP('monthly','2026-12-01','2026-12-31','e1',{_id:'S1',id:'S1'})],globals:{pslipOpen:o=>{got.push(clone(o));return 'opened';}}});
    const ret=x.w('openPayslip')('S1','e1');
    s.ok('a stored payslip: pslipOpen({slipId,employeeId}), nothing else',got.length===1&&J(got[0])===J({slipId:'S1',employeeId:'e1'})&&ret==='opened',J(got));
    s.ok('...and the old modal was NOT drawn',x.app.bodyHtml('hrm-modal-back')===''||!/PAYSLIP/.test(x.app.bodyHtml('hrm-modal-back')));
    x.run("_payrollComputed={rows:[{employeeId:'e1'}],period:{cycle:'monthly',periodStart:'2026-12-01',periodEnd:'2026-12-31'},cycle:'monthly'}");
    x.w('openPayslip')('','e1');
    s.eq('a row with no payslip (not created): the sheet\'s period start travels with it',J(got[1]),J({slipId:'',employeeId:'e1',periodStart:'2026-12-01'}));
    x.run("_payrollComputed=null");x.w('openPayslip')('','e1');
    s.eq('...with no sheet loaded there is no periodStart',J(got[2]),J({slipId:'',employeeId:'e1'}));
    const wk=mkApp({session:WORKER,employees:[EMP('e1','Employee A')],slips:[SLIP('monthly','2026-12-01','2026-12-31','e1',{_id:'S1',id:'S1'})],globals:{pslipOpen:o=>{got.push(clone(o));}}});
    wk.w('openPayslip')('S1','e1');
    s.eq('a worker (the dashboard cue) is delegated too, with the same arguments',J(got[3]),J({slipId:'S1',employeeId:'e1'}));
    // fallback
    const fb=mkApp({employees:[EMP('e1','Employee A')],slips:[SLIP('monthly','2026-12-01','2026-12-31','e1',{_id:'S1',id:'S1'})]});
    fb.w('openPayslip')('S1','e1');
    s.ok('without pslipOpen the old modal still opens',/PAYSLIP/.test(fb.app.bodyHtml('hrm-modal-back'))&&/December 2026/.test(fb.app.bodyHtml('hrm-modal-back')));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 7. THE PAYSLIP PDF ═════════════════════════
  s.section('downloadPayslipPDF: a payslip without createdVia produces EXACTLY the data it always did');
  try{
    const gpdf=GOLD.pdf;
    const slips=OLD_SLIPS();
    const x=mkApp({employees:[EMP('e1','Employee A'),EMP('e2','Employee B',{payCycle:'fortnightly'}),EMP('e3','Employee C',{payCycle:'weekly'})],slips:Object.values(slips)});
    for(const k of Object.keys(slips)){
      x.rec.print.length=0;x.w('downloadPayslipPDF')(slips[k]._id,slips[k].employeeId);
      s.eq(k+': the print spec (type, data, filename) deep-equals the golden',J(x.rec.print[0]),J(gpdf[k]));
    }
    x.rec.print.length=0;
    x.run("_payrollComputed={rows:[Object.assign({},"+J({employeeId:'e1',employeeName:'Employee A',designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,grossSalary:26000,netPayable:26000,presentDays:5,month:'2026-12',cycle:'monthly'})+")],totals:{},monthKey:'2026-12',cycle:'monthly'}");
    x.w('downloadPayslipPDF')('','e1');
    s.eq('a preview row (no payslip id): deep-equals the golden',J(x.rec.print[0]),J(gpdf.preview));
    const y=mkApp({engine:false,employees:[EMP('e1','Employee A')],slips:[slips.monthlyOrdinary]});
    y.w('downloadPayslipPDF')('S-m','e1');
    s.eq('the jsPDF fallback draws exactly the golden calls',J(y.rec.pdf[0]),J(gpdf.fallbackCalls));
    s.ok('the golden is not empty: 6 specs plus the fallback calls',Object.keys(gpdf).length===7&&gpdf.monthlyOrdinary.data.deductions.length===4&&gpdf.fallbackCalls.length>10);
    s.ok('(the old "Other / Purchasing" merged line is what an old slip prints)',gpdf.monthlyOrdinary.data.deductions.some(d=>d[0]==='Other / Purchasing'&&d[1]===750));
    const keysOld=Object.keys(gpdf.monthlyOrdinary.data).join();
    // a slip that carries createdVia something else gets nothing either
    for(const cv of['batch','Individual','individual ',true,1,null,'']){
      const z=mkApp({employees:[EMP('e1','Employee A')],slips:[Object.assign({},slips.monthlyOrdinary,{createdVia:cv})]});
      z.w('downloadPayslipPDF')('S-m','e1');
      s.eq('createdVia '+J(cv)+': identical to the golden data',J(z.rec.print[0].data),J(gpdf.monthlyOrdinary.data));
    }

    s.section('downloadPayslipPDF: an INDIVIDUAL payslip carries the extra keys and split deduction lines');
    const ind=Object.assign({},slips.monthlyOrdinary,{_id:'S-i',id:'S-i',createdVia:'individual',payDay:'2026-12-05',handedOverBy:'Employee H',otherDeductions:250,otherNote:'tool damage',purchasingDeduction:500,
      absentDeduction:0,advanceDeduction:3000,loanDeduction:2000,effectiveAbsentDays:0,actualAbsentDays:0,lateAbsentEquivalent:0,
      attendance:{treatment:'ignored',manualDays:2,manualNote:'two days off',manualDeduction:2000,countedFrom:'',failedDays:[]}});
    const iv=mkApp({employees:[EMP('e1','Employee A')],slips:[ind]});
    iv.w('downloadPayslipPDF')('S-i','e1');
    const d=iv.rec.print[0].data;
    s.eq('payDay',d.payDay,'2026-12-05');
    s.eq('attendanceTreatment',d.attendanceTreatment,'ignored');
    s.ok('attendanceNote names the period, the typed days and the note',/Attendance not counted for November 2026; unpaid days typed: 2 \(two days off\)/.test(d.attendanceNote),d.attendanceNote);
    s.eq('handedOverBy',d.handedOverBy,'Employee H');
    s.eq('the deductions are SEPARATE lines: unpaid days, advance, loan, purchasing (flat), other with its note',J(d.deductions),J([['Unpaid days (2)',2000],['Advance Deduction',3000],['Loan Deduction',2000],['Purchasing (flat)',500],['Other - tool damage',250]]));
    s.ok('every key of an ordinary slip is still there, with its old value (only deductions is replaced)',Object.keys(gpdf.monthlyOrdinary.data).every(k=>k in d)&&k0(gpdf.monthlyOrdinary.data,d));
    function k0(oldD,newD){return Object.keys(oldD).filter(k=>k!=='deductions'&&k!=='status'&&k!=='paidOn'&&k!=='paidBy'&&k!=='presentDays'&&k!=='lateDays'&&k!=='lateAbsentEquivalent'&&k!=='actualAbsentDays').every(k=>J(oldD[k])===J(newD[k]));}
    s.ok('no merged "Other / Purchasing" line on an individual slip',!d.deductions.some(l=>/Other \/ Purchasing/.test(l[0])));
    // counted: no unpaid-days line, an absent line stays
    const cnt=Object.assign({},ind,{_id:'S-c',id:'S-c',absentDeduction:1000,effectiveAbsentDays:1,dailyRate:1000,otherDeductions:0,purchasingDeduction:0,attendance:{treatment:'counted',manualDays:0,manualNote:'',manualDeduction:0,countedFrom:'2026-11-01'}});
    const cv2=mkApp({employees:[EMP('e1','Employee A')],slips:[cnt]});cv2.w('downloadPayslipPDF')('S-c','e1');
    const dc=cv2.rec.print[0].data;
    s.ok('counted attendance: treatment "counted", the absent line first, no unpaid-days line',dc.attendanceTreatment==='counted'&&/Absent Deduction \(1 days/.test(dc.deductions[0][0])&&!dc.deductions.some(l=>/Unpaid days/.test(l[0])),J(dc.deductions));
    // nothing at all deducted
    const none=Object.assign({},ind,{_id:'S-n',id:'S-n',absentDeduction:0,advanceDeduction:0,loanDeduction:0,purchasingDeduction:0,otherDeductions:0,attendance:{treatment:'counted',manualDays:0,manualDeduction:0}});
    const nv=mkApp({employees:[EMP('e1','Employee A')],slips:[none]});nv.w('downloadPayslipPDF')('S-n','e1');
    s.eq('no deductions: the single "None" line, as for an old slip',J(nv.rec.print[0].data.deductions),J([['None',0]]));
    // an individual slip with no attendance map and no handedOverBy: those keys are simply absent
    const bare=Object.assign({},slips.monthlyOrdinary,{_id:'S-b',id:'S-b',createdVia:'individual'});
    const bv=mkApp({employees:[EMP('e1','Employee A')],slips:[bare]});bv.w('downloadPayslipPDF')('S-b','e1');
    s.ok('an individual slip with no attendance map / payDay / handedOverBy gets none of those keys',!('attendanceTreatment' in bv.rec.print[0].data)&&!('payDay' in bv.rec.print[0].data)&&!('handedOverBy' in bv.rec.print[0].data));
    // an outside slip that somehow says individual keeps paidOutside
    s.ok('paid-outside data (paidOutside) still rides along on an individual slip',(()=>{const o2=Object.assign({},ind,{_id:'S-x',id:'S-x',paidExternally:true});const q=mkApp({employees:[EMP('e1','Employee A')],slips:[o2]});q.w('downloadPayslipPDF')('S-x','e1');return q.rec.print[0].data.paidOutside===true;})());
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 8. THE OWNER KPI AND BANNER ═════════════════════════
  s.section('owner dashboard: the Pending Payroll tile and the banner count people with a period due');
  try{
    const emps=[EMP('e1','Employee A'),EMP('e2','Employee B',{joinDate:'2026-01-01'})];
    const seen=[];
    const g=(n)=>({pcorePolicy:p=>({pol:true,start:p.payrollStartDate}),pcoreDueCount:(es,by,today,pol)=>{seen.push({es:es.map(e=>[e._id,e.provisional]),by:Object.keys(by).sort(),today,pol});return n;}});
    let x=mkApp({page:'dashboard',employees:emps,slips:[SLIP('monthly','2026-11-01','2026-11-30','e1',{status:'paid'})],globals:g(3)});
    x.F._populateOwnerPayrollKPI();
    s.eq('the tile shows the count from pcoreDueCount',x.app.el('owner-kpi-payroll').textContent,3);
    s.ok('the banner says "3 people have pay due." and opens the Payroll page',/3 people have pay due\./.test(x.app.el('owner-payroll-alert').innerHTML)&&/showPage\('hrm-payroll'\)/.test(x.app.el('owner-payroll-alert').innerHTML)&&!/processed/i.test(x.app.el('owner-payroll-alert').innerHTML));
    s.ok('pcoreDueCount got the employees (with the provisional-join flag), payslips grouped by employee, today (PKT) and the normalised policy',
      seen.length===1&&J(seen[0].es)===J([['e1',true],['e2',false]])&&J(seen[0].by)===J(['e1'])&&seen[0].today==='2026-12-10'&&seen[0].pol.pol===true&&seen[0].pol.start===undefined,J(seen));
    x=mkApp({page:'dashboard',employees:emps,globals:g(1)});x.F._populateOwnerPayrollKPI();
    s.ok('one person: singular "1 person has pay due."',/1 person has pay due\./.test(x.app.el('owner-payroll-alert').innerHTML));
    x=mkApp({page:'dashboard',employees:emps,globals:g(0)});x.app.el('owner-payroll-alert').innerHTML='old';x.F._populateOwnerPayrollKPI();
    s.ok('nobody due: tile 0 and the banner is cleared',x.app.el('owner-kpi-payroll').textContent===0&&x.app.el('owner-payroll-alert').innerHTML==='');
    x=mkApp({page:'dashboard',employees:emps,globals:g(2)});x.run("payslipsLoadError='denied'");x.F._populateOwnerPayrollKPI();
    s.ok('payslips unreadable: the tile shows a dash and there is NO banner (never "none due")',x.app.el('owner-kpi-payroll').textContent==='—'&&x.app.el('owner-payroll-alert').innerHTML==='');
    x=mkApp({page:'dashboard',employees:emps,globals:g(2)});x.run("payslipsFromCache=true");x.F._populateOwnerPayrollKPI();
    s.ok('an offline copy of the payslips is treated the same',x.app.el('owner-kpi-payroll').textContent==='—');
    x=mkApp({page:'dashboard',employees:emps,globals:{pcorePolicy:p=>p,pcoreDueCount:()=>{throw new Error('boom');}}});x.F._populateOwnerPayrollKPI();
    s.ok('a throwing pcoreDueCount falls back to the old answer (months with no run), without throwing',x.app.el('owner-kpi-payroll').textContent===x.run('_pendingPayrollMonths(3).length'));
    // no payroll-core: the old behaviour
    x=mkApp({page:'dashboard',employees:emps});x.F._populateOwnerPayrollKPI();
    s.eq('without payroll-core the tile is the old "months with no run" count',x.app.el('owner-kpi-payroll').textContent,x.run('_pendingPayrollMonths(3).length'));
    s.ok('...and the old banner wording is the fallback',/Payroll ready to process/.test(x.app.el('owner-payroll-alert').innerHTML));
    // employees not loaded: cannot say
    const before=seen.length;
    x=mkApp({page:'dashboard',employees:emps,globals:g(5)});x.run('hrmDataLoaded=false');x.F._populateOwnerPayrollKPI();
    s.ok('employees not loaded yet: pcoreDueCount is not asked and the tile is the old answer',seen.length===before&&x.app.el('owner-kpi-payroll').textContent!==5);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ REVIEW B6: the old paths cannot skip the individual lifecycle ═════════════════════════
  s.section('review B6: an INDIVIDUAL payslip is paid only once approved, by every path; slips without createdVia behave as before');
  try{
    const mk=(slipX,o)=>mkApp(Object.assign({employees:[EMP('e1','Employee A',{advanceBalance:2000,loanBalance:4000,loanMonthlyDeduction:1000})],
      slips:[SLIP('monthly','2026-12-01','2026-12-31','e1',Object.assign({_id:'MP1',id:'MP1',createdVia:'individual',advanceDeduction:2000,loanDeduction:1000,totalDeductions:3000,netPayable:23000},slipX||{}))],
      loans:[LOAN('L1','e1',4000,4000)],advances:[ADV('A1','e1',2000,2000)]},o||{}));
    const tryPay=async(x,opts)=>{try{return{ok:true,r:await x.F._payMarkPaidTx('MP1',opts)};}catch(e){return{ok:false,code:e.code,msg:e.message};}};
    let x=mk({status:'draft'});let r=await tryPay(x);
    s.ok('B6: an individual DRAFT is refused with no options at all: not-approved, nothing written',!r.ok&&r.code==='not-approved'&&x.db.log.commits===0&&x.db.get('payslips/MP1').status==='draft');
    let reads=0;
    x=mk({status:'draft'},{globals:{getDocs:async q=>{reads++;return x.db.api.getDocs(q);}}});r=await tryPay(x);
    s.ok('B6: ...and that refusal is made BEFORE any server read',!r.ok&&r.code==='not-approved'&&reads===0);
    x=mk({status:'approved'});r=await tryPay(x);
    s.ok('B6: an individual APPROVED payslip pays, balances moved once',r.ok&&x.db.get('payslips/MP1').status==='paid'&&x.db.get('employees/e1').advanceBalance===0);
    x=mk({status:'approved'});x.db.put('payslips/MP1',Object.assign(x.db.get('payslips/MP1'),{status:'draft'}));
    r=await tryPay(x);
    s.ok('B6: approved in memory but a draft on the server: refused INSIDE the transaction too',!r.ok&&r.code==='not-approved'&&x.db.get('payslips/MP1').status==='draft'&&x.db.get('employees/e1').advanceBalance===2000);
    x=mk({status:'draft',createdVia:undefined});delete x.F.allPayslips[0].createdVia;
    r=await tryPay(x);
    s.ok('B6: a slip with NO createdVia (an older payslip, a batch run) is payable from a draft exactly as before',r.ok&&x.db.get('payslips/MP1').status==='paid');
    // the old button
    let asked=0;
    x=mk({status:'draft'},{globals:{confirm:()=>{asked++;return true;}}});
    await x.w('markPayslipPaid')('MP1');
    s.ok('B6: the old Mark Paid button on an individual draft: refused with a toast, no question asked, nothing written',asked===0&&/Approve this payslip first/.test(lastToast(x))&&x.db.log.commits===0&&x.db.get('payslips/MP1').status==='draft',lastToast(x));
    x=mk({status:'approved'});await x.w('markPayslipPaid')('MP1');
    s.eq('B6: ...on an APPROVED individual payslip the old button still pays',x.db.get('payslips/MP1').status,'paid');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('reviews B6 + second B4: the old Edit cannot change ANY individual payslip (draft or approved); it is edited from the Due tab');
  try{
    const mk=(slipX)=>mkApp({employees:[EMP('e1','Employee A')],slips:[SLIP('monthly','2026-12-01','2026-12-31','e1',Object.assign({_id:'MP1',id:'MP1',createdVia:'individual',rev:3},slipX||{}))]});
    const fillEdit=x=>{const m={'ps-present':10,'ps-late':0,'ps-absent':3,'ps-adv':0,'ps-loan':0,'ps-other':0,'ps-bonus':0,'ps-reason':'because'};Object.keys(m).forEach(k=>{x.app.el(k).value=String(m[k]);});};
    let x=mk({status:'approved'});
    x.w('editPayslip')('MP1');
    s.ok('B6: the Edit form does not open on an approved individual payslip: a toast sends the person to the Due tab',/^Open this payslip from the Due tab to edit it\./.test(lastToast(x)),lastToast(x));
    fillEdit(x);await x.w('savePayslipEdit')('MP1');
    s.ok('B6: Save override on it is refused up front ("Open this payslip from the Due tab"), unchanged, still approved, no write',/^Open this payslip from the Due tab to edit it\./.test(lastToast(x))&&x.db.get('payslips/MP1').status==='approved'&&x.db.get('payslips/MP1').netPayable===26000&&x.db.log.commits===0,lastToast(x));
    x=mk({status:'draft'});x.db.put('payslips/MP1',Object.assign(x.db.get('payslips/MP1'),{status:'approved'}));   // approved on the server after this page loaded it
    fillEdit(x);await x.w('savePayslipEdit')('MP1');
    s.ok('B6: approved by another tab since: refused (the in-memory draft is refused up front too), nothing changed',x.db.get('payslips/MP1').netPayable===26000&&/Due tab/.test(lastToast(x)),lastToast(x));
    x=mk({status:'draft'});fillEdit(x);await x.w('savePayslipEdit')('MP1');
    const d=x.db.get('payslips/MP1');
    s.ok('second B4: an individual DRAFT is refused too: net, revision and deductionDetail unchanged, no write',d.netPayable===26000&&d.rev===3&&d.status==='draft'&&x.db.log.commits===0&&/^Open this payslip from the Due tab to edit it\./.test(lastToast(x)),J([d.netPayable,d.rev,d.status,lastToast(x)]));
    x=mk({status:'draft'});x.w('editPayslip')('MP1');
    s.ok('second B4: the Edit form does not open on an individual draft either',/^Open this payslip from the Due tab to edit it\./.test(lastToast(x)),lastToast(x));
    x=mk({status:'draft',createdVia:undefined});delete x.F.allPayslips[0].createdVia;x.db.put('payslips/MP1',(()=>{const c=Object.assign({},x.db.get('payslips/MP1'));delete c.createdVia;return c;})());
    fillEdit(x);await x.w('savePayslipEdit')('MP1');
    s.ok('B6: a payslip with no createdVia is edited exactly as before (no revision key added)',x.db.get('payslips/MP1').netPayable===23000&&x.db.get('payslips/MP1').rev===3);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s;
};
