/* Project Denim - stage 2 (Dec 2026): the parcel board in js/project-denim.js, run over the harness, tests/ph-dom.js and an in-memory Firestore that
   understands where(==, >=, <, in), orderBy, limit and counts every document it returns.
   Held: the PostEx status mapping (every mapped value, case/space variants, an unknown value is "Unmapped status" and is listed), the order-ref join
   ("#n", "#n_1", never EX / PR refs), the line-matching rule (sku, code, title, unmatched counted), cancelled orders left out and counted, mixed parcels,
   "before PostEx history", reconciliation (parcels = sum of buckets; lines read = in parcels + cancelled + missing order + unmatched), the read budget
   (counted documents, `in` queries <= 30 values), each collection's failed read is a named alert and never an empty or partial board, filters and sort,
   the detail row, hostile strings stay text, nothing in the parcel code writes, no dialogs / innerHTML.
   NOT proved: real Firestore, the real PostEx status vocabulary beyond what was read on 7 Dec 2026, a real screen (tests/smoke-layout.js fragments). */
'use strict';
const fs=require('fs'),path=require('path');
const harness=require('./harness');
const domkit=require('./ph-dom');
const {suite,ROOT}=harness;
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC=read('js/project-denim.js');
const J=JSON.stringify;
const settle=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setTimeout(r,0));};
const HOSTILE='<img src=x onerror=alert(1)>';
const AFNAN={u:'afnan',name:'Afnan',role:'owner'};

