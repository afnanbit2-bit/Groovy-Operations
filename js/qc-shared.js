/* ─────────────────────────────────────────────────────────────────────────
   QC shared code (26 Dec 2026): what Production Ops ▸ Afloat POs (js/ph-mod-afloat.js) and the QC Department (js/qc-dept.js,
   js/qc-live.js) both need, plus the QC card on the PO detail page and the guards on PO close / the packing pointer. Moved out of
   ph-mod-afloat.js VERBATIM so that file can be removed without taking these with it. The one change: phqcLotNode no longer draws
   the Afloat tab's Void button (the Afloat tab adds it itself); every other caller passed no options.

   Contents: the shared constants (PHAF_*), the stamp / day text helpers, the picture chain (phqcImage), the tile model (phqcModel,
   phqcVerdictOf), the `pos` read and its cache (phqcLoadPos, phqcPosNow, phqcLiveApplyPos), the per-PO bundle cache (phqcLoadBundles,
   _phqcBundles), the lot line (phqcLotNode), the PO close guards (phqcCloseBlock, phqcCloseSkippedWarn) and the PO detail QC card
   (phPoQcCardSlot / phPoQcCardFill, phqcPackPointerHTML).

   Load order: after js/ph-ui.js and before js/ph-mod-afloat.js and js/qc-dept.js (index.html). Nothing here runs at load time except
   declarations. Globals keep their phqc / _phqc / PHAF_ prefixes (classic scripts share ONE lexical scope).
   ─────────────────────────────────────────────────────────────────────────── */
const PHAF_POS_LIMIT=1000;          // newest POs read (the PO Queue's bound)
const PHAF_TIMEOUT_MS=20000;
const PHAF_STALE_MS=60000;          // a visit after this long re-reads the POs
const PHAF_CLOSED_DAYS=7;           // closed reconciliations listed for this many days
const PHAF_BUNDLES_LIMIT=500;       // one PO's bundles, read in the detail
const PHAF_MONTHS=Object.freeze(['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']);
// The groups in the order the list draws them (phQcGroup's ids; 'unknown' = a stage this app does not recognise, listed last but
// before the collapsed closed group).
const PHAF_GROUPS=Object.freeze([
  Object.freeze({id:'cutting',  key:'afloat.g_cutting'}),
  Object.freeze({id:'line',     key:'afloat.g_line'}),
  Object.freeze({id:'finishing',key:'afloat.g_finishing'}),
  Object.freeze({id:'ready',    key:'afloat.g_ready'}),
  Object.freeze({id:'unknown',  key:'afloat.g_unknown'}),
  Object.freeze({id:'closed',   key:'afloat.g_closed'})
]);
/* ── who ──────────────────────────────────────────────────────────────── */
function _phqcUser(u){
  if(u!==undefined)return typeof u==='string'?u:'';
  return(typeof session!=='undefined'&&session&&typeof session.u==='string')?session.u:'';
}
function phqcIsQc(u){return typeof phCanQc==='function'&&phCanQc(_phqcUser(u))===true;}
/* ── small pure helpers ────────────────────────────────────────────────── */
function _phqcStr(x){return typeof phStr==='function'?phStr(x):(x==null?'':String(x));}
function _phqcIdOf(po){return _phqcStr(po&&(po.fbKey||po.id)).trim();}
function _phqcKeyOf(id){return typeof phPoKey==='function'?phPoKey(id):id;}
function _phqcNum(id){const m=/([0-9]+)$/.exec(_phqcStr(id));return m?+m[1]:Number.MAX_SAFE_INTEGER;}
/* Day and time stamps (QC6, owner's rule): every QC entry -- a lot, a void, a lock, a close -- shows its day AND time in a 12-hour
   clock with AM/PM, in PKT (UTC+5, no DST) whatever the viewer's device zone: "Thu 15 Oct 2026, 3:42 PM". The PKT day is
   js/ph-core.js phDay (PH_TZ_OFFSET_MIN, ph-core.js:63/202); the 12-hour wording is js/hrm.js:927 formatTime12hr, handed an "HH:MM"
   that is ALREADY in PKT (that helper reads "HH:MM" as given and never consults the device zone for it). hrm.js loads before every
   ph file (index.html), but it is behind typeof: without it the same rule is applied here. No 24-hour time is shown in this tab. */
