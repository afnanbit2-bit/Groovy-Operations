/* po-logic-extras.js: extra pure rules for New PO and Suggested POs. Prefix: plx. No page, no Firebase, plain objects in and out. All additive: nothing here changes an existing rule.
   PENDING WIRING by the screens work: index.html and sw.js are intentionally untouched, so this file is not loaded by the app yet. When it is wired: a <script src> after js/po-work-core.js, a PRECACHE_URLS entry, a CACHE_VERSION bump.
   It reads the constants of js/po-work-core.js (PON_TEST, PON_CAP, PON_SZ) and the shapes of js/po-work-core.js / js/stock-calc.js (stkPlan: make, missing, items). In node, po-work-core.js is required; on the page its globals are used. */
const _plxW=typeof module!=='undefined'&&module.exports?require('./po-work-core.js'):null;
const _plxTest=()=>_plxW?_plxW.PON_TEST:PON_TEST,_plxSz=()=>_plxW?_plxW.PON_SZ:PON_SZ;
const _plxFlow=typeof module!=='undefined'&&module.exports?require('./po-flow.js'):null,_plxDraft=p=>(_plxFlow?_plxFlow.poFlowState:poFlowState)(p,{passes:[]}).state==='draft';
const _plxInt=v=>{const n=Math.floor(Number(v));return isFinite(n)&&n>0?n:0;};   // a whole number of pieces, never below 0

/* 1. The first PO of a new drop is a test run: 70, 100 or 150 pieces, never above the cap (PON_CAP, 150).
   The cap applies exactly when ponCapped says (js/po-work-core.js): type is 'production' AND (reason is 'new_drop' OR the product's first PO is true or not known = null).
   opts: {type:'production', reason:'new_drop'|'restock', first:true|false|null}. Missing opts = a production new drop. A sample never has the cap.
   Gives {capped, needsSplit, suggested, options:[{first, later}]}. first = pieces of the first PO, later = pieces left for a later PO (suggested - first).
   Options are the test sizes not above the cap and not above the suggested quantity, so a suggestion of 100 offers 70 and 100, and one below 70 offers nothing (no split is needed).
   needsSplit = the suggestion is above the cap, so it cannot be one PO. */
function plxSplitFirstPo(suggestedQty,opts){
  const o=opts||{},q=_plxInt(suggestedQty),type=o.type||'production',reason=o.reason||'new_drop',first=o.first===undefined?null:o.first;
  const capped=type==='production'&&(reason==='new_drop'||first!==false),cap=_plxTest()[_plxTest().length-1];
  if(!capped)return{capped:false,needsSplit:false,suggested:q,options:[]};
  return{capped:true,needsSplit:q>cap,suggested:q,options:_plxTest().filter(n=>n<=cap&&n<=q).map(n=>({first:n,later:q-n}))};
}

/* 2. The total changed: re-spread the per-size boxes in the same proportions. Largest remainder, so the sum is exactly newTotal.
   oldSizes: {S:10,M:20}. sizeList: the sizes the product has (ponSizesOf(...).on); missing or empty = all six (PON_SZ), like the form. Sizes outside the list stay 0.
   When the old boxes hold nothing, the new total is shared evenly over the list. Ties go to the earlier size. newTotal 0 or not a number = every size 0. */
function plxRespreadSizes(oldSizes,newTotal,sizeList){
  const all=_plxSz(),list=(Array.isArray(sizeList)&&sizeList.length?all.filter(z=>sizeList.includes(z)):[...all]),out=Object.fromEntries(all.map(z=>[z,0])),t=_plxInt(newTotal);
  if(!t||!list.length)return out;
  const w=list.map(z=>_plxInt(oldSizes&&oldSizes[z])),sum=w.reduce((a,b)=>a+b,0),weights=sum?w:list.map(()=>1),ws=sum||list.length;
  const raw=weights.map(x=>x*t/ws),base=raw.map(Math.floor);let left=t-base.reduce((a,b)=>a+b,0);
  raw.map((r,i)=>[r-base[i],i]).sort((a,b)=>b[0]-a[0]||a[1]-b[1]).forEach(([,i])=>{if(left>0){base[i]++;left--;}});
  list.forEach((z,i)=>{out[z]=base[i];});
  return out;
}
/* The "sizes must add up" rule: {ok, diff}. diff = total - sum of the boxes: above 0 = pieces still to place, below 0 = too many. Same counting as ponLeft (digits only; anything else is 0). */
function plxSizesAdd(sizes,total){
  const t=_plxInt(total),s=_plxSz().reduce((n,z)=>n+_plxInt(sizes&&sizes[z]),0);
  return{ok:!!t&&s===t,diff:t-s};
}

