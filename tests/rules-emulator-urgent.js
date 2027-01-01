/* The reads and the saves of js/urgent-save.js against real rules, in the Firestore emulator. Not a *.test.js: needs firebase-tools and Java, set up as in tests/rules-emulator-poflow.js.
   RULES_FILE=<path>: the rules to test (the live text with rules-candidates/urgent-units.edits.json applied to its readable copy, as the publishing tool does, until it is published). The app's own functions run with the real SDK, signed in as each person; then the
   same writes are sent past the app, so what is refused is refused by the rules. */
const fs=require('fs'),path=require('path'),REPO=path.join(__dirname,'..'),dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing'),F=dep('firebase/firestore'),{boot}=require('./po-entry-ui-kit');
const P=u=>({uid:u==='claude'?'8TKOO3GKhBb0NSEEK15LFTIAshI2':'u-'+u,email:/@/.test(u)?u:u+'@groovy.op'}),ROLE={umair:'fulfillment',afnan:'owner',ammar:'owner',mustafa:'manager'},plain=x=>JSON.parse(JSON.stringify(x)),C='urgent_units';
(async()=>{
  const hp=(process.env.FIRESTORE_EMULATOR_HOST||'127.0.0.1:8080').split(':'),env=await initializeTestEnvironment({projectId:'demo-urgent',firestore:{rules:fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8'),host:hp[0],port:+hp[1]}});
  let ok=0,bad=0;const t=async(n,f)=>{try{await f();ok++;console.log('  ok   '+n);}catch(e){bad++;console.log('  FAIL '+n+'\n       '+String(e&&e.message||e).split('\n')[0]);}},must=(v,d)=>{if(!v)throw new Error(JSON.stringify(d)||'not as expected');};
  const as=u=>(u?env.authenticatedContext(P(u).uid,{email:P(u).email}):env.unauthenticatedContext()).firestore(),now=Date.now();
  const line=(by,x)=>Object.assign({code:'GST073',name:'Tee',units:40,note:'',at:now,by,byName:by,open:true},x);
  const seed=l=>env.clearFirestore().then(()=>env.withSecurityRulesDisabled(async c=>{for(const[id,d]of Object.entries(l))await F.setDoc(F.doc(c.firestore(),C,id),d);}));
  const got=async()=>{let o;await env.withSecurityRulesDisabled(async c=>{o=Object.fromEntries((await F.getDocs(F.collection(c.firestore(),C))).docs.map(d=>[d.id,d.data()]));});return o;};
  const page=async u=>{   // the app's own functions, signed in as u, on the real SDK. plain(): its objects come from another node context
    const d=await boot({po:null,who:'waqas',extra:['js/gvd-core.js','js/gvd-io.js','js/por-core.js','js/urgent-core.js','js/urgent-save.js']}),a=d.a,base=as(u);
    Object.assign(a.ctx,{db:base,doc:F.doc,collection:F.collection,where:F.where,query:F.query,orderBy:F.orderBy,limit:F.limit,getDoc:F.getDoc,getDocs:F.getDocs,session:{u,name:u,role:ROLE[u]},
      runTransaction:(b,fn)=>F.runTransaction(b,tx=>fn({get:r=>tx.get(r),set:(r,x)=>tx.set(r,plain(x)),update:(r,x)=>tx.update(r,plain(x))}))});a.run('Date.now=()=>'+now);
    return(fn,...args)=>{a.ctx.__a=args;return a.run(fn+'(...__a)');};
  };
  const form=(f,...l)=>f('urgDraftSet',{rows:l.map(x=>Object.assign(f('urgRow',{code:x[0],name:x[0]}),x[1])),due:'2099-01-01',note:'shop'});
  for(const u of['umair','afnan','ammar','mustafa'])await t(u+', with the app: adds two lines at once, reads them, one arrived, one taken back',async()=>{
    await seed({});const f=await page(u);form(f,['GST073',{units:'40'}],['GHD012',{sizes:{S:'10',M:'5'},poId:'PO-421'}]);const r=await f('urgAdd');must(r.ok,r);
    const S=await f('urgLoad',true);must(!S.err&&S.lines.length===2,S.err);const a=await f('urgClose',S.lines[0],'done'),b=await f('urgClose',S.lines[1],'back','wrong');must(a.ok&&b.ok,[a,b]);
    must(!(await f('urgLoad',true)).err&&(await f('urgLoad',true)).lines.length===0&&(await f('urgLoadClosed')).lines.length===2,'the lists');const x=Object.values(await got());must(x.length===2&&x.every(l=>!l.open&&(l.done||l.back).by===u),x);
  });
  await t('umair takes back his own line only, and says arrived for any; the three take back any',async()=>{
    await seed({his:line('mustafa'),own:line('umair')});const e={open:false,back:{at:now,by:'umair',byName:'Umair',why:'x'}},db=as('umair');
    await assertFails(F.updateDoc(F.doc(db,C,'his'),e));await assertSucceeds(F.updateDoc(F.doc(db,C,'own'),e));await assertSucceeds(F.updateDoc(F.doc(db,C,'his'),{open:false,done:{at:now,by:'umair',byName:'Umair'}}));
    for(const u of['afnan','ammar','mustafa']){await seed({x:line('umair')});await assertSucceeds(F.updateDoc(F.doc(as(u),C,'x'),{open:false,back:{at:now,by:u,byName:u,why:'x'}}));}
  });
  for(const u of['waqas','faizan','haris','uzaib','claude','arfat','raees'])await t(u+': reads, every write is refused',async()=>{
    await seed({x:line('umair')});const db=as(u);await assertSucceeds(F.getDocs(F.query(F.collection(db,C),F.where('open','==',true),F.limit(201))));
    await assertFails(F.setDoc(F.doc(db,C,'n'),line(u)));await assertFails(F.updateDoc(F.doc(db,C,'x'),{open:false,done:{at:now,by:u,byName:u}}));await assertFails(F.deleteDoc(F.doc(db,C,'x')));
  });
  for(const u of['','baberb26@gmail.com'])await t((u?'an outside account':'signed out')+': nothing, not even reading',async()=>{await seed({x:line('umair')});const db=as(u);await assertFails(F.getDoc(F.doc(db,C,'x')));await assertFails(F.getDocs(F.collection(db,C)));await assertFails(F.setDoc(F.doc(db,C,'n'),line('umair')));});
  await t('nobody deletes',async()=>{await seed({x:line('umair')});for(const u of['umair','afnan','ammar','mustafa'])await assertFails(F.deleteDoc(F.doc(as(u),C,'x')));});
  await t('after adding nothing else changes: units, code, who, time; and a closed line stays closed',async()=>{
    const done={at:now,by:'afnan',byName:'Afnan'};await seed({x:line('umair'),y:line('umair',{open:false,done})});const db=as('afnan'),x=F.doc(db,C,'x'),y=F.doc(db,C,'y');
    for(const c of[{units:50},{code:'B'},{by:'afnan'},{at:1},{open:false},{open:false,units:1,done},{done},{open:false,done,back:{at:now,by:'afnan',byName:'A',why:'x'}},{open:false,done:{at:now,by:'umair',byName:'U'}},{open:false,back:{at:now,by:'afnan',byName:'A'}},{open:false,back:{at:now,by:'afnan',byName:'A',why:''}},{open:false,done:{by:'afnan',byName:'A'}},{open:false,done:{at:now-3*864e5,by:'afnan',byName:'A'}},{open:false,back:{by:'afnan',byName:'A',why:'x'}}])await assertFails(F.updateDoc(x,c));
    await assertFails(F.updateDoc(y,{open:true}));await assertFails(F.updateDoc(y,{done}));await assertFails(F.setDoc(y,line('afnan')));
  });
  await t('a wrong line is refused',async()=>{
    await seed({});const db=as('umair');let i=0;const no=x=>assertFails(F.setDoc(F.doc(db,C,'n'+(++i)),line('umair',x)));
    for(const x of[{by:'afnan'},{open:false},{open:'yes'},{units:0},{units:-4},{units:1.5},{units:'40'},{extra:1},{at:now-3*864e5},{done:{by:'umair'}},{sizes:'S 40'},{sizes:['S']}])await no(x);
    await assertSucceeds(F.setDoc(F.doc(db,C,'ok'),line('umair',{sizes:{S:40},poId:'PO-1',due:'2027-02-01'})));
  });
  console.log(`\n${ok} passed, ${bad} failed`);await env.cleanup();process.exit(bad?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
