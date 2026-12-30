/* gvd-io.js: the Firestore half of the ONE shared data layer (docs/claude/data-layer.md). Needs js/gvd-core.js loaded first. Prefix gvd / GVD_.
   Every function takes its Firestore functions from an injectable `env` (last argument) that defaults to the page globals, so node tests pass fakes:
     env = {db, collection, doc, getDoc, getDocs, setDoc, query, where, orderBy, limit, runTransaction, now?, catalog?}
   Two promises: a read NEVER turns "could not read" into "nothing there" (ok:false, rows:null), and a save NEVER overwrites a change it did not see (checked inside the transaction). */

// The pure functions: page globals (gvd-core.js loads first), or the module in node.
const _gvdLib=typeof module!=='undefined'&&module.exports?require('./gvd-core.js'):null;
const _gvdK=()=>_gvdLib||{gvdMergeProduct,gvdPoStage,gvdBalance,gvdThresholdOf,gvdStockStatus,gvdFabricTotals,gvdFabricLevel,gvdCheckExpect};
const GVD_COL={products:'articles',shop:'shopify_articles',legacy:'products',pos:'pos',stock:'store_items',fabric:'fabric_inventory'};

// The page globals, read at call time (tests inject their own).
function gvdEnv(env){
  if(env)return env;
  return{db:typeof db!=='undefined'?db:undefined,collection:typeof collection!=='undefined'?collection:undefined,doc:typeof doc!=='undefined'?doc:undefined,getDoc:typeof getDoc!=='undefined'?getDoc:undefined,
    getDocs:typeof getDocs!=='undefined'?getDocs:undefined,setDoc:typeof setDoc!=='undefined'?setDoc:undefined,query:typeof query!=='undefined'?query:undefined,where:typeof where!=='undefined'?where:undefined,
    orderBy:typeof orderBy!=='undefined'?orderBy:undefined,limit:typeof limit!=='undefined'?limit:undefined,runTransaction:typeof runTransaction!=='undefined'?runTransaction:undefined,
    catalog:typeof PRODUCT_CATALOG!=='undefined'?PRODUCT_CATALOG:undefined};
}
const _gvdErrText=e=>String(e&&e.message||e||'read failed');
const _gvdFail=(err,extra)=>Object.assign({ok:false,rows:null,fromCache:false,truncated:false,err:_gvdErrText(err)},extra||{});

/* Read a collection or one document. opts = {id?, where?:[[field,op,value],...], orderBy?:[field,dir?] | [[field,dir?],...], limit?, serverOnly?=true}.
   -> {ok:true, rows:[{id,...data}], fromCache, truncated, err:null}  |  {ok:false, rows:null, fromCache, truncated:false, err}
   serverOnly (the default): an answer that came from the local cache is refused (ok:false, 'no connection'): offline, Firestore answers with a few old documents that must not look like the whole list (the lesson of _plibDocs).
   truncated: true when a limit was given and as many rows came back: there may be more. A single `id` that is not there is ok with rows [] (the server said so). */
async function gvdRead(col,opts,env){
  const o=opts||{},e=gvdEnv(env),serverOnly=o.serverOnly!==false;
  try{
    if(!col||!e.db||!e.collection)return _gvdFail('no database');
    let snap,rows;
    if(o.id!=null){
      snap=await e.getDoc(e.doc(e.db,col,String(o.id)));
      rows=snap.exists()?[Object.assign({id:snap.id||String(o.id)},snap.data())]:[];
    }else{
      const parts=[];
      (o.where||[]).forEach(w=>parts.push(e.where(w[0],w[1],w[2])));
      const ob=o.orderBy?(Array.isArray(o.orderBy[0])?o.orderBy:[o.orderBy]):[];
      ob.forEach(b=>parts.push(b[1]?e.orderBy(b[0],b[1]):e.orderBy(b[0])));
      if(o.limit!=null)parts.push(e.limit(o.limit));
      const ref=e.collection(e.db,col);
      snap=await e.getDocs(parts.length?e.query(ref,...parts):ref);
      rows=snap.docs.map(d=>Object.assign({id:d.id},d.data()));
    }
    const fromCache=!!(snap.metadata&&snap.metadata.fromCache);
    if(fromCache&&serverOnly)return _gvdFail('no connection',{fromCache:true});
    return{ok:true,rows,fromCache,truncated:o.id==null&&o.limit!=null&&rows.length===o.limit,err:null};
  }catch(err){return _gvdFail(err);}
}

