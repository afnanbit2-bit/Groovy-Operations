/* Groovy Operations — payroll-individual.js (Phase B, B2)
   Paying ONE person for ONE period: the writers (save a draft, approve, unapprove, mark paid, pay several) and the two tabs that
   use them (Due, All staff) plus the "N of M paid through <date>" strip. Plain classic script, NO import/export. Every top-level
   name is prefixed pind / _pind / PIND (all classic scripts share one global scope).

   Loaded after js/hrm.js and js/payroll-core.js; every call into them happens at CALL time only. It calls these hrm.js helpers:
   _canViewPayroll, _canManagePayslips, _canCheckPayslips, _payCheckGate, _payMarkPaidTx, _payResultNotes, _payPeriodOf, _payDocPeriod, _paySamePeriod, _payOverlap,
   _payPaidOverlaps, _payOverlapSlipIds, _paySlipId, _payRunId, _payCycleOf, _payTodayPkt, _payDayNum, _computeAttendanceRange,
   _isProvisionalJoinDate, _provisionalJoinDateValue, _hrmEsc, _hrmFmtPKR, and the pcore* functions of js/payroll-core.js.

   THE UNIT. A payslip is (employee, cycle, period start). Its id is _paySlipId(_payRunId(period), employeeId) — the id the old run
   writer and the Phase A "earlier payment" writer use — or, when a payslip of that employee for that same period already exists under
   another id (a random id from before pay cycles), THAT id. So every writer targets one document per person and period.
   NO payroll_runs document is written here and NOTHING is ever deleted (no deleteDoc, no tx.delete: a test scans this file).

   LIFECYCLE. status: draft -> approved -> paid. Absent status = draft (older payslips). Saving an approved payslip makes it a draft
   again; Unapprove does the same explicitly; a PAID payslip is never written (the app refuses, and the rules do too).

   WRITERS (each ONE transaction, never throw, resolve {ok,code,message,...}). Codes: forbidden, offline, missing, not-payable,
   bad-period, cycle-changed, unread, already-paid, overlap, duplicate, not-due, stale, changed, not-draft, not-approved, att-unread, busy, failed, refused,
   plus 'purchases-invalid' and 'too-many-purchases' (Phase D) and pcoreValidatePaid's (bad-paid-on, paid-in-future, paid-before-period, no-handover, handover-too-long, bad-today) and
   pcoreComputeSlip's problem codes (manual-days-invalid, manual-days-step, manual-days-over-cap, manual-note-required, other-invalid,
   other-note-required, other-over-pay, loan-typed-invalid).
     pindSaveSlip(empId,periodStart,input,{approve,expectedRev,cycle,seen})   cycle: the cycle of the payslip shown (refused 'cycle-changed' when
                                                                       it is not the person's current one); seen: pcoreSeenOf(what the approver saw)
     pindApprove(slipId,{expectedRev})   pindUnapprove(slipId,{expectedRev})
     pindCheck(slipId,{expectedRev,seen:{netPayable}})   second check on an APPROVED payslip (afnan/ammar, never the approver); pindMarkPaid refuses an unchecked one
     pindMarkPaid(slipId,{paidOn,handedOverBy,skipVariable})        (calls hrm.js _payMarkPaidTx with requireApproved)
     pindPaySelected(rows,{paidOn,handedOverBy})                    rows: [{employeeId}] (or employee id strings)
   PHASE C. With js/payroll-policy.js loaded, a save makes the payslip with ctx.deductionPolicy + ctx.carryIn (_pindDedCtx: the shortfall the
   person's last PAID payslip, read from the server in this call, carried on) — the order Other, then the policy's order of advance /
   loan / purchases, calculated-loan installments, the flat purchasing figure retired. An approval is judged on the carried shortfalls too
   (_pindSeenKeys), and approving a stored Phase C draft is refused ('changed') when an earlier payslip was paid since. Without the file the
   payslip is exactly Phase B's.
   PHASE D (js/purchases-core.js loaded as well). A save also reads the person's employee purchases from the SERVER (_pindFetchPurchases: a
   failed read or an offline cached answer is 'unread', nothing is written, never the page's list), itemises the recorded ones dated on or
   before the period's last day and the open credits for voided purchases (pindPurPlan) and hands them to pcoreComputeSlip as
   ctx.purchases; inside the transaction every itemised purchase and credit is read again and any that moved is 'stale'. One payslip itemises at
   most PBUY_MAX_ITEMS_PER_SLIP lines (credits first, then the OLDEST purchases): the rest stay recorded for the next payslip and the payslip says so
   (deductionDetail.purchases.waiting). 'too-many-purchases' is only for a payslip that LISTS more than the cap when it is approved or paid. An approval is judged on the purchase totals too, and approving a stored draft is
   refused ('changed') when the purchases it itemises are no longer exactly the ones due. Billing happens at mark paid (js/hrm.js PAY_TX_EXT).
   Without js/purchases-core.js nothing here changes.
   VIEWS. pindRenderDue(host), pindRenderStaff(host), pindStripHTML(). CSS classes are all prefixed `pind-`.
   Not proven here: a real Firestore, a real screen. The tests drive these over an in-memory Firestore. */

// ── small helpers ───────────────────────────────────────────────────────────────────────────────────────────────────────
const PIND_MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const PIND_NOT_PAYABLE={'inactive':'not an active employee','off-payroll':'not on payroll','no-basic':'basic is 0','piece-not-weekly':'piece pay is weekly only','no-alias':'no cutting master name on the profile','alias-conflict':'another person has the same cutting master name'};
let _pindBusy=new Set();          // slip ids being paid right now (one payment per payslip at a time)
let _pindStripDay='';             // the day the strip is judged at ('' = the end of the previous month)
let _pindSel=new Set();           // employee ids ticked on the Due tab
let _pindLast=null;               // {kind:'due'|'staff',host}: what to repaint after a write

function _pindNo(code,message,extra){return Object.assign({ok:false,code,message},extra||{});}
function _pindErr(code,message){const e=new Error(message);e.pind=true;e.code=code;return e;}
function _pindFail(e){
  if(e&&e.pind)return _pindNo(e.code,e.message);
  const m=(e&&e.message)||String(e||'failed');
  if(/missing or insufficient permissions/i.test(m))return _pindNo('refused','The database refused this change ('+m+').');
  return _pindNo('failed',m);
}
function _pindCanManage(){return typeof _canManagePayslips==='function'&&!!_canManagePayslips();}
function _pindCanView(){return typeof _canViewPayroll==='function'&&!!_canViewPayroll();}
function _pindOffline(){return typeof navigator!=='undefined'&&!!navigator&&navigator.onLine===false;}
function _pindToast(m,err){if(typeof showToast==='function')showToast(m,err==='warn'?'warn':!!err);}
// Toast style of a bulk run: nothing done = error (red), some done and some left = warning (amber, like the pind-banner-warn banner), all done = plain.
function _pindBulkKind(done,left,noted){return done===0&&left>0?'err':(left>0||noted>0?'warn':'');}
async function _pindLog(action,detail){try{if(typeof logActivity==='function')await logActivity(action,detail);}catch(_e){}}
function _pindPol(){
  const src=(typeof hrmPolicies!=='undefined'&&hrmPolicies)?hrmPolicies:(typeof HRM_DEFAULT_POLICIES!=='undefined'?HRM_DEFAULT_POLICIES:{});
  return pcorePolicy(src);
}
/* Phase C: the deduction policy and the shortfall carried in from the person's last PAID payslip. Both only exist once
   js/payroll-policy.js is loaded (typeof-guarded: without it the payslip is made exactly as in Phase B). The carry-in is worked
   out from the payslips the SERVER returned for this person just now, never from this page's list alone. */
function _pindDedCtx(slips,period,empId){
  if(typeof ppolPolicy!=='function'||typeof ppolCarryIn!=='function')return{};
  const src=(typeof hrmPolicies!=='undefined'&&hrmPolicies)?hrmPolicies:(typeof HRM_DEFAULT_POLICIES!=='undefined'?HRM_DEFAULT_POLICIES:{});
  const paid=(slips||[]).filter(x=>x&&x.status==='paid'&&x.employeeId===empId);
  return{deductionPolicy:ppolPolicy(src),capDeductions:true,carryIn:ppolCarryIn(paid,Object.assign({},period,{employeeId:empId}))};
}
// The figures an approval is judged on: the nine money figures and, for a payslip made with the deduction policy, the two
// shortfalls it carries on (js/payroll-core.js PCORE_SEEN_EXTRA).
function _pindSeenKeys(){
  return PCORE_SEEN_KEYS.concat(typeof PCORE_SEEN_EXTRA!=='undefined'?PCORE_SEEN_EXTRA.map(x=>x[0]):[],typeof PCORE_SEEN_PUR!=='undefined'?PCORE_SEEN_PUR:[],
    typeof PCORE_SEEN_PIECE!=='undefined'?PCORE_SEEN_PIECE:[],          // Phase E: pieceGross, pieceAdjustment (only on a piece payslip)
    typeof PCORE_SEEN_OT!=='undefined'?PCORE_SEEN_OT:[]);               // Shift timings Phase 3: overtimePay, overtimeMinutes (only on a payslip with overtime)
}
function _pindDayLabel(k){
  if(typeof k!=='string'||isNaN(_payDayNum(k)))return'—';
  return Number(k.slice(8,10))+' '+PIND_MON[Number(k.slice(5,7))-1]+' '+k.slice(0,4);
}
// An employee as the payroll core wants them: the stored record plus whether the join date is a seeded placeholder.
function _pindEmpFor(e,seed){return Object.assign({},e,{provisional:_isProvisionalJoinDate(e,seed)});}
function _pindEmps(){
  const seed=(typeof _provisionalJoinDateValue==='function')?_provisionalJoinDateValue():undefined;
  return allEmployees.map(e=>_pindEmpFor(e,seed));
}
function _pindSlipsBy(list){
  const by={};
  (list||allPayslips).forEach(s=>{if(s&&s.employeeId)(by[s.employeeId]=by[s.employeeId]||[]).push(s);});
  return by;
}
// Remove every undefined (Firestore refuses it) from a plain document, keeping everything else exactly.
function _pindClean(v){
  if(Array.isArray(v))return v.map(_pindClean);
  if(v&&typeof v==='object'){const o={};Object.keys(v).forEach(k=>{if(v[k]!==undefined)o[k]=_pindClean(v[k]);});return o;}
  return v;
}
// Keep this page's copy of a payslip in step with what was just committed.
function _pindMemPut(id,data){
  const rec=Object.assign({},data,{_id:id});
  const i=allPayslips.findIndex(x=>x&&x._id===id);
  if(i>=0)allPayslips[i]=rec;else allPayslips.push(rec);
  return rec;
}
function _pindMemPatch(id,patch){
  const m=allPayslips.find(x=>x&&x._id===id);
  if(m)Object.assign(m,patch);
  return m||null;
}

// This employee's payslips as the SERVER has them now (a single-field query). An offline cached answer or a failed read is
// 'unread': a payment or a save must never be judged against a list that could be missing a paid payslip.
async function _pindFetchSlips(empId){
  let snap;
  try{snap=await getDocs(query(collection(db,'payslips'),where('employeeId','==',empId)));}
  catch(e){throw _pindErr('unread',"Could not read this person's payslips ("+((e&&e.message)||'read failed')+') — nothing was changed.');}
  if(snap&&snap.metadata&&snap.metadata.fromCache)throw _pindErr('unread',"Could not read this person's payslips (offline?) — nothing was changed. Try again once you're connected.");
  return snap.docs.map(d=>({...d.data(),_id:d.id}));
}

// This employee's loans as the SERVER has them now (a single-field query), the same way their payslips are read: the loan list the page
// holds can be stale (a loan paused or approved on another device), and the calculated installment comes from an ACTIVE loan, so the
// payslip must be made from what the server says. A failed read or an offline cached answer is 'unread': never a fallback to the page's list.
async function _pindFetchLoans(empId){
  let snap;
  try{snap=await getDocs(query(collection(db,'loans'),where('employeeId','==',empId)));}
  catch(e){throw _pindErr('unread',"Could not read this person's loans ("+((e&&e.message)||'read failed')+') — nothing was changed.');}
  if(snap&&snap.metadata&&snap.metadata.fromCache)throw _pindErr('unread',"Could not read this person's loans (offline?) — nothing was changed. Try again once you're connected.");
  return snap.docs.map(d=>({...d.data(),_id:d.id}));
}

/* Advance repayment plans: this employee's advance requests from the SERVER (pcoreComputeSlip's ctx.advances). Same 'unread' rule as the loans. */
async function _pindFetchAdvances(empId){
  let snap;
  try{snap=await getDocs(query(collection(db,'advance_requests'),where('employeeId','==',empId)));}
  catch(e){throw _pindErr('unread',"Could not read this person's advance requests ("+((e&&e.message)||'read failed')+') — nothing was changed.');}
  if(snap&&snap.metadata&&snap.metadata.fromCache)throw _pindErr('unread',"Could not read this person's advance requests (offline?) — nothing was changed. Try again once you're connected.");
  return snap.docs.map(d=>({...d.data(),_id:d.id}));
}

/* Phase D: this employee's purchases as the SERVER has them now (a single-field query, the same way payslips and loans are read). A payslip
   itemises these, so it must never be made from a list the page holds (a purchase voided or billed on another device). A failed read or an
   offline cached answer is 'unread'. Returns the records ({...data,_id}). */
async function _pindFetchPurchases(empId){
  let snap;
  const hint=' If this keeps happening, the Firestore rules for employee purchases may not be published yet.';
  try{snap=await getDocs(query(collection(db,'employee_purchases'),where('employeeId','==',empId)));}
  catch(e){throw _pindErr('unread',"Could not read this person's purchases ("+((e&&e.message)||'read failed')+') — nothing was changed.'+hint);}
  if(!snap||!snap.metadata||snap.metadata.fromCache!==false)throw _pindErr('unread',"Could not read this person's purchases (offline?) — nothing was changed. Try again once you're connected.");
  return snap.docs.map(d=>({...d.data(),_id:d.id}));
}
/* Phase D: is the purchases module in play? Only with js/purchases-core.js AND the deduction policy (the purchases ride on pcoreComputeSlip's
   Phase C branch). Without either, a payslip is exactly Phase C's / Phase B's and the person's purchases wait. */
function pindPurActive(dedCtx){
  return !!(dedCtx&&dedCtx.deductionPolicy)&&typeof pbuySlipItems==='function'&&typeof pbuySlipCredits==='function';
}
/* The purchases and credits a payslip of `empId` ending `periodEnd` itemises, from these records (a server read): {ctx,ids,creditIds,items,credits}.
   `ctx` is ctx.purchases for pcoreComputeSlip. Throws (code 'purchases-invalid') when anything cannot be itemised
   cleanly — a purchase with figures that do not add up is NEVER skipped silently (it would sit unbilled for ever): the owner voids it. */
function pindPurPlan(recs,empId,periodEnd){
  const it=pbuySlipItems(recs,empId,periodEnd),cr=pbuySlipCredits(recs,empId);
  if(it.problem||cr.problem)throw _pindErr('purchases-invalid','The purchases of this payslip could not be worked out ('+(it.problem||cr.problem)+'). Nothing was changed.');
  const sk=(it.skipped||[]).concat(cr.skipped||[]);
  if(sk.length)throw _pindErr('purchases-invalid','These purchases cannot be put on a payslip: '+sk.slice(0,4).map(x=>(x.id||'(no id)')+' ('+x.why+')').join(', ')+(sk.length>4?' …':'')+'. An owner must void them first (Employee Purchases). Nothing was changed.');
  // F2 (review): more than one payslip can bill is NOT a refusal any more — this payslip itemises the OLDEST lines up to the cap (credits first) and
  // the rest stay recorded for the next payslip (a refusal here deadlocked the person: billing needs a paid payslip, which needs a save).
  if(typeof pbuyCapLines!=='function')throw _pindErr('purchases-invalid','The purchases of this payslip could not be worked out (the purchases module is not loaded). Nothing was changed.');
  const cap=pbuyCapLines(it.items,cr.credits);
  const wait=typeof pbuyWaitingText==='function'?pbuyWaitingText(cap.waitingItems,cap.waitingCredits):'';
  const ctx={items:cap.items,itemsTotal:cap.itemsTotal,credits:cap.credits,creditsTotal:cap.creditsTotal};
  if(cap.waiting>0){ctx.waitingItems=cap.waitingItems;ctx.waitingCredits=cap.waitingCredits;}
  return{ctx,ids:cap.ids,creditIds:cap.creditIds,items:cap.items,credits:cap.credits,
    waitingItems:cap.waitingItems,waitingCredits:cap.waitingCredits,waiting:cap.waiting,waitingText:wait};
}
/* Phase D (called by js/hrm.js _payMarkPaidTx before its transaction, for a payslip made with the deduction policy): how many purchases of this person
   are still owed — recorded and not billed, dated on or before `periodEnd`, plus credits not applied yet — read from the SERVER. null when the
   purchases module is not loaded (nothing changes). A failed read throws 'unread' (the payment is refused: it cannot be judged on a guess). */
