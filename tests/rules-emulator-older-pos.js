/* The writes of js/older-pos.js and js/po-outside.js against real rules, in the Firestore emulator. Not a *.test.js: needs firebase-tools and Java, set up as in tests/rules-emulator-poflow.js.
   RULES_FILE=<path> tests other rules than the repo's. The writes are not typed here: they are what pwoSave commits in the panel's own test page, replayed as the three owners, as Kashif and as the test login. */
const fs=require('fs'),path=require('path'),REPO=path.join(__dirname,'..'),dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing'),{doc,setDoc,getDoc,getDocs,writeBatch,collection,query,where}=dep('firebase/firestore');
const K=require('./po-entry-ui-kit'),PO={cut:{poStatus:'in_production',currentStage:'qc',cutAt:'2026-12-10T09:00:00.000Z',cutDate:'2026-12-10',liveAt:1,cutQty:{S:50,M:50},cutEntry:{rev:1,sizes:{S:50,M:50},split:{},committedAt:1}},part:{poStatus:'in_production',currentStage:'cutting',entryStartedAt:1,cutEntry:{rev:1,sizes:{S:50}}},draft:{}};
const W={none:{jobs:[],dye:false,before:{}},printing:{jobs:[{kind:'printing',vendor:'Asghar Printing'}],dye:false,before:{}},embroidery:{jobs:[{kind:'embroidery',vendor:'Nisa Embroidery'}],dye:false,before:{}},dye:{jobs:[],dye:true,before:{}}};
W.sent=Object.assign({},W.printing,{before:{printing:{was:'out',pass:'GP-9'}}});W.dyeBack=Object.assign({},W.dye,{before:{dye:{was:'back',pass:''}}});
const P=u=>({uid:u==='claude'?'8TKOO3GKhBb0NSEEK15LFTIAshI2':'u-'+u,email:u+'@groovy.op'});
(async()=>{
  const hp=(process.env.FIRESTORE_EMULATOR_HOST||'127.0.0.1:8080').split(':'),env=await initializeTestEnvironment({projectId:'demo-older',firestore:{rules:fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8'),host:hp[0],port:+hp[1]}});
  let ok=0,bad=0;const t=async(n,f)=>{try{await f();ok++;console.log('  ok   '+n);}catch(e){bad++;console.log('  FAIL '+n+'\n       '+String(e&&e.message||e).split('\n')[0]);}},as=u=>env.authenticatedContext(P(u).uid,{email:P(u).email}).firestore();
  const seed=(p,d)=>env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),...p.split('/')),d));
  const writes=async(u,kind,w)=>{   // what the app commits, with the clock of today
    const po=K.po2(Object.assign({jobCopies:{embroidery:false,printing:false,washing:false},embellishment:{required:true,recipeId:null}},PO[kind])),d=await K.boot({who:'mustafa',po,extra:['js/po-outside.js']});d.f.put('gatepasses/GP-9',{id:'GP-9',gpType:'garments'});
    d.a.ctx.session=Object.assign({},d.a.ctx.session,{u,name:u});d.a.run('Date.now=()=>'+Date.now());d.a.ctx.__w=w;const r=await d.a.run("pwoSave('PO-120',__w,{type:'po_newer_form',word:'test'})");if(!r.ok)throw new Error(r.error);return{po,l:d.f.st.commitsFull.pop()};
  };
  const send=(u,l)=>{const db=as(u),b=writeBatch(db),at=p=>doc(db,...p.split('/'));l.forEach(x=>x.op==='update'?b.update(at(x.path),x.data):b.set(at(x.path),x.data));return b.commit();};
  for(const u of['afnan','ammar','mustafa'])for(const kind of['draft','part','cut'])for(const n of Object.keys(W)){
    if(kind!=='cut'&&/sent|Back/.test(n))continue;
    await t(`${u}: ${kind}, ${n}`,async()=>{const x=await writes(u,kind,W[n]);await env.clearFirestore();await seed('pos/PO-120',x.po);await assertSucceeds(send(u,x.l));});
  }
  for(const u of['uzaib','claude'])await t(u+' is refused',async()=>{const x=await writes('mustafa','cut',W.printing);await env.clearFirestore();await seed('pos/PO-120',x.po);await assertFails(send(u,x.l));});
  for(const n of['printing','embroidery'])await t('Kashif makes an updated PO live: its '+n+' pass is made in the same save',async()=>{
    const d=await K.boot({who:'mustafa',po:K.po2({jobCopies:{},embellishment:{required:true,recipeId:null}}),extra:['js/po-outside.js']});d.a.run('Date.now=()=>'+Date.now());d.a.ctx.__w=W[n];d.a.ctx.__in=K.GOOD;
    let r=await d.a.run("pwoSave('PO-120',__w,{})");if(!r.ok)throw new Error(r.error);d.a.ctx.session=K.USERS.kashif;const step=async c=>{const before=d.f.dump(),k=d.f.st.commitsFull.length;r=await d.a.run(c);if(!r.ok)throw new Error(r.error);await env.clearFirestore();for(const[p,x]of Object.entries(before))await seed(p,x);for(const l of d.f.st.commitsFull.slice(k))await assertSucceeds(send('uzaib',l));return d.f.st.commitsFull.slice(k).flat();};
    await step("poeSaveEntry('PO-120',{input:__in,expectedRev:0})");const l=await step("poeMakeLive('PO-120',{expectedRev:1})"),p=l.find(x=>/^gatepasses\//.test(x.path)&&x.data.gpType==='garments');
    if(!p||p.data.dest!==W[n].jobs[0].vendor||p.data.totalUnits!==100)throw new Error('no vendor pass');
  });
  await seed('counters/main',{gatepasses:9});await seed('gatepasses/GP-9',{id:'GP-9',ts:9});await seed('printing_jobs/J',{poNumber:'PO-120'});await seed('printing_billing/B',{poNumber:'PO-120'});
  for(const u of['afnan','ammar','mustafa','claude'])await t(u+' reads what the panel reads',async()=>{const db=as(u);await assertSucceeds(getDoc(doc(db,'counters','main')));await assertSucceeds(getDocs(query(collection(db,'gatepasses'),where('ts','>=',1))));for(const c of['printing_jobs','printing_billing'])await assertSucceeds(getDocs(query(collection(db,c),where('poNumber','==','PO-120'))));});
  console.log(`\n${ok} passed, ${bad} failed`);await env.cleanup();process.exit(bad?1:0);
})();
