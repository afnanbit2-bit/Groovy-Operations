/* The saves and the reads of js/wh-receive.js against real rules, in the Firestore emulator. Not a *.test.js: needs firebase-tools and Java, set up as in tests/rules-emulator-poflow.js.
   RULES_FILE=<path> tests other rules than the repo's. The part "urgent units" follows the rules it is given: with the block of rules-candidates/urgent-units.edits.json the tab reads and saves, without it only the tab says so. Nothing is typed here twice: the real screen (tests/wh-receive.test.js boot) runs with the real SDK, so its own query, reads and transaction go to the emulator. */
const fs=require('fs'),path=require('path'),REPO=path.join(__dirname,'..'),dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing'),F=dep('firebase/firestore'),{boot}=require('./wh-receive.test.js');
const H=3600000,NOW=Date.now(),iso=h=>new Date(NOW-h*H).toISOString(),A={S:5,M:10},P=u=>({uid:u==='claude'?'8TKOO3GKhBb0NSEEK15LFTIAshI2':'u-'+u,email:u+'@groovy.op'});
const stn=n=>Object.keys(A).map(z=>({id:'STN-'+n+'-'+z,transferId:'STN-'+n,size:z,qty:A[z],ts:iso(30),by:'Faizan'}));
const po=(id,n,o)=>Object.assign({id,name:'Tee',code:'GT1',flow:2,ts:NOW-900*H,qty:15,sizes:A,poStatus:'in_production',currentStage:'qc',entryStartedAt:NOW-800*H,cutAt:iso(700),cutQty:A,liveAt:NOW-700*H,cutEntry:{rev:2,committedAt:NOW-700*H},stages:{cutting:{done:true}},oversell:false,stockTransfers:stn(n)},o);
const old=po('PO-503',103,{currentStage:'completed',poStatus:'complete'});['flow','cutEntry','liveAt','entryStartedAt'].forEach(k=>delete old[k]);
const POS={'live flow:2':po('PO-501',101),'closed by QC':po('PO-502',102,{currentStage:'completed',poStatus:'complete',qcReconClosedAt:NOW-20*H}),'old style':old};
const DOCS={'shopify_articles/GT1':{variants:{S:[{barcode:'89001'}]}},'articles/GT1':{bars:{M:'77002'}}},URULES=/match \/urgent_units\//.test(fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8'));
Object.values(POS).forEach((p,i)=>{DOCS['pos/'+p.id]=p;DOCS['stock_transfers/STN-'+(101+i)]={id:'STN-'+(101+i),poId:p.id,ts:iso(30)};});
(async()=>{
  const hp=(process.env.FIRESTORE_EMULATOR_HOST||'127.0.0.1:8080').split(':'),env=await initializeTestEnvironment({projectId:'demo-wh',firestore:{rules:fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8'),host:hp[0],port:+hp[1]}});
  let ok=0,bad=0;const t=async(n,f)=>{try{await f();ok++;console.log('  ok   '+n);}catch(e){bad++;console.log('  FAIL '+n+'\n       '+String(e&&e.message||e).split('\n')[0]);}},must=(v,d)=>{if(!v)throw new Error(JSON.stringify(d)||'not as expected');};
  const as=u=>env.authenticatedContext(P(u).uid,{email:P(u).email}).firestore(),plain=x=>JSON.parse(JSON.stringify(x));
  const seed=async()=>{await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{for(const k of Object.keys(DOCS))await F.setDoc(F.doc(c.firestore(),...k.split('/')),DOCS[k]);});};
  const read=async id=>{let d;await env.withSecurityRulesDisabled(async c=>{d=(await F.getDoc(F.doc(c.firestore(),'pos',id))).data();});return d;};
  const open=async(u,door)=>{   // the real screen, signed in as u, on the real SDK. The emulator words a refusal in its own way, the real server says "Missing or insufficient permissions.": the page gets the real words. plain(): the page's objects come from another node context, which the SDK does not take
    const db=as(u),api={db,doc:F.doc,collection:F.collection,where:F.where,query:F.query,getDoc:F.getDoc,getDocs:q=>F.getDocs(q).catch(e=>{throw e.code==='permission-denied'?Object.assign(new Error('Missing or insufficient permissions.'),{code:e.code}):e;}),orderBy:F.orderBy,limit:F.limit,runTransaction:(d,fn)=>F.runTransaction(d,tx=>fn({get:r=>tx.get(r),set:(r,x)=>tx.set(r,plain(x)),update:(r,x)=>tx.update(r,plain(x))}))};
    const d=await boot({u,door,fs:{api,st:{},store:new Map(Object.entries(DOCS))}});for(let i=0;i<100&&(d.run('_whi.busy')||d.run('urgState().busy'));i++)await new Promise(r=>setTimeout(r,30));return d;
  };
  const IN=n=>({id:'in'+n,what:'in',stn:'STN-'+n,sent:A,sizes:{S:5,M:9},first:{S:5,M:8},scanned:3,typed:11,why:'one is dirty'});
  await t('umair: the reads of the screen (stock_transfers by ts, the POs, both product records)',async()=>{await seed();const d=await open('umair');must(/Waiting \(3\)/.test(d.text()),d.text());await d.scan('PO-501');await d.scan('89001');await d.scan('77002');must(d.val('S')==='1'&&d.val('M')==='1'&&d.run('_whi.err')==='',d.text());});
  for(const u of['umair','afnan','ammar','mustafa'])for(const k of Object.keys(POS)){
    const p=POS[k],n=+p.stockTransfers[0].transferId.slice(4);await seed();const d=await open(u,u==='umair'?'page':'ops');await d.scan(p.id);
    await t(`${u}, ${k}: received, taken back`,async()=>{
      const a=await d.tell(p.id,IN(n)),b=await d.tell(p.id,{id:'un'+n,what:'undo',undo:'in'+n,why:'wrong bag'});must(a.ok&&!a.kept&&b.ok&&!b.kept,[a,b]);
      const now=await read(p.id),rest=Object.assign({},now);delete rest.whIn;must(now.whIn.map(e=>e.what+e.by).join()==='in'+u+',undo'+u&&JSON.stringify(Object.entries(rest).sort())===JSON.stringify(Object.entries(DOCS['pos/'+p.id]).sort()),now.whIn);
    });
    if(u!=='umair')await t(`${u}, ${k}: done in TU, and that taken back`,async()=>{const a=await d.tell(p.id,Object.assign(IN(n),{id:'in2'})),b=await d.tell(p.id,{id:'tu',what:'tu',sizes:{S:5,M:9}}),c=await d.tell(p.id,{id:'un2',what:'undo',undo:'tu',why:'pressed too early'});must(a.ok&&b.ok&&c.ok&&!c.kept,[a,b,c]);must((await read(p.id)).whIn.length===5);});
  }
  /* urgent units (js/wh-urgent.js), through the buttons of the screen */
  const till=async(d,f)=>{for(let i=0;i<150&&!f();i++)await new Promise(r=>setTimeout(r,30));must(f(),d.text());},U='urgent_units',L=(by,x)=>Object.assign({code:'GT1',name:'Tee',units:20,note:'',at:NOW-40*H,by,byName:by,open:true},x);
  const urg=async l=>{await seed();await env.withSecurityRulesDisabled(async c=>{for(const k of Object.keys(l))await F.setDoc(F.doc(c.firestore(),U,k),l[k]);await F.setDoc(F.doc(c.firestore(),'articles','GT1'),{code:'GT1',name:'Tee',sizes:['S','M'],bars:{M:'77002'},updatedAt:iso(50)});});};
  const all=async()=>{let o;await env.withSecurityRulesDisabled(async c=>{o=(await F.getDocs(F.collection(c.firestore(),U))).docs.map(d=>d.data());});return o;};
  const set=(d,id,v)=>{const i=d.el(id);i.value=v;i.oninput();};
  if(URULES){
    for(const u of['umair','mustafa'])await t(u+': Urgent units: reads the lines, adds two at once by scan, says arrived, takes back his own',async()=>{
      await urg({a:L('afnan')});const d=await open(u,u==='umair'?'page':'ops');await d.press('Urgent units');must(/20Asked0Received/.test(d.text()),d.text());
      await d.press('Add urgent units');await till(d,()=>d.run('!!plibArticles().list'));await d.scan('GT1-M');await till(d,()=>/is in the form/.test(d.text()));await d.scan('PO-502');await till(d,()=>JSON.parse(d.run('JSON.stringify(urgDraft().rows)')).length===2);
      const r=JSON.parse(d.run('JSON.stringify(urgDraft().rows)'));set(d,'whu-n-'+r[0].id,'40');await d.press('By size',1);set(d,'whu-n-'+r[1].id,'3');set(d,'whu-note','shop');await d.press('Save 2 articles');await till(d,()=>/Saved: 2 articles/.test(d.text()));
      const on=await all();must(on.length===3&&on.filter(l=>l.by===u).every(l=>l.note==='shop'&&l.open)&&on.some(l=>l.poId==='PO-502'&&l.sizes.S===3),on);
      await d.press('Arrived');await d.press('Yes, 20 units arrived');await till(d,()=>/Tee: arrived/.test(d.text()));await d.press('Take back');set(d,'whu-why','typed twice');await d.press('Take back');await till(d,()=>/taken back/.test(d.text()));
      await d.press('Show closed lines');await till(d,()=>/Arrived or taken back \(2\)/.test(d.text()));const x=await all();must(x.filter(l=>!l.open).length===2&&x.some(l=>l.done&&l.done.by===u)&&x.some(l=>l.back&&l.back.by===u&&l.back.why==='typed twice'),x);
    });
    await t('claude: Urgent units: sees the lines, no button; the same saves are refused by the rules',async()=>{
      await urg({a:L('afnan')});const d=await open('claude','ops');await d.press('Urgent units');must(/20Asked/.test(d.text())&&!d.btn('Arrived').length&&!d.btn('Add urgent').length,d.text());const r=await d.run('urgClose(urgState().lines[0],"done")');must(r.code==='forbidden',r);
      await assertFails(F.setDoc(F.doc(as('claude'),U,'n'),L('claude',{at:NOW})));await assertFails(F.updateDoc(F.doc(as('claude'),U,'a'),{open:false,done:{at:NOW,by:'claude',byName:'x'}}));
    });
  }else for(const u of['umair','mustafa','claude'])await t(u+': these rules have no urgent_units: only that tab says so, the rest of From QC reads and saves',async()=>{
    await seed();const d=await open(u,u==='umair'?'page':'ops');must(/Waiting \(\d\)/.test(d.text())&&!/not switched on|could not/.test(d.text()),d.text());await d.press('Urgent units');must(/not switched on yet/.test(d.text()),d.text());
    if(u==='claude')return;const r=await d.tell('PO-501',IN(101));must(r.ok&&!r.kept,r);
  });
  /* what the rules themselves say about the same write, without the screen in between */
  const row={whIn:[Object.assign(IN(101),{day:'2027-01-01',at:NOW,by:'umair',byName:'Umair'})]},put=async u=>{await seed();return F.updateDoc(F.doc(u?as(u):env.unauthenticatedContext().firestore(),'pos','PO-501'),row);};
  for(const u of['claude','uzaib',''])await t((u||'signed out')+': the same write is refused by the rules',async()=>{await assertFails(put(u));});
  await t('umair: a history row or a stock transfer is still refused',async()=>{await seed();await assertFails(F.setDoc(F.doc(as('umair'),'pos','PO-501','history',NOW+'-abcd'),{at:NOW,by:'umair',byName:'Umair',type:'x',from:'',to:'',reason:'',data:{}}));await assertFails(F.updateDoc(F.doc(as('umair'),'stock_transfers','STN-101'),{total:1}));});
  for(const u of['faizan','haris','arfat','raees','waqas'])await t(u+': the rules allow it, only the app refuses (a fact, not a wish)',async()=>{await assertSucceeds(put(u));});
  console.log(`\n${ok} passed, ${bad} failed`);await env.cleanup();process.exit(bad?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
