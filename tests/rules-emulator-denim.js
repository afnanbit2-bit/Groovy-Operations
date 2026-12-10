/* tests/rules-emulator-denim.js - the project_denim_products rules (7 Dec 2026) and the project_denim_returns rules + events (Stage 3, Dec 2026) in the REAL Firestore emulator. Not a *.test.js (needs firebase-tools,
   the emulator and Java; CI installs nothing). Run by hand:
     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null && npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-denim "node tests/rules-emulator-denim.js"
   (a firebase.json {"firestore":{"rules":"firestore.rules"}} must exist where the command runs). The payloads are built with the app's own
   pdBuildCreate / pdBuildDeactivate / pdBuildReactivate (js/project-denim.js). This checks the rules FILE, not what the Console holds. */
const fs=require('fs'),path=require('path'),vm=require('vm');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc,getDoc,getDocs,deleteDoc,collection,writeBatch,runTransaction}=dep('firebase/firestore');
const P={afnan:{uid:'u1',email:'afnan@groovy.op'},ammar:{uid:'u2',email:'ammar@groovy.op'},mustafa:{uid:'u3',email:'mustafa@groovy.op'},arfat:{uid:'u4',email:'arfat@groovy.op'},
  raees:{uid:'u5',email:'raees@groovy.op'},uzaib:{uid:'u6',email:'uzaib@groovy.op'},qa:{uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op'}};
const ctx=vm.createContext({console,Date,Math,JSON,Object,Array,String,Number,RegExp,Set,Map,Promise,isFinite,navigator:{onLine:true}});
vm.runInContext(fs.readFileSync(path.join(REPO,'js/project-denim.js'),'utf8')+';this.B={c:pdBuildCreate,d:pdBuildDeactivate,r:pdBuildReactivate,F:PD_PRODUCT_FIELDS,rb:pdReceiptBuild,vp:pdVoidPatch,pe:pdPriorEntry,be:pdBuildEvent,ei:pdEventId,sb:pdStmtBuildSettings,SF:PD_STMT_FIELDS,SB:PD_STMT_BOUNDS,SD:PD_STMT_DEFAULTS};',ctx);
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
  // ── Stage 3: project_denim_returns (+ events). Payloads are built with the app's own pdReceiptBuild / pdVoidPatch / pdBuildEvent / pdPriorEntry.
  const RP='project_denim_returns',CN='PXRET00001';
  const parcel={orderNumber:'6001',pxRef:'#6001',raw:'Return',bucket:'returned',babarQty:2,cod:8400,items:[{title:'Classic Straight Leg | Raw Black',size:'30',qty:2,sku:'GD017-30',pid:'8001'}]};
  const rcv=(u,extra,cn,o)=>Object.assign(clone(B.rb(Object.assign({cn:cn||CN,parcel:parcel,form:{lines:[{qtyBack:1,condition:'good'}],note:'x'},method:'scan',user:u,userName:u,now:Date.now(),unmatched:false,statusMismatch:false,prior:null,rev:1},o||{}))),extra||{});
  const rref=(db,cn)=>doc(db,RP,cn||CN),eref=(db,id,cn)=>doc(db,RP,cn||CN,'events',id);
  const seedR=(extra,cn)=>env.withSecurityRulesDisabled(async c=>{await setDoc(rref(c.firestore(),cn),Object.assign(rcv('afnan',null,cn),extra||{}));});
  const evt=(u,type,extra,cn)=>Object.assign(clone(B.be(type||'received',cn||CN,u,u,Date.now(),{method:'scan'})),extra||{});
  // the app's own writer: receipt + event in one transaction (what pdSaveReceipt does)
  const writeBoth=(db,u,extra,evExtra,cn)=>runTransaction(db,async tx=>{const r=rref(db,cn);const s=await tx.get(r);tx.set(r,rcv(u,extra,cn));tx.set(eref(db,B.ei(Date.now()),cn),evt(u,'received',evExtra,cn));});
  for(const u of ['afnan','ammar','mustafa'])await t('RET '+u+' receives with the app\'s own transaction (receipt + event)',async()=>{await env.clearFirestore();await assertSucceeds(writeBoth(as(P[u]),u));});
  for(const u of ['arfat','raees','uzaib','qa'])await t('RET '+u+' cannot create a receipt',async()=>{await env.clearFirestore();await assertFails(setDoc(rref(as(P[u])),rcv(u)));});
  await t('RET signed-out cannot create',async()=>{await env.clearFirestore();await assertFails(setDoc(rref(as('anon')),rcv('afnan')));});
  await t('RET an extra field is refused',async()=>{await env.clearFirestore();await assertFails(setDoc(rref(as(P.afnan)),rcv('afnan',{vendor:'x'})));});
  for(const f of ['trackingNumber','status','receivedAt','receivedDay','receivedBy','lines','snap','rev','unmatched'])await t('RET a missing '+f+' is refused',async()=>{await env.clearFirestore();const d=rcv('afnan');delete d[f];await assertFails(setDoc(rref(as(P.afnan)),d));});
  await t('RET trackingNumber must equal the document id',async()=>{await env.clearFirestore();await assertFails(setDoc(rref(as(P.afnan),'PXRET00002'),rcv('afnan')));});
  await t('RET a CN outside the pattern (short, lower-case, slash-free but bad characters) is refused',async()=>{await env.clearFirestore();for(const bad of ['PX1','pxret00001','PX RET0001']){await assertFails(setDoc(rref(as(P.afnan),bad),rcv('afnan',{trackingNumber:bad})));}});
  await t('RET receivedBy must be the caller',async()=>{await env.clearFirestore();await assertFails(setDoc(rref(as(P.mustafa)),rcv('mustafa',{receivedBy:'afnan'})));});
  await t('RET status must be received on create',async()=>{await env.clearFirestore();await assertFails(setDoc(rref(as(P.afnan)),rcv('afnan',{status:'void'})));});
  await t('RET rev must be 1 on create',async()=>{await env.clearFirestore();await assertFails(setDoc(rref(as(P.afnan)),rcv('afnan',{rev:2})));});
  await t('RET receivedAt far from the server clock is refused (both ways)',async()=>{await env.clearFirestore();await assertFails(setDoc(rref(as(P.afnan)),rcv('afnan',{receivedAt:Date.now()+5*86400000})));await assertFails(setDoc(rref(as(P.afnan)),rcv('afnan',{receivedAt:Date.now()-5*86400000})));});
  await t('RET a bad receivedDay is refused',async()=>{await env.clearFirestore();await assertFails(setDoc(rref(as(P.afnan)),rcv('afnan',{receivedDay:'8 Dec'})));});
  await t('RET method must be scan or manual',async()=>{await env.clearFirestore();await assertFails(setDoc(rref(as(P.afnan)),rcv('afnan',{method:'camera'})));});
  await t('RET an empty lines list is refused unless the receipt is flagged unmatched',async()=>{await env.clearFirestore();await assertFails(setDoc(rref(as(P.afnan)),rcv('afnan',{lines:[]})));});
  await t('RET an unmatched receipt: no lines, a note of 3+ characters (the app\'s own builder)',async()=>{await env.clearFirestore();await assertSucceeds(setDoc(rref(as(P.afnan),'NOSUCHCN123'),rcv('afnan',null,'NOSUCHCN123',{parcel:null,unmatched:true,form:{lines:[],note:'a box from a customer'}})));await assertFails(setDoc(rref(as(P.afnan),'NOSUCHCN124'),rcv('afnan',null,'NOSUCHCN124',{parcel:null,unmatched:true,form:{lines:[],note:'ab'}})));await assertFails(setDoc(rref(as(P.afnan),'NOSUCHCN125'),rcv('afnan',{lines:[{qtyBack:1}]},'NOSUCHCN125',{parcel:null,unmatched:true,form:{lines:[],note:'a box from a customer'}})));});
  await t('RET more than 40 lines is refused',async()=>{await env.clearFirestore();await assertFails(setDoc(rref(as(P.afnan)),rcv('afnan',{lines:Array.from({length:41},()=>({qtyBack:1}))})));});
  await t('RET a note over 500 characters is refused',async()=>{await env.clearFirestore();await assertFails(setDoc(rref(as(P.afnan)),rcv('afnan',{note:'x'.repeat(501)})));});
  await t('RET a second create over an active receipt (an update that is not a void) is refused',async()=>{await env.clearFirestore();await seedR();await assertFails(setDoc(rref(as(P.afnan)),rcv('afnan',{rev:2})));});
  await t('RET void: the app\'s own patch succeeds (receipt + event in one transaction)',async()=>{await env.clearFirestore();await seedR();const db=as(P.mustafa);await assertSucceeds(runTransaction(db,async tx=>{const r=rref(db);const s=await tx.get(r);tx.update(r,clone(B.vp(s.data(),'wrong box scanned','mustafa','mustafa',Date.now())));tx.set(eref(db,B.ei(Date.now())),evt('mustafa','void',{data:{reason:'wrong box scanned'}}));}));});
  await t('RET void by arfat / raees / uzaib / qa is refused',async()=>{for(const u of ['arfat','raees','uzaib','qa']){await env.clearFirestore();await seedR();await assertFails(updateDoc(rref(as(P[u])),clone(B.vp({rev:1},'a reason','x','x',Date.now()))));}});
  await t('RET void without a reason / a one-character reason is refused',async()=>{await env.clearFirestore();await seedR();await assertFails(updateDoc(rref(as(P.afnan)),Object.assign(clone(B.vp({rev:1},'ab','afnan','afnan',Date.now())),{voidReason:'ab'})));await assertFails(updateDoc(rref(as(P.afnan)),Object.assign(clone(B.vp({rev:1},'a reason','afnan','afnan',Date.now())),{voidReason:''})));});
  await t('RET void with voidedBy spoofed is refused',async()=>{await env.clearFirestore();await seedR();await assertFails(updateDoc(rref(as(P.mustafa)),Object.assign(clone(B.vp({rev:1},'a reason','mustafa','mustafa',Date.now())),{voidedBy:'afnan'})));});
  await t('RET a void that also changes the lines (or any other field) is refused',async()=>{await env.clearFirestore();await seedR();await assertFails(updateDoc(rref(as(P.afnan)),Object.assign(clone(B.vp({rev:1},'a reason','afnan','afnan',Date.now())),{lines:[]})));await assertFails(updateDoc(rref(as(P.afnan)),Object.assign(clone(B.vp({rev:1},'a reason','afnan','afnan',Date.now())),{note:'changed'})));});
  await t('RET a void must raise rev by exactly one',async()=>{await env.clearFirestore();await seedR();await assertFails(updateDoc(rref(as(P.afnan)),Object.assign(clone(B.vp({rev:1},'a reason','afnan','afnan',Date.now())),{rev:5})));});
  await t('RET a void of an already-void receipt is refused',async()=>{await env.clearFirestore();await seedR({status:'void',voidedAt:Date.now(),voidedBy:'afnan',voidedByName:'afnan',voidReason:'x y z',rev:2});await assertFails(updateDoc(rref(as(P.afnan)),clone(B.vp({rev:2},'again please','afnan','afnan',Date.now()))));});
  await t('RET Receive again: over a void with the app\'s own builder and priorVoids + 1',async()=>{await env.clearFirestore();await seedR({status:'void',voidedAt:Date.now(),voidedBy:'afnan',voidedByName:'afnan',voidReason:'typo here',rev:2});const db=as(P.ammar);await assertSucceeds(runTransaction(db,async tx=>{const r=rref(db);const s=await tx.get(r);const x=s.data();tx.set(r,rcv('ammar',null,CN,{prior:[B.pe(x)],rev:3}));tx.set(eref(db,B.ei(Date.now())),evt('ammar','received_again'));}));});
  await t('RET Receive again without priorVoids, or with two added, or with rev not +1, is refused',async()=>{await env.clearFirestore();await seedR({status:'void',voidedAt:Date.now(),voidedBy:'afnan',voidedByName:'afnan',voidReason:'typo here',rev:2});
    await assertFails(setDoc(rref(as(P.afnan)),rcv('afnan',null,CN,{prior:null,rev:3})));
    await assertFails(setDoc(rref(as(P.afnan)),rcv('afnan',null,CN,{prior:[B.pe({}),B.pe({})],rev:3})));
    await assertFails(setDoc(rref(as(P.afnan)),rcv('afnan',null,CN,{prior:[B.pe({})],rev:9})));});
  await t('RET Receive again over an ACTIVE receipt is refused (the status must be void)',async()=>{await env.clearFirestore();await seedR();await assertFails(setDoc(rref(as(P.afnan)),rcv('afnan',null,CN,{prior:[B.pe({})],rev:2})));});
  await t('RET Receive again by a non-owner is refused',async()=>{await env.clearFirestore();await seedR({status:'void',voidedAt:Date.now(),voidedBy:'afnan',voidedByName:'afnan',voidReason:'typo here',rev:2});await assertFails(setDoc(rref(as(P.raees)),rcv('raees',null,CN,{prior:[B.pe({})],rev:3})));});
  await t('RET delete is refused for everyone, owners included',async()=>{await env.clearFirestore();await seedR();await assertFails(deleteDoc(rref(as(P.afnan))));});
  await t('RET any signed-in user and the QA account can read; signed-out cannot',async()=>{await env.clearFirestore();await seedR();await assertSucceeds(getDoc(rref(as(P.raees))));await assertSucceeds(getDocs(collection(as(P.qa),RP)));await assertFails(getDoc(rref(as('anon'))));});
  await t('RET event: a good event with the receipt in the same commit succeeds; alone (no receipt) it is refused',async()=>{await env.clearFirestore();await assertFails(setDoc(eref(as(P.afnan),B.ei(Date.now())),evt('afnan')));});
  await t('RET event: type outside the list, by spoofed, cn mismatched, extra key, bad id, far time are all refused',async()=>{await env.clearFirestore();await seedR();const db=as(P.afnan);
    for(const bad of [{type:'edited'},{by:'ammar'},{cn:'OTHERCN123'},{extra:1},{at:Date.now()+9*86400000}])await assertFails(setDoc(eref(db,B.ei(Date.now())),evt('afnan','received',bad)));
    await assertFails(setDoc(eref(db,'not-an-id'),evt('afnan')));
    await assertSucceeds(setDoc(eref(db,B.ei(Date.now())),evt('afnan')));});
  await t('RET event: never updated or deleted',async()=>{await env.clearFirestore();await seedR();const id=B.ei(Date.now());await env.withSecurityRulesDisabled(async c=>{await setDoc(eref(c.firestore(),id),evt('afnan'));});await assertFails(updateDoc(eref(as(P.afnan),id),{type:'void'}));await assertFails(deleteDoc(eref(as(P.afnan),id)));});
  await t('RET event: a non-owner cannot write one',async()=>{await env.clearFirestore();await seedR();await assertFails(setDoc(eref(as(P.raees),B.ei(Date.now())),evt('raees')));});
  await t('RET the products block is unaffected (an owner still creates a product)',async()=>{await env.clearFirestore();await assertSucceeds(setDoc(ref(as(P.afnan),'8001'),mk('8001','afnan')));});
  // ── Stage 5: project_denim_settings/main (the statement constants). Payloads are built with the app's own pdStmtBuildSettings.
  const SP='project_denim_settings';
  const sset=(u,vals,now)=>clone(B.sb(vals||B.SD,u,now||Date.now()).doc);
  const sref=(db,id)=>doc(db,SP,id||'main');
  for(const u of ['afnan','ammar','mustafa'])await t('SET '+u+' saves the settings with the app\'s own builder',async()=>{await env.clearFirestore();await assertSucceeds(setDoc(sref(as(P[u])),sset(u)));});
  for(const u of ['arfat','raees','uzaib','qa'])await t('SET '+u+' cannot write the settings',async()=>{await env.clearFirestore();await assertFails(setDoc(sref(as(P[u])),sset(u)));});
  await t('SET signed-out cannot write',async()=>{await env.clearFirestore();await assertFails(setDoc(sref(as('anon')),sset('afnan')));});
  await t('SET an owner can UPDATE (overwrite) the document with new values',async()=>{await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{await setDoc(sref(c.firestore()),sset('afnan'));});await assertSucceeds(setDoc(sref(as(P.ammar)),sset('ammar',Object.assign({},B.SD,{manufacturing:1400,trims:57.25}))));});
  await t('SET a document id other than main is refused',async()=>{await env.clearFirestore();await assertFails(setDoc(sref(as(P.afnan),'other'),sset('afnan')));});
  await t('SET an extra field is refused',async()=>{await env.clearFirestore();await assertFails(setDoc(sref(as(P.afnan)),Object.assign(sset('afnan'),{note:'x'})));});
  for(const f of B.SF)await t('SET a missing '+f+' is refused',async()=>{await env.clearFirestore();const d=sset('afnan');delete d[f];await assertFails(setDoc(sref(as(P.afnan)),d));});
  for(const k of Object.keys(B.SB)){
    await t('SET '+k+' below its lower bound is refused',async()=>{await env.clearFirestore();await assertFails(setDoc(sref(as(P.afnan)),Object.assign(sset('afnan'),{[k]:B.SB[k][0]-1})));});
    await t('SET '+k+' above its upper bound is refused; the bounds themselves are accepted',async()=>{await env.clearFirestore();await assertFails(setDoc(sref(as(P.afnan)),Object.assign(sset('afnan'),{[k]:B.SB[k][1]+1})));await assertSucceeds(setDoc(sref(as(P.afnan)),Object.assign(sset('afnan'),{[k]:B.SB[k][1]})));await assertSucceeds(setDoc(sref(as(P.afnan)),Object.assign(sset('afnan'),{[k]:B.SB[k][0]})));});
    await t('SET '+k+' as text is refused',async()=>{await env.clearFirestore();await assertFails(setDoc(sref(as(P.afnan)),Object.assign(sset('afnan'),{[k]:String(B.SD[k])})));});
  }
  await t('SET updatedBy must be the caller; updatedAt must be a number',async()=>{await env.clearFirestore();await assertFails(setDoc(sref(as(P.mustafa)),Object.assign(sset('mustafa'),{updatedBy:'afnan'})));await assertFails(setDoc(sref(as(P.mustafa)),Object.assign(sset('mustafa'),{updatedAt:'now'})));});
  await t('SET delete is refused for everyone, owners included',async()=>{await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{await setDoc(sref(c.firestore()),sset('afnan'));});await assertFails(deleteDoc(sref(as(P.afnan))));});
  await t('SET any signed-in user and the QA account can read; signed-out cannot',async()=>{await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{await setDoc(sref(c.firestore()),sset('afnan'));});await assertSucceeds(getDoc(sref(as(P.raees))));await assertSucceeds(getDoc(sref(as(P.qa))));await assertFails(getDoc(sref(as('anon'))));});
  await t('SET the other Project Denim blocks are unaffected (an owner still creates a product)',async()=>{await env.clearFirestore();await assertSucceeds(setDoc(ref(as(P.afnan),'8001'),mk('8001','afnan')));});
  await env.cleanup();
  console.log('\n'+pass+' passed, '+fail+' failed');process.exit(fail?1:0);
})();
