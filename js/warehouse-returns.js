/* ─────────────────────────────────────────────────────────────────────────
   Warehouse returns (Dec 2026): the Returns SECTION of the fulfilment page (Umair's page), for the warehouse manager, Mustafa and the owners.
   PostEx saying "Return" / "Return In-Transit" is a COURIER status; it does not mean the box reached the warehouse. A courier receipt is the
   warehouse saying it did: ONE document per parcel, courier_returns/{CN} (+ an append-only events sub-collection), for EVERY returned parcel -
   Project Denim (Babar) units and ordinary ones alike. The CN is the courier's tracking number (verified 8 Dec 2026 against postex_orders: 14 digits,
   and the document id equals trackingNumber, for 1,051 sampled documents), so a parcel is received at most once.

   HOW IT RELATES TO PROJECT DENIM (js/project-denim.js, Stage 3). courier_returns is THE record that "the box reached the warehouse". A parcel that holds
   Babar lines ALSO gets the Stage 3 per-line receipt (project_denim_returns/{CN}: quantity back, condition per line), written by the SAME transaction,
   built by Stage 3's own pure builders (pdReceiptBuild, pdVoidPatch, ...), so the Denim Returns tab and the board markers keep working untouched.
   Two writes, one transaction: both land or neither does. Cases the code handles on purpose:
     - an owner receives a denim parcel on the Project Denim page (Stage 3 writes only project_denim_returns): a scan here says "already received on the
       Project Denim page" and writes nothing; the awaiting list leaves it out. (Nothing here copies it into courier_returns.)
     - a denim receipt is voided on the Denim page only: courier_returns stays "received"; the Received list flags that row ("Denim receipt voided") and
       voiding it here voids what is still active in both.
   Reads are bounded: the awaiting list asks PostEx for statusCategory == 'returned' newest booked first, 200 at a time (needs the composite index in
   firestore.indexes.json; without it the page says so and offers one explicit "load everything" read). Everything is prefixed wrt / _wrt / WRT_ / .wrt-:
   classic scripts share ONE lexical scope. Built with createElement and textContent only. No browser dialogs. Loaders never reject; a failed read is a named
   error with Retry, never an empty list; an unreadable receipts collection never reads as "not received". Writes are transactions and need a connection.
   Audience: afnan, ammar, mustafa, umair BY USERNAME (Arfat shares Mustafa's role and gets nothing). Mirror: firestore.rules isWhReturns() by email;
   tests/warehouse-returns.test.js holds the lists equal.
   ───────────────────────────────────────────────────────────────────────── */
const _WRT_USERS=['afnan','ammar','mustafa','umair'];
const WRT_COLLECTION='courier_returns';
// Held equal to the firestore.rules lists by tests/warehouse-returns.test.js.
const WRT_FIELDS=['trackingNumber','orderRef','city','status','receivedAt','receivedDay','receivedBy','receivedByName','method','condition','denim','unmatched','statusMismatch','note','snap','rev'];
const WRT_VOID_KEYS=['status','rev','voidedAt','voidedBy','voidedByName','voidReason'];
const WRT_EVENT_FIELDS=['type','at','by','byName','cn','data'];
const WRT_EVENT_TYPES=['received','received_again','void'];
const WRT_CONDITIONS=['ok','damaged'];
const WRT_AWAIT_LIMIT=200,WRT_RECV_LIMIT=200,WRT_ALL_LIMIT=4000,WRT_READ_MS=20000,WRT_MAX_PRIOR=20;
const WRT_AUTO_KEY='groovy-wrt-auto';
const WRT_STALE_MS=5*60000; // a revisit of the section after this long re-reads the lists (a visit within it does not)

function _wrtU(){return(typeof session!=='undefined'&&session&&typeof session.u==='string')?session.u:'';}
/** View only (28 Dec 2026): the QA harness LOOKS at Returns (qaCanLook, js/shared.js); every write below still asks wrtCanSee() and is refused. */
function wrtCanLook(){return wrtCanSee()||(typeof qaCanLook==='function'&&qaCanLook());}
function wrtCanSee(u){const w=u===undefined?_wrtU():(typeof u==='string'?u:'');return _WRT_USERS.indexOf(w)>-1||gvUserHasRole(w,'own','opm','ffl');}
function _wrtHavePd(){return typeof pdReceiptBuild==='function'&&typeof pdMatchCtx==='function'&&typeof pdBuildParcels==='function'&&typeof pdGroupCatalog==='function';}

/* ── pure helpers ─────────────────────────────────────────────────────── */
function wrtCnNorm(s){return String(s==null?'':s).trim().toUpperCase().replace(/\s+/g,'');}
// What a scanner may type from the PostEx label: the CN, or the order number with or without '#', with stray control / prefix / suffix characters. Anything that is
// not a letter, digit, dash or underscore is dropped ('#' included), so "#218139", "218139\r" and " 2185 5087 0051 7x " all resolve.
function wrtScanClean(raw){return String(raw==null?'':raw).replace(/[^A-Za-z0-9_-]+/g,'').toUpperCase();}
// PostEx's order text ("Classic Hoodie | Mocha Brown / XL (GH052-XL), Qty=1", several items one after another) as items: shown the moment the parcel is known.
function wrtItemsFromDetail(detail){
  const t=String(detail==null?'':detail),out=[],re=/([^()]+?)\s*\(([^()]{1,40})\)\s*,?\s*Qty\s*=\s*(\d{1,4})/gi;let m;
  while((m=re.exec(t))){
    const title=m[1].replace(/^[\s,;|]+/,'').trim();
    out.push({title:(title||'(no title)').slice(0,120),variant:'',sku:m[2].trim().slice(0,40),qty:Math.max(1,Number(m[3])||1)});
  }
  return out;
}
function wrtCnValid(cn){return /^[A-Z0-9-]{6,40}$/.test(String(cn||''));}
function _wrtDayStr(s){const m=/^(\d{4}-\d{2}-\d{2})/.exec(String(s==null?'':s));return m?m[1]:'';}
function _wrtPkt(ms){const n=Number(ms);return isFinite(n)&&n>0?new Date(n+5*3600000).toISOString().slice(0,10):'';}
function _wrtToday(){return _wrtPkt(Date.now());}
function _wrtDaysBetween(day,nowMs){const t=Date.parse(String(day||'')+'T00:00:00+05:00');if(isNaN(t))return null;return Math.max(0,Math.floor(((nowMs||Date.now())-t)/86400000));}
function _wrtWhen(ms){const n=Number(ms);if(!isFinite(n)||n<=0)return'';const d=new Date(n+5*3600000).toISOString();return d.slice(0,10)+' '+d.slice(11,16);}
// "#221596" / "221596" -> ["#221596","#221596_1","#221596_2"] (the refs a PostEx record can carry for one order)
function wrtOrderRefs(input){
  const m=/^#?(\d{1,10})$/.exec(String(input==null?'':input).trim());
  return m?['#'+m[1],'#'+m[1]+'_1','#'+m[1]+'_2']:null;
}
// A PostEx record as the awaiting list shows it. hint: does PostEx's own order text name a Project Denim SKU (only a hint; the scan reads the real lines).
function wrtRowOf(id,x,ctx){
  x=x||{};
  const cn=wrtCnNorm(x.trackingNumber||id);
  const row={cn,order:String(x.orderRefNumber||'').slice(0,40),city:String(x.cityName||'').slice(0,60),status:String(x.status||'').slice(0,40),
    booked:_wrtDayStr(x.transactionDate),denim:false,detail:String(x.orderDetail||'').slice(0,600),
    px:{trackingNumber:cn,orderRefNumber:String(x.orderRefNumber||'').slice(0,60),cityName:String(x.cityName||'').slice(0,60),status:String(x.status||'').slice(0,60),
      statusCategory:String(x.statusCategory||'').slice(0,30),transactionDate:String(x.transactionDate||'').slice(0,40),cod:typeof x.cod==='number'&&isFinite(x.cod)?x.cod:null,orderDetail:String(x.orderDetail||'').slice(0,600)}};
  if(ctx&&x.orderDetail){const re=/\(([A-Za-z0-9-]{3,40})\)/g;let m;while((m=re.exec(String(x.orderDetail)))){if(_wrtSkuIsDenim(m[1],ctx)){row.denim=true;break;}}}
  return row;
}
// What was in the parcel: the order's Shopify lines as {title,variant,sku,qty}. A split order has one CN per part: when PostEx's own order text for this CN
// names SKUs, only the lines it names are this CN's; when it names none of them (or nothing) every line is shown and the card says it cannot tell.
function _wrtSkuKey(s){return typeof pdSkuNorm==='function'?pdSkuNorm(s):String(s==null?'':s).trim().toUpperCase();}
function wrtItemsOf(lines,px){
  lines=Array.isArray(lines)?lines:[];px=px||{};
  const all=lines.map(l=>{
    const v=[];[l.color,l.size].forEach(x=>{const t=String(x==null?'':x).trim();if(t&&v.indexOf(t)<0)v.push(t);});
    const q=Number(l.quantity);
    return{title:String(l.product_title||l.title||'(no title)').slice(0,120),variant:v.join(' / ').slice(0,60),sku:String(l.sku||'').slice(0,40),qty:isFinite(q)&&q>0?q:1,_k:_wrtSkuKey(l.sku)};
  });
  const strip=a=>a.map(i=>({title:i.title,variant:i.variant,sku:i.sku,qty:i.qty}));
  const detail=String(px.orderDetail||'');const set={};let named=0,m;const re=/\(([^()]{1,40})\)/g;
  while((m=re.exec(detail))){const k=_wrtSkuKey(m[1]);if(k){set[k]=true;named++;}}
  if(named){
    const mine=all.filter(i=>i._k&&set[i._k]);
    if(mine.length)return{items:strip(mine),note:mine.length<all.length?'Only the items PostEx lists for this CN: '+mine.length+' of the '+all.length+' lines in the order.':''};
    return{items:strip(all),note:'Could not tell which of the order\'s lines are in this box (PostEx lists none of them), so every line is shown.'};
  }
  const split=/_\d+$/.test(String(px.orderRefNumber||''));
  return{items:strip(all),note:split?'This box is one part of a split order and PostEx gave no item list, so every line of the order is shown.':''};
}
function wrtItemsSummary(items){
  if(!Array.isArray(items))return'items unavailable';
  if(!items.length)return'no item lines found';
  const t=items.map(i=>i.qty+' x '+i.title+(i.variant?' ('+i.variant+')':'')).join(', ');
  return t.length>150?t.slice(0,147)+'...':t;
}
function _wrtSkuIsDenim(sku,ctx){
  if(!ctx||typeof pdSkuNorm!=='function')return false;
  const s=pdSkuNorm(sku);if(!s)return false;
  if(Object.prototype.hasOwnProperty.call(ctx.skuTo,s))return true;
  const c=pdSkuCode(s);return!!c&&Object.prototype.hasOwnProperty.call(ctx.codeTo,c);
}
// The document for a courier receipt. prior = null for a first receipt, else the list that grows by the voided one (receive again).
function wrtReceiptBuild(o){
  const px=o.px||null,unm=!!o.unmatched;
  const snapBucket=px&&typeof pdPxBucket==='function'?pdPxBucket(px.status):'';
  const d={
    trackingNumber:o.cn,orderRef:String(px?px.orderRefNumber||'':o.orderRef||'').slice(0,60),city:String(px?px.cityName||'':'').slice(0,60),
    status:'received',receivedAt:o.now,receivedDay:_wrtPkt(o.now),receivedBy:o.user,receivedByName:String(o.userName||o.user).slice(0,60),
    method:o.method==='scan'?'scan':'manual',condition:WRT_CONDITIONS.indexOf(o.condition)>-1?o.condition:'ok',denim:!!o.denim&&!unm,
    unmatched:unm,statusMismatch:!!o.statusMismatch,note:String(o.note==null?'':o.note).trim().slice(0,500),
    snap:px?{status:String(px.status||'').slice(0,60),bucket:snapBucket,order:String(px.orderRefNumber||'').slice(0,60),cod:typeof px.cod==='number'&&isFinite(px.cod)?px.cod:null}
      :{status:'',bucket:'',order:'',cod:null},
    rev:o.rev||1
  };
  if(Array.isArray(o.prior))d.priorVoids=o.prior;
  return d;
}
function wrtPriorEntry(x){return{receivedAt:Number(x.receivedAt)||0,receivedBy:String(x.receivedBy||''),voidedAt:Number(x.voidedAt)||0,voidedBy:String(x.voidedBy||''),voidReason:String(x.voidReason||'').slice(0,500)};}
function wrtVoidPatch(prev,reason,user,userName,now){return{status:'void',rev:(Number(prev.rev)||1)+1,voidedAt:now,voidedBy:user,voidedByName:String(userName||user).slice(0,60),voidReason:String(reason||'').trim()};}
function wrtEventId(now){return String(now)+'-'+Math.random().toString(36).slice(2,6).padEnd(4,'0');}
function wrtBuildEvent(type,cn,user,userName,now,data){return{type,at:now,by:user,byName:String(userName||user).slice(0,60),cn,data:data||{}};}
// Why a form cannot be saved ([] = it can). Ordinary parcels have a note only; a denim one also has its per-line form (Stage 3's own checker).
function wrtProblems(o){
  const p=[];const note=String(o.note==null?'':o.note).trim();
  if(note.length>500)p.push('The note is longer than 500 characters.');
  if(o.unmatched&&note.length<3)p.push('Say what this parcel is: the CN is not on PostEx, so a note is required.');
  if(o.denim&&o.parcel&&typeof pdReceiptProblems==='function')pdReceiptProblems(o.parcel,o.form,{}).forEach(x=>p.push(x));
  return p;
}
// Which CNs are received: courier receipt received, or (a denim parcel) received on the Project Denim page. cMap / dMap: CN -> receipt doc.
function wrtReceivedKind(cn,cMap,dMap){
  const c=cMap&&cMap[cn],d=dMap&&dMap[cn];
  if(c&&c.status==='received')return{kind:'courier',doc:c};
  if(d&&d.status==='received')return{kind:'denim-page',doc:d};
  return null;
}
function wrtAwaiting(rows,cMap,dMap){return(rows||[]).filter(r=>!wrtReceivedKind(r.cn,cMap,dMap));}
function wrtFilterAwaiting(rows,f){
  f=f||{};const q=String(f.q||'').trim().toLowerCase();
  return(rows||[]).filter(r=>{
    if(f.denimOnly&&!r.denim)return false;
    if(q&&[r.cn,r.order,r.city,r.status].join(' ').toLowerCase().indexOf(q)<0)return false;
    return true;
  });
}
function wrtFilterReceived(rows,f,today){
  f=f||{};const q=String(f.q||'').trim().toLowerCase();
  const from=f.range==='today'?today:f.range==='week'?_wrtPkt(Date.parse(today+'T12:00:00+05:00')-6*86400000):'';
  return(rows||[]).filter(r=>{
    if(from&&String(r.receivedDay||'')<from)return false;
    if(q&&[r.trackingNumber,r.orderRef,r.city,r.receivedByName,r.note].join(' ').toLowerCase().indexOf(q)<0)return false;
    return true;
  });
}
function _wrtErrText(col,e){
  const code=e&&(e.code||'');const msg=String(e&&e.message||e||'');
  if(/permission/i.test(code+msg))return col+': could not be read or written - republish firestore.rules from the repo file (the courier_returns block), then retry.';
  if(/quota|resource-exhausted/i.test(code+msg))return col+': the Firestore read quota is used up - retry later.';
  if(code==='timeout')return col+': the read did not finish in time - check the connection and retry.';
  return col+': failed ('+(msg||code||'unknown')+').';
}
function _wrtIsIndexErr(e){const s=String(e&&(e.code||'')+' '+(e&&e.message||e));return /index/i.test(s)||/failed-precondition/i.test(s);}