const PHAF_WDAYS=Object.freeze(['Sun','Mon','Tue','Wed','Thu','Fri','Sat']);
function _phqcPkHm(ms){
  const off=typeof PH_TZ_OFFSET_MIN==='number'?PH_TZ_OFFSET_MIN:300;
  const d=new Date(ms+off*60000);
  const p=function(n){return(n<10?'0':'')+n;};
  return p(d.getUTCHours())+':'+p(d.getUTCMinutes());
}
function _phqc12(hm){
  if(typeof formatTime12hr==='function'){try{const r=formatTime12hr(hm);if(/^(1[0-2]|[1-9]):[0-5][0-9] (AM|PM)$/.test(r))return r;}catch(e){}}
  const h=+hm.slice(0,2),m=hm.slice(3,5);
  return((h%12)||12)+':'+m+' '+(h>=12?'PM':'AM');
}
// "3:42 PM" (PKT) for a ms moment; '' when unreadable.
function _phqcClock(ms){
  if(typeof ms!=='number'||!isFinite(ms)||ms<=0)return'';
  return _phqc12(_phqcPkHm(ms));
}
// "Thu 15 Oct 2026" for a PKT day (YYYY-MM-DD) or a ms moment; '' when unreadable.
function _phqcDayLong(x){
  const d=typeof phDay==='function'?phDay(x):null;
  if(!d)return'';
  const wd=typeof phWeekday==='function'?phWeekday(d):null;
  return(wd!==null&&wd!==undefined?PHAF_WDAYS[wd]+' ':'')+(+d.slice(8,10))+' '+PHAF_MONTHS[+d.slice(5,7)-1]+' '+d.slice(0,4);
}
// The stamp: "Thu 15 Oct 2026, 3:42 PM" (PKT). '' when ms is not a moment.
function phqcStamp(ms){
  if(typeof ms!=='number'||!isFinite(ms)||ms<=0)return'';
  const d=_phqcDayLong(ms),t=_phqcClock(ms);
  return d&&t?d+', '+t:'';
}
// The stamp and who made the entry ("Thu 15 Oct 2026, 3:42 PM by Faizan"); '—' when the moment is unreadable.
function phqcStampBy(ms,who){
  const s=phqcStamp(ms),w=_phqcStr(who).trim();
  if(!s)return w?phI18nD('afloat.stamp_by',{stamp:'—',who:w}):'—';
  return w?phI18nD('afloat.stamp_by',{stamp:s,who:w}):s;
}
// A username -> the person's name from USER_DEFS (js/auth.js); else the username as stored.
function _phqcWho(u){
  const s=_phqcStr(u).trim();if(!s)return'';
  try{if(typeof USER_DEFS!=='undefined'&&Array.isArray(USER_DEFS)){const d=USER_DEFS.filter(function(x){return x&&x.u===s;})[0];if(d&&d.name)return String(d.name);}}catch(e){}
  return s;
}
/* ── product pictures (plan 6.9) ───────────────────────────────────────── */
// The ONE URL check: a Cloudinary URL through js/profile.js's anchored validator, a Shopify CDN URL through js/shopify.js's.
// Both behind typeof: a helper that did not load means NO picture (the code tile), never an unchecked URL. '' = refused.
function phqcImgSafe(u){
  if(typeof u!=='string'||!u||u.length>2000)return'';
  try{
    if(typeof _profPhotoUrl==='function'){const c=_profPhotoUrl(u);if(c)return c;}
    if(typeof _siAxImgOk==='function'&&_siAxImgOk(u.trim()))return u.trim();
  }catch(e){}
  return'';
}
// The thumbnail URL: a Cloudinary photo asks for its sized derivative (js/boards.js _boardsDisplayUrl: <=250 -> w_400), re-checked;
// a Shopify CDN photo is used as stored (its resizing suffixes are not verified).
function phqcSized(u){
  const s=phqcImgSafe(u);if(!s)return'';
  if(/^https:\/\/res\.cloudinary\.com\//.test(s)&&typeof _boardsDisplayUrl==='function'){
    try{const d=_boardsDisplayUrl(s,250);if(phqcImgSafe(d))return d;}catch(e){}
  }
  return s;
}
// The fallback chain for one PO -> {src, from:'po'|'po_back'|'catalog'|'none', chain:[{src,from}], front, back}.
//   shopUrl: the shopify_articles image_url for the PO's code; undefined = ask js/ph-data.js (phQcShopImageOf, null when not read).
function phqcImage(po,shopUrl){
  const p=po&&typeof po==='object'?po:{};
  const front=phqcSized(p.imgFront),back=phqcSized(p.imgBack);
  let shop=shopUrl;
  if(shop===undefined)shop=typeof phQcShopImageOf==='function'?phQcShopImageOf(p.code!=null?p.code:p.articleCode):null;
  const cat=typeof shop==='string'?phqcSized(shop):'';
  const chain=[];
  if(front)chain.push({src:front,from:'po'});
  if(back&&back!==front)chain.push({src:back,from:'po_back'});
  if(cat&&chain.every(function(c){return c.src!==cat;}))chain.push({src:cat,from:'catalog'});
  const first=chain[0]||{src:'',from:'none'};
  return{src:first.src,from:first.from,chain:chain,front:front,back:back,catalog:cat};
}
/* ── the model: ONE pure function (no DOM, no clock unless given) ─────── */
// phqcModel(pos, recon, lots, o) -> {tiles, groups:{id:[tile]}, counts, cancelled, reserved, closedOlder, junk, reconOk, lotsOk}
//   pos   the PO documents (fbKey); recon / lots: the stage rows, or null when that stage was NOT read (failed / not yet)
//   o     {now (ms), jobs: po_cut_jobs rows or null}
function phqcModel(pos,recon,lots,o){
  const x=o||{};
  const now=typeof x.now==='number'&&isFinite(x.now)?x.now:Date.now();
  const reconOk=Array.isArray(recon),lotsOk=Array.isArray(lots);
  const rcBy=Object.create(null),lotsBy=Object.create(null),jobBy=Object.create(null);
  if(reconOk)recon.forEach(function(r){const k=r&&_phqcKeyOf(r.fbKey||r.poId);if(k)rcBy[k]=r;});
  if(lotsOk)lots.forEach(function(l){const k=l&&_phqcKeyOf(l.poId);if(!k)return;(lotsBy[k]=lotsBy[k]||[]).push(Object.assign({},l,{id:l.id!=null?l.id:l.fbKey}));});
  (Array.isArray(x.jobs)?x.jobs:[]).forEach(function(j){const k=j&&_phqcKeyOf(j.fbKey||j.poId);if(k)jobBy[k]=j;});
  const out={tiles:[],groups:{},counts:{afloat:0,finishing:0,ready:null,short:null,closed:null,units:0},cancelled:0,reserved:0,closedOlder:0,junk:0,reconOk:reconOk,lotsOk:lotsOk};
  PHAF_GROUPS.forEach(function(g){out.groups[g.id]=[];});
  out.legacy=typeof phLegacyCount==='function'?phLegacyCount(pos):null;
  (Array.isArray(pos)?(typeof phMonitoredRows==='function'?phMonitoredRows(pos):pos):[]).forEach(function(p){
    const st=typeof phStageOf==='function'?phStageOf(p):null;
    if(st===null){out.junk++;return;}
    if(st==='cancelled'){out.cancelled++;return;}
    if(st==='reserved'){out.reserved++;return;}
    const id=_phqcIdOf(p),key=_phqcKeyOf(id);
    if(!key){out.junk++;return;}
    const rc=reconOk?(rcBy[key]||null):null;
    // a PO the classic flow completed is afloat only while its reconciliation is open (unknown when po_qc_recon was not read)
    if(st==='completed'&&(!reconOk||!rc))return;
    const plist=lotsOk?(lotsBy[key]||[]):null;
    const rec=phQcReconcile(p,rc,plist,{reconRead:reconOk});
    const exp=phQcExpected(p,reconOk?rc:null);
    const group=phQcGroup({stage:st,phase:rec.ok?rec.phase:null});
    if(!group)return;
    if(group==='closed'){
      const at=rc&&typeof rc.closedAt==='number'?rc.closedAt:null;
      if(at===null||now-at>PHAF_CLOSED_DAYS*86400000){out.closedOlder++;return;}
    }
    const live=(plist||[]).filter(function(l){return l&&l.status==='live';});
    const lastLot=live.reduce(function(m,l){return typeof l.at==='number'&&l.at>m?l.at:m;},0);
    const season=typeof phSeasonOf==='function'?phSeasonOf(p):{key:null};
    const job=jobBy[key]||null;
    const t={id:id,key:key,po:p,code:_phqcStr(p.code!=null?p.code:p.articleCode).trim(),name:_phqcStr(p.name).trim(),stage:st,group:group,
      rec:rec,exp:exp,recon:rc,reconOk:reconOk,lotsOk:lotsOk,lots:plist,lastLotAt:lastLot||null,season:season&&season.key?season.key:null,
      master:job&&job.masterName?_phqcStr(job.masterName):'',planDay:job&&job.plannedCutDate?_phqcStr(job.plannedCutDate):'',
      ordered:typeof phWhole==='function'?phWhole(p.qty):null};
    t.verdict=phqcVerdictOf(t);
    out.tiles.push(t);
    out.groups[group].push(t);
  });
  Object.keys(out.groups).forEach(function(k){out.groups[k].sort(_phqcCmp);});
  const g=out.groups;
  out.counts.afloat=out.tiles.filter(function(t){return t.group!=='closed';}).length;
  out.counts.finishing=g.finishing.length;
  g.cutting.forEach(function(t){const u=typeof phPoUnits==='function'?phPoUnits(t.po).units:null;if(typeof u==='number')out.counts.units+=u;});
  if(reconOk&&lotsOk){
    out.counts.ready=g.ready.length;
    out.counts.short=g.ready.filter(function(t){return t.rec.ok&&t.rec.phase==='short';}).length;
    out.counts.closed=g.closed.length;
  }
  return out;
}
// Closest to done first, then the PO number.
function _phqcCmp(a,b){
  const pa=a.rec&&typeof a.rec.progressPct==='number'?a.rec.progressPct:-1,pb=b.rec&&typeof b.rec.progressPct==='number'?b.rec.progressPct:-1;
  if(pa!==pb)return pb-pa;
  return _phqcNum(a.id)-_phqcNum(b.id);
}
// The verdict chip of a tile: ALWAYS a glyph and a word; the tone is the third cue. -> {glyph, key, params, tone, extra}
function phqcVerdictOf(t){
  const r=t&&t.rec;
  if(!r||!r.ok){
    const why=r&&r.why?String(r.why):'';
    if(t&&!t.reconOk)return{glyph:'?',key:'afloat.v_unread',params:{collection:'po_qc_recon'},tone:'unread'};
    if(t&&!t.lotsOk)return{glyph:'?',key:'afloat.v_unread',params:{collection:'po_qc_lots'},tone:'unread'};
    return{glyph:'!',key:'afloat.v_bad',params:{why:why},tone:'short'};
  }
  const v=r.verdict;
  switch(r.phase){
    case'awaiting_cut':return{glyph:'○',key:'afloat.v_awaiting_cut',params:null,tone:'wait'};
    case'awaiting_qc':return{glyph:'○',key:'afloat.v_awaiting_qc',params:null,tone:'wait'};
    case'receiving':return{glyph:'◐',key:'afloat.v_receiving',params:null,tone:'recv',extra:phqcStillExpected(v)};
    case'closed':return{glyph:'✓',key:'afloat.v_closed',params:null,tone:'closed'};
    case'short':return{glyph:'✗',key:'afloat.v_short',params:null,tone:'short',extra:phqcShortText(v)};
    case'ready':
      if(v&&v.state==='exact')return{glyph:'●',key:'afloat.v_exact',params:null,tone:'ok'};
      if(v&&v.state==='over'){const n=_phqcOverBy(v);return{glyph:'▲',key:'afloat.v_over',params:{n:n},tone:'over'};}
      return{glyph:'●',key:'afloat.v_within',params:null,tone:'ok'};
  }
  return{glyph:'?',key:'afloat.v_unknown',params:null,tone:'unread'};
}
function _phqcOverBy(v){
  if(v&&v.total&&v.total.diff>0)return v.total.diff;
  let n=0;if(v&&Array.isArray(v.order))v.order.forEach(function(k){const d=v.sizes[k].diff;if(d>n)n=d;});
  return n;
}
// "20 XL, 5 M still expected" (up to three sizes, the largest gap first) -> a descriptor, or null.
function phqcStillExpected(v){
  if(!v||!Array.isArray(v.order))return null;
  const gaps=v.order.map(function(k){return{k:k,n:-v.sizes[k].diff};}).filter(function(g){return g.n>0;}).sort(function(a,b){return b.n-a.n;});
  if(!gaps.length)return null;
  const txt=gaps.slice(0,3).map(function(g){return g.n+' '+g.k;}).join(', ')+(gaps.length>3?', …':'');
  return phI18nD('afloat.still_expected',{list:txt});
}
// "M is 2 short, allowance 1" for the first size that is short beyond its allowance (or over beyond it / unexpected).
function phqcShortText(v){
  if(!v||!Array.isArray(v.order))return null;
  for(let i=0;i<v.order.length;i++){
    const k=v.order[i],s=v.sizes[k];
    if(s.state==='short')return phI18nD('afloat.size_short',{size:k,n:-s.diff,a:s.allow});
    if(s.state==='over_refused')return phI18nD('afloat.size_over_refused',{size:k,n:s.diff,a:s.allow});
    if(s.state==='unexpected')return phI18nD('afloat.size_unexpected',{size:k,n:s.recv});
  }
  if(v.total&&v.total.state==='short')return phI18nD('afloat.total_short',{n:-v.total.diff,a:v.total.allow});
  return null;
}
/* ── state ─────────────────────────────────────────────────────────────── */
let _phqcPos={state:'idle',rows:null,at:0,err:null,truncated:false};
let _phqcPosP=null;
let _phqcBundles={};            // poId -> {state, rows, err}
function _phqcErr(e){
  if(typeof phErrInfo==='function')return phErrInfo(e);
  return{code:e&&e.code?String(e.code):'',message:e&&e.message?String(e.message):String(e),permission:false,quota:false};
}
function _phqcTimeout(p,ms){return typeof _phWithTimeout==='function'?_phWithTimeout(p,ms):p;}
async function _phqcReadPos(){
  const snap=await _phqcTimeout(getDocs(query(collection(db,'pos'),orderBy('ts','desc'),limit(PHAF_POS_LIMIT))),PHAF_TIMEOUT_MS);
  if(snap&&snap.metadata&&snap.metadata.fromCache===true){const e=new Error('the read was answered from this device\'s offline copy');e.code='from-cache';throw e;}
  const docs=(snap&&snap.docs)||[];
  return{rows:docs.map(function(d){return Object.assign({},d.data(),{fbKey:d.id});}),truncated:docs.length>=PHAF_POS_LIMIT};
}
// Read the POs (read-only). NEVER rejects; a failed read keeps older rows (if any) and records the error; concurrent calls share one read.
function phqcLoadPos(force){
  if(_phqcPosP)return _phqcPosP;
  if(!force&&_phqcPos.state==='ok'&&(Date.now()-_phqcPos.at<PHAF_STALE_MS||(typeof qclIsLive==='function'&&qclIsLive())))return Promise.resolve(_phqcPos);
  _phqcPos.state='loading';
  const p=(async function(){
    let r=null,err=null;
    try{r=await _phqcReadPos();}
    catch(e){
      err=_phqcErr(e);
      if(err.permission&&typeof auth!=='undefined'&&auth&&auth.currentUser&&typeof auth.currentUser.getIdToken==='function'){
        try{await auth.currentUser.getIdToken(true);r=await _phqcReadPos();err=null;}catch(e2){err=_phqcErr(e2);}
      }
    }
    if(err)_phqcPos={state:'error',rows:_phqcPos.rows,at:_phqcPos.at,err:err,truncated:_phqcPos.truncated};
    else _phqcPos={state:'ok',rows:r.rows,at:Date.now(),err:null,truncated:r.truncated};
    return _phqcPos;
  })().catch(function(e){_phqcPos={state:'error',rows:_phqcPos.rows,at:_phqcPos.at,err:_phqcErr(e),truncated:_phqcPos.truncated};return _phqcPos;})
    .then(function(v){_phqcPosP=null;return v;});
  _phqcPosP=p;
  return p;
}
// QC M1 (live sync, js/qc-live.js): the POs the live listeners deliver are merged into the rows this module already holds. The base read
// (phqcLoadPos) stays the first fill; a row the listeners know replaces the older copy by fbKey, a row nobody read yet is added.
function phqcPosNow(){return _phqcPos;}
function phqcLiveApplyPos(rows,removedKeys){
  if(!Array.isArray(_phqcPos.rows))return false;
  const list=_phqcPos.rows.slice();
  (Array.isArray(rows)?rows:[]).forEach(function(r){
    if(!r||!r.fbKey)return;
    const i=list.findIndex(function(p){return p&&(p.fbKey===r.fbKey||p.id===r.fbKey);});
    if(i>-1)list[i]=r;else list.unshift(r);
  });
  const gone=Array.isArray(removedKeys)?removedKeys:[];
  const kept=gone.length?list.filter(function(p){return!(p&&gone.indexOf(p.fbKey)>-1);}):list;
  _phqcPos.rows=kept;_phqcPos.at=Date.now();
  return true;
}
// One PO's bundles, for the detail's "stitched" column (bundles with stitchingDone, their units). NEVER rejects.
function phqcLoadBundles(poId){
  const cur=_phqcBundles[poId];
  if(cur&&(cur.state==='loading'||cur.state==='ok'))return cur.p||Promise.resolve(cur);
  const rec={state:'loading',rows:null,err:null,p:null};
  _phqcBundles[poId]=rec;
  rec.p=(async function(){
    try{
      const snap=await _phqcTimeout(getDocs(query(collection(db,'bundles'),where('poId','==',poId),limit(PHAF_BUNDLES_LIMIT))),PHAF_TIMEOUT_MS);
      if(snap&&snap.metadata&&snap.metadata.fromCache===true){const e=new Error('offline copy');e.code='from-cache';throw e;}
      rec.rows=((snap&&snap.docs)||[]).map(function(d){return Object.assign({},d.data(),{fbKey:d.id});});
      rec.state='ok';
    }catch(e){rec.state='error';rec.err=_phqcErr(e);}
    return rec;
  })();
  return rec.p;
}
function _phqcLotsSorted(lots){
  return(lots||[]).slice().sort(function(a,b){
    const sa=typeof a.seq==='number'?a.seq:1e9,sb=typeof b.seq==='number'?b.seq:1e9;
    if(sa!==sb)return sa-sb;
    return(a.at||0)-(b.at||0);
  });
}
function _phqcLotSizesText(x){
  const sz=x&&x.sizes&&typeof x.sizes==='object'?x.sizes:{};
  const keys=typeof phQcSizeOrder==='function'?phQcSizeOrder(null,Object.keys(sz)):Object.keys(sz);
  return keys.map(function(k){return k+' '+sz[k];}).join(' · ');
}
function _phqcLotTotal(x){
  if(x&&typeof x.total==='number')return x.total;
  const sz=x&&x.sizes&&typeof x.sizes==='object'?x.sizes:{};
  return Object.keys(sz).reduce(function(a,k){return a+(+sz[k]||0);},0);
}
// One saved lot, read-only: "Lot #1 · Mon 12 Oct 2026, 4:00 PM by Faizan" / "40 pcs delivered to QC: S 10 · M 15 · L 10 · XL 5".
// The stamp is the lot's `at` (the moment it was saved, bound by the rules to the server clock); the lot's `day` is the day the person
// said the units were delivered -- it may be earlier than the day of `at` (a delivery entered later), and is then said beside it.
function phqcLotNode(x){
  const li=phEl('li','phaf-lot'+(x.status==='void'?' phaf-lot-void':''));
  li.setAttribute('data-lot',_phqcStr(x.id));
  const head=phEl('span','phaf-lot-h phaf-stamp');
  phI18nSet(head,phI18nD('afloat.lot_head',{n:x.seq!=null?x.seq:'?',when:phqcStampBy(x.at,_phqcStr(x.byName)||_phqcWho(x.by))}));
  li.appendChild(head);
  const body=phEl('span','phaf-lot-b');
  phI18nSet(body,phI18nD('afloat.lot_body',{n:_phqcLotTotal(x),list:_phqcLotSizesText(x)}));
  li.appendChild(body);
  const atDay=typeof phDay==='function'?phDay(x.at):null;
  if(x.day&&atDay&&x.day!==atDay)li.appendChild(phEl('span','phaf-lot-day',phI18nD('afloat.lot_day',{day:_phqcDayLong(x.day)})));
  if(x.src==='legacy')li.appendChild(phEl('span','phaf-lot-tag',phI18nD('afloat.lot_legacy')));
  if(x.note){const n=phEl('span','phaf-lot-note');n.textContent='“'+_phqcStr(x.note)+'”';li.appendChild(n);}
  if(x.status==='void'){
    const v=phEl('span','phaf-lot-voidw phaf-stamp');
    phI18nSet(v,phI18nD('afloat.lot_voided',{when:phqcStampBy(x.voidedAt,_phqcWho(x.voidedBy)),why:_phqcStr(x.voidReason)}));
    li.appendChild(v);
  }
  return li;
}
/* ── the classic Final QC button and the old Packing ▸ Receiving tab (the two side-edits call these) ─────────────────────── */
// js/pos.js window.completeQC asks this first: a sentence (refuse) or null (go on). It refuses while the PO has a QC reconciliation
// that is NOT closed -- read FRESH from po_qc_recon/{id}. A PO with no reconciliation (older POs) goes on as before. FAIL OPEN on purpose
// for a REFUSED read: po_qc_recon is readable by every signed-in person once firestore.rules is published, so a permission refusal means
// the rules are not published and no reconciliation can have been written. Any other failed read (no connection, a timeout) refuses
// with "could not check" -- a refusal can be retried, a Final QC completed past an open reconciliation cannot be undone from here.
// Wave 2: the fail-open is LOUD. A refused read is remembered per PO (phqcCloseSkippedWarn gives the warning completeQC shows in its
// toast and its confirm), and an Activity row "QC check skipped" names po_qc_recon, so a rules regression is seen the first time.
let _phqcCqcSkipped={};
function phqcCloseSkippedWarn(po){
  const key=_phqcKeyOf(_phqcIdOf(po));
  return key&&_phqcCqcSkipped[key]?String(phI18nT('afloat.cqc_skipped',{po:key},'en')):'';
}
async function phqcCloseBlock(po){
  const id=_phqcIdOf(po),key=_phqcKeyOf(id);
  if(!key)return null;
  delete _phqcCqcSkipped[key];
  let rc=null;
  try{
    const snap=await _phqcTimeout(getDoc(doc(db,'po_qc_recon',key)),PHAF_TIMEOUT_MS);
    if(snap&&snap.exists())rc=snap.data()||null;
    else if(snap&&snap.metadata&&snap.metadata.fromCache===true){
      const mem=typeof phQcReconOf==='function'?phQcReconOf(key):null;
      if(mem)rc=mem;
    }
  }catch(e){
    const i=_phqcErr(e);
    if(i.permission){
      _phqcCqcSkipped[key]=true;
      try{if(typeof logActivity==='function')Promise.resolve(logActivity('QC check skipped',key+' · Final QC pre-check: po_qc_recon could not be read (permission refused by the published firestore.rules) — completed without the QC reconciliation check; republish firestore.rules')).catch(function(){});}catch(e2){}
      return null;
    }
    const mem=typeof phQcReconOf==='function'?phQcReconOf(key):null;
    if(mem&&mem.status==='closed')return null;
    return String(phI18nT('afloat.cqc_unknown',{po:key},'en'));
  }
  if(!rc||rc.status==='closed')return null;
  return String(phI18nT('afloat.cqc_open',{po:key},'en'));
}
function _phqcEsc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
// js/production.js (Packing ▸ Receiving) asks this first: for QC Ops (Faizan) the list is a pointer to the new screen; '' for everyone else
// (the managers keep the old page). Static strings only, escaped. QC Department phase 4: the button goes to the department's Live POs tab (qcdSetTab), Production Ops only when the department is absent.
function phqcPackPointerHTML(){
  if(!phqcIsQc())return'';
  const t=function(k){return _phqcEsc(phI18nT(k,null,'en'));};
  return'<div class="phaf-pack-ptr" role="note"><div class="phaf-pack-ptr-t">'+t('afloat.pack_title')+'</div><p class="phaf-pack-ptr-p">'+t('afloat.pack_body')+'</p>'+
    '<button type="button" class="ph-btn ph-btn-primary phaf-pack-ptr-b" onclick="if(typeof qcdSetTab===\'function\'&amp;&amp;qcdSetTab(\'live\'))return;window.showPage(\'prod-ops\')">'+t('afloat.pack_btn')+'</button></div>';
}

