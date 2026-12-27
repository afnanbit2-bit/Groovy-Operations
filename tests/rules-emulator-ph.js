/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-ph.js — the Production Ops data-layer rules, run in the
   REAL Firestore emulator (12 Oct 2026).

   Not a *.test.js on purpose: it needs firebase-tools, the emulator and Java,
   and CI installs nothing (the zero-new-deps line), so tests/run.js must not
   pick it up. Run it by hand whenever the Production Ops rules change:

     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null
     npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules \
       /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-ph "node tests/rules-emulator-ph.js"

   (firebase.json with {"firestore":{"rules":"firestore.rules"}} must exist in
   the directory the command runs from; the test loads the rules file itself.)

   The demo- project id keeps the emulator offline: nothing here can reach
   groovy-gatepass. The ALLOWED paths run the app's OWN writers (js/ph-write.js,
   through tests/harness.js, against the emulator's real SDK), so a rule and the
   client that has to satisfy it are tested together; the REFUSED paths are raw
   SDK writes, because a modified client is exactly what a rule is for.

   QC reconciliation (QC3, 15 Oct 2026): the 'qc reconciliation' section runs js/ph-write.js phQcLockCut / phQcAdoptLegacy and
   js/ph-qc-write.js phQcAddLot / phQcVoidLot / phQcClose / phQcRelock / phQcReopen against the emulator for Faizan (QC Ops), the
   managers and the owners, and shows every raw way round them refused (the transition table row by row, the lock equal to the
   PO's cut, the lot counter bound to the lots, the 24 h own-lot void, the floor's history types, nothing deletable).

   Drafts (16 Dec 2026): the draft writers (phSaveDraft, phMarkDraftReady, phSendBackDraft, phAbandonDraft) and phIssueDraft were
   removed; the po_drafts section now sends the exact documents they used to write as raw writes. The ready -> issued clause is
   unchanged and has no writer and no test.

   This checks the rules FILE. What the Firebase Console has published is a
   separate question only the human can answer.
   ───────────────────────────────────────────────────────────────────────── */
const fs=require('fs');
const path=require('path');
const REPO=path.join(__dirname,'..');
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const fsdk=dep('firebase/firestore');
const {doc,setDoc,updateDoc,getDoc,getDocs,deleteDoc,collection,query,orderBy,limit,where,runTransaction,writeBatch}=fsdk;
const harness=require('./harness.js');

