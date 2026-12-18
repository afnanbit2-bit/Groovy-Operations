// @ts-nocheck
// Piece pay decisions (gate-pass counting, alias map, earnings, the payslip's refusals): a mechanical copy of js/piece-core.js with `export` on each top-level declaration and the
// node `module.exports` guard removed. Parity: tests/payroll.parity.test.ts runs the original beside it.
/* Groovy Operations — piece-core.js (Phase E, E1)
   Piece rate for the cutting masters, as PURE functions: which fabric gate passes belong to which master and which Monday-Sunday
   week (no money), which employee a master name is linked to, which rate is in force on a work day, what a line of pieces is
   worth, what a piece payslip's earnings are, the reference monthly income of a piece worker, and the refusal / warning codes a
   piece payslip writer needs.
   Plain classic script, NO import/export, no DOM, no database, no session and no clock: every input is an argument (a caller
   passes `today`/`now` where one is ever needed; nothing here needs one). Everything is prefixed `ppiece` / `PPIECE_` (top-level
   names are shared by every classic script). A guarded `module.exports` at the foot lets plain node tests require it.
   Loaded right AFTER js/payroll-policy.js. At CALL time it needs nothing from any other file: the PO key, the master key, the
   Monday of a week and the PKT day are re-implemented here (private, tested equal to ph-core's phPoKey / phMasterKey /
   phWeekStart, hrm.js _payPeriodOf('weekly') and fabric.js _fabRegDayOf for a PKT browser) so this file also runs on its own.

   MONEY. Rates are integer PAISA (decision E8). One rounding per (article, rate) line, half up, integer arithmetic:
     piece: floor((qty*ratePaisa + 50) / 100)     dozen: floor((qty*ratePaisa + 600) / 1200)
   A figure that cannot be an exact safe integer is refused (null), never rounded off. Whole rupees on every result.
   DAYS. A day is 'YYYY-MM-DD', years 1900-9999. The PKT day of a moment is by explicit UTC+5 arithmetic, never the process zone.
   A week is Monday-Sunday and keyed by its Monday.

   PAY BASIS (decision E1, said loudly): a pass's pieces are the `cutQty` typed on the FABRIC ISSUE, a plan at the time of issue,
   not the cut recorded on the PO. `opts.poActual` only SHOWS the PO's recorded cut beside it; it never changes a figure.

   NOTES ON THE PLAN'S SIGNATURES (read these before relying on a shape):
   * ppieceWeekly never puts a pass in `attention` AND in a cell. `attention` holds what is NOT counted (reasons, in this priority
     order when a pass has several: no-date, no-master, bad-qty, po-cancelled; every reason is also in `reasons`). Passes that ARE
     counted but need a look (the master's name is unlinked, two people share it, or the quantity is 0) stay in their cell and are
     also listed in `marked` ('unlinked' | 'alias-conflict' | 'zero-qty'); a cell says it with `link` ('linked'|'unlinked'|'conflict').
     (The plan lists `unlinked` among the weekly reasons but says it is counted in the table; both can only be true this way.)
   * ppieceAliasMap does NOT filter the employee list (decision of the main session): the caller passes active piece employees.
     ppieceAliasEligible(emp) is that filter (active, payType 'piece') for the caller to use.
   * ppieceRateFor always returns an object {rate, scope, conflict, skipped}; rate is null when nothing is in force.
   * ppieceSlipProblems returns {refuse:[codes], warn:[codes]}. A week with no passes is a WARNING ('piece-empty', the plan's
     `no-passes`), never a refusal (decision E12). With no `opts.aliasMap` it cannot check the alias and REFUSES with 'unread'.
   * Objects keyed by a master name / PO key / day are created with a null prototype (a master called "constructor" or
     "__proto__" must not reach Object.prototype). `x[key]` and Object.keys work; x.hasOwnProperty does not.
   * A missing / unusable quantity is 'bad-qty'; an empty `sizeBreakdown` counts as no quantity (not as 0).

   REFUSAL CODES (ppieceSlipProblems) are listed in PPIECE_REFUSAL_CODES; warnings in PPIECE_WARNING_CODES. */

