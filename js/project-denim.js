/* ─────────────────────────────────────────────────────────────────────────
   Project Denim - Stage 1 (Dec 2026). Babar Enterprise supplies denim on consignment (revenue share); this stage is the
   page that imports Babar's active denim from the Shopify copy and shows live stock. Later stages (tracking, returns,
   payments, statement) attach by Shopify product id: project_denim_products/{productId} is the registry, and every
   later document should carry the same productId (and the variant's Shopify id / SKU).

   Everything is prefixed pd / _pd / PD_ / .pd- : classic scripts share ONE lexical scope. Built with createElement and
   textContent only (a title is somebody else's string). No browser dialogs. Nothing waits on the network before first paint.
   Audience: afnan, ammar, mustafa by USERNAME (never by role: Arfat shares Mustafa's role). Mirror: firestore.rules
   isProjectDenim() by email; tests/project-denim.test.js holds the two equal.
   ───────────────────────────────────────────────────────────────────────── */
const _PD_USERS=['afnan','ammar','mustafa'];
const PD_SUPPLIER='Babar Enterprise';
const PD_COLLECTION='project_denim_products';
// Held equal to the firestore.rules create allow-list by tests/project-denim.test.js.
const PD_PRODUCT_FIELDS=['productId','title','handle','supplier','active','addedAt','addedBy','updatedAt','updatedBy','note'];
// The owner's list of Babar's products (30 Dec 2026 brief). The matcher below is the only use of it.
const PD_TITLES=[
  'Shibuya Chino Pants | Tobacco Brown','Shibuya Chino Pants | Olive','Classic Straight Leg | Raw Black','Classic Straight Leg | Natural',
  'Classic Straight Leg | Vintage Light Blue','Classic Straight Leg | Raw Indigo','Shadow Black | Bootcut','Deep Blue | Bootcut',
  'Relaxed Wide Leg | Heritage Blue','Relaxed Wide Leg | Fade Black','Relaxed Wide Leg | Petro Denim','Relaxed Wide Leg | Rust',
  'Relaxed Wide Leg | Garda','Relaxed Wide Leg | Ash Fade','Super Baggy | Nightfall','Super Baggy | Stone Blue','Super Baggy | Black Gold'
];
const PD_SKU_FROM=16,PD_SKU_TO=33; // the term sheet's GD016-GD033
const PD_STAGES=['Tracking','Returns','Payments','Share statement'];

function _pdSessionU(){return(typeof session!=='undefined'&&session&&typeof session.u==='string')?session.u:'';}
function pdCanSee(u){return _PD_USERS.indexOf(u===undefined?_pdSessionU():(typeof u==='string'?u:''))>-1;}