/* 3. Why is a product not in Suggested POs? Mirrors powSuggest (js/po-work-core.js) and the plan it reads (stkPlan, js/stock-calc.js), in the same order.
   ctx: {plan: stkPlanNow(), fact(code) -> library facts or null (as _spoFact), skip(code) -> true = never a PO (as _spoSkip)}. fact and skip are optional.
   Gives {code, reason, text}; reason is one of:
     suggested (it IS on the list), draft_exists, never_po (skip: cap, retired, jeans, waist sizes; only checked for products with no numbers, as powSuggest does),
     no_season, no_stock, no_pace, ignored, not_made_here, retired, covered_by_open_po, enough_stock, too_small_off_season, bought_in_not_po, not_in_stock_list, no_plan, unknown.
   Not an exclusion, so never a reason: "not approved" (F.approved false only adds a To approve tag), and the page's view filters (All, Late, Soon...). */
function plxWhyNotSuggested(product,ctx){
  const c=ctx||{},P=c.plan,code=String(product&&product.code||product||''),R=(reason,text)=>({code,reason,text});
  if(!P||!P.make)return R('no_plan','The selling numbers are not loaded yet.');
  const F=typeof c.fact==='function'?c.fact(code):null,drafted=!!F&&(F.open||[]).some(p=>_plxDraft(p));   // powSuggest: draftOf(F) = F.open in state 'draft'
  const inList=['now','small','next'].some(k=>P.make[k].some(i=>i.code===code)),m=(P.missing||[]).find(x=>x.code===code);
  if(inList)return drafted?R('draft_exists','A draft PO was made already.'):R('suggested','It is on the list.');
  if(m){
    if(typeof c.skip==='function'&&c.skip(code))return R('never_po','It is never made as a PO (a cap, a retired product, jeans or waist sizes).');
    if(drafted)return R('draft_exists','A draft PO was made already.');
    return m.why==='No season yet'?R('no_season','It has no season yet, so it cannot be counted.'):m.why==='The stock is not known'?R('no_stock','The stock is not known.'):R('no_pace',(m.why||'Its selling pace is not known')+'.');
  }
  const it=(P.items||[]).find(x=>x.code===code);
  if(!it)return R('not_in_stock_list','It is not in the stock list from Shopify.');
  if(it.ignored)return R('ignored','It is ignored in Inventory Intel.');
  if(it.buy&&it.isOrder)return R('bought_in_not_po','It is bought in from a supplier, not made as a PO.');
  if(!it.made)return it.p&&it.p.retired?R('retired','The product is retired.'):R('not_made_here','It is not made here.');
  if(!(it.make>0))return it.onOrder>0?R('covered_by_open_po','Open POs already cover it ('+Math.round(it.onOrder)+' pieces).'):R('enough_stock','There is enough stock for now.');
  if(!it.isPO&&!it.isSmall)return R('too_small_off_season','The quantity is too small for a PO and its season has not started.');
  return R('unknown','It is not on the list, and the reason is not known.');
}

/* 4. Suggested quantity against the 60-day need. ratio = suggested / need.
   Thresholds: within 30% of the need (ratio from 0.7 up to and including 1.3) = 'close'; below 0.7 = 'short'; above 1.3 = 'high'.
   The backtest found suggestions average 1.23x the need, so the average itself is 'close'. need 0 or missing: ratio null, label 'none' (nothing to compare), unless a quantity is suggested: 'high' with ratio null. */
const PLX_CLOSE=0.3;
function plxQtyVsNeed(suggestedQty,sixtyDayNeed){
  const q=_plxInt(suggestedQty),n=_plxInt(sixtyDayNeed);
  if(!n)return{ratio:null,label:q?'high':'none'};
  const r=q/n,ratio=Math.round(r*100)/100;
  return{ratio,label:r<1-PLX_CLOSE-1e-9?'short':r>1+PLX_CLOSE+1e-9?'high':'close'};
}

/* 5. The daily log of what was suggested. list: the rows of powSuggest(...).rows ({code, list, it, F, late, rank}). nowIso: the time of the log.
   Only product facts: no names of people, no pay, no money (no prices, no losses). it.make = quantity, it.pace = a day, it.stock = pieces in stock.
   Gives {at, day, count, rows:[{code, qty, reason, pace, stock, rank, list}]}. reason = the row's own first words (late.head), else ''. A row with no numbers (no it) gets null for the numbers. */
function plxBuildSuggestionSnapshot(list,nowIso){
  const at=String(nowIso||''),rows=(Array.isArray(list)?list:[]).filter(r=>r&&r.code).map(r=>{
    const it=r.it||null,n=x=>x==null||!isFinite(Number(x))?null:Number(x);
    return{code:String(r.code),qty:it?n(it.make):null,reason:r.late&&r.late.head||(r.m&&r.m.why)||'',pace:it?n(it.pace):null,stock:it?n(it.stock):null,rank:r.rank==null?null:r.rank,list:r.list||''};
  });
  return{at,day:at.slice(0,10),count:rows.length,rows};
}

if(typeof module!=='undefined'&&module.exports)module.exports={plxSplitFirstPo,plxRespreadSizes,plxSizesAdd,plxWhyNotSuggested,plxQtyVsNeed,plxBuildSuggestionSnapshot,PLX_CLOSE};
