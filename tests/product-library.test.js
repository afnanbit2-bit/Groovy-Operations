/* js/product-library.js: counting, codes used for two products, what is taken from a PO, barcodes, reads, failed reads, access, escaping, no writes.
   js/product-library-new.js: codes, new products, colours, several at once, tags and filters.
   js/product-library-edit.js: drafts, saving, conflicts, approving, making time, seasons, what is never written. */
'use strict';
const {loadApp,suite}=require('./harness');

const today=new Date(Date.now()+5*3600000).toISOString().slice(0,10);
const v=(id,sku,barcode,extra)=>Object.assign({variant_id:id,product_id:sku.split('-')[0],sku,barcode,price:2490},extra);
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
  trim_templates:{t1:{productCode:'GP001',productName:'Orbit Lantern Tee',items:[{itemCode:'L1',itemName:'Main label',qtyPerPiece:1,pricePerUnit:5}]},t2:{productCode:'GS010',productName:'Diesel Ice Shirt',items:[{itemCode:'L1',itemName:'Main label',qtyPerPiece:1,pricePerUnit:5}]}},
  shopify_sync_meta:{articles_rollup:{last_success_at:{toMillis:()=>1000},unkeyed_products:[{product_id:'71',title:'Kinder Baby Tee',status:'active',product_type:'Baby Tee',image_url:'',variant_ids:['91']}]}},
  shopify_inventory_snapshots:{[today]:{items:{1:{available:10,variant_id:'1',sku:'GP001-S'},2:{available:-3,variant_id:'2',sku:'GP001-M'},3:{available:5,variant_id:'3',sku:'GP001-XXL'},4:{available:7,variant_id:'4',sku:'gs010-m'},5:{available:20,variant_id:'91',sku:'TOPS-1-S'},6:{available:4,variant_id:'99',sku:'ZZZ-1'}}}},
  store_items:{L1:{code:'L1',name:'Main label',unit:'pcs',balance:40}},settings:{},tac_categories:{GSW:{prefix:'GSW',nextNumber:1}},pos:{},products:{},
  shopify_article_summary:{all:{articles:[{code:'GS010',t:'x',c:'Green',u28:50},{code:'GP001',t:'x',c:'Slate',u28:9}]}}
};}
// Firestore refuses undefined and a list inside a list.
const assertSafe=(v,inList)=>{if(v===undefined)throw new Error('undefined value');if(Array.isArray(v)){if(inList)throw new Error('nested list');v.forEach(x=>assertSafe(x,true));}else if(v&&typeof v==='object')Object.values(v).forEach(x=>assertSafe(x));};
const POS=[
  {id:'PO-1',ts:1,code:'GP001',name:'Orbit Lantern Tee',fabric:'Old Jersey',qty:10,jobCopies:{printing:true}},
  {id:'PO-2',ts:2,code:'gp001 ',name:'Orbit Lantern Tee',fabric:'New Jersey',qty:20,jobCopies:{printing:true,washing:true},currentStage:'cutting'},
  {id:'PO-3',ts:3,code:'GP001',name:'Orbit Lantern Tee',fabric:'Cancelled cloth',qty:20,poStatus:'cancelled',jobCopies:{}},
  {id:'PO-4',ts:4,code:'GS010',name:'Diesel Ice Shirt',fabric:'Denim 8oz',qty:20,jobCopies:{washing:true}},
  {id:'PO-5',ts:5,code:'GO001',name:'Meadow Jacket',fabric:'Fleece',qty:20}];