/* ── pure helpers ─────────────────────────────────────────────────────── */
// "Classic Straight Leg - Raw Black", "classic  straight leg|raw black" and the original all give one key. A separator is a pipe,
// an en/em dash, or a hyphen with spaces around it; every other character that is not a letter or digit is dropped.
function pdNormTitle(t){
  const s=String(t==null?'':t).toLowerCase().replace(/\s*[|–—]\s*|\s+-\s+/g,'|');
  return s.split('|').map(p=>p.replace(/[^a-z0-9]/g,'')).filter(Boolean).join('|');
}
const _PD_TITLE_KEYS=(function(){const m={};PD_TITLES.forEach((t,i)=>{m[pdNormTitle(t)]=i;});return m;})();
function pdBabarIndex(title){const k=pdNormTitle(title);return Object.prototype.hasOwnProperty.call(_PD_TITLE_KEYS,k)?_PD_TITLE_KEYS[k]:-1;}
function pdIsCap(p){return /\bcaps?\b/i.test(String(p&&p.productType||''))||/\bcaps?\b/i.test(String(p&&p.title||''));}
function pdSkuNumber(sku){const m=/^GD(\d{3})/i.exec(String(sku||'').trim());return m?parseInt(m[1],10):null;}
// Sort key for a size label: waist sizes numerically first, then alpha sizes, then anything else as text.
function pdSizeKey(s){
  s=String(s==null?'':s).trim();
  if(/^\d+$/.test(s))return[0,parseInt(s,10),''];
  const a=['XXXS','XXS','XS','S','M','L','XL','XXL','XXXL'].indexOf(s.toUpperCase());
  return a>-1?[1,a,'']:[2,0,s.toLowerCase()];
}
function pdSizeCompare(a,b){const x=pdSizeKey(a),y=pdSizeKey(b);return x[0]-y[0]||x[1]-y[1]||(x[2]<y[2]?-1:x[2]>y[2]?1:0);}
// Group catalog rows ({id,...fields}) into products by product_id. Blank SKUs stay in: a variant is identified by its Shopify id.
function pdGroupCatalog(rows){
  const by={},order=[];
  (rows||[]).forEach(r=>{
    if(!r||r.product_id==null||r.product_id==='')return;
    const pid=String(r.product_id);
    if(!by[pid]){by[pid]={productId:pid,title:String(r.product_title||''),handle:'',image:'',productType:String(r.product_type||''),status:String(r.status||''),variants:[]};order.push(pid);}
    const p=by[pid];
    if(!p.image&&r.image_url)p.image=String(r.image_url);
    p.variants.push({variantId:String(r.id||r._id||''),sku:String(r.sku||''),color:String(r.color||''),size:String(r.size||''),option3:String(r.option3||''),
      invId:r.inventory_item_id==null?'':String(r.inventory_item_id),price:Number(r.price)});
  });
  order.forEach(pid=>by[pid].variants.sort((a,b)=>pdSizeCompare(a.size,b.size)||(a.variantId<b.variantId?-1:1)));
  return order.map(pid=>by[pid]);
}
// Which grouped products are Import candidates: active denim that is not a cap, or any non-cap active product whose SKU is GD016-GD033.
// matched = the index in the owner's list (>=0), possible = in the term sheet's SKU range but NOT on the owner's list.
function pdCandidates(products){
  const out=[],hit={};
  (products||[]).forEach(p=>{
    if(String(p.status).toLowerCase()!=='active'||pdIsCap(p))return;
    const denim=/denim/i.test(p.productType);
    const nums=p.variants.map(v=>pdSkuNumber(v.sku)).filter(n=>n!==null);
    const inRange=nums.some(n=>n>=PD_SKU_FROM&&n<=PD_SKU_TO);
    const idx=pdBabarIndex(p.title);
    if(!denim&&!inRange&&idx<0)return;
    if(idx>=0)hit[idx]=true;
    out.push({product:p,matched:idx,possible:idx<0&&inRange});
  });
  out.sort((a,b)=>(b.matched>=0)-(a.matched>=0)||(b.possible-a.possible)||(a.product.title<b.product.title?-1:1));
  const missing=PD_TITLES.filter((t,i)=>!hit[i]);
  return{candidates:out,missing};
}
// The latest snapshot's stock by inventory item id and by variant id. A snapshot that is not an object gives null ("unavailable").
function pdSnapStock(data){
  if(!data||typeof data!=='object'||!data.items||typeof data.items!=='object')return null;
  const byInv={},byVar={};
  Object.keys(data.items).forEach(k=>{
    const it=data.items[k];if(!it||typeof it.available!=='number')return;
    byInv[String(k)]=it.available;
    if(it.variant_id!=null&&it.variant_id!=='')byVar[String(it.variant_id)]=it.available;
  });
  return{byInv,byVar};
}
// One variant's stock: a number (negative stays negative) or null when there is no record - never a silent 0.
function pdVariantStock(v,stock){
  if(!stock)return null;
  if(v.invId&&Object.prototype.hasOwnProperty.call(stock.byInv,v.invId))return stock.byInv[v.invId];
  if(v.variantId&&Object.prototype.hasOwnProperty.call(stock.byVar,v.variantId))return stock.byVar[v.variantId];
  return null;
}
// Columns for one product: size labels, made unique ("32 - Olive") only if two variants share a size.
function pdCells(product,stock){
  const seen={};product.variants.forEach(v=>{const k=v.size||v.option3||v.color||'?';seen[k]=(seen[k]||0)+1;});
  return product.variants.map(v=>{
    const base=v.size||v.option3||v.color||'?';
    const label=seen[base]>1?base+' - '+(v.option3||v.color||v.variantId.slice(-4)):base;
    return{label,variantId:v.variantId,sku:v.sku,stock:pdVariantStock(v,stock)};
  });
}
function pdProductTotals(product,stock){
  let units=0,neg=0,known=0,blank=0;
  pdCells(product,stock).forEach(c=>{
    if(!c.sku)blank++;
    if(typeof c.stock!=='number')return;
    known++;if(c.stock<0)neg++;else units+=c.stock;
  });
  return{units,neg,known,blank,variants:product.variants.length};
}
// The page's tiles. products = registry products found in the catalog (grouped); stock = pdSnapStock result or null.
function pdSummary(registryCount,found,stock){
  let variants=0,units=0,neg=0,out=0,blank=0;
  found.forEach(p=>{
    const t=pdProductTotals(p,stock);variants+=t.variants;units+=t.units;neg+=t.neg;blank+=t.blank;
    if(stock&&t.known>0&&t.units===0)out++;
  });
  return{products:registryCount,found:found.length,variants,units:stock?units:null,oversold:stock?neg:null,outOfStock:stock?out:null,blankSku:blank};
}
function pdSnapMs(d){
  if(!d)return null;const t=d.snapshot_at;
  if(t&&typeof t.toMillis==='function')return t.toMillis();
  if(t&&typeof t.seconds==='number')return t.seconds*1000;
  if(typeof t==='number')return t;
  if(typeof t==='string'&&!isNaN(Date.parse(t)))return Date.parse(t);
  return null;
}
function pdAgeWords(ms,now){
  if(ms==null)return'age unknown';
  const m=Math.max(0,Math.round(((now||Date.now())-ms)/60000));
  if(m<60)return m+' min ago';
  const h=Math.round(m/60);if(h<48)return h+' h ago';
  return Math.round(h/24)+' days ago';
}
function pdPktDay(offset){return new Date(Date.now()+5*3600000+(offset||0)*86400000).toISOString().slice(0,10);}
// Money in whole rupees with lakh-free grouping (a price is a few thousand).
function pdMoney(n){return isFinite(n)?'Rs '+Math.round(n).toLocaleString('en-US'):'';}
function pdPriceText(p){
  const ps=p.variants.map(v=>v.price).filter(x=>isFinite(x));
  if(!ps.length)return'';
  const lo=Math.min.apply(null,ps),hi=Math.max.apply(null,ps);
  return lo===hi?pdMoney(lo):pdMoney(lo)+' - '+pdMoney(hi);
}
function pdErrText(col,err){
  const code=err&&(err.code||'');const msg=String(err&&err.message||err||'');
  if(/permission/i.test(code+msg))return col+': could not be read or written - republish firestore.rules from the repo file (the Project Denim block), then retry.';
  if(/quota|resource-exhausted/i.test(code+msg))return col+': the Firestore read quota is used up - retry later.';
  if(code==='timeout')return col+': the read did not finish in time - check the connection and retry.';
  return col+': failed ('+(msg||code||'unknown')+').';
}
// The write for one import row. A product already in the registry is only re-activated (addedAt / addedBy are never sent again).
function pdBuildCreate(p,user,now){
  const d={productId:p.productId,title:p.title,supplier:PD_SUPPLIER,active:true,addedAt:now,addedBy:user,updatedAt:now,updatedBy:user};
  if(p.handle)d.handle=p.handle;
  return d;
}
function pdBuildReactivate(user,now){return{active:true,updatedAt:now,updatedBy:user};}
function pdBuildDeactivate(user,now){return{active:false,updatedAt:now,updatedBy:user};}

