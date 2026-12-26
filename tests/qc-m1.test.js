/* QC M1: LIVE SYNC (17 Dec 2026): js/qc-live.js + the hooks in js/qc-dept.js, js/production.js, js/ph-data.js, js/ph-mod-afloat.js.

   Simulated DEVICES (tests/qc-m0-kit.js: the REAL app files in one vm context each, their own page copy) over ONE shared in-memory Firestore
   (tests/qc-m0-fs.js, optimistic transactions) that now also has a fake `onSnapshot` the way the SDK calls it (tests/qc-m1-fs.js: first snapshot,
   docChanges, "removed" when a document leaves a query, offline = cached copy with fromCache, errors). The OBSERVER device renders the real QC
   Department page (tests/ph-dom.js) with fake timers; the ACTOR devices press the real writers (phQcAddLot, qcRecord, bstockAssign ...).
   Proves LOGIC over a stand-in: NOT real Firestore, real latency, billing, a phone or a real browser. Each guard is REVERTED once in a scratch
   copy of its source and the named check must fail. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {suite}=require('./harness');
const domkit=require('./ph-dom');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK,REPO}=require('./qc-m0-kit');
const {installLive,fakeTimers,richDom,settle}=require('./qc-m1-fs');
const J=JSON.stringify;
const read=f=>fs.readFileSync(path.join(REPO,f),'utf8');

const DEPT='js/qc-dept.js',LIVE='js/qc-live.js',PRO='js/production.js',PHD='js/ph-data.js',AFL='js/ph-mod-afloat.js';
const M=(file,from,to)=>({[file]:[[from,to]]});

function loadInto(ctx,f,mut){
  let src=read(f);
  ((mut||{})[f]||[]).forEach(([x,y])=>{if(src.indexOf(x)<0)throw new Error('mutation target missing in '+f+': '+x);src=src.split(x).join(y);});
  vm.runInContext(src,ctx,{filename:f});
}
/* the observer: a person with the QC Department page open (real page, DOM, fake timers) */
async function observer(S,user,mut,o){
  o=o||{};
  const dev=makeDevice(S,user,'obs-'+user,{page:'qc-dept',extraFiles:['js/ph-i18n.js'],mut});
  const ctx=dev.app.ctx;
  const dom=domkit.install(ctx);richDom(dom,ctx.document);
  const T=fakeTimers(ctx);
  const L=installLive(S,dev.fsst,ctx);
  if(o.noSnapshot)ctx.onSnapshot=undefined;
  ctx.history={replaceState(){}};
  ctx.window.showPage=function(id){ctx.currentPage=id;return Promise.resolve();};
  ['js/qc-shared.js','js/qc-confirms.js','js/ph-mod-afloat.js','js/qc-dept.js'].concat(o.noLive?[]:['js/qc-live.js']).forEach(f=>loadInto(ctx,f,mut));
  if(typeof ctx.phI18nSetLang==='function')ctx.phI18nSetLang('en');
  await dev.refresh();
  ctx.currentPage='qc-dept';
  const O={dev,ctx,dom,T,L,S,
    R:c=>dev.app.run(c),
    render(){ctx.document.getElementById('main-content').textContent='';ctx.qcdRenderPage(ctx.document.getElementById('main-content'));},
    async pump(n){await settle(n||10);T.advance(100);await settle(n||10);},
    text:id=>{const n=ctx.document.getElementById(id);return n?n.textContent:'';},
    status:()=>JSON.parse(dev.app.run('JSON.stringify(qclStatusInfo())')),
    po:k=>JSON.parse(dev.app.run('JSON.stringify(allPOs.find(function(p){return p.fbKey==='+J(k)+';})||null)')),
    row:k=>dom.all(dom.body,n=>n.getAttribute&&n.getAttribute('data-po')===k)[0]||null,
    focusout(){(dev.app.state.listeners.focusout||[]).forEach(f=>f({}));}
  };
  return O;
}
const sumDisp=(po,size,kind)=>((po&&po.qcDispositions)||[]).filter(e=>e.size===size&&(!kind||e.kind===kind)).reduce((a,e)=>a+e.qty,0);
async function world(mut,o){
  CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;
  const S=makeStore();seed(S);
  const obs=await observer(S,'afnan',mut,o);
  return{S,obs,actor:u=>makeDevice(S,u,u,{mut})};
}