/* ── QC9 (wave 2): a READ-ONLY reconciliation card on the classic PO detail page ───────────────────────────────────────────────
   js/pos.js renderDetailPage puts window.phPoQcCardSlot(po) (an empty placeholder) in the page and calls window.phPoQcCardFill(po)
   once the HTML is in (both behind typeof). The fill reads po_qc_recon/{PO} and that PO's po_qc_lots FRESH (an offline-copy answer is a
   failure) and draws: the status, per size cut vs received, and every lot with its 12-hour PKT stamp (a void one struck through). It
   WRITES NOTHING and offers no control (the changes are made in Production Ops ▸ Afloat POs). A PO with no reconciliation and no lot
   draws nothing (an older PO looks exactly as before); a failed read says which collection, never a 0. Built with the DOM only. */
const PHAF_PC_LOTS_MAX=200;
async function _phqcPcRead(key){
  const out={recon:null,lots:null,err:null};
  try{
    const snap=await _phqcTimeout(getDoc(doc(db,'po_qc_recon',key)),PHAF_TIMEOUT_MS);
    if(snap&&snap.metadata&&snap.metadata.fromCache===true)throw Object.assign(new Error('the read was answered from this device\'s offline copy'),{code:'from-cache'});
    out.recon=snap&&snap.exists()?(snap.data()||{}):null;
  }catch(e){out.err={collection:'po_qc_recon',message:_phqcErr(e).message};return out;}
  try{
    const qs=await _phqcTimeout(getDocs(query(collection(db,'po_qc_lots'),where('poId','==',key),limit(PHAF_PC_LOTS_MAX))),PHAF_TIMEOUT_MS);
    if(qs&&qs.metadata&&qs.metadata.fromCache===true)throw Object.assign(new Error('the read was answered from this device\'s offline copy'),{code:'from-cache'});
    out.lots=((qs&&qs.docs)||[]).map(function(d){return Object.assign({},d.data(),{id:d.id});}).filter(function(l){return l&&_phqcKeyOf(l.poId)===key;});
  }catch(e){out.err={collection:'po_qc_lots',message:_phqcErr(e).message};}
  return out;
}
// The card for one PO from what was read: {state:'ok',recon,lots} | {state:'error',collection,message}. null = nothing to draw.
function phqcPoCard(po,r){
  const id=_phqcIdOf(po),key=_phqcKeyOf(id);
  if(!key||!r)return null;
  const card=phEl('div','card phaf-pc');card.setAttribute('data-po',key);
  card.appendChild(phEl('div','card-title phaf-pc-t',phI18nD('afloat.pc_title')));
  if(r.state==='error'){
    card.setAttribute('data-state','error');
    const p=phEl('p','ph-note phaf-unread phaf-pc-err',phI18nD('afloat.pc_unread',{collection:_phqcStr(r.collection),why:_phqcStr(r.message)}));p.setAttribute('role','alert');
    card.appendChild(p);return card;
  }
  const rc=r.recon,lots=Array.isArray(r.lots)?r.lots:[];
  if(!rc&&!lots.length)return null;
  card.setAttribute('data-state','ok');
  const rec=phQcReconcile(po,rc,lots,{reconRead:true});
  const t={id:key,po:po,rec:rec,recon:rc,reconOk:true,lotsOk:true,lots:lots};
  const v=phqcVerdictOf(t);
  const head=phEl('p','phaf-pc-v phaf-tone-'+v.tone);
  head.appendChild(phEl('span','phaf-v-g',v.glyph));head.appendChild(document.createTextNode(' '));
  head.appendChild(phEl('span','phaf-v-w',phI18nD(v.key,v.params||undefined)));
  card.appendChild(head);
  // the status, in words
  let stKey='afloat.pc_st_none',stP=null;
  if(rc&&rc.status==='closed')stKey='afloat.pc_st_closed',stP={when:phqcStampBy(rc.closedAt,_phqcStr(rc.closedByName)||_phqcWho(rc.closedBy))};
  else if(rc&&rc.status==='reopened')stKey='afloat.pc_st_reopened';
  else if(rc&&rc.status==='locked')stKey='afloat.pc_st_locked',stP={when:phqcStampBy(rc.cutLock&&rc.cutLock.lockedAt,_phqcWho(rc.cutLock&&rc.cutLock.lockedBy))};
  card.appendChild(phEl('p','phaf-pc-st',phI18nD(stKey,stP||undefined)));
  // per size: cut vs received
  if(rec&&rec.ok&&rec.verdict&&Array.isArray(rec.verdict.order)){
    const tb=document.createElement('table');tb.className='phaf-table phaf-pc-table';
    const hr=document.createElement('tr');
    ['afloat.t_size','afloat.t_cut','afloat.t_recv','afloat.t_diff'].forEach(function(k){const th=document.createElement('th');th.setAttribute('scope','col');phI18nSet(th,phI18nD(k));hr.appendChild(th);});
    const thead=document.createElement('thead');thead.appendChild(hr);tb.appendChild(thead);
    const tbody=document.createElement('tbody');
    const row=function(label,s,cls){const tr=document.createElement('tr');if(cls)tr.className=cls;
      [label,String(s.cut),String(s.recv),s.diff===0?'0':(s.diff>0?'+'+s.diff:'−'+(-s.diff))].forEach(function(x,i){const c=document.createElement('td');c.className=i?'phaf-n':'phaf-k';phI18nSet(c,x);tr.appendChild(c);});
      tbody.appendChild(tr);};
    rec.verdict.order.forEach(function(k){row(k,rec.verdict.sizes[k]);});
    row(phI18nD('afloat.t_total'),rec.verdict.total,'phaf-total');
    tb.appendChild(tbody);
    const wrap=phEl('div','phaf-tablewrap');wrap.appendChild(tb);card.appendChild(wrap);
  }else card.appendChild(phEl('p','ph-note',phI18nD('afloat.pc_nocut')));
  // the lots, oldest first (void ones struck through), each with its 12-hour PKT stamp
  const l=_phqcLotsSorted(lots);
  if(l.length){
    const ul=phEl('ul','phaf-lotlist phaf-pc-lots');
    l.forEach(function(x){ul.appendChild(phqcLotNode(x));});
    card.appendChild(ul);
  }else card.appendChild(phEl('p','ph-note',phI18nD('afloat.lots_none')));
  if(lots.length>=PHAF_PC_LOTS_MAX)card.appendChild(phEl('p','ph-note phaf-unread',phI18nD('afloat.pc_capped',{n:PHAF_PC_LOTS_MAX})));
  card.appendChild(phEl('p','ph-note phaf-pc-ro',phI18nD('afloat.pc_readonly')));
  return card;
}
window.phPoQcCardSlot=function(po){return'<div id="ph-detail-qc" data-ph-detail-qc="1" style="margin-bottom:12px"></div>';};
window.phPoQcCardFill=async function(po){
  try{
    const host=document.getElementById('ph-detail-qc');if(!host)return false;
    const key=_phqcKeyOf(_phqcIdOf(po));if(!key)return false;
    host.setAttribute('data-po',key);
    while(host.firstChild)host.removeChild(host.firstChild);
    if(typeof getDoc!=='function'||typeof getDocs!=='function')return false;
    const r=await _phqcPcRead(key);
    const now=document.getElementById('ph-detail-qc');
    if(!now||now.getAttribute('data-po')!==key)return false;      // the page moved on while the read ran
    while(now.firstChild)now.removeChild(now.firstChild);
    const card=phqcPoCard(po,r.err?{state:'error',collection:r.err.collection,message:r.err.message}:{state:'ok',recon:r.recon,lots:r.lots});
    if(card)now.appendChild(card);
    return !!card;
  }catch(e){return false;}
};