async function pindPurPending(empId,periodEnd){
  if(typeof pbuySlipItems!=='function'||typeof pbuySlipCredits!=='function')return null;
  const recs=await _pindFetchPurchases(empId);
  const n=recs.filter(p=>p&&p.employeeId===empId&&(
    (p.status==='recorded'&&(typeof p.date!=='string'||typeof periodEnd!=='string'||p.date<=periodEnd))||(p.status==='void'&&p.creditOpen===true&&!(p.creditAmount===0&&p.finalPrice===0)))).length;   // a free purchase's zero credit is inert
  return{pending:n};
}
// Does a stored payslip itemise something other than `plan` (pindPurPlan's answer for NOW)? A slip with no purchaseIds at all was made without
// the purchases lists: it differs only when something would be itemised now.
function pindPurDiffers(slip,plan){
  const had=Array.isArray(slip&&slip.purchaseIds)&&Array.isArray(slip.creditIds);
  if(!had)return plan.ids.length>0||plan.creditIds.length>0;
  const same=(a,b)=>{if(a.length!==b.length)return false;const x=a.slice().sort(),y=b.slice().sort();return x.every((v,i)=>v===y[i]);};
  if(!same(slip.purchaseIds,plan.ids)||!same(slip.creditIds,plan.creditIds))return true;
  const pp=slip.deductionDetail&&slip.deductionDetail.purchases?slip.deductionDetail.purchases:{};
  if(Number(pp.itemsTotal)!==plan.ctx.itemsTotal||Number(pp.creditsTotal)!==plan.ctx.creditsTotal)return true;
  // R2-2 (round 2): the lines left for the NEXT payslip are part of what this one says ("2 more purchases wait"). A purchase recorded after the
  // draft was saved can leave the oldest 18 untouched and still make that sentence wrong, so a changed waiting count is a change too. A payslip
  // that stored no `waiting` has none (it is stored only when above 0).
  const w=pp.waiting&&typeof pp.waiting==='object'?pp.waiting:{};
  return (Number(w.items)||0)!==(Number(plan.waitingItems)||0)||(Number(w.credits)||0)!==(Number(plan.waitingCredits)||0);
}

// Attendance over the COUNTED days only, read fresh from the source EVERY time (never a result with a day that could not be read, and
// never a window that reaches today). It used to be cached for the session for closed windows; a device that uploads a closed day late
// then left the writer on the old figures for ever, so an approval was refused as 'changed' again and again (second review, A1).
async function _pindAttendance(emp,win,today){
  if(!win.countedFrom||!win.countedTo||win.countedTo<win.countedFrom)return{att:null,failedDays:[]};
  const key=win.countedFrom+'|'+win.countedTo,id=emp._id;
  const r=await _computeAttendanceRange(win.countedFrom,win.countedTo,{today,tag:'[Payslip]',label:key});
  const a=(r.byEmp&&r.byEmp[id])||{present:0,late:0,absent:0};
  const failed=(r.failedDays||[]).slice();
  const att=Object.assign({},a,{failedDays:failed});
  if(r.correctionsUnread)att.correctionsUnread=true;       // Manual attendance correction: its read failed, so every day is in failedDays and Approve stays off
  if(r.shiftRequestsUnread)att.shiftRequestsUnread=true;   // Shift requests: its read failed (only while templates are in force), so every day is in failedDays and Approve stays off
  if(r.leaveUnread)att.leaveUnread=true;                    // Leave management: its read failed (only while leave is on), so every day is in failedDays and Approve stays off
  return{att,failedDays:failed};
}
function pindAttendanceCacheClear(){}   // kept for callers: there is no writer cache any more

/* ── Shift timings Phase 3: overtime on a payslip ────────────────────────────────────────────────────────────────────────
   pindOtPrepare reads, FRESH from the source, the days of the period on or after overtimeFrom (the punches, through _computeAttendanceRange, which
   tallies the overtime days) and the approvals of those days from the SERVER, and works out what the payslip pays (hshiftOtSummary). It returns null
   when overtime is not in force for this period or this person (then the payslip has no overtime key and is exactly what it was). A day that could not
   be read, or approvals that could not be read (or came from the device copy), make the summary `unread`: nothing is paid, the draft says so, and it
   cannot be approved. Inside the saving transaction the approvals are read AGAIN (pindOtTxSummary) so an approval made while saving is never missed. */
async function pindOtPrepare(emp,period,today){
  if(typeof hshiftOtActiveOn!=='function'||typeof hshiftComputeOt!=='function'||typeof hshiftOtSummary!=='function'||typeof _computeAttendanceRange!=='function'||!emp||!period)return null;
  const raw=(typeof hrmPolicies!=='undefined'&&hrmPolicies)?hrmPolicies:(typeof HRM_DEFAULT_POLICIES!=='undefined'?HRM_DEFAULT_POLICIES:{});
  const pol=hshiftPolicy(raw);
  if(!hshiftOtActiveOn(pol,period.periodEnd))return null;
  if(!hshiftOtEligible(emp,pol).eligible)return null;
  if(String(emp.k40UserId==null?'':emp.k40UserId).trim()==='')return null;      // not tracked by the clock: there is nothing to read
  const start=period.periodStart>pol.ot.from?period.periodStart:pol.ot.from;
  if(start>period.periodEnd)return null;
  let unread=false,otDays=[],map={};
  try{
    const r=await _computeAttendanceRange(start,period.periodEnd,{today,tag:'[Payslip OT]',label:start+'|'+period.periodEnd});
    if(r.failedDays&&r.failedDays.length)unread=true;
    const a=r.byEmp&&r.byEmp[emp._id];
    otDays=a&&Array.isArray(a.otDays)?a.otDays:[];
  }catch(e){unread=true;}
  if(!unread&&otDays.length&&typeof hshiftLoadOtApprovals==='function'){
    const ap=await hshiftLoadOtApprovals(otDays[0].d,otDays[otDays.length-1].d);
    if(ap.unread)unread=true;else map=ap.map;
  }else if(!unread&&otDays.length)unread=true;
  const wd=pol.workingDays;
  const ot={emp,period,raw,otDays,unread,wd,start,summary:null};
  ot.summary=hshiftOtSummary(emp,otDays,map,pol,{unread,workingDays:wd});
  return ot;
}
// Inside a transaction: read each day's approval document again and work the summary out for the employee AS THEY ARE NOW (their basic may have moved).
async function pindOtTxSummary(tx,ot,eLive){
  if(!ot)return null;
  const map={};
  if(!ot.unread){
    for(const x of ot.otDays){
      const sn=await tx.get(doc(db,'overtime_approvals',hshiftOtApprovalId(eLive._id||ot.emp._id,x.d)));
      if(sn.exists()){const d=sn.data();if(d&&(d.status==='approved'||d.status==='rejected'))map[eLive._id+'|'+x.d]=Object.assign({employeeId:eLive._id},d);}
    }
  }
  return hshiftOtSummary(eLive,ot.otDays,map,hshiftPolicy(ot.raw),{unread:ot.unread,workingDays:ot.wd});
}
const PIND_ZERO_PAY_TEXT='This payslip pays PKR 0. Type the reason first (why nothing is paid), then approve it: a paid payslip locks the period.';
const PIND_OT_UNREAD_TEXT='Overtime could not be read for this period (a punch day or the approvals did not load), so none is paid on this draft. Save it as a draft, then try again later: it cannot be approved on a guess.';

// ── approve what you saw ────────────────────────────────────────────────────────────────────────────────────────────────
const PIND_CHANGED_TEXT='Figures changed since you opened this payslip — review and approve again.';
const PIND_BASIS_CHANGED_TEXT='Pay details changed since this was prepared. Rebuild it before approving.';

// ── save a draft / save and approve ─────────────────────────────────────────────────────────────────────────────────────
async function pindSaveSlip(empId,periodStart,input,opts){
  try{return await _pindSave(empId,periodStart,input||{},opts||{});}
  catch(e){return _pindFail(e);}
}
async function _pindSave(empId,periodStart,input,opts){
  if(!_pindCanManage())return _pindNo('forbidden','Owners and Mustafa only.');
  if(_pindOffline())return _pindNo('offline','You are offline. A payslip can only be saved with a connection.');
  const emp0=allEmployees.find(e=>e&&e._id===empId);
  if(!emp0)return _pindNo('missing','This employee was not found. Reload the page.');
  const pay=pcorePayable(emp0);
  if(!pay.ok)return _pindNo('not-payable',(emp0.name||'This person')+' cannot be paid here: '+(PIND_NOT_PAYABLE[pay.reason]||pay.reason)+'.');
  // The screen says which cycle the payslip it shows belongs to (a stored payslip of an older cycle must never be saved as a period
  // of the person's CURRENT cycle: it would be a different payslip, at another id, under the same heading). Review B4.
  const empCycle=_payCycleOf(emp0);
  if(opts.cycle!==undefined&&opts.cycle!==null&&opts.cycle!==''&&_payCycleOf(opts.cycle)!==empCycle)
    return _pindNo('cycle-changed',(emp0.name||'This person')+' is paid '+(HRM_PAY_CYCLES[empCycle]?HRM_PAY_CYCLES[empCycle].label:empCycle)+' now, but this payslip is for a '+(HRM_PAY_CYCLES[_payCycleOf(opts.cycle)]?HRM_PAY_CYCLES[_payCycleOf(opts.cycle)].label:opts.cycle)+' period. It cannot be saved here; change the pay cycle back or make the payslip for a period of the new cycle.');
  const period=_payPeriodOf(empCycle,periodStart);
  if(!period||period.periodStart!==periodStart)return _pindNo('bad-period','That is not the start of a pay period for '+(emp0.name||'this person')+'.');
  // Employee exit (phase 3): a person with an exit is not paid for a period after the last working day or one the final settlement already pays. Switch OFF = nothing is read.
  const xg=typeof hexitPayrollGuard==='function'?await hexitPayrollGuard(empId,period):null;
  if(xg)return _pindNo(xg.code,xg.message);
  const pol=_pindPol(),today=_payTodayPkt();
  const approve=!!opts.approve;
  const slips=await _pindFetchSlips(empId);                      // throws 'unread'

  const same=slips.filter(s=>{const p=_payDocPeriod(s);return !!p&&_paySamePeriod(p,period);});
  if(same.some(s=>s.status==='paid'))return _pindNo('already-paid',(emp0.name||'This person')+' is already paid for '+period.label+'.');
  const hit=_payPaidOverlaps(empId,period,slips);
  if(hit.length)return _pindNo('overlap',(emp0.name||'This person')+' already has a paid payslip for '+hit.map(h=>_payDocPeriod(h).label).join(', ')+', which overlaps '+period.label+'.');
  const open=same;                                               // none of them is paid now
  if(open.length>1)return _pindNo('duplicate','There is more than one payslip for '+period.label+' for '+(emp0.name||'this person')+'. Ask for them to be sorted out first.');
  const plan=pcorePersonPlan(_pindEmpFor(emp0),slips,today,pol);
  const prow=plan.periods.find(r=>r.period.periodStart===periodStart);
  if(!prow)return _pindNo('not-due',period.label+" is not a period "+(emp0.name||'this person')+' is paid for yet (before their start, or still to come).');
  if(prow.state==='paid')return _pindNo('already-paid',period.label+' is already paid.');
  if(prow.state==='covered'||prow.state==='blocked')return _pindNo('overlap',period.label+' overlaps days that are already paid'+(prow.blockedBy?' ('+prow.blockedBy.join(', ')+')':'')+'.');
  if(prow.state!=='due')return _pindNo('not-due',period.label+' is not due yet (pay day '+_pindDayLabel(prow.payDay)+').');

  const existing=open[0]||null;
  const targetId=existing?existing._id:_paySlipId(_payRunId(period),empId);
  const preRev=existing?(Number(existing.rev)||0):0;
  if(opts.expectedRev!==undefined&&opts.expectedRev!==null&&Number(opts.expectedRev)!==preRev)
    return _pindNo('stale','This payslip was changed since you opened it. Reload it and try again.');
  // The owner's override of the deduction cap: only an owner may set or change it (Mustafa saving a payslip an owner already overrode keeps the stored reason as it is)
  const capIn=input&&input.capOverride&&typeof input.capOverride==='object'&&input.capOverride.on===true?String(input.capOverride.reason||'').trim():'';
  const capHad=existing&&existing.deductionDetail&&existing.deductionDetail.capOverride?String(existing.deductionDetail.capOverride.reason||'').trim():'';
  if(capIn&&capIn!==capHad&&!(typeof _canProcessPayroll==='function'&&_canProcessPayroll()))return _pindNo('forbidden','Only an owner can override the deduction cap.');

  // attendance over the counted days only
  const win=pcoreAttendanceWindow(period,today,pol);
  let att=null,failedDays=[];
  const isPiece=emp0.payType==='piece';                          // Phase E: a piece payslip is not paid for time: no attendance is read for it
  const isSimple=emp0.payType==='piecesimple';                   // simple piece pay: the typed lines (input.pieceSimpleLines) are the pay; no attendance, no overtime
  try{if(!isPiece&&!isSimple){const a=await _pindAttendance(emp0,win,today);att=a.att;failedDays=a.failedDays;}}
  catch(e){
    // A read that throws blocks APPROVAL (it cannot be approved on a guess), not a draft (review B8, plan decision 9): the draft is
    // saved with every counted day recorded as unread, which keeps Approve off until it is recalculated.
    if(approve)return _pindNo('att-unread','Attendance could not be read ('+((e&&e.message)||'read failed')+') — nothing was changed. Save it as a draft, then try again later.');
    att=null;failedDays=[];
    for(let d=win.countedFrom,i=0;d&&d<=win.countedTo&&i<400;d=_payAddDays(d,1),i++)failedDays.push(d);
  }
  const tracked=String(emp0.k40UserId==null?'':emp0.k40UserId).trim()!=='';
  if(approve&&tracked&&failedDays.length)
    return _pindNo('att-unread',(att&&att.correctionsUnread?'Attendance corrections could not be read, so the attendance cannot be trusted. ':'')+(att&&att.leaveUnread?'Approved leave could not be read, so the attendance cannot be trusted. ':'')+(att&&att.shiftRequestsUnread?'Shift requests could not be read, so the attendance cannot be trusted. ':'')+'Attendance could not be read for '+failedDays.length+' day(s) ('+failedDays.slice(0,3).join(', ')+(failedDays.length>3?', …':'')+'). Save it as a draft, then try again later — it cannot be approved on a guess.');

  const ovIds=new Set(_payOverlapSlipIds(empId,period));
  slips.forEach(s=>{const sp=s&&_payDocPeriod(s);if(sp&&s.employeeId===empId&&_payOverlap(sp,period))ovIds.add(s._id);});
  ovIds.delete(targetId);
  const ref=doc(db,'payslips',targetId),empRef=doc(db,'employees',empId);
  const loanRecs=await _pindFetchLoans(empId);                    // throws 'unread'; never the page's (possibly stale) allLoans
  const loanIds=loanRecs.map(l=>l._id);
  const advRecs=await _pindFetchAdvances(empId);
  const user={u:session.u,name:session.name};
  const dedCtx=_pindDedCtx(slips,period,empId);                   // {} until js/payroll-policy.js is loaded
  // Phase D: the person's purchases from the SERVER (never the page's list); throws 'unread' / 'purchases-invalid' / 'too-many-purchases'
  const purPlan=pindPurActive(dedCtx)?pindPurPlan(await _pindFetchPurchases(empId),empId,period.periodEnd):null;
  // Phase E: a piece person's gate passes, rates, locks and cutting master names from the SERVER (throws 'unread' / 'no-alias' / 'alias-conflict' /
  // 'too-many-passes' ...), and the owner's adjustment (owner-only: anyone else changing it is 'forbidden')
  const piece=isPiece?await pindPiecePrepare(empId,period,slips):null;
  const adjRes=isPiece?pindPieceAdjustment(input,existing&&existing.pieceAdjustment,Date.now()):null;
  // Shift timings Phase 3: overtime in force for this period and this person (null otherwise); an unread one cannot be approved
  const ot=(isPiece||isSimple)?null:await pindOtPrepare(emp0,period,today);
  if(approve&&ot&&ot.unread)return _pindNo('ot-unread',PIND_OT_UNREAD_TEXT);

  const out=await runTransaction(hdb,async tx=>{
    if(approve)await _pindHolidayHold(tx,period);
    const tSnap=await tx.get(ref);
    const eSnap=await tx.get(empRef);
    const ovSnaps=[];for(const id of ovIds)ovSnaps.push(await tx.get(doc(db,'payslips',id)));
    // the loans again, inside the transaction: a loan paused or finished since the read above must not be deducted
    const loans=[];for(const id of loanIds){const ls=await tx.get(doc(db,'loans',id));if(ls.exists())loans.push(Object.assign({},ls.data(),{_id:id}));}
    // the itemised purchases and credits again, inside the transaction: one voided, billed or changed since the read above must not be itemised
    const purSnaps=[];
    if(purPlan){
      for(const x of purPlan.items)purSnaps.push({kind:'item',x,sn:await tx.get(doc(db,'employee_purchases',x.id))});
      for(const x of purPlan.credits)purSnaps.push({kind:'credit',x,sn:await tx.get(doc(db,'employee_purchases',x.id))});
    }
    const pieceCur=piece?await pindPieceTxRead(tx,piece):null;      // Phase E: the passes, locks, rates and POs again, inside the transaction
    if(!eSnap.exists())throw _pindErr('missing','This employee record no longer exists. Reload the page.');
    const otSum=ot?await pindOtTxSummary(tx,ot,Object.assign({},emp0,eSnap.data(),{_id:empId})):null;    // Shift timings Phase 3: the approvals again, inside the transaction
    for(const q of purSnaps){
      const d=q.sn.exists()?q.sn.data():null;
      const same=!!d&&d.employeeId===empId&&(q.kind==='item'
        ?(d.status==='recorded'&&(d.billedOnPayslip===''||d.billedOnPayslip===undefined||d.billedOnPayslip===null)&&d.finalPrice===q.x.finalPrice)
        :(d.status==='void'&&d.creditOpen===true&&d.creditAmount===q.x.amount));
      if(!same)throw _pindErr('stale','A purchase on this payslip ('+q.x.id+') was voided, billed or changed while you were saving. Try again.');
    }
    const live=tSnap.exists()?tSnap.data():null;
    if(live&&live.status==='paid')throw _pindErr('already-paid',period.label+' is already paid.');
    for(const sn of ovSnaps){
      if(!sn.exists())continue;
      const d=sn.data();
      if(d.employeeId!==empId||d.status!=='paid')continue;
      const dp=_payDocPeriod(d);
      if(!dp)continue;
      if(_paySamePeriod(dp,period))throw _pindErr('already-paid',period.label+' is already paid.');
      if(_payOverlap(dp,period))throw _pindErr('overlap',(emp0.name||'This person')+' already has a paid payslip for '+dp.label+', which overlaps '+period.label+'.');
    }
    const liveRev=live?(Number(live.rev)||0):0;
    if(liveRev!==preRev||(live&&live.employeeId&&live.employeeId!==empId)||
       (live&&existing&&(Array.isArray(live.manualAdjustments)?live.manualAdjustments.length:0)!==(Array.isArray(existing.manualAdjustments)?existing.manualAdjustments.length:0)))
      throw _pindErr('stale','This payslip was changed by someone else while you were saving. Reload it and try again.');
    // the money comes from the employee record AS IT IS NOW (the balances may have moved since the page loaded)
    const eLive=Object.assign({},emp0,eSnap.data(),{_id:empId});
    if(piece){const why=pindPieceTxCheck(piece,pieceCur,eLive);if(why)throw _pindErr('stale',why);}      // Phase E: anything that moved since the read
    if((eLive.payType==='piecesimple')!==isSimple)throw _pindErr('stale','This person\'s pay type changed while you were saving. Reload the page.');
    if((eLive.payType==='piece')!==isPiece)throw _pindErr('stale','This person\'s pay type changed while you were saving. Reload the page.');
    const now=Date.now();
    const r=pcoreComputeSlip(eLive,att,pol,period,input,Object.assign({today,loans,advances:advRecs,user,now,rev:liveRev+1,
      existing:live?Object.assign({},live,{_id:targetId}):null,slipId:targetId,failedDays},dedCtx,purPlan?{purchases:purPlan.ctx}:{},
      piece?{piece:Object.assign({},piece.ctx,{adjustment:adjRes.adjustment})}:{},otSum?{overtime:otSum}:{}));
    if(r.problems&&r.problems.length)throw _pindErr(r.problems[0].code,r.problems[0].message);
    if(approve&&isSimple&&pcoreSimpleNeedsZeroReason(r))throw _pindErr('zero-pay-reason',PIND_ZERO_PAY_TEXT);      // a payslip of PKR 0 is approved only with a typed reason
    // Approve what the approver SAW: the screen sends the money it displayed; if the figures worked out here (from the employee record,
    // attendance and policy as they are now) differ, nothing is approved and the screen shows the new figures (review A2).
    if(approve&&opts.seen&&typeof opts.seen==='object'){
      const now2=pcoreSeenOf(r);
      // the purchase figures are judged even when the screen's copy had none (a missing one is 0): a payslip that now itemises
      // purchases the screen never showed must not be approved on what it did show
      const pur=(typeof PCORE_SEEN_PUR!=='undefined'?PCORE_SEEN_PUR:[]).concat(typeof PCORE_SEEN_OT!=='undefined'?PCORE_SEEN_OT:[]);   // overtime too: a missing figure is 0
      const diff=_pindSeenKeys().filter(k=>pur.indexOf(k)>=0?Number(opts.seen[k]||0)!==(now2[k]||0):(opts.seen[k]!==undefined&&Number(opts.seen[k])!==now2[k]));
      if(diff.length)throw _pindErr('changed',PIND_CHANGED_TEXT);
    }
    const d=Object.assign({},r);
    if(approve){d.status='approved';d.approvedBy=session.u;d.approvedByName=session.name;d.approvedAt=now;}
    if(live&&live.checkedBy)_pindClearCheck(d,now);       // saving returns the payslip to a draft: the second check goes with it
    tx.set(ref,_pindClean(d));
    return{doc:d,created:!live};
  });
  _pindMemPut(targetId,out.doc);
  await _pindLog(approve?'Payslip approved':'Payslip updated',(emp0.name||empId)+' · '+period.label+' · '+_hrmFmtPKR(out.doc.netPayable)+(out.doc.deductionDetail&&out.doc.deductionDetail.capOverride?' · deduction cap overridden by owner: '+out.doc.deductionDetail.capOverride.reason:''));
  return{ok:true,code:'ok',message:approve?'Saved and approved.':'Saved.',id:targetId,rev:out.doc.rev,status:out.doc.status,created:out.created,slip:out.doc};
}