const _gvdCode=r=>String(r&&(r.code||r.id)||'').trim().toUpperCase();

/* Products, merged by code (gvd-core gvdMergeProduct). Reads articles + shopify_articles (both required) and the old `products` (optional: a failed read is named in `missing`, as loadProducts always treated it),
   plus the static catalog (env.catalog, default PRODUCT_CATALOG).
   -> {ok:true, products:[merged...sorted by code], truncated, missing:[...]}  |  {ok:false, products:null, err, failed:[collection...]} */
async function gvdGetProducts(opts,env){
  const e=gvdEnv(env),o=opts||{};
  const [art,shop,leg]=await Promise.all([gvdRead(GVD_COL.products,{limit:o.limit},e),gvdRead(GVD_COL.shop,{limit:o.limit},e),gvdRead(GVD_COL.legacy,{limit:o.limit},e)]);
  const failed=[['articles',art],['shopify_articles',shop]].filter(x=>!x[1].ok).map(x=>x[0]);
  if(failed.length)return{ok:false,products:null,err:[art,shop].filter(r=>!r.ok).map(r=>r.err).join('; '),failed};
  const by={},put=(k,r)=>{const c=_gvdCode(r);if(c)(by[c]=by[c]||{})[k]=r;};
  art.rows.forEach(r=>put('article',r));shop.rows.forEach(r=>put('shop',r));
  if(leg.ok)leg.rows.forEach(r=>put('legacy',r));
  (Array.isArray(e.catalog)?e.catalog:[]).forEach(r=>put('catalog',r));
  const products=Object.keys(by).sort().map(c=>_gvdK().gvdMergeProduct(by[c])).filter(Boolean);
  return{ok:true,products,truncated:!!(art.truncated||shop.truncated||(leg.ok&&leg.truncated)),missing:leg.ok?[]:['products']};
}

/* POs, newest first (`ts` desc, as js/pos.js reads them), each with its stage from gvdPoStage. -> {ok,pos:[{...po, gvdStage}],truncated} | {ok:false,pos:null,err} */
async function gvdGetPos(opts,env){
  const o=opts||{},r=await gvdRead(GVD_COL.pos,{orderBy:['ts','desc'],limit:o.limit},env);
  if(!r.ok)return{ok:false,pos:null,err:r.err};
  return{ok:true,pos:r.rows.map(p=>Object.assign({},p,{gvdStage:_gvdK().gvdPoStage(p)})),truncated:r.truncated};
}

/* Store stock: every item with its balance, threshold and status from the pure core. -> {ok,items:[{...item,gvdBalance,gvdThreshold,gvdStatus}],truncated} | {ok:false,items:null,err} */
async function gvdGetStockSnapshot(opts,env){
  const o=opts||{},r=await gvdRead(GVD_COL.stock,{limit:o.limit},env);
  if(!r.ok)return{ok:false,items:null,err:r.err};
  return{ok:true,items:r.rows.map(i=>Object.assign({},i,{gvdBalance:_gvdK().gvdBalance(i),gvdThreshold:_gvdK().gvdThresholdOf(i),gvdStatus:_gvdK().gvdStockStatus(i)})),truncated:r.truncated};
}

/* Fabric stock: every fabric_inventory doc with totals recomputed from its rolls and its alert level. A doc with no rolls array keeps the totalWeight it has (never turned into 0).
   -> {ok,fabrics:[{...doc,gvdTotals,gvdLevel}],truncated} | {ok:false,fabrics:null,err} */
