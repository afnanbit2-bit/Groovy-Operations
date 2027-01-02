/* Groovy Operations — payslip-screen.js (Phase B, B3)
   THE payslip screen: one modal that shows a payslip and, for the people who may manage payslips, works it from a preview to a paid
   payslip — Save draft, Approve, Unapprove, Mark paid, Recalculate, Print. Plain classic script, NO import/export. Every top-level
   name is prefixed pslip / _pslip / PSLIP (all classic scripts share one global scope); every CSS class is prefixed `pslip-`.

   ENTRY.  pslipOpen({slipId, employeeId, periodStart})   (js/hrm.js's openPayslip delegates here behind a typeof guard)
     · slipId given          -> that stored payslip (any status), shown from the DOCUMENT (a snapshot; nothing is recalculated)
     · no slipId             -> the person's payslip for `periodStart` (or their next unpaid period): the stored one when it exists,
                                else a PREVIEW that is calculated now (attendance is read only for the days attendance counts)
     · a viewer who may not manage payslips (a worker opening their own slip from the dashboard cue) gets the READ-ONLY screen:
       Print and Close only, no input, and NO network call is made for it.

   WHERE THE MONEY COMES FROM. Every figure on a preview or a recalculation is pcoreComputeSlip's (js/payroll-core.js); the screen
   computes nothing itself. Every WRITE goes through js/payroll-individual.js: pindSaveSlip (save draft / save + approve in one
   call), pindUnapprove, pindMarkPaid. Each resolves {ok,code,message,...}; a refusal is SHOWN in the modal, never swallowed, and the
   modal stays open. The writers recompute from the CURRENT employee record and attendance, so what Save writes is what the screen
   calculates now. A draft or approved payslip whose employee's advance or loan balance has moved since it was made therefore shows
   "Balances changed since this payslip was made. Recalculate." and its inputs, Save and Approve are OFF until the owner
   recalculates: nothing changes behind their back.

   PHASE C (js/payroll-policy.js loaded). The money is still pcoreComputeSlip's, now made with ctx.deductionPolicy and ctx.carryIn
   (_pslipDedCtx): the deductions are shown in the order they are taken (Other first, then the policy's order), with what each loan /
   purchases line was scheduled, carried in, due, taken and left unpaid ("carried to the next payslip"), the loan installment's
   source ("calculated loan" / "legacy loan"), the policy's suggested installment beside a legacy loan with no installment, "flat
   purchasing deduction retired", and a warning while an EARLIER period of the person is still unpaid. Recalculate (and a refused
   approval) first re-read the person's payslips from the server so the carried amounts are the ones the writer will work out.
   A payslip made before Phase C (no deductionDetail.order) is shown exactly as it always was; the screen adds no money logic.
   PHASE D (js/purchases-core.js loaded). The preview and a recalculation are made with ctx.purchases: the person's employee purchases are
   read from the SERVER when the screen opens and on Recalculate (_pslipLoadPurchases; a failed read is said on the screen, and the writer
   refuses anyway), itemised by js/payroll-individual.js pindPurPlan. The Purchases block lists each purchase (date, article, quantity x
   price, discount, pay), what was carried in, the credits for voided purchases, what could not be taken, and the refund paid with the
   payslip; a refund is also a line of the net. A payslip made before purchases were itemised is shown as it always was.

   PHASE E (js/piece-core.js + js/payroll-individual.js loaded). A PIECE payslip (payType 'piece', the cutting masters) shows its earnings as one line
   per article and rate (pieces x rate = amount; expand to see each gate pass: day, PO, the quantity typed on the fabric issue and the PO's recorded
   cut beside it), the passes that are NOT paid (no rate in force, left out, already paid elsewhere), the owner's adjustment line (an owner types it;
   Mustafa sees it read-only), "Paid by piece - not paid for time" in place of the attendance, and what changed since earlier weeks were paid
   (a suggestion only). The gate passes, rates and names are read from the SERVER when the screen opens and on Recalculate (pindPiecePrepare); a failed
   read is said on the screen and the writer refuses anyway. Without js/piece-core.js nothing here changes.

   Everything from data goes in through textContent (never an HTML string). The one exception is the "applied when paid" block,
   which hrm.js's _payAppliedBlockHTML builds with every stored string already run through _hrmEsc.

   CSS classes used (all `pslip-`; tokens only — the integrator writes the block):
     pslip-modal pslip-head pslip-kicker pslip-name pslip-sub pslip-headr pslip-period pslip-meta pslip-chip pslip-chip-preview|draft|
     approved|paid|outside pslip-sec pslip-sec-title pslip-row pslip-row-deduct pslip-label pslip-amt pslip-note pslip-time-chip
     pslip-tiles pslip-tile pslip-tile-n pslip-tile-l pslip-field pslip-flabel pslip-input pslip-hint pslip-details pslip-summary
     pslip-sum-label pslip-sum-amt pslip-tag pslip-warn pslip-bad pslip-notes pslip-problems pslip-problem pslip-net pslip-net-label
     pslip-net-amt pslip-paidinfo pslip-applied pslip-actions pslip-btn pslip-btn-primary pslip-paidform pslip-paid-err pslip-msg
     pslip-msg-bad pslip-loading
*/

// ── state ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
let _pslipState=null;              // the screen that is open (or null)
let _pslipSeq=0;                   // each screen gets a number: a late answer for an older screen is dropped
const _pslipAttCache=new Map();    // 'from|to' -> the attendance range answer, for CLOSED days only and never one with a failed day

const PSLIP_NOT_PAYABLE={'inactive':'is not an active employee','off-payroll':'is not on payroll','piece-not-weekly':'is paid by piece, which is weekly only (set the pay cycle to weekly)','no-alias':'is paid by piece but has no cutting master name on their profile','alias-conflict':'is paid by piece but another person has the same cutting master name','no-basic':'has no basic salary set'};
const PSLIP_STATUS_TEXT={preview:'Preview',draft:'Draft',approved:'Approved',paid:'Paid',outside:'Paid outside the app'};

// ── small helpers ───────────────────────────────────────────────────────────────────────────────────────────────────────
function _pslipEl(tag,cls,text){
  const n=document.createElement(tag);
  if(cls)n.className=cls;
  if(text!==undefined&&text!==null)n.textContent=String(text);
  return n;
}
function _pslipNum(v){const n=Number(v);return isFinite(n)?n:0;}
function _pslipMoney(v){return(v===null||v===undefined||v===''||!isFinite(Number(v)))?'—':_hrmFmtPKR(v);}
function _pslipCan(){return typeof _canManagePayslips==='function'&&!!_canManagePayslips();}
function _pslipToday(){return _payTodayPkt();}
function _pslipPolicy(){
  const src=(typeof hrmPolicies!=='undefined'&&hrmPolicies)?hrmPolicies:(typeof HRM_DEFAULT_POLICIES!=='undefined'?HRM_DEFAULT_POLICIES:{});
  return pcorePolicy(src);
}
function _pslipDayText(k){
  if(typeof k!=='string'||isNaN(_payDayNum(k)))return'—';
  return Number(k.slice(8,10))+' '+_PAY_MON[Number(k.slice(5,7))-1]+' '+k.slice(0,4);
}
function _pslipRangeText(a,b){return a&&b?(a===b?_pslipDayText(a):_pslipDayText(a)+' – '+_pslipDayText(b)):'—';}
// working days (Mon-Sat) in an inclusive range of days
function _pslipWorkdays(from,to){
  if(!from||!to||isNaN(_payDayNum(from))||isNaN(_payDayNum(to)))return 0;
  let n=0;
  for(let d=from,i=0;d<=to&&i<400;d=_payAddDays(d,1),i++)if(_payDow(d)!==0)n++;
  return n;
}
function _pslipRow(label,value,cls){
  const r=_pslipEl('div','pslip-row'+(cls?' '+cls:''));
  r.appendChild(_pslipEl('span','pslip-label',label));
  r.appendChild(_pslipEl('span','pslip-amt',value));
  return r;
}
function _pslipNote(text,cls){return _pslipEl('div','pslip-note'+(cls?' '+cls:''),text);}
function _pslipSection(title,id){
  const s=_pslipEl('div','pslip-sec');
  if(id)s.id=id;
  s.appendChild(_pslipEl('div','pslip-sec-title',title));
  return s;
}
function _pslipInput(id,type,value,attrs){
  const n=document.createElement('input');
  n.id=id;n.className='pslip-input';n.setAttribute('type',type);
  Object.keys(attrs||{}).forEach(k=>n.setAttribute(k,attrs[k]));
  n.value=value===undefined||value===null?'':String(value);
  return n;
}
function _pslipField(label,input,hint){
  const w=_pslipEl('div','pslip-field');
  const l=_pslipEl('label','pslip-flabel',label);
  if(input.id)l.setAttribute('for',input.id);
  w.appendChild(l);w.appendChild(input);
  if(hint)w.appendChild(_pslipEl('div','pslip-hint',hint));
  return w;
}
function _pslipBtn(label,act,primary,fn){
  const b=_pslipEl('button','pslip-btn'+(primary?' pslip-btn-primary':''),label);
  b.setAttribute('type','button');b.setAttribute('data-act',act);
  b.addEventListener('click',fn);
  return b;
}
function _pslipKindOf(slip){
  if(!slip)return'preview';
  return slip.status==='paid'?'paid':(slip.status==='approved'?'approved':'draft');
}

// ── the data: who, which period, what is stored ─────────────────────────────────────────────────────────────────────────
// A stored payslip of this person for exactly this period (paid first, then approved, then a draft).
function _pslipStoredFor(empId,period){
  const rank=s=>s.status==='paid'?3:(s.status==='approved'?2:1);
  let best=null;
  (Array.isArray(allPayslips)?allPayslips:[]).forEach(s=>{
    if(!s||s.employeeId!==empId)return;
    const p=_payDocPeriod(s);
    if(p&&_paySamePeriod(p,period)&&(!best||rank(s)>rank(best)))best=s;
  });
  return best;
}
function _pslipResolve(opts,can){
  const slips=Array.isArray(allPayslips)?allPayslips:[];
  const emps=Array.isArray(allEmployees)?allEmployees:[];
  let slip=null;
  if(opts.slipId){
    slip=slips.find(s=>s&&s._id===opts.slipId)||null;
    if(!slip&&!(can&&opts.employeeId&&opts.periodStart))return{error:'Payslip not found.'};
  }
  const empId=opts.employeeId||(slip&&slip.employeeId)||'';
  const emp=emps.find(e=>e&&e._id===empId)||null;
  let period=slip?_payDocPeriod(slip):null;
  if(!slip){
    if(!can)return{error:'Payslip not found.'};
    if(!emp)return{error:'Employee not found.'};
    const pay=pcorePayable(emp);
    if(!pay.ok)return{error:(emp.name||'This person')+' '+(PSLIP_NOT_PAYABLE[pay.reason]||pay.reason)+', so there is no payslip to make.'};
    if(opts.periodStart)period=_payPeriodOf(_payCycleOf(emp),opts.periodStart);
    else{
      const plan=pcorePersonPlan(Object.assign({},emp,{provisional:_isProvisionalJoinDate(emp)}),slips.filter(s=>s&&s.employeeId===empId),_pslipToday(),_pslipPolicy());
      period=plan.nextUnpaid?plan.nextUnpaid.period:null;
    }
    if(!period)return{error:'There is no pay period to make a payslip for yet.'};
    slip=_pslipStoredFor(empId,period);
  }
  if(!period)period=_paySlipPeriod(slip);
  return{slip,empId,emp,period};
}

// What the attendance of a STORED payslip looked like, in the shape pcoreComputeSlip wants (so a typed edit can be recalculated
// without a network read): {present,late,absent}.
function _pslipAttFromSlip(s){
  if(!s)return null;
  const absent=s.actualAbsentDays!=null?_pslipNum(s.actualAbsentDays):Math.max(0,_pslipNum(s.effectiveAbsentDays)-_pslipNum(s.lateAbsentEquivalent)-_pslipNum(s.earlyAbsentEquivalent)-_pslipNum(s.missingOutAbsentEquivalent));
  const a={present:_pslipNum(s.presentDays),late:_pslipNum(s.lateDays),absent};
  // Shift timings Phase 2: the early-leave / missing-punch-out part of a stored payslip rides along, so recalculating it from what it
  // stored keeps the days it already cost (the counts that made the stored whole days: N x days reproduces them).
  if(s.earlyAbsentEquivalent!==undefined&&typeof hshiftPolicy==='function'){
    const pol=hshiftPolicy(typeof hshiftPoliciesFor==='function'?hshiftPoliciesFor(typeof hrmPolicies!=='undefined'?hrmPolicies:{}):{});
    a.early=_pslipNum(s.earlyLeaves);a.missingOut=_pslipNum(s.missingOuts);
    a.earlyDed=_pslipNum(s.earlyAbsentEquivalent)*pol.earlyLeaveCountBeforeAbsent;
    a.missingOutDed=_pslipNum(s.missingOutAbsentEquivalent)*pol.missingOutCountBeforeAbsent;
    if(s.excusesUnread)a.excusesUnread=true;
  }
  return a;
}
function _pslipFailedOf(s){
  const a=s&&s.attendance;
  return a&&Array.isArray(a.failedDays)?a.failedDays.slice():[];
}
// The inputs the screen shows, from a stored payslip.
function _pslipInputOf(s){
  const out={manualDays:'',manualNote:'',other:'',otherNote:'',loanDeduction:'',pieceAdj:'',pieceAdjReason:'',capOn:false,capWhy:'',pieceSimpleLines:[],zeroPayReason:''};
  if(!s)return out;
  if(Array.isArray(s.pieceSimpleLines))   // simple piece pay: the stored lines as the boxes show them (price in rupees, from integer paisa)
    out.pieceSimpleLines=s.pieceSimpleLines.filter(l=>l&&typeof l==='object').map(l=>({variant:String(l.variant==null?'':l.variant),qty:String(_pslipNum(l.qty)),price:pcoreSimplePriceText(l)}));
  if(s.payType==='piecesimple'&&typeof s.zeroPayReason==='string')out.zeroPayReason=s.zeroPayReason;
  const pa=s.pieceAdjustment&&typeof s.pieceAdjustment==='object'?s.pieceAdjustment:null;      // Phase E: the owner's adjustment, as stored
  if(pa&&Number.isSafeInteger(pa.amount)){out.pieceAdj=String(pa.amount);out.pieceAdjReason=String(pa.reason||'');}
  const at=s.attendance&&typeof s.attendance==='object'?s.attendance:null;
  const dd=s.deductionDetail&&typeof s.deductionDetail==='object'?s.deductionDetail:null;
  if(at&&_pslipNum(at.manualDays)>0){out.manualDays=String(at.manualDays);out.manualNote=at.manualNote||'';}
  const oa=dd&&dd.other?_pslipNum(dd.other.amount):_pslipNum(s.otherDeductions);
  if(oa>0){out.other=String(oa);out.otherNote=(dd&&dd.other&&dd.other.note)||s.otherNote||'';}
  const lv=!!(s.loanVariable||(dd&&dd.loan&&dd.loan.variable));
  const entered=!!(dd&&dd.loan&&dd.loan.entered===true);          // a deliberate 0 was typed: show the 0, so saving again keeps it entered
  if(lv&&(_pslipNum(s.loanDeduction)>0||entered))out.loanDeduction=String(s.loanDeduction);
  const co=dd&&dd.capOverride&&typeof dd.capOverride==='object'?String(dd.capOverride.reason||'').trim():'';    // the owner's override of the deduction cap, as stored
  if(co){out.capOn=true;out.capWhy=co;}
  return out;
}

