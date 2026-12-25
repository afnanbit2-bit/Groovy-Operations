/* js/product-library.js: counting, codes used for two products, what is taken from a PO, barcodes, reads, failed reads, access, escaping, no writes. */
'use strict';
const {loadApp,suite}=require('./harness');

const today=new Date(Date.now()+5*3600000).toISOString().slice(0,10);
const v=(id,sku,barcode,extra)=>Object.assign({variant_id:id,product_id:'1',sku,barcode,price:2490},extra);
function store(){return{
  articles:{
    GP001:{code:'GP001',name:'Orbit Lantern Tee',active:true,updatedAt:'2026-01-01T00:00:00.000Z'},
    GH001:{code:'GH001',name:'<img src=x onerror=alert(1)>',active:true,updatedAt:'2026-01-01T00:00:00.000Z'},
    GS010:{code:'GS010',name:'Green Check Shirt',active:true,updatedAt:'2026-01-01T00:00:00.000Z'},
    GB009:{code:'GB009',name:'Old Plain Tee',active:false,updatedAt:'2026-01-01T00:00:00.000Z'},
    GO001:{code:'GO001',name:'Meadow Jacket',active:true,updatedAt:'2026-01-01T00:00:00.000Z'}},
  shopify_articles:{
    GP001:{status:'active',size_axis:'alpha',image_url:'https://cdn.shopify.com/a.jpg?v=1',product_titles:['Orbit Lantern Graphic Tee'],sizes_seen:['S','M','XXL'],variants:{S:v('1','GP001-S','111'),M:v('2','GP001-M','222'),XXL:v('3','GP001-XXL','222')}},
    GS010:{status:'active',size_axis:'alpha',image_url:'javascript:alert(1)',product_titles:['Green Check Shirt'],sizes_seen:['M'],variants:{M:v('4','GS010-M','444')}},
    GH001:{status:'active',size_axis:'alpha',image_url:'',product_titles:[],sizes_seen:['M'],variants:{M:v('5','GH001-M','')}},
    GSW001:{status:'active',size_axis:'alpha',image_url:'https://cdn.shopify.com/k.jpg',product_titles:['Comet Knit'],sizes_seen:['M'],variants:{M:v('6','GSW001-M','666')}},
    GP050:{status:'active',size_axis:'waist',image_url:'',product_titles:['Waist Tee'],sizes_seen:['32']}},
  inventory_article_meta:{GP001:{code:'GP001',season:'summer',updatedAt:1}},
  trim_templates:{t1:{productCode:'GP001',productName:'Orbit Lantern Tee',items:[{itemCode:'L1',itemName:'Main label',qtyPerPiece:1}]},t2:{productCode:'GS010',productName:'Diesel Ice Shirt',items:[{itemCode:'L1',itemName:'Main label',qtyPerPiece:1}]}},
  shopify_sync_meta:{articles_rollup:{last_success_at:{toMillis:()=>1000},unkeyed_products:[{product_id:'71',title:'Kinder Baby Tee',status:'active',product_type:'Baby Tee',image_url:'',variant_ids:['91']}]}},
  shopify_inventory_snapshots:{[today]:{items:{1:{available:10,variant_id:'1',sku:'GP001-S'},2:{available:-3,variant_id:'2',sku:'GP001-M'},3:{available:5,variant_id:'3',sku:'GP001-XXL'},4:{available:7,variant_id:'4',sku:'gs010-m'},5:{available:20,variant_id:'91',sku:'TOPS-1-S'},6:{available:4,variant_id:'99',sku:'ZZZ-1'}}}},
  shopify_article_summary:{all:{articles:[{code:'GS010',t:'x',c:'Green',u28:50},{code:'GP001',t:'x',c:'Slate',u28:9}]}}
};}
const POS=[
  {id:'PO-1',ts:1,code:'GP001',name:'Orbit Lantern Tee',fabric:'Old Jersey',qty:10,jobCopies:{printing:true}},
  {id:'PO-2',ts:2,code:'gp001 ',name:'Orbit Lantern Tee',fabric:'New Jersey',qty:20,jobCopies:{printing:true,washing:true},currentStage:'cutting'},
  {id:'PO-3',ts:3,code:'GP001',name:'Orbit Lantern Tee',fabric:'Cancelled cloth',qty:20,poStatus:'cancelled',jobCopies:{}},
  {id:'PO-4',ts:4,code:'GS010',name:'Diesel Ice Shirt',fabric:'Denim 8oz',qty:20,jobCopies:{washing:true}},
  {id:'PO-5',ts:5,code:'GO001',name:'Meadow Jacket',fabric:'Fleece',qty:20}];