/* No approval while a holiday of the period is still expected (it follows the moon and nobody has confirmed the date). Read inside the
   transaction, so a holiday confirmed or moved a second ago counts; a list that cannot be read stops the approval. */
async function _pindHolidayHold(tx,period){
  if(typeof hshiftPayHoldText!=='function')return;
  const sn=await tx.get(doc(db,'hrm_policies','main'));
  const why=hshiftPayHoldText(sn.exists()?sn.data().holidays:null,period.periodStart,period.periodEnd);
  if(why)throw _pindErr('holiday-expected',why);
}

// ── approve / unapprove ─────────────────────────────────────────────────────────────────────────────────────────────────
async function pindApprove(slipId,opts){
  try{return await _pindApprove(slipId,opts||{});}
  catch(e){return _pindFail(e);}
}
/* Approve a STORED draft as it is (no screen calls this today; the screen approves through pindSaveSlip, which recomputes). It
   runs the same checks an approval through save does, so it can never be a back door (review B6): the person is still payable, no
   paid payslip covers these days (nor is this period paid), the revision is the one the caller saw, attendance was readable
   when the draft was made, and the employee's advance and loan balances are still the ones the draft was made against. */
async function _pindApprove(slipId,opts){
  if(!_pindCanManage())return _pindNo('forbidden','Owners and Mustafa only.');
  if(_pindOffline())return _pindNo('offline','You are offline. A payslip can only be approved with a connection.');
  const mem=allPayslips.find(s=>s&&s._id===slipId);
  if(!mem)return _pindNo('missing','This payslip was not found. Reload the page.');
  const empId=mem.employeeId;
  const emp0=allEmployees.find(e=>e&&e._id===empId);
  if(!emp0)return _pindNo('missing','This payslip\'s employee was not found. Reload the page.');
  const pay=pcorePayable(emp0);
  if(!pay.ok)return _pindNo('not-payable',(emp0.name||'This person')+' cannot be paid here: '+(PIND_NOT_PAYABLE[pay.reason]||pay.reason)+'.');
  const period=_payDocPeriod(mem);
  if(!period)return _pindNo('bad-period','This payslip has no pay period.');
  const slips=await _pindFetchSlips(empId);                       // throws 'unread'
  if(slips.some(x=>x._id!==slipId&&x.status==='paid'&&(()=>{const xp=_payDocPeriod(x);return !!xp&&_paySamePeriod(xp,period);})()))
    return _pindNo('already-paid',(emp0.name||'This person')+' is already paid for '+period.label+'.');
  const hit=_payPaidOverlaps(empId,period,slips.filter(x=>x._id!==slipId));
  if(hit.length)return _pindNo('overlap',(emp0.name||'This person')+' already has a paid payslip for '+hit.map(h=>_payDocPeriod(h).label).join(', ')+', which overlaps '+period.label+'.');
  const ref=doc(db,'payslips',slipId),empRef=doc(db,'employees',empId);
  const dedCtx=_pindDedCtx(slips,period,empId);                   // {} until js/payroll-policy.js is loaded
  // Phase D: what the person's purchases are NOW, from the server; a stored draft is only approved when it itemises exactly these
  const purPlan=pindPurActive(dedCtx)?pindPurPlan(await _pindFetchPurchases(empId),empId,period.periodEnd):null;
  // Phase E: a stored PIECE draft is approved only when it is exactly what the server's gate passes, rates and locks give now
  const piece=mem.payType==='piece'?await pindPiecePrepare(empId,period,slips):null;
  // Shift timings Phase 3: what overtime pays NOW (null when it is not in force); a stored draft is approved only when it holds exactly that
  const otNow=(mem.payType==='piece'||mem.payType==='piecesimple')?null:await pindOtPrepare(emp0,period,_payTodayPkt());
  if(otNow&&otNow.unread)throw _pindErr('ot-unread',PIND_OT_UNREAD_TEXT);
  const patch=await runTransaction(hdb,async tx=>{
    await _pindHolidayHold(tx,period);
    const sn=await tx.get(ref);
    const eSnap=await tx.get(empRef);
    const pieceCur=piece?await pindPieceTxRead(tx,piece):null;
    const otSum=otNow&&eSnap.exists()?await pindOtTxSummary(tx,otNow,Object.assign({},emp0,eSnap.data(),{_id:empId})):null;
    if(!sn.exists())throw _pindErr('missing','This payslip no longer exists. Reload the page.');
    if(!eSnap.exists())throw _pindErr('missing','This employee record no longer exists. Reload the page.');
    const live=sn.data();
    if(live.status==='paid')throw _pindErr('already-paid','This payslip is already paid.');
    if(live.status==='approved')throw _pindErr('not-draft','This payslip is already approved.');
    if(live.employeeId!==empId)throw _pindErr('stale','This payslip belongs to someone else now. Reload the page.');
    const rev=Number(live.rev)||0;
    if(opts.expectedRev!==undefined&&opts.expectedRev!==null&&Number(opts.expectedRev)!==rev)throw _pindErr('stale','This payslip was changed since you opened it. Reload it and try again.');
    const a=live.attendance;
    if(a&&a.tracked&&Array.isArray(a.failedDays)&&a.failedDays.length)
      throw _pindErr('att-unread','Attendance could not be read for some days when this payslip was made. Save it again (Recalculate) before approving.');
    const dd=live.deductionDetail,e=eSnap.data();
    if((live.payType==='piece')!==!!piece)throw _pindErr('stale','This payslip changed type while you were approving it. Reload the page.');
    if((live.payType==='piecesimple')!==(e.payType==='piecesimple'))throw _pindErr('stale','This payslip changed type while you were approving it. Reload the page.');
    if((live.payType==='piece')!==(e.payType==='piece'))throw _pindErr('stale','This person\'s pay type changed after this payslip was made. Save it again (Recalculate) before approving.');
    if(pcorePayBasisChanged(live,Object.assign({},emp0,e)))throw _pindErr('changed',PIND_BASIS_CHANGED_TEXT);      // approve-time consistency check: pay type, basic or cycle moved since it was prepared
    if(live.payType==='piecesimple'){      // simple piece pay: the stored lines must still add up to the pay they carry
      const sp=pcoreSimplePieceLines(live.pieceSimpleLines);
      if(!sp.ok||sp.gross!==Math.round(Number(live.pieceSimpleGross))||sp.gross!==Math.round(Number(live.grossSalary)))throw _pindErr('changed','The piece lines on this payslip do not add up to its pay — recalculate it before approving.');
      if(pcoreSimpleNeedsZeroReason(live))throw _pindErr('zero-pay-reason',PIND_ZERO_PAY_TEXT);
    }
    if(piece){
      const why=pindPieceTxCheck(piece,pieceCur,Object.assign({},emp0,e,{_id:empId}));
      if(why)throw _pindErr('stale',why);
      if(pindPieceDiffers(live,piece))throw _pindErr('changed','The gate passes or the rates behind this payslip changed since it was made — recalculate it before approving.');
      const pr=ppieceSlipProblems(live,Object.assign({},emp0,e,{_id:empId}),{periodStart:period.periodStart,periodEnd:period.periodEnd},{aliasMap:piece.ctx.aliasMap});
      if(pr.refuse.length)throw _pindErr(pr.refuse[0],(PCORE_PIECE_TEXT[pr.refuse[0]]||pr.refuse[0])+' Recalculate it before approving.');
    }
    // Shift timings Phase 3: the overtime on the draft must be what the days and the approvals give now (a draft made before overtime counted, or before an approval, is recalculated first)
    {
      const nowPay=otSum?otSum.pay:0,nowMin=otSum?otSum.minutes:0;
      if(nowPay!==(Math.round(Number(live.overtimePay)||0))||nowMin!==(Math.round(Number(live.overtimeMinutes)||0)))
        throw _pindErr('changed','The overtime for this period changed since this payslip was made (a day was approved, reduced or rejected) — recalculate it before approving.');
      if(live.overtimeUnread===true)throw _pindErr('changed','This payslip was made while overtime could not be read — recalculate it before approving.');
    }
    if(dd&&dd.advance&&dd.loan){
      const ab=Math.max(0,Math.round(Number(e.advanceBalance)||0)),lb=Math.max(0,Math.round(Number(e.loanBalance)||0));
      if(ab!==Number(dd.advance.balanceBefore)||lb!==Number(dd.loan.balanceBefore))throw _pindErr('changed','Balances changed since this payslip was made — recalculate it before approving.');
    }
    // A payslip made with the deduction policy took in what the last paid payslip left unpaid. If an earlier payslip was paid since
    // (or is no longer the one it carried from), those carried amounts are not what this draft says: recalculate first.
    if(dd&&dd.order&&dedCtx.carryIn){
      const was=dd.carryIn||{},now=dedCtx.carryIn;
      if((Number(was.loan)||0)!==now.loan||(Number(was.purchases)||0)!==now.purchases)
        throw _pindErr('changed','An earlier payslip was paid since this one was made — recalculate it before approving.');
    }
    // A payslip made with the purchases lists exactly the purchases and credits it billed at the time; if those are no longer the ones due
    // (one voided, billed on another payslip, a new one dated in the period), or a payslip made before purchases were counted would now
    // have some, it is not approved: recalculate first.
    // F2/F5: a stored payslip that LISTS more lines than one payment may bill is refused by its own code (the app never makes one: pindPurPlan
    // stops at the cap; a hand-built or older-build slip would otherwise be 'changed' with no hint why)
    if(dd&&dd.order&&purPlan&&typeof pbuyTooMany==='function'&&Array.isArray(live.purchaseIds)&&Array.isArray(live.creditIds)&&pbuyTooMany(live.purchaseIds,live.creditIds))
      throw _pindErr('too-many-purchases','This payslip lists '+(live.purchaseIds.length+live.creditIds.length)+' purchase lines, more than one payment can bill ('+(typeof PBUY_MAX_ITEMS_PER_SLIP!=='undefined'?PBUY_MAX_ITEMS_PER_SLIP:18)+'). Nothing was changed. Set it back to a draft and recalculate it: the rest will wait for the next payslip.');
    if(dd&&dd.order&&purPlan&&pindPurDiffers(live,purPlan))
      throw _pindErr('changed','The purchases due on this payslip changed since it was made (a purchase was recorded, voided or billed) — recalculate it before approving.');
    const p={status:'approved',approvedBy:session.u,approvedByName:session.name,approvedAt:Date.now(),rev:rev+1,updatedBy:session.u,updatedAt:Date.now()};
    tx.update(ref,p);
    return p;
  });
  const m=_pindMemPatch(slipId,patch);
  await _pindLog('Payslip approved',((m&&m.employeeName)||slipId)+' · '+((m&&(_payDocPeriod(m)||{}).label)||''));
  return{ok:true,code:'ok',message:'Approved.',id:slipId,rev:patch.rev,status:'approved'};
}
// ── second check ────────────────────────────────────────────────────────────────────────────────────────────────────────
// Wherever approval is cleared or a save returns a payslip to a draft, the check goes too, and the history says so (a status gate only: no money moves).
function _pindClearCheck(d,now){
  d.checkedBy=null;d.checkedByName=null;d.checkedAt=null;d.checkedNet=null;
  const by=(typeof session!=='undefined'&&session&&session.name)||'';
  d.manualAdjustments=(Array.isArray(d.manualAdjustments)?d.manualAdjustments:[]).concat([{by,at:now,reason:'check cleared',changes:{}}]);
  return d;
}
function _pindCanCheck(){return typeof _canCheckPayslips==='function'&&!!_canCheckPayslips();}
async function pindCheck(slipId,opts){
  try{return await _pindCheck(slipId,opts||{});}
  catch(e){return _pindFail(e);}
}
/* Check an APPROVED payslip: afnan or ammar only, never the person who approved it, never twice. What the checker saw (opts.seen.netPayable, else this
   page's copy) must still be the net pay on the server, or nothing is checked and the screen shows the new figures. Records who, when and the net seen. */
