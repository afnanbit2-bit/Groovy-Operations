/* tests/rules-emulator-qc-m3.js - QC M3 (18 Dec 2026): po_qc_entries (the QC audit log) through the REAL Firestore emulator and the
   repo's firestore.rules. Not a *.test.js (needs firebase-tools, Java and the emulator; CI installs nothing). Run by hand:
     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null && npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-qc "node tests/rules-emulator-qc-m3.js"      (the repo's firebase.json already names firestore.rules)

   How: the entry documents are built by the REAL js/qc-write.js qcwBuild (so the shape the app writes is the shape the rules see); each
   commit is ONE BATCH, like the app's transaction: the entry set + the PO's qcEntryCount bump. Accepted: every QC person. Refused: everyone
   else, and each forgery (someone else's name or uid, a back-dated or future clock, an extra or missing key, a wrong type or id, a legacy PO,
   the count not moved by exactly one, a delete, a void of someone else's entry, a void after 24 hours by the author, a void that edits more
   than the four void keys). What it does NOT prove: what the Console has published, real SDK contention, the app's own arithmetic. */
const fs=require('fs'),path=require('path');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,deleteDoc,updateDoc,writeBatch}=dep('firebase/firestore');
const harness=require('./harness.js');
const PEOPLE={
  afnan:{uid:'u-afnan',email:'afnan@groovy.op',u:'afnan',name:'Afnan'},ammar:{uid:'u-ammar',email:'ammar@groovy.op',u:'ammar',name:'Ammar'},
  mustafa:{uid:'u-mustafa',email:'mustafa@groovy.op',u:'mustafa',name:'Mustafa'},faizan:{uid:'u-faizan',email:'faizan@groovy.op',u:'faizan',name:'Faizan'},
  haris:{uid:'u-haris',email:'haris@groovy.op',u:'haris',name:'Haris'},arfat:{uid:'u-arfat',email:'arfat@groovy.op',u:'arfat',name:'Arfat'},
  uzaib:{uid:'u-uzaib',email:'uzaib@groovy.op',u:'uzaib',name:'Kashif'},raees:{uid:'u-raees',email:'raees@groovy.op',u:'raees',name:'Raees'},
  umair:{uid:'u-umair',email:'umair@groovy.op',u:'umair',name:'Umair'},qa:{uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op',u:'claude',name:'Claude QA'}
};
const QC=['faizan','haris','afnan','ammar','mustafa'],OTHERS=['arfat','uzaib','raees','umair','qa'];
let pass=0,fail=0;
async function t(name,fn){try{await fn();pass++;console.log('  ok   '+name);}catch(e){fail++;console.log('  FAIL '+name+'\n       '+String(e&&e.message||e).split('\n')[0]);}}
const clone=x=>x===undefined?x:JSON.parse(JSON.stringify(x));
const PO='PO-366',LEG='PO-300',H=3600000;

async function main(){
  const env=await initializeTestEnvironment({projectId:'demo-qc',firestore:{rules:fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8'),
    host:process.env.FIRESTORE_EMULATOR_HOST?process.env.FIRESTORE_EMULATOR_HOST.split(':')[0]:'127.0.0.1',port:process.env.FIRESTORE_EMULATOR_HOST?Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]):8080}});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const seedPos=()=>({
    ['pos/'+PO]:{id:PO,fbKey:PO,flow:2,poStatus:'in_production',currentStage:'qc',name:'Black Copper Hoodie',code:'GBH366',qty:70,cutQty:{M:35,L:35},cutAt:'2026-12-14T10:00:00.000Z',cutDate:'2026-12-14',cutMaster:'Alam',
      cutEntry:{committedAt:Date.now()-86400000,passId:'GP-412'},packingReceipts:[],qcDispositions:[],qcEntryCount:0},
    ['pos/'+LEG]:{id:LEG,fbKey:LEG,poStatus:'in_production',currentStage:'qc',name:'Legacy Hoodie',code:'GLH300',qty:70,cutQty:{M:35,L:35},cutAt:'2026-12-14T10:00:00.000Z',packingReceipts:[],qcDispositions:[]}
  });
  const seedAll=async state=>{await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();for(const p of Object.keys(state))await setDoc(doc(d,...p.split('/')),state[p]);});};
  // the real js/qc-write.js builder, as `who`
  const builder=who=>{
    const app=harness.loadApp({files:['js/ph-core.js','js/ph-data.js','js/qc-write.js'],session:{uid:who.uid,u:who.u,name:who.name,email:who.email,role:'owner'},globals:{navigator:{onLine:true},auth:{currentUser:{uid:who.uid}}}});
    return(poId,po,f,now)=>{app.ctx.__a=[poId,po,{u:who.u,name:who.name,now:now||Date.now()},f];return app.run('(function(){return JSON.stringify(qcwBuild.apply(null,__a));})()');};
  };
  const mk=(who,type,over,o)=>{
    o=o||{};const now=o.now||Date.now(),rand='a1b2',poId=o.poId||PO,build=builder(who);
    const id=type==='receive'?poId+'-R-'+now+'-'+rand:poId+'-D-'+now+'-'+rand;
    const f=type==='receive'?{type,id,lotId:poId+'-'+now+'-'+rand,sizes:{M:20},total:20}:{type,id,size:'M',buckets:{passed:12,rafu:3},total:15};
    const r=JSON.parse(build(poId,seedPos()['pos/'+PO],f,now));
    if(r.error)throw new Error('builder: '+r.error);
    const data=Object.assign(r.data,over||{});
    return{id,data};
  };
  // the commit of one save: the entry + the PO's count (+ any extra)
  const commit=async(who,e,count,state,poId)=>{
    await seedAll(Object.assign(seedPos(),state||{}));
    const db=as(who),b=writeBatch(db);
    b.set(doc(db,'po_qc_entries',e.id),clone(e.data));
    if(count!==null)b.update(doc(db,'pos',poId||PO),{qcEntryCount:count});
    return b.commit();
  };
  const del=o=>{const d=clone(o);return k=>{delete d[k];return d;};};

  console.log('create: every QC person is accepted (the real builder\'s document, entry + count 0 -> 1 in one batch)');
  for(const w of QC){
    for(const type of ['disp','receive'])
      await t(w+': '+type+' entry accepted',async()=>{await assertSucceeds(commit(as(PEOPLE[w])&&PEOPLE[w],mk(PEOPLE[w],type),1));});
  }
  console.log('create: everyone else is refused (the same entry stamped with their own name and uid)');
  for(const w of OTHERS){
    await t(w+': refused',async()=>{await assertFails(commit(PEOPLE[w],mk(PEOPLE[w],'disp'),1));});
  }
  await t('signed out: refused',async()=>{await seedAll(seedPos());const db=as('anon');const e=mk(PEOPLE.faizan,'disp');await assertFails(setDoc(doc(db,'po_qc_entries',e.id),e.data));});

  console.log('create: forgeries by a QC person (Faizan)');
  const F=PEOPLE.faizan;
  await t('another person\'s name in `by` (haris) refused',async()=>{await assertFails(commit(F,mk(F,'disp',{by:'haris'}),1));});
  await t('another person\'s uid in `byUid` refused',async()=>{await assertFails(commit(F,mk(F,'disp',{byUid:'u-haris'}),1));});
  await t('a clock 10 minutes back refused',async()=>{await assertFails(commit(F,mk(F,'disp',{at:Date.now()-600000}),1));});
  await t('a clock 10 minutes ahead refused',async()=>{await assertFails(commit(F,mk(F,'disp',{at:Date.now()+600000}),1));});
  await t('a clock 2 minutes off is accepted (the window is 5)',async()=>{await assertSucceeds(commit(F,mk(F,'disp',{at:Date.now()-120000}),1));});
  await t('an extra key refused',async()=>{await assertFails(commit(F,mk(F,'disp',{sat:123}),1));});
  await t('a missing required key (day) refused',async()=>{const e=mk(F,'disp');delete e.data.day;await assertFails(commit(F,e,1));});
  await t('a missing size on a disp refused',async()=>{const e=mk(F,'disp');delete e.data.size;await assertFails(commit(F,e,1));});
  await t('a disp carrying sizes / lotId refused',async()=>{await assertFails(commit(F,mk(F,'disp',{sizes:{M:1},lotId:PO+'-1797566400000-a1b2'}),1));});
  await t('a type outside receive / disp (transfer) refused',async()=>{await assertFails(commit(F,mk(F,'disp',{type:'transfer'}),1));});
  await t('status void on create refused',async()=>{await assertFails(commit(F,mk(F,'disp',{status:'void'}),1));});
  await t('flow 1 refused',async()=>{await assertFails(commit(F,mk(F,'disp',{flow:1}),1));});
  await t('total 0 refused',async()=>{await assertFails(commit(F,mk(F,'disp',{total:0}),1));});
  await t('six buckets refused',async()=>{await assertFails(commit(F,mk(F,'disp',{buckets:{passed:1,rafu:1,washing:1,alteration:1,bstock:1,x:1}}),1));});
  await t('an id of another PO refused',async()=>{const e=mk(F,'disp');e.id=e.id.replace('PO-366','PO-367');await assertFails(commit(F,e,1));});
  await t('a receive id (-R-) on a disp refused',async()=>{const e=mk(F,'disp');e.id=e.id.replace('-D-','-R-');await assertFails(commit(F,e,1));});
  await t('a receive whose lotId does not belong to its id refused',async()=>{await assertFails(commit(F,mk(F,'receive',{lotId:PO+'-1797566400000-zzzz'}),1));});
  await t('an entry for a LEGACY PO (no flow key) refused',async()=>{const e=mk(F,'disp',{poId:LEG});e.id=e.id.replace('PO-366','PO-300');await assertFails(commit(F,e,1,null,LEG));});
  await t('the PO count not moved (no bump) refused',async()=>{await assertFails(commit(F,mk(F,'disp'),null));});
  await t('the PO count moved by 2 refused',async()=>{await assertFails(commit(F,mk(F,'disp'),2));});
  await t('the PO count moved from the stored value (3 -> 4) accepted, 3 -> 5 refused',async()=>{
    const st={['pos/'+PO]:Object.assign(seedPos()['pos/'+PO],{qcEntryCount:3})};
    await assertSucceeds(commit(F,mk(F,'disp'),4,st));await assertFails(commit(F,mk(F,'disp'),5,st));});
  await t('an entry for a PO that does not exist refused',async()=>{const e=mk(F,'disp',{poId:'PO-999'});e.id=e.id.replace('PO-366','PO-999');await assertFails(commit(F,e,null,null,'PO-999'));});

  console.log('void: own entry within 24 h, a manager any time; only the four void keys');
  const voidData=(e,who,over)=>Object.assign({},e.data,{status:'void',voidedAt:Date.now(),voidedBy:who.u,voidReason:'entered on the wrong size'},over||{});
  const seedEntry=(who,age,over)=>{const e=mk(who,'disp',Object.assign({at:Date.now()-(age||0)},over||{}),{now:Date.now()-(age||0)});return{e,state:Object.assign(seedPos(),{['po_qc_entries/'+e.id]:e.data})};};
  const doVoid=async(who,sd,data)=>{await seedAll(sd.state);const db=as(who);return updateDoc(doc(db,'po_qc_entries',sd.e.id),clone(data));};
  for(const w of QC.filter(x=>x!=='haris')){
    await t(w+' (a manager or Faizan) vs Haris\'s entry: '+(['afnan','ammar','mustafa'].includes(w)?'accepted':'refused'),async()=>{
      const sd=seedEntry(PEOPLE.haris,0);const p=doVoid(PEOPLE[w],sd,voidData(sd.e,PEOPLE[w]));
      return ['afnan','ammar','mustafa'].includes(w)?assertSucceeds(p):assertFails(p);});
  }
  await t('haris voids his own entry within 24 h: accepted',async()=>{const sd=seedEntry(PEOPLE.haris,2*H);await assertSucceeds(doVoid(PEOPLE.haris,sd,voidData(sd.e,PEOPLE.haris)));});
  await t('haris voids his own entry after 25 h: refused',async()=>{const sd=seedEntry(PEOPLE.haris,25*H);await seedAll(sd.state);await assertFails(doVoid(PEOPLE.haris,sd,voidData(sd.e,PEOPLE.haris)));});
  await t('a manager voids Haris\'s entry after 25 h: accepted',async()=>{const sd=seedEntry(PEOPLE.haris,25*H);await assertSucceeds(doVoid(PEOPLE.mustafa,sd,voidData(sd.e,PEOPLE.mustafa)));});
  for(const w of OTHERS)await t(w+' cannot void: refused',async()=>{const sd=seedEntry(PEOPLE[w],0,{});await assertFails(doVoid(PEOPLE[w],sd,voidData(sd.e,PEOPLE[w])));});
  await t('a reason of 2 characters refused',async()=>{const sd=seedEntry(PEOPLE.haris,0);await assertFails(doVoid(PEOPLE.haris,sd,voidData(sd.e,PEOPLE.haris,{voidReason:'ab'})));});
  await t('voidedBy forged (afnan) refused',async()=>{const sd=seedEntry(PEOPLE.haris,0);await assertFails(doVoid(PEOPLE.haris,sd,voidData(sd.e,PEOPLE.haris,{voidedBy:'afnan'})));});
  await t('a void time 10 minutes off refused',async()=>{const sd=seedEntry(PEOPLE.haris,0);await assertFails(doVoid(PEOPLE.haris,sd,voidData(sd.e,PEOPLE.haris,{voidedAt:Date.now()-600000})));});
  await t('a void that also edits the total refused',async()=>{const sd=seedEntry(PEOPLE.haris,0);await assertFails(doVoid(PEOPLE.haris,sd,voidData(sd.e,PEOPLE.haris,{total:1})));});
  await t('a void that also rewrites `by` refused',async()=>{const sd=seedEntry(PEOPLE.haris,0);await assertFails(doVoid(PEOPLE.mustafa,sd,voidData(sd.e,PEOPLE.mustafa,{by:'mustafa'})));});
  await t('a plain edit (no void) refused',async()=>{const sd=seedEntry(PEOPLE.haris,0);await assertFails(doVoid(PEOPLE.haris,sd,Object.assign({},sd.e.data,{total:99})));});
  await t('a void of a void refused',async()=>{const sd=seedEntry(PEOPLE.haris,0,{status:'void',voidedAt:Date.now(),voidedBy:'haris',voidReason:'first'});await assertFails(doVoid(PEOPLE.mustafa,sd,Object.assign({},sd.e.data,{voidedAt:Date.now()+1,voidReason:'second void'})));});

  console.log('delete is never allowed; read is for signed-in people');
  for(const w of ['afnan','mustafa','faizan','haris'])await t(w+' cannot delete an entry',async()=>{const sd=seedEntry(PEOPLE.haris,0);await seedAll(sd.state);await assertFails(deleteDoc(doc(as(PEOPLE[w]),'po_qc_entries',sd.e.id)));});
  await t('a signed-in person (arfat) can read an entry',async()=>{const sd=seedEntry(PEOPLE.haris,0);await seedAll(sd.state);await assertSucceeds(getDoc(doc(as(PEOPLE.arfat),'po_qc_entries',sd.e.id)));});
  await t('signed out cannot read',async()=>{const sd=seedEntry(PEOPLE.haris,0);await seedAll(sd.state);await assertFails(getDoc(doc(as('anon'),'po_qc_entries',sd.e.id)));});

  console.log('the PO document rule is unchanged: qcEntryCount is just another key a signed-in person may write on a live flow:2 PO');
  await t('arfat bumping qcEntryCount on the PO alone is accepted (as any PO key is today; the invariant is the data check\'s job)',async()=>{await seedAll(seedPos());await assertSucceeds(updateDoc(doc(as(PEOPLE.arfat),'pos',PO),{qcEntryCount:7}));});

  await env.cleanup();
  console.log('\n'+pass+' passed, '+fail+' failed');
  process.exit(fail?1:0);
}
main().catch(e=>{console.error(e);process.exit(2);});
