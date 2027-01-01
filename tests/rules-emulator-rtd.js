/* tests/rules-emulator-rtd.js - the DRAFT rules of return_checks (Returns by scan) in the real Firestore emulator. Not a *.test.js: see tests/rules-emulator-returns.js for how to run it
   (the same command with this file). Every write is built by the app's own js/rtd-core.js. */
const fs=require('fs'),path=require('path'),R=require('../js/rtd-core.js');
const REPO=path.join(__dirname,'..'),dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds:yes,assertFails:no}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,getDocs,deleteDoc,collection,query,where,limit}=dep('firebase/firestore');
const QA='8TKOO3GKhBb0NSEEK15LFTIAshI2',CN='20550870009039';
let pass=0,fail=0;const t=async(n,fn)=>{try{await fn();pass++;console.log('  ok   '+n);}catch(e){fail++;console.log('  FAIL '+n+'\n       '+String(e&&e.message||e).split('\n')[0]);}};
(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-returns',firestore:{rules:fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8'),host:'127.0.0.1',port:Number((process.env.FIRESTORE_EMULATOR_HOST||'127.0.0.1:8080').split(':')[1])}});
  const ref=(u,cn)=>doc(env.authenticatedContext(u==='claude'?QA:'id-'+u,{email:u+'@groovy.op'}).firestore(),'return_checks',cn||CN),who=u=>({u:u,name:u,wh:true,qc:true});
  const e={sid:'C1',seen:0,cn:CN,courier:'PostEx',order:'#6001',exchangeOf:'',holds:'parcel',listed:true,denim:false,note:'',lines:[{sku:'GH043-M',title:'Hoodie',size:'M',want:2,good:1,bad:1,miss:0,why:'Stain',extra:false}]};
  const save=(u,cur,x)=>R.rtdSave(cur,Object.assign({},e,x),who(u),Date.now()).doc;
  const seed=async d=>{await env.clearFirestore();await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'return_checks',CN),d));};
  const c1=save('umair',null),undo=(c,u)=>R.rtdUndo(c,{id:'U1',sid:c.sid,why:'wrong box'},who(u||'umair'),Date.now()).doc,tu=(c,u)=>R.rtdTu(c,{id:'T1',m:R.rtdDue(c)},who(u||'umair'),Date.now()).doc,qc=(c,u,to)=>R.rtdQc(c,{id:'Q1',sku:'GH043-M',to:to||'good'},who(u),Date.now()).doc;
  const as=(d,u)=>Object.assign({},d,{updatedBy:u});
  for(const u of ['umair','afnan','ammar','mustafa'])await t(u+' saves a check, marks TU, takes the mark and the check back, and checks again',async()=>{
    await env.clearFirestore();const r=ref(u);let c=save(u,null);await yes(setDoc(r,c));await yes(setDoc(r,c=tu(c,u)));await yes(setDoc(r,c=R.rtdTuBack(c,{id:'T2',undo:'T1'},who(u),Date.now()).doc));
    await yes(setDoc(r,c=undo(c,u)));await yes(setDoc(r,c=save(u,c,{sid:'C2',seen:c.rev})));await yes(setDoc(r,R.rtdUndo(c,{id:'U2',sid:'C2',why:'again'},who(u),Date.now()).doc));});
  for(const u of ['faizan','haris','shahmeer','mustafa'])await t(u+' decides about a damaged piece and takes it back',async()=>{await seed(c1);let c=qc(c1,u);await yes(setDoc(ref(u),c));await yes(setDoc(ref(u),R.rtdQcBack(c,{id:'Q2',undo:'Q1'},who(u),Date.now()).doc));});
  await t('QC cannot save a check, mark TU or take a check back',async()=>{await env.clearFirestore();await no(setDoc(ref('faizan'),Object.assign({},c1,{checkedBy:'faizan',updatedBy:'faizan'})));await seed(c1);
    const a=tu(c1),b=undo(c1);a.tuLog[0].by='faizan';b.undone[0].by='faizan';await no(setDoc(ref('faizan'),as(a,'faizan')));await no(setDoc(ref('faizan'),as(b,'faizan')));});
  await t('QC cannot change the pieces together with a decision',async()=>{await seed(c1);const c=qc(c1,'faizan');c.lines[0].good=5;await no(setDoc(ref('faizan'),c));});
  await t('Umair cannot decide for QC',async()=>{await seed(c1);const c=qc(c1,'faizan');c.qcLog[0].by='umair';await no(setDoc(ref('umair'),as(c,'umair')));});
  for(const u of ['arfat','raees','claude'])await t(u+' cannot write',async()=>{await env.clearFirestore();await no(setDoc(ref(u),Object.assign({},c1,{checkedBy:u,updatedBy:u})));await seed(c1);const c=tu(c1);c.tuLog[0].by=u;await no(setDoc(ref(u),as(c,u)));});
  await t('who reads: warehouse, QC and the test login; nobody else',async()=>{await seed(c1);for(const u of ['umair','afnan','faizan','shahmeer','claude'])await yes(getDoc(ref(u)));for(const u of ['arfat','raees'])await no(getDoc(ref(u)));await no(getDoc(doc(env.unauthenticatedContext().firestore(),'return_checks',CN)));});
  await t('the lists the screen asks for are allowed',async()=>{const c=collection(ref('umair').firestore,'return_checks');await yes(getDocs(query(c,where('tuDue','==',true),limit(300))));await yes(getDocs(query(c,where('cn','in',[CN]))));await yes(getDocs(query(c,where('checkedDay','>=','2027-01-01'),where('checkedDay','<=','2027-01-02'),limit(600))));});
  await t('the first check: another name, another id, a second version, a mark inside, an extra or a missing field are refused',async()=>{
    for(const x of [{checkedBy:'afnan'},{updatedBy:'afnan'},{cn:'20550870009040'},{rev:2},{status:'undone'},{tuLog:tu(c1).tuLog},{customer:'x'},{checkedAt:Date.now()-60*86400000},{tuDue:'yes'}]){await env.clearFirestore();await no(setDoc(ref('umair'),Object.assign({},c1,x)));}
    await env.clearFirestore();const d=Object.assign({},c1);delete d.qcLog;await no(setDoc(ref('umair'),d));});
  await t('a standing check is not overwritten, and the old one is not dropped from the history',async()=>{await seed(c1);await no(setDoc(ref('afnan'),Object.assign({},save('afnan',null),{rev:2})));const u=undo(c1);await seed(u);const c=save('umair',u,{sid:'C2',seen:u.rev});await no(setDoc(ref('umair'),Object.assign({},c,{undone:[]})));});
  await t('a check that is taken back keeps its pieces in the history',async()=>{await seed(c1);const u=undo(c1);u.undone[0].lines=[];await no(setDoc(ref('umair'),u));await yes(setDoc(ref('umair'),undo(c1)));});
  await t('lists only grow by one, signed by the caller, with the old entries as they were',async()=>{const a=tu(c1);await seed(a);const b=R.rtdTuBack(a,{id:'T2',undo:'T1'},who('umair'),Date.now()).doc;
    const x=JSON.parse(JSON.stringify(b));x.tuLog[0].m['GH043-M']=9;await no(setDoc(ref('umair'),x));const y=JSON.parse(JSON.stringify(b));y.tuLog[1].by='afnan';await no(setDoc(ref('umair'),y));await no(setDoc(ref('umair'),Object.assign({},a,{rev:3,tuLog:[]})));await no(setDoc(ref('umair'),Object.assign({},b,{rev:5})));await yes(setDoc(ref('umair'),b));});
  await t('nobody deletes',async()=>{await seed(c1);for(const u of ['umair','afnan','faizan'])await no(deleteDoc(ref(u)));});
  await env.cleanup();console.log(`\n${pass} passed, ${fail} failed`);process.exit(fail?1:0);
})();