async function _pindCheck(slipId,opts){
  if(!_pindCanCheck())return _pindNo('forbidden','Only Afnan or Ammar can check a payslip.');
  if(_pindOffline())return _pindNo('offline','You are offline. A payslip can only be checked with a connection.');
  const mem=allPayslips.find(s=>s&&s._id===slipId);
  if(!mem)return _pindNo('missing','This payslip was not found. Reload the page.');
  const seenNet=(opts.seen&&opts.seen.netPayable!==undefined)?Number(opts.seen.netPayable):Number(mem.netPayable);
  const ref=doc(db,'payslips',slipId);
  const patch=await runTransaction(hdb,async tx=>{
    const sn=await tx.get(ref);
    if(!sn.exists())throw _pindErr('missing','This payslip no longer exists. Reload the page.');
    const live=sn.data();
    if(live.status==='paid')throw _pindErr('already-paid','This payslip is already paid.');
    if(live.status!=='approved')throw _pindErr('not-approved','Only an approved payslip can be checked.');
    if(live.checkedBy)throw _pindErr('already-checked','This payslip is already checked.');
    if(live.approvedBy&&live.approvedBy===session.u)throw _pindErr('same-person','Someone else must check this: you approved it.');
    const rev=Number(live.rev)||0;
    if(opts.expectedRev!==undefined&&opts.expectedRev!==null&&Number(opts.expectedRev)!==rev)throw _pindErr('stale','This payslip was changed since you opened it. Reload it and try again.');
    if(Number(live.netPayable)!==seenNet)throw _pindErr('changed','The net pay is not what you saw. Reload the payslip and look again.');
    const now=Date.now();
    const p={checkedBy:session.u,checkedByName:session.name,checkedAt:now,checkedNet:Number(live.netPayable),rev:rev+1,updatedBy:session.u,updatedAt:now,
      manualAdjustments:(Array.isArray(live.manualAdjustments)?live.manualAdjustments:[]).concat([{by:session.name,at:now,reason:'checked',changes:{}}])};
    tx.update(ref,p);
    return p;
  });
  const m=_pindMemPatch(slipId,patch);
  await _pindLog('Payslip checked',((m&&m.employeeName)||slipId)+' · '+((m&&(_payDocPeriod(m)||{}).label)||''));
  return{ok:true,code:'ok',message:'Checked.',id:slipId,rev:patch.rev,status:'approved'};
}
async function pindUnapprove(slipId,opts){
  try{return await _pindUnapprove(slipId,opts||{});}
  catch(e){return _pindFail(e);}
}
async function _pindUnapprove(slipId,opts){
  if(!_pindCanManage())return _pindNo('forbidden','Owners and Mustafa only.');
  if(_pindOffline())return _pindNo('offline','You are offline. A payslip can only be changed with a connection.');
  const ref=doc(db,'payslips',slipId);
  const patch=await runTransaction(hdb,async tx=>{
    const sn=await tx.get(ref);
    if(!sn.exists())throw _pindErr('missing','This payslip no longer exists. Reload the page.');
    const live=sn.data();
    if(live.status==='paid')throw _pindErr('already-paid','This payslip is already paid.');
    if(live.status!=='approved')throw _pindErr('not-approved','This payslip is not approved.');
    const rev=Number(live.rev)||0;
    if(opts.expectedRev!==undefined&&opts.expectedRev!==null&&Number(opts.expectedRev)!==rev)throw _pindErr('stale','This payslip was changed since you opened it. Reload it and try again.');
    const now=Date.now();
    const p={status:'draft',approvedBy:null,approvedByName:null,approvedAt:null,rev:rev+1,updatedBy:session.u,updatedAt:now,
      manualAdjustments:(Array.isArray(live.manualAdjustments)?live.manualAdjustments:[]).concat([{by:session.name,at:now,reason:'unapproved',changes:{}}])};
    if(live.checkedBy)_pindClearCheck(p,now);
    tx.update(ref,p);
    return p;
  });
  const m=_pindMemPatch(slipId,patch);
  await _pindLog('Payslip unapproved',((m&&m.employeeName)||slipId)+' · '+((m&&(_payDocPeriod(m)||{}).label)||''));
  return{ok:true,code:'ok',message:'Back to a draft.',id:slipId,rev:patch.rev,status:'draft'};
}

/* Phase C (mark paid, called from js/hrm.js _payMarkPaidTx): which payslips of this person decide the carry-in of `period`? Every payslip of theirs (any status) this page knows about,
   or the server list just read, that ends BEFORE the period starts and is not older than the newest paid one the server list holds,
   plus (the ids are deterministic) the period right before this one in each pay cycle. They are re-read inside the payment's
   transaction, so a payslip paid by another tab between the read and the commit still counts. Older paid payslips are never changed
   (a paid payslip is immutable), so the server read stands for them. */
function pindCarryCandidateIds(empId,period,slipId,paid){
  const ids=new Set();
  const start=period&&period.periodStart;
  if(typeof ppolCarryIn!=='function'||typeof start!=='string')return[];
  const src=ppolCarryIn((paid||[]).filter(x=>x&&x.employeeId===empId&&x._id!==slipId),Object.assign({},period,{employeeId:empId}));
  const srcDoc=src.fromSlipId?(paid||[]).find(x=>x&&x._id===src.fromSlipId):null;
  const srcP=srcDoc?_payDocPeriod(srcDoc):null,floor=srcP?srcP.periodEnd:'';
  (paid||[]).concat(allPayslips||[]).forEach(x=>{
    if(!x||x.employeeId!==empId||x._id===slipId||!x._id)return;
    const xp=_payDocPeriod(x);
    if(xp&&xp.periodEnd<start&&xp.periodEnd>=floor)ids.add(x._id);
  });
  const dayBefore=_payAddDays(start,-1);
  Object.keys(HRM_PAY_CYCLES).forEach(c=>{
    const p=_payPeriodOf(c,dayBefore);
    if(p&&p.periodEnd<start){const id=_paySlipId(_payRunId(p),empId);if(id!==slipId)ids.add(id);}
  });
  if(srcDoc)ids.add(srcDoc._id);
  ids.delete(slipId);
  return Array.from(ids);
}
/* The person's due periods that END BEFORE `period` and are not paid, from the plan over the paid payslips given: [{label,periodStart}], oldest
   first. A period with no payslip counts; one that is only covered by a paid period of another cycle does not (the plan says so). */
function _pindEarlierUnpaid(empId,period,paidList,empData,slipId){
  try{
    const base=allEmployees.find(e=>e&&e._id===empId);
    if(!base||typeof pcorePersonPlan!=='function')return null;       // cannot tell: the caller refuses ('unread'), never lets it through
    const emp=Object.assign({},base,empData||{},{_id:empId});
    const plan=pcorePersonPlan(_pindEmpFor(emp),paidList,_payTodayPkt(),_pindPol());
    return plan.periods.filter(r=>r&&r.period&&r.period.periodEnd<period.periodStart&&(r.state==='due'||r.state==='upcoming')).map(r=>({label:r.period.label,periodStart:r.period.periodStart}));
  }catch(_e){return null;}
}
/* Is anything in play that an out-of-order payment could take twice or lose? Yes when this payslip carries or is due a loan, advance or
   purchases amount (or is short on one), when the person still has a loan or advance balance, or when an earlier unpaid payslip this page
   holds withholds one. A person with none of those (nothing to deduct, no balance) is not blocked: whatever the order, no money is carried. */
function _pindInPlay(dd,empData,early,purPend){
  const n=v=>Math.round(Number(v)||0);
  const f=(k,x)=>(dd&&dd[k]&&typeof dd[k]==='object')?n(dd[k][x]):0;
  const car=(dd&&dd.carryIn&&typeof dd.carryIn==='object')?dd.carryIn:{};
  if(n(car.loan)>0||n(car.purchases)>0)return true;
  if(f('advance','due')>0||f('loan','due')>0||f('purchases','due')>0||f('loan','short')>0||f('purchases','short')>0)return true;
  // Phase D: a payslip that itemises purchases or credits, or pays a refund, is in play whatever it nets to (credits can cancel the due to 0)
  if(f('purchases','itemsTotal')>0||f('purchases','creditsTotal')>0||f('purchases','refund')>0)return true;
  if(empData&&(n(empData.loanBalance)>0||n(empData.advanceBalance)>0))return true;
  // Phase D: purchases the person has on record that no payslip has billed (or credits not applied yet) are owed like a balance is: an EARLIER
  // period not paid yet could still itemise them, and its shortfall could then be carried by nothing (found by the fuzz: the later period was
  // paid first while it had listed none of them)
  if(purPend&&n(purPend.pending)>0)return true;
  return(Array.isArray(allPayslips)?allPayslips:[]).some(x=>{
    if(!x||x.status==='paid')return false;
    const p=_payDocPeriod(x);
    if(!p||!early.some(e=>e.periodStart===p.periodStart))return false;
    const d=x.deductionDetail;
    return n(x.advanceDeduction)>0||n(x.loanDeduction)>0||n(x.purchasingDeduction)>0||(d&&typeof d==='object'&&(['advance','loan','purchases'].some(k=>d[k]&&typeof d[k]==='object'&&(n(d[k].due)>0||n(d[k].short)>0))||(d.purchases&&typeof d.purchases==='object'&&(n(d.purchases.itemsTotal)>0||n(d.purchases.creditsTotal)>0||n(d.purchases.refund)>0))));
  });
}
/* The carry-in a Phase C payslip would have if it were made NOW, against the one it holds. null = fine (not a Phase C payslip, or the
   same two figures); else {code,message,short}: 'earlier-unpaid' or 'carry-changed'. `paid` is the server list read before the transaction, `carrySnaps` the live copies. */
function pindCarryProblem(live,slipId,empId,period,paid,carrySnaps,empData,purPend){
  const dd=live&&live.deductionDetail;
  if(!dd||typeof dd!=='object'||!Array.isArray(dd.order)||typeof ppolCarryIn!=='function')return null;   // Phase B and older: as it always was
  const liveById={};
  (carrySnaps||[]).forEach(sn=>{if(sn&&sn.exists())liveById[sn.id]={...sn.data(),_id:sn.id};});
  const seen=new Set(Object.keys(liveById));
  // the paid list as the server had it, with every re-read payslip replaced by its live state (one that is no longer paid drops out)
  const list=(paid||[]).filter(x=>x&&x.employeeId===empId&&x._id!==slipId&&!seen.has(x._id)).concat(
    Object.keys(liveById).map(k=>liveById[k]).filter(x=>x.employeeId===empId&&x.status==='paid'));
  // Paying a period while an EARLIER one is still unpaid collects the same carried shortfall twice (both carry it, and the later one
  // paid first never sees what the earlier one leaves) or loses the earlier one's shortfall. Refused, unless nothing at all is in play
  // (see _pindInPlay). The earlier periods are the person's due periods as the plan lists them from the paid payslips just read, so a
  // period with no payslip yet counts too. Checked first: it is the cause, a changed carry only the symptom.
  const early=_pindEarlierUnpaid(empId,period,list,empData,slipId);
  if(early===null)return{
    code:'unread',
    message:((live&&live.employeeName)||'This person')+"'s earlier periods could not be checked (the employee record or the pay calendar could not be read on this page). Nothing was paid. Reload the page and try again.",
    short:'earlier periods could not be checked — reload and try again'
  };
  if(early.length&&_pindInPlay(dd,empData,early,purPend)){
    const first=early[0],more=early.length>1?' (and '+(early.length-1)+' more)':'';
    const how=(typeof _canProcessPayroll==='function'&&_canProcessPayroll())?'Pay '+first.label+' first (or record it as paid)':'Pay '+first.label+' first, or ask an owner to record it as paid';
    return{
      code:'earlier-unpaid',
      message:((live&&live.employeeName)||'This person')+"'s "+first.label+' is not paid yet'+more+'. This payslip carries loan or advance money that the earlier period also counts, so paying it first would take the same money twice or lose an earlier shortfall. Nothing was paid. '+how+', then come back to this one.',
      short:first.label+' is not paid yet — pay the earlier period first'
    };
  }
  const now=ppolCarryIn(list,Object.assign({},period,{employeeId:empId}));
  const was=dd.carryIn&&typeof dd.carryIn==='object'?dd.carryIn:{};
  const wl=Math.max(0,Math.round(Number(was.loan)||0)),wp=Math.max(0,Math.round(Number(was.purchases)||0));
  if(wl===now.loan&&wp===now.purchases)return null;
  const f=n=>_hrmFmtPKR(n);
  return{
    code:'carry-changed',
    message:'What this payslip carries from an earlier payslip is out of date: it says loan '+f(wl)+' and purchases '+f(wp)+', but the last paid payslip before it now leaves loan '+f(now.loan)+' and purchases '+f(now.purchases)+' unpaid. Nothing was paid. Open the payslip, set it back to a draft, recalculate it and approve it again (an earlier period should be paid first).',
    short:'carried amount changed — set it back to a draft, recalculate and approve again'
  };
}
// ── mark paid ───────────────────────────────────────────────────────────────────────────────────────────────────────────
// The payment itself (no activity row, no toast): used by pindMarkPaid and by pindPaySelected.
async function _pindPayCore(slipId,opts){
  if(!_pindCanManage())return _pindNo('forbidden','Owners and Mustafa only.');
  const mem=allPayslips.find(s=>s&&s._id===slipId);
  if(!mem)return _pindNo('missing','Payslip not found. Reload the page.');
  if(mem.status==='paid')return _pindNo('already-paid','Already paid.');
  const v=pcoreValidatePaid({paidOn:opts.paidOn,handedOverBy:opts.handedOverBy},mem,_payTodayPkt());
  if(!v.ok)return _pindNo(v.code,v.message);
  if(_pindBusy.has(slipId))return _pindNo('busy','This payslip is being paid right now.');
  _pindBusy.add(slipId);
  try{
    const r=await _payMarkPaidTx(slipId,{requireApproved:true,paidOn:v.paidOn,handedOverBy:v.handedOverBy,skipVariable:!!opts.skipVariable,paidWithoutCheckReason:opts.paidWithoutCheckReason});
    return{ok:true,code:'ok',message:'Paid.',id:slipId,slip:r.slip,result:r,notes:(typeof _payResultNotes==='function'?_payResultNotes(r):[])};
  }catch(e){
    if(e&&e.code)return _pindNo(e.code,e.message,{short:e.short});
    return _pindFail(e);
  }finally{_pindBusy.delete(slipId);}
}
async function pindMarkPaid(slipId,opts){
  try{
    opts=opts||{};
    const r=await _pindPayCore(slipId,opts);
    if(r.ok){
      const s=r.slip||{};
      await _pindLog('Payslip paid',(s.employeeName||slipId)+' · '+_hrmFmtPKR(s.netPayable));
      if(s.paidWithoutCheck===true)await _pindLog('Payslip paid without check',(s.employeeName||slipId)+' · '+(s.paidWithoutCheckReason||''));
    }
    return r;
  }catch(e){return _pindFail(e);}
}