async function gvdGetFabric(opts,env){
  const o=opts||{},r=await gvdRead(GVD_COL.fabric,{limit:o.limit},env);
  if(!r.ok)return{ok:false,fabrics:null,err:r.err};
  return{ok:true,fabrics:r.rows.map(f=>{
    const t=Array.isArray(f.rolls)?_gvdK().gvdFabricTotals(f.rolls):{totalWeight:Number(f.totalWeight)||0,reservedWeight:Number(f.reservedWeight)||0,rollsCount:Number(f.rollsCount)||0,reservedCount:Number(f.reservedCount)||0};
    return Object.assign({},f,{gvdTotals:t,gvdLevel:_gvdK().gvdFabricLevel(t.totalWeight,f.thresholds)});
  }),truncated:r.truncated};
}

const _gvdStale=Symbol('gvdStale');
function _gvdSaveErr(err){
  const c=String(err&&err.code||'').replace(/^firestore\//,''),m=_gvdErrText(err);
  if(c==='permission-denied'||c==='unauthenticated')return{code:'blocked',err:m};
  if(c==='unavailable'||c==='deadline-exceeded'||c==='network-request-failed'||/offline|network|no connection/i.test(m))return{code:'offline',err:m};
  return{code:'blocked',err:m};
}

/* Save a patch to ONE document, checked and written in ONE transaction (the pattern of ph-write.js: rev + history in the same transaction).
   args = {col, id, patch, expect?:{rev?,updatedAt?,fields?}, history?:{col, id?, row}}.
   Inside runTransaction: (1) read the live doc, (2) gvdCheckExpect(live, expect), (3) only then write patch + {rev: live.rev+1, updatedAt: now} (merge) and, if given, the history row
   (+ {docCol, docId, rev, at}) as a NEW doc (id given, else auto). All reads come before any write. A doc with no rev counts as rev 0, so the first versioned save writes rev 1.
   Nothing is written when the check fails. The patch may not carry `rev` or `updatedAt` (they are the layer's).
   -> {ok:true, rev}  |  {ok:false, code:'stale', field, current}  |  {ok:false, code:'blocked'|'offline', err}.  `current` = the live doc the writer collided with. */
async function gvdSave(args,env){
  const a=args||{},e=gvdEnv(env);
  if(!a.col||!a.id||!a.patch||typeof a.patch!=='object'||Array.isArray(a.patch))return{ok:false,code:'blocked',err:'col, id and a patch object are needed'};
  if('rev' in a.patch||'updatedAt' in a.patch)return{ok:false,code:'blocked',err:'the patch may not set rev or updatedAt'};
  if(!e.db||!e.runTransaction)return{ok:false,code:'offline',err:'no database'};
  const now=typeof e.now==='function'?e.now():Date.now();
  let stale=null;
  try{
    const rev=await e.runTransaction(e.db,async tx=>{
      const ref=e.doc(e.db,a.col,String(a.id));
      const snap=await tx.get(ref);
      const live=snap.exists()?snap.data():null;
      const chk=_gvdK().gvdCheckExpect(live,a.expect);
      if(!chk.ok){stale={field:chk.field,current:live?Object.assign({id:String(a.id)},live):null};throw _gvdStale;}
      const next=(live&&live.rev||0)+1;
      tx.set(ref,Object.assign({},a.patch,{rev:next,updatedAt:now}),{merge:true});
      const h=a.history;
      if(h&&h.col&&h.row){
        const href=h.id!=null?e.doc(e.db,h.col,String(h.id)):e.doc(e.collection(e.db,h.col));
        tx.set(href,Object.assign({},h.row,{docCol:a.col,docId:String(a.id),rev:next,at:now}));
      }
      return next;
    });
    return{ok:true,rev};
  }catch(err){
    if(err===_gvdStale&&stale)return{ok:false,code:'stale',field:stale.field,current:stale.current};
    return Object.assign({ok:false},_gvdSaveErr(err));
  }
}

if(typeof module!=='undefined'&&module.exports)module.exports={GVD_COL,gvdEnv,gvdRead,gvdGetProducts,gvdGetPos,gvdGetStockSnapshot,gvdGetFabric,gvdSave};
