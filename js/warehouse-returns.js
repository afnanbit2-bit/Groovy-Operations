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
function wrtCanSee(u){return _WRT_USERS.indexOf(u===undefined?_wrtU():(typeof u==='string'?u:''))>-1;}
function _wrtHavePd(){return typeof pdReceiptBuild==='function'&&typeof pdMatchCtx==='function'&&typeof pdBuildParcels==='function'&&typeof pdGroupCatalog==='function';}

/* ── pure helpers ─────────────────────────────────────────────────────── */
function wrtCnNorm(s){return String(s==null?'':s).trim().toUpperCase().replace(/\s+/g,'');}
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
    booked:_wrtDayStr(x.transactionDate),denim:false};
  if(ctx&&x.orderDetail){const re=/\(([A-Za-z0-9-]{3,40})\)/g;let m;while((m=re.exec(String(x.orderDetail)))){if(_wrtSkuIsDenim(m[1],ctx)){row.denim=true;break;}}}
  return row;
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
  cMap:{},dMap:{},rcState:'idle',rcErr:'',tab:'await',aq:'',denimOnly:false,rf:'today',rq:'',scanText:'',rs:null,voidFor:'',voidReason:'',msg:null,focus:false,busy:{},session:0};
function _wrtAuto(){try{return typeof localStorage!=='undefined'&&localStorage.getItem(WRT_AUTO_KEY)==='1';}catch(_){return false;}}
function _wrtSetAuto(v){try{if(typeof localStorage!=='undefined')localStorage.setItem(WRT_AUTO_KEY,v?'1':'0');}catch(_){}_wrt.auto=!!v;}
function _wrtRace(p,ms){let t;return Promise.race([p,new Promise((_,rj)=>{t=setTimeout(()=>rj({code:'timeout',message:'timeout'}),ms);})]).then(v=>{clearTimeout(t);return v;},e=>{clearTimeout(t);throw e;});}
async function _wrtRetry(fn){try{return await fn();}catch(e){if(e&&(e.code==='permission-denied'||_wrtIsIndexErr(e)))throw e;return await fn();}}
function _wrtOffline(){return typeof navigator!=='undefined'&&navigator.onLine===false;}
function _wrtChunk(a,n){const o=[];for(let i=0;i<a.length;i+=n)o.push(a.slice(i,i+n));return o;}

/* ── loaders (none can reject) ────────────────────────────────────────── */
// The Project Denim matcher context: the registry (17 small documents) + the variants of those products (one `in` query, product_id is a number).
async function wrtLoadDenim(){
  if(!wrtCanSee()||!_wrtHavePd())return;
  _wrt.den={state:'loading',ctx:null,err:''};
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
  }catch(e){_wrt.den={state:'error',ctx:null,err:_wrtErrText('project_denim_products / shopify_products',e)};}
  _wrtPaint();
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
  if(!wrtCanSee())return;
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
  if(!wrtCanSee())return;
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
  if(!wrtCanSee())return;
  try{
    if(_wrtHavePd()&&(force||_wrt.den.state==='idle'))await wrtLoadDenim();
    const stale=_wrt.aw.state==='ok'&&Date.now()-(_wrt.aw.at||0)>WRT_STALE_MS;
    if(force||_wrt.rl.state==='idle'||stale)wrtLoadReceived();
    if(force||_wrt.aw.state==='idle'||stale)await wrtLoadAwaiting(_wrt.aw.all);
  }catch(_){}
}