const SC={};
/* 1. listeners: which, when, and that they go away */
SC.listeners=async mut=>{
  const w=await world(mut),o=w.obs;
  o.render();await o.pump();
  const first=o.L.activePaths();
  const n1=o.L.attached;
  // the same wants again, and switching tabs back and forth, attach nothing new
  o.R('qclWant("qc");qclWant("qc");qclStart()');o.R('qcdSetTab("barcode");qcdSetTab("live");');await o.pump();
  const n2=o.L.attached;
  o.R('qcdSetTab("bstock")');await o.pump();
  const withB=o.L.activePaths();
  // an old standalone id that is an ALIAS of a tab opens the department: the listeners stay
  o.R('window.showPage("bstock")');await o.pump();
  const afterAlias=o.L.active.size;
  o.R('window.showPage("dashboard")');await o.pump();
  const afterLeave=o.L.active.size,att=o.L.attached,det=o.L.detached;
  const stopped=o.status();
  o.R('window.showPage("qc-dept")');o.render();await o.pump();
  return{
    'opening the page on Live POs attaches exactly: three PO listeners and the reconciliations + lots':first.join()==='po_qc_lots,po_qc_recon,pos,pos,pos'&&n1===5,
    'asking for the same data again, or switching tabs, attaches no second listener':n2===n1,
    'the B-Stock tab adds the two B-stock listeners and nothing else':withB.join()==='bstock_cartons,bstock_items,po_qc_lots,po_qc_recon,pos,pos,pos',
    'an alias id of a tab (the old standalone page) keeps the listeners':afterAlias===7,
    'leaving the page leaves NO listener running (every one detached)':afterLeave===0&&det===att,
    'after leaving, the indicator says not live':stopped.state==='off',
    'coming back attaches them again':o.L.active.size===5
  };
};
/* 2. the indicator */
SC.indicator=async mut=>{
  const w=await world(mut),o=w.obs;
  o.render();
  const before=o.status();
  await o.pump();
  const live=o.status();
  const headLive=o.text('qcd-live');
  // offline: the phone loses its connection
  w.obs.dev.offline(true);(o.dev.app.state.listeners['window:offline']||[]).forEach(f=>f({}));o.L.fireAll();await o.pump();
  const off=o.status(),offText=o.text('qcd-live'),banner=o.text('qcd-livebanner');
  // back online
  w.obs.dev.offline(false);(o.dev.app.state.listeners['window:online']||[]).forEach(f=>f({}));o.L.fireAll();await o.pump();
  const back=o.status();
  // online but answered from the offline copy
  o.dev.fsst.cacheOnly=true;o.L.fireAll();await o.pump();
  const cached=o.status();
  o.dev.fsst.cacheOnly=false;o.L.fireAll();await o.pump();
  const healed=o.status();
  return{
    'before the first snapshot: Connecting, with its own glyph':before.state==='connecting'&&before.glyph==='\u25D0'&&/Connecting/.test(before.label),
    'after the server answered: Live with a filled glyph':live.state==='live'&&live.glyph==='\u25CF'&&/Live/.test(headLive)&&headLive.indexOf('\u25CF')>-1,
    'no network: Offline with the time the numbers are from, never colour alone':off.state==='offline'&&/Offline - numbers as of \d\d:\d\d/.test(offText)&&offText.indexOf('\u25CB')>-1,
    'no network: a banner says you can look but saving needs a connection':/Offline\. Numbers as of \d\d:\d\d\. You can look, but saving needs a connection\./.test(banner),
    'back online: Live again and the banner is gone':back.state==='live'&&o.text('qcd-livebanner')==='',
    'an answer from the device copy while online is NOT Live: Reconnecting':cached.state==='reconnecting'&&/Reconnecting/.test(cached.label),
    'and it heals to Live when the server answers':healed.state==='live'
  };
};
/* 3. errors: back-off re-attach, and a refused listener is not retried in a loop */
SC.errors=async mut=>{
  const w=await world(mut),o=w.obs;
  o.render();await o.pump();
  const a0=o.L.attached;
  o.L.fail('unavailable');await o.pump();
  const st1=o.status();
  o.T.advance(3000);const a1=o.L.attached;
  o.T.advance(5000);await o.pump();
  const a2=o.L.attached,st2=o.status();
  // permission refused: no retry, and the indicator says so
  o.L.fail('permission-denied');await o.pump();
  const refusedSt=o.status();
  o.T.advance(120000);await o.pump();
  const a3=o.L.attached;
  return{
    'a failed listener: the indicator says Reconnecting':st1.state==='reconnecting',
    'it is NOT re-attached before the back-off (4 s)':a1===a0,
    'it IS re-attached after the back-off, and the page is Live again':a2>a0&&st2.state==='live',
    'a permission-refused listener says so (Not live, with the cross glyph)':refusedSt.state==='refused'&&refusedSt.glyph==='\u2715'&&/refused/.test(o.text('qcd-livebanner')),
    'and a refused listener is not retried in a loop':a3===a2
  };
};
/* 4. data: every tab's copy follows the other person */
SC.data=async mut=>{
  const w=await world(mut),o=w.obs,f=w.actor('faizan'),h=w.actor('haris');
  o.render();await o.pump();
  await f.refresh();await h.refresh();
  const readsBefore=o.dev.fsst.reads,deliv0=o.L.delivered.pos||0;
  const r1=await f.receive('PO-404',{S:40,M:20});await o.pump();
  const lots=JSON.parse(o.R('JSON.stringify(phQcLotsOf("PO-404"))'));
  // the classic chain, by the other person: sort 30 (passed 25 + 5 to bstock), then it shows in every tab's copy
  await h.refresh();
  const d1=await h.dispose('PO-404','S',{passed:25,bstock:5});await o.pump();
  const po=o.po('PO-404');
  const readsMid=o.dev.fsst.reads,dMid=o.L.delivered.pos||0;
  const bcCount=o.R('_bcOpenPOs().length'),dispCount=o.R('_qcOpenPOs().length');
  o.R('qcdSetTab("barcode")');await o.pump();
  const tabBarcode=o.dom.all(o.dom.body,n=>n.getAttribute&&n.getAttribute('data-qcd-tab')==='barcode')[0];
  // another person's later save reaches the tab strip counts with no one touching the page
  const liveCopyDisp=sumDisp(po,'S','passed');
  // a PO that LEAVES every query (closed and flagged done) is still brought up to date
  const gone=JSON.parse(JSON.stringify(w.S.get('pos/PO-403')));gone.currentStage='completed';gone.poStatus='completed';
  w.S.put('pos/PO-403',gone);await o.pump();await settle(10);
  const po403=o.po('PO-403');
  // events that arrived before the base read finished: reapply puts them on top of an older base copy
  o.R('(function(){var r=phqcPosNow().rows;var i=r.findIndex(function(p){return p.fbKey==="PO-404";});r[i]=Object.assign({},r[i],{qcDispositions:[]});})()');
  o.R('qclReapply()');
  const reapplied=JSON.parse(o.R('JSON.stringify(phqcPosNow().rows.find(function(p){return p.fbKey==="PO-404";}).qcDispositions.length)'));
  const deliv1=dMid-deliv0;
  const recon=JSON.parse(o.R('JSON.stringify(phQcReconOf("PO-404"))'));
  // the one-off reads are wiped: only the listeners can make the stage "read" again
  o.R('phResetData()');
  await f.receive('PO-402',{M:10});await o.pump();
  const phOk=o.R('phGet("lots").ok&&phGet("recon").ok')&&JSON.parse(o.R('JSON.stringify(phQcLotsOf("PO-402"))')).length===1;
  // a change of the PO document itself (its name) reaches the Live POs list
  o.R('qcdSetTab("live")');await o.pump();
  const p401=JSON.parse(JSON.stringify(w.S.get('pos/PO-401')));p401.name='Renamed Crew Tee';w.S.put('pos/PO-401',p401);await o.pump();
  const rowTxt=(o.row('PO-401')||{textContent:''}).textContent;
  return{
    'the receiving entry reaches the observer\'s lots with NO reload (phQcLotsOf)':r1.ok&&lots.length===1&&lots[0].total===60,
    'recon and lots stay "read" (ok) while live, so no screen drops to "unread"':phOk===true&&!!recon,
    'the Live POs list shows a change of the PO document itself (a rename)':/Renamed Crew Tee/.test(rowTxt),
    'the other person\'s classic save reaches the page-wide PO copy (allPOs) with no loadData':d1.ok&&liveCopyDisp===25&&sumDisp(po,'S','bstock')===5,
    'the tab counts follow (Ready to Barcode, Disposition)':bcCount===1&&dispCount===1&&!!tabBarcode&&/1/.test(tabBarcode.textContent),
    'a PO that leaves every query is re-read once and shows its last state':!!po403&&po403.currentStage==='completed',
    'qclReapply puts the listeners\' newer copy back over an older base read':reapplied>0,
    'cost: two entries on one PO delivered at most 4 PO documents (each matches two queries), and the observer made no one-off read for them':deliv1<=4&&readsMid===readsBefore
  };
};
/* 5. a half-typed form is never rebuilt */
SC.forms=async mut=>{
  const w=await world(mut),o=w.obs,f=w.actor('faizan');
  o.R('qcdOpenPO("PO-404")');o.render();await o.pump(20);
  o.R('qcdOpenPO("PO-404")');await o.pump(20);
  o.R('qcdSheetOpen("")');await o.pump();
  const pcs=o.ctx.document.getElementById('qcd-rs-pcs');
  pcs.value='110';o.dom.dispatch(pcs,'input');pcs.focus();
  const warn0=o.text('qcd-rs-warn');
  await f.refresh();await f.receive('PO-404',{S:40});await o.pump(20);
  const pcsAfter=o.ctx.document.getElementById('qcd-rs-pcs');
  const info=o.status(),liveTxt=o.text('qcd-live');
  const warn1=o.text('qcd-rs-warn');
  // focus leaves: the parked update is applied and the typed value survives (the sheet rebuilds from its own state)
  o.ctx.document.__active=null;o.focusout();o.T.advance(10);await settle(10);
  const pcs2=o.ctx.document.getElementById('qcd-rs-pcs');
  const info2=o.status();
  const detailText=o.text('qcd-host');
  // a typed value in a hosted tab (a field that is NOT focused but holds typed text) also parks the rebuild
  o.R('qcdSheetClose()');o.R('qcdBack()');o.R('qcdSetTab("disposition")');await o.pump();
  const host=o.ctx.document.getElementById('qcd-host');
  let sets=0;Object.defineProperty(host,'innerHTML',{configurable:true,get(){return'';},set(v){sets++;}});
  const field=o.ctx.document.createElement('input');field.type='text';field.value='7';host.appendChild(field);
  const r1=o.R('qcdLiveRepaint()');const s1=sets;
  field.value='';
  const r2=o.R('qcdLiveRepaint()');const s2=sets;
  return{
    'with the pieces box focused, a remote receipt does NOT rebuild it (same element, same typed value)':pcsAfter===pcs&&pcsAfter.value==='110',
    'the indicator says updates are waiting while it is parked':info.parked===true&&/updates waiting/.test(liveTxt),
    'the sheet\'s warning line (a read-only zone) DID follow the live limit while parked':warn0===''&&/\S/.test(warn1),
    'when focus leaves the update is applied and the typed 110 is still there':info2.parked===false&&!!pcs2&&pcs2.value==='110',
    'the detail itself repainted with the other person\'s numbers once parked updates were released':/40/.test(detailText),
    'a hosted tab with a typed field is parked (qcdLiveRepaint answers false, nothing written into the host)':r1===false&&s1===0,
    'and with the field cleared it repaints':r2===true&&s2===1
  };
};
/* 6. the Live POs search box keeps its caret while the list underneath is rebuilt */
SC.search=async mut=>{
  const w=await world(mut),o=w.obs,f=w.actor('faizan');
  o.render();await o.pump();
  const box=o.ctx.document.getElementById('qcd-search');box.value='PO-4';box.focus();o.dom.dispatch(box,'input');o.T.advance(200);
  await f.refresh();await f.receive('PO-402',{M:30});await o.pump(20);
  const box2=o.ctx.document.getElementById('qcd-search');
  return{
    'a remote entry rebuilds the list but never the search box (same element, same text, still focused)':box2===box&&box2.value==='PO-4'&&o.ctx.document.activeElement===box,
    'and the list shows the new number':/30/.test((o.row('PO-402')||{textContent:''}).textContent)
  };
};
/* 7. parked updates are applied by the timer when nothing else wakes them */
SC.park=async mut=>{
  const w=await world(mut),o=w.obs,f=w.actor('faizan');
  o.R('qcdOpenPO("PO-404")');o.render();await o.pump(20);
  o.R('qcdOpenPO("PO-404")');await o.pump(20);
  o.R('qcdSheetOpen("")');await o.pump();
  const pcs=o.ctx.document.getElementById('qcd-rs-pcs');pcs.value='5';o.dom.dispatch(pcs,'input');pcs.focus();
  await f.refresh();await f.receive('PO-404',{S:10});await o.pump(20);
  const parked=o.R('qclIsParked()');
  o.T.advance(10000);await settle(10);
  const stillFocused=o.R('qclIsParked()');          // the field still has focus: still parked, nothing rebuilt
  o.ctx.document.__active=null;                        // the phone's keyboard closed without a focusout event reaching us
  o.T.advance(3000);await settle(10);
  const after=o.R('qclIsParked()');
  return{
    'parked while the field has focus':parked===true,
    'the safety timer never rebuilds a focused field':stillFocused===true,
    'once nothing has focus the timer applies the parked update by itself':after===false
  };
};
/* 8. conflicts: the refusal stays on the screen with the live figures and who saved last */
SC.conflict=async mut=>{
  const w=await world(mut),o=w.obs,f=w.actor('faizan'),h=w.actor('haris');
  o.render();await o.pump();
  await f.refresh();await h.refresh();
  await f.receive('PO-404',{S:40});await h.refresh();
  // the observer types a sort for 30 on his screen; meanwhile Haris sorts 25
  ['passed','rafu','washing','alteration','bstock'].forEach(k=>{const n=o.ctx.document.createElement('input');n.id='qc-in-'+k;n.value=k==='passed'?'30':'';o.ctx.document.getElementById('main-content').appendChild(n);});
  await o.pump();
  const d=await h.dispose('PO-404','S',{passed:25});await o.pump();
  o.R('_qcSel="PO-404";_qcSize="S";');
  const before=o.text('qcd-conflict');
  await o.R('window.qcRecord("PO-404")').catch(()=>{});await settle(10);
  const strip=o.ctx.document.getElementById('qcd-conflict');
  const txt=strip?strip.textContent:'',shown=!!strip&&strip.hidden===false;
  const po=o.po('PO-404');
  o.R('qcdSetTab("live")');
  const cleared=o.ctx.document.getElementById('qcd-conflict');
  return{
    'the other person\'s save was accepted and is already on the observer\'s page (no reload)':d.ok&&sumDisp(po,'S','passed')===25,
    'before any refusal the conflict strip is empty':before==='',
    'the refusal is shown ON the screen: only 15 are waiting now, you entered 30':shown&&/Only 15 pcs of size S are waiting for QC now \(you entered 30\)/.test(txt),
    'it names who saved last':/Last entry: /.test(txt),
    'changing tab clears the strip':cleared&&cleared.hidden===true&&cleared.textContent===''
  };
};
/* 9. after a save nothing is re-read when live; a copy is not patched over a newer one */
SC.noReload=async mut=>{
  const w=await world(mut),o=w.obs;
  o.render();await o.pump();
  await o.R('phqcLoadPos(false)');
  const r0=o.dev.fsst.reads;
  await o.R('_qcdAfterSave()');
  const liveReads=o.dev.fsst.reads-r0;
  // _qcPatchPo: live and the PO was delivered by a listener: the committed state comes from the listener
  const before=JSON.stringify(o.po('PO-404').zz||null);
  o.R('_qcPatchPo("PO-404",{zz:1})');
  const patchedLive=o.po('PO-404').zz===1;
  // not live (listening stopped): the writer patches the page copy as before and the save re-reads
  o.R('qclStop()');
  o.R('_qcPatchPo("PO-404",{zz:2})');
  const patchedOff=o.po('PO-404').zz===2;
  const r1=o.dev.fsst.reads;
  await o.R('_qcdAfterSave()');
  const offReads=o.dev.fsst.reads-r1;
  return{
    'live: the save re-reads nothing (0 documents)':liveReads===0,
    'live: the writer does not patch a PO copy the listener owns':before==='null'&&patchedLive===false,
    'not live: the writer patches the page copy as before':patchedOff===true,
    'not live: the save re-reads the POs (the fallback)':offReads>0
  };
};
/* 10. a device that cannot listen (no onSnapshot) is exactly as before */
SC.fallback=async mut=>{
  const w=await world(mut,{noSnapshot:true}),o=w.obs;
  o.render();await o.pump();
  const st=o.status();
  const r0=o.dev.fsst.reads;await o.R('_qcdAfterSave()');
  return{
    'it starts nothing and says so':o.L.attached===0&&st.state==='unavailable'&&/Not live/.test(o.text('qcd-live')),
    'the Live POs tab still reads its data once (the one-off reads)':o.R('_qcd.pos&&_qcd.pos.state')==='ok'&&o.R('phGet("lots").ok')===true,
    'and a save falls back to re-reading':o.dev.fsst.reads-r0>0
  };
};
/* 11. two devices converge, and the listener cost stays bounded */
SC.converge=async mut=>{
  const w=await world(mut),a=w.obs,b=await observer(w.S,'faizan',mut),f=w.actor('faizan'),h=w.actor('haris'),m=w.actor('mustafa');
  a.render();b.render();await a.pump();await b.pump();
  await f.refresh();await h.refresh();await m.refresh();
  const dA=a.L.delivered.pos||0,dB=b.L.delivered.pos||0;
  await f.receive('PO-404',{S:40,M:40});
  await m.refresh();await h.refresh();
  await h.dispose('PO-404','S',{passed:30,rafu:10});
  await m.dispose('PO-404','M',{passed:35,bstock:5});
  await a.pump(20);await b.pump(20);
  const server=w.S.get('pos/PO-404');
  const same=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
  const pa=a.po('PO-404'),pb=b.po('PO-404');
  const la=JSON.parse(a.R('JSON.stringify(phQcLotsOf("PO-404"))')),lb=JSON.parse(b.R('JSON.stringify(phQcLotsOf("PO-404"))'));
  const tabsA=a.R('_bcOpenPOs().length+","+_qcOpenPOs().length'),tabsB=b.R('_bcOpenPOs().length+","+_qcOpenPOs().length');
  return{
    'both devices hold the server\'s dispositions for PO-404 with no reload':same(pa.qcDispositions,server.qcDispositions)&&same(pb.qcDispositions,server.qcDispositions),
    'both hold the same lots':la.length===1&&lb.length===1&&la[0].total===80&&lb[0].total===80,
    'both show the same tab counts':tabsA===tabsB&&tabsA==='1,1',
    'cost: 3 entries on one PO delivered at most 2 PO documents each (two queries) per device':((a.L.delivered.pos||0)-dA)<=6&&((b.L.delivered.pos||0)-dB)<=6
  };
};
/* 12. B-stock: the boxing writer and the listener never count one box twice */
SC.bstock=async mut=>{
  const w=await world(mut),h=w.actor('haris');
  // the actor ALSO has the live module (no page needed): listening to the B-stock lists
  const c=h.app.ctx;installLive(w.S,h.fsst,c);
  ['js/qc-live.js'].forEach(f=>loadInto(c,f,mut));
  const f=w.actor('faizan');
  await f.refresh();await h.refresh();
  await f.receive('PO-404',{S:40});await h.refresh();
  await h.dispose('PO-404','S',{passed:30,bstock:10});
  h.app.run('_bstockLoaded=false;allBstockItems=[];allBstockCartons=[];');
  c.__w=c.qclWant('bstock');await settle(10);
  const loadedByListener=h.app.run('_bstockLoaded');
  // the listener delivers a moment BEFORE the writer's own continuation (the SDK does not promise an order): the writer must not add the item again
  const rt=c.runTransaction;c.runTransaction=async function(){const r=await rt.apply(this,arguments);await settle(4);return r;};
  const r=await h.box('PO-404','S',4,'__new__');await settle(10);
  const items=JSON.parse(h.app.run('JSON.stringify(allBstockItems)')),cartons=JSON.parse(h.app.run('JSON.stringify(allBstockCartons)'));
  const mine=items.filter(x=>x.poId==='PO-404');
  return{
    'the box was saved':r.ok,
    'the item is in the page list exactly ONCE (the listener and the writer both add it; the writer checks first)':mine.length===1&&mine[0].qty===4,
    'the carton is in the page list exactly once':cartons.length===1,
    '_bstockLoaded is set by the listener':loadedByListener===true
  };
};

