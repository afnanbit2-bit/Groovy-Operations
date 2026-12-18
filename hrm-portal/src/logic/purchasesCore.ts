// @ts-nocheck
// Employee purchases as pure decisions: a mechanical copy of js/purchases-core.js with `export` on each top-level declaration and the node `module.exports` guard removed.
// The cross-check against ppolDiscountFor / ppolDiscountPrice (guarded `typeof` in the original, always loaded in the app) is satisfied by the imports below.
// Parity: tests/payroll.parity.test.ts runs the original beside it.
import { ppolDiscountFor, ppolDiscountPrice } from './ppol'
/* Groovy Operations — purchases-core.js (Dec 2026, Phase D, D1)
   Employee purchases as PURE decisions: the staff-discount money of one purchase line, the stock warning from the Shopify
   inventory snapshot, the article search, the form's refusals, the record a purchase is stored as, and the payslip side (which
   recorded purchases a payslip itemises, which credits it applies, what is due, what is refunded) plus the ERP worklists.
   Plain classic script, NO import/export, no DOM, no database, no session and no clock: every input is an argument (callers
   pass `nowMs`). Everything is prefixed `pbuy` / `PBUY` (top-level names are shared by every classic script); this file's
   private helpers are prefixed `_pbuyc` so no other file's `_pbuy…` helper can collide with them. A guarded `module.exports`
   at the foot lets plain node tests require it; in the browser it does nothing.

   Loaded right AFTER js/payroll-policy.js. At CALL time (never while loading) it cross-checks the money against
   ppolDiscountPrice / ppolDiscountFor when they exist; a DISAGREEMENT is a refusal (null), never a guess. Without them the file's
   own integer arithmetic stands (it is the same formula; the tests hold the two equal).

   Money is whole rupees. discount = floor((listTotal x pct + 50) / 100) — the ONE rounding (half up), integer arithmetic only,
   the same form firestore.rules uses. A check that cannot be made (an input missing or unread) REFUSES; it never allows.
   Days are 'YYYY-MM-DD' Pakistan days; the clock is the `nowMs` argument (UTC milliseconds; Pakistan = UTC+5, no DST).

   Public API (names and argument orders are fixed; other files code against them):
     constants PBUY_QTY_MAX PBUY_BACKDATE_DAYS PBUY_SNAP_STALE_H PBUY_ERP_OVERDUE_MS PBUY_MAX_ITEMS_PER_SLIP
               PBUY_GRADES PBUY_STOCK_WARNS PBUY_CREATE_FIELDS PBUY_NOTE_MAX PBUY_NAME_MAX
     pbuyLine(unitPrice,qty,pct)                       {listTotal,discount,finalPrice} or null
     pbuyDiscountPct(grade,ladder)                     whole percent from a COMPLETE valid ladder, else null
     pbuyPricing(unitPrice,qty,grade,ladder)           {discountPct,listTotal,discount,finalPrice} or null (cross-checked)
     pbuyArticleName(prod)                             'Title · Color · Size' (<= 200 characters)
     pbuyDayOk(day) / pbuyAddDays(day,n)               calendar helpers ('' when not a real day)
     pbuySnapDay(nowMs)                                {today,yesterday} Pakistan days, or null
     pbuyStock(snapDoc,invItemId,nowMs)                {available,warn,day,ageH}
     pbuySearch(products,q,opts)                       ranked active variants (opts.limit)
     pbuySlipItems(purchases,empId,periodEnd)          {items,itemsTotal,ids,skipped,tooMany,problem}
     pbuySlipCredits(purchases,empId)                  {credits,total,ids,skipped,problem}
     pbuyTooMany(items,credits)                        true when items + credits exceed PBUY_MAX_ITEMS_PER_SLIP (a SLIP that lists more is refused at approve/pay)
     pbuyCapLines(items,credits[,max])                 the oldest lines THIS payslip bills (credits first) + how many wait for the next one
     pbuyOpenLines(purchases,empId)                    recorded purchases + unapplied credits of one person (the Record form's cap warning)
     pbuyWaitingText(waitingItems,waitingCredits)      the plain "N more purchases wait for the next payslip" sentence ('' when none)
     pbuyPurchasesDue(itemsTotal,carryPur,creditsTotal,flatDue)   {due,creditsOffset,refund,ok}
     pbuyErpLists(purchases,nowMs)                     {todo,overdue,returns,problem}
     pbuyRecordProblems(input,ctx)                     [{code,text,what?}]
     pbuyBuildRecord(input,ctx)                        the document to create (exactly PBUY_CREATE_FIELDS) or null
     pbuyBillData(recs)                                the data of the printed bill (print type 'employee-purchase-bill') from STORED purchase
                                                       documents only (one, or several of one employee), or null; sums the stored line figures

   pbuyRecordProblems input: {employeeId, employee (the staff_directory data: name, active, grade, ...), ladder (hrm_discounts/current
   .ladder), variantId, product (the shopify_products data: sku, product_title, color, size, price), qty, date, note}; ctx: {nowMs}.
   For employee, ladder and product: `undefined` = the read did not happen / failed (code 'unread'), `null` = read, not there. */