// The person's earliest DUE period and its draft/approved payslip, from this page's data (a payment re-checks everything on the server).
function _pindEarliestDue(empId){
  const emp=allEmployees.find(e=>e&&e._id===empId);
  if(!emp)return{emp:null};
  const plan=pcorePersonPlan(_pindEmpFor(emp),_pindSlipsBy()[empId]||[],_payTodayPkt(),_pindPol());
  const row=plan.periods.find(r=>r.state==='due')||null;
  return{emp,plan,row};
}
// Check the approved, unchecked payslips of the chosen people (afnan/ammar). Each one is its own transaction (pindCheck); the ones that cannot be checked are named.
async function pindCheckSelected(rows){
  try{
    const out={ok:true,code:'ok',checked:[],skipped:[],failed:[]};
    if(!_pindCanCheck())return Object.assign(out,{ok:false,code:'forbidden',message:'Only Afnan or Ammar can check a payslip.'});
    const ids=[];
    (Array.isArray(rows)?rows:[]).forEach(r=>{const id=typeof r==='string'?r:(r&&(r.employeeId||r.id));if(id&&ids.indexOf(id)<0)ids.push(id);});
    for(const empId of ids){
      const found=_pindEarliestDue(empId);
      const name=(found.emp&&found.emp.name)||empId;
      const skip=(reason,code,slipId)=>out.skipped.push({id:slipId||empId,employeeId:empId,name,reason,code});
      const slip=found.row&&found.row.slip;
      if(!slip){skip('no payslip yet','no-slip');continue;}
      if(slip.status!=='approved'){skip('not approved yet','not-approved',slip._id);continue;}
      if(slip.checkedBy){skip('already checked','already-checked',slip._id);continue;}
      const r=await pindCheck(slip._id,{seen:{netPayable:slip.netPayable}});
      if(r.ok)out.checked.push({id:slip._id,employeeId:empId,name});
      else if(r.code==='same-person'||r.code==='already-checked'||r.code==='changed'||r.code==='stale'||r.code==='already-paid'||r.code==='not-approved')skip(r.message,r.code,slip._id);
      else out.failed.push({id:slip._id,employeeId:empId,name,code:r.code,message:r.message});
    }
    const parts=[out.checked.length+' checked'];
    const left=out.skipped.concat(out.failed);
    if(left.length)parts.push(left.length+' skipped: '+left.map(x=>x.name+' ('+(x.reason||x.message||x.code)+')').join('; '));
    out.message=parts.join(' · ');
    _pindToast(out.message,_pindBulkKind(out.checked.length,left.length,0));
    return out;
  }catch(e){return Object.assign(_pindFail(e),{checked:[],skipped:[],failed:[]});}
}
async function pindPaySelected(rows,opts){
  try{
    opts=opts||{};
    const out={ok:true,code:'ok',paid:[],skipped:[],failed:[]};
    if(!_pindCanManage())return Object.assign(out,{ok:false,code:'forbidden',message:'Owners and Mustafa only.'});
    // the two typed values that do not depend on a payslip are checked once, up front
    const pre=pcoreValidatePaid({paidOn:opts.paidOn,handedOverBy:opts.handedOverBy},null,_payTodayPkt());
    if(!pre.ok)return Object.assign(out,{ok:false,code:pre.code,message:pre.message});
    const ids=[];
    (Array.isArray(rows)?rows:[]).forEach(r=>{const id=typeof r==='string'?r:(r&&(r.employeeId||r.id));if(id&&ids.indexOf(id)<0)ids.push(id);});
    for(const empId of ids){
      const found=_pindEarliestDue(empId);
      const name=(found.emp&&found.emp.name)||empId;
      const skip=(reason,code,slipId)=>out.skipped.push({id:slipId||empId,employeeId:empId,name,reason,code});
      if(!found.emp){skip('employee not found','missing');continue;}
      if(!found.plan.payable){skip('not payable ('+(PIND_NOT_PAYABLE[found.plan.reason]||found.plan.reason)+')','not-payable');continue;}
      if(!found.row){skip('nothing is due','not-due');continue;}
      const slip=found.row.slip;
      if(!slip){skip('no payslip yet for '+found.row.period.label+' — open it, save and approve it','no-slip');continue;}
      if(slip.status!=='approved'){skip('not approved yet for '+found.row.period.label,'not-approved',slip._id);continue;}
      {const g=_payCheckGate(slip,opts.paidWithoutCheckReason);if(g){skip(g.short,g.code,slip._id);continue;}}      // second check: not checked (or the net moved since) is paid only with the shared reason
      const r=await _pindPayCore(slip._id,{paidOn:pre.paidOn,handedOverBy:pre.handedOverBy,skipVariable:true,paidWithoutCheckReason:opts.paidWithoutCheckReason});
      if(r.ok)out.paid.push({id:slip._id,employeeId:empId,name,net:(r.slip&&r.slip.netPayable)||0,notes:r.notes||[],withoutCheck:!!(r.slip&&r.slip.paidWithoutCheck)});
      else if(r.code==='already-paid'||r.code==='overlap'||r.code==='variable'||r.code==='balance-changed'||r.code==='carry-changed'||r.code==='earlier-unpaid'||r.code==='loan-changed'||r.code==='paid-before-period'||r.code==='busy'||r.code==='not-approved'||r.code==='not-checked')
        skip(r.code==='variable'?'loan installment not entered':r.code==='busy'?'already being paid':(r.short||r.message),r.code,slip._id);
      else out.failed.push({id:slip._id,employeeId:empId,name,code:r.code,message:r.message});
    }
    const netPaid=out.paid.reduce((a,x)=>a+x.net,0);
    for(const x of out.paid)if(x.withoutCheck)await _pindLog('Payslip paid without check',x.name+' · '+(_payNoCheckReason(opts.paidWithoutCheckReason)||''));
    if(out.paid.length)await _pindLog('Payroll paid',out.paid.length+' payslip'+(out.paid.length===1?'':'s')+' · '+_hrmFmtPKR(netPaid)+' net');
    const parts=[out.paid.length+' paid · '+_hrmFmtPKR(netPaid)];
    const left=out.skipped.concat(out.failed);
    if(left.length)parts.push(left.length+' not paid: '+left.map(x=>x.name+' ('+(x.reason||x.message||x.code)+')').join('; '));
    const noted=out.paid.filter(x=>x.notes&&x.notes.length);
    if(noted.length)parts.push('paid, but check: '+noted.map(x=>x.name+' ('+x.notes.join('; ')+')').join('; '));
    out.message=parts.join(' · ');
    _pindToast(out.message,_pindBulkKind(out.paid.length,left.length,noted.length));
    return out;
  }catch(e){return Object.assign(_pindFail(e),{paid:[],skipped:[],failed:[]});}
}

// ── the "N of M paid through <date>" strip ──────────────────────────────────────────────────────────────────────────────
function _pindStripRefDay(){
  const def=pcorePrevMonthEnd(_payTodayPkt());
  return(_pindStripDay&&!isNaN(_payDayNum(_pindStripDay)))?_pindStripDay:def;
}
function pindStripHTML(){
  if(typeof pcoreStripCounts!=='function')return'';
  const ref=_pindStripRefDay();
  const dateInput='<label class="pind-strip-date">Judged at <input type="date" id="pind-strip-day" value="'+_hrmEsc(ref)+'" onchange="window.pindStripSet(this.value)" aria-label="Paid through date"></label>';
  let text;
  if(typeof payslipsLoadError!=='undefined'&&payslipsLoadError){
    text='<span class="pind-strip-text pind-strip-bad" role="alert">Payslips could not be read</span>';
  }else if(typeof hrmDataLoaded!=='undefined'&&!hrmDataLoaded){
    text='<span class="pind-strip-text pind-strip-bad" role="alert">The employee list has not loaded</span>';
  }else{
    const c=pcoreStripCounts(_pindEmps(),_pindSlipsBy(),ref,_pindPol());
    const cache=(typeof payslipsFromCache!=='undefined'&&payslipsFromCache)?' <span class="pind-strip-cache">(offline copy)</span>':'';
    text='<span class="pind-strip-text"><b>'+c.n+'</b> of <b>'+c.m+'</b> paid through <b>'+_hrmEsc(_pindDayLabel(ref))+'</b>'+cache+'</span>';
  }
  return'<div class="pind-strip">'+text+dateInput+'</div>';
}
function pindStripRepaint(){
  try{
    const h=document.getElementById('payroll-pt-strip');
    if(h)h.innerHTML=pindStripHTML();
    return!!h;
  }catch(_e){return false;}
}
if(typeof window!=='undefined'){
  window.pindStripSet=function(v){
    _pindStripDay=(typeof v==='string'&&!isNaN(_payDayNum(v)))?v:'';
    pindStripRepaint();
    try{const i=document.getElementById('pind-strip-day');if(i&&i.focus)i.focus();}catch(_e){}
  };
}

// ── DOM helpers ─────────────────────────────────────────────────────────────────────────────────────────────────────────
function _pindEl(tag,cls,text,attrs){
  const n=document.createElement(tag);
  if(cls)n.className=cls;
  if(text!==undefined&&text!==null)n.textContent=String(text);
  if(attrs)Object.keys(attrs).forEach(k=>n.setAttribute(k,attrs[k]));
  return n;
}
function _pindClear(host){host.textContent='';}
function _pindBanner(kind,text){const b=_pindEl('div','pind-banner pind-banner-'+kind,text);b.setAttribute('role',kind==='error'?'alert':'status');return b;}
function _pindOpenSlip(slipId,employeeId,periodStart){
  const f=(typeof pslipOpen==='function')?pslipOpen:((typeof window!=='undefined'&&typeof window.pslipOpen==='function')?window.pslipOpen:null);
  if(!f){_pindToast('The payslip screen is not available.',true);return;}
  f({slipId:slipId||'',employeeId,periodStart:periodStart||''});
}
function _pindLoadProblem(host){
  if(!_pindCanView()){host.appendChild(_pindEl('div','empty','Payroll is restricted to Afnan, Ammar and Mustafa.'));return true;}
  if(typeof hrmDataLoaded!=='undefined'&&!hrmDataLoaded){host.appendChild(_pindEl('div','empty','The employee list has not loaded yet. Reload the page.'));return true;}
  if(typeof payslipsLoadError!=='undefined'&&payslipsLoadError){
    host.appendChild(_pindBanner('error','Payslips could not be read ('+payslipsLoadError+'). Nothing can be shown as due or paid until they load — reload the page.'));
    return true;
  }
  return false;
}
function _pindRepaint(){
  pindStripRepaint();
  if(_pindLast&&_pindLast.host){
    const f=_pindLast.kind==='due'?pindRenderDue:pindRenderStaff;
    try{f(_pindLast.host);}catch(_e){}
  }
}

