/* gvd-core.js: the pure half of the ONE shared data layer (docs/claude/data-layer.md). No page, no Firebase, no session, no clock. Prefix gvd / GVD_.
   On the page it is a plain script; in node: require('./js/gvd-core.js'). The Firestore half is js/gvd-io.js.
   Every function here reproduces the number a screen shows today, or says which rule it settles:
   - gvdBalance / gvdStockStatus equal js/store.js getBalance / getStatus (golden-tested against a verbatim copy), with ONE change: the low-stock default is 200
     (store.js _thresholdOf said 500 while the forms and _parseThreshold said 200). The same 200 is settled in the sibling branch origin/claude/fix-store-low-default
     (commit 174209a1, _STORE_DEFAULT_LOW); GVD_STORE_DEFAULT_LOW must stay equal to it. An explicit stored 0 still means "never flag".
   - gvdFabricTotals equals the roll sums in js/gatepass.js (~2089, in-stock vs reserved) and js/fabric.js (~797, ~1323); gvdFabricLevel equals js/fabric.js _fabAlertLevel (defaults 50/25/10).
   - gvdPoStage NEVER decides a stage: it calls phStageOf (js/ph-core.js) and nothing else. */

const GVD_STORE_DEFAULT_LOW=200;                       // = _STORE_DEFAULT_LOW on origin/claude/fix-store-low-default (174209a1)
const GVD_FAB_DEFAULT_LEVELS=Object.freeze({t1:50,t2:25,t3:10});

// ── plain helpers ──
const gvdNum=v=>Math.round((parseFloat(v)||0)*1e6)/1e6;   // = store.js _storeNum
const _gvdObj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);

// ── Store ──
// Effective low-stock threshold: an explicit value (0 included = never flag) or the one default.
function gvdThresholdOf(item){return(item&&item.lowStockThreshold!=null)?item.lowStockThreshold:GVD_STORE_DEFAULT_LOW;}
// Balance of a store item: sum of the sizes for a size-specific item, else `balance`. Same numbers as store.js getBalance (null item reads 0 here; getBalance would throw).
function gvdBalance(item){
  if(!item)return 0;
  if(item.sizeSpecific)return gvdNum(Object.values(item.sizes||{}).reduce((s,v)=>s+gvdNum(v),0));
  return gvdNum(item.balance);
}
// 'red' (nothing left) / 'amber' (below the threshold) / 'green'. Same output as store.js getStatus once the default is 200.
function gvdStockStatus(item){
  const b=gvdBalance(item);
  if(b<=0)return'red';
  if(b<gvdThresholdOf(item))return'amber';
  return'green';
}

// ── Products ──
/* ONE product from its (up to) four sources, all about the same code. Precedence, fixed, per field:
     code    : article.code > article.id > shop.code > shop.id > legacy.code > legacy.id > catalog.code   (upper-cased, trimmed)
     name    : article.name > shop.title (or shop.titles[0]) > legacy.name > catalog.name > code
               (the Product Library `articles` doc is the base; a custom `products` doc wins over the static PRODUCT_CATALOG, as js/pos.js getProductCatalog does)
     image   : article.images[0] > shop.img > shop.image > ''
     active  : false only when article.active===false, else true (retired is decided by the library alone)
     custom  : true when a legacy `products` doc exists (pos.js marks those custom)
   `sources` lists the inputs that were present, always in the order article, shop, legacy, catalog. Inputs are never mutated. null when no source is an object or no code can be made. */
function gvdMergeProduct(src){
  const s=src||{},a=_gvdObj(s.article)?s.article:null,sh=_gvdObj(s.shop)?s.shop:null,lg=_gvdObj(s.legacy)?s.legacy:null,ct=_gvdObj(s.catalog)?s.catalog:null;
  const sources=[];if(a)sources.push('article');if(sh)sources.push('shop');if(lg)sources.push('legacy');if(ct)sources.push('catalog');
  if(!sources.length)return null;
  const pick=(...v)=>{for(const x of v){if(x!=null&&String(x).trim()!=='')return String(x).trim();}return'';};
  const code=pick(a&&a.code,a&&a.id,sh&&sh.code,sh&&sh.id,lg&&lg.code,lg&&lg.id,ct&&ct.code).toUpperCase();
  if(!code)return null;
  const shopTitle=sh?pick(sh.title,Array.isArray(sh.titles)?sh.titles[0]:'')  :'';
  const name=pick(a&&a.name,shopTitle,lg&&lg.name,ct&&ct.name,code);
  const image=pick(a&&Array.isArray(a.images)?a.images[0]:'',sh&&sh.img,sh&&sh.image);
  return{code,name,image,active:!(a&&a.active===false),custom:!!lg,sources};
}

