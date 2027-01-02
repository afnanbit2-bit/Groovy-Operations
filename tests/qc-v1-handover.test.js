/* QC flow v1 HANDOVER RUN (made-up PO-404, simulated devices of tests/qc-m0-kit.js over one shared store, switch ON).
   One flow:2 PO goes through the NEW core (lots with bundles + eight checks + the PIN stamp, sort with a fault type, rework fixed / failed and undo, B-stock, a short count
   asked by the checker and closed by the QC manager with bells, a missing-bundle decision) and then CONTINUES through today's UNCHANGED packing path: the Ready-to-Barcode pool
   (poToBarcodeBySize), the STN booking (window.bookTransfer), the B-stock boxing (bstockAssign, bstockTransferCarton) and what the stock receiver reads (stockTransfers on the PO).
   It proves the PO is never stuck: the pieces the core passed and fixed appear in the pool the old screens read, a STN can be booked for exactly that number, the B-stock pieces
   are in the B-stock list. Gaps (what the old screens cannot read) are printed as NOTE lines and counted in the last assertion. */
'use strict';
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK,dropTickets}=require('./qc-m0-kit');
const J=JSON.stringify;
const EXTRA=['js/qc-flow.js','js/qc-v1-write.js'];
const ON={'js/qc-v1-write.js':[['const QCV1_ALL=false;','const QCV1_ALL=true;']],
  'js/ph-data.js':[["Object.freeze(['faizan','haris','shahmeer'])","Object.freeze(['faizan','haris','shahmeer','qcteam','packing'])"]]};