export const PPIECE_VERSION=1;
export const PPIECE_OP_CUTTING='cutting';
export const PPIECE_KEY_MAX=40;               // a master name / alias is cut to 40 characters (ph-core PH_MASTER_NAME_MAX)
export const PPIECE_RATE_MAX_PAISA=10000000;  // the rules' ceiling on ratePaisa
export const PPIECE_REF_MAX_WEEKS=8,PPIECE_REF_MIN_WEEKS=4;
export const PPIECE_ADJ_REASON_MIN=3;
export const PPIECE_UNITS=Object.freeze(['piece','dozen']);
export const PPIECE_REFUSAL_CODES=Object.freeze(['not-piece','piece-not-weekly','no-alias','alias-conflict','alias-unlinked','alias-changed','unread',
  'period-mismatch','lines-invalid','pass-out-of-period','passes-mismatch','gross-mismatch','adjustment-amount','adjustment-reason',
  'adjustment-too-large']);
export const PPIECE_WARNING_CODES=Object.freeze(['piece-empty','piece-unrated']);

/* ── days (explicit UTC+5, never the process zone) ───────────────────────── */
export function _ppieceIsDay(s){
  if(typeof s!=='string')return false;
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s);if(!m)return false;
  const y=+m[1],mo=+m[2],d=+m[3];
  if(y<1900||y>9999||mo<1||mo>12||d<1)return false;
  const t=new Date(Date.UTC(y,mo-1,d));
  return t.getUTCFullYear()===y&&t.getUTCMonth()===mo-1&&t.getUTCDate()===d;
}
export function _ppieceDayNum(day){
  if(!_ppieceIsDay(day))return null;
  return Math.round(Date.UTC(+day.slice(0,4),+day.slice(5,7)-1,+day.slice(8,10))/86400000);
}
export function _ppieceDayFromNum(n){
  if(typeof n!=='number'||!isFinite(n)||Math.floor(n)!==n)return null;
  const d=new Date(n*86400000);
  if(isNaN(d.getTime()))return null;
  const y=d.getUTCFullYear();
  if(y<1900||y>9999)return null;
  return String(y).padStart(4,'0')+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0');
}
// The PKT day of an epoch-ms moment ('' when it is not a usable moment).
export function _ppiecePktDay(ms){
  if(typeof ms!=='number'||!isFinite(ms)||ms<=0)return'';
  const d=new Date(ms+5*3600000);
  if(isNaN(d.getTime()))return'';
  const y=d.getUTCFullYear();
  if(y<1900||y>9999)return'';
  return _ppieceDayFromNum(Math.floor((ms+5*3600000)/86400000))||'';
}
export function ppieceDayOf(gp){
  if(!gp||typeof gp!=='object')return'';
  if(_ppieceIsDay(gp.date))return gp.date;
  return _ppiecePktDay(gp.ts);
}
// The Monday of the week a day is in; null for a bad day (same answer as ph-core phWeekStart and hrm.js _payPeriodOf('weekly')).
export function ppieceWeekStart(day){
  const n=_ppieceDayNum(day);if(n===null)return null;
  const wd=((n+4)%7+7)%7;                      // 0 = Sunday (1970-01-01 was a Thursday)
  return _ppieceDayFromNum(n-((wd+6)%7));
}
export function ppieceWeekEnd(day){
  const s=ppieceWeekStart(day);if(s===null)return null;
  return _ppieceDayFromNum(_ppieceDayNum(s)+6);
}

/* ── keys ─────────────────────────────────────────────────────────────────── */
export function _ppieceStr(x){return x==null?'':(typeof x==='symbol'?'':String(x));}
// A master's / alias's display spelling: whitespace collapsed, trimmed, cut to 40, trimmed again (ph-core phNorm).
export function _ppieceNorm(s){return _ppieceStr(s).replace(/\s+/g,' ').trim().slice(0,PPIECE_KEY_MAX).trim();}
export function ppieceKey(name){return _ppieceNorm(name).toLowerCase();}
// The canonical PO id ('PO-' + number, at least three digits), or null for text that is not a PO number (ph-core phPoKey).
export function ppiecePoKey(x){
  if(x===null||x===undefined)return null;
  const s=(typeof x==='number'&&isFinite(x)&&Math.floor(x)===x?String(x):_ppieceStr(x)).replace(/\s+/g,'').toUpperCase();
  const m=/^(?:PO[-_]?)?0*([0-9]{1,9})$/.exec(s);
  if(!m)return null;
  const n=parseInt(m[1],10);
  if(!(n>0))return null;
  const d=String(n);
  return'PO-'+(d.length<3?('000'+d).slice(-3):d);
}
export function ppieceArticleKey(x){return _ppieceStr(x).trim().toUpperCase();}
export function _ppieceHas(o,k){return o!=null&&typeof o==='object'&&Object.prototype.hasOwnProperty.call(o,k);}
export function _ppieceEmpId(e){
  if(!e||typeof e!=='object')return'';
  const v=e._id||e.id||e.employeeId;
  return typeof v==='string'||typeof v==='number'?String(v):'';
}
// A whole number, 0 or more, that is an exact integer in a double. -0 is 0.
export function _ppieceWhole(n){return typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;}
export function _ppieceCmp(a,b){return a<b?-1:a>b?1:0;}
// A list / Set / {key:true} of ids as a Set of strings.
export function _ppieceIdSet(x){
  const out=new Set();
  if(x==null)return out;
  if(x instanceof Set)x.forEach(v=>{out.add(String(v));});
  else if(Array.isArray(x))x.forEach(v=>{if(v!=null)out.add(String(v));});
  else if(typeof x==='object')Object.keys(x).forEach(k=>{if(x[k])out.add(k);});
  return out;
}
export function _ppiecePoKeySet(x){
  const out=new Set();
  _ppieceIdSet(x).forEach(v=>{const k=ppiecePoKey(v);if(k!==null)out.add(k);});
  return out;
}
export function _ppieceActualOf(poActual,poKey){
  if(!poKey||!poActual||typeof poActual!=='object'||!_ppieceHas(poActual,poKey))return null;
  const a=poActual[poKey];
  if(a&&typeof a==='object'&&_ppieceWhole(a.qty))return a.qty===0?0:a.qty;
  return null;
}

