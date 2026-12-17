/* ─────────────────────────────────────────────────────────────────
   tests/rules-emulator-store-hardening.js — the 17 Dec 2026 tightening of seven collections that used to be
   `allow write: if signedIn()`: store_items, store_transactions, activity, counters, fulfillment_reports, qc_reports,
   printing_billing. Every ALLOWED case is a write shaped like the one the app makes (the file:line is in each comment);
   every DENIED case is something a signed-in worker could do before.

   Not a *.test.js on purpose (needs firebase-tools, the emulator and Java; CI installs nothing). Run by hand:

     EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-storehard "node tests/rules-emulator-store-hardening.js"

   Environment: RULES_FILE=<path> tests a different ruleset (use it with `git show origin/main:firestore.rules` to see the
   denied cases FAIL on the old rules = the old rules allowed them); T_ONLY=<regex>; D_FAILFAST=1.
   demo- project id: the emulator stays offline. All names invented. This checks the rules FILE, not what the Console has published.
   ─────────────────────────────────────────────────────────────────�*/
const fs=require('fs');
const path=require('path');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,getDocs,updateDoc,deleteDoc,addDoc,collection,runTransaction}=dep('firebase/firestore');

const P=(u)=>({uid:'u-'+u,email:u+'@groovy.op',u});
const AFNAN=P('afnan'),AMMAR=P('ammar'),MUSTAFA=P('mustafa'),ARFAT=P('arfat'),RAEES=P('raees'),HARIS=P('haris'),
  ZOHAIB=P('zohaib'),UZAIB=P('uzaib'),UMAIR=P('umair'),FAIZAN=P('faizan');
const QA={uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op',u:'claude'};
const OWNERS=[AFNAN,AMMAR],MANAGERS=[MUSTAFA,ARFAT];

let pass=0,fail=0;
const T_ONLY=process.env.T_ONLY?new RegExp(process.env.T_ONLY,'i'):null;
async function t(name,fn){
  if(T_ONLY&&!T_ONLY.test(name))return;
  try{await fn();pass++;console.log('  ok   '+name);}
  catch(e){fail++;console.log('  FAIL '+name+'\n       '+String(e&&e.message||e).split('\n')[0]);if(process.env.D_FAILFAST){console.log('FAILFAST');process.exit(1);}}
}
const hostOpt=()=>({host:process.env.FIRESTORE_EMULATOR_HOST?process.env.FIRESTORE_EMULATOR_HOST.split(':')[0]:'127.0.0.1',port:process.env.FIRESTORE_EMULATOR_HOST?Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]):8080});