function app(o){
  o=o||{};
  const S=o.store||store(),reads=[],bad=new Set(),box={cache:o.cache||null};
  const read=(name,rows)=>{if(bad.has(name))throw Object.assign(new Error('x'),{code:'unavailable'});reads.push(...(rows.length?rows:[0]).map(()=>name));return rows;};
  const A=loadApp({files:['js/ph-core.js','js/por-core.js','js/product-library.js'],session:o.session,currentPage:'library',globals:{
    allPOs:o.pos||POS,_posLoadAt:1,_posLoadFailed:[],
    collection:(d,n)=>({n}),query:(c,w)=>({n:c.n,w}),where:(f,op,val)=>({f,val}),doc:(d,n,id)=>({n,id}),
    getDocs:async q=>({metadata:{fromCache:!!o.offline},docs:read(q.n,Object.entries(S[q.n]).filter(e=>!q.w||e[1][q.w.f]>q.w.val)).map(([id,d])=>({id,data:()=>d}))}),
    getDoc:async r=>{read(r.n,[1]);const d=S[r.n][r.id];return{metadata:{},exists:()=>!!d,data:()=>d};}}});
  A.ctx.window.siCache={get:async()=>box.cache&&{value:JSON.parse(JSON.stringify(box.cache))},put:(k,val)=>{box.cache=val;}};
  A.ctx.getProductCatalog=()=>[{code:'GS010',name:'Diesel Ice Shirt'}];
  return Object.assign(A,{S,reads,bad,box,load:f=>A.run(`_plibLoad(${JSON.stringify(f||'')})`),M:()=>A.run('_plibModel()'),
    count:()=>{const c={};reads.forEach(r=>{c[r]=(c[r]||0)+1;});reads.length=0;return c;}});
}
const later=async(A,ms)=>{A.run(`Object.values(_plibD.P).forEach(p=>{p.at-=${ms};p.full-=${ms};});_plibRan=0`);};