/* ── quantity of one pass ─────────────────────────────────────────────────── */
// {qty, why}: why '' (a positive quantity), 'zero-qty' (counted as 0 pieces) or 'bad-qty' (qty null, not counted).
export function ppieceQty(gp){
  const bad={qty:null,why:'bad-qty'};
  if(!gp||typeof gp!=='object')return bad;
  const c=gp.cutQty;
  if(_ppieceWhole(c)){const q=c===0?0:c;return{qty:q,why:q===0?'zero-qty':''};}
  const sb=gp.sizeBreakdown;
  if(Array.isArray(sb)&&sb.length){
    let t=0;
    for(let i=0;i<sb.length;i++){
      const e=sb[i];
      if(!e||typeof e!=='object'||!_ppieceWhole(e.qty))return bad;
      t+=e.qty;
      if(!Number.isSafeInteger(t))return bad;
    }
    return{qty:t,why:t===0?'zero-qty':''};
  }
  return bad;
}

/* ── the weekly count (no money) ──────────────────────────────────────────── */
export function _ppieceNullObj(){return Object.create(null);}
export function _ppiecePass(gp,opts){
  const id=_ppieceStr(gp.id);
  const day=ppieceDayOf(gp);
  const name=_ppieceNorm(gp.cutMaster);
  const q=ppieceQty(gp);
  const poKey=ppiecePoKey(gp.poId);
  return{id:id,day:day,name:name,key:name.toLowerCase(),q:q,poKey:poKey,
    po:poKey!==null?poKey:_ppieceStr(gp.poId).trim(),art:ppieceArticleKey(gp.articleCode)};
}
export function _ppieceByDayId(a,b){return _ppieceCmp(a.day,b.day)||_ppieceCmp(a.id,b.id);}