export const PBUY_QTY_MAX=50;
export const PBUY_BACKDATE_DAYS=7;
export const PBUY_SNAP_STALE_H=26;
export const PBUY_ERP_OVERDUE_MS=48*3600*1000;
/* 18 = a CONSERVATIVE HYPOTHESIS, not a measurement. Marking a payslip paid bills every itemised purchase and applies every credit in ONE commit,
   and each billed purchase's update rule reads the payslip with getAfter(). The documented production limit is 20 document accesses per commit;
   the emulator does NOT count getAfter() against it (measured, tests/rules-emulator-hrm.js 6g), so the real production ceiling is unknown
   (hypothesis: about 19 billed items). 18 keeps clear of it: an over-limit payslip is refused at SAVE with a clear message instead of failing at pay
   time with an opaque permission error. The owner may raise it after measuring on the live project. */
export const PBUY_MAX_ITEMS_PER_SLIP=18;
export const PBUY_NOTE_MAX=200;
export const PBUY_NAME_MAX=200;
export const PBUY_GRADES=['P1','P2','P3','P4','P5'];
export const PBUY_STOCK_WARNS=['','zero','negative','stale','missing','unread'];
/* Exactly the fields written at CREATE (the rules' hasOnly + hasAll list; a test holds the two equal). */
export const PBUY_CREATE_FIELDS=['employeeId','employeeName','grade','discountPct','variantId','sku','productTitle','color','size','articleName',
  'qty','unitPrice','listTotal','discount','finalPrice','date','createdAt','enteredBy','enteredByName','status','billedOnPayslip','billedAt',
  'erpStockDone','stockAtEntry','snapshotDay','stockWarn','note'];

// ── small helpers ───────────────────────────────────────────────────────────────────────────────────────────────────────
export function _pbuycIsInt(n){return typeof n==='number'&&Number.isSafeInteger(n);}
export function _pbuycStr(v){return typeof v==='string'?v:'';}
export function _pbuycNowOk(ms){return typeof ms==='number'&&isFinite(ms)&&ms>=0&&ms<=4102444800000;}  // 1970 .. 2100
export function _pbuycDayNum(s){      // whole days since 1970-01-01 of a REAL calendar day 'YYYY-MM-DD', else NaN
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return NaN;
  const y=+s.slice(0,4),m=+s.slice(5,7),d=+s.slice(8,10),t=Date.UTC(y,m-1,d);
  if(!isFinite(t))return NaN;
  const c=new Date(t);
  if(c.getUTCFullYear()!==y||c.getUTCMonth()!==m-1||c.getUTCDate()!==d)return NaN;
  return Math.round(t/86400000);
}
export function _pbuycDayStr(n){return new Date(n*86400000).toISOString().slice(0,10);}
export function pbuyDayOk(day){return !isNaN(_pbuycDayNum(day));}
export function pbuyAddDays(day,n){
  const d=_pbuycDayNum(day);
  if(isNaN(d)||!_pbuycIsInt(n))return '';
  const r=d+n;
  return(r<0||r>47482)?'':_pbuycDayStr(r);   // 1970 .. 2099
}
export function _pbuycMs(v){          // a Firestore Timestamp (toMillis / seconds), a Date, an ISO string or a number -> ms, else null
  try{
    if(typeof v==='number')return isFinite(v)?v:null;
    if(v&&typeof v==='object'){
      if(typeof v.toMillis==='function'){const m=v.toMillis();return typeof m==='number'&&isFinite(m)?m:null;}
      if(typeof v.getTime==='function'){const m=v.getTime();return typeof m==='number'&&isFinite(m)?m:null;}
      const s=typeof v.seconds==='number'?v.seconds:(typeof v._seconds==='number'?v._seconds:null);
      if(s!==null&&isFinite(s)){
        const ns=typeof v.nanoseconds==='number'?v.nanoseconds:(typeof v._nanoseconds==='number'?v._nanoseconds:0);
        return s*1000+Math.floor((isFinite(ns)?ns:0)/1e6);
      }
      return null;
    }
    if(typeof v==='string'&&v){const m=Date.parse(v);return isFinite(m)?m:null;}
  }catch(e){}
  return null;
}
export function _pbuycDocId(p){return p&&typeof p==='object'?String(p._id!==undefined&&p._id!==null&&p._id!==''?p._id:(p.id!==undefined&&p.id!==null?p.id:'')):'';}