/* every guard reverted once: [label, scenario, named check, mutation] */
const MUT=[
  ['the showPage wrap no longer stops the listeners','listeners','leaving the page leaves NO listener running (every one detached)',M(DEPT,"if(typeof qclStop==='function'&&!(typeof qcdAliasTab==='function'&&qcdAliasTab(id)))qclStop();","")],
  ['an alias id stops the listeners (the alias test dropped)','listeners','an alias id of a tab (the old standalone page) keeps the listeners',M(DEPT,"&&!(typeof qcdAliasTab==='function'&&qcdAliasTab(id))","")],
  ['attach is not idempotent','listeners','asking for the same data again, or switching tabs, attaches no second listener',M(LIVE,"if(!_qcl.on||_qcl.subs[id])return;","if(!_qcl.on)return;")],
  ['the B-stock tab does not ask for its listeners','listeners','the B-Stock tab adds the two B-stock listeners and nothing else',M(DEPT,"const w=typeof qclWant==='function'?qclWant('bstock'):null;","const w=null;")],
  ['offline is not read from navigator','indicator','no network: Offline with the time the numbers are from, never colour alone',M(LIVE,"if(_qclNav().onLine===false)state='offline';","if(false)state='offline';")],
  ['a device-copy snapshot counts as server','indicator','an answer from the device copy while online is NOT Live: Reconnecting',M(LIVE,"sub.server=!fromCache;","sub.server=true;")],
  ['the indicator word dropped','indicator','after the server answered: Live with a filled glyph',M(LIVE,"const glyph={live:'●',","const glyph={live:'',")],
  ['no back-off re-attach','errors','it IS re-attached after the back-off, and the page is Live again',M(LIVE,"sub.timer=setTimeout(function(){","sub.timer=0;(function(){if(true)return;")],
  ['a refused listener is retried','errors','and a refused listener is not retried in a loop',M(LIVE,"if(refused)return;","")],
  ['phLiveApply does not mark the stage read','data','recon and lots stay "read" (ok) while live, so no screen drops to "unread"',M(PHD,"_phLoad[stageId]={state:'ok',at:Date.now(),n:docs.length,truncated:docs.length>=st.limit,err:null};\n  return true;","return true;")],
  ['PO listener events do not reach allPOs','data','the other person\'s classic save reaches the page-wide PO copy (allPOs) with no loadData',M(LIVE,"if(typeof allPOs!=='undefined'&&Array.isArray(allPOs)&&allPOs.length>0){","if(false){")],
  ['a PO that left a query is not re-read','data','a PO that leaves every query is re-read once and shows its last state',M(LIVE,"if(!held)_qclRecheck(key);","")],
  ['reapply does nothing','data','qclReapply puts the listeners\' newer copy back over an older base read',M(LIVE,"if(rows.length)_qclMergePos(rows);\n}\n\n/* ── repaint","\n}\n\n/* ── repaint")],
  ['the Live POs rows are not merged','data','the Live POs list shows a change of the PO document itself (a rename)',M(AFL,"_phqcPos.rows=kept;_phqcPos.at=Date.now();","")],
  ['the focused sheet is rebuilt','forms','with the pieces box focused, a remote receipt does NOT rebuild it (same element, same typed value)',M(DEPT,"if(_qcdFocused(host)){_qcdWarnZone();return false;}","")],
  ['the warning line is not followed','forms','the sheet\'s warning line (a read-only zone) DID follow the live limit while parked',M(DEPT,"if(_qcdFocused(host)){_qcdWarnZone();return false;}","if(_qcdFocused(host)){return false;}")],
  ['a hosted tab with typed text is rebuilt','forms','a hosted tab with a typed field is parked (qcdLiveRepaint answers false, nothing written into the host)',M(DEPT,"if(_qcdDirty(host))return false;\n  _qcdPaintHosted(_qcd.tab);","_qcdPaintHosted(_qcd.tab);")],
  ['parked updates never retry','forms','when focus leaves the update is applied and the typed 110 is still there',M(LIVE,"document.addEventListener('focusout',function(){if(_qcl.parked)setTimeout(_qclFlush,0);},true);","")],
  ['the indicator does not say updates are waiting','forms','the indicator says updates are waiting while it is parked',M(LIVE,"if(_qcl.parked)label+=' - updates waiting';","")],
  ['the park timer is not started','park','once nothing has focus the timer applies the parked update by itself',M(LIVE,"if(!_qcl.parkT)_qcl.parkT=setInterval(","if(!_qcl.parkT)_qcl.parkT=0&&setInterval(")],
  ['the list rebuild takes the search box with it','search','a remote entry rebuilds the list but never the search box (same element, same text, still focused)',M(DEPT,"  if(_qcd.tab==='live'){\n    // the list sits beside (not around) the search box: it is rebuilt, the box and its caret are not\n    _qcdRepaintLive();return true;\n  }","  if(_qcd.tab==='live'){_qcdPaintLive(host);return true;}")],
  ['the refusal is not put on the screen','conflict','the refusal is shown ON the screen: only 15 are waiting now, you entered 30',M(PRO,"showToast(e.message,true);if(typeof qclConflict==='function')qclConflict(e);return;}","showToast(e.message,true);return;}")],
  ['a tab change keeps the conflict strip','conflict','changing tab clears the strip',M(DEPT,"  _qcd.tab=id;_qcd.detail='';\n  _qcdSetHash('');\n  if(typeof qclConflictClear==='function')qclConflictClear();","  _qcd.tab=id;_qcd.detail='';\n  _qcdSetHash('');")],
  ['the save re-reads when live','noReload','live: the save re-reads nothing (0 documents)',M(DEPT,"if(typeof qclIsLive==='function'&&qclIsLive()){if(typeof phqcPosNow==='function')_qcd.pos=phqcPosNow();return;}","")],
  ['the writer patches a listener-owned copy','noReload','live: the writer does not patch a PO copy the listener owns',M(PRO,"if(typeof qclIsLive==='function'&&qclIsLive()&&typeof qclSeen==='function'&&qclSeen(fbKey)>0)return;","")],
  ['the writer never patches','noReload','not live: the writer patches the page copy as before',M(PRO,"const p=_qcLocalPo(fbKey);if(p)Object.assign(p,patch);\n}","}")],
  ['no start without onSnapshot','fallback','it starts nothing and says so',M(LIVE,"function qclAvailable(){return typeof onSnapshot==='function'&&","function qclAvailable(){return true&&")],
  ['the boxing writer pushes a second copy','bstock','the item is in the page list exactly ONCE (the listener and the writer both add it; the writer checks first)',M(PRO,"if(Array.isArray(allBstockItems)&&!allBstockItems.some(x=>x&&x._id===itemId))allBstockItems.push(","if(Array.isArray(allBstockItems))allBstockItems.push(")],
  ['the listener never sets _bstockLoaded','bstock','_bstockLoaded is set by the listener',M(LIVE,"if(other&&other.extra.got&&typeof _bstockLoaded!=='undefined')_bstockLoaded=true;","")]
];