// Attendance over the days attendance COUNTS for (an empty window, or a person the clock does not track, reads nothing).
async function _pslipLoadAtt(st,force){
  if(st.emp&&(st.emp.payType==='piece'||st.emp.payType==='piecesimple')){st.failedDays=[];st.attError='';st.att=null;return;}     // Phase E: a piece payslip is not paid for time
  const today=_pslipToday();
  const win=pcoreAttendanceWindow(st.period,today,_pslipPolicy());
  st.failedDays=[];st.attError='';st.att=null;st.noPunch=[];
  if(win.treatment==='ignored'||!win.countedFrom||win.countedTo<win.countedFrom)return;
  const emp=st.emp;
  if(String(emp.k40UserId==null?'':emp.k40UserId).trim()===''){st.att={present:0,late:0,absent:0};return;}   // not tracked: no absences, no read
  let r;
  try{r=await _pslipAttRange(win,today,force);}
  catch(e){st.attError=(e&&e.message)||'read failed';return;}
  st.noPunch=(r.noPunchDays||[]).slice();
  st.att=Object.assign({present:0,late:0,absent:0},(r.byEmp&&r.byEmp[emp._id])||{});
  st.failedDays=(r.failedDays||[]).slice();
}

// Everyone's attendance over the counted days, read once per page while every day could be read.
async function _pslipAttRange(win,today,force){
  const key=win.countedFrom+'|'+win.countedTo;
  let r=force?null:_pslipAttCache.get(key);
  if(!r){
    r=await _computeAttendanceRange(win.countedFrom,win.countedTo,{today,tag:'[Payslip screen]',label:key});
    if(!(r.failedDays&&r.failedDays.length)&&win.countedTo<today)_pslipAttCache.set(key,r);
  }
  return r;
}
// A stored draft is shown as stored, so its attendance is not read again; only the counted days nobody punched are looked up, for the warning before Approve. Never throws.
async function _pslipLoadNoPunch(st){
  st.noPunch=[];
  const at=st.slip&&st.slip.attendance;
  if(!at||!at.countedFrom||at.tracked===false||at.treatment==='piece')return;
  try{st.noPunch=((await _pslipAttRange({countedFrom:at.countedFrom,countedTo:at.countedTo},_pslipToday(),false)).noPunchDays||[]).slice();}catch(e){}
}

// ── the calculation (pcoreComputeSlip, nothing of its own) ──────────────────────────────────────────────────────────────
// Phase C: the deduction policy and the shortfall carried in from this person's last PAID payslip (as this page knows the payslips;
// the writer works it out again from the server's list). Nothing is added until js/payroll-policy.js is loaded.
function _pslipDedCtx(st){
  if(typeof ppolPolicy!=='function'||typeof ppolCarryIn!=='function')return{};
  const src=(typeof hrmPolicies!=='undefined'&&hrmPolicies)?hrmPolicies:(typeof HRM_DEFAULT_POLICIES!=='undefined'?HRM_DEFAULT_POLICIES:{});
  const paid=(Array.isArray(allPayslips)?allPayslips:[]).filter(x=>x&&x.employeeId===st.empId&&x.status==='paid');
  return{deductionPolicy:ppolPolicy(src),capDeductions:true,carryIn:ppolCarryIn(paid,Object.assign({},st.period,{employeeId:st.empId}))};
}
// Phase D: the itemised purchases and credits for the preview (from the server read in st.purRecs; nothing until it was read). A list that
// cannot be itemised (a purchase with bad figures) leaves the preview without purchases and says why on the screen.
function _pslipPurCtx(st,ded){
  st.purNote='';
  if(!ded||!ded.deductionPolicy||typeof pindPurPlan!=='function'||typeof pindPurActive!=='function'||!pindPurActive(ded)||!Array.isArray(st.purRecs)||!st.period)return{};
  try{return{purchases:pindPurPlan(st.purRecs,st.empId,st.period.periodEnd).ctx};}
  catch(e){st.purNote=(e&&e.message)||'The purchases could not be itemised.';return{};}
}
// Read this person's purchases from the server into the screen (never throws): st.purRecs = the records, or null with st.purError saying why.
async function _pslipLoadPurchases(st){
  st.purRecs=null;st.purError='';
  if(!st.can||typeof _pindFetchPurchases!=='function'||typeof pindPurActive!=='function'||!pindPurActive(_pslipDedCtx(st)))return;
  try{st.purRecs=await _pindFetchPurchases(st.empId);}
  catch(e){st.purRecs=null;st.purError=(e&&e.message)||'The purchases could not be read.';}
}
/* Phase E: the piece side of a payslip for a PIECE person (read from the server into st.piece by _pslipLoadPiece). The owner's adjustment is what the
   boxes hold when an owner is editing, else what is stored. With no plan (not read yet, or the read failed) the payslip is made with an EMPTY piece
   context that cannot be saved: the core says 'unread' (names unchecked), so the screen never shows a fixed-style payslip for a piece person. */
function _pslipOwner(){return typeof _canProcessPayroll==='function'&&!!_canProcessPayroll();}
function _pslipPieceOwner(){return typeof _canProcessPayroll==='function'&&!!_canProcessPayroll();}
function _pslipPieceAdjInput(st){
  if(!_pslipPieceOwner()||!(st.kind==='preview'||st.kind==='draft'))return undefined;      // not an owner, or not editable: the stored one stands
  const a=String(st.input.pieceAdj==null?'':st.input.pieceAdj).trim(),r=String(st.input.pieceAdjReason==null?'':st.input.pieceAdjReason).trim();
  if(a===''&&r==='')return null;
  return{amount:a===''?0:_pslipVal(a),reason:r};
}
function _pslipPieceCtx(st){
  if(!st.emp||st.emp.payType!=='piece')return{};
  let adj=null;
  try{adj=pindPieceAdjustment({pieceAdjustment:_pslipPieceAdjInput(st)},st.slip&&st.slip.pieceAdjustment,Date.now()).adjustment;}
  catch(e){adj=st.slip&&st.slip.pieceAdjustment?st.slip.pieceAdjustment:null;}
  const key=typeof ppieceKey==='function'?ppieceKey(st.emp.cutMasterAlias):'';
  if(st.piece)return{piece:Object.assign({},st.piece.ctx,{adjustment:adj})};
  return{piece:{lines:[],passIds:[],unrated:[],attention:[],aliasKey:key,aliasMap:null,adjustment:adj}};
}
// Read the piece plan from the SERVER into the screen (never throws): st.piece, or null with st.pieceError saying why.
async function _pslipLoadPiece(st){
  st.piece=null;st.pieceError='';
  if(!st.can||!st.emp||st.emp.payType!=='piece')return;
  if(typeof pindPiecePrepare!=='function'){st.pieceError='Piece pay is not available on this page.';return;}
  try{st.piece=await pindPiecePrepare(st.empId,st.period,(Array.isArray(allPayslips)?allPayslips:[]).filter(x=>x&&x.employeeId===st.empId));}
  catch(e){st.piece=null;st.pieceError=(e&&e.message)||'The piece pay could not be read.';}
}
/* Shift timings Phase 3: the overtime of the period, read from the days' punches and the SERVER's approvals into st.ot (pindOtPrepare; null when overtime is
   not in force for this person and period, so nothing changes), or st.otError saying why it could not be read. Never throws. */
function _pslipOtCtx(st){return st.ot&&st.ot.summary?{overtime:st.ot.summary}:{};}
async function _pslipLoadOt(st){
  st.ot=null;st.otError='';
  if(!st.can||!st.emp||st.emp.payType==='piece'||st.emp.payType==='piecesimple'||typeof pindOtPrepare!=='function'||!st.period)return;
  try{st.ot=await pindOtPrepare(st.emp,st.period,_pslipToday());}
  catch(e){st.ot=null;st.otError=(e&&e.message)||'The overtime could not be read.';}
}
function _pslipCompute(st){
  const ded=_pslipDedCtx(st);
  const ctx=Object.assign({today:_pslipToday(),loans:(Array.isArray(allLoans)?allLoans:[]).filter(l=>l&&l.employeeId===st.empId),
    advances:(typeof allAdvances!=='undefined'&&Array.isArray(allAdvances)?allAdvances:[]).filter(a=>a&&a.employeeId===st.empId),
    user:{u:session.u,name:session.name},now:Date.now(),rev:((st.slip&&Number(st.slip.rev))||0)+1,existing:st.slip||null,failedDays:st.failedDays},ded,_pslipPurCtx(st,ded),_pslipPieceCtx(st),_pslipOtCtx(st));
  const emp=Object.assign({},st.emp,{provisional:_isProvisionalJoinDate(st.emp)});
  return pcoreComputeSlip(emp,st.att,_pslipPolicy(),st.period,Object.assign({},st.input,_pslipCapArg(st)),ctx);
}
/* The payslip `emp` would get for `period` as things stand now: the same reads and the same calculation as this screen's preview, and nothing is saved.
   The Period sheet and the salary estimates use it, so they cannot say something else than the payslip. {doc, unread} (unread = why a figure is not certain, '' = it is). */
async function pslipPreviewFor(emp,period){
  const st={can:_pslipCan(),emp,empId:emp._id,period,slip:null,slipId:'',kind:'preview',input:_pslipInputOf(null),att:null,failedDays:[],attError:''};
  try{await _pslipLoadAtt(st,false);}catch(e){st.attError=(e&&e.message)||'read failed';}
  await _pslipLoadPurchases(st);
  await _pslipLoadOt(st);
  await _pslipLoadPiece(st);
  const doc=_pslipCompute(st);
  const tracked=String(emp.k40UserId==null?'':emp.k40UserId).trim()!=='';
  const unread=(emp.payType==='piecesimple'?'Piece pay is typed on the payslip.':'')||st.attError||(tracked&&st.failedDays.length?'Some attendance days could not be read.':'')||st.purError||st.purNote||st.otError||(st.ot&&st.ot.unread?'The overtime could not be read.':'')||st.pieceError||'';
  return{doc,unread};
}
// The deduction cap override the engine and the writer are told: a ticked box with a reason, nothing otherwise (a ticked box with no reason changes nothing and blocks saving, see _pslipCapBlocked).
function _pslipCapArg(st){
  const i=st.input||{},why=String(i.capWhy||'').trim();
  return i.capOn===true&&why?{capOverride:{on:true,reason:why}}:{};
}
function _pslipCapBlocked(st){return !!(st.input&&st.input.capOn===true&&!String(st.input.capWhy||'').trim());}
function _pslipRecompute(st){
  st.doc=_pslipCompute(st);
  st.problems=(st.doc&&st.doc.problems)||[];
}
// A typed value for a writer: '' = 0, a number as a number, anything else kept as the text (the core flags it).
function _pslipVal(raw){
  const t=String(raw==null?'':raw).trim();
  if(t==='')return 0;
  const n=Number(t);
  return isFinite(n)?n:t;
}
function _pslipWriterInput(st){
  const i=st.input;
  // loanDeduction: a blank box stays '' (NOT entered: a variable loan keeps its flag), a typed 0 is a deliberate "none this period"
  const loan=String(i.loanDeduction==null?'':i.loanDeduction).trim();
  const out={manualDays:_pslipVal(i.manualDays),manualNote:String(i.manualNote||'').trim(),other:_pslipVal(i.other),otherNote:String(i.otherNote||'').trim(),loanDeduction:loan===''?'':_pslipVal(loan)};
  // Phase E: the adjustment goes to the writer only when an owner is editing a piece payslip (anyone else leaves the stored one alone)
  if(st.emp&&st.emp.payType==='piece'){const pa=_pslipPieceAdjInput(st);if(pa!==undefined)out.pieceAdjustment=pa;}
  if(st.emp&&st.emp.payType==='piecesimple')out.pieceSimpleLines=(Array.isArray(i.pieceSimpleLines)?i.pieceSimpleLines:[]).map(l=>({variant:l.variant,qty:l.qty,price:l.price}));
  if(st.emp&&st.emp.payType==='piecesimple')out.zeroPayReason=String(i.zeroPayReason||'').trim();
  Object.assign(out,_pslipCapArg(st));
  return out;
}