// ── money ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
/* The money of one purchase line. unitPrice a whole number >= 1 (a string or a fraction is refused, never rounded), qty a whole
   number 1..PBUY_QTY_MAX, pct a whole percent 0..100. discount = floor((listTotal x pct + 50) / 100) (half up, the one rounding);
   finalPrice = listTotal - discount. null for anything else (also when the figures would leave the safe-integer range). */
export function pbuyLine(unitPrice,qty,pct){
  if(!_pbuycIsInt(unitPrice)||unitPrice<1)return null;
  if(!_pbuycIsInt(qty)||qty<1||qty>PBUY_QTY_MAX)return null;
  if(!_pbuycIsInt(pct)||pct<0||pct>100)return null;
  const listTotal=unitPrice*qty;
  if(!Number.isSafeInteger(listTotal*100+50))return null;
  const discount=Math.floor((listTotal*pct+50)/100);
  return{listTotal,discount,finalPrice:listTotal-discount};
}
/* The ladder percent for a grade. The ladder (hrm_discounts/current.ladder) must be a COMPLETE valid ladder — a whole percent
   0..100 for each of P1..P5, as ppolPolicy requires; anything less is refused (no default is ever invented). */
export function pbuyDiscountPct(grade,ladder){
  if(typeof grade!=='string'||PBUY_GRADES.indexOf(grade)<0)return null;
  if(!ladder||typeof ladder!=='object'||Array.isArray(ladder))return null;
  for(let i=0;i<PBUY_GRADES.length;i++){const x=ladder[PBUY_GRADES[i]];if(!_pbuycIsInt(x)||x<0||x>100)return null;}
  return ladder[grade];
}
/* pbuyDiscountPct + pbuyLine in one step, cross-checked against Phase C's ppolDiscountFor / ppolDiscountPrice when they are
   loaded: any disagreement returns null (the two definitions must never differ). */
export function pbuyPricing(unitPrice,qty,grade,ladder){
  const pct=pbuyDiscountPct(grade,ladder);
  if(pct===null)return null;
  const line=pbuyLine(unitPrice,qty,pct);
  if(!line)return null;
  if(typeof ppolDiscountFor==='function'){
    let p;try{p=ppolDiscountFor(grade,{discountLadder:ladder});}catch(e){return null;}
    if(p!==pct)return null;
  }
  if(typeof ppolDiscountPrice==='function'){
    let d;try{d=ppolDiscountPrice(line.listTotal,pct);}catch(e){return null;}
    if(!d||d.discount!==line.discount||d.final!==line.finalPrice)return null;
  }
  return{discountPct:pct,listTotal:line.listTotal,discount:line.discount,finalPrice:line.finalPrice};
}
/* 'Title · Color · Size', the parts that are empty dropped, at most PBUY_NAME_MAX characters. */
export function pbuyArticleName(prod){
  const p=(prod&&typeof prod==='object')?prod:{};
  const parts=[_pbuycStr(p.product_title!==undefined?p.product_title:p.title),_pbuycStr(p.color),_pbuycStr(p.size)]
    .map(x=>x.trim()).filter(Boolean);
  return parts.join(' · ').slice(0,PBUY_NAME_MAX);
}

// ── stock ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
/* The Pakistan day of `nowMs` and the day before it; null when nowMs is not a usable time. */
export function pbuySnapDay(nowMs){
  if(!_pbuycNowOk(nowMs))return null;
  const t=Math.floor((nowMs+5*3600*1000)/86400000);
  return{today:_pbuycDayStr(t),yesterday:_pbuycDayStr(t-1)};
}
/* The units a snapshot document holds for one inventory item, and the warning to show. The caller passes the document's data:
   null / undefined / not an object = the read did not work ('unread'). A readable snapshot with no record for the item, or a
   record whose `available` is not a whole number, is 'missing' (available null — an unknown is NEVER 0). A negative figure is
   shown as it is ('negative'), 0 is 'zero'; a snapshot older than PBUY_SNAP_STALE_H hours (or whose time cannot be read) is
   'stale'. When several apply the stronger wins: negative, zero, stale. Warn only: the caller never blocks on it. */