module.exports=async function(){
  const s=suite('qc-m1');
  const res={};
  for(const n of Object.keys(SC)){
    s.section(n);
    let r;try{r=await SC[n]();}catch(e){r={['THREW '+n+': '+(e.stack||e).toString().split('\n').slice(0,3).join(' | ')]:false};}
    res[n]=r;Object.keys(r).forEach(k=>s.ok(k,!!r[k]));
  }
  s.section('source rules');
  {
    const live=read(LIVE),dept=read(DEPT),pro=read(PRO);
    s.ok('qc-live.js never writes to Firestore (no setDoc / updateDoc / addDoc / deleteDoc / writeBatch / runTransaction)',!/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction)\s*\(/.test(live));
    const code=t=>t.split('\n').map(l=>l.replace(/\/\/.*$/,'')).join('\n');
    s.ok('no QC tab calls loadData() (qc-dept.js, qc-live.js, ph-qc-write.js, the QC writers in production.js)',!/\bloadData\s*\(/.test(code(dept))&&!/\bloadData\s*\(/.test(code(live))&&!/\bloadData\s*\(/.test(code(read('js/ph-qc-write.js')))&&!/\bloadData\s*\(/.test(code(pro)));
    s.ok('the forced PO re-read (phqcLoadPos(true)) in qc-dept.js is only the Retry button and the save fallback',(dept.match(/phqcLoadPos\(true\)/g)||[]).length===1&&/phqcLoadPos\(force===true\)/.test(dept));
    s.ok('loadBstockData is only a fallback inside qc-dept.js (the live path asks qclWant first)',/qclWant\('bstock'\)/.test(dept)&&/Promise\.resolve\(loadBstockData\(\)\)/.test(dept));
    const unguarded=[];
    [['qc-dept.js',dept],['production.js',pro],['ph-mod-afloat.js',read(AFL)]].forEach(function(p){p[1].split('\n').forEach(function(line,n){
      if(/(^|[^\w.])qcl[A-Z]\w*\(/.test(line.replace(/typeof qcl\w+/g,''))&&!/typeof qcl/.test(line)&&!/^\s*\/\//.test(line))unguarded.push(p[0]+':'+(n+1));
    });});
    s.ok('every call into qc-live.js from the other files is typeof-guarded '+unguarded.join(','),unguarded.length===0);
    s.ok('the script is loaded after qc-dept.js, precached, and the cache version moved',/qc-dept\.js[^\n]*\n<script src="\/js\/qc-live\.js/.test(read('index.html'))&&/'\/js\/qc-live\.js'/.test(read('sw.js')));
    s.ok('onSnapshot is bridged on window by index.html (a name already bridged, no new one)',/runTransaction,writeBatch,onSnapshot,terminate/.test(read('index.html')));
  }
  s.section('each guard reverted once: the named check must fail');
  for(const [label,sc,check,mut] of MUT){
    let r;try{r=await SC[sc](mut);}catch(e){r={[check]:false,__threw:String(e&&e.message||e).slice(0,160)};}
    const hit=Object.keys(r).filter(k=>k===check);
    s.ok('revert "'+label+'" fails "'+check+'"',hit.length===1?r[check]===false:true&&false,hit.length?'':'(check name not found: '+Object.keys(r).join(' / ')+')');
  }
  return s;
};