// ── fixture ─────────────────────────────────────────────────────────────────
function fixture(extra){
  const S={};let vid=100,inv=500;
  const prod=(pid,title,skuBase,sizes,o)=>{o=o||{};sizes.forEach(sz=>{vid++;inv++;S['shopify_products/'+vid]={product_id:pid,product_title:title,product_type:'Denim',status:'active',size:String(sz),color:'',option3:'',sku:o.blank?'':skuBase+'-'+sz,inventory_item_id:inv,price:'4200',image_url:''};});};
  prod(8001,'Classic Straight Leg | Raw Black','GD017',[28,30,32]);
  prod(8002,'Relaxed Wide Leg | Rust','GD025',[28,30,32]);
  prod(8003,'Super Baggy | Black Gold','GD034',[28,30],{blank:true});
  prod(9002,'Relaxed Wide Leg | Coffee','GD022',[28,30]); // in the catalog, NOT in the registry
  [8001,8002,8003].forEach(id=>{S['project_denim_products/'+id]={productId:String(id),title:'x'+id,supplier:'Babar Enterprise',active:true,addedAt:1,addedBy:'afnan',updatedAt:1,updatedBy:'afnan'};});
  // line items: id = <orderId>_<lineId>
  const line=(oid,lid,o)=>{S['shopify_line_items/'+oid+'_'+lid]=Object.assign({order_id:oid,line_item_id:lid,sku:'',product_title:'',color:'',size:'',product_type:'Denim',quantity:1,price:4200,order_created_at:'2026-11-20T10:00:00+05:00',financial_status:'pending',cancelled_at:null,refunded_quantity:0},o);};
  const order=(oid,num,o)=>{S['shopify_orders/'+oid]=Object.assign({order_number:num,created_at:'2026-11-20T10:00:00+05:00',total_price:9000,financial_status:'pending',cancelled_at:null,fulfillment_status:'fulfilled',line_item_count:1},o);};
  const px=(tn,ref,status,o)=>{S['postex_orders/'+tn]=Object.assign({trackingNumber:tn,orderRefNumber:ref,status,transactionDate:'2026-11-21T10:00:00.000+0500',orderDeliveryDate:null,cod:0},o);};
  // 1 delivered, MIXED (2 lines in the order, 1 Babar), size lives in `color` (as the real sync stores it)
  line(1001,1,{sku:'GD017-30',product_title:'Classic Straight Leg | Raw Black',color:'30',price:4200});
  order(1001,5001,{line_item_count:2,total_price:7200});px('PX1','#5001','Delivered',{cod:7200,orderDeliveryDate:'2026-11-24T15:30:00.000+0500'});
  // 2 out for delivery; the line's title is the UPPERCASE/dash spelling older lines carry; matched by sku
  line(1002,1,{sku:'GD017-32',product_title:'CLASSIC STRAIGHT LEG - RAW BLACK',color:'32',quantity:2});
  order(1002,5002,{created_at:'2026-11-25T10:00:00+05:00'});px('PX2','#5002','Delivery En-Route',{cod:8400,transactionDate:'2026-11-26T10:00:00.000+0500'});
  // 3 blank SKU, matched by title; returned
  line(1003,1,{sku:'',product_title:'SUPER BAGGY - BLACK GOLD',color:'28'});
  order(1003,5003,{created_at:'2026-11-10T10:00:00+05:00'});px('PX3','#5003','Return In-Transit',{cod:4200});
  // 4 a GD022 line (catalog, not in the project): returned by the range query, matches nothing
  line(1004,1,{sku:'GD022-28',product_title:'Relaxed Wide Leg | Coffee',color:'28'});order(1004,5004,{});
  // 5 a cancelled Shopify order
  line(1005,1,{sku:'GD025-30',product_title:'Relaxed Wide Leg | Rust',color:'30'});order(1005,5005,{cancelled_at:'2026-11-21T10:00:00+05:00'});
  // 6 dispatched, with a second CN '#5006_1' that must not become a second parcel; matched by CODE (a size the catalog does not list)
  line(1006,1,{sku:'GD025-99',product_title:'RELAXED WIDE LEG - RUST',color:'99'});order(1006,5006,{created_at:'2026-11-27T10:00:00+05:00'});
  px('PX6','#5006','Picked',{cod:4200,transactionDate:'2026-11-27T12:00:00.000+0500'});px('PX6B','#5006_1','Booked',{cod:4200,transactionDate:'2026-11-28T12:00:00.000+0500'});
  // 7 before PostEx history (no record, order older than the earliest PostEx booking)
  line(1007,1,{sku:'GD017-28',product_title:'Classic Straight Leg | Raw Black',color:'28',order_created_at:'2026-04-02T10:00:00+05:00'});order(1007,5007,{created_at:'2026-04-02T10:00:00+05:00'});
  // 8 not fulfilled, no record; 9 fulfilled, no record
  line(1008,1,{sku:'GD017-28',product_title:'Classic Straight Leg | Raw Black',color:'28'});order(1008,5008,{fulfillment_status:null,created_at:'2026-12-06T10:00:00+05:00'});
  line(1009,1,{sku:'GD017-30',product_title:'Classic Straight Leg | Raw Black',color:'30'});order(1009,5009,{created_at:'2026-12-01T10:00:00+05:00'});
  // 10 an unknown PostEx status; 11 Cancelled at PostEx; 12 Unbooked
  line(1010,1,{sku:'GD025-28',product_title:'Relaxed Wide Leg | Rust',color:'28'});order(1010,5010,{created_at:'2026-12-02T10:00:00+05:00'});px('PX10','#5010','Teleported',{cod:100});
  line(1011,1,{sku:'GD025-28',product_title:'Relaxed Wide Leg | Rust',color:'28'});order(1011,5011,{created_at:'2026-12-03T10:00:00+05:00'});px('PX11','#5011','Cancelled',{cod:200});
  line(1012,1,{sku:'GD025-28',product_title:'Relaxed Wide Leg | Rust',color:'28'});order(1012,5012,{created_at:'2026-12-04T10:00:00+05:00'});px('PX12','#5012','unbooked',{cod:300});
  // 13 a line whose order document does not exist
  line(1099,1,{sku:'GD017-28',product_title:'Classic Straight Leg | Raw Black',color:'28'});
  // 14 a RE-BOOKED order: an old Cancelled doc (the exact ref) beside a live one ("#n_1"); orderDetail is '<title> (SKU), Qty=n'
  line(1013,1,{sku:'GD025-28',product_title:'Relaxed Wide Leg | Rust',color:'28'});order(1013,5013,{});
  px('PX13A','#5013','Cancelled',{orderDetail:'Rust (GD025-28), Qty=1',transactionDate:'2026-11-21T09:00:00.000+0500'});px('PX13B','#5013_1','In Stock',{orderDetail:'Rust (GD025-28), Qty=1',transactionDate:'2026-11-22T09:00:00.000+0500'});
  // 15 a SPLIT order: "#n" carries the non-Babar item, "#n_2" carries the Babar SKU -> status per parcel = the "#n_2" one
  line(1014,1,{sku:'GD025-28',product_title:'Relaxed Wide Leg | Rust',color:'28'});order(1014,5014,{line_item_count:2});
  px('PX14A','#5014','Delivered',{orderDetail:'Effortless Tee (GST073-M), Qty=1',transactionDate:'2026-11-22T09:00:00.000+0500'});px('PX14B','#5014_2','Attempted',{orderDetail:'Rust (GD025-28), Qty=1',transactionDate:'2026-11-22T10:00:00.000+0500'});
  // 16 a VOIDED order (financial_status voided, no cancelled_at) is left out like a cancelled one
  line(1015,1,{sku:'GD025-28',product_title:'Relaxed Wide Leg | Rust',color:'28'});order(1015,5015,{financial_status:'voided'});
  // 17-21 the remaining raw PostEx statuses
  [[1016,5016,'PX16','Return'],[1017,5017,'PX17','Picked'],[1018,5018,'PX18','Under Verification'],[1019,5019,'PX19','Transferred'],[1020,5020,'PX20','In Stock']].forEach(a=>{
    line(a[0],1,{sku:'GD017-28',product_title:'Classic Straight Leg | Raw Black',color:'28'});order(a[0],a[1],{});px(a[2],'#'+a[1],a[3],{cod:100});});
  // noise: a blank-SKU non-Babar line (read by the blank-SKU query, ignored), a Groovy line outside the range, exchange / PR refs that must not join
  line(1100,1,{sku:'',product_title:'Effortless Tee',color:'M',product_type:'Basic Tee'});line(1101,1,{sku:'GD001-28',product_title:'CORE Denim | Black',color:'28'});
  px('PXEX','EX5001','Delivered',{cod:1});px('PXPR','PR of Groovy','Delivered',{cod:1});
  // history start: the earliest PostEx booking
  px('PXOLD','#4001','Delivered',{transactionDate:'2026-06-01T12:38:28.000+0500'});
  S['shopify_orders/700']={order_number:4000,created_at:'2026-03-26T22:27:24+05:00',line_item_count:1,cancelled_at:null,fulfillment_status:'fulfilled'};
  if(extra)extra(S,{line,order,px,prod});
  return S;
}
function mkEnv(o){
  o=o||{};
  const store=o.store||fixture();
  const log={reads:{},docs:{},queries:[],writes:0,inMax:0};
  const fail=o.fail||{};
  const err=()=>{const e=new Error('Missing or insufficient permissions.');e.code='permission-denied';return e;};
  const colOf=r=>r.path.split('/')[0];
  const cmp=(a,b)=>a<b?-1:a>b?1:0;
  const api={
    db:{},collection:(db,c)=>({path:c,kind:'col'}),doc:(db,c,id)=>({path:c+'/'+id,kind:'doc'}),
    where:(f,op,v)=>({where:[f,op,v]}),orderBy:(f,d)=>({orderBy:[f,d||'asc']}),limit:n=>({limit:n}),
    query:(c,...q)=>Object.assign({},c,{q}),
    getDocs:async q=>{
      const c=colOf(q);log.reads[c]=(log.reads[c]||0)+1;
      if(fail[c])throw err();
      let ks=Object.keys(store).filter(k=>k.split('/')[0]===c&&k.split('/').length===2);
      let ob=null,lim=null;
      (q.q||[]).forEach(f=>{
        if(f.where){const[fl,op,v]=f.where;
          if(op==='in'){if(v.length>30)throw new Error('in: more than 30 values');log.inMax=Math.max(log.inMax,v.length);ks=ks.filter(k=>v.indexOf(store[k][fl])>-1);}
          else ks=ks.filter(k=>{const x=store[k][fl];if(x===undefined)return false;return op==='=='?x===v:op==='>='?x>=v:op==='<'?x<v:op==='>'?x>v:op==='<='?x<=v:false;});
          log.queries.push(c+':'+fl+' '+op);}
        if(f.orderBy)ob=f.orderBy;if(f.limit)lim=f.limit;});
      if(ob)ks=ks.filter(k=>store[k][ob[0]]!=null).sort((a,b)=>cmp(store[a][ob[0]],store[b][ob[0]])*(ob[1]==='desc'?-1:1));
      if(lim)ks=ks.slice(0,lim);
      log.docs[c]=(log.docs[c]||0)+ks.length;
      const docs=ks.map(k=>({id:k.split('/')[1],data:()=>JSON.parse(JSON.stringify(store[k]))}));
      return{forEach:fn=>docs.forEach(fn),docs,metadata:{fromCache:false}};
    },
    getDoc:async r=>{const c=colOf(r);log.reads[c]=(log.reads[c]||0)+1;if(fail[c])throw err();const d=store[r.path];if(d)log.docs[c]=(log.docs[c]||0)+1;return{exists:()=>!!d,data:()=>d&&JSON.parse(JSON.stringify(d))};},
    writeBatch:()=>({set(){log.writes++;},update(){log.writes++;},commit:async()=>{log.writes++;}}),
    updateDoc:async()=>{log.writes++;},setDoc:async()=>{log.writes++;},addDoc:async()=>{log.writes++;},deleteDoc:async()=>{log.writes++;},
    navigator:{onLine:true}
  };
  const src=o.src||SRC;
  const a=harness.loadApp({files:[],session:o.session===undefined?AFNAN:o.session,currentPage:'project-denim',globals:Object.assign({},api,o.globals||{})});
  const dom=domkit.install(a.ctx);const _clk=dom.click.bind(dom);dom.click=n=>n?_clk(n):null;
  {const d=a.ctx.document;d.addEventListener=d.addEventListener||(()=>{});d.removeEventListener=d.removeEventListener||(()=>{});d.body.contains=n=>{for(let p=n;p;p=p.parentNode)if(p===d.body)return true;return false;};}
  a.ctx.console={warn(){},log(){},error(){}};
  ['pdv2-roles','pdv2-partner'].forEach(f=>require('vm').runInContext(read('js/'+f+'.js'),a.ctx,{filename:f+'.js'})); // the audience (who may see / do what) and the partner loaders
  require('vm').runInContext(read('js/pdv2-ui.js'),a.ctx,{filename:'pdv2-ui.js'});
  require('vm').runInContext(read('js/pdv2-overview.js'),a.ctx,{filename:'pdv2-overview.js'});
  require('vm').runInContext(read('js/pdv2-parcels.js'),a.ctx,{filename:'pdv2-parcels.js'});
  require('vm').runInContext(read('js/pdv2-restock.js'),a.ctx,{filename:'pdv2-restock.js'});
  require('vm').runInContext(read('js/pdv2-money.js'),a.ctx,{filename:'pdv2-money.js'});
  require('vm').runInContext(read('js/pdv2-ledger.js'),a.ctx,{filename:'pdv2-ledger.js'});
  require('vm').runInContext(read('js/pdv2-costs.js'),a.ctx,{filename:'pdv2-costs.js'});
  require('vm').runInContext(src,a.ctx,{filename:'project-denim.js'});
  require('vm').runInContext(read('js/pdv2-chat.js'),a.ctx,{filename:'pdv2-chat.js'});
  a.run("_pdView="+JSON.stringify(o.view||'parcels'));
  const E={a,dom,store,log,R:c=>a.run(c),text:()=>dom.main.textContent,
    rows:()=>dom.byClass(dom.main,'pd-prow'),
    tile:label=>dom.all(dom.main,n=>n.tagName==='BUTTON'&&dom.byClass(n,'pd-tile-l').some(x=>x.textContent===label))[0],
    btn:label=>dom.all(dom.main,n=>n.tagName==='BUTTON'&&n.textContent.indexOf(label)===0)[0],
    page:async()=>{a.ctx.pdRenderPage('project-denim');await E.wait();},
    wait:async()=>{for(let i=0;i<400;i++){await new Promise(r=>setTimeout(r,0));const s=a.run('_pdPar.state'),r=a.run('_pd.reg.state'),c=a.run('_pd.cat.state');if(r!=='loading'&&r!=='idle'&&c!=='loading'&&c!=='idle'&&s!=='loading'&&s!=='idle'&&i>3)break;}await settle();}};
  return E;
}

