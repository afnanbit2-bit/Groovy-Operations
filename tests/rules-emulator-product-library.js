/* tests/rules-emulator-product-library.js: the REAL js/product-library-edit.js saving through the REAL Firestore emulator and the repo's
   firestore.rules. Not a *.test.js (needs firebase-tools and Java; CI installs nothing). Run by hand:
     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null && npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-plib "node tests/rules-emulator-product-library.js"
   It does not prove what is published: the live rules can differ from the repo file (docs/claude/rules-publish-protocol.md). */
const fs=require('fs'),path=require('path'),REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment}=dep('@firebase/rules-unit-testing'),F=dep('firebase/firestore'),{loadApp}=require('./harness.js');
const plain=x=>JSON.parse(JSON.stringify(x));   // the app runs in another node context, whose objects the SDK does not call plain
let bad=0;const ok=(n,c,x)=>{if(!c)bad++;console.log((c?'  ok   ':'  FAIL ')+n+(c?'':' '+JSON.stringify(x)));};
(async()=>{
  const [host,port]=(process.env.FIRESTORE_EMULATOR_HOST||'127.0.0.1:8080').split(':');
  const env=await initializeTestEnvironment({projectId:'demo-plib',firestore:{rules:fs.readFileSync(path.join(REPO,'firestore.rules'),'utf8'),host,port:Number(port)}});
  const ISO='2026-01-01T00:00:00.000Z',seed={'articles/GP001':{code:'GP001',category:'GP',name:'Orbit Lantern Tee',brand:'groovy',active:true,colour:'Black',sizes:['S','M'],updatedAt:ISO},
    'articles/GP009':{code:'GP009',category:'GP',name:'Bare Tee',brand:'groovy',active:true,updatedAt:ISO},
    'shopify_articles/GSW001':{status:'active',product_titles:['Comet Knit'],image_url:'https://cdn.shopify.com/k.jpg',sizes_seen:['M']},'tac_categories/GSW':{prefix:'GSW',nextNumber:1}};
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async c=>{for(const [k,v] of Object.entries(seed))await F.setDoc(F.doc(c.firestore(),k),v);});
  const read=async k=>{let d;await env.withSecurityRulesDisabled(async c=>{d=(await F.getDoc(F.doc(c.firestore(),k))).data();});return d;};
  const as=async u=>{
    const db=env.authenticatedContext('u-'+u,{email:u+'@groovy.op'}).firestore();
    const A=loadApp({files:['js/ph-core.js','js/por-core.js','js/trims.js','js/product-library.js','js/product-library-edit.js','js/product-library-new.js','js/product-library-trims.js','js/product-library-load.js','js/product-library-fill.js','js/po-flow.js','js/po-work-core.js','js/po-new.js'],session:{u,role:'x'},currentPage:'library',globals:{db,doc:F.doc,getDoc:F.getDoc,getDocs:F.getDocs,collection:F.collection,query:F.query,where:F.where,
      allPOs:[{id:'PO-1',ts:1,code:'GP001',name:'Orbit Lantern Tee',fabric:'Jersey',jobCopies:{printing:true,washing:true}}],_posLoadAt:1,_posLoadFailed:[],_productsLoaded:true,getProductCatalog:()=>[],URLSearchParams,console:Object.assign({},console,{warn(){}}),
      runTransaction:(d,fn)=>F.runTransaction(d,tx=>fn({get:r=>tx.get(r),set:(r,v)=>tx.set(r,plain(v)),update:(r,v)=>tx.update(r,plain(v))}))}});
    await A.run('_plibLoad()');
    A.set=(c,f,v)=>A.run(`_plibSet(_plibModel().by.get('${c}'),'${f}',${JSON.stringify(v)})`);A.save=(c,a)=>A.run(`plibSave('${c}',${!!a})`);return A;
  };
  const start=(A,name)=>{for(const [f,v] of [['name',name],['group','Winter tops'],['kind','Knitwear'],['sizes',['S','M']]])A.run(`_plibSet(_plibNewIt(),'${f}',${JSON.stringify(v)})`);};
  const af=await as('afnan'),am=await as('ammar'),mu=await as('mustafa');
  am.set('GP001','images',['https://res.cloudinary.com/a/image/upload/v1/x.jpg']);am.set('GP001','sizeChart',{img:'',rows:[{m:'Chest',v:{S:'20'}}]});
  let r=await am.save('GP001',true),d=await read('articles/GP001');ok('Ammar changes and approves',r.ok&&d.approved.by==='ammar'&&d.fabricTypes[0]==='Jersey'&&d.work.dye.vendor==='Febknit'&&d.category==='GP',[r,d]);
  mu.set('GSW001','seasons',['winter']);r=await mu.save('GSW001');d=await read('articles/GSW001');ok('Mustafa makes the first record of a Shopify product',r.ok&&d.code==='GSW001'&&d.category==='GSW'&&(await read('tac_categories/GSW')).nextNumber===2,[r,d]);
  af.set('GP001','images',['https://a.b/c.jpg']);r=await af.save('GP001');ok('Afnan, who had the old record open, gets the conflict',r.clash&&r.clash[0].by==='ammar',r);
  af.set('GSW001','colour','Red');mu.set('GSW001','leadDays',5);const two=await Promise.all([af.save('GSW001'),mu.save('GSW001')]);d=await read('articles/GSW001');
  ok('two people at the same moment, different details: both kept, both in the log',two.every(x=>x.ok)&&d.colour==='Red'&&d.leadDays===5&&d.log.length===4,[two,d]);
  await am.run('_plibSaveSeasons()');ok('Ammar saves the seasons',(await read('settings/product_seasons')||{}).updatedBy==='ammar',am.run('_plib.sErr'));
  for(const [u,c] of [['uzaib','GP001'],['raees','GP001'],['claude','GP001']]){const X=await as('afnan');X.ctx.db=env.authenticatedContext(u==='claude'?'8TKOO3GKhBb0NSEEK15LFTIAshI2':'u-'+u,{email:u+'@groovy.op'}).firestore();X.set(c,'colour','Bad');r=await X.save(c);ok(u+' is refused by the rules, even past the screen',/did not allow/.test(r.err)&&(await read('articles/'+c)).colour!=='Bad',r);}
  const M=await as('afnan');M.ctx.db=env.authenticatedContext('u-mustafa',{email:'mustafa@groovy.op'}).firestore();await M.run('_plibSaveSeasons()');ok('Mustafa is refused the seasons by the rules',(await read('settings/product_seasons')).updatedBy==='ammar'&&!!M.run('_plib.sErr'));
  // part 4: trims
  const ra=await as("raees"),lab={itemCode:"L1",itemName:"Main label",qtyPerPiece:1,pricePerUnit:5},T=(X,c,v)=>X.set(c,"trims",v);
  T(ra,"GP001",[lab]);T(mu,"GP001",[{...lab,qtyPerPiece:2}]);const tw=await Promise.all([ra.save("GP001"),mu.save("GP001")]);d=await read("trim_templates/TT-GP001");
  ok("two people make the first trim list at the same moment: one list, the other is told",tw.filter(x=>x.ok).length===1&&tw.filter(x=>x.clash).length===1&&d.items.length===1&&d.log.length===1,[tw,d]);
  const winner=tw[0].ok?ra:mu,loser=tw[0].ok?mu:ra;await loser.run("_plibLoad(`all`)");await loser.run("delete _plibDrafts().GP001");T(loser,"GP001",[{...lab,qtyPerPiece:4,bySize:{XL:{itemCode:"L2",itemName:"Large",pricePerUnit:8}}}]);r=await loser.save("GP001");d=await read("trim_templates/TT-GP001");ok("then by size, on the same list",r.ok&&d.items[0].bySize.XL.itemCode==="L2"&&d.log.length===2,[r,d]);
  T(winner,"GP001",[{...lab,qtyPerPiece:9}]);r=await winner.save("GP001");ok("who had the old list open gets the conflict",!!r.clash,r);
  r=await env.authenticatedContext("u-raees",{email:"raees@groovy.op"}).firestore();const no=async f=>{try{await f();return false;}catch(e){return e.code==="permission-denied";}};
  ok("the rules refuse Raees products, code counters and settings",(await Promise.all([no(()=>F.updateDoc(F.doc(r,"articles/GP001"),{colour:"x"})),no(()=>F.setDoc(F.doc(r,"articles/ZZ1"),{code:"ZZ1"})),no(()=>F.setDoc(F.doc(r,"tac_categories/GP"),{nextNumber:1})),no(()=>F.setDoc(F.doc(r,"settings/product_tags"),{x:1}))])).every(Boolean));
  // part 3
  start(af,'Night Knit');start(mu,'Day Knit');const made=await Promise.all([af.run('plibCreate()'),mu.run('plibCreate()')]),codes=made.map(x=>x.codes&&x.codes[0]).sort();d=await read('tac_categories/GSW');
  ok('two people create at the same moment: two codes, both kept',codes.join()==='GSW002,GSW003'&&(await read('articles/GSW002')).name!==(await read('articles/GSW003')).name&&d.nextNumber===4&&(await read('articles/GSW003')).bars.S==='GSW003-S',[made,d]);
  await env.withSecurityRulesDisabled(async c=>{await F.deleteDoc(F.doc(c.firestore(),'tac_categories/GSW'));});start(am,'Third Knit');r=await am.run('plibCreate()');d=await read('tac_categories/GSW');ok('a missing counter is made in the same save',r.ok&&r.codes[0]==='GSW004'&&d.nextNumber===5&&d.form==='NNN',[r,d]);
  r=await am.run("_plibWrite([{code:'GSW004',want:{family:[null,'GSW004.x']}},{code:'GP001',want:{family:[null,'GSW004.x'],'tags.fabric':[null,'Cotton']}}])");d=await read('articles/GP001');ok('several colours in one save',r.ok&&d.family==='GSW004.x'&&d.tags.fabric==='Cotton'&&(await read('articles/GSW004')).family==='GSW004.x',[r,d]);
  r=await am.run("_plibWrite([{code:'GSW004',want:{leadDays:[null,7]}},{code:'GP001',want:{'tags.fabric':['Terry','Mesh']}}])");ok('one colour that changed stops the others',!r.ok&&!(await read('articles/GSW004')).leadDays,r);
  await mu.run("_plibLoad('all')");r=await mu.run("plibBulk(['GP001','GSW002'],_plibBulkWant({do:'seasons',sea:['winter']}))");ok('Mustafa changes several',!r.length&&(await read('articles/GSW002')).seasons[0]==='winter',r);
  await af.run("(async()=>{_plibTagsTab(_plibModel(),'fabric');_plib.tf.add='Linen';await _plibTagSave();})()");ok('Afnan saves the tag list',((await read('settings/product_tags'))||{lists:{}}).lists.fabric.add[0]==='Linen',af.run('_plib.tf'));
  await M.run("_plibLoad('all')");await M.run("(async()=>{_plibTagsTab(_plibModel(),'fabric');_plib.tf.add='Hemp';await _plibTagSave();})()");ok('Mustafa is refused the tag list by the rules',(await read('settings/product_tags')).lists.fabric.add.length===1&&/could not be saved/.test(M.run('_plib.tf.err')),M.run('_plib.tf'));
  // New PO by someone who is not one of the three, at the moment the library creates
  const uz=env.authenticatedContext('u-haris',{email:'haris@groovy.op'}).firestore();start(af,'Race Knit');
  const po=F.runTransaction(uz,async tx=>{af.ctx.__tx={get:x=>tx.get(F.doc(uz,x.path))};const f=await af.run("plibFreeCode(__tx,'GSW')");tx.set(F.doc(uz,'products',f.code),{code:f.code,name:'From New PO'});return f.code;});
  const both=await Promise.all([po,af.run('plibCreate()')]);ok('New PO and the library at the same moment: two codes, and the rules allow both',both[1].ok&&both[0]!==both[1].codes[0],both);
  // New PO sends the details that were missing, after the PO (_ponLibSave, js/po-new.js)
  const pn=async(X,want)=>{X.ctx.__o={id:'PO-9',code:'GP009',name:'Bare Tee',want,theirs:[],sample:false,mark:true};return X.run('_ponLibSave(__o)');},P='https://res.cloudinary.com/a/image/upload/v1/p.jpg',us=await as('ammar'),um=await as('mustafa');
  r=await pn(us,{images:[null,[P]],fabricTypes:[null,['Jersey 220']],colour:[null,'Red'],sizes:[null,['S','M']],work:[null,{sublimation:{vendor:'Aqib Sublimation'}}],sizeChart:[null,{img:P,rows:[]}],seasons:[null,['winter']]});d=await read('articles/GP009');
  ok('New PO fills a bare product, sublimation too, and approves it',r===''&&d.colour==='Red'&&d.work.sublimation.vendor==='Aqib Sublimation'&&d.approved&&d.approved.by==='ammar'&&d.bars.S==='GP009-S',[r,d]);
  r=await pn(um,{colour:[null,'Blue'],leadDays:[null,6]});d=await read('articles/GP009');ok('a second New PO from an older copy: the colour of the first stays and is said, the rest is saved',r===''&&d.colour==='Red'&&d.leadDays===6&&um.ctx.__o.theirs[0].join()==='colour,Red',[r,d,um.ctx.__o]);
  const ux=await as('afnan');ux.ctx.db=env.authenticatedContext('u-uzaib',{email:'uzaib@groovy.op'}).firestore();r=await pn(ux,{leadDays:[6,9]});ok('the rules refuse it for anybody else, and it is kept with the reason',/did not allow/.test(r)&&ux.ctx.__o.want.leadDays[1]===9&&(await read('articles/GP009')).leadDays===6,r);
  // tags from a file: a product with a record, and one that gets its first
  await env.withSecurityRulesDisabled(async c=>{await F.setDoc(F.doc(c.firestore(),'shopify_articles/GP007'),{status:'active',product_titles:['Night Tee'],product_ids:['70007'],sizes_seen:['M']});await F.setDoc(F.doc(c.firestore(),'shopify_articles/GP008'),{status:'active',product_titles:['Day Tee'],product_ids:['70008'],sizes_seen:['M']});});
  for(const [u,c] of [['afnan','GP007'],['ammar','GP008']]){
    const X=await as(u);X.ctx.__f={name:'t',size:9,text:async()=>JSON.stringify({type:'groovy-product-tags',v:1,products:[{id:c.replace('GP00','7000'),code:c,title:'x',set:{seasons:['summer'],group:'Tops',kind:'T-shirts',style:'Round neck',colour:'Black',tags:{color:['Black'],fabric:'Cotton'}}}]})};
    await X.run('_plibLdFile(__f)');r=await X.run('plibLoadTags()');d=await read('articles/'+c);ok(u+' loads tags from a file',!r.length&&d.tags.fabric==='Cotton'&&d.log[0].by===u&&!d.approved&&(await read('tac_categories/GP')).nextNumber>8,[r,d,X.run('_plib.ld.err')]);
  }
  await env.cleanup();console.log(bad?bad+' FAILED':'all passed');process.exit(bad?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
