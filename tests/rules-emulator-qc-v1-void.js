/* tests/rules-emulator-qc-v1-void.js - QC v1 review 3 item 4: who may void a QC lot and a QC sort entry, through the REAL Firestore emulator and a rules file.
   Not a *.test.js (needs firebase-tools, Java and the emulator). Run by hand, against the candidate rules (nothing is published):
     RULES_FILE=/mnt/project-files/qc-rules/v2/candidate.stripped.rules EXPECT_QCMGR=0 EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-qc "node tests/rules-emulator-qc-v1-void.js"
   EXPECT_QCMGR=1 when the file carries the two-edit patch (isProdOpsManager() -> isProdOpsManager() || isQcManager() in phqcLotVoidOk and qcEntryVoidOk): the QC manager's login may void
   a lot and a sort entered by the QC Team login; with 0 it is refused. Both ways: the login that counted it (24 h) and owners/Mustafa may, a checker of another login may not.
   What it does NOT prove: the app's arithmetic, a stamp (the rules only see the LOGIN), the live rules. */
const fs=require('fs');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,writeBatch}=dep('firebase/firestore');
const P={shahmeer:{uid:'u6',email:'shahmeer@groovy.op',u:'shahmeer'},qcteam:{uid:'u7',email:'qcteam@groovy.op',u:'qcteam'},haris:{uid:'u5',email:'haris@groovy.op',u:'haris'},mustafa:{uid:'u2',email:'mustafa@groovy.op',u:'mustafa'},arfat:{uid:'u3',email:'arfat@groovy.op',u:'arfat'}};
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
  console.log(fail?fail+' FAILED, '+pass+' ok':'all '+pass+' checks passed');
  await env.cleanup();process.exit(fail?1:0);
})();