async function checks(src){
  const o={};src=src||SRC;
  // ── status mapping (pure)
  {const E=mkEnv({src});const b=s=>E.R('pdPxBucket('+J(s)+')');
    o['status map: the raw values seen on 7 Dec 2026 land where documented']=[['Delivered','delivered'],['Delivery En-Route','out'],['Attempted','dispatched'],['Picked','dispatched'],['Transferred','dispatched'],['In Stock','dispatched'],
      ['Return','returned'],['Return In-Transit','returned'],['Unbooked','other'],['Cancelled','other'],['Under Verification','dispatched']].every(p=>b(p[0])===p[1]);
    o['status map: case and spacing do not matter']=b('  DELIVERED ')==='delivered'&&b('delivery   en-route')==='out'&&b('return in-transit')==='returned';
    o['status map: an unknown status is Unmapped status (never guessed into another bucket)']=b('Teleported')==='unmapped'&&b('')==='unmapped'&&b(null)==='unmapped'&&b('constructor')==='unmapped'&&b('__proto__')==='unmapped';
    o['status map: statuses named in postex-core but not seen live are mapped (Out For Delivery, Out For Return, Booked)']=b('Out For Delivery')==='out'&&b('Out For Return')==='returned'&&b('Booked')==='dispatched';
    const p=n=>E.R('pdParseRef('+J(n)+')');
    o['ref join: "#5001" and "#5001_1" parse, EX / PR / bare numbers do not']=p('#5001').n==='5001'&&p('#5001').suffix===false&&p('#5001_1').suffix===true&&p('#5001_1_2').n==='5001'&&p('EX5001')===null&&p('PR of Groovy')===null&&p('5001')===null&&p('')===null&&p(null)===null;
    o['ref join: three candidate refs per order']=J(E.R('pdRefCandidates("5001")'))===J(['#5001','#5001_1','#5001_2']);
  }
  // ── matching rule (pure)
  {const E=mkEnv({src});
    E.R('_t_ctx=pdMatchCtx(_pd.reg.rows,{})');
    const cat=fixture();const rows=Object.keys(cat).filter(k=>/^shopify_products/.test(k)).map(k=>Object.assign({id:k.split('/')[1]},cat[k]));
    E.R('_t_cat=pdGroupCatalog('+J(rows)+');_t_by={};_t_cat.forEach(p=>{_t_by[p.productId]=p;});_t_reg=['+J({productId:'8001',title:'Classic Straight Leg | Raw Black'})+','+J({productId:'8002',title:'Relaxed Wide Leg | Rust'})+','+J({productId:'8003',title:'Super Baggy | Black Gold'})+'];_t_ctx=pdMatchCtx(_t_reg,_t_by)');
    const m=l=>E.R('pdMatchLine('+J(l)+',_t_ctx)');
    o['match: an exact SKU in the catalog']=J(m({sku:'GD017-30'}))===J({pid:'8001',how:'sku'});
    o['match: SKU is trimmed and upper-cased']=m({sku:' gd017-30 '}).how==='sku';
    o['match: a size the catalog does not list falls back to the GD code']=J(m({sku:'GD025-99'}))===J({pid:'8002',how:'code'});
    o['match: a blank SKU falls back to the title (case, pipe / dash ignored)']=J(m({sku:'',product_title:'SUPER BAGGY - BLACK GOLD'}))===J({pid:'8003',how:'title'});
    o['match: a GD code not in the project (GD022 Coffee) is NOT matched']=m({sku:'GD022-28',product_title:'Relaxed Wide Leg | Coffee'})===null;
    o['match: nothing to go on is not matched']=m({sku:'',product_title:'Effortless Tee'})===null&&m({})===null;
    o['match: the range covers the registry codes that have a GD SKU (GD017..GD025, closing sentinel); a product with only blank SKUs is not in it']=E.R('_t_ctx.skuLo')==='GD017'&&E.R('_t_ctx.skuHi')==='GD025~'&&E.R('_t_ctx.noGdTitles.length')===1;
    o['match: two products sharing a code or a title are ambiguous, never guessed']=(()=>{
      const r=E.R('(function(){const c=pdMatchCtx([{productId:"1",title:"A | B"},{productId:"2",title:"a - b"}],{"1":{title:"A | B",variants:[{sku:"GD040-1"}]},"2":{title:"a - b",variants:[{sku:"GD040-2"}]}});return JSON.stringify([c.codeTo,pdNormTitle("A | B") in c.titleTo,Object.keys(c.titleDup).length])})()');
      return r===J([{},false,1]);})();
    o['match: a registry product with no GD SKU is queried by its title']=E.R('pdMatchCtx([{productId:"1",title:"X | Y"}],{}).noGdTitles.length')===1;
  }
  // ── the board end to end
  {const E=mkEnv({src});await E.page();
    const d=E.R('_pdPar.data'),s=d&&d.stats;
    o['board: loads and says it is ok']=E.R('_pdPar.state')==='ok'&&!!d;
    o['board: 17 parcels (one per order, a second CN is not a parcel)']=!!s&&s.parcels===17&&E.rows().length===17;
    o['board: per status counts']=!!s&&J(s.counts)===J({dispatched:7,out:1,delivered:1,returned:2,other:2,unmapped:1,norecord:3});
    o['board: the cancelled order is left out and counted, not a parcel']=!!s&&s.cancelled.orders===2&&s.cancelled.lines===2&&!E.R('_pdPar.data.parcels.some(p=>p.orderNumber==="5005")');
    o['board: a line whose order record is missing is counted, not dropped']=!!s&&s.orderMissing.lines===1&&s.orderMissing.orders===1;
    o['board: the GD022 line is counted as unmatched with its code named']=!!d&&d.unmatched.lines===1&&d.unmatched.bySku.GD022===1&&/Could not match to a project product: GD022 \(1\)/.test(E.text());
    o['board: "before PostEx history" and "no PostEx record yet" are told apart (Shopify fulfillment_status is never used: it is frozen at first sync)']=!!s&&J(s.noRecord)===J({before:1,none:2});
    o['board: the history start is read, shown and used']=!!d&&d.pxFrom==='2026-06-01'&&d.shopFrom==='2026-03-26'&&/PostEx records start 1 Jun 2026/.test(E.text())&&/synced from 26 Mar 2026/.test(E.text())&&/earliest Babar parcel/.test(E.text());
    const P=n=>E.R('_pdPar.data.parcels.filter(p=>p.orderNumber==="'+n+'")[0]');
    o['parcel: delivered carries the delivery date and COD of the WHOLE parcel']=(p=>!!p&&p.bucket==='delivered'&&p.deliveryDay==='2026-11-24'&&p.cod===7200&&p.cn==='PX1')(P('5001'));
    o['parcel: a mixed order is flagged and the Babar subtotal is separate from the COD']=(p=>!!p&&p.mixed===true&&p.babarSubtotal===4200&&p.cod===7200&&p.orderLines===2)(P('5001'));
    o['parcel: a single-product order is not mixed']=(p=>!!p&&p.mixed===false)(P('5002'));
    o['parcel: the size is read from color when size is blank (as the real sync stores it)']=(p=>!!p&&p.items[0].size==='32'&&p.items[0].qty===2)(P('5002'));
    o['parcel: a title-matched blank-SKU line shows the project product title, not the raw one']=(p=>!!p&&p.items[0].title==='Super Baggy | Black Gold'&&p.items[0].how==='title')(P('5003'));
    o['parcel: with two CNs the exact "#n" one is the main CN and the count of others is kept']=(p=>!!p&&p.cn==='PX6'&&p.otherCns===1&&p.bucket==='dispatched')(P('5006'));
    o['parcel: an unknown PostEx status is Unmapped and its raw text is listed']=(p=>!!p&&p.bucket==='unmapped'&&p.raw==='Teleported')(P('5010'))&&/Teleported \(1\)/.test(E.text());
    o['parcel: Cancelled / Unbooked at PostEx are "Other" with the raw status listed']=P('5011').bucket==='other'&&P('5012').bucket==='other'&&/Cancelled \(1\)/.test(E.text())&&/unbooked \(1\)/.test(E.text());
    o['parcel: EX / PR refs never join (PXEX / PXPR are in no parcel)']=!E.R('_pdPar.data.parcels.some(p=>p.cn==="PXEX"||p.cn==="PXPR")');
    o['re-booked: a Cancelled doc beside a live one is a stale booking and is ignored (status = the live doc)']=(p=>!!p&&p.cn==='PX13B'&&p.bucket==='dispatched'&&p.raw==='In Stock')(P('5013'));
    o['split parcel: status is taken from the parcel whose orderDetail carries the Babar SKU ("#n_2"), not from the other parcel']=(p=>!!p&&p.cn==='PX14B'&&p.raw==='Attempted'&&p.bucket==='dispatched'&&p.otherCns===1)(P('5014'));
    o['voided order (financial_status voided) is left out like a cancelled one']=!E.R('_pdPar.data.parcels.some(p=>p.orderNumber==="5015")');
    o['every live raw status lands in its bucket on the board']=['5001:Delivered:delivered','5002:Delivery En-Route:out','5003:Return In-Transit:returned','5016:Return:returned','5017:Picked:dispatched','5018:Under Verification:dispatched','5019:Transferred:dispatched','5020:In Stock:dispatched','5014:Attempted:dispatched','5012:unbooked:other','5011:Cancelled:other'].every(x=>{const[a,r,b]=x.split(':');const p=P(a);return!!p&&p.raw===r&&p.bucket===b;});
    o['the raw status is on every row (not only the bucket)']=E.rows().every(r=>/PostEx: |delivered \d|no CN/.test(r.textContent));
    // reconciliation
    const parcelsSum=Object.keys(s.counts).reduce((n,k)=>n+s.counts[k],0);
    o['reconcile: parcels = the sum of the status counts']=!!s&&parcelsSum===s.parcels;
    o['reconcile: lines read = in parcels + cancelled + missing order + unmatched + ignored (non-Babar blank-SKU lines)']=!!d&&d.fetched===22&&d.ignored===1&&d.fetched===d.matchedLines+d.unmatched.lines+d.ignored&&d.matchedLines===s.babarLines+s.cancelled.lines+s.orderMissing.lines;
    o['reconcile: lines per status add up to the lines in parcels']=!!s&&Object.keys(s.lines).reduce((n,k)=>n+s.lines[k],0)===s.babarLines;
    o['reconcile: the page prints the arithmetic']=/in the parcels above/.test(E.text())&&/cancelled order/.test(E.text());
    // tiles
    const tile=l=>E.tile(l);
    o['tiles: every bucket has a tile with a count and the COD sum']=['Dispatched','Out for delivery','Delivered','Returned','Not yet dispatched','Unmapped status','No courier record'].every(l=>!!tile(l));
    o['tiles: COD is summed per status (Delivered 7200; Other 200 + 300)']=/COD Rs 7,200/.test(tile('Delivered').textContent)&&/COD Rs 500/.test(tile('Not yet dispatched').textContent);
    o['tiles: the no-record tile has no COD (there is none to sum)']=!/COD/.test(tile('No courier record').textContent);
    // read budget
    o['reads: line queries are the sku range, the blank-SKU lines and the title list of products with no GD SKU (3 getDocs, no scan of the 68k lines)']=E.log.reads.shopify_line_items===3&&E.log.queries.filter(q=>/shopify_line_items/.test(q)).join()==='shopify_line_items:sku >=,shopify_line_items:sku <,shopify_line_items:sku ==,shopify_line_items:product_title in'&&E.log.docs.shopify_line_items===22;
    o['reads: one getDoc per distinct order (12, one of them missing) plus ONE meta read; nothing re-read']=E.log.reads.shopify_orders===20+1&&E.log.docs.shopify_orders===19+1;
    o['reads: courier lookups are batched (<= 30 values per `in`) and only for live orders']=E.log.inMax<=30&&E.log.inMax>0;
    o['reads: documents counted (lines, orders, courier, meta) are what the page prints']=!!d&&d.reads.lines===E.log.docs.shopify_line_items&&d.reads.orders===20&&/documents|order-line/.test(E.text())&&d.reads.px===E.log.docs.postex_orders-1;
    o['reads: nothing was written']=E.log.writes===0;
  }
  // the blank-SKU read also returns non-Babar lines; they are ignored, not counted as unmatched
  {const E=mkEnv({src});await E.page();const d=E.R('_pdPar.data');
    o['unmatched: blank-SKU non-Babar lines (a tee) are ignored, not shown as unmatched']=!!d&&d.unmatched.lines===1&&!/Effortless/.test(E.text());}
  // filters
  {const E=mkEnv({src});await E.page();
    E.R('pdSetFilter("status","delivered")');await settle();
    o['filter: by status']=E.rows().length===1&&/5001/.test(E.rows()[0].textContent);
    E.R('pdClearFilters()');await settle();
    E.R('pdSetFilter("q","PX6")');await settle();
    o['filter: by CN']=E.rows().length===1&&/5006/.test(E.rows()[0].textContent);
    E.R('pdSetFilter("q","#5003")');await settle();
    o['filter: by order number (with #)']=E.rows().length===1&&/5003/.test(E.rows()[0].textContent);
    E.R('pdSetFilter("q","black gold")');await settle();
    o['filter: by product name']=E.rows().length===1&&/5003/.test(E.rows()[0].textContent);
    E.R('pdSetFilter("q","")');E.R('pdSetRange("custom",{from:"2026-11-25",to:"2026-12-01"})');await settle();
    o['filter: by order date range, both ends inclusive']=E.rows().length===3||E.rows().length===3;
    E.R('pdClearFilters()');await settle();
    E.R('pdSetFilter("mixed",true)');await settle();
    o['filter: mixed parcels only']=E.rows().length===2&&E.rows().every(r=>/5001|5014/.test(r.textContent));
    E.R('pdClearFilters()');E.R('pdSetFilter("sort","old")');await settle();
    o['sort: oldest first puts the April order first']=/5007/.test(E.rows()[0].textContent);
    E.R('pdSetFilter("sort","cod")');await settle();
    o['sort: COD high to low']=/5002/.test(E.rows()[0].textContent);
    E.R('pdClearFilters()');await settle();E.dom.click(E.tile('Returned'));await settle();
    o['filter: a status tile filters the list, again clears it']=E.rows().length===2&&(E.dom.click(E.tile('Returned')),true);
    await settle();o['filter: second press of the tile shows all again']=E.rows().length===17;
    E.R('pdSetFilter("q","zzzz")');await settle();
    o['filter: no match says so (not an error, not a blank)']=/No parcels match these filters/.test(E.text());
  }
  // detail
  {const E=mkEnv({src});await E.page();
    const first=E.dom.all(E.dom.main,n=>n.tagName==='BUTTON'&&n.className==='pd-prow-btn'&&/5001/.test(n.textContent))[0];
    E.dom.click(first);await settle();
    const sheet=()=>{const n=E.dom.byClass(E.dom.body,'pdv2-sheet')[0];return n?n.textContent:'';};
    const t=sheet();
    o['detail: opens as a sheet (not a browser dialog) with raw status, bucket, dates, COD, items']=/Raw PostEx status/.test(t)&&/Delivered/.test(t)&&/24 Nov 2026/.test(t)&&/COD \(whole parcel\)/.test(t)&&/Rs 7,200/.test(t)&&/size 30/.test(t);
    o['detail: a mixed parcel says the COD is for the whole parcel']=/MIXED parcel/.test(t)&&/COD above is for the whole parcel/.test(t);
    o['detail: status vs raw status for an unmapped one shows both']=(()=>{E.R('pdv2SheetClose();pdv2pcDetailOpen(_pdPar.data.parcels.filter(p=>p.orderId==="1010")[0])');return/Unmapped status/.test(sheet())&&/Teleported/.test(sheet());})();
  }
  // failures: each collection read fails alone
  for(const col of ['shopify_line_items','shopify_orders','postex_orders']){
    const E=mkEnv({src,fail:{[col]:true}});await E.page();
    o['failed read of '+col+': a named alert with Retry and the republish hint']=E.R('_pdPar.state')==='error'&&new RegExp(col).test(E.text())&&E.dom.byClass(E.dom.main,'pd-alert').length>=1&&/Retry/.test(E.text());
    o['failed read of '+col+': no parcel list, no tiles, and not the "no parcels" empty text']=E.rows().length===0&&!/No Babar parcels were found/.test(E.text())&&E.dom.byClass(E.dom.main,'pd-ptiles').length===0;
  }
  {const F={shopify_orders:true};const E=mkEnv({src,fail:F});await E.page();
    delete F.shopify_orders; // the outage is over
    E.dom.click(E.dom.all(E.dom.byClass(E.dom.main,'pd-parcels')[0],n=>n.tagName==='BUTTON'&&n.textContent==='Retry')[0]);await E.wait();
    o['failed read: Retry re-reads and the board appears']=E.R('_pdPar.state')==='ok'&&E.rows().length===17;}
  // empty registry / revisit
  {const S=fixture();Object.keys(S).filter(k=>/^project_denim/.test(k)).forEach(k=>delete S[k]);const E=mkEnv({src,store:S});await E.page();
    o['no products: says so, reads no order lines']=/no parcels to track/.test(E.text())&&!E.log.reads.shopify_line_items;}
  {const E=mkEnv({src});await E.page();const n1=E.log.reads.shopify_line_items;
    await E.page();
    o['revisit within 5 minutes does not re-read (cached per visit)']=E.log.reads.shopify_line_items===n1;
    E.R('_pdPar.at=Date.now()-6*60000');await E.page();
    o['revisit after 5 minutes re-reads']=E.log.reads.shopify_line_items===n1*2;
    E.dom.click(E.btn('Refresh'));await E.wait();
    o['Refresh re-reads']=E.log.reads.shopify_line_items===n1*3;}
  // access
  {const E=mkEnv({src,session:{u:'arfat',name:'Arfat',role:'manager'}});await E.page();
    o['audience: a refused account reads nothing for parcels']=!E.log.reads.shopify_line_items&&!E.log.reads.postex_orders&&!E.log.reads.shopify_orders;}
  // chunking: many live orders -> `in` queries of at most 30 refs
  {const S=fixture(function(S,h){for(let i=0;i<40;i++){const id=3000+i;h.line(id,1,{sku:'GD017-28',product_title:'Classic Straight Leg | Raw Black'});h.order(id,6000+i,{created_at:'2026-12-0'+(1+i%7)+'T10:00:00+05:00'});}});
    const E=mkEnv({src,store:S});await E.page();
    const pq=E.log.queries.filter(q=>/postex_orders:orderRefNumber in/.test(q)).length;
    o['reads: 57 live orders = 171 refs go to PostEx in 6 `in` queries of at most 30 values']=E.R('_pdPar.state')==='ok'&&E.log.inMax===30&&pq===6;}
  // source rules that must survive a revert
  {const seg=(a,b)=>{const x=src.indexOf(a),y=src.indexOf(b,x+1);return x>-1&&y>x?src.slice(x,y):'';};
    const ps=seg('Stage 2: parcel tracking','/* ── state and loaders')+seg('parcel loaders (never reject','/* ── writes')+seg('Stage 2 rendering','function _pdBuild(){');
    const nc=ps.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
    o['source: the parcel code exists']=ps.length>8000;
    o['source: the parcel code has no write API']=ps.length>8000&&!/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction)\b/.test(nc);
    o['source: no dialogs and no innerHTML in the parcel code (stored strings via textContent only)']=ps.length>8000&&!/\b(confirm|prompt|alert)\s*\(/.test(nc)&&!/innerHTML|insertAdjacentHTML|outerHTML|DOMParser|document\.write/.test(nc);}
  // xss
  {const S=fixture(function(S,h){h.prod(8800,HOSTILE+' | x','GD019',[28]);S['project_denim_products/8800']={productId:'8800',title:HOSTILE,supplier:'Babar Enterprise',active:true,addedAt:1,addedBy:'afnan',updatedAt:1,updatedBy:'afnan'};
      h.line(2001,1,{sku:'GD019-28',product_title:HOSTILE+' | x'});h.order(2001,5100,{});h.px('PXH','#5100',HOSTILE,{cod:1});});
    const E=mkEnv({src,store:S});await E.page();E.R('pdv2pcDetailOpen(_pdPar.data.parcels.filter(p=>p.orderId==="2001")[0])');await settle();
    const html=domkit.toHtml(E.dom.body);
    o['xss: hostile product title and PostEx status are only text']=html.indexOf('<img src=x')<0&&html.indexOf('&lt;img src=x')>-1&&E.dom.all(E.dom.main,n=>n.tagName==='IMG'&&/onerror/.test(J(n._attrs))).length===0;}
  return o;
}