// passes -> {weeks, attention, marked, totals, range}. opts = {from, to, aliasMap, cancelledPoKeys, poActual}. Only gpType 'fabric'.
// from/to are inclusive days; a pass with no usable date is always listed (it cannot be proved to be outside the range).
export function ppieceWeekly(passes,opts){
  const o=opts&&typeof opts==='object'?opts:{};
  const from=_ppieceIsDay(o.from)?o.from:'',to=_ppieceIsDay(o.to)?o.to:'';
  const am=o.aliasMap&&typeof o.aliasMap==='object'?o.aliasMap:null;
  const byKey=am&&am.byKey&&typeof am.byKey==='object'?am.byKey:null;
  const conflicts=am&&am.conflicts&&typeof am.conflicts==='object'?am.conflicts:null;
  const cancelled=_ppiecePoKeySet(o.cancelledPoKeys);
  const items=[];
  (Array.isArray(passes)?passes:[]).forEach(gp=>{
    if(!gp||typeof gp!=='object'||gp.gpType!=='fabric')return;
    const it=_ppiecePass(gp,o);
    if(it.day&&((from&&it.day<from)||(to&&it.day>to)))return;
    items.push(it);
  });
  items.sort(_ppieceByDayId);
  const weekMap=new Map();
  const attention=[],marked=[];
  let pieces=0,issues=0;
  items.forEach(it=>{
    const reasons=[];
    if(!it.day)reasons.push('no-date');
    if(!it.key)reasons.push('no-master');
    if(it.q.qty===null)reasons.push('bad-qty');
    if(it.poKey!==null&&cancelled.has(it.poKey))reasons.push('po-cancelled');
    if(reasons.length){
      attention.push({gpId:it.id,why:reasons[0],reasons:reasons,day:it.day,master:it.name,poId:it.po,
        qty:it.q.qty});
      return;
    }
    const wk=ppieceWeekStart(it.day);
    let w=weekMap.get(wk);
    if(!w){w={weekStart:wk,weekEnd:ppieceWeekEnd(it.day),cells:new Map()};weekMap.set(wk,w);}
    let c=w.cells.get(it.key);
    if(!c){
      const conflict=!!(conflicts&&_ppieceHas(conflicts,it.key));
      const linked=!conflict&&byKey&&_ppieceHas(byKey,it.key)&&byKey[it.key]!=null?String(byKey[it.key]):null;
      c={key:it.key,name:it.name,pieces:0,issues:0,days:_ppieceNullObj(),byPo:new Map(),linked:linked,conflict:conflict,
        link:conflict?'conflict':(linked!==null?'linked':'unlinked')};
      w.cells.set(it.key,c);
    }
    const q=it.q.qty;
    c.pieces+=q;c.issues+=1;
    c.days[it.day]=(c.days[it.day]||0)+q;
    const pk=it.po+'\u0000'+it.art;
    let r=c.byPo.get(pk);
    if(!r){r={poId:it.po,articleCode:it.art,pieces:0,gpIds:[],poKey:it.poKey};c.byPo.set(pk,r);}
    r.pieces+=q;r.gpIds.push(it.id);
    pieces+=q;issues+=1;
    const mk=[];
    if(c.link==='conflict')mk.push('alias-conflict');
    else if(c.link==='unlinked')mk.push('unlinked');
    if(it.q.why==='zero-qty')mk.push('zero-qty');
    if(mk.length)marked.push({gpId:it.id,why:mk[0],reasons:mk,day:it.day,master:it.name,poId:it.po,qty:q});
  });
  const weeks=Array.from(weekMap.values()).sort((a,b)=>_ppieceCmp(a.weekStart,b.weekStart)).map(w=>({
    weekStart:w.weekStart,weekEnd:w.weekEnd,
    masters:Array.from(w.cells.values()).sort((a,b)=>_ppieceCmp(a.name.toLowerCase(),b.name.toLowerCase())||_ppieceCmp(a.key,b.key)).map(c=>{
      const days=_ppieceNullObj();
      Object.keys(c.days).sort().forEach(d=>{days[d]=c.days[d];});
      const byPo=Array.from(c.byPo.values()).sort((a,b)=>_ppieceCmp(a.poId,b.poId)||_ppieceCmp(a.articleCode,b.articleCode)).map(r=>{
        const actual=_ppieceActualOf(o.poActual,r.poKey);
        return{poId:r.poId,articleCode:r.articleCode,pieces:r.pieces,gpIds:r.gpIds,actualCut:actual,
          actualDiff:actual===null?null:actual-r.pieces};
      });
      return{key:c.key,name:c.name,pieces:c.pieces,issues:c.issues,days:days,byPo:byPo,linked:c.linked,conflict:c.conflict,link:c.link};
    })}));
  return{weeks:weeks,attention:attention,marked:marked,totals:{pieces:pieces,issues:issues,attention:attention.length},
    range:{from:from,to:to}};
}

/* ── aliases ──────────────────────────────────────────────────────────────── */
// Active, on piece pay: the filter a caller applies before ppieceAliasMap (this file does not apply it itself).
export function ppieceAliasEligible(emp){
  return !!emp&&typeof emp==='object'&&emp.status!=='inactive'&&emp.payType==='piece';
}
// {byKey:{key:empId}, conflicts:{key:[empIds]}}: one person -> byKey; two or more distinct people -> conflicts (and NOT byKey).
export function ppieceAliasMap(emps){
  const byKey=_ppieceNullObj(),conflicts=_ppieceNullObj(),owners=new Map();
  (Array.isArray(emps)?emps:[]).forEach(e=>{
    if(!e||typeof e!=='object')return;
    const id=_ppieceEmpId(e),key=ppieceKey(e.cutMasterAlias);
    if(!id||!key)return;
    if(!owners.has(key))owners.set(key,new Set());
    owners.get(key).add(id);
  });
  Array.from(owners.keys()).sort().forEach(key=>{
    const ids=Array.from(owners.get(key)).sort();
    if(ids.length===1)byKey[key]=ids[0];
    else conflicts[key]=ids;
  });
  return{byKey:byKey,conflicts:conflicts};
}