// ── what the screen says about the document ─────────────────────────────────────────────────────────────────────────────
function _pslipView(st){
  const d=st.doc||{};
  const at=(d.attendance&&typeof d.attendance==='object')?d.attendance:null;
  const dd=(d.deductionDetail&&typeof d.deductionDetail==='object')?d.deductionDetail:null;
  return{
    d,at,dd,cycle:_payCycleOf((st.period&&st.period.cycle)||d.cycle),legacy:!at,outside:st.outside,
    adv:dd&&dd.advance?dd.advance:{balanceBefore:null,deducted:_pslipNum(d.advanceDeduction),balanceAfter:null,carried:0},
    loan:dd&&dd.loan?dd.loan:{installment:null,balanceBefore:null,balanceAfter:null,monthsLeft:null,legacy:null,variable:!!d.loanVariable},
    pur:dd&&dd.purchases?dd.purchases:{flat:_pslipNum(d.purchasingDeduction),items:[]},
    phc:!!(dd&&Array.isArray(dd.order)),      // made with the Phase C deduction policy (the order it used is on the document)
    oth:dd&&dd.other?dd.other:{amount:_pslipNum(d.otherDeductions),note:d.otherNote||''},
    uncW:at&&at.uncountedFrom?_pslipWorkdays(at.uncountedFrom,at.uncountedTo):0
  };
}
// The employee's balances have moved since this payslip was made (judged only where the document recorded them).
// A stored draft made for another pay type than the person has now (the type was switched after it was saved): the writer recalculates it on save and on approve, and
// refuses to approve the stored figures as they are; the screen shows the recalculated ones and says so, so a stored figure of the old type is never read as the new one.
function _pslipTypeChanged(st){
  if(!st.slip||st.kind!=='draft'||!st.emp)return false;
  const k=t=>t==='piece'||t==='piecesimple'?t:'fixed';
  return k(st.slip.payType)!==k(st.emp.payType);
}
function _pslipStale(st){
  if(!st.emp||!st.doc||(st.kind!=='draft'&&st.kind!=='approved'))return false;
  const dd=st.doc.deductionDetail;
  if(!dd||!dd.advance||!dd.loan)return false;
  const a=Math.max(0,Math.round(_pslipNum(st.emp.advanceBalance))),l=Math.max(0,Math.round(_pslipNum(st.emp.loanBalance)));
  return a!==_pslipNum(dd.advance.balanceBefore)||l!==_pslipNum(dd.loan.balanceBefore);
}
function _pslipAttFailed(st){
  const f=st.doc&&st.doc.attendance&&Array.isArray(st.doc.attendance.failedDays)?st.doc.attendance.failedDays:[];
  return{days:f,unread:!!st.attError||(f.length>0&&!!(st.doc.attendance&&st.doc.attendance.tracked))};
}
// Can this viewer type into the screen right now?
function _pslipEditableBase(st){
  return st.can&&!!st.emp&&!st.outside&&(st.kind==='preview'||st.kind==='draft')&&!_pslipStale(st);
}
function _pslipEditable(st){return _pslipEditableBase(st)&&!st.busy;}
// What the period's due state says about the person (a note for the owner, not a block: the writer is the judge).
function _pslipDueNote(st){
  if(!st.can||!st.emp||st.kind==='paid')return'';
  const slips=(Array.isArray(allPayslips)?allPayslips:[]).filter(s=>s&&s.employeeId===st.empId);
  const r=pcoreDueState(st.period,_pslipToday(),_pslipPolicy(),slips,st.empId);
  if(r.state==='upcoming')return'This period is not due yet. It is due when it ends or on '+_pslipDayText(r.payDay)+'.';
  if(r.state==='blocked')return'A paid payslip for '+(r.blockedBy||[]).join(', ')+' overlaps this period.';
  if(r.state==='covered')return'These days are already covered by paid payslips.';
  if(r.state==='paid')return'This period is already paid.';
  return'';
}

// ── building the screen ─────────────────────────────────────────────────────────────────────────────────────────────────
function _pslipHeader(st,v){
  const d=v.d,per=st.period||{};
  const h=_pslipEl('div','pslip-head');
  const left=_pslipEl('div','pslip-headl');
  left.appendChild(_pslipEl('div','pslip-kicker','PAYSLIP · سلپ'));
  left.appendChild(_pslipEl('div','pslip-name',d.employeeName||'—'));
  left.appendChild(_pslipEl('div','pslip-sub',d.designation||'—'));
  h.appendChild(left);
  const right=_pslipEl('div','pslip-headr');
  const pl=_pslipEl('div','pslip-period',per.label||d.periodLabel||'—');pl.id='ps-period';right.appendChild(pl);
  const cyc=HRM_PAY_CYCLES[v.cycle];
  const meta=_pslipEl('div','pslip-meta','Pay cycle: '+cyc.label);meta.id='ps-cycle';right.appendChild(meta);
  const payDay=d.payDay||pcorePayDay(per,_pslipPolicy());
  const late=payDay&&st.kind!=='paid'&&_pslipToday()>payDay;
  const pd=_pslipEl('div','pslip-meta','Pay day: '+_pslipDayText(payDay)+(late?' (overdue)':''));pd.id='ps-payday';right.appendChild(pd);
  const g=_pslipEl('span','paygrade-badge '+String(d.paygrade||'').toLowerCase(),'Grade '+(d.paygrade||'—'));g.id='ps-grade';right.appendChild(g);
  const key=st.outside?'outside':st.kind;
  const chip=_pslipEl('span','pslip-chip pslip-chip-'+key,PSLIP_STATUS_TEXT[key]);chip.id='ps-status';chip.setAttribute('data-status',key);
  right.appendChild(chip);
  h.appendChild(right);
  return h;
}

// Phase E: rates are integer paisa: 250 -> "2.50" (integer arithmetic, no float money).
function _pslipPaisa(p){const n=Math.round(Number(p)||0);return Math.floor(n/100)+'.'+String(n%100).padStart(2,'0');}
const PSLIP_PIECE_WHY={'no-date':'no date on the gate pass','bad-qty':'the quantity on the gate pass is missing or not a whole number','po-cancelled':'the purchase order is cancelled','paid':'already paid on another payslip'};
// Phase E: the earnings of a PIECE payslip, one line per article and rate. Every string from data goes in through textContent.
function _pslipPaintPieceEarn(st,v){
  const s=st.refs.earn,d=v.d;
  const basis=_pslipNote('Pieces are the quantity typed on the FABRIC ISSUE (a plan at the time of issue), not the cut recorded on the purchase order. The recorded cut is shown beside it.','pslip-piece-basis');
  basis.id='ps-piece-basis';s.appendChild(basis);
  const lines=Array.isArray(d.pieceLines)?d.pieceLines:[];
  if(!lines.length){const n=_pslipNote('No gate passes are paid on this payslip.');n.id='ps-piece-none';s.appendChild(n);}
  lines.forEach((l,i)=>{
    if(!l||typeof l!=='object')return;
    const unit=l.unit==='dozen'?'dozen':'piece';
    const rate='PKR '+_pslipPaisa(l.ratePaisa)+' a '+unit;
    const label=(l.articleCode||'All articles')+' · '+_pslipNum(l.qty)+' '+(unit==='dozen'?'pieces':(_pslipNum(l.qty)===1?'piece':'pieces'))+' × '+rate+(l.rateScope==='article'?'':' (rate for all articles)')+' · rate from '+_pslipDayText(l.effectiveFrom);
    const row=_pslipRow(label,_hrmFmtPKR(l.amount));row.id='ps-piece-line-'+i;row.className+=' pslip-piece-line';s.appendChild(row);
    const ps=Array.isArray(l.passes)?l.passes:[];
    if(ps.length){
      const det=_pslipEl('details','pslip-details pslip-piece-passes');det.id='ps-piece-passes-'+i;
      det.appendChild(_pslipEl('summary','pslip-summary',ps.length+' gate pass'+(ps.length===1?'':'es')));
      ps.forEach(p=>{
        if(!p)return;
        const ac=(p.actualCut===null||p.actualCut===undefined)?'no actual cut to compare':'recorded cut '+_pslipNum(p.actualCut)+(_pslipNum(p.actualCut)===_pslipNum(p.qty)?'':' ('+(_pslipNum(p.actualCut)-_pslipNum(p.qty)>0?'+':'')+(_pslipNum(p.actualCut)-_pslipNum(p.qty))+')');
        det.appendChild(_pslipRow(_pslipDayText(p.day)+' · '+String(p.poId||'—')+' · '+String(p.gpId||''),_pslipNum(p.qty)+' pieces · '+ac));
      });
      s.appendChild(det);
    }
  });
  const t=_pslipRow('Piece earnings',_hrmFmtPKR(d.pieceGross));t.id='ps-piece-gross';t.className+=' pslip-piece-total';s.appendChild(t);
  const a=d.pieceAdjustment&&typeof d.pieceAdjustment==='object'?d.pieceAdjustment:null;
  if(a&&_pslipNum(a.amount)!==0){
    const am=_pslipNum(a.amount);
    const row=_pslipRow('Adjustment'+(a.byName?' (by '+a.byName+')':''),(am>0?'+ ':'− ')+_hrmFmtPKR(Math.abs(am)),am<0?'pslip-row-deduct':'');row.id='ps-piece-adj';s.appendChild(row);
    if(a.reason)s.appendChild(_pslipNote('Reason: '+a.reason));
  }
  // what is NOT paid, in words
  const unr=Array.isArray(d.pieceUnrated)?d.pieceUnrated:[];
  unr.slice(0,8).forEach((u,i)=>{
    const n=_pslipNote('Not paid: no rate in force for '+(u&&u.articleCode?'article '+u.articleCode:'this article')+' on '+_pslipDayText(u&&u.day)+' ('+String(u&&u.gpId||'')+', '+_pslipNum(u&&u.qty)+' pieces).','pslip-warn');n.id='ps-piece-unrated-'+i;s.appendChild(n);
  });
  if(unr.length>8){const n=_pslipNote('… and '+(unr.length-8)+' more gate passes with no rate in force.','pslip-warn');n.id='ps-piece-unrated-more';s.appendChild(n);}
  const att=Array.isArray(d.pieceAttention)?d.pieceAttention:[];
  if(att.length){
    const n=_pslipNote('Not counted: '+att.slice(0,6).map(x=>String(x&&x.gpId||'')+' ('+(PSLIP_PIECE_WHY[x&&x.why]||String(x&&x.why||''))+(x&&x.slipId?': '+x.slipId:'')+')').join('; ')+(att.length>6?'; … '+(att.length-6)+' more':'')+'.');
    n.id='ps-piece-attention';s.appendChild(n);
  }
  const fl=Array.isArray(d.pieceFlags)?d.pieceFlags:[];
  if(fl.indexOf('piece-empty')>=0){const n=_pslipNote('No gate passes were found for this week. A payslip can still be made (an advance or a loan may be due); it pays nothing for pieces.','pslip-warn');n.id='ps-piece-empty';s.appendChild(n);}
  // what changed since earlier weeks were paid: a SUGGESTION for the owner, never applied
  const sp=st.piece&&st.piece.since;
  if(sp&&(sp.changed.length||sp.added.length)){
    const parts=sp.changed.slice(0,4).map(x=>String(x.gpId)+': '+(x.why==='removed'?'removed':x.why==='master'?'now another master':'pieces '+x.paid+' paid, '+x.now+' now')).concat(sp.added.slice(0,4).map(x=>String(x.gpId)+': added after the week was paid ('+x.qty+' pieces)'));
    const n=_pslipNote('Changed since it was paid ('+(sp.pieces>0?'+':'')+sp.pieces+' pieces net): '+parts.join('; ')+'. An owner can enter this as an adjustment; nothing is added automatically.','pslip-warn');n.id='ps-piece-since';s.appendChild(n);
  }
  if(st.pieceError&&(st.kind==='preview'||st.kind==='draft')){const n=_pslipNote('The piece pay could not be read, so it is not in these figures: '+st.pieceError,'pslip-warn');n.id='ps-piece-error';n.setAttribute('role','alert');s.appendChild(n);}
  if(st.piece&&st.piece.rateConflicts&&st.piece.rateConflicts.length){const n=_pslipNote('Two rates share the same start day for '+st.piece.rateConflicts.map(c=>c.articleCode||'all articles').join(', ')+': the one made last is used. An owner should void one.','pslip-warn');n.id='ps-piece-rate-tie';s.appendChild(n);}
}
// The gross of this person's newest PAID simple piece payslip (whole rupees), or null when there is none or the list is not loaded.
function _pslipSpPrevGross(st){
  const list=typeof allPayslips!=='undefined'&&Array.isArray(allPayslips)?allPayslips:[];
  const id=st&&st.emp?(st.emp._id||st.emp.id):'';
  if(!id)return null;
  const paid=list.filter(x=>x&&x.employeeId===id&&x.status==='paid'&&x.payType==='piecesimple').sort((a,b)=>String(b.periodEnd||'').localeCompare(String(a.periodEnd||'')));
  if(!paid.length)return null;
  const g=Math.round(Number(paid[0].pieceSimpleGross!==undefined?paid[0].pieceSimpleGross:paid[0].grossSalary));
  return Number.isFinite(g)&&g>0?g:null;
}
// ── simple piece pay: variant lines (pieces cut x price), typed here ────────────────────────────────────────────
/* A payslip of a 'piecesimple' person. The lines are typed on the payslip (variant, pieces cut, price each); the amount of a line and the total are
   pcoreSimplePieceLines' (this screen adds no money logic). While the payslip is editable the lines are boxes with "Add another variant" and a remove
   button on each; once it is approved or paid they are read-only rows. Every string from data goes in through textContent or an input's value. */