const b64=o=>Buffer.from(J(o)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const ROS={haris:['zCuTdnXxgp0LfQbWZ2d8','Haris','qc_checker'],rida:['rYUYvHOW5d99nCQUTFYI','Rida','qc_checker'],basit:['23emq8kecqo1G7P7eO68','Basit','packing']};
const stampFor=(who,station)=>{const r=ROS[who],now=CLOCK.t;return{employeeId:r[0],stamp:b64({employeeId:r[0],name:r[1],role:r[2],station:station,iat:now,exp:now+3600000})+'.sig'};};
const IDS=['count','size_article','shade','stitching','fabric','shape','measured_pieces','print'];
// the eight answers of one bundle; fail = {check id: note}; measured = [[chart, measured]]
const sheet=(bundle,fail,fault,measured)=>{
  const checks={};IDS.forEach(id=>{checks[id]=fail&&fail[id]?{ok:false,note:fail[id]}:{ok:true};});
  checks.measured_pieces.measures=(measured||[[30,30.5],[30,29.5]]).map(x=>({spec:x[0],actual:x[1]}));
  checks.measured_pieces.ok=checks.measured_pieces.measures.every(m=>Math.abs(m.actual-m.spec)<=1);
  return Object.assign({bundle:bundle,checks:checks},fault?{fault:fault}:{});
};
module.exports=async function(){
  const s=suite('qc-v1-handover');
  const gaps=[];
  CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;
  const S=makeStore();seed(S);dropTickets(S);
  const mk=(u,l)=>makeDevice(S,u,l||u,{extraFiles:EXTRA,mut:ON});
  const q=mk('qcteam'),p=mk('packing'),m=mk('shahmeer'),a=mk('afnan');
  const HQ=()=>stampFor('haris','qcteam'),RQ=()=>stampFor('rida','qcteam'),BP=()=>stampFor('basit','packing');
  const PO='PO-404';
  const poNow=()=>S.get('pos/'+PO);
  const pool=dev=>dev.app.run('(function(){const po=allPOs.find(x=>x.fbKey==="'+PO+'");return{ready:poToBarcodeBySize(po),pend:qcPendingBySize(po),bst:qcBstockBySize(po),bstOpen:bstockUnassignedBySize(po),xfer:poTransferredBySize(po)};})()');
  await q.refresh();await p.refresh();await m.refresh();await a.refresh();

  s.section('1. lots: bundles + the eight checks + the stamp (S40 M40 L30 of a cut of 120; bundle 7 never comes)');
  let r=await q.receive(PO,{S:40,M:40},{pin:HQ(),bundles:[{id:'B1',size:'S',qty:20},{id:'B2',size:'S',qty:20},{id:'B3',size:'M',qty:20},{id:'B4',size:'M',qty:20}],
    checks:[sheet('B1'),sheet('B2',{stitching:'open seam at the hem'},'stitching'),sheet('B3'),sheet('B4')]});
  s.ok('lot 1 with checks saves',r.ok,r.msg);
  await q.refresh();
  r=await q.receive(PO,{L:30},{pin:HQ(),bundles:[{id:'B5',size:'L',qty:20},{id:'B6',size:'L',qty:10}],checks:[sheet('B5'),sheet('B6',{measured_pieces:'chest 2 inch small'},'measured_pieces',[[30,28]])]});
  s.ok('lot 2 with checks saves (B6 failed on the measurement)',r.ok,r.msg);
  await q.refresh();await m.refresh();await a.refresh();await p.refresh();
  const lots=S.colKeys('po_qc_lots').filter(k=>k.indexOf(PO)>-1).map(k=>S.get(k));
  const b2=lots[0].bundles.find(b=>b.id==='B2'),b6=lots[1].bundles.find(b=>b.id==='B6');
  s.ok('B2 stored: k 11101111, note, fault, still {id,size,qty}',b2&&b2.k==='11101111'&&b2.f==='stitching'&&b2.n.stitching&&b2.qty===20&&b2.size==='S');
  s.ok('B6 stored: the measurement check failed by 2 inches',b6&&b6.k==='11111101'&&b6.f==='measured_pieces'&&J(b6.m)===J([30,28]));
  s.ok('the receive entry carries the same bundles (allowed key), in the v2 key list',(()=>{const e=S.colKeys('po_qc_entries').filter(k=>/-R-/.test(k)).map(k=>S.get(k))[0];return e.bundles.length===4&&e.bundles[1].k==='11101111'&&Object.keys(e).every(k=>'poId,type,status,flow,by,byName,byUid,at,day,month,dev,total,code,article,cutMaster,firstRecvAt,sizes,lotId,size,buckets,outcome,fault,note,undoes,reason,bundles'.split(',').indexOf(k)>-1);})());
  let pl=await pool(q);
  s.eq('waiting for QC: S40 M40 L30',J(pl.pend),J({S:40,M:40,L:30}));
  s.ok('nothing is ready to barcode yet',J(pl.ready)==='{}');

  s.section('2. sort with a fault type');
  r=await q.dispose(PO,'S',{passed:30,rafu:5,bstock:5},{pin:HQ()});
  s.ok('a sort with rafu and B-stock but no fault type is refused',!r.ok&&/fault type/.test(r.msg),r.msg);
  r=await q.dispose(PO,'S',{passed:30,rafu:5,bstock:5},{pin:HQ(),fault:{rafu:'stitching',bstock:'fabric'}});
  s.ok('S sorted: 30 passed, 5 rafu (stitching), 5 B-stock (fabric)',r.ok,r.msg);
  r=await q.dispose(PO,'M',{passed:40},{pin:HQ()});
  s.ok('M all passed: no fault type needed',r.ok,r.msg);
  r=await q.dispose(PO,'L',{passed:20,washing:5,alteration:5},{pin:RQ(),fault:{washing:'shade',alteration:'shape'}});
  s.ok('L sorted: 20 passed, 5 washing (shade), 5 alteration (shape), by Rida',r.ok,r.msg);
  const ds=S.colKeys('po_qc_entries').filter(k=>/-D-/.test(k)).map(k=>S.get(k));
  s.ok('the sort entries: fault key (one type or mixed), the list in the note, only allowed keys',ds.length===3&&ds[0].fault==='mixed'&&/rafu:stitching bstock:fabric/.test(ds[0].note)&&!('fault' in ds[1])&&ds[2].fault==='mixed'&&ds.every(e=>Object.keys(e).every(k=>'poId,type,status,flow,by,byName,byUid,at,day,month,dev,total,code,article,cutMaster,firstRecvAt,sizes,lotId,size,buckets,outcome,fault,note,undoes,reason,bundles'.split(',').indexOf(k)>-1)&&(e.note||'').length<=200&&(e.fault||'').length<=40),J(ds.map(e=>[e.fault,e.note])));
  s.ok('the rows on the PO carry the fault per row',poNow().qcDispositions.filter(x=>x.kind==='rafu')[0].fault==='stitching'&&poNow().qcDispositions.filter(x=>x.kind==='alteration')[0].fault==='shape');
  await q.refresh();await p.refresh();
  pl=await pool(q);
  s.eq('after the sort: ready S30 M40 L20, B-stock S5',J([pl.ready,pl.bst]),J([{S:30,M:40,L:20},{S:5}]));

  s.section('3. rework: fixed, failed, undo, redo');
  const RW=(dev,o)=>dev._classic('rework','window.qcResolveRework('+J(PO)+',null,'+J(o)+')',{});
  r=await RW(q,{size:'S',from:'rafu',fixed:3,pin:HQ()});
  s.ok('S rafu: 3 fixed',r.ok,r.msg);
  r=await RW(q,{size:'S',from:'rafu',failed:2,pin:HQ()});
  s.ok('S rafu: 2 failed without a fault type is refused',!r.ok&&/fault type/.test(r.msg),r.msg);
  r=await RW(q,{size:'S',from:'rafu',failed:2,fault:'stitching',pin:HQ()});
  s.ok('S rafu: 2 failed (stitching) to B-stock',r.ok,r.msg);
  r=await RW(q,{size:'L',from:'washing',fixed:5,pin:RQ()});
  s.ok('L washing: 5 fixed',r.ok,r.msg);
  r=await RW(q,{size:'L',from:'alteration',fixed:5,pin:RQ()});
  s.ok('L alteration: 5 fixed (a mistake: they failed)',r.ok,r.msg);
  const wkey=S.colKeys('po_qc_entries').filter(k=>/-W-/.test(k)).map(k=>k.split('/')[1]).filter(i=>S.get('po_qc_entries/'+i).size==='L'&&S.get('po_qc_entries/'+i).total===5).pop();
  r=await q.app.run('window.qcUndoRework('+J(wkey)+',"they failed the fit, not fixed",'+J({pin:RQ()})+')');
  s.ok('the mistaken entry is undone',r.ok,J(r));
  r=await RW(q,{size:'L',from:'alteration',failed:5,fault:'shape',pin:RQ()});
  s.ok('L alteration: 5 failed (shape) to B-stock',r.ok,r.msg);
  await q.refresh();await p.refresh();await m.refresh();await a.refresh();
  pl=await pool(p);
  s.eq('packing device reads: ready S33 M40 L25, B-stock made S7 L5',J([pl.ready,pl.bst]),J([{S:33,M:40,L:25},{S:7,L:5}]));
  s.ok('nothing is left in rework or waiting: nothing waits for QC (every piece that came is sorted)',J(pl.pend)==='{}'&&J(await p.app.run('(function(){const po=allPOs.find(x=>x.fbKey==="'+PO+'");return _QC_RW_BUCKETS.map(k=>[k,_qcReworkGroups(po,"S").filter(g=>g.from===k).reduce((n,g)=>n+g.open,0)]);})()'))===J([['rafu',0],['washing',0],['alteration',0]]),J(pl.pend));

  s.section('4. short count: the checker asks, the QC manager closes, bells; missing bundle decision');
  const nB=S.colKeys('hrm_notifications').length;
  r=await q.app.run('phQcAsk('+J(PO)+',{recv:110,want:120},{pin:'+J(HQ())+'})');
  s.ok('the checker asks the QC manager',r.ok,J(r));
  r=await q.close(PO,{});
  s.ok('the QC Team login cannot close',!r.ok&&r.code==='forbidden',r.msg);
  const BD=(dev,dec,note,o)=>dev.app.run('window.qcRecordBundleDecision(allPOs.find(function(x){return x.fbKey==='+J(PO)+';}),["B7"],'+J(dec)+','+J(note)+',null,'+J(o||{})+')');
  r=await BD(q,'remake','production makes it again');
  s.ok('the QC Team login cannot decide on a missing bundle',!r.ok&&r.code==='forbidden',J(r));
  r=await BD(m,'found','it was on the ironing table');
  s.ok('found without the bundle number and size is refused',!r.ok&&/turned up/.test(r.error),J(r));
  r=await BD(m,'found','it was on the ironing table',{found:[{id:'B9',size:'L'}]});
  s.ok('found names a bundle that was not missing: refused',!r.ok&&/not one of the missing/.test(r.error),J(r));
  r=await BD(m,'remake','production makes bundle 7 again');
  s.ok('remake is recorded (history row qc_bundle_decision, expected later)',r.ok,J(r));
  const bdh=S.colKeys('pos/'+PO+'/history').map(k=>S.get(k)).filter(h=>h.type==='qc_bundle_decision');
  s.ok('one row: decision remake, bundles [B7], expected later',bdh.length===1&&bdh[0].data.decision==='remake'&&J(bdh[0].data.bundles)==='["B7"]'&&bdh[0].data.expected==='later',J(bdh));
  r=await m.close(PO,{reason:'bundle 7 (10 pieces) never came from the line',cause:'lost_in_line'});
  s.ok('the QC manager closes the count short with a reason and a cause',r.ok,r.msg);
  const bells=S.colKeys('hrm_notifications').slice(nB).map(k=>S.get(k));
  s.ok('bells: the Operations Manager and both owners',J(bells.map(b=>b.forUser).sort())===J(['afnan','ammar','mustafa']));
  s.eq('the recon is closed with one close_short override',J([S.get('po_qc_recon/'+PO).status,S.get('po_qc_recon/'+PO).overrides.length]),J(['closed',1]));
  s.ok('the PO is completed at QC (what the stock calculator reads)',poNow().currentStage==='completed'||poNow().poStatus==='complete'||(poNow().stages&&poNow().stages.qc&&poNow().stages.qc.doneAt),J([poNow().currentStage,poNow().poStatus]));
  await p.refresh();await m.refresh();

  s.section('5. today\'s packing path carries on: Ready-to-Barcode pool -> STN -> stock; B-stock boxes -> carton out');
  pl=await pool(p);
  s.eq('after the close the pool is unchanged: passed + fixed = 98',J([pl.ready,Object.values(pl.ready).reduce((x,y)=>x+y,0)]),J([{S:33,M:40,L:25},98]));
  r=await p.transfer(PO,{S:33,M:40,L:26},{pin:BP()});
  s.ok('a STN for more than the pool is refused (L26 of 25) and no number is spent',!r.ok&&/Only 25 pcs of size L/.test(r.msg)&&S.get('counters/main').stock_transfer===20,r.msg);
  r=await p.transfer(PO,{S:33,M:40,L:25});
  s.ok('a STN with no PIN stamp is refused (Packing Team login, switch on)',!r.ok&&/PIN/.test(r.msg)&&S.get('counters/main').stock_transfer===20,r.msg);
  r=await p.transfer(PO,{S:33,M:40,L:25},{pin:BP()});
  s.ok('the STN for exactly passed + fixed (98) books',r.ok,r.msg);
  const stn=S.colKeys('stock_transfers').map(k=>S.get(k));
  s.ok('the STN document: total 98, status booked, who (person + login) and emp',stn.length===1&&stn[0].total===98&&stn[0].status==='booked'&&stn[0].by==='Basit (Packing Team)'&&stn[0].emp==='23emq8kecqo1G7P7eO68'&&stn[0].poId===PO,J(stn));
  s.eq('the PO keeps stockTransfers rows summing to 98',poNow().stockTransfers.reduce((n,x)=>n+x.qty,0),98);
  await p.refresh();
  pl=await pool(p);
  s.ok('the pool is now empty (everything moved)',J(pl.ready)==='{}'&&J(pl.xfer)===J({S:33,M:40,L:25}),J(pl));
  // B-stock: box and hand over
  s.eq('B-stock waiting to be boxed: S7 L5',J(pl.bstOpen),J({S:7,L:5}));
  r=await p.box(PO,'S',7,'__new__',{pin:BP()});
  s.ok('S 7 pieces boxed in a new carton',r.ok,r.msg);
  await p.refresh();
  const cid=S.colKeys('bstock_cartons')[0].split('/')[1];
  r=await p.box(PO,'L',5,cid,{pin:BP()});
  s.ok('L 5 pieces boxed in the same carton',r.ok,r.msg);
  await p.refresh();
  r=await p.cartonOut(cid,{pin:BP()});
  s.ok('the carton goes out (transferred)',r.ok,r.msg);
  s.ok('carton status transferred, 2 items, 12 pieces',S.get('bstock_cartons/'+cid).status==='transferred'&&S.colKeys('bstock_items').map(k=>S.get(k)).reduce((n,x)=>n+x.qty,0)===12,J(S.get('bstock_cartons/'+cid)));
  await p.refresh();
  pl=await pool(p);
  s.ok('nothing is left to box',J(pl.bstOpen)==='{}',J(pl));

  s.section('6. an older PO (no flow): packRecord takes the stamp behind the switch');
  const pa=mk('packing','pa');await pa.refresh();
  r=await pa.legacyReceive('PO-300',{S:10});
  s.ok('switch ON, Packing Team login, no stamp: refused, nothing saved',!r.ok&&/PIN/.test(r.msg)&&!(S.get('pos/PO-300').packingReceipts||[]).length,r.msg);
  r=await pa.legacyReceive('PO-300',{S:10},{pin:BP()});
  s.ok('with the stamp the receipt saves and names the person and the employee id',r.ok&&S.get('pos/PO-300').packingReceipts[0].by==='Basit (Packing Team)'&&S.get('pos/PO-300').packingReceipts[0].emp==='23emq8kecqo1G7P7eO68',r.msg);

  s.section('7. gaps: what the new core leaves that the old packing screens cannot read');
  // a) the B-stock sign-off, the count out of ironing, the A-stock box count and the stock receiver have no writer (mock screens 10, 13, 14, 17, 18)
  const st0=S.get('stock_transfers/'+S.colKeys('stock_transfers')[0].split('/')[1]);
  if(st0.status==='booked')gaps.push('stock_transfers/<id>.status stays "booked": no writer sets received / received short (js/production.js bookTransfer builds it, nothing after it)');
  const car=S.get('bstock_cartons/'+cid);
  if(!('receivedBy' in car))gaps.push('bstock_cartons/<id>: no receivedBy/receivedAt (status goes open -> transferred only)');
  // b) the check results are read by nothing yet
  const lot0=lots[0];
  if(lot0.bundles.some(b=>typeof b.k==='string'))gaps.push('po_qc_lots.bundles[].k/m/n/f: stored, read by no screen yet (qcfBundleCheckDecode is the reader)');
  gaps.forEach(g=>process.stdout.write('    NOTE gap: '+g+'\n'));
  s.ok('the PO was never stuck: every cut piece is accounted (98 to stock, 12 B-stock boxed, 10 closed short), and the gaps are only writers that do not exist yet',gaps.length===3&&98+12+10===120);
  s.section('8. switch OFF: checks and the fault option are ignored, nothing new is written');
  const off=makeDevice(S,'faizan','off',{extraFiles:EXTRA});await off.refresh();
  r=await off.receive('PO-401',{XS:5,S:8,M:9,L:5,XL:3},{bundles:[{id:'X1',size:'S',qty:8}],checks:[sheet('X1')]});
  s.ok('a lot with opts.checks saves with the switch off',r.ok,r.msg);
  const ol=S.colKeys('po_qc_lots').filter(k=>k.indexOf('PO-401')>-1).map(k=>S.get(k))[0];
  s.ok('and the bundle item is only {id, size, qty}: no k / m / n / f',J(Object.keys(ol.bundles[0]).sort())===J(['id','qty','size']),J(ol.bundles));
  r=await off.dispose('PO-401','XS',{passed:3,rafu:2});
  s.ok('a sort with rafu and no fault type is fine with the switch off, and the entry has no fault key',r.ok&&!('fault' in S.get('pos/PO-401').qcDispositions.filter(x=>x.kind==='rafu')[0]),r.msg);
  return s;
};
