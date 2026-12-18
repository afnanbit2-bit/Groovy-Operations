/* Project Denim v2 phase 6 (Dec 2026): netlify/lib/denim-ledger-core.js, the partner-safe projection.
   Held: the server mapping equals the client's pdBuildParcels on the same fixtures (drift fails), the sold events equal pdv2rsSoldEvents, a ledger document carries ONLY whitelisted fields
   and never a share / cost / phone / address, the customer name is captured only for a Denim order and only the NAME, redaction leaves a tombstone a later sync respects, the sync is dry by
   default (DENIM_LEDGER_WRITE), additive, and safe with an incomplete env. NOT proved: real Firestore, what Shopify sends in a payload (protected customer data may be withheld). */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {suite,ROOT}=require('./harness');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const core=require(path.join(ROOT,'netlify/lib/denim-ledger-core.js'));

function clientCtx(){
  const c=vm.createContext({console,Date,Math,JSON,Object,Array,String,Number,RegExp,Set,Map,Promise,isFinite,navigator:{onLine:true}});
  ['js/pdv2-roles.js','js/project-denim.js','js/pdv2-restock.js'].forEach(f=>vm.runInContext(read(f),c,{filename:f}));
  return c;
}
// ── a tiny in-memory admin Firestore (where ==, >=, <, in; orderBy + limit; doc get / set / update; getAll; bulkWriter; batch) ──
function fakeDb(seed){
  const store={};Object.keys(seed||{}).forEach(k=>{store[k]=JSON.parse(JSON.stringify(seed[k]));});
  const log={sets:[],updates:[],deletes:0};
  const snap=(id,col,d)=>({id,exists:d!==undefined,data:()=>d===undefined?undefined:JSON.parse(JSON.stringify(d)),ref:docRef(col,id)});
  function docRef(col,id){return{path:col+'/'+id,get:async()=>snap(id,col,store[col+'/'+id]),set:async(d,o)=>{log.sets.push(col+'/'+id);store[col+'/'+id]=o&&o.merge?Object.assign({},store[col+'/'+id]||{},d):JSON.parse(JSON.stringify(d));},
    update:async(d)=>{log.updates.push(col+'/'+id);store[col+'/'+id]=Object.assign({},store[col+'/'+id],d);}};}
  const colRef=(col,fs_,ob,lim)=>({
    where:(f,op,v)=>colRef(col,(fs_||[]).concat([[f,op,v]]),ob,lim),orderBy:(f,dir)=>colRef(col,fs_,[f,dir||'asc'],lim),limit:n=>colRef(col,fs_,ob,n),
    doc:id=>docRef(col,String(id)),
    get:async()=>{
      let ks=Object.keys(store).filter(k=>k.split('/')[0]===col&&k.split('/').length===2);
      (fs_||[]).forEach(([f,op,v])=>{ks=ks.filter(k=>{const x=store[k][f];if(op==='==')return x===v;if(op==='>=')return x!==undefined&&x>=v;if(op==='<')return x!==undefined&&x<v;if(op==='in')return v.indexOf(x)>-1;return false;});});
      if(ob)ks=ks.filter(k=>store[k][ob[0]]!=null).sort((a,b)=>(store[a][ob[0]]<store[b][ob[0]]?-1:1)*(ob[1]==='desc'?-1:1));
      if(lim)ks=ks.slice(0,lim);
      const docs=ks.map(k=>snap(k.split('/')[1],col,store[k]));
      return{forEach:fn=>docs.forEach(fn),docs,size:docs.length};
    }});
  const db={collection:c=>colRef(c),getAll:async(...refs)=>Promise.all(refs.map(r=>r.get())),
    bulkWriter:()=>{const q=[];return{set(r,d){q.push([r,d]);},onWriteError(){},async close(){for(const [r,d] of q)await r.set(d);}};},
    batch:()=>{const q=[];return{update(r,d){q.push([r,d]);},async commit(){for(const [r,d] of q)await r.update(d);}};}};
  return{db,store,log};
}
const SNAP_AT=Date.UTC(2026,11,17,3,0,0);
function world(){
  const seed={};
  seed['project_denim_products/8000']={productId:'8000',title:'Classic Straight Leg | Raw Black',active:true};
  seed['project_denim_products/8001']={productId:'8001',title:'Relaxed Wide Leg | Rust',active:true};
  seed['project_denim_products/8002']={productId:'8002',title:'Old product',active:false};
  let vid=1000,inv=5000;
  [[8000,'Classic Straight Leg | Raw Black','GD018'],[8001,'Relaxed Wide Leg | Rust','GD021']].forEach(([pid,title,sku])=>['30','32','34'].forEach(sz=>{vid++;inv++;seed['shopify_products/'+vid]={product_id:pid,product_title:title,product_type:'Denim',status:'active',size:sz,sku:sku+'-'+sz,inventory_item_id:inv,price:'6990'};}));
  seed['shopify_products/2000']={product_id:9003,product_title:'Effortless Tee',product_type:'Basic Tee',status:'active',size:'S',sku:'GST073-S',inventory_item_id:7000,price:'2000'};
  const order=(id,no,created,extra)=>{seed['shopify_orders/'+id]=Object.assign({order_number:no,created_at:created,total_price:7490,financial_status:'paid',fulfillment_status:'fulfilled',line_item_count:1,discount_codes:[]},extra||{});};
  const line=(id,oid,sku,qty,price,title)=>{seed['shopify_line_items/'+oid+'_'+id]={order_id:oid,line_item_id:id,sku,product_title:title||'Classic Straight Leg | Raw Black',size:sku.split('-')[1]||'',color:'',quantity:qty,price,refunded_quantity:0};};
  order(1001,'6001','2026-12-01T10:00:00Z');line(1,1001,'GD018-32',1,6990);
  order(1002,'6002','2026-12-02T10:00:00Z');line(1,1002,'GD018-30',2,6990);
  order(1003,'6003','2026-12-03T10:00:00Z',{line_item_count:2});line(1,1003,'GD021-34',1,6990,'Relaxed Wide Leg | Rust');
  order(1004,'6004','2026-12-04T10:00:00Z');line(1,1004,'GD018-34',1,6990);
  order(1005,'6005','2026-12-05T10:00:00Z',{cancelled_at:'2026-12-05T11:00:00Z'});line(1,1005,'GD018-30',1,6990);
  seed['postex_orders/CN1']={trackingNumber:'CN1',orderRefNumber:'#6001',status:'Delivered',transactionDate:'2026-12-01T12:00:00',orderDeliveryDate:'2026-12-04',cod:6990,transactionFee:150,transactionTax:25,cprNumber_1:'CPR9',cpr1Date:'2026-12-08',settle:true,settlementDate:'2026-12-08'};
  seed['postex_orders/CN2']={trackingNumber:'CN2',orderRefNumber:'#6002',status:'Return',transactionDate:'2026-12-02T12:00:00',cod:13980,reversalFee:150,reversalTax:20};
  seed['postex_orders/CN3']={trackingNumber:'CN3',orderRefNumber:'#6003',status:'Delivery En-Route',transactionDate:'2026-12-03T12:00:00',cod:6990};
  seed['shopify_inventory_snapshots/2026-12-18']={snapshot_at:SNAP_AT,items:{'5001':{available:4,variant_id:'1001'},'5002':{available:-1,variant_id:'1002'},'5999':{available:9,variant_id:'1999'}}};
  seed['project_denim_names/1001']={orderNumber:'6001',name:'Sara Khan',capturedAt:1};
  seed['project_denim_names/1002']={orderNumber:'6002',name:'Bilal Ahmed',capturedAt:1};
  return seed;
}
const NOW=Date.UTC(2026,11,18,5,0,0);