const PSLIP_SP_MAX=30;    // PCORE_SIMPLE_MAX_LINES, repeated only to switch the Add button off
// The computed lines, each tagged with the typed row (0-based) it came from: pcoreSimplePieceLines skips a fully blank row, so line k is not always box k.
function _pslipSpLinesByRow(st,lines){
  const ls=Array.isArray(lines)?lines:[];
  const sp=pcoreSimplePieceLines(st&&st.input&&st.input.pieceSimpleLines);
  const rows=sp.rows.length===ls.length?sp.rows:ls.map((_,k)=>k);
  return ls.map((l,k)=>l&&typeof l==='object'?Object.assign({},l,{row:rows[k]}):l);
}
function _pslipSpLinePrice(l){return pcoreSimplePriceText(l);}      // rupees with 2 to 4 decimals (a per-dozen rate typed as 8.3333 reads back as 8.3333)
function _pslipPaintSimpleEarn(st,v){
  const s=st.refs.earn,d=v.d;
  const lines=Array.isArray(d.pieceSimpleLines)?d.pieceSimpleLines:[];
  const editing=!!st.refs.spRows;
  if(!editing){
    if(!lines.length){const n=_pslipNote('No pieces are entered on this payslip.');n.id='ps-sp-none';s.appendChild(n);}
    lines.forEach((l,i)=>{
      if(!l||typeof l!=='object')return;
      const row=_pslipRow((l.variant||'—')+' · '+_pslipNum(l.qty)+(_pslipNum(l.qty)===1?' piece':' pieces')+' × PKR '+_pslipSpLinePrice(l),_hrmFmtPKR(l.amount));
      row.id='ps-sp-line-'+i;row.className+=' pslip-piece-line';s.appendChild(row);
    });
  }else{
    // the boxes stay where they are (so typing keeps its place); only each line's amount is repainted
    const byRow={};_pslipSpLinesByRow(st,lines).forEach(l=>{byRow[l.row]=l;});     // box i shows ITS OWN row's amount (a fully blank row makes no line, so line i is not always box i)
    st.refs.spRows.forEach((r,i)=>{const l=byRow[i];r.amt.textContent=l&&typeof l==='object'?_hrmFmtPKR(l.amount):'—';});
  }
  const t=_pslipRow('Piece pay (gross)',_hrmFmtPKR(d.pieceSimpleGross!==undefined?d.pieceSimpleGross:d.grossSalary));t.id='ps-sp-gross';t.className+=' pslip-piece-total';s.appendChild(t);
  if(editing&&typeof pcoreSimpleJumpWarning==='function')pcoreSimpleJumpWarning(lines,_pslipSpPrevGross(st)).forEach((w,i)=>{    // a soft warning only: nothing is blocked
    const n=_pslipNote(w.message,'pslip-warn');n.id='ps-sp-jump-'+i;n.setAttribute('role','status');s.appendChild(n);
  });
  if(editing)(st.problems||[]).filter(q=>q&&/^piecesimple-/.test(q.code)).slice(0,5).forEach((q,i)=>{    // the reason sits beside the boxes, not only at the top of the screen
    const n=_pslipNote(q.message,'pslip-bad');n.id='ps-sp-err-'+i;n.setAttribute('role','alert');s.appendChild(n);
  });
  // Soft warnings (never a block): the same variant name twice, an unusually large line. Approve asks once more, see _pslipSave.
  if(editing)pcoreSimpleWarnings(_pslipSpLinesByRow(st,lines)).forEach((q,i)=>{const n=_pslipNote(q.message,'pslip-warn');n.id='ps-sp-warn-'+i;n.setAttribute('role','status');s.appendChild(n);});
  if(!editing&&typeof d.zeroPayReason==='string'&&d.zeroPayReason.trim()){const n=_pslipNote('Reason for a payslip of PKR 0: '+d.zeroPayReason.trim());n.id='ps-sp-zero-shown';s.appendChild(n);}
  if(editing&&st.refs.spZeroBox)st.refs.spZeroBox.style.display=_pslipZeroNeeded(st)?'':'none';
  s.appendChild(_pslipNote('Pieces cut and the price are typed here. Paid by piece: no attendance, late, unpaid-day or overtime figures. Advances, loans and the deduction cap work as on any payslip.','pslip-sp-note'));
}
// A payslip of PKR 0 made from valid lines (an empty or bad list is refused by its own problem): it needs a reason before it can be approved.
function _pslipZeroNeeded(st){
  const d=st&&st.doc;
  return !!(d&&st.emp&&st.emp.payType==='piecesimple'&&!((st.problems||[]).length)&&Array.isArray(d.pieceSimpleLines)&&d.pieceSimpleLines.length&&Math.round(Number(d.grossSalary)||0)===0);
}
function _pslipZeroBlocked(st){return _pslipZeroNeeded(st)&&String(st.input.zeroPayReason||'').trim().length<PCORE_SIMPLE_MIN_REASON;}
// One editable line: variant, pieces cut, price each, its amount, and a remove button. `l` = {variant,qty,price} (text).
function _pslipSpRow(st,l,box){
  const w=_pslipEl('div','pslip-sp-row');
  const idx=st.refs.spRows.length;
  const v=_pslipInput('pslip-sp-variant-'+idx,'text',l.variant,{maxlength:'60',placeholder:'Variant',autocomplete:'off','aria-label':'Variant '+(idx+1)});
  const q=_pslipInput('pslip-sp-qty-'+idx,'text',l.qty,{inputmode:'numeric',placeholder:'Pieces cut','aria-label':'Pieces cut, variant '+(idx+1)});
  const p=_pslipInput('pslip-sp-price-'+idx,'text',l.price,{inputmode:'decimal',placeholder:'Price each','aria-label':'Price each, variant '+(idx+1)});
  const a=_pslipEl('span','pslip-sp-amt','—');a.setAttribute('aria-label','Amount, variant '+(idx+1));
  const x=_pslipEl('button','pslip-sp-x','×');x.setAttribute('type','button');x.setAttribute('title','Remove this variant');x.setAttribute('aria-label','Remove variant '+(idx+1));
  const row={w,v,q,p,amt:a,x};
  [v,q,p].forEach(n=>_pslipWire(st,n));
  x.addEventListener('click',()=>{
    if(st.closed||st.busy)return;
    _pslipOnEdit(st);                                   // keep what was typed in the other rows
    const i=st.refs.spRows.indexOf(row);
    if(i>=0)st.input.pieceSimpleLines.splice(i,1);
    _pslipSpBuild(st);_pslipOnEdit(st);
  });
  [v,q,p,a,x].forEach(n=>w.appendChild(n));
  return row;
}
function _pslipSpBuild(st){
  const box=st.refs.spBox;box.textContent='';
  st.refs.spRows=[];
  const head=_pslipEl('div','pslip-sp-head');
  ['Variant','Pieces cut','Price each','Amount',''].forEach(t=>head.appendChild(_pslipEl('span','',t)));
  box.appendChild(head);
  const lines=st.input.pieceSimpleLines;
  lines.forEach(l=>{const r=_pslipSpRow(st,l,box);st.refs.spRows.push(r);box.appendChild(r.w);});
  if(!lines.length){const n=_pslipNote('No variants yet. Add one below.','pslip-sp-empty');n.id='ps-sp-empty';box.appendChild(n);}
  const add=_pslipEl('button','pslip-btn pslip-sp-add','+ Add another variant');add.id='pslip-sp-add';add.setAttribute('type','button');
  add.addEventListener('click',()=>{
    if(st.closed||st.busy||st.input.pieceSimpleLines.length>=PSLIP_SP_MAX)return;
    _pslipOnEdit(st);
    st.input.pieceSimpleLines.push({variant:'',qty:'',price:''});
    _pslipSpBuild(st);_pslipOnEdit(st);
    const last=st.refs.spRows[st.refs.spRows.length-1];if(last&&last.v.focus)last.v.focus();
  });
  st.refs.spAdd=add;box.appendChild(add);
  _pslipApplyEnabled(st);
}
// Earnings: the period's basic (or, for a piece payslip, the pieces).
function _pslipPaintEarn(st,v){
  const s=st.refs.earn;s.textContent='';
  const d=v.d;
  if(d.payType==='piece'){_pslipPaintPieceEarn(st,v);return;}
  if(d.payType==='piecesimple'){_pslipPaintSimpleEarn(st,v);return;}
  s.appendChild(_pslipRow('Basic Salary'+(v.cycle!=='monthly'?' ('+HRM_PAY_CYCLES[v.cycle].adj+' pay)':''),_pslipMoney(d.basicSalary)));
  // Shift timings Phase 3: overtime is its own earnings line (only when it paid something); what is still waiting is said in words
  if(_pslipNum(d.overtimePay)>0||_pslipNum(d.overtimeMinutes)>0){
    const mins=_pslipNum(d.overtimeMinutes),otd=d.overtime&&typeof d.overtime==='object'?d.overtime:{};
    const rr=_pslipRow('Overtime ('+(typeof hshiftOtHM==='function'?hshiftOtHM(mins):mins+' min')+')','+ '+_pslipMoney(d.overtimePay));rr.id='ps-overtime';s.appendChild(rr);
    if(_pslipNum(otd.hourlyRate)>0){const n=_pslipNote('Hourly rate '+_hrmFmtPKR(otd.hourlyRate)+(_pslipNum(otd.multiplier)!==1?' x '+_pslipNum(otd.multiplier):'')+' for the paid minutes of each approved day.');n.id='ps-overtime-note';s.appendChild(n);}
  }
  if(d.overtime&&_pslipNum(d.overtime.pendingMinutes)>0){
    const pd=_pslipNum(d.overtime.pendingDays);
    const n=_pslipNote((typeof hshiftOtHM==='function'?hshiftOtHM(d.overtime.pendingMinutes):d.overtime.pendingMinutes+' min')+' of overtime on '+pd+(pd===1?' day waits':' days wait')+' for approval and '+(pd===1?'is':'are')+' not in these figures. Approve '+(pd===1?'it':'them')+' under Policy Engine, then recalculate.','pslip-warn');
    n.id='ps-overtime-pending';s.appendChild(n);
  }
  if(d.overtimeUnread===true||(st.otError&&(st.kind==='preview'||st.kind==='draft'))){
    const n=_pslipNote(d.overtimeUnread===true?'Overtime could not be read when this payslip was made, so none is in it. Recalculate before approving.':'Overtime could not be read, so it is not in these figures: '+st.otError,'pslip-warn');
    n.id='ps-overtime-error';n.setAttribute('role','alert');s.appendChild(n);
  }
  if(v.cycle!=='monthly'&&d.monthlyBasic){
    const note=_pslipNote(_payBasicNote(v.cycle).replace(/^./,c=>c.toUpperCase())+' ('+_hrmFmtPKR(d.monthlyBasic)+')');
    note.id='ps-basic-note';s.appendChild(note);
  }
}

function _pslipTile(n,label,cls){
  const t=_pslipEl('div','pslip-tile'+(cls?' '+cls:''));
  t.appendChild(_pslipEl('div','pslip-tile-n',n));
  t.appendChild(_pslipEl('div','pslip-tile-l',label));
  return t;
}
// The four attendance tiles and the absent-deduction line (a payslip paid outside the app shows dashes: nobody counted these days).
function _pslipTiles(parent,v,dash){
  const d=v.d,x=n=>dash?'—':String(_pslipNum(n));
  const g=_pslipEl('div','pslip-tiles');
  g.appendChild(_pslipTile(x(d.presentDays),'Present'));
  g.appendChild(_pslipTile(x(d.lateDays),'Late'));
  g.appendChild(_pslipTile(x(d.lateAbsentEquivalent),'Late→Abs'));
  g.appendChild(_pslipTile(x(d.actualAbsentDays!=null?d.actualAbsentDays:(_pslipNum(d.effectiveAbsentDays)-_pslipNum(d.lateAbsentEquivalent)-_pslipNum(d.earlyAbsentEquivalent)-_pslipNum(d.missingOutAbsentEquivalent))),'Absent'));
  parent.appendChild(g);
  const sp=!dash&&typeof _payAbsentLines==='function'?_payAbsentLines(d):null;
  const note=!dash&&typeof _payEarlyNote==='function'?_payEarlyNote(d):'';
  if(note){const n=_pslipNote(note);n.id='pslip-early-note';parent.appendChild(n);}
  // Manual attendance correction: say so, in words, on the payslip of a period with a day changed by hand
  const cd=!dash&&v.at&&Array.isArray(v.at.correctedDays)?v.at.correctedDays:[];
  if(cd.length){const n=_pslipNote(cd.length+(cd.length===1?' day was':' days were')+' corrected by hand (attendance correction): '+cd.join(', ')+'.');n.id='pslip-corrected-note';parent.appendChild(n);}
  // Leave management: say so, in words, on the payslip of a period with approved leave in it
  const ld=!dash&&v.at&&Array.isArray(v.at.leaveDays)?v.at.leaveDays:[];
  if(ld.length){
    const days=x=>x.d+' '+x.t+(x.half?' (half day)':'');
    const asked=ld.filter(x=>!x.auto),auto=ld.filter(x=>x.auto);
    const parts=[];
    if(asked.length)parts.push('Approved leave in this period: '+asked.map(x=>days(x)+(x.worked?' (worked)':'')).join(', ')+'.');
    if(auto.length)parts.push('Taken automatically for absences with no request: '+auto.map(days).join(', ')+'.');
    if(ld.some(x=>!x.worked))parts.push('Leave days are not deducted from pay.');
    const n=_pslipNote(parts.join(' '));n.id='pslip-leave-note';parent.appendChild(n);
  }
  if(sp)sp.forEach(l=>parent.appendChild(_pslipRow(l[0]+' × '+_hrmFmtPKR(d.dailyRate),'- '+_hrmFmtPKR(l[1]),'pslip-row-deduct')));
  else parent.appendChild(_pslipRow('Absent deduction'+(dash?'':' ('+_pslipNum(d.effectiveAbsentDays)+' days × '+_hrmFmtPKR(d.dailyRate)+')'),'- '+_hrmFmtPKR(d.absentDeduction),'pslip-row-deduct'));
}
function _pslipPaintTime(st,v){
  const a=st.refs.timeA;a.textContent='';
  const b=st.refs.timeB;b.textContent='';
  if(v.outside){
    a.appendChild(_pslipNote('Attendance was not recorded: this payslip was paid outside the app.'));
    _pslipTiles(a,v,true);
    return;
  }
  const at=v.at;
  if(at&&at.treatment==='piece'){                    // Phase E: a piece payslip is paid for the pieces, not for time
    const c=_pslipEl('div','pslip-time-chip pslip-time-piece','Paid by piece, not paid for time');c.id='ps-time-chip';a.appendChild(c);
    return;
  }
  if(!at){                                          // a payslip from before attendance was recorded this way
    a.appendChild(_pslipEl('div','pslip-time-chip','Attendance (earlier payslip)'));
    _pslipTiles(a,v,false);
    return;
  }
  const chipText=at.treatment==='counted'?'Attendance counted':(at.treatment==='partly'?'Attendance counted from '+_pslipDayText(at.countedFrom||at.countsFrom):'Attendance not counted');
  const chip=_pslipEl('div','pslip-time-chip pslip-time-'+at.treatment,chipText);chip.id='ps-time-chip';a.appendChild(chip);
  if(at.countedFrom)a.appendChild(_pslipNote('Counted days: '+_pslipRangeText(at.countedFrom,at.countedTo)));
  if(at.uncountedFrom)a.appendChild(_pslipNote('Days not counted: '+_pslipRangeText(at.uncountedFrom,at.uncountedTo)));
  if(at.countedFrom&&at.tracked===false)a.appendChild(_pslipNote('Not tracked by the clock, so no absences are counted for this person.'));
  const f=_pslipAttFailed(st);
  if(st.attError)a.appendChild(_pslipNote('Attendance could not be read ('+st.attError+'). Recalculate to try again; Approve is off until it can be read.','pslip-warn'));
  else if(f.days.length)a.appendChild(_pslipNote('Attendance could not be read for '+f.days.length+' day(s): '+f.days.slice(0,6).join(', ')+(f.days.length>6?', …':'')+'. Recalculate to try again; Approve is off until they can be read.','pslip-warn'));
  const np=(st.kind==='preview'||st.kind==='draft')&&st.can&&at.tracked!==false&&at.countedFrom?(st.noPunch||[]).filter(d=>d>=at.countedFrom&&d<=at.countedTo):[];
  if(np.length){
    const one=np.length===1,n=_pslipNote('Nobody at all has a punch on '+(one?_pslipDayText(np[0]):np.length+' working days ('+np.slice(0,6).map(_pslipDayText).join(', ')+(np.length>6?', …':'')+')')+'. Was the machine off, or was it a holiday? '
      +(one?'That day counts':'Those days count')+' as absent, or as leave, for everyone. Correct the attendance before you approve.','pslip-warn');
    n.id='ps-nopunch';a.appendChild(n);
  }
  if(at.countedFrom)_pslipTiles(a,v,false);
  // the days attendance does not count: unpaid days typed by hand
  if(_pslipNum(at.manualDays)>0){
    const rate=_pslipNum(v.d.workingDays)>0?Math.round(_pslipNum(v.d.monthlyBasic)/_pslipNum(v.d.workingDays)):0;
    b.appendChild(_pslipRow('Unpaid days ('+_pslipNum(at.manualDays)+' × '+_hrmFmtPKR(rate)+')','- '+_hrmFmtPKR(at.manualDeduction),'pslip-row-deduct'));
    if(at.manualNote)b.appendChild(_pslipNote('Note: '+at.manualNote));
  }else if(v.uncW>0&&!st.refs.unpaid){
    b.appendChild(_pslipNote('No unpaid days were recorded for the days not counted.'));
  }
}