export function pbuyStock(snapDoc,invItemId,nowMs){
  const bad={available:null,warn:'unread',day:'',ageH:null};
  if(!snapDoc||typeof snapDoc!=='object'||Array.isArray(snapDoc))return bad;
  const d0=_pbuycStr(snapDoc.date)||_pbuycStr(snapDoc.day)||_pbuycStr(snapDoc._id)||_pbuycStr(snapDoc.id);
  const day=pbuyDayOk(d0)?d0:'';
  const at=_pbuycMs(snapDoc.snapshot_at);
  let ageH=null,ageRaw=null;
  if(at!==null&&_pbuycNowOk(nowMs)){ageRaw=(nowMs-at)/3600000;ageH=Math.round(ageRaw*10)/10;}
  const items=(snapDoc.items&&typeof snapDoc.items==='object'&&!Array.isArray(snapDoc.items))?snapDoc.items:null;
  const key=(typeof invItemId==='string'||typeof invItemId==='number')&&String(invItemId)!==''?String(invItemId):'';
  const rec=(items&&key&&Object.prototype.hasOwnProperty.call(items,key))?items[key]:null;
  const av=(rec&&typeof rec==='object')?rec.available:undefined;
  if(!_pbuycIsInt(av))return{available:null,warn:'missing',day,ageH};
  const stale=ageRaw===null||ageRaw>PBUY_SNAP_STALE_H;
  const warn=av<0?'negative':av===0?'zero':stale?'stale':'';
  return{available:av,warn,day,ageH};
}

// ── search ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
/* Variants (shopify_products documents) matching `q`, best first: active only with a selling price above 0; an exact SKU first,
   then a SKU that starts with the text (a single word), then every word found in title / colour / size / SKU. Ties by name,
   SKU and id (a total order: the same answer whatever order the products arrive in). opts.limit (default 8, 1..50). */
export function pbuySearch(products,q,opts){
  const raw=String(q===undefined||q===null?'':q).trim().toLowerCase();
  const words=raw.split(/\s+/).filter(Boolean);
  if(!words.length||!Array.isArray(products))return[];
  let limit=opts&&typeof opts==='object'&&_pbuycIsInt(opts.limit)?opts.limit:8;
  limit=Math.max(1,Math.min(50,limit));
  const out=[];
  products.forEach(v=>{
    if(!v||typeof v!=='object'||v.status!=='active')return;
    if(typeof v.price!=='number'||!isFinite(v.price)||v.price<=0)return;
    const sku=_pbuycStr(v.sku).toLowerCase();
    let rank;
    if(sku&&sku===raw)rank=0;
    else if(sku&&words.length===1&&sku.indexOf(raw)===0)rank=1;
    else{
      const hay=(pbuyArticleName(v)+' '+sku).toLowerCase();
      if(!words.every(w=>hay.indexOf(w)>=0))return;
      rank=2;
    }
    out.push({v,rank,name:pbuyArticleName(v).toLowerCase(),sku,id:_pbuycDocId(v)});
  });
  const cmp=(a,b)=>a<b?-1:a>b?1:0;
  out.sort((a,b)=>a.rank-b.rank||cmp(a.name,b.name)||cmp(a.sku,b.sku)||cmp(a.id,b.id));
  return out.slice(0,limit).map(x=>x.v);
}

// ── the payslip side ────────────────────────────────────────────────────────────────────────────────────────────────────
export function _pbuycMoneyOk(p){     // a stored purchase's whole money chain is consistent (never trust a stored figure blindly)
  if(!_pbuycIsInt(p.unitPrice)||p.unitPrice<1||!_pbuycIsInt(p.qty)||p.qty<1||p.qty>PBUY_QTY_MAX)return false;
  if(!_pbuycIsInt(p.discountPct)||p.discountPct<0||p.discountPct>100)return false;
  const l=pbuyLine(p.unitPrice,p.qty,p.discountPct);
  return!!l&&p.listTotal===l.listTotal&&p.discount===l.discount&&p.finalPrice===l.finalPrice;
}
/* The purchases a payslip for `empId` ending `periodEnd` itemises: status 'recorded', not on any payslip yet, dated on or before
   the period's last day; ordered by date then id. A document with bad money (a figure that does not follow from price x qty and
   the stored percent), no id, or listed twice is SKIPPED and named in `skipped` — never guessed. `problem` is '' or 'bad-period' /
   'bad-employee' when the question could not be asked (then items is empty; the caller must refuse). `tooMany` is true when more
   than PBUY_MAX_ITEMS_PER_SLIP were found (pbuyCapLines then picks the oldest ones for this payslip; the rest wait). Item shape (no grade):
   {id,date,articleName,sku,qty,unitPrice,listTotal,discountPct,discount,finalPrice}. */
