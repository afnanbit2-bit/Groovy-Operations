/* Project Denim - stage 1 (Dec 2026): js/project-denim.js run over the harness, tests/ph-dom.js's small DOM and an in-memory Firestore.
   Held: the audience (JS list = rules emails, Arfat / Raees / Uzaib / a worker / QA refused, the page too), the title matcher (all 17 titles,
   odd spacing, pipe vs dash, caps refused), grouping with blank SKUs, negative stock never clamped, an unread snapshot is "unavailable" not 0,
   a failed registry read is an error card naming the collection, import = ONE batch, idempotent, never rewrites addedAt, remove = active:false only,
   PD_PRODUCT_FIELDS = the rules' list, no browser dialogs, stored strings only through textContent, no literal colour in the CSS block.
   NOT proved: real Firestore / the rules engine (tests/rules-emulator-*.js would), a real screen (tests/smoke-layout.js fragment), the live catalog. */
'use strict';
const fs=require('fs'),path=require('path');
const harness=require('./harness');
const domkit=require('./ph-dom');
const {suite,ROOT}=harness;
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC=read('js/project-denim.js');
const RULES=read('firestore.rules').replace(/\r/g,'');
const CSS=read('css/main.css').replace(/\r/g,'');
const J=JSON.stringify;
const settle=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setTimeout(r,0));};
const USERS={afnan:{u:'afnan',name:'Afnan',role:'owner'},ammar:{u:'ammar',name:'Ammar',role:'owner'},mustafa:{u:'mustafa',name:'Mustafa',role:'manager'},
  arfat:{u:'arfat',name:'Arfat',role:'manager'},raees:{u:'raees',name:'Raees',role:'store'},uzaib:{u:'uzaib',name:'Uzaib',role:'viewer'},
  asghar:{u:'asghar',name:'Asghar',role:'worker'},qa:{u:'claude',name:'Claude',role:'qa'}};
const TITLES=['Shibuya Chino Pants | Tobacco Brown','Shibuya Chino Pants | Olive','Classic Straight Leg | Raw Black','Classic Straight Leg | Natural','Classic Straight Leg | Vintage Light Blue','Classic Straight Leg | Raw Indigo','Shadow Black | Bootcut','Deep Blue | Bootcut','Relaxed Wide Leg | Heritage Blue','Relaxed Wide Leg | Fade Black','Relaxed Wide Leg | Petro Denim','Relaxed Wide Leg | Rust','Relaxed Wide Leg | Garda','Relaxed Wide Leg | Ash Fade','Super Baggy | Nightfall','Super Baggy | Stone Blue','Super Baggy | Black Gold'];
const HOSTILE='<img src=x onerror=alert(1)>';

