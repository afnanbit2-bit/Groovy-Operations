/* tests/rules-emulator-gatepass-b.js - Gate Pass Phase 9 ("Publish B"): the gatepasses, returns and gatepass_edit_requests rules in the REAL
   Firestore emulator. Not a *.test.js (needs the emulator). It is loaded by tests/rules-emulator-gatepass.js (see its header for the commands),
   which hands over the environment and helpers.

   How the app's OWN writers are replayed: each writer (submitGP, _gpReturnOp, gpTrackReturn, gpeEdit, gpeRemove, gpeRequest, gpeApprove ...)
   runs from the real js/gatepass.js + js/gp-edit.js over an in-memory Firestore with transactions (tests/gp-fs.js); the documents it changed
   are then REPLAYED, in ONE batch (the same all-or-nothing commit a transaction makes), through the real rules as each person. So the rules
   judge exactly what the app writes. Refused cases are raw writes. A writer the replay cannot drive (the fabric issue, which needs the Fabric
   page's DOM) is covered by a hand-built document whose keys are checked against the literal in js/fabric.js (section Z). */
'use strict';
const fs=require('fs'),path=require('path');
const REPO=path.join(__dirname,'..');
module.exports=async function(H){
  const {env,as,P,t,assertSucceeds,assertFails,FS}=H;
  const {doc,setDoc,getDoc,writeBatch}=FS;
  const {loadApp}=require('./harness');
  const {installMint}=require('./mint-helper');
  const {makeFs,clone}=require('./gp-fs');
  const J=JSON.stringify;
  const NOW=Date.now();
  class FixedDate extends Date{constructor(...a){if(a.length===0)super(NOW);else super(...a);}static now(){return NOW;}}
  const SESS=u=>({uid:'x-'+u,name:u[0].toUpperCase()+u.slice(1),u,role:['afnan','ammar'].includes(u)?'owner':(['mustafa','arfat'].includes(u)?'manager':(u==='raees'?'store':(u==='uzaib'?'viewer':'worker'))),email:u+'@groovy.op'});
  const ALL=['abbas','afnan','ammar','mustafa','arfat','raees','umair','uzaib'];   // every signed-in person we model
  const MGR=['abbas','afnan','ammar','mustafa'],OWN=['afnan','ammar'];
  const others=(allowed)=>ALL.filter(u=>!allowed.includes(u));
  // ---- fixtures (all fake)
  const GARM=o=>Object.assign({id:'GP-004',ts:NOW-1000,gpType:'garments',dest:'Vendor X',article:'Tee',spec:'Black',date:'2026-12-01',time:'10:00',name:'Abbas',issuer:'Abbas',purpose:'Dyeing',gpReason:'process',expectReturn:true,expectedBack:'2026-12-20',
    items:[{size:'S',bundles:[10,10,10],bundleCount:3,units:30},{size:'M',bundles:[20,20],bundleCount:2,units:40}],totalUnits:70,totalBundles:5,boras:'2',rev:3},o||{});
  const SALE=o=>Object.assign({id:'GP-040',ts:NOW-1000,gpType:'garments',dest:'Walk-in',article:'Tee',spec:'x',date:'2026-12-04',name:'Abbas',issuer:'Abbas',gpReason:'sale',expectReturn:false,sale:{customer:'Walk-in',rate:100,amount:500,account:'cash',unit:'pcs'},
    items:[{size:'M',bundles:[5],bundleCount:1,units:5}],totalUnits:5,rev:0},o||{});
  const KEY='jersey__220gsm__black';
  const ISSUE=o=>Object.assign({id:'GP-030',ts:NOW-1000,gpType:'fabric',poId:'PO-7',fabricUnit:'kg',fabricQty:20,rollsCount:1,fabricType:'Jersey',fabricGsm:220,fabricColor:'Black',inventoryKey:KEY,rollCodes:['R3'],
    fabrics:[{inventoryKey:KEY,fabType:'Jersey',gsm:220,color:'Black',unit:'kg',rollCodes:['R3']}],partialRolls:[],article:'Jersey',dest:'Cutting',date:'2026-12-03',name:'Abbas',issuer:'Abbas',cutMaster:'Alam',items:[],totalUnits:100,boras:'0'},o||{});
  const mkApp=(user,o)=>{
    o=o||{};
    const f=makeFs();
    f.put('counters/main',Object.assign({gatepasses:50,returns:11},o.counters||{}));
    const passes=(o.passes||[GARM()]).map(clone);
    passes.forEach(p=>f.put('gatepasses/'+p.id,p));
    (o.returns||[]).map(clone).forEach(r=>f.put('returns/'+r.id,r));
    (o.requests||[]).map(clone).forEach(r=>f.put('gatepass_edit_requests/'+r.id,r));
    const a=loadApp({files:['js/gatepass.js','js/gp-edit.js'],session:SESS(user),globals:Object.assign({},f.api,{
      Date:FixedDate,allPasses:passes.map(clone),allReturns:(o.returns||[]).map(clone),allGPEditRequests:(o.requests||[]).map(clone),
      allFabricInventory:[],allFabricMovements:[],allFabricIn:[],gpActiveTab:'registry',gpPage:1,gpRowIdx:0,loadData:async()=>{},
      logActivity:async()=>{},_hrmNotify:async p=>p},o.globals||{})});
    a.fs=f;installMint(a);
    return a;
  };
  const snap=a=>{const m={};for(const [k,v] of a.fs.store)m[k]=clone(v);return m;};
  const diff=(a,b)=>{const out=[];
    Object.keys(b).forEach(k=>{if(!(k in a))out.push({op:'set',path:k,data:b[k]});
      else if(J(a[k])!==J(b[k])){const ch={};Object.keys(b[k]).forEach(f=>{if(J(a[k][f])!==J(b[k][f]))ch[f]=b[k][f];});out.push({op:'update',path:k,data:ch});}});
    Object.keys(a).forEach(k=>{if(!(k in b))out.push({op:'delete',path:k});});return out;};
  // run a writer and return the changes it made
  const drive=async(a,code)=>{const pre=snap(a);const from=a.ctx.session&&a.ctx.session.u;const r=await a.run(code);const ch=diff(pre,snap(a));ch.from=from;return{pre,ch,r};};
  // the same write, but signed by another person: every stored "who" (by, reviewedBy, requestedBy ...) is that person, so the rules judge PERMISSION, not a mismatched name
  const WHO=['by','reviewedBy','requestedBy','issuerU','receivedByU','closedBy','trackedBy','reopenedBy','updatedBy'];
  const retarget=(x,from,to)=>{if(!from||from===to)return x;const w=v=>Array.isArray(v)?v.map(w):(v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,y])=>[k,(WHO.indexOf(k)>=0&&y===from)?to:w(y)])):v);return x.map(c=>Object.assign({},c,c.data?{data:w(c.data)}:{}));};
  async function replay(pre,changes,who){
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();for(const k of Object.keys(pre))await setDoc(doc(d,...k.split('/')),clone(pre[k]));});
    const d=as(who==='anon'?'anon':P[who]);const b=writeBatch(d);
    changes.forEach(c=>{const r=doc(d,...c.path.split('/'));if(c.op==='set')b.set(r,clone(c.data));else if(c.op==='update')b.update(r,clone(c.data));else b.delete(r);});
    return b.commit();
  }
  const lbl=(l,pr)=>Promise.resolve(pr).then(v=>v,e=>{throw new Error(l+': '+String(e&&e.message||e).split('\n')[0]);});
  // allowed: these people succeed, every other person (and QA, and signed-out) fails
  async function same(pre,ch,allowed,tag){
    if(!ch.length)throw new Error(tag+': the writer changed nothing');
    const from=ch.from;
    for(const w of allowed)await lbl(tag+' as '+w,assertSucceeds(replay(pre,retarget(ch,from,w),w)));
    for(const w of others(allowed).concat(['qa','anon']))await lbl(tag+' denied '+w,assertFails(replay(pre,retarget(ch,from,w),w)));
  }
  const must=(r,tag)=>{if(!r||r.ok===false)throw new Error(tag+': the app refused its own write: '+J(r&&(r.code||r.error)));};
  const stateWith=(a,extra)=>Object.assign(snap(a),extra||{});

  console.log('\n-- Gate Pass Phase 9: gatepasses / returns / gatepass_edit_requests --');

  // ===================================================================== A. CREATE
  const fillG=(a,o)=>{o=o||{};
    a.el('gp-article').value='GST077 trousers';a.el('gp-dest').value=o.dest||'FebKnit';a.el('gp-spec').value='blue';
    a.el('gp-date').value=new Date(NOW).toISOString().slice(0,10);a.el('gp-time').value='09:00';a.el('gp-type').value='garments';
    a.el('gp-sale-cust').value=o.cust||'';a.el('gp-sale-rate').value=o.rate||'';
    a.run("_gpSizes=[{size:'M',bundles:'10-10'}]");
    a.run("_gpWillBack="+J(o.will||'yes')+";_gpReason="+J(o.reason||'process'));};
  await t('A: submitGP (a garments pass, will come back) - the app\'s own create is accepted for every signed-in person, refused for QA and signed-out',async()=>{
    const a=mkApp('abbas',{passes:[]});fillG(a);const {pre,ch,r}=await drive(a,'window.submitGP()');
    if(!ch.some(c=>c.path==='gatepasses/GP-051'&&c.op==='set'))throw new Error('no pass: '+J(ch.map(c=>c.op+' '+c.path)));
    if(!ch.some(c=>c.path==='counters/main'))throw new Error('no counter write');
    await same(pre,ch,ALL,'create');});
  await t('A: submitGP (a SALE pass, other options set) - accepted for every signed-in person',async()=>{
    const a=mkApp('raees',{passes:[]});fillG(a,{will:'no',reason:'sale',cust:'Walk-in Customer',rate:'120'});a.el('gp-sale-acc').value='cash';
    const {pre,ch}=await drive(a,'window.submitGP()');const pc=ch.find(c=>c.path==='gatepasses/GP-051');if(!pc||!pc.data.sale)throw new Error('no sale pass: '+J(ch));
    await same(pre,ch,ALL,'sale create');});
  await t('A: submitGP - the optional new-form fields (qtyUnit, tripId, partyId, vehicleNo, carrierName, receiverName, notes) are accepted',async()=>{
    const a=mkApp('umair',{passes:[]});fillG(a);
    const {pre,ch}=await drive(a,'window.submitGP()');const pc=ch.find(c=>c.path==='gatepasses/GP-051');
    const d=Object.assign({},pc.data,{qtyUnit:'pcs',tripId:'trip-1',partyId:'mill_a',vehicleNo:'LEA-1234',carrierName:'Carrier A',receiverName:'Receiver A',notes:'fragile'});
    await lbl('new fields',assertSucceeds(replay(pre,[{op:'set',path:'gatepasses/GP-051',data:d},ch.find(c=>c.path==='counters/main')],'uzaib')));});
  const baseNew=()=>({id:'GP-070',ts:NOW,name:'Abbas',issuer:'Abbas',article:'Tee',dest:'Vendor',date:'2026-12-10',items:[],totalUnits:5,gpType:'garments',expectReturn:true,willComeBack:true,gpReason:'process'});
  const bad=[['rev on create',{rev:1}],['log on create',{log:[]}],['voided on create',{voided:{at:1,by:'x'}}],['an unknown key',{isAdmin:true}],['returnedQty on create',{returnedQty:5}],['id mismatch',{id:'GP-071'}],
    ['a bad id pattern (doc key)',null],['a bad date',{date:'10/12/2026'}],['an empty date',{date:''}],['a ts a week old',{ts:NOW-7*86400000}],['a ts in the future',{ts:NOW+7*86400000}],['issuerU not the caller',{issuerU:'afnan'}],
    ['a name of 81 characters',{name:'x'.repeat(81)}],['an article of 401 characters',{article:'x'.repeat(401)}],['an unknown gpType',{gpType:'weapon'}],['201 items',{items:Array.from({length:201},(_,i)=>({size:'S'+i}))}],
    ['totalUnits as text',{totalUnits:'5'}],['expectReturn as text',{expectReturn:'yes'}],['notes of 501',{notes:'x'.repeat(501)}],['sale not a map',{sale:'cash'}]];
  for(const [n,x] of bad)await t('A: create refused: '+n,async()=>{await env.clearFirestore();
    if(x===null){await assertFails(setDoc(doc(as(P.uzaib),'gatepasses','gp-70'),Object.assign(baseNew(),{id:'gp-70'})));return;}
    await assertFails(setDoc(doc(as(P.uzaib),'gatepasses','GP-070'),Object.assign(baseNew(),x)));});
  for(const f of ['id','ts','name','issuer','article','dest','date'])await t('A: create refused: missing '+f,async()=>{await env.clearFirestore();const d=baseNew();delete d[f];await assertFails(setDoc(doc(as(P.uzaib),'gatepasses','GP-070'),d));});
  await t('A: create accepted: a minimal pass, issuerU = the caller; refused for QA and signed-out',async()=>{await env.clearFirestore();
    await assertSucceeds(setDoc(doc(as(P.uzaib),'gatepasses','GP-070'),Object.assign(baseNew(),{issuerU:'uzaib'})));
    for(const w of [P.qa,'anon'])await assertFails(setDoc(doc(as(w==='anon'?'anon':w),'gatepasses','GP-071'),Object.assign(baseNew(),{id:'GP-071'})));});

  await t('A: a FULL fabric issue document (every key fabric.js writes, with a rib, three fabrics and 120 roll codes) and a pass with EVERY optional field filled are accepted - the rules stay inside their evaluation budget',async()=>{
    await env.clearFirestore();
    const rolls=Array.from({length:120},(_,i)=>'R'+i);
    const issue=ISSUE({id:'GP-080',ts:NOW,articleName:'Tee',articleCode:'GST001',spec:'PO PO-7 · GST001 · 120 rolls · 3 fabrics',fabricUsed:20,fabricCount:3,sizeBreakdown:Array.from({length:6},(_,i)=>({size:'S'+i,bundles:[10,10]})),cutQty:100,plannedQty:100,totalBundles:12,avgConsumption:0.2,consumptionUnit:'kg',
      partialRolls:[{rollCode:'R1',weightBefore:20,usedWeight:5,weightAfter:15,unit:'kg'}],partialCount:1,ribType:'Rib',ribGsm:250,ribColor:'Black',ribRollCodes:['RB1'],ribRolls:1,ribWeight:2,ribPct:4,totalWeight:20,totalLength:0,rollCodes:rolls,
      fabrics:[1,2,3].map(i=>({inventoryKey:'k'+i,fabType:'Jersey',gsm:220,color:'Black',unit:'kg',rollCodes:rolls.slice(0,10),rollsCount:10,weight:5,avgConsumption:0.1}))});
    await assertSucceeds(setDoc(doc(as(P.uzaib),'gatepasses','GP-080'),clone(issue)));
    const full=Object.assign({},baseNew(),{id:'GP-081',spec:'s',purpose:'p',poId:'PO-1',qtyUnit:'pcs',tripId:'t',partyId:'p',vehicleNo:'v',carrierName:'c',receiverName:'r',notes:'n',time:'10:00',expectedBack:'2026-12-20',boras:'1',totalWeight:0,items:[{size:'M',bundles:[1],bundleCount:1,units:1}],
      assetItems:[],articleName:'a',articleCode:'b',cutMaster:'c',sale:{customer:'x'},issuerU:'uzaib',willComeBack:true,expectReturn:true,rollsCount:0,fabricQty:0,rollCodes:[],fabrics:[]});
    await assertSucceeds(setDoc(doc(as(P.uzaib),'gatepasses','GP-081'),clone(full)));});
  // ===================================================================== B. RETURNS (record, edit, void)
  await t('B: _gpReturnOp record - any signed-in person records a return; the return and the pass bookkeeping land in ONE commit and are accepted',async()=>{
    const a=mkApp('uzaib',{passes:[GARM()]});
    const {pre,ch,r}=await drive(a,"_gpReturnOp('record','GP-004',{qty:30,date:'2026-12-05',notes:'first lot'})");must(r,'record');
    if(!ch.some(c=>c.path==='returns/RET-012')||!ch.some(c=>c.path==='gatepasses/GP-004')||!ch.some(c=>c.path==='counters/main'))throw new Error('unexpected changes '+J(ch.map(c=>c.op+' '+c.path)));
    await same(pre,ch,ALL,'record return');});
  await t('B: a PO vendor pass (js/vendor-pass.js): one short stays Partial, the last piece completes it - both accepted for every signed-in person',async()=>{
    const vp=o=>GARM(Object.assign({poId:'PO-120',purpose:'Printing',dest:'Asghar Printing',qtyUnit:'pcs',boras:'0'},o||{}));
    const a=mkApp('uzaib',{passes:[vp()]});
    const x=await drive(a,"_gpReturnOp('record','GP-004',{qty:69,date:'2026-12-05',notes:''})");must(x.r,'69 of 70');
    if(!x.ch.some(c=>c.path==='gatepasses/GP-004'&&c.data.returnStatus==='Partial'&&c.data.expectReturn!==false))throw new Error('69 of 70 did not stay open '+J(x.ch));
    await same(x.pre,x.ch,ALL,'69 of 70');
    const y=await drive(a,"_gpReturnOp('record','GP-004',{qty:1,date:'2026-12-06',notes:''})");must(y.r,'the last one');
    if(!y.ch.some(c=>c.path==='gatepasses/GP-004'&&c.data.returnStatus==='Complete'&&c.data.expectReturn===false))throw new Error('70 of 70 did not complete '+J(y.ch));
    await same(y.pre,y.ch,ALL,'the last one');});
  await t('B: _gpReturnOp record, the LAST load (the pass completes) - accepted for every signed-in person',async()=>{
    const a=mkApp('raees',{passes:[GARM({returnedQty:30,returnStatus:'Partial'})],returns:[{id:'RET-011',ts:NOW-5000,gpNum:'GP-004',returnedQty:30,cumulative:30,status:'Partial',date:'2026-12-05',receivedBy:'Abbas',unit:'units',sentQty:70,shortage:40,vendor:'Vendor X',article:'Tee',notes:''}]});
    const {pre,ch,r}=await drive(a,"_gpReturnOp('record','GP-004',{qty:40,date:'2026-12-06',notes:''})");must(r,'last load');
    await same(pre,ch,ALL,'last return');});
  const withRet=()=>({passes:[GARM({returnedQty:30,returnStatus:'Partial'})],returns:[{id:'RET-011',ts:NOW-5000,gpNum:'GP-004',returnedQty:30,cumulative:30,status:'Partial',date:'2026-12-05',receivedBy:'Abbas',unit:'units',sentQty:70,shortage:40,vendor:'Vendor X',article:'Tee',notes:'n',rev:0}]});
  await t('B: _gpReturnOp edit - owners only (the return update and the pass recount)',async()=>{
    const a=mkApp('afnan',withRet());const {pre,ch,r}=await drive(a,"_gpReturnOp('edit','GP-004',{retId:'RET-011',qty:35,date:'2026-12-05',notes:'n2',reason:'miscounted'})");must(r,'edit');
    await same(pre,ch,OWN,'return edit');});
  await t('B: _gpReturnOp void - owners only',async()=>{
    const a=mkApp('ammar',withRet());const {pre,ch,r}=await drive(a,"_gpReturnOp('void','GP-004',{retId:'RET-011',reason:'entered twice'})");must(r,'void');
    await same(pre,ch,OWN,'return void');});
  await t('B: refused raw: a non-manager changes returnedQty with NO return in the commit; with a return that names another pass; with a mismatched cumulative; with a wrong id',async()=>{
    const pre={'counters/main':{returns:11},'gatepasses/GP-004':GARM(),'gatepasses/GP-005':GARM({id:'GP-005'})};
    const ret=(o)=>Object.assign({id:'RET-012',ts:NOW,gpNum:'GP-004',returnedQty:30,cumulative:30,status:'Partial',date:'2026-12-05',receivedBy:'Uzaib',unit:'units',sentQty:70,shortage:40,vendor:'V',article:'Tee',notes:''},o||{});
    const good=[{op:'update',path:'counters/main',data:{returns:12}},{op:'set',path:'returns/RET-012',data:ret()},{op:'update',path:'gatepasses/GP-004',data:{returnedQty:30,returnStatus:'Partial',expectReturn:true,closedAt:null}}];
    await lbl('the good commit',assertSucceeds(replay(pre,good,'uzaib')));
    await lbl('alone',assertFails(replay(pre,[good[2]],'uzaib')));
    await lbl('arfat alone',assertFails(replay(pre,[good[2]],'arfat')));
    await lbl('return names ANOTHER pass than the one updated',assertFails(replay(pre,[good[0],{op:'set',path:'returns/RET-012',data:ret({gpNum:'GP-005'})},good[2]],'uzaib')));
    await lbl('a return for GP-005 used to move GP-004 (both passes patched, the return names the OTHER one)',assertFails(replay(pre,[good[0],{op:'set',path:'returns/RET-012',data:ret({gpNum:'GP-005'})},{op:'update',path:'gatepasses/GP-005',data:{returnedQty:30,returnStatus:'Partial'}},good[2]],'uzaib')));
    await lbl('cumulative != the pass returnedQty',assertFails(replay(pre,[good[0],{op:'set',path:'returns/RET-012',data:ret({cumulative:31})},good[2]],'uzaib')));
    await lbl('status != returnStatus',assertFails(replay(pre,[good[0],{op:'set',path:'returns/RET-012',data:ret({status:'Complete'})},good[2]],'uzaib')));
    await lbl('return id does not match the counter',assertFails(replay(pre,[good[0],{op:'set',path:'returns/RET-099',data:ret({id:'RET-099'})},good[2]],'uzaib')));
    await lbl('a pass patch with another key (expectedBack) next to the return',assertFails(replay(pre,[good[0],good[1],{op:'update',path:'gatepasses/GP-004',data:{returnedQty:30,returnStatus:'Partial',dest:'Elsewhere'}}],'uzaib')));
    await lbl('a return with no pass update at all',assertFails(replay(pre,[good[0],good[1]],'uzaib')));
    await lbl('a return for a pass that does not exist',assertFails(replay(pre,[good[0],{op:'set',path:'returns/RET-012',data:ret({gpNum:'GP-999'})}],'uzaib')));
    await lbl('QA',assertFails(replay(pre,good,'qa')));});
  await t('B: refused raw: return shape (extra key, qty 0, bad id, 81-char receiver, spoofed receivedByU) and an update/delete of a return by a non-owner; nobody deletes',async()=>{
    const pre={'counters/main':{returns:11},'gatepasses/GP-004':GARM(),'returns/RET-005':{id:'RET-005',ts:1,gpNum:'GP-004',returnedQty:5,cumulative:5,status:'Partial',date:'2026-12-01',receivedBy:'X',notes:''}};
    const ret=(o)=>Object.assign({id:'RET-012',ts:NOW,gpNum:'GP-004',returnedQty:30,cumulative:30,status:'Partial',date:'2026-12-05',receivedBy:'Uzaib',notes:''},o||{});
    const mk=o=>[{op:'update',path:'counters/main',data:{returns:12}},{op:'set',path:'returns/RET-012',data:ret(o)},{op:'update',path:'gatepasses/GP-004',data:{returnedQty:(o&&o.cumulative)||30,returnStatus:'Partial'}}];
    for(const [n,o] of [['an extra key',{voided:{at:1}}],['a zero quantity',{returnedQty:0,cumulative:0}],['a long receiver',{receivedBy:'x'.repeat(81)}],['receivedByU spoofed',{receivedByU:'afnan'}],['status as a number',{status:5}]])
      await lbl('create '+n,assertFails(replay(pre,mk(o),'uzaib')));
    await lbl('receivedByU = the caller',assertSucceeds(replay(pre,mk({receivedByU:'uzaib'}),'uzaib')));
    for(const w of ['mustafa','abbas','arfat','uzaib'])await lbl('update by '+w,assertFails(replay(pre,[{op:'update',path:'returns/RET-005',data:{notes:'changed'}}],w)));
    await lbl('update by an owner (a note)',assertSucceeds(replay(pre,[{op:'update',path:'returns/RET-005',data:{notes:'changed'}}],'afnan')));
    await lbl('owner cannot change gpNum',assertFails(replay(pre,[{op:'update',path:'returns/RET-005',data:{gpNum:'GP-009'}}],'afnan')));
    await lbl('owner cannot add an unknown key',assertFails(replay(pre,[{op:'update',path:'returns/RET-005',data:{isAdmin:true}}],'afnan')));
    await lbl('owner rev must be +1',assertFails(replay(pre,[{op:'update',path:'returns/RET-005',data:{rev:5}}],'afnan')));
    for(const w of ['afnan','ammar','mustafa','abbas','uzaib'])await lbl('delete by '+w,assertFails(replay(pre,[{op:'delete',path:'returns/RET-005'}],w)));});

  // ===================================================================== C. MANAGE (track / close short / reopen), EDIT
  const mgr=async(label,passFix,code,expect)=>t('C: '+label+' - accepted for the four who manage passes, refused for everyone else',async()=>{
    const a=mkApp('abbas',{passes:[passFix]});const {pre,ch,r}=await drive(a,code);must(r,label);await same(pre,ch,expect||MGR,label);});
  await mgr('gpCloseShort',GARM(),"window.gpCloseShort('GP-004','supplier kept the rest')");
  await t('C: closing a vendor pass short with the damaged and missing pieces in its log (js/vendor-pass.js) - accepted for the four, refused for everyone else',async()=>{
    const a=mkApp('abbas',{passes:[GARM({poId:'PO-404',gpReason:'process',purpose:'Printing'})]});a.run(fs.readFileSync(path.join(REPO,'js/vendor-pass.js'),'utf8'));
    const {pre,ch,r}=await drive(a,"window.gpCloseShort('GP-004','torn at the vendor',{damaged:'1',missing:String(_gpSentQtyForPass(allPasses[0])-_gpReturnedSoFar('GP-004')-1)})");must(r,'close short');
    if(!/"damaged":1,"missing":\d/.test(JSON.stringify(ch)))throw new Error('the numbers are not in what was written: '+JSON.stringify(ch));await same(pre,ch,MGR,'close short');});
  await mgr('gpTrackReturn',GARM({expectReturn:false,rev:2}),"window.gpTrackReturn('GP-004')");
  await mgr('gpReopen',GARM({expectReturn:false,closedShort:true,closedAt:5,returnStatus:'Closed short',rev:4}),"window.gpReopen('GP-004','more is coming')");
  await t('C: gpeEdit (a direct edit) - accepted for the four, refused for everyone else',async()=>{
    const a=mkApp('abbas',{passes:[GARM()]});const {pre,ch,r}=await drive(a,'gpeEdit("GP-004",'+J({baseRev:3,reason:'wrong colour',fields:{article:'Tee Navy',spec:'Navy'}})+')');must(r,'edit');await same(pre,ch,MGR,'gpeEdit');});
  await t('C: raw manager refusals: rev +2, a log that shrinks, a log entry by someone else, a changed id / gpType / sale / rollCodes, an unknown key, voided by a non-owner',async()=>{
    const pre={'gatepasses/GP-004':GARM({log:[{at:1,by:'abbas',byName:'A',action:'edit'}]}),'gatepasses/GP-040':SALE(),'gatepasses/GP-030':ISSUE()};
    const up=(p,data,w)=>replay(pre,[{op:'update',path:'gatepasses/'+p,data}],w);
    await lbl('good: rev +1 with the log grown by the caller',assertSucceeds(up('GP-004',{dest:'Y',rev:4,log:[{at:1,by:'abbas',byName:'A',action:'edit'},{at:2,by:'mustafa',byName:'M',action:'edit'}]},'mustafa')));
    await lbl('rev +2',assertFails(up('GP-004',{dest:'Y',rev:5},'abbas')));
    await lbl('rev down',assertFails(up('GP-004',{dest:'Y',rev:2},'abbas')));
    await lbl('log shrinks to nothing',assertFails(up('GP-004',{rev:4,log:[]},'abbas')));
    await lbl('log grows by two',assertFails(up('GP-004',{rev:4,log:[{at:1,by:'abbas'},{at:2,by:'abbas'},{at:3,by:'abbas'}]},'abbas')));
    await lbl('last log entry by someone else',assertFails(up('GP-004',{rev:4,log:[{at:1,by:'abbas'},{at:2,by:'afnan'}]},'abbas')));
    await lbl('gpType changed',assertFails(up('GP-004',{gpType:'fabric'},'afnan')));
    await lbl('sale removed',assertFails(up('GP-040',{sale:null},'afnan')));
    await lbl('rollCodes changed on an issue',assertFails(up('GP-030',{rollCodes:['R9']},'afnan')));
    await lbl('inventoryKey changed',assertFails(up('GP-030',{inventoryKey:'x'},'afnan')));
    await lbl('id changed',assertFails(up('GP-004',{id:'GP-009'},'afnan')));
    await lbl('an unknown key',assertFails(up('GP-004',{isAdmin:true},'afnan')));
    for(const w of ['abbas','mustafa'])await lbl('voided by '+w,assertFails(up('GP-004',{voided:{at:NOW,by:w,byName:w,reason:'x'}},w)));
    for(const w of OWN)await lbl('voided by '+w,assertSucceeds(up('GP-004',{voided:{at:NOW,by:w,byName:w,reason:'x'}},w)));
    for(const w of ['arfat','uzaib','raees','umair'])await lbl('plain edit by '+w,assertFails(up('GP-004',{dest:'Y'},w)));});

  // ===================================================================== D. REQUESTS (create, decide) and VOID / DELETE
  await t('D: gpeRequest (edit) by Uzaib, gpeRequest (removal) by Raees - any signed-in person asks; QA / signed-out cannot',async()=>{
    const a=mkApp('uzaib',{passes:[GARM()]});const {pre,ch,r}=await drive(a,'gpeRequest("edit","GP-004",'+J({baseRev:3,reason:'wrong colour',fields:{article:'Tee Navy',spec:'Navy'}})+')');must(r,'request edit');
    if(!ch.some(c=>/^gatepass_edit_requests\//.test(c.path)))throw new Error('no request written');
    await same(pre,ch,ALL,'edit request');
    const b=mkApp('raees',{passes:[GARM()]});const d2=await drive(b,'gpeRequest("void","GP-004",'+J({reason:'entered by mistake'})+')');must(d2.r,'request void');await same(d2.pre,d2.ch,ALL,'void request');});
  await t('D: gpeRequestReturnVoid by Umair - any signed-in person',async()=>{
    const a=mkApp('umair',withRet());const {pre,ch,r}=await drive(a,'gpeRequestReturnVoid("RET-011","entered twice")');must(r,'return void request');await same(pre,ch,ALL,'return void request');});
  const reqFix=async(kind)=>{ // a pending request made by Uzaib, ready for deciding; returns {pre-state map, id}
    const a=mkApp('uzaib',{passes:[GARM()]});
    const code=kind==='edit'?'gpeRequest("edit","GP-004",'+J({baseRev:3,reason:'wrong colour',fields:{article:'Tee Navy',spec:'Navy'}})+')':'gpeRequest("void","GP-004",'+J({reason:'entered by mistake'})+')';
    const r=await a.run(code);must(r,'make request');return{a,id:r.request.id};};
  await t('D: gpeApprove (an EDIT request) - the four managers; refused for Arfat, Raees, Umair, Uzaib',async()=>{
    const {a,id}=await reqFix('edit');a.ctx.session=SESS('abbas');
    const {pre,ch,r}=await drive(a,'gpeApprove('+J(id)+')');must(r,'approve edit');await same(pre,ch,MGR,'approve edit');});
  await t('D: gpeApprove (a REMOVAL request) - owners only; Mustafa and Abbas are refused at the rules',async()=>{
    const {a,id}=await reqFix('void');a.ctx.session=SESS('afnan');
    const {pre,ch,r}=await drive(a,'gpeApprove('+J(id)+')');must(r,'approve void');await same(pre,ch,OWN,'approve void');});
  await t('D: gpeReject (an edit request) by a manager; (a removal request) by an owner',async()=>{
    const e=await reqFix('edit');e.a.ctx.session=SESS('mustafa');
    const d1=await drive(e.a,'gpeReject('+J(e.id)+',"not now")');must(d1.r,'reject edit');await same(d1.pre,d1.ch,MGR,'reject edit');
    const v=await reqFix('void');v.a.ctx.session=SESS('ammar');
    const d2=await drive(v.a,'gpeReject('+J(v.id)+',"keep it")');must(d2.r,'reject void');await same(d2.pre,d2.ch,OWN,'reject void');});
  await t('D: gpeRemove (a direct void, with a return-free pass) - owners only',async()=>{
    const a=mkApp('afnan',{passes:[GARM({expectReturn:false})]});const {pre,ch,r}=await drive(a,'gpeRemove("GP-004",'+J({reason:'entered by mistake'})+')');must(r,'remove');await same(pre,ch,OWN,'void');});
  await t('D: gpeDeleteForGood (a void pass) - owners only; Mustafa is refused (the pass is not a fabric issue)',async()=>{
    const a=mkApp('afnan',{passes:[GARM({voided:{at:NOW-100,by:'afnan',byName:'Afnan',reason:'x'}})]});const {pre,ch,r}=await drive(a,'gpeDeleteForGood("GP-004","a test entry")');must(r,'delete for good');await same(pre,ch,OWN,'hard delete');});
  await t('D: deleting a FABRIC ISSUE (the Fabric page\'s own delete): owners and Mustafa; not Abbas, not Arfat, not the floor',async()=>{
    const pre={'gatepasses/GP-030':ISSUE()};const ch=[{op:'delete',path:'gatepasses/GP-030'}];
    await same(pre,ch,['afnan','ammar','mustafa'],'delete an issue');});
  await t('D: deleting a fabric OUT pass (it has a reason) or a garments pass: owners only',async()=>{
    const pre={'gatepasses/GP-004':GARM(),'gatepasses/GP-010':ISSUE({id:'GP-010',gpReason:'process',poId:undefined})};
    await same(pre,[{op:'delete',path:'gatepasses/GP-004'}],OWN,'delete garments');await same(pre,[{op:'delete',path:'gatepasses/GP-010'}],OWN,'delete fabric out');});

  // ===================================================================== E. the Fabric page's own updates, cashLedgerId
  await t('E: the Fabric registry\'s label save and issue edit (fabric.js:1956, :2108) - the four managers; Arfat and the floor are refused (Arfat\'s Fabric-page edit is closed by this publish)',async()=>{
    const pre={'gatepasses/GP-030':ISSUE()};
    await same(pre,[{op:'update',path:'gatepasses/GP-030',data:{regIncomplete:true,regLabels:[{text:'wash',bg:'#fff',fg:'#000'}]}}],MGR,'labels');
    await same(pre,[{op:'update',path:'gatepasses/GP-030',data:{poId:'PO-8',articleName:'A',articleCode:'GD016',cutMaster:'Alam',spec:'PO PO-8 · GD016',sizeBreakdown:[{size:'M',bundles:[10]}],cutQty:10,plannedQty:10,totalBundles:1,avgConsumption:2,totalUnits:10,editedAt:NOW,editedBy:'Mustafa'}}],MGR,'issue edit');});
  await t('E: cashLedgerId on a sale pass (written right after the issue): any signed-in person, ONCE; not on a non-sale pass; not changed',async()=>{
    const pre={'gatepasses/GP-040':SALE(),'gatepasses/GP-004':GARM(),'gatepasses/GP-041':SALE({id:'GP-041',cashLedgerId:'E1'})};
    await same(pre,[{op:'update',path:'gatepasses/GP-040',data:{cashLedgerId:'E7'}}],ALL,'cashLedgerId');
    await lbl('non-sale pass',assertFails(replay(pre,[{op:'update',path:'gatepasses/GP-004',data:{cashLedgerId:'E7'}}],'uzaib')));
    await lbl('already set',assertFails(replay(pre,[{op:'update',path:'gatepasses/GP-041',data:{cashLedgerId:'E8'}}],'uzaib')));
    await lbl('already set, even by a manager',assertSucceeds(replay(pre,[{op:'update',path:'gatepasses/GP-041',data:{cashLedgerId:'E8'}}],'afnan')));});
  await t('E: a floor person cannot touch any other pass key (dest, expectReturn alone, items, voided) - and old cached-client shapes',async()=>{
    const pre={'gatepasses/GP-004':GARM()};
    for(const [n,d] of [['dest',{dest:'Z'}],['expectReturn alone',{expectReturn:false}],['items',{items:[]}],['voided',{voided:{at:1,by:'uzaib'}}],['returnedQty alone',{returnedQty:70}],['rev',{rev:4}]])
      for(const w of ['uzaib','raees','umair','arfat'])await lbl(n+' by '+w,assertFails(replay(pre,[{op:'update',path:'gatepasses/GP-004',data:d}],w)));
    // an OLD cached client records a return as setDoc(return) then updateDoc(pass) in separate writes: the second is refused
    await lbl('the old return flow: the return alone is refused (no pass patch in the commit)',assertFails(replay({'counters/main':{returns:11},'gatepasses/GP-004':GARM()},[{op:'set',path:'returns/RET-012',data:{id:'RET-012',ts:NOW,gpNum:'GP-004',returnedQty:30,cumulative:30,status:'Partial',date:'2026-12-05',receivedBy:'Uzaib',notes:''}}],'uzaib')));});

  // ===================================================================== F. raw request shapes
  await t('F: requests - create refused for a spoofed requestedBy, a pre-approved status, a bad type, a foreign key; decisions: who, what, once; delete owners',async()=>{
    const rq=o=>Object.assign({id:'rq1',v:3,ts:NOW,type:'gp',action:'edit',kind:'edit',targetId:'GP-004',targetRev:3,proposedData:{article:'X'},currentData:{article:'Y'},requestedBy:'uzaib',requestedByName:'Uzaib',requestedByRole:'viewer',status:'pending',reason:'abc',reviewedBy:'',reviewedByName:'',reviewedAt:0,reviewNote:''},o||{});
    const put=(o,w)=>replay({},[{op:'set',path:'gatepass_edit_requests/rq1',data:rq(o)}],w||'uzaib');
    await lbl('good',assertSucceeds(put()));
    for(const [n,o] of [['requestedBy spoofed',{requestedBy:'afnan'}],['status approved',{status:'approved'}],['reviewedBy set',{reviewedBy:'afnan'}],['type invented',{type:'gate'}],['action invented',{action:'wipe'}],['id mismatch',{id:'rq2'}],['unknown key',{isAdmin:true}],['reason of 501',{reason:'x'.repeat(501)}],['proposedData a string',{proposedData:'x'}]])
      await lbl('create refused: '+n,assertFails(put(o)));
    await lbl('QA',assertFails(put({},'qa')));await lbl('signed out',assertFails(put({},'anon')));
    const pend=o=>({'gatepass_edit_requests/rq1':rq(o)});
    const dec=(pre,d,w)=>replay(pre,[{op:'update',path:'gatepass_edit_requests/rq1',data:d}],w);
    const ok={status:'approved',reviewedBy:'x',reviewedByName:'X',reviewedAt:NOW,outcome:'edited'};
    for(const w of MGR)await lbl('an edit request decided by '+w,assertSucceeds(dec(pend(),Object.assign({},ok,{reviewedBy:w}),w)));
    for(const w of ['arfat','raees','umair','uzaib'])await lbl('an edit request decided by '+w,assertFails(dec(pend(),Object.assign({},ok,{reviewedBy:w}),w)));
    for(const w of OWN)await lbl('a removal request decided by '+w,assertSucceeds(dec(pend({kind:'void',action:'delete'}),Object.assign({},ok,{reviewedBy:w}),w)));
    for(const w of ['mustafa','abbas'])await lbl('a removal request decided by '+w,assertFails(dec(pend({kind:'void',action:'delete'}),Object.assign({},ok,{reviewedBy:w}),w)));
    await lbl('a return-void request: owners only',assertFails(dec(pend({kind:'return-void',type:'return',action:'delete'}),Object.assign({},ok,{reviewedBy:'abbas'}),'abbas')));
    await lbl('an OLD-shaped gp edit request (no kind): managers',assertSucceeds(dec(pend({kind:undefined}),Object.assign({},ok,{reviewedBy:'abbas'}),'abbas')));
    await lbl('reviewedBy spoofed',assertFails(dec(pend(),Object.assign({},ok,{reviewedBy:'afnan'}),'abbas')));
    await lbl('status back to pending',assertFails(dec(pend(),{status:'pending',reviewedBy:'abbas'},'abbas')));
    await lbl('a decided request is not decided again',assertFails(dec(pend({status:'approved'}),Object.assign({},ok,{status:'rejected',reviewedBy:'abbas'}),'abbas')));
    await lbl('changing the request itself (reason / proposedData)',assertFails(dec(pend(),{reason:'other',status:'approved',reviewedBy:'abbas'},'abbas')));
    await lbl('proposedData rewritten while approving',assertFails(dec(pend(),Object.assign({},ok,{reviewedBy:'abbas',proposedData:{article:'Z'}}),'abbas')));
    for(const w of OWN)await lbl('delete by '+w,assertSucceeds(replay(pend(),[{op:'delete',path:'gatepass_edit_requests/rq1'}],w)));
    for(const w of ['mustafa','abbas','uzaib'])await lbl('delete by '+w,assertFails(replay(pend(),[{op:'delete',path:'gatepass_edit_requests/rq1'}],w)));});

  // ===================================================================== G. optional extras (Stage 10): gateOut, photos, settings flags
  const SET=(o)=>({schema:1,rev:1,updatedAt:NOW,updatedBy:'mustafa',log:[{at:NOW,by:'mustafa',byName:'M',reason:'turn it on',fields:['extra'],rev:1}]});
  const setWith=(flags)=>Object.assign(SET(),flags);
  await t('G: gp_settings extras (extraQr, extraGateOut, extraPhotos, extraBarcode): afnan / ammar / mustafa set them; others are refused; a non-boolean is refused',async()=>{
    for(const k of ['extraQr','extraGateOut','extraPhotos','extraBarcode']){
      for(const w of ['afnan','ammar','mustafa']){await env.clearFirestore();await assertSucceeds(setDoc(doc(as(P[w]),'gp_settings','main'),Object.assign(setWith({[k]:true}),{updatedBy:w,log:[{at:NOW,by:w,byName:'x',reason:'turn it on',fields:[k],rev:1}]})));}
      for(const w of ['abbas','arfat','raees','umair','uzaib']){await env.clearFirestore();await assertFails(setDoc(doc(as(P[w]),'gp_settings','main'),Object.assign(setWith({[k]:true}),{updatedBy:w,log:[{at:NOW,by:w,byName:'x',reason:'turn it on',fields:[k],rev:1}]})));}
      await env.clearFirestore();await assertFails(setDoc(doc(as(P.mustafa),'gp_settings','main'),setWith({[k]:'yes'})));
      await env.clearFirestore();await assertFails(setDoc(doc(as(P.mustafa),'gp_settings','main'),setWith({[k]:1})));}
    await env.clearFirestore();await assertFails(setDoc(doc(as(P.mustafa),'gp_settings','main'),setWith({extraOther:true})));});
  const settingsOn=(flags)=>({'gp_settings/main':setWith(flags)});
  await t('G: gateOut - refused while extraGateOut is OFF or the settings document is missing; once ON, any signed-in person sets it ONCE; shape and identity bound; only an owner changes it',async()=>{
    const go=(o)=>({at:NOW,by:'uzaib',byName:'Uzaib',note:'left at 5pm'});
    const up=(pre,d,w)=>replay(pre,[{op:'update',path:'gatepasses/GP-004',data:d}],w);
    const base=Object.assign({'gatepasses/GP-004':GARM()});
    await lbl('no settings document',assertFails(up(base,{gateOut:go()},'uzaib')));
    await lbl('flag false',assertFails(up(Object.assign({},base,settingsOn({extraGateOut:false})),{gateOut:go()},'uzaib')));
    const on=Object.assign({},base,settingsOn({extraGateOut:true}));
    for(const w of ALL)await lbl('set by '+w,assertSucceeds(up(on,{gateOut:Object.assign(go(),{by:w})},w)));
    await lbl('QA',assertFails(up(on,{gateOut:go()},'qa')));
    await lbl('by spoofed',assertFails(up(on,{gateOut:Object.assign(go(),{by:'afnan'})},'uzaib')));
    await lbl('at a week old',assertFails(up(on,{gateOut:Object.assign(go(),{at:NOW-7*86400000})},'uzaib')));
    await lbl('an extra key',assertFails(up(on,{gateOut:Object.assign(go(),{extra:1})},'uzaib')));
    await lbl('missing by',assertFails(up(on,{gateOut:{at:NOW}},'uzaib')));
    await lbl('note over 300',assertFails(up(on,{gateOut:Object.assign(go(),{note:'x'.repeat(301)})},'uzaib')));
    await lbl('gateOut together with another key',assertFails(up(on,{gateOut:go(),dest:'Z'},'uzaib')));
    const done=Object.assign({},on,{'gatepasses/GP-004':GARM({gateOut:go()})});
    await lbl('a second set by the floor',assertFails(up(done,{gateOut:Object.assign(go(),{note:'again'})},'uzaib')));
    await lbl('cleared by a manager who is not an owner',assertFails(up(done,{gateOut:null},'mustafa')));
    await lbl('changed by an owner',assertSucceeds(up(done,{gateOut:Object.assign(go(),{note:'corrected',by:'afnan'})},'afnan')));});
  await t('G: photos - refused while extraPhotos is OFF; once ON any signed-in person adds ONE at a time (max 6, a Cloudinary https URL); a manager removes',async()=>{
    const ph=(n,w)=>Array.from({length:n},(_,i)=>({url:'https://res.cloudinary.com/demo/image/upload/p'+i+'.jpg',at:NOW,by:i===n-1?(w||'uzaib'):'uzaib'}));
    const up=(pre,d,w)=>replay(pre,[{op:'update',path:'gatepasses/GP-004',data:d}],w);
    const mk=(n,flag)=>Object.assign({'gatepasses/GP-004':GARM(n?{photos:ph(n)}:{})},settingsOn({extraPhotos:flag}));
    await lbl('flag off',assertFails(up(mk(0,false),{photos:ph(1)},'uzaib')));
    for(const w of ALL)await lbl('add the first by '+w,assertSucceeds(up(mk(0,true),{photos:ph(1,w)},w)));
    await lbl('add a second',assertSucceeds(up(mk(1,true),{photos:ph(2,'raees')},'raees')));
    await lbl('add the sixth',assertSucceeds(up(mk(5,true),{photos:ph(6,'umair')},'umair')));
    await lbl('a seventh',assertFails(up(mk(6,true),{photos:ph(7)},'uzaib')));
    await lbl('two at once',assertFails(up(mk(0,true),{photos:ph(2)},'uzaib')));
    await lbl('not a Cloudinary URL',assertFails(up(mk(0,true),{photos:[{url:'https://evil.test/x.jpg',at:NOW,by:'uzaib'}]},'uzaib')));
    await lbl('a lookalike host',assertFails(up(mk(0,true),{photos:[{url:'https://res.cloudinary.com.evil.test/x.jpg',at:NOW,by:'uzaib'}]},'uzaib')));
    await lbl('http, not https',assertFails(up(mk(0,true),{photos:[{url:'http://res.cloudinary.com/x.jpg',at:NOW,by:'uzaib'}]},'uzaib')));
    await lbl('by spoofed',assertFails(up(mk(0,true),{photos:ph(1,'afnan')},'uzaib')));
    await lbl('an extra key on the photo',assertFails(up(mk(0,true),{photos:[{url:'https://res.cloudinary.com/x.jpg',at:NOW,by:'uzaib',x:1}]},'uzaib')));
    await lbl('the floor removes one',assertFails(up(mk(2,true),{photos:ph(1)},'uzaib')));
    for(const w of MGR)await lbl('a manager removes one ('+w+')',assertSucceeds(up(mk(2,true),{photos:ph(1)},w)));});

  // ===================================================================== G2. Stage 10's REAL writers (js/gp-extras.js, js/gp-parties.js) replayed through the Stage 9 rules (integration 5)
  const X_FILES=['js/gp-core.js','js/gatepass.js','js/gp-parties.js','js/gp-edit.js','js/gp-extras.js'];
  const mkX=(user,o)=>{o=o||{};
    const f=makeFs();const passes=(o.passes||[GARM()]).map(clone);passes.forEach(p=>f.put('gatepasses/'+p.id,p));
    const sd=o.settings?setWith(o.settings):null;if(sd)f.put('gp_settings/main',sd);
    const a=loadApp({files:X_FILES,session:SESS(user),globals:Object.assign({},f.api,{Date:FixedDate,allPasses:passes.map(clone),allReturns:[],allGPEditRequests:[],gpActiveTab:'registry',
      logActivity:async()=>{},uploadToCloudinary:async file=>'https://res.cloudinary.com/demo/image/upload/v1/'+file.name+'.jpg'})});
    a.run('_gpp.settingsLoaded=true;_gpp.settingsDoc='+J(sd||{})+';');
    a.fs=f;return a;};
  const IMG={name:'p1',type:'image/jpeg',size:200000};
  await t('G2: the REAL gpxMarkGone (flag on) - written exactly as the app produces it (only gateOut, no rev, no log): accepted for every signed-in person, refused for QA and signed-out',async()=>{
    const a=mkX('uzaib',{settings:{extraGateOut:true}});
    const d=await drive(a,"gpxMarkGone('GP-004',{note:'left at 5pm'})");must(d.r,'mark gone');
    if(J(Object.keys(d.ch[0].data))!==J(['gateOut']))throw new Error('the writer wrote more than gateOut: '+J(Object.keys(d.ch[0].data)));
    await same(d.pre,d.ch,ALL,'gpxMarkGone');});
  await t('G2: the REAL gpxMarkGone with the flag OFF is refused by the app itself, and a raw write of the same patch is refused by the rules',async()=>{
    const on=mkX('uzaib',{settings:{extraGateOut:true}});const d=await drive(on,"gpxMarkGone('GP-004',{})");must(d.r,'mark gone');
    const off=mkX('uzaib',{settings:{extraGateOut:false}});const r=await off.run("gpxMarkGone('GP-004',{})");if(r.ok!==false||r.code!=='off')throw new Error('the app did not refuse: '+J(r));
    await lbl('rules, flag false',assertFails(replay(Object.assign({},d.pre,{'gp_settings/main':setWith({extraGateOut:false})}),d.ch,'uzaib')));});
  await t('G2: the REAL gpxClearGateOut - owners only (the rules agree with the app)',async()=>{
    const a=mkX('afnan',{settings:{extraGateOut:true},passes:[GARM({gateOut:{at:NOW,by:'uzaib',byName:'Uzaib'}})]});
    const d=await drive(a,"gpxClearGateOut('GP-004',{reason:'marked by mistake'})");must(d.r,'clear gate out');
    await lbl('afnan',assertSucceeds(replay(d.pre,d.ch,'afnan')));
    for(const w of others(OWN).concat(['qa','anon']))await lbl('denied '+w,assertFails(replay(d.pre,retarget(d.ch,'afnan',w),w)));});
  await t('G2: the REAL gpxAddPhoto (flag on) - the app writes only the photos list: accepted for every signed-in person, one at a time, refused for QA and signed-out',async()=>{
    const a=mkX('uzaib',{settings:{extraPhotos:true}});
    const d=await drive(a,"gpxAddPhoto('GP-004',"+J(IMG)+")");must(d.r,'add photo');
    if(J(Object.keys(d.ch[0].data))!==J(['photos']))throw new Error('the writer wrote more than photos: '+J(Object.keys(d.ch[0].data)));
    await same(d.pre,d.ch,ALL,'gpxAddPhoto');
    const six=mkX('abbas',{settings:{extraPhotos:true},passes:[GARM({photos:Array.from({length:5},(_,i)=>({url:'https://res.cloudinary.com/demo/image/upload/p'+i+'.jpg',at:NOW,by:'uzaib'}))})]});
    const d6=await drive(six,"gpxAddPhoto('GP-004',"+J(IMG)+")");must(d6.r,'sixth photo');await same(d6.pre,d6.ch,ALL,'sixth photo');});
  await t('G2: the REAL gpxRemovePhoto - as the app writes it (photos, updatedAt, updatedBy, rev+1, log): accepted for Abbas, Mustafa, Afnan, Ammar; refused for everyone else',async()=>{
    const U1='https://res.cloudinary.com/demo/image/upload/v1/a.jpg',U2='https://res.cloudinary.com/demo/image/upload/v1/b.jpg';
    for(const w of MGR){
      const a=mkX(w,{settings:{extraPhotos:true},passes:[GARM({photos:[{url:U1,at:NOW,by:'uzaib'},{url:U2,at:NOW,by:'uzaib'}]})]});
      const d=await drive(a,"gpxRemovePhoto('GP-004',"+J(U1)+",{reason:'wrong pass'})");must(d.r,'remove photo as '+w);
      await lbl('remove as '+w,assertSucceeds(replay(d.pre,d.ch,w)));
      if(w==='abbas')for(const o of others(MGR).concat(['qa','anon']))await lbl('denied '+o,assertFails(replay(d.pre,JSON.parse(J(d.ch).split('Abbas').join(o==='qa'||o==='anon'?'Claude':o[0].toUpperCase()+o.slice(1))),o)));}});
  await t('G2: the REAL gppSaveSettings with the four extras - mustafa / afnan / ammar accepted (create and a later change), everyone else refused',async()=>{
    const a=mkX('mustafa');a.run("_gpp.settingsDoc=null;_gpp.settingsLoaded=true;");
    const d=await drive(a,"gppSaveSettings(Object.assign({},gpcSettings({}).values,{extraQr:true,extraGateOut:true,extraPhotos:true,extraBarcode:true}),'turn the extras on')");must(d.r,'save settings');
    const dd=d.ch.find(c=>c.path==='gp_settings/main');if(!dd||!dd.data.extraQr||!dd.data.extraBarcode)throw new Error('the four flags are not in the document the writer built: '+J(dd&&Object.keys(dd.data)));
    await same(d.pre,d.ch,['afnan','ammar','mustafa'],'gppSaveSettings (create)');
    const b=mkX('ammar',{settings:{extraQr:true}});b.run("_gpp.settingsDoc="+J(setWith({extraQr:true}))+";_gpp.settingsLoaded=true;");
    const d2=await drive(b,"gppSaveSettings(Object.assign({},gpcSettings(_gpp.settingsDoc).values,{extraPhotos:true,extraQr:false}),'photos yes, qr no')");must(d2.r,'save settings 2');
    await same(d2.pre,d2.ch,['afnan','ammar','mustafa'],'gppSaveSettings (change)');});
  await t('G2: the REAL gpxFlags only read `true`: the document written by the real settings writer switches the real flags',async()=>{
    const a=mkX('mustafa');a.run("_gpp.settingsDoc=null;_gpp.settingsLoaded=true;");
    const r=await a.run("gppSaveSettings(Object.assign({},gpcSettings({}).values,{extraGateOut:true}),'gate out on')");must(r,'save');
    if(J(a.run('gpxFlags()'))!==J({qr:false,gateOut:true,photos:false,barcode:false}))throw new Error('flags: '+J(a.run('gpxFlags()')));});
  // ===================================================================== Z. source invariants: every key a real writer sets is in the rules' create list
  await t('Z: every key the app\'s pass builders write is in the rules\' create list (gatepass.js form, fabric.js issue, the Stage 7 fields)',async()=>{
    const rules=fs.readFileSync(path.join(REPO,'firestore.rules'),'utf8');
    const m=/function gpPassCreateKeys\(\) \{\s*return \[([\s\S]*?)\];/.exec(rules);if(!m)throw new Error('gpPassCreateKeys not found');
    const allowed=new Set(m[1].match(/'([A-Za-z0-9_]+)'/g).map(x=>x.slice(1,-1)));
    const topKeys=(src)=>{const out=[];let depth=0,cur='',q='';for(const c of src){if(q){cur+=c;if(c===q)q='';continue;}if(c==="'"||c==='"'||c==='`'){q=c;cur+=c;continue;}
      if('([{'.includes(c))depth++;if(')]}'.includes(c))depth--;if(c===','&&depth===0){out.push(cur);cur='';}else cur+=c;}if(cur.trim())out.push(cur);
      return out.map(p=>p.trim()).filter(p=>p&&!p.startsWith('...')).map(p=>(/^([A-Za-z_][A-Za-z0-9_]*)\s*(:|$)/.exec(p)||[])[1]).filter(Boolean);};
    const grab=(file,re)=>{const s=fs.readFileSync(path.join(REPO,file),'utf8');const mm=re.exec(s);if(!mm)throw new Error('literal not found in '+file+': '+re);return topKeys(mm[1]);};
    const fab=grab('js/fabric.js',/const buildPass=\(n,gpId\)=>\(\{([\s\S]*?)\}\);\n/);
    const base=grab('js/gatepass.js',/const baseFields=\{([\s\S]*?)\};\n/);
    const keys=fab.concat(base,['gpType','fabricUnit','fabricQty','rollsCount','rollCodes','fabricType','fabricGsm','fabricColor','inventoryKey','boras','items','totalUnits','totalWeight','totalLength','expectReturn','assetItems','totalBundles','sourceVendor']);
    const missing=keys.filter(k=>!allowed.has(k));
    if(!fab.length||!base.length)throw new Error('could not read the builders');
    if(missing.length)throw new Error('written by the app but not allowed by the rules: '+missing.join(', '));
    // every key on a real pass (the live key union, recorded by the 11 Dec 2026 read-only dump) is writable at create or by update
    const live=['name','issuer','purpose','items','dest','date','article','boras','ts','totalWeight','totalUnits','id','time','gpType','spec','updatedAt','updatedBy','fabricColor','regLabels','inventoryKey','sizeBreakdown','consumptionUnit','cutQty','fabricUnit','fabricUsed','poId','fabricGsm','regIncomplete','rollCodes','fabricQty','fabricType','avgConsumption','totalBundles','plannedQty','totalLength','articleCode','rollsCount','articleName','cutMaster','expectReturn','expectedBack','gpReason','fabrics','partialRolls','fabricCount','partialCount','sourceVendor','ribRolls','ribColor','ribGsm','ribType','ribWeight','ribPct','ribRollCodes','assetItems','editedAt','editedBy'];
    const um=/function gpPassUpdateKeys\(\) \{\s*return gpPassCreateKeys\(\)\.concat\(\[([\s\S]*?)\]\);/.exec(rules);const upd=new Set(Array.from(allowed).concat(um[1].match(/'([A-Za-z0-9_]+)'/g).map(x=>x.slice(1,-1))));
    const gone=live.filter(k=>!upd.has(k));if(gone.length)throw new Error('live pass keys no rule lets be written: '+gone.join(', '));});
};
