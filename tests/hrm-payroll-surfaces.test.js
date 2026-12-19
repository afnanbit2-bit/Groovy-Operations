/* ───────────────────────────────────────────────────────────
   HRM pay cycles, step 3 (Dec 2026): js/hrm.js — every screen and file that used to print "the month" now prints the PERIOD.
   What this drives: the REAL js/hrm.js over the in-memory Firestore of tests/hrm-fake-db.js, with a recording print engine, a
   recording jsPDF and a recording SheetJS. The clock is fixed: Thursday 2026-12-10, 13:00 in Pakistan. All people, ids and
   amounts are FAKE (this repo is public).

   Held here (guards were reverted one at a time and a named assertion watched failing; an independent review (step 5) found 13 of 118 mutants of js/hrm.js still
   passing and the real gaps are closed in the sections marked "review" — see CLAUDE.md, "Payroll pay cycles"):
     · the payslip modal: the period label, the cycle, "Basic Salary (15-day pay)" and the monthly figure it comes from, and — for a
       PAID payslip — what the payment applied (balances, loan records, advance requests), every stored string escaped
     · the payslip PDF (print-engine data and the jsPDF fallback): label, earnings label and file name per cycle
     · the Excel and PDF salary sheets: title, the line that says what "Basic" is, file names per cycle
     · MONTHLY output is what it always was: the month-keyed functions of js/hrm.js at 9fd7991 (tests/fixtures/hrm-pre-surfaces.js,
       a verbatim copy) are run beside the new ones on the same data and must give the same files, titles and results
     · the employee's own view: the newest payslip by the day its period ENDS (several payslips can share a month), the cue and
       the Last Payslip card print the period
     · the owner's dashboard: "pending payroll" counts monthly runs only, and only while somebody is paid monthly
   Not proven: real Firestore/SDK behaviour, a real screen, a real printer, the live data. ─────────────────────────────────── */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),cp=require('child_process');
const {loadApp,suite}=require('./harness');
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const ROOT=path.join(__dirname,'..');
const J=JSON.stringify;