// A catalog: the 17 Babar products (7 waist sizes; some blank SKUs), a cap, a non-listed GD range product, a non-denim tee, a Groovy denim.
function catalog(extra){
  const rows={};let vid=1000,inv=5000;
  const add=(pid,title,type,skuBase,sizes,o)=>{o=o||{};sizes.forEach(sz=>{vid++;inv++;rows['shopify_products/'+vid]={product_id:pid,product_title:title,product_type:type,status:o.status||'active',size:String(sz),color:'',option3:'',
    sku:o.blank?'':skuBase+'-'+sz,inventory_item_id:inv,price:'6990',image_url:o.img||''};});};
  TITLES.forEach((t,i)=>add(8000+i,t,'Denim','GD'+String(16+i).padStart(3,'0'),[26,28,30,32,34,36,38],{blank:i===3,img:'https://cdn.shopify.com/s/f'+i+'.jpg'}));
  add(9001,'Distressed Denim // Black','Denim Cap','GHW006',['Default Title']);
  add(9002,'Relaxed Wide Leg | Coffee','Denim','GD022',[28,30]);
  add(9003,'Effortless Tee','Basic Tee','GST073',['S','M']);
  add(9004,'CORE Denim | Black','Denim','GD001',[28,30]);
  add(9005,'Trucker Hat','Trucker Cap','GHW009',['One']);
  if(extra)extra(add,rows);
  return rows;
}
function snapshotFor(rows,negVariant){
  const items={};
  Object.keys(rows).forEach(k=>{const r=rows[k];items[String(r.inventory_item_id)]={available:3,variant_id:k.split('/')[1],sku:r.sku};});
  if(negVariant){const k=Object.keys(rows).find(x=>rows[x].product_id===8000);items[String(rows[k].inventory_item_id)].available=-2;}
  return{date:'2026-12-07',snapshot_at:{toMillis:()=>Date.now()-3600000},items};
}
function mkEnv(o){
  o=o||{};
  const store=Object.assign({},o.store||catalog());
  const log={batches:[],updates:[],sets:[],reads:[]};
  const fail=o.fail||{};
  const err=()=>{const e=new Error('Missing or insufficient permissions.');e.code='permission-denied';return e;};
  const colOf=r=>r.path.split('/')[0];
  const api={
    db:{},
    collection:(db,c)=>({path:c,kind:'col'}),
    doc:(db,c,id)=>({path:c+'/'+id,kind:'doc'}),
    where:(f,op,v)=>({where:[f,op,v]}),orderBy:()=>({}),limit:()=>({}),
    query:(c,...q)=>Object.assign({},c,{q}),
    getDocs:async q=>{
      const c=colOf(q);log.reads.push(c);
      if(fail[c])throw err();
      let ks=Object.keys(store).filter(k=>k.split('/')[0]===c&&k.split('/').length===2);
      (q.q||[]).forEach(f=>{if(f.where)ks=ks.filter(k=>store[k][f.where[0]]===f.where[2]);});
      const docs=ks.map(k=>({id:k.split('/')[1],data:()=>JSON.parse(JSON.stringify(store[k]))}));
      return{forEach:fn=>docs.forEach(fn),docs,metadata:{fromCache:false}};
    },
    getDoc:async r=>{const c=colOf(r);log.reads.push(c);if(fail[c])throw err();const d=store[r.path];return{exists:()=>!!d,data:()=>d&&JSON.parse(JSON.stringify(d))};},
    writeBatch:()=>{const ops=[];const b={set:(r,d)=>ops.push({op:'set',path:r.path,data:d}),update:(r,d)=>ops.push({op:'update',path:r.path,data:d}),
      commit:async()=>{if(fail.commit)throw err();log.batches.push(ops);ops.forEach(x=>{if(x.op==='set')store[x.path]=x.data;else store[x.path]=Object.assign({},store[x.path],x.data);});}};return b;},
    updateDoc:async(r,d)=>{if(fail.update)throw err();log.updates.push({path:r.path,data:d});store[r.path]=Object.assign({},store[r.path],d);},
    setDoc:async(r,d)=>{log.sets.push({path:r.path,data:d});store[r.path]=d;},
    navigator:{onLine:o.offline?false:true}
  };
  const src=o.src||SRC;
  const a=harness.loadApp({files:[],session:o.session===undefined?USERS.afnan:o.session,currentPage:'project-denim',globals:Object.assign({},api,o.globals||{})});
  const dom=domkit.install(a.ctx);const _clk=dom.click.bind(dom);dom.click=n=>n?_clk(n):null;
  a.ctx.console={warn(){},log(){},error(){}};
  ['pdv2-roles','pdv2-partner'].forEach(f=>require('vm').runInContext(read('js/'+f+'.js'),a.ctx,{filename:f+'.js'})); // the audience (who may see / do what) and the partner loaders
  require('vm').runInContext(read('js/pdv2-ui.js'),a.ctx,{filename:'pdv2-ui.js'});
  ['pdv2-restock','pdv2-ledger','pdv2-costs','pdv2-chat'].forEach(f=>require('vm').runInContext(read('js/'+f+'.js'),a.ctx,{filename:f+'.js'})); // the page's own nav and statement call into these
  require('vm').runInContext(src,a.ctx,{filename:'project-denim.js'});
  a.run("_pdView='stock'"); // Stage 2 opens on the Parcels view; these Stage 1 checks look at the stock view (tests/project-denim-parcels.test.js holds the parcels)
  return{a,dom,store,log,R:c=>a.run(c),text:()=>dom.main.textContent,
    cards:()=>dom.byClass(dom.main,'pd-card'),
    btn:label=>dom.all(dom.main,n=>n.tagName==='BUTTON'&&n.textContent.indexOf(label)===0)[0],
    page:async()=>{a.ctx.pdRenderPage('project-denim');await settle();}};
}
const seedRegistry=(store,ids,extra)=>ids.forEach(id=>{store['project_denim_products/'+id]=Object.assign({productId:String(id),title:'T'+id,supplier:'Babar Enterprise',active:true,addedAt:1,addedBy:'afnan',updatedAt:1,updatedBy:'afnan'},extra||{});});

