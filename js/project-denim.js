/* ─────────────────────────────────────────────────────────────────────────
   Project Denim - Stage 1 (Dec 2026). Babar Enterprise supplies denim on consignment (revenue share); this stage is the
   page that imports Babar's active denim from the Shopify copy and shows live stock. Later stages (tracking, returns,
   payments, statement) attach by Shopify product id: project_denim_products/{productId} is the registry, and every
   later document should carry the same productId (and the variant's Shopify id / SKU).

   Stage 2 (Dec 2026) adds a derived, read-only parcel tracking board (orders containing Babar products joined to PostEx); it writes nothing.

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
const PD_STAGES=['Returns','Payments','Share statement'];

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

/* ── Stage 2: parcel tracking (derived, read-only; nothing here writes) ─────────────────────────────────────────────
   One PARCEL = one Shopify order that contains at least one Babar line. Sources (all read by any signed-in user, verified in firestore.rules):
     shopify_line_items  - written by shopify-order-sync / backfill: order_id, sku, product_title, color, size, quantity, price, order_created_at,
                           financial_status, cancelled_at, refunded_quantity. It carries NO product_id / variant_id.
     shopify_orders/{order_id} - order_number, created_at, cancelled_at, fulfillment_status, financial_status, line_item_count, total_price. The order document is written ONCE (existing orders are skipped by the sync) and only the refund / cancel / financial fields are refreshed later, so fulfillment_status is the value at first sync and is never used to say a parcel was or was not shipped.
     postex_orders - orderRefNumber ("#<order_number>"; "#<n>_<k>" for a re-sent / split parcel), trackingNumber, status, orderDeliveryDate, cod.
   MATCHING RULE (a line to a registry product), first hit wins, and how it matched is kept on the line:
     1 sku   - the line's SKU equals a SKU of a registry product's variant in the catalog copy (GD016-30).
     2 code  - the SKU's code before the dash (GD016) is the code of exactly one registry product.
     3 title - the normalised product_title (pdNormTitle: case, pipe / dash differences ignored) equals a registry product's catalog or registry title.
   A line the queries returned that matches none is counted as "unmatched" and shown, never dropped. */