module.exports=async function(){
  const s=suite('product-library'),ok=(c,m)=>s.ok(m,c),eq=(a,b,m)=>s.eq(m,JSON.stringify(a),JSON.stringify(b));
  let A=app();await A.load();let M=A.M(),it=c=>M.by.get(c);
  s.section('Counting');
  eq(M.items.length,8,'every code once, from the app and from Shopify, plus the product with no code');
  eq(it('GP001').pieces,12,'pieces add up over the sizes, and a minus stays a minus');
  eq(it('GP001').stock,{S:10,M:-3,'2XL':5},'XXL is read as 2XL');
  eq(it('shopify-71').pieces,20,'a product with no code gets its pieces by Shopify item');
  eq([it('shopify-71').group,it('shopify-71').kind],['Tops','Baby tees'],'and its category from the Shopify type');
  eq(it('GO001').pieces,null,'no count is "not known", not 0');
  eq([M.total,M.loose],[43,4],'the total counts every piece, and says how many have no product');
  eq(it('GP050').group,'Not made here','waist sizes are old stock');
  eq([it('GP001').season,it('GS010').season],['summer',''],'season');
  const web=A.run('_plibWeb(_plibModel())');
  ok(/Retired/.test(web)&&/Winter tops/.test(web)&&/href="#library\/web\/Tops\/Baby%20tees"/.test(web),'the web lists each category and links each sub-category');
  eq([...web.matchAll(/plib-wt"><span>Total<\/span><span data-h="">(\d+)/g)].reduce((n,m)=>n+Number(m[1]),0),8,'the category totals add up to every product');

  s.section('One code, two products');
  ok(!it('GP001').two,'a small change in the name is the same product');
  ok(!!it('GS010').two,'"Green Check" and "Diesel Ice" under GS010 is shown');
  const same=(a,b)=>A.run(`_plibSame(${JSON.stringify(a)},${JSON.stringify(b)})`);
  ok(!same('Aim Shorts Heather Grey','Aim Shorts Arctyc White')&&!same('Fugazi Shirt','Los Santos Shirt')&&!same('Black Orbit Tee','Black Lantern Tee'),'different products are told apart');
  ok(same('GRVY Orbit Tee','Groovy Orbit T-Shirt'),'GRVY and Groovy are the same word');

  s.section('From the PO');
  eq([it('GP001').po.id,it('GP001').po.fab,it('GP001').po.work],['PO-2','New Jersey',['Printing','Washing or garment dye']],'the newest PO that is not cancelled');
  ok(!it('GS010').po.id&&it('GS010').po.other.id==='PO-4','nothing is taken from a PO for the other product under the code');
  eq(it('GO001').po.work,null,'a PO that says nothing about extra work gives no answer');
  ok(it('GP001').miss.includes('fab'),'a fabric from a PO still counts as missing until approved');
  ok(!it('GP001').miss.includes('trims')&&it('GS010').miss.includes('trims'),'trims saved for the other product do not count');
  eq(it('GB009').miss,[],'a retired product is not on the missing list');

  const cutPos=[...POS,{id:'PO-6',ts:6,code:'GP001',name:'Orbit Lantern Tee',qty:50,currentStage:'printing',cutAt:'2026-12-01',cutQty:{S:20,M:24}}];
  const C=app({pos:cutPos});await C.load();const open=C.run("_plibProduct(_plibModel(),'GP001')");
  ok(/#po=PO-2"/.test(open)&&!/PO-3/.test(open),'a cancelled PO is not an open PO');
  ok(/44 pieces/.test(open)&&/20 pieces/.test(open)&&!/50 pieces/.test(open),'an open PO shows the cut pieces once it is cut, the ordered ones before');

  s.section('Barcodes');
  const bar=(c,z)=>A.run(`(()=>{const M=_plibModel();return _plibBar(M.by.get('${c}'),'${z}',M.bars).text;})()`);
  eq([bar('GP001','S'),bar('GP001','M'),bar('GH001','M'),bar('GP050','32')],['From Shopify','Used twice, also 2XL','Missing','Not known yet'],'the four states');
  eq(it('GP050').ok.bars,null,'before the first new daily copy barcodes are not known, not missing');
  const find=q=>A.run(`_plib.f.q=${JSON.stringify(q)};_plibFind(_plibModel()).map(i=>i.id)`);
  eq(find('444'),['GS010'],'search by barcode');
  eq(find('diesel'),['GS010'],'search finds the second name too');
  eq(find('new jersey'),['GP001'],'search by fabric');
  const enter=q=>{A.ctx.location.hash='';A.run(`_plibEnter({value:${JSON.stringify(q)},select(){}})`);return A.ctx.location.hash;};
  eq([enter('444'),enter('222'),enter('gp001')],['#library/p/GS010/M','','#library/p/GP001'],'a scan opens the product and size; a barcode used twice opens nothing');
  A.run("_plib.f.q='222'");ok(/on 2 sizes: GP001 M, GP001 2XL/.test(A.run('_plibProducts(_plibModel())')),'and says where it is used');
  A.run("_plib.f.q=''");eq(A.run('_plibFind(_plibModel()).map(i=>i.id)').slice(0,2),['GS010','GP001'],'best sellers first');

  s.section('Escaping');
  const html=A.run("_plibProducts(_plibModel())+_plibProduct(_plibModel(),'GH001')+_plibProduct(_plibModel(),'GS010')+_plibProduct(_plibModel(),'<b>x</b>')+_plibWeb(_plibModel(),'<b>x</b>')");
  ok(!/<img src=x/.test(html)&&!/<b>x<\/b>/.test(html)&&!/javascript:/.test(html),'names, links and pictures cannot carry code');
  eq(A.run("['http://a.b/c.jpg','https://a.b/\"x','data:x'].map(u=>_plibImg(u,1))"),['','',''],'only clean https pictures');

  s.section('Reads');
  eq(A.count(),{articles:5,inventory_article_meta:1,shopify_sync_meta:1,trim_templates:2,shopify_inventory_snapshots:1,shopify_article_summary:1,shopify_articles:5},'the first open reads each list once');
  await A.load();eq(A.count(),{},'opening again within 5 minutes reads nothing');
  await later(A,20*60000);await A.load();
  eq(A.count(),{articles:1,inventory_article_meta:1,shopify_sync_meta:1},'a later open costs 3 reads');
  A.S.articles.GP001.updatedAt=new Date().toISOString();A.S.articles.GP001.name='Orbit Lantern Two';await later(A,20*60000);await A.load();
  eq(A.count().articles,1,'only the changed product is read');eq(A.M().by.get('GP001').a.name,'Orbit Lantern Two','and it shows');
  let B=app({cache:A.box.cache});B.run('0');await B.load();
  eq(B.count(),{articles:1,inventory_article_meta:1,shopify_sync_meta:1},'a new tab starts from the copy on the device');eq(B.M().items.length,8,'with every product');
  delete A.S.articles.GB009;await later(A,13*3600000);await A.load();
  let c=A.count();ok(c.articles===4&&c.trim_templates===2&&!c.shopify_articles,'after 12 hours all is read again, but not the Shopify copy if it has not moved');
  ok(!A.M().by.has('GB009'),'and a deleted product goes');
  A.S.shopify_sync_meta.articles_rollup.last_success_at={toMillis:()=>2000};await later(A,20*60000);await A.load();eq(A.count().shopify_articles,5,'a new daily Shopify copy is read');
  A.run("_plib.f.q='orbit';_plib.f.season='summer'");await Promise.all([A.load('all'),A.load('all')]);
  c=A.count();ok(c.articles===4&&c.trim_templates===2,'Refresh reads the lists once, even when pressed twice');eq(A.run('[_plib.f.q,_plib.f.season]'),['orbit','summer'],'and keeps the search and filters');

  s.section('Failed reads');
  A.bad.add('trim_templates');A.bad.add('articles');await A.load('all');
  ok(!!A.M().by.get('GP001').trims&&!!A.M().by.get('GO001'),'the saved copy stays when a read fails');
  ok(/Could not load products, trims\./.test(A.el('plib-err').innerHTML),'and the page names what failed');
  A.bad.clear();A.count();await A.load('failed');c=A.count();
  eq(Object.keys(c).sort(),['articles','trim_templates'],'Try again reads only what failed');eq(A.el('plib-err').innerHTML,'','and the message goes');
  B=app();B.bad.add('trim_templates');B.bad.add('shopify_inventory_snapshots');B.bad.add('shopify_articles');await B.load();
  const g=B.M().by.get('GP001');eq([g.ok.trims,g.ok.pic,g.ok.bars,g.pieces],[null,null,null,null],'what never loaded is not known, never missing or 0');
  B=app({offline:true});await B.load();ok(!B.run('_plibD.art'),'an answer from the offline cache is not taken as the whole list');

  s.section('Who, and no writes');
  const see=u=>app({session:{u,role:'owner',title:'x'}}).run('plibCanSee()');
  eq(['afnan','ammar','mustafa','uzaib','raees'].map(see),[true,true,true,false,false],'only the three');
  B=app({session:{u:'uzaib',role:'worker',title:'x'}});B.run("(m=>{plibRenderPage(m);globalThis.__m=m.innerHTML})({})");ok(/is for Afnan, Ammar and Mustafa/.test(B.ctx.__m)&&!B.reads.length,'anyone else gets a line, and nothing is read');
  eq([A.state.writes.length,A.state.activity.length,A.state.fetches.length],[0,0,0],'nothing is written or logged');
  const src=require('fs').readFileSync(__dirname+'/../js/product-library.js','utf8');
  ok(!/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction|fsSet|fsAdd|fsDelete|logActivity|fetch)\s*\(/.test(src),'the file has no write call');
  const p=h=>A.run(`_plibParse(${JSON.stringify(h)})`);
  eq([p('#po=PO-1'),p('#library2'),p('#library/%E0%A4%A').tab,p('#library/p').tab,p('#library/p/gp001/M'),p('#library/web/Tops/Plain%20tees')],
    [null,null,'products','products',{tab:'p',a:['GP001','M']},{tab:'web',a:['Tops','Plain tees']}],'links');
  return s;
};
