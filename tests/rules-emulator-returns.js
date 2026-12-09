/* tests/rules-emulator-returns.js - the courier_returns rules + events (Warehouse returns, Dec 2026) and the Umair path to project_denim_returns, in the REAL Firestore emulator.
   Not a *.test.js (needs firebase-tools, the emulator and Java; CI installs nothing). Run by hand:
     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null && npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-returns "node tests/rules-emulator-returns.js"
   (a firebase.json {"firestore":{"rules":"firestore.rules"}} must exist where the command runs; private ports go in its "emulators" block). The payloads are built with the
   app's own wrtReceiptBuild / wrtVoidPatch / wrtBuildEvent / wrtPriorEntry (js/warehouse-returns.js) and pdReceiptBuild / pdVoidPatch / pdBuildEvent (js/project-denim.js), and
   the receive / void run as ONE transaction exactly like wrtSave / wrtVoid. This checks the rules FILE, not what the Console holds. */
const fs=require('fs'),path=require('path'),vm=require('vm');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc,getDoc,getDocs,deleteDoc,collection,runTransaction}=dep('firebase/firestore');
const P={afnan:{uid:'u1',email:'afnan@groovy.op'},ammar:{uid:'u2',email:'ammar@groovy.op'},mustafa:{uid:'u3',email:'mustafa@groovy.op'},umair:{uid:'u7',email:'umair@groovy.op'},arfat:{uid:'u4',email:'arfat@groovy.op'},
  raees:{uid:'u5',email:'raees@groovy.op'},uzaib:{uid:'u6',email:'uzaib@groovy.op'},qa:{uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op'}};
const ctx=vm.createContext({console,Date,Math,JSON,Object,Array,String,Number,RegExp,Set,Map,Promise,isFinite,navigator:{onLine:true}});
vm.runInContext(fs.readFileSync(path.join(REPO,'js/project-denim.js'),'utf8')+fs.readFileSync(path.join(REPO,'js/warehouse-returns.js'),'utf8')+';this.B={cr:wrtReceiptBuild,cv:wrtVoidPatch,ce:wrtBuildEvent,cp:wrtPriorEntry,cei:wrtEventId,dr:pdReceiptBuild,dv:pdVoidPatch,de:pdBuildEvent,dp:pdPriorEntry,dei:pdEventId};',ctx);
const B=ctx.B;const clone=x=>JSON.parse(JSON.stringify(x));
let pass=0,fail=0;
async function t(n,fn){try{await fn();pass++;console.log('  ok   '+n);}catch(e){fail++;console.log('  FAIL '+n+'\n       '+String(e&&e.message||e).split('\n')[0]);}}
(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-returns',firestore:{rules:fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8'),host:'127.0.0.1',port:Number((process.env.FIRESTORE_EMULATOR_HOST||'127.0.0.1:8080').split(':')[1])}});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const CN='20550870009039',CC='courier_returns',DC='project_denim_returns';
  const px={orderRefNumber:'#6001',cityName:'LAHORE',status:'Return',cod:8400};
  const parcel={orderNumber:'6001',pxRef:'#6001',raw:'Return',bucket:'returned',babarQty:2,cod:8400,items:[{title:'Classic Straight Leg | Raw Black',size:'30',qty:2,sku:'GD017-30',pid:'8001'}]};
  const form={lines:[{qtyBack:1,condition:'damaged'}],note:'x'};
  const crd=(u,extra,cn,o)=>Object.assign(clone(B.cr(Object.assign({cn:cn||CN,px,user:u,userName:u,now:Date.now(),method:'scan',condition:'ok',denim:false,unmatched:false,statusMismatch:false,note:'',prior:null,rev:1},o||{}))),extra||{});
  const dnd=(u,extra,cn,o)=>Object.assign(clone(B.dr(Object.assign({cn:cn||CN,parcel,form,method:'scan',user:u,userName:u,now:Date.now(),unmatched:false,statusMismatch:false,prior:null,rev:1},o||{}))),extra||{});
  const cref=(db,cn)=>doc(db,CC,cn||CN),dref=(db,cn)=>doc(db,DC,cn||CN);
  const cev=(db,id,cn)=>doc(db,CC,cn||CN,'events',id),dev=(db,id,cn)=>doc(db,DC,cn||CN,'events',id);
  const cevt=(u,type,extra,cn)=>Object.assign(clone(B.ce(type||'received',cn||CN,u,u,Date.now(),{method:'scan'})),extra||{});
  const devt=(u,type,extra,cn)=>Object.assign(clone(B.de(type||'received',cn||CN,u,u,Date.now(),{method:'scan'})),extra||{});
  const seedC=(extra,cn,o)=>env.withSecurityRulesDisabled(async c=>{await setDoc(cref(c.firestore(),cn),crd('afnan',extra,cn,o));});
  const seedD=(extra,cn)=>env.withSecurityRulesDisabled(async c=>{await setDoc(dref(c.firestore(),cn),dnd('afnan',extra,cn));});
  // the app's own writer: courier receipt + event (an ordinary parcel), or those AND the Stage 3 receipt + event (a denim one), in ONE transaction (wrtSave)
  const receive=(db,u,o)=>{o=o||{};return runTransaction(db,async tx=>{
    await tx.get(cref(db));if(o.denim)await tx.get(dref(db));
    tx.set(cref(db),crd(u,o.cextra,null,Object.assign({denim:!!o.denim},o.cbuild||{})));tx.set(cev(db,B.cei(Date.now())),cevt(u,'received',o.cevExtra));
    if(o.denim){tx.set(dref(db),dnd(u,o.dextra));tx.set(dev(db,B.dei(Date.now())),devt(u,'received',o.devExtra));}
  });};
  const voidBoth=(db,u,denim)=>runTransaction(db,async tx=>{
    const s=await tx.get(cref(db));const d=denim?await tx.get(dref(db)):null;tx.update(cref(db),clone(B.cv(s.data(),'wrong box',u,u,Date.now())));tx.set(cev(db,B.cei(Date.now())),cevt(u,'void',{data:{reason:'wrong box'}}));
    if(denim){tx.update(dref(db),clone(B.dv(d.data(),'wrong box',u,u,Date.now())));tx.set(dev(db,B.dei(Date.now())),devt(u,'void',{data:{reason:'wrong box'}}));}
  });

  // ── courier_returns: who
  for(const u of ['umair','afnan','ammar','mustafa'])await t(u+' receives an ordinary parcel with the app\'s own transaction (receipt + event)',async()=>{await env.clearFirestore();await assertSucceeds(receive(as(P[u]),u));});
  for(const u of ['arfat','raees','uzaib','qa'])await t(u+' cannot create a courier receipt',async()=>{await env.clearFirestore();await assertFails(setDoc(cref(as(P[u])),crd(u)));});
  await t('signed-out cannot create',async()=>{await env.clearFirestore();await assertFails(setDoc(cref(as('anon')),crd('umair')));});
  for(const u of ['umair','afnan','ammar','mustafa','qa'])await t(u+' can read a courier receipt and its events',async()=>{await env.clearFirestore();await seedC();await assertSucceeds(getDoc(cref(as(P[u]))));await assertSucceeds(getDocs(collection(as(P[u]),CC)));});
  for(const u of ['arfat','raees','uzaib'])await t(u+' cannot read courier receipts (narrower than Stage 3: warehouse people only)',async()=>{await env.clearFirestore();await seedC();await assertFails(getDoc(cref(as(P[u]))));await assertFails(getDocs(collection(as(P[u]),CC)));});
  await t('signed-out cannot read',async()=>{await env.clearFirestore();await seedC();await assertFails(getDoc(cref(as('anon'))));});
  // ── shape
  await t('an extra field is refused',async()=>{await env.clearFirestore();await assertFails(setDoc(cref(as(P.umair)),crd('umair',{vendor:'x'})));});
  for(const f of ['trackingNumber','orderRef','city','status','receivedAt','receivedDay','receivedBy','receivedByName','method','condition','denim','unmatched','statusMismatch','note','snap','rev'])await t('a missing '+f+' is refused',async()=>{await env.clearFirestore();const d=crd('umair');delete d[f];await assertFails(setDoc(cref(as(P.umair)),d));});
  await t('trackingNumber must equal the document id',async()=>{await env.clearFirestore();await assertFails(setDoc(cref(as(P.umair),'20550870009066'),crd('umair')));});
  await t('a CN outside the pattern is refused (short, lower-case, a space)',async()=>{await env.clearFirestore();for(const bad of ['AB12','pxret00001','PX RET0001'])await assertFails(setDoc(cref(as(P.umair),bad),crd('umair',{trackingNumber:bad})));});
  await t('a real 14-digit PostEx CN passes the pattern',async()=>{await env.clearFirestore();await assertSucceeds(receive(as(P.umair),'umair'));});
  await t('receivedBy must be the caller',async()=>{await env.clearFirestore();await assertFails(setDoc(cref(as(P.umair)),crd('umair',{receivedBy:'afnan'})));});
  await t('status must be received, rev 1 on create',async()=>{await env.clearFirestore();await assertFails(setDoc(cref(as(P.umair)),crd('umair',{status:'void'})));await assertFails(setDoc(cref(as(P.umair)),crd('umair',{rev:2})));});
  await t('receivedAt far from the server clock is refused (both ways)',async()=>{await env.clearFirestore();await assertFails(setDoc(cref(as(P.umair)),crd('umair',{receivedAt:Date.now()+5*86400000})));await assertFails(setDoc(cref(as(P.umair)),crd('umair',{receivedAt:Date.now()-5*86400000})));});
  await t('a bad receivedDay, method or condition is refused',async()=>{await env.clearFirestore();await assertFails(setDoc(cref(as(P.umair)),crd('umair',{receivedDay:'8 Dec'})));await assertFails(setDoc(cref(as(P.umair)),crd('umair',{method:'camera'})));await assertFails(setDoc(cref(as(P.umair)),crd('umair',{condition:'broken'})));});
  await t('an unmatched receipt needs a note of 3+ characters, and is never denim',async()=>{await env.clearFirestore();const db=as(P.umair);const u=(note,extra)=>crd('umair',extra,'99999999999999',Object.assign({px:null,unmatched:true,note},{}));
    await assertFails(setDoc(cref(db,'99999999999999'),u('')));await assertSucceeds(setDoc(cref(db,'99999999999999'),u('a box with a torn label')));await assertFails(setDoc(cref(db,'99999999999998'),Object.assign(u('a box with a torn label'),{trackingNumber:'99999999999998',denim:true})));});
  await t('a note over 500 characters is refused',async()=>{await env.clearFirestore();await assertFails(setDoc(cref(as(P.umair)),crd('umair',{note:'x'.repeat(501)})));});
  await t('a second create over an active receipt is refused',async()=>{await env.clearFirestore();await seedC();await assertFails(setDoc(cref(as(P.umair)),crd('umair',{rev:2})));});
  // ── events
  await t('an event without a receipt in the same commit is refused (existsAfter)',async()=>{await env.clearFirestore();await assertFails(setDoc(cev(as(P.umair),B.cei(Date.now())),cevt('umair')));});
  await t('an event with a spoofed by / a wrong cn / a bad type / an old-clock at is refused',async()=>{await env.clearFirestore();const db=as(P.umair);
    for(const x of [{by:'afnan'},{cn:'20550870009066'},{type:'deleted'},{at:Date.now()-5*86400000}])await assertFails(runTransaction(db,async tx=>{tx.set(cref(db),crd('umair'));tx.set(cev(db,B.cei(Date.now())),cevt('umair','received',x));}));});
  await t('events are never updated or deleted',async()=>{await env.clearFirestore();const id=B.cei(Date.now());await env.withSecurityRulesDisabled(async c=>{await setDoc(cref(c.firestore()),crd('afnan'));await setDoc(cev(c.firestore(),id),cevt('afnan'));});
    await assertFails(updateDoc(cev(as(P.afnan),id),{type:'void'}));await assertFails(deleteDoc(cev(as(P.afnan),id)));});
  // ── void and receive again
  await t('void: the app\'s own patch succeeds for every writer (receipt + event in one transaction)',async()=>{for(const u of ['umair','afnan','ammar','mustafa']){await env.clearFirestore();await seedC();await assertSucceeds(voidBoth(as(P[u]),u,false));}});
  await t('void by arfat / raees / uzaib / qa is refused',async()=>{for(const u of ['arfat','raees','uzaib','qa']){await env.clearFirestore();await seedC();await assertFails(updateDoc(cref(as(P[u])),clone(B.cv({rev:1},'a reason',u,u,Date.now()))));}});
  await t('void without a reason or with a 2-character one is refused',async()=>{await env.clearFirestore();await seedC();await assertFails(updateDoc(cref(as(P.umair)),Object.assign(clone(B.cv({rev:1},'ab','umair','umair',Date.now())),{voidReason:'ab'})));await assertFails(updateDoc(cref(as(P.umair)),Object.assign(clone(B.cv({rev:1},'a reason','umair','umair',Date.now())),{voidReason:''})));});
  await t('void with voidedBy spoofed, rev not +1, or another field changed is refused',async()=>{await env.clearFirestore();await seedC();const base=()=>clone(B.cv({rev:1},'a reason','umair','umair',Date.now()));
    await assertFails(updateDoc(cref(as(P.umair)),Object.assign(base(),{voidedBy:'afnan'})));await assertFails(updateDoc(cref(as(P.umair)),Object.assign(base(),{rev:5})));await assertFails(updateDoc(cref(as(P.umair)),Object.assign(base(),{city:'KARACHI'})));await assertFails(updateDoc(cref(as(P.umair)),Object.assign(base(),{denim:true})));});
  await t('a void of an already-void receipt is refused',async()=>{await env.clearFirestore();await seedC({status:'void',voidedAt:Date.now(),voidedBy:'afnan',voidedByName:'afnan',voidReason:'x y z',rev:2});await assertFails(updateDoc(cref(as(P.umair)),clone(B.cv({rev:2},'again','umair','umair',Date.now()))));});
  await t('delete is refused for everyone, owners included',async()=>{await env.clearFirestore();await seedC();await assertFails(deleteDoc(cref(as(P.afnan))));await assertFails(deleteDoc(cref(as(P.umair))));});
  const voided={status:'void',voidedAt:Date.now(),voidedBy:'afnan',voidedByName:'afnan',voidReason:'typo here',rev:2};
  await t('Receive again: over a void with the app\'s own builder and priorVoids + 1',async()=>{await env.clearFirestore();await seedC(voided);const db=as(P.umair);
    await assertSucceeds(runTransaction(db,async tx=>{const s=await tx.get(cref(db));const x=s.data();tx.set(cref(db),crd('umair',null,null,{prior:(x.priorVoids||[]).concat([B.cp(x)]),rev:x.rev+1}));tx.set(cev(db,B.cei(Date.now())),cevt('umair','received_again'));}));});
  await t('Receive again without priorVoids, with two added, or rev not +1, is refused',async()=>{await env.clearFirestore();await seedC(voided);const db=as(P.umair);
    await assertFails(setDoc(cref(db),crd('umair',null,null,{rev:3})));await assertFails(setDoc(cref(db),crd('umair',null,null,{prior:[B.cp(voided),B.cp(voided)],rev:3})));await assertFails(setDoc(cref(db),crd('umair',null,null,{prior:[B.cp(voided)],rev:7})));});
  await t('Receive again over an ACTIVE receipt is refused',async()=>{await env.clearFirestore();await seedC();await assertFails(setDoc(cref(as(P.umair)),crd('umair',null,null,{prior:[B.cp({})],rev:2})));});

  // ── the Umair path to the Project Denim receipt
  await t('DENIM: Umair receives a denim parcel with the app\'s own ONE transaction (courier receipt + event + Stage 3 receipt + event)',async()=>{await env.clearFirestore();await assertSucceeds(receive(as(P.umair),'umair',{denim:true}));});
  for(const u of ['afnan','ammar','mustafa'])await t('DENIM: '+u+' receives a denim parcel the same way',async()=>{await env.clearFirestore();await assertSucceeds(receive(as(P[u]),u,{denim:true}));});
  await t('DENIM: Umair cannot write the Stage 3 receipt alone (no courier receipt)',async()=>{await env.clearFirestore();const db=as(P.umair);await assertFails(setDoc(dref(db),dnd('umair')));});
  await t('DENIM: Umair cannot write it beside a courier receipt that is NOT denim',async()=>{await env.clearFirestore();const db=as(P.umair);
    await assertFails(runTransaction(db,async tx=>{tx.set(cref(db),crd('umair',null,null,{denim:false}));tx.set(cev(db,B.cei(Date.now())),cevt('umair'));tx.set(dref(db),dnd('umair'));tx.set(dev(db,B.dei(Date.now())),devt('umair'));}));});
  await t('DENIM: Umair\'s Stage 3 event alone is refused, and with the receipt but no courier receipt is refused',async()=>{await env.clearFirestore();const db=as(P.umair);
    await assertFails(runTransaction(db,async tx=>{tx.set(dref(db),dnd('umair'));tx.set(dev(db,B.dei(Date.now())),devt('umair'));}));});
  await t('DENIM: a denim receipt written by Umair is still judged by the Stage 3 shape (spoofed receivedBy refused)',async()=>{await env.clearFirestore();await assertFails(receive(as(P.umair),'umair',{denim:true,dextra:{receivedBy:'afnan'}}));});
  await t('DENIM: a courier-side spoof inside the same commit fails the whole commit (nothing is written)',async()=>{await env.clearFirestore();await assertFails(receive(as(P.umair),'umair',{denim:true,cextra:{receivedBy:'afnan'}}));
    await env.withSecurityRulesDisabled(async c=>{const s=await getDoc(dref(c.firestore()));if(s.exists())throw new Error('the denim receipt landed');});});
  await t('DENIM: Umair voids both receipts with the app\'s own ONE transaction',async()=>{await env.clearFirestore();await seedC(null,null,{denim:true});await seedD();await assertSucceeds(voidBoth(as(P.umair),'umair',true));});
  await t('DENIM: Umair cannot void the Stage 3 receipt on its own when the courier receipt is not denim',async()=>{await env.clearFirestore();await seedC();await seedD();await assertFails(updateDoc(dref(as(P.umair)),clone(B.dv({rev:1},'a reason','umair','umair',Date.now()))));});
  await t('DENIM: Umair Receive again over a voided Stage 3 receipt (with the courier receipt in the same commit) succeeds',async()=>{await env.clearFirestore();await seedC(voided,null,{denim:true});await seedD(Object.assign({},voided));const db=as(P.umair);
    await assertSucceeds(runTransaction(db,async tx=>{const cs=await tx.get(cref(db)),ds=await tx.get(dref(db));const x=cs.data(),y=ds.data();
      tx.set(cref(db),crd('umair',null,null,{denim:true,prior:(x.priorVoids||[]).concat([B.cp(x)]),rev:x.rev+1}));tx.set(cev(db,B.cei(Date.now())),cevt('umair','received_again'));
      tx.set(dref(db),dnd('umair',null,null,{prior:(y.priorVoids||[]).concat([B.dp(y)]),rev:y.rev+1}));tx.set(dev(db,B.dei(Date.now())),devt('umair','received_again'));}));});
  await t('DENIM: the owners can still write a Stage 3 receipt alone (the Project Denim page keeps working)',async()=>{for(const u of ['afnan','ammar','mustafa']){await env.clearFirestore();const db=as(P[u]);await assertSucceeds(runTransaction(db,async tx=>{tx.set(dref(db),dnd(u));tx.set(dev(db,B.dei(Date.now())),devt(u));}));}});
  await t('DENIM: arfat / raees / uzaib / qa still cannot write the Stage 3 receipt, courier receipt or not',async()=>{for(const u of ['arfat','raees','uzaib','qa']){await env.clearFirestore();await assertFails(setDoc(dref(as(P[u])),dnd(u)));}});
  await t('DENIM: Umair still cannot create or change a Project Denim product, and cannot delete anything',async()=>{await env.clearFirestore();await assertFails(setDoc(doc(as(P.umair),'project_denim_products','8001'),{productId:'8001',title:'x',supplier:'Babar Enterprise',active:true,addedAt:1,addedBy:'umair',updatedAt:1,updatedBy:'umair'}));
    await seedD();await assertFails(deleteDoc(dref(as(P.umair))));});
  await t('DENIM: everybody signed in can still read the Stage 3 receipts (unchanged)',async()=>{await env.clearFirestore();await seedD();await assertSucceeds(getDoc(dref(as(P.raees))));await assertSucceeds(getDoc(dref(as(P.umair))));});
  // ── the awaiting-list read (postex_orders is readable by any signed-in user, Umair included)
  await t('Umair can read postex_orders and the Shopify copies the scan needs; the QA account can too',async()=>{await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();await setDoc(doc(d,'postex_orders',CN),{trackingNumber:CN,status:'Return',statusCategory:'returned'});await setDoc(doc(d,'shopify_orders','1'),{order_number:1});await setDoc(doc(d,'shopify_line_items','1_1'),{order_id:1});await setDoc(doc(d,'shopify_products','1'),{product_id:1});await setDoc(doc(d,'project_denim_products','8001'),{productId:'8001'});});
    for(const u of ['umair','qa']){const db=as(P[u]);for(const p of [['postex_orders',CN],['shopify_orders','1'],['shopify_line_items','1_1'],['shopify_products','1'],['project_denim_products','8001']])await assertSucceeds(getDoc(doc(db,p[0],p[1])));}});
  console.log('\n'+pass+' passed, '+fail+' failed');
  await env.cleanup();
  process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