export function pbuySlipItems(purchases,empId,periodEnd){
  const res={items:[],itemsTotal:0,ids:[],skipped:[],tooMany:false,problem:''};
  if(typeof empId!=='string'||!empId){res.problem='bad-employee';return res;}
  if(!pbuyDayOk(periodEnd)){res.problem='bad-period';return res;}
  if(!Array.isArray(purchases))return res;
  const seen={};
  const rows=[];
  purchases.forEach(p=>{
    if(!p||typeof p!=='object'||p.employeeId!==empId||p.status!=='recorded')return;
    const id=_pbuycDocId(p);
    if(!id){res.skipped.push({id:'',why:'no-id'});return;}
    if(seen[id]){res.skipped.push({id,why:'duplicate'});return;}
    seen[id]=true;
    if(!pbuyDayOk(p.date)){res.skipped.push({id,why:'bad-date'});return;}
    if(p.date>periodEnd)return;
    if(typeof p.billedOnPayslip==='string'&&p.billedOnPayslip!==''){res.skipped.push({id,why:'already-billed'});return;}
    if(!_pbuycMoneyOk(p)){res.skipped.push({id,why:'bad-money'});return;}
    rows.push({id,date:p.date,articleName:_pbuycStr(p.articleName),sku:_pbuycStr(p.sku),qty:p.qty,unitPrice:p.unitPrice,listTotal:p.listTotal,
      discountPct:p.discountPct,discount:p.discount,finalPrice:p.finalPrice});
  });
  rows.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:(a.id<b.id?-1:a.id>b.id?1:0));
  res.items=rows;
  res.ids=rows.map(r=>r.id);
  res.itemsTotal=rows.reduce((s,r)=>s+r.finalPrice,0);
  res.tooMany=rows.length>PBUY_MAX_ITEMS_PER_SLIP;
  return res;
}
/* The open credits of `empId`: a purchase voided after it was billed (status 'void', creditOpen true, creditAmount > 0). Where
   the purchase also carries its finalPrice the credit must equal it, else the document is skipped ('bad-money'). Ordered by
   voidedAt then id. */
export function pbuySlipCredits(purchases,empId){
  const res={credits:[],total:0,ids:[],skipped:[],problem:''};
  if(typeof empId!=='string'||!empId){res.problem='bad-employee';return res;}
  if(!Array.isArray(purchases))return res;
  const seen={};
  const rows=[];
  purchases.forEach(p=>{
    if(!p||typeof p!=='object'||p.employeeId!==empId||p.status!=='void'||p.creditOpen!==true)return;
    const id=_pbuycDocId(p);
    if(!id){res.skipped.push({id:'',why:'no-id'});return;}
    if(seen[id]){res.skipped.push({id,why:'duplicate'});return;}
    seen[id]=true;
    // a FREE purchase (finalPrice 0) voided after billing leaves nothing to credit: such a document (older builds wrote creditOpen true with amount 0) is
    // inert — never listed, and never "skipped", which would block the person's payslip with a purchase an owner cannot void again
    if(p.creditAmount===0&&p.finalPrice===0)return;
    if(!_pbuycIsInt(p.creditAmount)||p.creditAmount<1||(p.finalPrice!==undefined&&p.finalPrice!==p.creditAmount)){res.skipped.push({id,why:'bad-money'});return;}
    const at=_pbuycMs(p.voidedAt);
    rows.push({id,amount:p.creditAmount,articleName:_pbuycStr(p.articleName),at:at===null?0:at});
  });
  rows.sort((a,b)=>a.at-b.at||(a.id<b.id?-1:a.id>b.id?1:0));
  res.credits=rows.map(r=>({id:r.id,amount:r.amount,articleName:r.articleName}));
  res.ids=rows.map(r=>r.id);
  res.total=rows.reduce((s,r)=>s+r.amount,0);
  return res;
}
/* True when the payslip would carry more lines than the mark-paid transaction may touch (items + credits). */
export function pbuyTooMany(items,credits){
  return(Array.isArray(items)?items.length:0)+(Array.isArray(credits)?credits.length:0)>PBUY_MAX_ITEMS_PER_SLIP;
}
/* F2 (Phase D review): one payslip bills at most PBUY_MAX_ITEMS_PER_SLIP lines (credits + purchases). Instead of refusing a person who has more,
   this picks what THIS payslip itemises and leaves the rest recorded for the next one. `items` / `credits` are pbuySlipItems / pbuySlipCredits'
   rows (already in date-then-id and voidedAt-then-id order). Credits come first (oldest first): a credit reduces what the person pays and is never
   lost — an unapplied credit stays creditOpen true and lands on a later payslip. The purchases fill what is left (the OLDEST first), so a line
   is billed exactly once, in order, and nothing is dropped. Returns {items,credits,itemsTotal,creditsTotal,ids,creditIds,waitingItems,
   waitingCredits,waiting}: `waiting*` count the lines left for the next payslip. A non-positive or non-numeric `max` is the module's own cap. */