/* ── rates ────────────────────────────────────────────────────────────────── */
export function _ppieceRateUsable(r){
  return !!r&&typeof r==='object'&&_ppieceIsDay(r.effectiveFrom)&&PPIECE_UNITS.indexOf(r.unit)!==-1
    &&Number.isSafeInteger(r.ratePaisa)&&r.ratePaisa>=1&&r.ratePaisa<=PPIECE_RATE_MAX_PAISA;
}
export function _ppieceRateId(r){const v=r&&(r.id||r._id);return typeof v==='string'||typeof v==='number'?String(v):'';}
export function _ppieceCreated(r){return typeof r.createdAt==='number'&&isFinite(r.createdAt)?r.createdAt:0;}
// Newest first: later effectiveFrom, later createdAt, then the larger id.
export function _ppieceRateOrder(a,b){
  return _ppieceCmp(b.effectiveFrom,a.effectiveFrom)||_ppieceCmp(_ppieceCreated(b),_ppieceCreated(a))||_ppieceCmp(_ppieceRateId(b),_ppieceRateId(a));
}
// The rate in force for an operation, article and work day: {rate, scope:'article'|'generic'|null, conflict, skipped}.
// Only status 'active' docs of the operation, effectiveFrom <= day. An article match beats a generic rate (even a newer generic
// one); within a scope the latest effectiveFrom wins, then the latest createdAt, then the larger id. `conflict` = two usable docs
// share the winner's scope and effectiveFrom (the winner is still returned; the caller flags it). `skipped` = ids of active
// docs of this operation that could not be used (bad rate / unit / day): a caller shows them, they never become a fallback.
export function ppieceRateFor(rates,op,articleCode,day){
  const none={rate:null,scope:null,conflict:false,skipped:[]};
  if(!Array.isArray(rates))return none;
  const art=ppieceArticleKey(articleCode);
  const mine=[],skipped=[];
  rates.forEach(r=>{
    if(!r||typeof r!=='object'||r.status!=='active'||r.operation!==op)return;
    if(!_ppieceRateUsable(r)){skipped.push(_ppieceRateId(r));return;}
    mine.push(r);
  });
  skipped.sort();
  none.skipped=skipped;
  if(!_ppieceIsDay(day))return none;
  const inForce=mine.filter(r=>r.effectiveFrom<=day);
  const pick=(list,scope)=>{
    if(!list.length)return null;
    const sorted=list.slice().sort(_ppieceRateOrder),w=sorted[0];
    const ties=sorted.filter(r=>r.effectiveFrom===w.effectiveFrom).length;
    return{rate:w,scope:scope,conflict:ties>1,skipped:skipped};
  };
  const article=art?inForce.filter(r=>ppieceArticleKey(r.articleCode)===art):[];
  const generic=inForce.filter(r=>ppieceArticleKey(r.articleCode)==='');
  return pick(article,'article')||pick(generic,'generic')||none;
}
// Whole rupees for qty pieces at ratePaisa per piece (or per dozen): ONE rounding, half up, integer arithmetic. null when an
// input is not a whole number / a known unit, the rate is outside 1..PPIECE_RATE_MAX_PAISA, or the product is not exact.
export function ppieceAmount(qty,ratePaisa,unit){
  if(!_ppieceWhole(qty)||!Number.isSafeInteger(ratePaisa)||ratePaisa<1||ratePaisa>PPIECE_RATE_MAX_PAISA)return null;
  if(unit!=='piece'&&unit!=='dozen')return null;
  const p=qty*ratePaisa;
  if(!Number.isSafeInteger(p))return null;
  const a=p+(unit==='piece'?50:600),b=unit==='piece'?100:1200;
  if(!Number.isSafeInteger(a))return null;
  return(a-a%b)/b;
}