/* ── state ────────────────────────────────────────────────────────────── */
let _wrt={aw:{state:'idle',rows:[],err:'',at:0,limited:false,all:false},rl:{state:'idle',rows:[],err:''},den:{state:'idle',ctx:null,err:''},
  cMap:{},dMap:{},rcState:'idle',rcErr:'',tab:'await',aq:'',denimOnly:false,rf:'today',rq:'',scanText:'',rs:null,voidFor:'',voidReason:'',msg:null,focus:false,busy:{},session:0,
  denP:null,waiting:[],inflight:{},log:[],ocache:{},zones:null};
// Auto-receive of an ordinary returned parcel is ON unless this device was switched off ('0'). Denim, a PostEx-not-returned parcel, an unmatched one,
// an already-received one and one with a voided earlier receipt are never auto-received.
function _wrtAuto(){try{return!(typeof localStorage!=='undefined'&&localStorage.getItem(WRT_AUTO_KEY)==='0');}catch(_){return true;}}
function _wrtSetAuto(v){try{if(typeof localStorage!=='undefined')localStorage.setItem(WRT_AUTO_KEY,v?'1':'0');}catch(_){}_wrt.auto=!!v;}
function _wrtRace(p,ms){let t;return Promise.race([p,new Promise((_,rj)=>{t=setTimeout(()=>rj({code:'timeout',message:'timeout'}),ms);})]).then(v=>{clearTimeout(t);return v;},e=>{clearTimeout(t);throw e;});}
async function _wrtRetry(fn){try{return await fn();}catch(e){if(e&&(e.code==='permission-denied'||_wrtIsIndexErr(e)))throw e;return await fn();}}
function _wrtOffline(){return typeof navigator!=='undefined'&&navigator.onLine===false;}
function _wrtChunk(a,n){const o=[];for(let i=0;i<a.length;i+=n)o.push(a.slice(i,i+n));return o;}

/* ── loaders (none can reject) ────────────────────────────────────────── */
// The Project Denim matcher context: the registry (17 small documents) + the variants of those products (one `in` query, product_id is a number).
function wrtLoadDenim(){
  if(!wrtCanLook()||!_wrtHavePd())return Promise.resolve();
  if(_wrt.den.state==='loading'&&_wrt.denP)return _wrt.denP; // one read in flight, shared by everything that needs it
  _wrt.den={state:'loading',ctx:null,err:''};
  const p=_wrtLoadDenimRun().then(()=>{if(_wrt.denP===p)_wrt.denP=null;});
  _wrt.denP=p;return p;
}
async function _wrtLoadDenimRun(){
  try{
    const reg=await _wrtRace(_wrtRetry(()=>getDocs(collection(db,'project_denim_products'))),WRT_READ_MS);
    const active=[];reg.forEach(d=>{const x=d.data();if(x&&x.active!==false)active.push(Object.assign({},x,{productId:String(x.productId||d.id)}));});
    const rows=[];
    for(const ch of _wrtChunk(active.map(r=>Number(r.productId)).filter(n=>isFinite(n)),30)){
      const s=await _wrtRace(_wrtRetry(()=>getDocs(query(collection(db,'shopify_products'),where('product_id','in',ch)))),WRT_READ_MS*2);
      s.forEach(d=>rows.push(Object.assign({},d.data(),{id:d.id})));
    }
    const byId={};pdGroupCatalog(rows).forEach(p=>{byId[p.productId]=p;});
    _wrt.den={state:'ok',ctx:pdMatchCtx(active,byId),err:''};
    _wrtRehint();
  }catch(e){_wrt.den={state:'error',ctx:null,err:_wrtErrText('project_denim_products / shopify_products',e)};}
  _wrtPaint();
}
// The awaiting list may have loaded before the Denim registry did: give every row its denim hint once the registry is there (no read).
function _wrtRehint(){
  const ctx=_wrt.den.state==='ok'?_wrt.den.ctx:null;if(!ctx)return;
  let changed=false;
  (_wrt.aw.rows||[]).forEach(r=>{if(r.denim||!r.detail)return;const re=/\(([A-Za-z0-9-]{3,40})\)/g;let m;while((m=re.exec(r.detail))){if(_wrtSkuIsDenim(m[1],ctx)){r.denim=true;changed=true;break;}}});
  return changed;
}
// Ready when the registry has been read: waits for a read already in flight, or starts one when it failed or never ran. Never rejects.
async function _wrtDenReady(){
  if(_wrt.den.state==='ok')return true;
  await wrtLoadDenim();
  return _wrt.den.state==='ok';
}
// Receipts for a set of CNs (a few `in` queries): the courier ones and, for the Project Denim page's own, the denim ones. One failure = rcState error.
async function _wrtLoadReceiptsFor(cns){
  _wrt.rcState='loading';let col=WRT_COLLECTION;
  try{
    for(const ch of _wrtChunk(cns,30)){
      const s=await _wrtRace(_wrtRetry(()=>getDocs(query(collection(db,WRT_COLLECTION),where('trackingNumber','in',ch)))),WRT_READ_MS*2);
      s.forEach(d=>{const x=d.data();if(x)_wrt.cMap[wrtCnNorm(x.trackingNumber||d.id)]=Object.assign({},x);});
    }
    col='project_denim_returns';
    for(const ch of _wrtChunk(cns,30)){
      const s=await _wrtRace(_wrtRetry(()=>getDocs(query(collection(db,'project_denim_returns'),where('trackingNumber','in',ch)))),WRT_READ_MS*2);
      s.forEach(d=>{const x=d.data();if(x)_wrt.dMap[wrtCnNorm(x.trackingNumber||d.id)]=Object.assign({},x);});
    }
    _wrt.rcState='ok';_wrt.rcErr='';
  }catch(e){_wrt.rcState='error';_wrt.rcErr=_wrtErrText(col,e);}
}
// The awaiting list: PostEx records whose statusCategory is 'returned', newest booked first. all=true is the explicit no-index read.
async function wrtLoadAwaiting(all){
  if(!wrtCanLook())return;
  _wrt.aw={state:'loading',rows:[],err:'',at:0,limited:false,all:!!all};_wrtPaint();
  try{
    const P=collection(db,'postex_orders');
    const q=all?query(P,where('statusCategory','==','returned'),limit(WRT_ALL_LIMIT)):query(P,where('statusCategory','==','returned'),orderBy('transactionDate','desc'),limit(WRT_AWAIT_LIMIT));
    const snap=await _wrtRace(_wrtRetry(()=>getDocs(q)),WRT_READ_MS*(all?4:2));
    const ctx=_wrt.den.state==='ok'?_wrt.den.ctx:null,rows=[];
    snap.forEach(d=>{const x=d.data();if(x)rows.push(wrtRowOf(d.id,x,ctx));});
    if(all)rows.sort((a,b)=>String(b.booked).localeCompare(String(a.booked))||(a.cn<b.cn?1:-1));
    await _wrtLoadReceiptsFor(rows.map(r=>r.cn));
    if(_wrt.rcState==='error')_wrt.aw={state:'error',rows:[],err:_wrt.rcErr,at:0,limited:false,all:!!all};
    else _wrt.aw={state:'ok',rows,err:'',at:Date.now(),limited:!all&&rows.length>=WRT_AWAIT_LIMIT,all:!!all};
  }catch(e){
    _wrt.aw=_wrtIsIndexErr(e)&&!all?{state:'noindex',rows:[],err:'',at:0,limited:false,all:false}:{state:'error',rows:[],err:_wrtErrText('postex_orders',e),at:0,limited:false,all:!!all};
  }
  _wrtPaint();
}
async function wrtLoadReceived(){
  if(!wrtCanLook())return;
  _wrt.rl={state:'loading',rows:[],err:''};_wrtPaint();
  try{
    const snap=await _wrtRace(_wrtRetry(()=>getDocs(query(collection(db,WRT_COLLECTION),orderBy('receivedAt','desc'),limit(WRT_RECV_LIMIT)))),WRT_READ_MS*2);
    const rows=[];snap.forEach(d=>{const x=d.data();if(x){const r=Object.assign({},x);rows.push(r);_wrt.cMap[wrtCnNorm(r.trackingNumber||d.id)]=r;}});
    _wrt.rl={state:'ok',rows,err:'',limited:rows.length>=WRT_RECV_LIMIT};
    // the Denim page's own receipt of each denim row (to flag "Denim receipt voided"): one `in` read per 30
    const dn=rows.filter(r=>r.denim).map(r=>wrtCnNorm(r.trackingNumber));
    for(const ch of _wrtChunk(dn,30)){
      try{const s=await _wrtRace(getDocs(query(collection(db,'project_denim_returns'),where('trackingNumber','in',ch))),WRT_READ_MS);s.forEach(d=>{const x=d.data();if(x)_wrt.dMap[wrtCnNorm(x.trackingNumber||d.id)]=Object.assign({},x);});}catch(_){}
    }
  }catch(e){_wrt.rl={state:'error',rows:[],err:_wrtErrText(WRT_COLLECTION,e)};}
  _wrtPaint();
}
function wrtReload(){_wrt.den.state='idle';_wrt.cMap={};_wrt.dMap={};wrtEnsure(true);}
// The Denim registry loads FIRST (its context tells the awaiting list which rows carry Babar SKUs); the two lists then load side by side. Never rejects.
async function wrtEnsure(force){
  if(!wrtCanLook())return;
  try{
    // everything starts at once: the registry (needed by the first scan, not by the lists), the received list and the awaiting list
    const denP=_wrtHavePd()&&(force||_wrt.den.state==='idle')?wrtLoadDenim():null;
    const stale=_wrt.aw.state==='ok'&&Date.now()-(_wrt.aw.at||0)>WRT_STALE_MS;
    if(force||_wrt.rl.state==='idle'||stale)wrtLoadReceived();
    const awP=(force||_wrt.aw.state==='idle'||stale)?wrtLoadAwaiting(_wrt.aw.all):null;
    await Promise.all([denP,awP]);
    if(_wrtRehint())_wrtPaint(); // the list was drawn before the registry arrived: add the Denim chips
  }catch(_){}
}

/* ── scan and prepare (never write, except the auto-receive of an ordinary parcel) ──────────────────────────────
   _wrt.rs is the card on screen (the foreground). A card that needs a person (ready, not found) is STICKY: scans made meanwhile are processed in the background and any result
   that needs a person waits in _wrt.waiting, so nothing is lost and nothing replaces the card Umair is working on. Scans never wait for each other: each one runs its own reads,
   and a save in flight never blocks the next scan. */