module.exports=async function(){
  const s=suite('denim-ledger-core');
  const seed=world();

  s.section('parity with the client (js/project-denim.js): same parcels, same stats, same sold events');
  {
    const C=clientCtx();
    const reg=[{productId:'8000',title:'Classic Straight Leg | Raw Black'},{productId:'8001',title:'Relaxed Wide Leg | Rust'}];
    const cat=Object.keys(seed).filter(k=>k.startsWith('shopify_products/')).map(k=>Object.assign({},seed[k],{id:k.split('/')[1]}));
    const lines=Object.keys(seed).filter(k=>k.startsWith('shopify_line_items/')).map(k=>Object.assign({},seed[k]));
    const orders={};Object.keys(seed).filter(k=>k.startsWith('shopify_orders/')).forEach(k=>{orders[k.split('/')[1]]=seed[k];});
    const px={'6001':[seed['postex_orders/CN1']],'6002':[seed['postex_orders/CN2']],'6003':[seed['postex_orders/CN3']]};
    const pxF=Object.keys(px).reduce((o,k)=>{o[k]=px[k];return o;},{});
    // client
    C.__in=J({reg,cat,lines,orders,px:pxF});
    const client=JSON.parse(vm.runInContext(`(function(){const I=JSON.parse(__in);const byId={};pdGroupCatalog(I.cat).forEach(p=>{byId[p.productId]=p;});const ctx=pdMatchCtx(I.reg,byId);
      const m=[];I.lines.forEach(l=>{const r=pdMatchLine(l,ctx);if(r)m.push(Object.assign(l,r));});
      const b=pdBuildParcels({ctx,lines:m,orders:I.orders,px:I.px,pxFrom:'2026-12-01'});
      return JSON.stringify({parcels:b.parcels,stats:b.stats,events:pdv2rsSoldEvents(b.parcels)});})()`,C));
    // server
    const byId={};core.groupCatalog(cat).forEach(p=>{byId[p.productId]=p;});const ctx=core.matchCtx(reg,byId);
    const m=[];lines.forEach(l=>{const r=core.matchLine(l,ctx);if(r)m.push(Object.assign({},l,r));});
    const sv=core.buildParcels({ctx,lines:m,orders,px:pxF,pxFrom:'2026-12-01',names:{'1001':'Sara Khan'}});
    const strip=p=>{const q=JSON.parse(J(p));delete q.customerName;return q;};
    s.ok('4 parcels (the cancelled order is excluded) on both sides',client.parcels.length===4&&sv.parcels.length===4);
    s.ok('every parcel equals the client\'s field for field (customerName aside)',J(sv.parcels.map(strip))===J(client.parcels));
    s.ok('the run stats equal the client\'s',J(sv.stats)===J(client.stats));
    const agg={};client.events.forEach(e=>{const k=[e.day,e.pid,e.sku,e.size].join('|');agg[k]=(agg[k]||0)+e.qty;});
    const mine={};core.soldEvents(sv.parcels).forEach(e=>{mine[[e.day,e.pid,e.sku,e.size].join('|')]=e.qty;});
    s.ok('the sold events equal pdv2rsSoldEvents (aggregated by day / product / sku / size): the one settled CPR parcel',J(mine)===J(agg)&&Object.keys(mine).length===1);
    s.ok('the customer name is set only where a name was captured',sv.parcels.filter(p=>p.customerName).map(p=>p.orderNumber).join()==='6001');
    s.ok('the client still has no customerName of its own on a raw parcel (names live in the projection only)',client.parcels.every(p=>p.customerName===undefined));
  }

  s.section('the documents: whitelist, no share, no cost, no phone or address');
  {
    const w=fakeDb(seed);
    const rep=await core.runSync({db:w.db,write:true,now:NOW});
    const led=Object.keys(w.store).filter(k=>k.startsWith('project_denim_ledger/'));
    s.ok('written: 4 ledger documents keyed by CN (or o<orderId> without a CN) and the stock summary',rep.state==='written'&&led.length===4&&!!w.store['project_denim_stock/main']&&led.indexOf('project_denim_ledger/CN1')>-1&&led.indexOf('project_denim_ledger/o1004')>-1);
    const all=J(led.map(k=>w.store[k]))+J(w.store['project_denim_stock/main']);
    s.ok('no document names a share, pool, cost, recovery, margin, phone, address or email',!/groovy|pool|share|recovery|margin|manufactur|trims|phone|address|email|babarPct/i.test(all));
    s.ok('every ledger document has only whitelisted keys (+ syncedAt)',led.every(k=>Object.keys(w.store[k]).every(f=>core.LEDGER_FIELDS.indexOf(f)>-1||f==='syncedAt')));
    s.ok('names: Sara and Bilal captured, the others empty (not captured, never guessed)',w.store['project_denim_ledger/CN1'].customerName==='Sara Khan'&&w.store['project_denim_ledger/CN2'].customerName==='Bilal Ahmed'&&w.store['project_denim_ledger/CN3'].customerName===''&&w.store['project_denim_ledger/o1004'].customerName==='');
    const st=w.store['project_denim_stock/main'];
    s.ok('stock summary: registry products only (the tee and the inactive product are out), stock by variant and inventory item, today\'s snapshot day',st.products.length===2&&st.stockByVar['1001']===4&&st.stockByVar['1002']===-1&&st.stockByInv['5001']===4&&!('1999' in st.stockByVar)&&st.day==='2026-12-18'&&st.snapshotMs===SNAP_AT);
    s.ok('the sold events carry no customer, order or money',st.sold.length===1&&J(Object.keys(st.sold[0]).sort())===J(['day','pid','qty','size','sku']));
    s.ok('only the two projection collections were written; nothing deleted',w.log.sets.every(p=>/^project_denim_(ledger|stock)\//.test(p))&&w.log.deletes===0);
    s.ok('the report carries counts only (no names)',!/Sara|Bilal/.test(J(rep))&&rep.named===2&&rep.parcels===4);
  }

  s.section('dry by default, additive, redaction');
  {
    const w=fakeDb(seed);
    const rep=await core.runSync({db:w.db,write:false,now:NOW});
    s.ok('write:false builds and reports but writes NOTHING',rep.state==='built'&&rep.parcels===4&&w.log.sets.length===0);
    const w2=fakeDb(Object.assign({},seed,{'project_denim_products/8000':Object.assign({},seed['project_denim_products/8000'],{active:false}),'project_denim_products/8001':Object.assign({},seed['project_denim_products/8001'],{active:false})}));
    s.ok('an empty registry writes nothing and says so',(await core.runSync({db:w2.db,write:true,now:NOW})).state==='empty-registry'&&w2.log.sets.length===0);
    const w3=fakeDb(seed);await core.runSync({db:w3.db,write:true,now:NOW});
    const r=await core.redactName({db:w3.db,cn:'CN1',by:'afnan@groovy.op',now:NOW});
    s.ok('redact by CN: the ledger name is blanked and the names document is a tombstone with no name',r.ok&&r.ledgerDocs===1&&w3.store['project_denim_ledger/CN1'].customerName===''&&w3.store['project_denim_names/1001'].redacted===true&&!('name' in w3.store['project_denim_names/1001']));
    await core.runSync({db:w3.db,write:true,now:NOW+1000});
    s.ok('a later sync does NOT bring the redacted name back; the other name is untouched',w3.store['project_denim_ledger/CN1'].customerName===''&&w3.store['project_denim_ledger/CN2'].customerName==='Bilal Ahmed');
    s.eq('redacting an unknown order is a clean refusal',(await core.redactName({db:w3.db,orderId:'',cn:'NOPE'})).ok,false);
  }

  s.section('name capture (shopify-order-sync)');
  {
    const sku=li=>li.sku;
    const ord=(o)=>Object.assign({id:1,order_number:77,line_items:[{sku:'GD018-32',variant_id:1}],shipping_address:{name:'  Sara   Khan ',phone:'+92300',address1:'House 1',city:'K'},customer:{first_name:'S',last_name:'K',email:'a@b.c',phone:'1'}},o||{});
    const d=core.nameDocFor(ord(),sku,5);
    s.ok('a Denim order gives {orderNumber, name, capturedAt} and NOTHING else (no phone, address or email)',d&&J(Object.keys(d).sort())===J(['capturedAt','name','orderNumber'])&&d.name==='Sara Khan'&&!/92300|House|a@b/.test(J(d)));
    s.eq('an order with no Denim SKU captures nothing',core.nameDocFor(ord({line_items:[{sku:'GST073-S'},{sku:'GD015-30'},{sku:'GD034-30'}]}),sku,5),null);
    s.ok('the range edges GD016 and GD033 are Denim; GD015 and GD034 are not',core.isDenimSku('GD016-28')&&core.isDenimSku('gd033')&&!core.isDenimSku('GD015')&&!core.isDenimSku('GD034')&&!core.isDenimSku(''));
    s.ok('the name falls back to billing, then the customer\'s own name; no name at all gives null',core.nameDocFor(ord({shipping_address:null,billing_address:{name:'Bill Name'}}),sku,5).name==='Bill Name'&&core.nameDocFor(ord({shipping_address:null}),sku,5).name==='S K'&&core.nameDocFor(ord({shipping_address:null,customer:null}),sku,5)===null);
    s.ok('cleanName strips angle brackets and controls, collapses spaces, caps at 80',core.cleanName('<Sara>\u0007  Khan')==='Sara Khan'&&core.cleanName('x'.repeat(200)).length===80&&core.cleanName(5)==='');
    const sync=read('netlify/functions/shopify-order-sync.js');
    s.ok('shopify-order-sync captures ONLY when DENIM_LEDGER_WRITE is "1", into project_denim_names, via nameDocFor',/if \(process\.env\.DENIM_LEDGER_WRITE === "1"\)[\s\S]{0,400}denim\.nameDocFor[\s\S]{0,300}collection\("project_denim_names"\)/.test(sync));
    s.ok('postex-core still stores no customer data and now says why the Denim name lives elsewhere',/postex_orders NEVER stores customer name\/phone\/address/.test(read('netlify/lib/postex-core.js'))&&!/customerName:/.test(read('netlify/lib/postex-core.js').replace(/_PII[^\n]*\n/,'')));
  }

  s.section('the functions: dry by default, owner gates, schedule');
  {
    const bg=read('netlify/functions/denim-ledger-sync-background.js'),now=read('netlify/functions/denim-ledger-sync-now-background.js'),red=read('netlify/functions/denim-ledger-redact.js'),toml=read('netlify.toml');
    s.ok('the scheduled function writes only when DENIM_LEDGER_WRITE is exactly "1" and returns (no throw) without FIREBASE_SERVICE_ACCOUNT',/write: process\.env\.DENIM_LEDGER_WRITE === "1"/.test(bg)&&/if \(!process\.env\.FIREBASE_SERVICE_ACCOUNT\) \{[^}]*return;/.test(bg)&&/try \{[\s\S]*catch \(e\)/.test(bg));
    s.ok('the on-demand twin and redact are owner-only (afnan, ammar by ID token) and the twin is dry unless the flag is "1"',[now,red].every(t=>/OWNER_EMAILS = \["afnan@groovy\.op", "ammar@groovy\.op"\]/.test(t)&&/verifyIdToken/.test(t)&&/403/.test(t))&&/write: process\.env\.DENIM_LEDGER_WRITE === "1"/.test(now));
    s.ok('scheduled every 6 hours in netlify.toml',/\[functions\."denim-ledger-sync-background"\]\s*\n\s*schedule = "50 \*\/6 \* \* \*"/.test(toml));
    const calls=(bg+now+red+read('netlify/lib/denim-ledger-core.js')).replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'');
    s.ok('no delete of a document (additive writes; redaction updates fields, the tombstone is a set)',!/\.delete\(\)|FieldValue\.delete|recursiveDelete/.test(calls));
    s.ok('the lib reads postex_orders / shopify_* only for reading (no write to them)',!/collection\("(postex_orders|shopify_orders|shopify_line_items|shopify_products)"\)\.(doc\([^)]*\)\.)?(set|update)/.test(calls));
  }
  return s;
};
