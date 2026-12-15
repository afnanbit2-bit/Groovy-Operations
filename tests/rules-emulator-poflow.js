/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-poflow.js — the PO flow redesign Phase 4 rules for `pos` (flow:2), in the REAL Firestore emulator.
   Not a *.test.js on purpose (needs firebase-tools, Java, the emulator; CI installs nothing). Run by hand:

     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null
     npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     # firebase.json in that directory: {"firestore":{"rules":"<repo>/firestore.rules"},"emulators":{"firestore":{"port":18181}}}
     cd /tmp/emu && EMU_DEPS=/tmp/emu/node_modules ./node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-pof "node <repo>/tests/rules-emulator-poflow.js"

   RULES_FILE=<path> tests another rules file (the mutation runner uses it). Exit code 1 on any failure.

   HOW THE WRITES ARE BUILT. The three flow:2 writes (create draft, entry save, make live) are NOT replayed through
   js/po-entry.js here: poeSaveEntry / poeMakeLive need the fabric engine, the stock buckets and the gate-pass mint, and that file
   was still being finished when this was written. Instead each write is built from ONE table below (WRITES), copied from what
   js/po-entry.js poeSaveEntry (update = {cutEntry, entryStartedAt/By on the first save, poStatus/currentStage/releasedAt on the
   draft -> in progress step}) and poeMakeLive (poCutTxPlan poUpdate + extraPo) pass to tx.update, and sent with updateDoc using the
   same dotted keys the app uses ('cutEntry.committedAt', 'stages.cutting.done', 'cutOverride.usedAt'). If the app's key list
   changes, change THIS table and the three pof*Keys() functions in firestore.rules (the test fails if the two disagree).
   ───────────────────────────────────────────────────────────────────────── */
const fs=require('fs');
const path=require('path');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc,getDoc,getDocs,deleteDoc,collection,query,limit}=dep('firebase/firestore');