/* ── earnings of one master for one period ────────────────────────────────── */
// empKey: the person's alias key. period: {periodStart, periodEnd}. opts = {paidPassIds, cancelledPoKeys, poActual, op, aliasMap, empId}.
// -> {lines, pieceGross, passIds, unrated, attention, excluded, rateConflicts, rateSkipped, problem}
//   lines: [{articleCode, rateId, ratePaisa, unit, effectiveFrom, rateScope, qty, amount, passes:[{gpId, poId, day, qty, actualCut}]}]
//   passes of this master in the period that are rated and not paid/cancelled are grouped by (article, rate) and each line is
//   rounded once. unrated passes are NOT paid and NOT locked (listed). attention: no-date, bad-qty, po-cancelled passes of this
//   master. excluded: passes already paid ('paid'). problem: '' or the code that made the whole result empty (bad-key,
//   bad-period, alias-conflict, alias-unlinked, overflow). With opts.aliasMap and opts.empId the key must belong to that person.
export function ppieceEarnings(empKey,passes,rates,period,opts){
  const o=opts&&typeof opts==='object'?opts:{};
  const res={lines:[],pieceGross:0,passIds:[],unrated:[],attention:[],excluded:[],rateConflicts:[],rateSkipped:[],problem:''};
  const key=ppieceKey(empKey);
  if(!key){res.problem='bad-key';return res;}
  const ps=period&&period.periodStart,pe=period&&period.periodEnd;
  if(!_ppieceIsDay(ps)||!_ppieceIsDay(pe)||ps>pe){res.problem='bad-period';return res;}
  if(o.aliasMap&&typeof o.aliasMap==='object'){
    const am=o.aliasMap;
    if(am.conflicts&&typeof am.conflicts==='object'&&_ppieceHas(am.conflicts,key)){res.problem='alias-conflict';return res;}
    const holder=am.byKey&&typeof am.byKey==='object'&&_ppieceHas(am.byKey,key)?String(am.byKey[key]):null;
    if(holder===null||(o.empId!=null&&holder!==String(o.empId))){res.problem='alias-unlinked';return res;}
  }
  const op=typeof o.op==='string'&&o.op?o.op:PPIECE_OP_CUTTING;
  const paid=_ppieceIdSet(o.paidPassIds),cancelled=_ppiecePoKeySet(o.cancelledPoKeys);
  const items=[];
  (Array.isArray(passes)?passes:[]).forEach(gp=>{
    if(!gp||typeof gp!=='object'||gp.gpType!=='fabric')return;
    if(ppieceKey(gp.cutMaster)!==key)return;
    items.push(_ppiecePass(gp,o));
  });
  items.sort(_ppieceByDayId);
  const groups=new Map(),conflictSeen=new Set(),skippedSeen=new Set();
  for(let i=0;i<items.length;i++){
    const it=items[i];
    if(!it.day){res.attention.push({gpId:it.id,why:'no-date',day:'',poId:it.po,qty:it.q.qty});continue;}
    if(it.day<ps||it.day>pe)continue;
    if(paid.has(it.id)){res.excluded.push({gpId:it.id,why:'paid',day:it.day,poId:it.po,qty:it.q.qty});continue;}
    if(it.q.qty===null){res.attention.push({gpId:it.id,why:'bad-qty',day:it.day,poId:it.po,qty:null});continue;}
    if(it.poKey!==null&&cancelled.has(it.poKey)){res.attention.push({gpId:it.id,why:'po-cancelled',day:it.day,poId:it.po,qty:it.q.qty});continue;}
    const rr=ppieceRateFor(rates,op,it.art,it.day);
    rr.skipped.forEach(id=>{if(!skippedSeen.has(id)){skippedSeen.add(id);res.rateSkipped.push(id);}});
    if(!rr.rate){res.unrated.push({gpId:it.id,poId:it.po,day:it.day,articleCode:it.art,qty:it.q.qty});continue;}
    const r=rr.rate,rid=_ppieceRateId(r);
    if(rr.conflict&&!conflictSeen.has(rid)){conflictSeen.add(rid);res.rateConflicts.push({rateId:rid,articleCode:ppieceArticleKey(r.articleCode),effectiveFrom:r.effectiveFrom});}
    const gk=[it.art,rid,r.effectiveFrom,r.ratePaisa,r.unit].join('\u0000');
    let g=groups.get(gk);
    if(!g){g={articleCode:it.art,rateId:rid,ratePaisa:r.ratePaisa,unit:r.unit,effectiveFrom:r.effectiveFrom,rateScope:rr.scope,qty:0,amount:0,passes:[]};groups.set(gk,g);}
    g.qty+=it.q.qty;
    g.passes.push({gpId:it.id,poId:it.po,day:it.day,qty:it.q.qty,actualCut:_ppieceActualOf(o.poActual,it.poKey)});
    res.passIds.push(it.id);
  }
  const lines=Array.from(groups.values()).sort((a,b)=>_ppieceCmp(a.articleCode,b.articleCode)||_ppieceCmp(a.effectiveFrom,b.effectiveFrom)||_ppieceCmp(a.rateId,b.rateId));
  let gross=0;
  for(let i=0;i<lines.length;i++){
    const a=ppieceAmount(lines[i].qty,lines[i].ratePaisa,lines[i].unit);
    if(a===null||!Number.isSafeInteger(gross+a)){
      return{lines:[],pieceGross:0,passIds:[],unrated:res.unrated,attention:res.attention,excluded:res.excluded,rateConflicts:[],
        rateSkipped:res.rateSkipped,problem:'overflow'};
    }
    lines[i].amount=a;gross+=a;
  }
  res.lines=lines;res.pieceGross=gross;res.passIds.sort();
  res.rateConflicts.sort((a,b)=>_ppieceCmp(a.rateId,b.rateId));res.rateSkipped.sort();
  return res;
}