function _pslipSumLine(summary,label,amount){
  summary.textContent='';
  summary.appendChild(_pslipEl('span','pslip-sum-label',label));
  summary.appendChild(_pslipEl('span','pslip-sum-amt',amount));
}
// Put the four deduction blocks in the order the payslip takes them. Only moves them when the order differs from what is on screen
// (moving a block would drop the caret from a field inside it).
function _pslipOrderBlocks(r,v){
  const want=(v.phc?['other'].concat(v.dd.order):['advance','loan','purchases','other']).filter(k=>r.dedBlocks[k]);
  Object.keys(r.dedBlocks).forEach(k=>{if(want.indexOf(k)<0)want.push(k);});
  const key=want.join();
  if(r.dedKey===key)return;
  r.dedKey=key;
  want.forEach(k=>r.dedSec.appendChild(r.dedBlocks[k]));
}
const PSLIP_LINE_NAME={advance:'Advance',loan:'Loan',purchases:'Purchases',other:'Other'};
// Phase C: what the policy would set the installment of a LEGACY loan with no installment to (a hint beside the typed box; the owner
// still types the figure). The figures are ppolLoanSuggestLegacy's; null when nothing can be suggested.
function _pslipLegacyHint(st){
  if(typeof ppolLoanSuggestLegacy!=='function'||typeof ppolPolicy!=='function'||!st.emp)return null;
  const loan=(Array.isArray(allLoans)?allLoans:[]).find(l=>l&&l.employeeId===st.empId&&l.status==='active'&&(typeof pcoreLoanIsLegacy!=='function'||pcoreLoanIsLegacy(l)));
  if(!loan)return null;
  const src=(typeof hrmPolicies!=='undefined'&&hrmPolicies)?hrmPolicies:{};
  let r=null;
  try{r=ppolLoanSuggestLegacy(loan,st.emp,ppolPolicy(src));}catch(e){r=null;}
  return r&&r.installment>0?r:null;
}
// The name of the period an earlier payslip carried from (when this page knows that payslip).
function _pslipCarryFromText(id){
  if(!id)return'';
  const sl=(Array.isArray(allPayslips)?allPayslips:[]).find(x=>x&&x._id===id);
  const p=sl?_payDocPeriod(sl):null;
  return p&&p.label?' (from '+p.label+')':'';
}
// The itemised purchases of a payslip (Phase D): one row per purchase, the credits, what could not be taken, the refund. Every string goes
// in through textContent. A payslip not made with them says so; without js/purchases-core.js the old note stays.
function _pslipPaintPurchases(st,v){
  const r=st.refs,P=v.pur,d=v.d;
  if(typeof pbuySlipItems!=='function'){r.purRows.appendChild(_pslipNote('Itemised purchases arrive with the purchases module.'));return;}
  if(P.itemsTotal===undefined){
    r.purRows.appendChild(_pslipNote((st.kind==='draft'||st.kind==='preview')&&st.can?'These figures do not include itemised purchases yet. Recalculate to add them.':'This payslip was made before purchases were itemised.'));
  }else{
    const items=Array.isArray(P.items)?P.items:[],credits=Array.isArray(P.credits)?P.credits:[];
    if(!items.length&&!credits.length&&!_pslipNum(d.purchaseRefund)){const n=_pslipNote('No purchases to bill on this payslip.');n.id='ps-purchases-none';r.purRows.appendChild(n);}
    items.forEach((it,i)=>{
      const q=_pslipNum(it&&it.qty),pc=_pslipNum(it&&it.discountPct);
      const label=[it&&it.date,it&&it.articleName].filter(Boolean).join(' · ')+' · '+q+' × '+_hrmFmtPKR(it&&it.unitPrice)+(pc>0?' · '+pc+'% off (− '+_hrmFmtPKR(it&&it.discount)+')':'');
      const row=_pslipRow(label,_hrmFmtPKR(it&&it.finalPrice));row.id='ps-pur-item-'+i;r.purRows.appendChild(row);
    });
    credits.forEach((c,i)=>{
      const row=_pslipRow('Credit for a voided purchase: '+((c&&c.articleName)||'purchase'),'− '+_hrmFmtPKR(c&&c.amount));row.id='ps-pur-credit-'+i;r.purRows.appendChild(row);
    });
    // F2: lines that did not fit this payslip (the per-payslip cap) wait for the next one — said in plain words (textContent only)
    const wt=typeof pbuyWaitingText==='function'&&P.waiting&&typeof P.waiting==='object'?pbuyWaitingText(_pslipNum(P.waiting.items),_pslipNum(P.waiting.credits)):'';
    if(wt){const n=_pslipNote(wt,'pslip-warn');n.id='ps-pur-waiting';r.purRows.appendChild(n);}
    if(_pslipNum(P.refund)>0){const row=_pslipRow('Refund paid with this payslip','+ '+_hrmFmtPKR(P.refund));row.id='ps-pur-refund';r.purRows.appendChild(row);}
  }
  if(st.purError&&(st.kind==='preview'||st.kind==='draft')){const n=_pslipNote('Purchases could not be read, so they are not in these figures: '+st.purError,'pslip-warn');n.id='ps-pur-error';n.setAttribute('role','alert');r.purRows.appendChild(n);}
  if(st.purNote&&(st.kind==='preview'||st.kind==='draft')){const n=_pslipNote(st.purNote,'pslip-warn');n.id='ps-pur-note';n.setAttribute('role','alert');r.purRows.appendChild(n);}
}
function _pslipPaintDeductions(st,v){
  const r=st.refs,d=v.d;
  if(r.dedBlocks)_pslipOrderBlocks(r,v);
  _pslipSumLine(r.advSum,'Advance','- '+_hrmFmtPKR(d.advanceDeduction));
  r.advRows.textContent='';
  r.advRows.appendChild(_pslipRow('Balance before',_pslipMoney(v.adv.balanceBefore)));
  r.advRows.appendChild(_pslipRow('Deducted from this payslip',_pslipMoney(v.adv.deducted)));
  r.advRows.appendChild(_pslipRow('Balance after',_pslipMoney(v.adv.balanceAfter)));
  if(_pslipNum(v.adv.carried)>0)r.advRows.appendChild(_pslipRow('Carried to the next payslip',_hrmFmtPKR(v.adv.carried)));
  _pslipSumLine(r.loanSum,'Loan','- '+_hrmFmtPKR(d.loanDeduction));
  r.loanRows.textContent='';
  const L=v.loan;
  const inst=_pslipRow('Installment',_pslipMoney(L.installment));
  if(L.calc===true){const t=_pslipEl('span','pslip-tag','calculated loan');t.id='ps-calc-loan';inst.firstChild.appendChild(document.createTextNode(' '));inst.firstChild.appendChild(t);}
  if(L.legacy===true){const t=_pslipEl('span','pslip-tag','legacy loan');t.id='ps-legacy-loan';inst.firstChild.appendChild(document.createTextNode(' '));inst.firstChild.appendChild(t);}
  r.loanRows.appendChild(inst);
  if(v.phc){
    const src=L.source==='calc'?'The installment was calculated when the loan was approved.'
      :L.source==='mixed'?'The installment is the calculated loan plus the installment set for the legacy loan.'
      :(L.legacy===true&&!L.variable&&!L.paused?'The installment is the figure set for this legacy loan.':'');
    if(src){const n=_pslipNote(src);n.id='ps-loan-source';r.loanRows.appendChild(n);}
    if(_pslipNum(L.carriedIn)>0){
      const row=_pslipRow('Carried in from the last payslip'+_pslipCarryFromText(v.dd&&v.dd.carryIn&&v.dd.carryIn.fromSlipId),_hrmFmtPKR(L.carriedIn));row.id='ps-loan-carried-in';r.loanRows.appendChild(row);
    }
    r.loanRows.appendChild(_pslipRow('Due on this payslip',_pslipMoney(L.due)));
  }
  r.loanRows.appendChild(_pslipRow('Deducted from this payslip',_pslipMoney(d.loanDeduction)));
  if(v.phc&&_pslipNum(L.short)>0){
    const n=_pslipNote(_hrmFmtPKR(L.short)+(L.paused?' of an earlier shortfall is waiting for the loan to be resumed.':' could not be taken because the pay is not enough, so it is carried to the next payslip.'),'pslip-warn');
    n.id='ps-loan-short';r.loanRows.appendChild(n);
  }
  if(v.phc&&L.paused){const n=_pslipNote('This loan is paused: nothing is taken for it until it is resumed.');n.id='ps-loan-paused';r.loanRows.appendChild(n);}
  r.loanRows.appendChild(_pslipRow('Balance before',_pslipMoney(L.balanceBefore)));
  r.loanRows.appendChild(_pslipRow('Balance after',_pslipMoney(L.balanceAfter)));
  r.loanRows.appendChild(_pslipRow('Months left',L.monthsLeft===null||L.monthsLeft===undefined?'—':(L.monthsLeft===0?'paid off':String(L.monthsLeft))));
  if(L.variable){
    const typed=_pslipNum(d.loanDeduction)>0;
    const fl=_pslipNote('Loan installment is variable: '+(r.loanTyped?'enter it below':(typed?'entered on this payslip':'none was entered')),'pslip-warn');
    fl.id='ps-variable-flag';r.loanRows.appendChild(fl);
    const hint=v.phc?_pslipLegacyHint(st):null;
    if(hint){
      const h=_pslipNote('Policy suggests '+_hrmFmtPKR(hint.installment)+' a month ('+hint.months+' month'+(hint.months===1?'':'s')+')'+(hint.overCap?'. Even the longest term does not fit the grade\'s limit, so it takes longer than the policy\'s maximum.':'.'));
      h.id='ps-loan-suggest';r.loanRows.appendChild(h);
    }
  }
  _pslipSumLine(r.purSum,'Purchases','- '+_hrmFmtPKR(d.purchasingDeduction));
  r.purRows.textContent='';
  if(v.phc&&v.pur.flatRetired){
    const n=_pslipNote('Flat purchasing deduction retired. It is no longer taken from the payslip.');n.id='ps-purchases-retired';r.purRows.appendChild(n);
  }else r.purRows.appendChild(_pslipRow('Flat purchasing deduction (from the profile, prorated)',_hrmFmtPKR(v.pur.flat)));
  if(v.phc){
    if(_pslipNum(v.pur.carriedIn)>0){const row=_pslipRow('Carried in from the last payslip',_hrmFmtPKR(v.pur.carriedIn));row.id='ps-purchases-carried-in';r.purRows.appendChild(row);}
    if(_pslipNum(v.pur.due)>0||_pslipNum(d.purchasingDeduction)>0)r.purRows.appendChild(_pslipRow('Due on this payslip',_pslipMoney(v.pur.due)));
    if(_pslipNum(v.pur.short)>0){const n=_pslipNote(_hrmFmtPKR(v.pur.short)+' could not be taken because the pay is not enough, so it is carried to the next payslip.','pslip-warn');n.id='ps-purchases-short';r.purRows.appendChild(n);}
  }
  _pslipPaintPurchases(st,v);
  _pslipSumLine(r.othSum,'Other','- '+_hrmFmtPKR(d.otherDeductions));
  r.othRows.textContent='';
  if(!r.otherInput){
    r.othRows.appendChild(_pslipRow('Other deduction',_hrmFmtPKR(v.oth.amount)));
    if(v.oth.note)r.othRows.appendChild(_pslipNote('Note: '+v.oth.note));
  }
  // the order, and what the pay could not cover (Phase C payslips only; an earlier payslip is shown as it was made)
  r.orderNote.textContent='';
  if(v.phc){
    const names=['other'].concat(v.dd.order).map(k=>PSLIP_LINE_NAME[k]||k);
    const o=_pslipNote('Taken in this order when the pay is short: '+names.join(', then ')+'.');o.id='ps-order';r.orderNote.appendChild(o);
    const flags=Array.isArray(v.dd.flags)?v.dd.flags:[];
    if(flags.length){
      const parts=[];
      if(flags.indexOf('advance-carried')>=0)parts.push('advance '+_hrmFmtPKR(v.adv.carried));
      if(flags.indexOf('loan-short')>=0)parts.push('loan '+_hrmFmtPKR(L.short));
      if(flags.indexOf('purchases-short')>=0)parts.push('purchases '+_hrmFmtPKR(v.pur.short));
      const cap=v.dd.cap&&v.dd.cap.applied===true?v.dd.cap:null;
      const c=_pslipNote((cap?'Capped at '+cap.pct+'% of pay, rest carried to the next payslip: ':'The pay is not enough for every deduction. Carried to the next payslip: ')+parts.join(', ')+'.','pslip-warn');c.id='ps-carry-note';r.orderNote.appendChild(c);
    }
    // an owner lifted the cap on this payslip: say so, with the reason
    const co=v.dd.capOverride&&typeof v.dd.capOverride==='object'?String(v.dd.capOverride.reason||'').trim():'';
    if(co){const o2=_pslipNote('Cap overridden by owner: '+co,'pslip-warn');o2.id='ps-cap-override';r.orderNote.appendChild(o2);}
  }
  _pslipPaintCap(st,v);
}
// The owner's control: shown only where the cap applies to this payslip (or an override is already on it), and only to an owner.
function _pslipPaintCap(st,v){
  const r=st.refs;if(!r.capBox)return;
  const cap=v.dd&&v.dd.cap&&typeof v.dd.cap==='object'?v.dd.cap:null;
  const show=!!cap&&(cap.applied===true||!!(v.dd.capOverride)||st.input.capOn===true);
  r.capBox.style.display=show?'':'none';
  if(!show)return;
  r.capLabel.textContent='Override '+(Number(cap.pct)||50)+'% cap (owner only)';
  r.capWhyWrap.style.display=st.input.capOn===true?'':'none';
  r.capErr.style.display=st.capTouched&&_pslipCapBlocked(st)?'':'none';
}