/* ── state and loaders (none can reject) ──────────────────────────────── */
const PD_READ_MS=20000;
let _pd={reg:{state:'idle',rows:[],err:'',fromCache:false},cat:{state:'idle',rows:null,err:''},snap:{state:'idle',stock:null,ms:null,day:'',err:''},
  importOpen:false,sel:{},confirmId:'',busy:'',msg:null};
function _pdRace(p,ms){let t;return Promise.race([p,new Promise((_,rj)=>{t=setTimeout(()=>rj({code:'timeout',message:'timeout'}),ms);})]).then(v=>{clearTimeout(t);return v;},e=>{clearTimeout(t);throw e;});}
async function pdLoadRegistry(){
  _pd.reg.state='loading';_pdPaint();
  try{
    const snap=await _pdRace(getDocs(collection(db,PD_COLLECTION)),PD_READ_MS);
    const rows=[];snap.forEach(d=>{const x=d.data();if(x)rows.push(Object.assign({},x,{productId:String(x.productId||d.id),_id:d.id}));});
    _pd.reg={state:'ok',rows,err:'',fromCache:!!(snap.metadata&&snap.metadata.fromCache)};
  }catch(e){_pd.reg={state:'error',rows:[],err:pdErrText(PD_COLLECTION,e),fromCache:false};}
  _pdPaint();
}
// The active catalog (one single-field query, no composite index). Needed to show stock for the registry and to Import.
async function pdLoadCatalog(){
  _pd.cat.state='loading';_pdPaint();
  try{
    const snap=await _pdRace(getDocs(query(collection(db,'shopify_products'),where('status','==','active'))),PD_READ_MS*2);
    const rows=[];snap.forEach(d=>rows.push(Object.assign({},d.data(),{id:d.id})));
    _pd.cat={state:'ok',rows,products:pdGroupCatalog(rows),err:''};
  }catch(e){_pd.cat={state:'error',rows:null,products:[],err:pdErrText('shopify_products',e)};}
  _pdPaint();
}
// Today's snapshot, else yesterday's, else the newest of three (same shape Inventory Intel reads). Failure = 'error', never zero stock.
async function pdLoadSnapshot(){
  _pd.snap.state='loading';_pdPaint();
  try{
    let day=pdPktDay(0),s=await _pdRace(getDoc(doc(db,'shopify_inventory_snapshots',day)),PD_READ_MS),data=s.exists()?s.data():null;
    if(!data){day=pdPktDay(-1);s=await _pdRace(getDoc(doc(db,'shopify_inventory_snapshots',day)),PD_READ_MS);data=s.exists()?s.data():null;}
    if(!data){
      const q=await _pdRace(getDocs(query(collection(db,'shopify_inventory_snapshots'),orderBy('snapshot_at','desc'),limit(3))),PD_READ_MS);
      q.forEach(d=>{if(!data){data=d.data();day=d.id;}});
    }
    const stock=pdSnapStock(data);
    _pd.snap=stock?{state:'ok',stock,ms:pdSnapMs(data),day,err:''}:{state:'none',stock:null,ms:null,day:'',err:'No stock snapshot exists yet.'};
  }catch(e){_pd.snap={state:'error',stock:null,ms:null,day:'',err:pdErrText('shopify_inventory_snapshots',e)};}
  _pdPaint();
}
function pdReload(){pdLoadRegistry();pdLoadCatalog();pdLoadSnapshot();}