const WRT_LOG_MAX=10,WRT_ORDER_TTL=10*60000;
function _wrtSticky(rs){return!!rs&&(rs.kind==='ready'||rs.kind==='notfound'||rs.kind==='choose');}
function _wrtLogAdd(e){_wrt.log.unshift(e);_wrtKitLog(e);if(_wrt.log.length>WRT_LOG_MAX)_wrt.log.length=WRT_LOG_MAX;}
function _wrtTouch(rs){if(_wrt.rs===rs)_wrtPaintCard();else _wrtPaintLog();}
function _wrtAdvance(){ // show the next result that is waiting for a person, if there is one
  if(_wrt.waiting.length)_wrt.rs=_wrt.waiting.shift();
  _wrt.focus=true;_wrtPaintCard();_wrtPaintLog();
}
// A scan reached a state that needs showing. Foreground: paint it. Background: informational results go to the "Just received" list, the rest wait for a person.
function _wrtSettle(rs){
  if(_wrt.rs===rs){_wrtKitTell(rs);_wrt.focus=true;_wrtPaintCard();_wrtPaintLog();return;}
  if(rs.kind==='already'||rs.kind==='invalid'||rs.kind==='badcn'){
    _wrtLogAdd({state:rs.kind,cn:rs.cn||rs.input||'',at:Date.now(),text:rs.kind==='already'?'Already received':'Not a valid CN'});
    _wrtPaintLog();return;
  }
  _wrtKitTell(rs);
  if(_wrt.waiting.indexOf(rs)<0)_wrt.waiting.push(rs);
  if(!_wrtSticky(_wrt.rs))_wrtAdvance();else _wrtPaintLog();
}
async function wrtScan(raw){
  if(!wrtCanSee())return{ok:false,code:'forbidden'};
  const input=wrtScanClean(raw);
  if(!input){
    // an empty Enter confirms what is on screen: the "box is here" warning first, then the receive (never a denim parcel or an unmatched one: those have a form)
    const rs=_wrt.rs;
    if(rs&&rs.kind==='ready'&&!rs.denim&&!rs.unmatched){
      if(rs.mmNeeded&&!rs.mmOk){wrtConfirmMismatch();return{ok:false,code:'confirmed'};}
      return wrtSave();
    }
    return{ok:false,code:'empty'};
  }
  _wrt.scanText='';
  const cn=wrtCnNorm(input);
  // the same box scanned twice (a double read, a second press) is one scan, never two writes
  const onScreen=[_wrt.rs].concat(_wrt.waiting).filter(r=>r&&r.cn===cn&&_wrtSticky(r))[0];
  if(_wrt.inflight[cn]||onScreen){_wrt.msg={kind:'ok',text:cn+(onScreen?' is already on screen.':' is already being processed.')};_wrt.focus=true;_wrtPaintTop();_wrtFocusScan();return{ok:false,code:'inflight'};}
  const rs={kind:'loading',input,cn:wrtCnValid(cn)?cn:''};
  _wrt.inflight[cn]=rs;
  if(!_wrtSticky(_wrt.rs))_wrt.rs=rs;
  _wrt.focus=true;_wrtPaintCard();_wrtPaintLog();
  try{return await _wrtRun(rs,input,cn);}finally{if(_wrt.inflight[cn]===rs)delete _wrt.inflight[cn];_wrtPaintLog();}
}
async function _wrtRun(rs,input,cn){
  const fail=(x,code)=>{Object.assign(rs,x);_wrtSettle(rs);return{ok:false,code};};
  // a failure that is the same for every scan is said at the top when a card is waiting for a decision (it must not hide in the queue)
  const hard=(text,code)=>{if(_wrt.rs===rs)return fail({kind:'error',err:text},code);_wrt.msg={kind:'err',text};_wrtPaintTop();return{ok:false,code};};
  if(_wrtOffline())return hard('No connection. Receiving a returned parcel needs one - nothing was saved.','offline');
  if(!_wrtHavePd())return hard('The Project Denim code is not loaded, so denim parcels cannot be told apart - reload the page.','nopd');
  try{
    const valid=wrtCnValid(cn);
    let px=null,pid='';
    // a short number that names an order in the loaded awaiting list is that order (real CNs are 14 digits): no PostEx read to find out
    const orefs=/^\d{1,10}$/.test(input)?wrtOrderRefs(input):null;
    const listHit=orefs?(_wrt.aw.rows||[]).filter(r=>r.px&&orefs.indexOf(r.order)>-1):[];
    const byOrder=listHit.length>0;
    // a parcel from the loaded awaiting list already carries its PostEx fields: no PostEx read. Otherwise PostEx and both receipts are read side by side.
    const row=valid&&!byOrder?(_wrt.aw.rows||[]).filter(r=>r.cn===cn)[0]:null;
    if(row&&row.px){px=row.px;pid=cn;wrtOrderLines(px);} // listed: the order's lines start reading NOW, side by side with the receipts (the read is shared with the prepare step)
    const [snap,h0]=await Promise.all([valid&&!px&&!byOrder?_wrtRace(getDoc(doc(db,'postex_orders',cn)),WRT_READ_MS):null,valid&&!byOrder?_wrtReceiptsNow(cn):null]);
    if(snap&&snap.exists()){px=snap.data()||{};pid=cn;}
    if(!px){
      const refs=wrtOrderRefs(input);
      if(refs){
        // an order number: the loaded awaiting list answers it with no read; otherwise one PostEx query for the three refs an order can carry
        let pick=(_wrt.aw.rows||[]).filter(r=>r.px&&refs.indexOf(r.order)>-1).map(r=>({id:r.cn,x:r.px}));
        if(!pick.length){
          const s=await _wrtRace(getDocs(query(collection(db,'postex_orders'),where('orderRefNumber','in',refs))),WRT_READ_MS);
          const hit=[];s.forEach(d=>{const x=d.data();if(x)hit.push({id:d.id,x});});
          const live=hit.filter(h=>String(h.x.statusCategory||'')!=='cancelled');
          const ret=live.filter(h=>pdPxBucket(h.x.status)==='returned');
          pick=ret.length?ret:live;
        }
        const cns=new Set(pick.map(h=>wrtCnNorm(h.x.trackingNumber||h.id)));
        if(cns.size>1){ // several parcels carry this order number (a split order): show them and let the person pick, never guess
          const cands=pick.map(h=>({cn:wrtCnNorm(h.x.trackingNumber||h.id),order:String(h.x.orderRefNumber||'').slice(0,40),city:String(h.x.cityName||'').slice(0,60),status:String(h.x.status||'').slice(0,40),
            items:wrtItemsFromDetail(h.x.orderDetail)}));
          return fail({kind:'choose',cands},'choose');
        }
        if(pick.length){px=pick[0].x;pid=pick[0].id;}
      }
    }
    if(px){
      const useCn=wrtCnNorm(px.trackingNumber||pid);
      if(!wrtCnValid(useCn))return fail({kind:'badcn',cn:useCn},'badcn');
      if(useCn!==cn){ // found by its order number: the box it names may be on screen or in flight already
        if(_wrt.inflight[useCn]&&_wrt.inflight[useCn]!==rs){_wrt.msg={kind:'ok',text:useCn+' is already being processed.'};if(_wrt.rs===rs)_wrt.rs=null;_wrtPaintTop();_wrtPaintCard();return{ok:false,code:'inflight'};}
        _wrt.inflight[useCn]=rs;
      }
      try{return await _wrtPrepare(rs,px,useCn,'scan',useCn===cn?h0:null);}finally{if(useCn!==cn&&_wrt.inflight[useCn]===rs)delete _wrt.inflight[useCn];}
    }
    if(!valid)return fail({kind:'invalid'},'invalid');
    // not on PostEx at all: it may still have been received before (an unmatched record)
    const have=h0||await _wrtReceiptsNow(cn);
    const k=wrtReceivedKind(cn,have.c?{[cn]:have.c}:{},have.d?{[cn]:have.d}:{});
    if(k)return fail({kind:'already',cn,receipt:k.doc,src:k.kind},'already');
    return fail({kind:'notfound',cn,priorC:have.c&&have.c.status==='void'?have.c:null},'notfound');
  }catch(e){return fail({kind:'error',err:_wrtErrText('postex_orders',e)},'error');}
}
// Both receipts of one CN, read side by side (courier_returns and the Project Denim page's own).
async function _wrtReceiptsNow(cn){
  const [c,d]=await Promise.all([_wrtRace(getDoc(doc(db,WRT_COLLECTION,cn)),WRT_READ_MS),_wrtRace(getDoc(doc(db,'project_denim_returns',cn)),WRT_READ_MS)]);
  const out={c:c.exists()?c.data():null,d:d.exists()?d.data():null};
  if(out.c)_wrt.cMap[cn]=Object.assign({},out.c);if(out.d)_wrt.dMap[cn]=Object.assign({},out.d);
  return out;
}
// The Shopify order of a parcel and ALL its lines: ONE read chain (order, then its lines), shared by concurrent scans and kept for a few minutes. Never rejects:
// {ok:true,order:{id,data},lines} | {ok:true,order:null,why} | {ok:false,e}. Only a found order is kept (a missing one may sync a minute later).
function wrtOrderLines(px){
  const ref=typeof pdParseRef==='function'?pdParseRef((px||{}).orderRefNumber):null;
  if(!ref)return Promise.resolve({ok:true,order:null,lines:[],why:'no order number',none:true});
  const key=String(ref.n),h=_wrt.ocache[key];
  if(h&&Date.now()-h.at<WRT_ORDER_TTL)return h.p;
  const p=(async()=>{
    try{
      const os=await _wrtRace(_wrtRetry(()=>getDocs(query(collection(db,'shopify_orders'),where('order_number','==',Number(ref.n)),limit(3)))),WRT_READ_MS);
      const orders=[];os.forEach(d=>orders.push({id:d.id,data:d.data()}));
      if(orders.length!==1)return{ok:true,order:null,lines:[],why:orders.length?'ambiguous order':'order not synced'};
      const o=orders[0];
      const ls=await _wrtRace(_wrtRetry(()=>getDocs(query(collection(db,'shopify_line_items'),where('order_id','==',Number(o.id))))),WRT_READ_MS*2);
      const lines=[];ls.forEach(d=>lines.push(Object.assign({},d.data(),{_id:d.id})));
      return{ok:true,order:o,lines};
    }catch(e){return{ok:false,e};}
  })().then(v=>{if(!(v.ok&&v.order)&&_wrt.ocache[key]&&_wrt.ocache[key].p===p)delete _wrt.ocache[key];return v;});
  _wrt.ocache[key]={at:Date.now(),p};
  return p;
}
function _wrtApplyItems(rs,px,ol){
  if(rs.itemsFromPx&&!(ol.ok&&ol.order)){rs.itemsNote='From the PostEx order text (the Shopify order could not be read here).';return;}
  rs.itemsFromPx=false;
  if(!ol.ok){rs.items=null;rs.itemsNote='The items could not be read ('+String(ol.e&&(ol.e.code||ol.e.message)||'error').slice(0,60)+').';return;}
  if(!ol.order){rs.items=null;rs.itemsNote=ol.none?'':(ol.why==='ambiguous order'?'More than one Shopify order has this number, so the items are unavailable.':'The Shopify order is not synced here yet, so the items are unavailable.');return;}
  const it=wrtItemsOf(ol.lines,px);rs.items=it.items;rs.itemsNote=it.note;
}
// Do this parcel's Shopify lines hold Project Denim units? Returns {denim:false} or {denim:true,parcel} (a Stage 2 parcel for exactly this CN). ol: the lines already read.
async function wrtResolveDenim(px,cn,ol){
  const ctx=_wrt.den.ctx;
  if(!ctx||!ctx.products.length)return{denim:false};
  const ref=typeof pdParseRef==='function'?pdParseRef(px.orderRefNumber):null;
  if(!ref)return{denim:false};
  ol=ol||await wrtOrderLines(px);
  if(!ol.ok)throw ol.e;
  if(!ol.order)return{denim:false,why:ol.why};
  const o=ol.order;
  const matched=[];ol.lines.forEach(l=>{const m=pdMatchLine(l,ctx);if(m)matched.push(Object.assign({},l,m));});
  if(!matched.length)return{denim:false};
  // a split order has one CN per part: this CN is the denim one only when PostEx's own order text names a Babar SKU (when it has any text)
  const detail=String(px.orderDetail||'').toUpperCase();
  if(detail&&!matched.some(l=>{const s=pdSkuNorm(l.sku);return s&&detail.indexOf('('+s+')')>-1;}))return{denim:false,why:'another part of a split order'};
  const px1=Object.assign({},px,{trackingNumber:cn});
  const built=pdBuildParcels({ctx,lines:matched,orders:{[o.id]:o.data},px:{[ref.n]:[px1]},pxFrom:''});
  const parcel=built.parcels[0];
  if(!parcel)return{denim:false,why:'cancelled or voided order'};
  return{denim:true,parcel};
}
// PostEx is known: the card shows what is known AT ONCE, then the receipts, the registry and the order's lines are read side by side (the registry is normally preloaded).
async function _wrtPrepare(rs,px,cn,method,have){
  rs.kind='loading';rs.cn=cn;rs.method=method;rs.px=px;rs.items=undefined;rs.itemsNote='';
  const pxItems=wrtItemsFromDetail(px.orderDetail); // shown at once from PostEx's own order text; replaced by the Shopify lines when they arrive
  if(pxItems.length){rs.items=pxItems;rs.itemsNote='From the PostEx order text; the Shopify lines are still loading.';rs.itemsFromPx=true;}
  _wrtTouch(rs);
  try{
    const olP=wrtOrderLines(px).then(ol=>{_wrtApplyItems(rs,px,ol);if(rs.kind==='loading'||rs.kind==='ready'||rs.kind==='saved')_wrtTouch(rs);return ol;});
    const [h,denOk,ol]=await Promise.all([have?Promise.resolve(have):_wrtReceiptsNow(cn),_wrtDenReady(),olP]);
    const k=wrtReceivedKind(cn,h.c?{[cn]:h.c}:{},h.d?{[cn]:h.d}:{});
    if(k){Object.assign(rs,{kind:'already',receipt:k.doc,src:k.kind});_wrtSettle(rs);return{ok:false,code:'already'};}
    if(!denOk){Object.assign(rs,{kind:'error',err:'Could not check whether this holds Project Denim units, so it was not received. '+_wrt.den.err});_wrtSettle(rs);return{ok:false,code:'denimcheck'};}
    const r=await wrtResolveDenim(px,cn,ol);
    rs.kind='ready';rs.denim=!!r.denim;rs.parcel=r.parcel||null;rs.why=r.why||'';rs.priorC=h.c&&h.c.status==='void'?h.c:null;rs.priorD=h.d&&h.d.status==='void'?h.d:null;
    rs.form=rs.denim?pdReceiptForm(rs.parcel):{lines:[],note:''};rs.cond='ok';rs.note='';
    rs.mmNeeded=pdPxBucket(px.status)!=='returned';rs.mmOk=false;rs.unmatched=false;
    if(_wrtAuto()&&!rs.denim&&!rs.mmNeeded&&!rs.priorC&&!rs.priorD){rs.busy=true;_wrtTouch(rs);return await _wrtSaveRs(rs);}
    _wrtSettle(rs);
    return{ok:true,code:rs.denim?'denim':'ready'};
  }catch(e){
    rs.busy=false;Object.assign(rs,{kind:'error',err:_wrtErrText('courier_returns / shopify_orders / shopify_line_items',e)});_wrtSettle(rs);return{ok:false,code:'error'};
  }
}
function wrtPickRow(cn){
  if(!wrtCanLook())return;cn=wrtCnNorm(cn);
  const r=_wrt.aw.rows.filter(x=>x.cn===cn)[0];
  if(!r)return;
  return wrtScan(cn);
}
function wrtRecordUnmatched(){
  const rs=_wrt.rs;if(!rs||rs.kind!=='notfound')return;
  rs.kind='ready';rs.px=null;rs.parcel=null;rs.denim=false;rs.unmatched=true;rs.mmNeeded=false;rs.mmOk=true;rs.cond='ok';rs.note='';rs.form={lines:[],note:''};rs.items=null;rs.itemsNote='';_wrtPaintCard();
}
function wrtConfirmMismatch(){if(_wrt.rs&&_wrt.rs.kind==='ready'){_wrt.rs.mmOk=true;_wrt.focus=true;_wrtPaintCard();}}
function wrtFormSet(i,k,v){
  const rs=_wrt.rs;if(!rs||rs.kind!=='ready')return;
  if(k==='note'){rs.note=String(v==null?'':v);if(rs.form)rs.form.note=rs.note;return;}
  if(k==='cond'&&i<0){rs.cond=WRT_CONDITIONS.indexOf(v)>-1?v:'ok';return;}
  const l=rs.form&&rs.form.lines[i];if(!l)return;
  if(k==='qty')l.qtyBack=v===''?'':Number(v);else if(k==='lcond')l.condition=String(v);
  Object.assign(l,pdLineNorm(l));
}
function wrtClear(){_wrt.rs=null;_wrtAdvance();}
// a split order: the box in the person's hands, or none of them
function _wrtPick(rs,cn){if(_wrt.rs===rs)_wrt.rs=null;const w=_wrt.waiting.indexOf(rs);if(w>-1)_wrt.waiting.splice(w,1);return wrtScan(cn);}
function _wrtUnpick(rs){const w=_wrt.waiting.indexOf(rs);if(w>-1)_wrt.waiting.splice(w,1);if(_wrt.rs===rs)wrtClear();else _wrtPaintLog();}