/* ── scan and prepare (never write) ───────────────────────────────────── */
function _wrtSay(rs){_wrt.rs=rs;_wrt.focus=true;_wrtPaint();return rs;}
// A scan (keyboard-wedge scanner: the text then Enter) or a typed CN / order number. An empty Enter does nothing, except that it confirms a ready
// ordinary parcel that is on screen (the card says so). Never writes unless that confirm / auto-receive happens.
async function wrtScan(raw){
  if(!wrtCanSee())return{ok:false,code:'forbidden'};
  const input=String(raw==null?'':raw).trim();
  if(!input){
    const rs=_wrt.rs;
    if(rs&&rs.kind==='ready'&&!rs.denim&&!rs.mmNeeded&&!rs.unmatched)return wrtSave();
    return{ok:false,code:'empty'};
  }
  _wrt.scanText='';
  if(_wrtOffline())return _wrtSay({kind:'error',input,err:'No connection. Receiving a returned parcel needs one - nothing was saved.'})&&{ok:false,code:'offline'};
  if(!_wrtHavePd())return _wrtSay({kind:'error',input,err:'The Project Denim code is not loaded, so denim parcels cannot be told apart - reload the page.'})&&{ok:false,code:'nopd'};
  const cn=wrtCnNorm(input);
  const rs={kind:'loading',input};_wrt.rs=rs;_wrt.focus=false;_wrtPaint();
  const done=(x,code)=>{if(_wrt.rs!==rs)return{ok:false,code:'stale'};_wrt.rs=Object.assign(rs,x);_wrt.focus=true;_wrtPaint();return{ok:false,code};};
  try{
    let px=null,pid='';
    if(wrtCnValid(cn)){const s=await _wrtRace(getDoc(doc(db,'postex_orders',cn)),WRT_READ_MS);if(s.exists()){px=s.data()||{};pid=cn;}}
    if(!px){
      const refs=wrtOrderRefs(input);
      if(refs){
        const s=await _wrtRace(getDocs(query(collection(db,'postex_orders'),where('orderRefNumber','in',refs))),WRT_READ_MS);
        const hit=[];s.forEach(d=>{const x=d.data();if(x)hit.push({id:d.id,x});});
        const live=hit.filter(h=>String(h.x.statusCategory||'')!=='cancelled');
        const ret=live.filter(h=>pdPxBucket(h.x.status)==='returned');
        const pick=ret.length?ret:live;
        if(pick.length>1&&new Set(pick.map(h=>wrtCnNorm(h.x.trackingNumber||h.id))).size>1)return done({kind:'error',err:'More than one parcel has that order number. Scan the CN on the box instead.'},'ambiguous');
        if(pick.length){px=pick[0].x;pid=pick[0].id;}
      }
    }
    if(px){
      const useCn=wrtCnNorm(px.trackingNumber||pid);
      if(!wrtCnValid(useCn))return done({kind:'badcn',cn:useCn},'badcn');
      return await _wrtPrepare(rs,px,useCn,'scan');
    }
    if(!wrtCnValid(cn))return done({kind:'invalid'},'invalid');
    // not on PostEx at all: it may still have been received before (an unmatched record)
    const have=await _wrtReceiptsNow(cn);
    const k=wrtReceivedKind(cn,have.c?{[cn]:have.c}:{},have.d?{[cn]:have.d}:{});
    if(k)return done({kind:'already',cn,receipt:k.doc,src:k.kind},'already');
    return done({kind:'notfound',cn,priorC:have.c&&have.c.status==='void'?have.c:null},'notfound');
  }catch(e){return done({kind:'error',err:_wrtErrText('postex_orders',e)},'error');}
}
async function _wrtReceiptsNow(cn){
  const c=await _wrtRace(getDoc(doc(db,WRT_COLLECTION,cn)),WRT_READ_MS);
  const d=await _wrtRace(getDoc(doc(db,'project_denim_returns',cn)),WRT_READ_MS);
  const out={c:c.exists()?c.data():null,d:d.exists()?d.data():null};
  if(out.c)_wrt.cMap[cn]=Object.assign({},out.c);if(out.d)_wrt.dMap[cn]=Object.assign({},out.d);
  return out;
}
// Do this parcel's Shopify lines hold Project Denim units? Returns {denim:false} or {denim:true,parcel} (a Stage 2 parcel for exactly this CN).
async function wrtResolveDenim(px,cn){
  const ctx=_wrt.den.ctx;
  if(!ctx||!ctx.products.length)return{denim:false};
  const ref=typeof pdParseRef==='function'?pdParseRef(px.orderRefNumber):null;
  if(!ref)return{denim:false};
  const os=await _wrtRace(_wrtRetry(()=>getDocs(query(collection(db,'shopify_orders'),where('order_number','==',Number(ref.n)),limit(3)))),WRT_READ_MS);
  const orders=[];os.forEach(d=>orders.push({id:d.id,data:d.data()}));
  if(orders.length!==1)return{denim:false,why:orders.length?'ambiguous order':'order not synced'};
  const o=orders[0];
  const ls=await _wrtRace(_wrtRetry(()=>getDocs(query(collection(db,'shopify_line_items'),where('order_id','==',Number(o.id))))),WRT_READ_MS*2);
  const matched=[];ls.forEach(d=>{const l=Object.assign({},d.data(),{_id:d.id}),m=pdMatchLine(l,ctx);if(m)matched.push(Object.assign(l,m));});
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
async function _wrtPrepare(rs,px,cn,method){
  const live=()=>_wrt.rs===rs;
  rs.kind='loading';rs.cn=cn;rs.method=method;rs.px=px;_wrtPaint();
  try{
    const have=await _wrtReceiptsNow(cn);
    if(!live())return{ok:false,code:'stale'};
    const k=wrtReceivedKind(cn,have.c?{[cn]:have.c}:{},have.d?{[cn]:have.d}:{});
    if(k){rs.kind='already';rs.receipt=k.doc;rs.src=k.kind;_wrt.focus=true;_wrtPaint();return{ok:false,code:'already'};}
    if(_wrt.den.state!=='ok'){await wrtLoadDenim();if(!live())return{ok:false,code:'stale'};}
    if(_wrt.den.state!=='ok'){rs.kind='error';rs.err='Could not check whether this holds Project Denim units, so it was not received. '+_wrt.den.err;_wrt.focus=true;_wrtPaint();return{ok:false,code:'denimcheck'};}
    const r=await wrtResolveDenim(px,cn);
    if(!live())return{ok:false,code:'stale'};
    rs.kind='ready';rs.denim=!!r.denim;rs.parcel=r.parcel||null;rs.why=r.why||'';rs.priorC=have.c&&have.c.status==='void'?have.c:null;rs.priorD=have.d&&have.d.status==='void'?have.d:null;
    rs.form=rs.denim?pdReceiptForm(rs.parcel):{lines:[],note:''};rs.cond='ok';rs.note='';
    rs.mmNeeded=pdPxBucket(px.status)!=='returned';rs.mmOk=false;rs.unmatched=false;
    _wrt.focus=true;_wrtPaint();
    if(_wrtAuto()&&!rs.denim&&!rs.mmNeeded)return await wrtSave();
    return{ok:true,code:rs.denim?'denim':'ready'};
  }catch(e){
    if(!live())return{ok:false,code:'stale'};
    rs.kind='error';rs.err=_wrtErrText('courier_returns / shopify_orders / shopify_line_items',e);_wrt.focus=true;_wrtPaint();return{ok:false,code:'error'};
  }
}
function wrtPickRow(cn){
  if(!wrtCanSee())return;cn=wrtCnNorm(cn);
  const r=_wrt.aw.rows.filter(x=>x.cn===cn)[0];
  if(!r)return;
  return wrtScan(cn);
}
function wrtRecordUnmatched(){
  const rs=_wrt.rs;if(!rs||rs.kind!=='notfound')return;
  rs.kind='ready';rs.px=null;rs.parcel=null;rs.denim=false;rs.unmatched=true;rs.mmNeeded=false;rs.mmOk=true;rs.cond='ok';rs.note='';rs.form={lines:[],note:''};_wrtPaint();
}
function wrtConfirmMismatch(){if(_wrt.rs&&_wrt.rs.kind==='ready'){_wrt.rs.mmOk=true;_wrtPaint();}}
function wrtFormSet(i,k,v){
  const rs=_wrt.rs;if(!rs||rs.kind!=='ready')return;
  if(k==='note'){rs.note=String(v==null?'':v);if(rs.form)rs.form.note=rs.note;return;}
  if(k==='cond'&&i<0){rs.cond=WRT_CONDITIONS.indexOf(v)>-1?v:'ok';return;}
  const l=rs.form&&rs.form.lines[i];if(!l)return;
  if(k==='qty')l.qtyBack=v===''?'':Number(v);else if(k==='lcond')l.condition=String(v);
  Object.assign(l,pdLineNorm(l));
}
function wrtClear(){_wrt.rs=null;_wrt.focus=true;_wrtPaint();}

/* ── writes: ONE transaction per receive and per void ─────────────────── */
async function wrtSave(){
  if(!wrtCanSee())return{ok:false,code:'forbidden'};
  const rs=_wrt.rs;
  if(!rs||rs.kind!=='ready')return{ok:false,code:'nothing'};
  const cn=rs.cn||wrtCnNorm(rs.input||'');
  if(_wrt.busy[cn]||rs.busy)return{ok:false,code:'busy'};
  if(_wrtOffline()){rs.msg='No connection. Receiving a returned parcel needs one - nothing was saved.';_wrtPaint();return{ok:false,code:'offline'};}
  if(!_wrtHavePd()){rs.msg='The Project Denim code is not loaded - reload the page.';_wrtPaint();return{ok:false,code:'nopd'};}
  const unm=!!rs.unmatched,mismatch=!unm&&!!rs.px&&rs.mmNeeded;
  if(mismatch&&!rs.mmOk){rs.msg='PostEx does not show this parcel as returned. Confirm below to receive it anyway.';_wrtPaint();return{ok:false,code:'confirm'};}
  const probs=wrtProblems({note:rs.note,unmatched:unm,denim:rs.denim,parcel:rs.parcel,form:rs.form});
  if(probs.length){rs.msg=probs[0];_wrtPaint();return{ok:false,code:'invalid',problems:probs};}
  const user=_wrtU(),userName=(typeof session!=='undefined'&&session&&session.name)||user,now=Date.now();
  const denim=!!rs.denim&&!unm;
  let cond=rs.cond;
  if(denim)cond=(rs.form.lines||[]).some(l=>l.condition!=='good')?'damaged':'ok';
  rs.busy=true;_wrt.busy[cn]=true;rs.msg='';_wrtPaint();
  let written=null,dwritten=null,again=false;
  try{
    const cref=doc(db,WRT_COLLECTION,cn),dref=doc(db,'project_denim_returns',cn);
    await runTransaction(db,async tx=>{
      const cs=await tx.get(cref);const ds=denim?await tx.get(dref):null;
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
      const d=wrtReceiptBuild({cn,px:unm?null:rs.px,user,userName,now,method:rs.method||'scan',condition:cond,denim,unmatched:unm,statusMismatch:mismatch,note:rs.note,prior,rev,orderRef:unm&&/^#?\d+$/.test(rs.input||'')?rs.input:''});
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
    _wrt.busy[cn]=false;rs.busy=false;
    _wrt.cMap[cn]=Object.assign({},written);if(dwritten)_wrt.dMap[cn]=Object.assign({},dwritten);
    _wrt.rl.rows=[Object.assign({},written)].concat((_wrt.rl.rows||[]).filter(r=>wrtCnNorm(r.trackingNumber)!==cn));if(_wrt.rl.state!=='ok')_wrt.rl.state='ok';
    _wrt.session++;
    try{if(typeof logActivity==='function')logActivity('Courier return recorded',cn+(denim?' (denim)':'')+(unm?' (unmatched)':''));}catch(_){}
    _wrt.rs={kind:'saved',cn,denim,partial:!!(dwritten&&dwritten.partial),unmatched:unm,again,condition:written.condition};_wrt.focus=true;_wrtPaint();
    return{ok:true,doc:written,denimDoc:dwritten};
  }catch(e){
    _wrt.busy[cn]=false;rs.busy=false;
    if(e&&(e.code==='wrt-exists'||e.code==='wrt-exists-denim')){
      _wrt.cMap[cn]=e.code==='wrt-exists'?Object.assign({},e.receipt):_wrt.cMap[cn];if(e.code==='wrt-exists-denim')_wrt.dMap[cn]=Object.assign({},e.receipt);
      _wrt.rs={kind:'already',cn,receipt:e.receipt,src:e.code==='wrt-exists'?'courier':'denim-page'};_wrt.focus=true;_wrtPaint();return{ok:false,code:'exists'};
    }
    if(e&&e.code==='wrt-prior'){rs.msg='This parcel has been voided and received again too many times; ask an owner to check it.';_wrtPaint();return{ok:false,code:'prior'};}
    rs.msg='Not saved. '+_wrtErrText(WRT_COLLECTION,e);_wrtPaint();return{ok:false,code:'failed'};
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
  if(!wrtCanSee())return'<div class="empty">Returns is for the warehouse manager, Mustafa and the owners.</div>';
  if(typeof Promise!=='undefined')Promise.resolve().then(()=>wrtMount());
  return'<div id="wrt-root" class="wrt"></div>';
}
function wrtMount(){
  if(!wrtCanSee())return;
  _wrt.auto=_wrtAuto();_wrt.focus=true;
  _wrtPaint();
  wrtEnsure(false);
}
function _wrtRoot(){return typeof document!=='undefined'?document.getElementById('wrt-root'):null;}
function _wrtScanBox(){
  const box=_wrtEl('div','wrt-scan');
  const l=_wrtEl('label','wrt-scan-l','Scan the CN on the box, or type the CN or the order number, then press Enter');l.setAttribute('for','wrt-scan');box.appendChild(l);
  const row=_wrtEl('div','wrt-scan-row');
  const i=_wrtEl('input','wrt-scan-in');i.id='wrt-scan';i.setAttribute('type','text');i.setAttribute('autocomplete','off');i.setAttribute('autocapitalize','characters');i.setAttribute('spellcheck','false');
  i.setAttribute('placeholder','Click here, then scan');i.value=_wrt.scanText;
  i.addEventListener('input',()=>{_wrt.scanText=i.value;});
  i.addEventListener('keydown',e=>{if(e&&e.key==='Enter'){if(e.preventDefault)e.preventDefault();wrtScan(i.value);}});
  row.appendChild(i);row.appendChild(_wrtBtn('Find','wrt-btn-primary',()=>wrtScan(i.value)));box.appendChild(row);
  const lab=_wrtEl('label','wrt-auto');const cb=_wrtEl('input');cb.setAttribute('type','checkbox');cb.id='wrt-auto';cb.checked=!!_wrt.auto;
  cb.addEventListener('change',()=>{_wrtSetAuto(cb.checked);_wrtPaintResult();});
  lab.appendChild(cb);lab.appendChild(_wrtEl('span','',' Receive straight away when I scan an ordinary returned parcel (this device)'));box.appendChild(lab);
  if(_wrt.focus){setTimeout(()=>{try{i.focus();}catch(_){}},0);_wrt.focus=false;}
  return box;
}
function _wrtBanner(kind,big,small){
  const b=_wrtEl('div','wrt-banner wrt-b-'+kind);b.setAttribute('role',kind==='err'||kind==='warn'?'alert':'status');
  b.appendChild(_wrtEl('div','wrt-banner-big',big));if(small)b.appendChild(_wrtEl('div','wrt-banner-small',small));return b;
}
function _wrtKv(label,value){const r=_wrtEl('div','wrt-kv');r.appendChild(_wrtEl('span','wrt-k',label));r.appendChild(_wrtEl('span','wrt-v',value));return r;}
function _wrtReceiptLine(r){return'Received '+_wrtWhen(r.receivedAt)+' by '+(r.receivedByName||r.receivedBy||'?');}
function _wrtResult(){
  const rs=_wrt.rs;if(!rs)return null;
  const box=_wrtEl('div','wrt-result');box.id='wrt-result';
  if(rs.kind==='loading'){box.appendChild(_wrtEl('div','wrt-note','Looking up '+(rs.cn||rs.input)+' ...'));return box;}
  if(rs.kind==='saved'){
    box.appendChild(_wrtBanner('ok','Received '+rs.cn,(rs.unmatched?'Recorded as unmatched (not on PostEx). ':'')+(rs.denim?(rs.partial?'Project Denim parcel recorded, partly back. ':'Project Denim parcel recorded with its lines. '):'')+(rs.condition==='damaged'?'Marked damaged. ':'')+'Scan the next box.'));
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
  const kv=_wrtEl('div','wrt-kvs');
  kv.appendChild(_wrtKv('CN',rs.cn||''));
  if(!rs.unmatched){kv.appendChild(_wrtKv('Order',String(px.orderRefNumber||'')));if(px.cityName)kv.appendChild(_wrtKv('City',String(px.cityName)));kv.appendChild(_wrtKv('PostEx status',String(px.status||'')));}
  box.appendChild(kv);
  if(rs.why&&!rs.denim)box.appendChild(_wrtEl('p','wrt-note','Not treated as Project Denim: '+rs.why+'.'));
  if(rs.mmNeeded&&!rs.unmatched){
    const w=_wrtEl('div','wrt-warn');w.appendChild(_wrtEl('strong','','PostEx does not show this parcel as returned. '));
    w.appendChild(_wrtEl('span','','It says "'+(px.status||'?')+'". Receive it only if the box is really here.'));
    if(!rs.mmOk)w.appendChild(_wrtBtn('Yes, the box is here','',wrtConfirmMismatch));else w.appendChild(_wrtEl('strong','',' Confirmed.'));
    box.appendChild(w);
  }
  if(rs.denim&&rs.parcel){
    box.appendChild(_wrtEl('p','wrt-note','Only the Babar lines are counted back. Other items in the same box are not recorded here.'));
    rs.parcel.items.forEach((it,i)=>{
      const l=rs.form.lines[i]||{};
      const row=_wrtEl('div','wrt-rline');
      const t=_wrtEl('div','wrt-rline-t');t.appendChild(_wrtEl('span','wrt-rline-n',it.title+(it.size?' / '+it.size:'')));t.appendChild(_wrtEl('span','wrt-rline-m','Sent '+it.qty+' - '+(it.sku||'no SKU')));row.appendChild(t);
      const q=_wrtEl('input','wrt-in wrt-rline-q');q.id='wrt-q-'+i;q.setAttribute('type','number');q.setAttribute('min','0');q.setAttribute('max',String(it.qty));q.setAttribute('aria-label','Quantity back: '+it.title);q.value=String(l.qtyBack);
      q.addEventListener('change',()=>{wrtFormSet(i,'qty',q.value);_wrtPaintResult();});row.appendChild(q);
      const c=_wrtEl('select','wrt-in wrt-rline-c');c.id='wrt-c-'+i;c.setAttribute('aria-label','Condition: '+it.title);
      [['good','Good'],['damaged','Damaged'],['missing','Missing']].forEach(o=>{const op=_wrtEl('option','',o[1]);op.setAttribute('value',o[0]);if(l.condition===o[0])op.setAttribute('selected','');c.appendChild(op);});
      c.value=l.condition||'good';c.addEventListener('change',()=>{wrtFormSet(i,'lcond',c.value);_wrtPaintResult();});row.appendChild(c);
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
  const fast=!rs.denim&&!rs.mmNeeded&&!rs.unmatched;
  act.appendChild(_wrtBtn(rs.busy?'Saving...':(fast?'Receive (Enter)':'Receive'),'wrt-btn-primary',wrtSave,!!rs.busy));
  act.appendChild(_wrtBtn('Cancel','',wrtClear));box.appendChild(act);
  return box;
}
function _wrtPaintResult(){_wrtPaint();}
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
  const row=_wrtEl('div','wrt-row');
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
function _wrtPaintList(which){_wrt.keepFocus=which||(_wrt.tab==='recv'?'wrt-rq':'wrt-aq');_wrtPaint();}
function _wrtPaint(){
  const host=_wrtRoot();if(!host)return;
  while(host.firstChild)host.removeChild(host.firstChild);
  const head=_wrtEl('div','wrt-head');head.appendChild(_wrtEl('h2','wrt-h2','Returns from the courier'));
  head.appendChild(_wrtEl('div','wrt-sub','Boxes PostEx sent back. Scan each one to record that it reached the warehouse. Project Denim (Babar) boxes are counted per line; every other box is just received.'));
  host.appendChild(head);
  if(_wrt.msg){const m=_wrtEl('div','wrt-msg '+_wrt.msg.kind,_wrt.msg.text);m.setAttribute('role',_wrt.msg.kind==='err'?'alert':'status');host.appendChild(m);_wrt.msg=null;}
  host.appendChild(_wrtScanBox());
  const r=_wrtResult();if(r)host.appendChild(r);
  host.appendChild(_wrtTiles());
  if(_wrt.den.state==='error')host.appendChild(_wrtAlert('Project Denim could not be checked',_wrt.den.err,()=>wrtLoadDenim()));
  const tabs=_wrtEl('div','wrt-tabs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Returned parcels');
  const aw=_wrt.aw.state==='ok'?wrtAwaiting(_wrt.aw.rows,_wrt.cMap,_wrt.dMap).length:null;
  [['await','Awaiting'+(aw==null?'':' ('+aw+')')],['recv','Received']].forEach(t=>{const b=_wrtEl('button','wrt-tab'+(_wrt.tab===t[0]?' on':''),t[1]);b.setAttribute('type','button');b.setAttribute('aria-pressed',_wrt.tab===t[0]?'true':'false');b.addEventListener('click',()=>{_wrt.tab=t[0];_wrt.voidFor='';_wrtPaint();});tabs.appendChild(b);});
  host.appendChild(tabs);
  host.appendChild(_wrt.tab==='recv'?_wrtRecvPane():_wrtAwaitPane());
  if(_wrt.keepFocus){const k=document.getElementById(_wrt.keepFocus);_wrt.keepFocus='';if(k){try{k.focus();if(k.setSelectionRange&&k.value)k.setSelectionRange(k.value.length,k.value.length);}catch(_){}}}
}