// ── the Due tab ─────────────────────────────────────────────────────────────────────────────────────────────────────────
function _pindDueRows(){
  const today=_payTodayPkt(),pol=_pindPol(),by=_pindSlipsBy(),rows=[];
  allEmployees.forEach(e=>{
    if(!e||e.status==='inactive')return;
    const plan=pcorePersonPlan(_pindEmpFor(e),by[e._id]||[],today,pol);
    if(!plan.payable||plan.dueCount<1)return;
    const row=plan.periods.find(r=>r.state==='due');
    rows.push({emp:e,plan,row,more:plan.dueCount-1});
  });
  rows.sort((a,b)=>(a.row.payDay<b.row.payDay?-1:a.row.payDay>b.row.payDay?1:0)||String(a.emp.name||'').localeCompare(String(b.emp.name||'')));
  return rows;
}
// The name search (js/hrm.js paySearch*: ONE box and ONE match rule for every Payroll tab). Without hrm.js' helpers everyone is shown.
function _pindMatch(emp){return typeof paySearchMatch!=='function'||paySearchMatch(emp&&emp.name,emp&&emp.username);}
function _pindSearchOn(){return typeof paySearchActive==='function'&&paySearchActive();}
function _pindNoMatchEl(){return _pindEl('div','pind-nomatch',typeof paySearchNoMatchText==='function'?paySearchNoMatchText():'No one matches',{role:'status'});}
async function pindRenderDue(host){
  if(!host)return;
  _pindLast={kind:'due',host};
  const focusMark=typeof paySearchFocusMark==='function'?paySearchFocusMark():null;
  _pindClear(host);
  if(_pindLoadProblem(host))return;
  const wrap=_pindEl('div','pind-wrap');
  host.appendChild(wrap);
  if(typeof payslipsFromCache!=='undefined'&&payslipsFromCache)wrap.appendChild(_pindBanner('warn','These payslips are an offline copy — a recent payment may be missing. Payments are checked against the server again before anything is paid.'));
  const rows=_pindDueRows();
  const live=new Set(rows.map(r=>r.emp._id));
  _pindSel.forEach(id=>{if(!live.has(id))_pindSel.delete(id);});
  const summary=_pindEl('div','pind-summary',null,{role:'status'});
  wrap.appendChild(summary);
  if(!rows.length){summary.textContent='Nobody has pay due right now.';return;}
  const canPay=_pindCanManage();
  if(typeof paySearchBox==='function'){wrap.appendChild(paySearchBox(()=>paint()));}
  const bar=_pindEl('div','pind-bar');
  const selApproved=_pindEl('button','pind-btn pind-btn-quiet','Select approved',{type:'button',id:'pind-select-approved'});
  const payBtn=_pindEl('button','pind-btn pind-btn-primary','Pay selected',{type:'button',id:'pind-pay-selected'});
  const canCheck=_pindCanCheck();
  const checkBtn=_pindEl('button','pind-btn','Check selected',{type:'button',id:'pind-check-selected'});      // afnan/ammar only
  const needsCheck=r=>!!(r.row.slip&&r.row.slip.status==='approved'&&!r.row.slip.checkedBy);
  const form=_pindEl('div','pind-form',null,{id:'pind-pay-form'});
  let vis=rows;                                        // the rows on screen right now: Select approved and Pay selected act on THESE and nothing else
  const sync=()=>{
    const n=_pindSel.size;
    payBtn.textContent='Pay selected'+(n?' ('+n+')':'');
    if(!canPay||!n)payBtn.setAttribute('disabled','disabled');else payBtn.removeAttribute('disabled');
    const nc=vis.filter(r=>_pindSel.has(r.emp._id)&&needsCheck(r)).length;
    checkBtn.textContent='Check selected ('+nc+')';
    if(!nc)checkBtn.setAttribute('disabled','disabled');else checkBtn.removeAttribute('disabled');
  };
  if(canPay){bar.appendChild(selApproved);if(canCheck)bar.appendChild(checkBtn);bar.appendChild(payBtn);}
  wrap.appendChild(bar);
  wrap.appendChild(form);
  const listHost=_pindEl('div','pind-listhost');
  wrap.appendChild(listHost);
  // Paint the list and the count line for the current search text. MONEY SAFETY: a ticked row that the search hides is UNTICKED here, so the
  // selection is always a subset of what is on screen; the pay form (which named the old selection) is closed.
  function paint(){
    vis=rows.filter(r=>_pindMatch(r.emp));
    const shown=new Set(vis.map(r=>r.emp._id));
    let dropped=false;
    _pindSel.forEach(id=>{if(!shown.has(id)){_pindSel.delete(id);dropped=true;}});
    if(dropped)_pindClear(form);
    summary.textContent=_pindSearchOn()?paySearchCount(vis.length,rows.length):(rows.length+' '+(rows.length===1?'person has':'people have')+' pay due.');
    _pindClear(listHost);
    if(!vis.length){listHost.appendChild(_pindNoMatchEl());sync();return;}
    const list=_pindEl('div','pind-list',null,{role:'table','aria-label':'People with pay due'});
    const head=_pindEl('div','pind-row pind-head',null,{role:'row'});
    ['','Person','Cycle','Period','Pay day','Payslip',''].forEach((t,i)=>head.appendChild(_pindEl('div','pind-c pind-c-'+['check','person','cycle','period','payday','state','open'][i],t,{role:'columnheader'})));
    list.appendChild(head);
    vis.forEach(r=>{
      const id=r.emp._id,slip=r.row.slip;
      const tr=_pindEl('div','pind-row',null,{role:'row','data-emp':id});
      const cb=_pindEl('input','pind-check',null,{type:'checkbox','aria-label':'Select '+(r.emp.name||id)});
      if(!canPay)cb.setAttribute('disabled','disabled');
      if(_pindSel.has(id))cb.checked=true;
      cb.addEventListener('change',()=>{if(cb.checked)_pindSel.add(id);else _pindSel.delete(id);_pindClear(form);sync();});   // a pay form that named the old selection is closed
      const c0=_pindEl('div','pind-c pind-c-check');c0.appendChild(cb);tr.appendChild(c0);
      tr.appendChild(_pindEl('div','pind-c pind-c-person pind-person',r.emp.name||id));
      tr.appendChild(_pindEl('div','pind-c pind-c-cycle',HRM_PAY_CYCLES[r.plan.cycle]?HRM_PAY_CYCLES[r.plan.cycle].label:r.plan.cycle));
      const pc=_pindEl('div','pind-c pind-c-period');
      pc.appendChild(_pindEl('span','pind-period',r.row.period.label));
      const refTxt=pindPieceRefNote(r.emp);                                    // Phase E: "reference income out of date (PKR X now)" for a piece person
      if(refTxt)pc.appendChild(_pindEl('span','pind-more pind-ref',refTxt));
      if(r.more>0)pc.appendChild(_pindEl('span','pind-more','+'+r.more+(r.plan.truncated?' or more':'')+' more due'));
      else if(r.plan.truncated)pc.appendChild(_pindEl('span','pind-more','long history: not every period is listed'));
      tr.appendChild(pc);
      const dc=_pindEl('div','pind-c pind-c-payday');
      dc.appendChild(_pindEl('span','pind-payday',_pindDayLabel(r.row.payDay)));
      if(r.row.overdue)dc.appendChild(_pindEl('span','pind-overdue','overdue'));
      tr.appendChild(dc);
      const st=slip?(slip.status==='approved'?'approved':'draft'):'none';
      const sc=_pindEl('div','pind-c pind-c-state');
      sc.appendChild(_pindEl('span','pind-chip pind-chip-'+st,st==='none'?'No payslip yet':st==='draft'?'Draft':'Approved'));
      if(st==='approved'){                                   // second check: an outlined tag beside the chip, not another chip colour
        if(slip.checkedBy)sc.appendChild(_pindEl('span','pind-tag pind-tag-checked','Checked by '+(slip.checkedByName||slip.checkedBy)));
        else sc.appendChild(_pindEl('span','pind-tag pind-tag-wait','Waiting for check'));
      }
      tr.appendChild(sc);
      const oc=_pindEl('div','pind-c pind-c-open');
      const ob=_pindEl('button','pind-btn','Open',{type:'button'});
      ob.addEventListener('click',()=>_pindOpenSlip(slip?slip._id:'',id,r.row.period.periodStart));
      oc.appendChild(ob);tr.appendChild(oc);
      list.appendChild(tr);
    });
    listHost.appendChild(list);
    sync();
  }
  selApproved.addEventListener('click',()=>{
    // only the rows on screen: a row the search hides is never selected
    _pindSel.clear();_pindClear(form);
    vis.forEach(r=>{if(r.row.slip&&r.row.slip.status==='approved')_pindSel.add(r.emp._id);});
    paint();
  });
  payBtn.addEventListener('click',()=>_pindOpenPayForm(form,vis));
  checkBtn.addEventListener('click',async()=>{
    const chosen=vis.filter(r=>_pindSel.has(r.emp._id)&&needsCheck(r));
    if(!chosen.length)return;
    checkBtn.setAttribute('disabled','disabled');
    const res=await pindCheckSelected(chosen.map(r=>({employeeId:r.emp._id})));
    // untick what was checked; the skipped ones stay ticked so the person sees what is left (same rule as Pay selected)
    if(res&&res.checked)res.checked.forEach(x=>_pindSel.delete(x.employeeId));
    _pindRepaint();
  });
  paint();
  if(typeof paySearchRefocus==='function')paySearchRefocus(focusMark);
}
// The confirm step of a bulk pay that holds unchecked slips. Resolves a reason (pay all, flag the unchecked), '' (pay only the checked ones) or null (cancel).
function _pindAskNoCheck(form,nUn,nAppr){
  return new Promise(resolve=>{
    const box=_pindEl('div','pind-confirm',null,{id:'pind-nocheck',role:'alertdialog','aria-label':'Pay unchecked payslips'});
    box.appendChild(_pindEl('div','pind-confirm-text',nUn+' of '+nAppr+' are not checked. Pay them anyway?',{id:'pind-nocheck-text'}));
    const lab=_pindEl('label','pind-field','Reason for paying without a check');
    const inp=_pindEl('input','pind-input',null,{type:'text',id:'pind-nocheck-reason',maxlength:'200',placeholder:'Why these are paid now'});
    lab.appendChild(inp);box.appendChild(lab);
    const yes=_pindEl('button','pind-btn pind-btn-primary','Pay them anyway',{type:'button',id:'pind-nocheck-yes'});
    const only=_pindEl('button','pind-btn','Pay only the checked ones',{type:'button',id:'pind-nocheck-only'});
    const no=_pindEl('button','pind-btn pind-btn-quiet','Cancel',{type:'button',id:'pind-nocheck-cancel'});
    const done=v=>{if(box.parentNode)box.parentNode.removeChild(box);resolve(v);};
    const okR=()=>typeof _payNoCheckReason==='function'&&!!_payNoCheckReason(inp.value);
    const upd=()=>{if(okR())yes.removeAttribute('disabled');else yes.setAttribute('disabled','disabled');};
    inp.addEventListener('input',upd);upd();
    yes.addEventListener('click',()=>{if(okR())done(_payNoCheckReason(inp.value));});
    only.addEventListener('click',()=>done(''));
    no.addEventListener('click',()=>done(null));
    const acts=_pindEl('div','pind-form-actions');acts.appendChild(yes);if(nAppr-nUn>0)acts.appendChild(only);acts.appendChild(no);
    box.appendChild(acts);form.appendChild(box);
    try{if(box.scrollIntoView)box.scrollIntoView({block:'center'});inp.focus();}catch(_e){}
  });
}
function _pindOpenPayForm(form,rows){
  _pindClear(form);
  const chosen=rows.filter(r=>_pindSel.has(r.emp._id));
  if(!chosen.length){_pindToast('Tick the people you want to pay first.',true);return;}
  const approved=chosen.filter(r=>r.row.slip&&r.row.slip.status==='approved').length;
  form.appendChild(_pindEl('div','pind-form-title','Pay '+chosen.length+' selected — '+approved+' approved payslip'+(approved===1?'':'s')+' will be paid; the rest are skipped and named.'));
  const f1=_pindEl('label','pind-field','Paid on');
  const d=_pindEl('input','pind-input',null,{type:'date',id:'pind-paid-on',max:_payTodayPkt()});d.value=_payTodayPkt();f1.appendChild(d);
  const f2=_pindEl('label','pind-field','Handed over by');
  const h=_pindEl('input','pind-input',null,{type:'text',id:'pind-handed-by',maxlength:'60'});h.value=(typeof session!=='undefined'&&session&&session.name)||'';f2.appendChild(h);
  const msg=_pindEl('div','pind-form-msg',null,{role:'status'});
  const go=_pindEl('button','pind-btn pind-btn-primary','Pay now',{type:'button',id:'pind-pay-go'});
  const no=_pindEl('button','pind-btn pind-btn-quiet','Cancel',{type:'button'});
  no.addEventListener('click',()=>_pindClear(form));
  go.addEventListener('click',async()=>{
    const chk=pcoreValidatePaid({paidOn:d.value,handedOverBy:h.value},null,_payTodayPkt());
    if(!chk.ok){msg.textContent=chk.message;return;}
    // Unchecked approved slips are no longer skipped in silence: ONE confirm step, one shared reason (same rule as the portal).
    const apprRows=chosen.filter(r=>r.row.slip&&r.row.slip.status==='approved');
    const nUn=typeof _payUnchecked==='function'?apprRows.filter(r=>_payUnchecked(r.row.slip)).length:0;      // typeof-guarded like the other hrm.js hooks
    let reason;
    if(nUn>0){
      go.setAttribute('disabled','disabled');
      const ans=await _pindAskNoCheck(form,nUn,apprRows.length);
      go.removeAttribute('disabled');
      if(ans===null)return;                                  // Cancel on the confirm step: nothing paid, form stays open
      reason=ans;                                            // '' = pay only the checked ones, a reason = pay all and flag the unchecked
    }
    go.setAttribute('disabled','disabled');msg.textContent='Paying…';
    const res=await pindPaySelected(chosen.map(r=>({employeeId:r.emp._id})),{paidOn:chk.paidOn,handedOverBy:chk.handedOverBy,paidWithoutCheckReason:reason||undefined});
    if(!res.ok){msg.textContent=res.message||'Could not pay.';go.removeAttribute('disabled');return;}
    res.paid.forEach(x=>_pindSel.delete(x.employeeId));    // paid rows are unticked; skipped ones stay ticked so the person sees what is left
    _pindRepaint();
    // the result stays on screen after the repaint
    const host=_pindLast&&_pindLast.host;
    if(host){
      const w=host.firstChild;
      if(w&&w.insertBefore&&w.firstChild){w.insertBefore(_pindBanner(res.skipped.length||res.failed.length?'warn':'ok',res.message),w.firstChild);}
      else if(w)w.appendChild(_pindBanner('ok',res.message));
    }
  });
  const acts=_pindEl('div','pind-form-actions');acts.appendChild(go);acts.appendChild(no);
  form.appendChild(f1);form.appendChild(f2);form.appendChild(msg);form.appendChild(acts);
}

// ── the All staff tab ───────────────────────────────────────────────────────────────────────────────────────────────────
async function pindRenderStaff(host){
  if(!host)return;
  _pindLast={kind:'staff',host};
  const focusMark=typeof paySearchFocusMark==='function'?paySearchFocusMark():null;
  _pindClear(host);
  if(_pindLoadProblem(host))return;
  const wrap=_pindEl('div','pind-wrap');
  host.appendChild(wrap);
  if(typeof payslipsFromCache!=='undefined'&&payslipsFromCache)wrap.appendChild(_pindBanner('warn','These payslips are an offline copy — a recent payment may be missing.'));
  const today=_payTodayPkt(),pol=_pindPol(),by=_pindSlipsBy();
  const emps=allEmployees.filter(e=>e&&e.status!=='inactive').slice().sort((a,b)=>String(a.name||'').localeCompare(String(b.name||'')));
  const summary=_pindEl('div','pind-summary',null,{role:'status'});
  wrap.appendChild(summary);
  if(!emps.length){summary.textContent='0 active people.';return;}
  if(typeof paySearchBox==='function')wrap.appendChild(paySearchBox(()=>paint()));
  const listHost=_pindEl('div','pind-listhost');
  wrap.appendChild(listHost);
  // the list and the count line for the current search text (the only part that repaints while typing)
  function paint(){
    const vis=emps.filter(_pindMatch);
    summary.textContent=_pindSearchOn()?paySearchCount(vis.length,emps.length):(emps.length+' active '+(emps.length===1?'person':'people')+'.');
    _pindClear(listHost);
    if(!vis.length){listHost.appendChild(_pindNoMatchEl());return;}
    const list=_pindEl('div','pind-list',null,{role:'table','aria-label':'All staff'});
    const head=_pindEl('div','pind-row pind-head',null,{role:'row'});
    ['Person','Cycle','Pay type','Can be paid','Paid through','Gaps','Next unpaid',''].forEach((t,i)=>head.appendChild(_pindEl('div','pind-c pind-c-'+['person','cycle','paytype','payable','through','gaps','next','open'][i],t,{role:'columnheader'})));
    list.appendChild(head);
    vis.forEach(e=>{
      const id=e._id,plan=pcorePersonPlan(_pindEmpFor(e),by[id]||[],today,pol);
      const tr=_pindEl('div','pind-row',null,{role:'row','data-emp':id});
      tr.appendChild(_pindEl('div','pind-c pind-c-person pind-person',e.name||id));
      tr.appendChild(_pindEl('div','pind-c pind-c-cycle',HRM_PAY_CYCLES[plan.cycle]?HRM_PAY_CYCLES[plan.cycle].label:plan.cycle));
      tr.appendChild(_pindEl('div','pind-c pind-c-paytype',e.payType==='piece'?'Piece rate':e.payType==='piecesimple'?'Piece rate (pieces × price)':'Fixed salary'));
      const pc=_pindEl('div','pind-c pind-c-payable');
      pc.appendChild(_pindEl('span','pind-chip '+(plan.payable?'pind-chip-ok':'pind-chip-no'),plan.payable?'Yes':(PIND_NOT_PAYABLE[plan.reason]||plan.reason)));
      tr.appendChild(pc);
      const through=plan.payable?(plan.paidThrough?_pindDayLabel(plan.paidThrough):'nothing paid since '+_pindDayLabel(plan.startDay)):'—';
      tr.appendChild(_pindEl('div','pind-c pind-c-through',through));
      tr.appendChild(_pindEl('div','pind-c pind-c-gaps',plan.payable?String(plan.gaps.length):'—'));
      const nc=_pindEl('div','pind-c pind-c-next');
      const nu=plan.nextUnpaid;
      if(!plan.payable)nc.textContent='—';
      else if(!nu)nc.textContent='all paid up';
      else{
        nc.appendChild(_pindEl('span','pind-period',nu.period.label));
        nc.appendChild(_pindEl('span','pind-chip pind-chip-'+(nu.state==='due'?'due':nu.state==='blocked'?'blocked':'upcoming'),nu.state==='due'?(nu.overdue?'Due · overdue':'Due'):nu.state==='blocked'?'Blocked':'Upcoming'));
        if(nu.slip)nc.appendChild(_pindEl('span','pind-chip pind-chip-'+(nu.slip.status==='approved'?'approved':'draft'),nu.slip.status==='approved'?'Approved':'Draft'));
        if(plan.truncated)nc.appendChild(_pindEl('span','pind-more','long history: the oldest and the newest unpaid periods are listed ('+plan.periods.length+' shown), not every one'));
      }
      tr.appendChild(nc);
      const oc=_pindEl('div','pind-c pind-c-open');
      if(plan.payable&&nu){
        const ob=_pindEl('button','pind-btn','Open',{type:'button'});
        ob.addEventListener('click',()=>_pindOpenSlip(nu.slip?nu.slip._id:'',id,nu.period.periodStart));
        oc.appendChild(ob);
      }
      tr.appendChild(oc);
      list.appendChild(tr);
    });
    listHost.appendChild(list);
  }
  paint();
  if(typeof paySearchRefocus==='function')paySearchRefocus(focusMark);
}