const P=(u)=>({uid:'u-'+u,email:u+'@groovy.op'});
const AFNAN=P('afnan'),AMMAR=P('ammar'),MUSTAFA=P('mustafa'),UZAIB=P('uzaib'),ARFAT=P('arfat'),RAEES=P('raees'),UMAIR=P('umair');
const QA={uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op'};

// ── the one table: what the app writes ─────────────────────────────────────────────────────────────────────────
const ENTRY_KEYS=['cutEntry','entryStartedAt','entryStartedBy'];                 // = pofEntryKeys()
const CUT_KEYS=['currentStage','stages','cutQty','cutBySize','cutBy','cutAt','cutDate','bundleIds','totalWeight','avgPerUnit','totalRoll','fabricConsumed','fabricConsumeFailed','cutMaster','liveAt','liveBy']; // = pofCutKeys()
const NOT_ON_DRAFT=['currentStage','cutEntry','entryStartedAt','entryStartedBy','releasedAt','cutAt','cutQty','cutBySize','cutBy','cutDate','bundleIds','cutMaster','liveAt','liveBy']; // = pofNotOnDraft()
const NOW=Date.now();
const draft=(id)=>({id:id,flow:2,poStatus:'reserved',name:'Effortless Tee',code:'GST073',qty:100,sizes:{S:50,M:50},stages:{cutting:{done:false},bundling:{done:false}},createdBy:'Afnan',createdAt:'2026-12-14',ts:NOW});
const legacy=(id)=>({id:id,poStatus:'in_production',currentStage:'cutting',name:'Old Tee',code:'GST001',qty:100,sizes:{S:100},stages:{cutting:{done:false}},ts:NOW});
const entry=(rev)=>({rev:rev,sizes:{S:50,M:50},master:'Alam',rolls:[],updatedAt:NOW,updatedBy:'uzaib'});
// poeSaveEntry's `update` for the FIRST save of a draft, and for a later save.
const FIRST_SAVE=()=>({cutEntry:entry(1),entryStartedAt:NOW,entryStartedBy:'uzaib',poStatus:'in_production',currentStage:'cutting',releasedAt:NOW});
const LATER_SAVE=(rev)=>({cutEntry:entry(rev)});
// poeMakeLive: poCutTxPlan's poUpdate + extraPo (dotted keys, as tx.update takes them).
const MAKE_LIVE=()=>({currentStage:'bundling',cutQty:{S:50,M:50},cutBySize:{S:50,M:50},cutBy:'Kashif',cutAt:new Date().toISOString(),cutDate:'2026-12-15',bundleIds:['B-0001'],totalWeight:30,avgPerUnit:'300g',
  'stages.cutting.done':true,'stages.cutting.doneAt':new Date().toISOString(),'stages.cutting.doneBy':'Kashif',totalRoll:'3',fabricConsumed:{kg:30},
  'cutEntry.committedAt':NOW,'cutEntry.committedBy':'uzaib','cutEntry.passId':'GP-500','cutEntry.committedRev':2,cutMaster:'Alam',liveAt:NOW,liveBy:'uzaib'});

let pass=0,fail=0;
async function t(name,fn){try{await fn();pass++;console.log('  ok   '+name);}catch(e){fail++;console.log('  FAIL '+name+'\n       '+String(e&&e.message||e).split('\n')[0]);}}

(async()=>{
  const rulesText=fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8');
  const hp=process.env.FIRESTORE_EMULATOR_HOST;
  const env=await initializeTestEnvironment({projectId:'demo-pof',firestore:{rules:rulesText,host:hp?hp.split(':')[0]:'127.0.0.1',port:hp?Number(hp.split(':')[1]):8080}});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const seed=(id,data)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'pos',id),data);});
  const read=async id=>{let o=null;await env.withSecurityRulesDisabled(async c=>{const s=await getDoc(doc(c.firestore(),'pos',id));o=s.exists()?s.data():null;});return o;};
  const reset=()=>env.clearFirestore();
  const ref=(w,id)=>doc(as(w),'pos',id);
  const ID='PO-501';
  // seeded states
  const sDraft=()=>seed(ID,draft(ID));
  const sProg=()=>seed(ID,Object.assign(draft(ID),FIRST_SAVE(),{cutEntry:entry(2)}));
  const sLive=()=>seed(ID,Object.assign(draft(ID),FIRST_SAVE(),{currentStage:'bundling',cutAt:new Date().toISOString(),cutQty:{S:50,M:50},cutEntry:Object.assign(entry(2),{committedAt:NOW,committedBy:'uzaib',passId:'GP-500',committedRev:2}),liveAt:NOW,liveBy:'uzaib'}));
  const sLegacy=()=>seed('PO-020',legacy('PO-020'));
  const MGR=[AFNAN,AMMAR,MUSTAFA];

  console.log('lists in the rules equal the lists in this test');
  const listOf=n=>{const m=rulesText.match(new RegExp('function '+n+'\\(\\) \\{ return \\[([^\\]]*)\\]'));return m?m[1].split(',').map(x=>x.trim().replace(/'/g,'')):null;};
  await t('pofEntryKeys / pofCutKeys / pofNotOnDraft are exactly the test table',async()=>{
    const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    if(!eq(listOf('pofEntryKeys'),ENTRY_KEYS))throw new Error('pofEntryKeys differ: '+listOf('pofEntryKeys'));
    if(!eq(listOf('pofCutKeys'),CUT_KEYS))throw new Error('pofCutKeys differ: '+listOf('pofCutKeys'));
    if(!eq(listOf('pofNotOnDraft'),NOT_ON_DRAFT))throw new Error('pofNotOnDraft differ: '+listOf('pofNotOnDraft'));});
  await t('every key the make-live table writes is in the rules (cut keys + cutEntry + cutOverride)',async()=>{
    const top=new Set(Object.keys(MAKE_LIVE()).map(k=>k.split('.')[0]));
    for(const k of top)if(!CUT_KEYS.concat(['cutEntry','cutOverride']).includes(k))throw new Error('make-live writes '+k+', not in the rules list');});
  await t('every key the entry-save table writes is allowed (entry keys + poStatus/currentStage/releasedAt)',async()=>{
    for(const k of Object.keys(FIRST_SAVE()))if(!ENTRY_KEYS.concat(['poStatus','currentStage','releasedAt']).includes(k))throw new Error(k);});

  console.log('create');
  for(const w of MGR)await t(w.email+' creates a flow:2 draft',async()=>{await reset();await assertSucceeds(setDoc(ref(w,ID),draft(ID)));});
  for(const [n,w] of [['Arfat',ARFAT],['Kashif (uzaib)',UZAIB],['Raees',RAEES],['Umair',UMAIR],['QA',QA],['signed-out','anon']])
    await t(n+' cannot create a flow:2 draft',async()=>{await reset();await assertFails(setDoc(ref(w,ID),draft(ID)));});
  const bad=(name,mut)=>t('a manager cannot create a flow:2 doc that '+name,async()=>{await reset();await assertFails(setDoc(ref(AFNAN,ID),mut(draft(ID))));});
  await bad('is not reserved',d=>Object.assign(d,{poStatus:'in_production'}));
  await bad('has a currentStage',d=>Object.assign(d,{currentStage:'cutting'}));
  for(const k of NOT_ON_DRAFT.filter(k=>k!=='currentStage'))await bad('carries '+k,d=>Object.assign(d,{[k]:k==='cutEntry'?{rev:1}:1}));
  await bad('has flow 1',d=>Object.assign(d,{flow:1}));
  await bad('has flow "2" as text',d=>Object.assign(d,{flow:'2'}));
  await bad('has flow null',d=>Object.assign(d,{flow:null}));
  await bad('has an id that is not its document id',d=>Object.assign(d,{id:'PO-999'}));
  await t('a manager cannot create a flow:2 draft under a non-PO id',async()=>{await reset();await assertFails(setDoc(doc(as(AFNAN),'pos','X-1'),Object.assign(draft('X-1'))));});
  await t('legacy creates (no flow key) are unchanged: Raees, Arfat and an owner may still create',async()=>{await reset();
    for(const [w,id] of [[RAEES,'PO-601'],[ARFAT,'PO-602'],[AFNAN,'PO-603']])await assertSucceeds(setDoc(ref(w,id),legacy(id)));});
  await t('Kashif cannot create a legacy-shaped PO',async()=>{await reset();await assertFails(setDoc(ref(UZAIB,'PO-604'),legacy('PO-604')));});
  await t('QA / signed-out cannot create a legacy PO',async()=>{await reset();await assertFails(setDoc(ref(QA,'PO-605'),legacy('PO-605')));await assertFails(setDoc(ref('anon','PO-606'),legacy('PO-606')));});
  await t('a legacy-shaped create cannot smuggle entry keys',async()=>{await reset();await assertFails(setDoc(ref(AFNAN,'PO-607'),Object.assign(legacy('PO-607'),{cutEntry:{rev:1}})));
    await assertFails(setDoc(ref(AFNAN,'PO-608'),Object.assign(legacy('PO-608'),{entryStartedAt:NOW})));});

  console.log('flow is immutable');
  await t('flow cannot be ADDED to a legacy PO (manager, owner, Kashif)',async()=>{await reset();await sLegacy();
    for(const w of [AFNAN,MUSTAFA,UZAIB,RAEES])await assertFails(updateDoc(ref(w,'PO-020'),{flow:2}));});
  await t('flow cannot be REMOVED or CHANGED on a flow:2 PO',async()=>{await reset();await sDraft();
    const {deleteField}=dep('firebase/firestore');
    for(const w of [AFNAN,MUSTAFA,UZAIB,RAEES]){await assertFails(updateDoc(ref(w,ID),{flow:deleteField()}));await assertFails(updateDoc(ref(w,ID),{flow:1}));await assertFails(updateDoc(ref(w,ID),{flow:3}));}});
  await t('flow cannot be changed together with an otherwise allowed Kashif save',async()=>{await reset();await sDraft();await assertFails(updateDoc(ref(UZAIB,ID),Object.assign(FIRST_SAVE(),{flow:1})));});

  console.log('Kashif: the entry save');
  await t('Kashif: the first save of a draft (cutEntry, entryStartedAt/By, in progress, releasedAt)',async()=>{await reset();await sDraft();await assertSucceeds(updateDoc(ref(UZAIB,ID),FIRST_SAVE()));
    const s=await read(ID);if(s.poStatus!=='in_production'||s.currentStage!=='cutting'||s.cutEntry.rev!==1)throw new Error('stored wrong');});
  await t('Kashif: a later save (rev + 1)',async()=>{await reset();await sProg();await assertSucceeds(updateDoc(ref(UZAIB,ID),LATER_SAVE(3)));});
  await t('Kashif: a later save may not skip a revision',async()=>{await reset();await sProg();await assertFails(updateDoc(ref(UZAIB,ID),LATER_SAVE(4)));});
  await t('Kashif: a later save may not repeat the revision',async()=>{await reset();await sProg();await assertFails(updateDoc(ref(UZAIB,ID),{cutEntry:Object.assign(entry(2),{master:'Other'})}));});
  await t('Kashif: a save stamped by somebody else is refused',async()=>{await reset();await sProg();await assertFails(updateDoc(ref(UZAIB,ID),{cutEntry:Object.assign(entry(3),{updatedBy:'afnan'})}));});
  await t('Kashif: entryStartedBy must be him, and cannot be rewritten after the first save',async()=>{await reset();await sDraft();
    await assertFails(updateDoc(ref(UZAIB,ID),Object.assign(FIRST_SAVE(),{entryStartedBy:'afnan'})));await reset();await sProg();
    await assertFails(updateDoc(ref(UZAIB,ID),Object.assign(LATER_SAVE(3),{entryStartedAt:NOW+1})));});
  await t('Kashif: a save cannot go live by itself (committedAt / passId inside cutEntry)',async()=>{await reset();await sProg();
    for(const k of ['committedAt','committedBy','passId','committedRev'])await assertFails(updateDoc(ref(UZAIB,ID),{cutEntry:Object.assign(entry(3),{[k]:k==='committedAt'||k==='committedRev'?NOW:'x'})}));});
  await t('Kashif: a save cannot also write cut data, stages, or status',async()=>{await reset();await sProg();
    for(const extra of [{cutQty:{S:1}},{cutAt:'x'},{bundleIds:['B-1']},{stages:{cutting:{done:true}}},{currentStage:'bundling'},{poStatus:'completed'},{qty:5},{liveBy:'uzaib'}])
      await assertFails(updateDoc(ref(UZAIB,ID),Object.assign(LATER_SAVE(3),extra)));});
  await t('Kashif: the draft -> in progress step must be exactly in_production / cutting',async()=>{await reset();await sDraft();
    await assertFails(updateDoc(ref(UZAIB,ID),Object.assign(FIRST_SAVE(),{currentStage:'bundling'})));
    await assertFails(updateDoc(ref(UZAIB,ID),Object.assign(FIRST_SAVE(),{poStatus:'cancelled'})));});
  await t('Kashif: nothing but a printLog append may be written to a LEGACY PO; a legacy edit is refused',async()=>{await reset();await sLegacy();
    await assertFails(updateDoc(ref(UZAIB,'PO-020'),{qty:5}));await assertFails(updateDoc(ref(UZAIB,'PO-020'),{currentStage:'bundling'}));
    await assertFails(updateDoc(ref(UZAIB,'PO-020'),LATER_SAVE(1)));await assertFails(updateDoc(ref(UZAIB,'PO-020'),FIRST_SAVE()));
    await assertSucceeds(updateDoc(ref(UZAIB,'PO-020'),{printLog:[{at:NOW,by:'uzaib',stage:'before-cut'}]}));});
  await t('Kashif: a flow:2 PO edit outside the entry (qty, name) is refused',async()=>{await reset();await sProg();await assertFails(updateDoc(ref(UZAIB,ID),{qty:5}));await assertFails(updateDoc(ref(UZAIB,ID),{name:'x'}));});
  await t('Kashif: nothing after committedAt (the PO is live)',async()=>{await reset();await sLive();
    await assertFails(updateDoc(ref(UZAIB,ID),LATER_SAVE(3)));await assertFails(updateDoc(ref(UZAIB,ID),{'cutEntry.rolls':['x']}));await assertFails(updateDoc(ref(UZAIB,ID),{'cutEntry.committedAt':NOW+5}));});

  await t('Kashif: a write that changes nothing is not a free pass (not read as a printLog append)',async()=>{await reset();await sProg();
    await assertFails(updateDoc(ref(UZAIB,ID),{cutEntry:entry(2)}));await assertFails(updateDoc(ref(UZAIB,ID),{qty:100}));});

  console.log('Kashif: make live');
  await t('Kashif: make live from in progress (the app\'s write set)',async()=>{await reset();await sProg();await assertSucceeds(updateDoc(ref(UZAIB,ID),MAKE_LIVE()));
    const s=await read(ID);if(!s.cutEntry.committedAt||s.stages.cutting.done!==true||s.stages.bundling.done!==false)throw new Error('merged doc wrong');});
  await t('Kashif: make live with a cutOverride.usedAt (the variance path)',async()=>{await reset();await sProg();await assertSucceeds(updateDoc(ref(UZAIB,ID),Object.assign(MAKE_LIVE(),{'cutOverride.usedAt':'x','cutOverride.actualTotal':100})));});
  for(const [n,w] of [['a manager (Afnan)',AFNAN],['Mustafa',MUSTAFA],['Arfat',ARFAT],['Raees',RAEES],['QA',QA],['signed-out','anon']])
    await t(n+' cannot make a PO live',async()=>{await reset();await sProg();await assertFails(updateDoc(ref(w,ID),MAKE_LIVE()));});
  await t('make live is refused from a draft (no entry yet)',async()=>{await reset();await sDraft();await assertFails(updateDoc(ref(UZAIB,ID),MAKE_LIVE()));});
  await t('make live twice is refused (already live)',async()=>{await reset();await sLive();await assertFails(updateDoc(ref(UZAIB,ID),MAKE_LIVE()));});
  const badLive=(name,mut)=>t('make live refused: '+name,async()=>{await reset();await sProg();await assertFails(updateDoc(ref(UZAIB,ID),mut(MAKE_LIVE())));});
  await badLive('without liveBy',m=>{delete m.liveBy;return m;});
  await badLive('liveBy somebody else',m=>Object.assign(m,{liveBy:'afnan'}));
  await badLive('committedBy somebody else',m=>Object.assign(m,{'cutEntry.committedBy':'afnan'}));
  await badLive('without committedAt',m=>{delete m['cutEntry.committedAt'];return m;});
  await badLive('currentStage not bundling',m=>Object.assign(m,{currentStage:'qc'}));
  await badLive('with another key (qty)',m=>Object.assign(m,{qty:1}));
  await badLive('with poStatus changed',m=>Object.assign(m,{poStatus:'completed'}));
  await badLive('with another stage touched',m=>Object.assign(m,{'stages.qc.done':true}));
  await badLive('with the entry\'s own data changed',m=>Object.assign(m,{'cutEntry.master':'Hacker'}));
  await badLive('with a reserved key (printLog) mixed in',m=>Object.assign(m,{releasedAt:1}));
  await t('make live is refused on a legacy PO',async()=>{await reset();await sLegacy();await assertFails(updateDoc(ref(UZAIB,'PO-020'),MAKE_LIVE()));});

  console.log('managers and everyone else');
  for(const w of [AFNAN,MUSTAFA,ARFAT,RAEES])await t(w.email+' cannot write cutEntry / entryStartedAt / entryStartedBy on a draft, in-progress or live flow:2 PO, or on a legacy PO',async()=>{
    for(const seeder of [sDraft,sProg,sLive]){await reset();await seeder();
      await assertFails(updateDoc(ref(w,ID),{cutEntry:entry(9)}));await assertFails(updateDoc(ref(w,ID),{entryStartedAt:NOW+777}));await assertFails(updateDoc(ref(w,ID),{entryStartedBy:'x'}));await assertFails(updateDoc(ref(w,ID),{'cutEntry.rev':9}));}
    await reset();await sLegacy();await assertFails(updateDoc(ref(w,'PO-020'),{cutEntry:entry(1)}));await assertFails(updateDoc(ref(w,'PO-020'),{entryStartedBy:'x'}));});
  await t('a manager cannot write cut data / stage on a flow:2 PO before it is live',async()=>{
    for(const seeder of [sDraft,sProg])for(const patch of [{cutQty:{S:1}},{cutAt:'x'},{bundleIds:['B-1']},{currentStage:'bundling'},{'stages.cutting.done':true},{liveBy:'afnan'},{cutMaster:'x'}]){
      await reset();await seeder();await assertFails(updateDoc(ref(AFNAN,ID),patch));}});
  await t('nobody but Kashif can release a flow:2 draft (poStatus in_production)',async()=>{await reset();await sDraft();
    for(const w of [AFNAN,MUSTAFA,RAEES])await assertFails(updateDoc(ref(w,ID),{poStatus:'in_production',currentStage:'cutting',releasedBy:'x',releasedAt:NOW}));});
  await t('managers may edit the ordinary fields of a draft and an in-progress PO (qty, notes, name)',async()=>{
    for(const seeder of [sDraft,sProg]){await reset();await seeder();await assertSucceeds(updateDoc(ref(AFNAN,ID),{qty:120,notes:'n',name:'New name'}));}});
  await t('a manager may approve a cut variance on an in-progress PO (cutOverride) and put a printLog on it',async()=>{await reset();await sProg();
    await assertSucceeds(updateDoc(ref(MUSTAFA,ID),{cutOverride:{by:'mustafa',reason:'x'}}));await assertSucceeds(updateDoc(ref(RAEES,ID),{printLog:[]}));});
  await t('a manager may cancel a draft and an in-progress flow:2 PO (cancelPO fields); Arfat and Raees may not',async()=>{
    const cancel={poStatus:'cancelled',currentStage:null,cancelledAt:'x',cancelledBy:'mustafa',cancelledReason:'r',cancelledFromStatus:'reserved',cancelledFromStage:null};
    for(const seeder of [sDraft,sProg]){await reset();await seeder();await assertSucceeds(updateDoc(ref(MUSTAFA,ID),cancel));
      for(const w of [ARFAT,RAEES]){await reset();await seeder();await assertFails(updateDoc(ref(w,ID),cancel));}}});
  await t('a cancel may not carry cut data with it',async()=>{await reset();await sProg();await assertFails(updateDoc(ref(AFNAN,ID),{poStatus:'cancelled',cutQty:{S:1}}));});
  await t('a LIVE flow:2 PO is updated like any legacy PO by signed-in users (stage work, override, force-advance)',async()=>{await reset();await sLive();
    await assertSucceeds(updateDoc(ref(RAEES,ID),{currentStage:'stitching','stages.bundling.done':true}));await assertSucceeds(updateDoc(ref(AFNAN,ID),{cutOverride:{by:'afnan'}}));});
  await t('legacy updates are unchanged for everybody signed in except Kashif (Raees, Arfat, owners)',async()=>{await reset();await sLegacy();
    for(const w of [AFNAN,MUSTAFA,ARFAT,RAEES,UMAIR]){await assertSucceeds(updateDoc(ref(w,'PO-020'),{currentStage:'bundling','stages.cutting.done':true,cutQty:{S:1},cutAt:'x'}));await seed('PO-020',legacy('PO-020'));}});
  await t('QA and signed-out cannot update any PO',async()=>{for(const seeder of [sLegacy,sDraft,sProg,sLive]){await reset();await seeder();
    for(const w of [QA,'anon']){await assertFails(updateDoc(ref(w,'PO-020'),{qty:5}).catch(e=>{throw e;}));await assertFails(updateDoc(ref(w,ID),{qty:5}));}}});

  console.log('delete');
  for(const w of [AFNAN,AMMAR,MUSTAFA])await t(w.email+' deletes a PO (legacy and flow:2)',async()=>{await reset();await sLegacy();await sDraft();await assertSucceeds(deleteDoc(ref(w,'PO-020')));await assertSucceeds(deleteDoc(ref(w,ID)));});
  for(const [n,w] of [['Kashif',UZAIB],['Arfat',ARFAT],['Raees',RAEES],['Umair',UMAIR],['QA',QA],['signed-out','anon']])
    await t(n+' cannot delete a PO',async()=>{await reset();await sLegacy();await sDraft();await seed("PO-777",legacy("PO-777"));await assertFails(deleteDoc(ref(w,'PO-020')));await assertFails(deleteDoc(ref(w,ID)));});

  console.log('read');
  await t('every signed-in user and QA reads a PO; signed-out does not',async()=>{await reset();await sDraft();
    for(const w of [AFNAN,UZAIB,RAEES,QA]){await assertSucceeds(getDoc(ref(w,ID)));await assertSucceeds(getDocs(query(collection(as(w),'pos'),limit(5))));}
    await assertFails(getDoc(ref('anon',ID)));});
  console.log('history sub-collection is untouched by this change');
  await t('Kashif still writes a history row for a PO that exists (his entry_started row)',async()=>{await reset();await sDraft();
    await assertSucceeds(setDoc(doc(as(UZAIB),'pos',ID,'history',NOW+'-abcd'),{at:NOW,by:'uzaib',byName:'Uzaib',type:'entry_started',data:{rev:1}}));});

  console.log('\n'+pass+' passed, '+fail+' failed');
  await env.cleanup();
  process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