const PD_PX_MAP={ // lower-case raw PostEx transactionStatus -> bucket. Raw values seen in postex_orders on 7 Dec 2026 are marked (seen).
  'booked':'dispatched','picked':'dispatched','transferred':'dispatched','in stock':'dispatched','warehouse':'dispatched','attempted':'dispatched','under verification':'dispatched','delivery under review':'dispatched', // Picked/Transferred/In Stock/Attempted/Under Verification (seen): in the courier's hands, raw status shown as the sub-label
  'delivery en-route':'out','out for delivery':'out', // Delivery En-Route (seen; there is no 'Out For Delivery' string in the live data)
  'delivered':'delivered', // (seen)
  'return':'returned','return in-transit':'returned','out for return':'returned','returned':'returned', // Return, Return In-Transit (seen)
  'unbooked':'other','cancelled':'other','expired':'other','un-assigned':'other','unassigned':'other' // Unbooked, Cancelled (seen): not dispatched
};
const PD_BUCKETS=[
  {id:'dispatched',label:'Dispatched',glyph:'▸',hint:'with the courier, not yet out for delivery (includes attempted)'},
  {id:'out',label:'Out for delivery',glyph:'➜',hint:'on its way to the customer (includes attempted)'},
  {id:'delivered',label:'Delivered',glyph:'✓',hint:'delivered'},
  {id:'returned',label:'Returned',glyph:'↩',hint:'coming back or returned to us'},
  {id:'other',label:'Not yet dispatched',glyph:'•',hint:'Unbooked or Cancelled at PostEx: not counted as dispatched'},
  {id:'unmapped',label:'Unmapped status',glyph:'?',hint:'a PostEx status this page does not know yet'},
  {id:'norecord',label:'No courier record',glyph:'–',hint:'no PostEx record for this order'}
];
const PD_PX_PAGE=100,PD_STALE_MS=5*60000;
function pdSkuNorm(s){return String(s==null?'':s).replace(/\s+/g,'').toUpperCase();}
function pdSkuCode(s){const n=pdSkuNorm(s);const m=/^(GD\d{3})/.exec(n);return m?m[1]:'';}
function pdPxBucket(raw){
  const k=String(raw==null?'':raw).trim().toLowerCase().replace(/\s+/g,' ');
  if(!k)return'unmapped';
  return Object.prototype.hasOwnProperty.call(PD_PX_MAP,k)?PD_PX_MAP[k]:'unmapped';
}
// "#221384" -> {n:'221384',suffix:false}; "#221384_1" -> {n:'221384',suffix:true}; anything else (EX123, PR ..., bare digits) -> null.
function pdParseRef(ref){
  const m=/^#(\d+)((?:_\d+)*)$/.exec(String(ref==null?'':ref).trim());
  return m?{n:m[1],suffix:!!m[2]}:null;
}
function pdRefCandidates(n){return['#'+n,'#'+n+'_1','#'+n+'_2'];}
function pdDay(s){const m=/^(\d{4}-\d{2}-\d{2})/.exec(String(s==null?'':s));return m?m[1]:'';}
function pdDayText(d){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d||''));
  return m?parseInt(m[3],10)+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][parseInt(m[2],10)-1]+' '+m[1]:'';
}
function pdMs(s){const t=Date.parse(String(s||''));return isNaN(t)?0:t;}
// The registry products as the matcher sees them. regRows = active registry rows, byId = grouped catalog products by id (may lack a row's product).
function pdMatchCtx(regRows,byId){
  const ctx={products:[],skuTo:{},codeTo:{},codeDup:{},titleTo:{},titleDup:{},noGdTitles:[]};
  (regRows||[]).forEach(r=>{
    const pid=String(r.productId),prod=byId&&byId[pid];
    const title=(prod&&prod.title)||r.title||pid;
    const p={productId:pid,title,codes:[]};
    if(prod)prod.variants.forEach(v=>{
      const s=pdSkuNorm(v.sku);if(s)ctx.skuTo[s]=pid;
      const c=pdSkuCode(v.sku);if(c&&p.codes.indexOf(c)<0)p.codes.push(c);
    });
    p.codes.forEach(c=>{if(ctx.codeTo[c]&&ctx.codeTo[c]!==pid)ctx.codeDup[c]=true;ctx.codeTo[c]=pid;});
    [title,r.title].forEach(t=>{const k=pdNormTitle(t);if(!k)return;if(ctx.titleTo[k]&&ctx.titleTo[k]!==pid)ctx.titleDup[k]=true;else ctx.titleTo[k]=pid;});
    if(!p.codes.length)ctx.noGdTitles.push(title);
    ctx.products.push(p);
  });
  Object.keys(ctx.codeDup).forEach(c=>{delete ctx.codeTo[c];});
  Object.keys(ctx.titleDup).forEach(k=>{delete ctx.titleTo[k];});
  const nums=[];Object.keys(ctx.codeTo).concat(Object.keys(ctx.codeDup)).forEach(c=>nums.push(parseInt(c.slice(2),10)));
  if(nums.length){const lo=Math.min.apply(null,nums),hi=Math.max.apply(null,nums);ctx.skuLo='GD'+String(lo).padStart(3,'0');ctx.skuHi='GD'+String(hi).padStart(3,'0')+'~';}
  return ctx;
}
function pdMatchLine(l,ctx){
  const sku=pdSkuNorm(l&&l.sku);
  if(sku&&Object.prototype.hasOwnProperty.call(ctx.skuTo,sku))return{pid:ctx.skuTo[sku],how:'sku'};
  const code=pdSkuCode(sku);
  if(code&&Object.prototype.hasOwnProperty.call(ctx.codeTo,code))return{pid:ctx.codeTo[code],how:'code'};
  const tk=pdNormTitle(l&&l.product_title);
  if(tk&&Object.prototype.hasOwnProperty.call(ctx.titleTo,tk))return{pid:ctx.titleTo[tk],how:'title'};
  return null;
}
function pdItemSize(l){return String(l.size||l.color||'').trim();}
// px = { 'orderNumber': [postex docs] }. The primary record is an exact "#n" one (latest booked), else the latest "#n_k".
function pdPickPrimary(recs,skus){
  if(!recs||!recs.length)return null;
  const isCan=r=>pdPxBucket(r.status)==='other'&&/cancel/i.test(String(r.status||''));
  // a Cancelled doc beside a live one is a stale booking (a re-booked order): ignore it
  let c=recs.filter(r=>!isCan(r));if(!c.length)c=recs;
  // postex_orders.orderDetail reads '<title> (SKU), Qty=n': prefer the parcel that carries this order's Babar SKU (a split parcel is "#n_2")
  const has=r=>{const t=String(r.orderDetail||'').toUpperCase();return(skus||[]).some(s=>t.indexOf('('+s+')')>-1);};
  const rank=r=>{const p=pdParseRef(r.orderRefNumber);return[has(r)?1:0,p&&!p.suffix?1:0,pdMs(r.transactionDate)];};
  return c.slice().sort((a,b)=>{const x=rank(a),y=rank(b);return(y[0]-x[0])||(y[1]-x[1])||(y[2]-x[2]);})[0];
}
// lines: matched lines ({order_id,...,pid,how}); orders: {orderId:data|null}; px: {orderNumber:[docs]}; pxFrom: earliest PostEx day found ('' unknown).
function pdBuildParcels(o){
  const ctx=o.ctx,titleOf={};ctx.products.forEach(p=>{titleOf[p.productId]=p.title;});
  const byOrder={},ids=[];
  (o.lines||[]).forEach(l=>{const k=String(l.order_id);if(!byOrder[k]){byOrder[k]=[];ids.push(k);}byOrder[k].push(l);});
  const st={parcels:0,babarLines:0,counts:{},cod:{},lines:{},noRecord:{before:0,none:0},cancelled:{orders:0,lines:0},orderMissing:{orders:0,lines:0},
    rawOther:{},rawUnmapped:{},earliestOrder:'',mixed:0,multiCn:0};
  PD_BUCKETS.forEach(b=>{st.counts[b.id]=0;st.cod[b.id]=0;st.lines[b.id]=0;});
  const parcels=[];
  ids.forEach(id=>{
    const ls=byOrder[id],od=(o.orders||{})[id];
    if(!od){st.orderMissing.orders++;st.orderMissing.lines+=ls.length;return;}
    if(od.cancelled_at||String(od.financial_status||'').toLowerCase()==='voided'){st.cancelled.orders++;st.cancelled.lines+=ls.length;return;}
    const num=String(od.order_number==null?'':od.order_number),day=pdDay(od.created_at);
    const recs=(o.px||{})[num]||[];
    const px=pdPickPrimary(recs,ls.map(l=>pdSkuNorm(l.sku)).filter(Boolean));
    const items=ls.map(l=>({title:titleOf[l.pid]||String(l.product_title||''),size:pdItemSize(l),qty:Number(l.quantity)||0,price:Number(l.price)||0,sku:String(l.sku||''),
      how:l.how,refunded:Number(l.refunded_quantity)||0})).sort((a,b)=>(a.title<b.title?-1:a.title>b.title?1:pdSizeCompare(a.size,b.size)));
    const p={orderId:id,orderNumber:num,day,createdMs:pdMs(od.created_at),fulfillment:od.fulfillment_status||'',financial:String(od.financial_status||''),
      total:Number(od.total_price)||0,items,babarLines:ls.length,babarQty:items.reduce((s,i)=>s+i.qty,0),babarSubtotal:items.reduce((s,i)=>s+i.qty*i.price,0),
      orderLines:Number(od.line_item_count)||ls.length,mixed:(Number(od.line_item_count)||0)>ls.length,
      cn:'',raw:'',bucket:'norecord',sub:'',deliveryDay:'',cod:null,otherCns:Math.max(0,recs.length-1),pxDay:'',pxRef:''};
    if(px){
      p.cn=String(px.trackingNumber||'');p.raw=String(px.status||'');p.bucket=pdPxBucket(px.status);p.deliveryDay=pdDay(px.orderDeliveryDate);
      p.cod=typeof px.cod==='number'&&isFinite(px.cod)?px.cod:null;p.pxDay=pdDay(px.transactionDate);p.pxRef=String(px.orderRefNumber||'');
      if(p.bucket==='other')st.rawOther[p.raw||'(blank)']=(st.rawOther[p.raw||'(blank)']||0)+1;
      if(p.bucket==='unmapped')st.rawUnmapped[p.raw||'(blank)']=(st.rawUnmapped[p.raw||'(blank)']||0)+1;
    }else{
      p.sub=(o.pxFrom&&day&&day<o.pxFrom)?'before':'none';
      st.noRecord[p.sub]++;
    }
    st.parcels++;st.babarLines+=ls.length;st.counts[p.bucket]++;st.lines[p.bucket]+=ls.length;
    if(p.cod!=null)st.cod[p.bucket]+=p.cod;
    if(p.mixed)st.mixed++;if(p.otherCns)st.multiCn++;
    if(day&&(!st.earliestOrder||day<st.earliestOrder))st.earliestOrder=day;
    parcels.push(p);
  });
  parcels.sort((a,b)=>b.createdMs-a.createdMs||(a.orderNumber<b.orderNumber?1:-1));
  return{parcels,stats:st};
}
// text/status/date filters; sort 'new' | 'old' | 'cod'
function pdFilterParcels(parcels,f){
  const q=String(f.q||'').trim().toLowerCase(),nq=q?pdNormTitle(q):'';
  let out=parcels.filter(p=>{
    if(f.status&&p.bucket!==f.status)return false;
    if(f.from&&(!p.day||p.day<f.from))return false;
    if(f.to&&(!p.day||p.day>f.to))return false;
    if(f.mixed&&!p.mixed)return false;
    if(q){
      const hay=[p.orderNumber,'#'+p.orderNumber,p.cn,p.raw].concat(p.items.map(i=>i.title+' '+i.size+' '+i.sku)).join(' ').toLowerCase();
      if(hay.indexOf(q)<0&&!(nq&&p.items.some(i=>pdNormTitle(i.title).indexOf(nq)>-1)))return false;
    }
    return true;
  });
  if(f.sort==='old')out=out.slice().sort((a,b)=>a.createdMs-b.createdMs);
  else if(f.sort==='cod')out=out.slice().sort((a,b)=>(b.cod||0)-(a.cod||0)||b.createdMs-a.createdMs);
  return out;
}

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
  _pdMaybeParcels();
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
  _pdMaybeParcels();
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
function pdReload(){_pdPar.state='idle';_pdPar.gen++;pdLoadRegistry();pdLoadCatalog();pdLoadSnapshot();}
/* ── parcel loaders (never reject; any failed collection read = a named error, never a partial or empty board) ─── */
let _pdPar={state:'idle',err:'',errCol:'',prog:null,data:null,at:0,sig:'',reads:null,gen:0};
let _pdPf={status:'',from:'',to:'',q:'',sort:'new',mixed:false,limit:PD_PX_PAGE};
let _pdView='parcels',_pdOpenParcel='';
function _pdChunk(a,n){const o=[];for(let i=0;i<a.length;i+=n)o.push(a.slice(i,i+n));return o;}
async function _pdPool(items,n,fn){
  let i=0;const run=async()=>{while(i<items.length){const k=i++;await fn(items[k],k);}};
  const ws=[];for(let w=0;w<Math.min(n,items.length);w++)ws.push(run());
  await Promise.all(ws);
}
async function _pdRetry(fn){try{return await fn();}catch(e){if(e&&e.code==='permission-denied')throw e;return await fn();}}
function _pdParProg(phase,done,total){_pdPar.prog={phase,done,total};_pdPaintProgress();}
function _pdParSig(){return _pd.reg.rows.filter(r=>r.active!==false).map(r=>String(r.productId)).sort().join(',');}
// Reads one page-visit of parcels. Cost: Q1 sku range + Q2 blank-SKU lines + one doc per order + postex matches + 2 single-doc meta reads.
async function pdLoadParcels(){
  if(!pdCanSee())return;
  if(_pd.reg.state!=='ok'||_pd.cat.state!=='ok')return;
  const gen=++_pdPar.gen,sig=_pdParSig();
  const active=_pd.reg.rows.filter(r=>r.active!==false);
  if(!active.length){_pdPar={state:'ok',err:'',errCol:'',prog:null,data:{parcels:[],stats:null,unmatched:{lines:0,bySku:{}},reads:{lines:0,orders:0,px:0,meta:0},pxFrom:'',shopFrom:'',empty:true},at:Date.now(),sig,reads:null,gen};_pdPaint();return;}
  _pdPar.state='loading';_pdPar.err='';_pdPar.errCol='';_pdPar.sig=sig;_pdPar.gen=gen;_pdParProg('Reading Babar order lines',0,0);_pdPaint();
  const reads={lines:0,orders:0,px:0,meta:0};let col='shopify_line_items';
  const cur=()=>_pdPar.gen===gen;
  try{
    const byId={};(_pd.cat.products||[]).forEach(p=>{byId[p.productId]=p;});
    const ctx=pdMatchCtx(active,byId);
    // 1) the line items: a sku range over the registry's GD codes (single field, automatic index) + the blank-SKU lines (matched by title below)
    const L=collection(db,'shopify_line_items'),all={},queries=[];
    if(ctx.skuLo)queries.push(query(L,where('sku','>=',ctx.skuLo),where('sku','<',ctx.skuHi)));
    queries.push(query(L,where('sku','==','')));
    _pdChunk(ctx.noGdTitles,30).forEach(ch=>queries.push(query(L,where('product_title','in',ch))));
    let qi=0;
    for(const q of queries){
      const snap=await _pdRace(_pdRetry(()=>getDocs(q)),PD_READ_MS*3);
      snap.forEach(d=>{reads.lines++;all[d.id]=Object.assign({},d.data(),{_id:d.id});});
      qi++;_pdParProg('Reading Babar order lines',qi,queries.length);
    }
    if(!cur())return;
    const matched=[],unmatched={lines:0,bySku:{}};let ignored=0;
    Object.keys(all).forEach(k=>{
      const l=all[k],m=pdMatchLine(l,ctx);
      if(m){matched.push(Object.assign(l,m));return;}
      const sk=pdSkuNorm(l.sku),inRange=!!ctx.skuLo&&sk>=ctx.skuLo&&sk<ctx.skuHi;
      if(inRange){unmatched.lines++;const c=pdSkuCode(l.sku)||pdSkuNorm(l.sku)||'(no SKU)';unmatched.bySku[c]=(unmatched.bySku[c]||0)+1;}else ignored++;
    });
    // 2) one order document per distinct order (doc id = the Shopify order id)
    col='shopify_orders';
    const ids=[];const seen={};matched.forEach(l=>{const k=String(l.order_id);if(!seen[k]){seen[k]=1;ids.push(k);}});
    const orders={};let done=0;
    _pdParProg('Reading orders',0,ids.length);
    await _pdPool(ids,16,async id=>{
      const s=await _pdRace(_pdRetry(()=>getDoc(doc(db,'shopify_orders',id))),PD_READ_MS);
      reads.orders++;orders[id]=s.exists()?s.data():null;done++;
      if(done%25===0||done===ids.length)_pdParProg('Reading orders',done,ids.length);
    });
    if(!cur())return;
    // 3) the courier records, by orderRefNumber ("#n", "#n_1", "#n_2"), 30 values per query
    col='postex_orders';
    const nums=[];const ns={};ids.forEach(id=>{const o=orders[id];if(o&&!o.cancelled_at&&o.order_number!=null){const n=String(o.order_number);if(!ns[n]){ns[n]=1;nums.push(n);}}});
    const refs=[];nums.forEach(n=>pdRefCandidates(n).forEach(r=>refs.push(r)));
    const chunks=_pdChunk(refs,30),px={};done=0;
    _pdParProg('Reading courier records',0,chunks.length);
    await _pdPool(chunks,6,async ch=>{
      const snap=await _pdRace(_pdRetry(()=>getDocs(query(collection(db,'postex_orders'),where('orderRefNumber','in',ch)))),PD_READ_MS*2);
      snap.forEach(d=>{reads.px++;const x=d.data(),p=pdParseRef(x&&x.orderRefNumber);if(!p)return;(px[p.n]=px[p.n]||[]).push(Object.assign({},x,{trackingNumber:x.trackingNumber||d.id}));});
      done++;_pdParProg('Reading courier records',done,chunks.length);
    });
    if(!cur())return;
    // 4) where the histories start: the earliest PostEx booking and the earliest synced Shopify order (one document each)
    let pxFrom='',shopFrom='';
    const e1=await _pdRace(_pdRetry(()=>getDocs(query(collection(db,'postex_orders'),orderBy('transactionDate','asc'),limit(1)))),PD_READ_MS);
    e1.forEach(d=>{reads.meta++;pxFrom=pdDay(d.data().transactionDate);});
    col='shopify_orders';
    const e2=await _pdRace(_pdRetry(()=>getDocs(query(collection(db,'shopify_orders'),orderBy('created_at','asc'),limit(1)))),PD_READ_MS);
    e2.forEach(d=>{reads.meta++;shopFrom=pdDay(d.data().created_at);});
    if(!cur())return;
    const built=pdBuildParcels({ctx,lines:matched,orders,px,pxFrom});
    _pdPar={state:'ok',err:'',errCol:'',prog:null,data:{parcels:built.parcels,stats:built.stats,unmatched,ignored,reads,pxFrom,shopFrom,fetched:Object.keys(all).length,matchedLines:matched.length},at:Date.now(),sig,reads,gen};
  }catch(e){
    if(!cur())return;
    _pdPar={state:'error',err:pdErrText(col,e),errCol:col,prog:null,data:null,at:0,sig,reads,gen};
  }
  _pdPaint();
  if(_pdPar.state==='ok'&&_pdPar.sig!==_pdParSig())_pdMaybeParcels();
}
function _pdMaybeParcels(force){
  if(!pdCanSee()||_pd.reg.state!=='ok'||_pd.cat.state!=='ok')return;
  if(_pdPar.state==='loading'&&!force)return;
  const stale=_pdPar.state==='ok'&&(Date.now()-_pdPar.at>PD_STALE_MS||_pdPar.sig!==_pdParSig());
  if(force||_pdPar.state==='idle'||_pdPar.state==='error'||stale)pdLoadParcels();
}
function pdSetView(v){_pdView=v==='stock'?'stock':'parcels';_pdPaint();}
function pdSetFilter(k,v){
  if(k==='mixed')_pdPf.mixed=!!v;else _pdPf[k]=String(v==null?'':v);
  _pdPf.limit=PD_PX_PAGE;
  if(k==='status'||k==='sort'||k==='mixed'||k==='from'||k==='to'||k==='q')_pdRepaintList();
}
function pdClearFilters(){_pdPf={status:'',from:'',to:'',q:'',sort:'new',mixed:false,limit:PD_PX_PAGE};_pdPaint();}
function pdShowMore(){_pdPf.limit+=PD_PX_PAGE;_pdRepaintList();}
function pdToggleParcel(id){_pdOpenParcel=_pdOpenParcel===String(id)?'':String(id);_pdRepaintList();}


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
/* ── Stage 2 rendering (createElement + textContent only) ─────────────────────────────────────────────────────── */
function _pdPaintProgress(){
  const n=typeof document!=='undefined'&&document.getElementById?document.getElementById('pd-prog'):null;
  if(n&&_pdPar.prog)n.textContent=_pdProgText();
}
function _pdProgText(){const p=_pdPar.prog;if(!p)return'Reading…';return p.phase+(p.total?' ('+p.done+' of '+p.total+')':'…');}
function _pdBucketOf(id){return PD_BUCKETS.filter(b=>b.id===id)[0]||PD_BUCKETS[PD_BUCKETS.length-1];}
function _pdChip(p){
  const b=_pdBucketOf(p.bucket);
  const c=_pdEl('span','pd-chip pd-chip-'+b.id);
  c.appendChild(_pdEl('span','pd-chip-g',b.glyph));
  let label=b.label;
  if(p.bucket==='norecord')label=p.sub==='before'?'No courier record - before PostEx history starts':'No PostEx record yet';
  c.appendChild(_pdEl('span','pd-chip-t',label));
  return c;
}
function _pdTileBtn(b,n,cod,on,onClick,sub){
  const t=_pdEl('button','pd-tile pd-tile-btn pd-st-'+b.id+(on?' on':''));t.setAttribute('type','button');t.setAttribute('aria-pressed',on?'true':'false');
  const top=_pdEl('div','pd-tile-top');top.appendChild(_pdEl('span','pd-chip-g',b.glyph));top.appendChild(_pdEl('span','pd-tile-l',b.label));t.appendChild(top);
  t.appendChild(_pdEl('div','pd-tile-n',n));
  if(b.id!=='norecord')t.appendChild(_pdEl('div','pd-tile-s','COD '+pdMoney(cod)));
  else if(sub)t.appendChild(_pdEl('div','pd-tile-s',sub));
  t.addEventListener('click',onClick);
  return t;
}
function _pdItemsText(p){return p.items.map(i=>i.title+' · '+(i.size||'?')+' × '+i.qty).join('; ');}
function _pdDetailNode(p){
  const d=_pdEl('div','pd-pdetail');
  const kv=(k,v)=>{const r=_pdEl('div','pd-kv');r.appendChild(_pdEl('span','pd-k',k));r.appendChild(_pdEl('span','pd-v',v===''||v==null?'-':v));d.appendChild(r);};
  kv('Shopify order','#'+p.orderNumber+(p.day?' · '+pdDayText(p.day):''));
  kv('Shopify status at first sync (not updated later)',(p.fulfillment?'fulfilled: '+p.fulfillment:'not fulfilled')+(p.financial?' · payment: '+p.financial:''));
  kv('Courier CN',p.cn||'none');
  kv('Status on this page',_pdBucketOf(p.bucket).label);
  kv('Raw PostEx status',p.raw||(p.bucket==='norecord'?'no PostEx record':'blank'));
  kv('PostEx booked',p.pxDay?pdDayText(p.pxDay):'');
  kv('Delivered on',p.bucket==='delivered'?(p.deliveryDay?pdDayText(p.deliveryDay):'delivery date not recorded'):(p.deliveryDay?pdDayText(p.deliveryDay)+' (PostEx date field; the parcel is not marked delivered)':'not delivered'));
  kv('COD (whole parcel)',p.cod==null?(p.bucket==='norecord'?'unknown - no courier record':'not recorded'):pdMoney(p.cod));
  if(p.otherCns)kv('Other CNs for this order',String(p.otherCns)+' (this page shows the main one)');
  const t=_pdEl('div','pd-pitems');
  p.items.forEach(i=>{
    const r=_pdEl('div','pd-pitem');
    r.appendChild(_pdEl('span','pd-pitem-t',i.title));
    r.appendChild(_pdEl('span','pd-pitem-m',(i.size?'size '+i.size:'size ?')+' × '+i.qty+' · '+pdMoney(i.price)+(i.refunded?' · refunded '+i.refunded:'')));
    t.appendChild(r);
  });
  d.appendChild(t);
  d.appendChild(_pdEl('div','pd-note','Babar lines in this order: '+p.babarQty+' piece'+(p.babarQty===1?'':'s')+' · '+pdMoney(p.babarSubtotal)+' at list price.'+
    (p.mixed?' This is a MIXED parcel: the order has '+(p.orderLines-p.babarLines)+' other line(s), and the COD above is for the whole parcel, not for Babar\'s lines alone.':'')));
  return d;
}
function _pdParcelRow(p){
  const open=_pdOpenParcel===p.orderId;
  const li=_pdEl('li','pd-prow'+(open?' open':''));
  const b=_pdEl('button','pd-prow-btn');b.setAttribute('type','button');b.setAttribute('aria-expanded',open?'true':'false');
  const a=_pdEl('div','pd-pr-a');a.appendChild(_pdEl('span','pd-pr-no','#'+p.orderNumber));a.appendChild(_pdEl('span','pd-pr-sub',pdDayText(p.day)));b.appendChild(a);
  const c=_pdEl('div','pd-pr-b');c.appendChild(_pdEl('span','pd-pr-cn',p.cn?'CN '+p.cn:'no CN'));
  c.appendChild(_pdEl('span','pd-pr-sub',p.bucket==='delivered'&&p.deliveryDay?'delivered '+pdDayText(p.deliveryDay):(p.raw?'PostEx: '+p.raw:'')));b.appendChild(c);
  const s=_pdEl('div','pd-pr-c');s.appendChild(_pdChip(p));b.appendChild(s);
  const m=_pdEl('div','pd-pr-d');m.appendChild(_pdEl('span','pd-pr-cod',p.cod==null?'COD -':'COD '+pdMoney(p.cod)));
  m.appendChild(_pdEl('span','pd-pr-sub',p.mixed?'whole parcel (mixed)':'whole parcel'));b.appendChild(m);
  const it=_pdEl('div','pd-pr-e');it.appendChild(_pdEl('span','pd-pr-items',_pdItemsText(p)));
  if(p.mixed)it.appendChild(_pdEl('span','pd-badge warn','Mixed: Babar '+pdMoney(p.babarSubtotal)));
  b.appendChild(it);
  b.addEventListener('click',()=>pdToggleParcel(p.orderId));
  li.appendChild(b);
  if(open)li.appendChild(_pdDetailNode(p));
  return li;
}
function _pdListContent(){
  const box=_pdEl('div','pd-plist-in');
  const d=_pdPar.data;if(!d||!d.parcels)return box;
  const f=pdFilterParcels(d.parcels,_pdPf);
  let cod=0;f.forEach(p=>{if(p.cod!=null)cod+=p.cod;});
  box.appendChild(_pdEl('div','pd-count','Showing '+Math.min(f.length,_pdPf.limit)+' of '+f.length+' parcels'+(f.length!==d.parcels.length?' (filtered from '+d.parcels.length+')':'')+' · COD in view '+pdMoney(cod)+' (whole parcels)'));
  if(!f.length){box.appendChild(_pdEl('div','empty',d.parcels.length?'No parcels match these filters.':'No Babar parcels were found in the orders read.'));return box;}
  const ul=_pdEl('ul','pd-plist-ul');
  f.slice(0,_pdPf.limit).forEach(p=>ul.appendChild(_pdParcelRow(p)));
  box.appendChild(ul);
  if(f.length>_pdPf.limit)box.appendChild(_pdBtn('Show more ('+(f.length-_pdPf.limit)+' left)','',pdShowMore));
  return box;
}
function _pdRepaintList(){
  const h=typeof document!=='undefined'&&document.getElementById?document.getElementById('pd-plist'):null;
  if(!h){_pdPaint();return;}
  while(h.firstChild)h.removeChild(h.firstChild);
  h.appendChild(_pdListContent());
  // status tiles and the active state of filters follow
  const T=document.getElementById('pd-ptiles');
  if(T){while(T.firstChild)T.removeChild(T.firstChild);_pdTilesInto(T);}
}
function _pdTilesInto(T){
  const d=_pdPar.data;if(!d||!d.stats)return;
  const s=d.stats;
  PD_BUCKETS.forEach(b=>{
    if(b.id==='unmapped'&&!s.counts.unmapped)return;
    T.appendChild(_pdTileBtn(b,s.counts[b.id],s.cod[b.id],_pdPf.status===b.id,()=>{pdSetFilter('status',_pdPf.status===b.id?'':b.id);const sel=document.getElementById('pd-f-status');if(sel)sel.value=_pdPf.status;},b.id==='norecord'?s.noRecord.none+' not on PostEx yet · '+s.noRecord.before+' before PostEx history':''));
  });
}
function _pdFilterBar(){
  const bar=_pdEl('div','pd-filters');
  const fld=(label,node)=>{const w=_pdEl('label','pd-f');w.appendChild(_pdEl('span','pd-f-l',label));w.appendChild(node);return w;};
  const sel=document.createElement('select');sel.id='pd-f-status';sel.className='pd-in';
  const opts=[['','All statuses']].concat(PD_BUCKETS.map(b=>[b.id,b.label]));
  opts.forEach(o=>{const op=document.createElement('option');op.setAttribute('value',o[0]);op.textContent=o[1];if(_pdPf.status===o[0])op.setAttribute('selected','');sel.appendChild(op);});
  sel.value=_pdPf.status;sel.addEventListener('change',()=>pdSetFilter('status',sel.value));
  bar.appendChild(fld('Status',sel));
  const dt=(k,l)=>{const i=document.createElement('input');i.setAttribute('type','date');i.className='pd-in';i.id='pd-f-'+k;i.value=_pdPf[k];i.addEventListener('change',()=>pdSetFilter(k,i.value));bar.appendChild(fld(l,i));};
  dt('from','Order date from');dt('to','to');
  const q=document.createElement('input');q.setAttribute('type','search');q.className='pd-in';q.id='pd-f-q';q.setAttribute('placeholder','Order #, CN, product');q.setAttribute('autocomplete','off');q.value=_pdPf.q;
  let t=null;q.addEventListener('input',()=>{clearTimeout(t);t=setTimeout(()=>pdSetFilter('q',q.value),180);});
  bar.appendChild(fld('Search',q));
  const so=document.createElement('select');so.className='pd-in';so.id='pd-f-sort';
  [['new','Newest first'],['old','Oldest first'],['cod','COD high to low']].forEach(o=>{const op=document.createElement('option');op.setAttribute('value',o[0]);op.textContent=o[1];if(_pdPf.sort===o[0])op.setAttribute('selected','');so.appendChild(op);});
  so.value=_pdPf.sort;so.addEventListener('change',()=>pdSetFilter('sort',so.value));
  bar.appendChild(fld('Sort',so));
  const mx=_pdEl('label','pd-f pd-f-chk');const cb=document.createElement('input');cb.setAttribute('type','checkbox');cb.id='pd-f-mixed';cb.checked=!!_pdPf.mixed;
  cb.addEventListener('change',()=>pdSetFilter('mixed',cb.checked));mx.appendChild(cb);mx.appendChild(_pdEl('span','','Mixed parcels only'));bar.appendChild(mx);
  bar.appendChild(_pdBtn('Clear filters','',pdClearFilters));
  return bar;
}
function _pdReconNode(d){
  const s=d.stats,u=d.unmatched;
  const box=_pdEl('details','pd-recon');box.appendChild(_pdEl('summary','','About this data and check the numbers'));
  const inParcels=s.babarLines,cancelled=s.cancelled.lines,missing=s.orderMissing.lines,unm=u.lines;
  const sum=PD_BUCKETS.reduce((n,b)=>n+s.counts[b.id],0);
  box.appendChild(_pdEl('p','pd-note','COD is the whole-parcel amount on PostEx\'s record. Under Not yet dispatched (Unbooked, Cancelled) nothing was collected, so that figure is not money due. Orders before PostEx history starts show "No courier record - before PostEx history starts".'));
  if(s.multiCn)box.appendChild(_pdEl('p','pd-note',s.multiCn+' order(s) have more than one CN (a re-sent or split parcel); the main one is shown.'));
  box.appendChild(_pdEl('p','pd-note','Parcels: '+sum+' = '+PD_BUCKETS.filter(b=>s.counts[b.id]).map(b=>s.counts[b.id]+' '+b.label.toLowerCase()).join(' + ')+'.'));
  box.appendChild(_pdEl('p','pd-note','Order lines read from Shopify that look like Babar: '+(inParcels+cancelled+missing+unm)+' = '+inParcels+' in the parcels above + '+cancelled+' on '+s.cancelled.orders+' cancelled order(s) (left out) + '+missing+' whose order record was not found + '+unm+' that match no project product.'));
  const ks=Object.keys(u.bySku);
  if(ks.length)box.appendChild(_pdEl('p','pd-note','Could not match to a project product: '+ks.sort().map(k=>k+' ('+u.bySku[k]+')').join(', ')+'. These are in the GD code range but not in Project Denim (for example a product that is not on Babar\'s list).'));
  if(d.ignored)box.appendChild(_pdEl('p','pd-note',d.ignored+' other line(s) read by the blank-SKU query are not Babar products and are ignored.'));
  box.appendChild(_pdEl('p','pd-note','Read '+d.reads.lines+' order-line, '+d.reads.orders+' order, '+d.reads.px+' courier and '+d.reads.meta+' history-start documents for this view. Matching: SKU, then GD code, then product title.'));
  const un=Object.keys(s.rawUnmapped);
  if(un.length)box.appendChild(_pdEl('p','pd-note pd-warn','PostEx statuses this page does not know (shown as "Unmapped status"): '+un.map(k=>k+' ('+s.rawUnmapped[k]+')').join(', ')+'.'));
  const ot=Object.keys(s.rawOther);
  if(ot.length)box.appendChild(_pdEl('p','pd-note','"Not yet dispatched" is made of: '+ot.map(k=>k+' ('+s.rawOther[k]+')').join(', ')+'.'));
  return box;
}
function _pdParcelsSection(){
  const sec=_pdEl('section','pd-panel pd-parcels');
  sec.appendChild(_pdEl('h2','pd-h2','Parcels'));
  if(_pd.reg.state==='loading'||_pd.reg.state==='idle'||_pd.cat.state==='loading'||_pd.cat.state==='idle'){
    sec.appendChild(_pdEl('div','pd-note','Waiting for the product list…'));sec.appendChild(_pdEl('div','gv-skel pd-skel'));return sec;
  }
  if(_pd.reg.state==='error'||_pd.cat.state==='error'){sec.appendChild(_pdEl('div','pd-note','Parcels need the product list and the Shopify catalog; one of them could not be read (see the alert above).'));return sec;}
  const P=_pdPar;
  if(P.state==='idle'||P.state==='loading'){
    const l=_pdEl('div','pd-loading');l.setAttribute('role','status');
    l.appendChild(_pdEl('strong','',"Loading Babar's parcels"));
    const pr=_pdEl('div','pd-prog',_pdProgText());pr.id='pd-prog';l.appendChild(pr);
    l.appendChild(_pdEl('div','pd-note','Order lines, then orders, then courier records. The product list and stock are on the Stock tab and are already loaded.'));
    sec.appendChild(l);sec.appendChild(_pdEl('div','gv-skel pd-skel'));return sec;
  }
  if(P.state==='error'){sec.appendChild(_pdAlert('Parcels could not be read',P.err+' Nothing is shown rather than a partial list.',()=>_pdMaybeParcels(true)));return sec;}
  const d=P.data;
  if(d.empty){sec.appendChild(_pdEl('div','empty','No products are in Project Denim yet, so there are no parcels to track.'));return sec;}
  sec.appendChild(_pdEl('p','pd-note','Shopify orders with Babar products, joined to PostEx by order number. Orders synced from '+(d.shopFrom?pdDayText(d.shopFrom):'(unknown)')+' · PostEx records start '+(d.pxFrom?pdDayText(d.pxFrom):'(unknown)')+
    ' · earliest Babar parcel '+(d.stats.earliestOrder?pdDayText(d.stats.earliestOrder):'-')+' · read '+pdAgeWords(P.at)+'.'));
  if(d.unmatched.lines)sec.appendChild(_pdEl('div','pd-msg err',d.unmatched.lines+' order line(s) could not be matched to a project product (see "Check the numbers").'));
  const T=_pdEl('div','pd-tiles pd-ptiles');T.id='pd-ptiles';_pdTilesInto(T);sec.appendChild(T);
  sec.appendChild(_pdFilterBar());
  const L=_pdEl('div','pd-plist');L.id='pd-plist';L.appendChild(_pdListContent());sec.appendChild(L);
  sec.appendChild(_pdReconNode(d));
  return sec;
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
  const tabs=_pdEl('div','pd-tabs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Project Denim view');
  [['parcels','Parcels'],['stock','Stock and products']].forEach(t=>{const b=_pdEl('button','pd-tab'+(_pdView===t[0]?' on':''),t[1]);b.setAttribute('type','button');b.setAttribute('aria-pressed',_pdView===t[0]?'true':'false');b.addEventListener('click',()=>pdSetView(t[0]));tabs.appendChild(b);});
  root.appendChild(tabs);
  if(_pdView==='parcels')root.appendChild(_pdParcelsSection());
  if(_pd.reg.state==='ok'&&_pdView==='stock'){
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
  _pdMaybeParcels(); // a revisit re-reads parcels older than 5 minutes (or when the product list changed)
}