/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
   PHASE E (Dec 2026): PIECE PAY for the cutting masters. Everything Phase E adds to this file lives in THIS section (the few call sites
   in _pindSave / _pindApprove / the Due tab are one-line hooks, each marked "Phase E"). The counting and the money are js/piece-core.js
   (ppiece*) and js/payroll-core.js (pcoreComputeSlip with ctx.piece); this section READS (always from the SERVER) and CHECKS.
   Plan references (phaseE-plan.md): 2.4 piece_paid, 3.1 the core branch, 6.1 save and approve, 6.2 the mark-paid extension, 7 decisions E1..E14.

   THE PAY BASIS (E1, said loudly): the pieces of a gate pass are the `cutQty` typed on the FABRIC ISSUE, a plan at the time of issue, NOT the
   cut recorded on the PO. The PO's recorded cut is shown beside it on the line (passes[].actualCut) and changes no figure.

   WHAT A SAVE READS (all from the server; a failed read, or an answer the device could not prove came from the server, is 'unread' and nothing
   is written): the fabric gate passes, the rate card, every employee (the cutting master name map), every PO (cancelled ones are not paid;
   the recorded cut is shown), the piece_paid lock of each candidate pass and of this person. INSIDE THE TRANSACTION it reads the candidate
   passes, their locks, the rates used and the POs of the paid passes AGAIN (a transaction cannot query, so it re-reads the exact ids it
   worked from) and compares them with what it saw: anything that moved is 'stale' and nothing is written. A pass ADDED after the read is not
   on this payslip (it cannot be seen); it is listed on the next payslip as "added after the week was paid" (never paid automatically).

   MARK PAID: PIND_PIECE_EXT is registered on js/hrm.js' PAY_TX_EXT. Inside the SAME transaction as the payslip turning paid it re-reads every
   pass, every lock, every rate used, the POs and the employees, refuses (nothing written) when anything moved ('passes-changed') or a pass is
   already locked ('piece-already-paid'), and creates one piece_paid/{gpId} lock per pass. A pass can therefore be paid on ONE payslip, ever, even
   if its date or master is edited afterwards. The locks are written with tx.set from inside the extension's writes(): js/hrm.js applies an
   extension's writes as UPDATES, which cannot create a document (REQUEST for hrm.js: support {create:true} in the registry; until then this
   works because tx is the very transaction _payMarkPaidTx commits, and an extension that throws still aborts everything).
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════ */
const PIND_PIECE_MAX_PASSES=150;          // gate passes one payslip may pay (the mark-paid extension reads each of them again inside one transaction)
const PIND_PIECE_TEXT={
  'passes-changed':'A gate pass or a rate on this payslip was changed since it was made — set it back to a draft, recalculate and approve again. Nothing was paid.',
  'piece-already-paid':'A gate pass on this payslip was already paid on another payslip. Nothing was paid.',
  'piece-core-missing':'Piece pay could not be checked (js/piece-core.js is not loaded). Reload the page. Nothing was paid.'
};
/* THE PIECE RATE ENGINE SWITCH (owner, Dec 2026: OFF). While false no piece payslip is calculated, saved, approved or paid: pindPieceRead (every preview, save and
   approve) and the mark-paid extension refuse with 'piece-off' and the words below, so a piece person never gets a wrong or zero payslip silently. Nothing is
   deleted: rates, gate passes, piece_paid locks and old payslips stay as they are. Turn it back on by setting this to true (and bump sw.js CACHE_VERSION). */
var PIND_PIECE_ENGINE_ON=false;
const PIND_PIECE_OFF_TEXT='Piece rate is switched off, so no piece pay is calculated. Nothing was changed.';
function _pindPieceOwner(){return typeof _canProcessPayroll==='function'&&!!_canProcessPayroll();}
function _pindPieceReady(){
  return typeof ppieceEarnings==='function'&&typeof ppieceAliasMap==='function'&&typeof ppieceKey==='function'&&typeof ppieceDayOf==='function'
    &&typeof ppieceQty==='function'&&typeof ppiecePoKey==='function'&&typeof ppieceArticleKey==='function'&&typeof ppieceAliasEligible==='function'
    &&typeof ppieceSlipProblems==='function';
}
async function _pindSrvRows(ref,what){
  let snap;
  try{snap=await getDocs(ref);}
  catch(e){throw _pindErr('unread','Could not read '+what+' ('+((e&&e.message)||'read failed')+') — nothing was changed.');}
  if(!snap||!snap.metadata||snap.metadata.fromCache!==false)throw _pindErr('unread','Could not read '+what+" from the server (offline?) — nothing was changed. Try again once you're connected.");
  return snap.docs.map(d=>({...d.data(),_id:d.id}));
}
async function _pindSrvDoc(ref,what){
  let snap;
  try{snap=await getDoc(ref);}
  catch(e){throw _pindErr('unread','Could not read '+what+' ('+((e&&e.message)||'read failed')+') — nothing was changed.');}
  if(!snap||!snap.metadata||snap.metadata.fromCache!==false)throw _pindErr('unread','Could not read '+what+" from the server (offline?) — nothing was changed. Try again once you're connected.");
  return snap.exists()?{...snap.data(),_id:snap.id}:null;
}
// A gate pass as the counting wants it: its id IS its document id (the lock is keyed by it).
function _pindPassRow(data,id){return Object.assign({},data,{id:id,_id:id});}
function _pindPoTag(x){const k=ppiecePoKey(x);return k!==null?k:String(x==null?'':x).trim();}
// What the money of a pass depends on (its type, the master, the day, the pieces, the article, the PO): one string, '-' for a pass that is gone.
function _pindPassSig(gp){
  if(!gp||typeof gp!=='object')return'-';
  return JSON.stringify([gp.gpType,ppieceKey(gp.cutMaster),ppieceDayOf(gp),ppieceQty(gp).qty,ppieceArticleKey(gp.articleCode),_pindPoTag(gp.poId)]);
}
function _pindRateSig(r){return!r||typeof r!=='object'?'-':JSON.stringify([r.status,r.operation,ppieceArticleKey(r.articleCode),r.unit,r.ratePaisa,r.effectiveFrom]);}
// A recorded actual cut of a PO (shown beside the issue quantity; never money): ph-core's rule when loaded (basis 'cut'), else the sum of cutQty when cutAt is set.
function _pindPoActual(po){
  if(!po||typeof po!=='object')return null;
  if(typeof phPoUnits==='function'){
    try{const r=phPoUnits(po);return r&&r.basis==='cut'&&Number.isSafeInteger(r.units)&&r.units>=0?r.units:null;}catch(_e){return null;}
  }
  if(!po.cutAt||!po.cutQty||typeof po.cutQty!=='object')return null;
  let t=0,any=false;
  Object.keys(po.cutQty).forEach(k=>{const v=po.cutQty[k];if(Number.isSafeInteger(v)&&v>=0){t+=v;any=true;}});
  return any?t:null;
}
// Canonical text of plain data (keys sorted at every level): Firestore does not keep the order of a map's keys.
function _pindCanon(v){
  if(Array.isArray(v))return'['+v.map(_pindCanon).join(',')+']';
  if(v&&typeof v==='object')return'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+_pindCanon(v[k])).join(',')+'}';
  return JSON.stringify(v===undefined?null:v);
}

/* Everything a piece payslip is made from, read from the SERVER now. Throws 'unread' (nothing else is judged on a guess). */
async function pindPieceRead(empId){
  if(!PIND_PIECE_ENGINE_ON)throw _pindErr('piece-off',PIND_PIECE_OFF_TEXT);
  if(!_pindPieceReady())throw _pindErr('piece-core-missing',PIND_PIECE_TEXT['piece-core-missing'].replace(' Nothing was paid.',' Nothing was changed.'));
  const [passRows,rates,emps,pos,empLocks]=await Promise.all([
    _pindSrvRows(query(collection(db,'gatepasses'),where('gpType','==','fabric')),'the fabric gate passes'),
    _pindSrvRows(collection(db,'pay_rates'),'the rate card'),
    _pindSrvRows(collection(db,'employees'),'the employee list'),
    _pindSrvRows(collection(db,'pos'),'the purchase orders'),
    _pindSrvRows(query(collection(db,'piece_paid'),where('employeeId','==',empId)),"this person's paid gate passes")
  ]);
  return{passes:passRows.map(r=>_pindPassRow(r,r._id)),rates,emps,pos,empLocks};
}
/* The pure model of one person-week from what was read: who the master name belongs to, the candidates (every pass of this master dated in
   the week), the earnings (ppieceEarnings), and the signature the transaction compares against. `locks` = {gpId: lock document | null}. */
function pindPieceModel(empS,period,rd,locks){
  const key=ppieceKey(empS.cutMasterAlias);
  const aliasMap=ppieceAliasMap(rd.emps.filter(ppieceAliasEligible));
  const counts={},cancelled=[],cancelledDoc={},poActual={};
  rd.passes.forEach(g=>{const k=ppiecePoKey(g.poId);if(k)counts[k]=(counts[k]||0)+1;});
  rd.pos.forEach(po=>{
    const isC=String(po.poStatus==null?'':po.poStatus).trim()==='cancelled';
    const dk=ppiecePoKey(po._id);
    if(dk&&isC)cancelledDoc[dk]=1;
    const k=ppiecePoKey(po.id!=null?po.id:po._id);
    if(!k)return;
    if(isC){if(cancelled.indexOf(k)<0)cancelled.push(k);return;}
    if(counts[k]===1){const a=_pindPoActual(po);if(a!==null)poActual[k]={qty:a};}
  });
  const cand=[];
  rd.passes.forEach(g=>{
    if(g.gpType!=='fabric'||ppieceKey(g.cutMaster)!==key)return;
    const d=ppieceDayOf(g);
    if(d&&d>=period.periodStart&&d<=period.periodEnd)cand.push(g._id);
  });
  cand.sort();
  const paidIds=cand.filter(id=>!!locks[id]);
  const earn=ppieceEarnings(key,rd.passes,rd.rates,{periodStart:period.periodStart,periodEnd:period.periodEnd},
    {paidPassIds:paidIds,cancelledPoKeys:cancelled,poActual,aliasMap,empId:empS._id});
  const sig={passes:{},locks:{},rates:{},pos:{}};
  const byId={};rd.passes.forEach(g=>{byId[g._id]=g;});
  cand.forEach(id=>{sig.passes[id]=_pindPassSig(byId[id]);sig.locks[id]=locks[id]?1:0;});
  const rateIds=[];earn.lines.forEach(l=>{if(l.rateId&&rateIds.indexOf(l.rateId)<0)rateIds.push(l.rateId);});
  rateIds.sort();
  const rateById={};rd.rates.forEach(r=>{rateById[r._id]=r;});
  rateIds.forEach(id=>{sig.rates[id]=_pindRateSig(rateById[id]);});
  const poKeys=[];
  earn.lines.forEach(l=>l.passes.forEach(p=>{const k=ppiecePoKey(p.poId);if(k&&poKeys.indexOf(k)<0)poKeys.push(k);}));
  poKeys.sort();
  poKeys.forEach(k=>{sig.pos[k]=cancelledDoc[k]?1:0;});
  return{key,aliasMap,earn,cand,rateIds,poKeys,sig,poActual,cancelled};
}
/* The pure "since it was paid" aid (E6): what the gate passes of this master look like now against what was paid.
     changed: a locked pass whose pieces, master or day differ from what the lock says was paid (the lock keeps the pieces paid)
     added:   a pass of this master dated inside a week this person has a PAID piece payslip for, that no payslip paid
   Only a suggestion for the owner's adjustment: nothing here is ever applied. */
function pindPieceSincePaid(key,passes,empLocks,paidSlips){
  const byId={};(passes||[]).forEach(g=>{byId[g._id||g.id]=g;});
  const lockIds=new Set((empLocks||[]).map(l=>l._id||l.gpId));
  const changed=[],added=[];
  (empLocks||[]).forEach(l=>{
    const id=l._id||l.gpId,g=byId[id];
    if(!g){changed.push({gpId:id,why:'removed',paid:l.qty,now:0,delta:-(Number(l.qty)||0)});return;}
    const q=ppieceQty(g).qty,qn=q===null?0:q,qp=Number(l.qty)||0;
    if(ppieceKey(g.cutMaster)!==key)changed.push({gpId:id,why:'master',paid:qp,now:qn,delta:-qp});
    else if(qn!==qp)changed.push({gpId:id,why:'pieces',paid:qp,now:qn,delta:qn-qp});
  });
  const weeks=(paidSlips||[]).filter(s=>s&&s.status==='paid'&&s.payType==='piece'&&typeof s.periodStart==='string'&&typeof s.periodEnd==='string');
  const onSlip=new Set();weeks.forEach(s=>(Array.isArray(s.piecePassIds)?s.piecePassIds:[]).forEach(id=>onSlip.add(id)));
  (passes||[]).forEach(g=>{
    const id=g._id||g.id;
    if(g.gpType!=='fabric'||ppieceKey(g.cutMaster)!==key||lockIds.has(id)||onSlip.has(id))return;
    const d=ppieceDayOf(g);
    if(!d||!weeks.some(s=>d>=s.periodStart&&d<=s.periodEnd))return;
    const q=ppieceQty(g).qty;
    if(q)added.push({gpId:id,day:d,qty:q,poId:_pindPoTag(g.poId)});
  });
  changed.sort((a,b)=>a.gpId<b.gpId?-1:a.gpId>b.gpId?1:0);added.sort((a,b)=>a.gpId<b.gpId?-1:a.gpId>b.gpId?1:0);
  return{changed,added,pieces:changed.reduce((a,x)=>a+x.delta,0)+added.reduce((a,x)=>a+x.qty,0)};
}
/* Read everything, judge who this is, and make the piece side of a payslip: {key,ctx,...}. `empS` is the person as the SERVER holds them. Throws
   'unread' / 'missing' / 'no-alias' / 'alias-conflict' / 'piece-not-weekly' / 'not-payable' / 'too-many-passes' / 'piece-invalid'. */
async function pindPiecePrepare(empId,period,slips){
  const rd=await pindPieceRead(empId);
  const empS=rd.emps.find(e=>e._id===empId);
  if(!empS)throw _pindErr('missing','This employee record was not found on the server. Reload the page.');
  const aliasMap0=ppieceAliasMap(rd.emps.filter(ppieceAliasEligible));
  const pay=pcorePayable(empS,{aliasConflicts:aliasMap0.conflicts});
  if(!pay.ok){
    const text={'piece-not-weekly':'piece pay is weekly (Monday to Sunday) only','no-alias':'no cutting master name is set on their profile','alias-conflict':'another person has the same cutting master name',
      'inactive':'not an active employee','off-payroll':'not on payroll'}[pay.reason]||pay.reason;
    throw _pindErr(pay.reason==='alias-conflict'||pay.reason==='no-alias'||pay.reason==='piece-not-weekly'?pay.reason:'not-payable',((empS.name)||'This person')+' cannot be paid here: '+text+'.');
  }
  if(empS.payType!=='piece')throw _pindErr('not-payable',((empS.name)||'This person')+' is not paid by piece any more. Reload the page.');
  // the locks of every candidate pass (a pass can be paid on one payslip, ever): one server read each
  const key=ppieceKey(empS.cutMasterAlias);
  const cand=[];
  rd.passes.forEach(g=>{if(g.gpType==='fabric'&&ppieceKey(g.cutMaster)===key){const d=ppieceDayOf(g);if(d&&d>=period.periodStart&&d<=period.periodEnd)cand.push(g._id);}});
  const locks={};
  const rows=await Promise.all(cand.map(id=>_pindSrvDoc(doc(db,'piece_paid',id),'a gate pass lock')));
  cand.forEach((id,i)=>{locks[id]=rows[i];});
  const m=pindPieceModel(empS,period,rd,locks);
  if(m.earn.problem){
    const p=m.earn.problem;
    if(p==='alias-conflict'||p==='alias-unlinked')throw _pindErr(p,((empS.name)||'This person')+': '+(PCORE_PIECE_TEXT[p]||p));
    throw _pindErr('piece-invalid',((empS.name)||'This person')+"'s piece pay could not be worked out ("+p+'). Nothing was changed.');
  }
  if(m.earn.passIds.length>PIND_PIECE_MAX_PASSES)
    throw _pindErr('too-many-passes','This week has '+m.earn.passIds.length+' gate passes, more than one payslip can pay ('+PIND_PIECE_MAX_PASSES+'). Nothing was changed. Ask for them to be split first.');
  const lockOf=id=>locks[id]||null;
  const attention=m.earn.attention.map(a=>({gpId:a.gpId,why:a.why,day:a.day,poId:a.poId,qty:a.qty}))
    .concat(m.earn.excluded.map(x=>({gpId:x.gpId,why:'paid',day:x.day,poId:x.poId,qty:x.qty,slipId:(lockOf(x.gpId)&&lockOf(x.gpId).slipId)||''})));
  const since=pindPieceSincePaid(m.key,rd.passes,rd.empLocks,slips);
  return{empId,empS,key:m.key,model:m,cand:m.cand,rateIds:m.rateIds,poKeys:m.poKeys,sig:m.sig,since,
    ctx:{lines:m.earn.lines,passIds:m.earn.passIds,unrated:m.earn.unrated,attention,aliasKey:m.key,aliasMap:m.aliasMap},
    rateConflicts:m.earn.rateConflicts,rateSkipped:m.earn.rateSkipped};
}
/* The owner's adjustment line (E10): a signed whole-rupee amount with a reason, OWNER ONLY. `input.pieceAdjustment` undefined = leave it as stored.
   Anyone else sending a different one is refused 'forbidden' (a manager saving a slip with the stored adjustment unchanged is fine).
   Returns {adjustment (the document value or null)}. Throws 'forbidden'. */
