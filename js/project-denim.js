/* ─────────────────────────────────────────────────────────────────────────
   Project Denim - Stage 1 (Dec 2026). Babar Enterprise supplies denim on consignment (revenue share); this stage is the
   page that imports Babar's active denim from the Shopify copy and shows live stock. Later stages (tracking, returns,
   payments, statement) attach by Shopify product id: project_denim_products/{productId} is the registry, and every
   later document should carry the same productId (and the variant's Shopify id / SKU).

   Stage 2 (Dec 2026) adds a derived, read-only parcel tracking board (orders containing Babar products joined to PostEx); it writes nothing.

   Stage 3 (Dec 2026) adds the warehouse receipt of RETURNED parcels (a Returns tab: scan or type the CN, or press Receive on a row) and a
   received / not-received marker on the board. It writes project_denim_returns/{CN} (+ an append-only events sub-collection).

   Stage 4 (Dec 2026) adds a Payments tab: per-parcel CPR numbers and a payment state, derived read-only from the PostEx documents the board already holds (no new collection, no extra read).

   Stage 5 (Dec 2026) adds a Statement tab: the monthly Babar revenue-share statement, derived read-only from the parcels above (nothing is paid or posted). Its constants live in
   project_denim_settings/main (owners write; the code defaults apply when the document is missing or unreadable).

   Everything is prefixed pd / _pd / PD_ / .pd- : classic scripts share ONE lexical scope. Built with createElement and
   textContent only (a title is somebody else's string). No browser dialogs. Nothing waits on the network before first paint.
   Audience: the people in PDV2RL_TABLE (js/pdv2-roles.js) by USERNAME (never by app role: Arfat shares Mustafa's role). Mirror: firestore.rules by email;
   tests/project-denim-roles.test.js holds the two equal.
   ───────────────────────────────────────────────────────────────────────── */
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

function _pdSessionU(){return(typeof session!=='undefined'&&session&&typeof session.u==='string')?session.u:'';}
function pdCanSee(u){return pdv2rlCan('see',u);}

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
  {id:'dispatched',label:'Dispatched',icon:'dispatched',hint:'with the courier, not yet out for delivery (includes attempted)'},
  {id:'out',label:'Out for delivery',icon:'out',hint:'on its way to the customer (includes attempted)'},
  {id:'delivered',label:'Delivered',icon:'delivered',hint:'delivered'},
  {id:'returned',label:'Returned',icon:'returns',hint:'coming back or returned to us'},
  {id:'other',label:'Not yet dispatched',icon:'other',hint:'Unbooked or Cancelled at PostEx: not counted as dispatched'},
  {id:'unmapped',label:'Unmapped status',icon:'unmapped',hint:'a PostEx status this page does not know yet'},
  {id:'norecord',label:'No courier record',icon:'norecord',hint:'no PostEx record for this order'}
];
const PD_TAB_LABELS={overview:'Overview',parcels:'Parcels',payments:'Payments',statement:'Statement',returns:'Returns',ledger:'Ledger',costs:'Costs',stock:'Stock and products',restock:'Restock',supplied:'Supplied'};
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
  const st={parcels:0,babarLines:0,counts:{},lines:{},noRecord:{before:0,none:0},cancelled:{orders:0,lines:0},orderMissing:{orders:0,lines:0},
    rawOther:{},rawUnmapped:{},earliestOrder:'',mixed:0,multiCn:0};
  PD_BUCKETS.forEach(b=>{st.counts[b.id]=0;st.lines[b.id]=0;});
  const parcels=[];
  ids.forEach(id=>{
    const ls=byOrder[id],od=(o.orders||{})[id];
    if(!od){st.orderMissing.orders++;st.orderMissing.lines+=ls.length;return;}
    if(od.cancelled_at||String(od.financial_status||'').toLowerCase()==='voided'){st.cancelled.orders++;st.cancelled.lines+=ls.length;return;}
    const num=String(od.order_number==null?'':od.order_number),day=pdDay(od.created_at);
    const recs=(o.px||{})[num]||[];
    const px=pdPickPrimary(recs,ls.map(l=>pdSkuNorm(l.sku)).filter(Boolean));
    const items=ls.map(l=>({title:titleOf[l.pid]||String(l.product_title||''),size:pdItemSize(l),qty:Number(l.quantity)||0,price:Number(l.price)||0,sku:String(l.sku||''),pid:String(l.pid||''),
      how:l.how,refunded:Number(l.refunded_quantity)||0})).sort((a,b)=>(a.title<b.title?-1:a.title>b.title?1:pdSizeCompare(a.size,b.size)));
    const p={orderId:id,orderNumber:num,day,createdMs:pdMs(od.created_at),fulfillment:od.fulfillment_status||'',financial:String(od.financial_status||''),
      total:Number(od.total_price)||0,items,babarLines:ls.length,babarQty:items.reduce((s,i)=>s+i.qty,0),babarSubtotal:items.reduce((s,i)=>s+i.qty*i.price,0),
      codes:Array.isArray(od.discount_codes)?od.discount_codes.map(c=>String(c)).filter(Boolean).slice(0,10):[],orderLines:Number(od.line_item_count)||ls.length,mixed:(Number(od.line_item_count)||0)>ls.length,
      cn:'',raw:'',bucket:'norecord',sub:'',deliveryDay:'',cod:null,otherCns:Math.max(0,recs.length-1),pxDay:'',pxRef:'',pay:null};
    if(px){
      p.cn=String(px.trackingNumber||'');p.raw=String(px.status||'');p.bucket=pdPxBucket(px.status);p.deliveryDay=pdDay(px.orderDeliveryDate);
      p.cod=typeof px.cod==='number'&&isFinite(px.cod)?px.cod:null;p.pxDay=pdDay(px.transactionDate);p.pxRef=String(px.orderRefNumber||'');
      p.pay=pdPayFromPx(px);
      if(p.bucket==='other')st.rawOther[p.raw||'(blank)']=(st.rawOther[p.raw||'(blank)']||0)+1;
      if(p.bucket==='unmapped')st.rawUnmapped[p.raw||'(blank)']=(st.rawUnmapped[p.raw||'(blank)']||0)+1;
    }else{
      p.sub=(o.pxFrom&&day&&day<o.pxFrom)?'before':'none';
      st.noRecord[p.sub]++;
    }
    st.parcels++;st.babarLines+=ls.length;st.counts[p.bucket]++;st.lines[p.bucket]+=ls.length;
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
      const hay=[p.orderNumber,'#'+p.orderNumber,p.cn,p.raw,p.customerName||''].concat(p.items.map(i=>i.title+' '+i.size+' '+i.sku)).join(' ').toLowerCase();
      if(hay.indexOf(q)<0&&!(nq&&p.items.some(i=>pdNormTitle(i.title).indexOf(nq)>-1)))return false;
    }
    return true;
  });
  if(f.sort==='old')out=out.slice().sort((a,b)=>a.createdMs-b.createdMs);
  else if(f.sort==='cod')out=out.slice().sort((a,b)=>(b.cod||0)-(a.cod||0)||b.createdMs-a.createdMs);
  return out;
}

/* ── state and loaders (none can reject) ──────────────────────────────── */
/* ── Stage 4: payments and CPR numbers (Dec 2026). READ-ONLY and DERIVED from the postex_orders document the parcel board already holds; nothing is stored and no extra read is made.
   What PostEx stores per parcel (netlify/lib/postex-core.js, read 9 Dec 2026): cod (= invoicePayment), transactionFee / transactionTax (forward charge), reversalFee / reversalTax (a return's charge),
   upfrontPayment / reservePayment / balancePayment (PostEx's own part figures), cprNumber_1 / cpr1Date and cprNumber_2 / cpr2Date (the two receipts), settle (true only) and settlementDate.
   A CPR (courier payment receipt) is PostEx's remittance advice: the parcel counts as REMITTED when it carries a CPR number. (Afnan: the remitted money, not the delivery and not "CRP upfront", is the sale trigger.)
   WHAT THE LIVE DATA SHOWS (QA read of 3,000 delivered and 1,500 returned documents, 9 Dec 2026, counts only): 2,357 of 3,000 delivered parcels carry ONE receipt number (cprNumber_1), upfrontPayment 0, reservePayment = the full COD,
   settle true; 136 carry cprNumber_2 only with upfront and reserve each half of the COD; none carries both numbers; 65 delivered, COD > 0 parcels are open with no receipt. PostEx's part figures therefore do NOT
   split a parcel between receipts in a way this page can trust, so the status is decided by the receipt NUMBER and the settle flag only, and the money shown is the EXPECTED NET (cod - fee - tax, whole rupees, the same
   figure js/ma-core.js maCprSplit calls the share - held equal by tests/project-denim-payments.test.js). It is not PostEx's confirmed remitted amount and has not been held against a real CPR PDF.
   Everything is per WHOLE PARCEL: a mixed order's COD and CPR cover the other products too. Babar's share of it is Stage 5 and is NOT computed here. */
const PD_PAY_OVERDUE_DAYS=10; // default, overridable: a delivered parcel with no CPR this many days after delivery is flagged "overdue" (PostEx pays on a cycle; the real cycle is not verified)
const PD_PAY=[
  {id:'notremitted',label:'Not remitted',icon:'alert',hint:'delivered, cash on delivery, no CPR number yet'},
  {id:'partial',label:'On a CPR, not settled',icon:'partial',hint:'has a CPR number but PostEx has not marked it settled'},
  {id:'remitted',label:'Remitted',icon:'delivered',hint:'has a CPR number and PostEx marks it settled'},
  {id:'returned',label:'Returned',icon:'returns',hint:'returned; PostEx charges a return fee, which may sit on a CPR'},
  {id:'nocod',label:'No COD',icon:'circle',hint:'delivered with no cash on delivery (prepaid): nothing to remit'},
  {id:'notdue',label:'Not delivered yet',icon:'dispatched',hint:'not delivered, so nothing can be remitted yet'},
  {id:'noamount',label:'Amount not on record',icon:'unmapped',hint:'delivered but PostEx has no COD figure on file'},
  {id:'unknown',label:'No courier record',icon:'norecord',hint:'no PostEx record for this order'}
];
function pdPayNum(v){
  if(typeof v==='number')return isFinite(v)?v:null;
  return typeof v==='string'&&/^\s*-?\d+(\.\d+)?\s*$/.test(v)?Number(v):null;
}
// A figure in whole rupees, rounded ONCE per figure exactly as js/ma-core.js does (paisa, then rupees); never -0; null when PostEx sent none.
function pdWhole(v){const n=pdPayNum(v);if(n===null)return null;return(Math.round(Math.round(n*100)/100))||0;}
function pdCprNo(v){const s=typeof v==='string'?v.trim():(typeof v==='number'&&isFinite(v)?String(v):'');return s.length&&s.length<=100?s:'';}
// The payment facts of one parcel from its main PostEx document (px). Called by pdBuildParcels; stored on the parcel as p.pay.
function pdPayFromPx(px){
  const x=px||{};
  const cod=pdWhole(x.cod),fee=pdWhole(x.transactionFee),tax=pdWhole(x.transactionTax),rfee=pdWhole(x.reversalFee),rtax=pdWhole(x.reversalTax);
  const c1=pdCprNo(x.cprNumber_1),c2=pdCprNo(x.cprNumber_2);
  const d1=pdDay(x.cpr1Date)||pdDay(x.upfrontPaymentDate),d2=pdDay(x.cpr2Date)||pdDay(x.reservePaymentDate);
  return{
    cod,fee:fee||0,tax:tax||0,net:cod===null?null:(cod-(fee||0)-(tax||0))||0,
    rfee:rfee||0,rtax:rtax||0,charge:((rfee||0)+(rtax||0))||0,
    c1,c2,d1,d2,settle:x.settle===true,settleDay:pdDay(x.settlementDate),
    up:pdPayNum(x.upfrontPayment),res:pdPayNum(x.reservePayment),
    conflict:!!(x.cprConflict&&typeof x.cprConflict==='object')
  };
}
function pdDaysBetween(a,b){const x=Date.parse(a+'T00:00:00+05:00'),y=Date.parse(b+'T00:00:00+05:00');if(isNaN(x)||isNaN(y))return null;return Math.round((y-x)/86400000);}
// The payment state of a parcel: {id (PD_PAY id), sub (short words), flags:[{id,text}], overdue:bool, days:number|null}.
function pdPayState(p,today){
  const out={id:'unknown',sub:'',flags:[],overdue:false,days:null};
  const y=p&&p.pay;
  if(!p||!y||p.bucket==='norecord'){out.sub='no PostEx record for this order';return out;}
  const cprs=[y.c1,y.c2].filter(Boolean),has=cprs.length>0;
  const flag=(id,text)=>out.flags.push({id,text});
  if(y.conflict)flag('conflict','PostEx gave a different receipt number than the one stored (first one kept)');
  if(y.c1&&!y.d1)flag('nodate','receipt '+y.c1+': no date on record');
  if(y.c2&&!y.d2)flag('nodate','receipt '+y.c2+': no date on record');
  if(p.bucket==='returned'){
    out.id='returned';
    out.sub=has?(y.charge?'return charge Rs '+y.charge.toLocaleString('en-US')+' on '+cprs.join(' + '):'on '+cprs.join(' + ')+' (no return charge on record)'):(y.charge?'return charge Rs '+y.charge.toLocaleString('en-US')+' not on a CPR yet':'no CPR; no return charge on record');
    return out;
  }
  if(p.bucket!=='delivered'){out.id='notdue';out.sub=p.bucket==='other'?'not dispatched':'';return out;}
  if(y.cod===null){out.id='noamount';out.sub='COD not on record at PostEx'+(has?' (CPR '+cprs.join(' + ')+')':'');return out;}
  if(y.cod===0){out.id='nocod';out.sub=has?'CPR '+cprs.join(' + ')+' (charges only)':'nothing to collect';return out;}
  if(has){
    out.id=(y.settle||(y.c1&&y.c2))?'remitted':'partial';
    out.sub='CPR '+cprs.join(' + ');
    if(y.c1&&y.c2)flag('two','two receipts: the amount per receipt is not split on this page');
    else if(y.up>0&&y.res>0)flag('parts','PostEx lists two parts (upfront '+y.up+', reserve '+y.res+') but one receipt number');
    return out;
  }
  out.id='notremitted';out.sub='no CPR number';
  if(y.settle)flag('settlenocpr','PostEx marks it settled but there is no CPR number');
  if(p.deliveryDay&&today){out.days=pdDaysBetween(p.deliveryDay,today);if(out.days!==null&&out.days>=PD_PAY_OVERDUE_DAYS){out.overdue=true;}}
  else flag('nodeliv','no delivery date on record, so its age is unknown');
  return out;
}
function pdPayStats(parcels,today){
  const s={total:0,by:{},overdue:0,flagged:0,noCpr:0,cprs:0};
  PD_PAY.forEach(b=>{s.by[b.id]={n:0,cod:0,net:0,noNet:0};});
  const seen={};
  (parcels||[]).forEach(p=>{
    const st=pdPayState(p,today),b=s.by[st.id];s.total++;b.n++;
    const y=p.pay;
    if(y&&y.cod!==null)b.cod+=y.cod;
    if(st.id==='returned'&&y)b.net-=y.charge;
    else if(y&&y.net!==null)b.net+=y.net;else b.noNet++;
    if(st.overdue)s.overdue++;
    if(st.flags.length)s.flagged++;
    if(y){[y.c1,y.c2].forEach(c=>{if(c)seen[c]=1;});}
  });
  s.cprs=Object.keys(seen).length;
  return s;
}
// One group per CPR number among the parcels this page holds. NOTE: a CPR also pays other merchants' / non-Babar parcels, so a group is only the Babar part of it.
// amount: delivered parcel on ONE receipt = its expected net; returned = -(return charge); a parcel on TWO receipts is listed under both with amount null and counted in `shared` (not split).
function pdCprGroups(parcels,today){
  const by={};
  (parcels||[]).forEach(p=>{
    const y=p.pay;if(!y)return;
    const nums=[];[['upfront',y.c1,y.d1],['reserve',y.c2,y.d2]].forEach(a=>{if(a[1]&&!nums.some(n=>n[0]===a[1]))nums.push([a[1],a[0],a[2]]);});
    nums.forEach(n=>{
      const g=by[n[0]]||(by[n[0]]={number:n[0],rows:[],days:{},nodate:0,codSum:0,netSum:0,chargeSum:0,shared:0,notSettled:0,conflicts:0,mixed:0,noAmount:0,returned:0,delivered:0});
      let amount=null;
      if(nums.length===1){amount=p.bucket==='returned'?-y.charge:(y.net);}
      g.rows.push({p,part:n[1],day:n[2],amount,shared:nums.length>1});
      if(n[2])g.days[n[2]]=1;else g.nodate++;
      if(nums.length>1)g.shared++;
      else if(amount===null)g.noAmount++;
      else if(p.bucket==='returned'){g.chargeSum+=y.charge;g.returned++;}
      else{g.netSum+=amount;g.codSum+=(y.cod||0);g.delivered++;}
      if(!y.settle&&p.bucket==='delivered')g.notSettled++;
      if(y.conflict)g.conflicts++;
      if(p.mixed)g.mixed++;
    });
  });
  const list=Object.keys(by).map(k=>{const g=by[k],ds=Object.keys(g.days).sort();g.day=ds[0]||'';g.dayList=ds;g.dateDisagree=ds.length>1;g.net=g.netSum-g.chargeSum;
    g.rows.sort((a,b)=>(a.p.orderNumber<b.p.orderNumber?1:-1));return g;});
  list.sort((a,b)=>(a.day<b.day?1:a.day>b.day?-1:(a.number<b.number?-1:1)));
  return list;
}
// status = PD_PAY id; q = text over order #, CN, CPR number, product; flagged = only parcels with a gap (not remitted, on a CPR but not settled, no amount, or any flag)
function pdPayFilter(parcels,f,today){
  const q=String(f.q||'').trim().toLowerCase();
  return(parcels||[]).filter(p=>{
    const st=pdPayState(p,today);
    if(f.status&&st.id!==f.status)return false;
    if(f.flagged&&!(st.id==='notremitted'||st.id==='partial'||st.id==='noamount'||st.flags.length))return false;
    if(q){
      const y=p.pay||{};
      const hay=[p.orderNumber,'#'+p.orderNumber,p.cn,y.c1,y.c2].concat(p.items.map(i=>i.title+' '+i.sku)).join(' ').toLowerCase();
      if(hay.indexOf(q)<0)return false;
    }
    return true;
  });
}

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
  if(pdv2rlIsExternal())return pdv2pnLoadStock(); // the external logins read the partner summary, never shopify_products (js/pdv2-partner.js)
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
  if(pdv2rlIsExternal())return; // filled by pdv2pnLoadStock together with the catalog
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
function pdReload(){_pdPar.state='idle';_pdPar.gen++;pdLoadRegistry();pdLoadCatalog();pdLoadSnapshot();pdLoadReturns();}
/* ── parcel loaders (never reject; any failed collection read = a named error, never a partial or empty board) ─── */
let _pdPar={state:'idle',err:'',errCol:'',prog:null,data:null,at:0,sig:'',reads:null,gen:0};
let _pdPf={status:'',rng:'all',cf:'',ct:'',q:'',sort:'new',mixed:false,limit:PD_PX_PAGE}; // rng: a PDV2PC_PRESETS id (js/pdv2-parcels.js); cf/ct: the custom dates. Kept in memory only.
let _pdView='overview';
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
  if(pdv2rlIsExternal())return pdv2pnLoadParcels(); // the server projection, not the raw order / courier collections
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
function pdSetView(v){
  _pdView=pdv2rlTabOk(v)?v:(pdv2rlTabs()[0]||'overview');
  if(_pdView==='statement'&&(_pdSt.set.state==='idle'||_pdSt.set.state==='error'))pdLoadStmtSettings();
  if(typeof _pdv2lgMaybeLoad==='function')_pdv2lgMaybeLoad();
  if(typeof _pdv2csMaybeLoad==='function')_pdv2csMaybeLoad();
  if(_pdView==='returns'){_pdFocusScan=true;if(_pdRet.state==='idle'||_pdRet.state==='error')pdLoadReturns();}
  _pdPaint();
}
function pdSetFilter(k,v){
  if(k==='mixed')_pdPf.mixed=!!v;else _pdPf[k]=String(v==null?'':v);
  _pdPf.limit=PD_PX_PAGE;
  if(k==='status'||k==='sort'||k==='mixed'||k==='q')_pdRepaintList();
}
// The order-date range: a preset id, or 'custom' with {from,to}. Calendar days in Pakistan time, compared with the parcel's order day (same rule as before).
function pdSetRange(id,custom){
  _pdPf.rng=pdv2pcRange(id,pdPktDay(),custom).id;_pdPf.cf=_pdPf.rng==='custom'&&custom?String(custom.from||''):'';_pdPf.ct=_pdPf.rng==='custom'&&custom?String(custom.to||''):'';
  _pdPf.limit=PD_PX_PAGE;_pdPaint();
}
function pdClearFilters(){_pdPf={status:'',rng:'all',cf:'',ct:'',q:'',sort:'new',mixed:false,limit:PD_PX_PAGE};_pdPaint();}
function pdShowMore(){_pdPf.limit+=PD_PX_PAGE;_pdRepaintList();}


