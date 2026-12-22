// @ts-nocheck
// Payroll writer decisions that are PURE (no database, no screen): a mechanical copy of the named top-level declarations of js/payroll-individual.js (the carry-in guard of mark paid,
// the purchases plan, the "what the approver saw" keys, the refusal wording) and of js/purchases.js (the mark-paid extension that bills purchases). Changes: `export` on each declaration;
// the page lists the original reads as globals (`allPayslips`, `allEmployees`) and a few helpers (`_canProcessPayroll`, `_hrmFmtPKR`, `_payTodayPkt`, the policy getter) are the module
// state and shims below. tests/payroll.writer.parity.test.ts loads the ORIGINAL files in a vm and compares answers.
import { _payDayNum, _payDocPeriod, _payAddDays, _payTodayPkt, _payPeriodOf, _paySlipId, _payRunId, HRM_PAY_CYCLES, HRM_DEFAULT_POLICIES, getLoadedPolicies } from './payPeriods'
import { pcorePolicy, pcorePersonPlan, PCORE_SEEN_KEYS, PCORE_SEEN_EXTRA, PCORE_SEEN_PUR, PCORE_SEEN_PIECE, PCORE_SEEN_OT } from './payrollCore'
import { ppolPolicy, ppolCarryIn } from './ppol'
import { pbuySlipItems, pbuySlipCredits, pbuyCapLines, pbuyWaitingText, pbuyTooMany, pbuyDayOk, PBUY_MAX_ITEMS_PER_SLIP } from './purchasesCore'
import { isProvisionalJoinDate } from './employees'