/* ── reference monthly income ─────────────────────────────────────────────── */
// The person's PAID weekly piece slips, newest periodEnd first, at most 8 (earnings = grossSalary, pieces + owner adjustment, E4).
// 4 or more slips -> amount = round(sum / n * 52 / 12), ONE rounding at the end, half up; 8 slips basis 'auto8', 4-7 'auto'.
// Fewer than 4 -> amount null, basis 'owner-needed' (the owner types a value). weeks = slips used; slipIds newest first.
export function ppieceReferenceIncome(paidSlips){
  const seen=new Set(),list=[];
  (Array.isArray(paidSlips)?paidSlips:[]).forEach(s=>{
    if(!s||typeof s!=='object'||s.status!=='paid'||s.cycle!=='weekly'||s.payType!=='piece')return;
    if(!_ppieceIsDay(s.periodEnd)||!_ppieceWhole(s.grossSalary))return;
    const id=_ppieceStr(s.id!=null?s.id:s._id);
    if(id&&seen.has(id))return;
    if(id)seen.add(id);
    list.push({id:id,end:s.periodEnd,start:_ppieceIsDay(s.periodStart)?s.periodStart:'',gross:s.grossSalary});
  });
  list.sort((a,b)=>_ppieceCmp(b.end,a.end)||_ppieceCmp(b.start,a.start)||_ppieceCmp(b.id,a.id));
  const used=list.slice(0,PPIECE_REF_MAX_WEEKS),n=used.length;
  const slipIds=used.map(x=>x.id);
  if(n<PPIECE_REF_MIN_WEEKS)return{amount:null,weeks:n,basis:'owner-needed',slipIds:slipIds};
  let sum=0;used.forEach(x=>{sum+=x.gross;});
  // round(sum*52/(12*n)) half up, exactly: floor((2*52*sum + 12n) / (24n))
  const num=104*sum+12*n,den=24*n;
  if(!Number.isSafeInteger(num))return{amount:null,weeks:n,basis:'owner-needed',slipIds:slipIds};
  return{amount:(num-num%den)/den,weeks:n,basis:n>=PPIECE_REF_MAX_WEEKS?'auto8':'auto',slipIds:slipIds};
}

