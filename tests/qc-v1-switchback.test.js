/* QC flow v1 SWITCH-BACK TEST (made-up POs of tests/qc-m0-kit.js, simulated devices over ONE shared store).
   With the switch ON (devices with QCV1_ALL mutated to true) a flow:2 PO gets every NEW kind of row: stamped lots with bundle numbers and the eight checks, sorts with fault types,
   rework fixed / failed, a rework undo, a missing-bundle decision (history row qc_bundle_decision), the `[emp ...]` note text, tolerance-0 reconciliations.
   Then the switch goes OFF (fresh devices on the same store, the shipped QCV1_ALL=false) and the OLD screens' functions (js/production.js: pool, disposition, packing and barcode pages,
   B-stock; js/qc-dept.js: entry log, lots card, list model) are run on those documents: no throw, the totals (received, disposition counts, pool passed+fixed, B-stock) stay right,
   and the old path can still close the PO and book the STN. Findings that are NOT fine are recorded with their file:line in the FINDINGS list and printed as NOTE lines;
   what is proved is stated in each assertion. Not proved: the rules engine, a real browser, the real Firestore. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK,dropTickets}=require('./qc-m0-kit');
const domkit=require('./ph-dom');
const J=JSON.stringify;
const ROOT=path.join(__dirname,'..');
const EXTRA=['js/qc-flow.js','js/qc-v1-write.js'];
const ON={'js/qc-v1-write.js':[['const QCV1_ALL=false;','const QCV1_ALL=true;']],
  'js/ph-data.js':[["Object.freeze(['faizan','haris','shahmeer'])","Object.freeze(['faizan','haris','shahmeer','qcteam','packing'])"]]};
const b64=o=>Buffer.from(J(o)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const ROS={haris:['zCuTdnXxgp0LfQbWZ2d8','Haris','qc_checker'],rida:['rYUYvHOW5d99nCQUTFYI','Rida','qc_checker'],basit:['23emq8kecqo1G7P7eO68','Basit','packing']};
const stampFor=(who,station)=>{const r=ROS[who],now=CLOCK.t;return{employeeId:r[0],stamp:b64({employeeId:r[0],name:r[1],role:r[2],station:station,iat:now,exp:now+3600000})+'.sig'};};
const IDS=['count','size_article','shade','stitching','fabric','shape','measured_pieces','print'];
const sheet=(bundle,fail,fault,measured)=>{
  const checks={};IDS.forEach(id=>{checks[id]=fail&&fail[id]?{ok:false,note:fail[id]}:{ok:true};});
  checks.measured_pieces.measures=(measured||[[30,30.5],[30,29.5]]).map(x=>({spec:x[0],actual:x[1]}));
  checks.measured_pieces.ok=checks.measured_pieces.measures.every(m=>Math.abs(m.actual-m.spec)<=1);
  return Object.assign({bundle:bundle,checks:checks},fault?{fault:fault}:{});
};
module.exports=async function(){
  const s=suite('qc-v1-switchback');
  const FINDINGS=[];
  const note=t=>{FINDINGS.push(t);process.stdout.write('    NOTE finding: '+t+'\n');};
  CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;
  const S=makeStore();seed(S);dropTickets(S);
  const mk=(u,l)=>makeDevice(S,u,l||u,{extraFiles:EXTRA,mut:ON});
  const q=mk('qcteam'),a=mk('afnan');
  const HQ=()=>stampFor('haris','qcteam'),RQ=()=>stampFor('rida','qcteam');
  const PO='PO-404',PX='PO-401';
  const RW=(dev,po,o)=>dev._classic('rework','window.qcResolveRework('+J(po)+',null,'+J(o)+')',{});
  await q.refresh();await a.refresh();

  s.section('ON: build every new kind of row on made-up PO-404 (cut 120) and PO-401 (cut 30)');
  let r=await q.receive(PO,{S:40,M:40},{pin:HQ(),bundles:[{id:'B1',size:'S',qty:20},{id:'B2',size:'S',qty:20},{id:'B3',size:'M',qty:20},{id:'B4',size:'M',qty:20}],
    checks:[sheet('B1'),sheet('B2',{stitching:'open seam at the hem'},'stitching'),sheet('B3'),sheet('B4')]});
  s.ok('lot 1 (bundles + eight checks + PIN stamp) saves',r.ok,r.msg);await q.refresh();
  r=await q.receive(PO,{L:30},{pin:HQ(),bundles:[{id:'B5',size:'L',qty:20},{id:'B6',size:'L',qty:10}],checks:[sheet('B5'),sheet('B6',{measured_pieces:'chest 2 inch small'},'measured_pieces',[[30,28]])]});
  s.ok('lot 2 saves (B6 failed on the measurement)',r.ok,r.msg);await q.refresh();
  r=await q.dispose(PO,'S',{passed:30,rafu:5,bstock:5},{pin:HQ(),fault:{rafu:'stitching',bstock:'fabric'}});s.ok('S sorted with fault types',r.ok,r.msg);
  r=await q.dispose(PO,'M',{passed:40},{pin:HQ()});s.ok('M sorted',r.ok,r.msg);
  r=await q.dispose(PO,'L',{passed:20,washing:5,alteration:5},{pin:RQ(),fault:{washing:'shade',alteration:'shape'}});s.ok('L sorted by Rida',r.ok,r.msg);
  r=await RW(q,PO,{size:'S',from:'rafu',fixed:3,pin:HQ()});s.ok('rework: S 3 fixed',r.ok,r.msg);
  r=await RW(q,PO,{size:'S',from:'rafu',failed:2,fault:'stitching',pin:HQ()});s.ok('rework: S 2 failed to B-stock',r.ok,r.msg);
  r=await RW(q,PO,{size:'L',from:'washing',fixed:5,pin:RQ()});s.ok('rework: L 5 fixed',r.ok,r.msg);
  r=await RW(q,PO,{size:'L',from:'alteration',fixed:5,pin:RQ()});s.ok('rework: L 5 fixed (a mistake)',r.ok,r.msg);
  const wkey=S.colKeys('po_qc_entries').map(k=>k.split('/')[1]).filter(i=>/-W-/.test(i)&&S.get('po_qc_entries/'+i).size==='L'&&S.get('po_qc_entries/'+i).total===5).pop();
  r=await q.app.run('window.qcUndoRework('+J(wkey)+',"they failed the fit, not fixed",'+J({pin:RQ()})+')');s.ok('rework undo saves (rework_undo entry)',r.ok,J(r));
  r=await RW(q,PO,{size:'L',from:'alteration',failed:5,fault:'shape',pin:RQ()});s.ok('rework: L 5 failed to B-stock',r.ok,r.msg);
  const m=mk('shahmeer');await m.refresh();
  r=await m.app.run('window.qcRecordBundleDecision(allPOs.find(function(x){return x.fbKey==='+J(PO)+';}),["B7"],"remake","production makes bundle 7 again",null,{})');s.ok('missing-bundle decision (history qc_bundle_decision)',r.ok,J(r));
  // PO-401: an exact count of 30 made with the switch ON (recon tolerance 0), not yet closed
  r=await q.receive(PX,{XS:5,S:8,M:9,L:5,XL:3},{pin:HQ(),bundles:[{id:'X1',size:'XS',qty:5},{id:'X2',size:'S',qty:8},{id:'X3',size:'M',qty:9},{id:'X4',size:'L',qty:5},{id:'X5',size:'XL',qty:3}],checks:['X1','X2','X3','X4','X5'].map(b=>sheet(b))});
  s.ok('PO-401 lot saves ON',r.ok,r.msg);
  const kinds=S.colKeys('po_qc_entries').map(k=>S.get(k).type);
  s.ok('the store holds every new kind: receive, disp, rework, rework_undo entries',['receive','disp','rework','rework_undo'].every(t=>kinds.indexOf(t)>-1),J(kinds));
  s.ok('the new extras are there: bundles with check data, [emp ...] note text, history qc_bundle_decision, recon tolPct 0',
    S.colKeys('po_qc_lots').map(k=>S.get(k)).some(l=>(l.bundles||[]).some(b=>typeof b.k==='string'))&&S.colKeys('po_qc_entries').map(k=>S.get(k)).some(e=>/\[emp /.test(e.note||''))
    &&S.colKeys('pos/'+PO+'/history').map(k=>S.get(k)).some(h=>h.type==='qc_bundle_decision')&&S.get('po_qc_recon/'+PO).tolPct===0&&S.get('po_qc_recon/'+PX).tolPct===0);
  const BEFORE=J([S.colKeys('po_qc_entries').length,S.colKeys('po_qc_lots').length]);

  s.section('OFF: fresh devices, the shipped switch (QCV1_ALL=false), the same documents');
  const off=(u,l)=>makeDevice(S,u,l||u,{extraFiles:EXTRA});      // no mutation: what the floor runs after a switch back
  const f=off('faizan','f'),om=off('shahmeer','om'),oa=off('afnan','oa');
  await f.refresh();await om.refresh();await oa.refresh();
  s.eq('switch reads OFF for every login',J(await f.app.run('["qcteam","packing","faizan","shahmeer","afnan"].map(function(u){return qcv1On(u);})')),J([false,false,false,false,false]));
  const pool=(dev,po)=>dev.app.run('(function(){const po=allPOs.find(x=>x.fbKey==="'+po+'");return{ready:poToBarcodeBySize(po),pend:qcPendingBySize(po),bst:qcBstockBySize(po),rw:qcInReworkBySize(po),done:qcDoneBySize(po),bstOpen:bstockUnassignedBySize(po),xfer:poTransferredBySize(po)};})()');
  const pon=await pool(q,PO),poff=await pool(f,PO);
  s.ok('pool numbers read the same with the switch ON and OFF',J(pon)===J(poff),J(pon)+' vs '+J(poff));
  s.eq('received 110: ready S33 M40 L25 (passed + fixed), B-stock S7 L5, nothing waiting, nothing in rework',J([poff.ready,poff.bst,poff.pend,poff.rw]),J([{S:33,M:40,L:25},{S:7,L:5},{},{}]));


  s.section('OFF: every old render function opens the documents without an error');
  const po404=()=>f.app.run('allPOs.find(function(x){return x.fbKey==="'+PO+'";})');
  const tryRun=async(dev,code)=>{try{const v=await dev.app.run(code);return{ok:true,v};}catch(e){return{ok:false,err:String(e&&e.message||e)};}};
  for(const [label,code] of [
    ['renderQCDisposition() (list of POs at QC)','String(renderQCDisposition()).length'],
    ['_renderQCDetail(PO-404) (sort + rework page)','_qcSel="PO-404";_qcSize="S";_qcRwSize="S";String(_renderQCDetail(allPOs.find(function(x){return x.fbKey==="PO-404";}))).length'],
    ['_renderQCDetail(PO-404) for size L','_qcSel="PO-404";_qcSize="L";_qcRwSize="L";String(_renderQCDetail(allPOs.find(function(x){return x.fbKey==="PO-404";}))).length'],
    ['renderPacking() (receiving list)','String(renderPacking()).length'],
    ['_renderPackDetail(PO-404)','String(_renderPackDetail(allPOs.find(function(x){return x.fbKey==="PO-404";}))).length'],
    ['_renderBarcodeDetail(PO-404) (Ready to Barcode)','String(_renderBarcodeDetail(allPOs.find(function(x){return x.fbKey==="PO-404";}))).length'],
    ['renderBstock() (B-stock tab)','String(renderBstock()).length']
  ]){
    const x=await tryRun(f,code);
    s.ok(label+': runs, returns markup',x.ok&&x.v>50,x.err||String(x.v));
  }
  const html=await f.app.run('_qcSel="PO-404";_qcSize="S";_qcRwSize="S";_renderQCDetail(allPOs.find(function(x){return x.fbKey==="PO-404";}))');
  s.ok('the sort page shows no "undefined" / "NaN" / "[object" text for the new rows',!/undefined|NaN|\[object/.test(html),(html.match(/.{30}(undefined|NaN|\[object).{30}/)||[''])[0]);

  s.section('OFF: totals on the old screens stay right (the rows the new flow wrote)');
  const totals=await f.app.run('(function(){const po=allPOs.find(function(x){return x.fbKey==="PO-404";});const rows=po.qcDispositions||[];const n=function(k){return rows.filter(function(e){return e.kind===k;}).reduce(function(t,e){return t+(Number(e.qty)||0);},0);};'
    +'return{passed:n("passed"),rafu:n("rafu"),washing:n("washing"),alteration:n("alteration"),bstock:n("bstock"),fixedBarcode:n("rework_to_barcode"),failedBstock:n("rework_to_bstock")};})()');
  s.ok('disposition counts: passed 90; rework to barcode 8 = 3 + 5 + 5 - 5 undone; rework to B-stock 7 = 2 + 5',totals.passed===90&&totals.fixedBarcode===8&&totals.failedBstock===7,J(totals));
  s.eq('pool = passed + fixed: 90 + 3 (S) + 5 (L) = 98',Object.values(poff.ready).reduce((x,y)=>x+y,0),98);
  s.eq('B-stock made = 5 (S B-stock) + 2 (S failed) + 5 (L failed) = 12',Object.values(poff.bst).reduce((x,y)=>x+y,0),12);
  s.eq('received 110 = sorted 110 (nothing waiting)',J(poff.done),J({S:40,M:40,L:30}));
  const lotsRecv=S.colKeys('po_qc_lots').filter(k=>k.indexOf(PO)>-1).map(k=>S.get(k)).reduce((n,l)=>n+l.total,0);
  s.eq('lots add to 110 and the recon counts the same',J([lotsRecv,S.get('po_qc_recon/'+PO).lotCount]),J([110,2]));
  const rcn=await tryRun(f,'JSON.stringify(phQcReconcile(allPOs.find(function(x){return x.fbKey==="PO-404";}),phQcReconOf("PO-404"),phQcLotsOf("PO-404")||[],{}))');
  s.ok('the old reconciliation reader (phQcReconcile) reads the tolerance-0 recon and the stamped lots without an error',rcn.ok,rcn.err||String(rcn.v).slice(0,160));

  s.section('OFF: js/qc-dept.js (the QC Department screens) on the new rows');
  const g=off('faizan','g');await g.refresh();   // its own device: the DOM kit below replaces the page stub
  const U=g.app.ctx;
  domkit.install(U);
  for(const file of ['js/ph-i18n.js','js/qc-shared.js','js/qc-confirms.js','js/qc-dept.js'])try{vm.runInContext(fs.readFileSync(path.join(ROOT,file),'utf8'),U,{filename:file});}catch(e){s.ok('load '+file,false,String(e.message||e));}
  if(typeof U.phI18nSetLang==='function')U.phI18nSetLang('en');
  const ents=S.colKeys('po_qc_entries').filter(k=>k.indexOf(PO)>-1).map(k=>Object.assign({id:k.split('/')[1]},S.get(k)));
  const what=e=>g.app.run('_qcdEntryWhat('+J(e)+')');
  const re=ents.filter(e=>e.type==='rework')[0],ru=ents.filter(e=>e.type==='rework_undo')[0],rc=ents.filter(e=>e.type==='receive')[0],ds=ents.filter(e=>e.type==='disp')[0];
  const wRc=await what(rc),wDs=await what(ds),wRe=await what(re),wRu=await what(ru);
  s.ok('_qcdEntryWhat: receive and sort rows read right',/^Received 80 pcs/.test(wRc)&&/^Sorted 40 pcs of S/.test(wDs),wRc+' | '+wDs);
  if(/^Sorted/.test(wRe)||/^Sorted/.test(wRu))note('js/qc-dept.js:849-856 _qcdEntryWhat knows only "receive" and treats every other type as a sort: a rework entry shows as "'+wRe+'" and a rework_undo entry as "'+wRu+'" in the entry log (label only; no total reads it).');
  s.ok('_qcdEntryWhat does not throw on rework / rework_undo rows (label mis-reads are listed as findings)',typeof wRe==='string'&&typeof wRu==='string',wRe+' | '+wRu);
  const cv=(e,closed)=>g.app.run('(function(){var ua=session;try{return _qcdCanVoidEntry('+J(e)+','+closed+',Date.now());}catch(x){return "THREW "+x.message;}})()');
  const vRe=await cv(re,false),vRu=await cv(ru,false);
  if(vRe===true||vRu===true)note('js/qc-dept.js:857-864 _qcdCanVoidEntry offers Void on '+(vRe===true?'rework':'')+(vRe===true&&vRu===true?' and ':'')+(vRu===true?'rework_undo':'')+' entries (to a manager, and to the person within 24 h), but the writer qcwVoidEntry only knows receive and sort ids (js/qc-write.js:23 QCW_ENTRY_RE = R|D), so the press ends in a refusal, not a change: see the next assertion.');
  const vv=await tryRun(g,'qcwVoidEntry('+J(re.id)+',"tried the old void",{expectedRev:1})');
  s.ok('qcwVoidEntry on a rework entry refuses cleanly and writes nothing (entries and lots unchanged)',vv.ok&&vv.v&&vv.v.ok===false&&J([S.colKeys('po_qc_entries').length,S.colKeys('po_qc_lots').length])===BEFORE,J(vv).slice(0,200));
  const lots=S.colKeys('po_qc_lots').filter(k=>k.indexOf(PO)>-1).map(k=>Object.assign({fbKey:k.split('/')[1]},S.get(k)));
  const bt=await tryRun(g,'(function(){var n=qcdBundleTable([{bundleId:"B1",bundleNumber:1,size:"S",units:20}],'+J(lots)+');return n&&n.nodeType?"node":typeof n;})()');
  s.ok('qcdBundleTable reads lots whose bundles carry k / m / n / f without an error',bt.ok,bt.err||String(bt.v));
  const recs=S.colKeys('po_qc_recon').map(k=>Object.assign({fbKey:k.split('/')[1]},S.get(k))),allLots=S.colKeys('po_qc_lots').map(k=>Object.assign({fbKey:k.split('/')[1]},S.get(k)));
  const model=await tryRun(g,'(function(){var m=qcdBuild({state:"ok",rows:allPOs},'+J(recs)+','+J(allLots)+',Date.now());return JSON.stringify(m.rows.map(function(r){return[r.id,r.recv];}));})()');
  s.ok('qcdBuild (the Live POs list model) reads the new documents without an error',model.ok,model.err||model.v);
  s.ok('and it counts PO-404 as 110 received and PO-401 as 30 received',model.ok&&model.v.indexOf('["PO-404",110]')>-1&&model.v.indexOf('["PO-401",30]')>-1,model.v);
  const rowOf=await tryRun(g,'(function(){var po=allPOs.find(function(x){return x.fbKey==="PO-404";});return JSON.stringify(phQcReconcile(po,'+J(recs.filter(r=>r.fbKey===PO)[0])+','+J(allLots.filter(l=>l.poId===PO))+',{}));})()');
  const rcv=rowOf.ok?JSON.parse(rowOf.v):{};
  s.ok('phQcReconcile for PO-404 (tolerance 0, stamped lots): ok, cut 120, received 110',rcv.ok===true&&J(rcv.verdict&&rcv.verdict.total)&&/"cut":120/.test(J(rcv))&&/"recv":110/.test(J(rcv)),rowOf.err||String(rowOf.v).slice(0,400));

  s.section('OFF: the old path still closes the PO and books the STN');
  await oa.refresh();
  const oc1=await oa.close(PO,{});
  s.ok('PO-404 is 10 short: a close with no reason is refused by the old rules',!oc1.ok,oc1.msg);
  const ocq=await om.close(PO,{reason:'bundle 7 (10 pieces) never came from the line',cause:'lost_in_line'});
  s.ok('the QC manager (Shahmeer) is refused a short close with the switch off: the old rule lets only Afnan, Ammar and Mustafa do it',!ocq.ok&&/Only a manager \(Afnan, Ammar or Mustafa\)/.test(ocq.msg),ocq.msg);
  note('After a switch back the QC manager (shahmeer) can no longer close a short count: the old rule (js/ph-qc-write.js phQcClose) is owners + Mustafa only. Today\'s behaviour, stated here so the floor is told.');
  const oc=await oa.close(PO,{reason:'bundle 7 (10 pieces) never came from the line',cause:'lost_in_line'});
  s.ok('an owner closes PO-404 short with a reason the old way (recon made with tolerance 0)',oc.ok,oc.msg);
  await f.refresh();await oa.refresh();
  const oc2=await oa.close(PX,{});
  s.ok('PO-401 (exact 30, recon made with tolerance 0) closes with the switch off, exact count, no reason',oc2.ok,oc2.msg);
  await f.refresh();
  const stn=await f.transfer(PO,{S:33,M:40,L:25});
  s.ok('the old packing path books the STN for exactly passed + fixed (98), no PIN asked',stn.ok,stn.msg);
  await f.refresh();
  const doc=S.colKeys('stock_transfers').map(k=>S.get(k))[0];
  s.ok('the STN: total 98, booked, for PO-404; the PO keeps stockTransfers summing to 98',doc&&doc.total===98&&doc.status==='booked'&&S.get('pos/'+PO).stockTransfers.reduce((n,x)=>n+x.qty,0)===98,J(doc));
  const after=await pool(f,PO);
  s.ok('the pool is empty afterwards and the B-stock waits to be boxed (S7 L5)',J(after.ready)==='{}'&&J(after.bstOpen)===J({S:7,L:5}),J(after));
  const bx=await f.box(PO,'S',7,'__new__');await f.refresh();
  s.ok('B-stock boxing works on the rows the new flow made',bx.ok,bx.msg);
  const reopen=await oa.reopen(PX,'checking the reopen path');
  s.ok('an owner can reopen the PO-401 reconciliation (old path)',reopen.ok,reopen.msg);
  s.ok('nothing the OFF run did deleted or rewrote a row the ON run wrote (entries and lots only grew or stayed)',S.colKeys('po_qc_entries').length>=Number(JSON.parse(BEFORE)[0])&&S.colKeys('po_qc_lots').length>=Number(JSON.parse(BEFORE)[1]));
  s.ok('findings recorded: '+FINDINGS.length,true,FINDINGS.join(' || '));
  return s;
};