function _pslipPaintNet(st,v){
  const d=v.d,n=st.refs.net;n.textContent='';
  n.appendChild(_pslipRow(d.payType==='piece'?'Pay for the week':d.payType==='piecesimple'?'Piece pay':(_pslipNum(d.overtimePay)>0?'After attendance and overtime':'After attendance'),_hrmFmtPKR(d.grossSalary)));
  n.appendChild(_pslipRow('Deductions','- '+_hrmFmtPKR(d.totalDeductions)));
  if(_pslipNum(d.purchaseRefund)>0){const rr=_pslipRow('Purchase refund (credit for a voided purchase)','+ '+_hrmFmtPKR(d.purchaseRefund));rr.id='ps-net-refund';n.appendChild(rr);}
  const big=_pslipEl('div','pslip-net');
  big.appendChild(_pslipEl('span','pslip-net-label','NET PAYABLE · صافی قابل ادائیگی'));
  const amt=_pslipEl('span','pslip-net-amt',_hrmFmtPKR(d.netPayable));amt.id='ps-net';
  big.appendChild(amt);
  n.appendChild(big);
  const sl=st.slip||{};
  if(st.kind==='paid'){
    if(st.outside){
      const o=_pslipEl('div','pslip-paidinfo');o.id='ps-outside';
      o.appendChild(_pslipEl('strong','','Paid outside the app'));
      o.appendChild(document.createTextNode(' on '+(sl.paidOn||'—')+' · recorded by '+(sl.paidBy||'—')));
      if(sl.notes)o.appendChild(_pslipEl('div','',sl.notes));
      n.appendChild(o);
    }else{
      n.appendChild(_pslipEl('div','pslip-paidinfo','Paid on '+(sl.paidOn||'—')+' by '+(sl.paidBy||'—')+(sl.handedOverBy?' · handed over by '+sl.handedOverBy:'')));
      if(sl.paidWithoutCheck===true&&typeof _canManagePayslips==='function'&&_canManagePayslips()){      // owners and Mustafa only (this screen is theirs; never a worker view)
        const w=_pslipEl('div','pslip-paidinfo pslip-nocheck');w.id='ps-nocheck';
        w.appendChild(_pslipEl('span','pslip-tag pslip-tag-amber','Paid without check'));
        w.appendChild(_pslipEl('div','',(sl.paidWithoutCheckReason||'')+' · by '+(sl.paidWithoutCheckByName||sl.paidWithoutCheckBy||'—')+(sl.paidWithoutCheckAt?' on '+new Date(sl.paidWithoutCheckAt).toLocaleDateString('en-GB'):'')));
        n.appendChild(w);
      }
    }
  }else if(st.kind==='approved'&&sl.approvedByName){
    n.appendChild(_pslipEl('div','pslip-paidinfo','Approved by '+sl.approvedByName+(sl.approvedAt?' on '+new Date(sl.approvedAt).toLocaleDateString('en-GB'):'')));
  }
  if(st.kind==='approved'){      // second check: who checked it, or that it is waiting (plain text, no new colour)
    const ck=_pslipEl('div','pslip-paidinfo',sl.checkedBy?'Checked by '+(sl.checkedByName||sl.checkedBy)+(sl.checkedAt?' on '+new Date(sl.checkedAt).toLocaleDateString('en-GB'):''):'Waiting for check');
    ck.id='ps-check-info';n.appendChild(ck);
  }
}

// Phase C: an EARLIER period of this person that is not paid yet (a draft or an approved payslip). What an earlier payslip leaves
// unpaid is carried into this one, so the carried amounts are only final once it is paid.
function _pslipEarlierUnpaid(st){
  if(!st.can||!st.period||typeof ppolCarryIn!=='function'||!(st.kind==='preview'||st.kind==='draft'||st.kind==='approved'))return[];
  const out=[];
  (Array.isArray(allPayslips)?allPayslips:[]).forEach(x=>{
    if(!x||x.employeeId!==st.empId||x.status==='paid'||(st.slip&&x._id===st.slip._id))return;
    const p=_payDocPeriod(x);
    if(p&&typeof p.periodEnd==='string'&&p.periodEnd<st.period.periodStart)out.push(p.label||p.periodStart);
  });
  return out;
}
// Read this person's payslips from the server into this page's list (a payslip paid on another device, an earlier period paid since this
// page loaded): the carry-in is only right when the list holds every paid payslip. Never throws; a failed read leaves the list alone.
async function _pslipRefreshSlips(st){
  try{
    if(typeof ppolCarryIn!=='function'||typeof getDocs!=='function'||typeof query!=='function'||typeof collection!=='function'||typeof where!=='function'||typeof db==='undefined'||!st.empId)return false;
    const snap=await getDocs(query(collection(db,'payslips'),where('employeeId','==',st.empId)));
    if(!snap||snap.metadata&&snap.metadata.fromCache||!Array.isArray(snap.docs)||!Array.isArray(allPayslips))return false;
    snap.docs.forEach(dc=>{
      const rec=Object.assign({},dc.data(),{_id:dc.id});
      const i=allPayslips.findIndex(x=>x&&x._id===dc.id);
      if(i>=0)allPayslips[i]=rec;else allPayslips.push(rec);
    });
    return true;
  }catch(e){return false;}
}

// warnings, the due note and what is wrong with the typed values
function _pslipPaintNotes(st,v){
  const n=st.refs.notes;n.textContent='';
  const early=_pslipEarlierUnpaid(st);
  if(early.length){
    const w=_pslipEl('div','pslip-warn','An earlier payslip is not paid yet ('+early.slice(0,3).join(', ')+(early.length>3?', …':'')+'). Pay it first: a payslip that carries loan or advance money cannot be paid before it (mark paid refuses), and the carried amounts may change; recalculate after paying it.');
    w.id='ps-earlier-unpaid';n.appendChild(w);
  }
  if(_pslipStale(st)){
    const t=st.kind==='approved'?'Balances changed since this payslip was made. Unapprove it, then Recalculate.':'Balances changed since this payslip was made. Recalculate.';
    const w=_pslipEl('div','pslip-warn',t);w.id='ps-stale';w.setAttribute('role','alert');n.appendChild(w);
  }
  if(st.typeChanged){const w=_pslipEl('div','pslip-warn','This person\'s pay type changed after this draft was saved. The figures below are worked out again for the new pay type; nothing is saved until you press Save draft or Approve.');w.id='ps-type-changed';w.setAttribute('role','alert');n.appendChild(w);}
  const hold=_pslipHolidayHold(st);
  if(hold){const w=_pslipEl('div','pslip-warn',hold);w.id='ps-holiday-hold';w.setAttribute('role','alert');n.appendChild(w);}
  const due=_pslipDueNote(st);
  if(due){const w=_pslipEl('div','pslip-warn',due);w.id='ps-due-note';n.appendChild(w);}
  // Phase E (plan 5.3): the stored reference income is not what the paid weeks give now (an owner updates it on the profile; never automatic)
  if(st.can&&st.emp&&st.emp.payType==='piece'&&typeof pindPieceRefNote==='function'&&st.kind!=='paid'){
    const rt=pindPieceRefNote(st.emp,(Array.isArray(allPayslips)?allPayslips:[]).filter(x=>x&&x.employeeId===st.empId));
    if(rt){const w=_pslipEl('div','pslip-note',rt.charAt(0).toUpperCase()+rt.slice(1)+'. An owner can update it on the employee profile.');w.id='ps-ref-out-of-date';n.appendChild(w);}
  }
  if(st.kind==='preview'&&!st.slip){const w=_pslipEl('div','pslip-note','Preview: nothing is saved until you press Save draft or Approve.');w.id='ps-preview-note';n.appendChild(w);}
  if(_pslipEditableBase(st)&&st.problems&&st.problems.length){
    const ul=_pslipEl('div','pslip-problems');ul.id='ps-problems';ul.setAttribute('role','alert');
    st.problems.forEach(p=>ul.appendChild(_pslipEl('div','pslip-problem',p.message)));
    n.appendChild(ul);
  }
}

// Why Approve is off because of a holiday date nobody has confirmed yet, or ''. The approval itself checks it again on the server.
function _pslipHolidayHold(st){
  if(!st.can||!st.period||(st.kind!=='preview'&&st.kind!=='draft')||typeof hshiftPayHoldText!=='function')return'';
  return hshiftPayHoldText(typeof hrmPolicies!=='undefined'&&hrmPolicies?hrmPolicies.holidays:null,st.period.periodStart,st.period.periodEnd);
}
// enable / disable the inputs and the buttons from the state (called after every change)
function _pslipApplyEnabled(st){
  const r=st.refs,edit=_pslipEditable(st);
  ['unpaid','unpaidNote','otherInput','otherNote','loanTyped','pieceAdj','pieceAdjReason','capOn','capWhy','spZero'].forEach(k=>{if(r[k])r[k].disabled=!edit;});
  const stale=_pslipStale(st),f=st.doc?_pslipAttFailed(st):{unread:false};
  const b=r.btn||{};
  const capBad=_pslipCapBlocked(st);       // a ticked override with no reason blocks Save draft, Approve and Recalculate
  if(b.save){b.save.disabled=st.busy||stale||!st.emp||capBad;b.save.title=capBad?'Type the reason for lifting the cap first.':'';}
  const hold=_pslipHolidayHold(st);         // a holiday of this period is still expected
  const zeroBad=_pslipZeroBlocked(st);       // a payslip of PKR 0 without its reason can be saved as a draft but not approved
  if(b.approve){b.approve.disabled=st.busy||stale||!st.emp||f.unread||capBad||zeroBad||!!hold;b.approve.title=capBad?'Type the reason for lifting the cap first.':zeroBad?'Type why nothing is paid first.':hold;}
  if(b.recalc){b.recalc.disabled=st.busy||!st.emp||capBad;b.recalc.title=capBad?'Type the reason for lifting the cap first.':'';}
  if(b.unapprove)b.unapprove.disabled=st.busy;
  if(b.check){const why=_pslipCheckWhy(st);b.check.disabled=st.busy||!!why;b.check.title=why;}
  if(b.markpaid){b.markpaid.disabled=st.busy;b.markpaid.title=(st.slip&&_payUnchecked(st.slip))?'Not checked: a reason is needed to pay it anyway':'';}
  if(r.spRows){r.spRows.forEach(x=>{x.v.disabled=!edit;x.q.disabled=!edit;x.p.disabled=!edit;x.x.disabled=!edit;});}
  if(r.spAdd)r.spAdd.disabled=!edit||st.input.pieceSimpleLines.length>=PSLIP_SP_MAX;
  if(b.print)b.print.disabled=false;
  if(r.paidConfirm)r.paidConfirm.disabled=st.busy||(!!st.slip&&_payUnchecked(st.slip)&&!(r.noCheckReason&&_payNoCheckReason(r.noCheckReason.value)));
}
function _pslipPaint(st){
  const v=_pslipView(st);
  _pslipPaintEarn(st,v);
  _pslipPaintTime(st,v);
  _pslipPaintDeductions(st,v);
  _pslipPaintNet(st,v);
  _pslipPaintNotes(st,v);
  _pslipApplyEnabled(st);
}

// the editing inputs (built once per render; the figures around them are repainted)
function _pslipOnEdit(st){
  if(st.closed||st.busy)return;
  const r=st.refs,i=st.input;
  if(r.unpaid)i.manualDays=String(r.unpaid.value==null?'':r.unpaid.value).trim();
  if(r.unpaidNote)i.manualNote=String(r.unpaidNote.value==null?'':r.unpaidNote.value);
  if(r.otherInput)i.other=String(r.otherInput.value==null?'':r.otherInput.value).trim();
  if(r.otherNote)i.otherNote=String(r.otherNote.value==null?'':r.otherNote.value);
  if(r.loanTyped)i.loanDeduction=String(r.loanTyped.value==null?'':r.loanTyped.value).trim();
  if(r.pieceAdj)i.pieceAdj=String(r.pieceAdj.value==null?'':r.pieceAdj.value).trim();
  if(r.pieceAdjReason)i.pieceAdjReason=String(r.pieceAdjReason.value==null?'':r.pieceAdjReason.value);
  if(r.spRows)i.pieceSimpleLines=r.spRows.map(x=>({variant:String(x.v.value==null?'':x.v.value),qty:String(x.q.value==null?'':x.q.value).trim(),price:String(x.p.value==null?'':x.p.value).trim()}));
  if(r.spZero)i.zeroPayReason=String(r.spZero.value==null?'':r.spZero.value);
  st.spWarnAck=false;                                   // any edit asks again before an approval with warnings
  if(r.capOn)i.capOn=!!r.capOn.checked;
  if(r.capWhy){i.capWhy=String(r.capWhy.value==null?'':r.capWhy.value);if(i.capWhy.trim()||i.capOn===false)st.capTouched=true;}
  if(!st.emp)return;
  _pslipRecompute(st);
  _pslipPaint(st);
}
function _pslipWire(st,input){input.addEventListener('input',()=>_pslipOnEdit(st));input.addEventListener('change',()=>_pslipOnEdit(st));}