export function pbuyCapLines(items,credits,max){
  const cap=(typeof max==='number'&&isFinite(max)&&Math.floor(max)===max&&max>=1)?max:PBUY_MAX_ITEMS_PER_SLIP;
  const it=Array.isArray(items)?items:[],cr=Array.isArray(credits)?credits:[];
  const takeC=cr.slice(0,cap);
  const takeI=it.slice(0,Math.max(0,cap-takeC.length));
  const waitingItems=it.length-takeI.length,waitingCredits=cr.length-takeC.length;
  return{items:takeI,credits:takeC,
    itemsTotal:takeI.reduce((s,r)=>s+r.finalPrice,0),creditsTotal:takeC.reduce((s,r)=>s+r.amount,0),
    ids:takeI.map(r=>r.id),creditIds:takeC.map(r=>r.id),
    waitingItems,waitingCredits,waiting:waitingItems+waitingCredits};
}
/* How many lines of `empId` are open right now: purchases still 'recorded' (not billed) plus credits not applied yet. The Record form warns (never
   blocks) when this is already at the per-payslip cap. */
export function pbuyOpenLines(purchases,empId){
  if(!Array.isArray(purchases)||typeof empId!=='string'||!empId)return 0;
  return purchases.filter(p=>p&&typeof p==='object'&&p.employeeId===empId&&(p.status==='recorded'||(p.status==='void'&&p.creditOpen===true&&!(p.creditAmount===0&&p.finalPrice===0)))).length;
}
/* The plain sentence for lines left for the next payslip ('' when none). */
export function pbuyWaitingText(waitingItems,waitingCredits){
  const wi=Number(waitingItems)||0,wc=Number(waitingCredits)||0;
  if(wi<=0&&wc<=0)return'';
  const parts=[];
  if(wi>0)parts.push(wi+(wi===1?' more purchase waits':' more purchases wait'));
  if(wc>0)parts.push(wc+(wc===1?' more credit waits':' more credits wait'));
  return parts.join(' and ')+' for the next payslip (one payslip bills at most '+PBUY_MAX_ITEMS_PER_SLIP+' lines).';
}
/* What the purchases line of a payslip owes. gross = items + the shortfall carried in + the flat figure (while it is still kept);
   credits first reduce that (creditsOffset = min(credits, gross)); due = gross - creditsOffset; what is left of the credits is
   REFUNDED (paid out with the slip, not usable by advance or loan). Every input is a whole number >= 0 (a fraction is cut down,
   anything else is 0 and `ok` is false so the caller can refuse). */
export function pbuyPurchasesDue(itemsTotal,carryPur,creditsTotal,flatDue){
  let ok=true;
  const n=v=>{
    if(typeof v==='number'&&isFinite(v)&&v>=0){if(Math.floor(v)!==v)ok=false;return Math.floor(v);}
    ok=false;return 0;
  };
  const items=n(itemsTotal),carry=n(carryPur),credits=n(creditsTotal),flat=n(flatDue);
  const gross=items+carry+flat;
  const creditsOffset=Math.min(credits,gross);
  return{due:gross-creditsOffset,creditsOffset,refund:credits-creditsOffset,ok};
}

// ── the ERP worklists ───────────────────────────────────────────────────────────────────────────────────────────────────
/* todo: purchases whose stock still has to be deducted in the ERP (not void, erpStockDone not true), oldest first;
   overdue: those entered more than PBUY_ERP_OVERDUE_MS ago (a purchase with no readable entry time counts as overdue — an alert
   errs towards being seen); returns: voided purchases whose stock WAS deducted and not yet put back (erpReturnDone not true).
   `problem` 'bad-now' (overdue left empty) when nowMs is not a usable time. */