async function checks(src,only){
  const o={};
  src=src||SRC;
  // audience
  for(const u of Object.keys(USERS)){const E=mkEnv({src,session:USERS[u]});o['audience: '+u+' '+(['afnan','ammar','mustafa'].indexOf(u)>-1?'sees':'is refused')]=E.R('pdCanSee()')===(['afnan','ammar','mustafa'].indexOf(u)>-1);}
  {const E=mkEnv({src});E.a.ctx.session=null;o['audience: no session fails closed']=E.R('pdCanSee()')===false;}
  {const E=mkEnv({src,session:USERS.arfat});await E.page();
    o['page: a refused account gets the restricted note and no data read']=/restricted/i.test(E.text())&&E.log.reads.length===0&&E.cards().length===0;}
  {const E=mkEnv({src,session:USERS.arfat});E.R('pdImportSelected()');const r=await E.R('pdImportSelected()');o['writes: a refused account cannot import or remove']=r.code==='forbidden'&&(await E.R('pdRemove("1")')).code==='forbidden'&&E.log.batches.length===0&&E.log.updates.length===0;}
  // matcher
  {const E=mkEnv({src});
    o['matcher: all 17 titles match their own index']=TITLES.every((t,i)=>E.R('pdBabarIndex('+J(t)+')')===i);
    o['matcher: odd spacing, case and a dash instead of the pipe']=E.R('pdBabarIndex("  classic   straight leg -  RAW black ")')===2&&E.R('pdBabarIndex("Super Baggy|Nightfall")')===14&&E.R('pdBabarIndex("Relaxed Wide Leg – Rust")')===11;
    o['matcher: a near title is not matched']=E.R('pdBabarIndex("Classic Straight Leg | Raw Blue")')===-1&&E.R('pdBabarIndex("")')===-1;
    o['matcher: caps are refused']=E.R('pdIsCap({productType:"Denim Cap",title:"x"})')===true&&E.R('pdIsCap({productType:"Denim",title:"Trucker Cap"})')===true&&E.R('pdIsCap({productType:"Denim",title:"Capri Denim"})')===false;
    o['sizes: waist sizes sort numerically (26, 28 ... 38, not 100 before 26)']=J(E.R('["38","26","100","30"].sort(pdSizeCompare)'))===J(['26','30','38','100']);
  }
  // grouping and candidates
  {const E=mkEnv({src});
    const rows=Object.keys(catalog()).map(k=>Object.assign({id:k.split('/')[1]},catalog()[k]));
    const prods=E.R('pdGroupCatalog('+J(rows)+')');
    const p3=prods.find(p=>p.productId==='8003');
    o['group: by product_id, 7 variants each, sizes sorted']=prods.length===22-0&&p3.variants.length===7&&p3.variants.map(v=>v.size).join()==='26,28,30,32,34,36,38';
    o['group: blank-SKU variants are kept (counted by product, not dropped)']=p3.variants.every(v=>v.sku==='')&&p3.variants.every(v=>v.variantId);
    const r=E.R('pdCandidates('+J(prods)+')');
    const ids=r.candidates.map(c=>c.product.productId);
    o['candidates: 17 matched, the cap and the tee are not offered']=r.candidates.filter(c=>c.matched>=0).length===17&&ids.indexOf('9001')<0&&ids.indexOf('9003')<0&&ids.indexOf('9005')<0;
    o['candidates: a GD016-033 product not on the list is "possible", unticked-by-default flag']=r.candidates.some(c=>c.product.productId==='9002'&&c.possible===true&&c.matched===-1);
    o['candidates: GD001 (Groovy denim outside the range) is not "possible"']=r.candidates.filter(c=>c.possible).length===1;
    o['candidates: unmatched list titles are named']=J(E.R('pdCandidates('+J(prods.filter(p=>p.productId!=='8014'))+').missing'))===J([TITLES[14-0]===undefined?'':TITLES[14]]);
  }
  // loading + page states
  {const rows=catalog();const E=mkEnv({src,store:Object.assign({},rows,{'shopify_inventory_snapshots/2026-12-07':snapshotFor(rows,true)})});
    seedRegistry(E.store,[8000,8001,9999]);E.R('Date.now');
    const st=E.store;E.R('pdPktDay=function(){return "2026-12-07"}');
    await E.page();
    o['page: renders one card per active registry product']=E.cards().length===3;
    o['page: a registry product missing from the catalog is shown as not found (not dropped, not zero)']=/Not found in the Shopify catalog/.test(E.text());
    const c0=E.cards().find(c=>c.textContent.indexOf('Shibuya Chino Pants | Tobacco Brown')>-1);
    o['stock: a negative stays negative and says oversold (glyph + word)']=!!c0&&/▼ -2/.test(c0.textContent)&&/oversold/.test(c0.textContent);
    o['stock: negative is not added into the units total (6 other sizes x 3 = 18)']=!!c0&&/18 units in stock/.test(c0.textContent.replace(/\s+/g,' '))||(c0&&/18units in stock/.test(c0.textContent));
    o['page: seven waist-size cells in order']=!!c0&&dom0(E,c0).join()==='26,28,30,32,34,36,38';
    o['header: names the supplier and the snapshot age']=/Supplier: Babar Enterprise/.test(E.text())&&/Stock as of 7 Dec 2026/.test(E.text());
  }
  function dom0(E,card){return E.dom.byClass(card,'pd-cell-sz').map(n=>n.textContent);}
  {const rows=catalog();const E=mkEnv({src,store:rows,fail:{shopify_inventory_snapshots:true}});seedRegistry(E.store,[8000]);await E.page();
    const c=E.cards()[0];
    o['snapshot unreadable: stock says unavailable, never 0']=!!c&&/Stock unavailable/.test(c.textContent)&&!/0 units/.test(c.textContent)&&/shopify_inventory_snapshots/.test(E.text());
    o['snapshot unreadable: the tiles show a dash, not 0 units']=E.dom.byClass(E.dom.main,'pd-tile').some(t=>/Units in stock/.test(t.textContent)&&/—/.test(t.textContent));}
  {const rows=catalog();const E=mkEnv({src,store:rows});seedRegistry(E.store,[8000]);await E.page();
    o['no snapshot at all: says so and shows unavailable']=/No stock snapshot/.test(E.text())&&/Stock unavailable/.test(E.cards()[0].textContent);}
  {const E=mkEnv({src,fail:{project_denim_products:true}});await E.page();
    o['registry unreadable: an error card naming the collection and the republish']=/project_denim_products/.test(E.text())&&/republish firestore\.rules/.test(E.text())&&E.dom.byClass(E.dom.main,'pd-alert').length>=1;
    o['registry unreadable: it does NOT show the empty-registry explanation']=!/No products are in Project Denim yet/.test(E.text());}
  {const E=mkEnv({src,fail:{shopify_products:true}});seedRegistry(E.store,[8000]);await E.page();
    o['catalog unreadable: names shopify_products and shows no invented stock']=/shopify_products/.test(E.text())&&!/not found in the shopify catalog/i.test(E.text());}
  {const E=mkEnv({src});await E.page();o['empty registry: explains and points to Import']=/No products are in Project Denim yet/.test(E.text())&&/Import from Shopify/.test(E.text());}
  // import
  {const rows=catalog();const E=mkEnv({src,store:Object.assign({},rows,{'shopify_inventory_snapshots/2026-12-07':snapshotFor(rows)})});
    await E.page();
    E.dom.click(E.btn('Import from Shopify'));await settle();
    const ticked=E.dom.all(E.dom.main,n=>n.tagName==='INPUT'&&n.checked).length;
    o['import: the 17 matched are auto-ticked, the possible one is not']=ticked===17;
    o['import: the panel lists the possible product with its warning']=/Possible Babar product - not on your list/.test(E.text());
    o['import: nothing missing -> no "not found in Shopify" line']=!/Not found in Shopify/.test(E.text());
    E.dom.click(E.btn('Add selected'));await settle();
    o['import: ONE batch of 17 creates']=E.log.batches.length===1&&E.log.batches[0].length===17&&E.log.batches[0].every(x=>x.op==='set');
    const doc=E.log.batches[0][0].data;
    o['import: created docs carry exactly the allowed fields']=E.log.batches[0].every(x=>Object.keys(x.data).every(k=>E.R('PD_PRODUCT_FIELDS').indexOf(k)>-1))&&doc.supplier==='Babar Enterprise'&&doc.active===true&&doc.addedBy==='afnan';
    o['import: no other write path was used']=E.log.updates.length===0&&E.log.sets.length===0;
    // re-run: select everything again, nothing new
    E.R('pdToggleImport()');E.R('pdToggleImport()');await settle();
    E.R('(_pd.cat.products||[]).forEach(p=>{if(pdBabarIndex(p.title)>=0)_pd.sel[p.productId]=true;})');
    const r=await E.R('pdImportSelected()');
    o['import: idempotent - a second run of the same 17 writes nothing']=r.ok===true&&r.created===0&&r.reactivated===0&&E.log.batches.length===1;
    o['import: the registry docs keep their original addedAt after the re-run']=Object.keys(E.store).filter(k=>k.indexOf('project_denim_products/')===0).every(k=>E.store[k].addedAt===E.log.batches[0][0].data.addedAt);
  }
  {const rows=catalog();const E=mkEnv({src,store:rows});seedRegistry(E.store,[8000],{active:false,addedAt:111,addedBy:'ammar'});await E.page();
    E.dom.click(E.btn('Import from Shopify'));await settle();
    E.R('_pd.sel={"8000":true}');
    const r=await E.R('pdImportSelected()');
    const op=E.log.batches[0]&&E.log.batches[0][0];
    o['import: an inactive registry product is re-activated by update, addedAt/addedBy untouched']=r.ok&&r.reactivated===1&&op&&op.op==='update'&&J(Object.keys(op.data).sort())===J(['active','updatedAt','updatedBy'])&&E.store['project_denim_products/8000'].addedAt===111&&E.store['project_denim_products/8000'].addedBy==='ammar';}
  {const rows=catalog();const E=mkEnv({src,store:rows,fail:{commit:true}});await E.page();E.dom.click(E.btn('Import from Shopify'));await settle();
    E.dom.click(E.btn('Add selected'));await settle();
    o['import: a refused write says nothing was saved, names the republish, adds nothing']=/Nothing was saved/.test(E.text())&&/republish firestore\.rules/.test(E.text())&&!E.store['project_denim_products/8000'];
    o['import: a failed write clears busy so Retry is possible']=E.R('_pd.busy')==='';}
  {const rows=catalog();const E=mkEnv({src,store:rows,offline:true});await E.page();E.R('_pd.sel={"8000":true}');const r=await E.R('pdImportSelected()');
    o['import: offline is refused out loud with no write']=r.code==='offline'&&E.log.batches.length===0&&/connection/.test(E.text());}
  {const rows=catalog();const E=mkEnv({src,store:rows,fail:{project_denim_products:true}});await E.page();E.R('_pd.sel={"8000":true}');const r=await E.R('pdImportSelected()');
    o['import: with an unreadable registry nothing is written']=r.code==='unread'&&E.log.batches.length===0;}
  // remove
  {const rows=catalog();const E=mkEnv({src,store:Object.assign({},rows,{'shopify_inventory_snapshots/2026-12-07':snapshotFor(rows)})});seedRegistry(E.store,[8000]);await E.page();
    const before=/Remove from Project Denim\?/.test(E.text());
    E.dom.click(E.btn('Remove from project'));await settle();
    o['remove: first press asks (in-page two-step), writes nothing']=!before&&/Remove from Project Denim\?/.test(E.text())&&E.log.updates.length===0;
    E.dom.click(E.btn('Yes, remove'));await settle();
    const u=E.log.updates[0];
    o['remove: sets active:false and ONLY active/updatedAt/updatedBy']=!!u&&u.path==='project_denim_products/8000'&&J(Object.keys(u.data).sort())===J(['active','updatedAt','updatedBy'])&&u.data.active===false&&E.log.batches.length===0;
    o['remove: the product leaves the page']=E.cards().length===0;}
  {const rows=catalog();const E=mkEnv({src,store:rows});seedRegistry(E.store,[8000]);E.R('Date.now');
    await E.page();E.R('_pd.confirmId="8000"');const E2=E;
    E2.a.ctx.updateDoc=async()=>{const e=new Error('x');e.code='permission-denied';throw e;};
    const r=await E2.R('pdRemove("8000")');
    o['remove: a refused write keeps the product and says why']=r.ok===false&&E2.R('_pd.reg.rows[0].active')===true&&/Not removed/.test(E2.text());}
  // XSS and structure
  {const rows=catalog(function(add){add(7777,HOSTILE+' | x','Denim','GD020',[28]);});const E=mkEnv({src,store:rows});seedRegistry(E.store,[7777],{title:HOSTILE});await E.page();
    const html=domkit.toHtml(E.dom.main);
    o['xss: a hostile title is only ever text (escaped in the serialised tree, no element made)']=html.indexOf('<img src=x')<0&&html.indexOf('&lt;img src=x')>-1&&E.dom.all(E.dom.main,n=>n.tagName==='IMG'&&/onerror/.test(J(n._attrs))).length===0;}
  return o;
}

