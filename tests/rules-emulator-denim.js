/* tests/rules-emulator-denim.js - the project_denim_products rules in the REAL Firestore emulator (7 Dec 2026). Not a *.test.js (needs firebase-tools,
   the emulator and Java; CI installs nothing). Run by hand:
     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null && npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-denim "node tests/rules-emulator-denim.js"
   (a firebase.json {"firestore":{"rules":"firestore.rules"}} must exist where the command runs). The payloads are built with the app's own
   pdBuildCreate / pdBuildDeactivate / pdBuildReactivate (js/project-denim.js). This checks the rules FILE, not what the Console holds. */
const fs=require('fs'),path=require('path'),vm=require('vm');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc,getDoc,getDocs,deleteDoc,collection,writeBatch}=dep('firebase/firestore');
const P={afnan:{uid:'u1',email:'afnan@groovy.op'},ammar:{uid:'u2',email:'ammar@groovy.op'},mustafa:{uid:'u3',email:'mustafa@groovy.op'},arfat:{uid:'u4',email:'arfat@groovy.op'},
  raees:{uid:'u5',email:'raees@groovy.op'},uzaib:{uid:'u6',email:'uzaib@groovy.op'},qa:{uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op'}};
const ctx=vm.createContext({console,Date,Math,JSON,Object,Array,String,Number,RegExp,Set,Map,Promise,isFinite,navigator:{onLine:true}});
vm.runInContext(fs.readFileSync(path.join(REPO,'js/project-denim.js'),'utf8')+';this.B={c:pdBuildCreate,d:pdBuildDeactivate,r:pdBuildReactivate,F:PD_PRODUCT_FIELDS};',ctx);
const B=ctx.B;const clone=x=>JSON.parse(JSON.stringify(x));
let pass=0,fail=0;
async function t(n,fn){try{await fn();pass++;console.log('  ok   '+n);}catch(e){fail++;console.log('  FAIL '+n+'\n       '+String(e&&e.message||e).split('\n')[0]);}}
(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-denim',firestore:{rules:fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8'),host:'127.0.0.1',port:Number((process.env.FIRESTORE_EMULATOR_HOST||'127.0.0.1:8080').split(':')[1])}});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const seed=(id,extra)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'project_denim_products',id),Object.assign(clone(B.c({productId:id,title:'T',handle:'t'},'afnan',1000)),extra||{}));});
  const mk=(id,u,extra)=>Object.assign(clone(B.c({productId:id,title:'Classic Straight Leg | Raw Black',handle:'h'},u,Date.now())),extra||{});
  const ref=(db,id)=>doc(db,'project_denim_products',id);
  for(const u of ['afnan','ammar','mustafa'])await t(u+' creates a product with the app\'s own payload',async()=>{await env.clearFirestore();await assertSucceeds(setDoc(ref(as(P[u]),'8001'),mk('8001',u)));});
  for(const u of ['arfat','raees','uzaib','qa'])await t(u+' cannot create',async()=>{await env.clearFirestore();await assertFails(setDoc(ref(as(P[u]),'8001'),mk('8001',u)));});
  await t('signed-out cannot create',async()=>{await env.clearFirestore();await assertFails(setDoc(ref(as('anon'),'8001'),mk('8001','afnan')));});
  await t('an extra field is refused',async()=>{await env.clearFirestore();await assertFails(setDoc(ref(as(P.afnan),'8001'),mk('8001','afnan',{vendor:'x'})));});
  await t('productId must equal the document id',async()=>{await env.clearFirestore();await assertFails(setDoc(ref(as(P.afnan),'8001'),mk('8002','afnan')));});
  await t('a non-numeric id is refused',async()=>{await env.clearFirestore();await assertFails(setDoc(ref(as(P.afnan),'abc'),mk('abc','afnan')));});
  await t('supplier must be Babar Enterprise',async()=>{await env.clearFirestore();await assertFails(setDoc(ref(as(P.afnan),'8001'),mk('8001','afnan',{supplier:'Other'})));});
  await t('addedBy must be the caller',async()=>{await env.clearFirestore();await assertFails(setDoc(ref(as(P.mustafa),'8001'),mk('8001','mustafa',{addedBy:'afnan'})));});
  await t('updatedBy must be the caller',async()=>{await env.clearFirestore();await assertFails(setDoc(ref(as(P.mustafa),'8001'),mk('8001','mustafa',{updatedBy:'afnan'})));});
  await t('a missing required field is refused',async()=>{await env.clearFirestore();const d=mk('8001','afnan');delete d.addedAt;await assertFails(setDoc(ref(as(P.afnan),'8001'),d));});
  await t('a batch of 17 creates (the import) succeeds',async()=>{await env.clearFirestore();const db=as(P.afnan),b=writeBatch(db);for(let i=0;i<17;i++)b.set(ref(db,String(9000+i)),mk(String(9000+i),'afnan'));await assertSucceeds(b.commit());});
  await t('remove (active:false) by a manager of the three succeeds',async()=>{await env.clearFirestore();await seed('8001');await assertSucceeds(updateDoc(ref(as(P.mustafa),'8001'),clone(B.d('mustafa',Date.now()))));});
  await t('re-activate with the app\'s own payload succeeds',async()=>{await env.clearFirestore();await seed('8001',{active:false});await assertSucceeds(updateDoc(ref(as(P.ammar),'8001'),clone(B.r('ammar',Date.now()))));});
  await t('remove by arfat is refused',async()=>{await env.clearFirestore();await seed('8001');await assertFails(updateDoc(ref(as(P.arfat),'8001'),clone(B.d('arfat',Date.now()))));});
  for(const f of ['addedAt','addedBy','productId','supplier'])await t('an update touching '+f+' is refused',async()=>{await env.clearFirestore();await seed('8001');const d=clone(B.d('afnan',Date.now()));d[f]=f==='addedAt'?5:(f==='supplier'?'X':'zzz');await assertFails(updateDoc(ref(as(P.afnan),'8001'),d));});
  await t('updatedBy spoofed in an update is refused',async()=>{await env.clearFirestore();await seed('8001');await assertFails(updateDoc(ref(as(P.mustafa),'8001'),Object.assign(clone(B.d('mustafa',Date.now())),{updatedBy:'afnan'})));});
  await t('delete is refused for everyone, owners included',async()=>{await env.clearFirestore();await seed('8001');await assertFails(deleteDoc(ref(as(P.afnan),'8001')));});
  await t('any signed-in user (raees) can read',async()=>{await env.clearFirestore();await seed('8001');await assertSucceeds(getDoc(ref(as(P.raees),'8001')));});
  await t('the QA account can read',async()=>{await env.clearFirestore();await seed('8001');await assertSucceeds(getDoc(ref(as(P.qa),'8001')));await assertSucceeds(getDocs(collection(as(P.qa),'project_denim_products')));});
  await t('signed-out cannot read',async()=>{await env.clearFirestore();await seed('8001');await assertFails(getDoc(ref(as('anon'),'8001')));});
  await env.cleanup();
  console.log('\n'+pass+' passed, '+fail+' failed');process.exit(fail?1:0);
})();