export function pbuyErpLists(purchases,nowMs){
  const out={todo:[],overdue:[],returns:[],problem:''};
  if(!Array.isArray(purchases))return out;
  const ts=p=>{const m=_pbuycMs(p.createdAt);return m===null?-Infinity:m;};
  const order=(a,b)=>{const x=ts(a),y=ts(b);return x<y?-1:x>y?1:(_pbuycDocId(a)<_pbuycDocId(b)?-1:_pbuycDocId(a)>_pbuycDocId(b)?1:0);};
  const todo=[],returns=[];
  purchases.forEach(p=>{
    if(!p||typeof p!=='object')return;
    if(p.status==='void'){if(p.erpStockDone===true&&p.erpReturnDone!==true)returns.push(p);return;}
    if(p.erpStockDone!==true)todo.push(p);
  });
  todo.sort(order);returns.sort(order);
  out.todo=todo;out.returns=returns;
  if(!_pbuycNowOk(nowMs))out.problem='bad-now';
  else out.overdue=todo.filter(p=>{const t=ts(p);return t===-Infinity||nowMs-t>PBUY_ERP_OVERDUE_MS;});
  return out;
}

// ── the record form ─────────────────────────────────────────────────────────────────────────────────────────────────────
/* The refusals the Record form makes before anything is written — the same checks the rules make. Each is {code,text}
   (and `what` for 'unread'). Codes: unread, no-employee, inactive, no-grade, no-discount, no-product, price-not-whole, bad-qty,
   bad-date, bad-note. An empty list means the record may be built (pbuyBuildRecord). */
export function pbuyRecordProblems(input,ctx){
  const i=(input&&typeof input==='object')?input:{};
  const nowMs=ctx&&typeof ctx==='object'?ctx.nowMs:undefined;
  const out=[];
  const add=(code,text,what)=>{const p={code,text};if(what)p.what=what;out.push(p);};
  const emp=i.employee,pr=i.product;
  let gradeOk=false;
  if(emp===undefined)add('unread','The staff directory could not be read — try again.','employee');
  else if(emp===null||typeof emp!=='object'||Array.isArray(emp)||typeof i.employeeId!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(i.employeeId))
    add('no-employee','Pick an employee from the list.');
  else if(emp.active!==true)add('inactive','This person is no longer active — a purchase cannot be recorded for them.');
  else if(typeof emp.grade!=='string'||PBUY_GRADES.indexOf(emp.grade)<0)add('no-grade','This person has no grade yet, so no staff discount can be worked out.');
  else gradeOk=true;
  if(i.ladder===undefined)add('unread','The staff discount ladder could not be read — try again.','ladder');
  else if(gradeOk&&pbuyDiscountPct(emp.grade,i.ladder)===null)add('no-discount','No staff discount is set for this grade.');
  if(pr===undefined)add('unread','The article could not be read — try again.','product');
  else if(pr===null||typeof pr!=='object'||Array.isArray(pr)||typeof i.variantId!=='string'||!/^[0-9]{1,24}$/.test(i.variantId))
    add('no-product','Pick an article from the list.');
  else if(typeof pr.price!=='number'||!isFinite(pr.price)||pr.price<=0)add('no-product','This article has no selling price.');
  else if(Math.floor(pr.price)!==pr.price)add('price-not-whole','This article\'s price is not a whole number of rupees, so it cannot be recorded.');
  if(!_pbuycIsInt(i.qty)||i.qty<1||i.qty>PBUY_QTY_MAX)add('bad-qty','Quantity must be a whole number from 1 to '+PBUY_QTY_MAX+'.');
  const sd=pbuySnapDay(nowMs);
  if(!sd)add('bad-date','The date could not be checked (no usable time).');
  else if(!pbuyDayOk(i.date))add('bad-date','Choose a real date.');
  else if(i.date>sd.today)add('bad-date','A purchase cannot be dated in the future.');
  else if(i.date<pbuyAddDays(sd.today,-PBUY_BACKDATE_DAYS))add('bad-date','A purchase can be dated at most '+PBUY_BACKDATE_DAYS+' days back.');
  if(i.note!==undefined&&i.note!==null&&(typeof i.note!=='string'||i.note.length>PBUY_NOTE_MAX))add('bad-note','The note can be at most '+PBUY_NOTE_MAX+' characters.');
  return out;
}
/* The purchase document to create, with exactly the PBUY_CREATE_FIELDS (the grade is stored for the rules, never shown), or null
   when pbuyRecordProblems is not empty or the money cannot be worked out. Extra input: enteredBy (username), enteredByName,
   stock (a pbuyStock result; missing = 'unread'). createdAt = ctx.nowMs. */