/* ── what a piece payslip writer must refuse or warn about ────────────────── */
export function _ppieceAdj(slip){
  const a=slip.pieceAdjustment;
  if(a==null)return{present:false,amount:0,reason:'',bad:false};
  if(typeof a!=='object'||Array.isArray(a))return{present:true,amount:0,reason:'',bad:true};
  if(typeof a.amount!=='number'||!Number.isSafeInteger(a.amount))return{present:true,amount:0,reason:_ppieceStr(a.reason),bad:true};
  return{present:true,amount:a.amount===0?0:a.amount,reason:_ppieceStr(a.reason),bad:false};
}
// (slip, emp, period, opts) -> {refuse:[codes], warn:[codes]}, each list de-duplicated in the order of PPIECE_*_CODES.
// slip: a piece payslip as built (pieceLines, pieceGross, pieceAdjustment, piecePassIds, pieceUnrated, pieceAliasKey, grossSalary,
// periodStart/periodEnd). emp: the employee ({payType, payCycle, cutMasterAlias, _id|id}). period: {periodStart, periodEnd}.
// opts = {aliasMap}: REQUIRED to check the alias; without it the alias cannot be verified and 'unread' refuses.
// The writer must also re-read the passes, rates and locks itself; this only judges the slip it is handed.
export function ppieceSlipProblems(slip,emp,period,opts){
  const refuse=new Set(),warn=new Set();
  const o=opts&&typeof opts==='object'?opts:{};
  const sl=slip&&typeof slip==='object'?slip:null;
  const em=emp&&typeof emp==='object'?emp:null;
  if(!sl||!em){refuse.add('not-piece');return _ppieceCodes(refuse,warn);}
  if(em.payType!=='piece'||sl.payType!=='piece')refuse.add('not-piece');
  // weekly, Monday-Sunday
  const ps=period&&period.periodStart,pe=period&&period.periodEnd;
  const weekly=_ppieceIsDay(ps)&&_ppieceIsDay(pe)&&ppieceWeekStart(ps)===ps&&ppieceWeekEnd(ps)===pe;
  if(em.payCycle!=='weekly'||!weekly||(sl.cycle!=null&&sl.cycle!=='weekly'))refuse.add('piece-not-weekly');
  if(weekly&&(sl.periodStart!==ps||sl.periodEnd!==pe))refuse.add('period-mismatch');
  // alias
  const key=ppieceKey(em.cutMasterAlias);
  if(!key)refuse.add('no-alias');
  else{
    const am=o.aliasMap&&typeof o.aliasMap==='object'?o.aliasMap:null;
    if(!am||!am.byKey||typeof am.byKey!=='object'||!am.conflicts||typeof am.conflicts!=='object')refuse.add('unread');
    else if(_ppieceHas(am.conflicts,key))refuse.add('alias-conflict');
    else if(!_ppieceHas(am.byKey,key)||String(am.byKey[key])!==_ppieceEmpId(em))refuse.add('alias-unlinked');
    if(sl.pieceAliasKey!==key)refuse.add('alias-changed');
  }
  // lines
  const lines=sl.pieceLines;
  let amountSum=0,linesOk=Array.isArray(lines),passSeen=new Set(),dup=false,outOfPeriod=false;
  if(linesOk){
    lines.forEach(l=>{
      if(!l||typeof l!=='object'||!Array.isArray(l.passes)){linesOk=false;return;}
      const expect=ppieceAmount(l.qty,l.ratePaisa,l.unit);
      if(expect===null||l.amount!==expect||!_ppieceIsDay(l.effectiveFrom)||(l.rateScope!=='article'&&l.rateScope!=='generic')){linesOk=false;return;}
      let q=0;
      l.passes.forEach(p=>{
        if(!p||typeof p!=='object'||typeof p.gpId!=='string'||!p.gpId||!_ppieceWhole(p.qty)||!_ppieceIsDay(p.day)){linesOk=false;return;}
        q+=p.qty;
        if(passSeen.has(p.gpId))dup=true;
        passSeen.add(p.gpId);
        if(weekly&&(p.day<ps||p.day>pe))outOfPeriod=true;
      });
      if(q!==l.qty)linesOk=false;
      amountSum+=expect;
    });
  }
  if(!linesOk)refuse.add('lines-invalid');
  if(outOfPeriod)refuse.add('pass-out-of-period');
  // pass list agrees with the lines
  const ids=Array.isArray(sl.piecePassIds)?sl.piecePassIds:null;
  if(!ids||!linesOk||dup)refuse.add('passes-mismatch');
  else{
    const a=ids.slice().sort(),b=Array.from(passSeen).sort();
    if(a.length!==b.length||a.some((v,i)=>v!==b[i]))refuse.add('passes-mismatch');
  }
  // money
  const adj=_ppieceAdj(sl);
  if(adj.bad)refuse.add('adjustment-amount');
  else{
    if(adj.amount!==0&&adj.reason.trim().length<PPIECE_ADJ_REASON_MIN)refuse.add('adjustment-reason');
    if(linesOk&&amountSum+adj.amount<0)refuse.add('adjustment-too-large');
  }
  if(linesOk&&!adj.bad&&!(amountSum+adj.amount<0)){
    if(sl.pieceGross!==amountSum||sl.grossSalary!==amountSum+adj.amount)refuse.add('gross-mismatch');
  }
  // warnings (never refusals)
  if(ids&&ids.length===0)warn.add('piece-empty');
  if(Array.isArray(sl.pieceUnrated)&&sl.pieceUnrated.length)warn.add('piece-unrated');
  return _ppieceCodes(refuse,warn);
}
export function _ppieceCodes(refuse,warn){
  return{refuse:PPIECE_REFUSAL_CODES.filter(c=>refuse.has(c)),warn:PPIECE_WARNING_CODES.filter(c=>warn.has(c))};
}