const PEOPLE={
  afnan:{uid:'u-afnan',email:'afnan@groovy.op',u:'afnan',name:'Afnan'},
  ammar:{uid:'u-ammar',email:'ammar@groovy.op',u:'ammar',name:'Ammar'},
  mustafa:{uid:'u-mustafa',email:'mustafa@groovy.op',u:'mustafa',name:'Mustafa'},
  uzaib:{uid:'u-uzaib',email:'uzaib@groovy.op',u:'uzaib',name:'Uzaib'},
  raees:{uid:'u-raees',email:'raees@groovy.op',u:'raees',name:'Raees'},
  umair:{uid:'u-umair',email:'umair@groovy.op',u:'umair',name:'Umair'},
  arfat:{uid:'u-arfat',email:'arfat@groovy.op',u:'arfat',name:'Arfat'},
  faizan:{uid:'u-faizan',email:'faizan@groovy.op',u:'faizan',name:'Faizan'},
  haris:{uid:'u-haris',email:'haris@groovy.op',u:'haris',name:'Haris'},
  shahmeer:{uid:'u-shahmeer',email:'shahmeer@groovy.op',u:'shahmeer',name:'Shahmeer'},
  qa:{uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op',u:'claude',name:'Claude QA'}
};
const {afnan:AFNAN,ammar:AMMAR,mustafa:MUSTAFA,uzaib:UZAIB,raees:RAEES,umair:UMAIR,arfat:ARFAT,qa:QA,faizan:FAIZAN,haris:HARIS,shahmeer:SHAHMEER}=PEOPLE;

let pass=0,fail=0;
async function t(name,fn){
  try{await fn();pass++;console.log('  ok   '+name);}
  catch(e){fail++;console.log('  FAIL '+name+'\n       '+String(e&&e.message||e).split('\n')[0]);}
}

(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-ph',firestore:{rules:fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8'),host:process.env.FIRESTORE_EMULATOR_HOST?process.env.FIRESTORE_EMULATOR_HOST.split(':')[0]:'127.0.0.1',port:process.env.FIRESTORE_EMULATOR_HOST?Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]):8080}});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,{email:w.email}).firestore();
  const seed=(p,data)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),data);});
  const read=async p=>{let out=null;await env.withSecurityRulesDisabled(async c=>{const s=await getDoc(doc(c.firestore(),...p.split('/')));out=s.exists()?s.data():null;});return out;};
  const reset=()=>env.clearFirestore();

  // The app, loaded once. Its writers run against the emulator through globals that are re-pointed per actor.
  // The harness runs the app inside a node `vm` context, so an object literal the app builds has the
  // CONTEXT's Object.prototype, which the real SDK refuses ("Data must be an object, but it was: a
  // custom Object object"). That is an artefact of the harness, not of the app (a browser has one
  // realm), so every payload is passed through a realm-neutral clone on its way to the SDK.
  const clone=x=>x===undefined?x:JSON.parse(JSON.stringify(x));
  const wrapTx=tx=>{const w={get:r=>tx.get(r),set:(r,d,o)=>{o===undefined?tx.set(r,clone(d)):tx.set(r,clone(d),o);return w;},update:(r,d)=>{tx.update(r,clone(d));return w;},delete:r=>{tx.delete(r);return w;}};return w;};
  const app=harness.loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-qc-write.js'],globals:{
    doc,collection,query,orderBy,limit,where,getDoc,getDocs,deleteDoc,writeBatch,
    setDoc:(r,d,o)=>o===undefined?setDoc(r,clone(d)):setDoc(r,clone(d),o),
    updateDoc:(r,d)=>updateDoc(r,clone(d)),
    runTransaction:(db,fn)=>runTransaction(db,tx=>fn(wrapTx(tx)))
  }});
  const asApp=w=>{
    app.ctx.db=as(w);
    app.ctx.session={uid:w.uid,u:w.u,name:w.name,email:w.email,role:'owner'};
    app.ctx.auth={currentUser:null};
    return app;
  };
  const call=async(w,expr)=>{asApp(w);app.ctx.__r=undefined;return await app.run('(async()=>{return await '+expr+';})()');};
  const NOW=Date.now();   // a history row's `at` must be within 2 days of the emulator's clock (the host clock)
  let tick=0;
  const nx=()=>NOW+(++tick)*1000;
  const PO='PO-001';
  const seedPo=()=>seed('pos/'+PO,{id:PO,qty:100,code:'GST073'});
  const GOOD_PO={code:'GST073',name:'Effortless Tee',qty:100,sizes:{S:50,M:50},fabric:'Jersey 180',plannedFabricQty:30,plannedFabricUnit:'kg',season:'winter',plannedCutDate:'2026-10-20',requestedDate:'2026-10-25',cutMasterId:'CM-001'};
  const draftDoc=(w,over)=>Object.assign({id:'DRAFT-LZ4K9F2A-AB12',status:'draft',rev:1,entryDevice:'pc',createdBy:w.u,createdByName:w.name,createdAt:NOW,updatedAt:NOW,updatedBy:w.u,po:{code:'GST073'}},over||{});
  const DID='DRAFT-LZ4K9F2A-AB12';

  /* ═══ po_drafts ═══ */
  console.log('po_drafts');
  for(const w of [AFNAN,AMMAR,MUSTAFA,UZAIB])
    await t(w.u+' creates a draft (a raw write of the exact shape the removed writer made)',async()=>{await reset();await assertSucceeds(setDoc(doc(as(w),'po_drafts',DID),draftDoc(w,{po:{code:'GST073'}})));
      const s=await read('po_drafts/'+DID);if(!s||s.createdBy!==w.u||s.rev!==1||s.entryDevice!=='pc')throw new Error('stored draft wrong');});
  for(const w of [RAEES,UMAIR,ARFAT,QA,'anon'])
    await t((w.u||'signed-out')+' cannot create a draft',async()=>{await reset();await assertFails(setDoc(doc(as(w),'po_drafts',DID),draftDoc(w.u?w:AFNAN)));});
  await t('anyone signed in reads drafts (Raees, Umair); QA reads (get + list); signed-out does not',async()=>{await reset();await seed('po_drafts/'+DID,draftDoc(AFNAN));
    for(const w of [RAEES,UMAIR,QA]){await assertSucceeds(getDoc(doc(as(w),'po_drafts',DID)));await assertSucceeds(getDocs(query(collection(as(w),'po_drafts'),limit(5))));}
    await assertFails(getDoc(doc(as('anon'),'po_drafts',DID)));});
  await t('QA cannot write a draft even in its own name',async()=>{await reset();await assertFails(setDoc(doc(as(QA),'po_drafts',DID),draftDoc(QA)));});
  await t('create: an id outside the pattern is refused',async()=>{await reset();await assertFails(setDoc(doc(as(AFNAN),'po_drafts','draft-1'),draftDoc(AFNAN,{id:'draft-1'})));});
  await t('create: the id field must be the document id',async()=>{await reset();await assertFails(setDoc(doc(as(AFNAN),'po_drafts',DID),draftDoc(AFNAN,{id:'DRAFT-LZ4K9F2A-ZZ99'})));});
  await t('create: born ready / rev 2 / phone / in another person\'s name / with an extra key / po not a map are refused',async()=>{await reset();
    for(const over of [{status:'ready'},{rev:2},{entryDevice:'phone'},{createdBy:'ammar'},{updatedBy:'ammar'},{issuedPoId:'PO-001'},{po:'text'},{createdAt:'now'}])
      await assertFails(setDoc(doc(as(AFNAN),'po_drafts',DID),draftDoc(AFNAN,over)));
    await assertSucceeds(setDoc(doc(as(AFNAN),'po_drafts',DID),draftDoc(AFNAN)));});
  await t('edit bumps rev by one (a raw edit, as the removed writer made it)',async()=>{await reset();await seed('po_drafts/'+DID,draftDoc(UZAIB));
    await assertSucceeds(updateDoc(doc(as(UZAIB),'po_drafts',DID),{rev:2,po:{code:'GST073',qty:5},updatedAt:NOW+1,updatedBy:'uzaib'}));
    const s=await read('po_drafts/'+DID);if(s.rev!==2)throw new Error('rev not 2');});
  await t('edit: rev must move by exactly one (a raw skip to +2, or staying put, is refused)',async()=>{await reset();await seed('po_drafts/'+DID,draftDoc(AFNAN));
    await assertFails(updateDoc(doc(as(AFNAN),'po_drafts',DID),{rev:3,po:{a:1},updatedAt:NOW+1,updatedBy:'afnan'}));
    await assertFails(updateDoc(doc(as(AFNAN),'po_drafts',DID),{rev:1,po:{a:1},updatedAt:NOW+1,updatedBy:'afnan'}));
    await assertSucceeds(updateDoc(doc(as(AFNAN),'po_drafts',DID),{rev:2,po:{a:1},updatedAt:NOW+1,updatedBy:'afnan'}));});
  await t('edit: createdBy / createdAt / id cannot be rewritten, nor an unknown field added',async()=>{await reset();await seed('po_drafts/'+DID,draftDoc(AFNAN));
    for(const patch of [{createdBy:'uzaib'},{createdAt:1},{id:'DRAFT-X-AAAA'},{issuedPoId:'PO-001'},{status:'issued'}])
      await assertFails(updateDoc(doc(as(AFNAN),'po_drafts',DID),Object.assign({rev:2,updatedAt:NOW+1,updatedBy:'afnan'},patch)));});
  await t('edit: updatedBy must be the caller',async()=>{await reset();await seed('po_drafts/'+DID,draftDoc(AFNAN));
    await assertFails(updateDoc(doc(as(UZAIB),'po_drafts',DID),{rev:2,po:{a:1},updatedAt:NOW+1,updatedBy:'afnan'}));});
  await t('Raees, Umair, QA and signed-out cannot edit',async()=>{await reset();await seed('po_drafts/'+DID,draftDoc(AFNAN));
    for(const w of [RAEES,UMAIR,QA,'anon'])await assertFails(updateDoc(doc(as(w),'po_drafts',DID),{rev:2,po:{a:1},updatedAt:NOW+1,updatedBy:w.u||'afnan'}));});
  await t('ready and abandon must name the CALLER (readyBy / abandonedBy of someone else is refused)',async()=>{await reset();await seed('po_drafts/'+DID,draftDoc(UZAIB));
    await assertFails(updateDoc(doc(as(UZAIB),'po_drafts',DID),{status:'ready',rev:2,readyAt:NOW,readyBy:'afnan',updatedAt:NOW+1,updatedBy:'uzaib'}));
    await assertFails(updateDoc(doc(as(UZAIB),'po_drafts',DID),{status:'abandoned',rev:2,abandonedAt:NOW,abandonedBy:'afnan',abandonedReason:'x',updatedAt:NOW+1,updatedBy:'uzaib'}));
    await assertSucceeds(updateDoc(doc(as(UZAIB),'po_drafts',DID),{status:'ready',rev:2,readyAt:NOW,readyBy:'uzaib',updatedAt:NOW+1,updatedBy:'uzaib'}));});
  await t('a ready draft cannot be edited (a raw edit of a ready draft is refused)',async()=>{await reset();await seed('po_drafts/'+DID,draftDoc(AFNAN,{status:'ready'}));
    await assertFails(updateDoc(doc(as(AFNAN),'po_drafts',DID),{rev:2,po:{a:1},updatedAt:NOW+1,updatedBy:'afnan'}));});
  await t('send back: a manager can, uzaib cannot (raw)',async()=>{await reset();await seed('po_drafts/'+DID,draftDoc(UZAIB,{status:'ready'}));
    await assertFails(updateDoc(doc(as(UZAIB),'po_drafts',DID),{status:'draft',rev:2,sentBackAt:NOW,sentBackBy:'uzaib',sentBackReason:'x',updatedAt:NOW+1,updatedBy:'uzaib'}));
    await assertSucceeds(updateDoc(doc(as(MUSTAFA),'po_drafts',DID),{status:'draft',rev:2,sentBackAt:NOW,sentBackBy:'mustafa',sentBackReason:'fabric missing',updatedAt:NOW+1,updatedBy:'mustafa'}));});
  await t('abandon: uzaib can (raw); the abandoned draft is terminal; no one deletes',async()=>{await reset();await seed('po_drafts/'+DID,draftDoc(UZAIB));
    await assertSucceeds(updateDoc(doc(as(UZAIB),'po_drafts',DID),{status:'abandoned',rev:2,abandonedAt:NOW,abandonedBy:'uzaib',abandonedReason:'entered twice',updatedAt:NOW+1,updatedBy:'uzaib'}));
    await assertFails(updateDoc(doc(as(AFNAN),'po_drafts',DID),{status:'draft',rev:3,updatedAt:NOW+9,updatedBy:'afnan'}));
    await assertFails(deleteDoc(doc(as(AFNAN),'po_drafts',DID)));await assertFails(deleteDoc(doc(as(UZAIB),'po_drafts',DID)));});
  await t('abandoned is TERMINAL: no edit, no ready, no second abandon (who/why cannot be rewritten), no send back, no revive - by anyone, an owner included',async()=>{await reset();
    const ab=draftDoc(UZAIB,{status:'abandoned',rev:2,abandonedAt:NOW,abandonedBy:'uzaib',abandonedReason:'entered twice'});
    for(const w of [AFNAN,AMMAR,MUSTAFA,UZAIB]){
      await seed('po_drafts/'+DID,ab);
      const u=w.u,base={rev:3,updatedAt:NOW+9,updatedBy:u};
      for(const [what,patch] of [['edit',{po:{a:1}}],
          ['re-abandon with a new reason',{status:'abandoned',abandonedAt:NOW+9,abandonedBy:u,abandonedReason:'changed my mind'}],
          ['re-abandon with the same reason',{status:'abandoned',abandonedAt:NOW,abandonedBy:u,abandonedReason:'entered twice'}],
          ['mark ready',{status:'ready',readyAt:NOW+9,readyBy:u}],
          ['revive to draft',{status:'draft'}],
          ['send back',{status:'draft',sentBackAt:NOW+9,sentBackBy:u,sentBackReason:'oops'}]])
        await assertFails(updateDoc(doc(as(w),'po_drafts',DID),Object.assign({},base,patch)));
    }});
  await t('a READY draft: uzaib cannot edit, abandon or send it back (raw); Mustafa and an owner can send it back or abandon it; uzaib still abandons a draft-status draft',async()=>{await reset();
    const rd=()=>seed('po_drafts/'+DID,draftDoc(UZAIB,{status:'ready',rev:2,readyAt:NOW,readyBy:'uzaib'}));
    const abandon=(w)=>updateDoc(doc(as(w),'po_drafts',DID),{status:'abandoned',rev:3,abandonedAt:NOW+1,abandonedBy:w.u,abandonedReason:'dup',updatedAt:NOW+1,updatedBy:w.u});
    const back=(w)=>updateDoc(doc(as(w),'po_drafts',DID),{status:'draft',rev:3,sentBackAt:NOW+1,sentBackBy:w.u,sentBackReason:'fabric',updatedAt:NOW+1,updatedBy:w.u});
    await rd();
    await assertFails(updateDoc(doc(as(UZAIB),'po_drafts',DID),{rev:3,po:{a:1},updatedAt:NOW+1,updatedBy:'uzaib'}));
    await assertFails(abandon(UZAIB));await assertFails(back(UZAIB));
    for(const w of [MUSTAFA,AFNAN,AMMAR]){await rd();await assertSucceeds(abandon(w));await rd();await assertSucceeds(back(w));}
    await seed('po_drafts/'+DID,draftDoc(UZAIB));
    await assertSucceeds(updateDoc(doc(as(UZAIB),'po_drafts',DID),{status:'abandoned',rev:2,abandonedAt:NOW+1,abandonedBy:'uzaib',abandonedReason:'entered twice',updatedAt:NOW+1,updatedBy:'uzaib'}));});
  await t('abandon needs a stored reason: missing, empty, spaces only, a number, 501 characters are refused; 500 is fine; abandonedAt must be a number',async()=>{await reset();
    let W=UZAIB;   // a draft is abandoned by the floor, a ready draft only by a manager
    const go=(over,del)=>{const d=Object.assign({status:'abandoned',rev:2,abandonedAt:NOW,abandonedBy:W.u,updatedAt:NOW+1,updatedBy:W.u},over||{});(del||[]).forEach(k=>delete d[k]);return updateDoc(doc(as(W),'po_drafts',DID),d);};
    for(const status of ['draft','ready']){
      W=status==='ready'?MUSTAFA:UZAIB;
      await seed('po_drafts/'+DID,draftDoc(UZAIB,{status}));
      await assertFails(go({},['abandonedReason']));
      await assertFails(go({abandonedReason:''}));
      await assertFails(go({abandonedReason:'   '}));
      await assertFails(go({abandonedReason:7}));
      await assertFails(go({abandonedReason:'x'.repeat(501)}));
      await assertFails(go({abandonedReason:'ok',abandonedAt:'now'}));
      await assertSucceeds(go({abandonedReason:'x'.repeat(500)}));
    }});
  await t('send back needs a reason (1..500) and a numeric sentBackAt; mark ready needs a numeric readyAt',async()=>{await reset();
    const back=(over,del)=>{const d=Object.assign({status:'draft',rev:2,sentBackAt:NOW,sentBackBy:'mustafa',sentBackReason:'fabric missing',updatedAt:NOW+1,updatedBy:'mustafa'},over||{});(del||[]).forEach(k=>delete d[k]);return updateDoc(doc(as(MUSTAFA),'po_drafts',DID),d);};
    await seed('po_drafts/'+DID,draftDoc(UZAIB,{status:'ready'}));
    for(const o of [{sentBackReason:''},{sentBackReason:'  '},{sentBackReason:5},{sentBackReason:'x'.repeat(501)},{sentBackAt:'now'}])await assertFails(back(o));
    await assertFails(back({},['sentBackReason']));
    await assertSucceeds(back({}));
    await seed('po_drafts/'+DID,draftDoc(UZAIB));
    await assertFails(updateDoc(doc(as(UZAIB),'po_drafts',DID),{status:'ready',rev:2,readyAt:'now',readyBy:'uzaib',updatedAt:NOW+1,updatedBy:'uzaib'}));
    await assertSucceeds(updateDoc(doc(as(UZAIB),'po_drafts',DID),{status:'ready',rev:2,readyAt:NOW,readyBy:'uzaib',updatedAt:NOW+1,updatedBy:'uzaib'}));});

  /* ═══ po_cut_jobs (+ the history row in the same transaction) ═══ */
  console.log('po_cut_jobs and pos/{id}/history');
  const jobDoc=(w,over)=>Object.assign({poId:PO,status:'open',rev:1,plannedCutDate:'2026-10-20',masterId:'CM-001',masterName:'Master One',plannedFabric:{qty:30,unit:'kg',note:''},rollsChecklist:null,note:'',createdAt:NOW,createdBy:w.u,createdByName:w.name,updatedAt:NOW,updatedBy:w.u},over||{});
  for(const w of [AFNAN,AMMAR,MUSTAFA,UZAIB])
    await t(w.u+' saves a cut job with the writer; the job AND its history row land together',async()=>{await reset();await seedPo();
      const r=await call(w,'phSaveCutJob("'+PO+'",{plannedCutDate:"2026-10-20",masterId:"CM-001",masterName:"Master One",plannedFabric:{qty:30,unit:"kg"}},{now:'+nx()+'})');
      if(!r.ok)throw new Error('writer: '+r.error);
      const j=await read('po_cut_jobs/'+PO);const h=await read('pos/'+PO+'/history/'+r.historyId);
      if(!j||j.status!=='open'||j.rev!==1)throw new Error('job wrong');if(!h||h.type!=='cut_job_opened'||h.by!==w.u)throw new Error('history row wrong: '+JSON.stringify(h));});
  await t('the writer refuses a job for a PO that does not exist, and writes nothing',async()=>{await reset();
    const r=await call(UZAIB,'phSaveCutJob("PO-999",{note:"x"},{now:'+nx()+'})');if(r.ok||r.code!=='missing')throw new Error('expected missing, got '+JSON.stringify(r));
    if(await read('po_cut_jobs/PO-999'))throw new Error('a job was written');});
  await t('a second save updates (rev 2) and writes a second history row; the stale writer is refused',async()=>{await reset();await seedPo();
    await call(UZAIB,'phSaveCutJob("'+PO+'",{note:"a"},{now:'+nx()+'})');
    const r=await call(UZAIB,'phSaveCutJob("'+PO+'",{note:"b",rollsChecklist:{total:5,verified:4,short:1,missing:0,extra:0}},{now:'+nx()+',expectedRev:1})');if(!r.ok||r.rev!==2)throw new Error(JSON.stringify(r));
    const stale=await call(UZAIB,'phSaveCutJob("'+PO+'",{note:"c"},{now:'+nx()+',expectedRev:1})');if(stale.ok||stale.code!=='stale')throw new Error('expected stale: '+JSON.stringify(stale));});
  await t('create: Raees, Umair, Arfat, QA and signed-out cannot create a job',async()=>{await reset();await seedPo();
    for(const w of [RAEES,UMAIR,ARFAT,QA,'anon'])await assertFails(setDoc(doc(as(w),'po_cut_jobs',PO),jobDoc(w.u?w:AFNAN)));});
  await t('create: poId must be the id; status must be open; rev 1; extra key / bad day / bad master id refused',async()=>{await reset();await seedPo();
    for(const over of [{poId:'PO-002'},{status:'done'},{status:'overridden'},{rev:2},{surprise:1},{plannedCutDate:'20 Oct'},{masterId:'master one'},{createdBy:'ammar'}])
      await assertFails(setDoc(doc(as(AFNAN),'po_cut_jobs',PO),jobDoc(AFNAN,over)));
    await assertFails(setDoc(doc(as(AFNAN),'po_cut_jobs','po-1'),jobDoc(AFNAN,{poId:'po-1'})));
    await assertSucceeds(setDoc(doc(as(AFNAN),'po_cut_jobs',PO),jobDoc(AFNAN)));});
  await t('update: only an owner marks a job overridden',async()=>{await reset();await seedPo();await seed('po_cut_jobs/'+PO,jobDoc(UZAIB));
    const p={status:'overridden',rev:2,updatedAt:NOW+1};
    await assertFails(updateDoc(doc(as(UZAIB),'po_cut_jobs',PO),Object.assign({updatedBy:'uzaib'},p)));
    await assertFails(updateDoc(doc(as(MUSTAFA),'po_cut_jobs',PO),Object.assign({updatedBy:'mustafa'},p)));
    await assertSucceeds(updateDoc(doc(as(AFNAN),'po_cut_jobs',PO),Object.assign({updatedBy:'afnan'},p)));});
  await t('THE TRANSITION TABLE: every row of PH_JOB_TRANSITIONS, as raw writes by afnan, ammar, mustafa, uzaib, raees, QA and signed-out - allowed exactly for the role the table names',async()=>{await reset();await seedPo();
    const table=app.run('PH_JOB_TRANSITIONS.map(t=>t.slice())');
    if(table.length!==12)throw new Error('table has '+table.length+' rows');
    const roleOk=(who,w)=>who==='owner'?(w===AFNAN||w===AMMAR):who==='manager'?(w===AFNAN||w===AMMAR||w===MUSTAFA):(w===AFNAN||w===AMMAR||w===MUSTAFA||w===UZAIB);
    const wrong=[];
    for(const [from,to,who] of table){
      for(const w of [AFNAN,AMMAR,MUSTAFA,UZAIB,RAEES,QA,'anon']){
        const actor=w==='anon'?AFNAN:w;
        const patch={status:to,rev:2,updatedAt:NOW+1,updatedBy:actor.u,note:'n'+from+to};
        if(to==='complete'&&from!=='complete'){patch.completedAt=NOW+1;patch.completedBy=actor.u;}
        if(to==='done')patch.doneAt=NOW+1;
        if(from===to)delete patch.status;
        await seed('po_cut_jobs/'+PO,jobDoc(UZAIB,from==='complete'?{status:from,completedAt:NOW,completedBy:'uzaib'}:{status:from}));
        let ok=true;try{await assertSucceeds(updateDoc(doc(as(w),'po_cut_jobs',PO),patch));}catch(e){ok=false;}
        const want=(w!=='anon'&&w!==RAEES&&w!==QA)&&roleOk(who,w);
        if(ok!==want)wrong.push(from+'>'+to+' by '+(w.u||'signed-out')+': '+(ok?'allowed':'refused')+', table says '+(want?'allowed':'refused'));
      }
    }
    if(wrong.length)throw new Error(wrong.length+' rows differ: '+wrong.slice(0,4).join(' | '));});
  await t('done is TERMINAL: nothing leaves it for any status, nor is it edited, by anyone - an owner included',async()=>{await reset();await seedPo();
    for(const w of [AFNAN,AMMAR,MUSTAFA,UZAIB])for(const to of ['open','complete','overridden','done',null]){
      await seed('po_cut_jobs/'+PO,jobDoc(UZAIB,{status:'done',doneAt:NOW}));
      const patch={rev:2,updatedAt:NOW+1,updatedBy:w.u,note:'x'};if(to){patch.status=to;if(to==='complete'){patch.completedAt=NOW+1;patch.completedBy=w.u;}}
      await assertFails(updateDoc(doc(as(w),'po_cut_jobs',PO),patch));}});
  await t('a job cannot reach done without doneAt, or carry doneAt on another step; open -> done is a manager\'s and uzaib is refused',async()=>{await reset();await seedPo();
    const base={status:'done',rev:2,updatedAt:NOW+1,updatedBy:'mustafa'};
    await seed('po_cut_jobs/'+PO,jobDoc(UZAIB,{status:'complete',completedAt:NOW,completedBy:'uzaib'}));
    await assertFails(updateDoc(doc(as(MUSTAFA),'po_cut_jobs',PO),base));
    await assertFails(updateDoc(doc(as(MUSTAFA),'po_cut_jobs',PO),Object.assign({doneAt:'now'},base)));
    await assertFails(updateDoc(doc(as(MUSTAFA),'po_cut_jobs',PO),{rev:2,note:'x',doneAt:NOW,updatedAt:NOW+1,updatedBy:'mustafa'}));
    await assertSucceeds(updateDoc(doc(as(MUSTAFA),'po_cut_jobs',PO),Object.assign({doneAt:NOW+1},base)));
    await seed('po_cut_jobs/'+PO,jobDoc(UZAIB));
    await assertFails(updateDoc(doc(as(UZAIB),'po_cut_jobs',PO),Object.assign({doneAt:NOW+1},base,{updatedBy:'uzaib'})));
    await assertSucceeds(updateDoc(doc(as(MUSTAFA),'po_cut_jobs',PO),Object.assign({doneAt:NOW+1},base)));});
  await t('completedAt / completedBy: a number and the CALLER, set only as the job becomes complete, never rewritten later',async()=>{await reset();await seedPo();
    const go=(w,over,del)=>{const d=Object.assign({status:'complete',rev:2,completedAt:NOW+1,completedBy:w.u,updatedAt:NOW+1,updatedBy:w.u},over||{});(del||[]).forEach(k=>delete d[k]);return updateDoc(doc(as(w),'po_cut_jobs',PO),d);};
    await seed('po_cut_jobs/'+PO,jobDoc(UZAIB));
    await assertFails(go(UZAIB,{completedBy:'afnan'}));
    await assertFails(go(UZAIB,{completedAt:'now'}));
    await assertFails(go(UZAIB,{completedBy:7}));
    await assertFails(go(UZAIB,{},['completedBy']));
    await assertFails(go(UZAIB,{},['completedAt']));
    await assertFails(go(UZAIB,{doneAt:NOW+1}));
    await assertSucceeds(go(UZAIB,{}));
    // later steps may not move them
    await seed('po_cut_jobs/'+PO,jobDoc(UZAIB,{status:'complete',completedAt:NOW,completedBy:'uzaib'}));
    await assertFails(updateDoc(doc(as(MUSTAFA),'po_cut_jobs',PO),{rev:2,note:'x',completedAt:NOW+5,updatedAt:NOW+1,updatedBy:'mustafa'}));
    await assertFails(updateDoc(doc(as(MUSTAFA),'po_cut_jobs',PO),{rev:2,note:'x',completedBy:'mustafa',updatedAt:NOW+1,updatedBy:'mustafa'}));
    await assertFails(updateDoc(doc(as(MUSTAFA),'po_cut_jobs',PO),{status:'open',rev:2,completedBy:'mustafa',updatedAt:NOW+1,updatedBy:'mustafa'}));
    await assertSucceeds(updateDoc(doc(as(MUSTAFA),'po_cut_jobs',PO),{rev:2,note:'x',updatedAt:NOW+1,updatedBy:'mustafa'}));});
  await t('uzaib\'s floor: edits an open job and marks it complete; cannot edit a complete job, reopen it, un-override, override or close it',async()=>{await reset();await seedPo();
    await seed('po_cut_jobs/'+PO,jobDoc(UZAIB));
    await assertSucceeds(updateDoc(doc(as(UZAIB),'po_cut_jobs',PO),{rev:2,note:'edit',updatedAt:NOW+1,updatedBy:'uzaib'}));
    await assertSucceeds(updateDoc(doc(as(UZAIB),'po_cut_jobs',PO),{status:'complete',rev:3,completedAt:NOW+2,completedBy:'uzaib',updatedAt:NOW+2,updatedBy:'uzaib'}));
    await assertFails(updateDoc(doc(as(UZAIB),'po_cut_jobs',PO),{rev:4,note:'again',updatedAt:NOW+3,updatedBy:'uzaib'}));
    await assertFails(updateDoc(doc(as(UZAIB),'po_cut_jobs',PO),{status:'open',rev:4,updatedAt:NOW+3,updatedBy:'uzaib'}));
    await seed('po_cut_jobs/'+PO,jobDoc(AFNAN,{status:'overridden'}));
    await assertFails(updateDoc(doc(as(UZAIB),'po_cut_jobs',PO),{status:'open',rev:2,updatedAt:NOW+1,updatedBy:'uzaib'}));
    await assertFails(updateDoc(doc(as(MUSTAFA),'po_cut_jobs',PO),{status:'open',rev:2,updatedAt:NOW+1,updatedBy:'mustafa'}));
    await assertSucceeds(updateDoc(doc(as(AMMAR),'po_cut_jobs',PO),{status:'open',rev:2,updatedAt:NOW+1,updatedBy:'ammar'}));});
  await t('the app\'s own writer walks the legal path: uzaib completes, a manager closes, nothing moves after; and it refuses the illegal steps before the round trip',async()=>{await reset();await seedPo();
    await call(UZAIB,'phSaveCutJob("'+PO+'",{note:"a"},{now:'+nx()+'})');
    const c=await call(UZAIB,'phSaveCutJob("'+PO+'",{status:"complete"},{now:'+nx()+'})');if(!c.ok)throw new Error(JSON.stringify(c));
    const j=await read('po_cut_jobs/'+PO);if(j.completedBy!=='uzaib'||typeof j.completedAt!=='number'||'doneAt' in j)throw new Error('complete wrong '+JSON.stringify(j));
    const u=await call(UZAIB,'phSaveCutJob("'+PO+'",{status:"done"},{now:'+nx()+'})');if(u.ok||u.code!=='forbidden')throw new Error('uzaib closed it '+JSON.stringify(u));
    const d=await call(MUSTAFA,'phSaveCutJob("'+PO+'",{status:"done"},{now:'+nx()+'})');if(!d.ok)throw new Error(JSON.stringify(d));
    const j2=await read('po_cut_jobs/'+PO);if(typeof j2.doneAt!=='number'||j2.completedBy!=='uzaib')throw new Error('done wrong '+JSON.stringify(j2));
    const e=await call(AFNAN,'phSaveCutJob("'+PO+'",{note:"x"},{now:'+nx()+'})');if(e.ok||e.code!=='refused')throw new Error('done changed '+JSON.stringify(e));});
  await t('update: a done job is never changed again',async()=>{await reset();await seed('po_cut_jobs/'+PO,jobDoc(UZAIB,{status:'done'}));
    await assertFails(updateDoc(doc(as(AFNAN),'po_cut_jobs',PO),{note:'x',rev:2,updatedAt:NOW+1,updatedBy:'afnan'}));});
  await t('update: poId / createdAt / createdBy cannot move; an unknown status is refused; rev must be +1',async()=>{await reset();await seed('po_cut_jobs/'+PO,jobDoc(UZAIB));
    for(const patch of [{poId:'PO-002'},{createdAt:5},{createdBy:'afnan'},{status:'finished'},{rev:5},{surprise:1}])
      await assertFails(updateDoc(doc(as(UZAIB),'po_cut_jobs',PO),Object.assign({rev:2,updatedAt:NOW+1,updatedBy:'uzaib'},patch)));
    await assertSucceeds(updateDoc(doc(as(UZAIB),'po_cut_jobs',PO),{rev:2,note:'ok',updatedAt:NOW+1,updatedBy:'uzaib'}));});
  await t('Raees, Umair, QA and signed-out cannot update or delete a job; nobody deletes',async()=>{await reset();await seed('po_cut_jobs/'+PO,jobDoc(UZAIB));
    for(const w of [RAEES,UMAIR,QA,'anon'])await assertFails(updateDoc(doc(as(w),'po_cut_jobs',PO),{rev:2,note:'x',updatedAt:NOW+1,updatedBy:w.u||'afnan'}));
    for(const w of [AFNAN,UZAIB])await assertFails(deleteDoc(doc(as(w),'po_cut_jobs',PO)));});
  await t('reads: signed-in and QA read jobs; signed-out does not',async()=>{await reset();await seed('po_cut_jobs/'+PO,jobDoc(UZAIB));
    for(const w of [RAEES,UMAIR,QA])await assertSucceeds(getDoc(doc(as(w),'po_cut_jobs',PO)));await assertFails(getDoc(doc(as('anon'),'po_cut_jobs',PO)));});

  /* ═══ pos/{id}/history ═══ */
  const ROW='1790000001000-ab12';
  const rowDoc=(w,over)=>Object.assign({at:NOW,by:w.u,byName:w.name,type:'scheduled',from:'',to:'',reason:'',data:{}},over||{});
  for(const w of [AFNAN,AMMAR,MUSTAFA,UZAIB])
    await t(w.u+' appends a history row with the writer',async()=>{await reset();await seedPo();const r=await call(w,'phAppendHistory("'+PO+'",{type:"scheduled",to:"2026-10-21",data:{n:1}},{now:'+nx()+'})');if(!r.ok)throw new Error(r.error);
      const h=await read('pos/'+PO+'/history/'+r.id);if(!h||h.by!==w.u)throw new Error('row wrong');});
  for(const w of [RAEES,UMAIR,ARFAT,QA,'anon'])
    await t((w.u||'signed-out')+' cannot append a history row',async()=>{await reset();await seedPo();await assertFails(setDoc(doc(as(w),'pos',PO,'history',ROW),rowDoc(w.u?w:AFNAN)));});
  await t('a row for a PO that does not exist is refused (existsAfter)',async()=>{await reset();await assertFails(setDoc(doc(as(AFNAN),'pos','PO-404','history',ROW),rowDoc(AFNAN)));});
  await t('a PO and its first history row can be written in ONE batch (existsAfter sees the PO)',async()=>{await reset();
    const f=as(AFNAN);const b=writeBatch(f);b.set(doc(f,'pos','PO-010'),{id:'PO-010',qty:10});b.set(doc(f,'pos','PO-010','history',ROW),rowDoc(AFNAN,{type:'issued'}));await assertSucceeds(b.commit());});
  await t('a row in someone else\'s name, with a bad id / type / extra key / a non-map data is refused',async()=>{await reset();await seedPo();
    for(const over of [{by:'ammar'},{type:'Scheduled'},{type:'x'},{type:5},{surprise:1},{data:[1,2]},{data:'x'},{at:'now'}])
      await assertFails(setDoc(doc(as(UZAIB),'pos',PO,'history',ROW),rowDoc(UZAIB,over)));
    await assertFails(setDoc(doc(as(UZAIB),'pos',PO,'history','row-1'),rowDoc(UZAIB)));
    await assertFails(setDoc(doc(as(UZAIB),'pos',PO,'history','179000000100-ab12'),rowDoc(UZAIB)));
    await assertSucceeds(setDoc(doc(as(UZAIB),'pos',PO,'history',ROW),rowDoc(UZAIB)));});
  await t('history limits: byName 60, from / to 80, reason 500, data 40 keys - one over is refused, the limit itself passes, wrong types are refused',async()=>{await reset();await seedPo();
    const keys=n=>{const o={};for(let i=0;i<n;i++)o['k'+i]=i;return o;};
    const put=over=>setDoc(doc(as(UZAIB),'pos',PO,'history',ROW),rowDoc(UZAIB,over));
    for(const over of [{byName:'n'.repeat(61)},{byName:7},{from:'f'.repeat(81)},{to:'t'.repeat(81)},{from:5},{to:{a:1}},{reason:'r'.repeat(501)},{reason:9},{data:keys(41)}])await assertFails(put(over));
    for(const ok of [{byName:'n'.repeat(60)},{from:'f'.repeat(80),to:'t'.repeat(80)},{reason:'r'.repeat(500)},{data:keys(40)}]){await reset();await seedPo();await assertSucceeds(put(ok));}});
  await t('history `at`: a positive whole number within 2 days of the server clock; zero, negative, fractional, text, far future and far past are refused',async()=>{await reset();await seedPo();
    const put=over=>setDoc(doc(as(UZAIB),'pos',PO,'history',ROW),rowDoc(UZAIB,over));
    const DAY=86400000;
    for(const at of [0,-NOW,NOW+0.5,'now',null,NOW+3*DAY,NOW-3*DAY,NOW*1000,1790000000000-DAY*400])await assertFails(put({at}));
    for(const at of [NOW+DAY,NOW-DAY,NOW+1000]){await reset();await seedPo();await assertSucceeds(put({at}));}
    await reset();await seedPo();const missing=rowDoc(UZAIB);delete missing.at;await assertFails(setDoc(doc(as(UZAIB),'pos',PO,'history',ROW),missing));});
  await t('append-only: no update, no delete, not even by an owner',async()=>{await reset();await seedPo();await seed('pos/'+PO+'/history/'+ROW,rowDoc(AFNAN));
    for(const w of [AFNAN,AMMAR,UZAIB]){await assertFails(updateDoc(doc(as(w),'pos',PO,'history',ROW),{reason:'edited'}));await assertFails(deleteDoc(doc(as(w),'pos',PO,'history',ROW)));}});
  await t('history reads: signed-in and QA read a PO\'s rows; signed-out does not; the writer\'s phHistoryOf reads them bounded',async()=>{await reset();await seedPo();
    await seed('pos/'+PO+'/history/'+ROW,rowDoc(AFNAN));
    for(const w of [RAEES,UMAIR,QA])await assertSucceeds(getDocs(query(collection(as(w),'pos',PO,'history'),orderBy('at','desc'),limit(5))));
    await assertFails(getDocs(collection(as('anon'),'pos',PO,'history')));
    const r=await call(RAEES,'phHistoryOf("'+PO+'",{limit:5})');if(!r.ok||r.rows.length!==1)throw new Error(JSON.stringify(r));});

  /* ═══ pos itself is exactly what it was ═══ */
  console.log('pos (unchanged)');
  await t('any signed-in user still creates and updates a pos document (Raees, Umair, Arfat); delete is owners + Mustafa only (PO flow Phase 4)',async()=>{await reset();
    for(const [w,id] of [[RAEES,'PO-021'],[UMAIR,'PO-022'],[ARFAT,'PO-023']]){
      await assertSucceeds(setDoc(doc(as(w),'pos',id),{id,qty:1}));await assertSucceeds(updateDoc(doc(as(w),'pos',id),{qty:2}));
      // PO flow Phase 4 (draft rules, 15 Dec 2026): delete is owners + Mustafa only (it was any signed-in user)
      await assertFails(deleteDoc(doc(as(w),'pos',id)));await assertSucceeds(deleteDoc(doc(as(MUSTAFA),'pos',id)));}});
  await t('QA still cannot write pos; signed-out still cannot read or write it; QA still reads it',async()=>{await reset();await seedPo();
    await assertFails(setDoc(doc(as(QA),'pos','PO-031'),{id:'PO-031'}));await assertFails(updateDoc(doc(as(QA),'pos',PO),{qty:5}));
    await assertFails(getDoc(doc(as('anon'),'pos',PO)));await assertFails(setDoc(doc(as('anon'),'pos','PO-032'),{id:'PO-032'}));
    await assertSucceeds(getDoc(doc(as(QA),'pos',PO)));});
  await t('a PO with history rows can still be updated and deleted by a signed-in user (the rows are a sub-collection)',async()=>{await reset();await seedPo();await seed('pos/'+PO+'/history/'+ROW,rowDoc(AFNAN));
    await assertSucceeds(updateDoc(doc(as(RAEES),'pos',PO),{qty:200}));await assertSucceeds(deleteDoc(doc(as(AFNAN),'pos',PO)));});

  /* ═══ cutting_masters ═══ */
  console.log('cutting_masters and ph_settings/counters');
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t(w.u+' adds a master with the writer (id from ph_settings/counters, never counters/main)',async()=>{await reset();
      await seed('cutting_masters/CM-009',{id:'CM-009',name:'Other',nameKey:'other',active:true,kind:'unset'});await call(w,'phLoadAll({force:true})');
      const r=await call(w,'phMasterAdd("  Hassan  ",{kind:"inhouse",now:'+nx()+'})');if(!r.ok)throw new Error(r.error);
      const m=await read('cutting_masters/'+r.id);const c=await read('ph_settings/counters');
      if(m.name!=='Hassan'||m.nameKey!=='hassan'||m.active!==true)throw new Error('master wrong');if(c.cutting_masters!==1||r.id!=='CM-001')throw new Error('counter/id wrong '+JSON.stringify([r.id,c]));
      if(await read('counters/main'))throw new Error('counters/main was written');});
  await t('the counter floors against an existing id: with CM-001 already present the next master is CM-002',async()=>{await reset();
    await seed('cutting_masters/CM-001',{id:'CM-001',name:'First',nameKey:'first',active:true,kind:'unset'});await call(AFNAN,'phLoadAll({force:true})');
    const r=await call(AFNAN,'phMasterAdd("Second",{now:'+nx()+'})');if(!r.ok||r.id!=='CM-002')throw new Error(JSON.stringify(r));
    const c=await read('ph_settings/counters');if(c.cutting_masters!==2)throw new Error('counter '+c.cutting_masters);});
  await t('a duplicate name (case/space-insensitive, or an old name kept as an alias) is refused by the writer; an unread list refuses too',async()=>{await reset();
    await call(AFNAN,'phResetData()');
    await seed('cutting_masters/CM-001',{id:'CM-001',name:'Alam',nameKey:'alam',active:true,kind:'unset',aliases:['old alam']});
    const unread=await call(AFNAN,'phMasterAdd("Zed",{now:'+nx()+'})');if(unread.ok||unread.code!=='unread')throw new Error('expected unread: '+JSON.stringify(unread));
    await call(AFNAN,'phLoadAll({force:true})');
    const d1=await call(AFNAN,'phMasterAdd(" ALAM ",{now:'+nx()+'})');const d2=await call(AFNAN,'phMasterAdd("Old Alam",{now:'+nx()+'})');
    if(d1.ok||d1.code!=='exists'||d2.ok||d2.code!=='exists')throw new Error(JSON.stringify([d1,d2]));});
  await t('uzaib, Raees, Umair, Arfat, QA and signed-out cannot create a master (raw)',async()=>{await reset();
    const m=(w)=>({id:'CM-001',name:'X',nameKey:'x',kind:'unset',active:true,aliases:[],notes:'',createdAt:NOW,createdBy:w.u,createdByName:w.name,updatedAt:NOW,updatedBy:w.u,retiredAt:null,retiredBy:null,retiredReason:''});
    for(const w of [UZAIB,RAEES,UMAIR,ARFAT,QA])await assertFails(setDoc(doc(as(w),'cutting_masters','CM-001'),m(w)));
    await assertFails(setDoc(doc(as('anon'),'cutting_masters','CM-001'),m(AFNAN)));
    await assertSucceeds(setDoc(doc(as(AFNAN),'cutting_masters','CM-001'),m(AFNAN)));});
  await t('create: born retired / bad kind / bad id / extra key / long name / foreign createdBy are refused',async()=>{await reset();
    const m=(over)=>Object.assign({id:'CM-001',name:'X',nameKey:'x',kind:'unset',active:true,aliases:[],notes:'',createdAt:NOW,createdBy:'afnan',createdByName:'Afnan',updatedAt:NOW,updatedBy:'afnan',retiredAt:null,retiredBy:null,retiredReason:''},over||{});
    for(const over of [{active:false},{kind:'cousin'},{surprise:1},{name:'N'.repeat(41)},{createdBy:'ammar'},{name:''}])
      await assertFails(setDoc(doc(as(AFNAN),'cutting_masters','CM-001'),m(over)));
    await assertFails(setDoc(doc(as(AFNAN),'cutting_masters','master-1'),m({id:'master-1'})));});
  await t('rename (keeps the old name as an alias) and retire / reactivate with the writer; id and createdAt never move; nobody deletes',async()=>{await reset();
    await seed('cutting_masters/CM-001',{id:'CM-001',name:'Alam',nameKey:'alam',active:true,kind:'unset',aliases:[],notes:'',createdAt:NOW,createdBy:'afnan',createdByName:'Afnan',updatedAt:NOW,updatedBy:'afnan',retiredAt:null,retiredBy:null,retiredReason:''});
    await call(MUSTAFA,'phLoadAll({force:true})');
    const r=await call(MUSTAFA,'phMasterRename("CM-001","Alam Khan",{now:'+nx()+'})');if(!r.ok||r.master.aliases.join()!=='alam')throw new Error(JSON.stringify(r));
    const x=await call(MUSTAFA,'phMasterSetActive("CM-001",false,"left the company",{now:'+nx()+'})');if(!x.ok||x.master.active!==false)throw new Error(JSON.stringify(x));
    const y=await call(MUSTAFA,'phMasterSetActive("CM-001",true,"",{now:'+nx()+'})');if(!y.ok||y.master.active!==true)throw new Error(JSON.stringify(y));
    for(const patch of [{id:'CM-002'},{createdAt:1},{createdBy:'ammar'},{surprise:1}])
      await assertFails(updateDoc(doc(as(AFNAN),'cutting_masters','CM-001'),Object.assign({updatedAt:NOW+5,updatedBy:'afnan'},patch)));
    for(const w of [UZAIB,RAEES,QA])await assertFails(updateDoc(doc(as(w),'cutting_masters','CM-001'),{name:'Hacked',nameKey:'hacked',updatedAt:NOW+5,updatedBy:w.u}));
    for(const w of [AFNAN,MUSTAFA])await assertFails(deleteDoc(doc(as(w),'cutting_masters','CM-001')));});
  await t('masters are read by every signed-in user and by QA; not by signed-out',async()=>{await reset();await seed('cutting_masters/CM-001',{id:'CM-001',name:'A',nameKey:'a',active:true});
    for(const w of [RAEES,UMAIR,UZAIB,QA])await assertSucceeds(getDoc(doc(as(w),'cutting_masters','CM-001')));await assertFails(getDoc(doc(as('anon'),'cutting_masters','CM-001')));});
  await t('counters: a first counter must be 1..50 (0 and 99 are refused)',async()=>{await reset();
    for(const n of [0,51,99])await assertFails(setDoc(doc(as(AFNAN),'ph_settings','counters'),{cutting_masters:n,updatedAt:NOW,updatedBy:'afnan'}));
    await assertFails(setDoc(doc(as(UZAIB),'ph_settings','counters'),{cutting_masters:1,updatedAt:NOW,updatedBy:'uzaib'}));
    await assertSucceeds(setDoc(doc(as(AFNAN),'ph_settings','counters'),{cutting_masters:1,updatedAt:NOW,updatedBy:'afnan'}));});
  await t('counters: only managers, only upward, never above +50, no foreign key, no delete',async()=>{await reset();await seed('ph_settings/counters',{cutting_masters:5,updatedAt:NOW,updatedBy:'afnan'});
    await assertFails(updateDoc(doc(as(UZAIB),'ph_settings','counters'),{cutting_masters:6,updatedAt:NOW+1,updatedBy:'uzaib'}));
    await assertFails(updateDoc(doc(as(AFNAN),'ph_settings','counters'),{cutting_masters:4,updatedAt:NOW+1,updatedBy:'afnan'}));
    await assertFails(updateDoc(doc(as(AFNAN),'ph_settings','counters'),{cutting_masters:5,updatedAt:NOW+1,updatedBy:'afnan'}));
    await assertFails(updateDoc(doc(as(AFNAN),'ph_settings','counters'),{cutting_masters:99,updatedAt:NOW+1,updatedBy:'afnan'}));
    await assertFails(updateDoc(doc(as(AFNAN),'ph_settings','counters'),{cutting_masters:6,pos:0,updatedAt:NOW+1,updatedBy:'afnan'}));
    await assertSucceeds(updateDoc(doc(as(AFNAN),'ph_settings','counters'),{cutting_masters:6,updatedAt:NOW+1,updatedBy:'afnan'}));
    await assertFails(deleteDoc(doc(as(AFNAN),'ph_settings','counters')));});

  /* ═══ ph_standards ═══ */
  console.log('ph_standards');
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t(w.u+' saves a standard with the writer; a re-save is rev 2',async()=>{await reset();
      const r=await call(w,'phStandardSave("gst073",{unit:"kg",grossPerPiece:0.31,tolerancePct:4,sizes:{S:0.3,M:0.32},sizeModel:"alpha",reason:"first"},{now:'+nx()+'})');if(!r.ok||r.id!=='GST073'||r.rev!==1)throw new Error(JSON.stringify(r));
      const r2=await call(w,'phStandardSave("GST073",{unit:"kg",grossPerPiece:0.33},{now:'+nx()+',expectedRev:1})');if(!r2.ok||r2.rev!==2)throw new Error(JSON.stringify(r2));
      const s=await read('ph_standards/GST073');if(s.grossPerPiece!==0.33||s.createdBy!==w.u)throw new Error('stored standard wrong');});
  await t('the writer refuses a unit it does not know and a zero gross, writing nothing',async()=>{await reset();
    const a=await call(AFNAN,'phStandardSave("GST073",{unit:"yards",grossPerPiece:1},{now:'+nx()+'})');const b=await call(AFNAN,'phStandardSave("GST073",{unit:"kg",grossPerPiece:0},{now:'+nx()+'})');
    if(a.ok||b.ok||await read('ph_standards/GST073'))throw new Error('should have refused');});
  await t('uzaib, Raees, Umair, Arfat, QA and signed-out cannot write a standard',async()=>{await reset();
    const d=(w)=>({code:'GST073',unit:'kg',grossPerPiece:0.3,tolerancePct:null,sizes:null,sizeModel:null,reason:'',rev:1,createdAt:NOW,createdBy:w.u,createdByName:w.name,updatedAt:NOW,updatedBy:w.u});
    for(const w of [UZAIB,RAEES,UMAIR,ARFAT,QA])await assertFails(setDoc(doc(as(w),'ph_standards','GST073'),d(w)));
    await assertFails(setDoc(doc(as('anon'),'ph_standards','GST073'),d(AFNAN)));});
  await t('create: unit yards / gross 0 / rev 2 / code not the id / extra key / bad tolerance / bad model refused',async()=>{await reset();
    const d=(over)=>Object.assign({code:'GST073',unit:'kg',grossPerPiece:0.3,tolerancePct:null,sizes:null,sizeModel:null,reason:'',rev:1,createdAt:NOW,createdBy:'afnan',createdByName:'Afnan',updatedAt:NOW,updatedBy:'afnan'},over||{});
    for(const over of [{unit:'yards'},{grossPerPiece:0},{grossPerPiece:'0.3'},{rev:2},{code:'GST074'},{surprise:1},{tolerancePct:150},{sizeModel:'huge'},{createdBy:'ammar'}])
      await assertFails(setDoc(doc(as(AFNAN),'ph_standards','GST073'),d(over)));
    await assertFails(setDoc(doc(as(AFNAN),'ph_standards','gst 073'),d({code:'gst 073'})));
    await assertSucceeds(setDoc(doc(as(AFNAN),'ph_standards','GST073'),d()));});
  await t('update: rev +1 only; code / createdAt / createdBy cannot move; no delete',async()=>{await reset();
    await seed('ph_standards/GST073',{code:'GST073',unit:'kg',grossPerPiece:0.3,tolerancePct:null,sizes:null,sizeModel:null,reason:'',rev:1,createdAt:NOW,createdBy:'afnan',createdByName:'Afnan',updatedAt:NOW,updatedBy:'afnan'});
    const p={unit:'kg',grossPerPiece:0.4,updatedAt:NOW+1,updatedBy:'afnan'};
    await assertFails(updateDoc(doc(as(AFNAN),'ph_standards','GST073'),Object.assign({rev:3},p)));
    await assertFails(updateDoc(doc(as(AFNAN),'ph_standards','GST073'),Object.assign({rev:1},p)));
    for(const patch of [{code:'GST999'},{createdAt:1},{createdBy:'ammar'}])await assertFails(updateDoc(doc(as(AFNAN),'ph_standards','GST073'),Object.assign({rev:2},p,patch)));
    await assertSucceeds(updateDoc(doc(as(AFNAN),'ph_standards','GST073'),Object.assign({rev:2},p)));
    for(const w of [AFNAN,MUSTAFA])await assertFails(deleteDoc(doc(as(w),'ph_standards','GST073')));});
  await t('standards are read by signed-in users and QA, not signed-out',async()=>{await reset();await seed('ph_standards/GST073',{code:'GST073',unit:'kg',grossPerPiece:0.3});
    for(const w of [RAEES,UZAIB,QA])await assertSucceeds(getDoc(doc(as(w),'ph_standards','GST073')));await assertFails(getDoc(doc(as('anon'),'ph_standards','GST073')));});

  /* ═══ ph_settings/main ═══ */
  console.log('ph_settings/main');
  await t('Mustafa (a manager, not an owner) saves capacity and skip days with the writer',async()=>{await reset();
    const r=await call(MUSTAFA,'phSettingsSave({dailyCapacity:500,skipDays:["2026-10-31"],offWeekdays:[0]},{now:'+nx()+'})');if(!r.ok||r.rev!==1)throw new Error(JSON.stringify(r));
    const s=await read('ph_settings/main');if(s.dailyCapacity!==500||s.skipDays.join()!=='2026-10-31'||'pcOnlyHard' in s)throw new Error('stored wrong '+JSON.stringify(s));
    const r2=await call(MUSTAFA,'phSettingsSave({dailyCapacity:450},{now:'+nx()+',expectedRev:1})');if(!r2.ok||r2.rev!==2)throw new Error(JSON.stringify(r2));
    const s2=await read('ph_settings/main');if(s2.skipDays.join()!=='2026-10-31')throw new Error('an earlier value was lost');});
  await t('the writer refuses a value the core would replace (capacity 0), naming it, and writes nothing',async()=>{await reset();
    const r=await call(AFNAN,'phSettingsSave({dailyCapacity:0},{now:'+nx()+'})');if(r.ok||r.code!=='invalid'||!/dailyCapacity/.test(r.error))throw new Error(JSON.stringify(r));if(await read('ph_settings/main'))throw new Error('wrote');});
  await t('pcOnlyHard: an owner can turn it on; Mustafa cannot (writer says forbidden; the raw write is refused by the rules)',async()=>{await reset();
    const m=await call(MUSTAFA,'phSettingsSave({pcOnlyHard:true},{now:'+nx()+'})');if(m.ok||m.code!=='forbidden')throw new Error(JSON.stringify(m));
    await assertFails(setDoc(doc(as(MUSTAFA),'ph_settings','main'),{pcOnlyHard:true,rev:1,updatedAt:NOW,updatedBy:'mustafa'}));
    const a=await call(AFNAN,'phSettingsSave({pcOnlyHard:true},{now:'+nx()+'})');if(!a.ok)throw new Error(JSON.stringify(a));
    const s=await read('ph_settings/main');if(s.pcOnlyHard!==true)throw new Error('not stored');});
  await t('once pcOnlyHard is on a manager can still save other values but cannot flip it back',async()=>{await reset();await seed('ph_settings/main',{pcOnlyHard:true,dailyCapacity:400,rev:1,updatedAt:NOW,updatedBy:'afnan'});
    await assertFails(updateDoc(doc(as(MUSTAFA),'ph_settings','main'),{pcOnlyHard:false,rev:2,updatedAt:NOW+1,updatedBy:'mustafa'}));
    await assertSucceeds(updateDoc(doc(as(MUSTAFA),'ph_settings','main'),{dailyCapacity:420,rev:2,updatedAt:NOW+1,updatedBy:'mustafa'}));
    await assertSucceeds(updateDoc(doc(as(AMMAR),'ph_settings','main'),{pcOnlyHard:false,rev:3,updatedAt:NOW+2,updatedBy:'ammar'}));});
  await t('uzaib, Raees, Umair, Arfat, QA and signed-out cannot write settings',async()=>{await reset();
    for(const w of [UZAIB,RAEES,UMAIR,ARFAT,QA])await assertFails(setDoc(doc(as(w),'ph_settings','main'),{dailyCapacity:400,rev:1,updatedAt:NOW,updatedBy:w.u}));
    await assertFails(setDoc(doc(as('anon'),'ph_settings','main'),{dailyCapacity:400,rev:1,updatedAt:NOW,updatedBy:'afnan'}));});
  await t('create/update: capacity 0 or 100001, a non-bool pcOnlyHard, an extra key, a foreign updatedBy, rev skip are refused; no other doc id works; no delete',async()=>{await reset();
    for(const over of [{dailyCapacity:0},{dailyCapacity:100001},{dailyCapacity:'400'},{pcOnlyHard:'yes'},{surprise:1},{updatedBy:'ammar'},{rev:2},{cutGate:[70]},{grossOverTolPct:101}])
      await assertFails(setDoc(doc(as(AFNAN),'ph_settings','main'),Object.assign({dailyCapacity:400,rev:1,updatedAt:NOW,updatedBy:'afnan'},over)));
    await assertFails(setDoc(doc(as(AFNAN),'ph_settings','other'),{dailyCapacity:400,rev:1,updatedAt:NOW,updatedBy:'afnan'}));
    await assertSucceeds(setDoc(doc(as(AFNAN),'ph_settings','main'),{dailyCapacity:400,rev:1,updatedAt:NOW,updatedBy:'afnan'}));
    await assertFails(updateDoc(doc(as(AFNAN),'ph_settings','main'),{rev:3,updatedAt:NOW+1,updatedBy:'afnan'}));
    await assertFails(deleteDoc(doc(as(AFNAN),'ph_settings','main')));});
  await t('delayTargetDays and stuckDays: 0..3650 numbers only (-1, 3651, 1e9 and text are refused; 0 and 3650 pass)',async()=>{await reset();
    const put=over=>setDoc(doc(as(AFNAN),'ph_settings','main'),Object.assign({dailyCapacity:400,rev:1,updatedAt:NOW,updatedBy:'afnan'},over));
    for(const k of ['delayTargetDays','stuckDays'])for(const v of [-1,3651,1e9,'3',null])await assertFails(put({[k]:v}));
    await assertSucceeds(put({delayTargetDays:0,stuckDays:3650}));
    await assertSucceeds(updateDoc(doc(as(AFNAN),'ph_settings','main'),{delayTargetDays:3650,stuckDays:0,rev:2,updatedAt:NOW+1,updatedBy:'afnan'}));
    await assertFails(updateDoc(doc(as(AFNAN),'ph_settings','main'),{stuckDays:3651,rev:3,updatedAt:NOW+2,updatedBy:'afnan'}));});
  await t('skipDays is a list of at most 5000 (5001 is refused, 5000 passes, a non-list is refused); the elements cannot be checked by the rules language',async()=>{await reset();
    const days=n=>{const a=[];for(let i=0;i<n;i++)a.push('2026-'+String(1+i%12).padStart(2,'0')+'-'+String(1+i%28).padStart(2,'0'));return a;};
    const put=over=>setDoc(doc(as(AFNAN),'ph_settings','main'),Object.assign({dailyCapacity:400,rev:1,updatedAt:NOW,updatedBy:'afnan'},over));
    await assertFails(put({skipDays:days(5001)}));
    await assertFails(put({skipDays:'2026-10-31'}));
    await assertFails(put({skipDays:{a:1}}));
    await assertSucceeds(put({skipDays:days(5000)}));});
  await t('offWeekdays: at most 6 elements, each a whole weekday 0..6 (7, -1, 1.5, text and a 7th element are refused)',async()=>{await reset();
    const put=over=>setDoc(doc(as(AFNAN),'ph_settings','main'),Object.assign({dailyCapacity:400,rev:1,updatedAt:NOW,updatedBy:'afnan'},over));
    for(const v of [[7],[-1],[1.5],['1'],[0,1,2,3,4,5,6],[0,0,0,0,0,0,0],[0,6,9],[1,2,3,4,5,'x'],'sun'])await assertFails(put({offWeekdays:v}));
    await assertSucceeds(put({offWeekdays:[0,6]}));
    await assertSucceeds(updateDoc(doc(as(AFNAN),'ph_settings','main'),{offWeekdays:[0,1,2,3,4,5],rev:2,updatedAt:NOW+1,updatedBy:'afnan'}));
    await assertSucceeds(updateDoc(doc(as(AFNAN),'ph_settings','main'),{offWeekdays:[],rev:3,updatedAt:NOW+2,updatedBy:'afnan'}));});
  await t('settings are read by every signed-in user and by QA, not signed-out',async()=>{await reset();await seed('ph_settings/main',{dailyCapacity:400,rev:1});
    for(const w of [RAEES,UZAIB,QA])await assertSucceeds(getDoc(doc(as(w),'ph_settings','main')));await assertFails(getDoc(doc(as('anon'),'ph_settings','main')));});

  /* ═══ the loaders against the real rules ═══ */
  console.log('the loaders, against the real rules');
  await t('phLoadAll reads every stage as Raees (signed in, not in the audience) and as QA; nothing fails',async()=>{await reset();await seedPo();
    await seed('po_drafts/'+DID,draftDoc(AFNAN));await seed('cutting_masters/CM-001',{id:'CM-001',name:'A',nameKey:'a',active:true});
    for(const w of [RAEES,QA]){await call(w,'phResetData()');const r=await call(w,'phLoadAll({force:true})');if(!r.ok)throw new Error(w.u+': '+JSON.stringify(r.failed));
      const g=await call(w,'phGet("drafts")');if(!g.ok||g.rows.length!==1)throw new Error('drafts not read');}});
  await t('signed-out: phLoadAll never rejects and NAMES every refused collection; no stage reads as empty',async()=>{await reset();
    const app2=asApp(UZAIB);app2.ctx.db=as('anon');await app2.run('phResetData()');
    const r=await app2.run('(async()=>await phLoadAll({force:true}))()');
    if(r.ok||r.failed.length!==7)throw new Error('expected 7 failures, got '+JSON.stringify(r.failed.map(f=>f.name)));
    const g=await app2.run('phGet("drafts")');if(g.ok||g.rows!==null)throw new Error('a refused read looked like an empty list');
    if(!r.failed.every(f=>/republish firestore\.rules/.test(f.text)&&f.text.indexOf(f.name)===0))throw new Error('failures not named: '+r.failed.map(f=>f.text).join(' | '));});

  /* ═══ 14 Oct 2026 open items: the new writes against the UNCHANGED rules ═══ */
  console.log('open items: code lists, history data, clearing a setting, a master\'s kind');
  await t('rollsChecklist with missingCodes / extraCodes (200 codes of 40 characters) is accepted by the rules, by the app\'s own writer (uzaib)',async()=>{await reset();await seedPo();
    await seed('po_cut_jobs/'+PO,jobDoc(AFNAN,{rev:1}));
    const codes=Array.from({length:200},(_,i)=>('R-'+i+'x'.repeat(40)).slice(0,40));
    const r=await call(UZAIB,'phSaveCutJob("'+PO+'",{rollsChecklist:{total:206,verified:6,short:0,missing:200,extra:1,missingCodes:'+JSON.stringify(codes)+',extraCodes:["STRAY-1"]}},{now:'+nx()+'})');
    if(!r.ok)throw new Error('writer/rules: '+JSON.stringify(r));
    const j=await read('po_cut_jobs/'+PO);if(!j||j.rollsChecklist.missingCodes.length!==200||j.rollsChecklist.extraCodes[0]!=='STRAY-1')throw new Error('not stored');});
  await t('a history row whose data map has 40 keys (39 + jobRev) is accepted; the app\'s writer refuses 41 before the rules; a raw 41-key row is refused by the rules',async()=>{await reset();await seedPo();
    await seed('po_cut_jobs/'+PO,jobDoc(AFNAN,{rev:1}));
    const k39={};for(let i=0;i<39;i++)k39['k'+i]=i;
    const r=await call(MUSTAFA,'phSaveCutJob("'+PO+'",{note:"x"},{now:'+nx()+',data:'+JSON.stringify(k39)+'})');
    if(!r.ok)throw new Error('39 keys: '+JSON.stringify(r));
    const h=await read('pos/'+PO+'/history/'+r.historyId);if(Object.keys(h.data).length!==40)throw new Error('data not stored');
    const k40={};for(let i=0;i<40;i++)k40['k'+i]=i;
    const bad=await call(MUSTAFA,'phSaveCutJob("'+PO+'",{note:"y"},{now:'+nx()+',data:'+JSON.stringify(k40)+'})');
    if(bad.ok||bad.code!=='invalid')throw new Error('writer let 41 keys through: '+JSON.stringify(bad));
    const k41={};for(let i=0;i<41;i++)k41['k'+i]=i;
    await assertFails(setDoc(doc(as(MUSTAFA),'pos',PO,'history',String(NOW+777)+'-ab12'),{at:NOW+777,by:'mustafa',byName:'Mustafa',type:'cut_job_updated',from:'',to:'',reason:'',data:k41}));});
  await t('structured plan data: the Calendar-style move (phCutJobChangeData as history data) lands with the rules for a manager',async()=>{await reset();await seedPo();
    await seed('po_cut_jobs/'+PO,jobDoc(AFNAN,{rev:1}));
    const r=await call(MUSTAFA,'phSaveCutJob("'+PO+'",{plannedCutDate:"2026-10-22"},{now:'+nx()+',data:phCutJobChangeData({plannedCutDate:"2026-10-20"},{plannedCutDate:"2026-10-22"})})');
    if(!r.ok)throw new Error(JSON.stringify(r));
    const h=await read('pos/'+PO+'/history/'+r.historyId);if(h.data.field!=='plannedCutDate'||h.data.from!=='2026-10-20'||h.data.to!=='2026-10-22'||h.data.jobRev!==2)throw new Error('data wrong: '+JSON.stringify(h.data));});
  await t('clearing a saved setting (the key left out of the whole-document write) is accepted for a manager, with rev + 1',async()=>{await reset();
    await seed('ph_settings/main',{dailyCapacity:450,grossOverTolPct:4.5,delayTargetDays:5,stuckDays:20,cutGate:[75,125],rev:3,updatedAt:NOW,updatedBy:'afnan'});
    await call(MUSTAFA,'phLoadAll({force:true})');
    const r=await call(MUSTAFA,'phSettingsSave({dailyCapacity:null,delayTargetDays:null,stuckDays:null},{now:'+nx()+',expectedRev:3})');
    if(!r.ok)throw new Error(JSON.stringify(r));
    const d=await read('ph_settings/main');if('dailyCapacity' in d||'stuckDays' in d||'delayTargetDays' in d||d.grossOverTolPct!==4.5||d.rev!==4)throw new Error('doc wrong: '+JSON.stringify(d));});
  await t('clearing pcOnlyHard: a manager is refused by the writer AND by the rules (raw omit); an owner clears it with the writer',async()=>{await reset();
    await seed('ph_settings/main',{dailyCapacity:450,pcOnlyHard:true,rev:1,updatedAt:NOW,updatedBy:'afnan'});
    await call(MUSTAFA,'phLoadAll({force:true})');
    const w=await call(MUSTAFA,'phSettingsSave({pcOnlyHard:null},{now:'+nx()+'})');if(w.ok||w.code!=='forbidden')throw new Error('writer let a manager: '+JSON.stringify(w));
    await assertFails(setDoc(doc(as(MUSTAFA),'ph_settings','main'),{dailyCapacity:450,rev:2,updatedAt:NOW+1,updatedBy:'mustafa'}));
    await call(AFNAN,'phLoadAll({force:true})');
    const o=await call(AFNAN,'phSettingsSave({pcOnlyHard:null},{now:'+nx()+'})');if(!o.ok)throw new Error('owner: '+JSON.stringify(o));
    const d=await read('ph_settings/main');if('pcOnlyHard' in d||d.dailyCapacity!==450)throw new Error('doc wrong: '+JSON.stringify(d));});
  await t('a master\'s kind: a manager changes it with phMasterSetKind (only kind, updatedAt, updatedBy move); uzaib is refused by the writer and by the rules; a retired master\'s kind can be set',async()=>{await reset();
    await seed('cutting_masters/CM-001',{id:'CM-001',name:'Master One',nameKey:'master one',kind:'unset',active:true,aliases:[],notes:'',createdAt:NOW,createdBy:'afnan',createdByName:'Afnan',updatedAt:NOW,updatedBy:'afnan',retiredAt:null,retiredBy:null,retiredReason:''});
    const r=await call(MUSTAFA,'phMasterSetKind("CM-001","outsource",{now:'+nx()+'})');if(!r.ok)throw new Error(JSON.stringify(r));
    const m=await read('cutting_masters/CM-001');if(m.kind!=='outsource'||m.name!=='Master One'||m.updatedBy!=='mustafa')throw new Error('doc wrong: '+JSON.stringify(m));
    const u=await call(UZAIB,'phMasterSetKind("CM-001","inhouse",{now:'+nx()+'})');if(u.ok||u.code!=='forbidden')throw new Error('writer let uzaib: '+JSON.stringify(u));
    await assertFails(updateDoc(doc(as(UZAIB),'cutting_masters','CM-001'),{kind:'inhouse',updatedAt:NOW+5,updatedBy:'uzaib'}));
    await assertFails(updateDoc(doc(as(MUSTAFA),'cutting_masters','CM-001'),{kind:'freelance',updatedAt:NOW+5,updatedBy:'mustafa'}));
    await seed('cutting_masters/CM-002',{id:'CM-002',name:'Old',nameKey:'old',kind:'inhouse',active:false,aliases:[],notes:'',createdAt:NOW,createdBy:'afnan',createdByName:'Afnan',updatedAt:NOW,updatedBy:'afnan',retiredAt:NOW,retiredBy:'afnan',retiredReason:'left'});
    const rr=await call(AFNAN,'phMasterSetKind("CM-002","outsource",{now:'+nx()+'})');if(!rr.ok)throw new Error('retired: '+JSON.stringify(rr));});
  /* Phase 5 (Dec 2026): the ISSUE AS PO section (ready -> issued, driven by phIssueDraft) was removed with phIssueDraft. The rules clause
     for ready -> issued is unchanged and no longer has an app writer or a test here (flagged in CLAUDE.md, "Phase 5 and 6"). */

  /* ═══ ph_article_instructions (WP3a) ═══ */
  console.log('ph_article_instructions');
  const IGOOD={placements:[{en:'Front centre',ur:'',side:'front'}],pantones:[{system:'C',code:'485',name:'Red',hex:'#DA291C'}],embroidery:[],notes:{en:'n',ur:''},reason:'first'};
  const iDoc=(w,over)=>Object.assign({code:'GP042',rev:1,placements:[],pantones:[],embroidery:[],notes:{en:'',ur:''},reason:'',createdAt:NOW,createdBy:w.u,createdByName:w.name,updatedAt:NOW,updatedBy:w.u},over||{});
  const iRev=(w,over)=>Object.assign({code:'GP042',rev:1,placements:[],pantones:[],embroidery:[],notes:{en:'',ur:''},reason:'',at:NOW,by:w.u,byName:w.name},over||{});
  const iBatch=async(w,docData,revData,revId)=>{const db=as(w);const b=writeBatch(db);b.set(doc(db,'ph_article_instructions','GP042'),docData);b.set(doc(db,'ph_article_instructions','GP042','revisions',revId||String(revData.rev)),revData);await b.commit();};
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t(w.u+' saves instructions with the app\'s own writer: revision 1, then 2, each with its revisions row',async()=>{await reset();
      const r=await call(w,'phInstructionsSave("gp042",'+JSON.stringify(IGOOD)+',{now:'+nx()+'})');if(!r.ok||r.rev!==1)throw new Error(JSON.stringify(r));
      const r2=await call(w,'phInstructionsSave("GP042",'+JSON.stringify(Object.assign({},IGOOD,{notes:{en:'changed',ur:''},reason:'why'}))+',{now:'+nx()+',expectedRev:1})');if(!r2.ok||r2.rev!==2)throw new Error(JSON.stringify(r2));
      const a=await read('ph_article_instructions/GP042/revisions/1'),b=await read('ph_article_instructions/GP042/revisions/2');
      if(!a||!b||a.notes.en!=='n'||b.notes.en!=='changed'||b.reason!=='why')throw new Error('revision snapshots wrong');});
  await t('Kashif (uzaib), Raees, Umair, Arfat, QA and signed-out cannot create instructions',async()=>{await reset();
    for(const w of [UZAIB,RAEES,UMAIR,ARFAT,QA])await assertFails(setDoc(doc(as(w),'ph_article_instructions','GP042'),iDoc(w)));
    await assertFails(setDoc(doc(as('anon'),'ph_article_instructions','GP042'),iDoc(AFNAN)));});
  await t('a manager create is bound to the code, rev 1, the caller and the key list',async()=>{await reset();
    for(const over of [{rev:2},{code:'GP099'},{createdBy:'ammar'},{updatedBy:'ammar'},{extra:1},{notes:'text'},{notes:{en:'x',ur:'',zz:'1'}},{createdAt:'now'},{reason:'x'.repeat(301)},
        {placements:Array.from({length:13},()=>({en:'p'}))},{pantones:Array.from({length:17},()=>({code:'1'}))},{embroidery:Array.from({length:17},()=>({code:'1'}))},{notes:{en:'y'.repeat(1001),ur:''}}])
      await assertFails(setDoc(doc(as(AFNAN),'ph_article_instructions','GP042'),iDoc(AFNAN,over)));
    await assertFails(setDoc(doc(as(AFNAN),'ph_article_instructions','gp 042'),iDoc(AFNAN,{code:'gp 042'})));
    await assertSucceeds(setDoc(doc(as(AFNAN),'ph_article_instructions','GP042'),iDoc(AFNAN)));});
  await t('update: rev must be +1, only the mutable keys, and a reason is required (stale or skipped revisions refused)',async()=>{await reset();
    await seed('ph_article_instructions/GP042',iDoc(AFNAN));
    const p={placements:[],pantones:[],embroidery:[],notes:{en:'z',ur:''},reason:'why',updatedAt:NOW+1,updatedBy:'afnan'};
    await assertFails(updateDoc(doc(as(AFNAN),'ph_article_instructions','GP042'),Object.assign({rev:3},p)));
    await assertFails(updateDoc(doc(as(AFNAN),'ph_article_instructions','GP042'),Object.assign({rev:1},p)));
    await assertFails(updateDoc(doc(as(AFNAN),'ph_article_instructions','GP042'),Object.assign({rev:2},p,{reason:''})));
    for(const patch of [{code:'GP099'},{createdAt:1},{createdBy:'ammar'}])await assertFails(updateDoc(doc(as(AFNAN),'ph_article_instructions','GP042'),Object.assign({rev:2},p,patch)));
    await assertFails(updateDoc(doc(as(UZAIB),'ph_article_instructions','GP042'),Object.assign({rev:2},p,{updatedBy:'uzaib'})));
    await assertSucceeds(updateDoc(doc(as(MUSTAFA),'ph_article_instructions','GP042'),Object.assign({rev:2},p,{updatedBy:'mustafa'})));});
  await t('nothing in the collection or its revisions can be deleted',async()=>{await reset();await seed('ph_article_instructions/GP042',iDoc(AFNAN));await seed('ph_article_instructions/GP042/revisions/1',iRev(AFNAN));
    for(const w of [AFNAN,AMMAR,MUSTAFA]){await assertFails(deleteDoc(doc(as(w),'ph_article_instructions','GP042')));await assertFails(deleteDoc(doc(as(w),'ph_article_instructions','GP042','revisions','1')));}});
  await t('a revision row: its id must equal its rev, the parent must be at that rev in the same commit, and it can never be changed',async()=>{await reset();
    await assertSucceeds(iBatch(AFNAN,iDoc(AFNAN),iRev(AFNAN)));
    await reset();await assertFails(iBatch(AFNAN,iDoc(AFNAN),iRev(AFNAN),'7'));                       // id != rev
    await reset();await assertFails(setDoc(doc(as(AFNAN),'ph_article_instructions','GP042','revisions','1'),iRev(AFNAN)));   // no parent in the commit
    await reset();await assertFails(iBatch(AFNAN,iDoc(AFNAN),iRev(AFNAN,{rev:2}),'2'));                // parent is rev 1
    await reset();await assertFails(iBatch(AFNAN,iDoc(AFNAN),iRev(AFNAN,{extra:1})));
    await reset();await assertFails(iBatch(AFNAN,iDoc(AFNAN),iRev(AFNAN,{by:'ammar'})));
    await reset();await assertFails(iBatch(AFNAN,iDoc(AFNAN),iRev(AFNAN,{code:'GP099'})));
    await reset();await seed('ph_article_instructions/GP042',iDoc(AFNAN));await seed('ph_article_instructions/GP042/revisions/1',iRev(AFNAN));
    await assertFails(updateDoc(doc(as(AFNAN),'ph_article_instructions','GP042','revisions','1'),{reason:'rewritten'}));
    await assertFails(setDoc(doc(as(AFNAN),'ph_article_instructions','GP042','revisions','1'),iRev(AFNAN,{reason:'overwritten'})));
    await assertFails(setDoc(doc(as(UZAIB),'ph_article_instructions','GP042','revisions','2'),iRev(UZAIB,{rev:2})));});
  await t('everyone signed in reads instructions and their revisions (Kashif, Raees, Umair); QA reads, QA cannot write; signed-out reads nothing',async()=>{await reset();
    await seed('ph_article_instructions/GP042',iDoc(AFNAN));await seed('ph_article_instructions/GP042/revisions/1',iRev(AFNAN));
    for(const w of [UZAIB,RAEES,UMAIR,QA]){await assertSucceeds(getDoc(doc(as(w),'ph_article_instructions','GP042')));await assertSucceeds(getDocs(collection(as(w),'ph_article_instructions')));await assertSucceeds(getDoc(doc(as(w),'ph_article_instructions','GP042','revisions','1')));}
    await assertFails(getDoc(doc(as('anon'),'ph_article_instructions','GP042')));await assertFails(getDoc(doc(as('anon'),'ph_article_instructions','GP042','revisions','1')));
    await assertFails(setDoc(doc(as(QA),'ph_article_instructions','GP043'),iDoc(QA,{code:'GP043'})));});


  /* ═══ po_marks (WP2: manager marks + comments on a PO) ═══ */
  console.log('po_marks');
  const MID='PO-001';
  const mDoc=(w,over)=>Object.assign({poId:MID,rev:1,marks:{priority:'urgent'},noteCount:0,lastNote:'',lastNoteBy:'',lastNoteAt:0,createdAt:NOW,createdBy:w.u,updatedAt:NOW,updatedBy:w.u,updatedByName:w.name},over||{});
  const nId=(n)=>String(NOW+n)+'-ab12';
  const nDoc=(w,over)=>Object.assign({poId:MID,seq:1,at:NOW,by:w.u,byName:w.name,text:'Push this one'},over||{});
  const mBatch=(w,parentOver,noteOver,id)=>{const d=as(w),b=writeBatch(d);b.set(doc(d,'po_marks',MID),mDoc(w,Object.assign({noteCount:1,lastNote:'Push this one',lastNoteBy:w.name,lastNoteAt:NOW},parentOver||{})));b.set(doc(d,'po_marks',MID,'notes',id||nId(1)),nDoc(w,noteOver));return b.commit();};
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t(w.u+' saves marks with the app\'s own writer (only po_marks is written)',async()=>{await reset();await seedPo();
      const r=await call(w,'phMarksSave("'+MID+'",{priority:"urgent",hold:{reason:"waiting for the rib"},highlight:"amber",label:"Eid drop"},{now:'+nx()+'})');if(!r.ok)throw new Error('writer: '+JSON.stringify(r));
      const d=await read('po_marks/'+MID);if(!d||d.rev!==1||d.createdBy!==w.u||d.marks.highlight!=='amber')throw new Error('stored marks wrong');
      const p=await read('pos/'+MID);if(JSON.stringify(p)!==JSON.stringify({id:MID,qty:100,code:'GST073'}))throw new Error('the pos document changed');});
  for(const w of [UZAIB,RAEES,UMAIR,ARFAT,QA,'anon'])
    await t((w.u||'signed-out')+' (the cutting floor and everyone else) cannot create a mark',async()=>{await reset();await seedPo();await assertFails(setDoc(doc(as(w),'po_marks',MID),mDoc(w.u?w:AFNAN)));});
  await t('KASHIF (uzaib): the app\'s own writers refuse him before any round trip, nothing is written',async()=>{await reset();await seedPo();
    const r=await call(UZAIB,'phMarksSave("'+MID+'",{priority:"urgent"},{now:'+nx()+'})');const c=await call(UZAIB,'phMarkComment("'+MID+'","hi",{now:'+nx()+'})');
    if(r.ok||r.code!=='forbidden'||c.ok||c.code!=='forbidden')throw new Error('expected forbidden');if(await read('po_marks/'+MID))throw new Error('something was written');});
  await t('KASHIF cannot edit or remove an existing mark, nor add or touch a comment (raw)',async()=>{await reset();await seedPo();await seed('po_marks/'+MID,mDoc(AFNAN));await seed('po_marks/'+MID+'/notes/'+nId(1),nDoc(AFNAN));
    await assertFails(updateDoc(doc(as(UZAIB),'po_marks',MID),{marks:{priority:'high'},rev:2,updatedAt:NOW+1,updatedBy:'uzaib',updatedByName:'Uzaib'}));
    await assertFails(updateDoc(doc(as(UZAIB),'po_marks',MID),{marks:{},rev:2,updatedAt:NOW+1,updatedBy:'afnan',updatedByName:'Afnan'}));
    await assertFails(deleteDoc(doc(as(UZAIB),'po_marks',MID)));
    await assertFails(setDoc(doc(as(UZAIB),'po_marks',MID,'notes',nId(2)),nDoc(UZAIB,{seq:2})));
    await assertFails(updateDoc(doc(as(UZAIB),'po_marks',MID,'notes',nId(1)),{text:'edited'}));
    await assertFails(deleteDoc(doc(as(UZAIB),'po_marks',MID,'notes',nId(1))));
    await assertFails(mBatch(UZAIB,{rev:2},{seq:1},nId(3)));
    await reset();await seedPo();await seed('po_marks/'+MID,mDoc(AFNAN,{noteCount:1,lastNote:'x',lastNoteBy:'Afnan',lastNoteAt:NOW}));
    await assertFails(setDoc(doc(as(UZAIB),'po_marks',MID,'notes',nId(5)),nDoc(UZAIB,{seq:1})));    // the parent already says 1, so only the caller check stops him
    await assertSucceeds(setDoc(doc(as(AFNAN),'po_marks',MID,'notes',nId(5)),nDoc(AFNAN,{seq:1})));});
  await t('everyone signed in SEES marks and comments (Kashif, Raees, Umair); QA reads; signed-out does not',async()=>{await reset();await seedPo();await seed('po_marks/'+MID,mDoc(AFNAN));await seed('po_marks/'+MID+'/notes/'+nId(1),nDoc(AFNAN));
    for(const w of [UZAIB,RAEES,UMAIR,QA]){await assertSucceeds(getDoc(doc(as(w),'po_marks',MID)));await assertSucceeds(getDocs(query(collection(as(w),'po_marks'),limit(5))));await assertSucceeds(getDocs(collection(as(w),'po_marks',MID,'notes')));}
    await assertFails(getDoc(doc(as('anon'),'po_marks',MID)));await assertFails(getDocs(collection(as('anon'),'po_marks',MID,'notes')));});
  await t('create: a PO that does not exist, or a bad id, is refused',async()=>{await reset();await seedPo();
    await assertFails(setDoc(doc(as(AFNAN),'po_marks','PO-777'),mDoc(AFNAN,{poId:'PO-777'})));
    await assertFails(setDoc(doc(as(AFNAN),'po_marks','po-001'),mDoc(AFNAN,{poId:'po-001'})));
    await assertSucceeds(setDoc(doc(as(AFNAN),'po_marks',MID),mDoc(AFNAN)));});
  await t('create: shape - priority, hold, highlight (palette), label length, extra keys, rev, ids, names, clock',async()=>{await reset();await seedPo();
    const bad=[{marks:{priority:'normal'}},{marks:{priority:'critical'}},{marks:{hold:{reason:''}}},{marks:{hold:{reason:'  '}}},{marks:{hold:{why:'x'}}},{marks:{hold:true}},{marks:{highlight:'pink'}},{marks:{highlight:'#fff'}},{marks:{label:'x'.repeat(61)}},{marks:{label:''}},{marks:{note:'x'}},{marks:'text'},{marks:{label:'a'},extra:1},{rev:2},{poId:'PO-002'},{createdBy:'ammar'},{updatedBy:'ammar'},{noteCount:2},{noteCount:-1},{noteCount:'1'},{createdAt:NOW+3*86400000},{updatedAt:NOW-3*86400000},{updatedAt:NOW+0.5},{updatedAt:'now'},{updatedByName:'x'.repeat(61)},{lastNote:'x'.repeat(141)}];
    for(const over of bad)await assertFails(setDoc(doc(as(AFNAN),'po_marks',MID),mDoc(AFNAN,over)));
    for(const over of [{marks:{}},{marks:{priority:'high'}},{marks:{hold:{reason:'x'.repeat(200)},label:'x'.repeat(60)}},{marks:{highlight:'teal'}}]){await reset();await seedPo();await assertSucceeds(setDoc(doc(as(AFNAN),'po_marks',MID),mDoc(AFNAN,over)));}});
  await t('update: rev + 1 only; createdBy / createdAt / poId cannot change; the marks stay inside the allow-lists',async()=>{await reset();await seedPo();await seed('po_marks/'+MID,mDoc(AFNAN));
    const ok={marks:{priority:'high'},rev:2,updatedAt:NOW+1,updatedBy:'mustafa',updatedByName:'Mustafa'};
    await assertFails(updateDoc(doc(as(MUSTAFA),'po_marks',MID),Object.assign({},ok,{rev:3})));
    await assertFails(updateDoc(doc(as(MUSTAFA),'po_marks',MID),Object.assign({},ok,{rev:1})));
    for(const patch of [{createdBy:'mustafa'},{createdAt:1},{poId:'PO-002'},{extra:1},{updatedBy:'afnan'},{marks:{highlight:'pink'}},{marks:{priority:'normal'}},{noteCount:5},{updatedAt:NOW-3*86400000}])
      await assertFails(updateDoc(doc(as(MUSTAFA),'po_marks',MID),Object.assign({},ok,patch)));
    await assertSucceeds(updateDoc(doc(as(MUSTAFA),'po_marks',MID),ok));});
  await t('update with the app\'s writer: a stale revision is refused by the writer; a different manager edits fine',async()=>{await reset();await seedPo();await seed('po_marks/'+MID,mDoc(AFNAN));
    const ok=await call(AMMAR,'phMarksSave("'+MID+'",{priority:"high"},{now:'+nx()+',expectedRev:1})');if(!ok.ok||ok.rev!==2)throw new Error('edit: '+JSON.stringify(ok));
    const st=await call(AFNAN,'phMarksSave("'+MID+'",{priority:"urgent"},{now:'+nx()+',expectedRev:1})');if(st.ok||st.code!=='stale')throw new Error('expected stale, got '+JSON.stringify(st));});
  await t('a marks edit made long after the last comment still lands (the old lastNoteAt is not re-judged)',async()=>{await reset();await seedPo();
    await seed('po_marks/'+MID,mDoc(AFNAN,{noteCount:1,lastNote:'old',lastNoteBy:'Afnan',lastNoteAt:NOW-30*86400000}));
    await assertSucceeds(updateDoc(doc(as(AFNAN),'po_marks',MID),{marks:{priority:'high'},rev:2,updatedAt:NOW+1,updatedBy:'afnan',updatedByName:'Afnan'}));});
  await t('a mark is never deletable, by anyone',async()=>{await reset();await seedPo();await seed('po_marks/'+MID,mDoc(AFNAN));
    for(const w of [AFNAN,AMMAR,MUSTAFA,UZAIB,QA])await assertFails(deleteDoc(doc(as(w),'po_marks',MID)));});
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t(w.u+' comments with the app\'s own writer: parent created, counter and note in one commit',async()=>{await reset();await seedPo();
      const r=await call(w,'phMarkComment("'+MID+'","Please push this one",{now:'+nx()+',rand:"ab12"})');if(!r.ok||r.seq!==1)throw new Error('writer: '+JSON.stringify(r));
      const r2=await call(w,'phMarkComment("'+MID+'","And again",{now:'+nx()+',rand:"cd34"})');if(!r2.ok||r2.seq!==2)throw new Error('second: '+JSON.stringify(r2));
      const d=await read('po_marks/'+MID);if(d.noteCount!==2||d.rev!==2||d.lastNote!=='And again')throw new Error('parent wrong '+JSON.stringify(d));
      const th=await call(w,'phMarkNotesOf("'+MID+'")');if(!th.ok||th.rows.length!==2)throw new Error('thread');});
  await t('comments are APPEND-ONLY: no manager can edit or delete a note (raw)',async()=>{await reset();await seedPo();await seed('po_marks/'+MID,mDoc(AFNAN,{noteCount:1,lastNote:'Push',lastNoteBy:'Afnan',lastNoteAt:NOW}));await seed('po_marks/'+MID+'/notes/'+nId(1),nDoc(AFNAN));
    for(const w of [AFNAN,AMMAR,MUSTAFA]){
      await assertFails(updateDoc(doc(as(w),'po_marks',MID,'notes',nId(1)),{text:'rewritten'}));
      await assertFails(setDoc(doc(as(w),'po_marks',MID,'notes',nId(1)),nDoc(w,{text:'overwritten'})));
      await assertFails(deleteDoc(doc(as(w),'po_marks',MID,'notes',nId(1))));}});
  await t('a note: id pattern, keys, caller, text length, clock, and its seq must equal the parent count after the commit',async()=>{
    await reset();await seedPo();await assertSucceeds(mBatch(AFNAN,{}, {}));
    const fresh=async()=>{await reset();await seedPo();};
    await fresh();await assertFails(mBatch(AFNAN,{},{},'not-an-id'));
    await fresh();await assertFails(mBatch(AFNAN,{},{extra:1}));
    await fresh();await assertFails(mBatch(AFNAN,{},{by:'ammar'}));
    await fresh();await assertFails(mBatch(AFNAN,{},{text:''}));
    await fresh();await assertFails(mBatch(AFNAN,{},{text:'   '}));
    await fresh();await assertFails(mBatch(AFNAN,{},{text:'x'.repeat(501)}));
    await fresh();await assertFails(mBatch(AFNAN,{},{at:NOW-3*86400000}));
    await fresh();await assertFails(mBatch(AFNAN,{},{at:NOW+0.5}));
    await fresh();await assertFails(mBatch(AFNAN,{},{seq:5}));
    await fresh();await assertFails(mBatch(AFNAN,{},{poId:'PO-002'}));
    await fresh();await assertFails(mBatch(AFNAN,{},{byName:'x'.repeat(61)}));
    await fresh();await assertFails(setDoc(doc(as(AFNAN),'po_marks',MID,'notes',nId(1)),nDoc(AFNAN)));
    await fresh();await seed('po_marks/'+MID,mDoc(AFNAN));await assertFails(setDoc(doc(as(AFNAN),'po_marks',MID,'notes',nId(1)),nDoc(AFNAN)));
  });
  await t('a counter bump of more than one is refused',async()=>{await reset();await seedPo();await seed('po_marks/'+MID,mDoc(AFNAN));
    await assertFails(updateDoc(doc(as(AFNAN),'po_marks',MID),{noteCount:3,lastNote:'x',lastNoteBy:'Afnan',lastNoteAt:NOW,rev:2,updatedAt:NOW+1,updatedBy:'afnan',updatedByName:'Afnan'}));});


  /* ═══ QC reconciliation (QC3, 15 Oct 2026): po_qc_recon + po_qc_lots + Faizan's history rows ═══ */
  console.log('qc reconciliation (po_qc_recon, po_qc_lots, the QC floor\'s history rows)');
  const QPO='PO-001';
  const QCUT={S:20,M:40,L:40,XL:20};
  const qSeedPo=over=>seed('pos/'+QPO,Object.assign({id:QPO,qty:120,code:'GAT012',name:'Athletic Tee',poStatus:'in_production',currentStage:'qc',
    stages:{cutting:{done:true},qc:{done:false}},cutQty:QCUT,cutDate:'2026-10-01',cutAt:'2026-10-01T10:00:00.000Z',cutBy:'Uzaib',packingReceipts:[]},over||{}));
  const qLock=(w,over)=>Object.assign({sizes:QCUT,total:120,cutAt:'2026-10-01T10:00:00.000Z',cutBy:'Uzaib',lockedAt:NOW,lockedBy:w.u,source:'manual'},over||{});
  const qRec=(w,over)=>Object.assign({poId:QPO,status:'locked',rev:1,cutLock:qLock(w),lotCount:0,voidCount:0,lastLotAt:0,overrides:[],legacyIds:[],closedAt:0,closedBy:'',closedByName:'',closeVerdict:null,
    createdAt:NOW,createdBy:w.u,updatedAt:NOW,updatedBy:w.u,updatedByName:w.name},over||{});
  const qLotId=n=>QPO+'-'+String(NOW+n)+'-ab12';
  const qLot=(w,over)=>Object.assign({poId:QPO,seq:1,sizes:{S:20},total:20,day:'2026-10-02',note:'',at:NOW,by:w.u,byName:w.name,status:'live',src:'qc'},over||{});
  const qBatch=async(w,ops)=>{const d=as(w),b=writeBatch(d);ops.forEach(o=>{if(o[0]==='set')b.set(doc(d,...o[1].split('/')),o[2]);else b.update(doc(d,...o[1].split('/')),o[2]);});await b.commit();};
  const qUpd=(w,patch)=>updateDoc(doc(as(w),'po_qc_recon',QPO),Object.assign({rev:2,updatedAt:NOW+5,updatedBy:w.u,updatedByName:w.name},patch));
  const qq=x=>JSON.stringify(x);
  const qHist=async()=>{let n=[];await env.withSecurityRulesDisabled(async c=>{const sn=await getDocs(collection(c.firestore(),'pos',QPO,'history'));n=sn.docs.map(d=>d.data());});return n;};
  const qVerdict=(phase,state)=>({state:state,phase:phase,total:{cut:120,recv:119,diff:-1,allow:2,state:state},sizes:{}});
  const qOv=(w,kind,over)=>Object.assign({kind:kind,at:NOW+5,by:w.u,byName:w.name,reason:'lost in the line'},kind==='close_short'?{cause:'lost_in_line'}:{},over||{});
  // a locked reconciliation with lots already received, seeded (rules off): sizes is a list of lot size maps
  const qSeedLots=async(lots,recOver)=>{await qSeedPo();
    for(let i=0;i<lots.length;i++)await seed('po_qc_lots/'+qLotId(i+1),qLot(FAIZAN,{seq:i+1,sizes:lots[i],total:Object.values(lots[i]).reduce((a,b)=>a+b,0),at:NOW+i}));
    await seed('po_qc_recon/'+QPO,qRec(FAIZAN,Object.assign({lotCount:lots.length,lastLotAt:lots.length?NOW:0},recOver||{})));};

  for(const w of [FAIZAN,HARIS,AFNAN,MUSTAFA])
    await t(w.u+' locks the cut with the app\'s own writer: the snapshot IS the PO\'s recorded cut, a history row in the same commit',async()=>{await reset();await qSeedPo();
      const r=await call(w,'phQcLockCut("'+QPO+'",{expectedRev:0,now:'+nx()+'})');if(!r.ok)throw new Error('writer: '+qq(r));
      const d=await read('po_qc_recon/'+QPO);if(!d||d.status!=='locked'||qq(d.cutLock.sizes)!==qq(QCUT)||d.cutLock.source!=='manual'||d.cutLock.lockedBy!==w.u)throw new Error('stored '+qq(d));
      const h=await qHist();if(h.length!==1||h[0].type!=='qc_cut_locked'||h[0].by!==w.u)throw new Error('history '+qq(h));});
  await t('FAIZAN end to end with the app\'s writers: lot 1 locks the cut, lot 2, the classic packingReceipts mirror; his close is refused, a manager (Ammar) closes within 2 % and marks Final QC complete',async()=>{await reset();await qSeedPo();
    // R1 (16 Oct 2026): the classic Final QC fields need stage qc AND every bundle dispositioned (js/pos.js completeQC)
    await seed('bundles/B0001',{bundleId:'B0001',bundleNumber:1,poId:QPO,size:'M',units:60,qcStatus:'pass'});await seed('bundles/B0002',{bundleId:'B0002',bundleNumber:2,poId:QPO,size:'L',units:60,qcStatus:'fail',qcReason:'stain'});
    const a1=await call(FAIZAN,'phQcAddLot("'+QPO+'",{sizes:{S:20,M:20,L:20,XL:10},day:"2026-10-05"},{expectedRev:0,now:'+nx()+',rand:"aa11"})');if(!a1.ok||a1.seq!==1||!a1.locked)throw new Error('lot1 '+qq(a1));
    const a2=await call(FAIZAN,'phQcAddLot("'+QPO+'",{sizes:{M:19,L:20,XL:10}},{expectedRev:1,now:'+nx()+',rand:"bb22"})');if(!a2.ok||a2.seq!==2)throw new Error('lot2 '+qq(a2));
    const p=await read('pos/'+QPO);if(p.packingReceipts.length!==7||!p.packingReceipts.every(e=>e.src==='qc'))throw new Error('mirror '+qq(p.packingReceipts));
    const fc=await call(FAIZAN,'phQcClose("'+QPO+'",{expectedRev:2,now:'+nx()+'})');if(fc.ok||fc.code!=='forbidden')throw new Error('floor close '+qq(fc));   // 27 Dec 2026: only a manager closes
    const c=await call(AMMAR,'phQcClose("'+QPO+'",{expectedRev:2,now:'+nx()+'})');if(!c.ok||c.action!=='close'||c.phase!=='ready'||!c.classic||c.classic.written!==true)throw new Error('close '+qq(c));
    const d=await read('po_qc_recon/'+QPO);if(d.status!=='closed'||d.closedBy!=='ammar'||d.closeVerdict.state!=='within'||d.lotCount!==2)throw new Error('recon '+qq(d));
    const p2=await read('pos/'+QPO);if(p2.currentStage!=='completed'||p2.stages.qc.done!==true||p2.stages.qc.doneBy!=='Ammar'||p2.qcReconClosedBy!=='ammar'||p2.stages.cutting.done!==true)throw new Error('pos '+qq(p2));
    const h=await qHist();if(qq(h.map(x=>x.type).sort())!==qq(['qc_closed','qc_lot_added','qc_lot_added']))throw new Error('history '+qq(h.map(x=>x.type)));});
  await t('M2: HARIS has equal QC rights: lot 1 locks the cut, lot 2 with the app\'s writers; his close is refused, a manager (Afnan) closes within 2 %; Arfat and Uzaib are refused (raw lot create)',async()=>{await reset();await qSeedPo();
    await seed('bundles/B0001',{bundleId:'B0001',bundleNumber:1,poId:QPO,size:'M',units:60,qcStatus:'pass'});await seed('bundles/B0002',{bundleId:'B0002',bundleNumber:2,poId:QPO,size:'L',units:60,qcStatus:'fail',qcReason:'stain'});
    const a1=await call(HARIS,'phQcAddLot("'+QPO+'",{sizes:{S:20,M:20,L:20,XL:10},day:"2026-10-05"},{expectedRev:0,now:'+nx()+',rand:"aa11"})');if(!a1.ok||a1.seq!==1||!a1.locked)throw new Error('lot1 '+qq(a1));
    const a2=await call(HARIS,'phQcAddLot("'+QPO+'",{sizes:{M:19,L:20,XL:10}},{expectedRev:1,now:'+nx()+',rand:"bb22"})');if(!a2.ok||a2.seq!==2)throw new Error('lot2 '+qq(a2));
    const hc=await call(HARIS,'phQcClose("'+QPO+'",{expectedRev:2,now:'+nx()+'})');if(hc.ok||hc.code!=='forbidden')throw new Error('floor close '+qq(hc));   // 27 Dec 2026: only a manager closes
    const c=await call(AFNAN,'phQcClose("'+QPO+'",{expectedRev:2,now:'+nx()+'})');if(!c.ok||c.action!=='close')throw new Error('close '+qq(c));
    const d=await read('po_qc_recon/'+QPO);if(d.status!=='closed'||d.closedBy!=='afnan')throw new Error('recon '+qq(d));
    for(const w of [ARFAT,UZAIB]){await assertFails(setDoc(doc(as(w),'po_qc_lots',qLotId(9)),qLot(w,{seq:3})));}});
  await t('R1: a manager (Mustafa) closes a PO still at STITCHING with the app\'s writer (Faizan\'s close is refused): the reconciliation closes, the pos document keeps its stage and gets only the two additive keys',async()=>{await reset();await qSeedPo({currentStage:'stitching'});
    await seed('bundles/B0001',{bundleId:'B0001',bundleNumber:1,poId:QPO,size:'M',units:120,qcStatus:'pass'});
    const a1=await call(FAIZAN,'phQcAddLot("'+QPO+'",{sizes:{S:20,M:40,L:40,XL:20},day:"2026-10-05"},{expectedRev:0,now:'+nx()+',rand:"cc33"})');if(!a1.ok)throw new Error('lot '+qq(a1));
    const fc=await call(FAIZAN,'phQcClose("'+QPO+'",{expectedRev:1,now:'+nx()+'})');if(fc.ok||fc.code!=='forbidden')throw new Error('floor close '+qq(fc));
    const c=await call(MUSTAFA,'phQcClose("'+QPO+'",{expectedRev:1,now:'+nx()+'})');if(!c.ok||!c.classic||c.classic.written!==false||c.classic.why!=='PO is still at stitching')throw new Error('close '+qq(c));
    const d=await read('po_qc_recon/'+QPO);if(d.status!=='closed')throw new Error('recon '+qq(d));
    const p2=await read('pos/'+QPO);if(p2.currentStage!=='stitching'||p2.stages.qc.done!==false||p2.qcReconClosedBy!=='mustafa')throw new Error('pos '+qq(p2));
    const h=await qHist();const hc=h.filter(x=>x.type==='qc_closed')[0];if(!hc||hc.data.classicWritten!==false)throw new Error('history '+qq(h));});
  await t('FAIZAN cannot close a SHORT PO: the writer refuses (forbidden); a raw close without an overrides row, or with one, is refused',async()=>{await reset();await qSeedLots([{S:20,M:38,L:40,XL:20}]);
    const c=await call(FAIZAN,'phQcClose("'+QPO+'",{expectedRev:1,now:'+nx()+',reason:"lost two pieces",cause:"lost_in_line"})');if(c.ok||c.code!=='forbidden')throw new Error(qq(c));
    await assertFails(qUpd(FAIZAN,{status:'closed',closedAt:NOW+5,closedBy:'faizan',closedByName:'Faizan',closeVerdict:qVerdict('short','short')}));
    await assertFails(qUpd(FAIZAN,{status:'closed',closedAt:NOW+5,closedBy:'faizan',closedByName:'Faizan',closeVerdict:qVerdict('short','short'),overrides:[qOv(FAIZAN,'close_short')]}));
    await assertFails(qUpd(FAIZAN,{status:'closed',closedAt:NOW+5,closedBy:'faizan',closedByName:'Faizan',closeVerdict:qVerdict('receiving','short')}));
    // a forged verdict whose STATE is allowed but whose PHASE is not 'ready' (holds the phase check on its own)
    await assertFails(qUpd(FAIZAN,{status:'closed',closedAt:NOW+5,closedBy:'faizan',closedByName:'Faizan',closeVerdict:qVerdict('receiving','within')}));
    await assertFails(qUpd(FAIZAN,{status:'closed',closedAt:NOW+5,closedBy:'faizan',closedByName:'Faizan',closeVerdict:qVerdict('awaiting_qc','exact')}));
    if((await read('po_qc_recon/'+QPO)).status!=='locked')throw new Error('changed');});
  await t('MUSTAFA closes a short PO with the writer: reason + cause, an overrides row, qc_closed_short, bell rows to afnan and ammar in the same commit',async()=>{await reset();await qSeedLots([{S:20,M:38,L:40,XL:20}]);
    const c=await call(MUSTAFA,'phQcClose("'+QPO+'",{expectedRev:1,now:'+nx()+',reason:"two lost in the line",cause:"lost_in_line"})');if(!c.ok||c.action!=='close_short'||qq(c.told)!==qq(['afnan','ammar']))throw new Error(qq(c));
    const d=await read('po_qc_recon/'+QPO);if(d.status!=='closed'||d.overrides.length!==1||d.overrides[0].kind!=='close_short'||d.overrides[0].cause!=='lost_in_line')throw new Error(qq(d));
    for(const u of ['afnan','ammar']){const n=await read('hrm_notifications/po_qcclose_'+QPO+'_'+c.recon.closedAt+'_'+u);if(!n||n.forUser!==u)throw new Error('bell '+u);}
    const h=await qHist();if(!h.some(x=>x.type==='qc_closed_short'))throw new Error('history');});
  await t('CHANGE FROM THE PLAN: a manager closes a PO that is still RECEIVING (writer, reason + cause); the floor cannot',async()=>{await reset();await qSeedLots([{S:20,M:40,L:40}]);
    const f=await call(FAIZAN,'phQcClose("'+QPO+'",{expectedRev:1,now:'+nx()+',reason:"twenty lost",cause:"lost_in_line"})');if(f.ok||f.code!=='forbidden')throw new Error('floor '+qq(f));
    const c=await call(AFNAN,'phQcClose("'+QPO+'",{expectedRev:1,now:'+nx()+',reason:"XL never came back",cause:"lost_in_line"})');if(!c.ok||c.phase!=='receiving'||c.action!=='close_short')throw new Error(qq(c));
    if((await read('po_qc_recon/'+QPO)).closeVerdict.phase!=='receiving')throw new Error('stored');});
  await t('a raw manager close_short needs a reason of 5+, a cause on the list, and the row in the caller\'s name; a phase-ready close cannot carry it',async()=>{await reset();await qSeedLots([{S:20,M:38,L:40,XL:20}]);
    const base={status:'closed',closedAt:NOW+5,closedBy:'mustafa',closedByName:'Mustafa',closeVerdict:qVerdict('short','short')};
    for(const ov of [{reason:'abc'},{cause:'stolen'},{by:'afnan'},{kind:'relock'},{extra:1}])await assertFails(qUpd(MUSTAFA,Object.assign({},base,{overrides:[qOv(MUSTAFA,'close_short',ov)]})));
    await assertFails(qUpd(MUSTAFA,Object.assign({},base,{closedBy:'afnan'})));
    await assertFails(qUpd(MUSTAFA,Object.assign({},base,{closeVerdict:qVerdict('ready','within'),overrides:[qOv(MUSTAFA,'close_short')]})));   // an override on a phase-ready close
    await assertSucceeds(qUpd(MUSTAFA,Object.assign({},base,{overrides:[qOv(MUSTAFA,'close_short')]})));});
  await t('a plain close needs the verdict phase ready and an allowed state (raw), by a MANAGER only (27 Dec 2026); Faizan, Haris, Shahmeer, Kashif, Raees, Arfat, QA cannot',async()=>{await reset();await qSeedLots([{S:20,M:39,L:40,XL:20}]);
    const base={status:'closed',closedAt:NOW+5,closedByName:'X'};
    for(const m of [AFNAN,AMMAR,MUSTAFA]){   // a bad verdict is refused even for a manager
      await assertFails(qUpd(m,Object.assign({},base,{closedBy:m.u,closeVerdict:qVerdict('ready','short')})));
      await assertFails(qUpd(m,Object.assign({},base,{closedBy:m.u,closeVerdict:'within'})));}
    await assertFails(qUpd(FAIZAN,Object.assign({},base,{closedBy:'faizan',closeVerdict:qVerdict('ready','short')})));
    await assertFails(qUpd(FAIZAN,Object.assign({},base,{closedBy:'faizan',closeVerdict:'within'})));
    for(const w of [FAIZAN,HARIS,SHAHMEER,UZAIB,RAEES,ARFAT,QA])await assertFails(qUpd(w,Object.assign({},base,{closedBy:w.u,closeVerdict:qVerdict('ready','within')})));
    for(const m of [AFNAN,AMMAR,MUSTAFA]){await reset();await qSeedLots([{S:20,M:39,L:40,XL:20}]);   // each manager, on a fresh open recon
      await assertSucceeds(qUpd(m,Object.assign({},base,{closedBy:m.u,closeVerdict:qVerdict('ready','within')})));}});
  await t('27 Dec 2026: the app\'s plain close writer (phQcClose) is refused for Faizan, Haris and Shahmeer (forbidden, nothing written) and allowed for Afnan, Ammar and Mustafa (ammar included)',async()=>{
    for(const w of [FAIZAN,HARIS,SHAHMEER]){await reset();await qSeedLots([{S:20,M:40,L:40,XL:20}]);
      const c=await call(w,'phQcClose("'+QPO+'",{expectedRev:1,now:'+nx()+'})');if(c.ok||c.code!=='forbidden'||!/Only a manager/.test(c.error))throw new Error(w.u+' '+qq(c));
      const d=await read('po_qc_recon/'+QPO);if(d.status==='closed')throw new Error(w.u+' closed '+qq(d));}
    for(const m of [AFNAN,AMMAR,MUSTAFA]){await reset();await qSeedLots([{S:20,M:40,L:40,XL:20}]);
      const c=await call(m,'phQcClose("'+QPO+'",{expectedRev:1,now:'+nx()+'})');if(!c.ok||c.action!=='close')throw new Error(m.u+' '+qq(c));
      const d=await read('po_qc_recon/'+QPO);if(d.status!=='closed'||d.closedBy!==m.u)throw new Error(m.u+' recon '+qq(d));}});
  await t('closed is terminal but for an owner\'s reopen: closed -> locked / closed -> closed / any edit refused for everyone (raw)',async()=>{await reset();await qSeedLots([{S:20,M:40,L:40,XL:20}],{status:'closed',closedAt:NOW,closedBy:'faizan',closedByName:'Faizan',closeVerdict:qVerdict('ready','exact')});
    for(const w of [FAIZAN,MUSTAFA,AFNAN]){
      await assertFails(qUpd(w,{status:'locked'}));
      await assertFails(qUpd(w,{lotCount:2,lastLotAt:NOW+5}));
      await assertFails(qUpd(w,{voidCount:1}));
      await assertFails(qUpd(w,{status:'closed',closedAt:NOW+6,closedBy:w.u,closedByName:w.name,closeVerdict:qVerdict('ready','exact')}));}});
  await t('reopen: an OWNER with the writer (an overrides row, qc_reopened, the pos document untouched); Mustafa and Faizan cannot (raw)',async()=>{await reset();await qSeedLots([{S:20,M:40,L:40,XL:20}],{status:'closed',closedAt:NOW,closedBy:'faizan',closedByName:'Faizan',closeVerdict:qVerdict('ready','exact')});
    for(const w of [MUSTAFA,FAIZAN])await assertFails(qUpd(w,{status:'reopened',overrides:[qOv(w,'reopen')]}));
    await qSeedLots([{S:20,M:40,L:40,XL:20}],{status:'closed',closedAt:NOW,closedBy:'mustafa',closedByName:'Mustafa',closeVerdict:qVerdict('short','short'),overrides:[qOv(MUSTAFA,'close_short')],rev:2});
    await assertFails(updateDoc(doc(as(AFNAN),'po_qc_recon',QPO),{status:'reopened',overrides:[qOv(MUSTAFA,'close_short',{reason:'rewritten reason'}),qOv(AFNAN,'reopen')],rev:3,updatedAt:NOW+5,updatedBy:'afnan',updatedByName:'Afnan'}));   // an older row rewritten
    await assertFails(updateDoc(doc(as(AFNAN),'po_qc_recon',QPO),{status:'reopened',overrides:[qOv(AFNAN,'reopen')],rev:3,updatedAt:NOW+5,updatedBy:'afnan',updatedByName:'Afnan'}));   // the older row dropped
    await assertSucceeds(updateDoc(doc(as(AFNAN),'po_qc_recon',QPO),{status:'reopened',overrides:[qOv(MUSTAFA,'close_short'),qOv(AFNAN,'reopen')],rev:3,updatedAt:NOW+5,updatedBy:'afnan',updatedByName:'Afnan'}));
    await reset();await qSeedLots([{S:20,M:40,L:40,XL:20}],{status:'closed',closedAt:NOW,closedBy:'faizan',closedByName:'Faizan',closeVerdict:qVerdict('ready','exact')});
    const before=await read('pos/'+QPO);
    const r=await call(AMMAR,'phQcReopen("'+QPO+'",{expectedRev:1,now:'+nx()+',reason:"recount asked for"})');if(!r.ok)throw new Error(qq(r));
    const d=await read('po_qc_recon/'+QPO);if(d.status!=='reopened'||d.overrides[0].kind!=='reopen')throw new Error(qq(d));
    if(qq(await read('pos/'+QPO))!==qq(before))throw new Error('pos changed');
    const m=await call(MUSTAFA,'phQcReopen("'+QPO+'",{expectedRev:2,now:'+nx()+',reason:"again again"})');if(m.ok||m.code!=='forbidden')throw new Error('mustafa '+qq(m));});
  // QC7 (15 Oct 2026): the whole reopen path through the app's own writers, as the dialogs drive it: a short close by Mustafa, an owner
  // reopens, Faizan receives the missing pieces as another lot, a manager (Ammar) closes it again (ready; Faizan's close is refused). Both closes stay; the reopen kept the pos
  // document untouched; the second close writes pos (qcReconClosedAt) and a pos history row in the same commit.
  await t('QC7: closed short -> reopened by an owner -> another lot -> closed again, every step with the app\'s own writers',async()=>{await reset();
    await qSeedLots([{S:20,M:40,L:40,XL:18}]);
    const c1=await call(MUSTAFA,'phQcClose("'+QPO+'",{expectedRev:1,now:'+nx()+',reason:"two XL lost in the line",cause:"lost_in_line"})');if(!c1.ok||c1.action!=='close_short')throw new Error('close1 '+qq(c1));
    const posAfter1=await read('pos/'+QPO);
    const r=await call(AFNAN,'phQcReopen("'+QPO+'",{expectedRev:2,now:'+nx()+',reason:"two XL found in the store"})');if(!r.ok)throw new Error('reopen '+qq(r));
    if(qq(await read('pos/'+QPO))!==qq(posAfter1))throw new Error('the reopen changed pos');
    const a=await call(FAIZAN,'phQcAddLot("'+QPO+'",{sizes:{XL:2},day:"2026-10-06"},{expectedRev:3,now:'+nx()+',rand:"cc33"})');if(!a.ok||a.seq!==2)throw new Error('lot '+qq(a));
    const f2=await call(FAIZAN,'phQcClose("'+QPO+'",{expectedRev:4,now:'+nx()+'})');if(f2.ok||f2.code!=='forbidden')throw new Error('floor close2 '+qq(f2));
    const c2=await call(AMMAR,'phQcClose("'+QPO+'",{expectedRev:4,now:'+nx()+'})');if(!c2.ok||c2.action!=='close'||c2.phase!=='ready')throw new Error('close2 '+qq(c2));
    const d=await read('po_qc_recon/'+QPO);if(d.status!=='closed'||qq(d.overrides.map(o=>o.kind))!==qq(['close_short','reopen']))throw new Error('recon '+qq(d));
    const h=(await qHist()).map(x=>x.type);if(h.filter(x=>x==='qc_closed_short').length!==1||h.filter(x=>x==='qc_closed').length!==1||h.indexOf('qc_closed_short')>h.indexOf('qc_closed'))throw new Error('history '+qq(h));
    const p2=await read('pos/'+QPO);if(!p2.qcReconClosedAt||p2.qcReconClosedBy!=='ammar')throw new Error('pos '+qq(p2));});
  await t('relock: an OWNER with the writer only when the PO\'s cut was corrected; the new snapshot equals it; Mustafa and Faizan cannot; an unchanged cut is refused',async()=>{await reset();await qSeedLots([{S:20}]);
    const same=await call(AFNAN,'phQcRelock("'+QPO+'",{expectedRev:1,now:'+nx()+',reason:"just checking"})');if(same.ok||same.code!=='refused')throw new Error('same '+qq(same));
    await assertFails(qUpd(AFNAN,{cutLock:qLock(AFNAN,{source:'relock',lockedAt:NOW+5}),overrides:[qOv(AFNAN,'relock')]}));    // equal to the old lock
    const NEW={S:20,M:42,L:40,XL:20};
    await qSeedPo({cutQty:NEW});
    for(const w of [MUSTAFA,FAIZAN])await assertFails(qUpd(w,{cutLock:qLock(w,{sizes:NEW,total:122,source:'relock',lockedAt:NOW+5}),overrides:[qOv(w,'relock')]}));
    await assertFails(qUpd(AFNAN,{cutLock:qLock(AFNAN,{sizes:{S:20,M:41,L:40,XL:20},total:121,source:'relock',lockedAt:NOW+5}),overrides:[qOv(AFNAN,'relock')]}));   // not the PO's cut
    await assertFails(qUpd(AFNAN,{cutLock:qLock(AFNAN,{sizes:NEW,total:122,source:'relock',lockedAt:NOW+5})}));   // no overrides row
    const r=await call(AFNAN,'phQcRelock("'+QPO+'",{expectedRev:1,now:'+nx()+',reason:"M recounted at cutting"})');if(!r.ok||qq(r.told)!==qq(['ammar','mustafa']))throw new Error(qq(r));
    const d=await read('po_qc_recon/'+QPO);if(qq(d.cutLock.sizes)!==qq(NEW)||d.overrides[0].kind!=='relock'||qq(d.overrides[0].before)!==qq(QCUT))throw new Error(qq(d));});
  await t('the lock must be the PO\'s recorded cut, with cutting done, for a PO that exists (raw creates)',async()=>{await reset();await qSeedPo();
    await assertFails(setDoc(doc(as(FAIZAN),'po_qc_recon',QPO),qRec(FAIZAN,{cutLock:qLock(FAIZAN,{sizes:{S:20,M:40,L:40,XL:21},total:121})})));
    await assertFails(setDoc(doc(as(FAIZAN),'po_qc_recon','PO-777'),qRec(FAIZAN,{poId:'PO-777'})));
    for(const over of [{rev:2},{status:'closed'},{voidCount:1},{lotCount:2},{overrides:[qOv(FAIZAN,'relock')]},{closeVerdict:{}},{createdBy:'afnan'},{updatedBy:'afnan'},{extra:1},{legacyIds:['x']},{cutLock:qLock(FAIZAN,{source:'relock'})},{cutLock:qLock(FAIZAN,{lockedBy:'afnan'})},{updatedAt:NOW-3*86400000}])
      await assertFails(setDoc(doc(as(FAIZAN),'po_qc_recon',QPO),qRec(FAIZAN,over)));
    await assertFails(setDoc(doc(as(FAIZAN),'po_qc_recon','po-001'),qRec(FAIZAN,{poId:'po-001'})));
    await reset();await qSeedPo({stages:{cutting:{done:false}}});
    await assertFails(setDoc(doc(as(FAIZAN),'po_qc_recon',QPO),qRec(FAIZAN)));
    await reset();await qSeedPo();
    await assertSucceeds(setDoc(doc(as(FAIZAN),'po_qc_recon',QPO),qRec(FAIZAN)));});
  await t('Kashif (uzaib), Raees, Umair, Arfat, QA and signed-out cannot lock, receive or void; the writers refuse them before any round trip',async()=>{await reset();await qSeedPo();
    for(const w of [UZAIB,RAEES,UMAIR,ARFAT,QA])await assertFails(setDoc(doc(as(w),'po_qc_recon',QPO),qRec(w)));
    await assertFails(setDoc(doc(as('anon'),'po_qc_recon',QPO),qRec(FAIZAN)));
    for(const w of [UZAIB,RAEES,ARFAT]){const r=await call(w,'phQcAddLot("'+QPO+'",{sizes:{S:1}},{expectedRev:0,now:'+nx()+'})');if(r.ok||r.code!=='forbidden')throw new Error(w.u+' '+qq(r));}
    if(await read('po_qc_recon/'+QPO))throw new Error('something was written');
    await qSeedLots([{S:20}]);
    for(const w of [UZAIB,RAEES,UMAIR,ARFAT,QA])await assertFails(qBatch(w,[['set','po_qc_lots/'+qLotId(9),qLot(w,{seq:2,at:NOW})],['update','po_qc_recon/'+QPO,{lotCount:2,lastLotAt:NOW+5,rev:2,updatedAt:NOW+5,updatedBy:w.u,updatedByName:'x'}]]));
    await assertFails(setDoc(doc(as('anon'),'po_qc_lots',qLotId(9)),qLot(FAIZAN,{seq:2})));
    await assertFails(updateDoc(doc(as('anon'),'po_qc_recon',QPO),{lotCount:2,lastLotAt:NOW+5,rev:2,updatedAt:NOW+5,updatedBy:'faizan',updatedByName:'x'}));});
  await t('everyone signed in reads the reconciliations and the lots (Kashif, Raees, Umair); QA reads (get + list); signed-out reads nothing',async()=>{await reset();await qSeedLots([{S:20}]);
    for(const w of [UZAIB,RAEES,UMAIR,QA]){await assertSucceeds(getDoc(doc(as(w),'po_qc_recon',QPO)));await assertSucceeds(getDocs(query(collection(as(w),'po_qc_recon'),limit(5))));
      await assertSucceeds(getDoc(doc(as(w),'po_qc_lots',qLotId(1))));await assertSucceeds(getDocs(query(collection(as(w),'po_qc_lots'),where('poId','==',QPO),limit(5))));}
    await assertFails(getDoc(doc(as('anon'),'po_qc_recon',QPO)));await assertFails(getDoc(doc(as('anon'),'po_qc_lots',qLotId(1))));});
  await t('a lot: seq bound to lotCount, the reconciliation written in the same commit (rev + 1), the id bound to its PO, the shape',async()=>{
    const ok=()=>[['set','po_qc_lots/'+qLotId(2),qLot(FAIZAN,{seq:2,at:NOW+2})],['update','po_qc_recon/'+QPO,{lotCount:2,lastLotAt:NOW+5,rev:2,updatedAt:NOW+5,updatedBy:'faizan',updatedByName:'Faizan'}]];
    await reset();await qSeedLots([{S:20}]);await assertSucceeds(qBatch(FAIZAN,ok()));
    await reset();await qSeedLots([{S:20}]);await assertFails(qBatch(FAIZAN,[['set','po_qc_lots/'+qLotId(2),qLot(FAIZAN,{seq:3})],ok()[1]]));          // seq != lotCount
    await reset();await qSeedLots([{S:20}]);await assertFails(setDoc(doc(as(FAIZAN),'po_qc_lots',qLotId(2)),qLot(FAIZAN,{seq:1})));                     // the recon untouched (its lotCount is already 1)
    await reset();await qSeedLots([{S:20}]);await assertFails(qBatch(FAIZAN,[['set','po_qc_lots/PO-002-'+String(NOW+2)+'-ab12',qLot(FAIZAN,{seq:2})],ok()[1]]));   // id of another PO
    await reset();await qSeedLots([{S:20}]);await assertFails(qBatch(FAIZAN,[['set','po_qc_lots/'+QPO+'-123-ab12',qLot(FAIZAN,{seq:2})],ok()[1]]));         // bad id
    for(const over of [{status:'void'},{src:'legacy'},{sizes:{}},{sizes:'S20'},{total:0},{total:1.5},{day:'2 Oct'},{note:'x'.repeat(201)},{by:'afnan'},{at:NOW-3*86400000},{extra:1},{seq:0}]){
      await reset();await qSeedLots([{S:20}]);await assertFails(qBatch(FAIZAN,[['set','po_qc_lots/'+qLotId(2),qLot(FAIZAN,Object.assign({seq:2},over))],ok()[1]]));}
    await reset();await qSeedLots([{S:20}],{status:'closed',closedAt:NOW,closedBy:'faizan',closedByName:'Faizan',closeVerdict:qVerdict('ready','exact')});
    await assertFails(qBatch(FAIZAN,ok()));                                                                                                          // not on a closed reconciliation
    await reset();await qSeedLots([{S:20}]);await assertFails(qUpd(FAIZAN,{lotCount:3,lastLotAt:NOW+5}));                                             // +2
    await reset();await qSeedLots([{S:20}]);await assertFails(qUpd(FAIZAN,{lotCount:2,lastLotAt:NOW+5,cutLock:qLock(FAIZAN,{cutBy:'x'})}));          // cut changed with a lot
    await reset();await qSeedLots([{S:20}]);await assertFails(qUpd(FAIZAN,{lotCount:2,lastLotAt:NOW+5,rev:3}));});                                   // rev +2
  await t('the writer refuses a lot over cut + allowance and an over-total, by name, before anything is written; a stale revision is refused',async()=>{await reset();await qSeedLots([{S:20,M:40,L:40,XL:20}]);
    const o=await call(FAIZAN,'phQcAddLot("'+QPO+'",{sizes:{M:2}},{expectedRev:1,now:'+nx()+'})');if(o.ok||o.code!=='refused'||!/allowance is 1/.test(o.error))throw new Error(qq(o));
    const st=await call(FAIZAN,'phQcAddLot("'+QPO+'",{sizes:{M:1}},{expectedRev:5,autoMerge:false,now:'+nx()+'})');if(st.ok||st.code!=='stale')throw new Error(qq(st));
    const d=await read('po_qc_recon/'+QPO);if(d.lotCount!==1||d.rev!==1)throw new Error('changed');});
  await t('void: Faizan his OWN lot within 24 h (writer, a counter entry in packingReceipts); not another person\'s, not after 24 h; a manager any time',async()=>{await reset();await qSeedPo();
    const a1=await call(FAIZAN,'phQcAddLot("'+QPO+'",{sizes:{S:10}},{expectedRev:0,now:'+nx()+',rand:"cc33"})');if(!a1.ok)throw new Error(qq(a1));
    const v=await call(FAIZAN,'phQcVoidLot("'+a1.lotId+'","typed the wrong size",{now:'+nx()+'})');if(!v.ok)throw new Error('void '+qq(v));
    const p=await read('pos/'+QPO);const sum=p.packingReceipts.reduce((x,e)=>x+e.qty,0);if(sum!==0||p.packingReceipts.length!==2)throw new Error('mirror '+qq(p.packingReceipts));
    const lot=await read('po_qc_lots/'+a1.lotId);if(lot.status!=='void'||lot.voidedBy!=='faizan'||lot.seq!==1)throw new Error(qq(lot));
    await reset();await qSeedPo();await seed('po_qc_recon/'+QPO,qRec(FAIZAN,{lotCount:2,lastLotAt:NOW}));
    await seed('po_qc_lots/'+qLotId(1),qLot(MUSTAFA,{seq:1}));await seed('po_qc_lots/'+qLotId(2),qLot(FAIZAN,{seq:2,at:NOW-25*3600000}));
    const vp=id=>[['update','po_qc_lots/'+id,{status:'void',voidedAt:NOW+5,voidedBy:'faizan',voidReason:'wrong size'}],['update','po_qc_recon/'+QPO,{voidCount:1,rev:2,updatedAt:NOW+5,updatedBy:'faizan',updatedByName:'Faizan'}]];
    await assertFails(qBatch(FAIZAN,vp(qLotId(1))));                                         // Mustafa's lot
    await assertFails(qBatch(FAIZAN,vp(qLotId(2))));                                         // older than 24 h
    const w2=await call(FAIZAN,'phQcVoidLot("'+qLotId(2)+'","wrong size",{now:'+nx()+'})');if(w2.ok||w2.code!=='forbidden')throw new Error('writer '+qq(w2));
    const mm=await call(MUSTAFA,'phQcVoidLot("'+qLotId(2)+'","counted twice",{now:'+nx()+'})');if(!mm.ok)throw new Error('manager '+qq(mm));
    await assertFails(qBatch(MUSTAFA,[['update','po_qc_lots/'+qLotId(1),{status:'void',voidedAt:NOW+6,voidedBy:'mustafa',voidReason:'no'}]]));                       // no voidCount bump
    await assertFails(qBatch(MUSTAFA,[['update','po_qc_lots/'+qLotId(1),{status:'void',voidedAt:NOW+6,voidedBy:'mustafa',voidReason:'ab'}],['update','po_qc_recon/'+QPO,{voidCount:2,rev:3,updatedAt:NOW+6,updatedBy:'mustafa',updatedByName:'Mustafa'}]]));   // reason < 3
    await assertFails(qBatch(MUSTAFA,[['update','po_qc_lots/'+qLotId(1),{status:'void',voidedAt:NOW+6,voidedBy:'mustafa',voidReason:'other',sizes:{S:1}}],['update','po_qc_recon/'+QPO,{voidCount:2,rev:3,updatedAt:NOW+6,updatedBy:'mustafa',updatedByName:'Mustafa'}]])); // sizes rewritten
    await assertFails(qBatch(MUSTAFA,[['update','po_qc_lots/'+qLotId(2),{status:'live',voidedAt:NOW+6,voidedBy:'mustafa',voidReason:'undo'}]]));});                     // un-void
  await t('a void on a CLOSED reconciliation is refused (raw and writer)',async()=>{await reset();await qSeedLots([{S:20}],{status:'closed',closedAt:NOW,closedBy:'faizan',closedByName:'Faizan',closeVerdict:qVerdict('ready','exact')});
    await assertFails(qBatch(MUSTAFA,[['update','po_qc_lots/'+qLotId(1),{status:'void',voidedAt:NOW+5,voidedBy:'mustafa',voidReason:'wrong size'}],['update','po_qc_recon/'+QPO,{voidCount:1,rev:2,updatedAt:NOW+5,updatedBy:'mustafa',updatedByName:'Mustafa'}]]));
    const r=await call(MUSTAFA,'phQcVoidLot("'+qLotId(1)+'","wrong size",{now:'+nx()+'})');if(r.ok||r.code!=='refused')throw new Error(qq(r));});
  await t('the counters are bound (raw): a lot void without the voidCount bump, a voidCount past lotCount, and a reconciliation born with lotCount above 1 are refused',async()=>{await reset();await qSeedLots([{S:20}]);
    const vd={status:'void',voidedAt:NOW+5,voidedBy:'mustafa',voidReason:'wrong count'};
    await assertFails(updateDoc(doc(as(MUSTAFA),'po_qc_lots',qLotId(1)),vd));                         // the lot alone
    await assertSucceeds(qBatch(MUSTAFA,[['update','po_qc_lots/'+qLotId(1),vd],['update','po_qc_recon/'+QPO,{voidCount:1,rev:2,updatedAt:NOW+5,updatedBy:'mustafa',updatedByName:'Mustafa'}]]));
    await assertFails(updateDoc(doc(as(MUSTAFA),'po_qc_recon',QPO),{voidCount:2,rev:3,updatedAt:NOW+6,updatedBy:'mustafa',updatedByName:'Mustafa'}));   // 2 voids of 1 lot
    await reset();await qSeedPo();
    await assertFails(setDoc(doc(as(FAIZAN),'po_qc_recon',QPO),qRec(FAIZAN,{lotCount:5,lastLotAt:NOW})));
    await assertSucceeds(setDoc(doc(as(FAIZAN),'po_qc_recon',QPO),qRec(FAIZAN)));});
  await t('nothing is deletable: a reconciliation or a lot, by anyone',async()=>{await reset();await qSeedLots([{S:20}]);
    for(const w of [AFNAN,AMMAR,MUSTAFA,FAIZAN,UZAIB,QA]){await assertFails(deleteDoc(doc(as(w),'po_qc_recon',QPO)));await assertFails(deleteDoc(doc(as(w),'po_qc_lots',qLotId(1))));}});
  await t('Faizan\'s history rows: the four QC types only (raw); any other type, and any draft / cut job write, is refused; Kashif keeps writing any type',async()=>{await reset();await qSeedPo();
    const hrow=type=>({at:NOW,by:'faizan',byName:'Faizan',type:type,from:'',to:'',reason:'',data:{}});
    for(const ty of ['qc_lot_added','qc_lot_voided','qc_cut_locked','qc_closed'])await assertSucceeds(setDoc(doc(as(FAIZAN),'pos',QPO,'history',String(NOW+Math.floor(Math.random()*9e5))+'-ab12'),hrow(ty)));
    for(const ty of ['cut_job_opened','qc_closed_short','qc_cut_relocked','qc_reopened','qc_legacy_adopted','issued'])await assertFails(setDoc(doc(as(FAIZAN),'pos',QPO,'history',String(NOW+9e5)+'-zz99'),hrow(ty)));
    await assertFails(setDoc(doc(as(FAIZAN),'pos',QPO,'history',String(NOW+9e5+1)+'-zz98'),Object.assign(hrow('qc_closed'),{by:'afnan'})));
    await assertFails(setDoc(doc(as(FAIZAN),'pos','PO-777','history',String(NOW+9e5+2)+'-zz97'),hrow('qc_closed')));                      // no such PO
    await assertFails(updateDoc(doc(as(FAIZAN),'pos',QPO,'history',String(NOW+1)+'-ab12'),{reason:'edited'}));
    await assertFails(setDoc(doc(as(FAIZAN),'po_drafts',DID),draftDoc(FAIZAN)));
    await assertFails(setDoc(doc(as(FAIZAN),'po_cut_jobs',QPO),{poId:QPO,status:'open',rev:1}));
    await assertSucceeds(setDoc(doc(as(UZAIB),'pos',QPO,'history',String(NOW+9e5+3)+'-zz96'),Object.assign(hrow('cut_job_opened'),{by:'uzaib',byName:'Uzaib'})));});
  await t('adopt the old Packing receipts: a manager with the writer (one legacy lot, the ids remembered, no pos write); a second adopt takes nothing twice; Faizan cannot',async()=>{await reset();
    await qSeedPo({packingReceipts:[{id:'RCV-1-S',receiptId:'RCV-1',size:'S',qty:20,ts:'x',by:'Faizan'},{id:'RCV-1-M',receiptId:'RCV-1',size:'M',qty:30,ts:'x',by:'Faizan'}]});
    const f=await call(FAIZAN,'phQcAdoptLegacy("'+QPO+'",{expectedRev:0,now:'+nx()+',reason:"before QC Ops"})');if(f.ok||f.code!=='forbidden')throw new Error('faizan '+qq(f));
    const before=await read('pos/'+QPO);
    const r=await call(MUSTAFA,'phQcAdoptLegacy("'+QPO+'",{expectedRev:0,now:'+nx()+',reason:"before QC Ops",rand:"dd44"})');if(!r.ok||r.adopted!==2)throw new Error(qq(r));
    if(qq(await read('pos/'+QPO))!==qq(before))throw new Error('pos changed');
    const d=await read('po_qc_recon/'+QPO);if(qq(d.legacyIds)!==qq(['RCV-1-S','RCV-1-M'])||d.lotCount!==1)throw new Error(qq(d));
    const l=await read('po_qc_lots/'+r.lotId);if(l.src!=='legacy'||l.total!==50)throw new Error(qq(l));
    const again=await call(MUSTAFA,'phQcAdoptLegacy("'+QPO+'",{expectedRev:1,now:'+nx()+',reason:"before QC Ops"})');if(again.ok||again.code!=='refused')throw new Error('again '+qq(again));
    await assertFails(qBatch(FAIZAN,[['set','po_qc_lots/'+qLotId(5),qLot(FAIZAN,{seq:2,src:'legacy'})],['update','po_qc_recon/'+QPO,{lotCount:2,lastLotAt:NOW+5,rev:2,updatedAt:NOW+5,updatedBy:'faizan',updatedByName:'Faizan'}]]));
    await assertFails(qBatch(FAIZAN,[['set','po_qc_lots/'+qLotId(5),qLot(FAIZAN,{seq:2})],['update','po_qc_recon/'+QPO,{lotCount:2,lastLotAt:NOW+5,legacyIds:['RCV-1-S','RCV-1-M','X'],rev:2,updatedAt:NOW+5,updatedBy:'faizan',updatedByName:'Faizan'}]]));});
  await t('two concurrent first lots on one PO through the real SDK: one wins, the other is refused, seq and lotCount intact',async()=>{await reset();await qSeedPo();
    const [x,y]=await Promise.all([call(FAIZAN,'phQcAddLot("'+QPO+'",{sizes:{S:5}},{expectedRev:0,now:'+nx()+',rand:"ee55"})'),call(FAIZAN,'phQcAddLot("'+QPO+'",{sizes:{M:5}},{expectedRev:0,now:'+nx()+',rand:"ff66"})')]);
    const oks=[x,y].filter(r=>r.ok);if(oks.length!==1)throw new Error('expected one winner '+qq([x,y]));
    const d=await read('po_qc_recon/'+QPO);if(d.lotCount!==1)throw new Error(qq(d));
    let n=0;await env.withSecurityRulesDisabled(async c=>{n=(await getDocs(collection(c.firestore(),'po_qc_lots'))).size;});if(n!==1)throw new Error('lots '+n);});
  /* ═══ QC race (16 Oct 2026, risk R6): the SECOND lot (and later ones) on a PO that already has lots ═══
     The first-lot race above starts from no reconciliation. These start from a recon with lotCount >= 1 and prove the rules'
     bind (lot.seq == getAfter(recon).lotCount, recon rev + 1, lotCount + 1, id prefix == poId) refuse a lot that claims a
     seq somebody else already took, a stale / skipped seq, a lot that does not move the recon, and another PO's id. */
  const rcLotOp=(w,id,seq,over)=>['set','po_qc_lots/'+id,qLot(w,Object.assign({seq:seq,sizes:{M:5},total:5,at:NOW+2},over||{}))];
  const rcRecOp=(w,lotCount,rev,over)=>['update','po_qc_recon/'+QPO,Object.assign({lotCount:lotCount,lastLotAt:NOW+5,rev:rev,updatedAt:NOW+5,updatedBy:w.u,updatedByName:w.name},over||{})];
  const rcPair=(w,id,seq,lotCount,rev)=>[rcLotOp(w,id,seq),rcRecOp(w,lotCount,rev)];
  const rcLotCount=async()=>{let n=0;await env.withSecurityRulesDisabled(async c=>{n=(await getDocs(collection(c.firestore(),'po_qc_lots'))).size;});return n;};
  const rcState=async()=>{const d=await read('po_qc_recon/'+QPO);return {lotCount:d.lotCount,rev:d.rev,lots:await rcLotCount()};};
  const rcSame=(a,b)=>{if(qq(a)!==qq(b))throw new Error('state '+qq(a)+' expected '+qq(b));};
  const refuse=async p=>{await assertFails(p);rcSame(await rcState(),{lotCount:2,rev:1,lots:2});};   // refused, AND the reconciliation and the lots are exactly as seeded (lotCount 2, rev 1, 2 lots)
  await t('R6 raw: two batches both adding lot seq 2 to a recon with lotCount 1 (Faizan vs Faizan, Faizan vs Mustafa, Mustafa vs Afnan): exactly one wins, lotCount 2, exactly two lots',async()=>{
    for(const [a,b] of [[FAIZAN,FAIZAN],[FAIZAN,MUSTAFA],[MUSTAFA,AFNAN]]){
      await reset();await qSeedLots([{S:20}]);
      const rs=await Promise.allSettled([qBatch(a,rcPair(a,qLotId(2),2,2,2)),qBatch(b,rcPair(b,qLotId(3),2,2,2))]);
      const won=rs.filter(r=>r.status==='fulfilled').length;
      if(won!==1)throw new Error(a.u+' vs '+b.u+': '+won+' batches succeeded (expected 1): '+qq(rs.map(r=>r.status)));
      rcSame(await rcState(),{lotCount:2,rev:2,lots:2});}});
  await t('R6 raw, strictly sequential: the second batch is built from the SAME pre-state (rev 1, lotCount 1) AFTER the first committed: refused; a correct third (seq 3, rev 3) is then allowed',async()=>{
    await reset();await qSeedLots([{S:20}]);
    await assertSucceeds(qBatch(FAIZAN,rcPair(FAIZAN,qLotId(2),2,2,2)));
    await assertFails(qBatch(MUSTAFA,rcPair(MUSTAFA,qLotId(3),2,2,2)));                                   // same seq 2, same rev 2: the second claimant
    await assertFails(qBatch(MUSTAFA,[rcLotOp(MUSTAFA,qLotId(3),2),rcRecOp(MUSTAFA,3,3)]));              // seq 2 again but the recon moved on to lotCount 3
    rcSame(await rcState(),{lotCount:2,rev:2,lots:2});
    await assertSucceeds(qBatch(MUSTAFA,rcPair(MUSTAFA,qLotId(4),3,3,3)));
    rcSame(await rcState(),{lotCount:3,rev:3,lots:3});});
  await t('R6 app writers: two concurrent phQcAddLot calls on a PO that already has a lot (expectedRev 1): one wins, the other is refused (stale / permission), lotCount 2, two lots',async()=>{
    await reset();await qSeedLots([{S:20}]);
    const [x,y]=await Promise.all([call(FAIZAN,'phQcAddLot("'+QPO+'",{sizes:{M:5}},{expectedRev:1,now:'+nx()+',rand:"aa11"})'),call(FAIZAN,'phQcAddLot("'+QPO+'",{sizes:{L:5}},{expectedRev:1,now:'+nx()+',rand:"bb22"})')]);
    const oks=[x,y].filter(r=>r.ok);if(oks.length!==1)throw new Error('expected one winner '+qq([x,y]));
    const loser=[x,y].find(r=>!r.ok);if(!['stale','permission','refused','failed'].includes(loser.code))throw new Error('loser code '+qq(loser));
    rcSame(await rcState(),{lotCount:2,rev:2,lots:2});});
  for(const w of [FAIZAN,MUSTAFA,AFNAN]){
    await t('R6 '+w.u+': with lotCount 2 a correct lot seq 3 (recon lotCount 3, rev 2) is allowed; a stale seq (1 or 2), a skipped seq (4, or 5), a lot that does not move the recon and a lot that moves the wrong field are all refused',async()=>{
      const seed2=async()=>{await reset();await qSeedLots([{S:20},{M:5}]);};
      await seed2();await assertSucceeds(qBatch(w,rcPair(w,qLotId(3),3,3,2)));rcSame(await rcState(),{lotCount:3,rev:2,lots:3});
      // (b) stale seq: claims 1 or 2 when lotCount is already 2
      await seed2();await refuse(qBatch(w,rcPair(w,qLotId(3),1,3,2)));                                  // seq 1, recon moves to 3
      await seed2();await refuse(qBatch(w,rcPair(w,qLotId(3),2,3,2)));                                  // seq 2 (taken), recon moves to 3
      await seed2();await refuse(qBatch(w,[rcLotOp(w,qLotId(3),1),rcRecOp(w,2,2)]));                     // seq 1, recon lotCount stays 2 (rev bump only): the lotCount+1 step is missing
      await seed2();await refuse(qBatch(w,[rcLotOp(w,qLotId(3),2),rcRecOp(w,2,2)]));                     // seq 2 == lotCount 2 after, but the recon did not move by one
      await seed2();await refuse(setDoc(doc(as(w),'po_qc_lots',qLotId(3)),qLot(w,{seq:1,sizes:{M:5},total:5,at:NOW+2})));   // the lot alone, seq 1
      await seed2();await refuse(setDoc(doc(as(w),'po_qc_lots',qLotId(3)),qLot(w,{seq:2,sizes:{M:5},total:5,at:NOW+2})));   // the lot alone, seq 2 (the recon already says 2)
      // (c) a lot that does not bump the recon's lotCount / rev
      await seed2();await refuse(setDoc(doc(as(w),'po_qc_lots',qLotId(3)),qLot(w,{seq:3,sizes:{M:5},total:5,at:NOW+2})));   // the lot alone, seq 3: the recon still says lotCount 2
      await seed2();await refuse(qBatch(w,[rcLotOp(w,qLotId(3),3),rcRecOp(w,3,1)]));                     // lotCount 3 but rev not bumped (stays 1)
      await seed2();await refuse(qBatch(w,[rcLotOp(w,qLotId(3),3),rcRecOp(w,3,3)]));                     // rev +2
      await seed2();await refuse(qBatch(w,[rcLotOp(w,qLotId(3),3),rcRecOp(w,3,0)]));                     // rev backwards
      await seed2();await refuse(qBatch(w,[rcLotOp(w,qLotId(3),3),['update','po_qc_recon/'+QPO,{lastLotAt:NOW+5,rev:2,updatedAt:NOW+5,updatedBy:w.u,updatedByName:w.name}]]));   // recon touched, lotCount not moved
      // (d) skipped seq: 4 when lotCount is 2
      await seed2();await refuse(qBatch(w,rcPair(w,qLotId(3),4,4,2)));                                  // recon jumps by two
      await seed2();await refuse(qBatch(w,rcPair(w,qLotId(3),4,3,2)));                                  // recon +1 but the lot claims 4
      await seed2();await refuse(qBatch(w,rcPair(w,qLotId(3),5,3,2)));
      // (every refuse() above also re-read the recon and the lots: none of the refusals changed anything)
    });}
  await t('R6 Uzaib, Raees, Umair, Arfat, QA, signed-out: even a perfectly formed seq-3 batch is refused on a PO with two lots',async()=>{
    for(const w of [UZAIB,RAEES,UMAIR,ARFAT,QA]){await reset();await qSeedLots([{S:20},{M:5}]);await assertFails(qBatch(w,rcPair(w,qLotId(3),3,3,2)));rcSame(await rcState(),{lotCount:2,rev:1,lots:2});}
    await reset();await qSeedLots([{S:20},{M:5}]);
    await assertFails(setDoc(doc(as('anon'),'po_qc_lots',qLotId(3)),qLot(FAIZAN,{seq:3,sizes:{M:5},total:5,at:NOW+2})));});
  await t('R6 (f) a lot whose id names another PO\'s prefix, or whose poId and id disagree, or that bumps another PO\'s recon, is refused (lotCount 2)',async()=>{
    const seed3=async()=>{await reset();await qSeedLots([{S:20},{M:5}]);await seed('pos/PO-002',{id:'PO-002',qty:120,code:'GAT012',stages:{cutting:{done:true}},cutQty:QCUT});await seed('po_qc_recon/PO-002',qRec(FAIZAN,{poId:'PO-002',lotCount:2,lastLotAt:NOW}));};
    for(const w of [FAIZAN,MUSTAFA]){
      const other='PO-002-'+String(NOW+3)+'-ab12';
      await seed3();await refuse(qBatch(w,[rcLotOp(w,other,3),rcRecOp(w,3,2)]));                                   // poId PO-001, id PO-002-...
      await seed3();await refuse(qBatch(w,[['set','po_qc_lots/'+qLotId(3),qLot(w,{poId:'PO-002',seq:3,sizes:{M:5},total:5,at:NOW+2})],rcRecOp(w,3,2)]));   // poId PO-002, id PO-001-..., PO-001's recon bumped
      await seed3();await refuse(qBatch(w,[['set','po_qc_lots/'+qLotId(3),qLot(w,{poId:'PO-002',seq:3,sizes:{M:5},total:5,at:NOW+2})],['update','po_qc_recon/PO-002',{lotCount:3,lastLotAt:NOW+5,rev:2,updatedAt:NOW+5,updatedBy:w.u,updatedByName:w.name}]]));   // poId PO-002 and its recon, but the id still carries PO-001
      await seed3();await refuse(qBatch(w,[rcLotOp(w,qLotId(3),3),['update','po_qc_recon/PO-002',{lotCount:3,lastLotAt:NOW+5,rev:2,updatedAt:NOW+5,updatedBy:w.u,updatedByName:w.name}]]));   // PO-001 lot, PO-002 recon bumped
      await seed3();await refuse(qBatch(w,[rcLotOp(w,other.replace('PO-002','PO-02'),3),rcRecOp(w,3,2)]));       // malformed prefix
      rcSame(await rcState(),{lotCount:2,rev:1,lots:2});}
    // control: a correct lot on PO-002 still works, and does not touch PO-001's recon
    await seed3();await assertSucceeds(qBatch(FAIZAN,[['set','po_qc_lots/PO-002-'+String(NOW+3)+'-ab12',qLot(FAIZAN,{poId:'PO-002',seq:3,sizes:{M:5},total:5,at:NOW+2})],['update','po_qc_recon/PO-002',{lotCount:3,lastLotAt:NOW+5,rev:2,updatedAt:NOW+5,updatedBy:'faizan',updatedByName:'Faizan'}]]));
    rcSame((await read('po_qc_recon/PO-001')).lotCount,2);});
  /* ═══ QC6 (15 Oct 2026): a SAVED entry cannot be edited, by anyone — only voided (four fields), and the lock and the close never in place ═══ */
  const qVoidOps=(w,id,extra)=>[['update','po_qc_lots/'+id,Object.assign({status:'void',voidedAt:NOW+5,voidedBy:w.u,voidReason:'wrong size'},extra||{})],['update','po_qc_recon/'+QPO,{voidCount:1,rev:2,updatedAt:NOW+5,updatedBy:w.u,updatedByName:w.name}]];
  const qEdits={sizes:{S:19},total:19,note:'changed',day:'2026-10-03',at:NOW+60000,by:'umair',byName:'Someone',seq:7,poId:'PO-002',src:'legacy'};
  for(const w of [FAIZAN,MUSTAFA,AFNAN]){
    await t('QC6: '+w.u+' cannot change ANY field of a saved lot (sizes, total, note, day, at, by, byName, seq, poId, src) — alone, with a recon bump, beside a valid void, or by overwriting the lot id',async()=>{
      for(const k of Object.keys(qEdits)){
        await reset();await qSeedLots([{S:20}]);await seed('po_qc_lots/'+qLotId(1),qLot(w.u==='faizan'?FAIZAN:MUSTAFA,{seq:1}));
        const e={};e[k]=qEdits[k];
        await assertFails(updateDoc(doc(as(w),'po_qc_lots',qLotId(1)),e));                                                              // the lot alone
        await assertFails(qBatch(w,[['update','po_qc_lots/'+qLotId(1),e],['update','po_qc_recon/'+QPO,{voidCount:1,rev:2,updatedAt:NOW+5,updatedBy:w.u,updatedByName:w.name}]]));   // with a recon bump
        await assertFails(qBatch(w,qVoidOps(w,qLotId(1),e)));                                                                           // smuggled into a void
        const over=Object.assign({},qLot(FAIZAN,{seq:2,at:NOW+2}),e);
        await assertFails(qBatch(w,[['set','po_qc_lots/'+qLotId(1),over],['update','po_qc_recon/'+QPO,{lotCount:2,lastLotAt:NOW+5,rev:2,updatedAt:NOW+5,updatedBy:w.u,updatedByName:w.name}]]));   // a set over the same id is an update
        const d=await read('po_qc_lots/'+qLotId(1));if(d[k]===qEdits[k]||qq(d[k])===qq(qEdits[k]))throw new Error(k+' changed: '+qq(d));
      }
      // control: the same person CAN void that lot with exactly the four fields (so the refusals above are about the edit, not the person)
      await reset();await qSeedLots([{S:20}]);await seed('po_qc_lots/'+qLotId(1),qLot(w.u==='faizan'?FAIZAN:MUSTAFA,{seq:1}));
      await assertSucceeds(qBatch(w,qVoidOps(w,qLotId(1))));
      const v=await read('po_qc_lots/'+qLotId(1));if(v.status!=='void'||qq(v.sizes)!==qq({S:20})||v.total!==20||v.seq!==1)throw new Error('void '+qq(v));});
    await t('QC6: '+w.u+' cannot edit a VOIDED lot (reason, who, un-void, sizes)',async()=>{await reset();await qSeedLots([{S:20}]);
      await seed('po_qc_lots/'+qLotId(1),qLot(FAIZAN,{seq:1,status:'void',voidedAt:NOW,voidedBy:'faizan',voidReason:'wrong size'}));await seed('po_qc_recon/'+QPO,qRec(FAIZAN,{lotCount:1,voidCount:1,lastLotAt:NOW}));
      const bump={voidCount:2,rev:2,updatedAt:NOW+5,updatedBy:w.u,updatedByName:w.name};
      for(const e of [{voidReason:'another reason'},{voidedBy:w.u},{status:'live'},{sizes:{S:1}},{voidedAt:NOW+9}]){
        await assertFails(updateDoc(doc(as(w),'po_qc_lots',qLotId(1)),e));
        await assertFails(qBatch(w,[['update','po_qc_lots/'+qLotId(1),e],['update','po_qc_recon/'+QPO,bump]]));}
      const d=await read('po_qc_lots/'+qLotId(1));if(d.voidReason!=='wrong size'||d.voidedBy!=='faizan'||d.status!=='void')throw new Error(qq(d));});
    await t('QC6: '+w.u+' cannot change a CLOSE record in place (closedAt, closedBy, closeVerdict) nor a lot of a closed PO',async()=>{await reset();
      await qSeedLots([{S:20,M:40,L:40,XL:20}],{status:'closed',closedAt:NOW,closedBy:'faizan',closedByName:'Faizan',closeVerdict:qVerdict('ready','exact')});
      for(const e of [{closedAt:NOW+5},{closedBy:w.u,closedByName:w.name},{closeVerdict:qVerdict('ready','within')},{status:'locked'}])await assertFails(qUpd(w,e));
      await assertFails(qBatch(w,qVoidOps(w,qLotId(1))));
      const d=await read('po_qc_recon/'+QPO);if(d.closedAt!==NOW||d.closedBy!=='faizan'||d.status!=='closed'||d.closeVerdict.state!=='exact')throw new Error(qq(d));});
    await t('QC6: '+w.u+' cannot change the CUT LOCK in place (sizes, who, when, source) without the owner relock (an overrides row)',async()=>{await reset();await qSeedLots([{S:20}]);
      for(const e of [{cutLock:qLock(FAIZAN,{sizes:{S:20,M:40,L:40,XL:21},total:121})},{cutLock:qLock(FAIZAN,{lockedBy:'afnan'})},{cutLock:qLock(FAIZAN,{lockedAt:NOW+60000})},{cutLock:qLock(FAIZAN,{source:'first_lot'})}])await assertFails(qUpd(w,e));
      const d=await read('po_qc_recon/'+QPO);if(qq(d.cutLock)!==qq(qLock(FAIZAN)))throw new Error(qq(d.cutLock));});
  }
  await t('the pos rule is unchanged: Raees can still write a pos document directly; the existing history block still refuses him',async()=>{await reset();await qSeedPo();
    await assertSucceeds(updateDoc(doc(as(RAEES),'pos',QPO),{note:'classic'}));
    await assertFails(setDoc(doc(as(RAEES),'pos',QPO,'history',String(NOW)+'-rr11'),{at:NOW,by:'raees',byName:'Raees',type:'qc_closed',from:'',to:'',reason:'',data:{}}));});

  /* ═══ QC Department phases 0 and 1 (16 Dec 2026): flow:2 make-live lands at qc, the total-basis recon, bundles on a lot, the QC stamps on pos ═══ */
  console.log('qc department (flow:2): tolPct / tolBasis on the recon, lot bundles, qcStartedAt etc. on pos, the receiving-started history row');
  const F2LIVE=()=>({flow:2,cutEntry:{rev:2,committedAt:NOW,committedBy:'uzaib',passId:'GP-500'},liveAt:NOW,liveBy:'uzaib'});
  const qSeedF2=over=>qSeedPo(Object.assign(F2LIVE(),over||{}));
  const TOT={tolPct:2,tolBasis:'total'};
  for(const w of [FAIZAN,HARIS,SHAHMEER,AFNAN,AMMAR,MUSTAFA])
    await t('QC dept: '+w.u+' runs a flow:2 PO end to end with the app\'s writers: start receiving, lot (recon with tolPct 2 / total), close within the total tolerance completes the PO',async()=>{await reset();await qSeedF2({currentStage:'bundling',qty:120});
      const sr=await call(w,'phQcStartReceiving("'+QPO+'",{now:'+nx()+',rand:"sr11"})');if(!sr.ok||sr.already)throw new Error('start '+qq(sr));
      const p0=await read('pos/'+QPO);if(p0.currentStage!=='qc'||p0.qcStartedBy!==w.u||!(p0.qcStartedAt>0))throw new Error('pos '+qq(p0));
      const again=await call(w,'phQcStartReceiving("'+QPO+'",{now:'+nx()+',rand:"sr12"})');if(!again.ok||!again.already)throw new Error('again '+qq(again));
      const a1=await call(w,'phQcAddLot("'+QPO+'",{sizes:{S:20,M:39,L:40,XL:20},bundles:[{id:"B-0001",size:"M",qty:39}]},{expectedRev:0,now:'+nx()+',rand:"aa11"})');if(!a1.ok)throw new Error('lot '+qq(a1));
      const rc=await read('po_qc_recon/'+QPO);if(rc.tolPct!==2||rc.tolBasis!=='total')throw new Error('recon '+qq(rc));
      const lot=await read('po_qc_lots/'+a1.lotId);if(qq(lot.bundles)!==qq([{id:'B-0001',size:'M',qty:39}]))throw new Error('lot '+qq(lot));
      const floor=[FAIZAN,HARIS,SHAHMEER].includes(w),closer=floor?AMMAR:w;   // 27 Dec 2026: the floor receives, a manager closes
      if(floor){const fc=await call(w,'phQcClose("'+QPO+'",{expectedRev:1,now:'+nx()+'})');if(fc.ok||fc.code!=='forbidden')throw new Error('floor close '+qq(fc));}
      const c=await call(closer,'phQcClose("'+QPO+'",{expectedRev:1,now:'+nx()+'})');if(!c.ok||c.action!=='close'||!c.classic||c.classic.written!==true)throw new Error('close '+qq(c));
      const p2=await read('pos/'+QPO);if(p2.currentStage!=='completed'||p2.stages.qc.done!==true||p2.qcReconClosedBy!==closer.u||p2.poStatus!=='in_production')throw new Error('pos '+qq(p2));
      const d=await read('po_qc_recon/'+QPO);if(d.status!=='closed'||d.closeVerdict.tolBasis!=='total'||d.closeVerdict.state!=='within')throw new Error('recon '+qq(d));
      const h=await qHist();if(!h.some(x=>x.type==='qc_receiving_started'))throw new Error('no history row '+qq(h.map(x=>x.type)));});
  await t('QC dept: an OWNER reopens a completed flow:2 PO with the app\'s writer: the PO returns to qc (stage, stages.qc.done false, qcReopenedAt/By)',async()=>{await reset();await qSeedF2({qty:120});
    const a1=await call(FAIZAN,'phQcAddLot("'+QPO+'",{sizes:{S:20,M:40,L:40,XL:20}},{expectedRev:0,now:'+nx()+',rand:"ab11"})');if(!a1.ok)throw new Error(qq(a1));
    const fc=await call(FAIZAN,'phQcClose("'+QPO+'",{expectedRev:1,now:'+nx()+'})');if(fc.ok||fc.code!=='forbidden')throw new Error('floor close '+qq(fc));
    const c=await call(AMMAR,'phQcClose("'+QPO+'",{expectedRev:1,now:'+nx()+'})');if(!c.ok)throw new Error('close '+qq(c));
    const rf=await call(MUSTAFA,'phQcReopen("'+QPO+'",{expectedRev:2,reason:"recount the rack",now:'+nx()+'})');if(rf.ok||rf.code!=='forbidden')throw new Error('manager '+qq(rf));
    const ro=await call(AFNAN,'phQcReopen("'+QPO+'",{expectedRev:2,reason:"recount the rack",now:'+nx()+'})');if(!ro.ok)throw new Error('owner '+qq(ro));
    const p=await read('pos/'+QPO);if(p.currentStage!=='qc'||p.stages.qc.done!==false||p.qcReopenedBy!=='afnan')throw new Error('pos '+qq(p));});
  await t('QC dept: a short flow:2 PO is closed by a MANAGER only with a reason (the writer), and completes the PO',async()=>{await reset();await qSeedF2({qty:30,cutQty:{S:15,M:15}});
    await seed('pos/'+QPO,Object.assign(await read('pos/'+QPO),{}));
    const a1=await call(FAIZAN,'phQcAddLot("'+QPO+'",{sizes:{S:14,M:15}},{expectedRev:0,now:'+nx()+',rand:"ac11"})');if(!a1.ok)throw new Error(qq(a1));
    const f=await call(FAIZAN,'phQcClose("'+QPO+'",{expectedRev:1,now:'+nx()+',reason:"lost one piece in the line",cause:"lost_in_line"})');if(f.ok||f.code!=='forbidden')throw new Error('floor '+qq(f));
    const m=await call(MUSTAFA,'phQcClose("'+QPO+'",{expectedRev:1,now:'+nx()+',reason:"lost one piece in the line",cause:"lost_in_line"})');if(!m.ok||m.action!=='close_short')throw new Error('manager '+qq(m));
    const p=await read('pos/'+QPO);if(p.currentStage!=='completed')throw new Error(qq(p));});
  // raw recon create: the optional fields
  const qCreate=(w,over,poOver)=>setDoc(doc(as(w),'po_qc_recon',QPO),qRec(w,over));
  await t('QC dept: a recon with tolPct 2 / tolBasis total is created by Faizan and the managers on a flow:2 PO',async()=>{
    for(const w of [FAIZAN,AFNAN,MUSTAFA]){await reset();await qSeedF2();await assertSucceeds(qCreate(w,TOT));}});
  await t('QC dept: tolBasis total on a LEGACY PO (no flow key) is refused; the same recon without the fields is accepted (unchanged)',async()=>{await reset();await qSeedPo();
    await assertFails(qCreate(FAIZAN,TOT));await assertSucceeds(qCreate(FAIZAN,{}));});
  await t('QC dept: tolBasis \'size\' (any PO), both-or-neither, tolPct bounds and unknown values',async()=>{
    await reset();await qSeedPo();await assertSucceeds(qCreate(FAIZAN,{tolPct:2,tolBasis:'size'}));
    for(const over of [{tolBasis:'total'},{tolPct:2},{tolPct:11,tolBasis:'total'},{tolPct:-1,tolBasis:'total'},{tolPct:'2',tolBasis:'total'},{tolPct:2,tolBasis:'half'},{tolPct:2,tolBasis:'total',extra:1}]){
      await reset();await qSeedF2();await assertFails(qCreate(FAIZAN,over));}
    await reset();await qSeedF2();await assertSucceeds(qCreate(FAIZAN,{tolPct:0,tolBasis:'total'}));});
  await t('QC dept: Arfat, Kashif, Raees, Umair, QA and signed-out cannot create a recon (with or without the new fields)',async()=>{await reset();await qSeedF2();
    for(const w of [ARFAT,UZAIB,RAEES,UMAIR,QA])for(const o of [TOT,{}])await assertFails(qCreate(w,o));
    await assertFails(setDoc(doc(as('anon'),'po_qc_recon',QPO),qRec(FAIZAN,TOT)));});
  await t('QC dept: tolPct / tolBasis can never be changed after create (a lot step, a close, a relock)',async()=>{await reset();await qSeedF2();await seed('po_qc_recon/'+QPO,qRec(FAIZAN,TOT));
    await assertFails(qUpd(FAIZAN,{lotCount:1,lastLotAt:NOW+5,tolPct:5}));
    await assertFails(qUpd(FAIZAN,{lotCount:1,lastLotAt:NOW+5,tolBasis:'size'}));
    await assertFails(qUpd(FAIZAN,{status:'closed',closedAt:NOW+5,closedBy:'faizan',closedByName:'Faizan',closeVerdict:Object.assign(qVerdict('ready','within'),{tolBasis:'total'}),tolPct:9}));});
  await t('QC dept: closing a total-basis recon needs the basis on the verdict snapshot; an older recon does not',async()=>{
    const cl=(v)=>({status:'closed',closedAt:NOW+5,closedBy:'ammar',closedByName:'Ammar',closeVerdict:v});   // 27 Dec 2026: a manager closes (Ammar)
    await reset();await qSeedF2();await seed('po_qc_recon/'+QPO,qRec(FAIZAN,TOT));
    await assertFails(qUpd(AMMAR,cl(qVerdict('ready','within'))));
    await assertFails(qUpd(FAIZAN,Object.assign(cl(Object.assign(qVerdict('ready','within'),{tolBasis:'total',tolPct:2})),{closedBy:'faizan',closedByName:'Faizan'})));   // the floor, even with the basis
    await assertSucceeds(qUpd(AMMAR,cl(Object.assign(qVerdict('ready','within'),{tolBasis:'total',tolPct:2}))));
    await reset();await qSeedPo();await seed('po_qc_recon/'+QPO,qRec(FAIZAN,{}));await assertSucceeds(qUpd(AMMAR,cl(qVerdict('ready','within'))));});
  // lots: the optional bundles list
  await t('QC dept: a lot may carry up to 60 bundles (a list); 61, a string and a map are refused; the lot without them is unchanged',async()=>{
    const mkB=n=>new Array(n).fill(0).map((_,i)=>({id:'B-'+i,size:'S',qty:1}));
    const ops=(lot)=>[['set','po_qc_lots/'+qLotId(1),lot],['set','po_qc_recon/'+QPO,qRec(FAIZAN,Object.assign({lotCount:1,lastLotAt:NOW},TOT))]];
    await reset();await qSeedF2();await assertSucceeds(qBatch(FAIZAN,ops(qLot(FAIZAN,{seq:1,bundles:mkB(60)}))));
    await reset();await qSeedF2();await assertSucceeds(qBatch(FAIZAN,ops(qLot(FAIZAN,{seq:1}))));
    for(const b of [mkB(61),'B-1',{id:'B-1'}]){await reset();await qSeedF2();await assertFails(qBatch(FAIZAN,ops(qLot(FAIZAN,{seq:1,bundles:b}))));}
    await reset();await qSeedF2();await assertFails(qBatch(FAIZAN,ops(qLot(FAIZAN,{seq:1,notbundles:[]}))));});
  // the receiving-started history row
  const hrow=(w,type,id)=>setDoc(doc(as(w),'pos',QPO,'history',id||String(NOW+7)+'-hr01'),{at:NOW+7,by:w.u,byName:w.name,type:type,from:'live',to:'qc',reason:'',data:{}});
  await t('QC dept: Faizan may write a qc_receiving_started history row; not any other type; Arfat, Raees, Umair and QA may not write it (Kashif is in isProdOps() and already writes any history type: unchanged)',async()=>{await reset();await qSeedF2();
    await assertSucceeds(hrow(FAIZAN,'qc_receiving_started'));
    for(const ty of ['po_live','qc_reopened','po_created','qc_receiving_stopped'])await assertFails(hrow(FAIZAN,ty,String(NOW+8)+'-hr02'));
    for(const w of [ARFAT,RAEES,UMAIR,QA])await assertFails(hrow(w,'qc_receiving_started',String(NOW+9)+'-hr03'));
    await assertFails(setDoc(doc(as('anon'),'pos',QPO,'history',String(NOW+9)+'-hr04'),{at:NOW+7,by:'faizan',byName:'F',type:'qc_receiving_started',from:'',to:'',reason:'',data:{}}));});
  // the QC stamps on pos
  await t('QC dept: the QC stamps (qcStartedAt/By, qcReopenedAt/By, qcReconClosedAt/By) are written on a LIVE flow:2 PO by the QC roles and managers',async()=>{
    for(const w of [FAIZAN,AFNAN,MUSTAFA]){await reset();await qSeedF2();
      await assertSucceeds(updateDoc(doc(as(w),'pos',QPO),{qcStartedAt:NOW,qcStartedBy:w.u}));
      await assertSucceeds(updateDoc(doc(as(w),'pos',QPO),{qcReconClosedAt:NOW,qcReconClosedBy:w.u,currentStage:'completed'}));
      await assertSucceeds(updateDoc(doc(as(w),'pos',QPO),{qcReopenedAt:NOW,qcReopenedBy:w.u,currentStage:'qc'}));}});
  await t('QC dept: nobody (QC roles, managers, Arfat) writes a QC stamp on a flow:2 PO that is NOT live (draft or in progress), nor creates a draft carrying one',async()=>{
    const draft={id:QPO,flow:2,poStatus:'reserved',qty:100};
    const prog={id:QPO,flow:2,poStatus:'in_production',currentStage:'cutting',qty:100,releasedAt:NOW,entryStartedAt:NOW,entryStartedBy:'uzaib',cutEntry:{rev:1,updatedBy:'uzaib'},stages:{cutting:{done:false}}};
    for(const base of [draft,prog])for(const w of [FAIZAN,AFNAN,MUSTAFA,ARFAT])for(const k of ['qcStartedAt','qcStartedBy','qcReopenedAt','qcReopenedBy','qcReconClosedAt','qcReconClosedBy']){
      await reset();await seed('pos/'+QPO,base);await assertFails(updateDoc(doc(as(w),'pos',QPO),{[k]:k.endsWith('At')?NOW:'faizan'}));}
    await reset();await assertFails(setDoc(doc(as(AFNAN),'pos',QPO),Object.assign({id:QPO,flow:2,poStatus:'reserved',qty:100},{qcStartedAt:NOW})));});
  await t('QC dept: the classic QC stamps on a LEGACY PO are unchanged (any signed-in classic writer, as before)',async()=>{await reset();await qSeedPo();
    await assertSucceeds(updateDoc(doc(as(FAIZAN),'pos',QPO),{qcReconClosedAt:NOW,qcReconClosedBy:'faizan'}));});
  // make-live may land at qc only (QC Department phase 5 removed the transitional bundling)
  const MLIVE=(stage)=>({currentStage:stage,cutQty:{S:50,M:50},cutBySize:{S:50,M:50},cutBy:'Kashif',cutAt:new Date().toISOString(),cutDate:'2026-12-15',bundleIds:['B-0001'],totalWeight:30,avgPerUnit:'300g',
    'stages.cutting.done':true,'stages.cutting.doneAt':new Date().toISOString(),'stages.cutting.doneBy':'Kashif',totalRoll:'3',fabricConsumed:{kg:30},
    'cutEntry.committedAt':NOW,'cutEntry.committedBy':'uzaib','cutEntry.passId':'GP-500','cutEntry.committedRev':2,cutMaster:'Alam',liveAt:NOW,liveBy:'uzaib'});
  const inProg=()=>seed('pos/'+QPO,{id:QPO,flow:2,poStatus:'in_production',currentStage:'cutting',qty:100,releasedAt:NOW,entryStartedAt:NOW,entryStartedBy:'uzaib',cutEntry:{rev:2,sizes:{S:50,M:50},master:'Alam',rolls:[],updatedAt:NOW,updatedBy:'uzaib'},stages:{cutting:{done:false},bundling:{done:false}}});
  await t('QC dept (Phase 5): Kashif makes a PO live landing at qc; bundling (the old transitional stage) and every other stage is refused; nobody else may',async()=>{
    await reset();await inProg();await assertSucceeds(updateDoc(doc(as(UZAIB),'pos',QPO),MLIVE('qc')));
    for(const st of ['bundling','stitching','printing','washing','completed','cutting']){await reset();await inProg();await assertFails(updateDoc(doc(as(UZAIB),'pos',QPO),MLIVE(st)));}
    for(const w of [FAIZAN,AFNAN,MUSTAFA,ARFAT,RAEES,QA]){await reset();await inProg();await assertFails(updateDoc(doc(as(w),'pos',QPO),MLIVE('qc')));}});

  await env.cleanup();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})().catch(e=>{console.error('CRASH',e);process.exit(2);});