/* ── writes ───────────────────────────────────────────────────────────── */
function _pdOffline(){return typeof navigator!=='undefined'&&navigator.onLine===false;}
function _pdSay(kind,text){_pd.msg={kind,text};_pdPaint();}
async function pdImportSelected(){
  if(!pdCanSee())return{ok:false,code:'forbidden'};
  if(_pd.busy)return{ok:false,code:'busy'};
  if(_pdOffline()){_pdSay('err','No connection. Adding products needs one - nothing was saved.');return{ok:false,code:'offline'};}
  if(_pd.reg.state!=='ok'){_pdSay('err','The registry could not be read, so nothing was added. Retry the read first.');return{ok:false,code:'unread'};}
  const cat=(_pd.cat.products||[]);
  const picks=cat.filter(p=>_pd.sel[p.productId]);
  if(!picks.length){_pdSay('err','Tick at least one product.');return{ok:false,code:'empty'};}
  const have={};_pd.reg.rows.forEach(r=>{have[String(r.productId)]=r;});
  const user=_pdSessionU(),now=Date.now();
  const batch=writeBatch(db);let created=0,reactivated=0,skipped=0;
  picks.forEach(p=>{
    const ex=have[p.productId];
    if(!ex){batch.set(doc(db,PD_COLLECTION,p.productId),pdBuildCreate(p,user,now));created++;}
    else if(ex.active===false){batch.update(doc(db,PD_COLLECTION,p.productId),pdBuildReactivate(user,now));reactivated++;}
    else skipped++;
  });
  if(!created&&!reactivated){_pdSay('ok','Those products are already in Project Denim.');return{ok:true,created:0,reactivated:0,skipped};}
  _pd.busy='import';_pdPaint();
  try{
    await batch.commit();
    _pd.busy='';_pd.sel={};
    try{if(typeof logActivity==='function')logActivity('Project Denim products added',created+reactivated+' product(s)');}catch(_){}
    _pdSay('ok','Added '+created+(reactivated?' and re-activated '+reactivated:'')+' product(s).');
    await pdLoadRegistry();
    return{ok:true,created,reactivated,skipped};
  }catch(e){
    _pd.busy='';
    _pdSay('err','Nothing was saved. '+pdErrText(PD_COLLECTION,e));
    return{ok:false,code:'failed'};
  }
}
function pdAskRemove(id){_pd.confirmId=_pd.confirmId===String(id)?'':String(id);_pdPaint();}
async function pdRemove(id){
  if(!pdCanSee())return{ok:false,code:'forbidden'};
  if(_pd.busy)return{ok:false,code:'busy'};
  if(_pdOffline()){_pdSay('err','No connection. Removing a product needs one - nothing was changed.');return{ok:false,code:'offline'};}
  id=String(id);_pd.busy='remove';_pdPaint();
  try{
    await updateDoc(doc(db,PD_COLLECTION,id),pdBuildDeactivate(_pdSessionU(),Date.now()));
    _pd.busy='';_pd.confirmId='';
    _pd.reg.rows=_pd.reg.rows.map(r=>String(r.productId)===id?Object.assign({},r,{active:false}):r);
    _pdSay('ok','Removed from Project Denim. It can be added again from Import.');
    return{ok:true};
  }catch(e){_pd.busy='';_pdSay('err','Not removed. '+pdErrText(PD_COLLECTION,e));return{ok:false,code:'failed'};}
}
function pdToggleSel(id,on){_pd.sel[String(id)]=!!on;_pdPaint();}
function pdToggleImport(){
  _pd.importOpen=!_pd.importOpen;
  if(_pd.importOpen&&_pd.cat.state==='idle')pdLoadCatalog();
  if(_pd.importOpen){ // auto-tick the matched, not-yet-added products once per opening
    const have={};_pd.reg.rows.forEach(r=>{if(r.active!==false)have[String(r.productId)]=true;});
    (pdCandidates(_pd.cat.products||[]).candidates).forEach(c=>{if(c.matched>=0&&!have[c.product.productId])_pd.sel[c.product.productId]=true;});
  }
  _pdPaint();
}

