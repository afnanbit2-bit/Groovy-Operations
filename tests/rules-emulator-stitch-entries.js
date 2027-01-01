/* tests/rules-emulator-stitch-entries.js: the DRAFT rule for the entries of Stitching on a PO (rules-candidates/stitch-entries.edits.json) in the real Firestore emulator. Not a *.test.js: it needs firebase-tools
   and Java, set up as in tests/rules-emulator-poflow.js. RULES_FILE=<path>: the live text with the draft applied to its readable copy, as the publish workflow does it.
   The app's own saves (js/stitch-save.js) run on the real SDK, signed in as each person; then writes past the app. What the other writers of a PO send: tests/rules-emulator-poflow.js, on the same text. */
'use strict';
const fs=require('fs'),dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment}=dep('@firebase/rules-unit-testing'),F=dep('firebase/firestore'),{kit,live,ev,OTHERS,OWNER,NOW,J}=require('./stitch-kit');
const plain=x=>x===undefined?undefined:JSON.parse(J(x)),WHO={waqas:{u:'waqas',name:'Waqas',role:'worker',stages:['stitching']},mustafa:{u:'mustafa',name:'Mustafa',role:'manager',stages:null},afnan:OWNER,ammar:Object.assign({},OWNER,{u:'ammar',name:'Ammar'})};
(async()=>{
  const hp=(process.env.FIRESTORE_EMULATOR_HOST||'127.0.0.1:8080').split(':'),env=await initializeTestEnvironment({projectId:'demo-ste',firestore:{rules:fs.readFileSync(process.env.RULES_FILE,'utf8'),host:hp[0],port:+hp[1]}});
  let n=0,bad=0;
  const t=async(name,want,f)=>{let ok=true;try{await f();}catch(e){ok=false;if(!/permission|denied/i.test(e.code+' '+e.message)){console.log('  ERR',e.message);ok=null;}}n++;if(ok!==want)bad++;console.log((ok===want?'  ok   ':'  FAIL ')+name);};
  const as=u=>env.authenticatedContext('u-'+u,{email:u+'@groovy.op'}).firestore(),ref=u=>F.doc(as(u),'pos','PO-900'),admin=f=>env.withSecurityRulesDisabled(c=>f(F.doc(c.firestore(),'pos','PO-900')));
  const seed=x=>admin(r=>F.setDoc(r,plain(live('PO-900',x)))),got=async()=>{let d;await admin(async r=>{d=(await F.getDoc(r)).data();});return d;};
  const page=async u=>{   // the stitching page of u on the real database
    const d=await kit([],{who:'waqas'}),a=d.a,db=as(u);
    Object.assign(a.ctx,{db,doc:F.doc,collection:F.collection,where:F.where,query:F.query,getDoc:F.getDoc,getDocs:F.getDocs,session:WHO[u],allPOs:[Object.assign(await got(),{fbKey:'PO-900'})],
      runTransaction:(b,fn)=>F.runTransaction(b,tx=>fn({get:r=>tx.get(r),update:(r,x)=>tx.update(r,plain(x))}))});
    return x=>d.later('stcTell','PO-900',x);
  };
  console.log('the saves of the app');
  for(const u of Object.keys(WHO)){
    await seed({});const tell=await page(u);let r=[];
    await t(u+': received, stitched, handed over, stopped, going on, taken back',true,async()=>{
      for(const x of[{what:'in',lot:'sew',sizes:{S:20}},{what:'made',lot:'sew',sizes:{S:10},bad:{S:1}},{what:'out',lot:'sew',sizes:{S:5}},{what:'stop',lot:'sew',why:'power'},{what:'go',lot:'sew'}])r.push(await tell(x));
      r.push(await tell({what:'undo',lot:'sew',undo:(await got()).stitch[2].id,why:'x'}));
      const l=(await got()).stitch;if(!r.every(x=>x.ok&&!x.kept)||l.length!==6||l.some(e=>e.by!==u))throw new Error(J([r,l]));
    });
  }
  console.log('past the app');
  const A=ev('in','sew',{S:60}),B=ev('made','sew',{S:10}),add=(u,e,l)=>F.updateDoc(ref(u),{stitch:(l||[A,B]).concat(e)}),E=u=>ev('made','sew',{S:1},{by:u});
  const fresh=()=>seed({stitch:[A,B]});await fresh();
  for(const u of Object.keys(WHO)){await t(u+' adds an entry of his own',true,()=>add(u,E(u)));await fresh();}
  await t('an entry saved days after it was written (it waited for the internet)',true,()=>add('waqas',Object.assign(E('waqas'),{at:NOW-9*864e5})));await fresh();
  for(const o of OTHERS)await t(o.u+' adds an entry',false,()=>add(o.u,E(o.u)));
  await t('the test login adds one',false,()=>add('claude',E('claude')));
  await t('an entry in another name',false,()=>add('waqas',E('mustafa')));await t('two at once',false,()=>add('waqas',[E('waqas'),E('waqas')]));
  await t('an old entry changed while one is added',false,()=>add('waqas',E('waqas'),[Object.assign({},A,{at:1}),B]));
  for(const[name,l]of[['an old entry changed',[Object.assign({},A,{sizes:{S:1}}),B]],['the last one left out',[A]],['turned round',[B,A]],['emptied',[]]])for(const u of['waqas','afnan','umair'])await t(name+', by '+u,false,()=>F.updateDoc(ref(u),{stitch:l}));
  await t('the whole list taken away',false,()=>F.updateDoc(ref('umair'),{stitch:F.deleteField()}));
  console.log('writes that leave the list alone');
  for(const u of['umair','haris','faizan','raees','arfat','mustafa']){await t(u+' changes something else on the PO',true,()=>F.updateDoc(ref(u),{notes:'by '+u,qcDispositions:[{id:u}]}));}
  await t('the same list sent along',true,async()=>{const d=await got();await F.updateDoc(ref('haris'),{stitch:d.stitch,notes:'x'});});
  await t('the whole PO written over with the same list',true,async()=>{const d=await got();await F.setDoc(ref('haris'),Object.assign(d,{notes:'y'}));});
  await seed({});await t('a PO without a list',true,()=>F.updateDoc(ref('haris'),{notes:'z'}));
  await t('an old PO without a list',true,async()=>{await admin(r=>F.setDoc(r,{id:'PO-900',code:'A',ts:1}));await F.updateDoc(ref('abbas'),{currentStage:'qc'});});
  console.log(`\n${n-bad} of ${n} as they should be`);await env.cleanup();process.exit(bad?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