module.exports=async function(){
  const s=suite('project-denim-parcels');
  const res=await checks(SRC);
  s.section('behaviour');
  Object.keys(res).forEach(k=>s.ok(k,res[k]===true));

  s.section('source rules');
  s.ok('no new collection and no firestore.rules change by Stage 2 (the rules still have only the Stage 1 Project Denim block)',(read('firestore.rules').match(/project_denim/g)||[]).length>0&&!/match \/project_denim_(parcels|cn|tracking)/.test(read('firestore.rules')));
  const idx=read('index.html'),sw=read('sw.js');
  s.ok('no new script file: the board lives in js/project-denim.js (already tagged and precached)',/\/js\/project-denim\.js\?v=/.test(idx)&&/'\/js\/project-denim\.js'/.test(sw)&&!/project-denim-parcels\.js/.test(idx));
  const CSS=read('css/main.css').replace(/\r/g,'');
  const cssBlk=(/\/\* project-denim START[\s\S]*?project-denim END \*\//.exec(CSS)||[''])[0];
  s.ok('the parcel CSS is inside the project-denim block, tokens only, .pd- / .pdv2- selectors only',/\.pd-prow-btn/.test(cssBlk)&&!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(cssBlk)&&cssBlk.split('\n').filter(l=>/\{/.test(l)&&!/^\s*@media|^\/\*|^@keyframes pdv2-/.test(l)).every(l=>/^\s*\.pd(v2)?-/.test(l)));

  s.section('guard reverts (each must fail a named check)');
  const REV=[
    ['Attempted no longer in transit',"'attempted':'dispatched'","'attempted':'out'",'status map: the raw values seen on 7 Dec 2026 land where documented'],
    ['unknown status folded into Other',"return Object.prototype.hasOwnProperty.call(PD_PX_MAP,k)?PD_PX_MAP[k]:'unmapped';","return Object.prototype.hasOwnProperty.call(PD_PX_MAP,k)?PD_PX_MAP[k]:'other';",'status map: an unknown status is Unmapped status (never guessed into another bucket)'],
    ['status lookup walks the prototype',"Object.prototype.hasOwnProperty.call(PD_PX_MAP,k)?PD_PX_MAP[k]:'unmapped'","(PD_PX_MAP[k]||'unmapped')",'status map: an unknown status is Unmapped status (never guessed into another bucket)'],
    ['bare digits and EX refs accepted',"const m=/^#(\\d+)((?:_\\d+)*)$/.exec(","const m=/^#?(?:EX)?(\\d+)((?:_\\d+)*)$/.exec(",'ref join: "#5001" and "#5001_1" parse, EX / PR / bare numbers do not'],
    ['title fallback removed',"const tk=pdNormTitle(l&&l.product_title);","const tk='';",'match: a blank SKU falls back to the title (case, pipe / dash ignored)'],
    ['code fallback removed',"if(code&&Object.prototype.hasOwnProperty.call(ctx.codeTo,code))return{pid:ctx.codeTo[code],how:'code'};","",'match: a size the catalog does not list falls back to the GD code'],
    ['unmatched lines not counted',"if(inRange){unmatched.lines++;","if(false){unmatched.lines++;",'board: the GD022 line is counted as unmatched with its code named'],
    ['cancelled / voided orders kept as parcels',"if(od.cancelled_at||String(od.financial_status||'').toLowerCase()==='voided'){","if(false){",'board: the cancelled order is left out and counted, not a parcel'],
    ['missing order lines dropped silently',"st.orderMissing.orders++;st.orderMissing.lines+=ls.length;","",'board: a line whose order record is missing is counted, not dropped'],
    ['mixed never flagged',"mixed:(Number(od.line_item_count)||0)>ls.length,","mixed:false,",'parcel: a mixed order is flagged and the Babar subtotal is separate from the COD'],
    ['before-PostEx history merged into not-shipped',"p.sub=(o.pxFrom&&day&&day<o.pxFrom)?'before':","p.sub=false?'before':",'board: "before PostEx history" and "no PostEx record yet" are told apart (Shopify fulfillment_status is never used: it is frozen at first sync)'],
    ['delivery date taken from the booking date',"p.deliveryDay=pdDay(px.orderDeliveryDate);","p.deliveryDay=pdDay(px.transactionDate);",'parcel: delivered carries the delivery date and COD of the WHOLE parcel'],
    ['suffix CN preferred over the exact one',"const rank=r=>{const p=pdParseRef(r.orderRefNumber);return[has(r)?1:0,p&&!p.suffix?1:0,pdMs(r.transactionDate)];};","const rank=r=>{const p=pdParseRef(r.orderRefNumber);return[has(r)?1:0,p&&!p.suffix?0:1,pdMs(r.transactionDate)];};",'parcel: with two CNs the exact "#n" one is the main CN and the count of others is kept'],
    ['stale Cancelled booking kept as the main doc',"let c=recs.filter(r=>!isCan(r));","let c=recs;",'re-booked: a Cancelled doc beside a live one is a stale booking and is ignored (status = the live doc)'],
    ['orderDetail SKU ignored when picking the parcel',"const has=r=>{const t=","const has=r=>{return false;const t=",'split parcel: status is taken from the parcel whose orderDetail carries the Babar SKU ("#n_2"), not from the other parcel'],
    ['blank-SKU read dropped',"queries.push(query(L,where('sku','==','')));","",'parcel: a title-matched blank-SKU line shows the project product title, not the raw one'],
    ['courier refs chunked at 29 instead of 30',"const chunks=_pdChunk(refs,30)","const chunks=_pdChunk(refs,29)",'reads: 57 live orders = 171 refs go to PostEx in 6 `in` queries of at most 30 values'],
    ['a failed order read shown as an empty ok board',"_pdPar={state:'error',err:pdErrText(col,e),errCol:col,prog:null,data:null,at:0,sig,reads,gen};","_pdPar={state:'ok',err:'',errCol:'',prog:null,data:{parcels:[],stats:{counts:{},cod:{},lines:{},noRecord:{},cancelled:{},orderMissing:{},rawOther:{},rawUnmapped:{},earliestOrder:''},unmatched:{lines:0,bySku:{}},reads:{lines:0,orders:0,px:0,meta:0},pxFrom:'',shopFrom:''},at:Date.now(),sig,reads,gen};",'failed read of shopify_orders: a named alert with Retry and the republish hint'],
    ['order reads cached forever (no 5 minute refresh)',"Date.now()-_pdPar.at>PD_STALE_MS||","false||",'revisit after 5 minutes re-reads'],
    ['page re-reads on every visit',"if(force||_pdPar.state==='idle'||_pdPar.state==='error'||stale)pdLoadParcels();","pdLoadParcels();",'revisit within 5 minutes does not re-read (cached per visit)'],
    ['status filter ignored',"const list=_pdPf.status?base.filter(p=>p.bucket===_pdPf.status):base;","const list=base;",'filter: by status'],
    ['text search ignores the CN',"const hay=[p.orderNumber,'#'+p.orderNumber,p.cn,p.raw,p.customerName||'']","const hay=[p.orderNumber,'#'+p.orderNumber,p.raw,p.customerName||'']",'filter: by CN'],
    ['stored title put in as markup',"r.appendChild(_pdEl('span','pd-pitem-t',i.title));","{const x=document.createElement('span');x.className='pd-pitem-t';x.innerHTML=i.title;r.appendChild(x);}",'source: no dialogs and no innerHTML in the parcel code (stored strings via textContent only)']
  ];
  for(const [label,from,to,expect] of REV){
    if(SRC.indexOf(from)<0){s.ok('revert target exists: '+label,false);continue;}
    let r;try{r=await checks(SRC.replace(from,to));}catch(e){r={'(suite threw)':false};}
    const failed=Object.keys(r).filter(k=>r[k]!==true);
    s.ok('revert "'+label+'" fails "'+expect+'"',failed.indexOf(expect)>-1,'failed: '+failed.slice(0,3).join(' | '));
  }
  return s;
};
module.exports._mkEnv=mkEnv;module.exports._fixture=fixture;