/* ── writes: ONE transaction per receive and per void ─────────────────── */
function wrtSave(){
  if(!wrtCanSee())return Promise.resolve({ok:false,code:'forbidden'});
  const rs=_wrt.rs;
  if(!rs||rs.kind!=='ready')return Promise.resolve({ok:false,code:'nothing'});
  return _wrtSaveRs(rs);
}
async function _wrtSaveRs(rs){
  if(!wrtCanSee())return{ok:false,code:'forbidden'};
  const cn=rs.cn||wrtCnNorm(rs.input||'');
  if(_wrt.busy[cn])return{ok:false,code:'busy'};
  if(rs.busy&&rs.saving)return{ok:false,code:'busy'};
  const stop=(msg,code,extra)=>{rs.busy=false;rs.msg=msg;rs.retry=code==='failed'||code==='offline';_wrtSettle(rs);return Object.assign({ok:false,code},extra||{});};
  if(_wrtOffline())return stop('No connection. Receiving a returned parcel needs one - nothing was saved.','offline');
  if(!_wrtHavePd())return stop('The Project Denim code is not loaded - reload the page.','nopd');
  const unm=!!rs.unmatched,mismatch=!unm&&!!rs.px&&rs.mmNeeded;
  if(mismatch&&!rs.mmOk)return stop('PostEx does not show this parcel as returned. Confirm below to receive it anyway.','confirm');
  const probs=wrtProblems({note:rs.note,unmatched:unm,denim:rs.denim,parcel:rs.parcel,form:rs.form});
  if(probs.length)return stop(probs[0],'invalid',{problems:probs});
  const user=_wrtU(),userName=(typeof session!=='undefined'&&session&&session.name)||user,now=Date.now();
  const denim=!!rs.denim&&!unm;
  let cond=rs.cond;
  if(denim)cond=(rs.form.lines||[]).some(l=>l.condition!=='good')?'damaged':'ok';
  rs.busy=true;rs.saving=true;_wrt.busy[cn]=true;rs.msg='';_wrtTouch(rs);
  let written=null,dwritten=null,again=false;
  try{
    const cref=doc(db,WRT_COLLECTION,cn),dref=doc(db,'project_denim_returns',cn);
    await runTransaction(db,async tx=>{
      again=false;
      const [cs,ds]=await Promise.all([tx.get(cref),denim?tx.get(dref):null]);
      let prior=null,rev=1;
      if(cs.exists()){
        const x=cs.data()||{};
        if(x.status!=='void'){const e=new Error('exists');e.code='wrt-exists';e.receipt=x;throw e;}
        prior=(Array.isArray(x.priorVoids)?x.priorVoids:[]).concat([wrtPriorEntry(x)]);rev=(Number(x.rev)||1)+1;again=true;
        if(prior.length>WRT_MAX_PRIOR){const e=new Error('prior');e.code='wrt-prior';throw e;}
      }
      let dprior=null,drev=1;
      if(ds&&ds.exists()){
        const y=ds.data()||{};
        if(y.status!=='void'){const e=new Error('exists-denim');e.code='wrt-exists-denim';e.receipt=y;throw e;}
        dprior=(Array.isArray(y.priorVoids)?y.priorVoids:[]).concat([pdPriorEntry(y)]);drev=(Number(y.rev)||1)+1;
        if(dprior.length>20){const e=new Error('prior');e.code='wrt-prior';throw e;}
      }
      const d=wrtReceiptBuild({cn,px:unm?null:rs.px,user,userName,now,method:rs.method||'scan',condition:cond,denim,unmatched:unm,statusMismatch:mismatch,note:_wrtNoteOf(rs),prior,rev,orderRef:unm&&/^#?\d+$/.test(rs.input||'')?rs.input:''});
      tx.set(cref,d);
      tx.set(doc(db,WRT_COLLECTION,cn,'events',wrtEventId(now)),wrtBuildEvent(again?'received_again':'received',cn,user,userName,now,{method:d.method,condition:d.condition,denim,unmatched:unm,statusMismatch:mismatch}));
      written=d;
      if(denim){
        const dd=pdReceiptBuild({cn,parcel:rs.parcel,form:rs.form,method:d.method,user,userName,now,unmatched:false,statusMismatch:mismatch,prior:dprior,rev:drev,orderRef:''});
        tx.set(dref,dd);
        tx.set(doc(db,'project_denim_returns',cn,'events',pdEventId(now)),pdBuildEvent(dprior?'received_again':'received',cn,user,userName,now,{method:dd.method,partial:dd.partial,unmatched:false,statusMismatch:mismatch,via:'courier_returns'}));
        dwritten=dd;
      }
    });
    _wrt.busy[cn]=false;rs.busy=false;rs.saving=false;
    _wrt.cMap[cn]=Object.assign({},written);if(dwritten)_wrt.dMap[cn]=Object.assign({},dwritten);
    _wrt.rl.rows=[Object.assign({},written)].concat((_wrt.rl.rows||[]).filter(r=>wrtCnNorm(r.trackingNumber)!==cn));if(_wrt.rl.state!=='ok')_wrt.rl.state='ok';
    _wrt.session++;
    try{if(typeof logActivity==='function')logActivity('Courier return recorded',cn+(denim?' (denim)':'')+(unm?' (unmatched)':''));}catch(_){}
    const px=rs.px||{};
    const saved={kind:'saved',cn,denim,partial:!!(dwritten&&dwritten.partial),unmatched:unm,again,condition:written.condition,order:String(px.orderRefNumber||written.orderRef||''),city:String(px.cityName||''),status:String(px.status||''),items:rs.items,itemsNote:rs.itemsNote||'',at:now};
    _wrtLogAdd({state:'received',cn,order:saved.order,city:saved.city,status:saved.status,at:now,items:rs.items,itemsNote:saved.itemsNote,summary:rs.items===undefined?'items not read yet':wrtItemsSummary(rs.items),denim,condition:written.condition,unmatched:unm,again});
    const wi=_wrt.waiting.indexOf(rs);if(wi>-1)_wrt.waiting.splice(wi,1);
    if(_wrt.rs===rs){_wrt.rs=saved;if(_wrt.waiting.length)_wrt.rs=_wrt.waiting.shift();}
    _wrt.focus=true;
    _wrtAfterReceive(cn);
    return{ok:true,doc:written,denimDoc:dwritten};
  }catch(e){
    _wrt.busy[cn]=false;rs.busy=false;rs.saving=false;
    if(e&&(e.code==='wrt-exists'||e.code==='wrt-exists-denim')){
      _wrt.cMap[cn]=e.code==='wrt-exists'?Object.assign({},e.receipt):_wrt.cMap[cn];if(e.code==='wrt-exists-denim')_wrt.dMap[cn]=Object.assign({},e.receipt);
      const al={kind:'already',cn,receipt:e.receipt,src:e.code==='wrt-exists'?'courier':'denim-page'};
      if(_wrt.rs===rs){_wrt.rs=al;_wrtKitTell(al);_wrt.focus=true;_wrtPaintCard();_wrtPaintLog();}
      else{const wi=_wrt.waiting.indexOf(rs);if(wi>-1)_wrt.waiting.splice(wi,1);_wrtLogAdd({state:'already',cn,at:Date.now(),text:'Already received'});_wrtPaintLog();}
      return{ok:false,code:'exists'};
    }
    if(e&&e.code==='wrt-prior')return stop('This parcel has been voided and received again too many times; ask an owner to check it.','prior');
    return stop('Not saved. '+_wrtErrText(WRT_COLLECTION,e),'failed');
  }
}
function wrtAskVoid(cn){cn=wrtCnNorm(cn);_wrt.voidFor=_wrt.voidFor===cn?'':cn;_wrt.voidReason='';_wrtPaint();}
async function wrtVoid(cn,reason){
  if(!wrtCanSee())return{ok:false,code:'forbidden'};
  cn=wrtCnNorm(cn);
  if(_wrt.busy[cn])return{ok:false,code:'busy'};
  reason=String(reason==null?'':reason).trim();
  const say=(k,t)=>{_wrt.msg={kind:k,text:t};_wrtPaint();};
  if(reason.length<3){say('err','Say why the receipt is being voided (at least 3 characters).');return{ok:false,code:'reason'};}
  if(reason.length>500){say('err','The reason is longer than 500 characters.');return{ok:false,code:'reason'};}
  if(_wrtOffline()){say('err','No connection. Voiding a receipt needs one - nothing was changed.');return{ok:false,code:'offline'};}
  const user=_wrtU(),userName=(typeof session!=='undefined'&&session&&session.name)||user,now=Date.now();
  _wrt.busy[cn]=true;let patch=null,dpatch=null;
  try{
    const cref=doc(db,WRT_COLLECTION,cn),dref=doc(db,'project_denim_returns',cn);
    await runTransaction(db,async tx=>{
      const cs=await tx.get(cref);
      if(!cs.exists()||(cs.data()||{}).status!=='received'){const e=new Error('notreceived');e.code='wrt-notreceived';throw e;}
      const cd=cs.data()||{};
      const ds=cd.denim&&_wrtHavePd()?await tx.get(dref):null;
      patch=wrtVoidPatch(cd,reason,user,userName,now);
      tx.update(cref,patch);
      tx.set(doc(db,WRT_COLLECTION,cn,'events',wrtEventId(now)),wrtBuildEvent('void',cn,user,userName,now,{reason}));
      if(ds&&ds.exists()&&(ds.data()||{}).status==='received'){
        dpatch=pdVoidPatch(ds.data(),reason,user,userName,now);
        tx.update(dref,dpatch);
        tx.set(doc(db,'project_denim_returns',cn,'events',pdEventId(now)),pdBuildEvent('void',cn,user,userName,now,{reason,via:'courier_returns'}));
      }
    });
    _wrt.busy[cn]=false;_wrt.voidFor='';_wrt.voidReason='';
    if(_wrt.cMap[cn])Object.assign(_wrt.cMap[cn],patch);if(dpatch&&_wrt.dMap[cn])Object.assign(_wrt.dMap[cn],dpatch);
    (_wrt.rl.rows||[]).forEach(r=>{if(wrtCnNorm(r.trackingNumber)===cn)Object.assign(r,patch);});
    if(_wrt.rs&&_wrt.rs.cn===cn)_wrt.rs=null;
    _wrt.log=_wrt.log.filter(e=>!(e.cn===cn&&e.state==='received'));
    try{if(typeof logActivity==='function')logActivity('Courier return removed (voided)',cn);}catch(_){}
    say('ok','Receipt voided. The parcel counts as not received again.');
    return{ok:true,patch,denimPatch:dpatch};
  }catch(e){
    _wrt.busy[cn]=false;
    if(e&&e.code==='wrt-notreceived'){say('err','That receipt is not active (already voided or not found) - nothing was changed.');return{ok:false,code:'notreceived'};}
    say('err','Not voided. '+_wrtErrText(WRT_COLLECTION,e));return{ok:false,code:'failed'};
  }
}

/* ── rendering ────────────────────────────────────────────────────────── */
function _wrtEl(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=String(text);return e;}
function _wrtBtn(label,cls,fn,disabled){const b=_wrtEl('button','wrt-btn'+(cls?' '+cls:''),label);b.setAttribute('type','button');if(disabled)b.disabled=true;else b.addEventListener('click',fn);return b;}
function _wrtChip(text,cls){return _wrtEl('span','wrt-chip'+(cls?' '+cls:''),text);}
function _wrtAlert(title,body,retry,label){
  const a=_wrtEl('div','wrt-alert');a.setAttribute('role','alert');
  a.appendChild(_wrtEl('strong','',title));a.appendChild(_wrtEl('div','wrt-alert-body',body));
  if(retry)a.appendChild(_wrtBtn(label||'Retry','',retry));
  return a;
}
function wrtSectionHTML(){
  if(_wrtKitWanted()){Promise.resolve().then(()=>_wrtKitMount());return'<div id="wrt-kit"></div>';}
  if(!wrtCanLook())return'<div class="empty">Returns is for the warehouse manager, Mustafa and the owners.</div>';
  if(typeof Promise!=='undefined')Promise.resolve().then(()=>wrtMount());
  return'<div id="wrt-root" class="wrt"></div>';
}
function wrtMount(){
  if(!wrtCanLook())return;
  _wrt.auto=_wrtAuto();_wrt.focus=true;_wrt.zones=null;
  _wrtPaint();
  wrtEnsure(false); // the Denim registry and both lists start reading now, before the first scan, side by side
}
function _wrtRoot(){return typeof document!=='undefined'?document.getElementById('wrt-root'):null;}
function _wrtFocusScan(){const i=typeof document!=='undefined'?document.getElementById('wrt-scan'):null;if(i){try{i.focus();}catch(_){}}}
// The scan box is built ONCE and never rebuilt by a repaint, so a code being typed or scanned is never cut off by something finishing in the background.
// Enter takes the text, empties the box at once and lets the next code be typed while this one is still being looked up or saved.
function _wrtScanBox(){
  const box=_wrtEl('div','wrt-scan');
  const l=_wrtEl('label','wrt-scan-l','Scan the CN on the box, or type the CN or the order number, then press Enter');l.setAttribute('for','wrt-scan');box.appendChild(l);
  const row=_wrtEl('div','wrt-scan-row');
  const i=_wrtEl('input','wrt-scan-in');i.id='wrt-scan';i.setAttribute('type','text');i.setAttribute('autocomplete','off');i.setAttribute('autocapitalize','characters');i.setAttribute('spellcheck','false');
  i.setAttribute('placeholder','Click here, then scan');i.value=_wrt.scanText;
  const go=()=>{const v=i.value;i.value='';_wrt.scanText='';wrtScan(v);_wrtFocusScan();};
  i.addEventListener('input',()=>{_wrt.scanText=i.value;});
  i.addEventListener('keydown',e=>{if(e&&e.key==='Enter'){if(e.preventDefault)e.preventDefault();go();}});
  row.appendChild(i);row.appendChild(_wrtBtn('Find','wrt-btn-primary',go));box.appendChild(row);
  const lab=_wrtEl('label','wrt-auto');const cb=_wrtEl('input');cb.setAttribute('type','checkbox');cb.id='wrt-auto';cb.checked=!!_wrt.auto;
  cb.addEventListener('change',()=>{_wrtSetAuto(cb.checked);_wrtPaintCard();});
  lab.appendChild(cb);lab.appendChild(_wrtEl('span','',' Receive straight away when I scan an ordinary returned parcel (this device)'));box.appendChild(lab);
  return box;
}
function _wrtBanner(kind,big,small){
  const b=_wrtEl('div','wrt-banner wrt-b-'+kind);b.setAttribute('role',kind==='err'||kind==='warn'?'alert':'status');
  b.appendChild(_wrtEl('div','wrt-banner-big',big));if(small)b.appendChild(_wrtEl('div','wrt-banner-small',small));return b;
}
function _wrtKv(label,value){const r=_wrtEl('div','wrt-kv');r.appendChild(_wrtEl('span','wrt-k',label));r.appendChild(_wrtEl('span','wrt-v',value));return r;}
function _wrtReceiptLine(r){return'Received '+_wrtWhen(r.receivedAt)+' by '+(r.receivedByName||r.receivedBy||'?');}
// order number, CN, city, PostEx status of a card (a loading, ready or saved result)
function _wrtKvs(rs){
  const px=rs.px||{};
  const kv=_wrtEl('div','wrt-kvs');
  kv.appendChild(_wrtKv('Order',String(px.orderRefNumber||rs.order||'')||'-'));kv.appendChild(_wrtKv('CN',rs.cn||''));
  const city=String(px.cityName||rs.city||'');if(city)kv.appendChild(_wrtKv('City',city));
  kv.appendChild(_wrtKv('PostEx status',String(px.status||rs.status||'')||'-'));
  return kv;
}
// what was in the parcel: filled in as the order's lines arrive (never blocks the receive)
function _wrtItemsNode(rs){
  const box=_wrtEl('div','wrt-items');
  box.appendChild(_wrtEl('div','wrt-items-h','In the parcel'));
  if(rs.items===undefined){box.appendChild(_wrtEl('div','wrt-note','Reading the items ...'));return box;}
  if(rs.items===null||!rs.items.length){box.appendChild(_wrtEl('div','wrt-note',rs.itemsNote||(rs.items===null?'The items are not available for this parcel.':'No item lines found for this order.')));return box;}
  rs.items.forEach(it=>{
    const row=_wrtEl('div','wrt-item');
    const t=_wrtEl('div','wrt-item-t');t.appendChild(_wrtEl('span','wrt-item-n',it.title));
    t.appendChild(_wrtEl('span','wrt-item-m',[it.variant,it.sku].filter(Boolean).join(' - ')||'no SKU'));row.appendChild(t);
    row.appendChild(_wrtEl('span','wrt-item-q','x '+it.qty));box.appendChild(row);
  });
  if(rs.itemsNote)box.appendChild(_wrtEl('div','wrt-note',rs.itemsNote));
  return box;
}
function _wrtResult(){
  const rs=_wrt.rs;if(!rs)return null;
  const box=_wrtEl('div','wrt-result');box.id='wrt-result';
  if(rs.kind==='loading'){
    box.appendChild(_wrtEl('div','wrt-note',(rs.px?(rs.busy?'Saving ':'Checking '):'Looking up ')+(rs.cn||rs.input)+' ...'));
    if(rs.px){box.appendChild(_wrtKvs(rs));box.appendChild(_wrtItemsNode(rs));}
    return box;
  }
  if(rs.kind==='saved'){
    box.appendChild(_wrtBanner('ok','Received '+rs.cn,(rs.unmatched?'Recorded as unmatched (not on PostEx). ':'')+(rs.denim?(rs.partial?'Project Denim parcel recorded, partly back. ':'Project Denim parcel recorded with its lines. '):'')+(rs.condition==='damaged'?'Marked damaged. ':'')+'Scan the next box.'));
    const info=_wrtEl('div','wrt-doneinfo');info.appendChild(_wrtKvs(rs));info.appendChild(_wrtItemsNode(rs));box.appendChild(info);
    return box;
  }
  if(rs.kind==='error'){box.appendChild(_wrtAlert('Not received',rs.err));return box;}
  if(rs.kind==='invalid'){box.appendChild(_wrtBanner('err','Not a CN or order number',rs.input+' - a CN is letters and digits only, 6 to 40 characters.'));return box;}
  if(rs.kind==='badcn'){box.appendChild(_wrtBanner('err','This CN cannot be recorded here',rs.cn+' is not 6 to 40 letters and digits. Tell an owner.'));return box;}
  if(rs.kind==='already'){
    const r=rs.receipt||{};
    box.appendChild(_wrtBanner('warn','Already received',(rs.src==='denim-page'?'Recorded on the Project Denim page. ':'')+_wrtReceiptLine(r)+'. Nothing was written.'));
    const act=_wrtEl('div','wrt-actions');act.appendChild(_wrtBtn('Scan the next box','',wrtClear));
    if(rs.src==='courier')act.appendChild(_wrtBtn('Void this receipt...','',()=>{wrtAskVoid(rs.cn);_wrt.tab='recv';_wrtPaint();}));
    box.appendChild(act);return box;
  }
  if(rs.kind==='choose'){
    box.appendChild(_wrtBanner('warn','More than one parcel has this order number','Pick the box in your hands (the CN is on the label). Nothing is guessed.'));
    (rs.cands||[]).forEach(c=>{
      const row=_wrtEl('div','wrt-cand');
      const t=_wrtEl('div','wrt-cand-t');t.appendChild(_wrtEl('div','wrt-cn',c.cn));t.appendChild(_wrtEl('div','wrt-sub',[c.order,c.city,c.status].filter(Boolean).join(' - ')));
      t.appendChild(_wrtEl('div','wrt-sub',c.items.length?wrtItemsSummary(c.items):'no item text'));row.appendChild(t);
      row.appendChild(_wrtBtn('This one','wrt-btn-primary',()=>_wrtPick(rs,c.cn)));
      box.appendChild(row);
    });
    const act=_wrtEl('div','wrt-actions');act.appendChild(_wrtBtn('Cancel','',()=>_wrtUnpick(rs)));box.appendChild(act);return box;
  }
  if(rs.kind==='notfound'){
    box.appendChild(_wrtBanner('warn','Not found on PostEx',rs.cn+' is not a PostEx parcel this system knows. If the box is really here, record it (it is flagged "unmatched" and needs a note).'));
    const act=_wrtEl('div','wrt-actions');act.appendChild(_wrtBtn('Record anyway (flagged)','',wrtRecordUnmatched));act.appendChild(_wrtBtn('Cancel','',wrtClear));box.appendChild(act);return box;
  }
  if(rs.kind==='ready')return _wrtReadyCard(rs);
  return null;
}
function _wrtReadyCard(rs){
  const box=_wrtEl('div','wrt-result wrt-ready');box.id='wrt-result';
  const px=rs.px||{};
  box.appendChild(_wrtEl('h3','wrt-h3',rs.unmatched?'Record an unmatched box':(rs.denim?'Return with Project Denim (Babar) units':'Return from the courier')));
  if(rs.unmatched){const kv=_wrtEl('div','wrt-kvs');kv.appendChild(_wrtKv('CN',rs.cn||''));box.appendChild(kv);}
  else{box.appendChild(_wrtKvs(rs));box.appendChild(_wrtItemsNode(rs));}
  if(rs.why&&!rs.denim)box.appendChild(_wrtEl('p','wrt-note','Not treated as Project Denim: '+rs.why+'.'));
  if(rs.mmNeeded&&!rs.unmatched){
    const w=_wrtEl('div','wrt-warn');const wt=_wrtEl('div','wrt-warn-t');wt.appendChild(_wrtEl('strong','','PostEx does not show this parcel as returned. '));
    wt.appendChild(_wrtEl('span','','It says "'+(px.status||'?')+'". Receive it only if the box is really here.'+(rs.mmOk?'':' Press Enter to confirm that it is.')));w.appendChild(wt);
    if(!rs.mmOk)w.appendChild(_wrtBtn('Yes, the box is here (Enter)','',wrtConfirmMismatch));else w.appendChild(_wrtEl('strong','',' Confirmed - press Enter to receive.'));
    box.appendChild(w);
  }
  if(rs.denim&&rs.parcel){
    box.appendChild(_wrtEl('p','wrt-note','Only the Babar lines are counted back. Other items in the same box are not recorded here.'));
    rs.parcel.items.forEach((it,i)=>{
      const l=rs.form.lines[i]||{};
      const row=_wrtEl('div','wrt-rline');
      const t=_wrtEl('div','wrt-rline-t');t.appendChild(_wrtEl('span','wrt-rline-n',it.title+(it.size?' / '+it.size:'')));t.appendChild(_wrtEl('span','wrt-rline-m','Sent '+it.qty+' - '+(it.sku||'no SKU')));row.appendChild(t);
      const q=_wrtEl('input','wrt-in wrt-rline-q');q.id='wrt-q-'+i;q.setAttribute('type','number');q.setAttribute('min','0');q.setAttribute('max',String(it.qty));q.setAttribute('aria-label','Quantity back: '+it.title);q.value=String(l.qtyBack);
      row.appendChild(q);
      const c=_wrtEl('select','wrt-in wrt-rline-c');c.id='wrt-c-'+i;c.setAttribute('aria-label','Condition: '+it.title);
      [['good','Good'],['damaged','Damaged'],['missing','Missing']].forEach(o=>{const op=_wrtEl('option','',o[1]);op.setAttribute('value',o[0]);if(l.condition===o[0])op.setAttribute('selected','');c.appendChild(op);});
      c.value=l.condition||'good';row.appendChild(c);
      // Show the tidied values in the same two controls. Redrawing the card here would replace the Receive button under the finger, and that press would be lost.
      const tidy=(k,v)=>{wrtFormSet(i,k,v);const n=rs.form.lines[i]||{};q.value=String(n.qtyBack);c.value=n.condition||'good';};
      q.addEventListener('change',()=>tidy('qty',q.value));c.addEventListener('change',()=>tidy('lcond',c.value));
      box.appendChild(row);
    });
  }
  const ta=_wrtEl('textarea','wrt-in wrt-note-in');ta.id='wrt-note';ta.setAttribute('placeholder',rs.unmatched?'What is this parcel? (required)':'Note (optional)');ta.setAttribute('maxlength','500');ta.setAttribute('aria-label','Note');ta.value=rs.note||'';
  ta.addEventListener('input',()=>wrtFormSet(0,'note',ta.value));
  if(!rs.denim&&!rs.unmatched){
    const det=_wrtEl('details','wrt-more');det.appendChild(_wrtEl('summary','','Damaged, or a note (optional)'));
    const c=_wrtEl('select','wrt-in');c.id='wrt-cond';c.setAttribute('aria-label','Condition');
    [['ok','Fine'],['damaged','Damaged']].forEach(o=>{const op=_wrtEl('option','',o[1]);op.setAttribute('value',o[0]);if(rs.cond===o[0])op.setAttribute('selected','');c.appendChild(op);});
    c.value=rs.cond||'ok';c.addEventListener('change',()=>wrtFormSet(-1,'cond',c.value));det.appendChild(c);det.appendChild(ta);
    if(rs.cond==='damaged'||rs.note)det.setAttribute('open','');
    box.appendChild(det);
  }else box.appendChild(ta);
  if(rs.msg){const m=_wrtEl('div','wrt-msg err',rs.msg);m.setAttribute('role','alert');box.appendChild(m);}
  if(rs.priorC)box.appendChild(_wrtEl('p','wrt-note','An earlier receipt of this parcel was voided; receiving it again keeps that record.'));
  const act=_wrtEl('div','wrt-actions');
  const fast=!rs.denim&&!rs.unmatched&&(!rs.mmNeeded||rs.mmOk);
  act.appendChild(_wrtBtn(rs.busy?'Saving...':(fast?'Receive (Enter)':'Receive'),'wrt-btn-primary',wrtSave,!!rs.busy));
  act.appendChild(_wrtBtn('Cancel','',wrtClear));box.appendChild(act);
  return box;
}
function _wrtPaintResult(){_wrtPaintCard();_wrtPaintLog();}
// "Just received": what this session has processed, newest first, with the items. Also how many scans are still being checked or wait for a decision.
function _wrtLogNode(){
  const wrap=_wrtEl('div','wrt-logwrap');
  const nIn=Object.keys(_wrt.inflight).length,nWait=_wrt.waiting.length;
  if(nIn||nWait){const q=_wrtEl('div','wrt-queue',(nIn?nIn+' scan'+(nIn===1?'':'s')+' being checked. ':'')+(nWait?nWait+' parcel'+(nWait===1?'':'s')+' waiting for your decision after this one.':''));q.setAttribute('role','status');wrap.appendChild(q);}
  if(!_wrt.log.length)return wrap;
  wrap.appendChild(_wrtEl('h3','wrt-h3','Just received'));
  const list=_wrtEl('div','wrt-log');list.id='wrt-log';
  _wrt.log.forEach(e=>{
    const row=_wrtEl('div','wrt-log-row'+(e.state==='received'?'':' wrt-log-info'));
    row.appendChild(_wrtEl('div','wrt-log-t',_wrtWhen(e.at).slice(11)||''));
    const a=_wrtEl('div','wrt-log-a');a.appendChild(_wrtEl('div','wrt-cn',e.cn));if(e.order)a.appendChild(_wrtEl('div','wrt-sub',e.order+(e.city?' - '+e.city:'')));row.appendChild(a);
    const b=_wrtEl('div','wrt-log-b');b.appendChild(_wrtEl('div','wrt-sub',e.state==='received'?(e.summary||''):(e.text||'')));
    if(e.state==='received'){const c=_wrtEl('div','wrt-c-c');if(e.denim)c.appendChild(_wrtChip('Denim (Babar)','wrt-chip-denim'));if(e.condition==='damaged')c.appendChild(_wrtChip('Damaged','wrt-chip-warn'));if(e.unmatched)c.appendChild(_wrtChip('Not on PostEx','wrt-chip-warn'));if(e.again)c.appendChild(_wrtChip('Received again','wrt-chip'));b.appendChild(c);}
    row.appendChild(b);list.appendChild(row);
  });
  wrap.appendChild(list);return wrap;
}
function _wrtTiles(){
  const t=_wrtEl('div','wrt-tiles');
  const tile=(n,l)=>{const d=_wrtEl('div','wrt-tile');d.appendChild(_wrtEl('div','wrt-tile-n',n));d.appendChild(_wrtEl('div','wrt-tile-l',l));return d;};
  const aw=_wrt.aw.state==='ok'?wrtAwaiting(_wrt.aw.rows,_wrt.cMap,_wrt.dMap):null;
  t.appendChild(tile(aw?String(aw.length)+(_wrt.aw.limited?'+':''):'unavailable','Awaiting'+(aw&&_wrt.aw.limited?' (newest '+WRT_AWAIT_LIMIT+')':'')));
  t.appendChild(tile(aw?String(aw.filter(r=>r.denim).length):'unavailable','Awaiting, with denim'));
  const rl=_wrt.rl.state==='ok'?_wrt.rl.rows.filter(r=>r.status==='received'):null,today=_wrtToday();
  t.appendChild(tile(rl?String(rl.filter(r=>r.receivedDay===today).length):'unavailable','Received today'));
  t.appendChild(tile(rl?String(wrtFilterReceived(rl,{range:'week'},today).length):'unavailable','Received, last 7 days'));
  return t;
}
function _wrtAwaitRow(r,now){
  const row=_wrtEl('div','wrt-row');row.setAttribute('data-cn',r.cn);
  const a=_wrtEl('div','wrt-c wrt-c-a');a.appendChild(_wrtEl('div','wrt-cn',r.cn));a.appendChild(_wrtEl('div','wrt-sub',r.order||'no order ref'));row.appendChild(a);
  const b=_wrtEl('div','wrt-c wrt-c-b');b.appendChild(_wrtEl('div','wrt-sub',[r.city,r.status].filter(Boolean).join(' - ')));
  const days=_wrtDaysBetween(r.booked,now);b.appendChild(_wrtEl('div','wrt-sub',r.booked?('Booked '+r.booked+(days!=null?' ('+days+' d ago)':'')):'booking date unknown'));row.appendChild(b);
  const c=_wrtEl('div','wrt-c wrt-c-c');if(r.denim)c.appendChild(_wrtChip('Denim (Babar)','wrt-chip-denim'));row.appendChild(c);
  const d=_wrtEl('div','wrt-c wrt-c-d');d.appendChild(_wrtBtn('Receive','',()=>wrtScan(r.cn)));row.appendChild(d);
  return row;
}
function _wrtRecvRow(r){
  const cn=wrtCnNorm(r.trackingNumber),voided=r.status==='void';
  const row=_wrtEl('div','wrt-row'+(voided?' wrt-row-void':''));
  const a=_wrtEl('div','wrt-c wrt-c-a');a.appendChild(_wrtEl('div','wrt-cn',cn));a.appendChild(_wrtEl('div','wrt-sub',[r.orderRef,r.city].filter(Boolean).join(' - ')||'no order ref'));row.appendChild(a);
  const b=_wrtEl('div','wrt-c wrt-c-b');
  b.appendChild(_wrtEl('div','wrt-sub',voided?('Voided '+_wrtWhen(r.voidedAt)+' by '+(r.voidedByName||r.voidedBy||'?')+': '+(r.voidReason||'')):_wrtReceiptLine(r)));
  if(r.note)b.appendChild(_wrtEl('div','wrt-sub','Note: '+r.note));row.appendChild(b);
  const c=_wrtEl('div','wrt-c wrt-c-c');
  if(voided)c.appendChild(_wrtChip('Voided','wrt-chip-void'));
  if(r.denim)c.appendChild(_wrtChip('Denim (Babar)','wrt-chip-denim'));
  if(r.condition==='damaged')c.appendChild(_wrtChip('Damaged','wrt-chip-warn'));
  if(r.unmatched)c.appendChild(_wrtChip('Not on PostEx','wrt-chip-warn'));
  if(r.statusMismatch)c.appendChild(_wrtChip('PostEx not returned','wrt-chip-warn'));
  if(r.denim&&!voided&&_wrt.dMap[cn]&&_wrt.dMap[cn].status!=='received')c.appendChild(_wrtChip('Denim receipt voided','wrt-chip-warn'));
  row.appendChild(c);
  const d=_wrtEl('div','wrt-c wrt-c-d');
  if(!voided)d.appendChild(_wrtBtn('Void...','',()=>wrtAskVoid(cn)));
  else d.appendChild(_wrtBtn('Receive again','',()=>wrtScan(cn)));
  row.appendChild(d);
  if(_wrt.voidFor===cn&&!voided){
    const vb=_wrtEl('div','wrt-voidbox');
    const i=_wrtEl('input','wrt-in');i.id='wrt-void-reason';i.setAttribute('type','text');i.setAttribute('maxlength','500');i.setAttribute('placeholder','Why is it being voided? (required)');i.setAttribute('aria-label','Void reason');i.value=_wrt.voidReason;
    i.addEventListener('input',()=>{_wrt.voidReason=i.value;});
    i.addEventListener('keydown',e=>{if(e&&e.key==='Enter'){if(e.preventDefault)e.preventDefault();wrtVoid(cn,i.value);}});
    vb.appendChild(i);vb.appendChild(_wrtBtn('Void receipt','wrt-btn-danger',()=>wrtVoid(cn,i.value),!!_wrt.busy[cn]));vb.appendChild(_wrtBtn('Keep it','',()=>wrtAskVoid(cn)));
    row.appendChild(vb);
  }
  return row;
}
function _wrtAwaitPane(){
  const pane=_wrtEl('div','wrt-pane');
  const a=_wrt.aw;
  if(a.state==='loading'||a.state==='idle'){pane.appendChild(_wrtEl('div','wrt-note','Reading the returned parcels from PostEx ...'));return pane;}
  if(a.state==='noindex'){
    pane.appendChild(_wrtAlert('The newest-first list needs an index that is not published yet','Scanning still works for any CN. To see the list, ask an owner to publish the index (firebase deploy --only firestore:indexes), or load every returned parcel once (about 2,800 documents of reads).',()=>wrtLoadAwaiting(true),'Load all returned parcels (one big read)'));
    return pane;
  }
  if(a.state==='error'){pane.appendChild(_wrtAlert('The returned parcels could not be listed',a.err,()=>wrtLoadAwaiting(a.all)));return pane;}
  const all=wrtAwaiting(a.rows,_wrt.cMap,_wrt.dMap);
  const tools=_wrtEl('div','wrt-tools');
  const q=_wrtEl('input','wrt-in wrt-q');q.id='wrt-aq';q.setAttribute('type','search');q.setAttribute('placeholder','Search CN, order, city');q.setAttribute('aria-label','Search the awaiting list');q.value=_wrt.aq;
  q.addEventListener('input',()=>{_wrt.aq=q.value;_wrtPaintList('wrt-aq');});tools.appendChild(q);
  const dn=_wrtBtn('Denim only','wrt-tog'+(_wrt.denimOnly?' on':''),()=>{_wrt.denimOnly=!_wrt.denimOnly;_wrtPaint();});dn.setAttribute('aria-pressed',_wrt.denimOnly?'true':'false');tools.appendChild(dn);
  tools.appendChild(_wrtBtn('Refresh','',()=>wrtReload()));pane.appendChild(tools);
  if(a.limited)pane.appendChild(_wrtEl('p','wrt-note','Showing the newest '+WRT_AWAIT_LIMIT+' returned parcels PostEx lists. Older ones can still be received: scan the CN.'));
  if(a.all)pane.appendChild(_wrtEl('p','wrt-note','Loaded without the index: every returned parcel PostEx lists, newest booked first.'));
  pane.appendChild(_wrtEl('p','wrt-note','PostEx gives no return date: "booked" is when the order was booked with the courier.'));
  const list=_wrtEl('div','wrt-list');list.id='wrt-list';
  const rows=wrtFilterAwaiting(all,{q:_wrt.aq,denimOnly:_wrt.denimOnly}),now=Date.now();
  if(!rows.length)list.appendChild(_wrtEl('div','wrt-empty',all.length?'No parcel matches.':'Every returned parcel in this list has been received.'));
  rows.slice(0,150).forEach(r=>list.appendChild(_wrtAwaitRow(r,now)));
  if(rows.length>150)list.appendChild(_wrtEl('div','wrt-note','Showing 150 of '+rows.length+'. Search to narrow it.'));
  pane.appendChild(list);return pane;
}
function _wrtRecvPane(){
  const pane=_wrtEl('div','wrt-pane');const l=_wrt.rl;
  if(l.state==='loading'||l.state==='idle'){pane.appendChild(_wrtEl('div','wrt-note','Reading the receipts ...'));return pane;}
  if(l.state==='error'){pane.appendChild(_wrtAlert('The receipts could not be read',l.err,()=>wrtLoadReceived()));return pane;}
  const tools=_wrtEl('div','wrt-tools');
  [['today','Today'],['week','Last 7 days'],['all','Newest '+WRT_RECV_LIMIT]].forEach(t=>{const b=_wrtBtn(t[1],'wrt-tog'+(_wrt.rf===t[0]?' on':''),()=>{_wrt.rf=t[0];_wrtPaint();});b.setAttribute('aria-pressed',_wrt.rf===t[0]?'true':'false');tools.appendChild(b);});
  const q=_wrtEl('input','wrt-in wrt-q');q.id='wrt-rq';q.setAttribute('type','search');q.setAttribute('placeholder','Search CN, order, city, person');q.setAttribute('aria-label','Search the received list');q.value=_wrt.rq;
  q.addEventListener('input',()=>{_wrt.rq=q.value;_wrtPaintList('wrt-rq');});tools.appendChild(q);pane.appendChild(tools);
  const list=_wrtEl('div','wrt-list');list.id='wrt-list';
  const rows=wrtFilterReceived(l.rows,{range:_wrt.rf,q:_wrt.rq},_wrtToday());
  if(!rows.length)list.appendChild(_wrtEl('div','wrt-empty','Nothing received in this range yet.'));
  rows.slice(0,150).forEach(r=>list.appendChild(_wrtRecvRow(r)));
  if(rows.length>150)list.appendChild(_wrtEl('div','wrt-note','Showing 150 of '+rows.length+'. Search to narrow it.'));
  pane.appendChild(list);return pane;
}
function _wrtPaintList(which){_wrt.keepFocus=which||(_wrt.tab==='recv'?'wrt-rq':'wrt-aq');_wrtPaintPane();_wrtAfterPaint();}
// The page is a set of zones. The scan zone is built once and never touched again; every other zone is repainted on its own, so a receive patches the card, the
// tiles, the tab count and ONE row of the list instead of rebuilding the page and the awaiting list.
function _wrtZones(){
  if(_wrtKitOn()){_wrtKitLater();return null;}
  const host=_wrtRoot();if(!host)return null;
  const z=_wrt.zones;
  if(z&&z.host===host&&z.scan.parentNode===host)return z;
  while(host.firstChild)host.removeChild(host.firstChild);
  const mk=n=>{const d=_wrtEl('div','wrt-zone');host.appendChild(d);return d;};
  const z2={host,top:mk('top'),scan:mk('scan'),card:mk('card'),log:mk('log'),tiles:mk('tiles'),alert:mk('alert'),tabs:mk('tabs'),pane:mk('pane')};
  z2.scan.appendChild(_wrtScanBox());
  _wrt.zones=z2;return z2;
}
function _wrtClearZone(d){while(d.firstChild)d.removeChild(d.firstChild);}
function _wrtAfterPaint(){
  if(_wrt.keepFocus){const k=typeof document!=='undefined'?document.getElementById(_wrt.keepFocus):null;_wrt.keepFocus='';if(k){try{k.focus();if(k.setSelectionRange&&k.value)k.setSelectionRange(k.value.length,k.value.length);}catch(_){}}return;}
  if(_wrt.focus){_wrt.focus=false;_wrtFocusScan();}
}
function _wrtPaintTop(){
  const z=_wrtZones();if(!z)return;_wrtClearZone(z.top);
  const head=_wrtEl('div','wrt-head');head.appendChild(_wrtEl('h2','wrt-h2','Returns from the courier'));
  head.appendChild(_wrtEl('div','wrt-sub','Boxes PostEx sent back. Scan each one to record that it reached the warehouse. Project Denim (Babar) boxes are counted per line; every other box is just received.'));
  z.top.appendChild(head);
  if(_wrt.msg){const m=_wrtEl('div','wrt-msg '+_wrt.msg.kind,_wrt.msg.text);m.setAttribute('role',_wrt.msg.kind==='err'?'alert':'status');z.top.appendChild(m);_wrt.msg=null;}
}
function _wrtPaintCard(){
  const z=_wrtZones();if(!z)return;
  // never rebuild the card under a hand that is typing in it (a note, a quantity): a background result must not wipe what is being entered
  const ae=typeof document!=='undefined'?document.__active||document.activeElement:null;
  if(ae&&ae.closest&&ae.closest('#wrt-result')&&/^(TEXTAREA|INPUT|SELECT)$/.test(ae.tagName||'')&&_wrt.rs&&_wrt.rs.kind==='ready'&&z.card.__rs===_wrt.rs&&!_wrt.focus){return;}
  _wrtClearZone(z.card);z.card.__rs=_wrt.rs;
  const r=_wrtResult();if(r)z.card.appendChild(r);
  _wrtAfterPaint();
}
function _wrtPaintLog(){const z=_wrtZones();if(!z)return;_wrtClearZone(z.log);z.log.appendChild(_wrtLogNode());}
function _wrtPaintTiles(){const z=_wrtZones();if(!z)return;_wrtClearZone(z.tiles);z.tiles.appendChild(_wrtTiles());}
function _wrtPaintAlert(){const z=_wrtZones();if(!z)return;_wrtClearZone(z.alert);if(_wrt.den.state==='error')z.alert.appendChild(_wrtAlert('Project Denim could not be checked',_wrt.den.err,()=>wrtLoadDenim()));}
function _wrtPaintTabs(){
  const z=_wrtZones();if(!z)return;_wrtClearZone(z.tabs);
  const tabs=_wrtEl('div','wrt-tabs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Returned parcels');
  const aw=_wrt.aw.state==='ok'?wrtAwaiting(_wrt.aw.rows,_wrt.cMap,_wrt.dMap).length:null;
  [['await','Awaiting'+(aw==null?'':' ('+aw+')')],['recv','Received']].forEach(t=>{const b=_wrtEl('button','wrt-tab'+(_wrt.tab===t[0]?' on':''),t[1]);b.setAttribute('type','button');b.setAttribute('aria-pressed',_wrt.tab===t[0]?'true':'false');b.addEventListener('click',()=>{_wrt.tab=t[0];_wrt.voidFor='';_wrtPaint();});tabs.appendChild(b);});
  z.tabs.appendChild(tabs);
}
function _wrtPaintPane(){const z=_wrtZones();if(!z)return;_wrtClearZone(z.pane);z.pane.appendChild(_wrt.tab==='recv'?_wrtRecvPane():_wrtAwaitPane());}
// After a receive: the received parcel leaves the awaiting rows in memory (cMap) and on screen by removing ITS row only; nothing is re-read.
function _wrtAfterReceive(cn){
  _wrtPaintCard();_wrtPaintLog();_wrtPaintTiles();_wrtPaintTabs();
  if(_wrt.tab==='recv'){_wrtPaintPane();return;}
  const list=typeof document!=='undefined'?document.getElementById('wrt-list'):null;
  if(!list){_wrtPaintPane();return;}
  const gone=Array.from(list.children).filter(c=>c.getAttribute&&c.getAttribute('data-cn')===cn);
  gone.forEach(c=>list.removeChild(c));
  if(!list.children.length)_wrtPaintPane();
}
function _wrtPaint(){
  const z=_wrtZones();if(!z)return;
  _wrtPaintTop();_wrtPaintCard();_wrtPaintLog();_wrtPaintTiles();_wrtPaintAlert();_wrtPaintTabs();_wrtPaintPane();
  _wrtAfterPaint();
}

/* ── the new look (kit screen 'ReturnsScan', off for everyone) ───────────────────────────────────────────────
   A VIEW of _wrt: every button runs the function today's button runs, and every write is still wrtSave() / wrtVoid() above. While it is on screen the paint functions
   above draw nothing and tell the kit instead. If the kit cannot load, throws or is switched off, today's screen is drawn in the same place.
   A scanner that types while another box or a button has the focus is taken out of it again and goes to the scan (scbCatch, js/scan-box.js). */
const WRT_CUE_KEY='groovy-wrt-cue',WRT_PAGE=10,WRT_SESSION_MAX=2000;
const WRT_RESTOCK={stock:'Restock: put back in stock',no:'Restock: do not restock'};   // recorded in the note only: nothing here touches stock
let _wrtK=null;   // the kit's own state: {subs,snap,log,ids,tab,shown,said,cue,...}; null until the new look is opened once
let _wrtBox=null;
function _wrtNoteOf(rs){const t=WRT_RESTOCK[rs.restock];return t?[String(rs.note==null?'':rs.note).trim(),'['+t+']'].filter(Boolean).join(' '):rs.note;}
function _wrtKitWanted(){return typeof kitEnabled==='function'&&typeof kitMount==='function'&&kitEnabled('ReturnsScan');}
function _wrtKitEl(){return typeof document!=='undefined'?document.getElementById('wrt-kit'):null;}
function _wrtKitOn(){return!!_wrtK&&!!_wrtKitEl();}
function _wrtCueOn(){try{return localStorage.getItem(WRT_CUE_KEY)!=='0';}catch(_){return true;}}
// ok = one high tone, check = two, problem = one long low one. Never the only signal: the status line says the same in words.
function _wrtCue(kind){
  if(!_wrtCueOn())return;
  try{if(navigator.vibrate)navigator.vibrate(kind==='ok'?60:kind==='check'?[60,60,60]:350);}catch(_){}
  try{
    const C=window.AudioContext||window.webkitAudioContext;if(!C)return;
    const c=_wrtK.audio||(_wrtK.audio=new C());if(c.state==='suspended')c.resume();
    (kind==='ok'?[[880,0,.12]]:kind==='check'?[[560,0,.12],[560,.2,.12]]:[[200,0,.45]]).forEach(t=>{
      const o=c.createOscillator(),g=c.createGain(),at=c.currentTime+t[1];o.frequency.value=t[0];g.gain.setValueAtTime(.18,at);g.gain.exponentialRampToValueAtTime(.001,at+t[2]);
      o.connect(g);g.connect(c.destination);o.start(at);o.stop(at+t[2]);
    });
  }catch(_){}
}
// Every result of a scan, for the session list (today's "Just received" keeps ten).
function _wrtKitLog(e){
  if(!_wrtK)return;
  _wrtK.log.unshift(Object.assign({id:++_wrtK.n},e));if(_wrtK.log.length>WRT_SESSION_MAX)_wrtK.log.length=WRT_SESSION_MAX;
  _wrtCue(e.state==='received'?'ok':e.state==='already'?'check':'problem');
}
// A result on screen, said once.
function _wrtKitTell(rs){
  if(!_wrtK||rs.kind==='loading')return;
  if(rs.kind==='ready'&&rs.msg){_wrtK.told.add(rs);_wrtCue('problem');return;}
  if(_wrtK.told.has(rs))return;
  if(rs.kind==='already'||rs.kind==='invalid'||rs.kind==='badcn'){
    _wrtK.told.add(rs);const r=rs.receipt||{},was=_wrtK.log.find(e=>e.state==='received'&&e.cn===rs.cn&&e.at===r.receivedAt);
    if(was)rs.twice=_wrtWhen(was.at).slice(11);
    _wrtKitLog({state:rs.kind,cn:rs.cn||rs.input||'',order:String((rs.px&&rs.px.orderRefNumber)||r.orderRef||''),city:String((rs.px&&rs.px.cityName)||r.city||''),at:Date.now(),text:rs.kind==='already'?'Already received':'Not a valid CN'});
  }else{_wrtK.told.add(rs);_wrtCue(rs.kind==='error'?'problem':'check');}
  if(rs.kind==='notfound'||rs.kind==='invalid')_wrtKitOther(rs);
}
// Not a PostEx parcel: does another courier have it? Bridge parcels are known by their tracking number, any other courier only by the order number (Shopify). A look only.
async function _wrtKitOther(rs){
  let c='',order='';
  try{
    if(rs.kind==='notfound'){
      const s=await _wrtRace(getDocs(query(collection(db,'bridge_parcels'),where('trackingNumber','==',rs.cn),limit(1))),WRT_READ_MS);
      s.forEach(d=>{c='Bridge';order=String((d.data()||{}).orderNumber||d.id||'');});
    }
    if(!c&&wrtOrderRefs(rs.input)&&typeof olkCourierOf==='function'){
      const o=await wrtOrderLines({orderRefNumber:'#'+String(rs.input).replace('#','')});
      const f=o.ok&&o.order&&Array.isArray(o.order.data.fulfillments)?o.order.data.fulfillments.filter(x=>String(x.status||'').toLowerCase()!=='cancelled').map(olkCourierOf).find(x=>x&&!/post\s*-?\s*ex/i.test(x)):'';
      if(f){c=f;order=o.order.data.order_number;}
    }
  }catch(_){}   // it could not be read: "not found" stays, which is what today's screen says
  if(!c)return;
  rs.other={courier:String(c).slice(0,40),order:order?'#'+String(order).replace('#','').slice(0,20):''};
  if(_wrt.rs===rs){_wrtCue('problem');_wrtKitLater();}
}
function _wrtKitCard(rs){
  if(!rs)return null;
  if(!_wrtK.ids.has(rs))_wrtK.ids.set(rs,++_wrtK.n);
  const px=rs.px||{},r=rs.receipt||{},form=rs.form||{lines:[]};
  return{id:_wrtK.ids.get(rs),kind:rs.kind,cn:rs.cn||'',input:rs.input||'',order:String(px.orderRefNumber||rs.order||r.orderRef||''),city:String(px.cityName||rs.city||r.city||''),status:String(px.status||rs.status||''),
    known:!!rs.px,items:rs.items===undefined?null:rs.items||[],reading:rs.items===undefined&&!rs.unmatched,itemsNote:rs.itemsNote||'',busy:!!rs.busy,msg:rs.msg||'',retry:!!rs.retry&&!!rs.msg,why:rs.denim?'':rs.why||'',
    denim:!!rs.denim,unmatched:!!rs.unmatched,ask:!!rs.mmNeeded&&!rs.unmatched,asked:!!rs.mmOk,again:!!(rs.priorC||rs.again),partial:!!rs.partial,condition:rs.condition||'',cond:rs.cond||'ok',note:rs.note||'',restock:rs.restock||'',
    lines:rs.denim&&rs.parcel?rs.parcel.items.map((it,i)=>{const l=form.lines[i]||{};return{title:it.title+(it.size?' / '+it.size:''),sku:it.sku||'',sent:it.qty,back:String(l.qtyBack==null?'':l.qtyBack),condition:l.condition||'good'};}):[],
    cands:(rs.cands||[]).map(c=>({cn:c.cn,sub:[c.order,c.city,c.status].filter(Boolean).join(', '),items:c.items.length?wrtItemsSummary(c.items):'no item text'})),
    receipt:rs.kind==='already'?(rs.src==='denim-page'?'Recorded on the Project Denim page. ':'')+_wrtReceiptLine(r)+'.':'',canVoid:rs.kind==='already'&&rs.src==='courier',twice:rs.twice||'',err:rs.err||'',other:rs.other||null};
}
function _wrtKitSessionRow(e){
  const d=_wrt.cMap[e.cn],void_=e.state==='received'&&!(d&&d.status==='received'&&d.receivedAt===e.at);
  return{id:e.id,time:_wrtWhen(e.at).slice(11),when:_wrtWhen(e.at),cn:e.cn,order:e.order||'',city:e.city||'',what:e.state==='received'?(e.items?wrtItemsSummary(e.items):e.summary||''):'',
    state:void_?'voided':e.state,denim:!!e.denim,damaged:e.condition==='damaged',unmatched:!!e.unmatched,again:!!e.again};
}
function _wrtKitSnap(){
  const K=_wrtK,look=!wrtCanSee(),now=Date.now(),today=_wrtToday();
  const aw=_wrt.aw.state==='ok'?wrtAwaiting(_wrt.aw.rows,_wrt.cMap,_wrt.dMap):null,awF=aw?wrtFilterAwaiting(aw,{q:_wrt.aq,denimOnly:_wrt.denimOnly}):[];
  const rl=_wrt.rl.state==='ok'?_wrt.rl.rows:null,rec=rl?rl.filter(r=>r.status==='received'):null,rlF=rl?wrtFilterReceived(rl,{range:_wrt.rf,q:_wrt.rq},today):[];
  return{
    denied:!wrtCanLook(),look,offline:_wrtOffline(),auto:_wrtAuto(),cue:_wrtCueOn(),said:K.said,card:_wrtKitCard(_wrt.rs),checking:Object.keys(_wrt.inflight).length,waiting:_wrt.waiting.length,denimErr:_wrt.den.state==='error'?_wrt.den.err:'',
    tiles:{await:aw?aw.length+(_wrt.aw.limited?'+':''):'',limited:_wrt.aw.limited?WRT_AWAIT_LIMIT:0,denim:aw?String(aw.filter(r=>r.denim).length):'',today:rec?String(rec.filter(r=>r.receivedDay===today).length):'',week:rec?String(wrtFilterReceived(rec,{range:'week'},today).length):'',
      awaitBusy:/idle|loading/.test(_wrt.aw.state),recvBusy:/idle|loading/.test(_wrt.rl.state)},
    tab:K.tab,
    session:{total:K.log.length,rows:K.log.slice(0,K.shown.session).map(_wrtKitSessionRow)},
    await:{state:_wrt.aw.state,err:_wrt.aw.err||'',all:!!_wrt.aw.all,limited:!!_wrt.aw.limited,limit:WRT_AWAIT_LIMIT,count:aw?aw.length:0,total:awF.length,q:_wrt.aq,denimOnly:!!_wrt.denimOnly,
      rows:awF.slice(0,K.shown.await).map(r=>({cn:r.cn,order:r.order,city:r.city,status:r.status,booked:r.booked,days:_wrtDaysBetween(r.booked,now),denim:!!r.denim}))},
    recv:{state:_wrt.rl.state,err:_wrt.rl.err||'',limit:WRT_RECV_LIMIT,range:_wrt.rf,q:_wrt.rq,total:rlF.length,rows:rlF.slice(0,K.shown.recv).map(r=>{
      const cn=wrtCnNorm(r.trackingNumber),voided=r.status==='void';
      return{cn,order:r.orderRef||'',city:r.city||'',voided,line:voided?'Voided '+_wrtWhen(r.voidedAt)+' by '+(r.voidedByName||r.voidedBy||'?')+': '+(r.voidReason||''):_wrtReceiptLine(r),note:r.note||'',denim:!!r.denim,damaged:r.condition==='damaged',
        unmatched:!!r.unmatched,mismatch:!!r.statusMismatch,denimVoided:!!(r.denim&&!voided&&_wrt.dMap[cn]&&_wrt.dMap[cn].status!=='received')};})}
  };
}
function _wrtKitSync(){
  if(!_wrtK)return;_wrtK.queued=false;if(!_wrtKitOn())return;
  if(_wrt.msg){if(_wrt.msg.kind==='err')_wrtCue('problem');_wrtK.said={kind:_wrt.msg.kind,text:_wrt.msg.text};_wrt.msg=null;}
  _wrtK.snap=_wrtKitSnap();_wrtK.subs.forEach(f=>f());
  if(_wrt.focus){_wrt.focus=false;_wrtKitFocus();}
}
function _wrtKitLater(){if(_wrtK&&!_wrtK.queued){_wrtK.queued=true;Promise.resolve().then(_wrtKitSync);}}
function _wrtKitFocus(){if(!document.querySelector('.grvy-kit :is([data-slot=sheet-content],[data-slot=alert-dialog-content])')){const i=document.getElementById('wrt-scan');if(i)i.focus({preventScroll:true});}}
const _wrtKitActs={
  scanBox(inp){   // the scan box, wired once: the same handling as the roll box and the PO box (js/scan-box.js)
    let at=0;
    _wrtBox=scbBox({id:'wrt-scan',get:()=>inp.value,set:()=>{},on:()=>wrtCanSee(),go:()=>{
      const v=scbNormalise(inp.value);inp.value='';
      if(!v&&Date.now()-at<400)return;   // the Enter of a scanner whose code was taken already must not receive the parcel
      at=v?Date.now():0;_wrtKitActs.scan(v);
    }});
    inp.oninput=()=>_wrtBox.input(inp);inp.onkeydown=ev=>_wrtBox.key(ev,inp);inp.onblur=()=>_wrtBox.cancel();
    if(!matchMedia('(pointer:coarse)').matches)inp.focus({preventScroll:true});
  },
  find(){const i=document.getElementById('wrt-scan'),v=scbNormalise(i.value);i.value='';_wrtBox.reset();_wrtKitActs.scan(v);_wrtKitFocus();},
  scan:v=>{_wrtK.said=null;const p=wrtScan(v);_wrtKitLater();return p;},
  auto:v=>{_wrtSetAuto(v);_wrtKitLater();},
  cue:v=>{try{localStorage.setItem(WRT_CUE_KEY,v?'1':'0');}catch(_){}_wrtKitLater();if(v)_wrtCue('ok');},
  form:(i,k,v)=>{wrtFormSet(i,k,v);_wrtKitLater();},
  restock:v=>{if(_wrt.rs&&_wrt.rs.kind==='ready'){_wrt.rs.restock=WRT_RESTOCK[v]?v:'';_wrtKitLater();}},
  confirm:()=>wrtConfirmMismatch(),record:()=>wrtRecordUnmatched(),save:()=>wrtSave(),clear:()=>wrtClear(),
  pick:cn=>_wrtPick(_wrt.rs,cn),unpick:()=>_wrtUnpick(_wrt.rs),
  void:(cn,reason)=>{_wrtK.said=null;return wrtVoid(cn,reason);},
  set:(k,v)=>{if(k==='tab')_wrtK.tab=v;else if(k==='aq'||k==='rq'||k==='rf'||k==='denimOnly'){_wrt[k]=v;_wrtK.shown[k==='aq'||k==='denimOnly'?'await':'recv']=WRT_PAGE;}_wrtKitLater();},
  more:k=>{_wrtK.shown[k]+=WRT_PAGE;_wrtKitLater();},
  allSession:()=>_wrtK.log.map(_wrtKitSessionRow),
  refresh:()=>wrtReload(),loadAwaiting:all=>wrtLoadAwaiting(all),loadReceived:()=>wrtLoadReceived(),loadDenim:()=>wrtLoadDenim(),
  focus:()=>_wrtKitFocus()
};
function _wrtKitMount(){
  const host=_wrtKitEl();if(!host)return;
  if(!_wrtK){
    _wrtK={subs:new Set(),snap:null,log:[],told:new WeakSet(),ids:new WeakMap(),n:0,tab:'session',shown:{session:WRT_PAGE,await:WRT_PAGE,recv:WRT_PAGE},said:null,queued:false};
    window.addEventListener('online',_wrtKitLater);window.addEventListener('offline',_wrtKitLater);
    if(typeof scbCatch==='function')scbCatch({takes:(code,el)=>_wrtKitOn()&&wrtCanSee()&&el.id!=='wrt-scan',go:code=>_wrtKitActs.scan(code)});
  }
  _wrtK.snap=_wrtKitSnap();
  const store={get:()=>_wrtK.snap,subscribe:f=>{_wrtK.subs.add(f);return()=>_wrtK.subs.delete(f);}};
  kitMount(host,'ReturnsScan',{store,actions:_wrtKitActs},()=>{
    if(host.isConnected===false)return;
    host.id='wrt-root';host.className='wrt';wrtMount();   // today's screen, in the same place, with whatever was on it
  },'ReturnsScan');
  if(wrtCanLook())wrtEnsure(false);
}