const NOW=Date.UTC(2026,11,10,8,0,0);   // Thu 2026-12-10 08:00 UTC = 13:00 PKT
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const MANAGER={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const WORKER={uid:'u4',name:'Worker One',u:'zed',role:'worker',email:'zed@groovy.op'};
const POLICY={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3};

const EMP=(id,name,x)=>Object.assign({_id:id,id,name,username:id,designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,
  status:'active',k40UserId:'',payCycle:'monthly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0},x||{});
const NM={e1:'A',e2:'B',e3:'C',ew:'W',e9:'Z'};
const nameOf=e=>'Employee '+(NM[e]||e.toUpperCase());
const BASE={employeeName:'Employee A',designation:'Tester',department:'Ops',paygrade:'P1',workingDays:26,presentDays:10,lateDays:0,lateAbsentEquivalent:0,
  effectiveAbsentDays:0,actualAbsentDays:0,dailyRate:1000,absentDeduction:0,advanceDeduction:0,loanDeduction:0,loanVariable:false,purchasingDeduction:0,
  otherDeductions:0,totalDeductions:0,status:'draft',paidVia:'',paidOn:'',paidBy:'',notes:'',manualAdjustments:[]};
// a payslip of a given period (id = the deterministic one)
const SLIP=(cycle,start,end,e,x)=>{
  const runId=cycle+'_'+start,base=cycle==='monthly'?26000:cycle==='fortnightly'?13000:6000;
  return Object.assign({},BASE,{id:runId+'_'+e,payrollRunId:runId,month:start.slice(0,7),cycle,periodStart:start,periodEnd:end,employeeId:e,
    employeeName:nameOf(e),basicSalary:base,monthlyBasic:26000,grossSalary:base,netPayable:base},x||{});
};
// a payslip written BEFORE pay cycles: random id, only `month`
const LEGACY=(id,month,e,x)=>Object.assign({},BASE,{id,payrollRunId:'LR-'+month,month,employeeId:e,employeeName:nameOf(e),
  basicSalary:26000,grossSalary:26000,netPayable:26000},x||{});
const LOAN=(id,e,total,rem,x)=>Object.assign({_id:id,id,employeeId:e,employeeName:nameOf(e),totalAmount:total,monthlyDeduction:0,startMonth:'',endMonth:'',
  totalMonths:0,status:'active',remainingBalance:rem,paymentHistory:[],approvedAt:100},x||{});
const ADV=(id,e,amount,rem,x)=>Object.assign({_id:id,id,employeeId:e,employeeName:nameOf(e),amount,reason:'',status:'approved',approvedAt:100,
  remainingBalance:rem,paidOn:''},x||{});

/* A fresh app: the real js/hrm.js over a fresh fake Firestore. o.slips/o.runs/o.loans/o.advances seed BOTH the database and the page's memory.
   `rec` records what the print engine, jsPDF and SheetJS were asked to do. */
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
  const db=makeDb(seed,{allow:hrmAllow(()=>app.ctx.session.u)});
  const rt=makeRtdb(o.days||{});
  const rec={print:[],pdf:[],xlsx:[],saved:[]};
  const XLSX={utils:{aoa_to_sheet:d=>({aoa:clone(d)}),book_new:()=>({sheets:[]}),book_append_sheet:(wb,ws,n)=>{wb.sheets.push({name:n,aoa:ws.aoa});}},
    writeFile:(wb,name)=>{rec.xlsx.push({name,sheets:clone(wb.sheets)});}};
  const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{
    Date:fixedDate(o.now||NOW),console:{log(){},warn(){},error(){},info(){}},XLSX,
    hrmPolicies:POLICY,allEmployees:emps,
    allPayrollRuns:clone(o.runs||[]).map(r=>Object.assign({_id:r._id||r.id},r)),
    allPayslips:clone(o.slips||[]).map(x=>Object.assign({_id:x._id||x.id},x)),
    allLoans:clone(o.loans||[]),allAdvances:clone(o.advances||[]),allIncrementLogs:[],
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:o.hrmLoaded===undefined?true:o.hrmLoaded,_payrollComputed:null,_payslipViewingId:null,_payrollMonth:'2026-12',
    hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',
    _icon:()=>'',auth:{currentUser:null}
  },o.globals||{});
  const app=loadApp({files:['js/hrm.js'],session:o.session||OWNER,currentPage:o.page||'hrm-payroll',globals});
  app.run("_payrollView='sheet'"); // Phase B: these tests drive the old run view, which is the Period sheet now (the page opens on Due)
  const W=app.ctx.window;
  W.__usePrintEngine=o.engine===undefined?true:o.engine;
  W.printDocument=spec=>{rec.print.push(clone(spec));};
  // a recording jsPDF: every call is kept, in order
  W.jspdf={jsPDF:function(){
    const calls=[];rec.pdf.push(calls);
    ['setFont','setFontSize','text','setFillColor','setTextColor','rect','addPage','roundedRect','setDrawColor','line','setLineWidth'].forEach(n=>{this[n]=(...a)=>{calls.push([n].concat(a));};});
    this.save=name=>{calls.push(['save',name]);rec.saved.push(name);};
  }};
  return{app,db,rt,rec,F:app.ctx,run:c=>app.run(c),w:n=>W[n]};
}
const sel=(x,cycle,key)=>{x.app.run(`_payrollCycle=${J(cycle)};_payrollPeriodKey=${J(key||'')}`);};
const lastToast=x=>x.app.state.toasts[x.app.state.toasts.length-1]||'';
const modal=x=>x.app.bodyHtml('hrm-modal-back');
const text=h=>String(h).replace(/<[^>]+>/g,' ').replace(/&#39;/g,"'").replace(/&amp;/g,'&').replace(/\s+/g,' ');
// the fixture of the month-keyed functions at 9fd7991, plus the git copy they were taken from (null if the checkout has no such commit)
const FIXTURE=fs.readFileSync(path.join(__dirname,'fixtures/hrm-pre-surfaces.js'),'utf8');
let GIT=null;
try{GIT=cp.execSync('git show 9fd7991:js/hrm.js',{cwd:ROOT,stdio:['ignore','pipe','ignore'],maxBuffer:1<<26}).toString('utf8');}catch(e){GIT=null;}
const loadOld=x=>vm.runInContext(FIXTURE,x.app.ctx);

const EMPS=()=>[EMP('e1','Employee A'),EMP('e2','Employee B',{payCycle:'fortnightly'}),EMP('e3','Employee C',{payCycle:'weekly'})];

module.exports=async function(){
  const s=suite('hrm-payroll-surfaces');

  // ═════════════════════════ 0. THE REFERENCE COPY IS THE REAL OLD CODE ═════════════════════════
  s.section('the reference copy of the month-keyed screens');
  try{
    if(GIT){
      // b99769d renamed the user-visible 'Groovy Operations' to 'GRVY Operations' in the fixture (so the monthly output still equals what the live
      // code writes). The git copy predates that, so the one renamed string is normalised on the git side; any other drift still fails.
      const lines=GIT.replace(/Groovy Operations/g,'GRVY Operations').split('\n');
      const block=(start,end)=>{const i=lines.findIndex(l=>l.startsWith(start));let j=i+1;while(j<lines.length&&lines[j]!==end)j++;return lines.slice(i,j+1).join('\n');};
      const want=[
        block('window.exportPayrollExcel=function(){','};').replace('window.exportPayrollExcel=','window.__pre_exportPayrollExcel='),
        block('window.exportPayrollPDF=function(){','};').replace('window.exportPayrollPDF=','window.__pre_exportPayrollPDF='),
        block('window.downloadPayslipPDF=function(slipId,employeeId){','};').replace('window.downloadPayslipPDF=','window.__pre_downloadPayslipPDF='),
        block('function _myLastPayslip(){','}').replace('function _myLastPayslip(','function __pre_myLastPayslip('),
        block('function _pendingPayrollMonths(lookbackMonths){','}').replace('function _pendingPayrollMonths(','function __pre_pendingPayrollMonths('),
        block('function _populateOwnerPayrollKPI(){','}').replace('function _populateOwnerPayrollKPI(','function __pre_populateOwnerPayrollKPI(').replace('_pendingPayrollMonths(3)','__pre_pendingPayrollMonths(3)')
      ];
      s.ok('the fixture holds all six functions exactly as js/hrm.js has them at 9fd7991 (only the names differ)',want.every(b=>b.length>200&&FIXTURE.indexOf(b)>0));
    }else s.ok('(the checkout has no 9fd7991: the fixture is trusted, only its authenticity check is skipped)',true);
    const x=mkApp({employees:EMPS()});loadOld(x);
    s.ok('the six reference functions load beside the new ones',['__pre_exportPayrollExcel','__pre_exportPayrollPDF','__pre_downloadPayslipPDF'].every(n=>typeof x.F.window[n]==='function')&&['__pre_myLastPayslip','__pre_pendingPayrollMonths','__pre_populateOwnerPayrollKPI'].every(n=>x.run(`typeof ${n}`)==='function'));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 1. THE SMALL PURE HELPERS ═════════════════════════
  s.section('the period of a payslip, the file key and the sentence about "Basic"');
  try{
    const x=mkApp({employees:EMPS()}),F=x.F;
    const lab=d=>F._paySlipPeriod(d).label;
    s.eq('a 15-day payslip',lab(SLIP('fortnightly','2026-12-16','2026-12-31','e2')),'16–31 Dec 2026');
    s.eq('a weekly payslip over a month end',lab(SLIP('weekly','2026-11-30','2026-12-06','e3')),'30 Nov – 6 Dec 2026');
    s.eq('a weekly payslip over a year end',lab(SLIP('weekly','2026-12-28','2027-01-03','e3')),'28 Dec 2026 – 3 Jan 2027');
    s.eq('a monthly payslip of the new kind',lab(SLIP('monthly','2026-12-01','2026-12-31','e1')),'December 2026');
    s.eq('a payslip written before pay cycles is its month',lab(LEGACY('L1','2026-11','e1')),'November 2026');
    s.eq('a bare preview row with its own period',lab({cycle:'fortnightly',periodStart:'2026-12-01',periodEnd:'2026-12-15',month:'2026-12'}),'1–15 Dec 2026');
    s.eq('a document with nothing falls back to the period the page is on (today: December 2026 monthly)',lab({}),'December 2026');
    s.eq('file key: a month is "2026-12" as ever',F._payFileKey(F._payPeriodOf('monthly','2026-12-05')),'2026-12');
    s.eq('file key: a 15-day period',F._payFileKey(F._payPeriodOf('fortnightly','2026-12-20')),'fortnightly-2026-12-16');
    s.eq('file key: a week',F._payFileKey(F._payPeriodOf('weekly','2026-12-02')),'weekly-2026-11-30');
    s.eq('the sentence about Basic: nothing for a month',F._payBasicNote('monthly'),'');
    s.eq('...half for 15 days',F._payBasicNote('fortnightly'),'half of the monthly basic');
    s.eq('...12/52 for a week',F._payBasicNote('weekly'),'12/52 of the monthly basic');
    s.eq('...an unknown cycle reads as a month',F._payBasicNote('bogus'),'');
    s.eq('Phase B: the "nothing to export" sentence names the period (it used to be "Process the month/period/week first.")',['monthly','fortnightly','weekly'].map(c=>F._payProcessFirst({cycle:c,label:'L-'+c})).join(' | '),'Nothing to export for L-monthly. | Nothing to export for L-fortnightly. | Nothing to export for L-weekly.');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the payroll page says what "Basic" is on a non-monthly cycle');
  try{
    const x=mkApp({employees:EMPS()});
    sel(x,'monthly','');
    const m=x.F.renderPayrollPage();
    s.ok('monthly: the page subtitle is the Phase B one ("Pay each person for their period")',m.indexOf('<div class="page-sub">Pay each person for their period</div>')>0);
    sel(x,'fortnightly','');
    s.ok('15 days: the subtitle says Basic is the period pay, half of the monthly basic',/Pay each person for their period · "Basic" is this period's pay \(half of the monthly basic\)/.test(x.F.renderPayrollPage()));
    sel(x,'weekly','');
    s.ok('weekly: ...12/52 of the monthly basic',/"Basic" is this period's pay \(12\/52 of the monthly basic\)/.test(x.F.renderPayrollPage()));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 2. THE PAYSLIP MODAL ═════════════════════════
  s.section('the payslip modal prints the period, the cycle and what the basic is');
  try{
    const mk=()=>mkApp({employees:EMPS(),slips:[SLIP('fortnightly','2026-12-01','2026-12-15','e2'),SLIP('weekly','2026-12-07','2026-12-13','e3'),SLIP('monthly','2026-12-01','2026-12-31','e1'),LEGACY('LS1','2026-11','e1')]});
    const x=mk();
    x.w('openPayslip')('fortnightly_2026-12-01_e2','e2');
    let h=modal(x);
    s.ok('15 days: the period is in the header',/id="ps-period">1–15 Dec 2026</.test(h));
    s.ok('15 days: the cycle is named',/id="ps-cycle">15 days cycle</.test(h));
    s.ok('15 days: the basic row says it is the 15-day pay',/Basic Salary \(15-day pay\)<\/td><td[^>]*>PKR 13,000</.test(h));
    s.ok('15 days: and the line under it says where it comes from',/id="ps-basic-note"[^>]*>Half of the monthly basic \(PKR 26,000\)</.test(h));
    x.w('openPayslip')('weekly_2026-12-07_e3','e3');h=modal(x);
    s.ok('weekly: label, cycle, basic row and note',/id="ps-period">7–13 Dec 2026</.test(h)&&/id="ps-cycle">Weekly cycle</.test(h)&&/Basic Salary \(weekly pay\)<\/td><td[^>]*>PKR 6,000</.test(h)&&/12\/52 of the monthly basic \(PKR 26,000\)/.test(h));
    x.w('openPayslip')('monthly_2026-12-01_e1','e1');h=modal(x);
    s.ok('a monthly payslip: the month, no cycle line, "Basic Salary" as ever, no note',/id="ps-period">December 2026</.test(h)&&h.indexOf('id="ps-cycle"')<0&&/Basic Salary<\/td>/.test(h)&&h.indexOf('ps-basic-note')<0);
    x.w('openPayslip')('LS1','e1');h=modal(x);
    s.ok('a payslip from before pay cycles: its month, nothing else',/id="ps-period">November 2026</.test(h)&&h.indexOf('id="ps-cycle"')<0&&h.indexOf('ps-basic-note')<0&&/Basic Salary<\/td>/.test(h));
    // a payslip with no monthlyBasic does not invent the note
    const y=mkApp({employees:EMPS(),slips:[Object.assign(SLIP('fortnightly','2026-12-01','2026-12-15','e2'),{monthlyBasic:undefined})]});
    y.w('openPayslip')('fortnightly_2026-12-01_e2','e2');
    s.ok('a non-monthly payslip with no monthly figure on it shows the label but no made-up note',/Basic Salary \(15-day pay\)/.test(modal(y))&&modal(y).indexOf('ps-basic-note')<0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('a PAID payslip says what the payment applied; every stored string is escaped');
  try{
    const sid='fortnightly_2026-12-01_e2';
    const loans=[LOAN('L1','e2',1500,0,{status:'completed',paymentHistory:[{month:'2026-12',period:'1–15 Dec 2026',slipId:sid,amountDeducted:1500,remainingAfter:0}]}),
      LOAN('L2','e2',8000,7500,{approvedAt:200,paymentHistory:[{month:'2026-12',period:'1–15 Dec 2026',slipId:sid,amountDeducted:500,remainingAfter:7500}]})];
    const advances=[ADV('R1','e2',2000,0,{reason:'Eid advance',status:'paid',paidOn:'2026-11-20'}),ADV('R2','e2',5000,4000,{approvedAt:200,reason:''})];
    const paid=SLIP('fortnightly','2026-12-01','2026-12-15','e2',{status:'paid',paidOn:'2026-12-09',paidBy:'Owner One',advanceDeduction:3000,loanDeduction:2000,totalDeductions:5000,netPayable:8000,
      applied:{at:NOW,by:'afnan',advance:3000,loan:2000},appliedLoans:[{loanId:'L1',amount:1500},{loanId:'L2',amount:500}],appliedAdvances:[{requestId:'R1',amount:2000},{requestId:'R2',amount:1000}]});
    const x=mkApp({employees:EMPS(),slips:[paid],loans,advances});
    x.w('openPayslip')(sid,'e2');
    const h=modal(x),t=text(h);
    s.ok('the block is there, headed in words',/id="ps-applied"/.test(h)&&/APPLIED WHEN PAID/.test(h));
    s.ok('balances reduced: advance and loan',/Balances reduced: advance − PKR 3,000 · loan − PKR 2,000/.test(t));
    s.ok('a loan record that was settled says "paid off"',/Loan payment PKR 1,500 — loan of PKR 1,500, paid off/.test(t));
    s.ok('a loan record with money left says how much',/Loan payment PKR 500 — loan of PKR 8,000, PKR 7,500 left/.test(t));
    s.ok('an advance request shows what was asked and why',/Advance payment PKR 2,000 — request of PKR 2,000 \(Eid advance\)/.test(t));
    s.ok('an advance request with no reason has no empty brackets',/Advance payment PKR 1,000 — request of PKR 5,000(?! \()/.test(t));
    s.ok('who recorded it, and when',/Recorded .* by afnan/.test(t));
    s.ok('nothing differs from what the payslip asked, so no "balances had changed" line',t.indexOf('balances had changed')<0);
    s.ok('the paid-on line is still there',/Paid on 2026-12-09 by Owner One/.test(t));
    // a balance that had moved
    const moved=Object.assign({},paid,{applied:{at:NOW,by:'afnan',advance:700,loan:2000},appliedAdvances:[{requestId:'R1',amount:700}]});
    const m=mkApp({employees:EMPS(),slips:[moved],loans,advances});m.w('openPayslip')(sid,'e2');
    s.ok('applied less than the payslip asked: it is said, with both figures',/The payslip asked for advance PKR 3,000 and loan PKR 2,000, but their balances had changed, so these amounts were applied\./.test(text(modal(m)))&&/advance − PKR 700/.test(text(modal(m))));
    // a part the records could not take
    const rest=Object.assign({},paid,{applied:{at:NOW,by:'afnan',advance:3000,loan:2000},appliedLoans:[{loanId:'L1',amount:1500}],appliedAdvances:[{requestId:'R1',amount:2000}]});
    const r=mkApp({employees:EMPS(),slips:[rest],loans,advances});r.w('openPayslip')(sid,'e2');
    s.ok('loan not fully on a record: "PKR 500 of the loan had no active loan record"',/PKR 500 of the loan had no active loan record to go on/.test(text(modal(r))));
    s.ok('advance not fully on a request: "PKR 1,000 of the advance had no open advance request"',/PKR 1,000 of the advance had no open advance request to go on/.test(text(modal(r))));
    // nothing applied at all
    const none=Object.assign({},paid,{advanceDeduction:0,loanDeduction:0,applied:{at:NOW,by:'afnan',advance:0,loan:0},appliedLoans:[],appliedAdvances:[]});
    const n=mkApp({employees:EMPS(),slips:[none]});n.w('openPayslip')(sid,'e2');
    s.ok('a payment that reduced nothing says so',/No advance or loan balance was reduced\./.test(text(modal(n))));
    // not shown where nothing was recorded or nothing was paid
    const legacyPaid=Object.assign({},paid);['applied','appliedLoans','appliedAdvances'].forEach(k=>delete legacyPaid[k]);
    const lp=mkApp({employees:EMPS(),slips:[legacyPaid]});lp.w('openPayslip')(sid,'e2');
    s.ok('a payslip paid before payments were recorded has no such block',modal(lp).indexOf('ps-applied')<0);
    const draft=Object.assign({},paid,{status:'draft'});
    const dr=mkApp({employees:EMPS(),slips:[draft],loans,advances});dr.w('openPayslip')(sid,'e2');
    s.ok('a draft never shows it, even if the fields are there',modal(dr).indexOf('ps-applied')<0);
    s.ok('the preview of an unprocessed period never shows it',(()=>{const p=mkApp({employees:EMPS()});return p.F._payAppliedBlockHTML({status:'preview',applied:{advance:1}})==='';})());
    // the employee viewing their own paid payslip cannot read loans or requests: no opaque ids, just words
    const ownPaid=Object.assign({},paid,{employeeId:'ew'});
    const wk=mkApp({employees:[EMP('ew','Employee W',{username:'zed'})],slips:[ownPaid],session:WORKER});wk.F.allLoans=[];wk.F.allAdvances=[];
    wk.w('openPayslip')(sid,'ew');
    s.ok('a worker sees "a loan record" and "an advance request", not their ids',/Loan payment PKR 1,500 — a loan record/.test(text(modal(wk)))&&/Advance payment PKR 2,000 — an advance request/.test(text(modal(wk)))&&modal(wk).indexOf('>L1<')<0&&!/loan record L1|request R1/.test(text(modal(wk))));
    // hostile strings: every one comes out as text
    const HOST='<img src=x onerror=alert(1)>';
    const hs=Object.assign({},paid,{paidOn:'"><script>alert(2)</script>',paidBy:HOST,applied:{at:NOW,by:'<b>hax</b>',advance:3000,loan:2000},
      appliedLoans:[{loanId:'<i>L9</i>',amount:2000}],appliedAdvances:[{requestId:'R-evil',amount:3000},{requestId:'<u>R9</u>',amount:1}]});
    const hv=mkApp({employees:EMPS(),slips:[hs],loans,advances:[ADV('R-evil','e2',3000,0,{reason:HOST+'<script>x</script>'})]});hv.w('openPayslip')(sid,'e2');
    const hh=modal(hv);
    s.ok('no raw tag from any stored string reaches the markup',!/<img src=x/.test(hh)&&!/<script>alert/.test(hh)&&!/<script>x/.test(hh)&&!/<b>hax/.test(hh)&&!/<i>L9/.test(hh)&&!/<u>R9/.test(hh));
    s.ok('...they are there as escaped text',/&lt;img src=x onerror=alert\(1\)&gt;/.test(hh)&&/&lt;b&gt;hax&lt;\/b&gt;/.test(hh)&&/&lt;i&gt;L9&lt;\/i&gt;/.test(hh)&&/&lt;u&gt;R9&lt;\/u&gt;/.test(hh)&&/&quot;&gt;&lt;script&gt;alert\(2\)/.test(hh));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 3. THE PAYSLIP PDF ═════════════════════════
  s.section('the payslip PDF: the period, the basic row and the file name — monthly exactly as before');
  try{
    const slips=[SLIP('fortnightly','2026-12-16','2026-12-31','e2'),SLIP('weekly','2026-11-30','2026-12-06','e3'),SLIP('monthly','2026-12-01','2026-12-31','e1'),LEGACY('LS1','2026-11','e1')];
    const x=mkApp({employees:EMPS(),slips});
    const send=id=>{x.rec.print.length=0;x.w('downloadPayslipPDF')(id,id.split('_').pop());return x.rec.print[0];};
    let p=send('fortnightly_2026-12-16_e2');
    s.eq('15 days: the document type',p.type,'payslip');
    s.eq('15 days: the period label is the pay period',p.data.monthLabel,'16–31 Dec 2026');
    s.eq('15 days: the earnings row says what it is',J(p.data.earnings),J([['Basic Salary (15-day pay)',13000]]));
    s.eq('15 days: the file is named for the cycle and start day',p.filename,'Payslip-Employee-B-fortnightly-2026-12-16.pdf');
    p=send('weekly_2026-11-30_e3');
    s.eq('weekly over a month end: label, earnings row, file',[p.data.monthLabel,p.data.earnings[0][0],p.filename].join(' | '),'30 Nov – 6 Dec 2026 | Basic Salary (weekly pay) | Payslip-Employee-C-weekly-2026-11-30.pdf');
    p=send('monthly_2026-12-01_e1');
    s.eq('a new monthly payslip: the month, "Basic Salary", and the month in the file name as ever',[p.data.monthLabel,p.data.earnings[0][0],p.filename].join(' | '),'December 2026 | Basic Salary | Payslip-Employee-A-2026-12.pdf');
    p=send('LS1');
    s.eq('an old payslip: its month, as ever',[p.data.monthLabel,p.filename].join(' | '),'November 2026 | Payslip-Employee-A-2026-11.pdf');

    // monthly output is what the old function made, key for key (for the new monthly kind and an old one)
    loadOld(x);
    for(const id of ['monthly_2026-12-01_e1','LS1']){
      x.rec.print.length=0;x.w('__pre_downloadPayslipPDF')(id,'e1');const was=x.rec.print.pop();
      x.w('downloadPayslipPDF')(id,'e1');const now=x.rec.print.pop();
      s.eq(`${id}: the print-engine request equals the pre-step-3 one, byte for byte`,J(now),J(was));
    }
    // the preview of a period nobody processed (no slip id) prints its period too
    const y=mkApp({employees:EMPS(),days:{}});
    sel(y,'weekly','');y.F.renderPayrollPage();await y.F._payrollAfterRender();
    y.rec.print.length=0;y.w('downloadPayslipPDF')('','e3');
    s.eq('a preview of a week: its label and file name',[y.rec.print[0].data.monthLabel,y.rec.print[0].filename].join(' | '),'7–13 Dec 2026 | Payslip-Employee-C-weekly-2026-12-07.pdf');
    // the jsPDF fallback (print engine off)
    const z=mkApp({employees:EMPS(),slips,engine:false});
    z.w('downloadPayslipPDF')('fortnightly_2026-12-16_e2','e2');
    const calls=z.rec.pdf[0];
    const said=calls.filter(c=>c[0]==='text').map(c=>String(c[1]));
    s.ok('the fallback prints the period at the top right and the 15-day basic row',said.indexOf('16–31 Dec 2026')>=0&&said.indexOf('Basic Salary (15-day pay)')>=0);
    s.eq('the fallback saves under the same name as the print-engine path',z.rec.saved[0],'Payslip-Employee-B-fortnightly-2026-12-16.pdf');
    const zo=mkApp({employees:EMPS(),slips,engine:false});loadOld(zo);
    zo.w('__pre_downloadPayslipPDF')('monthly_2026-12-01_e1','e1');zo.w('downloadPayslipPDF')('monthly_2026-12-01_e1','e1');
    s.eq('the fallback for a monthly payslip makes exactly the same drawing calls as before',J(zo.rec.pdf[1]),J(zo.rec.pdf[0]));
    s.eq('...and an old one too',(()=>{zo.rec.pdf.length=0;zo.w('__pre_downloadPayslipPDF')('LS1','e1');zo.w('downloadPayslipPDF')('LS1','e1');return J(zo.rec.pdf[1]);})(),J(zo.rec.pdf[0]));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 4. THE SALARY SHEETS ═════════════════════════
  s.section('the Excel salary sheet: title, the line about "Basic", file name — monthly exactly as before');
  try{
    const mk=()=>mkApp({employees:EMPS(),days:{}});
    const run=async(x,cycle)=>{sel(x,cycle,'');x.F.renderPayrollPage();await x.F._payrollAfterRender();x.rec.xlsx.length=0;x.w('exportPayrollExcel')();return x.rec.xlsx[0];};
    const f=await run(mk(),'fortnightly');
    s.eq('15 days: the file',f.name,'Groovy-Salary-fortnightly-2026-12-01.xlsx');
    s.eq('15 days: the title names the period and the cycle',f.sheets[0].aoa[0][0],'GRVY Operations — Salary Sheet 1–15 Dec 2026 (15 days)');
    s.ok('15 days: the line under it says what Basic, Days and Daily Rate are',/15 days cycle, 1–15 Dec 2026\. "Basic" is this period's pay \(half of the monthly basic\); "Days" and "Daily Rate" are per month/.test(f.sheets[0].aoa[1][0]));
    s.eq('15 days: the header row is the same as ever',J(f.sheets[0].aoa[2]),J(['#','Employee','Designation','Department','Grade','Basic','Days','Present','Late','Late→Abs','Effective Absent','Daily Rate','Absent Deduction','Gross','Advance','Loan','Other','Total Deductions','Net Salary']));
    s.eq('15 days: the person is paid the period pay (13,000), not the monthly figure',f.sheets[0].aoa[3][5],13000);
    const wk=await run(mk(),'weekly');
    s.eq('weekly: file, title and the 12/52 sentence',[wk.name,wk.sheets[0].aoa[0][0],/12\/52 of the monthly basic/.test(wk.sheets[0].aoa[1][0])].join(' | '),'Groovy-Salary-weekly-2026-12-07.xlsx | GRVY Operations — Salary Sheet 7–13 Dec 2026 (Weekly) | true');
    const mo=await run(mk(),'monthly');
    s.eq('monthly: the file is named for the month as ever',mo.name,'Groovy-Salary-2026-12.xlsx');
    s.eq('monthly: the title is as ever',mo.sheets[0].aoa[0][0],'GRVY Operations — Salary Sheet December 2026');
    s.eq('monthly: the second row is empty, as ever',J(mo.sheets[0].aoa[1]),'[]');
    // the whole workbook equals the old function's
    const x=mk();loadOld(x);sel(x,'monthly','');x.F.renderPayrollPage();await x.F._payrollAfterRender();
    x.rec.xlsx.length=0;x.w('__pre_exportPayrollExcel')();x.w('exportPayrollExcel')();
    s.eq('monthly: the whole workbook (sheet name, every cell) equals the pre-step-3 one',J(x.rec.xlsx[1]),J(x.rec.xlsx[0]));
    s.ok('...and it is not an empty comparison',x.rec.xlsx[0].sheets[0].aoa.length>=5&&x.rec.xlsx[0].name==='Groovy-Salary-2026-12.xlsx');
    // nothing to export
    const e0=mkApp({employees:EMPS()});e0.w('exportPayrollExcel')();
    s.eq('nothing to export: "Nothing to export for <month>." for a month',lastToast(e0),'Nothing to export for December 2026.');
    const e1=mkApp({employees:EMPS()});e1.F._payrollComputed={rows:[],totals:{},monthKey:'2026-12',period:e1.F._payPeriodOf('fortnightly','2026-12-02'),cycle:'fortnightly'};e1.w('exportPayrollExcel')();
    s.eq('...and the 15-day period\'s label for a 15-day one',lastToast(e1),'Nothing to export for 1–15 Dec 2026.');
    const e2=mkApp({employees:EMPS()});e2.F._payrollComputed={rows:[],totals:{},monthKey:'2026-12',period:e2.F._payPeriodOf('weekly','2026-12-02'),cycle:'weekly'};e2.w('exportPayrollPDF')();
    s.eq('...the PDF export names the week for a week',lastToast(e2),'Nothing to export for 30 Nov – 6 Dec 2026.');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the PDF salary sheet: subtitle, id, file name — monthly exactly as before');
  try{
    const mk=o=>mkApp(Object.assign({employees:EMPS(),days:{}},o||{}));
    const prep=async(x,cycle)=>{sel(x,cycle,'');x.F.renderPayrollPage();await x.F._payrollAfterRender();x.rec.print.length=0;x.w('exportPayrollPDF')();return x.rec.print[0];};
    const f=await prep(mk(),'fortnightly');
    s.eq('15 days (print engine): subtitle = the period, id and number = the cycle key, file named for the cycle',[f.data.subtitle,f.data.id,f.data.documentNumber,f.filename].join(' | '),
      '1–15 Dec 2026 | fortnightly-2026-12-01 | fortnightly-2026-12-01 | Groovy-Salary-fortnightly-2026-12-01.pdf');
    s.ok('15 days: the body names the cycle, the period and what Basic is',/<p>Pay cycle: 15 days<\/p><p>Period: 1–15 Dec 2026<\/p><p>Basic is this period's pay \(half of the monthly basic\)<\/p>/.test(f.data.bodyHtml));
    const wk=await prep(mk(),'weekly');
    s.eq('weekly: id and file',[wk.data.id,wk.filename].join(' | '),'weekly-2026-12-07 | Groovy-Salary-weekly-2026-12-07.pdf');
    // monthly: the request equals the old one
    const x=mk();loadOld(x);sel(x,'monthly','');x.F.renderPayrollPage();await x.F._payrollAfterRender();
    x.rec.print.length=0;x.w('__pre_exportPayrollPDF')();x.w('exportPayrollPDF')();
    s.eq('monthly (print engine): the request equals the pre-step-3 one, key for key (no file name is passed, as before)',J(x.rec.print[1]),J(x.rec.print[0]));
    s.ok('...and it carries the month key as its id',x.rec.print[0].data.id==='2026-12'&&x.rec.print[0].filename===undefined);
    // the jsPDF fallback
    const z=mk({engine:false});sel(z,'fortnightly','');z.F.renderPayrollPage();await z.F._payrollAfterRender();z.w('exportPayrollPDF')();
    const said=z.rec.pdf[0].filter(c=>c[0]==='text').map(c=>String(c[1]));
    s.ok('15 days (fallback): the period and the cycle are printed under the title',said.indexOf('1–15 Dec 2026 (15 days)')>=0);
    s.eq('15 days (fallback): file name',z.rec.saved[0],'Groovy-Salary-fortnightly-2026-12-01.pdf');
    const zo=mk({engine:false});loadOld(zo);sel(zo,'monthly','');zo.F.renderPayrollPage();await zo.F._payrollAfterRender();
    zo.w('__pre_exportPayrollPDF')();zo.w('exportPayrollPDF')();
    s.eq('monthly (fallback): the same drawing calls and the same file name as before',J(zo.rec.pdf[1]),J(zo.rec.pdf[0]));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 5. THE EMPLOYEE'S OWN VIEW ═════════════════════════
  s.section('the newest payslip is the one whose period ENDS last (several payslips can share a month)');
  try{
    const me=EMP('ew','Employee W',{username:'zed',k40UserId:'201',payCycle:'fortnightly'});
    const mine=(list,extra)=>mkApp({employees:[me].concat(extra||[]),slips:list,session:WORKER});
    const S=(cycle,a,b,x)=>SLIP(cycle,a,b,'ew',x);
    const newest=x=>{const l=x.run('_myLastPayslip()');return l&&l._id;};
    // 1) two halves and a week in one month: the second half ends last
    let x=mine([S('fortnightly','2026-12-01','2026-12-15'),S('fortnightly','2026-12-16','2026-12-31'),S('weekly','2026-12-07','2026-12-13')]);
    s.eq('first half, second half, a week: the second half',newest(x),'fortnightly_2026-12-16_ew');
    x=mine([S('fortnightly','2026-12-16','2026-12-31'),S('weekly','2026-12-07','2026-12-13'),S('fortnightly','2026-12-01','2026-12-15')]);
    s.eq('...whatever order the list comes in',newest(x),'fortnightly_2026-12-16_ew');
    // 2) a monthly payslip written before pay cycles ends with its month
    x=mine([LEGACY('LDEC','2026-12','ew'),S('fortnightly','2026-12-01','2026-12-15')]);
    s.eq('an old December payslip (ends 31 Dec) beats a first half',newest(x),'LDEC');
    x=mine([LEGACY('LNOV','2026-11','ew'),S('fortnightly','2026-12-01','2026-12-15')]);
    s.eq('...a first half of December beats an old November one',newest(x),'fortnightly_2026-12-01_ew');
    // 3) the same end day: the shorter, later-starting period is the newer
    x=mine([LEGACY('LDEC','2026-12','ew'),S('fortnightly','2026-12-16','2026-12-31')]);
    s.eq('same end day (31 Dec): the second half beats a whole month',newest(x),'fortnightly_2026-12-16_ew');
    // 4) a week that ends next year beats the month it started in
    x=mine([S('monthly','2026-12-01','2026-12-31'),S('weekly','2026-12-28','2027-01-03')]);
    s.eq('a week 28 Dec – 3 Jan beats December (it ends later, though its month is December)',newest(x),'weekly_2026-12-28_ew');
    // 5) a tie on both days: paid beats unpaid by time, then the id decides so every screen agrees
    x=mine([S('fortnightly','2026-12-01','2026-12-15',{_id:'b',id:'b',paidAt:5}),S('fortnightly','2026-12-01','2026-12-15',{_id:'a',id:'a',paidAt:9})]);
    s.eq('identical periods: the one paid later',newest(x),'a');
    x=mine([S('fortnightly','2026-12-01','2026-12-15',{_id:'a',id:'a'}),S('fortnightly','2026-12-01','2026-12-15',{_id:'b',id:'b'})]);
    s.eq('...and then the larger id (a fixed answer, whatever the order)',newest(x),'b');
    // 6) somebody else's payslip never counts; nothing is null
    x=mine([SLIP('fortnightly','2026-12-16','2026-12-31','e9')]);
    s.eq('only my own payslips',newest(x),null);
    s.eq('a document with no month and no cycle sorts last, not first',(()=>{const y=mine([{_id:'junk',id:'junk',employeeId:'ew'},S('fortnightly','2026-12-01','2026-12-15')]);return newest(y);})(),'fortnightly_2026-12-01_ew');
    // 7) monthly-only data: the old function and the new one agree
    const L=[LEGACY('L9','2026-09','ew'),LEGACY('L11','2026-11','ew'),LEGACY('L10','2026-10','ew'),S('monthly','2026-12-01','2026-12-31')];
    x=mine(L);loadOld(x);
    s.eq('monthly payslips only: the same payslip as the pre-step-3 function',newest(x),x.run('__pre_myLastPayslip()')._id);
    s.eq('...and it is the newest month',newest(x),'monthly_2026-12-01_ew');
    // the old function really did get the several-in-a-month case wrong
    x=mine([S('fortnightly','2026-12-01','2026-12-15'),S('fortnightly','2026-12-16','2026-12-31')]);loadOld(x);
    s.eq('(for the record) the old function picks the FIRST of two payslips in one month',x.run('__pre_myLastPayslip()')._id,'fortnightly_2026-12-01_ew');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the worker cue and the Last Payslip card print the period');
  try{
    const me=EMP('ew','Employee W',{username:'zed',k40UserId:'201',payCycle:'fortnightly'});
    const run=async slips=>{const x=mkApp({employees:[me],slips,session:WORKER,page:'my-work'});await x.run('_populateWorkerHRMWidget()');return{cue:text(x.app.el('wrk-payslip-cue').innerHTML),card:x.app.el('wrk-extra-cards').innerHTML,cueHtml:x.app.el('wrk-payslip-cue').innerHTML};};
    let r=await run([SLIP('fortnightly','2026-12-01','2026-12-15','ew',{status:'paid',paidOn:'2026-12-09',netPayable:12000}),SLIP('fortnightly','2026-12-16','2026-12-31','ew')]);
    s.ok('the cue names the newest period, with its status',/16–31 Dec 2026 payslip available/.test(r.cue)&&/DRAFT/.test(r.cue));
    s.ok('the Last Payslip card only shows a PAID one, so here there is none (the newest is a draft)',r.card.indexOf('Last Payslip')<0);
    r=await run([SLIP('weekly','2026-11-30','2026-12-06','ew',{status:'paid',paidOn:'2026-12-08',netPayable:5000})]);
    s.ok('a paid weekly payslip across a month end: the cue and the card say 30 Nov – 6 Dec 2026',/30 Nov – 6 Dec 2026 payslip available/.test(r.cue)&&/Last Payslip<\/div><div[^>]*>30 Nov – 6 Dec 2026</.test(r.card));
    s.ok('...and the card opens that payslip',/openPayslip\('weekly_2026-11-30_ew','ew'\)/.test(r.card));
    r=await run([LEGACY('LNOV','2026-11','ew',{status:'paid',paidOn:'2026-12-01'})]);
    s.ok('an old monthly payslip: "November 2026 payslip available" and the card says November 2026, as ever',/November 2026 payslip available/.test(r.cue)&&/Last Payslip<\/div><div[^>]*>November 2026</.test(r.card));
    r=await run([LEGACY('LNOV','2026-11','ew',{status:'paid',paidOn:'<img src=x onerror=1>'})]);
    s.ok('the card escapes the paid-on day',r.card.indexOf('<img src=x')<0&&/&lt;img src=x/.test(r.card));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the worker\'s own cards: a variable loan says so, the advance card is accurate, a non-monthly estimate says it is MONTHLY (review M5)');
  try{
    const view=async(extra)=>{
      const me=EMP('ew','Employee W',Object.assign({username:'zed',k40UserId:'201',payCycle:'fortnightly',advanceBalance:3000,loanBalance:8000},extra||{}));
      const x=mkApp({employees:[me],session:WORKER,page:'my-work'});
      const head=x.run('renderWorkerHRMWidget()');
      await x.run('_populateWorkerHRMWidget()');
      return{head,extra:x.app.el('wrk-extra-cards').innerHTML,x};
    };
    const v=await view({loanMonthlyDeduction:0});
    const inst=(v.extra.match(/id="wrk-loan-inst"[^>]*>([\s\S]*?)<\/div><\/div>/)||[])[1]||'';
    s.ok('a loan with no fixed installment shows "Installment: variable", not "Monthly PKR 0"',/Installment/.test(inst)&&/variable/.test(inst)&&!/Monthly/.test(inst)&&!/PKR 0/.test(v.extra.replace(/Loan Balance[\s\S]*?PKR 8,000/,'')),text(v.extra));
    const f=await view({loanMonthlyDeduction:2000});
    s.ok('a loan WITH an installment reads as before: "Monthly" and the figure, no "variable"',/Monthly<\/div><div[^>]*>PKR 2,000</.test(f.extra)&&!/variable/.test(f.extra),text(f.extra));
    s.ok('the advance card says what really happens: taken from the next payslip as it is processed, not "will be deducted next payroll"',/Taken from your next payslip as it is processed/.test(v.extra)&&!/Will be deducted next payroll/.test(v.extra),text(v.extra));
    s.ok('the Estimated Salary card of a 15-day employee says it is a monthly estimate',/Estimated Salary[^<]*<span id="wrk-est-cycle"[^>]*>\(monthly estimate\)<\/span>/.test(v.head),text(v.head).slice(0,400));
    const w=await view({payCycle:'weekly'});
    s.ok('...and so does a weekly one',/\(monthly estimate\)/.test(w.head));
    const mo=await view({payCycle:'monthly'}),un=await view({payCycle:'bogus'}),none=await view({payCycle:undefined});
    s.ok('a MONTHLY employee\'s card is unchanged: no such label (also for an unknown or missing cycle, which is monthly)',[mo,un,none].every(r=>!/monthly estimate|wrk-est-cycle/.test(r.head)&&/Estimated Salary · تخمینہ تنخواہ<\/div>/.test(r.head)));
    s.ok('the label is written by the code, not taken from stored text (a hostile cycle value is just "monthly")',!/<img/.test((await view({payCycle:'<img src=x onerror=1>'})).head));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 6. THE OWNER'S DASHBOARD ═════════════════════════
  s.section('"Pending payroll" counts monthly runs only, and only while somebody is paid monthly');
  try{
    const kpi=async(o)=>{const x=mkApp(Object.assign({session:OWNER,page:'dashboard'},o));x.run('_populateOwnerPayrollKPI()');return{k:x.app.el('owner-kpi-payroll').textContent,banner:x.app.el('owner-payroll-alert').innerHTML,x};};
    const monthly=[EMP('e1','Employee A')],others=[EMP('e2','Employee B',{payCycle:'fortnightly'}),EMP('e3','Employee C',{payCycle:'weekly'})];
    let r=await kpi({employees:monthly});
    s.eq('a monthly employee and no run: the last three months are pending',String(r.k),'3');
    s.ok('...and the banner asks for November 2026',/November 2026 payroll has not been processed yet\./.test(r.banner)&&/Payroll ready to process/.test(r.banner));
    r=await kpi({employees:others});
    s.eq('nobody paid monthly (all 15-day or weekly): nothing is pending',String(r.k),'0');
    s.eq('...and no banner',r.banner,'');
    r=await kpi({employees:[EMP('e1','Employee A',{status:'inactive'})].concat(others)});
    s.eq('the only monthly employee is inactive: nothing is pending',String(r.k)+'|'+r.banner,'0|');
    r=await kpi({employees:monthly.concat(others)});
    s.eq('a monthly employee among the others: pending as before',String(r.k),'3');
    r=await kpi({employees:[EMP('e1','Employee A',{payCycle:'bogus'}),EMP('e2','Employee B',{payCycle:''})]});
    s.eq('an unknown or empty cycle is monthly, so it counts',String(r.k),'3');
    // a processed monthly run for November satisfies November; a 15-day run does not
    r=await kpi({employees:monthly,runs:[{_id:'LR',id:'LR',month:'2026-11',status:'processed'}]});
    s.eq('an old monthly run for November: two months left (Oct, Sep), no banner',String(r.k)+'|'+r.banner,'2|');
    r=await kpi({employees:monthly,runs:[{_id:'fortnightly_2026-11-16',id:'fortnightly_2026-11-16',month:'2026-11',cycle:'fortnightly',periodStart:'2026-11-16',periodEnd:'2026-11-30',status:'processed'}]});
    s.eq('a 15-day run in November does not stand in for the monthly one',String(r.k),'3');
    r=await kpi({employees:monthly,runs:[{_id:'monthly_2026-11-01',id:'monthly_2026-11-01',month:'2026-11',cycle:'monthly',periodStart:'2026-11-01',periodEnd:'2026-11-30',status:'paid'}]});
    s.eq('a new monthly run counts like an old one',String(r.k),'2');
    // before the employees have loaded we cannot say nobody is monthly: the runs alone decide, as before
    r=await kpi({employees:[],hrmLoaded:false});
    s.eq('employees not loaded yet: the old answer stands (3 pending), not a false "all clear"',String(r.k),'3');
    // the same data as the old function
    const x=mkApp({employees:monthly,runs:[{_id:'LR',id:'LR',month:'2026-10',status:'processed'}],session:OWNER,page:'dashboard'});loadOld(x);
    s.eq('monthly data: the pending months equal the pre-step-3 answer',J(x.run('_pendingPayrollMonths(3)')),J(x.run('__pre_pendingPayrollMonths(3)')));
    x.run('_populateOwnerPayrollKPI()');const kNew=[x.app.el('owner-kpi-payroll').textContent,x.app.el('owner-payroll-alert').innerHTML];
    x.run('__pre_populateOwnerPayrollKPI()');const kOld=[x.app.el('owner-kpi-payroll').textContent,x.app.el('owner-payroll-alert').innerHTML];
    s.eq('...and so do the dashboard number and the banner, character for character',J(kNew),J(kOld));
    s.ok('...which is a real answer, not two empties',String(kNew[0])==='2'&&kNew[1].length>50);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 7. A MANAGER ═════════════════════════
  s.section('Mustafa sees the same period everywhere (he reads the modal and the sheets; he cannot process)');
  try{
    const x=mkApp({employees:EMPS(),slips:[SLIP('fortnightly','2026-12-01','2026-12-15','e2')],session:MANAGER});
    x.w('openPayslip')('fortnightly_2026-12-01_e2','e2');
    s.ok('his payslip modal has the period, the cycle and the basic note too',/id="ps-period">1–15 Dec 2026</.test(modal(x))&&/15 days cycle/.test(modal(x))&&/Basic Salary \(15-day pay\)/.test(modal(x)));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 8. A PAUSED LOAN (an open decision, recorded as it behaves today) ═════════════════════════
  s.section('a PAUSED loan reads as a variable one: Pause zeroes the employee\'s installment, and that is what makes a payslip "variable"');
  try{
    const emp=EMP('e2','Employee B',{payCycle:'fortnightly',loanBalance:5000,loanMonthlyDeduction:600});
    const x=mkApp({employees:[emp],loans:[LOAN('L1','e2',5000,5000,{monthlyDeduction:600,totalMonths:9,startMonth:'2026-10',endMonth:'2027-06'})]});
    const per=x.F._payPeriodOf('fortnightly','2026-12-05');
    const before=x.F._computeOneRow(x.F.allEmployees[0],{present:10,late:0,absent:0},POLICY,per);
    s.eq('a fixed 600 a month: 300 for a 15-day period, not variable',[before.loanDeduction,before.loanVariable].join(),'300,false');
    await x.w('loanPause')('L1');
    s.eq('Pause sets the loan paused and the employee\'s installment to 0 (the balance stays)',[x.db.get('loans/L1').status,x.db.get('employees/e2').loanMonthlyDeduction,x.db.get('employees/e2').loanBalance].join(),'paused,0,5000');
    const after=x.F._computeOneRow(x.F.allEmployees[0],{present:10,late:0,absent:0},POLICY,per);
    s.eq('...so payroll now takes nothing AND flags the payslip "variable" (the paused loan cannot be told from a variable one)',[after.loanDeduction,after.loanVariable].join(),'0,true');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s;
};
