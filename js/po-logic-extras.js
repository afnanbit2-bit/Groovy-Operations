/* po-logic-extras.js: extra pure rules for the New PO screen (v2: suggestions and the form are one screen, quantity = total plus layers of at most POW_LAYER pieces). Prefix: plx. No page, no Firebase, plain objects in and out. Additive: nothing here changes an existing rule.
   Kept after checking Afnan's v2 code (js/po-work-core.js, js/po-new.js, js/po-suggest.js): only what v2 does not do. Removed as already covered there: first-PO cap options (ponCapped, PON_TEST buttons), size re-spread and "sizes add up" (ponTotal/ponRefit, ponCount validation), and why-not-suggested (ponSell/powRowOf/powNoWhy give a reason for any product, none is refused).
   PENDING WIRING by the screens work: index.html and sw.js are intentionally untouched, so this file is not loaded by the app yet. When it is wired: a <script src> after js/po-work-core.js, a PRECACHE_URLS entry, a CACHE_VERSION bump. */
const _plxInt=v=>{const n=Math.floor(Number(v));return isFinite(n)&&n>0?n:0;};   // a whole number of pieces, never below 0

/* 1. Suggested quantity against the 60-day need. ratio = suggested / need.
   Thresholds: within 30% of the need (ratio from 0.7 up to and including 1.3) = 'close'; below 0.7 = 'short'; above 1.3 = 'high'.
   The backtest found suggestions average 1.23x the need, so the average itself is 'close'. need 0 or missing: ratio null, label 'none' (nothing to compare), unless a quantity is suggested: 'high' with ratio null. */
const PLX_CLOSE=0.3;
function plxQtyVsNeed(suggestedQty,sixtyDayNeed){
  const q=_plxInt(suggestedQty),n=_plxInt(sixtyDayNeed);
  if(!n)return{ratio:null,label:q?'high':'none'};
  const r=q/n,ratio=Math.round(r*100)/100;
  return{ratio,label:r<1-PLX_CLOSE-1e-9?'short':r>1+PLX_CLOSE+1e-9?'high':'close'};
}

/* 2. The daily log of what was suggested. list: the rows of powSuggest(...).rows ({code, list, it, F, late, fit, rank}). nowIso: the time of the log.
   Only product facts: no names of people, no pay, no money (no prices, no losses). qty = the pieces the screen suggests (r.fit.total, laid in layers), else the plan's it.make; it.pace = a day, it.stock = pieces in stock.
   Gives {at, day, count, rows:[{code, qty, reason, pace, stock, rank, list}]}. reason = the row's own first words (late.head), else ''. A row with no numbers (no it) gets null for the numbers. */
function plxBuildSuggestionSnapshot(list,nowIso){
  const at=String(nowIso||''),rows=(Array.isArray(list)?list:[]).filter(r=>r&&r.code).map(r=>{
    const it=r.it||null,n=x=>x==null||!isFinite(Number(x))?null:Number(x);
    return{code:String(r.code),qty:r.fit&&r.fit.total!=null?n(r.fit.total):it?n(it.make):null,reason:r.late&&r.late.head||(r.m&&r.m.why)||'',pace:it?n(it.pace):null,stock:it?n(it.stock):null,rank:r.rank==null?null:r.rank,list:r.list||''};
  });
  return{at,day:at.slice(0,10),count:rows.length,rows};
}

if(typeof module!=='undefined'&&module.exports)module.exports={plxQtyVsNeed,plxBuildSuggestionSnapshot,PLX_CLOSE};