function _pslipDetails(id,summaryId){
  const d=_pslipEl('details','pslip-details');d.id=id;
  const s=_pslipEl('summary','pslip-summary');s.id=summaryId;d.appendChild(s);
  const rows=_pslipEl('div','pslip-rows');d.appendChild(rows);
  return{d,s,rows};
}

function _pslipRender(st){
  const body=st.body;body.textContent='';
  const r=st.refs={btn:{}};
  const v=_pslipView(st);
  const edit=st.can&&!!st.emp&&!st.outside&&(st.kind==='preview'||st.kind==='draft');   // may type here (stale / busy are applied by _pslipApplyEnabled)
  // unpaid days only exist for a window with days attendance does not count; a value left from an earlier window goes
  if(!(edit&&v.uncW>0)){st.input.manualDays='';st.input.manualNote='';}
  body.appendChild(_pslipHeader(st,v));
  r.notes=_pslipEl('div','pslip-notes');body.appendChild(r.notes);

  const earn=_pslipSection('EARNINGS · آمدنی','ps-earnings');r.earn=_pslipEl('div','pslip-rows');
  if(edit&&st.emp&&st.emp.payType==='piecesimple'){     // simple piece pay: the boxes come first, the amounts and the total under them
    if(!Array.isArray(st.input.pieceSimpleLines))st.input.pieceSimpleLines=[];
    if(!st.input.pieceSimpleLines.length)st.input.pieceSimpleLines.push({variant:'',qty:'',price:''});
    r.spBox=_pslipEl('div','pslip-sp-box');r.spBox.id='pslip-sp-box';earn.appendChild(r.spBox);
    _pslipSpBuild(st);
  }
  earn.appendChild(r.earn);
  if(edit&&st.emp&&st.emp.payType==='piecesimple'){      // the reason for a payslip of PKR 0 (shown only then; built once so typing keeps its place)
    const zb=_pslipEl('div','pslip-note');zb.id='pslip-sp-zero-box';zb.style.display='none';
    const zi=_pslipInput('pslip-sp-zero-reason','text',st.input.zeroPayReason,{maxlength:String(PCORE_SIMPLE_MAX_REASON),placeholder:'Why is nothing paid this period?'});
    const zf=_pslipField('Reason for a payslip of PKR 0 (required to approve, saved with the payslip)',zi);
    const ze=_pslipEl('div','pslip-hint','This payslip pays PKR 0. A reason is needed before it can be approved: a paid payslip locks the period.');ze.id='pslip-sp-zero-hint';ze.setAttribute('role','alert');zf.appendChild(ze);
    zb.appendChild(zf);earn.appendChild(zb);
    r.spZeroBox=zb;r.spZero=zi;_pslipWire(st,zi);
  }
  body.appendChild(earn);
  if(edit&&st.emp&&st.emp.payType==='piece'&&_pslipPieceOwner()){
    // Phase E (decision E10): the owner's adjustment — a signed whole-rupee amount and the reason (rejects, rework). Owners only; Mustafa sees it as a line.
    const adj=_pslipInput('pslip-piece-adj','number',st.input.pieceAdj,{step:'1',placeholder:'0'});
    const why=_pslipInput('pslip-piece-adj-reason','text',st.input.pieceAdjReason,{maxlength:'200',placeholder:'Why (rejects, rework, a pass paid late)'});
    r.pieceAdj=adj;r.pieceAdjReason=why;_pslipWire(st,adj);_pslipWire(st,why);
    earn.appendChild(_pslipField('Adjustment (whole rupees, + or −; owners only)',adj,'Added to the pieces. It can never take the pay below 0.'));
    earn.appendChild(_pslipField('Reason (required when there is an amount)',why));
  }

  const time=_pslipSection(v.legacy||v.outside?'ATTENDANCE · حاضری':'TIME · وقت','ps-time');
  r.timeA=_pslipEl('div','pslip-rows');time.appendChild(r.timeA);
  if(edit&&v.uncW>0){
    const at=v.at;
    const days=_pslipInput('pslip-unpaid-days','number',st.input.manualDays,{step:'0.5',min:'0',max:String(v.uncW)});
    const note=_pslipInput('pslip-unpaid-note','text',st.input.manualNote,{maxlength:'200',placeholder:'Why these days are unpaid'});
    r.unpaid=days;r.unpaidNote=note;_pslipWire(st,days);_pslipWire(st,note);
    time.appendChild(_pslipField('Unpaid days (not counted: '+_pslipRangeText(at.uncountedFrom,at.uncountedTo)+')',days,'0 to '+v.uncW+' working day'+(v.uncW===1?'':'s')+' · halves allowed'));
    time.appendChild(_pslipField('Note (required when there are unpaid days)',note));
  }
  r.timeB=_pslipEl('div','pslip-rows');time.appendChild(r.timeB);
  body.appendChild(time);

  const ded=_pslipSection('DEDUCTIONS · کٹوتیاں','ps-deductions');
  r.orderNote=_pslipEl('div','pslip-rows');ded.appendChild(r.orderNote);
  if(edit&&_pslipOwner()){
    // the owner's override of the deduction cap (mockup approved by Ammar): a checkbox, then a required reason
    const box=_pslipEl('div','pslip-note');box.id='pslip-cap-box';box.style.display='none';
    const lab=_pslipEl('label','pslip-flabel pslip-cap-label','');
    const cb=document.createElement('input');cb.setAttribute('type','checkbox');cb.id='pslip-cap-override';cb.checked=st.input.capOn===true;
    const lt=document.createElement('span');lt.id='pslip-cap-label';
    lab.appendChild(cb);lab.appendChild(lt);box.appendChild(lab);
    const why=_pslipInput('pslip-cap-reason','text',st.input.capWhy,{maxlength:'200',placeholder:'Why is the cap being lifted for this payslip?'});
    const ww=_pslipField('Reason for the override (required, saved with the payslip)',why);
    const er=_pslipEl('div','pslip-hint','A reason is needed before the cap can be lifted.');er.id='pslip-cap-err';er.setAttribute('role','alert');er.style.display='none';ww.appendChild(er);
    box.appendChild(ww);ded.appendChild(box);
    r.capBox=box;r.capLabel=lt;r.capWhyWrap=ww;r.capErr=er;r.capOn=cb;r.capWhy=why;_pslipWire(st,cb);_pslipWire(st,why);
  }
  const adv=_pslipDetails('ps-advance','ps-advance-sum');r.advSum=adv.s;r.advRows=adv.rows;
  const loan=_pslipDetails('ps-loan','ps-loan-sum');r.loanSum=loan.s;r.loanRows=loan.rows;
  if(edit&&v.loan.variable){
    const typed=_pslipInput('pslip-loan-typed','number',st.input.loanDeduction,{step:'1',min:'0'});
    r.loanTyped=typed;_pslipWire(st,typed);
    loan.d.appendChild(_pslipField('Installment for this payslip (variable loan)',typed,'This loan has no fixed installment: type what is taken now.'));
  }
  const pur=_pslipDetails('ps-purchases','ps-purchases-sum');r.purSum=pur.s;r.purRows=pur.rows;
  const oth=_pslipDetails('ps-other','ps-other-sum');r.othSum=oth.s;r.othRows=oth.rows;
  // the lines in the order they are taken: a Phase C payslip says its own order ("other" first, then the policy's), an earlier one is
  // shown the way it always was
  r.dedSec=ded;r.dedBlocks={advance:adv.d,loan:loan.d,purchases:pur.d,other:oth.d};r.dedKey='';
  _pslipOrderBlocks(r,v);
  if(edit){
    const amt=_pslipInput('pslip-other-amount','number',st.input.other,{step:'1',min:'0',placeholder:'0'});
    const note=_pslipInput('pslip-other-note','text',st.input.otherNote,{maxlength:'200',placeholder:'What it is for'});
    r.otherInput=amt;r.otherNote=note;_pslipWire(st,amt);_pslipWire(st,note);
    oth.d.appendChild(_pslipField('Other deduction (whole rupees)',amt));
    oth.d.appendChild(_pslipField('Note (required when there is an amount)',note));
  }
  body.appendChild(ded);

  r.net=_pslipEl('div','pslip-netblock');body.appendChild(r.net);
  if(st.kind==='paid'&&typeof _payAppliedBlockHTML==='function'){
    const ap=_pslipEl('div','pslip-applied');
    ap.innerHTML=_payAppliedBlockHTML(st.slip);     // every stored string inside is already run through _hrmEsc
    body.appendChild(ap);
  }
  r.msg=_pslipEl('div','pslip-msg','');r.msg.id='pslip-msg';r.msg.setAttribute('role','status');body.appendChild(r.msg);
  r.actions=_pslipEl('div','pslip-actions');body.appendChild(r.actions);
  _pslipBuildActions(st);
  _pslipPaint(st);
}

function _pslipSay(st,text,bad){
  if(!st||!st.refs||!st.refs.msg)return;
  st.refs.msg.textContent=text||'';
  st.refs.msg.className='pslip-msg'+(bad?' pslip-msg-bad':'');
  st.refs.msg.setAttribute('role',bad?'alert':'status');
}

function _pslipBuildActions(st){
  const r=st.refs,a=r.actions;a.textContent='';r.btn={};r.paidConfirm=null;
  const slipStored=!!(st.slip&&st.slip._id);
  if(st.can&&st.emp&&!st.outside){
    if(st.kind==='preview'||st.kind==='draft'){
      r.btn.save=_pslipBtn('Save draft','save',false,()=>_pslipSave(st,false));
      r.btn.approve=_pslipBtn('Approve','approve',true,()=>_pslipSave(st,true));
      r.btn.recalc=_pslipBtn('Recalculate','recalc',false,()=>_pslipRecalc(st));
      a.appendChild(r.btn.save);a.appendChild(r.btn.approve);a.appendChild(r.btn.recalc);
    }else if(st.kind==='approved'){
      r.btn.unapprove=_pslipBtn('Unapprove','unapprove',false,()=>_pslipUnapprove(st));
      r.btn.markpaid=_pslipBtn('Mark paid','markpaid',true,()=>_pslipOpenPaid(st));
      a.appendChild(r.btn.unapprove);
      if(st.slip&&!st.slip.checkedBy){r.btn.check=_pslipBtn('Check slip','check',false,()=>_pslipCheck(st));a.appendChild(r.btn.check);}
      a.appendChild(r.btn.markpaid);
    }
  }else if(st.can&&st.kind==='approved'&&!st.outside){
    // the employee record is gone from this page's list: the payment can still be judged by the writer
    r.btn.unapprove=_pslipBtn('Unapprove','unapprove',false,()=>_pslipUnapprove(st));
    r.btn.markpaid=_pslipBtn('Mark paid','markpaid',true,()=>_pslipOpenPaid(st));
    a.appendChild(r.btn.unapprove);a.appendChild(r.btn.markpaid);
  }
  if(slipStored){r.btn.print=_pslipBtn('Print','print',false,()=>_pslipPrint(st));a.appendChild(r.btn.print);}
  r.btn.close=_pslipBtn('Close','close',false,()=>_pslipClose(st));a.appendChild(r.btn.close);
  if(st.payOpen)_pslipBuildPaidForm(st);
}

// ── mark paid: the small inline form ────────────────────────────────────────────────────────────────────────────────────
function _pslipOpenPaid(st){
  if(st.busy||st.closed||!st.can||st.kind!=='approved')return;
  st.payOpen=true;
  _pslipBuildActions(st);
  _pslipApplyEnabled(st);
}
function _pslipBuildPaidForm(st){
  const r=st.refs;
  const f=_pslipEl('div','pslip-paidform');f.id='pslip-paidform';
  f.appendChild(_pslipEl('div','pslip-sec-title','MARK PAID'));
  const on=_pslipInput('pslip-paid-on','date',_pslipToday(),{max:_pslipToday()});
  const by=_pslipInput('pslip-handed-by','text',(typeof session!=='undefined'&&session&&session.name)||'',{maxlength:'60',placeholder:'Who handed the money over'});
  r.paidOn=on;r.handedBy=by;
  f.appendChild(_pslipField('Paid on',on));
  f.appendChild(_pslipField('Handed over by',by));
  if(st.doc&&st.doc.loanVariable&&!(_pslipNum(st.doc.loanDeduction)>0))
    f.appendChild(_pslipNote('No loan installment was entered: nothing will be taken from the loan.','pslip-warn'));
  f.appendChild(_pslipNote('The loan and advance balances are reduced by this payslip when it is marked paid.'));
  r.noCheckReason=null;
  if(st.slip&&_payUnchecked(st.slip)){      // not checked (or the net moved since): paid only with a typed reason, which is kept on the slip
    const nt=_pslipNote('This slip has not been checked by Afnan or Ammar.','pslip-warn');nt.id='pslip-nocheck-note';f.appendChild(nt);
    const ri=_pslipInput('pslip-nocheck-reason','text','',{maxlength:'200',placeholder:'Why it is paid now'});
    ri.addEventListener('input',()=>_pslipApplyEnabled(st));
    r.noCheckReason=ri;f.appendChild(_pslipField('Reason for paying without a check',ri));
  }
  r.paidErr=_pslipEl('div','pslip-paid-err','');r.paidErr.id='pslip-paid-err';r.paidErr.setAttribute('role','alert');f.appendChild(r.paidErr);
  const row=_pslipEl('div','pslip-actions');
  r.paidConfirm=_pslipBtn('Confirm and mark paid','paid-confirm',true,()=>_pslipConfirmPaid(st));
  row.appendChild(r.paidConfirm);
  row.appendChild(_pslipBtn('Cancel','paid-cancel',false,()=>{st.payOpen=false;_pslipBuildActions(st);_pslipApplyEnabled(st);}));
  f.appendChild(row);
  r.actions.appendChild(f);
}