function pindPieceAdjustment(input,stored,now){
  const st=stored&&typeof stored==='object'&&!Array.isArray(stored)?stored:null;
  const raw=input?input.pieceAdjustment:undefined;
  if(raw===undefined)return{adjustment:st,changed:false};
  let amount=0,reason='';
  if(raw!==null){
    if(typeof raw!=='object'||Array.isArray(raw))amount=NaN;
    else{
      const a=raw.amount;
      amount=typeof a==='string'&&/^\s*-?\d+\s*$/.test(a)?Number(a):(a===undefined||a===''||a===null?0:a);
      reason=String(raw.reason==null?'':raw.reason).trim();
    }
  }
  const nan=typeof amount==='number'&&isNaN(amount);
  if(!nan&&amount===(st?st.amount:0)&&reason===(st?String(st.reason||''):''))return{adjustment:st,changed:false};
  if(!_pindPieceOwner())throw _pindErr('forbidden','Only an owner (Afnan or Ammar) can add or change the adjustment on a piece payslip.');
  if(amount===0&&reason==='')return{adjustment:null,changed:true};
  return{adjustment:{amount,reason,by:(typeof session!=='undefined'&&session&&session.u)||'',byName:(typeof session!=='undefined'&&session&&session.name)||'',at:now},changed:true};
}
// Inside the transaction: re-read the exact ids the plan was made from. All reads (they must come before any write).
async function pindPieceTxRead(tx,piece){
  const cur={passes:{},locks:{},rates:{},pos:{}};
  // gatepasses and pos are NOT HRM collections: with the second database on, this transaction runs on `hdb` and cannot read them (one Firestore
  // transaction cannot span two databases). So they are read with a plain getDoc, fresh on every attempt (the callback re-runs on a conflict).
  // The non-transactional read is intentional (cross-database); what is done with the values below is unchanged.
  for(const id of piece.cand){const sn=await getDoc(doc(db,'gatepasses',id));cur.passes[id]=sn.exists()?_pindPassSig(_pindPassRow(sn.data(),sn.id)):'-';}
  for(const id of piece.cand){const sn=await tx.get(doc(db,'piece_paid',id));cur.locks[id]=sn.exists()?1:0;}
  for(const id of piece.rateIds){const sn=await tx.get(doc(db,'pay_rates',id));cur.rates[id]=sn.exists()?_pindRateSig(sn.data()):'-';}
  for(const k of piece.poKeys){const sn=await getDoc(doc(db,'pos',k));cur.pos[k]=sn.exists()&&String((sn.data()||{}).poStatus==null?'':sn.data().poStatus).trim()==='cancelled'?1:0;}
  return cur;
}
// '' when the transaction saw exactly what the plan saw, else the sentence for 'stale'.
function pindPieceTxCheck(piece,cur,eLive){
  const e=eLive||{};
  if(e.payType!=='piece'||_payCycleOf(e)!=='weekly'||ppieceKey(e.cutMasterAlias)!==piece.key)
    return"This person's piece pay settings (pay type, cycle or cutting master name) changed while you were saving. Reload and try again.";
  for(const id of piece.cand){
    if(cur.passes[id]!==piece.sig.passes[id])return'A gate pass ('+id+') was edited, added to another master or removed while you were saving. Try again.';
    if(cur.locks[id]!==piece.sig.locks[id])return'A gate pass ('+id+') was paid on another payslip while you were saving. Try again.';
  }
  for(const id of piece.rateIds)if(cur.rates[id]!==piece.sig.rates[id])return'A rate was changed or voided while you were saving. Try again.';
  for(const k of piece.poKeys)if(cur.pos[k]!==piece.sig.pos[k])return'A purchase order ('+k+') was cancelled or reinstated while you were saving. Try again.';
  return'';
}
/* Approving a STORED piece draft: it must be exactly what would be made now (the passes, the lines, the rates, what was left unrated).
   true = it differs (so the approval is refused 'changed'). */
function pindPieceDiffers(live,piece){
  if(!live||typeof live!=='object'||live.payType!=='piece')return true;
  if(live.pieceAliasKey!==piece.key)return true;
  const ids=Array.isArray(live.piecePassIds)?live.piecePassIds.slice().sort():null;
  if(!ids||_pindCanon(ids)!==_pindCanon(piece.ctx.passIds))return true;
  if(_pindCanon(live.pieceLines)!==_pindCanon(piece.ctx.lines))return true;
  if(_pindCanon(live.pieceUnrated||[])!==_pindCanon(piece.ctx.unrated))return true;
  return false;
}

/* Due list / payslip screen (plan 5.3): "reference income out of date (PKR X now)" when the paid weeks give another figure than the stored one.
   '' for a fixed person, when js/piece-rates.js is not loaded, or when nothing differs. Page lists only: a hint, never money. */
function pindPieceRefNote(emp,slips){
  if(!emp||emp.payType!=='piece'||typeof ppieceReferenceStatus!=='function')return'';
  const list=Array.isArray(slips)?slips:(typeof allPayslips!=='undefined'&&Array.isArray(allPayslips)?allPayslips:[]).filter(x=>x&&x.employeeId===emp._id);
  let st;
  try{st=ppieceReferenceStatus(emp,list);}catch(_e){return'';}
  if(!st||!st.ok||!st.outOfDate||!st.derived||typeof st.derived.amount!=='number')return'';
  return'reference income out of date (PKR '+String(st.derived.amount).replace(/\B(?=(\d{3})+(?!\d))/g,',')+' now)';
}

/* The mark-paid extension (plan 6.2). check() is the refusal list; writes() creates the locks. */
function _pindPieceLines(live){return Array.isArray(live&&live.pieceLines)?live.pieceLines.filter(l=>l&&typeof l==='object'):[];}
const PIND_PIECE_EXT={
  id:'piece',
  wants(live){return!!live&&typeof live==='object'&&live.payType==='piece'&&Array.isArray(live.piecePassIds);},
  preIds(live){
    const uniq=a=>a.filter((x,i)=>a.indexOf(x)===i);
    const lines=_pindPieceLines(live);
    const ids=uniq(live.piecePassIds.map(String));
    const poKeys=[];
    lines.forEach(l=>(Array.isArray(l.passes)?l.passes:[]).forEach(p=>{const k=p&&ppiecePoKey(p.poId);if(k&&poKeys.indexOf(k)<0)poKeys.push(k);}));
    const emps=[String(live.employeeId||'')].concat((typeof allEmployees!=='undefined'&&Array.isArray(allEmployees)?allEmployees:[])
      .filter(e=>e&&e._id&&(e.payType==='piece'||e.cutMasterAlias)).map(e=>String(e._id)));
    return{gatepasses:ids,piece_paid:ids,pay_rates:uniq(lines.map(l=>String(l.rateId||'')).filter(Boolean)),pos:poKeys,employees:uniq(emps).slice(0,190)};
  },
  check(live,snaps,ctx){
    const refuse=(code,message,short)=>({code,message:message||PIND_PIECE_TEXT[code]||code,short:short||message||PIND_PIECE_TEXT[code]||code});
    if(!PIND_PIECE_ENGINE_ON)return refuse('piece-off',PIND_PIECE_OFF_TEXT.replace('Nothing was changed.','Nothing was paid.'),'piece rate is switched off');
    if(!_pindPieceReady())return refuse('piece-core-missing');
    const ex=snaps.employees[live.employeeId];
    if(!ex||!ex.exists())return refuse('passes-changed','This payslip\'s employee record is gone. Nothing was paid.');
    const emp=Object.assign({},ex.data(),{_id:live.employeeId});
    // the cutting master names of everybody the page knows about, as the transaction read them now; this person is in it even if they are inactive now
    const list=[];
    Object.keys(snaps.employees).forEach(id=>{const s=snaps.employees[id];if(s&&s.exists()&&id!==live.employeeId){const d=Object.assign({},s.data(),{_id:id});if(ppieceAliasEligible(d))list.push(d);}});
    list.push(Object.assign({},emp,{status:'active',payType:'piece'}));
    const aliasMap=ppieceAliasMap(list);
    const pr=ppieceSlipProblems(live,emp,{periodStart:ctx.period.periodStart,periodEnd:ctx.period.periodEnd},{aliasMap});
    if(pr.refuse.length)return refuse(pr.refuse[0],(PCORE_PIECE_TEXT[pr.refuse[0]]||pr.refuse[0])+' Nothing was paid. Set it back to a draft, recalculate it and approve it again.');
    const ids=live.piecePassIds.map(String);
    for(const id of ids){
      const lk=snaps.piece_paid[id];
      if(lk&&lk.exists())return refuse('piece-already-paid','Gate pass '+id+' was already paid on payslip '+String((lk.data()||{}).slipId||'another payslip')+'. Nothing was paid.','a gate pass was already paid on another payslip');
    }
    const key=live.pieceAliasKey;
    for(const l of _pindPieceLines(live)){
      const rs=snaps.pay_rates[l.rateId];
      const rd=rs&&rs.exists()?rs.data():null;
      if(!rd||rd.status!=='active'||rd.ratePaisa!==l.ratePaisa||rd.unit!==l.unit)return refuse('passes-changed',PIND_PIECE_TEXT['passes-changed']+' (the rate was voided or changed)',"a rate on this payslip changed — recalculate");
      for(const p of l.passes){
        const gs=snaps.gatepasses[p.gpId];
        const g=gs&&gs.exists()?_pindPassRow(gs.data(),gs.id):null;
        const q=g?ppieceQty(g):{qty:null};
        if(!g||g.gpType!=='fabric'||ppieceKey(g.cutMaster)!==key||ppieceDayOf(g)!==p.day||q.qty!==p.qty||ppieceArticleKey(g.articleCode)!==ppieceArticleKey(l.articleCode)||_pindPoTag(g.poId)!==_pindPoTag(p.poId))
          return refuse('passes-changed',PIND_PIECE_TEXT['passes-changed'],'a gate pass was edited since the payslip was made — recalculate');
        const pk=ppiecePoKey(g.poId),ps=pk?snaps.pos[pk]:null;
        if(ps&&ps.exists()&&String((ps.data()||{}).poStatus==null?'':ps.data().poStatus).trim()==='cancelled')
          return refuse('passes-changed',PIND_PIECE_TEXT['passes-changed']+' (PO '+pk+' was cancelled)','a purchase order was cancelled — recalculate');
      }
    }
    return null;
  },
  writes(tx,live,snaps,ctx){
    const qty={};
    _pindPieceLines(live).forEach(l=>l.passes.forEach(p=>{qty[p.gpId]=p.qty;}));
    live.piecePassIds.map(String).forEach(id=>{
      tx.set(doc(db,'piece_paid',id),{gpId:id,slipId:ctx.slipId,employeeId:live.employeeId,qty:qty[id]===undefined?0:qty[id],paidAt:ctx.now,by:(typeof session!=='undefined'&&session&&session.u)||''});
    });
    return[];                 // the locks are created above (see the header: an extension's returned writes can only update)
  }
};
/* Registered on js/hrm.js' PAY_TX_EXT at load. `piecePassIds` also joins PAY_TX_GUARD_FIELDS: a payslip that lists gate passes but that no
   registered extension wants is NOT paid ('extension-missing') — it can never be paid without its locks. */
(function(){
  try{
    if(typeof payTxRegister==='function')payTxRegister(PIND_PIECE_EXT);
    if(typeof PAY_TX_GUARD_FIELDS!=='undefined'&&Array.isArray(PAY_TX_GUARD_FIELDS)&&PAY_TX_GUARD_FIELDS.indexOf('piecePassIds')<0)PAY_TX_GUARD_FIELDS.push('piecePassIds');
  }catch(e){try{console.error('[payroll-individual] could not register the piece mark-paid extension',e);}catch(_e){}}
})();

/* The payslip PDF's piece block (js/print-engine.js `payslip` variant, data.piece). null for a payslip that is not a piece payslip. Called by
   js/hrm.js' _payIndividualPdfData (one typeof-guarded line there). Strings are plain data; the engine draws them as text. */
function pindPiecePdfData(slip){
  if(!slip||slip.payType!=='piece'||!Array.isArray(slip.pieceLines))return null;
  const n=v=>Math.round(Number(v)||0);
  const lines=slip.pieceLines.filter(l=>l&&typeof l==='object').map(l=>({
    articleCode:String(l.articleCode||'').slice(0,20),unit:l.unit==='dozen'?'dozen':'piece',ratePaisa:n(l.ratePaisa),effectiveFrom:String(l.effectiveFrom||''),
    scope:l.rateScope==='article'?'article':'generic',qty:n(l.qty),amount:n(l.amount),passes:Array.isArray(l.passes)?l.passes.length:0}));
  const a=slip.pieceAdjustment&&typeof slip.pieceAdjustment==='object'?slip.pieceAdjustment:null;
  return{lines:lines.slice(0,10),more:Math.max(0,lines.length-10),moreAmount:lines.slice(10).reduce((a,l)=>a+l.amount,0),gross:n(slip.pieceGross),
    adjustment:a?{amount:n(a.amount),reason:String(a.reason||'').slice(0,200)}:null,
    unrated:Array.isArray(slip.pieceUnrated)?slip.pieceUnrated.length:0,flags:Array.isArray(slip.pieceFlags)?slip.pieceFlags.slice(0,4).map(String):[],
    passCount:Array.isArray(slip.piecePassIds)?slip.piecePassIds.length:0};
}

/* Simple piece pay ('piecesimple'): the payslip's variant lines in the shape the print engine's piece block draws (data.piece with simple:true). EVERY line goes
   across with its FULL name (the engine wraps it, flows onto a second page when needed, and prints "Variant N" for a name its font cannot draw); price as text
   (rateText, up to 4 decimals). zeroReason = the typed reason of a payslip of PKR 0. null for any other payslip. */
function pindSimplePiecePdfData(slip){
  if(!slip||slip.payType!=='piecesimple'||!Array.isArray(slip.pieceSimpleLines))return null;
  const n=v=>Math.round(Number(v)||0);
  const lines=slip.pieceSimpleLines.filter(l=>l&&typeof l==='object').map((l,i)=>({n:i+1,articleCode:String(l.variant||''),unit:'piece',ratePaisa:n(l.pricePaisa),rateText:pcoreSimplePriceText(l),qty:n(l.qty),amount:n(l.amount)}));
  const out={simple:true,lines,more:0,moreAmount:0,gross:n(slip.pieceSimpleGross!==undefined?slip.pieceSimpleGross:slip.grossSalary),adjustment:null,unrated:0,flags:[],passCount:0};
  if(typeof slip.zeroPayReason==='string'&&slip.zeroPayReason.trim())out.zeroReason=slip.zeroPayReason.trim().slice(0,200);
  return out;
}