/* ── rendering ────────────────────────────────────────────────────────── */
function _pdEl(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=String(text);return e;}
function _pdBtn(label,cls,fn,disabled){const b=_pdEl('button','pd-btn'+(cls?' '+cls:''),label);b.setAttribute('type','button');if(disabled)b.disabled=true;else b.addEventListener('click',fn);return b;}
function _pdAlert(title,body,retry){
  const a=_pdEl('div','pd-alert');a.setAttribute('role','alert');
  a.appendChild(_pdEl('strong','',title));a.appendChild(_pdEl('div','pd-alert-body',body));
  if(retry)a.appendChild(_pdBtn('Retry','',retry));
  return a;
}
function _pdThumb(p){
  const box=_pdEl('div','pd-thumb');
  const u=String(p.image||'');
  if(/^https:\/\/cdn\.shopify\.com\//.test(u)){const i=document.createElement('img');i.setAttribute('src',u);i.setAttribute('alt','');i.setAttribute('loading','lazy');i.setAttribute('draggable','false');box.appendChild(i);}
  else box.textContent=String(p.title||'?').slice(0,1).toUpperCase();
  return box;
}
function _pdTile(num,label,note){
  const t=_pdEl('div','pd-tile');
  t.appendChild(_pdEl('div','pd-tile-n',num==null?'—':num));
  t.appendChild(_pdEl('div','pd-tile-l',label));
  if(note)t.appendChild(_pdEl('div','pd-tile-s',note));
  return t;
}
function _pdCellNode(c){
  const n=_pdEl('div','pd-cell'+(typeof c.stock==='number'&&c.stock<0?' neg':'')+(typeof c.stock==='number'&&c.stock===0?' zero':''));
  n.appendChild(_pdEl('span','pd-cell-sz',c.label));
  let v;
  if(typeof c.stock!=='number')v='-';
  else v=String(c.stock);
  const vv=_pdEl('span','pd-cell-v',(typeof c.stock==='number'&&c.stock<0?'▼ ':'')+v);
  if(typeof c.stock!=='number')vv.setAttribute('title','No stock record for this variant');
  n.appendChild(vv);
  if(typeof c.stock==='number'&&c.stock<0)n.appendChild(_pdEl('span','pd-cell-w','oversold'));
  return n;
}
function _pdProductCard(row,prod,stock){
  const card=_pdEl('article','pd-card');
  const head=_pdEl('div','pd-card-head');
  head.appendChild(_pdThumb(prod||{title:row.title}));
  const info=_pdEl('div','pd-card-info');
  info.appendChild(_pdEl('div','pd-card-title',(prod&&prod.title)||row.title||row.productId));
  if(prod){
    const t=pdProductTotals(prod,stock);
    const bits=[t.variants+(t.variants===1?' variant':' variants')];
    const pt=pdPriceText(prod);if(pt)bits.push(pt);
    if(t.blank)bits.push(t.blank+' with no SKU');
    info.appendChild(_pdEl('div','pd-card-meta',bits.join(' · ')));
    const tot=_pdEl('div','pd-card-total');
    if(!stock)tot.textContent='Stock unavailable';
    else{tot.appendChild(_pdEl('strong','',t.units));tot.appendChild(document.createTextNode(' units in stock'));
      if(t.neg)tot.appendChild(_pdEl('span','pd-flag','▼ '+t.neg+' oversold'));
      if(t.known<t.variants)tot.appendChild(_pdEl('span','pd-flag-soft',(t.variants-t.known)+' variants with no stock record'));}
    info.appendChild(tot);
  }else if(prod===undefined){
    info.appendChild(_pdEl('div','pd-card-meta pd-warn','Catalog not read yet - sizes and stock are unavailable.'));
  }else{
    info.appendChild(_pdEl('div','pd-card-meta pd-warn','Not found in the Shopify catalog (or no longer active).'));
  }
  head.appendChild(info);
  card.appendChild(head);
  if(prod){const g=_pdEl('div','pd-cells');pdCells(prod,stock).forEach(c=>g.appendChild(_pdCellNode(c)));card.appendChild(g);}
  const foot=_pdEl('div','pd-card-foot');
  if(_pd.confirmId===String(row.productId)){
    foot.appendChild(_pdEl('span','pd-confirm-q','Remove from Project Denim? The Shopify product is not touched.'));
    foot.appendChild(_pdBtn('Yes, remove','pd-btn-danger',()=>pdRemove(row.productId),!!_pd.busy));
    foot.appendChild(_pdBtn('Cancel','',()=>pdAskRemove(row.productId)));
  }else foot.appendChild(_pdBtn('Remove from project','',()=>pdAskRemove(row.productId),!!_pd.busy));
  card.appendChild(foot);
  return card;
}
function _pdImportPanel(){
  const box=_pdEl('section','pd-panel');
  box.appendChild(_pdEl('h2','pd-h2','Import from Shopify'));
  if(_pd.cat.state==='loading'||_pd.cat.state==='idle'){const s=_pdEl('div','gv-skel pd-skel');box.appendChild(s);return box;}
  if(_pd.cat.state==='error'){box.appendChild(_pdAlert('The Shopify catalog could not be read',_pd.cat.err,pdLoadCatalog));return box;}
  const r=pdCandidates(_pd.cat.products);
  const have={};_pd.reg.rows.forEach(x=>{if(x.active!==false)have[String(x.productId)]=true;});
  box.appendChild(_pdEl('p','pd-note','Active denim in the Shopify copy (caps left out). Products on your Babar list are ticked; other GD016-GD033 products are listed as possible and left unticked.'));
  const list=_pdEl('ul','pd-cands');
  r.candidates.forEach(c=>{
    const id=c.product.productId,li=_pdEl('li','pd-cand');
    const cb=document.createElement('input');cb.setAttribute('type','checkbox');cb.id='pd-cb-'+id;
    cb.checked=!!_pd.sel[id]&&!have[id];if(have[id])cb.disabled=true;
    cb.addEventListener('change',()=>pdToggleSel(id,cb.checked));
    const lab=document.createElement('label');lab.setAttribute('for',cb.id);lab.className='pd-cand-lab';
    lab.appendChild(_pdThumb(c.product));
    const tx=_pdEl('span','pd-cand-tx');
    tx.appendChild(_pdEl('span','pd-cand-title',c.product.title));
    tx.appendChild(_pdEl('span','pd-cand-meta',c.product.variants.length+(c.product.variants.length===1?' variant':' variants')));
    lab.appendChild(tx);
    li.appendChild(cb);li.appendChild(lab);
    if(have[id])li.appendChild(_pdEl('span','pd-badge','In project'));
    else if(c.matched>=0)li.appendChild(_pdEl('span','pd-badge ok','Matched Babar list'));
    else if(c.possible)li.appendChild(_pdEl('span','pd-badge warn','Possible Babar product - not on your list'));
    list.appendChild(li);
  });
  if(!r.candidates.length)box.appendChild(_pdEl('div','empty','No active denim products were found in the catalog copy.'));
  box.appendChild(list);
  if(r.missing.length){
    const m=_pdEl('div','pd-missing');
    m.appendChild(_pdEl('strong','','Not found in Shopify: '));
    m.appendChild(document.createTextNode(r.missing.join('; ')));
    box.appendChild(m);
  }
  const n=Object.keys(_pd.sel).filter(k=>_pd.sel[k]).length;
  const row=_pdEl('div','pd-actions');
  row.appendChild(_pdBtn('Add selected to Project Denim'+(n?' ('+n+')':''),'pd-btn-primary',()=>pdImportSelected(),!!_pd.busy||!n));
  if(_pdOffline())row.appendChild(_pdEl('span','pd-warn','Offline - adding needs a connection.'));
  box.appendChild(row);
  return box;
}
function _pdBuild(){
  const root=_pdEl('div','pd-wrap');
  const head=_pdEl('div','pd-head');
  const ht=_pdEl('div','pd-head-t');
  ht.appendChild(_pdEl('h1','pd-h1','Project Denim'));
  ht.appendChild(_pdEl('div','pd-sub','Supplier: '+PD_SUPPLIER));
  const st=_pdEl('div','pd-sub');
  if(_pd.snap.state==='ok')st.textContent='Stock as of '+(_pd.snap.day||'')+' ('+pdAgeWords(_pd.snap.ms)+')';
  else if(_pd.snap.state==='loading'||_pd.snap.state==='idle')st.textContent='Stock: reading…';
  else st.textContent='Stock: unavailable';
  ht.appendChild(st);
  head.appendChild(ht);
  const hb=_pdEl('div','pd-head-b');
  hb.appendChild(_pdBtn(_pd.importOpen?'Close import':'Import from Shopify','pd-btn-primary',pdToggleImport));
  hb.appendChild(_pdBtn('Refresh','',pdReload));
  head.appendChild(hb);
  root.appendChild(head);
  if(_pd.msg){const m=_pdEl('div','pd-msg '+_pd.msg.kind,_pd.msg.text);m.setAttribute('role',_pd.msg.kind==='err'?'alert':'status');root.appendChild(m);}
  if(_pd.snap.state==='error')root.appendChild(_pdAlert('Stock snapshot could not be read',_pd.snap.err+' Stock is shown as unavailable, not zero.',pdLoadSnapshot));
  else if(_pd.snap.state==='none')root.appendChild(_pdAlert('No stock snapshot',_pd.snap.err+' Stock is shown as unavailable.',pdLoadSnapshot));
  if(_pd.reg.state==='error'){root.appendChild(_pdAlert('The Project Denim registry could not be read',_pd.reg.err,pdLoadRegistry));}
  const loading=_pd.reg.state==='loading'||_pd.reg.state==='idle';
  if(loading){const s=_pdEl('div','pd-skels');for(let i=0;i<3;i++)s.appendChild(_pdEl('div','gv-skel pd-skel'));root.appendChild(s);}
  const active=_pd.reg.rows.filter(r=>r.active!==false);
  if(_pd.reg.state==='ok'){
    if(_pd.reg.fromCache)root.appendChild(_pdEl('div','pd-note','Showing this device\'s saved copy of the registry (no server answer).'));
    const byId={};(_pd.cat.products||[]).forEach(p=>{byId[p.productId]=p;});
    const catOk=_pd.cat.state==='ok';
    const found=active.map(r=>byId[String(r.productId)]).filter(Boolean);
    const stock=_pd.snap.state==='ok'?_pd.snap.stock:null;
    const sm=pdSummary(active.length,found,catOk?stock:null);
    const tiles=_pdEl('div','pd-tiles');
    tiles.appendChild(_pdTile(active.length,'Products in project'));
    tiles.appendChild(_pdTile(catOk?sm.variants:null,'Variants',sm.blankSku?sm.blankSku+' with no SKU':''));
    tiles.appendChild(_pdTile(catOk&&stock?sm.units:null,'Units in stock',catOk&&stock&&sm.oversold?sm.oversold+' oversold variant(s) not counted':''));
    tiles.appendChild(_pdTile(catOk&&stock?sm.outOfStock:null,'Products out of stock'));
    root.appendChild(tiles);
    if(_pd.cat.state==='error')root.appendChild(_pdAlert('The Shopify catalog could not be read',_pd.cat.err+' Stock per size is not shown.',pdLoadCatalog));
    if(!active.length&&!loading)root.appendChild(_pdEl('div','empty','No products are in Project Denim yet. Use "Import from Shopify" to add Babar\'s denim.'));
    const grid=_pdEl('div','pd-grid');
    active.sort((a,b)=>(a.title<b.title?-1:1)).forEach(r=>grid.appendChild(_pdProductCard(r,catOk?(byId[String(r.productId)]||null):undefined,stock)));
    root.appendChild(grid);
  }
  if(_pd.importOpen)root.appendChild(_pdImportPanel());
  const strip=_pdEl('div','pd-stages');
  strip.appendChild(_pdEl('span','pd-stages-l','Coming next:'));
  PD_STAGES.forEach(s=>strip.appendChild(_pdEl('span','pd-stage',s)));
  root.appendChild(strip);
  return root;
}
function _pdPaint(){
  if(typeof currentPage!=='undefined'&&currentPage!=='project-denim')return;
  const m=document.getElementById('main-content');if(!m)return;
  if(!pdCanSee())return;
  while(m.firstChild)m.removeChild(m.firstChild);
  m.appendChild(_pdBuild());
}
function pdRenderPage(id){
  const m=document.getElementById('main-content');if(!m)return;
  if(!pdCanSee()){
    while(m.firstChild)m.removeChild(m.firstChild);
    m.appendChild(_pdEl('div','empty','Project Denim is restricted to Afnan, Ammar and Mustafa.'));
    return;
  }
  _pdPaint(); // first paint is synchronous: skeletons, nothing waits on the network
  if(_pd.reg.state==='idle'||_pd.reg.state==='error')pdLoadRegistry();
  if(_pd.cat.state==='idle'||_pd.cat.state==='error')pdLoadCatalog();
  if(_pd.snap.state==='idle'||_pd.snap.state==='error')pdLoadSnapshot();
}