module.exports=async function(){
  const s=suite('project-denim');
  const res=await checks(SRC);
  s.section('behaviour');
  Object.keys(res).forEach(k=>s.ok(k,res[k]===true));

  s.section('rules and lists');
  const blk=(()=>{const m=/match \/project_denim_products\/\{pid\}\s*\{/.exec(RULES);if(!m)return'';let i=m.index+m[0].length-1,d=0,st=i;for(;i<RULES.length;i++){if(RULES[i]==='{')d++;else if(RULES[i]==='}'){d--;if(!d)return RULES.slice(st,i+1);}}return'';})();
  const list=t=>t.split(',').map(x=>x.trim().replace(/'/g,'')).filter(Boolean);
  const E=mkEnv({});
  const fn=/function isProjectDenim\(\)[^\n]*/.exec(RULES);
  const emails=fn?[...fn[0].matchAll(/'([a-z]+)@groovy\.op'/g)].map(m=>m[1]):['(missing)'];
  s.ok('JS audience (owner + manager rows of PDV2RL_TABLE) = isProjectDenim() emails',J(emails.slice().sort())===J(E.R('PDV2RL_TABLE.filter(r=>r.role==="owner"||r.role==="manager").map(r=>r.u)').slice().sort()));
  s.ok('internal audience is exactly afnan, ammar, mustafa (by username; no role); the external logins are separate (tests/project-denim-roles.test.js)',J(E.R('PDV2RL_TABLE.filter(r=>r.role==="owner"||r.role==="manager").map(r=>r.u)').slice().sort())===J(['afnan','ammar','mustafa']));
  s.ok('the rules block exists',blk.length>200);
  const create=/allow create:[\s\S]*?;\n/.exec(blk)||[''];const upd=/allow update:[\s\S]*?;\n/.exec(blk)||[''];
  const hasOnly=/keys\(\)\.hasOnly\(\[([^\]]*)\]\)/.exec(create[0]);
  s.ok('PD_PRODUCT_FIELDS = the create allow-list',!!hasOnly&&J(list(hasOnly[1]).sort())===J(E.R('PD_PRODUCT_FIELDS').slice().sort()));
  const aff=/affectedKeys\(\)\s*\.hasOnly\(\[([^\]]*)\]\)/.exec(upd[0]);
  s.ok('an update can never touch productId, supplier, addedAt or addedBy',!!aff&&['productId','supplier','addedAt','addedBy'].every(k=>list(aff[1]).indexOf(k)<0)&&list(aff[1]).indexOf('active')>-1);
  s.ok('no delete',/allow delete: if false;/.test(blk));
  s.ok('read starts with isQaRead() ||',/allow read: if isQaRead\(\) \|\|/.test(blk));
  s.ok('writes are gated on isProjectDenim() and the caller (phBy)',/allow create: if isProjectDenim\(\)/.test(blk)&&/allow update: if isProjectDenim\(\)/.test(blk)&&/phBy\(request\.resource\.data\.addedBy\)/.test(blk)&&/phBy\(request\.resource\.data\.updatedBy\)/.test(blk));
  s.ok('the registry is not writable by isProdOps / isManager / signedIn alone',!/isManager\(\)|isProdOps\(\)/.test(blk));

  s.section('source rules');
  const noComments=SRC.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
  s.ok('no window.confirm / prompt / alert',!/\b(confirm|prompt|alert)\s*\(/.test(noComments));
  s.ok('no innerHTML / insertAdjacentHTML / DOMParser (stored strings via textContent only)',!/innerHTML|insertAdjacentHTML|outerHTML|DOMParser|document\.write/.test(noComments));
  const cssBlk=(/\/\* project-denim START[\s\S]*?project-denim END \*\//.exec(CSS)||[''])[0];
  s.ok('the CSS block exists',cssBlk.length>500);
  s.ok('no literal colour in the CSS block',!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(cssBlk));
  s.ok('every CSS selector in the block is .pd- or .pdv2-',cssBlk.split('\n').filter(l=>/\{/.test(l)&&!/^\s*@media|^\/\*|^@keyframes pdv2-/.test(l)).every(l=>/^\s*\.pd(v2)?-/.test(l)));
  s.ok('primary button: filled accent with its own ink token (Phase 1b iOS look)',/\.pd-btn-primary,\.pd-btn-primary:hover\{background:var\(--pdv2-acc-fill\);color:var\(--pdv2-on-acc\)\}/.test(cssBlk));
  s.ok('nothing awaits the network before the first paint (pdRenderPage paints, then loads)',/_pdPaint\(\); \/\/ first paint[\s\S]*pdLoadRegistry\(\)/.test(SRC));
  const idx=read('index.html'),sw=read('sw.js');
  s.ok('script tag is in index.html and the file is precached',/\/js\/project-denim\.js\?v=/.test(idx)&&/'\/js\/project-denim\.js'/.test(sw));
  const shared=read('js/shared.js');
  s.ok('nav: sidebar, More sheet, page route and bug name are all pdCanSee-guarded / present',/typeof pdCanSee==='function'&&pdCanSee\(\)\)mainItems\.push\(\{id:'project-denim'/.test(shared)&&/typeof pdCanSee==='function'&&pdCanSee\(\)\)items\.push\(\{label:'Project Denim'/.test(shared)&&/id==='project-denim'\)\{if\(typeof pdRenderPage/.test(shared)&&/'project-denim':'Project Denim'/.test(shared));

  s.section('guard reverts (each must fail a named check)');
  const REV=[
    ['pdCanSee not failing closed',"return pdv2rlCan('see',u);","return true;",'audience: raees is refused'],
    ['dash no longer a separator',"\\s+-\\s+","\\s+Q\\s+",'matcher: odd spacing, case and a dash instead of the pipe'],
    ['caps not excluded',"/\\bcaps?\\b/i.test(String(p&&p.productType||''))||","false||",'matcher: caps are refused'],
    ['no snapshot shown as zero stock',"if(!data||typeof data!=='object'||!data.items||typeof data.items!=='object')return null;","if(!data||typeof data!=='object'||!data.items||typeof data.items!=='object')return{byInv:{},byVar:{}};",'no snapshot at all: says so and shows unavailable'],
    ['registry error shown as empty',"_pd.reg={state:'error',rows:[],err:pdErrText(PD_COLLECTION,e),fromCache:false};","_pd.reg={state:'ok',rows:[],err:'',fromCache:false};",'registry unreadable: an error card naming the collection and the republish'],
    ['import writes one set per product',"const batch=writeBatch(db);","const batch=writeBatch(db);const _o=batch.commit;batch.commit=async()=>{await _o();await _o();};",'import: ONE batch of 17 creates'],
    ['import overwrites addedAt on re-run',"else if(ex.active===false){batch.update(doc(db,PD_COLLECTION,p.productId),pdBuildReactivate(user,now));reactivated++;}","else if(true){batch.set(doc(db,PD_COLLECTION,p.productId),pdBuildCreate(p,user,now));reactivated++;}",'import: an inactive registry product is re-activated by update, addedAt/addedBy untouched'],
    ['remove writes more than active',"return{active:false,updatedAt:now,updatedBy:user};","return{active:false,updatedAt:now,updatedBy:user,title:'x'};",'remove: sets active:false and ONLY active/updatedAt/updatedBy'],
    ['remove without the two-step',"if(_pd.confirmId===String(row.productId)){","if(true){",'remove: first press asks (in-page two-step), writes nothing'],
    ['negative stock clamped to 0',"byInv[String(k)]=it.available;","byInv[String(k)]=Math.max(0,it.available);",'stock: a negative stays negative and says oversold (glyph + word)']
  ];
  for(const [label,from,to,expect] of REV){
    if(!expect)continue;
    if(SRC.indexOf(from)<0){s.ok('revert target exists: '+label,false);continue;}
    const r=await checks(SRC.replace(from,to));
    const failed=Object.keys(r).filter(k=>r[k]!==true);
    s.ok('revert "'+label+'" fails "'+expect+'"',failed.indexOf(expect)>-1,'failed: '+failed.slice(0,3).join(' | '));
  }
  return s;
};