// ── actions ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
function _pslipMissingWriter(st,name){
  if(typeof globalThis!=='undefined'&&typeof globalThis[name]==='function')return false;
  if(typeof window!=='undefined'&&typeof window[name]==='function')return false;
  _pslipSay(st,'Individual payslips are not available.',true);
  return true;
}
function _pslipWriter(name){
  if(typeof globalThis!=='undefined'&&typeof globalThis[name]==='function')return globalThis[name];
  return window[name];
}
function _pslipSetBusy(st,on){
  st.busy=!!on;
  _pslipApplyEnabled(st);
}
// Run one writer call: shows its message when it refuses, re-reads the payslip when it works.
async function _pslipRun(st,name,call,okText){
  if(st.busy||st.closed)return;
  if(_pslipMissingWriter(st,name))return;
  _pslipSay(st,'',false);
  _pslipSetBusy(st,true);
  let r;
  try{r=await call(_pslipWriter(name));}
  catch(e){r={ok:false,code:'failed',message:(e&&e.message)||'It could not be saved.'};}
  if(st.closed)return;
  _pslipSetBusy(st,false);
  st.lastRefusal=(r&&!r.ok)?r:null;
  if(!r||!r.ok){_pslipSay(st,(r&&r.message)||'It could not be done.',true);return false;}
  await _pslipAfterWrite(st,r,okText);
  return true;
}
async function _pslipSave(st,approve){
  if(st.busy||st.closed||!_pslipEditable(st))return;
  if(!st.emp)return;
  if(_pslipCapBlocked(st)){st.capTouched=true;_pslipPaint(st);_pslipSay(st,'Type the reason for lifting the cap first.',true);return;}
  _pslipRecompute(st);_pslipPaint(st);
  if(st.problems&&st.problems.length){_pslipSay(st,st.problems.map(p=>p.message).join(' '),true);return;}
  if(approve&&_pslipAttFailed(st).unread){_pslipSay(st,'Attendance could not be read for every counted day, so this cannot be approved yet. Recalculate to try again, or save it as a draft.',true);return;}
  if(approve&&st.ot&&st.ot.unread){_pslipSay(st,'Overtime could not be read for this period, so this cannot be approved yet. Recalculate to try again, or save it as a draft.',true);return;}
  if(approve&&_pslipZeroBlocked(st)){_pslipPaint(st);_pslipSay(st,'This payslip pays PKR 0. Type why nothing is paid first.',true);return;}
  if(approve&&st.emp.payType==='piecesimple'&&!st.spWarnAck){      // the soft warnings are shown again on the approval: one more press approves anyway
    const w=pcoreSimpleWarnings(_pslipSpLinesByRow(st,st.doc&&st.doc.pieceSimpleLines));
    if(w.length){st.spWarnAck=true;_pslipPaint(st);_pslipSay(st,'Check before approving: '+w.map(q=>q.message).join(' ')+' Press Approve again to approve anyway.',true);return;}
  }
  const expected=st.slip?(Number(st.slip.rev)||0):0;
  // the payslip's OWN cycle goes with it (B4: never the employee's current cycle's period), and an approval carries the figures that
  // are on the screen, so the writer can refuse when they are not what it works out now (A2)
  const wopts={approve:!!approve,expectedRev:expected,cycle:st.period&&st.period.cycle};
  if(approve)wopts.seen=pcoreSeenOf(st.doc);
  const ok=await _pslipRun(st,'pindSaveSlip',w=>w(st.empId,st.period.periodStart,_pslipWriterInput(st),wopts),approve?'Payslip approved.':'Draft saved.');
  if(ok===false&&st.lastRefusal&&st.lastRefusal.code==='changed')await _pslipRefreshAfterChange(st);
  return ok;
}
// "Figures changed since you opened this payslip": the page's copy of the employee is older than the record. Read the record again,
// recompute and repaint, so the owner sees the figures the next Approve will be judged against (and not the same ones again).
async function _pslipRefreshAfterChange(st){
  if(st.closed)return;
  try{
    if(typeof getDoc==='function'&&typeof doc==='function'&&typeof db!=='undefined'&&st.emp){
      const sn=await getDoc(doc(db,'employees',st.empId));
      if(st.closed)return;
      if(sn&&sn.exists&&sn.exists())Object.assign(st.emp,sn.data());     // st.emp IS the entry of allEmployees: the page's copy moves too
    }
    await _pslipRefreshSlips(st);
    if(st.closed)return;
    await _pslipLoadAtt(st,true);
    await _pslipLoadPurchases(st);
    await _pslipLoadOt(st);
    await _pslipLoadPiece(st);
    if(st.closed)return;
    _pslipRecompute(st);
    _pslipRender(st);
    _pslipSay(st,st.lastRefusal.message,true);
  }catch(e){
    if(!st.closed)_pslipSay(st,st.lastRefusal.message+' (Press Recalculate to see the new figures.)',true);
  }
}
async function _pslipUnapprove(st){
  if(st.busy||st.closed||!st.can||st.kind!=='approved'||!st.slip)return;
  return _pslipRun(st,'pindUnapprove',w=>w(st.slip._id,{expectedRev:Number(st.slip.rev)||0}),'Back to a draft.');
}
// Second check: why the Check slip button is off ('' = it may be pressed). Only afnan and ammar check, never the person who approved it.
function _pslipCheckWhy(st){
  if(!st.slip||st.slip.checkedBy)return'';
  if(typeof _canCheckPayslips!=='function'||!_canCheckPayslips())return'Someone else must check this.';
  if(st.slip.approvedBy&&typeof session!=='undefined'&&session&&st.slip.approvedBy===session.u)return'Someone else must check this.';
  return'';
}
async function _pslipCheck(st){
  if(st.busy||st.closed||!st.can||st.kind!=='approved'||!st.slip||_pslipCheckWhy(st))return;
  return _pslipRun(st,'pindCheck',w=>w(st.slip._id,{expectedRev:Number(st.slip.rev)||0,seen:{netPayable:st.slip.netPayable}}),'Checked.');
}
async function _pslipConfirmPaid(st){
  if(st.busy||st.closed||!st.can||st.kind!=='approved'||!st.slip)return;
  const r=st.refs;
  if(_payUnchecked(st.slip)&&!(r.noCheckReason&&_payNoCheckReason(r.noCheckReason.value))){if(r.paidErr)r.paidErr.textContent='Not checked. Add a reason to pay it anyway.';return;}
  const v=pcoreValidatePaid({paidOn:r.paidOn?r.paidOn.value:'',handedOverBy:r.handedBy?r.handedBy.value:''},st.slip,_pslipToday());
  if(!v.ok){if(r.paidErr)r.paidErr.textContent=v.message;return;}
  if(r.paidErr)r.paidErr.textContent='';
  if(_pslipMissingWriter(st,'pindMarkPaid'))return;
  _pslipSay(st,'',false);
  _pslipSetBusy(st,true);
  let res;
  try{res=await _pslipWriter('pindMarkPaid')(st.slip._id,{paidOn:v.paidOn,handedOverBy:v.handedOverBy,paidWithoutCheckReason:(r.noCheckReason&&_payUnchecked(st.slip))?r.noCheckReason.value:undefined});}
  catch(e){res={ok:false,code:'failed',message:(e&&e.message)||'It could not be marked paid.'};}
  if(st.closed)return;
  _pslipSetBusy(st,false);
  if(!res||!res.ok){if(st.refs.paidErr)st.refs.paidErr.textContent=(res&&res.message)||'It could not be marked paid.';return false;}
  await _pslipAfterWrite(st,res,(st.doc&&st.doc.employeeName||'Payslip')+' marked paid ✓'+((res.notes&&res.notes.length)?' · '+res.notes.join(' · '):''));
  return true;
}
// Recalculate from the CURRENT employee record and attendance (re-read, never the session's copy). Not saved until Save draft.
async function _pslipRecalc(st){
  if(st.busy||st.closed||!st.emp||!(st.kind==='preview'||st.kind==='draft'))return;
  _pslipSay(st,'',false);
  _pslipSetBusy(st,true);
  try{
    await _pslipRefreshSlips(st);
    if(st.closed)return;
    await _pslipLoadAtt(st,true);
    await _pslipLoadPurchases(st);
    await _pslipLoadOt(st);
    await _pslipLoadPiece(st);
    if(st.closed)return;
    _pslipRecompute(st);
    _pslipSetBusy(st,false);
    _pslipRender(st);
    _pslipSay(st,'Recalculated from the current employee record and attendance. Press Save draft to keep it.',false);
  }catch(e){
    if(st.closed)return;
    _pslipSetBusy(st,false);
    _pslipSay(st,'Recalculate failed: '+((e&&e.message)||'unknown error'),true);
  }
}
function _pslipPrint(st){
  if(!st.slip||!st.slip._id)return;
  if(typeof window.downloadPayslipPDF==='function')window.downloadPayslipPDF(st.slip._id,st.empId||st.slip.employeeId);
  else if(typeof showToast==='function')showToast('The PDF is not available.',true);
}
function _pslipClose(st){
  if(st){st.closed=true;if(_pslipState===st)_pslipState=null;}
  const b=st&&st.back;
  if(b){
    if(b.parentNode&&typeof b.parentNode.removeChild==='function')b.parentNode.removeChild(b);
    else if(typeof b.remove==='function')b.remove();
  }
}

// After a writer worked: the payslip as it is stored now, then the whole screen again from it.
async function _pslipReload(st,r){
  const id=(r&&(r.id||r.slipId))||(r&&r.slip&&(r.slip._id||r.slip.id))||st.slipId||(st.slip&&st.slip._id)||_paySlipId(_payRunId(st.period),st.empId);
  const mem=()=>(Array.isArray(allPayslips)?allPayslips:[]).find(x=>x&&x._id===id)||null;
  let s=null;
  if(r&&r.slip&&typeof r.slip==='object'){
    s=Object.assign({},r.slip,{_id:id});
  }else{
    const m=mem();
    // the writer keeps this page's copy in step; when it says what the status is now and memory disagrees, ask the server
    if(m&&!(r&&r.status&&m.status!==r.status))s=m;
    else if(typeof getDoc==='function'&&typeof doc==='function'&&typeof db!=='undefined'){
      try{const sn=await getDoc(doc(db,'payslips',id));if(sn&&sn.exists&&sn.exists())s=Object.assign({},sn.data(),{_id:id});}catch(e){s=null;}
    }
    if(!s)s=m;
  }
  if(!s)return null;
  if(Array.isArray(allPayslips)){
    const i=allPayslips.findIndex(x=>x&&x._id===id);
    if(i>=0)allPayslips[i]=s;else allPayslips.push(s);
  }
  return s;
}
async function _pslipAfterWrite(st,r,toast){
  const fresh=await _pslipReload(st,r);
  if(st.closed)return;
  if(typeof showToast==='function')showToast(toast+(fresh?'':' Reopen the payslip to see it.'),!fresh);
  if(typeof _payRerender==='function'&&typeof currentPage!=='undefined'&&currentPage==='hrm-payroll'){try{_payRerender();}catch(e){}}
  if(!fresh){_pslipClose(st);return;}
  st.slip=fresh;st.slipId=fresh._id;st.kind=_pslipKindOf(fresh);st.outside=_payIsOutside(fresh);
  st.doc=fresh;st.input=_pslipInputOf(fresh);st.att=_pslipAttFromSlip(fresh);st.failedDays=_pslipFailedOf(fresh);st.attError='';st.problems=[];
  st.payOpen=false;
  _pslipRender(st);
}

// ── entry ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
async function pslipOpen(opts){
  opts=opts||{};
  const can=_pslipCan();
  const found=_pslipResolve(opts,can);
  if(found.error){if(typeof showToast==='function')showToast(found.error,true);return false;}
  const prev=document.getElementById('hrm-modal-back');
  if(prev){if(prev.parentNode&&typeof prev.parentNode.removeChild==='function')prev.parentNode.removeChild(prev);else if(typeof prev.remove==='function')prev.remove();}
  if(_pslipState)_pslipState.closed=true;
  const slip=found.slip;
  const st={
    seq:++_pslipSeq,can,emp:found.emp,empId:found.empId,period:found.period,slip,slipId:slip&&slip._id||'',
    kind:_pslipKindOf(slip),outside:!!slip&&_payIsOutside(slip),doc:slip,input:_pslipInputOf(slip),att:_pslipAttFromSlip(slip),
    failedDays:_pslipFailedOf(slip),attError:'',problems:[],busy:false,closed:false,payOpen:false,refs:{btn:{}}
  };
  _pslipState=st;
  const back=_pslipEl('div','hrm-modal-back');back.id='hrm-modal-back';back.setAttribute('role','dialog');back.setAttribute('aria-modal','true');
  const box=_pslipEl('div','hrm-modal pslip-modal');
  box.style.maxWidth='560px';box.style.padding='0';
  back.addEventListener('click',ev=>{if(ev.target===back)_pslipClose(st);});
  box.addEventListener('click',ev=>{if(ev&&ev.stopPropagation)ev.stopPropagation();});
  back.appendChild(box);
  st.back=back;st.body=box;
  document.body.appendChild(back);
  if(st.kind==='preview'){
    box.appendChild(_pslipEl('div','pslip-loading','Calculating the payslip…'));
    try{await _pslipLoadAtt(st,false);}catch(e){st.attError=(e&&e.message)||'read failed';}
    await _pslipLoadPurchases(st);
    await _pslipLoadOt(st);
    await _pslipLoadPiece(st);                                    // Phase E
    if(st.closed||_pslipSeq!==st.seq)return false;
    _pslipRecompute(st);
  }else if(st.kind==='draft'&&st.can){
    // a draft is shown as stored, but it is recalculated on the first edit and on Approve: those need the person's purchases
    await _pslipLoadPurchases(st);
    await _pslipLoadOt(st);
    await _pslipLoadPiece(st);                                    // Phase E
    await _pslipLoadNoPunch(st);
    if(st.closed||_pslipSeq!==st.seq)return false;
    if(_pslipTypeChanged(st)){st.typeChanged=true;st.input=_pslipInputOf(null);_pslipRecompute(st);}     // the stored figures are for another pay type: show what the new type gives, say so
  }
  _pslipRender(st);
  return true;
}
window.pslipOpen=pslipOpen;