// ── Fabric ──
// Totals of a roll list. A roll with no status is in stock. Same sums (2 decimals) as gatepass.js, split into in stock and reserved. A weight that is not a number counts 0 (gatepass.js would throw or join text).
function gvdFabricTotals(rolls){
  const list=Array.isArray(rolls)?rolls:[];
  const inStock=list.filter(r=>r&&(r.status||'in_stock')==='in_stock'),reserved=list.filter(r=>r&&r.status==='reserved');
  const sum=a=>parseFloat(a.reduce((t,r)=>t+(Number(r.weight)||0),0).toFixed(2));
  return{totalWeight:sum(inStock),reservedWeight:sum(reserved),rollsCount:inStock.length,reservedCount:reserved.length};
}
// Alert level of a total weight. `levels` = {t1,t2,t3} (a stock's own `thresholds`) or nothing: 50 / 25 / 10. Same labels and colours as fabric.js _fabAlertLevel.
function gvdFabricLevel(total,levels){
  const t=levels||{},t1=Number(t.t1)||GVD_FAB_DEFAULT_LEVELS.t1,t2=Number(t.t2)||GVD_FAB_DEFAULT_LEVELS.t2,t3=Number(t.t3)||GVD_FAB_DEFAULT_LEVELS.t3;
  const w=total||0;
  if(w<=0)return{label:'Out of stock',color:'#6b7280',dot:'#9ca3af'};
  if(w<=t3)return{label:'Critical',color:'#dc2626',dot:'#dc2626'};
  if(w<=t2)return{label:'Very low',color:'#ea580c',dot:'#ea580c'};
  if(w<=t1)return{label:'Low',color:'#b45309',dot:'#f59e0b'};
  return{label:'OK',color:'#16a34a',dot:'#16a34a'};
}

// ── POs ──
// THE stage of a PO: whatever phStageOf (js/ph-core.js) says, unchanged. Not reimplemented: when phStageOf is not there (page without ph-core, node without the module) the answer is null,
// never a guess. Callers needing a label use the stage tables of ph-core.
function gvdPoStage(po){
  let f=typeof phStageOf==='function'?phStageOf:null;
  if(!f&&typeof module!=='undefined'&&module.exports){try{f=require('./ph-core.js').phStageOf;}catch(e){f=null;}}
  return typeof f==='function'?f(po):null;
}

// ── Version check ──
const _gvdMs=v=>v==null?null:(typeof v.toMillis==='function'?v.toMillis():(typeof v==='number'?v:(typeof v==='string'?(Date.parse(v)||v):v)));
function _gvdSame(a,b){
  if(a===b)return true;
  if(a==null||b==null||typeof a!=='object'||typeof b!=='object')return false;
  if(Array.isArray(a)!==Array.isArray(b))return false;
  const ka=Object.keys(a),kb=Object.keys(b);
  return ka.length===kb.length&&ka.every(k=>Object.prototype.hasOwnProperty.call(b,k)&&_gvdSame(a[k],b[k]));
}
/* Is the live document still the one the writer saw? expect = {rev?, updatedAt?, fields?}. Every given part must hold; the first that does not is named.
     rev       : live.rev (a doc with none is rev 0) must equal it;
     updatedAt : live.updatedAt (ms number, ISO string or Firestore Timestamp) must equal it;
     fields    : {name: valueSeen}: each live field must deep-equal what the writer saw (field-level clash check: another person's change to a field you did not touch passes).
   A missing live doc fails any given part with field '_exists' (you cannot update what is gone); with nothing expected, anything passes.
   -> {ok:true} | {ok:false, code:'stale', field}. */
function gvdCheckExpect(live,expect){
  const e=_gvdObj(expect)?expect:{};
  const has=e.rev!==undefined||e.updatedAt!==undefined||(_gvdObj(e.fields)&&Object.keys(e.fields).length>0);
  if(!has)return{ok:true};
  if(!_gvdObj(live))return{ok:false,code:'stale',field:'_exists'};
  if(e.rev!==undefined&&(live.rev||0)!==e.rev)return{ok:false,code:'stale',field:'rev'};
  if(e.updatedAt!==undefined&&_gvdMs(live.updatedAt)!==_gvdMs(e.updatedAt))return{ok:false,code:'stale',field:'updatedAt'};
  if(_gvdObj(e.fields)){
    for(const k of Object.keys(e.fields)){if(!_gvdSame(live[k],e.fields[k]))return{ok:false,code:'stale',field:k};}
  }
  return{ok:true};
}

if(typeof module!=='undefined'&&module.exports)module.exports={GVD_STORE_DEFAULT_LOW,GVD_FAB_DEFAULT_LEVELS,gvdNum,gvdThresholdOf,gvdBalance,gvdStockStatus,gvdMergeProduct,gvdFabricTotals,gvdFabricLevel,gvdPoStage,gvdCheckExpect};