(async()=>{
  const RULES=fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8');
  const env=await initializeTestEnvironment({projectId:process.env.EMU_PROJECT||'demo-storehard',firestore:Object.assign({rules:RULES},hostOpt())});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const seed=(p,data)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),data);});
  const read=async p=>{let out=null;await env.withSecurityRulesDisabled(async c=>{const s=await getDoc(doc(c.firestore(),...p.split('/')));out=s.exists()?s.data():null;});return out;};
  const reset=()=>env.clearFirestore();
  const who=w=>w==='anon'?'signed-out':w.u;

  /* ═══ store_items / store_transactions ═══ */
  // Shapes: js/store.js:493 (new item), :531 (balance update), :911-924 (issue), :506/:532 (receive row), :2364-2383 (rename).
  const ITEM=over=>Object.assign({code:'TH-01',name:'Thread white',category:'thread',unit:'cone',lowStockThreshold:50,sizeSpecific:false,balance:100},over||{});
  const TX=over=>Object.assign({type:'received',itemCode:'TH-01',itemName:'Thread white',supplier:'Vendor',date:'2026-12-17',notes:'',by:'Raees',ts:Date.now(),qty:40,unit:'cone'},over||{});
  const STORE_OK=[AFNAN,AMMAR,MUSTAFA,ARFAT,RAEES];
  const STORE_NO=[ZOHAIB,UZAIB,UMAIR,HARIS,FAIZAN,QA,'anon'];

  console.log('store_items');
  for(const w of STORE_OK){
    await t(who(w)+' receives stock: creates an item, updates its balance, and deletes it',async()=>{await reset();
      await assertSucceeds(setDoc(doc(as(w),'store_items','TH-01'),ITEM()));
      await assertSucceeds(setDoc(doc(as(w),'store_items','TH-01'),ITEM({balance:140})));
      await assertSucceeds(deleteDoc(doc(as(w),'store_items','TH-01')));});
  }
  for(const w of STORE_NO){
    await t(who(w)+' cannot create, change or delete a store item',async()=>{await reset();await seed('store_items/TH-01',ITEM());
      await assertFails(setDoc(doc(as(w),'store_items','TH-02'),ITEM({code:'TH-02'})));
      await assertFails(updateDoc(doc(as(w),'store_items','TH-01'),{balance:0}));
      await assertFails(deleteDoc(doc(as(w),'store_items','TH-01')));
      const s=await read('store_items/TH-01');if(!s||s.balance!==100)throw new Error('item changed');});
  }
  await t('every signed-in user (not QA-write, not signed-out) still READS items',async()=>{await reset();await seed('store_items/TH-01',ITEM());
    for(const w of [ZOHAIB,UZAIB,RAEES,HARIS,UMAIR,QA])await assertSucceeds(getDoc(doc(as(w),'store_items','TH-01')));await assertFails(getDoc(doc(as('anon'),'store_items','TH-01')));});

  console.log('store_transactions');
  for(const w of STORE_OK){
    await t(who(w)+' posts a receive row and an issue row (create)',async()=>{await reset();
      await assertSucceeds(setDoc(doc(as(w),'store_transactions','t1'),TX()));
      await assertSucceeds(setDoc(doc(as(w),'store_transactions','t2'),TX({type:'issued',issuedTo:'Production',purpose:'PO 12',poRef:'PO-012',qty:5})));});
    await t(who(w)+' can run the item-code rename (itemCode + the client _id) on a row',async()=>{await reset();const r0=TX();await seed('store_transactions/t1',r0);
      await assertSucceeds(setDoc(doc(as(w),'store_transactions','t1'),Object.assign({},r0,{itemCode:'TH-09',_id:'t1'})));
      const s=await read('store_transactions/t1');if(s.itemCode!=='TH-09')throw new Error('rename not stored');});
    await t(who(w)+' cannot rewrite a posted row\'s quantity, type or date',async()=>{await reset();const r=TX();await seed('store_transactions/t1',r);
      await assertFails(updateDoc(doc(as(w),'store_transactions','t1'),{qty:1}));
      await assertFails(updateDoc(doc(as(w),'store_transactions','t1'),{type:'issued'}));
      await assertFails(updateDoc(doc(as(w),'store_transactions','t1'),{ts:1,date:'2020-01-01'}));});
  }
  for(const w of [RAEES,MUSTAFA,ARFAT,ZOHAIB,UZAIB,HARIS,UMAIR,QA,'anon'])
    await t(who(w)+' cannot delete a movement row (no app path does; owners only)',async()=>{await reset();await seed('store_transactions/t1',TX());
      await assertFails(deleteDoc(doc(as(w),'store_transactions','t1')));if(!await read('store_transactions/t1'))throw new Error('deleted');});
  for(const w of OWNERS)
    await t(who(w)+' (owner) can delete a movement row',async()=>{await reset();await seed('store_transactions/t1',TX());await assertSucceeds(deleteDoc(doc(as(w),'store_transactions','t1')));});
  for(const w of STORE_NO)
    await t(who(w)+' cannot post, edit or rename movement rows',async()=>{await reset();await seed('store_transactions/t1',TX());
      await assertFails(setDoc(doc(as(w),'store_transactions','t9'),TX()));
      await assertFails(updateDoc(doc(as(w),'store_transactions','t1'),{itemCode:'X'}));
      await assertFails(updateDoc(doc(as(w),'store_transactions','t1'),{qty:1}));});

  /* ═══ activity (js/shared.js:638 logActivity -> addDoc) ═══ */
  console.log('activity');
  const ACT=u=>({user:'Name',u,role:'Title',action:'Item added via Receive',detail:'TH-01',ts:Date.now(),date:'17/12/2026'});
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT,RAEES,HARIS,ZOHAIB,UZAIB,UMAIR,FAIZAN])
    await t(who(w)+' appends an audit row (addDoc)',async()=>{await reset();await assertSucceeds(addDoc(collection(as(w),'activity'),ACT(w.u)));});
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT,RAEES,HARIS,ZOHAIB,UZAIB,UMAIR])
    await t(who(w)+' can NOT edit or delete an audit row (even an owner: the Console is the only way)',async()=>{await reset();await seed('activity/a1',ACT('afnan'));
      await assertFails(updateDoc(doc(as(w),'activity','a1'),{detail:'rewritten'}));
      await assertFails(setDoc(doc(as(w),'activity','a1'),ACT('x')));
      await assertFails(deleteDoc(doc(as(w),'activity','a1')));
      const s=await read('activity/a1');if(!s||s.u!=='afnan'||s.detail!=='TH-01')throw new Error('row changed');});
  await t('QA and signed-out cannot append; every signed-in role still READS the log; QA reads',async()=>{await reset();await seed('activity/a1',ACT('afnan'));
    await assertFails(addDoc(collection(as(QA),'activity'),ACT('claude')));await assertFails(addDoc(collection(as('anon'),'activity'),ACT('x')));
    for(const w of [AFNAN,ZOHAIB,QA])await assertSucceeds(getDocs(collection(as(w),'activity')));await assertFails(getDocs(collection(as('anon'),'activity')));});

  /* ═══ counters (js/shared.js getNextId / mintNextIdInTx / reserveBundleIds, fabric.js _allocFabLot, patterns.js, pos.js) ═══ */
  console.log('counters');
  const CT=over=>Object.assign({pos:10,gatepasses:20,bundles:300,returns:4,patterns:7,fabricin:12,stock_transfer:3,bstock_carton:9,fablot_ab:2},over||{});
  const bump=(w,patch)=>{const d=as(w);const ref=doc(d,'counters','main');return runTransaction(d,async tx=>{const s=await tx.get(ref);tx.update(ref,patch(s.data()));});};
  for(const w of [AFNAN,MUSTAFA,RAEES,ZOHAIB,UZAIB,HARIS,FAIZAN,UMAIR]){
    await t(who(w)+' mints the next number inside a transaction (pos +1, gatepasses +1, bundles +n, a NEW fablot_ key)',async()=>{await reset();await seed('counters/main',CT());
      await assertSucceeds(bump(w,c=>({pos:c.pos+1})));await assertSucceeds(bump(w,c=>({gatepasses:c.gatepasses+1})));
      await assertSucceeds(bump(w,c=>({bundles:c.bundles+25})));await assertSucceeds(bump(w,c=>({fablot_new:1})));await assertSucceeds(bump(w,c=>({fablot_ab:c.fablot_ab+1})));
      const s=await read('counters/main');if(s.pos!==11||s.gatepasses!==21||s.bundles!==325)throw new Error('values not stored');});
  }
  await t('the very first number creates counters/main (tx.set {pos:0,gatepasses:0,bundles:0,[field]:n})',async()=>{await reset();const d=as(ZOHAIB);
    await assertSucceeds(runTransaction(d,async tx=>{const ref=doc(d,'counters','main');await tx.get(ref);tx.set(ref,{pos:0,gatepasses:0,bundles:0,pos_:1,patterns:1});}));});
  await t('pos.js: tx.set(ctrRef,{bundles:last},{merge:true}) and tx.update bundles:max(cur,last) are allowed',async()=>{await reset();await seed('counters/main',CT());
    await assertSucceeds(bump(UZAIB,c=>({bundles:Math.max(c.bundles,c.bundles)})));await assertSucceeds(bump(UZAIB,c=>({bundles:c.bundles+3})));});
  for(const w of [ZOHAIB,UZAIB,MUSTAFA,AFNAN])
    await t(who(w)+' cannot wind a counter BACK (a PO / gate pass number would be re-issued)',async()=>{await reset();await seed('counters/main',CT());
      await assertFails(updateDoc(doc(as(w),'counters','main'),{pos:0}));await assertFails(updateDoc(doc(as(w),'counters','main'),{gatepasses:1}));
      await assertFails(updateDoc(doc(as(w),'counters','main'),{patterns:0}));await assertFails(updateDoc(doc(as(w),'counters','main'),{bstock_carton:2}));
      const s=await read('counters/main');if(s.pos!==10)throw new Error('counter changed');});
  await t('a whole-document replace that drops keys is refused',async()=>{await reset();await seed('counters/main',CT());
    await assertFails(setDoc(doc(as(ZOHAIB),'counters','main'),{pos:11}));});
  await t('nobody deletes counters (owners too), nobody writes another id, QA / signed-out cannot write',async()=>{await reset();await seed('counters/main',CT());
    await assertFails(deleteDoc(doc(as(AFNAN),'counters','main')));await assertFails(deleteDoc(doc(as(ZOHAIB),'counters','main')));
    await assertFails(setDoc(doc(as(ZOHAIB),'counters','other'),{pos:1}));
    await assertFails(updateDoc(doc(as(QA),'counters','main'),{pos:11}));await assertFails(updateDoc(doc(as('anon'),'counters','main'),{pos:11}));});
  await t('every signed-in user reads counters; QA reads',async()=>{await reset();await seed('counters/main',CT());for(const w of [ZOHAIB,UMAIR,QA])await assertSucceeds(getDoc(doc(as(w),'counters','main')));});

  /* ═══ fulfillment_reports (js/fulfillment.js:1798 setDoc, :2155 batch.set) ═══ */
  console.log('fulfillment_reports');
  const FR=over=>Object.assign({date:'2026-12-16',dispatched:[],returns:[],dispatchedTotal:{shipments:10,amount:50000},returnsTotal:{shipments:1,amount:4000},returnsRecorded:true,updatedAt:Date.now(),updatedBy:'Umair',updatedByU:'umair',enteredBy:'Umair',enteredByU:'umair',enteredAt:Date.now()},over||{});
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT,UMAIR])
    await t(who(w)+' records a day and corrects it',async()=>{await reset();
      await assertSucceeds(setDoc(doc(as(w),'fulfillment_reports','2026-12-16'),FR()));
      await assertSucceeds(setDoc(doc(as(w),'fulfillment_reports','2026-12-16'),FR({dispatchedTotal:{shipments:12,amount:60000}})));});
  for(const w of [RAEES,HARIS,ZOHAIB,UZAIB,FAIZAN,QA,'anon'])
    await t(who(w)+' cannot write a courier day',async()=>{await reset();await seed('fulfillment_reports/2026-12-16',FR());
      await assertFails(setDoc(doc(as(w),'fulfillment_reports','2026-12-17'),FR({date:'2026-12-17'})));
      await assertFails(updateDoc(doc(as(w),'fulfillment_reports','2026-12-16'),{dispatchedTotal:{shipments:0,amount:0}}));
      await assertFails(deleteDoc(doc(as(w),'fulfillment_reports','2026-12-16')));});
  for(const w of [MUSTAFA,ARFAT,UMAIR])
    await t(who(w)+' cannot delete a courier day (owners only; no app path deletes)',async()=>{await reset();await seed('fulfillment_reports/2026-12-16',FR());await assertFails(deleteDoc(doc(as(w),'fulfillment_reports','2026-12-16')));});
  await t('an owner can delete a courier day; everyone signed in reads',async()=>{await reset();await seed('fulfillment_reports/2026-12-16',FR());
    for(const w of [ZOHAIB,RAEES,UMAIR,QA])await assertSucceeds(getDoc(doc(as(w),'fulfillment_reports','2026-12-16')));await assertSucceeds(deleteDoc(doc(as(AFNAN),'fulfillment_reports','2026-12-16')));});

  /* ═══ qc_reports / printing_billing (js/embellishments.js:3635, :3683, :3762, :3771, :4214, :4228) ═══ */
  console.log('qc_reports');
  const QR=over=>Object.assign({printingJobId:'j1',poNumber:'PO-012',reportType:'final_qc',receivedQty:100,final:{totalCleared:90,totalRejected:10,billingApprovedQty:90},rework:{returnedQty:0},submittedBy:'Haris',createdAt:'2026-12-17T10:00:00Z'},over||{});
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT,HARIS])
    await t(who(w)+' files a QC report and records a rework return on it',async()=>{await reset();
      await assertSucceeds(setDoc(doc(as(w),'qc_reports','r1'),QR()));
      await assertSucceeds(updateDoc(doc(as(w),'qc_reports','r1'),{'rework.returnedQty':5,'rework.passedAfterRework':4,'final.totalCleared':94,updatedAt:'2026-12-17T11:00:00Z'}));});
  for(const w of [RAEES,ZOHAIB,UZAIB,UMAIR,FAIZAN,QA,'anon'])
    await t(who(w)+' cannot file, change or delete a QC report',async()=>{await reset();await seed('qc_reports/r1',QR());
      await assertFails(setDoc(doc(as(w),'qc_reports','r2'),QR()));await assertFails(updateDoc(doc(as(w),'qc_reports','r1'),{'final.totalRejected':0}));await assertFails(deleteDoc(doc(as(w),'qc_reports','r1')));});
  for(const w of [HARIS,MUSTAFA,ARFAT])
    await t(who(w)+' cannot delete a QC report',async()=>{await reset();await seed('qc_reports/r1',QR());await assertFails(deleteDoc(doc(as(w),'qc_reports','r1')));});
  await t('an owner can delete a QC report; every signed-in user reads',async()=>{await reset();await seed('qc_reports/r1',QR());for(const w of [ZOHAIB,QA])await assertSucceeds(getDoc(doc(as(w),'qc_reports','r1')));await assertSucceeds(deleteDoc(doc(as(AFNAN),'qc_reports','r1')));});

  console.log('printing_billing');
  const BL=over=>Object.assign({printingJobId:'j1',qcReportId:'r1',poNumber:'PO-012',ratePerPiece:30,finalApprovedQty:90,grossBill:2700,materialCostImpact:0,monetaryWithhold:0,netPayable:2700,status:'ready',approvedBy:null,approvedAt:null,notes:'Auto-generated on QC report submission',createdAt:'2026-12-17T10:00:00Z',updatedAt:'2026-12-17T10:00:00Z'},over||{});
  const APPROVE={status:'approved',approvedBy:'Mustafa',approvedAt:'2026-12-17T12:00:00Z',updatedAt:'2026-12-17T12:00:00Z'};
  const DISPUTE={status:'disputed',notes:'rate is wrong',updatedAt:'2026-12-17T12:00:00Z'};
  const REWORK={reworkPassedQty:4,finalApprovedQty:94,grossBill:2820,netPayable:2820,updatedAt:'2026-12-17T11:00:00Z'};
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT,HARIS]){
    await t(who(w)+' creates the billing record that goes with a QC report (status ready / pending_qc, nobody approved it)',async()=>{await reset();
      await assertSucceeds(setDoc(doc(as(w),'printing_billing','b1'),BL()));await assertSucceeds(setDoc(doc(as(w),'printing_billing','b2'),BL({status:'pending_qc'})));});
    await t(who(w)+' updates the rework-return figures (the app\'s own patch, no approval keys)',async()=>{await reset();await seed('printing_billing/b1',BL());await assertSucceeds(updateDoc(doc(as(w),'printing_billing','b1'),REWORK));});
  }
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT]){
    await t(who(w)+' approves billing, and disputes it',async()=>{await reset();await seed('printing_billing/b1',BL());await assertSucceeds(updateDoc(doc(as(w),'printing_billing','b1'),APPROVE));
      await seed('printing_billing/b2',BL());await assertSucceeds(updateDoc(doc(as(w),'printing_billing','b2'),DISPUTE));});
  }
  await t('Haris cannot approve or dispute billing, nor create a record that is already approved',async()=>{await reset();await seed('printing_billing/b1',BL());
    await assertFails(updateDoc(doc(as(HARIS),'printing_billing','b1'),APPROVE));await assertFails(updateDoc(doc(as(HARIS),'printing_billing','b1'),DISPUTE));
    await assertFails(updateDoc(doc(as(HARIS),'printing_billing','b1'),{status:'approved'}));await assertFails(updateDoc(doc(as(HARIS),'printing_billing','b1'),{approvedBy:'Haris'}));
    await assertFails(setDoc(doc(as(HARIS),'printing_billing','b3'),BL({status:'approved',approvedBy:'Haris'})));await assertFails(setDoc(doc(as(HARIS),'printing_billing','b4'),BL({status:'approved'})));
    await assertFails(setDoc(doc(as(HARIS),'printing_billing','b5'),BL({approvedBy:'Haris'})));
    const s=await read('printing_billing/b1');if(s.status!=='ready')throw new Error('status changed');});
  for(const w of [RAEES,ZOHAIB,UZAIB,UMAIR,FAIZAN,QA,'anon'])
    await t(who(w)+' cannot create, approve, edit or delete billing',async()=>{await reset();await seed('printing_billing/b1',BL());
      await assertFails(setDoc(doc(as(w),'printing_billing','b9'),BL()));await assertFails(updateDoc(doc(as(w),'printing_billing','b1'),APPROVE));
      await assertFails(updateDoc(doc(as(w),'printing_billing','b1'),REWORK));await assertFails(updateDoc(doc(as(w),'printing_billing','b1'),{netPayable:999999}));await assertFails(deleteDoc(doc(as(w),'printing_billing','b1')));});
  for(const w of [HARIS,MUSTAFA,ARFAT])
    await t(who(w)+' cannot delete billing',async()=>{await reset();await seed('printing_billing/b1',BL());await assertFails(deleteDoc(doc(as(w),'printing_billing','b1')));});
  await t('an owner can delete billing; every signed-in user reads it',async()=>{await reset();await seed('printing_billing/b1',BL());for(const w of [ZOHAIB,QA])await assertSucceeds(getDoc(doc(as(w),'printing_billing','b1')));await assertSucceeds(deleteDoc(doc(as(AFNAN),'printing_billing','b1')));});

  console.log('\n'+pass+' passed, '+fail+' failed');
  await env.cleanup();
  process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(2);});