/* ── writes ───────────────────────────────────────────────────────────── */
function _pdOffline(){return typeof navigator!=='undefined'&&navigator.onLine===false;}
function _pdSay(kind,text){_pd.msg={kind,text};_pdPaint();}
async function pdImportSelected(){
  if(!pdv2rlCan('registryWrite'))return{ok:false,code:'forbidden'};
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
  if(!pdv2rlCan('registryWrite'))return{ok:false,code:'forbidden'};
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

/* ── Stage 3: warehouse receipt of returned parcels ─────────────────────────────────────────────────────────────────
   PostEx saying "Returned" is a COURIER status; it does not mean the box reached the warehouse. A receipt is the warehouse saying it did.
   project_denim_returns/{CN}: the document id IS the courier CN (upper-case, ^[A-Z0-9-]{6,40}$), so a parcel is received back at most once.
     status   received | void (a void keeps the document; "Receive again" writes over it and keeps the old receipt in priorVoids)
     lines    [{sku,title,size,pid,qtySent,qtyBack,condition}] for the Babar lines only (a list of maps, never nested arrays);
              condition good | damaged | missing: the units that came back are good or damaged; a line with none back is missing.
     snap     what PostEx said when it was received {status,bucket,items,cod,order}: a later PostEx change is seen, never absorbed.
     flags    unmatched (the CN is not on PostEx at all; lines empty, a note is required) and statusMismatch (PostEx did not say returned).
   The rules judge SHAPE and IDENTITY (who, when, which keys, void-only updates); they cannot know the parcel is returned or holds Babar units, so the page does.
   Owners only (isProjectDenim): Umair does not record these; he can scan through an owner's login (decision D2, overridable). */
const PDR_COLLECTION='project_denim_returns';
// Held equal to the firestore.rules lists by tests/project-denim-returns.test.js.
const PDR_FIELDS=['trackingNumber','orderRef','status','receivedAt','receivedDay','receivedBy','receivedByName','method','lines','partial','productIds','snap','unmatched','statusMismatch','note','rev'];
const PDR_VOID_KEYS=['status','rev','voidedAt','voidedBy','voidedByName','voidReason'];
const PDR_EVENT_FIELDS=['type','at','by','byName','cn','data'];
const PDR_EVENT_TYPES=['received','received_again','void'];
const PDR_CONDITIONS=['good','damaged','missing'];
const PDR_MAX_LINES=40,PDR_MAX_PRIOR=20;

function pdCnNorm(s){return String(s==null?'':s).trim().toUpperCase().replace(/\s+/g,'');}
function pdCnValid(cn){return /^[A-Z0-9-]{6,40}$/.test(String(cn||''));}
// The default form for a returned parcel: every Babar line back, good.
function pdReceiptForm(parcel){return{lines:(parcel&&parcel.items||[]).map(i=>({qtyBack:i.qty,condition:'good'})),note:''};}
// A line's quantity or condition changed: the two stay consistent (none back = missing; some back = good or damaged).
function pdLineNorm(l){
  const q=l.qtyBack===''||l.qtyBack==null?NaN:Number(l.qtyBack);
  const c=PDR_CONDITIONS.indexOf(l.condition)>-1?l.condition:'good';
  if(isFinite(q)&&q===0)return{qtyBack:0,condition:'missing'};
  return{qtyBack:isFinite(q)?q:l.qtyBack,condition:c==='missing'?'good':c};
}
// Why this form cannot be saved ([] = it can). parcel null = an unmatched record.
function pdReceiptProblems(parcel,form,o){
  o=o||{};const p=[];const f=form||{lines:[],note:''};
  const note=String(f.note==null?'':f.note).trim();
  if(note.length>500)p.push('The note is longer than 500 characters.');
  if(o.unmatched){
    if(note.length<3)p.push('Say what this parcel is: the CN is not on PostEx, so a note is required.');
    return p;
  }
  const items=parcel&&parcel.items||[];
  if(!items.length||items.length>PDR_MAX_LINES)p.push('This parcel has no readable Babar lines to receive.');
  let back=0;
  items.forEach((it,i)=>{
    const l=f.lines&&f.lines[i]||{};const q=l.qtyBack,nm=it.title+(it.size?' '+it.size:'');
    if(typeof q!=='number'||!isFinite(q)||Math.floor(q)!==q||q<0||q>it.qty)p.push(nm+': the quantity back must be a whole number from 0 to '+it.qty+'.');
    else{
      back+=q;
      if(PDR_CONDITIONS.indexOf(l.condition)<0)p.push(nm+': choose a condition.');
      else if(q===0&&l.condition!=='missing')p.push(nm+': none came back, so it is missing.');
      else if(q>0&&l.condition==='missing')p.push(nm+': some came back, so choose good or damaged.');
    }
  });
  if(!p.length&&back===0&&note.length<3)p.push('Nothing of ours came back in this box: write a note saying what was in it.');
  return p;
}
// The document for a receipt. prior = null for a first receipt, else the list that grows by the voided one (Receive again).
function pdReceiptBuild(o){
  const parcel=o.parcel||null,unm=!!o.unmatched;
  const items=parcel?parcel.items:[],form=o.form||pdReceiptForm(parcel);
  const lines=unm?[]:items.map((it,i)=>{const l=form.lines[i];return{sku:String(it.sku||'').slice(0,60),title:String(it.title||'').slice(0,200),size:String(it.size||'').slice(0,30),pid:String(it.pid||'').slice(0,30),qtySent:it.qty,qtyBack:l.qtyBack,condition:l.condition};});
  const pids=[];lines.forEach(l=>{if(l.pid&&pids.indexOf(l.pid)<0)pids.push(l.pid);});
  const d={
    trackingNumber:o.cn,orderRef:parcel?String(parcel.pxRef||('#'+parcel.orderNumber)).slice(0,60):String(o.orderRef||'').slice(0,60),
    status:'received',receivedAt:o.now,receivedDay:pdPktDay(0),receivedBy:o.user,receivedByName:String(o.userName||o.user).slice(0,60),
    method:o.method==='scan'?'scan':'manual',lines,partial:lines.some(l=>l.qtyBack<l.qtySent),productIds:pids,
    snap:parcel?{status:String(parcel.raw||'').slice(0,60),bucket:parcel.bucket,items:parcel.babarQty,cod:parcel.cod==null?null:parcel.cod,order:String(parcel.orderNumber||'')}
      :{status:'',bucket:'',items:0,cod:null,order:''},
    unmatched:unm,statusMismatch:!!o.statusMismatch,note:String(form.note==null?'':form.note).trim().slice(0,500),rev:o.rev||1
  };
  if(Array.isArray(o.prior))d.priorVoids=o.prior;
  return d;
}
// Receive again: the voided receipt is kept (plain values only) next to the new one.
function pdPriorEntry(x){return{receivedAt:Number(x.receivedAt)||0,receivedBy:String(x.receivedBy||''),voidedAt:Number(x.voidedAt)||0,voidedBy:String(x.voidedBy||''),voidReason:String(x.voidReason||'').slice(0,500)};}
function pdVoidPatch(prev,reason,user,userName,now){return{status:'void',rev:(Number(prev.rev)||1)+1,voidedAt:now,voidedBy:user,voidedByName:String(userName||user).slice(0,60),voidReason:String(reason||'').trim()};}
function pdEventId(now){return String(now)+'-'+Math.random().toString(36).slice(2,6).padEnd(4,'0');}
function pdBuildEvent(type,cn,user,userName,now,data){return{type,at:now,by:user,byName:String(userName||user).slice(0,60),cn,data:data||{}};}
function pdDaysSince(day,now){const t=Date.parse(String(day||'')+'T00:00:00+05:00');if(isNaN(t))return null;return Math.max(0,Math.floor(((now||Date.now())-t)/86400000));}
// A parcel found on the board by a scanned CN, then by an order number ("#5001" or "5001").
function pdFindParcel(parcels,cn,rawInput){
  const ps=parcels||[];
  const byCn=ps.filter(p=>p.cn&&pdCnNorm(p.cn)===cn)[0];
  if(byCn)return{parcel:byCn,how:'cn'};
  const m=/^#?(\d{1,10})$/.exec(String(rawInput==null?'':rawInput).trim());
  if(m){const byNo=ps.filter(p=>p.orderNumber===m[1]);if(byNo.length===1)return{parcel:byNo[0],how:'order'};if(byNo.length>1)return{parcel:null,how:'ambiguous'};}
  return null;
}

let _pdRet={state:'idle',map:{},err:'',at:0};
let _pdRs=null,_pdScanText='',_pdRcvFilter='open',_pdRcvSession=0,_pdVoidFor='',_pdVoidReason='',_pdFocusScan=false;
const _pdRetBusy={};
// The state of one parcel against the receipts: none | received | void | unavailable (the receipts could not be read: never "not received") | pending.
function pdReceiptOf(cn){
  if(_pdRet.state==='error')return{kind:'unavailable'};
  if(_pdRet.state!=='ok')return{kind:'pending'};
  const r=_pdRet.map[pdCnNorm(cn)];
  if(!r)return{kind:'none'};
  return{kind:r.status==='received'?'received':'void',doc:r};
}
// All receipts (a small collection: only returned Babar parcels). A failed read is 'error' and every marker says unavailable.
async function pdLoadReturns(){
  if(!pdv2rlTabOk('returns'))return;
  _pdRet.state='loading';_pdPaint();
  try{
    const snap=await _pdRace(_pdRetry(()=>getDocs(collection(db,PDR_COLLECTION))),PD_READ_MS*2);
    const map={};snap.forEach(d=>{const x=d.data();if(x)map[pdCnNorm(x.trackingNumber||d.id)]=Object.assign({},x,{_id:d.id});});
    _pdRet={state:'ok',map,err:'',at:Date.now()};
  }catch(e){_pdRet={state:'error',map:{},err:pdErrText(PDR_COLLECTION,e),at:0};}
  _pdPaint();
}
// A scan (keyboard-wedge scanner: the text then Enter) or a typed CN / order number. An empty input is ignored. Never writes.
async function pdScan(raw){
  if(!pdv2rlCan('returnsWrite'))return{ok:false,code:'forbidden'};
  const input=String(raw==null?'':raw).trim();
  if(!input)return{ok:false,code:'empty'};
  _pdScanText='';
  const cn=pdCnNorm(input);
  const stop=(rs,code)=>{_pdRs=rs;_pdFocusScan=true;_pdPaint();return{ok:false,code};};
  if(_pdOffline())return stop({kind:'error',input,err:'No connection. Receiving a returned parcel needs one - nothing was saved.'},'offline');
  if(_pdPar.state!=='ok'||!_pdPar.data||!_pdPar.data.parcels)return stop({kind:'noboard',input},'noboard');
  const found=pdFindParcel(_pdPar.data.parcels,cn,input);
  if(found&&found.how==='ambiguous')return stop({kind:'error',input,err:'More than one parcel has that order number. Scan the CN on the box instead.'},'ambiguous');
  if(found){
    const useCn=found.how==='cn'?cn:pdCnNorm(found.parcel.cn);
    if(!useCn)return stop({kind:'nocn',input,parcel:found.parcel},'nocn');
    if(!pdCnValid(useCn))return stop({kind:'badcn',input,cn:useCn,parcel:found.parcel},'badcn');
    await _pdPrepare(found.parcel,useCn,'scan');return{ok:true,code:found.how};
  }
  if(!pdCnValid(cn))return stop({kind:'invalid',input},'invalid');
  // not on the board: is it a PostEx record at all? (1 read)
  const rs={kind:'loading',cn,input,method:'scan'};_pdRs=rs;_pdPaint();
  try{
    const s=await _pdRace(getDoc(doc(db,'postex_orders',cn)),PD_READ_MS);
    if(_pdRs!==rs)return{ok:false,code:'stale'};
    if(s.exists()){
      const x=s.data()||{},p=pdParseRef(x.orderRefNumber);
      const bp=p&&_pdPar.data.parcels.filter(q=>q.orderNumber===p.n)[0];
      if(bp){await _pdPrepare(bp,cn,'scan',x);return{ok:true,code:'postex'};}
      rs.kind='notbabar';rs.px=x;
    }else{
      // a CN PostEx does not know: it may still have been received before (an unmatched record), so look at the receipt too
      const r=await _pdRace(getDoc(doc(db,PDR_COLLECTION,cn)),PD_READ_MS);
      if(_pdRs!==rs)return{ok:false,code:'stale'};
      if(r.exists()&&(r.data()||{}).status==='received'){rs.kind='already';rs.receipt=r.data();_pdRet.map[cn]=Object.assign({},rs.receipt);}
      else rs.kind='notfound';
    }
  }catch(e){rs.kind='error';rs.err=pdErrText('postex_orders',e);}
  _pdFocusScan=true;_pdPaint();
  return{ok:rs.kind==='notfound'||rs.kind==='notbabar'||rs.kind==='already',code:rs.kind};
}
// A parcel was chosen (scan result or a row's Receive button): look up its receipt on the SERVER, then show the form or the existing receipt.
async function _pdPrepare(parcel,cn,method,px){
  const rs={kind:'loading',cn,method,parcel,px:px||null};_pdRs=rs;_pdPaint();
  try{
    const s=await _pdRace(getDoc(doc(db,PDR_COLLECTION,cn)),PD_READ_MS);
    if(_pdRs!==rs)return;
    const ex=s.exists()?s.data():null;
    if(ex&&ex.status==='received'){rs.kind='already';rs.receipt=ex;_pdRet.map[cn]=Object.assign({},ex);}
    else{rs.kind='ready';rs.priorDoc=ex;rs.form=pdReceiptForm(parcel);rs.mmNeeded=parcel.bucket!=='returned';rs.mmOk=false;rs.unmatched=false;}
  }catch(e){rs.kind='error';rs.err=pdErrText(PDR_COLLECTION,e);}
  _pdFocusScan=rs.kind!=='ready';_pdPaint();
}
function pdPickParcel(orderId){
  if(!pdv2rlCan('returnsWrite'))return;
  const p=_pdPar.data&&_pdPar.data.parcels.filter(x=>x.orderId===String(orderId))[0];
  if(!p)return;
  const cn=pdCnNorm(p.cn);
  if(!cn){_pdRs={kind:'nocn',input:'',parcel:p};_pdPaint();return;}
  if(!pdCnValid(cn)){_pdRs={kind:'badcn',input:'',cn,parcel:p};_pdPaint();return;}
  return _pdPrepare(p,cn,'manual');
}
// "Record anyway": the CN is not on PostEx. Flagged unmatched; a note is required.
function pdRecordUnmatched(){
  const rs=_pdRs;if(!rs||rs.kind!=='notfound')return;
  rs.kind='ready';rs.parcel=null;rs.unmatched=true;rs.form={lines:[],note:''};rs.mmNeeded=false;rs.mmOk=true;_pdPaint();
}
function pdConfirmMismatch(){if(_pdRs&&_pdRs.kind==='ready'){_pdRs.mmOk=true;_pdPaint();}}
function pdFormSet(i,k,v){
  const rs=_pdRs;if(!rs||rs.kind!=='ready'||!rs.form)return;
  if(k==='note'){rs.form.note=String(v==null?'':v);return;}
  const l=rs.form.lines[i];if(!l)return;
  if(k==='qty')l.qtyBack=v===''?'':Number(v);else if(k==='cond')l.condition=String(v);
  Object.assign(l,pdLineNorm(l));
}
function pdClearScan(){_pdRs=null;_pdFocusScan=true;_pdPaint();}
async function pdSaveReceipt(){
  if(!pdv2rlCan('returnsWrite'))return{ok:false,code:'forbidden'};
  const rs=_pdRs;
  if(!rs||rs.kind!=='ready')return{ok:false,code:'nothing'};
  const cn=rs.cn;
  if(_pdRetBusy[cn]||rs.busy)return{ok:false,code:'busy'};
  if(_pdOffline()){rs.msg='No connection. Receiving a returned parcel needs one - nothing was saved.';_pdPaint();return{ok:false,code:'offline'};}
  const unm=!!rs.unmatched,mismatch=!unm&&!!rs.parcel&&rs.parcel.bucket!=='returned';
  if(mismatch&&!rs.mmOk){rs.msg='PostEx does not show this parcel as returned. Confirm below to receive it anyway.';_pdPaint();return{ok:false,code:'confirm'};}
  const probs=pdReceiptProblems(rs.parcel,rs.form,{unmatched:unm});
  if(probs.length){rs.msg=probs[0];_pdPaint();return{ok:false,code:'invalid',problems:probs};}
  const user=_pdSessionU(),userName=(typeof session!=='undefined'&&session&&session.name)||user,now=Date.now();
  rs.busy=true;_pdRetBusy[cn]=true;rs.msg='';_pdPaint();
  let written=null,again=false;
  try{
    const ref=doc(db,PDR_COLLECTION,cn);
    await runTransaction(db,async tx=>{
      const s=await tx.get(ref);let prior=null,rev=1;
      if(s.exists()){
        const x=s.data()||{};
        if(x.status!=='void'){const e=new Error('exists');e.code='pd-exists';e.receipt=x;throw e;}
        prior=(Array.isArray(x.priorVoids)?x.priorVoids:[]).concat([pdPriorEntry(x)]);rev=(Number(x.rev)||1)+1;again=true;
        if(prior.length>PDR_MAX_PRIOR){const e=new Error('prior');e.code='pd-prior';throw e;}
      }
      const d=pdReceiptBuild({cn,parcel:unm?null:rs.parcel,form:rs.form,method:rs.method,user,userName,now,unmatched:unm,statusMismatch:mismatch,prior,rev,orderRef:rs.input&&/^#?\d+$/.test(rs.input)?rs.input:''});
      tx.set(ref,d);
      tx.set(doc(db,PDR_COLLECTION,cn,'events',pdEventId(now)),pdBuildEvent(again?'received_again':'received',cn,user,userName,now,{method:d.method,partial:d.partial,unmatched:unm,statusMismatch:mismatch}));
      written=d;
    });
    _pdRetBusy[cn]=false;rs.busy=false;
    _pdRet.map[cn]=Object.assign({},written);
    _pdRcvSession++;
    try{if(typeof logActivity==='function')logActivity('Denim return recorded',cn+(written.partial?' (partial)':''));}catch(_){}
    _pdRs={kind:'saved',cn,partial:written.partial,unmatched:unm,again};_pdFocusScan=true;_pdPaint();
    return{ok:true,doc:written};
  }catch(e){
    _pdRetBusy[cn]=false;rs.busy=false;
    if(e&&e.code==='pd-exists'){_pdRet.map[cn]=Object.assign({},e.receipt);_pdRs={kind:'already',cn,parcel:rs.parcel,receipt:e.receipt};_pdFocusScan=true;_pdPaint();return{ok:false,code:'exists'};}
    if(e&&e.code==='pd-prior'){rs.msg='This parcel has been voided and received again too many times; ask an owner to check it.';_pdPaint();return{ok:false,code:'prior'};}
    rs.msg='Not saved. '+pdErrText(PDR_COLLECTION,e);_pdPaint();return{ok:false,code:'failed'};
  }
}
function pdAskVoid(cn){cn=pdCnNorm(cn);_pdVoidFor=_pdVoidFor===cn?'':cn;_pdVoidReason='';_pdPaint();}
async function pdVoidReceipt(cn,reason){
  if(!pdv2rlCan('returnsWrite'))return{ok:false,code:'forbidden'};
  cn=pdCnNorm(cn);
  if(_pdRetBusy[cn])return{ok:false,code:'busy'};
  reason=String(reason==null?'':reason).trim();
  if(reason.length<3){_pdSay('err','Say why the receipt is being voided (at least 3 characters).');return{ok:false,code:'reason'};}
  if(reason.length>500){_pdSay('err','The reason is longer than 500 characters.');return{ok:false,code:'reason'};}
  if(_pdOffline()){_pdSay('err','No connection. Voiding a receipt needs one - nothing was changed.');return{ok:false,code:'offline'};}
  const user=_pdSessionU(),userName=(typeof session!=='undefined'&&session&&session.name)||user,now=Date.now();
  _pdRetBusy[cn]=true;let patch=null;
  try{
    const ref=doc(db,PDR_COLLECTION,cn);
    await runTransaction(db,async tx=>{
      const s=await tx.get(ref);
      if(!s.exists()||(s.data()||{}).status!=='received'){const e=new Error('notreceived');e.code='pd-notreceived';throw e;}
      patch=pdVoidPatch(s.data(),reason,user,userName,now);
      tx.update(ref,patch);
      tx.set(doc(db,PDR_COLLECTION,cn,'events',pdEventId(now)),pdBuildEvent('void',cn,user,userName,now,{reason}));
    });
    _pdRetBusy[cn]=false;_pdVoidFor='';_pdVoidReason='';
    if(_pdRet.map[cn])Object.assign(_pdRet.map[cn],patch);
    if(_pdRs&&_pdRs.cn===cn)_pdRs=null;
    try{if(typeof logActivity==='function')logActivity('Denim return removed (voided)',cn);}catch(_){}
    _pdFocusScan=true;_pdSay('ok','Receipt voided. The parcel counts as not received again.');
    return{ok:true,patch};
  }catch(e){
    _pdRetBusy[cn]=false;
    if(e&&e.code==='pd-notreceived'){_pdSay('err','That receipt is not active (already voided or not found) - nothing was changed.');return{ok:false,code:'notreceived'};}
    _pdSay('err','Not voided. '+pdErrText(PDR_COLLECTION,e));return{ok:false,code:'failed'};
  }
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
// the small line icon of a status (an SVG, aria-hidden: the word next to it carries the meaning)
function _pdIconG(name){const g=_pdEl('span','pd-chip-g');g.appendChild(pdv2Icon(name));return g;}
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
  if(!pdv2rlCan('registryWrite'))return card;   // Babar and accounts read the registry, they do not edit it
  const foot=_pdEl('div','pd-card-foot');
  if(_pd.confirmId===String(row.productId)){
    foot.appendChild(_pdEl('span','pd-confirm-q','Remove from Project Denim? The Shopify product is not touched.'));
    foot.appendChild(_pdBtn('Yes, remove','pd-btn-danger',()=>pdRemove(row.productId),!!_pd.busy));
    foot.appendChild(_pdBtn('Cancel','',()=>pdAskRemove(row.productId)));
  }else foot.appendChild(_pdBtn('Remove from project','pd-btn-link',()=>pdAskRemove(row.productId),!!_pd.busy));
  card.appendChild(foot);
  return card;
}
function _pdImportPanel(){
  const box=_pdEl('section','pd-panel pd-imp');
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
  c.appendChild(_pdIconG(b.icon));
  let label=b.label;
  if(p.bucket==='norecord')label=p.sub==='before'?'No courier record - before PostEx history starts':'No PostEx record yet';
  c.appendChild(_pdEl('span','pd-chip-t',label));
  return c;
}
function _pdTileBtn(b,n,cod,on,onClick,sub){
  const t=_pdEl('button','pd-tile pd-tile-btn pd-st-'+b.id+(on?' on':''));t.setAttribute('type','button');t.setAttribute('aria-pressed',on?'true':'false');
  const top=_pdEl('div','pd-tile-top');top.appendChild(_pdIconG(b.icon));top.appendChild(_pdEl('span','pd-tile-l',b.label));t.appendChild(top);
  t.appendChild(_pdEl('div','pd-tile-n',n));
  if(b.id!=='norecord')t.appendChild(_pdEl('div','pd-tile-s','COD '+pdMoney(cod)));
  if(sub)t.appendChild(_pdEl('div','pd-tile-s',sub));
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
  { const r=pdReceiptOf(p.cn);
    if(r.kind==='received')kv('Warehouse receipt','Received back '+pdDayText(r.doc.receivedDay)+' by '+(r.doc.receivedByName||r.doc.receivedBy)+(r.doc.partial?' (partial)':''));
    else if(p.bucket==='returned')kv('Warehouse receipt',r.kind==='unavailable'?'unavailable (the receipt records could not be read)':r.kind==='pending'?'reading…':(r.kind==='void'?'voided - not received':'not received yet')); }
  kv('Status on this page',_pdBucketOf(p.bucket).label);
  kv('Raw PostEx status',p.raw||(p.bucket==='norecord'?'no PostEx record':'blank'));
  kv('PostEx booked',p.pxDay?pdDayText(p.pxDay):'');
  kv('Delivered on',p.bucket==='delivered'?(p.deliveryDay?pdDayText(p.deliveryDay):'delivery date not recorded'):(p.deliveryDay?pdDayText(p.deliveryDay)+' (PostEx date field; the parcel is not marked delivered)':'not delivered'));
  kv('COD (whole parcel)',p.cod==null?(p.bucket==='norecord'?'unknown - no courier record':'not recorded'):pdMoney(p.cod));
  if(p.pay&&(p.bucket==='delivered'||p.bucket==='returned'))_pdPayKv(p,kv);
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
  const li=_pdEl('li','pd-prow pd-st-'+p.bucket);
  const b=_pdEl('button','pd-prow-btn');b.setAttribute('type','button');b.setAttribute('aria-haspopup','dialog');
  const a=_pdEl('div','pd-pr-a');a.appendChild(_pdEl('span','pd-pr-no','#'+p.orderNumber));a.appendChild(_pdEl('span','pd-pr-sub',pdDayText(p.day)));b.appendChild(a);
  const c=_pdEl('div','pd-pr-b');c.appendChild(_pdEl('span','pd-pr-cn',p.cn?'CN '+p.cn:'no CN'));
  c.appendChild(_pdEl('span','pd-pr-sub',p.bucket==='delivered'&&p.deliveryDay?'delivered '+pdDayText(p.deliveryDay):(p.raw?'PostEx: '+p.raw:'')));b.appendChild(c);
  const s=_pdEl('div','pd-pr-c');s.appendChild(_pdChip(p));if(p.pay&&(p.bucket==='delivered'||p.bucket==='returned'))s.appendChild(_pdPayChip(p));const rc=_pdRcvChip(p);if(rc)s.appendChild(rc);b.appendChild(s);
  const m=_pdEl('div','pd-pr-d');m.appendChild(_pdEl('span','pd-pr-cod',p.cod==null?'COD -':'COD '+pdMoney(p.cod)));
  m.appendChild(_pdEl('span','pd-pr-sub',p.mixed?'whole parcel (mixed)':'whole parcel'));b.appendChild(m);
  const it=_pdEl('div','pd-pr-e');it.appendChild(_pdEl('span','pd-pr-items',_pdItemsText(p)));
  if(p.mixed)it.appendChild(_pdEl('span','pd-badge warn','Mixed: Babar '+pdMoney(p.babarSubtotal)));
  b.appendChild(it);
  b.addEventListener('click',()=>pdv2pcDetailOpen(p));
  li.appendChild(b);
  if(pdv2chCanUse())li.appendChild(pdv2chBtn('parcel',p.cn||p.orderNumber,'parcel '+(p.cn?'CN '+p.cn:'#'+p.orderNumber)));
  return li;
}
// The parcels every filter but the status leaves (the tiles and chips count these), and the list with the status too. Memoised on the load and the filters: a repaint of the same state costs nothing.
let _pdPcMemo=null;
function _pdPcView(){
  const d=_pdPar.data;if(!d||!d.parcels)return null;
  const key=_pdPar.at+'|'+_pdPar.gen+'|'+pdPktDay()+'|'+[_pdPf.status,_pdPf.rng,_pdPf.cf,_pdPf.ct,_pdPf.q,_pdPf.sort,_pdPf.mixed].join('|');
  if(_pdPcMemo&&_pdPcMemo.key===key)return _pdPcMemo.v;
  const range=pdv2pcRange(_pdPf.rng,pdPktDay(),{from:_pdPf.cf,to:_pdPf.ct});
  const base=pdFilterParcels(d.parcels,Object.assign({},_pdPf,{from:range.from,to:range.to,status:''}));
  const list=_pdPf.status?base.filter(p=>p.bucket===_pdPf.status):base;
  const v={range,base,list,tally:pdv2pcTally(base,PD_BUCKETS.map(b=>b.id))};
  _pdPcMemo={key,v};return v;
}
function _pdListContent(){
  const box=_pdEl('div','pd-plist-in');
  const d=_pdPar.data,v=_pdPcView();if(!v)return box;
  const f=v.list,narrowed=f.length!==d.parcels.length;
  let cod=0;f.forEach(p=>{if(p.cod!=null)cod+=p.cod;});
  box.appendChild(_pdEl('div','pd-count','Showing '+Math.min(f.length,_pdPf.limit)+' of '+f.length+' parcels'+(narrowed?' (filtered from '+d.parcels.length+')':'')+' · COD in view '+pdMoney(cod)+' (whole parcels)'));
  if(!f.length){
    const e=_pdEl('div','empty',d.parcels.length?'No parcels match these filters.':'No Babar parcels were found in the orders read.');
    if(d.parcels.length)e.appendChild(_pdBtn('Clear filters','pd-btn-link',pdClearFilters));
    box.appendChild(e);return box;
  }
  const ul=_pdEl('ul','pd-plist-ul');
  f.slice(0,_pdPf.limit).forEach(p=>ul.appendChild(pdv2rlCan('fullParcels')?_pdParcelRow(p):pdv2pcReducedRow(p)));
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
  const C=document.getElementById('pd-fchips');
  if(C){while(C.firstChild)C.removeChild(C.firstChild);_pdChipsInto(C);}
}
function _pdRcvTileSub(){
  if(_pdRet.state==='error')return'receipts unavailable';
  if(_pdRet.state!=='ok')return'';
  const n=_pdReceiptLists().open.length;return n+' not received at the warehouse';
}
function _pdTilesInto(T){
  const d=_pdPar.data,v=_pdPcView();if(!d||!d.stats||!v)return;
  const s=v.tally;
  PD_BUCKETS.forEach(b=>{
    if(b.id==='unmapped'&&!d.stats.counts.unmapped)return;
    T.appendChild(_pdTileBtn(b,s.counts[b.id],s.cod[b.id],_pdPf.status===b.id,()=>pdSetFilter('status',_pdPf.status===b.id?'':b.id),b.id==='norecord'?s.noRecord.none+' not on PostEx yet · '+s.noRecord.before+' before PostEx history':(b.id==='returned'?_pdRcvTileSub():'')));
  });
}
// The status chips above the filters: one scrollable row, each with its count. Same filter as the status cards, so both follow pdSetFilter.
function _pdChipsInto(C){
  const d=_pdPar.data,v=_pdPcView();if(!d||!d.stats||!v)return;
  const one=(id,label,n)=>{
    const on=_pdPf.status===id;
    const b=_pdEl('button','pd-fchip'+(id?' pd-st-'+id:'')+(on?' on':''));b.setAttribute('type','button');b.setAttribute('aria-pressed',on?'true':'false');
    b.appendChild(_pdEl('span','pd-fchip-t',label));b.appendChild(_pdEl('span','pd-fchip-n',n));
    b.addEventListener('click',()=>pdSetFilter('status',on?'':id));
    C.appendChild(b);
  };
  one('','All',v.tally.n);
  PD_BUCKETS.forEach(b=>{if(b.id==='unmapped'&&!d.stats.counts.unmapped)return;one(b.id,b.label,v.tally.counts[b.id]);});
}
// A search box with a magnifier (type=search, so the platform clear button works) and an iOS switch: shared by the Parcels and Payments filters.
function _pdSearchField(id,placeholder,value,onInput){
  const w=_pdEl('label','pd-f pd-f-search');w.appendChild(_pdEl('span','pd-f-l','Search'));
  const box=_pdEl('span','pd-sbox');box.appendChild(pdv2Icon('search'));
  const q=document.createElement('input');q.setAttribute('type','search');q.className='pd-in';q.id=id;q.setAttribute('placeholder',placeholder);q.setAttribute('autocomplete','off');q.value=value;
  let t=null;q.addEventListener('input',()=>{clearTimeout(t);t=setTimeout(()=>onInput(q.value),180);});
  box.appendChild(q);w.appendChild(box);return w;
}
function _pdSwitchField(id,label,on,onChange){
  const mx=_pdEl('label','pd-f pd-f-chk');const cb=document.createElement('input');cb.setAttribute('type','checkbox');cb.setAttribute('role','switch');cb.id=id;cb.checked=!!on;
  cb.addEventListener('change',()=>onChange(cb.checked));mx.appendChild(cb);mx.appendChild(_pdEl('span','',label));return mx;
}
function _pdFilterBar(){
  const wrap=_pdEl('div','pd-fwrap');
  const C=_pdEl('div','pd-fchips');C.id='pd-fchips';C.setAttribute('role','group');C.setAttribute('aria-label','Status');_pdChipsInto(C);wrap.appendChild(C);
  const bar=_pdEl('div','pd-filters');
  const fld=(label,node)=>{const w=_pdEl('label','pd-f');w.appendChild(_pdEl('span','pd-f-l',label));w.appendChild(node);return w;};
  bar.appendChild(pdv2pcRangeButton());
  bar.appendChild(_pdSearchField('pd-f-q',pdv2rlCan('fullParcels')?'Order #, CN, product':'CN, customer, order #',_pdPf.q,v=>pdSetFilter('q',v)));
  const so=document.createElement('select');so.className='pd-in';so.id='pd-f-sort';
  [['new','Newest first'],['old','Oldest first'],['cod','COD high to low']].forEach(o=>{const op=document.createElement('option');op.setAttribute('value',o[0]);op.textContent=o[1];if(_pdPf.sort===o[0])op.setAttribute('selected','');so.appendChild(op);});
  so.value=_pdPf.sort;so.addEventListener('change',()=>pdSetFilter('sort',so.value));
  bar.appendChild(fld('Sort',so));
  bar.appendChild(_pdSwitchField('pd-f-mixed','Mixed parcels only',_pdPf.mixed,v=>pdSetFilter('mixed',v)));
  bar.appendChild(pdv2pcExportButton());
  bar.appendChild(_pdBtn('Clear filters','pd-btn-link',pdClearFilters));
  wrap.appendChild(bar);
  return wrap;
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
// The shared first half of the Parcels and Returns sections: waiting / failed states. Returns true when the board data is ready.
function _pdGate(sec){
  if(_pd.reg.state==='loading'||_pd.reg.state==='idle'||_pd.cat.state==='loading'||_pd.cat.state==='idle'){
    sec.appendChild(_pdEl('div','pd-note','Waiting for the product list…'));sec.appendChild(_pdEl('div','gv-skel pd-skel'));return false;
  }
  if(_pd.reg.state==='error'||_pd.cat.state==='error'){sec.appendChild(_pdEl('div','pd-note','Parcels need the product list and the Shopify catalog; one of them could not be read (see the alert above).'));return false;}
  const P=_pdPar;
  if(P.state==='idle'||P.state==='loading'){
    const l=_pdEl('div','pd-loading');l.setAttribute('role','status');
    l.appendChild(_pdEl('strong','',"Loading Babar's parcels"));
    const pr=_pdEl('div','pd-prog',_pdProgText());pr.id='pd-prog';l.appendChild(pr);
    l.appendChild(_pdEl('div','pd-note','Order lines, then orders, then courier records. The product list and stock are on the Stock tab and are already loaded.'));
    sec.appendChild(l);sec.appendChild(_pdEl('div','gv-skel pd-skel'));return false;
  }
  if(P.state==='error'){sec.appendChild(_pdAlert('Parcels could not be read',P.err+' Nothing is shown rather than a partial list.',()=>_pdMaybeParcels(true)));return false;}
  if(P.data.empty){sec.appendChild(_pdEl('div','empty','No products are in Project Denim yet, so there are no parcels to track.'));return false;}
  return true;
}
// A tab's long explanation lives behind an info button next to its title (collapsed by default; the text stays in the page, hidden, so it is never lost). The open state is kept across repaints.
let _pdInfoOpen={};
function _pdSecHead(sec,title){const h=_pdEl('div','pd-sech');h.appendChild(_pdEl('h2','pd-h2',title));sec.appendChild(h);return h;}
function _pdSecInfo(sec,h,key,text){
  const id='pd-info-'+key,open=!!_pdInfoOpen[key];
  const b=_pdEl('button','pd-info'+(open?' on':''));b.setAttribute('type','button');b.setAttribute('aria-expanded',open?'true':'false');b.setAttribute('aria-controls',id);b.setAttribute('aria-label','About this tab');
  b.appendChild(pdv2Icon('info'));b.appendChild(_pdEl('span','pd-info-t','About'));
  h.appendChild(b);
  const p=_pdEl('p','pd-note pd-intro',text);p.id=id;if(!open)p.setAttribute('hidden','');sec.appendChild(p);
  b.addEventListener('click',()=>{const o=!_pdInfoOpen[key];_pdInfoOpen[key]=o;b.classList.toggle('on',o);b.setAttribute('aria-expanded',o?'true':'false');if(o)p.removeAttribute('hidden');else p.setAttribute('hidden','');});
}
function _pdParcelsSection(){
  const sec=_pdEl('section','pd-panel pd-parcels');
  const hd=_pdSecHead(sec,'Parcels');
  if(!_pdGate(sec))return sec;
  const P=_pdPar;
  const d=P.data;
  _pdSecInfo(sec,hd,'parcels','Shopify orders with Babar products, joined to PostEx by order number. Orders synced from '+(d.shopFrom?pdDayText(d.shopFrom):'(unknown)')+' · PostEx records start '+(d.pxFrom?pdDayText(d.pxFrom):'(unknown)')+
    ' · earliest Babar parcel '+(d.stats.earliestOrder?pdDayText(d.stats.earliestOrder):'-')+' · read '+pdAgeWords(P.at)+'.');
  if(d.unmatched.lines)sec.appendChild(_pdEl('div','pd-msg err',d.unmatched.lines+' order line(s) could not be matched to a project product (see "Check the numbers").'));
  const T=_pdEl('div','pd-tiles pd-ptiles');T.id='pd-ptiles';_pdTilesInto(T);sec.appendChild(T);
  sec.appendChild(_pdFilterBar());
  const L=_pdEl('div','pd-plist');L.id='pd-plist';L.appendChild(_pdListContent());sec.appendChild(L);
  if(pdv2rlCan('fullParcels'))sec.appendChild(_pdReconNode(d)); // the read counts and SKU matching notes describe the raw loader: partner logins read the server projection instead
  return sec;
}

/* ── Stage 3 rendering ────────────────────────────────────────────────────────────────────────────────────────────── */
// The received / not-received marker on a returned parcel (and on any parcel that has a receipt). Never says "not received" when the receipts could not be read.
function _pdRcvChip(p){
  const r=pdReceiptOf(p.cn);
  const mk=(cls,icon,text)=>{const c=_pdEl('span','pd-chip pd-chip-rcv '+cls);c.appendChild(_pdIconG(icon));c.appendChild(_pdEl('span','pd-chip-t',text));return c;};
  if(r.kind==='received'){
    const d=r.doc,full=!d.partial;
    return mk('pd-rcv-yes','delivered','Received back '+pdDayText(d.receivedDay)+(full?'':' (partial)')+(p.bucket!=='returned'?' - PostEx: '+(p.raw||'not returned'):''));
  }
  if(p.bucket!=='returned')return null;
  if(r.kind==='unavailable')return mk('pd-rcv-na','unmapped','Receipt status unavailable');
  if(r.kind==='pending')return null;
  const days=pdDaysSince(p.pxDay);
  return mk('pd-rcv-no','circle',(r.kind==='void'?'Receipt voided - not received':'Not received yet')+(days==null?'':' · booked '+days+' d ago'));
}
function _pdVoidBox(cn){
  const box=_pdEl('div','pd-voidbox');
  const i=document.createElement('input');i.setAttribute('type','text');i.className='pd-in';i.id='pd-void-reason';i.setAttribute('placeholder','Why is this receipt being voided?');i.setAttribute('autocomplete','off');i.setAttribute('maxlength','500');i.value=_pdVoidReason;
  i.addEventListener('input',()=>{_pdVoidReason=i.value;});
  box.appendChild(i);
  box.appendChild(_pdBtn('Void receipt','pd-btn-danger',()=>pdVoidReceipt(cn,_pdVoidReason),!!_pdRetBusy[cn]));
  box.appendChild(_pdBtn('Cancel','',()=>pdAskVoid(cn)));
  return box;
}
function _pdRcvLinesText(d){
  return (d.lines||[]).map(l=>l.title+(l.size?' · '+l.size:'')+': '+l.qtyBack+' of '+l.qtySent+(l.qtyBack>0&&l.condition!=='good'?' ('+l.condition+')':'')).join('; ');
}
function _pdReceiptNode(d){
  const n=_pdEl('div','pd-rcv-in');
  const kv=(k,v)=>{const r=_pdEl('div','pd-kv');r.appendChild(_pdEl('span','pd-k',k));r.appendChild(_pdEl('span','pd-v',v===''||v==null?'-':v));n.appendChild(r);};
  kv('Received',pdDayText(d.receivedDay)+' by '+(d.receivedByName||d.receivedBy)+' ('+(d.method==='scan'?'scan':'picked from the list')+')');
  if(d.unmatched)kv('Flag','The CN was not on PostEx when this was recorded');
  else kv('Lines',_pdRcvLinesText(d));
  if(d.statusMismatch)kv('Flag','PostEx did not say returned at the time (it said: '+((d.snap&&d.snap.status)||'unknown')+')');
  if(d.note)kv('Note',d.note);
  if(Array.isArray(d.priorVoids)&&d.priorVoids.length)kv('Earlier receipts voided',String(d.priorVoids.length));
  return n;
}
function _pdScanBox(){
  const box=_pdEl('div','pd-scan');
  const lab=_pdEl('label','pd-scan-l','Scan or type the CN on the returned box (or the order number)');lab.setAttribute('for','pd-scan');box.appendChild(lab);
  const row=_pdEl('div','pd-scan-row');
  const i=document.createElement('input');i.setAttribute('type','text');i.className='pd-in pd-scan-in';i.id='pd-scan';
  i.setAttribute('autocomplete','off');i.setAttribute('autocapitalize','characters');i.setAttribute('spellcheck','false');i.setAttribute('inputmode','text');
  i.setAttribute('placeholder','Click here, then scan');i.value=_pdScanText;
  i.addEventListener('input',()=>{_pdScanText=i.value;});
  i.addEventListener('keydown',e=>{if(e&&e.key==='Enter'){if(e.preventDefault)e.preventDefault();pdScan(i.value);}});
  row.appendChild(i);
  row.appendChild(_pdBtn('Find','pd-btn-primary',()=>pdScan(i.value)));
  box.appendChild(row);
  if(_pdRcvSession)box.appendChild(_pdEl('div','pd-note pd-scan-n',_pdRcvSession+' received in this session'));
  return box;
}
function _pdFormNode(rs){
  const f=_pdEl('div','pd-rcv-form');const p=rs.parcel;
  const kv=(k,v)=>{const r=_pdEl('div','pd-kv');r.appendChild(_pdEl('span','pd-k',k));r.appendChild(_pdEl('span','pd-v',v===''||v==null?'-':v));f.appendChild(r);};
  f.appendChild(_pdEl('h3','pd-h3',rs.unmatched?'Record a parcel PostEx does not know':'Receive back'));
  kv('Courier CN',rs.cn);
  if(p){
    kv('Order','#'+p.orderNumber+(p.day?' · '+pdDayText(p.day):''));
    kv('PostEx says',p.raw||'(blank)');
    kv('COD (whole parcel)',p.cod==null?'not recorded':pdMoney(p.cod));
  }
  if(rs.priorDoc&&rs.priorDoc.status==='void')f.appendChild(_pdEl('div','pd-note','An earlier receipt for this CN was voided; this will be a second receipt and the first stays on record.'));
  if(rs.unmatched)f.appendChild(_pdEl('div','pd-note pd-warn','This CN is not in the PostEx data (the parcel may be newer than the last sync). It is saved flagged "unmatched" with no lines; the note says what it is.'));
  if(rs.mmNeeded){
    const w=_pdEl('div','pd-msg err','PostEx does not show this parcel as returned (it says: '+(p.raw||'blank')+'). Receive it only if the box really is here.');w.setAttribute('role','alert');f.appendChild(w);
    if(!rs.mmOk)f.appendChild(_pdBtn('Yes, the box is here: receive anyway','',pdConfirmMismatch));
    else f.appendChild(_pdEl('div','pd-note','Confirmed: it will be saved flagged "PostEx did not say returned".'));
  }
  if(p){
    p.items.forEach((it,i)=>{
      const l=rs.form.lines[i]||{};
      const row=_pdEl('div','pd-rline');
      const lab=_pdEl('div','pd-rline-t');lab.appendChild(_pdEl('span','pd-rline-n',it.title));lab.appendChild(_pdEl('span','pd-rline-m',(it.size?'size '+it.size:'size ?')+' · sent '+it.qty));row.appendChild(lab);
      const q=document.createElement('input');q.setAttribute('type','number');q.setAttribute('min','0');q.setAttribute('max',String(it.qty));q.setAttribute('step','1');q.className='pd-in pd-rline-q';q.id='pd-q-'+i;q.setAttribute('aria-label','Quantity back: '+it.title+' '+(it.size||''));
      q.value=String(l.qtyBack==null?'':l.qtyBack);q.addEventListener('change',()=>{pdFormSet(i,'qty',q.value);_pdPaint();});row.appendChild(q);
      const c=document.createElement('select');c.className='pd-in pd-rline-c';c.id='pd-c-'+i;c.setAttribute('aria-label','Condition: '+it.title+' '+(it.size||''));
      PDR_CONDITIONS.forEach(k=>{const op=document.createElement('option');op.setAttribute('value',k);op.textContent=k==='good'?'Good':k==='damaged'?'Damaged':'Missing (none back)';if(l.condition===k)op.setAttribute('selected','');c.appendChild(op);});
      c.value=l.condition;c.addEventListener('change',()=>{pdFormSet(i,'cond',c.value);_pdPaint();});row.appendChild(c);
      f.appendChild(row);
    });
    if(p.mixed)f.appendChild(_pdEl('div','pd-note','This is a mixed parcel: '+(p.orderLines-p.babarLines)+' other line(s) in the box are not Project Denim and are not recorded here.'));
  }
  const nl=_pdEl('label','pd-f');nl.appendChild(_pdEl('span','pd-f-l',rs.unmatched?'Note (required)':'Note (optional)'));
  const ta=document.createElement('textarea');ta.className='pd-in pd-rcv-note';ta.id='pd-rcv-note';ta.setAttribute('rows','2');ta.setAttribute('maxlength','500');ta.value=rs.form.note;
  ta.addEventListener('input',()=>pdFormSet(0,'note',ta.value));nl.appendChild(ta);f.appendChild(nl);
  if(rs.msg){const m=_pdEl('div','pd-msg err',rs.msg);m.setAttribute('role','alert');f.appendChild(m);}
  const b=_pdEl('div','pd-rcv-b');
  b.appendChild(_pdBtn(rs.busy?'Saving…':'Receive back','pd-btn-primary',pdSaveReceipt,!!rs.busy||(!!rs.mmNeeded&&!rs.mmOk)));
  b.appendChild(_pdBtn('Cancel','',pdClearScan,!!rs.busy));
  f.appendChild(b);
  return f;
}
function _pdScanResult(){
  const rs=_pdRs;if(!rs)return null;
  const box=_pdEl('div','pd-rcv pd-rcv-'+rs.kind);box.id='pd-rcv';
  const msg=(cls,t)=>{const m=_pdEl('div','pd-msg '+cls,t);m.setAttribute('role',cls==='err'?'alert':'status');box.appendChild(m);};
  if(rs.kind==='loading'){msg('','Looking up '+(rs.cn||rs.input||'')+'…');return box;}
  if(rs.kind==='invalid'){msg('err','"'+rs.input+'" is not a CN this page can store (6 to 40 letters, digits or dashes). Nothing was written.');box.appendChild(_pdBtn('Clear','',pdClearScan));return box;}
  if(rs.kind==='noboard'){msg('err','The parcel list is not loaded yet, so "'+rs.input+'" cannot be checked. Wait for the Parcels to finish loading, or press Refresh, then scan again. Nothing was written.');return box;}
  if(rs.kind==='error'){msg('err',rs.err);box.appendChild(_pdBtn('Clear','',pdClearScan));return box;}
  if(rs.kind==='nocn'){msg('err','Order #'+rs.parcel.orderNumber+' has no courier record (no CN), so it cannot be received here.');box.appendChild(_pdBtn('Clear','',pdClearScan));return box;}
  if(rs.kind==='badcn'){msg('err','The CN "'+rs.cn+'" on order #'+rs.parcel.orderNumber+' has characters or a length this page cannot store, so it cannot be received here. Tell an owner.');box.appendChild(_pdBtn('Clear','',pdClearScan));return box;}
  if(rs.kind==='notbabar'){msg('err','Not a Project Denim parcel. '+rs.cn+' is on PostEx (order ref '+String(rs.px&&rs.px.orderRefNumber||'?')+'), but the order has no Babar line. Nothing was written.');box.appendChild(_pdBtn('Clear','',pdClearScan));return box;}
  if(rs.kind==='notfound'){
    msg('err','CN '+rs.cn+' was not found in the PostEx data. The parcel may be newer than the last PostEx sync, or the scan may be wrong. Nothing was written.');
    const b=_pdEl('div','pd-rcv-b');b.appendChild(_pdBtn('Record anyway (flagged unmatched)','',pdRecordUnmatched));b.appendChild(_pdBtn('Clear','',pdClearScan));box.appendChild(b);return box;
  }
  if(rs.kind==='saved'){
    msg('ok',(rs.again?'Received again: ':'Received back: ')+rs.cn+(rs.unmatched?' (flagged unmatched)':rs.partial?' (partial: not every unit came back)':'')+'. Ready for the next scan.');
    return box;
  }
  if(rs.kind==='already'){
    const r=rs.receipt;
    msg('err','Already received '+pdDayText(r.receivedDay)+' by '+(r.receivedByName||r.receivedBy)+' ('+(r.method==='scan'?'scan':'list')+'). Nothing was written.');
    box.appendChild(_pdReceiptNode(r));
    const b=_pdEl('div','pd-rcv-b');
    b.appendChild(_pdBtn(_pdVoidFor===pdCnNorm(rs.cn||r.trackingNumber)?'Close':'Void this receipt…','',()=>pdAskVoid(rs.cn||r.trackingNumber)));
    b.appendChild(_pdBtn('Clear','',pdClearScan));box.appendChild(b);
    if(_pdVoidFor===pdCnNorm(rs.cn||r.trackingNumber))box.appendChild(_pdVoidBox(pdCnNorm(rs.cn||r.trackingNumber)));
    return box;
  }
  if(rs.kind==='ready'){box.appendChild(_pdFormNode(rs));return box;}
  return box;
}
function _pdReturnedParcels(){return(_pdPar.data&&_pdPar.data.parcels||[]).filter(p=>p.bucket==='returned');}
function _pdReceiptLists(){
  const map=_pdRet.map,all=Object.keys(map).map(k=>map[k]).sort((a,b)=>(Number(b.receivedAt)||0)-(Number(a.receivedAt)||0));
  const active=all.filter(r=>r.status==='received');
  const flagged=active.filter(r=>r.unmatched||r.statusMismatch||r.partial||(r.lines||[]).some(l=>l.condition==='damaged'));
  const voided=all.filter(r=>r.status!=='received');
  const open=_pdReturnedParcels().filter(p=>{const x=map[pdCnNorm(p.cn)];return !(x&&x.status==='received');});
  open.sort((a,b)=>(a.pxDay||'')<(b.pxDay||'')?-1:(a.pxDay||'')>(b.pxDay||'')?1:0);
  return{open,received:active,flagged,voided};
}
function _pdOpenRow(p){
  const li=_pdEl('li','pd-prow');
  const row=_pdEl('div','pd-rrow');
  const a=_pdEl('div','pd-pr-a');a.appendChild(_pdEl('span','pd-pr-no','#'+p.orderNumber));a.appendChild(_pdEl('span','pd-pr-sub',p.cn?'CN '+p.cn:'no CN'));row.appendChild(a);
  const m=_pdEl('div','pd-pr-e');m.appendChild(_pdEl('span','pd-pr-items',_pdItemsText(p)));m.appendChild(_pdEl('span','pd-pr-sub','PostEx: '+(p.raw||'blank')));row.appendChild(m);
  const c=_pdRcvChip(p);const s=_pdEl('div','pd-pr-c');if(c)s.appendChild(c);row.appendChild(s);
  const b=_pdEl('div','pd-rrow-b');if(pdv2rlCan('returnsWrite'))b.appendChild(_pdBtn('Receive','pd-btn-primary',()=>pdPickParcel(p.orderId)));row.appendChild(b);
  li.appendChild(row);return li;
}
function _pdReceiptRow(d){
  const cn=pdCnNorm(d.trackingNumber||d._id),active=d.status==='received';
  const li=_pdEl('li','pd-prow');
  const row=_pdEl('div','pd-rrow');
  const a=_pdEl('div','pd-pr-a');a.appendChild(_pdEl('span','pd-pr-no',d.orderRef||'no order'));a.appendChild(_pdEl('span','pd-pr-sub','CN '+cn));row.appendChild(a);
  const m=_pdEl('div','pd-pr-e');m.appendChild(_pdEl('span','pd-pr-items',d.unmatched?(d.note||'Unmatched parcel'):_pdRcvLinesText(d)));
  m.appendChild(_pdEl('span','pd-pr-sub',(active?'Received ':'Voided ')+pdDayText(active?d.receivedDay:pdPktDayOf(d.voidedAt))+' by '+(active?(d.receivedByName||d.receivedBy):(d.voidedByName||d.voidedBy))+(active?'':' - '+d.voidReason)));row.appendChild(m);
  const s=_pdEl('div','pd-pr-c');
  if(!active)s.appendChild(_pdEl('span','pd-badge','Voided'));
  else{
    if(d.partial)s.appendChild(_pdEl('span','pd-badge warn','Partial'));
    if(d.unmatched)s.appendChild(_pdEl('span','pd-badge warn','Not on PostEx'));
    if(d.statusMismatch)s.appendChild(_pdEl('span','pd-badge warn','PostEx not returned'));
    if((d.lines||[]).some(l=>l.condition==='damaged'))s.appendChild(_pdEl('span','pd-badge warn','Damaged'));
    if(!s.firstChild)s.appendChild(_pdEl('span','pd-badge ok','✓ Received'));
  }
  row.appendChild(s);
  const b=_pdEl('div','pd-rrow-b');
  if(active&&pdv2rlCan('returnsWrite'))b.appendChild(_pdBtn(_pdVoidFor===cn?'Close':'Void…','',()=>pdAskVoid(cn),!!_pdRetBusy[cn]));
  row.appendChild(b);li.appendChild(row);
  if(active&&_pdVoidFor===cn)li.appendChild(_pdVoidBox(cn));
  return li;
}
function pdPktDayOf(ms){const n=Number(ms);return isFinite(n)&&n>0?new Date(n+5*3600000).toISOString().slice(0,10):'';}
function pdSetRcvFilter(k){_pdRcvFilter=['open','received','flagged','voided'].indexOf(k)>-1?k:'open';_pdVoidFor='';_pdPaint();}
function _pdRcvList(L){
  const box=_pdEl('div','pd-rcv-list');box.id='pd-rcv-list';
  const tabs=_pdEl('div','pd-tabs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Returned parcels');
  [['open','Not received yet',L.open.length],['received','Received',L.received.length],['flagged','Flagged',L.flagged.length],['voided','Voided',L.voided.length]].forEach(t=>{
    const b=_pdEl('button','pd-tab'+(_pdRcvFilter===t[0]?' on':''),t[1]+' ('+t[2]+')');b.setAttribute('type','button');b.setAttribute('aria-pressed',_pdRcvFilter===t[0]?'true':'false');b.addEventListener('click',()=>pdSetRcvFilter(t[0]));tabs.appendChild(b);});
  box.appendChild(tabs);
  const ul=_pdEl('ul','pd-plist-ul');
  if(_pdRcvFilter==='open'){
    if(!L.open.length)box.appendChild(_pdEl('div','empty','Every returned parcel on the board has been received.'));
    else{L.open.forEach(p=>ul.appendChild(_pdOpenRow(p)));box.appendChild(ul);}
  }else{
    const rows=L[_pdRcvFilter]||[];
    if(!rows.length)box.appendChild(_pdEl('div','empty',_pdRcvFilter==='received'?'No parcel has been received back yet.':_pdRcvFilter==='flagged'?'Nothing flagged.':'No voided receipts.'));
    else{rows.forEach(d=>ul.appendChild(_pdReceiptRow(d)));box.appendChild(ul);}
  }
  return box;
}
function _pdReturnsSection(){
  const sec=_pdEl('section','pd-panel pd-returns');
  const hd=_pdSecHead(sec,'Returns: received at the warehouse');
  _pdSecInfo(sec,hd,'returns','PostEx saying "Returned" does not mean the box is here. Scan the CN on the returned box (or pick a parcel from the list) to record that the warehouse has it. Saving needs a connection.');
  if(!_pdGate(sec))return sec;
  if(_pdRet.state==='error')sec.appendChild(_pdAlert('Receipt records could not be read',_pdRet.err+' Receipt status is unavailable, so no parcel is shown as received or not received.',pdLoadReturns));
  const L=_pdReceiptLists(),ok=_pdRet.state==='ok';
  const tiles=_pdEl('div','pd-tiles pd-rtiles');
  tiles.appendChild(_pdTile(_pdReturnedParcels().length,'Returned at PostEx'));
  tiles.appendChild(_pdTile(ok?L.open.length:null,'Not received yet',ok?'':'unavailable'));
  tiles.appendChild(_pdTile(ok?L.received.length:null,'Received back',ok?'':'unavailable'));
  tiles.appendChild(_pdTile(ok?L.flagged.length:null,'Flagged',ok?'':'unavailable'));
  sec.appendChild(tiles);
  if(pdv2rlCan('returnsWrite'))sec.appendChild(_pdScanBox());   // Babar and accounts read the receipts, they do not record them
  const r=_pdScanResult();if(r)sec.appendChild(r);
  if(_pdRet.state==='loading'||_pdRet.state==='idle'){sec.appendChild(_pdEl('div','pd-note','Reading the receipt records…'));sec.appendChild(_pdEl('div','gv-skel pd-skel'));return sec;}
  if(ok)sec.appendChild(_pdRcvList(L));
  return sec;
}

/* ── Stage 4 rendering (createElement + textContent only) ─────────────────────────────────────────────────────── */
let _pdPay={status:'',q:'',flagged:false,cs:'',rng:'all',cf:'',ct:'',mode:'cpr',limit:PD_PX_PAGE,open:''};
function _pdPayOf(id){return PD_PAY.filter(b=>b.id===id)[0]||PD_PAY[PD_PAY.length-1];}
function _pdPayChip(p){
  const st=pdPayState(p,pdPktDay()),b=_pdPayOf(st.id);
  const c=_pdEl('span','pd-chip pd-chip-pay pd-pay-'+b.id);
  c.appendChild(_pdIconG(b.icon));
  c.appendChild(_pdEl('span','pd-chip-t',b.label+(st.overdue?' · overdue':'')));
  return c;
}
function _pdMon(n){return n==null?'-':(n<0?'-':'')+pdMoney(Math.abs(n));}
// The payment lines of the Stage 2 parcel detail.
function _pdPayKv(p,add){
  const st=pdPayState(p,pdPktDay()),y=p.pay;
  add('Payment',_pdPayOf(st.id).label+(st.overdue?' · overdue ('+st.days+' days since delivery)':'')+(st.sub?' · '+st.sub:''));
  if(!y)return;
  if(y.c1)add('CPR (receipt 1)',y.c1+(y.d1?' · '+pdDayText(y.d1):' · date not on record'));
  if(y.c2)add('CPR (receipt 2)',y.c2+(y.d2?' · '+pdDayText(y.d2):' · date not on record'));
  if(p.bucket==='delivered'&&y.cod!==null)add('Expected net (whole parcel)',pdMoney(y.net)+' = COD '+pdMoney(y.cod)+' - fee '+pdMoney(y.fee)+' - tax '+pdMoney(y.tax)+' (expected, not PostEx\'s confirmed amount)');
  if(p.bucket==='returned')add('Return charge',pdMoney(y.charge)+' (fee '+pdMoney(y.rfee)+' + tax '+pdMoney(y.rtax)+')');
  if(y.settle)add('PostEx settled',y.settleDay?'yes · '+pdDayText(y.settleDay):'yes · date not on record');
  st.flags.forEach(f=>add('Check',f.text));
}
function pdPaySet(k,v){
  if(k==='flagged')_pdPay.flagged=!!v;else if(k==='mode')_pdPay.mode=v==='parcel'?'parcel':'cpr';else _pdPay[k]=String(v==null?'':v);
  _pdPay.limit=PD_PX_PAGE;_pdPay.open='';
  if(k==='status'||k==='mode'||k==='flagged'||k==='cs'){_pdPaint();return;}
  _pdPayRepaint();
}
function pdPayToggle(id){_pdPay.open=_pdPay.open===String(id)?'':String(id);_pdPayRepaint();}
function pdPayMore(){_pdPay.limit+=PD_PX_PAGE;_pdPayRepaint();}
function _pdPayRowNode(p){
  const li=_pdEl('li','pd-prow pd-pay-'+pdPayState(p,pdPktDay()).id);
  const b=_pdEl('div','pd-prow-btn pd-payrow');
  const a=_pdEl('div','pd-pr-a');a.appendChild(_pdEl('span','pd-pr-no','#'+p.orderNumber));a.appendChild(_pdEl('span','pd-pr-sub',p.bucket==='delivered'&&p.deliveryDay?'delivered '+pdDayText(p.deliveryDay):pdDayText(p.day)));b.appendChild(a);
  const st=pdPayState(p,pdPktDay()),y=p.pay||{};
  const c=_pdEl('div','pd-pr-b');c.appendChild(_pdEl('span','pd-pr-cn',p.cn?'CN '+p.cn:'no CN'));
  c.appendChild(_pdEl('span','pd-pr-sub',[y.c1?'CPR '+y.c1+(y.d1?' · '+pdDayText(y.d1):''):'',y.c2?'CPR '+y.c2+(y.d2?' · '+pdDayText(y.d2):''):''].filter(Boolean).join(' · ')||st.sub));b.appendChild(c);
  const s=_pdEl('div','pd-pr-c');s.appendChild(_pdPayChip(p));st.flags.forEach(f=>{s.appendChild(_pdEl('span','pd-badge warn',f.id==='nodate'?'date missing':f.id==='conflict'?'receipt conflict':f.id==='two'?'two receipts':f.id==='parts'?'two parts, one receipt':f.id==='settlenocpr'?'settled, no CPR':'check'));});b.appendChild(s);
  const m=_pdEl('div','pd-pr-d');
  m.appendChild(_pdEl('span','pd-pr-cod',p.bucket==='returned'?'charge '+_pdMon(y.charge?-y.charge:0):(y.net==null?'net -':'net '+pdMoney(y.net))));
  m.appendChild(_pdEl('span','pd-pr-sub',p.bucket==='delivered'&&y.cod!=null?'COD '+pdMoney(y.cod)+(p.mixed?' · mixed parcel':''):(p.mixed?'mixed parcel':'')));b.appendChild(m);
  li.appendChild(b);return li;
}
function _pdGroupNode(g){
  const open=_pdPay.open===g.number;
  const li=_pdEl('li','pd-prow pd-cprg'+(open?' open':''));
  const b=_pdEl('button','pd-prow-btn pd-cprg-btn');b.setAttribute('type','button');b.setAttribute('aria-expanded',open?'true':'false');
  const a=_pdEl('div','pd-pr-a');a.appendChild(_pdEl('span','pd-pr-no','CPR '+g.number));a.appendChild(_pdEl('span','pd-pr-sub',g.day?pdDayText(g.day)+(g.dateDisagree?' (+ other dates)':''):'date not on record'));b.appendChild(a);
  const c=_pdEl('div','pd-pr-b');c.appendChild(_pdEl('span','pd-pr-cn',g.rows.length+' Babar parcel'+(g.rows.length===1?'':'s')));
  c.appendChild(_pdEl('span','pd-pr-sub',g.delivered+' delivered'+(g.returned?' · '+g.returned+' returned':'')+(g.shared?' · '+g.shared+' on two receipts':'')));b.appendChild(c);
  const s=_pdEl('div','pd-pr-c');s.appendChild(pdv2mnCprChip(g));
  if(g.dateDisagree)s.appendChild(_pdEl('span','pd-badge warn','dates differ'));
  if(g.nodate)s.appendChild(_pdEl('span','pd-badge warn','date missing'));
  if(g.notSettled)s.appendChild(_pdEl('span','pd-badge warn',g.notSettled+' not settled'));
  if(g.conflicts)s.appendChild(_pdEl('span','pd-badge warn','receipt conflict'));
  if(g.mixed)s.appendChild(_pdEl('span','pd-badge',g.mixed+' mixed'));
  if(g.shared||g.noAmount)s.appendChild(_pdEl('span','pd-badge warn','total excludes '+(g.shared+g.noAmount)+' parcel(s) with no single amount'));
  b.appendChild(s);
  const m=_pdEl('div','pd-pr-d');m.appendChild(_pdEl('span','pd-pr-cod','net '+_pdMon(g.net)));
  m.appendChild(_pdEl('span','pd-pr-sub','COD '+pdMoney(g.codSum)+(g.chargeSum?' · return charges '+pdMoney(g.chargeSum):'')));b.appendChild(m);
  b.addEventListener('click',()=>pdPayToggle(g.number));li.appendChild(b);
  if(open){
    const d=_pdEl('div','pd-pdetail');
    d.appendChild(_pdEl('div','pd-note','Whole parcels. This CPR also pays parcels that are not Babar\'s, which are not loaded here, so this is the Babar part of the CPR, not its total. Rows add up to the net shown: '+g.rows.filter(r=>r.amount!==null).map(r=>r.amount).join(' + ').replace(/\+ -/g,'- ')+' = '+_pdMon(g.net)+'.'));
    const ul=_pdEl('ul','pd-plist-ul');
    g.rows.forEach(r=>{const n=_pdPayRowNode(r.p);ul.appendChild(n);});
    d.appendChild(ul);li.appendChild(d);
  }
  return li;
}
function _pdPayListContent(){
  const box=_pdEl('div','pd-plist-in');
  const d=_pdPar.data;if(!d||!d.parcels)return box;
  const today=pdPktDay();
  if(_pdPay.mode==='cpr'){
    const gs=pdv2mnPayFiltered(d.parcels,pdv2mnPayFilter(),today).groups,all=pdCprGroups(d.parcels,today);
    let net=0;gs.forEach(g=>{net+=g.net;});
    box.appendChild(_pdEl('div','pd-count',gs.length+' CPR number'+(gs.length===1?'':'s')+(gs.length!==all.length?' (filtered from '+all.length+')':'')+' · net in view '+_pdMon(net)+' (Babar parcels only, whole parcels)'));
    if(!gs.length){box.appendChild(_pdEl('div','empty',all.length?'No CPR matches these filters.':'No Babar parcel carries a CPR number yet.'));return box;}
    const ul=_pdEl('ul','pd-plist-ul');
    gs.slice(0,_pdPay.limit).forEach(g=>ul.appendChild(_pdGroupNode(g)));box.appendChild(ul);
    if(gs.length>_pdPay.limit)box.appendChild(_pdBtn('Show more ('+(gs.length-_pdPay.limit)+' left)','',pdPayMore));
    return box;
  }
  const f=pdv2mnPayFiltered(d.parcels,pdv2mnPayFilter(),today).parcels;
  let net=0;f.forEach(p=>{const y=p.pay;if(!y)return;if(p.bucket==='returned')net-=y.charge;else if(y.net!=null)net+=y.net;});
  box.appendChild(_pdEl('div','pd-count','Showing '+Math.min(f.length,_pdPay.limit)+' of '+f.length+' parcels'+(f.length!==d.parcels.length?' (filtered from '+d.parcels.length+')':'')+' · expected net in view '+_pdMon(net)+' (whole parcels)'));
  if(!f.length){box.appendChild(_pdEl('div','empty',d.parcels.length?'No parcels match these filters.':'No Babar parcels were found in the orders read.'));return box;}
  const ul=_pdEl('ul','pd-plist-ul');
  f.slice(0,_pdPay.limit).forEach(p=>ul.appendChild(_pdPayRowNode(p)));box.appendChild(ul);
  if(f.length>_pdPay.limit)box.appendChild(_pdBtn('Show more ('+(f.length-_pdPay.limit)+' left)','',pdPayMore));
  return box;
}
function _pdPayRepaint(){
  const h=typeof document!=='undefined'&&document.getElementById?document.getElementById('pd-paylist'):null;
  if(!h){_pdPaint();return;}
  while(h.firstChild)h.removeChild(h.firstChild);
  h.appendChild(_pdPayListContent());
}
function _pdPaymentsSection(){
  const sec=_pdEl('section','pd-panel pd-payments pdv2-mn');
  const hd=_pdSecHead(sec,'Payments: CPR numbers');
  if(!_pdGate(sec))return sec;
  const d=_pdPar.data,today=pdPktDay();
  _pdSecInfo(sec,hd,'payments','A parcel counts as remitted when PostEx has given it a CPR (courier payment receipt) number and marks it settled. Amounts are the EXPECTED net per whole parcel (COD - fee - tax), taken from PostEx\'s record; they have not been held against a real CPR PDF, and a mixed parcel\'s money includes the other products. Babar\'s share is not worked out here. Read '+pdAgeWords(_pdPar.at)+'; no extra reads.');
  const s=pdPayStats(d.parcels,today);
  sec.appendChild(pdv2mnPayKpis(d.parcels,today));
  sec.appendChild(_pdEl('p','pd-note','Parcels: '+s.total+' = '+PD_PAY.filter(b=>s.by[b.id].n).map(b=>s.by[b.id].n+' '+b.label.toLowerCase()).join(' + ')+'. '+s.cprs+' distinct CPR number(s) among them.'));
  const st=[['','All',s.total]].concat(PD_PAY.filter(b=>!((b.id==='noamount'||b.id==='unknown'||b.id==='nocod')&&!s.by[b.id].n)).map(b=>[b.id,b.label,s.by[b.id].n,'pd-pay-'+b.id]));
  const chips=pdv2mnChips(st,_pdPay.status,v=>pdPaySet('status',v),'Payment state');chips.id='pd-paytiles';sec.appendChild(chips);
  sec.appendChild(pdv2mnSeg([['cpr','By CPR number'],['parcel','By parcel']],_pdPay.mode,v=>pdPaySet('mode',v),'Payments grouping'));
  if(_pdPay.mode==='cpr'){
    const gs=pdCprGroups(pdPayFilter(d.parcels,Object.assign({},_pdPay,{status:_pdPay.status}),today),today),np=gs.filter(g=>pdv2mnCprState(g)==='pending').length;
    sec.appendChild(pdv2mnChips([['pending','Pending',np],['settled','Settled',gs.length-np]],_pdPay.cs,v=>pdPaySet('cs',v),'CPR state'));
  }
  const bar=_pdEl('div','pd-filters pd-fcard');
  bar.appendChild(pdv2mnPayRangeButton());
  bar.appendChild(_pdSearchField('pd-pay-q','CPR number, CN, order #, product',_pdPay.q,v=>pdPaySet('q',v)));
  bar.appendChild(_pdSwitchField('pd-pay-flagged','Gaps and checks only',_pdPay.flagged,v=>pdPaySet('flagged',v)));
  bar.appendChild(pdv2mnPrintButton('payments'));
  sec.appendChild(bar);
  const L=_pdEl('div','pd-plist');L.id='pd-paylist';L.appendChild(_pdPayListContent());sec.appendChild(L);
  return sec;
}

function _pdBuild(){
  const root=_pdEl('div','pd-wrap');
  const head=_pdEl('div','pd-head');
  const ht=_pdEl('div','pd-head-t');
  const st=_pdEl('div','pd-sub');
  let fresh;
  if(_pd.snap.state==='ok')fresh='Stock as of '+(pdDayText(_pd.snap.day)||_pd.snap.day||'')+' ('+pdAgeWords(_pd.snap.ms)+')';
  else if(_pd.snap.state==='loading'||_pd.snap.state==='idle')fresh='Stock: reading…';
  else fresh='Stock: unavailable';
  st.appendChild(_pdEl('span','pd-sub-s','Supplier: '+PD_SUPPLIER));
  st.appendChild(_pdEl('span','pd-sub-f',fresh));
  ht.appendChild(st);
  head.appendChild(ht);
  const hb=_pdEl('div','pd-head-b');
  hb.appendChild(_pdBtn('Refresh','',pdReload));
  if(pdv2rlCan('registryWrite'))hb.appendChild(_pdBtn(_pd.importOpen?'Close import':'Import from Shopify','pd-btn-primary',pdToggleImport));
  head.appendChild(hb);
  root.appendChild(head);
  if(_pd.msg){const m=_pdEl('div','pd-msg '+_pd.msg.kind,_pd.msg.text);m.setAttribute('role',_pd.msg.kind==='err'?'alert':'status');root.appendChild(m);}
  if(_pd.snap.state==='error')root.appendChild(_pdAlert('Stock snapshot could not be read',_pd.snap.err+' Stock is shown as unavailable, not zero.',pdLoadSnapshot));
  else if(_pd.snap.state==='none')root.appendChild(_pdAlert('No stock snapshot',_pd.snap.err+' Stock is shown as unavailable.',pdLoadSnapshot));
  if(_pd.reg.state==='error'){root.appendChild(_pdAlert('The Project Denim registry could not be read',_pd.reg.err,pdLoadRegistry));}
  const loading=_pd.reg.state==='loading'||_pd.reg.state==='idle';
  if(loading)root.appendChild(pdv2Skel(3));
  const active=_pd.reg.rows.filter(r=>r.active!==false);
  if(pdv2rlTabs().length&&!pdv2rlTabOk(_pdView))_pdView=pdv2rlTabs()[0]; // a role never sits on a tab it does not have (Restock login opens on Restock)
  root.appendChild(pdv2Nav({items:pdv2rlTabs().map(id=>id==='ledger'||id==='costs'?[id,PD_TAB_LABELS[id],id]:id==='supplied'?[id,PD_TAB_LABELS[id],'delivered']:[id,PD_TAB_LABELS[id]]),active:_pdView,onPick:pdSetView,label:'Project Denim view'}));
  if(_pdView==='overview')root.appendChild(pdv2ovSection());
  if(_pdView==='restock')root.appendChild(pdv2rsSection());
  if(_pdView==='parcels')root.appendChild(_pdParcelsSection());
  if(_pdView==='payments')root.appendChild(_pdPaymentsSection());
  if(_pdView==='statement')root.appendChild(_pdStatementSection());
  if(_pdView==='returns')root.appendChild(_pdReturnsSection());
  if(_pdView==='ledger')root.appendChild(pdv2lgSection());
  if(_pdView==='costs')root.appendChild(pdv2csSection());
  if(_pdView==='supplied'&&typeof pdv2inSection==='function')root.appendChild(pdv2inSection());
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
  if(_pd.importOpen&&pdv2rlCan('registryWrite'))root.appendChild(_pdImportPanel());
  if(pdv2chCanUse())root.appendChild(pdv2chFab());
  return root;
}
/* ── Stage 5 (Dec 2026): the Babar revenue-share STATEMENT. Derived and read-only: it computes from the parcels Stages 2-4 already loaded and NEVER pays, posts or writes
   to Master Accounts. The only write is the settings document project_denim_settings/main (the constants below). Source: Groovy x Babar Enterprises Term Sheet (23 Sep 2026,
   10 pages; "not a binding contract", p2 and p10). Page numbers below are that PDF's.
   Net Pool per unit sold = Realised Selling Price - (manufacturing 1,500 + trims & packing 56.50 (NOT FINAL) + RTO freight 39 + government tax + marketing 300 + delivery subsidy where it applies) (p2).
   Babar receives per unit = 1,500 + 40% of Net Pool; Groovy 60% (p2, p6). The sheet's worked examples (p5) are reproduced by pdStmtLine (see the tests); they omit the 22 courier polybag
   (p3 table: 22 per ORDER, Groovy, deducted), which this page does deduct - so a statement here is 22 per order lower in the pool than the p5 tables.
   Integer paisa inside, whole rupees out, rounded ONCE per line (the total cost of the line, half up, as the sheet does: 2,063.5 -> 2,064). */
const PD_STMT_COLLECTION='project_denim_settings';
const PD_STMT_DEFAULTS={manufacturing:1500,trims:56.5,rto:39,marketing:300,polybag:22,taxCod:4,taxOnline:6,babarPct:40};
const PD_STMT_KEYS=['manufacturing','trims','rto','marketing','polybag','taxCod','taxOnline','babarPct'];
const PD_STMT_FIELDS=PD_STMT_KEYS.concat(['updatedAt','updatedBy']);
const PD_STMT_BOUNDS={manufacturing:[0,100000],trims:[0,10000],rto:[0,10000],marketing:[0,10000],polybag:[0,10000],taxCod:[0,100],taxOnline:[0,100],babarPct:[0,100]};
const PD_STMT_FLOOR=2800,PD_STMT_SUBSIDY_FROM=10000; // price ladder floor (p2) and the order value from which delivery is free (p3)
const PD_STMT_META={
  manufacturing:{label:'Manufacturing, per unit (Babar cost recovery)',unit:'Rs',note:'Term sheet p2, p3: 1,500 average; fixed for 6 months (p8 8.5).'},
  trims:{label:'Trims and packing, per unit',unit:'Rs',note:'p2: 56.50 = buttons 45.00 + polybag 11.50 (p3). NOT FINAL.'},
  rto:{label:'RTO freight, per unit sold (blended)',unit:'Rs',note:'p3: a flat 39 on every unit sold, nothing extra per returned parcel. The sheet quotes both 16% (p3, p7) and 18% (p3 table, p6, p8) return rates.'},
  marketing:{label:'Marketing, per unit',unit:'Rs',note:'p2: 300 may vary. p8 (8.4): actual verified spend, not a fixed allowance - actual vs 300 is not computed here.'},
  polybag:{label:'Courier polybag, per ORDER',unit:'Rs',note:'p3: 22 per order, split across the Babar units in that order (the p5 examples leave it out).'},
  taxCod:{label:'Government tax, cash on delivery',unit:'%',note:'p2: 4% of the realised price.'},
  taxOnline:{label:'Government tax, online prepaid',unit:'%',note:'p3: 6% (3% bank, 2% SST, 1% WHT).'},
  babarPct:{label:'Babar revenue share',unit:'%',note:'p2: 40% of the Net Pool.'}
};
// Every flag: sev 'warn' (an ambiguity the owner should look at) or 'note' (always true of a row, said once).
const PD_STMT_FLAGS={
  listprice:{sev:'note',text:'Price is the Shopify line price before any order discount: order discounts are not loaded, so the discount is unavailable and the realised price equals it.'},
  codes:{sev:'warn',text:'A discount code was used on this order: the realised price may be lower than shown.'},
  subsidy:{sev:'warn',text:'Order of Rs 10,000 or more: free delivery borne by Groovy (a subsidy) - the amount is not defined, so nothing is deducted.'},
  mixed:{sev:'warn',text:'Mixed order: only the Babar lines are computed; the courier receipt covers the whole parcel.'},
  floor:{sev:'warn',text:'Price below the 2,800 list floor (p2): still computed.'},
  negpool:{sev:'warn',text:'Negative Net Pool: Babar keeps its recovery, nothing is clawed back; the shortfall is information (p8 8.3 would share it 60/40).'},
  refunded:{sev:'warn',text:'Part of this line was refunded in Shopify: counted as sold because it was remitted.'},
  tworcpt:{sev:'warn',text:'Two courier receipts: the earliest CPR date places it in a month.'},
  partialdate:{sev:'warn',text:'One of the two receipts has no date: the other one places it.'},
  conflict:{sev:'warn',text:'PostEx sent a different receipt number than the one stored (the first was kept).'}
};
const PD_STMT_WHY={nomethod:'payment method unknown (PostEx has no COD figure)',badqty:'quantity is not a whole number above 0',badprice:'price is missing or not above 0',nodate:'no CPR date on record, so it cannot be placed in a month'};
const _pdPaise=x=>Math.round(x*100);
const _pdHalfUp=(num,den)=>Math.floor((2*num+den)/(2*den)); // num >= 0
function pdStmtParseAmount(s){const t=String(s==null?'':s).trim();return/^\d{1,7}(\.\d{1,2})?$/.test(t)?Number(t):null;}
// The settings in force: every value checked on its own against its bounds, a bad or missing one falls back to the default; `fell` names the fallbacks of a document that existed.
function pdStmtSettings(raw){
  const v={},fell=[],has=!!(raw&&typeof raw==='object');
  PD_STMT_KEYS.forEach(k=>{const n=has?raw[k]:undefined,b=PD_STMT_BOUNDS[k];
    if(typeof n==='number'&&isFinite(n)&&n>=b[0]&&n<=b[1])v[k]=Math.round(n*100)/100;else{v[k]=PD_STMT_DEFAULTS[k];if(has)fell.push(k);}});
  return{v,fell};
}
// The one builder of the settings document (the emulator test writes with it). vals: {key: number|string}.
function pdStmtBuildSettings(vals,user,now){
  const doc={},problems=[];
  PD_STMT_KEYS.forEach(k=>{
    const raw=vals&&vals[k],n=typeof raw==='number'?(isFinite(raw)&&Math.round(raw*100)===raw*100?raw:null):pdStmtParseAmount(raw),b=PD_STMT_BOUNDS[k];
    if(n===null||n<b[0]||n>b[1]){problems.push(PD_STMT_META[k].label+': a number from '+b[0]+' to '+b[1]+' with at most two decimals.');return;}
    doc[k]=n;
  });
  doc.updatedAt=now;doc.updatedBy=String(user||'');
  return{ok:!problems.length,doc,problems};
}
// Share a total (paisa) over n slots so the parts sum exactly: the first (total mod n) slots get one paisa more.
function pdStmtSplit(totalPaise,n){
  const out=[];if(!(n>0))return out;
  const base=Math.floor(totalPaise/n),rem=totalPaise-base*n;
  for(let i=0;i<n;i++)out.push(base+(i<rem?1:0));
  return out;
}
// One line: qty units of one product at one price. method 'cod' | 'online'. polyPaise = this line's share of the order's courier polybag.
function pdStmtLine(o){
  const set=o.set||PD_STMT_DEFAULTS,qty=o.qty,price=o.price;
  if(!(Number.isInteger(qty)&&qty>0&&qty<=1000))return{ok:false,why:'badqty'};
  if(!(typeof price==='number'&&isFinite(price)&&price>0))return{ok:false,why:'badprice'};
  if(o.method!=='cod'&&o.method!=='online')return{ok:false,why:'nomethod'};
  const realised=_pdHalfUp(_pdPaise(price)*qty,100);
  const rate=o.method==='cod'?set.taxCod:set.taxOnline;
  const taxP=_pdHalfUp(realised*100*Math.round(rate*100),10000);
  const manuP=_pdPaise(set.manufacturing)*qty,trimsP=_pdPaise(set.trims)*qty,rtoP=_pdPaise(set.rto)*qty,mktP=_pdPaise(set.marketing)*qty,polyP=o.polyPaise||0;
  const costs=_pdHalfUp(manuP+trimsP+rtoP+mktP+taxP+polyP,100);
  const pool=realised-costs;
  let babar=0,groovy=pool;
  if(pool>0){babar=_pdHalfUp(pool*Math.round(set.babarPct*100),10000);groovy=pool-babar;}
  const recovery=_pdHalfUp(manuP,100);
  return{ok:true,qty,unit:price,realised,method:o.method,taxRate:rate,
    ded:{manufacturing:manuP/100,trims:trimsP/100,rto:rtoP/100,marketing:mktP/100,tax:taxP/100,polybag:polyP/100},
    costs,pool,shortfall:pool<0?-pool:0,groovy,babar,recovery,receives:recovery+babar};
}
function pdStmtMethod(p){const c=p&&p.pay?p.pay.cod:null;return c===null||c===undefined?'unknown':(c>0?'cod':'online');}
// Is this parcel's Babar money sold, and in which month? Sold = delivered AND a CPR number AND settled (Stage 4's rule), dated by the CPR date (d1 / d2).
function pdStmtSold(p){
  const y=p&&p.pay;
  if(!y||!p)return{sold:false,kind:'norecord'};
  if(p.bucket==='returned')return{sold:false,kind:'returned'};
  if(p.bucket!=='delivered')return{sold:false,kind:'notdelivered'};
  const cprs=[];if(y.c1)cprs.push({no:y.c1,day:y.d1||''});if(y.c2&&y.c2!==y.c1)cprs.push({no:y.c2,day:y.d2||''});
  if(!cprs.length)return{sold:false,kind:'nocpr'};
  if(!(y.settle||(y.c1&&y.c2)))return{sold:false,kind:'notsettled'};
  const days=cprs.map(c=>c.day).filter(Boolean).sort(),flags=[];
  if(cprs.length>1)flags.push('tworcpt');
  if(y.conflict)flags.push('conflict');
  if(!days.length)return{sold:false,kind:'nodate',cprs:cprs.map(c=>c.no)};
  if(days.length<cprs.length)flags.push('partialdate');
  return{sold:true,day:days[0],month:days[0].slice(0,7),cprs:cprs.map(c=>c.no),flags};
}
function pdStmtMonths(parcels){
  const m={};(parcels||[]).forEach(p=>{const s=pdStmtSold(p);if(s.sold)m[s.month]=1;});
  return Object.keys(m).sort().reverse();
}
function pdStmtMonthOk(m){return/^\d{4}-(0[1-9]|1[0-2])$/.test(String(m||''));}
function pdStmtMonthText(m){
  if(!pdStmtMonthOk(m))return'';
  const n=['January','February','March','April','May','June','July','August','September','October','November','December'];
  return n[Number(m.slice(5,7))-1]+' '+m.slice(0,4);
}
const _pdSEmpty=()=>({lines:0,qty:0,realised:0,costs:0,pool:0,groovy:0,babar:0,recovery:0,receives:0,shortfall:0});
function _pdSAdd(t,l){t.lines++;t.qty+=l.qty;t.realised+=l.realised;t.costs+=l.costs;t.pool+=l.pool;t.groovy+=l.groovy;t.babar+=l.babar;t.recovery+=l.recovery;t.receives+=l.receives;t.shortfall+=l.shortfall;}
// The statement of one calendar month (PKT) over the Stage 2-4 parcels. Never writes; never throws on odd data.
// o.setAt (optional): day -> the settings in force on that CPR day (approved cost versions, js/pdv2-costs.js). Without it, or with a null one, every unit uses the single settings set, as before.
function pdStmtBuild(o){
  const set0=pdStmtSettings(o&&o.raw).v,month=o&&o.month;
  const setAt=o&&o.setAt!==undefined?o.setAt:(typeof pdv2csStmtSetAt==='function'?pdv2csStmtSetAt(set0):null);
  const set=set0;
  const out={month,set,rows:[],excluded:[],attention:[],perArticle:[],totals:_pdSEmpty(),
    info:{returnedParcels:0,returnedUnits:0,notRemitted:0,notRemittedUnits:0,notSettled:0,notDelivered:0,otherMonthParcels:0,otherMonthUnits:0,postexFees:0,flaggedRows:0},
    recon:{parcelsInMonth:0,linesInMonth:0,rowsListed:0,excludedLines:0,unitsListed:0,ok:true,checks:[]}};
  if(!pdStmtMonthOk(month))return out;
  const att=(kind,p,text)=>out.attention.push({kind,orderNumber:p.orderNumber,text});
  (o.parcels||[]).forEach(p=>{
    const s=pdStmtSold(p);
    if(!s.sold){
      if(s.kind==='returned'){out.info.returnedParcels++;out.info.returnedUnits+=p.babarQty;}
      else if(s.kind==='notdelivered'||s.kind==='norecord')out.info.notDelivered++;
      else if(s.kind==='nocpr'){
        const cod=p.pay&&p.pay.cod;
        if(cod===null||cod===undefined)att('nomethod',p,'#'+p.orderNumber+': delivered but PostEx has no COD figure: it cannot be counted or placed in a month.');
        else if(cod>0){out.info.notRemitted++;out.info.notRemittedUnits+=p.babarQty;if(p.pay.settle)att('settlenocpr',p,'#'+p.orderNumber+': PostEx marks it settled but there is no CPR number: not counted.');}
        else att('prepaid',p,'#'+p.orderNumber+': delivered prepaid with no courier receipt: nothing places it in a month, so it is not counted.');
      }
      else if(s.kind==='notsettled')out.info.notSettled++;
      else if(s.kind==='nodate')att('nodate',p,'#'+p.orderNumber+': sold (CPR '+s.cprs.join(' + ')+' settled) but no CPR date is on record, so it is in no month: excluded.');
      return;
    }
    if(s.month!==month){out.info.otherMonthParcels++;out.info.otherMonthUnits+=p.babarQty;return;}
    out.recon.parcelsInMonth++;out.recon.linesInMonth+=p.items.length;
    out.info.postexFees+=(p.pay.fee||0)+(p.pay.tax||0);
    const set=setAt?setAt(s.day):set0; // the cost version in force on this unit's CPR day
    const method=pdStmtMethod(p);
    const valid=p.items.filter(i=>Number.isInteger(i.qty)&&i.qty>0&&i.qty<=1000&&typeof i.price==='number'&&isFinite(i.price)&&i.price>0);
    const units=valid.reduce((n,i)=>n+i.qty,0);
    const shares=pdStmtSplit(_pdPaise(set.polybag),units);let at=0;
    const orderFlags=s.flags.slice();
    if(p.mixed)orderFlags.push('mixed');
    if(p.codes&&p.codes.length)orderFlags.push('codes');
    if(Math.max(Number(p.total)||0,Number(p.pay.cod)||0)>=PD_STMT_SUBSIDY_FROM)orderFlags.push('subsidy');
    p.items.forEach(i=>{
      const base={orderId:p.orderId,orderNumber:p.orderNumber,cn:p.cn,cprs:s.cprs,cprDay:s.day,product:i.title,size:i.size,sku:i.sku,qty:i.qty};
      const isValid=valid.indexOf(i)>-1;
      let poly=0;if(isValid){for(let k=0;k<i.qty;k++)poly+=shares[at+k]||0;at+=i.qty;}
      const L=method==='unknown'&&isValid?{ok:false,why:'nomethod'}:pdStmtLine({price:i.price,qty:i.qty,method,set,polyPaise:poly});
      if(!L.ok){out.excluded.push(Object.assign(base,{why:L.why,text:PD_STMT_WHY[L.why]||L.why}));out.recon.excludedLines++;att(L.why,p,'#'+p.orderNumber+' '+i.title+' '+(i.size||'?')+': excluded - '+(PD_STMT_WHY[L.why]||L.why)+'.');return;}
      const flags=['listprice'].concat(orderFlags);
      if(i.price<PD_STMT_FLOOR)flags.push('floor');
      if(i.refunded>0)flags.push('refunded');
      if(L.pool<0)flags.push('negpool');
      const row=Object.assign(base,L,{flags,warn:flags.some(f=>PD_STMT_FLAGS[f]&&PD_STMT_FLAGS[f].sev==='warn'),pxFee:(p.pay.fee||0)+(p.pay.tax||0)});
      out.rows.push(row);_pdSAdd(out.totals,L);
      if(row.warn)out.info.flaggedRows++;
    });
  });
  out.rows.sort((a,b)=>(a.cprDay<b.cprDay?-1:a.cprDay>b.cprDay?1:0)||(a.orderNumber<b.orderNumber?-1:a.orderNumber>b.orderNumber?1:0)||(a.product<b.product?-1:a.product>b.product?1:0)||pdSizeCompare(a.size,b.size));
  const by={};
  out.rows.forEach(r=>{const k=r.product;if(!by[k])by[k]={product:k,t:_pdSEmpty()};_pdSAdd(by[k].t,r);});
  out.perArticle=Object.keys(by).sort().map(k=>by[k]);
  out.recon.rowsListed=out.rows.length;out.recon.unitsListed=out.rows.reduce((n,r)=>n+r.qty,0);
  const chk=(t,ok)=>{out.recon.checks.push({text:t,ok:!!ok});if(!ok)out.recon.ok=false;};
  chk('units in the totals = units listed ('+out.totals.qty+' = '+out.recon.unitsListed+')',out.totals.qty===out.recon.unitsListed);
  chk('units per article add up to the total ('+out.perArticle.reduce((n,a)=>n+a.t.qty,0)+' = '+out.totals.qty+')',out.perArticle.reduce((n,a)=>n+a.t.qty,0)===out.totals.qty);
  chk('lines in the month = listed + excluded ('+out.recon.linesInMonth+' = '+out.recon.rowsListed+' + '+out.recon.excludedLines+')',out.recon.linesInMonth===out.recon.rowsListed+out.recon.excludedLines);
  chk('Net Pool = Groovy + Babar share (+ any shortfall) ('+out.totals.pool+')',out.totals.pool===out.totals.groovy+out.totals.babar);
  chk('Babar receives = recovery + Babar share ('+out.totals.receives+')',out.totals.receives===out.totals.recovery+out.totals.babar);
  return out;
}
/* ── Stage 5: statement state, settings loader/writer, rendering, export ─── */
let _pdSt={month:'',limit:PD_PX_PAGE,set:{state:'idle',raw:null,err:''},form:null,busy:false,msg:null,showExcl:false};
function _pdStRaw(){return _pdSt.set.state==='ok'?_pdSt.set.raw:null;}
function _pdStMonth(parcels){
  if(pdStmtMonthOk(_pdSt.month))return _pdSt.month;
  const ms=pdStmtMonths(parcels);return ms.length?ms[0]:pdPktDay().slice(0,7);
}
async function pdLoadStmtSettings(){
  if(!pdv2rlTabOk('statement'))return;
  _pdSt.set={state:'loading',raw:null,err:''};
  try{
    const s=await _pdRace(getDoc(doc(db,PD_STMT_COLLECTION,'main')),PD_READ_MS);
    _pdSt.set=s.exists()?{state:'ok',raw:s.data(),err:''}:{state:'none',raw:null,err:''};
  }catch(e){_pdSt.set={state:'error',raw:null,err:pdErrText(PD_STMT_COLLECTION,e)};}
  _pdSt.form=null;
  if(_pdView==='statement')_pdPaint();
}
function pdStSet(k,v){
  if(k==='month'){_pdSt.month=pdStmtMonthOk(v)?String(v):'';_pdSt.limit=PD_PX_PAGE;_pdPaint();}
}
function pdStMore(){_pdSt.limit+=PD_PX_PAGE;_pdPaint();}
function pdStToggleExcl(){_pdSt.showExcl=!_pdSt.showExcl;_pdPaint();}
function _pdStForm(){
  if(!_pdSt.form){const cur=pdStmtSettings(_pdStRaw()).v;_pdSt.form={};PD_STMT_KEYS.forEach(k=>{_pdSt.form[k]=String(cur[k]);});}
  return _pdSt.form;
}
function pdStFormSet(k,v){if(PD_STMT_KEYS.indexOf(k)>-1)_pdStForm()[k]=String(v==null?'':v);}
function pdStFormReset(){_pdSt.form=null;_pdSt.msg=null;const f=_pdStForm();PD_STMT_KEYS.forEach(k=>{f[k]=String(PD_STMT_DEFAULTS[k]);});_pdPaint();}
async function pdSaveStmtSettings(){
  if(!pdv2rlCan('settingsWrite')||_pdSt.busy)return{ok:false,code:'forbidden'};
  const b=pdStmtBuildSettings(_pdStForm(),_pdSessionU(),Date.now());
  if(!b.ok){_pdSt.msg={kind:'err',text:'Not saved. '+b.problems.join(' ')};_pdPaint();return{ok:false,code:'invalid'};}
  if(_pdOffline()){_pdSt.msg={kind:'err',text:'Not saved: no connection. Settings need one (nothing was written).'};_pdPaint();return{ok:false,code:'offline'};}
  _pdSt.busy=true;_pdPaint();
  try{
    await setDoc(doc(db,PD_STMT_COLLECTION,'main'),b.doc);
    _pdSt.set={state:'ok',raw:b.doc,err:''};_pdSt.form=null;_pdSt.msg={kind:'ok',text:'Statement settings saved. They apply to every month shown from now on.'};
    try{if(typeof logActivity==='function')logActivity('Denim statement settings updated',PD_STMT_KEYS.map(k=>k+' '+b.doc[k]).join(', '));}catch(_){}
    _pdSt.busy=false;_pdPaint();return{ok:true};
  }catch(e){
    _pdSt.busy=false;_pdSt.msg={kind:'err',text:'Not saved. '+pdErrText(PD_STMT_COLLECTION,e)};_pdPaint();return{ok:false,code:'failed'};
  }
}
function _pdSMoney(n){return n==null?'unavailable':(n<0?'-':'')+'Rs '+Math.abs(Math.round(n)).toLocaleString('en-US');}
function _pdSMoney2(n){return n==null||!isFinite(n)?'unavailable':'Rs '+n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});}
function _pdStFlagNode(id){
  const f=PD_STMT_FLAGS[id];if(!f)return null;
  const b=_pdEl('span','pd-badge'+(f.sev==='warn'?' warn':''),f.sev==='warn'?'⚠ '+_pdStFlagShort(id):'price: before discounts');
  b.setAttribute('title',f.text);return b;
}
function _pdStFlagShort(id){return({codes:'discount code',subsidy:'subsidy undefined',mixed:'mixed order',floor:'below 2,800',negpool:'negative pool',refunded:'refunded',tworcpt:'two receipts',partialdate:'receipt date missing',conflict:'receipt conflict'})[id]||id;}
function _pdStKv(dl,label,value,cls){const w=_pdEl('div','pd-skv'+(cls?' '+cls:''));w.appendChild(_pdEl('span','pd-skv-l',label));w.appendChild(_pdEl('span','pd-skv-v',value));dl.appendChild(w);}
function _pdStRowNode(r){
  if(!pdv2rlCan('groovyShare'))return _pdStRowNodeBabar(r);
  const li=_pdEl('li','pd-srow'+(r.warn?' warn':''));
  const h=_pdEl('div','pd-srow-h');
  h.appendChild(_pdEl('span','pd-srow-t',r.product+' · '+(r.size||'size ?')+' × '+r.qty));
  h.appendChild(_pdEl('span','pd-srow-s','#'+r.orderNumber+' · CPR '+r.cprs.join(' + ')+' · '+pdDayText(r.cprDay)));
  li.appendChild(h);
  const g=_pdEl('div','pd-skvs');
  _pdStKv(g,'Price (list)',_pdSMoney(r.unit));
  _pdStKv(g,'Discount','unavailable');
  _pdStKv(g,'Realised',_pdSMoney(r.realised/r.qty)+(r.qty>1?' × '+r.qty:''));
  _pdStKv(g,'Method (guess)',r.method==='cod'?'COD':'Online prepaid');
  _pdStKv(g,'Tax '+r.taxRate+'%',_pdSMoney2(r.ded.tax));
  _pdStKv(g,'Manufacturing',_pdSMoney2(r.ded.manufacturing));
  _pdStKv(g,'Trims (not final)',_pdSMoney2(r.ded.trims));
  _pdStKv(g,'RTO freight',_pdSMoney2(r.ded.rto));
  _pdStKv(g,'Marketing',_pdSMoney2(r.ded.marketing));
  _pdStKv(g,'Polybag share',_pdSMoney2(r.ded.polybag));
  _pdStKv(g,'Costs (rounded)',_pdSMoney(r.costs));
  _pdStKv(g,'Net Pool',_pdSMoney(r.pool),r.pool<0?'neg':'');
  _pdStKv(g,'Groovy 60%',_pdSMoney(r.groovy));
  _pdStKv(g,'Babar 40%',_pdSMoney(r.babar));
  _pdStKv(g,'Babar receives',_pdSMoney(r.receives),'strong');
  _pdStKv(g,'PostEx fee (info)',_pdSMoney(r.pxFee));
  li.appendChild(g);
  const fl=_pdEl('div','pd-srow-f');r.flags.forEach(id=>{const n=_pdStFlagNode(id);if(n)fl.appendChild(n);});li.appendChild(fl);
  if(pdv2chCanUse())li.appendChild(pdv2chBtn('stmt',[r.orderNumber,r.size||'x',r.product],'statement line, order #'+r.orderNumber));
  return li;
}
// The Babar audience's line: what was sold, the realised price, his 40% and what he receives. No costs, no Net Pool, no Groovy share (plan-v2 section 2).
function _pdStRowNodeBabar(r){
  const li=_pdEl('li','pd-srow'+(r.warn?' warn':''));
  const h=_pdEl('div','pd-srow-h');
  h.appendChild(_pdEl('span','pd-srow-t',r.product+' · '+(r.size||'size ?')+' × '+r.qty));
  h.appendChild(_pdEl('span','pd-srow-s','#'+r.orderNumber+' · CPR '+r.cprs.join(' + ')+' · '+pdDayText(r.cprDay)));
  li.appendChild(h);
  const g=_pdEl('div','pd-skvs');
  _pdStKv(g,'Price (list)',_pdSMoney(r.unit));
  _pdStKv(g,'Realised',_pdSMoney(r.realised/r.qty)+(r.qty>1?' × '+r.qty:''));
  _pdStKv(g,'Cost recovery',_pdSMoney(r.recovery));
  _pdStKv(g,'Babar 40%',_pdSMoney(r.babar));
  _pdStKv(g,'Babar receives',_pdSMoney(r.receives),'strong');
  li.appendChild(g);
  const fl=_pdEl('div','pd-srow-f');r.flags.forEach(id=>{if(id==='negpool'||id==='subsidy')return;const n=_pdStFlagNode(id);if(n)fl.appendChild(n);});li.appendChild(fl);
  return li;
}
function _pdStSettingsCard(){
  const c=_pdEl('div','pd-scard');
  c.appendChild(_pdEl('h3','pd-h3','Statement settings'));
  const S=_pdSt.set;
  if(S.state==='error')c.appendChild(_pdAlert('The statement settings could not be read',S.err+' The built-in defaults below are in use.',pdLoadStmtSettings));
  else if(S.state==='loading'||S.state==='idle')c.appendChild(_pdEl('div','pd-note','Reading the saved settings… the defaults apply meanwhile.'));
  else c.appendChild(_pdEl('div','pd-note',S.state==='ok'?'Saved settings are in use'+(S.raw&&S.raw.updatedBy?' (last saved by '+S.raw.updatedBy+')':'')+'.':'No saved settings yet: every value is the provisional DEFAULT proposed on the term sheet. Save to make a value your own.'));
  const fell=S.state==='ok'?pdStmtSettings(S.raw).fell:[];
  if(fell.length)c.appendChild(_pdEl('div','pd-note warn','A saved value was missing or out of range and the default is used for: '+fell.map(k=>PD_STMT_META[k].label).join('; ')+'.'));
  const g=_pdEl('div','pd-sset');const f=_pdStForm();
  PD_STMT_KEYS.forEach(k=>{
    const m=PD_STMT_META[k],w=_pdEl('label','pd-sf');
    w.appendChild(_pdEl('span','pd-sf-l',m.label+' ('+m.unit+')'));
    const i=document.createElement('input');i.setAttribute('type','text');i.setAttribute('inputmode','decimal');i.className='pd-in';i.id='pd-st-'+k;i.setAttribute('autocomplete','off');i.value=f[k];
    i.addEventListener('input',()=>pdStFormSet(k,i.value));w.appendChild(i);
    w.appendChild(_pdEl('span','pd-sf-n','Default '+PD_STMT_DEFAULTS[k]+' · provisional · '+m.note));
    g.appendChild(w);
  });
  c.appendChild(g);
  const bar=_pdEl('div','pd-sbar');
  bar.appendChild(_pdBtn(_pdSt.busy?'Saving…':'Save settings','pd-btn-primary',pdSaveStmtSettings,_pdSt.busy));
  bar.appendChild(_pdBtn('Reset the form to the defaults','',pdStFormReset));
  c.appendChild(bar);
  c.appendChild(_pdEl('p','pd-note','Not deducted: PostEx fees (shown for information only), the delivery subsidy for orders of Rs 10,000 or more (the amount is not defined), and the shoot and content cost (borne by Groovy outside the pool, p4). The term sheet is not a binding contract (p2, p10).'));
  return c;
}
function _pdStatementSection(){
  const sec=_pdEl('section','pd-panel pd-statement pdv2-mn');
  const hd=_pdSecHead(sec,'Statement: what Babar receives');
  _pdSecInfo(sec,hd,'statement','A unit is SOLD when its parcel is delivered and PostEx has given it a settled courier receipt (CPR); it belongs to the month of the CPR date (the earliest, if there are two). Nothing here pays or posts anything. '+(pdv2rlCan('groovyShare')?'Figures follow the term sheet\'s Net Pool: Babar receives 1,500 + 40% of the Net Pool per unit. ':'Babar receives his cost recovery plus his 40% share per unit. ')+'Payment method is a guess from PostEx\'s COD amount (above 0 = COD, otherwise prepaid).');
  const gs=pdv2rlCan('groovyShare'),ws=pdv2rlCan('settingsWrite'); // gs: the figures that name Groovy's share (never shown to Babar); ws: the settings card writes, so only people who may write see it
  if(!_pdGate(sec)){if(ws)sec.appendChild(_pdStSettingsCard());return sec;}
  const parcels=_pdPar.data.parcels,month=_pdStMonth(parcels),st=pdStmtBuild({parcels,month,raw:_pdStRaw()});
  const ms=pdStmtMonths(parcels);if(ms.indexOf(month)<0)ms.unshift(month);ms.sort().reverse();
  const bar=_pdEl('div','pdv2-mn-bar');
  bar.appendChild(pdv2mnMonthBar(ms,month,m=>pdStSet('month',m)));
  const acts=_pdEl('div','pdv2-mn-acts');
  acts.appendChild(_pdBtn('Export to Excel','',()=>pdStExport()));
  acts.appendChild(pdv2mnPrintButton('statement'));
  bar.appendChild(acts);
  sec.appendChild(bar);
  if(_pdSt.msg){const m=_pdEl('div','pd-msg '+_pdSt.msg.kind,_pdSt.msg.text);m.setAttribute('role',_pdSt.msg.kind==='err'?'alert':'status');sec.appendChild(m);}
  const T=_pdEl('div','pd-tiles pd-sttiles');T.id='pd-sttiles';
  const t=st.totals;
  T.appendChild(_pdTile(t.qty,'Units sold in '+pdStmtMonthText(month),st.rows.length+' line(s) · '+st.recon.parcelsInMonth+' parcel(s)'));
  T.appendChild(_pdTile(_pdSMoney(t.realised),'Realised price','before any order discount'));
  if(gs)T.appendChild(_pdTile(_pdSMoney(t.pool),'Net Pool','Groovy 60%: '+_pdSMoney(t.groovy)));
  T.appendChild(_pdTile(_pdSMoney(t.receives),'Babar receives','recovery '+_pdSMoney(t.recovery)+' + 40% share '+_pdSMoney(t.babar)));
  sec.appendChild(T);
  sec.appendChild(_pdEl('p','pd-note','Discount: order discounts are not loaded, so every row shows the discount as unavailable and the realised price equals the Shopify line price (before any discount). Orders that used a discount code are flagged.'));
  const ri=_pdEl('div','pd-sinfo');
  [['Returned parcels (information, not sold)',st.info.returnedParcels+' parcel(s), '+st.info.returnedUnits+' unit(s)'],
   ['Delivered, not remitted yet (information)',st.info.notRemitted+' parcel(s), '+st.info.notRemittedUnits+' unit(s)'],
   ['On a CPR, not settled (information)',st.info.notSettled+' parcel(s)'],
   ['Sold in other months',st.info.otherMonthParcels+' parcel(s), '+st.info.otherMonthUnits+' unit(s)'],
   ['PostEx fees on these parcels (information, NOT deducted; whole parcel)',_pdSMoney(st.info.postexFees)]
   ].concat(gs?[['Net Pool shortfall on negative lines (information)',_pdSMoney(t.shortfall)]]:[]).forEach(a=>_pdStKv(ri,a[0],a[1]));
  sec.appendChild(ri);
  const rc=_pdEl('div','pd-recon');
  rc.appendChild(_pdEl('strong','',st.recon.ok?'Reconciliation: all checks hold':'Reconciliation: a check FAILED'));
  const ul=_pdEl('ul','pd-recon-l');st.recon.checks.forEach(c=>ul.appendChild(_pdEl('li',c.ok?'':'bad',(c.ok?'✓ ':'✗ ')+c.text)));rc.appendChild(ul);
  rc.appendChild(_pdEl('div','pd-note','Excluded from the totals: '+st.excluded.length+' line(s) with unknown inputs (listed below).'));
  if(gs)sec.appendChild(rc); // the checks quote the Net Pool and Groovy's share
  if(st.attention.length){
    const a=_pdEl('div','pd-attn');a.appendChild(_pdEl('h3','pd-h3','Needs attention ('+st.attention.length+')'));
    const u=_pdEl('ul','pd-attn-l');st.attention.slice(0,200).forEach(x=>u.appendChild(_pdEl('li','',x.text)));a.appendChild(u);
    if(st.attention.length>200)a.appendChild(_pdEl('div','pd-note','…and '+(st.attention.length-200)+' more.'));
    sec.appendChild(a);
  }
  if(st.perArticle.length){sec.appendChild(_pdEl('h3','pd-h3','Per article'));sec.appendChild(pdv2mnArticleTable(st.perArticle,t));}
  sec.appendChild(_pdEl('h3','pd-h3','Units sold ('+st.rows.length+' line(s))'));
  if(!st.rows.length)sec.appendChild(_pdEl('div','empty','No Babar unit has a settled courier receipt dated in '+pdStmtMonthText(month)+'.'));
  const rl=_pdEl('ul','pd-plist-ul pd-srows');st.rows.slice(0,_pdSt.limit).forEach(r=>rl.appendChild(_pdStRowNode(r)));sec.appendChild(rl);
  if(st.rows.length>_pdSt.limit)sec.appendChild(_pdBtn('Show more ('+(st.rows.length-_pdSt.limit)+' more)','',pdStMore));
  const legend={};st.rows.forEach(r=>r.flags.forEach(f=>{legend[f]=1;}));
  const lk=Object.keys(legend).filter(f=>PD_STMT_FLAGS[f]&&(gs||(f!=='negpool'&&f!=='subsidy'))); // both name Groovy's side (its shortfall split, its delivery subsidy): not for Babar
  if(lk.length){sec.appendChild(_pdEl('h3','pd-h3','What the flags mean'));const lu=_pdEl('ul','pd-attn-l');lk.forEach(f=>lu.appendChild(_pdEl('li','',(PD_STMT_FLAGS[f].sev==='warn'?'⚠ '+_pdStFlagShort(f):'price: before discounts')+' - '+PD_STMT_FLAGS[f].text)));sec.appendChild(lu);}
  if(st.excluded.length){
    sec.appendChild(_pdBtn((_pdSt.showExcl?'Hide':'Show')+' excluded lines ('+st.excluded.length+')','',pdStToggleExcl));
    if(_pdSt.showExcl){const u=_pdEl('ul','pd-attn-l');st.excluded.forEach(x=>u.appendChild(_pdEl('li','','#'+x.orderNumber+' · '+x.product+' · '+(x.size||'size ?')+' × '+x.qty+' - '+x.text)));sec.appendChild(u);}
  }
  if(ws){const dt=_pdEl('details','pdv2-mn-set');dt.appendChild(_pdEl('summary','','Statement settings'));dt.appendChild(_pdStSettingsCard());sec.appendChild(dt);}
  const sb=_pdEl('div','pdv2-mn-sticky');sb.setAttribute('role','status');
  sb.appendChild(_pdEl('span','pdv2-mn-sticky-l',pdStmtMonthText(month)+' · '+t.qty+' unit'+(t.qty===1?'':'s')));sb.appendChild(_pdEl('b','pdv2-mn-sticky-v','Babar receives '+_pdSMoney(t.receives)));
  sec.appendChild(sb);
  return sec;
}
// Excel: one workbook of the month (summary, per article, every unit, needs attention). Vendored SheetJS; nothing is sent anywhere.
// audience 'babar' (never Groovy's share, the Net Pool or the costs): the same summary / per-article / units sheets with only his columns.
function pdStmtSheets(st,audience){
  if(audience==='babar'){
    const t=st.totals;
    return[['Summary',[['Babar Enterprise revenue share statement'],['Month',pdStmtMonthText(st.month)],['Source','GRVY Operations; derived, read-only. Term sheet 23 Sep 2026 (not a binding contract).'],[],['Units sold',t.qty],['Realised price',t.realised],['Babar cost recovery',t.recovery],['Babar 40% share',t.babar],['Babar receives',t.receives]]],
      ['Per article',[['Article','Units','Realised','Cost recovery','Babar 40%','Babar receives']].concat(st.perArticle.map(a=>[a.product,a.t.qty,a.t.realised,a.t.recovery,a.t.babar,a.t.receives]))],
      ['Units sold',[['Order','CN','CPR','CPR date','Article','Size','Qty','Price (list)','Realised (line)','Cost recovery','Babar 40%','Babar receives']].concat(st.rows.map(r=>['#'+r.orderNumber,r.cn,r.cprs.join(' + '),r.cprDay,r.product,r.size,r.qty,r.unit,r.realised,r.recovery,r.babar,r.receives]))]];
  }
  const t=st.totals,sum=[['Babar Enterprise revenue share statement'],['Month',pdStmtMonthText(st.month)],['Source','GRVY Operations; derived, read-only. Term sheet 23 Sep 2026 (not a binding contract).'],[],
    ['Units sold',t.qty],['Realised price',t.realised],['Costs deducted',t.costs],['Net Pool',t.pool],['Groovy 60%',t.groovy],['Babar 40% share',t.babar],['Babar cost recovery',t.recovery],['Babar receives',t.receives],[],['Settings in force']];
  PD_STMT_KEYS.forEach(k=>sum.push([PD_STMT_META[k].label+' ('+PD_STMT_META[k].unit+')',st.set[k]]));
  sum.push([],['Excluded lines',st.excluded.length],['Needs attention',st.attention.length]);
  const art=[['Article','Units','Realised','Costs','Net Pool','Groovy 60%','Babar 40%','Babar receives']].concat(st.perArticle.map(a=>[a.product,a.t.qty,a.t.realised,a.t.costs,a.t.pool,a.t.groovy,a.t.babar,a.t.receives]));
  const rows=[['Order','CN','CPR','CPR date','Article','Size','Qty','Price (list)','Discount','Realised (line)','Method (guess)','Tax %','Tax','Manufacturing','Trims (not final)','RTO freight','Marketing','Polybag share','Costs (rounded)','Net Pool','Groovy 60%','Babar 40%','Babar receives','Flags']]
    .concat(st.rows.map(r=>['#'+r.orderNumber,r.cn,r.cprs.join(' + '),r.cprDay,r.product,r.size,r.qty,r.unit,'unavailable',r.realised,r.method==='cod'?'COD':'Online prepaid',r.taxRate,r.ded.tax,r.ded.manufacturing,r.ded.trims,r.ded.rto,r.ded.marketing,r.ded.polybag,r.costs,r.pool,r.groovy,r.babar,r.receives,r.flags.map(f=>PD_STMT_FLAGS[f]?PD_STMT_FLAGS[f].text:f).join(' | ')]));
  const att=[['Order','Note']].concat(st.attention.map(a=>['#'+a.orderNumber,a.text]));
  return[['Summary',sum],['Per article',art],['Units sold',rows],['Needs attention',att]];
}
async function pdStExport(){
  if(!pdCanSee()||!_pdPar.data||!_pdPar.data.parcels)return false;
  const month=_pdStMonth(_pdPar.data.parcels),st=pdStmtBuild({parcels:_pdPar.data.parcels,month,raw:_pdStRaw()});
  const sheets=pdStmtSheets(st,pdv2rlAudience());
  if(typeof XLSX==='undefined'&&!await gvLib('xlsx').catch(()=>null)){_pdSt.msg={kind:'err',text:'The Excel library is not loaded on this page: nothing was exported.'};_pdPaint();return false;}
  const wb=XLSX.utils.book_new();
  sheets.forEach(s=>XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(s[1]),s[0]));
  XLSX.writeFile(wb,'Babar-statement-'+month+'.xlsx');
  return true;
}
function _pdPaint(){
  if(typeof currentPage!=='undefined'&&currentPage!=='project-denim')return;
  const m=document.getElementById('main-content');if(!m)return;
  if(!pdCanSee())return;
  const was=document.activeElement&&document.activeElement.id;
  while(m.firstChild)m.removeChild(m.firstChild);
  m.appendChild(_pdBuild());
  // The page is rebuilt whole, so put the caret back: after a scan the box is ready for the next one; an open form keeps its own field.
  const want=_pdFocusScan?'pd-scan':(was==='pd-scan'||was==='pd-rcv-note'||was==='pd-void-reason'?was:'');
  _pdFocusScan=false;
  if(want){const el=document.getElementById(want);if(el&&typeof el.focus==='function')el.focus();}
}
function pdRenderPage(id){
  const m=document.getElementById('main-content');if(!m)return;
  if(!pdCanSee()){
    while(m.firstChild)m.removeChild(m.firstChild);
    m.appendChild(_pdEl('div','empty','Project Denim is restricted to the people it was shared with.'));
    return;
  }
  pdv2FsOnPage(); // full screen first (the page decides), so the first paint already has the whole window
  _pdPaint(); // first paint is synchronous: skeletons, nothing waits on the network
  if(_pd.reg.state==='idle'||_pd.reg.state==='error')pdLoadRegistry();
  if(_pd.cat.state==='idle'||_pd.cat.state==='error')pdLoadCatalog();
  if(_pd.snap.state==='idle'||_pd.snap.state==='error')pdLoadSnapshot();
  if(_pdRet.state==='idle'||_pdRet.state==='error')pdLoadReturns();
  if(_pdView==='statement'&&(_pdSt.set.state==='idle'||_pdSt.set.state==='error'))pdLoadStmtSettings();
  if(typeof _pdv2lgMaybeLoad==='function')_pdv2lgMaybeLoad(); // payments + intake (cost proposals load with the Costs tab and the statement)
  if(typeof _pdv2csMaybeLoad==='function')_pdv2csMaybeLoad();
  _pdMaybeParcels(); // a revisit re-reads parcels older than 5 minutes (or when the product list changed)
}