// The page lists the original reads as globals. The store sets them before it calls anything below.
let allPayslips = []
let allEmployees = []
let _canProcess = false
let hrmPolicies = null
export function setPageLists(payslips, employees, canProcess, policies) { allPayslips = payslips || []; allEmployees = employees || []; _canProcess = !!canProcess; hrmPolicies = policies && typeof policies === 'object' ? policies : null }
const _canProcessPayroll = () => _canProcess
export const _hrmFmtPKR = (n) => 'PKR ' + (Number(n) || 0).toLocaleString('en-PK')
// _pindPol: the payroll policy of the loaded hrm_policies (or the shipped defaults)
export function _pindPol() { return pcorePolicy(hrmPolicies || HRM_DEFAULT_POLICIES) }
// _pindEmpFor: an employee as the payroll core wants them, plus whether the join date is a seeded placeholder
export function _pindEmpFor(e, seed) { return Object.assign({}, e, { provisional: isProvisionalJoinDate(e, seed, allEmployees) }) }
export const PIND_NOT_PAYABLE={'inactive':'not an active employee','off-payroll':'not on payroll','no-basic':'basic is 0','piece-not-weekly':'piece pay is weekly only','no-alias':'no cutting master name on the profile','alias-conflict':'another person has the same cutting master name'};
export const PIND_CHANGED_TEXT='Figures changed since you opened this payslip — review and approve again.';
export const PIND_OT_UNREAD_TEXT='Overtime could not be read for this period (a punch day or the approvals did not load), so none is paid on this draft. Save it as a draft, then try again later: it cannot be approved on a guess.';
export const PIND_PIECE_TEXT={
  'passes-changed':'A gate pass or a rate on this payslip was changed since it was made — set it back to a draft, recalculate and approve again. Nothing was paid.',
  'piece-already-paid':'A gate pass on this payslip was already paid on another payslip. Nothing was paid.',
  'piece-core-missing':'Piece pay could not be checked (js/piece-core.js is not loaded). Reload the page. Nothing was paid.'
};
export function _pindNo(code,message,extra){return Object.assign({ok:false,code,message},extra||{});}
export function _pindErr(code,message){const e=new Error(message);e.pind=true;e.code=code;return e;}
export function _pindFail(e){
  if(e&&e.pind)return _pindNo(e.code,e.message);
  const m=(e&&e.message)||String(e||'failed');
  if(/missing or insufficient permissions/i.test(m))return _pindNo('refused','The database refused this change ('+m+').');
  return _pindNo('failed',m);
}
export function _pindDedCtx(slips,period,empId){
  if(typeof ppolPolicy!=='function'||typeof ppolCarryIn!=='function')return{};
  const src=(typeof hrmPolicies!=='undefined'&&hrmPolicies)?hrmPolicies:(typeof HRM_DEFAULT_POLICIES!=='undefined'?HRM_DEFAULT_POLICIES:{});
  const paid=(slips||[]).filter(x=>x&&x.status==='paid'&&x.employeeId===empId);
  return{deductionPolicy:ppolPolicy(src),capDeductions:true,carryIn:ppolCarryIn(paid,Object.assign({},period,{employeeId:empId}))};
}
export function _pindSeenKeys(){
  return PCORE_SEEN_KEYS.concat(typeof PCORE_SEEN_EXTRA!=='undefined'?PCORE_SEEN_EXTRA.map(x=>x[0]):[],typeof PCORE_SEEN_PUR!=='undefined'?PCORE_SEEN_PUR:[],
    typeof PCORE_SEEN_PIECE!=='undefined'?PCORE_SEEN_PIECE:[],          // Phase E: pieceGross, pieceAdjustment (only on a piece payslip)
    typeof PCORE_SEEN_OT!=='undefined'?PCORE_SEEN_OT:[]);               // Shift timings Phase 3: overtimePay, overtimeMinutes (only on a payslip with overtime)
}
const PIND_MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export function _pindDayLabel(k){
  if(typeof k!=='string'||isNaN(_payDayNum(k)))return'—';
  return Number(k.slice(8,10))+' '+PIND_MON[Number(k.slice(5,7))-1]+' '+k.slice(0,4);
}
export function _pindClean(v){
  if(Array.isArray(v))return v.map(_pindClean);
  if(v&&typeof v==='object'){const o={};Object.keys(v).forEach(k=>{if(v[k]!==undefined)o[k]=_pindClean(v[k]);});return o;}
  return v;
}
export function pindPurActive(dedCtx){
  return !!(dedCtx&&dedCtx.deductionPolicy)&&typeof pbuySlipItems==='function'&&typeof pbuySlipCredits==='function';
}
export function pindPurPlan(recs,empId,periodEnd){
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
export function pindPurDiffers(slip,plan){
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
export function pindCarryCandidateIds(empId,period,slipId,paid){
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
export function _pindEarlierUnpaid(empId,period,paidList,empData,slipId){
  try{
    const base=allEmployees.find(e=>e&&e._id===empId);
    if(!base||typeof pcorePersonPlan!=='function')return null;       // cannot tell: the caller refuses ('unread'), never lets it through
    const emp=Object.assign({},base,empData||{},{_id:empId});
    const plan=pcorePersonPlan(_pindEmpFor(emp),paidList,_payTodayPkt(),_pindPol());
    return plan.periods.filter(r=>r&&r.period&&r.period.periodEnd<period.periodStart&&(r.state==='due'||r.state==='upcoming')).map(r=>({label:r.period.label,periodStart:r.period.periodStart}));
  }catch(_e){return null;}
}
export function _pindInPlay(dd,empData,early,purPend){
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
export function pindCarryProblem(live,slipId,empId,period,paid,carrySnaps,empData,purPend){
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
// ---- from js/purchases.js ----
export const _PBUY_ID_RE=/^EP-[0-9]{8}-[A-Za-z0-9]{8}$/;
export const PBUY_EXT_ID='purchases';
export const PBUY_BILL_FIELDS=['status','billedOnPayslip','billedAt'];
export const PBUY_CREDIT_FIELDS=['creditOpen','creditSlipId','creditAppliedAt'];
export function _pbuyErr(code,message,short){const e=new Error(message);e.code=code;if(short)e.short=short;return e;}
export function pbuyBillPatch(slipId,now){return{status:'billed',billedOnPayslip:String(slipId),billedAt:now};}
export function pbuyCreditPatch(slipId,now){return{creditOpen:false,creditSlipId:String(slipId),creditAppliedAt:now};}
export function _pbuyList(v){return Array.isArray(v)?v:[];}
export function _pbuyIdsOf(live){
  const p=_pbuyList(live&&live.purchaseIds),c=_pbuyList(live&&live.creditIds);
  const all=[];p.concat(c).forEach(x=>{if(typeof x==='string'&&all.indexOf(x)<0)all.push(x);});
  return all;
}
export function _pbuySnapData(snaps,coll,id){
  let s;
  if(snaps){
    if(snaps instanceof Map)s=snaps.get(coll+'/'+id);
    else if(snaps[coll]!==undefined&&snaps[coll]!==null)s=(snaps[coll] instanceof Map)?snaps[coll].get(id):snaps[coll][id];
    else s=snaps[coll+'/'+id];
  }
  if(s&&typeof s.exists==='function')return s.exists()?s.data():null;
  return(s&&typeof s==='object')?s:null;
}
export const PBUY_CHANGED={code:'purchases-changed',
  message:'A purchase on this payslip was voided, billed or changed since it was made — set it back to a draft, recalculate and approve again. Nothing was paid.',
  short:'a purchase on this payslip changed — recalculate it'};
export function _pbuyChanged(why){return Object.assign({},PBUY_CHANGED,why?{why}:{});}
export function _pbuyIsInt(n){return typeof n==='number'&&Number.isSafeInteger(n);}
export const PBUY_TX_EXT={
  id:PBUY_EXT_ID,
  wants(live){return !!live&&typeof live==='object'&&(_pbuyList(live.purchaseIds).length>0||_pbuyList(live.creditIds).length>0);},
  preIds(live){
    const ids=_pbuyIdsOf(live).filter(x=>_PBUY_ID_RE.test(x));
    return ids.length?{employee_purchases:ids}:{};
  },
  check(live,snaps,ctx){
    if(!PBUY_TX_EXT.wants(live))return null;
    const slipId=ctx&&typeof ctx.slipId==='string'?ctx.slipId:'';
    if(!slipId)return _pbuyChanged('no slip id');
    const pIds=_pbuyList(live.purchaseIds),cIds=_pbuyList(live.creditIds);
    // F5: one payment bills at most PBUY_MAX_ITEMS_PER_SLIP lines. The app never builds a longer slip (pindPurPlan stops at the cap); a hand-built or
    // older-build one is refused by its own code here, before anything is read or written.
    if(typeof pbuyTooMany==='function'&&pbuyTooMany(pIds,cIds)){
      return{code:'too-many-purchases',
        message:'This payslip lists '+(pIds.length+cIds.length)+' purchase lines, more than one payment can bill ('+(typeof PBUY_MAX_ITEMS_PER_SLIP!=='undefined'?PBUY_MAX_ITEMS_PER_SLIP:18)+'). Nothing was paid. Set it back to a draft and recalculate it: the rest will wait for the next payslip.',
        short:'too many purchase lines on this payslip — set it back to a draft and recalculate'};
    }
    // the lists must be clean: strings, the id pattern, no repeat, nothing on both lists
    const seen={};
    for(const id of pIds.concat(cIds)){
      if(typeof id!=='string'||!_PBUY_ID_RE.test(id)||seen[id])return _pbuyChanged('bad id list');
      seen[id]=true;
    }
    if(!_pbuyIsDay(live.periodEnd)||typeof live.employeeId!=='string'||!live.employeeId)return _pbuyChanged('no period');
    const dd=live.deductionDetail&&live.deductionDetail.purchases;
    const items=dd&&Array.isArray(dd.items)?dd.items:[],credits=dd&&Array.isArray(dd.credits)?dd.credits:[];
    // what the slip lists and what the detail itemises must be the same set, with the same total
    if(items.length!==pIds.length||credits.length!==cIds.length)return _pbuyChanged('items differ');
    let sumI=0,sumC=0;
    for(const it of items){
      if(!it||typeof it.id!=='string'||pIds.indexOf(it.id)<0||!_pbuyIsInt(it.finalPrice)||it.finalPrice<0)return _pbuyChanged('item');
      sumI+=it.finalPrice;
    }
    for(const cr of credits){
      if(!cr||typeof cr.id!=='string'||cIds.indexOf(cr.id)<0||!_pbuyIsInt(cr.amount)||cr.amount<1)return _pbuyChanged('credit');
      sumC+=cr.amount;
    }
    if(items.some((a,k)=>items.findIndex(b=>b.id===a.id)!==k)||credits.some((a,k)=>credits.findIndex(b=>b.id===a.id)!==k))return _pbuyChanged('repeat');
    if(dd.itemsTotal!==sumI||(dd.creditsTotal!==undefined&&dd.creditsTotal!==sumC))return _pbuyChanged('total');
    for(const it of items){
      const rec=_pbuySnapData(snaps,'employee_purchases',it.id);
      if(!rec||rec.employeeId!==live.employeeId||rec.status!=='recorded')return _pbuyChanged(it.id);
      if(rec.billedOnPayslip!==''&&rec.billedOnPayslip!==undefined&&rec.billedOnPayslip!==null)return _pbuyChanged(it.id);
      if(rec.finalPrice!==it.finalPrice)return _pbuyChanged(it.id);
      if(typeof rec.date!=='string'||rec.date>live.periodEnd)return _pbuyChanged(it.id);
    }
    for(const cr of credits){
      const rec=_pbuySnapData(snaps,'employee_purchases',cr.id);
      if(!rec||rec.employeeId!==live.employeeId||rec.status!=='void'||rec.creditOpen!==true||rec.creditAmount!==cr.amount)return _pbuyChanged(cr.id);
    }
    return null;
  },
  writes(tx,live,snaps,ctx){
    if(!PBUY_TX_EXT.wants(live))return[];
    const slipId=ctx&&typeof ctx.slipId==='string'?ctx.slipId:'';
    const now=ctx&&_pbuyIsInt(ctx.now)?ctx.now:Date.now();
    if(!slipId)throw _pbuyErr('purchases-changed','The payslip id is missing, so its purchases cannot be billed. Nothing was paid.');
    const out=[];
    _pbuyList(live.purchaseIds).forEach(id=>out.push({coll:'employee_purchases',id,patch:pbuyBillPatch(slipId,now)}));
    _pbuyList(live.creditIds).forEach(id=>out.push({coll:'employee_purchases',id,patch:pbuyCreditPatch(slipId,now)}));
    return out;
  },
  // after the transaction committed (js/hrm.js calls it with the writes this extension made and the context): move this page's own list
  // (display only; the next read of the list is the truth)
  after(writes,ctx){
    try{(writes||[]).forEach(w=>{if(w&&w.coll==='employee_purchases')_pbuyRemember(Object.assign({},w.patch,{_id:w.id}));});}catch(_){}
  }
};
export function _pbuyIsDay(s){return typeof s==='string'&&typeof pbuyDayOk==='function'&&pbuyDayOk(s);}