export function pbuyBuildRecord(input,ctx){
  if(pbuyRecordProblems(input,ctx).length)return null;
  const i=input,e=i.employee,pr=i.product;
  const m=pbuyPricing(pr.price,i.qty,e.grade,i.ladder);
  if(!m)return null;
  if(typeof i.enteredBy!=='string'||!/^[A-Za-z0-9._-]{1,60}$/.test(i.enteredBy))return null;
  const st=(i.stock&&typeof i.stock==='object')?i.stock:{available:null,warn:'unread',day:''};
  const warn=PBUY_STOCK_WARNS.indexOf(st.warn)>=0?st.warn:'unread';
  const note=typeof i.note==='string'?i.note:'';
  return{
    employeeId:i.employeeId,employeeName:_pbuycStr(e.name),grade:e.grade,discountPct:m.discountPct,
    variantId:i.variantId,sku:_pbuycStr(pr.sku),productTitle:_pbuycStr(pr.product_title),color:_pbuycStr(pr.color),size:_pbuycStr(pr.size),
    articleName:pbuyArticleName(pr),qty:i.qty,unitPrice:pr.price,listTotal:m.listTotal,discount:m.discount,finalPrice:m.finalPrice,
    date:i.date,createdAt:ctx.nowMs,enteredBy:i.enteredBy,enteredByName:_pbuycStr(i.enteredByName).slice(0,60),
    status:'recorded',billedOnPayslip:'',billedAt:null,erpStockDone:false,
    stockAtEntry:_pbuycIsInt(st.available)?st.available:null,snapshotDay:pbuyDayOk(st.day)?st.day:'',stockWarn:warn,note
  };
}
/* The data of the printed bill for one or more STORED purchase documents of ONE employee (a document or an array; each may carry its id as
   _id or id). Nothing is looked up and no discount is worked out: every line figure is the stored one, and a line whose stored money does
   not follow from unitPrice x qty and the stored percent (the same pbuyLine check the payslip uses) REFUSES the whole bill (null), as does
   a missing id, a mixed employee, a mix of void and live purchases, or more than 40 lines. totals are the plain sums of the stored lines.
   Shape: {billNumber,purchaseIds,billDate,employeeName,employeeCode (= the stored employeeId),grade,recordedBy,status,void:null|{by,at,reason},
   items:[{articleName,sku,qty,unitPrice,discountPct,listTotal,discount,finalPrice}],totals:{listTotal,discount,finalPrice},note}. */
export function pbuyBillData(recs){
  const list=Array.isArray(recs)?recs:[recs];
  if(!list.length||list.length>40)return null;
  const items=[],ids=[];
  let tot={listTotal:0,discount:0,finalPrice:0};
  const first=list[0];
  if(!first||typeof first!=='object')return null;
  const isVoid=first.status==='void';
  for(let k=0;k<list.length;k++){
    const p=list[k];
    if(!p||typeof p!=='object')return null;
    const id=_pbuycDocId(p);
    if(!id||ids.indexOf(id)>=0)return null;
    if(p.employeeId!==first.employeeId||typeof p.employeeId!=='string'||!p.employeeId)return null;
    if((p.status==='void')!==isVoid)return null;
    if(!_pbuycMoneyOk(p))return null;
    ids.push(id);
    items.push({articleName:_pbuycStr(p.articleName),sku:_pbuycStr(p.sku),qty:p.qty,unitPrice:p.unitPrice,discountPct:p.discountPct,
      listTotal:p.listTotal,discount:p.discount,finalPrice:p.finalPrice});
    tot={listTotal:tot.listTotal+p.listTotal,discount:tot.discount+p.discount,finalPrice:tot.finalPrice+p.finalPrice};
  }
  if(!Number.isSafeInteger(tot.listTotal)||!Number.isSafeInteger(tot.finalPrice))return null;
  const notes=[];list.forEach(p=>{const n=_pbuycStr(p.note).trim();if(n&&notes.indexOf(n)<0)notes.push(n);});
  let v=null;
  if(isVoid){
    const at=_pbuycMs(first.voidedAt);
    v={by:_pbuycStr(first.voidedByName)||_pbuycStr(first.voidedBy),at:at===null?0:at,reason:_pbuycStr(first.voidReason)};
  }
  return{
    billNumber:ids[0],purchaseIds:ids,billDate:_pbuycStr(first.date),employeeName:_pbuycStr(first.employeeName),employeeCode:first.employeeId,
    grade:_pbuycStr(first.grade),recordedBy:_pbuycStr(first.enteredByName)||_pbuycStr(first.enteredBy),status:_pbuycStr(first.status),
    void:v,items,totals:tot,note:notes.join(' | ')
  };
}

