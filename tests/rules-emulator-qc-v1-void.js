/* tests/rules-emulator-qc-v1-void.js - QC v1 review 3 item 4: who may void a QC lot and a QC sort entry, through the REAL Firestore emulator and a rules file.
   Not a *.test.js (needs firebase-tools, Java and the emulator). Run by hand, against the candidate rules (nothing is published):
     RULES_FILE=/mnt/project-files/qc-rules/v2/candidate.stripped.rules EXPECT_QCMGR=0 EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-qc "node tests/rules-emulator-qc-v1-void.js"
   EXPECT_QCMGR=1 when the file carries the two-edit patch (isProdOpsManager() -> isProdOpsManager() || isQcManager() in phqcLotVoidOk and qcEntryVoidOk): the QC manager's login may void
   a lot and a sort entered by the QC Team login; with 0 it is refused. Both ways: the login that counted it (24 h) and owners/Mustafa may, a checker of another login may not.
   What it does NOT prove: the app's arithmetic, a stamp (the rules only see the LOGIN), the live rules. */
const fs=require('fs');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,updateDoc,writeBatch,serverTimestamp}=dep('firebase/firestore');
const P={umair:{uid:'u9',email:'umair@groovy.op',u:'umair'},afnan:{uid:'u1',email:'afnan@groovy.op',u:'afnan'},shahmeer:{uid:'u6',email:'shahmeer@groovy.op',u:'shahmeer'},qcteam:{uid:'u7',email:'qcteam@groovy.op',u:'qcteam'},haris:{uid:'u5',email:'haris@groovy.op',u:'haris'},mustafa:{uid:'u2',email:'mustafa@groovy.op',u:'mustafa'},arfat:{uid:'u3',email:'arfat@groovy.op',u:'arfat'}};
const PO='PO-404',LOT=PO+'-1797480001000-cs9a',EID=PO+'-D-1797480002000-ab12',H=3600000;
const want=process.env.EXPECT_QCMGR==='1';
let pass=0,fail=0;
async function t(name,fn){try{await fn();pass++;console.log('  ok   '+name);}catch(e){fail++;console.log('  FAIL '+name+'\n       '+String(e&&e.message||e).split('\n')[0]);}}
(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-qc',firestore:{rules:fs.readFileSync(process.env.RULES_FILE,'utf8'),host:'127.0.0.1',port:Number((process.env.FIRESTORE_EMULATOR_HOST||'127.0.0.1:8080').split(':')[1])}});
  const as=w=>env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const seed=async(by,ageMs)=>{await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{const d=c.firestore(),now=Date.now();
    await setDoc(doc(d,'pos',PO),{id:PO,flow:2,poStatus:'in_production',currentStage:'qc',qcEntryCount:1,packingReceipts:[],qcDispositions:[]});
    await setDoc(doc(d,'po_qc_recon',PO),{poId:PO,status:'locked',rev:2,lotCount:1,voidCount:0,cutLock:{},createdAt:now,updatedAt:now,updatedBy:by.u,updatedByName:'x',overrides:[]});
    await setDoc(doc(d,'po_qc_lots',LOT),{poId:PO,seq:1,sizes:{S:18},total:18,day:'2027-01-01',note:'',at:now-ageMs,by:by.u,byName:'QC Team',status:'live',src:'qc'});
    await setDoc(doc(d,'po_qc_entries',EID),{poId:PO,type:'disp',status:'live',flow:2,by:by.u,byName:'QC Team',byUid:by.uid,at:now-ageMs,day:'2027-01-01',month:'2027-01',dev:'pc',total:18,size:'S',buckets:{passed:18}});});};
  const voidLot=async w=>{const d=as(w),b=writeBatch(d),now=Date.now();
    b.update(doc(d,'po_qc_lots',LOT),{status:'void',voidedAt:now,voidedBy:w.u,voidReason:'counted 18, really 20'});
    b.update(doc(d,'po_qc_recon',PO),{voidCount:1,rev:3,updatedAt:now,updatedBy:w.u,updatedByName:'x'});
    await b.commit();};
  const voidEntry=async w=>{const d=as(w),b=writeBatch(d),now=Date.now();
    b.update(doc(d,'po_qc_entries',EID),{status:'void',voidedAt:now,voidedBy:w.u,voidReason:'wrong count, recount it'});
    await b.commit();};
  for(const [label,fn] of [['lot',voidLot],['sort entry',voidEntry]]){
    console.log(label+' void');
    await t('the QC manager login (shahmeer) voids what the QC Team login entered 3 days ago: '+(want?'accepted':'refused'),async()=>{await seed(P.qcteam,72*H);await (want?assertSucceeds:assertFails)(fn(P.shahmeer));});
    await t('the QC Team login voids its own within 24 h: accepted',async()=>{await seed(P.qcteam,2*H);await assertSucceeds(fn(P.qcteam));});
    await t('the QC Team login voids its own after 3 days: refused',async()=>{await seed(P.qcteam,72*H);await assertFails(fn(P.qcteam));});
    await t('a checker on another login (haris) voids the QC Team login\'s: refused',async()=>{await seed(P.qcteam,2*H);await assertFails(fn(P.haris));});
    await t('Mustafa voids it after 3 days: accepted',async()=>{await seed(P.qcteam,72*H);await assertSucceeds(fn(P.mustafa));});
    await t('Arfat (not QC) cannot: refused',async()=>{await seed(P.qcteam,2*H);await assertFails(fn(P.arfat));});
  }
  // ---- item W: the receiving count (js/qc-recv-write.js) against the same rules file
  console.log('receiving count: warehouse_receipts, and close / void as fields of stock_transfers');
  const STNDOC={id:'STN-001',poId:PO,poName:'Sand Linen Shirt',productCode:'GLS404',items:[{size:'S',qty:10},{size:'M',qty:20}],total:30,by:'Haris',ts:'2026-12-17T04:00:00.000Z',status:'booked'};
  const seedStn=async()=>{await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'stock_transfers','STN-001'),STNDOC);});};
  const countDoc=(w,over)=>Object.assign({uid:w.uid,byName:'Umair',at:serverTimestamp(),countedBy:'Umair',lines:['GLS404|M|0|18','GLS404|S|0|10'],total:28,note:'two shirts torn in the carton',poRef:'STN-001',edits:[]},over||{});
  await t('Umair writes the count in the existing shape: accepted',async()=>{await seedStn();await assertSucceeds(setDoc(doc(as(P.umair),'warehouse_receipts','QCR-STN-001-1-abcd'),countDoc(P.umair)));});
  await t('an owner writes a count (countedBy Fawad): accepted',async()=>{await seedStn();await assertSucceeds(setDoc(doc(as(P.afnan),'warehouse_receipts','QCR-STN-001-2-abcd'),countDoc(P.afnan,{countedBy:'Fawad'})));});
  await t('a line of 0 pieces (S|0|0) is refused by the rule: the writer leaves a size counted 0 out',async()=>{await seedStn();await assertFails(setDoc(doc(as(P.umair),'warehouse_receipts','QCR-STN-001-3-abcd'),countDoc(P.umair,{lines:['GLS404|M|0|0','GLS404|S|0|10'],total:10})));});
  await t('the QC manager (shahmeer) cannot write a count: refused',async()=>{await seedStn();await assertFails(setDoc(doc(as(P.shahmeer),'warehouse_receipts','QCR-STN-001-4-abcd'),countDoc(P.shahmeer)));});
  await t('a count naming someone else as countedBy: refused',async()=>{await seedStn();await assertFails(setDoc(doc(as(P.umair),'warehouse_receipts','QCR-STN-001-5-abcd'),countDoc(P.umair,{countedBy:'Afnan'})));});
  await t('the QC manager reads a count: '+(process.env.EXPECT_QCMGR_READ==='1'?'accepted':'refused'),async()=>{await seedStn();await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'warehouse_receipts','QCR-STN-001-1-abcd'),Object.assign(countDoc(P.umair),{at:new Date()}));});await (process.env.EXPECT_QCMGR_READ==='1'?assertSucceeds:assertFails)(getDoc(doc(as(P.shahmeer),'warehouse_receipts','QCR-STN-001-1-abcd')));});
  await t('Umair reads his count: accepted',async()=>{await seedStn();await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'warehouse_receipts','QCR-STN-001-1-abcd'),Object.assign(countDoc(P.umair),{at:new Date()}));});await assertSucceeds(getDoc(doc(as(P.umair),'warehouse_receipts','QCR-STN-001-1-abcd')));});
  const closeRow=w=>({of:'QCR-STN-001-1-abcd',by:w.u,byName:'Shahmeer',role:'qc_manager',reason:'accepted short, two torn',at:Date.now()});
  await t('the QC manager writes recvClose.<count id> on the transfer: accepted',async()=>{await seedStn();await assertSucceeds(updateDoc(doc(as(P.shahmeer),'stock_transfers','STN-001'),{['recvClose.QCR-STN-001-1-abcd']:closeRow(P.shahmeer)}));});
  await t('an owner writes recvVoid.<count id>: accepted',async()=>{await seedStn();await assertSucceeds(updateDoc(doc(as(P.afnan),'stock_transfers','STN-001'),{['recvVoid.QCR-STN-001-1-abcd']:closeRow(P.afnan)}));});
  await t('Umair cannot write the transfer (no close, no void): refused',async()=>{await seedStn();await assertFails(updateDoc(doc(as(P.umair),'stock_transfers','STN-001'),{['recvClose.QCR-STN-001-1-abcd']:closeRow(P.umair)}));});
  await t('WEAKNESS: a checker on the QC floor (haris) can write recvClose too: the rules have no role or field list here (accepted)',async()=>{await seedStn();await assertSucceeds(updateDoc(doc(as(P.haris),'stock_transfers','STN-001'),{['recvClose.QCR-STN-001-1-abcd']:closeRow(P.haris)}));});
  await t('WEAKNESS: the same login can overwrite the booked items (accepted: no field list)',async()=>{await seedStn();await assertSucceeds(updateDoc(doc(as(P.haris),'stock_transfers','STN-001'),{total:999}));});
  console.log(fail?fail+' FAILED, '+pass+' ok':'all '+pass+' checks passed');
  await env.cleanup();process.exit(fail?1:0);
})();
