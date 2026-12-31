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
const {doc,setDoc,updateDoc,getDoc,getDocs,deleteDoc,collection,query,limit,writeBatch}=dep('firebase/firestore');
const clone=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));

const P=(u)=>({uid:'u-'+u,email:u+'@groovy.op'});
const AFNAN=P('afnan'),AMMAR=P('ammar'),MUSTAFA=P('mustafa'),UZAIB=P('uzaib'),ARFAT=P('arfat'),RAEES=P('raees'),UMAIR=P('umair');
const QA={uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op'};

// ── the one table: what the app writes ─────────────────────────────────────────────────────────────────────────
const ENTRY_KEYS=['cutEntry','entryStartedAt','entryStartedBy'];                 // = pofEntryKeys()
const CUT_KEYS=['currentStage','stages','cutQty','cutBySize','cutBy','cutAt','cutDate','bundleIds','totalWeight','avgPerUnit','totalRoll','fabricConsumed','fabricConsumeFailed','cutMaster','liveAt','liveBy']; // = pofCutKeys()
const NOT_ON_DRAFT=['currentStage','cutEntry','entryStartedAt','entryStartedBy','releasedAt','cutAt','cutQty','cutBySize','cutBy','cutDate','bundleIds','cutMaster','liveAt','liveBy','qcStartedAt','qcStartedBy','qcReopenedAt','qcReopenedBy','qcReconClosedAt','qcReconClosedBy']; // = pofNotOnDraft()
const QC_STAMPS=['qcStartedAt','qcStartedBy','qcReopenedAt','qcReopenedBy','qcReconClosedAt','qcReconClosedBy']; // = pofQcStamps()
const NOW=Date.now();
const draft=(id)=>({id:id,flow:2,poStatus:'reserved',name:'Effortless Tee',code:'GST073',qty:100,sizes:{S:50,M:50},stages:{cutting:{done:false},bundling:{done:false}},createdBy:'Afnan',createdAt:'2026-12-14',ts:NOW});
const legacy=(id)=>({id:id,poStatus:'in_production',currentStage:'cutting',name:'Old Tee',code:'GST001',qty:100,sizes:{S:100},stages:{cutting:{done:false}},ts:NOW});
const entry=(rev)=>({rev:rev,sizes:{S:50,M:50},master:'Alam',rolls:[],updatedAt:NOW,updatedBy:'uzaib'});
// poeSaveEntry's `update` for the FIRST save of a draft, and for a later save.
const FIRST_SAVE=()=>({cutEntry:entry(1),entryStartedAt:NOW,entryStartedBy:'uzaib',poStatus:'in_production',currentStage:'cutting',releasedAt:NOW});
const LATER_SAVE=(rev)=>({cutEntry:entry(rev)});
// poeMakeLive: poCutTxPlan's poUpdate + extraPo (dotted keys, as tx.update takes them).
const MAKE_LIVE=()=>({currentStage:'qc',   // QC Department Phase 1: the app now sends a made-live PO straight to qc (poeMakeLive nextStage)
  cutQty:{S:50,M:50},cutBySize:{S:50,M:50},cutBy:'Kashif',cutAt:new Date().toISOString(),cutDate:'2026-12-15',bundleIds:['B-0001'],totalWeight:30,avgPerUnit:'300g',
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
  const sLive=()=>seed(ID,Object.assign(draft(ID),FIRST_SAVE(),{currentStage:'qc',cutAt:new Date().toISOString(),cutQty:{S:50,M:50},cutEntry:Object.assign(entry(2),{committedAt:NOW,committedBy:'uzaib',passId:'GP-500',committedRev:2}),liveAt:NOW,liveBy:'uzaib'}));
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
  await badLive('currentStage not qc (stitching)',m=>Object.assign(m,{currentStage:'stitching'}));
  await badLive('currentStage completed',m=>Object.assign(m,{currentStage:'completed'}));
  await t('Kashif: make live landing at bundling is now REFUSED (QC Department phase 5; the transitional acceptance is gone)',async()=>{await reset();await sProg();await assertFails(updateDoc(ref(UZAIB,ID),Object.assign(MAKE_LIVE(),{currentStage:'bundling'})));});
  await t('a LIVE flow:2 PO still stored at bundling (made live before Phase 1) heals to qc through the general path (QC people and managers), and Kashif cannot touch it',async()=>{
    const sLiveB=()=>seed(ID,Object.assign(draft(ID),FIRST_SAVE(),{currentStage:'bundling',cutAt:new Date().toISOString(),cutQty:{S:50,M:50},cutEntry:Object.assign(entry(2),{committedAt:NOW,committedBy:'uzaib',passId:'GP-500',committedRev:2}),liveAt:NOW,liveBy:'uzaib'}));
    for(const w of [P('faizan'),AFNAN,MUSTAFA]){await reset();await sLiveB();await assertSucceeds(updateDoc(ref(w,ID),{currentStage:'qc',qcStartedAt:NOW,qcStartedBy:w.email.split('@')[0]}));}
    await reset();await sLiveB();await assertFails(updateDoc(ref(UZAIB,ID),{currentStage:'qc'}));await assertFails(updateDoc(ref(UZAIB,ID),MAKE_LIVE()));});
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

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  // (A) Kashif cuts a LEGACY PO with the classic "Mark Cutting Done" (js/pos.js markCuttingDone -> poCutCommit -> poCutTxPlan).
  //     The real writer is run by tests/po-cut-commit.test.js's snapshot() over an in-memory Firestore; every commit it makes (bundles,
  //     counter, the PO update with its DOTTED keys) is replayed through the REAL rules as uzaib.
  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  console.log('Kashif: the classic cut of a legacy PO (the real writer, replayed)');
  const ST6=['cutting','bundling','stitching','printing','washing','qc'];
  const legacyCutPo=(o)=>{const stages={};ST6.forEach(k=>stages[k]={done:false,doneAt:null,doneBy:null,dueDate:'',notes:''});
    return Object.assign({id:'PO-001',name:'Live In Pants',code:'GD007',qty:100,sizes:{S:50,M:50},poStatus:'in_production',currentStage:'cutting',stages,totalRoll:'12',createdAt:'2026-10-01',ts:NOW},o||{});};
  const SCEN_PRE={override_used:{cutOverride:{by:'afnan',at:'2026-10-09T10:00:00.000Z',reason:'extra'}}};
  const putRaw=(p,d)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),d);});
  const batchRaw=(who,writes)=>{const d=as(who);const b=writeBatch(d);
    writes.forEach(w=>{const r=doc(d,...w.path.split('/'));if(w.op==='set')(w.merge?b.set(r,w.data,{merge:true}):b.set(r,w.data));else if(w.op==='update')b.update(r,w.data);else b.delete(r);});return b.commit();};
  const cutSnap=await require('./po-cut-commit.test.js').snapshot('js/pos.js');
  for(const name of ['plain','fabric_deducted','fabric_one_skipped','fabric_engine_throws','override_used','weight_without_rolls','counter_missing']){
    await t('legacy cut, writer scenario "'+name+'": every commit the app makes is accepted for Kashif',async()=>{
      const sc=cutSnap[name];if(!sc||!sc.commits.length)throw new Error('the writer made no commit');
      await reset();await putRaw('pos/PO-001',legacyCutPo(SCEN_PRE[name]));if(name!=='counter_missing')await putRaw('counters/main',{bundles:40});
      for(const c of sc.commits)await assertSucceeds(batchRaw(UZAIB,clone(c)));
      const s=await read('PO-001');if(s.currentStage!=='bundling'||s.stages.cutting.done!==true||s.stages.bundling.done!==false)throw new Error('merged doc wrong '+JSON.stringify(s.stages));});
  }
  await t('legacy cut: the plain writer\'s PO update has exactly the keys the rule names (nothing else is sent)',async()=>{
    const upd=cutSnap.plain.commits[0].find(w=>w.path==='pos/PO-001').data;
    const allowed=new Set(['currentStage','cutQty','cutBySize','cutBy','cutAt','cutDate','bundleIds','totalWeight','avgPerUnit','stages.cutting.done','stages.cutting.doneAt','stages.cutting.doneBy','totalRoll','fabricConsumed','fabricConsumeFailed','cutOverride.usedAt','cutOverride.actualTotal','cutOverride.pct']);
    for(const sc of Object.keys(cutSnap))for(const c of cutSnap[sc].commits)for(const w of c)if(w.path==='pos/PO-001'&&w.op==='update')Object.keys(w.data).forEach(k=>{if(!allowed.has(k))throw new Error(sc+': an unlisted key '+k);});
    if(!upd||!upd.currentStage)throw new Error('no update captured');});
  const CUT=()=>({currentStage:'bundling',cutQty:{S:50,M:50},cutBySize:{S:50,M:50},cutBy:'Kashif',cutAt:new Date().toISOString(),cutDate:'2026-12-15',bundleIds:['B-0041'],totalWeight:30,avgPerUnit:'300g','stages.cutting.done':true,'stages.cutting.doneAt':new Date().toISOString(),'stages.cutting.doneBy':'Kashif'});
  await t('legacy cut: a PO with NO poStatus (older documents) at cutting is cut by Kashif',async()=>{await reset();const p=legacyCutPo();delete p.poStatus;await putRaw('pos/PO-001',p);await assertSucceeds(updateDoc(ref(UZAIB,'PO-001'),CUT()));});
  await t('legacy cut: with the optional keys (totalRoll, fabricConsumed, fabricConsumeFailed, cutOverride.*) accepted',async()=>{await reset();await putRaw('pos/PO-001',legacyCutPo({cutOverride:{by:'afnan'}}));
    await assertSucceeds(updateDoc(ref(UZAIB,'PO-001'),Object.assign(CUT(),{totalRoll:'3',fabricConsumed:{kg:30},fabricConsumeFailed:{at:'x',by:'Kashif'},'cutOverride.usedAt':'x','cutOverride.actualTotal':100,'cutOverride.pct':100})));});
  const badCut=(label,seedMut,mut)=>t('legacy cut refused for Kashif: '+label,async()=>{await reset();await putRaw('pos/PO-001',legacyCutPo(seedMut));await assertFails(updateDoc(ref(UZAIB,'PO-001'),mut?mut(CUT()):CUT()));});
  await badCut('the PO already has a cut (cutAt)',{cutAt:'2026-10-01T00:00:00.000Z'});
  await badCut('cutting is already done',{stages:Object.assign(legacyCutPo().stages,{cutting:{done:true}})});
  await badCut('the PO is at bundling, not cutting',{currentStage:'bundling'});
  await badCut('the PO is at stitching (a stage that must never be moved BACK to bundling by the cut write)',{currentStage:'stitching'});
  await badCut('the PO is a legacy RESERVED PO (no stage)',{poStatus:'reserved',currentStage:null});
  await badCut('the PO is cancelled',{poStatus:'cancelled'});
  await badCut('the PO is complete',{poStatus:'complete'});
  await badCut('with an extra field (qty) mixed in',null,m=>Object.assign(m,{qty:5}));
  await badCut('with an extra field (notes) mixed in',null,m=>Object.assign(m,{notes:'x'}));
  await badCut('with another stage touched',null,m=>Object.assign(m,{'stages.bundling.done':true}));
  await badCut('with a stages.cutting field outside done/doneAt/doneBy (notes)',null,m=>Object.assign(m,{'stages.cutting.notes':'x'}));
  await badCut('moving the PO to stitching instead of bundling',null,m=>Object.assign(m,{currentStage:'stitching'}));
  await badCut('without stages.cutting.done = true',null,m=>{delete m['stages.cutting.done'];delete m['stages.cutting.doneAt'];delete m['stages.cutting.doneBy'];return m;});
  await badCut('with done set to false',null,m=>Object.assign(m,{'stages.cutting.done':false}));
  await badCut('without bundleIds',null,m=>{delete m.bundleIds;return m;});
  await badCut('without cutQty',null,m=>{delete m.cutQty;return m;});
  await badCut('with a cutOverride field outside usedAt/actualTotal/pct (by)',{cutOverride:{by:'afnan'}},m=>Object.assign(m,{'cutOverride.by':'uzaib'}));
  await badCut('with releasedAt (a flow:2 key) mixed in',null,m=>Object.assign(m,{releasedAt:1}));
  await badCut('with flow added',null,m=>Object.assign(m,{flow:2}));
  await t('legacy cut: a flow:2 draft or in-progress PO is NOT opened by this clause (the classic cut write is refused)',async()=>{
    for(const seeder of [sDraft,sProg]){await reset();await seeder();await assertFails(updateDoc(ref(UZAIB,ID),CUT()));}});
  await t('legacy cut: nobody else gains anything - Arfat/Raees/Umair/QA/signed-out: the existing general rule still decides (QA and signed-out refused)',async()=>{
    await reset();await putRaw('pos/PO-001',legacyCutPo());
    for(const w of [QA,'anon'])await assertFails(updateDoc(ref(w,'PO-001'),CUT()));
    for(const w of [ARFAT,RAEES,UMAIR,AFNAN,MUSTAFA]){await reset();await putRaw('pos/PO-001',legacyCutPo());await assertSucceeds(updateDoc(ref(w,'PO-001'),CUT()));}});
  await t('legacy cut: after the cut, Kashif cannot write the PO again (printLog append aside)',async()=>{await reset();await putRaw('pos/PO-001',legacyCutPo());await assertSucceeds(updateDoc(ref(UZAIB,'PO-001'),CUT()));
    await assertFails(updateDoc(ref(UZAIB,'PO-001'),CUT()));await assertFails(updateDoc(ref(UZAIB,'PO-001'),{qty:3}));await assertSucceeds(updateDoc(ref(UZAIB,'PO-001'),{printLog:[{at:NOW,by:'uzaib',stage:'after-cut'}]}));});

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  // (B) the REAL flow:2 writers (js/po-entry.js poeSaveEntry / poeMakeLive, js/po-flow-create.js poCreateDraft) replayed through the rules.
  //     The writer runs over tests/po-entry-fs.js (optimistic transactions, raw writes recorded in st.commitsFull); every commit, in order,
  //     is sent as ONE batch to the emulator as the right person. This replaces the hand-copied WRITES table for the real keys.
  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  console.log('flow:2: the real writers (poeSaveEntry, poeMakeLive, poCreateDraft) replayed');
  const harness=require('./harness'),{loadApp}=harness,{installMint}=require('./mint-helper'),{makeFs}=require('./po-entry-fs');
  const NOWR=Date.now();
  class FixedDate extends Date{constructor(...a){if(a.length===0)super(NOWR);else super(...a);}static now(){return NOWR;}}
  const SESSION=u=>({uid:'u-'+u,u:u,name:u[0].toUpperCase()+u.slice(1),role:u==='afnan'||u==='ammar'?'owner':(u==='uzaib'?'viewer':'manager'),email:u+'@groovy.op',stages:null,canPO:['afnan','ammar','mustafa'].indexOf(u)>-1});
  const K1='jersey__220gsm__black',K2='twill__300gsm__navy';
  const rollOf=(c,w)=>({rollCode:c,weight:w,gsm:220,unit:'kg',status:'in_stock',sourceFabId:'FAB-001'});
  const GOODE={sizes:{S:'50',M:'50'},days:[{at:1,by:'uzaib',sizes:{S:'50'}},{at:2,by:'uzaib',sizes:{M:'50'}}],split:{S:[25,25],M:[30,20]},master:'Alam',rolls:[{rollCode:'A1',invKey:K1,weight:20,useWeight:20,unit:'kg'},{rollCode:'A2',invKey:K1,weight:30,useWeight:25.5,unit:'kg'},{rollCode:'B1',invKey:K2,weight:40,useWeight:40,unit:'kg'}]};
  const ST6B=ST6;
  const po2=(o)=>{const stages={};ST6B.forEach(k=>stages[k]={done:false,doneAt:null,doneBy:null,dueDate:'',notes:''});
    return Object.assign({id:'PO-120',name:'Black Hoodie',code:'GHD012',qty:100,sizes:{S:50,M:50},fabric:'Fleece',poStatus:'reserved',stages,flow:2,createdBy:'Afnan',ts:NOWR-86400000},o||{});};
  const bootE=(user,po)=>{
    const f=makeFs();
    const a=loadApp({files:['js/ph-core.js','js/po-flow.js','js/ph-write.js','js/gatepass.js','js/gp-edit.js','js/vendor-pass.js','js/scan-box.js','js/fabric.js','js/pos.js','js/po-entry.js'],session:SESSION(user||'uzaib'),globals:Object.assign({},f.api,{Date:FixedDate,
      _gpEsc:s=>String(s==null?'':s),allPasses:[],allFabricInventory:[],allFabricMovements:[],allReturns:[],allGPEditRequests:[],allFabricIn:[],allPOs:[],currentPage:'',viewingPO:null,_fabInvDrillKey:null,_fabInvFilter:'all',_fabInvCatFilter:'',_fabInvSearchQ:'',loadData:async()=>{},
      console:{log(){},error(){},warn(){},info(){}},logActivity:async()=>{},embOnFabricIssued:async()=>{},embOnCuttingDone:async()=>{},confirm:()=>true})});
    installMint(a);
    const sh=fs.readFileSync(path.join(REPO,'js/shared.js'),'utf8');
    a.run(/const STAGES=\[[\s\S]*?\n\];/.exec(sh)[0]+';const STAGE_KEYS=STAGES.map(s=>s.key);');
    const seedInv=(rolls,key,b)=>{const d=Object.assign({key:key,rolls:JSON.parse(JSON.stringify(rolls)),totalWeight:0,lastMovementAt:1},b);f.put('fabric_inventory/'+key,d);a.ctx.allFabricInventory.push(Object.assign(JSON.parse(JSON.stringify(d)),{_id:key}));};
    seedInv([rollOf('A1',20),rollOf('A2',30),rollOf('A3',10)],K1,{fabType:'Jersey',gsm:220,color:'Black',unit:'kg'});
    seedInv([rollOf('B1',40),rollOf('B2',12)],K2,{fabType:'Twill',gsm:300,color:'Navy',unit:'kg'});
    const p=po2(po);f.put('pos/'+p.id,p);a.ctx.allPOs.push(Object.assign(JSON.parse(JSON.stringify(p)),{fbKey:p.id}));
    f.put('counters/main',{pos:120,gatepasses:300,bundles:40});
    return{a:a,f:f};
  };
  const callE=(d,fn,id,arg)=>{d.a.ctx.__id=id;d.a.ctx.__arg=arg;return d.a.run(fn+'(__id,__arg)');};
  const dumpPre=d=>{const o={};for(const [k,v] of d.f.store)o[k]=clone(v);return o;};
  const seedAll=async pre=>{await reset();await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();for(const k of Object.keys(pre))await setDoc(doc(d,...k.split('/')),clone(pre[k]));});};
  // replay the commits [from, to) of a writer, in order, as `who`; each as ONE batch (the writer's own all-or-nothing commit)
  const replayCommits=async(pre,commits,who)=>{await seedAll(pre);for(const c of commits)await batchRaw(who,clone(c));};
  // refused: the seeding is NOT inside the assertion (a seeding error must not read as a refusal); the FIRST commit must be a permission refusal
  const refusedFor=async(pre,commits,who,tag)=>{await seedAll(pre);await assertFails(batchRaw(who,clone(commits[0]))).catch(e=>{throw new Error(tag+': '+String(e&&e.message||e).split('\n')[0]);});};
  const need=(r,tag)=>{if(!r||r.ok===false)throw new Error(tag+': the app refused its own write: '+JSON.stringify(r&&(r.code||r.error)));};
  const retarget=(commits,from,to)=>JSON.parse(JSON.stringify(commits,(k,v)=>(v===from&&['by','updatedBy','committedBy','liveBy','entryStartedBy','createdBy'].indexOf(k)>-1)?to:v));

  await t('poeSaveEntry, FIRST save (rolls held, the pos update and the entry_started row): every commit is accepted for Kashif',async()=>{
    const d=bootE();const pre=dumpPre(d);const r=await callE(d,'poeSaveEntry','PO-120',{input:GOODE,expectedRev:0});need(r,'save');
    if(!d.f.st.commitsFull.length)throw new Error('no commit');
    const posW=[].concat(...d.f.st.commitsFull).filter(w=>w.path==='pos/PO-120');
    if(!posW.length||!posW[0].data.cutEntry||posW[0].data.poStatus!=='in_production')throw new Error('the pos write is not the first-save shape: '+JSON.stringify(posW[0]));
    await assertSucceeds(replayCommits(pre,d.f.st.commitsFull,UZAIB));
    const s=await read('PO-120');if(s.cutEntry.rev!==1||s.poStatus!=='in_production'||s.currentStage!=='cutting')throw new Error('stored wrong');});
  await t('poeSaveEntry, a LATER save (rev 2) and the roll SWAP (two commits: release, then hold + pos write): all accepted for Kashif',async()=>{
    const d=bootE();need(await callE(d,'poeSaveEntry','PO-120',{input:GOODE,expectedRev:0}),'save1');
    const pre=dumpPre(d);const n0=d.f.st.commitsFull.length;
    const next=clone(GOODE);next.rolls=[GOODE.rolls[0],{rollCode:'A3',invKey:K1,weight:10,useWeight:10,unit:'kg'},GOODE.rolls[2]];
    need(await callE(d,'poeSaveEntry','PO-120',{input:next,expectedRev:1}),'swap');
    const cs=d.f.st.commitsFull.slice(n0);if(cs.length<2)throw new Error('expected a two-commit swap, got '+cs.length);
    await assertSucceeds(replayCommits(pre,cs,UZAIB));
    const s=await read('PO-120');if(s.cutEntry.rev!==2||s.cutEntry.rolls.map(x=>x.rollCode).join()!=='A1,A3,B1')throw new Error('stored wrong '+JSON.stringify(s.cutEntry.rolls));
    // a plain later save with no roll change (sizes only) is a one-commit save
    const pre2=dumpPre(d);const m0=d.f.st.commitsFull.length;need(await callE(d,'poeSaveEntry','PO-120',{input:Object.assign(clone(next),{sizes:{S:'50',M:'50'},master:'Bilal'}),expectedRev:2}),'save3');
    await assertSucceeds(replayCommits(pre2,d.f.st.commitsFull.slice(m0),UZAIB));});
  await t('poeSaveEntry (first save): the same commits are refused for a manager, Arfat, Raees, Umair, QA and signed-out',async()=>{
    const d=bootE();const pre=dumpPre(d);need(await callE(d,'poeSaveEntry','PO-120',{input:GOODE,expectedRev:0}),'save');
    for(const [n,w] of [['Afnan',AFNAN],['Mustafa',MUSTAFA],['Arfat',ARFAT],['Raees',RAEES],['Umair',UMAIR],['QA',QA],['signed-out','anon']]){
      const to=n==='QA'||n==='signed-out'?'uzaib':n.toLowerCase();
      await refusedFor(pre,retarget(d.f.st.commitsFull,'uzaib',to),w,n+' replaying Kashif\'s save');}});
  const liveReady=async po=>{const d=bootE(null,po);need(await callE(d,'poeSaveEntry','PO-120',{input:GOODE,expectedRev:0}),'save');const pre=dumpPre(d);const n0=d.f.st.commitsFull.length;
    need(await callE(d,'poeMakeLive','PO-120',{expectedRev:1}),'live');return{d:d,pre:pre,commits:d.f.st.commitsFull.slice(n0)};};
  await t('poeMakeLive: the ONE commit (gate pass, counters, both inventory buckets, movements, bundles, the PO, the history row) is accepted for Kashif',async()=>{
    const {pre,commits}=await liveReady();if(commits.length!==1)throw new Error('make-live is not one commit: '+commits.length);
    const paths=commits[0].map(w=>w.op+':'+w.path).join(' ');
    for(const need1 of ['set:gatepasses/GP-301','counters/main','fabric_inventory/'+K1,'fabric_inventory/'+K2,'fabric_movements/','bundles/B-0041','pos/PO-120','pos/PO-120/history/'])if(paths.indexOf(need1)<0)throw new Error('commit lacks '+need1+': '+paths);
    // per document, so a refusal names the document
    await seedAll(pre);const ok=await batchRaw(UZAIB,clone(commits[0])).then(()=>null,e=>String(e&&e.message||e).split('\n')[0]);
    if(ok)throw new Error('the make-live batch was refused as Kashif: '+ok+' | docs: '+paths);
    const s=await read('PO-120');if(s.currentStage!=='qc'||s.cutEntry.committedAt==null||s.stages.cutting.done!==true||s.flow!==2)throw new Error('stored wrong');});
  await t('poeMakeLive with outside work: the same ONE commit with the vendor gate pass in it (two numbers) is accepted for Kashif, and refused whole when that pass is bad',async()=>{
    const {pre,commits,d}=await liveReady({jobs:[{kind:'printing',vendor:'Asghar Printing'},{kind:'sublimation',vendor:'Aqib Sublimation'}]});
    const v=commits[0].find(w=>w.path==='gatepasses/GP-302');if(commits.length!==1||!v)throw new Error('no vendor pass in the commit');
    await assertSucceeds(replayCommits(pre,commits,UZAIB));
    const s=await env.withSecurityRulesDisabled(async c=>{globalThis.__vp=(await getDoc(doc(c.firestore(),'gatepasses','GP-302'))).data();}).then(()=>globalThis.__vp);if(s.dest!=='Asghar Printing'||s.poId!=='PO-120'||s.totalUnits!==100)throw new Error('stored wrong');
    const bad=clone(commits);bad[0].find(w=>w.path==='gatepasses/GP-302').data.cost=5;await refusedFor(pre,bad,UZAIB,'a vendor pass with a cost');
    // the next vendor, from the pass that came back, by the real writer: QC and the three managers
    for(const [u,w] of [['faizan',P('faizan')],['haris',P('haris')],['afnan',AFNAN],['ammar',AMMAR],['mustafa',MUSTAFA]]){
      const back=Object.assign(clone(d.f.store.get('gatepasses/GP-302')),{returnedQty:100,returnStatus:'Complete',expectReturn:false});
      const e=await liveReady({jobs:[{kind:'printing',vendor:'Asghar Printing'},{kind:'sublimation',vendor:'Aqib Sublimation'}]});e.d.f.put('gatepasses/GP-302',back);
      e.d.a.ctx.session=SESSION(u);e.d.a.run("_gpFloorNow=async()=>0;gplAfterIssue=()=>true;phCanQc=x=>['faizan','haris'].includes(x);");
      const p2=dumpPre(e.d),n=e.d.f.st.commitsFull.length,r=await e.d.a.run("vgpMake('PO-120',{kind:'sublimation',vendor:'Aqib Sublimation'},{S:'40'})");need(r,'next as '+u);
      await assertSucceeds(replayCommits(p2,e.d.f.st.commitsFull.slice(n),w)).catch(x=>{throw new Error('next vendor as '+u+': '+x.message);});
      // the 10 that stayed follow on a further pass of the same job
      const p3=dumpPre(e.d),n3=e.d.f.st.commitsFull.length,r3=await e.d.a.run("vgpMake('PO-120',{kind:'sublimation',vendor:'Aqib Sublimation'},{})");need(r3,'late pieces as '+u);if(r3.pass.totalUnits!==10)throw new Error('late pieces: '+r3.pass.totalUnits);
      await assertSucceeds(replayCommits(p3,e.d.f.st.commitsFull.slice(n3),w)).catch(x=>{throw new Error('late pieces as '+u+': '+x.message);});}});
  await t('garment dye: no pass at going live; QC and the three managers make the one for Febknit from what QC received, with a shortfall noted',async()=>{
    for(const [u,w] of [['faizan',P('faizan')],['haris',P('haris')],['afnan',AFNAN],['ammar',AMMAR],['mustafa',MUSTAFA]]){
      const e=await liveReady({work:{dye:true},jobs:[]});if(e.commits[0].some(x=>x.path==='gatepasses/GP-302'))throw new Error('a vendor pass at going live');
      const p=clone(e.d.f.store.get('pos/PO-120'));p.packingReceipts=Object.entries(p.cutQty).filter(x=>x[1]>0).map(([size,n],i)=>({size,qty:i?n:n-3,by:'Faizan',ts:Date.now()}));e.d.f.put('pos/PO-120',p);
      e.d.a.ctx.session=SESSION(u);e.d.a.run("_gpFloorNow=async()=>0;gplAfterIssue=()=>true;phCanQc=x=>['faizan','haris'].includes(x);");const pre=dumpPre(e.d),n=e.d.f.st.commitsFull.length,r=await e.d.a.run("vgpMake('PO-120',{kind:'dye',vendor:'Febknit'},{})");need(r,'dye as '+u);if(!r.pass.notes||r.pass.dest!=='Febknit')throw new Error(JSON.stringify(r.pass));
      await assertSucceeds(replayCommits(pre,e.d.f.st.commitsFull.slice(n),w)).catch(x=>{throw new Error('dye as '+u+': '+x.message);});
    }});
  await t('vgpMake: Kashif makes the first vendor\'s pass again after it was removed; a manager changes the vendor (dest + partyId)',async()=>{
    const {d}=await liveReady({jobs:[{kind:'printing',vendor:'Asghar Printing'}]});
    d.f.put('gatepasses/GP-302',Object.assign(clone(d.f.store.get('gatepasses/GP-302')),{voided:{at:1,by:'afnan',byName:'Afnan',reason:'wrong'},partyId:'asghar_printing'}));
    d.a.ctx.session=SESSION('uzaib');d.a.run("_gpFloorNow=async()=>0;gplAfterIssue=()=>true;");
    const p2=dumpPre(d),n=d.f.st.commitsFull.length,r=await d.a.run("vgpMake('PO-120',{kind:'printing',vendor:'Asghar Printing'},{})");need(r,'first job again');
    await assertSucceeds(replayCommits(p2,d.f.st.commitsFull.slice(n),UZAIB));
    d.f.put('gatepasses/GP-303',Object.assign(clone(d.f.store.get('gatepasses/GP-303')),{partyId:'asghar_printing'}));
    d.a.ctx.session=SESSION('mustafa');d.a.run("gpnPartyIdFor=()=>'';");
    const p3=dumpPre(d),n3=d.f.st.commitsFull.length;need(await d.a.run("gpeEdit('GP-303',{reason:'plan changed',fields:{dest:'Other Printing'}})"),'new vendor');
    await assertSucceeds(replayCommits(p3,d.f.st.commitsFull.slice(n3),MUSTAFA));});
  await t('poeMakeLive: the same batch is refused for every other person (managers included)',async()=>{
    const {pre,commits}=await liveReady();
    for(const [n,w] of [['afnan',AFNAN],['mustafa',MUSTAFA],['arfat',ARFAT],['raees',RAEES],['umair',UMAIR],['qa',QA],['anon','anon']]){
      await refusedFor(pre,retarget(commits,'uzaib',n==='qa'||n==='anon'?'uzaib':n),w,n+' making the PO live');}});
  await t('poeMakeLive: each document of the batch is judged by the EXISTING rules (the other writes would be accepted on their own for Kashif)',async()=>{
    const {pre,commits}=await liveReady();const refused=[];
    for(const w of commits[0]){
      if(w.path==='pos/PO-120')continue;
      await seedAll(pre);let err=null;await batchRaw(UZAIB,[clone(w)]).catch(e=>{err=String(e&&e.message||e).split('\n')[0];});
      if(err)refused.push(w.op+' '+w.path+' -> '+err);}
    if(refused.length)throw new Error('refused as uzaib: '+refused.join(' | '));});
  for(const mgr of ['afnan','ammar','mustafa'])await t('poCreateDraft as '+mgr+': counter + pos/PO-nnn (flow:2 draft) + po_created history row are accepted',async()=>{
    const f=makeFs();const calls={};
    const a=loadApp({files:['js/ph-core.js','js/po-flow.js','js/ph-write.js','js/pos.js','js/po-flow-create.js'],session:SESSION(mgr),globals:Object.assign({},f.api,{Date:FixedDate,allPOs:[],allPasses:[],currentPage:'po-create',loadData:async()=>{},console:{log(){},error(){},warn(){},info(){}},logActivity:async()=>{},uploadToCloudinary:async()=>'https://res.cloudinary.com/x/u.jpg'})});
    installMint(a);const sh=fs.readFileSync(path.join(REPO,'js/shared.js'),'utf8');a.run(/const STAGES=\[[\s\S]*?\n\];/.exec(sh)[0]+';const STAGE_KEYS=STAGES.map(s=>s.key);');
    f.put('counters/main',{pos:120});const pre={};for(const [k,v] of f.store)pre[k]=clone(v);
    a.ctx.__in={name:'Black Hoodie',code:'GHD012',qty:120,sizes:{XS:0,S:20,M:40,L:40,XL:20,'2XL':0},fabric:'Fleece',pattern:'P-7',ratio:'1:2:2:1',fabricCode:'FL-300',store:'Main store',notes:'rush',imgFront:'https://res.cloudinary.com/x/front.jpg',imgBack:'',jobCopies:{embroidery:true,printing:false,washing:false},embellishment:{required:false},bundlingParts:null};
    const r=await a.run('poCreateDraft(__in,{})');need(r,'create');
    const cs=f.st.commitsFull;if(cs.length!==1)throw new Error('expected one commit, got '+cs.length);
    const paths=cs[0].map(w=>w.op+':'+w.path).join(' ');if(!/pos\/PO-121 /.test(paths+' ')||!/history\//.test(paths)||!/counters\/main/.test(paths))throw new Error('unexpected writes: '+paths);
    await assertSucceeds(replayCommits(pre,cs,mgr==='afnan'?AFNAN:mgr==='ammar'?AMMAR:MUSTAFA));
    const s=await read('PO-121');if(s.flow!==2||s.poStatus!=='reserved'||('currentStage' in s))throw new Error('stored wrong');
    if(mgr==='mustafa'){ // the same commit as everyone else
      for(const [n,w] of [['arfat',ARFAT],['uzaib',UZAIB],['raees',RAEES],['umair',UMAIR],['qa',QA],['anon','anon']]){
        await refusedFor(pre,retarget(cs,'mustafa',n==='qa'||n==='anon'?'mustafa':n),w,n+' creating a flow:2 draft');}}});

  for(const [mgr,me] of [['afnan',AFNAN],['ammar',AMMAR],['mustafa',MUSTAFA]])await t('New PO as '+mgr+': making a draft with every new field, changing it, and the store request are accepted',async()=>{
    const f=makeFs();
    const a=loadApp({files:['js/ph-core.js','js/por-core.js','js/po-flow.js','js/ph-write.js','js/pos.js','js/trims.js','js/store-stock-core.js','js/store.js','js/po-trims-core.js','js/po-trims-save.js','js/product-library.js','js/po-flow-create.js','js/po-work-core.js','js/po-new.js'],session:SESSION(mgr),globals:Object.assign({},f.api,{Date:FixedDate,allPOs:[],allPasses:[],allItems:[{code:'L1',balance:5}],allPoIssueRequests:[],printingDataLoaded:true,allRecipes:[],_lookupRate:()=>null,localStorage:{getItem:()=>null,setItem(){},removeItem(){}},loadData:async()=>{},console:{log(){},error(){},warn(){},info(){}}})});
    installMint(a);const sh=fs.readFileSync(path.join(REPO,'js/shared.js'),'utf8');a.run(/const STAGES=\[[\s\S]*?\n\];/.exec(sh)[0]+';const STAGE_KEYS=STAGES.map(s=>s.key);');
    f.put('counters/main',{pos:120});f.put('articles/GHD012',{code:'GHD012',name:'Black Hoodie',active:true,approved:{by:'afnan',at:'x'}});const pre={};for(const [k,v] of f.store)pre[k]=clone(v);
    const r=await a.run(`(async()=>{const F={code:'GHD012',name:'Black Hoodie',imgs:['https://res.cloudinary.com/x/f.jpg'],sizes:{on:['S','M'],other:[],known:true},chart:{img:'',rows:[{m:'Chest',v:{S:'20'}}]},trims:true,first:false};
      const S=Object.assign(ponBlank('t1'),{code:'GHD012',total:'30',sizes:{S:'10',M:'20'},over:'yes',prio:'urgent',fab:'Fleece',colour:'Black',work:{printing:true,dye:true},due:'2027-01-05',notes:'x',from:{rank:1,date:'2026-12-26'}});
      const c=await ponCreate(S,F);if(!c.ok)return c;const E=ponFromPO(Object.assign({fbKey:c.id},c.po));E.total='40';E.sizes={S:'20',M:'20'};const e=await ponSaveEdit(E,F);if(!e.ok)return e;await trpMake(e.po,{_id:'T1',items:[{itemCode:'L1',qtyPerPiece:1}]});return e;})()`);
    need(r,'New PO');const cs=f.st.commitsFull;if(cs.length!==3)throw new Error('expected three commits, got '+cs.length);
    await assertSucceeds(replayCommits(pre,cs,me));const s=await read('PO-121');if(s.sheetVersion!==2||s.qty!==40||s.oversell!==true||s.poStatus!=='reserved')throw new Error('stored wrong');
    if(mgr==='afnan')await refusedFor(pre,retarget(cs.slice(0,1),'afnan','arfat'),ARFAT,'arfat making this draft');});

  console.log('"Where is it now?" (js/po-track.js potSave): the real commit, replayed against the rules');
  for(const [mgr,me] of [['afnan',AFNAN],['ammar',AMMAR],['mustafa',MUSTAFA]])await t('potSave as '+mgr+': a cut new-style PO at qc, and a legacy PO; `moves` and the history rows: two words, sublimation, and one taken back',async()=>{
    const DAY=86400000,f=makeFs(),iso=n=>new Date(Date.now()-n*DAY).toISOString();
    const a=loadApp({files:['js/shared.js','js/ph-core.js','js/po-flow.js','js/ph-write.js','js/por-core.js','js/po-track.js','js/po-registry.js'],session:SESSION(mgr),globals:Object.assign({},f.api,{allPOs:[],allPasses:[],loadData:async()=>{},logActivity:async()=>{},console:{log(){},error(){},warn(){},info(){}}})});
    a.run('session='+JSON.stringify(SESSION(mgr)));
    f.put('pos/PO-120',Object.assign(draft('PO-120'),FIRST_SAVE(),{currentStage:'qc',stages:{cutting:{done:true}},cutAt:iso(5),cutQty:{S:50,M:50},liveAt:NOW,liveBy:'uzaib'}));f.put('pos/PO-020',legacy('PO-020'));
    const pre={};for(const [k,v] of f.store)pre[k]=clone(v);
    for(const id of ['PO-120','PO-020']){const day=iso(1).slice(0,10);need(await a.run('potSave("'+id+'","printing","'+day+'",null)'),'first');const at=f.store.get('pos/'+id).moves[0].at;need(await a.run('potSave("'+id+'","stitching",porDay(Date.now()),{at:'+at+',qc:null})'),'second');const w=()=>f.store.get('pos/'+id).moves.slice(-1)[0].at;
      need(await a.run('potSave("'+id+'","sublimation",porDay(Date.now()),{at:'+w()+',qc:null})'),'third');need(await a.run('potUndo("'+id+'",'+w()+')'),'undo');}
    const cs=f.st.commitsFull;if(cs.length!==8||cs.some(c=>c.length!==2))throw new Error('expected eight commits of two writes');
    await assertSucceeds(replayCommits(pre,cs,me));
    for(const id of ['PO-120','PO-020']){const s=await read(id);if(s.moves.length!==4||!s.moves[3].undo||s.currentStage!==pre['pos/'+id].currentStage)throw new Error('stored wrong');}
    if(mgr==='afnan')for(const [n,w] of [['uzaib',UZAIB],['arfat',ARFAT],['qa',QA],['anon','anon']])await refusedFor(pre,retarget(cs,'afnan',n==='qa'||n==='anon'?'afnan':n),w,n+' saying where a PO is');});
  console.log('Urgent, hold and notes on the PO (js/po-marks.js): the real commits, replayed against the rules');
  for(const [mgr,me] of [['afnan',AFNAN],['ammar',AMMAR],['mustafa',MUSTAFA]])await t('as '+mgr+': urgent, hold with a reason, a note, off hold, normal',async()=>{
    const f=makeFs(),a=loadApp({files:['js/shared.js','js/ph-core.js','js/ph-data.js','js/po-flow.js','js/ph-write.js','js/por-core.js','js/po-track.js','js/po-registry.js','js/po-marks.js'],session:SESSION(mgr),globals:Object.assign({},f.api,{allPOs:[],allPasses:[],loadData:async()=>{},logActivity:async()=>{},console:{log(){},error(){},warn(){},info(){}}})});
    a.run('prsDraw=()=>{};');a.run('session='+JSON.stringify(SESSION(mgr)));f.put('pos/PO-120',draft('PO-120'));const pre={};for(const [k,v] of f.store)pre[k]=clone(v);
    await a.run('phLoadStage("marks")');
    for(const c of ['pomSave("PO-120",{priority:"urgent"})','pomSave("PO-120",{hold:{reason:"zips are late"}})','(_pomOf("PO-120").note="call the vendor",pomNote("PO-120"))','pomSave("PO-120",{hold:null})','pomSave("PO-120",{priority:"normal"})']){await a.run(c);if(a.run('_pomOf("PO-120").bad'))throw new Error(a.run('_pomOf("PO-120").msg'));}
    const cs=f.st.commitsFull;if(cs.length!==5)throw new Error('expected five commits, got '+cs.length);
    await assertSucceeds(replayCommits(pre,cs,me));
    if(mgr==='afnan')for(const [n,w] of [['uzaib',UZAIB],['arfat',ARFAT],['qa',QA],['anon','anon']])await refusedFor(pre,retarget(cs,'afnan',n==='qa'||n==='anon'?'afnan':n),w,n+' marking a PO');});
  console.log('\n'+pass+' passed, '+fail+' failed');
  await env.cleanup();
  process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