function app(o){
  o=o||{};
  const S=o.store||store(),reads=[],bad=new Set(),box={cache:o.cache||null},tx=[],ls=o.ls||{};
  const clone=x=>JSON.parse(JSON.stringify(x));
  const read=(name,rows)=>{if(bad.has(name))throw Object.assign(new Error('x'),{code:'unavailable'});reads.push(...(rows.length?rows:[0]).map(()=>name));return rows;};
  const A=loadApp({files:['js/ph-core.js','js/por-core.js','js/trims.js','js/product-library.js','js/product-library-edit.js','js/product-library-new.js','js/product-library-trims.js','js/product-library-load.js','js/product-library-fill.js'],session:o.session,currentPage:'library',globals:{localStorage:{getItem:k=>k in ls?ls[k]:null,setItem:(k,x)=>{ls[k]=String(x);}},
    runTransaction:async(d,fn)=>{
      if(box.fail)throw box.fail;
      const w=[],r=await fn({get:async x=>{const y=S[x.n][x.id];return{exists:()=>!!y,data:()=>clone(y)};},set:(x,v)=>w.push(['set',x,v]),update:(x,v)=>w.push(['update',x,v])});
      if(box.slow)await box.slow;
      w.forEach(([op,x,v])=>{assertSafe(v);const y=op==='set'?{}:S[x.n][x.id];if(!y)throw new Error('no document');S[x.n][x.id]=Object.assign(y,clone(v));tx.push({op,at:x.n+'/'+x.id,v});});const l=box.lost;box.lost='';if(l==='again')return A.ctx.runTransaction(d,fn);if(l)throw new Error('net');   // saved, but the answer never came: the SDK runs it again, or gives up
      return r;},
    allPOs:o.pos||POS,_posLoadAt:1,_posLoadFailed:[],
    collection:(d,n)=>({n}),query:(c,w)=>({n:c.n,w}),where:(f,op,val)=>({f,op,val}),doc:(d,n,id)=>({n,id}),
    getDocs:async q=>({metadata:{fromCache:!!o.offline},docs:read(q.n,Object.entries(S[q.n]).filter(e=>!q.w||(q.w.op==='=='?e[1][q.w.f]===q.w.val:e[1][q.w.f]>q.w.val))).map(([id,d])=>({id,data:()=>d}))}),
    getDoc:async r=>{read(r.n,[1]);const d=S[r.n][r.id];return{metadata:{},exists:()=>!!d,data:()=>d};}}});
  A.run("globalThis.__all=c=>_plibGrps(c==='new').map(([k])=>{const was=_plib.r;_plib.r={tab:c==='new'?'new':'p',a:c==='new'?[k]:[c,k]};try{return _plibProduct(_plibModel(),c,k);}finally{_plib.r=was;}}).join('')");   // every group of a product
  A.ctx.history={replaceState:(a,b,h)=>{A.ctx.location.hash=h;},pushState:(a,b,h)=>{A.ctx.location.hash=h;}};A.ctx._productsLoaded=true;
  A.ctx.window.siCache={get:async()=>box.cache&&{value:JSON.parse(JSON.stringify(box.cache))},put:(k,val)=>{box.cache=val;}};
  A.ctx.getProductCatalog=()=>[{code:'GS010',name:'Diesel Ice Shirt'}];
  return Object.assign(A,{S,reads,bad,box,tx,ls,load:f=>A.run(`_plibLoad(${JSON.stringify(f||'')})`),M:()=>A.run('_plibModel()'),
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
  eq([A.run("_plibSea(_plibModel().by.get('GP001'))"),A.run("_plibSea(_plibModel().by.get('GS010'))")],['Old mark: Summer','Not marked yet'],'the old season mark is still readable');
  const web=A.run('_plibWeb(_plibModel())');
  ok(/Retired/.test(web)&&/Winter tops/.test(web)&&/href="&#35;library&#47;web&#47;Tops&#47;Baby%20tees"|href="#library\/web\/Tops\/Baby%20tees"/.test(web),'the web lists each category and links each sub-category');
  eq([...web.matchAll(/Total<\/th><td class="n"><a [^>]*>(\d+)/g)].reduce((n,m)=>n+Number(m[1]),0),8,'the category totals add up to every product');

  s.section('One code, two products');
  ok(!it('GP001').two,'a small change in the name is the same product');
  ok(!!it('GS010').two,'"Green Check" and "Diesel Ice" under GS010 is shown');
  const same=(a,b)=>A.run(`_plibSame(${JSON.stringify(a)},${JSON.stringify(b)})`);
  ok(!same('Aim Shorts Heather Grey','Aim Shorts Arctyc White')&&!same('Fugazi Shirt','Los Santos Shirt')&&!same('Black Orbit Tee','Black Lantern Tee'),'different products are told apart');
  ok(same('GRVY Orbit Tee','Groovy Orbit T-Shirt'),'GRVY and Groovy are the same word');

  s.section('From the PO');
  eq([it('GP001').po.id,it('GP001').po.fab,it('GP001').po.work],['PO-2','New Jersey',{printing:{vendor:'Asghar Printing'},dye:{vendor:'Febknit'}}],'the newest PO that is not cancelled');
  ok(!it('GS010').po.id&&it('GS010').po.other.id==='PO-4','nothing is taken from a PO for the other product under the code');
  eq(it('GO001').po.work,null,'a PO that says nothing about extra work gives no answer');
  ok(it('GP001').miss.includes('fab'),'a fabric from a PO still counts as missing until approved');
  ok(!it('GP001').miss.includes('trims')&&it('GS010').miss.includes('trims'),'trims saved for the other product do not count');
  eq(it('GB009').miss,[],'a retired product is not on the missing list');

  {  // two names under one code: the library says one colour, Shopify another
    const shopIs=n=>({status:'active',size_axis:'alpha',image_url:'',product_titles:[n],sizes_seen:['S'],variants:{}}),po=(id,name,more)=>Object.assign({id,ts:Number(id.slice(3)),code:'GST062',name,fabric:'F'+id,qty:9},more);
    const two=async(lib,shop,pos,log)=>{const st=store();if(lib)st.articles.GST062=Object.assign({code:'GST062',name:lib,active:true,updatedAt:'2026-01-01T00:00:00.000Z'},log?{log:[{f:'name',from:log,to:lib,by:'afnan',at:'2026-02-01T00:00:00.000Z'}]}:{});if(shop)Object.values(st).forEach(t=>{if(t.GP001&&t.GP001.product_titles)t.GST062=shopIs(shop);});
      const X=app({store:st,pos:[...POS,...pos]});await X.load();const i=X.M().by.get('GST062');return[i.mine.map(p=>p.id),i.others.map(p=>p.id),i.po.id||null];};
    const L='Live in Pants | Heather Grey',W='Live in Pants | Arctyc White',l=[po('PO-11',W),po('PO-12',L),po('PO-13','Something Else',{flow:2,sheetVersion:1})];
    eq(await two(L,W,l),[['PO-13','PO-11'],['PO-12'],'PO-13'],'the name in Shopify decides, and a PO of New PO always belongs');
    eq(await two(L,'',l),[['PO-13','PO-12'],['PO-11'],'PO-13'],'without a name in Shopify the library name decides');
    eq(await two(W,W,l),[['PO-13','PO-11'],['PO-12'],'PO-13'],'one name: as before');
    eq(await two(W,W,l,L),[['PO-13','PO-12','PO-11'],[],'PO-13'],'renamed in the library to the name in Shopify: the POs with the old name still belong');
    eq(await two(L,W,l,'Meadow Jacket'),[['PO-13','PO-11'],['PO-12'],'PO-13'],'a rename that has nothing to do with the name in Shopify changes nothing');
    eq(await two(L,W,[po('PO-12',L)]),[[],['PO-12'],null],'nothing is learnt from a PO with another name');
  }

  const cutPos=[...POS,{id:'PO-6',ts:6,code:'GP001',name:'Orbit Lantern Tee',qty:50,currentStage:'printing',cutAt:'2026-12-01',cutQty:{S:20,M:24}}];
  const C=app({pos:cutPos});await C.load();const open=C.run("__all('GP001')");
  ok(/#po=PO-2"/.test(open)&&!/PO-3/.test(open),'a cancelled PO is not an open PO');
  ok(/44 pieces/.test(open)&&/20 pieces/.test(open)&&!/50 pieces/.test(open),'an open PO shows the cut pieces once it is cut, the ordered ones before');

  s.section('Barcodes');
  const bar=(c,z)=>A.run(`(()=>{const M=_plibModel();return _plibBar1(M.by.get('${c}'),'${z}',M.bars).text;})()`);
  eq([bar('GP001','S'),bar('GP001','M'),bar('GH001','M'),bar('GP050','32')],['From Shopify','Used twice, also 2XL','Missing','Not known yet'],'the four states');
  eq(it('GP050').ok.bars,null,'before the first new daily copy barcodes are not known, not missing');
  const find=q=>A.run(`_plib.f.q=${JSON.stringify(q)};_plibFind(_plibModel()).L.map(i=>i.id)`);
  eq(find('444'),['GS010'],'search by barcode');
  eq(find('diesel'),['GS010'],'search finds the second name too');
  eq(find('new jersey'),['GP001'],'search by fabric');
  const enter=q=>{A.ctx.location.hash='';A.run(`_plibEnter({value:${JSON.stringify(q)},select(){}})`);return A.ctx.location.hash;};
  eq([enter('444'),enter('222'),enter('gp001')],['#library/p/GS010/M','','#library/p/GP001'],'a scan opens the product and size; a barcode used twice opens nothing');
  A.run("_plib.f.q='222'");ok(/on 2 sizes: GP001 M, GP001 2XL/.test(A.run('_plibProducts(_plibModel())')),'and says where it is used');
  A.run("_plib.f.q=''");eq(A.run('_plibFind(_plibModel()).L.map(i=>i.id)').slice(0,2),['GS010','GP001'],'best sellers first');

  s.section('Escaping');
  const html=A.run("_plibProducts(_plibModel())+__all('GH001')+__all('GS010')+__all('<b>x</b>')+_plibWeb(_plibModel(),'<b>x</b>')+_plibColours(_plibModel(),_plibModel().by.get('GH001'))");
  ok(!/<img src=x/.test(html)&&!/<b>x<\/b>/.test(html)&&!/javascript:/.test(html),'names, links and pictures cannot carry code');
  eq(A.run("['http://a.b/c.jpg','https://a.b/\"x','data:x'].map(u=>_plibImg(u,1))"),['','',''],'only clean https pictures');

  s.section('Reads');
  eq(A.count(),{articles:5,settings:2,inventory_article_meta:1,shopify_sync_meta:1,shopify_inventory_snapshots:1,shopify_article_summary:1,trim_templates:2,shopify_articles:5},'the first open reads each list once');
  await A.load();eq(A.count(),{},'opening again within 5 minutes reads nothing');
  await later(A,20*60000);await A.load();
  eq(A.count(),{articles:1,inventory_article_meta:1,shopify_sync_meta:1,trim_templates:1},'a later open costs 4 reads');
  A.S.articles.GP001.updatedAt=new Date().toISOString();A.S.articles.GP001.name='Orbit Lantern Two';await later(A,20*60000);await A.load();
  eq(A.count().articles,1,'only the changed product is read');eq(A.M().by.get('GP001').a.name,'Orbit Lantern Two','and it shows');
  let B=app({cache:A.box.cache});B.run('0');await B.load();
  eq(B.count(),{articles:1,inventory_article_meta:1,shopify_sync_meta:1,trim_templates:1},'a new tab starts from the copy on the device');eq(B.M().items.length,8,'with every product');
  delete A.S.articles.GB009;await later(A,13*3600000);await A.load();
  let c=A.count();ok(c.articles===4&&c.trim_templates===2&&!c.shopify_articles,'after 12 hours all is read again, but not the Shopify copy if it has not moved');
  ok(!A.M().by.has('GB009'),'and a deleted product goes');
  A.S.shopify_sync_meta.articles_rollup.last_success_at={toMillis:()=>2000};await later(A,20*60000);await A.load();eq(A.count().shopify_articles,5,'a new daily Shopify copy is read');
  A.run("_plib.f.q='orbit';_plib.f.t={season:['summer']}");await Promise.all([A.load('all'),A.load('all')]);
  c=A.count();ok(c.articles===4&&c.trim_templates===2,'Refresh reads the lists once, even when pressed twice');eq(A.run('[_plib.f.q,_plib.f.t.season[0]]'),['orbit','summer'],'and keeps the search and filters');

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
  eq(['afnan','ammar','mustafa','uzaib','raees'].map(see),[true,true,true,false,true],'the three, and Raees for the trims');
  const seeQa=(u,isQa)=>{const a=app({session:{u,role:'owner',title:'x'}});a.run('globalThis.qaCanLook=()=>'+isQa);return [a.run('plibCanSee()'),a.run('plibCanEdit()'),a.run('plibCanTrim()')];};
  eq([seeQa('claude',true),seeQa('uzaib',false)],[[true,false,false],[false,false,false]],'the test login (shared qaCanLook) looks, and cannot change anything, not even trims');
  B=app({session:{u:'uzaib',role:'worker',title:'x'}});B.run("(m=>{plibRenderPage(m);globalThis.__m=m.innerHTML})({})");ok(/is for Afnan, Ammar and Mustafa/.test(B.ctx.__m)&&!B.reads.length,'anyone else gets a line, and nothing is read');
  eq([A.tx.length+A.state.writes.length,A.state.activity.length,A.state.fetches.length],[0,0,0],'nothing is written or logged');
  const src=require('fs').readFileSync(__dirname+'/../js/product-library.js','utf8');
  ok(!/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction|fsSet|fsAdd|fsDelete|logActivity|fetch)\s*\(/.test(src),'the file has no write call');
  const p=h=>A.run(`_plibParse(${JSON.stringify(h)})`);
  eq([p('#po=PO-1'),p('#library2'),p('#library/%E0%A4%A').tab,p('#library/p').tab,p('#library/p/gp001/M'),p('#library/web/Tops/Plain%20tees')],
    [null,null,'products','products',{tab:'p',a:['GP001','M']},{tab:'web',a:['Tops','Plain tees'],by:''}],'links');

  /* ── part 2: changing and approving ── */
  const J=JSON.stringify,has=(a,b,m)=>ok(J(b).slice(1,-1).split('||').every(x=>J(a).includes(x)),m);
  const set=(X,c,f,v)=>X.run(`_plibSet(_plibModel().by.get(${J(c)}),${J(f)},${J(v)})`),save=async(X,c,a,all)=>{const r=await X.run(`plibSave(${J(c)},${!!a},${!!all})`);if(r.ok)delete r.codes;return r;},view=(X,c)=>X.run(`_plibView(_plibModel().by.get(${J(c)}))`);
  const draft=X=>X.run('_plibDrafts()'),make=async o=>{const X=app(o);await X.load();return X;};

  s.section('Draft and save');
  A=await make();
  set(A,'GP001','colour','Slate blue');set(A,'GP001','leadDays',21);
  B=await make({ls:A.ls});eq(draft(B),{GP001:{colour:{b:null,v:'Slate blue'},leadDays:{b:null,v:21}}},'what is typed survives a reload');
  B=await make({ls:A.ls,session:{u:'ammar',role:'owner'}});eq(draft(B),{},'and is only for the person who typed it');
  set(A,'GP001','leadDays',null);eq(Object.keys(draft(A).GP001),['colour'],'typing the old value again is no change');
  set(A,'GP001','leadDays',21);const before=J(A.S);eq(await save(A,'GP001'),{ok:true},'saved');
  let w=A.tx[0];eq([A.tx.length,w.op,w.at,Object.keys(w.v).sort()],[1,'update','articles/GP001',['colour','leadDays','log','updatedAt','updatedBy']],'only what changed is written, with the log and the time');
  eq(w.v.log.map(l=>[l.by,l.f,l.from,l.to]),[['afnan','colour','empty','Slate blue'],['afnan','leadDays','empty','21 days']],'one line in the log for each change');
  ok(typeof w.v.updatedAt==='string'&&w.v.updatedAt===w.v.log[0].at&&w.v.updatedBy==='afnan','the time is ISO text, like on every other record');
  eq([draft(A),A.M().by.get('GP001').colour,A.box.cache.art.GP001.leadDays],[{},'Slate blue',21],'the draft goes; the list and the device copy have it without a reload');
  A.count();eq(await save(A,'GP001'),{ok:true},'a save with nothing changed');eq([A.tx.length,A.count()],[1,{}],'writes nothing and reads no list');
  eq(J(Object.assign({},A.S,{articles:0})),J(Object.assign(JSON.parse(before),{articles:0})),'nothing else is touched');

  s.section('Someone else changed it');
  A=await make();set(A,'GP001','name','Orbit Tee');set(A,'GP001','colour','Red');
  A.S.articles.GP001=Object.assign(A.S.articles.GP001,{name:'Orbit Lantern Two',updatedBy:'ammar'});
  let r=await save(A,'GP001');eq(r,{clash:[{f:'name',mine:'Orbit Tee',theirs:'Orbit Lantern Two',by:'ammar'}]},'the same detail: both values are given back');
  eq([A.tx.length,draft(A).GP001.name.v,draft(A).GP001.colour.v],[0,'Orbit Tee','Red'],'nothing is saved and the draft stays');
  A.run(`_plib.r={tab:'p',a:['GP001']};_plib.msg={code:'GP001',clash:${J(r.clash)}};_plibBar()`);ok(/Ammar changed "Name"/.test(A.el('plib-save-t').innerHTML)&&A.el('plib-sv').disabled,'the bar shows both, and Save waits for an answer');
  await A.run("_plibDo('mine','0')");eq([await save(A,'GP001'),A.S.articles.GP001.name],[{ok:true},'Orbit Tee'],'"Use mine" then saves it');
  A=await make();set(A,'GP001','colour','Red');A.S.articles.GP001.name='Orbit Lantern Two';
  eq([await save(A,'GP001'),A.S.articles.GP001.name,A.S.articles.GP001.colour],[{ok:true},'Orbit Lantern Two','Red'],'a different detail: both changes are kept');
  A=await make();set(A,'GP001','work',{printing:{vendor:'X'},dye:{vendor:'Y'}});A.S.articles.GP001.work={dye:{vendor:'Y'},printing:{vendor:'X'}};eq(await save(A,'GP001'),{ok:true},'the same value saved by two people is not a conflict');

  s.section('Double press, no connection, refused');
  A=await make();set(A,'GP001','colour','Red');let go;A.box.slow=new Promise(x=>{go=x;});
  const p1=save(A,'GP001'),p2=save(A,'GP001');set(A,'GP001','leadDays',9);go();
  eq([await p1,(await p2).err,A.tx.length,A.S.articles.GP001.log.length],[{ok:true},'It is already being saved.',1,1],'two presses save once');
  eq(Object.keys(draft(A).GP001),['leadDays'],'what is typed while it saves stays a draft');
  A.ctx.navigator.onLine=false;ok(/No connection/.test((await save(A,'GP001')).err)&&draft(A).GP001,'no connection: said, and the draft stays');A.ctx.navigator.onLine=true;
  A.box.fail=Object.assign(new Error('x'),{code:'permission-denied'});ok(/did not allow/.test((await save(A,'GP001')).err)&&draft(A).GP001,'refused: said, and the draft stays');
  A.box.fail=new Error('net');ok(/could not be saved/.test((await save(A,'GP001')).err)&&draft(A).GP001&&!A.run('_plibBusy.size'),'a failure: said, the draft stays, and it can be tried again');
  A.box.fail=null;set(A,'GP001','name','  ');r=await save(A,'GP001');eq([r,A.S.articles.GP001.name,A.S.articles.GP001.leadDays,Object.keys(draft(A).GP001)],[{ok:true,left:{name:'A product needs a name.'}},'Orbit Lantern Tee',9,['name']],'an empty name is not saved, the rest is');

  s.section('A product that was only on Shopify');
  A=await make();set(A,'GSW001','fabricTypes',['Wool ','','Wool']);await save(A,'GSW001');let n=A.S.articles.GSW001;
  eq([n.code,n.category,n.name,n.brand,n.active,'patternId' in n,'needsPattern' in n,n.source,n.createdBy],['GSW001','GSW','Comet Knit','groovy',true,false,false,'library','afnan'],'it gets a full record, under the exact code');
  eq([n.fabricTypes,n.log.map(l=>l.f)],[['Wool'],['new','fabricTypes']],'with what was typed');
  eq([A.S.tac_categories.GSW.nextNumber,A.M().by.get('GSW001').a.name],[2,'Comet Knit'],'and the next new code will not be this one');
  set(A,'shopify-71','colour','Red');ok(/needs a code first/.test((await save(A,'shopify-71')).err),'a product with no code cannot be saved');
  A.ctx.poAsk=async m=>{A.ask=m;return null;};A.run("_plib.r={tab:'p',a:['GS010']}");set(A,'GS010','colour','Red');const c0=A.tx.length;await A.run('_plibSaveNow(false)');
  ok(/Two names use the code GS010/.test(A.ask)&&A.tx.length===c0&&draft(A).GS010,'a code used for two products asks first, and No saves nothing');

  s.section('Approving');
  A=await make();eq([view(A,'GP001').fabricTypes,view(A,'GP001').sug.fabricTypes,A.S.articles.GP001.fabricTypes],[['New Jersey'],'PO-2',undefined],'a suggestion is shown, not saved');
  eq(await save(A,'GP001',true),{ok:true},'approved');w=A.S.articles.GP001;
  eq([w.fabricTypes,w.work,w.approved.by,A.run("plibApproved(_plibD.art.GP001)")],[['New Jersey'],{printing:{vendor:'Asghar Printing'},dye:{vendor:'Febknit'}},'afnan',true],'the shown fabric type and extra work are now real');
  set(A,'GP001','name','Orbit Lantern Tee II');await save(A,'GP001');ok(A.S.articles.GP001.approved.by==='afnan','a later change keeps the approval');
  set(A,'GP001','fabricTypes',[]);await save(A,'GP001');eq([A.S.articles.GP001.approved,A.S.articles.GP001.log.pop().to],[null,'Not approved'],'removing the fabric type takes the approval away');
  A=await make();set(A,'GP001','work',{printing:{vendor:'Asghar Printing'}});await save(A,'GP001',true);eq(Object.keys(A.S.articles.GP001.work),['printing'],'garment dye from an old washing copy can be unticked');
  r=await save(A,'GO001',true);ok(/a picture/.test(r.err)&&/extra work/.test(r.err)&&!/fabric/.test(r.err)&&!A.S.articles.GO001.approved,'without a picture or an answer on extra work it is not approved');
  r=await save(A,'GS010',true);ok(/a fabric type/.test(r.err)&&!A.S.articles.GS010.fabricTypes,'nothing is taken from the other product under the code');
  A=await make();A.S.articles.GP001.fabricTypes=['Typed by Ammar'];r=await save(A,'GP001',true);eq([r.clash&&r.clash[0].f,A.S.articles.GP001.fabricTypes],['fabricTypes',['Typed by Ammar']],'a suggestion never replaces a value someone saved meanwhile');
  A=await make();A.run("_plib.tick.add('GP001')");await A.run("plibApproveMany(['GP001','GO001'])");
  eq([!!A.S.articles.GP001.approved,A.run('_plib.failed.length'),/Meadow Jacket \(GO001\)/.test(A.run('_plib.failed[0]'))],[true,1,true],'several together: the one that fails is named, the others are approved');
  let h=A.run('_plibApprove(_plibModel())');ok(!/data-v="GP001"/.test(h)&&/GO001/.test(h)&&!/GB009/.test(h)&&!/data-k="ok" data-v="GS010"/.test(h),'the list has what is waiting, without retired ones');

  s.section('Who, and what is never written');
  B=await make();B.run("session={u:'uzaib',role:'worker'}");ok(/Only Afnan/.test((await save(B,'GP001')).err)&&!B.tx.length,'nobody else can save');
  A=await make();for(const [f,x] of Object.entries({name:'N',colour:'C',hex:'#112233',group:'Tops',kind:'Shirts',seasons:['winter'],fabricTypes:['F'],work:{},images:['https://a.b/c.jpg'],sizeChart:{img:'',rows:[{m:'Chest',v:{S:'20'}},{m:'',v:{}}]},leadDays:4,active:false}))set(A,'GP001',f,x);
  await save(A,'GP001');w=A.tx[0].v;ok(!('code' in w)&&!('category' in w)&&w.kind==='Shirts'&&w.active===false,'code and category are never written; group and kind are');
  eq(w.sizeChart,{img:'',rows:[{m:'Chest',v:{S:'20'}}]},'the size chart has no empty rows');eq(A.tx.map(x=>x.at),['articles/GP001'],'and no PO is written');
  const ed=require('fs').readFileSync(__dirname+'/../js/product-library-edit.js','utf8');ok(!/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch|fetch)\s*\(|inventory_article_meta'|'pos'\)/.test(ed.replace(/\/\*[\s\S]*?\*\//g,'')),'every write goes through a transaction');
  const X='"><img src=x onerror=1>';A=await make();for(const f of ['name','colour'])set(A,'GP001',f,X);set(A,'GP001','fabricTypes',[X]);set(A,'GP001','work',{printing:{vendor:X}});set(A,'GP001','images',[X,'javascript:1']);set(A,'GP001','sizeChart',{img:X,rows:[{m:X,v:{S:X}}]});set(A,'GP001','group',X);set(A,'GP001','kind',X);A.S.trim_templates.t1=Object.assign(A.S.trim_templates.t1,{productName:X,log:[{at:'2026',by:X,f:'trims',from:X,to:X}]});await A.load('all');A.run(`_plibD.items={at:Date.now(),list:[{code:'L1',name:${J(X)},unit:${J(X)},balance:1}]}`);set(A,'GP001','trims',[{itemCode:'L1',itemName:X,qtyPerPiece:1,pricePerUnit:1,bySize:{[X]:{itemCode:X,itemName:X,pricePerUnit:2}}}]);
  const pages="__all('GP001')+_plibApprove(_plibModel())+_plibChanges(_plibModel())+_plibTime(_plibModel())+_plibProducts(_plibModel())+_plibSeasonsTab()+__all('new')+_plibTagsTab(_plibModel())+_plibTrimsTab(_plibModel(),'L1')+_plibTrimPage(_plibModel(),'GP001')";
  h=A.run(pages);await save(A,'GP001');h+=A.run(pages);A.run(`_plib.r={tab:'p',a:['GP001']};_plib.msg={code:'GP001',err:${J(X)},clash:[{f:'name',mine:${J(X)},theirs:${J(X)},by:${J(X)}}]};_plib.failed=[${J(X)}];_plib.sErr=${J(X)};_plibD.art.GP001.approved={by:${J(X)},at:'x'}`);A.run("_plibSet(_plibModel().by.get('GP001'),'colour','z');_plibBar()");
  h+=A.el('plib-save-t').innerHTML+A.run(pages);ok(h.length>20000&&!/<img src=x/.test(h)&&!/javascript:/.test(h),'nothing typed can carry code, on any page');

  s.section('Making time');
  const D=86400000,fin=(id,start,days,o)=>Object.assign({id,ts:start,code:'GP001',name:'Orbit Lantern Tee',flow:2,qty:1,currentStage:'completed',releasedAt:start*D+1e12,stages:{qc:{doneAt:new Date(start*D+1e12+days*D).toISOString()}},jobCopies:{printing:true}},o);
  const lead=async(pos,l)=>{const Y=await make({pos});if(l)set(Y,'GP001','leadDays',l);return Y.run("(()=>{const it=_plibModel().by.get('GP001'),l=_plibLead(it,_plibView(it));return[l.days,l.from];})()");};
  const three=[fin('PO-11',1,10),fin('PO-12',2,20),fin('PO-13',3,30)];
  eq(await lead(three),[20,'Last 3 finished POs'],'the average of the last 3');eq(await lead([fin('PO-9',0,1),...three]),[20,'Last 3 finished POs'],'an older one is left out');
  eq(await lead(three,33),[33,'Typed on the product'],'days typed on the product win');
  eq([await lead(three.slice(1)),await lead([...three.slice(1),fin('PO-14',4,90,{name:'Diesel Ice Shirt'})]),await lead([...three.slice(1),fin('PO-14',4,90,{flow:1})]),await lead([])],[[13,'The rule'],[13,'The rule'],[13,'The rule'],[10,'The rule']],'fewer than 3 of this product: the rule');
  eq(await lead([fin('PO-15',5,99,{poType:'sample'}),...three]),[20,'Last 3 finished POs'],'a sample is not one of them');
  {const Y=await make({pos:[fin('PO-15',5,99,{poType:'sample',fabric:'Sample cloth',ts:9e15}),...three.map(p=>Object.assign({fabric:'Jersey 220'},p))]});eq(Y.run("_plibModel().by.get('GP001').po.id"),'PO-13','and it suggests no fabric and no extra work');}
  A=await make();set(A,'GP001','work',{printing:{vendor:'a'},embroidery:{vendor:'b'},dye:{vendor:'c'}});eq(A.run("_plibLead(_plibModel().by.get('GP001'),_plibView(_plibModel().by.get('GP001'))).days"),20,'10 days, 3 for printing, 3 for embroidery, 4 for garment dye');

  s.section('Seasons');
  const sea=(Y,t)=>Y.run(`(()=>{const x=_plibSeasonAt(Date.parse(${J(t)})),n=x.next();return[x.name,x.from,x.to,n.name];})()`);
  eq(sea(A,'2027-01-31T18:59:00Z'),['Winter 2026/27','2026-11-01','2027-01-31','Spring 2027'],'31 January, 11:59 pm in Pakistan');
  eq(sea(A,'2027-01-31T19:00:00Z'),['Spring 2027','2027-02-01','2027-04-30','Summer 2027'],'one minute later it is 1 February');
  eq([sea(A,'2026-10-31T20:00:00Z')[0],sea(A,'2026-12-31T20:00:00Z')[0],sea(A,'2026-09-15T00:00:00Z').slice(1,4)],['Winter 2026/27','Winter 2026/27',['2026-09-01','2026-10-31','Winter 2026/27']],'the name across the new year');
  set(A,'GO001','seasons',['winter','spring','summer','autumn']);await save(A,'GO001');set(A,'GP001','seasons',['winter']);await save(A,'GP001');
  const inn=k=>A.run(`_plibModel().items.filter(i=>i.f.season.includes(${J(k)})).map(i=>i.id)`);
  eq([inn('winter'),inn('all'),inn('-').length,A.run("_plibSea(_plibModel().by.get('GP001'))")],[['GO001','GP001'],['GO001'],6,'Winter'],'all four is all year, and counts in each season; the old mark goes');
  ok(!A.M().by.get('GP001').miss.includes('season')&&A.M().by.get('GS010').miss.includes('season'),'no season is a missing detail');
  A.run("_plib.sf=_plibSeasonForm();_plib.sf[3].name='Cold';_plib.sf[3].d='15'");await A.run('_plibSaveSeasons()');
  eq([A.S.settings.product_seasons.list[3],A.S.settings.product_seasons.updatedBy,sea(A,'2026-11-14T00:00:00Z')[0],sea(A,'2026-11-15T00:00:00Z')[0]],[{id:'winter',name:'Cold',start:'11-15'},'afnan','Autumn 2026','Cold 2026/27'],'a new name and start date; the season before ends the day before');
  const bad=(i,f,x)=>A.run(`(()=>{const f=_plibSeasonForm();f[${i}][${J(f)}]=${J(x)};return typeof _plibSeasonList(f);})()`);
  eq([bad(0,'name',''),bad(1,'name','spring'),bad(0,'d','30'),bad(0,'d','x'),bad(1,'m','02'),bad(1,'m','12'),bad(3,'m','01')],['string','string','string','string','string','string','object'],'an empty or used name, a wrong date and a wrong order are refused; a start in January is fine');
  A.S.settings.product_seasons.updatedAt='other';A.run("_plib.sf=_plibSeasonForm()");await A.run('_plibSaveSeasons()');ok(/meanwhile/.test(A.run('_plib.sErr'))&&A.run('!!_plib.sf'),'someone else changed them meanwhile: nothing is saved, what is typed stays');
  B=await make({session:{u:'mustafa',role:'manager'}});await B.run('_plibSaveSeasons()');ok(/Only Afnan and Ammar/.test(B.run('_plib.sErr'))&&!B.tx.length&&!/data-k="seasons"/.test(B.run('_plibSeasonsTab()')),'Mustafa cannot change them');

  /* ── part 3: codes, new products, colours, several at once, tags and filters ── */
  const nx=(X,p)=>X.run(`plibNextCode(${J(p)}).code`),nset=(X,f,v)=>X.run(`_plibSet(_plibNewIt(),${J(f)},${J(v)})`);
  const start=(X,o)=>Object.entries(Object.assign({name:'Night Shirt',group:'Tops',kind:'Shirts',sizes:['M','S']},o)).forEach(([f,v])=>nset(X,f,v)),create=(X,a)=>X.run(`plibCreate(${!!a})`);

  s.section('The products for other sections');
  A=app();const pa=()=>A.run('plibArticles()'),aL=()=>A.run('plibArticlesLoad()');eq(pa(),{state:'loading',list:null,old:false},'nothing is read before it is asked for');
  await aL();eq([pa().state,pa().list.length,A.count()],['ok',5,{articles:5}],'only the products are read');
  await aL();c=A.count();ok((c.articles||0)<5&&Object.keys(c).length===1,'the second time only what changed');
  await A.load();c=A.count();ok(c.shopify_articles&&(c.articles||0)<5,'the library then reads the rest, and not all products again');
  B=app({cache:A.box.cache});B.bad.add('articles');await B.run('plibArticlesLoad()');eq([B.run('plibArticles().state'),B.run('plibArticles().old')],['ok',true],'a failed read keeps the copy of this device, and says so');
  B=app();B.bad.add('articles');await B.run('plibArticlesLoad()');eq(B.run('plibArticles().state'),'failed','without a copy it is a failure, not an empty list');
  B.bad.clear();await B.run('plibArticlesLoad()');eq(B.run('plibArticles().state'),'ok','and can be tried again');
  B=app();B.S.articles={};await B.run('plibArticlesLoad()');eq(B.run('plibArticles().state'),'empty','no products is empty');
  B=app();await Promise.all([B.load(),B.run('plibArticlesLoad()')]);eq(B.count().articles,5,'both at once read the list one time');

  s.section('Excel, PDF, Read Shopify now');
  A=await make();let sheet=null,saved=[],pdf=null;Object.assign(A.ctx,{XLSX:{utils:{book_new:()=>({}),aoa_to_sheet:x=>{sheet=x;return{};},book_append_sheet(){}},writeFile:(w,n)=>saved.push(n)}});A.ctx.window.printDocument=o=>{pdf=o;};
  await A.run("_plib.f=_plibFrom('show=every');_plibExport('xls')");eq([sheet[0],sheet.length-1,sheet.find(x=>x[0]==='GB009')],[['Code','Name','Category','Colour','Status'],A.M().items.length,['GB009','Old Plain Tee','Tops, T-shirts','','Retired']],'the list you see, retired ones too when they are shown');ok(/^Products-\d{4}-\d\d-\d\d\.xlsx$/.test(saved[0]),'as an Excel file');
  await A.run("_plib.f=_plibNoF();_plibExport('pdf')");ok(pdf.type==='generic'&&/GP001   Orbit Lantern Tee/.test(pdf.data.bodyHtml)&&!/GB009/.test(pdf.data.bodyHtml),'or a PDF');
  {
    const X=await make(),said=[],files=[],lib={utils:{book_new:()=>({}),aoa_to_sheet:x=>{files.push(x);return{};},book_append_sheet(){}},writeFile(){}};let let_go;
    X.ctx.showToast=(t,e)=>said.push([t,!!e]);X.ctx.gvLib=()=>Promise.reject(new Error('no line'));
    eq([await X.run("_plib.f=_plibNoF();_plibExport('xls')"),said.length,said[0][1],/did not load/.test(said[0][0])],[false,1,true,true],'Excel library not loaded: it says so, and never that a file was made');
    said.length=0;X.ctx.gvLib=()=>new Promise(go=>{let_go=()=>{X.ctx.XLSX=lib;go(lib);};});
    const n=X.run('_plibFind(_plibModel()).L.length'),p=X.run("_plibExport('xls')");eq([files.length,said.length],[0,0],'first tap: nothing is said while the library loads');
    X.run("_plib.f=_plibFrom('show=every')");let_go();eq([await p,files[0].length-1,said.length],[true,n,1],'then the file holds the list as it was at the tap');
    said.length=0;X.ctx.window.printDocument=async()=>false;eq([await X.run("_plibExport('pdf')"),said.length],[false,0],'no PDF made: no message that there is one');
  }
  const shop=async o=>{const X=await make(o.app);const at=n=>({toMillis:()=>n}),sent=[],msg=[];X.S.shopify_sync_meta.catalog_sync=o.was?{last_run_at:at(5),last_status:'success'}:undefined;X.run('_plibShopMs=1');X.count();
    Object.assign(X.ctx,{auth:{currentUser:{getIdToken:async()=>'tok'}},showToast:(t,e)=>msg.push([t,!!e]),fetch:async(u,p)=>{sent.push([u,JSON.parse(p.body)]);if(o.code)return{ok:false,status:o.code};
      setTimeout(()=>{if(o.end)X.S.shopify_sync_meta.catalog_sync=Object.assign({last_run_at:at(9),articles_written:7},o.end);X.S.shopify_sync_meta.articles_rollup.last_success_at=at(9);},20);return{ok:true,status:202};}});
    if(o.fail)X.bad.add('shopify_sync_meta');await X.run('plibShopNow()');return{X,sent,msg,reads:X.count()};};
  r=await shop({was:true,end:{last_status:'success'}});eq([r.sent,r.msg,r.reads.shopify_articles,r.X.run('_plibShopRun')],[[['/.netlify/functions/shopify-catalog-now-background',{idToken:'tok'}]],[['Shopify was read. 7 codes found.',false]],5,false],'it asks, waits for the new run and reads the new copy');
  r=await shop({was:true,end:{last_status:'error',last_error:'no key'}});eq(r.msg,[['Shopify could not be read: no key',true]],'a run that failed says why');
  r=await shop({code:403});eq(r.msg,[['Shopify could not be read: the server answered 403',true]],'so does a refusal');
  r=await shop({fail:true});ok(!r.sent.length&&r.msg[0][1],'when the last run cannot be read, nothing is started: an old run could look like the new one');
  r=await shop({app:{session:{u:'raees',role:'store'}}});ok(!r.sent.length&&!/shopnow/.test(r.X.run("(_plibStatus(),1)")+''),'Raees cannot start it');

  s.section('The next code');
  A=await make();eq([nx(A,'GS'),nx(A,'GBT'),nx(A,'GP'),nx(A,'GC'),nx(A,'GH')],['GS031','GBT025','GP105','GC019','GH069'],'the promised numbers are never given');
  eq([nx(A,'GST'),nx(A,'GSW')],['GST077','GSW002'],'GS, GST and GSW are counted apart');
  const from=async(f)=>{const X=await make();f(X);return nx(X,'GST');};
  eq([await from(X=>{X.run('_plibD').art.GST100={};}),await from(X=>{X.run('_plibD').shop.GST101={sizes:[]};}),await from(X=>{X.run('_plibD').shop.GP001.v.S.barcode='GST102-S';}),await from(X=>{X.ctx.getProductCatalog=()=>[{code:'gst103',name:'x'}];}),
    await from(X=>{X.run("allPOs=[...allPOs,{code:'GST104 ',name:'x'}]");}),await from(X=>{X.run("_plibCnt.GST={n:107}");}),await from(X=>{X.run('_plibD').art['GST108-T']={};})],
    ['GST101','GST102','GST103','GST104','GST105','GST107','GST109'],'every list counts: products, Shopify, its barcodes, the New PO list, POs, the counter, pairs');
  // The 522 codes that were built into Pattern Hub (removed 26 Dec 2026): [letters, its brand, name, the highest number used]
  const OLD=[['GB','groovy','Blank Tees',27],['GS','groovy','Shirts',15],['GP','groovy','Graphic / Printed Tees',103],['GTT','groovy','Tank Tops / Sando',11],['GJ','groovy','Jerseys',11],['GBT','groovy','Baby Tees',19],['GH','groovy','Hoodies',41],['GSH','groovy','Sweatshirts',4],['GHZ','groovy','Zipper Hoodies',22],['GO','groovy','Jackets & Outerwear',3],['GD','groovy','Denims',15],['GC','groovy','Cargos',17],['GST','groovy','Sweatpants & Trousers',76],['GSO','groovy','Shorts',16],['GJO','groovy','Jorts',2],['GCO','groovy','Co-Ord Sets (Top/Bottom)',8],['GHW','groovy','Headwear',14],
    ['CJ','cultured','Racer Jerseys',3],['CB','cultured','24/7 Blanks',3],['CP','cultured','Graphic Tees',18],['CS','cultured','Cuban Shirts',2],['CH','cultured','Hoodies',16],['CD','cultured','Denim',2],['CC','cultured','Cargo',4],['AP','against','Graphic Tees',24],['ATT','against','Tank Tops',3],['AD','against','Denim',5],['AST','against','Sweatpants & Trousers',17],['ASO','against','Shorts',2],['AH','against','Hoodies',7],['AJ','against','Jerseys',5]];
  const E0=await make({pos:[]});E0.run("_plibD.art={};_plibD.shop={};_plibD.trims={}");E0.ctx.getProductCatalog=()=>[];const promised={GS:31,GBT:25,GP:105,GC:19,GH:69};
  eq(OLD.map(o=>E0.run(`plibNextCode('${o[0]}').n`)),OLD.map(o=>promised[o[0]]||o[3]+1),'with every list empty, no used number comes back: one after the highest, or the promised one');
  ok(OLD.every(o=>E0.run(`plibNextCode('${o[0]}').n`)>o[3])&&OLD.length===31,'for all 31 kinds of code');
  eq(OLD.map(o=>E0.run(`_plibCatRec('${o[0]}')`)),OLD.map(o=>({prefix:o[0],brand:o[1],label:o[2],form:o[0]==='GCO'?'NNN-TB':'NNN'})),'and each keeps its brand and its name');
  eq(A.run("[plibHeld('GS016','x'),plibHeld('GS030','x'),plibHeld('GS031','x'),plibHeld('GP104','The Best Is Yet To Come 2.0'),plibHeld('GP104','The Best Is Yet To Come'),plibHeld('GBT024','Kinder Planet Baby Tee')]"),[true,true,false,true,false,false],'GS016 to GS030 and the seven agreed codes are kept');

  s.section('New product');
  A=await make();ok(/fill: name, category, sizes/.test((await create(A)).err)&&!A.tx.length,'a name, a category and a size are needed');
  start(A);nset(A,'seasons',['summer']);nset(A,'tags.fabric','Cotton');nset(A,'tags.color',['Black','Nonsense']);A.count();
  r=await create(A);n=A.S.articles.GS031;eq(r,{ok:true,codes:['GS031']},'created');
  eq([n.code,n.name,n.category,n.brand,n.group,n.kind,n.sizes,n.bars,n.active,n.source,n.seasons,n.tags,n.approved,n.log.map(l=>l.f)],
    ['GS031','Night Shirt','GS','groovy','Tops','Shirts',['S','M'],{S:'GS031-S',M:'GS031-M'},true,'library',['summer'],{fabric:'Cotton',color:['Black']},undefined,['new']],'with its barcodes, and only choices from the list');
  eq([A.S.tac_categories.GS.nextNumber,A.S.tac_categories.GS.prefix,A.S.tac_categories.GS.form,draft(A),A.M().by.get('GS031').name,nx(A,'GS')],[32,'GS','NNN',{},'Night Shirt','GS032'],'the counter is made and moves on; the draft goes; the list has it');
  c=A.count();eq(c,{},'and nothing but the save itself is read');
  B=await make({ls:A.ls});start(B);B=await make({ls:B.ls});eq(view2(B).name,'Night Shirt','a new product that is not created yet survives a reload');
  function view2(X){return X.run('_plibView(_plibNewIt())');}
  A=await make();A.S.articles.GS031={code:'GS031',name:'By Ammar'};A.S.products.GS032={code:'GS032'};A.S.shopify_articles.GS033={};A.S.tac_categories.GS={prefix:'GS',nextNumber:30};start(A);
  eq([(await create(A)).codes,A.S.articles.GS031.name,A.S.tac_categories.GS.nextNumber],[['GS034'],'By Ammar',35],'codes taken meanwhile, in any list, are stepped over');
  for(const [f,t] of [['_plibD.art=null','the products'],['_plibD.shop=null','the Shopify copy'],['_productsLoaded=false','the old product list'],["_posLoadFailed=['pos']",'the POs']]){A=await make();start(A);A.run(f);r=await create(A);ok(r.err&&r.err.includes(t)&&!A.tx.length&&draft(A).new,'no code while '+t+' have not loaded');}
  A=await make();const lt=v=>A.run(`_plibLetters(${J(Object.assign({group:'Tops',kind:'T-shirts'},v))})`);
  eq([lt({}),lt({'tags.design':'Basic'}),lt({group:'Winter tops',kind:'Hoodies'}),lt({group:'Winter tops',kind:'Hoodies',style:'Full zip'}),lt({group:'Bottoms',kind:'Trousers'}),lt({group:'Winter bottoms',kind:'Sweatpants'}),lt({group:'Winter tops',kind:'Knitwear'}),lt({group:'Not made here',kind:'Denim'}),lt({group:'Sets',kind:'Co-ord sets'})],['GP','GB','GH','GHZ','GST','GST','GSW','',''],'the letters follow the category, "Basic" and the style; jeans have none');
  h=A.run("__all('new')");ok(!/Not made here|Co-ord|value="Other&#124;|value="Other\|/.test(h)&&/Winter tops/.test(h)&&!/Open POs/.test(h)&&/Which trims go on one piece/.test(h),'jeans and pairs cannot be chosen, and only what a new product needs is shown');
  start(A,{kind:'Knitwear',group:'Winter tops'});delete A.S.tac_categories.GSW;await create(A);eq([A.S.articles.GSW002.category,A.S.tac_categories.GSW],['GSW',{prefix:'GSW',brand:'groovy',label:'Knitwear',form:'NNN',nextNumber:3,updatedAt:A.S.articles.GSW002.updatedAt,updatedBy:'afnan'}],'the knitwear counter is made in the same save');
  A=await make();start(A);nset(A,'fabricTypes',['Twill']);nset(A,'work',{});r=await create(A,true);ok(/a picture/.test(r.err)&&!A.tx.length,'approving at once needs a picture');nset(A,'images',['https://a.b/c.jpg']);nset(A,'colour','Night');await create(A,true);ok(A.S.articles.GS031.approved.by==='afnan','then it is created and approved');
  A=await make();start(A);A.box.fail=new Error('net');r=await create(A);ok(/could not be saved/.test(r.err)&&draft(A).new,'a failure keeps the draft');A.box.fail=null;
  A.box.slow=new Promise(x=>{go=x;});const two=[create(A),create(A)];nset(A,'colour','Late');go();r=[await two[0],await two[1]];eq([r[0].codes,!!r[1].err,Object.keys(A.S.articles).filter(x=>x>'GS030'&&x<'GS1').length,draft(A)],[['GS031'],true,1,{GS031:{colour:{b:null,v:'Late'}}}],'two presses make one product, and what is typed late is a draft on it');
  A=await make();A.S.shopify_articles.GP001.variants.S.barcode='GS031-M';A.S.shopify_sync_meta.articles_rollup.last_success_at={toMillis:()=>5};await A.load('all');eq(nx(A,'GS'),'GS032','a code whose barcode is already on another product is not used');

  s.section('Sizes and barcodes');
  A=await make();start(A);await create(A);const b1=(c,z)=>A.run(`(()=>{const M=_plibModel(),b=_plibBar1(M.by.get(${J(c)}),${J(z)},M.bars);return[b.code||'',b.text,b.old];})()`);
  eq([b1('GS031','M'),A.M().by.get('GS031').ok.bars],[['GS031-M','Ours, not on Shopify yet',''],true],'our own barcode until it is on Shopify');
  A.run('_plibD').shop.GS031={status:'active',titles:['Night Shirt'],sizes:['S','M'],v:{S:{barcode:'GS031-S'},M:{barcode:'8900'}}};A.run('_plibM=null');
  eq([b1('GS031','S'),b1('GS031','M')],[['GS031-S','From Shopify',''],['8900','From Shopify','GS031-M']],'then the one from Shopify is shown');
  const scan=q=>{A.ctx.location.hash='';A.run(`_plibEnter({value:${J(q)},select(){}})`);return A.ctx.location.hash;};eq([scan('8900'),scan('gs031-m')],['#library/p/GS031/M','#library/p/GS031/M'],'and both open it by scan');
  ok(/Old barcode GS031-M still opens it/.test(A.run("__all('GS031')")),'the old one is named');
  set(A,'GS031','sizes',['S','L']);await save(A,'GS031');eq([A.S.articles.GS031.sizes,A.S.articles.GS031.bars],[['S','L'],{S:'GS031-S',M:'GS031-M',L:'GS031-L'}],'a size switched off keeps its barcode, a new one gets one');
  ok(/Not made now/.test(A.run("__all('GS031')"))&&A.M().by.get('GS031').sizes.includes('M'),'and is still shown');set(A,'GS031','sizes',[]);ok(/at least one size/.test((await save(A,'GS031')).err),'one size must stay');
  A.run("_plibDrafts().GS031=undefined;delete _plibDrafts().GS031");A.S.shopify_articles.GP001.variants.S.barcode='GS031-XL';A.S.shopify_sync_meta.articles_rollup.last_success_at={toMillis:()=>5};await A.load('all');set(A,'GS031','sizes',['S','XL']);r=await save(A,'GS031');ok(/GS031-XL is already on Orbit Lantern/.test(r.err)&&!A.S.articles.GS031.bars.XL,'two products never get the same barcode');

  s.section('A Shopify product with no code');
  A=await make();ok(/disabled>Give it a code/.test(A.run("__all('shopify-71')"))&&/Waiting for the answer from TU/.test((await A.run("plibGiveCode('shopify-71')")).err)&&!A.tx.length,'the button is off until TU answers');
  const src3=require('fs').readFileSync(__dirname+'/../js/product-library-new.js','utf8');ok(/const _PLIB_TU_OK=false;/.test(src3),'one constant');
  const on=async t=>{const S=store();S.shopify_sync_meta.articles_rollup.unkeyed_products[0].title=t;const X=loadOn({store:S});await X.load();return X;};
  function loadOn(o){const fs=require('fs'),real=fs.readFileSync;fs.readFileSync=function(f,...a){const x=real.call(fs,f,...a);return/product-library-new\.js$/.test(f)&&typeof x==='string'?x.replace('_PLIB_TU_OK=false','_PLIB_TU_OK=true'):x;};try{return app(o);}finally{fs.readFileSync=real;}}
  A=await on('Kinder Planet Baby Tee');r=await A.run("plibGiveCode('shopify-71')");n=A.S.articles.GBT024;
  eq([r.codes,n&&n.shopifyProductId,n&&n.name],[['GBT024'],'71','Kinder Planet Baby Tee'],'the agreed code, linked by the Shopify product');
  it=k=>A.M().by.get(k);eq([it('shopify-71'),it('GBT024').pieces,it('GBT024').name,A.M().items.length],[undefined,20,'Kinder Planet Baby Tee',8],'one row, with its pieces');
  A.run('_plibD').shop.GBT024={status:'active',titles:['Kinder Planet'],sizes:['S'],v:{S:{barcode:'x',product_id:'71'}}};A.run('_plibD').noCode=[];A.run('_plibM=null');eq(A.M().items.length,8,'and still one once the code is typed in Shopify');
  A=await on('Some Other Baby Tee');r=await A.run("plibGiveCode('shopify-71')");eq(r.codes,['GBT025'],'any other product gets the next free code');

  s.section('Colours');
  const fam=async o=>{const X=await make(o);X.S.articles.GP002={code:'GP002',name:'Orbit Lantern Tee | Red',category:'GP',active:true,updatedAt:'2026-01-01T00:00:00.000Z',fabricTypes:['Own cloth']};X.S.articles.GP003={code:'GP003',name:'Orbit Lantern Tee | Blue',category:'GP',active:true,updatedAt:'2026-01-01T00:00:00.000Z'};X.S.articles.GP001.name='Orbit Lantern Tee | Slate';await X.load('all');X.ctx.poAsk=async()=>true;return X;};
  A=await fam();eq(A.run("_plibMaybe(_plibModel(),_plibModel().by.get('GP001')).map(i=>i.code)"),['GP002','GP003'],'the same name before the colour is suggested');A.run('_plibD').shop.GH001.v.M.product_id='GP001';A.run('_plibM=null');eq(A.run("_plibMaybe(_plibModel(),_plibModel().by.get('GP001')).map(i=>i.code)"),['GH001','GP002','GP003'],'and the same Shopify product');eq(A.tx.length,0,'nothing is grouped by itself');
  A.run("_plib.r={tab:'p',a:['GP001']};_plib.jn.add('GP002');_plib.jc='gp003'");await A.run("_plibDo('join')");
  const F1=A.S.articles.GP001.family;ok(F1&&F1.startsWith('GP001.')&&A.S.articles.GP002.family===F1&&A.S.articles.GP003.family===F1&&A.S.articles.GP002.log.pop().f==='family','ticked and typed ones are joined in one save, logged on each');
  h=A.run("_plibColours(_plibModel(),_plibModel().by.get('GP001'))");ok(/3 colours/.test(h)&&/#library\/p\/GP002/.test(h)&&/All colours/.test(h),'the grid has a row for each and a total');A.run("_plib.vm='bars'");ok(/Used twice/.test(A.run("_plibColours(_plibModel(),_plibModel().by.get('GP001'))"))&&/>111</.test(A.run("_plibColours(_plibModel(),_plibModel().by.get('GP001'))")),'or the barcodes');
  A.count();set(A,'GP001','fabricTypes',['Jersey']);set(A,'GP001','seasons',['summer']);set(A,'GP001','tags.fabric','Cotton');set(A,'GP001','tags.color',['Grey']);set(A,'GP001','colour','Ash');
  A.run('_plibBar()');h=A.el('plib-save-t').innerHTML;ok(/All 3 colours/.test(h)&&/Red keeps its own fabric type/.test(h)&&/colour, colour tag|colour tag, colour/.test(h),'saving asks which colours, and names what stays');
  let k0=A.tx.length;eq(await save(A,'GP001',true,true),{ok:true},'all colours');const a2=A.S.articles.GP002,a3=A.S.articles.GP003;
  eq([a2.fabricTypes,a2.seasons,a2.tags,a2.colour,a2.approved,a3.fabricTypes,a3.approved,A.S.articles.GP001.approved.by,A.tx.length-k0],[['Own cloth'],['summer'],{fabric:'Cotton'},undefined,undefined,['Jersey'],undefined,'afnan',3],'shared details follow, own values stay, the colour does not, and nobody else is approved');
  ok(a3.log.some(l=>l.f==='seasons')&&a2.log.some(l=>l.f==='tags.fabric'),'logged on each colour');
  set(A,'GP001','seasons',['winter']);await save(A,'GP001',false,false);eq([A.S.articles.GP001.seasons,A.S.articles.GP003.seasons],[['winter'],['summer']],'only this colour');
  A=await fam();A.run("_plib.r={tab:'p',a:['GP001']};_plib.jc='gp003'");await A.run("_plibDo('join')");set(A,'GP001','leadDays',9);A.S.articles.GP003.leadDays=4;k0=A.tx.length;r=await save(A,'GP001',false,true);ok(/Blue|GP003/.test(r.err)&&/making time/.test(r.err)&&A.tx.length===k0&&!A.S.articles.GP001.leadDays&&draft(A).GP001,'one colour that was changed meanwhile stops the whole save');
  set(A,'GP001','leadDays',null);
  await A.run("_plibDo('leave','GP003')");eq([A.S.articles.GP003.family,A.M().by.get('GP003').family],[null,''],'a colour can be taken out');
  A=await fam();A.S.articles.GP001.images=['https://a.b/c.jpg'];Object.assign(A.S.articles.GP001,{hex:'#112233',colour:'Slate',kind:'Shirts',group:'Tops',sizes:['S','M'],bars:{S:'q'},tags:{color:['Grey'],fabric:'Mesh'}});await A.load('all');A.run("_plib.r={tab:'p',a:['GP001']}");await A.run("_plibDo('colour')");
  let dn=draft(A).new;eq([dn.name.v,dn.kind.v,dn.sizes.v,dn['tags.fabric'].v,['colour','hex','images','bars','tags.color'].filter(f=>dn[f])],['Orbit Lantern Tee','Shirts',['S','M'],'Mesh',[]],'"Add a colour" copies all but the code, colour, marker, pictures and barcodes');
  nset(A,'colour','Olive');r=await create(A);n=A.S.articles.GS031;eq([r.codes[0],n.name,n.family,n.bars.S],['GS031','Orbit Lantern Tee | Olive',A.S.articles.GP001.family,'GS031-S'],'it is created in the group, with its own code and barcodes');
  A.ctx.localStorage.setItem('groovy-plib-group','1');h=A.run('_plibProducts(_plibModel())');ok(/2 colours/.test(h)&&!/#library\/p\/GS031"/.test(h),'"Group colours" shows one card for them');

  s.section('Several at once');
  A=await fam();A.S.articles.GP002.tags={color:['Red','Blue','Pink']};await A.load('all');A.run("_plib.bk={ids:new Set(['GP001','GP002','GO001','shopify-71','GS010']),do:'add',sea:[],tag:'color',val:'Black'}");await A.run("_plibDo('bkgo')");let bk=A.run('_plib.bk');
  eq([A.S.articles.GP001.tags,A.S.articles.GO001.tags,A.S.articles.GP002.tags.color.length,bk.bad.length,[...bk.ids].sort()],[{color:['Black']},{color:['Black']},3,3,['GP002','GS010','shopify-71']],'the others are saved; the ones that failed stay ticked');
  has(bk.bad,'already has 3||two names||no code yet','and are named with the reason');
  A.run("Object.assign(_plib.bk,{ids:new Set(['GP001','GO001']),do:'less'})");A.run("_plib.bk.val='Black'");await A.run("_plibDo('bkgo')");eq(A.S.articles.GP001.tags,{},'a tag can be removed');
  A.run("Object.assign(_plib.bk,{ids:new Set(['GP001','GP003']),do:'seasons',sea:['winter','spring']})");k0=A.tx.length;await A.run("_plibDo('bkgo')");eq([A.S.articles.GP003.seasons,A.tx.length-k0,A.S.articles.GP003.log.pop().f],[['spring','winter'],2,'seasons'],'seasons, each product in its own save, logged');
  A.run("Object.assign(_plib.bk,{ids:new Set(['GP003']),do:'retire'})");await A.run("_plibDo('bkgo')");eq(A.S.articles.GP003.active,false,'retire');

  s.section('Tags and filters');
  const voc=JSON.parse(require('fs').readFileSync(__dirname+'/fixtures/product-tags-vocab.json','utf8')),names=k=>A.run(`_plibList(${J(k)}).map(o=>o.name)`);A=await make();
  eq(A.run("Object.fromEntries(Object.entries(_PLIB_TREE).map(([c,s])=>[c,Object.fromEntries(Object.entries(s).map(([k,v])=>[k,v.split('|')]))]))"),voc.tree,'the category tree is the agreed one');
  const T0=A.run('_PLIB_TAGS');eq(Object.keys(T0).sort(),Object.keys(voc.tags).sort(),'the same tags');Object.entries(voc.tags).forEach(([k,t])=>eq([T0[k][0],T0[k][1],T0[k][2]?T0[k][2].split('|'):[]],[t.label,t.number?0:t.max||1,t.values||[]],'the list of '+k));
  eq([Object.keys(T0).filter(k=>T0[k][3]).map(k=>[k,T0[k][3]]).sort(),A.run('_PLIB_ALONE')],[Object.entries(voc.tags).filter(x=>x[1].empty).map(([k,t])=>[k,t.empty]).sort(),Object.fromEntries(Object.entries(voc.tags).filter(x=>x[1].alone).map(([k,t])=>[k,[t.alone,...t.with||[]]]))],'what may be empty, and what stands alone');
  eq([['Basic','Embroidered'],['Basic','Printed'],['Basic']].map(l=>A.run(`_plibClean('tags.design',${J(l)})`)).concat([A.run("_plibClean('tags.method',['Basic','DTF'])")]),[['Basic','Embroidered'],['Printed'],['Basic'],['DTF']],'Basic stands with Embroidered, and with nothing else');
  A.run("_plibTagsTab(_plibModel(),'fabric');_plib.tf.rows[0].name='Cotton jersey';_plib.tf.rows[1].off=true;_plib.tf.add='Linen'");await A.run("_plibDo('tagsave')");
  eq(A.S.settings.product_tags.lists,{fabric:{add:['Linen'],names:{Cotton:'Cotton jersey'},hide:['Terry']}},'only the changes are saved');
  eq([names('fabric')[0],names('fabric').includes('Linen'),A.run("_plibClean('tags.fabric','Cotton')")],['Cotton jersey',true,'Cotton'],'a new name shows, the saved id stays valid');
  set(A,'GP001','tags.fabric','Cotton');await save(A,'GP001');h=A.run("__all('GP001')");ok(/>Cotton jersey</.test(h)&&!/>Terry</.test(h),'a hidden choice cannot be picked');ok(/Cotton jersey/.test(A.S.articles.GP001.log.pop().to),'the log has the shown name');
  A.run("_plibTagsTab(_plibModel(),'fabric');_plib.tf.add='cotton'");await A.run("_plibDo('tagadd')");ok(/already in this list/.test(A.run('_plib.tf.err')),'no choice twice');A.run('_plib.tf=null');
  A.run("_plibTagsTab(_plibModel(),'Tops > Shirts');_plib.tf.add='Zip collar'");await A.run("_plibDo('tagsave')");ok(names('Tops > Shirts').includes('Zip collar')&&A.S.settings.product_tags.lists.fabric,'styles too, and the other lists stay');
  A.S.settings.product_tags.updatedAt='other';A.run("_plibTagsTab(_plibModel(),'fit');_plib.tf.add='Slim'");await A.run("_plibDo('tagsave')");ok(/meanwhile/.test(A.run('_plib.tf.err')),'changed by someone else: refused');
  B=await make({session:{u:'mustafa',role:'manager'}});B.run("_plibTagsTab(_plibModel(),'fit');_plib.tf.add='Slim'");await B.run("_plibDo('tagsave')");ok(/Only Afnan and Ammar/.test(B.run('_plib.tf.err'))&&!/data-k="tagsave"/.test(B.run("_plibTagsTab(_plibModel(),'fit')")),'Mustafa cannot change the list');
  // One product as the tagging thread writes it (HOW-TO-TAG.md), in our shape: cat>group, sub>kind, style, colorName>colour, family, the rest under tags.
  const rec={id:'1',cat:'Tops',sub:'T-shirts',style:'Round neck',color:['Black','White'],colorName:'Jet Black',fabric:'Cotton',gsm:240,genre:['Anime'],washed:['Garment dye','Acid wash'],design:['Printed','Pattern'],method:['Screen print'],place:['Front','Back'],sleeve:'Short',cut:'Drop shoulder',fit:'Oversized',wearer:'Unisex',details:['Pockets'],family:'Orbit',sure:{fabric:'guess'},why:'easy line',missing:''};
  A=await make();const {id:_i,cat,sub,style,colorName,family,...tags}=rec;A.S.articles.GP001=Object.assign(A.S.articles.GP001,{group:cat,kind:sub,style,colour:colorName,family,tags});await A.load('all');
  it=A.M().by.get('GP001');eq([it.group,it.kind,it.ok.tags,it.miss.includes('tags'),Object.keys(T0).filter(k=>J(A.run(`_plibClean('tags.${k}',${J(tags[k])})`))!==J(tags[k]))],['Tops','T-shirts',true,false,[]],'a record with every tag fits, and every value is valid');
  h=A.run("__all('GP001')");ok(/A guess\. Please check/.test(h)&&/easy line/.test(h),'a guess is marked');set(A,'GP001','tags.fabric','Terry');await save(A,'GP001');eq([A.S.articles.GP001.tags.sure,A.S.articles.GP001.tags.gsm],[{},240],'until a person sets it; the other tags stay');
  eq(A.M().by.get('GO001').miss.includes('tags'),true,'tags that are not filled are one missing detail');
  const list=(l)=>A.run(`_plib.f=_plibParse(${J(l)}).f;(()=>{const r=_plibFind(_plibModel());return[r.L.map(i=>i.id).sort(),r.n];})()`);
  A.S.articles.GS010.tags={color:['Black'],fabric:'Mesh'};A.S.articles.GO001.tags={color:['Blue'],fabric:'Terry'};await A.load('all');
  let q=list('#library?color=Black&color=Blue&fabric=Terry');eq([q[0],q[1]['color|Black'],q[1]['color|Blue'],q[1]['fabric|Terry'],q[1]['fabric|Mesh']],[['GO001','GP001'],1,1,2,1],'any of one tag, all of several, and each count is what one more tick would give');
  q=list('#library');const allN=q[0].length;eq(['fabric','wearer'].map(k=>Object.entries(q[1]).filter(x=>x[0].startsWith(k+'|')).reduce((x,y)=>x+y[1],0)),[allN,allN],'the counts of a tag with one value add up to the list');
  eq(A.run("_plibLink(_plibParse('#library?show=every&q=a+b&cat=Tops&fabric=Drill+or+twill&season=-').f)"),'#library?show=every&q=a+b&cat=Tops&season=-&fabric=Drill+or+twill','the link holds every filter');
  A.run("_plib.f=_plibNoF();_plib.r={tab:'products',a:[]};_plibToggle('cat','Tops',true);_plibToggle('sub','T-shirts',true);_plibToggle('fabric','Terry')");eq(A.ctx.location.hash,'#library?cat=Tops&sub=T-shirts&fabric=Terry','a tick goes into the address');
  h=A.run('_plibProducts(_plibModel())');ok(/Fabric: Terry/.test(h)&&/Clear all/.test(h)&&/data-fk="fabric" data-fv="Terry" checked/.test(h),'and is a chip and a tick');A.run("_plibToggle('cat','',true)");eq(A.ctx.location.hash,'#library?fabric=Terry','another category drops its sub-category');
  h=A.run(`_plib.f=_plibParse('#library?q=%3Cimg%20src=x%20onerror=1%3E&fabric=%3Cimg%20src=x%3E&style=%22%3E%3Cimg%20src=x%3E&nonsense=1').f;_plibProducts(_plibModel())`);ok(!/<img src=x/.test(h),'a link cannot carry code');A.run('_plib.f=_plibNoF()');
  const W=(by,g,k)=>A.run(`_plib.r={tab:'web',a:[],by:${J(by)}};_plibWeb(_plibModel()${g?','+J(g):''}${k?','+J(k):''})`),tot=x=>[...x.matchAll(/Total<\/th><td class="n"><a [^>]*>(\d+)/g)].reduce((n,m)=>n+Number(m[1]),0);
  eq([tot(W('season')),tot(W('fabric')),tot(W('design'))],[8,8,8],'the web adds up, split by anything');h=W('fabric','Tops','T-shirts');ok(/Round neck/.test(h)&&/cat=Tops&#38;sub=T-shirts&#38;style=Round\+neck&#38;fabric=Terry/.test(h),'down to the style, each number a link to its products');
  A.run('_plib.r={tab:"products",a:[]}');

  s.section('Trims');
  const lab={itemCode:'L1',itemName:'Main label',qtyPerPiece:1,pricePerUnit:5},big={itemCode:'L2',itemName:'Large label',pricePerUnit:8},tr=(X,v,c)=>set(X,c||'GP001','trims',v),tpl=(X,k)=>X.S.trim_templates[k||'t1'];
  A=await make();A.S.trim_templates.t1.keepMe='yes';const was=J(A.S.trim_templates.t2);
  tr(A,[lab]);eq(draft(A),{},'the same trims are no change');tr(A,[Object.assign({},lab,{qtyPerPiece:2})]);
  A.run("_plib.r={tab:'p',a:['GP001']};_plibBar()");ok(/trims/.test(A.el('plib-save-t').innerHTML),'the bar names them');
  A.count();eq(await save(A,'GP001'),{ok:true},'saved');eq(A.count(),{trim_templates:1},'a save reads only the list itself');w=tpl(A);
  eq([A.tx.map(x=>x.at),w.keepMe,w.productName,w.items,w.log.map(l=>[l.by,l.f,l.from,l.to]),w.updatedBy,typeof w.updatedAt],[['trim_templates/t1'],'yes','Orbit Lantern Tee',[Object.assign({},lab,{qtyPerPiece:2})],[['afnan','trims','1 Main label','2 Main label']],A.run('session.name'),'number'],'in place, on its own record; other fields stay and the change is noted there');
  ok(!A.S.articles.GP001.log&&/2 Main label/.test(A.run("__all('GP001')"))&&/2 Main label/.test(A.run('_plibChanges(_plibModel())')),'the product and the Changes tab show it');
  eq([J(A.S.trim_templates.t2),view(A,'GP001').trims[0].qtyPerPiece],[was,2],'no other list is touched');
  tr(A,[Object.assign({},lab,{qtyPerPiece:2,bySize:{XL:big}})]);tr(A,[Object.assign({},lab,{bySize:{XL:big,'2XL':{qtyPerPiece:3},M:{qtyPerPiece:1}}})]);await save(A,'GP001');
  eq(tpl(A).items[0].bySize,{XL:{itemCode:'L2',itemName:'Large label',pricePerUnit:8,qtyPerPiece:1},'2XL':{qtyPerPiece:3,itemCode:'L1',itemName:'Main label',pricePerUnit:5}},'by size: only the sizes that differ are kept, each one complete');
  eq(tpl(A).log.pop().to,'1 Main label (XL: 1 Large label, 2XL: 3 Main label)','and in words');
  const badT=async v=>{const X=await make();tr(X,v);const x=await save(X,'GP001');return X.tx.length?'saved':x.err;};
  has([await badT([{itemCode:'',itemName:'Zp',qtyPerPiece:1}]),await badT([lab,lab]),await badT([Object.assign({},lab,{qtyPerPiece:0})]),await badT([Object.assign({},lab,{pricePerUnit:null})]),await badT([Object.assign({},lab,{bySize:{}})]),await badT([Object.assign({},lab,{bySize:{XL:{itemCode:'L2',itemName:'Large label',pricePerUnit:null}}})]),await badT([Object.assign({},lab,{bySize:{XL:{qtyPerPiece:null}}})])],
    'is not an item of the Store||is on two lines||How many Main label go on one piece?||Type the price of one Main label.||Same for all sizes||type the price of one Large label||size XL: how many','an unfinished line is not saved, and it says what is missing');
  A=await make();tr(A,[]);await save(A,'GP001');eq([tpl(A).items,!!tpl(A),A.M().by.get('GP001').miss.includes('trims')],[[],true,true],'removing the last line keeps the record, and the product is on the missing list');
  A=await make();tr(A,[Object.assign({},lab,{qtyPerPiece:2})]);A.S.trim_templates.t1.items=[Object.assign({},lab,{qtyPerPiece:9})];A.S.trim_templates.t1.updatedBy='Raees';r=await save(A,'GP001');
  eq([r.clash.map(c=>[c.f,c.by]),A.tx.length,!!draft(A).GP001],[[['trims','Raees']],0,true],'someone changed the same trims: both are shown, nothing is saved');
  A.run(`_plib.r={tab:'p',a:['GP001']};_plib.msg={code:'GP001',clash:${J(r.clash)}};_plibBar()`);h=A.el('plib-save-t').innerHTML;ok(/9 Main label/.test(h)&&/2 Main label/.test(h),'in words');await A.run("_plibDo('mine','0')");await save(A,'GP001');eq(tpl(A).items[0].qtyPerPiece,2,'"Use mine" saves it');
  A=await make();tr(A,[Object.assign({},lab,{qtyPerPiece:2})]);set(A,'GP001','colour','Red');A.S.articles.GP001.colour='Blue';r=await save(A,'GP001');eq([!!r.clash,tpl(A).items[0].qtyPerPiece],[true,1],'a conflict on another detail stops the trims too');
  A=await make();tr(A,[lab],'GO001');await save(A,'GO001');eq([A.S.trim_templates['TT-GO001'].productCode,A.S.trim_templates['TT-GO001'].productName,A.S.trim_templates['TT-GO001'].productType,!!A.S.trim_templates['TT-GO001'].createdBy],['GO001','Meadow Jacket','Meadow Jacket',true],'a first list gets a fixed id and what the Store writes');
  A=await make();tr(A,[lab],'GSW001');await save(A,'GSW001');eq([A.tx.map(x=>x.at)],[['trim_templates/TT-GSW001']],'trims alone do not make a product record');
  A=await make();A.S.trim_templates.a0=Object.assign({},tpl(A),{items:[Object.assign({},lab,{qtyPerPiece:4})]});await A.load('all');ok(/Several trim lists/.test(A.run("__all('GP001')"))&&view(A,'GP001').trims[0].qtyPerPiece===4,'several lists under one code: the first, as the Store takes it, and it says so');
  tr(A,[Object.assign({},lab,{qtyPerPiece:6})]);await save(A,'GP001');eq([A.S.trim_templates.a0.items[0].qtyPerPiece,tpl(A).items[0].qtyPerPiece],[6,1],'and that one is changed');
  // the trims of another product under the same code
  A=await make();ok(/saved for "Diesel Ice Shirt"/.test(h=A.run("__all('GS010')"))&&/They are right for this product/.test(h),'trims of another product are named');
  tr(A,[big].map(x=>Object.assign({qtyPerPiece:1},x)),'GS010');r=await save(A,'GS010');ok(/were saved for "Diesel Ice Shirt"/.test(r.err)&&!A.tx.length&&draft(A).GS010,'and never written over without an answer');
  let asked='';A.ctx.poAsk=async q=>{asked+=q;return null;};A.run("_plib.r={tab:'p',a:['GS010']}");await A.run('_plibSaveNow(false)');ok(/Diesel Ice Shirt/.test(asked)&&!A.tx.length,'the question: No saves nothing');
  A.ctx.poAsk=async()=>true;await A.run('_plibSaveNow(false)');eq([tpl(A,'t2').productName,tpl(A,'t2').items[0].itemCode,tpl(A,'t2').log[0].from],['Green Check Shirt','L2','for "Diesel Ice Shirt": 1 Main label'],'Yes takes it over, and the old ones stay in the changes');
  A=await make();A.ctx.poAsk=async()=>true;A.run("_plib.r={tab:'p',a:['GS010']}");await A.run("_plibDo('trown')");eq([tpl(A,'t2').productName,tpl(A,'t2').items[0].itemCode,A.M().by.get('GS010').miss.includes('trims')],['Green Check Shirt','L1',false],'or they are simply right for this product');
  // colours, and copying
  A=await fam();A.run("_plib.r={tab:'p',a:['GP001']};_plib.jn.add('GP002');_plib.jc='gp003'");await A.run("_plibDo('join')");A.S.trim_templates.t3={productCode:'GP003',productName:'Orbit Lantern Tee | Blue',items:[big].map(x=>Object.assign({qtyPerPiece:7},x))};await A.load('all');A.tx.length=0;
  tr(A,[Object.assign({},lab,{qtyPerPiece:2})]);A.run('_plibBar()');ok(/GP003|Blue/.test(A.el('plib-save-t').innerHTML)&&/keeps its own trims/.test(A.el('plib-save-t').innerHTML),'all colours: a colour with its own trims is named');
  await save(A,'GP001',false,true);eq([A.tx.map(x=>x.at).sort(),A.S.trim_templates['TT-GP002'].items[0].qtyPerPiece,tpl(A,'t3').items[0].qtyPerPiece],[['trim_templates/TT-GP002','trim_templates/t1'],2,7],'the others get them in the same save');
  A.box.fail=new Error('net');tr(A,[Object.assign({},lab,{qtyPerPiece:3})]);await save(A,'GP001',false,true);eq([tpl(A).items[0].qtyPerPiece,A.S.trim_templates['TT-GP002'].items[0].qtyPerPiece],[2,2],'all or none');A.box.fail=null;await save(A,'GP001',false,false);eq([tpl(A).items[0].qtyPerPiece,A.S.trim_templates['TT-GP002'].items[0].qtyPerPiece],[3,2],'only this colour');
  await A.run("_plibDo('colour')");eq(draft(A).new.trims.v[0].qtyPerPiece,3,'"Add a colour" copies the trims');nset(A,'colour','Olive');A.tx.length=0;r=await create(A);
  eq([r.ok,A.tx.filter(x=>/trim_/.test(x.at)).map(x=>x.at),(A.S.trim_templates['TT-'+r.codes[0]]||{}).productCode],[true,['trim_templates/TT-'+r.codes[0]],r.codes[0]],'and they are saved with the new product, in one save');
  A=await make();start(A);nset(A,'trims',[{itemCode:'',itemName:'Zp',qtyPerPiece:1}]);r=await create(A);eq([r.codes,Object.keys(r.left),draft(A).GS031&&draft(A).GS031.trims.v[0].itemName,A.tx.some(x=>/trim_/.test(x.at)),draft(A).new],[['GS031'],['trims'],'Zp',false,undefined],'an unfinished trim does not hold back a new product: it goes along, still typed');

  s.section('The Trims tab');
  A=await make();A.run("_plib.r={tab:'trims',a:[],q:'',show:''}");const T=(item,x)=>A.run(`Object.assign(_plib.r,${J(Object.assign({q:'',show:''},x))});_plibTrimsTab(_plibModel()${item?','+J(item):''})`),rows=x=>[...x.matchAll(/#library\/p\/([^/"]+)\/trims/g)].map(m=>m[1]);
  h=T();eq(rows(h),['GS010','GH001','GO001','GSW001','GP001'],'the ones with no trims first, best sellers first; retired ones and old stock are left out');
  ok(/Saved for &#34;Diesel|Saved for &quot;Diesel|Saved for "Diesel/.test(h)&&/1 product</.test(h),'the wrong list does not count as used');
  eq([rows(T('L1')),rows(T('',{show:'no'})).length,rows(T('',{show:'size'})),rows(T('',{q:'meadow'})),rows(T('',{q:'main label'}))],[['GP001'],4,[],['GO001'],['GP001']],'by trim item, without trims, by size, and by typing a product or an item');
  eq([p('#library/trims/L1?q=a&show=no')],[{tab:'trims',a:['L1'],q:'a',show:'no'}],'its link');

  s.section('Raees');
  const R=await make({session:{u:'raees',name:'Raees',role:'store'}});c=R.count();
  eq(Object.keys(c).sort(),['articles','shopify_article_summary','shopify_articles','shopify_sync_meta','trim_templates'],'reads what names, pictures, sizes and best sellers need, no stock count and no season');
  const show=x=>R.run(`location.hash=${J(x)};_plib.r=_plibParse(location.hash);(m=>{plibRenderPage(m);_plibPaint();return m.innerHTML;})(document.getElementById('main'))+document.getElementById('plib-body').innerHTML`);
  h=show('#library')+show('#library/web')+show('#library/p/GP001')+show('#library/new')+show('#library/approve');
  ok(!/2,490|2490|Barcode|Approve|Add a product|data-e="(name|colour|kind|images)|fabric/i.test(h)&&/Trims for one piece/.test(h),'sees the trims and a simple product, whatever link is opened: no price, no approving, no other detail');
  tr(R,[Object.assign({},lab,{qtyPerPiece:2})]);eq(await save(R,'GP001'),{ok:true},'he saves trims');eq([R.tx.map(x=>x.at),tpl(R).log[0].by],[['trim_templates/t1'],'raees'],'only trims');
  set(R,'GP001','colour','Red');r=await save(R,'GP001');ok(r.err&&!R.S.articles.GP001.colour,'nothing else, also past the screen');
  tr(R,[lab]);r=await R.run(`_plibWrite([{code:'GP001',want:{trims:[null,[]],colour:[null,'Red']}}])`);ok(/Only Afnan/.test(r.err)&&R.tx.length===1,'not even together with trims');
  r=[await R.run("_plibWrite([{code:'GP001',approve:true,want:{trims:[null,[]]}}])"),await R.run("_plibWrite([{make:'GS',want:{trims:[null,[]]}}])")];ok(r.every(x=>x.err)&&R.tx.length===1,'no approving and no new product');

  s.section('The last review');
  const capApp=async()=>{const S=store();S.articles.GHW001={code:'GHW001',name:'Night Cap',colour:'Black',active:true,style:'Caps',seasons:['winter'],images:['https://a.b/c.jpg'],fabricTypes:['Twill'],work:{},sizes:['One size'],bars:{'One size':'GHW001-ONE'},tags:{color:['Black'],fabric:'Cotton',design:['Basic']},updatedAt:'2026-01-01T00:00:00.000Z'};return make({store:S});};
  A=await capApp();const cap=()=>A.M().by.get('GHW001');ok(!cap().miss.length&&/Complete/.test(A.run("_plibState(_plibModel().by.get('GHW001'))")),'a cap needs no trims and no size chart');
  h=A.run("__all('GHW001')");ok(/A cap needs no trims/.test(h)&&/A cap needs no size chart/.test(h),'and its page says so');ok(!/GHW001/.test(A.run('_plibTrimsTab(_plibModel())')),'it is not asked for in the Trims tab');
  delete A.S.articles.GHW001.seasons;await A.load('all');ok(/1 less important not filled/.test(A.run("_plibState(_plibModel().by.get('GHW001'))"))&&/4 of 6 important<small>4 less important not filled/.test(A.run("_plibState(_plibModel().by.get('GP001'))")),'the important ones are counted, the others are said quietly');
  B=app();B.bad.add('articles');await B.load();ok(B.M().items.every(i=>!i.miss.length&&Object.values(i.ok).every(x=>x!==false)),'the records did not load: nothing is called missing');ok(/Details not loaded/.test(B.run('_plibProducts(_plibModel())')),'and the cards say so');
  eq(B.run("_plib.f.show='shop';_plibFind(_plibModel()).L.length"),0,'and nothing is called "Only on Shopify"');
  // Production Ops and Inventory replace the address they find, inside showPage
  {const H=[],Z=loadApp({files:['js/ph-core.js','js/por-core.js','js/trims.js','js/product-library.js'],currentPage:'library',globals:{localStorage:{getItem:()=>null,setItem(){}},history:{},startApp:async()=>{}}});Z.ctx.location.hash='#library/p/GP001';
   Object.assign(Z.ctx.history,{pushState:(a,b,x)=>{H.push(['push',Z.ctx.location.hash]);Z.ctx.location.hash=/#/.test(x)?x:'';},replaceState:(a,b,x)=>{H.push(['replace',Z.ctx.location.hash]);Z.ctx.location.hash=x;}});
   const real=require('fs').readFileSync(__dirname+'/../js/product-library.js','utf8').split('(function(){\n  const show=window.showPage;')[1];Z.ctx.window.showPage=id=>{Z.run(`currentPage=${J(id)}`);Z.ctx.history.replaceState(null,'','#prodops/overview');};
   Z.run('(function(){\n  const show=window.showPage;'+real);Z.ctx.window.showPage('prod-ops');eq(H,[['push','#library/p/GP001'],['replace','']],'leaving keeps the product in the history, so Back returns to it');}
  // a lost answer
  for(const how of ['again','stop']){A=await make();start(A);nset(A,'trims',[{itemCode:'L1',itemName:'Main label',qtyPerPiece:1,pricePerUnit:5}]);A.box.lost=how;r=await create(A);if(how==='stop'){ok(r.err&&draft(A).new,'the answer is lost: said, the draft stays');nset(A,'colour','Late');r=await create(A);}
    eq([r.codes,Object.keys(A.S.articles).filter(x=>/^GS03/.test(x)),draft(A),A.S.trim_templates['TT-GS031'].log.length],[['GS031'],['GS031'],{},1],'saved but the answer was lost ('+how+'): one product, not two');}
  eq([A.S.articles.GS031.colour,A.S.articles.GS031.log.map(l=>l.f)],['Late',['new','colour']],'and what was changed in between is saved on it');
  eq(A.run("['GS16','GS0016','GS016-T','GP0104','GS15','GS31'].map(c=>plibHeld(c,'x'))"),[true,true,true,true,false,false],'a kept number is kept however it is typed');
  // approval
  A=await make();await save(A,'GP001',true);set(A,'GP001','work',null);await save(A,'GP001');eq([A.S.articles.GP001.work,A.S.articles.GP001.approved],[null,null],'no answer on extra work any more: not approved any more');
  A=await make();A.run("_plib.tick.add('GP001')");set(A,'GP001','colour','Half typed');h=A.run('_plibApprove(_plibModel())');A.run("_plib.r={tab:'approve',a:[]}");await A.run("_plibDo('okmany')");ok(!A.S.articles.GP001.approved&&!A.S.articles.GP001.colour&&!/ checked/.test(h),'an old tick does not approve a product with typed changes');
  // pictures
  A=await make();start(A);let pic;A.ctx.uploadToCloudinary=()=>new Promise(x=>{pic=x;});A.run("__u=_plibUpload([{type:'image/png',size:9,name:'a.png'}],'new','images')");A.ctx.poAsk=async()=>true;A.run("_plib.r={tab:'new',a:[]}");await A.run("_plibDo('undo')");start(A,{name:'The next one'});pic('https://a.b/old.jpg');await A.run('__u');
  ok(!draft(A).new.images,'a picture that was still uploading does not land on the next new product');
  // the Store's copy of the trims
  A=app();A.run("allTemplates=[{_id:'t1',productCode:'GP001',productName:'Orbit Lantern Tee',items:[]}];_storeLoadErrors={};_storeLoadAttempted=true;allItems=[{code:'L1',name:'Main label'}];_storeTplAt=Date.now()-3*86400000");await A.load();ok(!!A.M().by.get('GP001').trims,'a Store copy of three days ago is not taken as today\'s list');
  A=app();A.run("allTemplates=[{_id:'t1',productCode:'GP001',productName:'Orbit Lantern Tee',items:[]}];_storeLoadErrors={};_storeLoadAttempted=true;allItems=[{code:'L1',name:'Main label'}];_storeTplAt=Date.now()-3600000");A.S.trim_templates.t2.updatedAt=Date.now()-1800000;await A.load();eq([A.count().trim_templates,A.M().by.get('GS010').tpl.id],[1,'t2'],'one of today is, plus what changed since');
  A.ctx.__gvSignOutStarted=true;A.ctx.window.__gvSignOutStarted=true;A.box.cache=null;set(A,'GP001','colour','x');await save(A,'GP001');ok(!A.box.cache,'signing out: nothing is put back on the device');
  // escaping
  const Y='a"><img src=x onerror=1>';A=await make();A.S.settings.product_seasons={list:[{id:'spring',name:Y,start:'02-01'},{id:'summer',name:'S',start:'05-01'}],updatedAt:'1'};A.S.settings.product_tags={lists:{color:{add:[Y]}},updatedAt:'1'};A.S.articles.GP001.seasons=['spring'];A.S.articles.GP001.tags={color:[Y]};await A.load('all');h=A.run(pages);ok(h.includes('a&#34;&#62;')&&!/<img src=x/.test(h),'a season name and a new tag cannot carry code');
  // a new name
  A=await make();set(A,'GP001','name','Midnight Runner');await save(A,'GP001');await A.load('all');const ren=A.M().by.get('GP001');
  eq([ren.name,!!ren.two,ren.po.id,ren.trimsOther,ren.miss.includes('trims')],['Midnight Runner',false,'PO-2',false,false],'after a new name it is still one product: its POs and its trims are its own');
  A.run("allPOs=[...allPOs,{id:'PO-88',ts:9,code:'GP001',name:'Midnight Runner',fabric:'Later cloth',qty:5},{id:'PO-89',ts:10,code:'GP001',name:'Quite Another',fabric:'Wrong cloth',qty:5}]");eq(A.M().by.get('GP001').po.fab,'Later cloth','a PO with the new name counts too, one with another name does not');
  set(A,'GP001','trims',[{itemCode:'L1',itemName:'Main label',qtyPerPiece:2,pricePerUnit:5}]);eq(await save(A,'GP001'),{ok:true},'and its trims are saved without a question');
  ok(!!A.M().by.get('GS010').two,'two real products under one code are still shown');
  // leaving while a product is being created
  for(const away of [false,true]){A=await make();start(A);A.run("_plib.r={tab:'new',a:[]};location.hash='#library/new'");let go;A.box.slow=new Promise(x=>{go=x;});A.run('__c=_plibCreateNow()');await new Promise(x=>setTimeout(x,5));if(away)A.run("currentPage='po-create';location.hash=''");go();await A.run('__c');
    eq([!!A.S.articles.GS031,A.ctx.location.hash],[true,away?'':'#library/p/GS031'],away?'the product is made, and the page the person went to stays':'the new product opens');}
  // the code that is shown
  A=await make();A.S.tac_categories.GS={prefix:'GS',nextNumber:200};start(A);const said=()=>A.run("_plibNewCode(_plibView(_plibNewIt()))");eq(said(),'Looking up the next code.','no code is shown before the counter is read');await new Promise(x=>setTimeout(x,5));
  eq([said(),(await create(A)).codes],['The code will be GS200.',['GS200']],'the code shown is the code given');start(A);said();await new Promise(x=>setTimeout(x,5));eq(said(),'The code will be GS201.','and the next one after it');
  // another colour
  A=await fam();A.S.articles.CP001={code:'CP001',name:'Night Owl',category:'CP',active:true,group:'Tops',kind:'T-shirts',sizes:['M'],tags:{design:['Basic']},updatedAt:'2026-01-01T00:00:00.000Z'};await A.load('all');A.run("_plib.r={tab:'p',a:['CP001']}");await A.run("_plibDo('colour')");r=await create(A);
  ok(/colour/.test(r.err)&&Object.keys(A.S.articles).filter(c=>/^CP/.test(c)).length===1,'a new colour without its colour is not created');nset(A,'colour','Black');eq((await create(A)).codes,['CP019','CP001'],'it keeps the code letters of the first colour');
  A.run("_plib.r={tab:'p',a:['CP001']}");await A.run("_plibDo('colour')");nset(A,'colour','Olive');nset(A,'group','Tops');nset(A,'kind','Shirts');eq(A.run('_plibLetters(_plibView(_plibNewIt()))'),'GS','another category gives its own letters');
  // numbers that cannot be right
  for(const [f,v] of [['leadDays',-5],['leadDays',0],['leadDays',99999],['tags.gsm',-5],['tags.gsm',5],['tags.gsm',99999]]){A=await make();set(A,'GP001',f,v);r=await save(A,'GP001');ok(/must be between/.test(r.err)&&!A.tx.length&&draft(A).GP001,f+' '+v+' is refused, and what was typed stays');}
  A=await make();set(A,'GP001','leadDays',12);set(A,'GP001','tags.gsm',220);await save(A,'GP001');eq([A.S.articles.GP001.leadDays,A.S.articles.GP001.tags.gsm],[12,220],'usual ones are saved');set(A,'GP001','leadDays',null);await save(A,'GP001');eq(A.S.articles.GP001.leadDays,null,'and can be emptied');
  // the size chart
  A=await make();const cht=(...x)=>({img:'',rows:x.map(([m,v])=>({m,v}))});set(A,'GP001','sizeChart',cht(['Chest',{S:'19',M:'20'}],['Length',{S:'27'}]));await save(A,'GP001');
  const lastL=()=>{const l=A.S.articles.GP001.log.slice(-1)[0];return[l.from,l.to];};set(A,'GP001','sizeChart',cht(['Chest',{S:'29',M:'20'}],['Length',{S:'27'}]));await save(A,'GP001');eq(lastL(),['Chest S: 19','29'],'a changed number is named, with the old one');
  set(A,'GP001','sizeChart',cht(['Chest',{S:'29',M:'21'}]));await save(A,'GP001');eq(lastL(),['Chest M: 20, Length S: 27','Chest M: 21, Length S: empty'],'several too, and one that went');
  set(A,'GP001','sizeChart',null);await save(A,'GP001');eq(lastL(),['Chest S: 29, Chest M: 21','empty'],'and a chart that is removed');
  let qn='';A.ctx.poAsk=async q=>{qn=q;return null;};A.run("_plib.r={tab:'p',a:['GP001','chart']}");set(A,'GP001','sizeChart',cht(['Chest',{S:'abc',M:'-20',L:'20 1/2',XL:'20-21'}]));k0=A.tx.length;await A.run('_plibSaveNow(false)');ok(/Chest S: abc, Chest M: -20\. /.test(qn)&&A.tx.length===k0,'words and minus numbers are asked about; half inches and ranges are not');
  A.ctx.poAsk=async()=>true;await A.run('_plibSaveNow(false)');eq(A.S.articles.GP001.sizeChart.rows[0].v.S,'abc','and saved after a yes');
  // "Only this colour" stays with its product
  A=await fam();A.el('plib-body').contains=()=>false;for(const c of ['GP001','GP002'])A.S.articles[c].family='GP001.x';await A.load('all');const opn=c=>A.run(`_plibOpen({tab:'p',a:[${J(c)}]});_plibBar()`),segm=()=>/data-k="one" aria-pressed="true"/.test(A.el('plib-save-t').innerHTML);
  set(A,'GP001','leadDays',9);opn('GP001');await A.run("_plibDo('one')");ok(segm(),'chosen');set(A,'GP002','leadDays',4);opn('GP002');ok(!segm(),'another product starts with all colours');opn('GP001');ok(segm(),'the unsaved change of the first keeps its choice');
  await A.run('_plibSaveNow(false)');eq([A.S.articles.GP001.leadDays,A.S.articles.GP002.leadDays],[9,undefined],'and is saved so');opn('GP002');set(A,'GP001','leadDays',7);opn('GP001');ok(!segm(),'after that the choice is gone');
  // retiring, and several at once
  A=await make();let qq='';A.ctx.poAsk=async q=>{qq=q;return null;};A.run("allPOs=allPOs.map(p=>p.id==='PO-2'?Object.assign({},p,{currentStage:'cutting'}):Object.assign({},p,{currentStage:'completed'}));_plib.r={tab:'p',a:['GP001']}");set(A,'GP001','active',false);await A.run('_plibSaveNow(false)');
  ok(/Still open: PO-2 for Orbit/.test(qq)&&!A.tx.length&&draft(A).GP001,'an open PO is named before a product is retired, and No saves nothing');A.ctx.poAsk=async()=>true;await A.run('_plibSaveNow(false)');eq(A.S.articles.GP001.active,false,'Yes retires it');
  A.ctx.poAsk=async q=>{qq=q;return true;};qq='';A.run("_plib.r={tab:'p',a:['GO001']}");set(A,'GO001','active',false);await A.run('_plibSaveNow(false)');eq([qq,A.S.articles.GO001.active],['',false],'no question when no PO is open');
  A.run("_plib.r={tab:'products',a:[]};_plib.f=Object.assign(_plibNoF(),{show:'old',q:'orbit'});_plib.bk={ids:new Set(['GP001','GO001']),do:'use',sea:[],tag:'color',val:''}");ok(/1 not on this list now/.test(A.run('_plibBulkBar()')),'the bar says how many ticked products the search hides');
  await A.run("_plibDo('bkgo')");ok(/1 of them is not on the list you see now: Meadow Jacket \(GO001\)/.test(qq),'and the question names them');eq([A.S.articles.GP001.active,A.S.articles.GO001.active],[true,true],'retired products can be put back in use together');
  A.run("Object.assign(_plib.bk,{ids:new Set(['GP001']),do:'retire'});_plib.f=_plibNoF()");await A.run("_plibDo('bkgo')");ok(/PO-2/.test(qq)&&!/not on the list/.test(qq),'retiring several names the open POs');
  // what the library promises about New PO
  A=await make();A.run("_plib.r={tab:'p',a:['GP001']}");set(A,'GP001','fabricTypes',['Terry 300']);A.run('_plibBar()');h=A.el('plib-save-t').innerHTML;ok(/New PO uses them from the next PO/.test(h)&&!/trims apply/.test(h),'a fabric type is used from the next PO');
  set(A,'GP001','fabricTypes',[]);tr(A,[Object.assign({},lab,{qtyPerPiece:4})]);A.run('_plibBar()');h=A.el('plib-save-t').innerHTML;ok(/trims apply from the next PO/.test(h)&&!/New PO uses/.test(h),'trims are');
  const price=x=>{A.run(`_plibTrimEdit({dataset:{e:'trims',i:'0',z:'',w:'price'},value:${J(x)},closest:()=>null},_plibModel().by.get('GP001'))`);return view(A,'GP001').trims[0].pricePerUnit;};
  eq([price('1,500'),price('12,500.5'),price('2,5'),price('0,125'),price('7.25')],[1500,12500.5,2.5,0.125,7.25],'a comma for thousands is not read as a decimal');
  // garment dye
  A=await make();A.run("_plib.r={tab:'p',a:['GP001']}");const wash=(x,i)=>{A.run(`_plibEdit({dataset:{e:'tags.washed',i:${J(i)}},value:${J(x)},closest:()=>null})`);return view(A,'GP001')['tags.washed'];};
  eq([wash('Gradient','+'),wash('Faded','+'),wash('','Garment dye'),wash('','Faded')],[['Gradient'],['Garment dye','Faded'],['Garment dye','Faded'],['Garment dye']],'a wash look brings Garment dye along, a gradient does not');
  s.section('Important, less important, and saving at any time');
  const CH=A.run('_PLIB_CHECKS'),gaps=(X,c)=>X.run(`plibGaps(_plibGet(${J(c)}))`),keys=l=>l.map(g=>g.k),marks=(X,c)=>X.run(`(()=>{const it=_plibGet(${J(c)});return _plibMarks(it,_plibView(it));})()`),page=(X,c,t)=>X.run(`_plib.r=_plibParse('#library/'+${J(c==='new'?'new':'p/'+c)}+${J(t?'/'+t:'')});_plibProduct(_plibModel(),${J(c)},${J(t||'')})`),foot=X=>{X.run('_plibBar()');return X.el('plib-save-t').innerHTML;};
  eq([CH.filter(c=>c[2]).map(c=>c[0]),CH.filter(c=>!c[2]).map(c=>c[0])],[['pic','code','fab','colour','sizes','work'],['chart','trims','season','tags','bars']],'one list, the important ones first');
  ok(CH.every(c=>c.length===7&&c.every(x=>x!==undefined)&&A.run('_PLIB_GRP').some(t=>t[0]===c[3])),'each has a label, an importance, a group, a field and its words');
  const bare={pos:POS.slice(0,4)};A=await make(bare);eq(gaps(A,'GO001').map(g=>[g.k,g.label,g.imp,g.grp]),[['pic','Picture',true,'pic'],['fab','Fabric type',true,'fab'],['colour','Colour',true,'name'],['sizes','Sizes',true,'sizes'],['work','Extra work',true,'work'],['chart','Size chart',false,'chart'],['trims','Trims',false,'trims'],['season','Season',false,'season'],['tags','Tags',false,'tags'],['bars','Barcodes',false,'bars']],'what is missing, with its group');
  eq(keys(gaps(A,'GO001')),A.M().by.get('GO001').miss,'the page, the cards and the missing list say the same');
  set(A,'GO001','fabricTypes',['Fleece']);set(A,'GO001','colour','Olive');eq([keys(gaps(A,'GO001')).slice(0,3),A.M().by.get('GO001').miss.includes('fab')],[['pic','sizes','work'],true],'typed counts as filled on the page, and on the cards only once it is saved');
  set(A,'GO001','fabricTypes',[' ']);ok(keys(gaps(A,'GO001')).includes('fab'),'a space is not an answer');
  set(A,'GO001','work',{printing:{vendor:' '}});eq([keys(gaps(A,'GO001')).includes('work'),marks(A,'GO001')['work.printing'],marks(A,'GO001').work,A.run("_plibNeed(_plibGet('GO001'),_plibView(_plibGet('GO001')))").pop()],[true,['need','Add the vendor'],undefined,'a vendor'],'work without a vendor is not finished, and the vendor asks for it');
  set(A,'GO001','work',{});ok(!keys(gaps(A,'GO001')).includes('work'),'"No extra work" is an answer');
  eq([gaps(A,'GB009'),gaps(A,'GP050')],[[],[]],'nothing is asked for a retired product or old stock');
  B=app(bare);['articles','shopify_articles','trim_templates','shopify_article_summary'].forEach(x=>B.bad.add(x));B.S.shopify_articles={};await B.load();B.run("_plibD.art={GO001:{code:'GO001',name:'Meadow Jacket',active:true}};_plibM=null");eq(keys(gaps(B,'GO001')),['fab','work','chart','season','tags'],'what did not load is never called missing');
  // one detail
  A=await make(bare);set(A,'GO001','fabricTypes',['Fleece']);A.run("_plib.r={tab:'p',a:['GO001']}");h=foot(A);ok(/4 important details are missing/.test(h)&&!A.el('plib-sv').disabled&&!A.el('plib-sv').hidden&&A.el('plib-ok').hidden,'one detail typed: Save is on, no greyed Approve, and the bar says what is left');
  await A.run('_plibSaveNow(false)');eq([A.S.articles.GO001.fabricTypes,Object.keys(A.tx[0].v).sort()],[['Fleece'],['fabricTypes','log','updatedAt','updatedBy']],'and that one detail is saved alone');
  h=foot(A);ok(/Nothing is changed/.test(h)&&A.el('plib-sv').disabled&&!A.el('plib-sv').hidden,'nothing changed: said, Save stays in its place');
  A.run("_plib.r={tab:'p',a:['GP001','name']}");h=foot(A);ok(/2 important details are missing/.test(h)&&A.el('plib-ok').hidden,'a suggestion does not count as an answer');for(const f of ['fab','work']){A.run(`_plib.r.a=['GP001','${f}']`);h=foot(A);ok(/Chosen for you, not saved yet/.test(h)&&!A.el('plib-sv').disabled,f+': the suggestion can be saved with one press');await A.run('_plibSaveNow(false)');}
  h=foot(A);ok(/Nothing is changed/.test(h)&&!A.el('plib-ok').hidden,'Approve comes when nothing important is missing');
  A.S.articles.GP001.colour='Slate';await A.load('all');set(A,'GP001','colour','');A.run('_plibBar()');ok(A.el('plib-ok').hidden,'and goes when an important detail is emptied');r=await save(A,'GP001',true);ok(/a colour/.test(r.err)&&!A.S.articles.GP001.approved,'the save itself checks the same list');
  // one wrong field
  A=await make();set(A,'GP001','leadDays',900);set(A,'GP001','colour','Red');set(A,'GP001','trims',[{itemCode:'',itemName:'Zp',qtyPerPiece:1}]);set(A,'GP001','seasons',['winter']);A.run("_plib.r={tab:'p',a:['GP001']}");await A.run('_plibSaveNow(false)');
  eq([A.S.articles.GP001.colour,A.S.articles.GP001.seasons,A.S.articles.GP001.leadDays,A.tx.length,Object.keys(draft(A).GP001).sort()],['Red',['winter'],undefined,1,['leadDays','trims']],'a wrong number and a half typed trim do not hold back the others');
  h=foot(A);ok(/The rest is saved\. Not saved: (making time, trims|trims, making time)/.test(h)&&marks(A,'GP001').leadDays[0]==='bad'&&/between 1 and 365/.test(marks(A,'GP001').leadDays[1])&&/Zp/.test(marks(A,'GP001').trims[1]),'they are named and marked with the reason');
  eq(A.run('_plibPt()'),'season','and the group of the first one opens');set(A,'GP001','leadDays',9);ok(!marks(A,'GP001').leadDays,'corrected: the mark goes');await A.run('_plibSaveNow(false)');eq([A.S.articles.GP001.leadDays,Object.keys(draft(A).GP001)],[9,['trims']],'and it is saved');
  A=await make();set(A,'GP001','sizes',[]);r=await save(A,'GP001');ok(/Keep at least one size/.test(r.err)&&/Nothing was saved/.test(r.err)&&!A.tx.length,'only a wrong field: nothing is saved, and it says so');
  A=await make();A.S.articles.GO001.bars={M:'GO001-M'};A.S.articles.GH001.bars={XL:'GP001-XL'};await A.load('all');set(A,'GP001','sizes',['S','XL']);set(A,'GP001','colour','Red');r=await save(A,'GP001');ok(/GP001-XL is already on/.test(r.left.sizes)&&A.S.articles.GP001.colour==='Red'&&!A.S.articles.GP001.sizes,'a barcode that is taken holds back only the sizes');
  A=await make();A.ctx.poAsk=async()=>null;A.run("_plib.r={tab:'p',a:['GP001']}");set(A,'GP001','active',false);set(A,'GP001','sizeChart',{img:'',rows:[{m:'Chest',v:{S:'abc'}}]});set(A,'GP001','colour','Red');await A.run('_plibSaveNow(false)');eq([A.S.articles.GP001.colour,A.S.articles.GP001.active,A.S.articles.GP001.sizeChart,Object.keys(draft(A).GP001).sort()],['Red',true,undefined,['active','sizeChart']],'"No" to a question leaves out only what was asked about');
  A=await make();A.ctx.poAsk=async()=>true;start(A);nset(A,'leadDays',900);A.run("_plib.r={tab:'new',a:[]}");await A.run('_plibCreateNow()');eq([A.S.articles.GS031.leadDays,draft(A).GS031.leadDays.v,A.ctx.location.hash],[undefined,900,'#library/p/GS031/season'],'a new product too: the wrong field goes along to its page');
  A=await make();A.run("_plib.r={tab:'new',a:['trims']}");nset(A,'name','Night Shirt');h=foot(A);ok(/To create it, fill:<\/b> category, sizes\./.test(h)&&!A.el('plib-sv').disabled,'a new product: what is needed to create it');await A.run('_plibCreateNow()');eq([A.run('_plibPt()'),A.tx.length],['name',0],'Create opens the first of them');
  // groups and links
  A=await make();const pt=h=>A.run(`_plib.r=_plibParse(${J(h)});[_plib.r.tab,_plibPt()]`);eq(['#library/p/GP001','#library/p/GP001/M','#library/p/GP001/One%20size','#library/p/GP001/trims','#library/p/GP001/chart','#library/p/GP001/past','#library/new','#library/new/trims'].map(pt).map(x=>x[1]),['fab','bars','bars','trims','chart','past','name','trims'],'no group in the link: the first one that is not finished; a size opens the barcodes');
  ok(/class="on" aria-current="true"><th scope="row">M</.test(page(A,'GP001','M')),'with the size marked');ok(/data-e="colour"/.test(page(A,'GP001','name'))&&!/data-e="colour"/.test(page(A,'GP001','fab')),'one group is open at a time');
  set(A,'GP001','colour','Typed');A.run("_plib.r=_plibParse('#library/p/GP001/name');_plibPtGo('trims')");eq([A.ctx.location.hash,A.run('_plibPt()')],['#library/p/GP001/trims','trims'],'a group is in the address');A.run("_plibPtGo('name')");ok(/value="Typed"/.test(page(A,'GP001','name')),'and what was typed is still there');
  const all=A.run("__all('GP001')");ok(Object.keys(A.run('_PLIB_F')).filter(f=>!['group','kind','images','family','fabricTypes','work'].includes(f)).every(f=>all.includes(`data-e="${f}"`)||f==='sizeChart'&&/data-k="row"/.test(all))&&['cg','kind','pick'].every(k=>all.includes(`data-k="${k}"`))&&['fabricTypes','work'].every(f=>all.includes(`data-f="${f}"`))&&/data-up="images"/.test(all)&&/Open POs/.test(all)&&/Price/.test(all)&&/Barcode/.test(all)&&/Add a colour/.test(all),'no detail was lost');
  const rail=h=>Object.fromEntries([...h.matchAll(/data-pt="(\w+)" class="(\w*)".*?<b>(.*?)<\/b>/g)].map(m=>[m[1],[m[2],m[3]]]));
  A=await make(bare);h=page(A,'GO001');eq([rail(h).fab,rail(h).chart,rail(h).past],[['need','Missing'],['soft','Not filled'],['','No open PO']],'the list says what is missing, loud when it is important');eq((h.match(/>Important</g)||[]).length,1,'the word Important is there once');
  set(A,'GO001','fabricTypes',['Fleece']);eq(rail(page(A,'GO001')).fab,['draft','Not saved'],'typed is not called done');await save(A,'GO001');eq(rail(page(A,'GO001')).fab,['ok','Fleece'],'saved: the value is in the list');
  h=page(await capApp(),'GHW001');ok(!/class="(need|soft|sug)"/.test(h),'a cap with everything: every group is done');
  A.run("_plib.seen={};_plib.r=_plibParse('#library/p/GO001/fab')");await A.run('_plibNextNow()');eq([A.run('_plibPt()'),A.tx.length],['sizes',1],'Next goes to the next group that is not finished, and saves nothing by itself');
  A=await make();const nextG=async()=>{await A.run('_plibNextNow()');return[A.ctx.location.hash,A.S.articles.GP001.fabricTypes];};A.run("_plib.seen={};_plib.r=_plibParse('#library/p/GP001')");eq(await nextG(),['#library/p/GP001/work',['New Jersey']],'Save and next: the suggestion on screen is saved, the next group opens');
  A.run("_plib.list=['GP001','GS031','GB009','GO001'];_plib.seen={id:'GP001',chart:1,trims:1,season:1,tags:1}");await A.run('_plibNextNow()');eq(A.ctx.location.hash,'#library/p/GO001','nothing left here: the next product of the list with something missing');
  // the choices
  A=await make();const picks=(f,c,q)=>A.run(`(()=>{const it=_plibGet(${J(c||'GP001')});_plib.fq=${J(q||'')};return _plibPicks(${J(f)},it,_plibView(it));})()`);eq([picks('fabricTypes')[0].t,picks('fabricTypes')[0].s],['New Jersey','From PO-2'],'the fabric of the last PO comes first');
  h=picks('fabricTypes','GP001','new jersy');eq([h[0].t,h[0].s,h[h.length-1].t,h[h.length-1].add],['New Jersey','Do you mean this one?','new jersy',true],'a near double shows the one we have first, and a new one can still be added');
  h=picks('fabricTypes','GP001','NEW-JERSEY');eq([h[0].v,h.some(x=>x.add)],[['New Jersey'],false],'another spelling of the same name is the same fabric');ok(!A.run("_plibNear('terry220','terry280')")&&A.run("_plibNear('terryfleece','teryfleece')"),'another weight is another fabric');A.run("_plib.fq=''");
  A.run("_plib.r=_plibParse('#library/p/GP001/work')");A.run("_plibPick('work|1')");eq(draft(A).GP001.work.v,{printing:{vendor:'Asghar Printing'}},'extra work: one press, with the usual vendor');ok(!A.tx.length,'a choice is not saved by itself');
  // one by one
  const fillApp=async o=>{const X=await make(o);X.el('plib-body').contains=()=>false;X.run("_plib.r=_plibParse('#library/fill/fab');_plibPaint();__q=()=>_plib.q&&[_plib.q.i,(_plibFillIt()||{}).id]");return X;},wait=X=>X.run('_plibFS.run'),pick=(X,t)=>X.run(`(()=>{const it=_plibFillIt(),L=_plibPicks('fabricTypes',it,_plibView(it));return _plibPick('fabricTypes|'+L.findIndex(o=>o.t===${J(t)}));})()`);
  A=await fillApp();const row=A.run('_plib.q.L.map(o=>o.ids[0])');ok(row.length>2&&row.every(c=>A.M().by.get(c).miss.includes('fab'))&&/Which fabric\?/.test(A.el('plib-body').innerHTML),'only products that miss it');const hot=A.run('_plib.q.L.map(o=>o.hot)');eq(hot,[...hot].sort((a,b)=>b-a),'what sells or is being made comes first');
  A.run('_plib.fq="Waffle 240"');pick(A,'Waffle 240');eq([A.run('__q()'),!!A.S.articles[row[0]].fabricTypes],[[1,row[1]],false],'one press: the next product is there before the save is done');await wait(A);eq(A.S.articles[row[0]].fabricTypes,['Waffle 240'],'and it is saved behind it');
  A.run('_plibDo("fskip")');eq([A.run('__q()'),A.S.articles[row[1]].fabricTypes],[[2,row[2]],undefined],'Skip saves nothing');await A.run('_plibDo("fback")');await A.run('_plibDo("fback")');A.run('_plib.fq="Drill 9"');pick(A,'Drill 9');await wait(A);eq(A.S.articles[row[0]].fabricTypes,['Drill 9'],'Back corrects an answer');
  A.box.fail=new Error('net');A.run('_plib.fq="Rib 1"');pick(A,'Rib 1');await wait(A);h=A.el('plib-body').innerHTML;ok(h.includes('1 product not saved')&&h.includes(A.M().by.get(row[1]).name)&&A.run('__q()')[0]===2&&draft(A)[row[1]],'a failed save is named, the answer stays, the work goes on');
  A.box.fail=null;await A.run('_plibDo("fagain")');await wait(A);ok(A.S.articles[row[1]].fabricTypes[0]==='Rib 1'&&!/not saved/.test(A.el('plib-body').innerHTML)&&!draft(A)[row[1]],'Try again saves it');
  A.run(`_plib.r=_plibParse('#library/p/${row[2]}')`);set(A,row[2],'fabricTypes',['Mine']);A.S.articles[row[2]].fabricTypes=['Theirs'];A.S.articles[row[2]].updatedAt='2026-02-02T00:00:00.000Z';A.run(`_plib.r=_plibParse('#library/fill/fab');_plibFillPut('${row[2]}','fab')`);await wait(A);ok(A.S.articles[row[2]].fabricTypes[0]==='Theirs'&&/someone changed it meanwhile/.test(A.run('_plibFillBad()')),'someone else changed the same detail: theirs stays, and it is said');
  eq(A.run(`(()=>{const t=[...'x'].length;return['#library/fill/fab','#library/fill/code','#library/fill'].map(h=>_plibParse(h).tab)})()`),['fill','missing','missing'],'only a detail that can be chosen has the screen');
  A=await fam();A.el('plib-body').contains=()=>false;for(const c of ['GP001','GP002','GP003']){A.S.articles[c].family='GP001.x';delete A.S.articles[c].fabricTypes;}A.S.articles.GP003.fabricTypes=['Own cloth'];await A.load('all');A.run("_plib.r=_plibParse('#library/fill/fab');_plibPaint()");const u=A.run("_plib.q.L.findIndex(o=>o.ids.length>1)");eq(A.run(`_plib.q.L[${u}].ids`).sort(),['GP001','GP002'],'colours that miss it are asked once');
  A.run(`_plibFillTo(${u});_plib.fq='Shared 1'`);ok(/All 3 colours/.test(A.el('plib-body').innerHTML),'and it says for how many');pick(A,'Shared 1');await wait(A);eq(['GP001','GP002','GP003'].map(c=>A.S.articles[c].fabricTypes),[['Shared 1'],['Shared 1'],['Own cloth']],'a colour with its own value keeps it');
  A=await fam();A.el('plib-body').contains=()=>false;for(const c of ['GP001','GP002']){A.S.articles[c].family='GP001.x';delete A.S.articles[c].fabricTypes;}await A.load('all');A.run("_plib.r=_plibParse('#library/fill/fab');_plibPaint();_plibFillTo(_plib.q.L.findIndex(o=>o.ids.length>1))");const c1=A.run('_plibFillIt().id');await A.run("_plibDo('one')");A.run("_plib.fq='Only 1'");pick(A,'Only 1');await wait(A);const c2=A.run('_plibFillIt().id');eq([A.S.articles[c1].fabricTypes,A.S.articles[c2].fabricTypes,[c1,c2].sort()],[['Only 1'],undefined,['GP001','GP002']],'only this colour: the other one is asked next');
  h=A.run("_plibMissing(_plibModel(),'vendor')");ok(/without extra work/.test(h)&&h.indexOf('>Picture<')<h.indexOf('>Size chart<')&&/Less important/.test(h),'Missing details: the same list, and an older link still opens');
  A=await make();A.S.articles.GO001.tags={design:['Embroidered'],washed:['Garment dye']};await A.load('all');eq([A.run("_plibLead(_plibGet('GO001'),_plibView(_plibGet('GO001'))).days"),/as its tags say/.test(page(A,'GO001','season'))],[17,true],'no answer on extra work: the making time follows its tags, as in New PO');
  A.S.articles.GO001.tags={design:['Printed'],method:['Sublimation']};await A.load('all');eq(A.run("_plibLead(_plibGet('GO001'),_plibView(_plibGet('GO001'))).days"),13,'printed by sublimation only: 3 days, not 6');
  eq([A.run("_plibFromPO([{id:'PO-9',jobCopies:{},work:{sublimation:true},embellishment:{required:true}}],[])"),A.run("_plibFromPO([{id:'PO-9',jobCopies:{},embellishment:{required:true}}],[]).unsure")],[{id:'PO-9',fab:'',unsure:false,work:{sublimation:{vendor:'Aqib Sublimation'}}},true],'sublimation from the last PO, with its usual vendor');
  {const P=w=>A.run("_plibPicks('work',_plibGet('GO001'),{work:"+JSON.stringify(w)+"})").map(o=>o.t),l=P(null);eq([l.length,l[7],l[8],P({printing:{vendor:'x'},embroidery:{vendor:'y'},sublimation:{vendor:'z'}}).pop()],[12,'Printing, Embroidery, Garment dye','Sublimation','Printing, Embroidery, Sublimation'],'sublimation among the choices, after the old ones; a rarer mix that is saved is there too');
    set(A,'GO001','work',{sublimation:{vendor:''}});eq(A.run("plibGaps(_plibGet('GO001'),_plibView(_plibGet('GO001'))).some(g=>g.k==='work')"),true,'sublimation without a vendor still counts as missing');}
  set(A,'GO001','work',{});eq(A.run("_plibLead(_plibGet('GO001'),_plibView(_plibGet('GO001'))).days"),10,'an answer wins over the tags');
  return s;
};
module.exports.app=app;module.exports.store=store;   // for tests/product-library-load.test.js
