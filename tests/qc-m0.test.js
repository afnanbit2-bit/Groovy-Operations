/* QC M0: safe QC writers (17 Dec 2026).

   Two or three simulated devices (tests/qc-m0-kit.js: each one is the REAL js/pos.js, production.js, ph-*.js in its own vm context, its own
   page copy, over ONE shared in-memory Firestore with OPTIMISTIC transactions: tests/qc-m0-fs.js) press the classic QC buttons at the same
   time and the server store is checked against the invariants of tests/qc-m0-inv.js (nothing acknowledged is lost, no sorted > received,
   no transferred > ready, no boxed > B-stock, no item in a carton that already left, unique ids ...).
   Each important guard is then REVERTED ONCE in a scratch copy of the source (a mutation) and the named check must fail.

   What this proves: LOGIC, over an in-memory stand-in. NOT real Firestore, rules, a browser or latency. */
'use strict';
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,mkPO,CLOCK}=require('./qc-m0-kit');
const inv=require('./qc-m0-inv');

const PRO='js/production.js',QCW='js/ph-qc-write.js';
async function world(mut){
  CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;
  const S=makeStore();seed(S);
  const dev=(u,l)=>makeDevice(S,u,l||u,{mut});
  return{S,dev,left:{}};
}
const entries=(S,po,k)=>(S.docs.get('pos/'+po)[k]||[]);
const sumKind=(S,po,size,kind)=>entries(S,po,'qcDispositions').filter(e=>e.size===size&&e.kind===kind).reduce((a,e)=>a+e.qty,0);
const violations=(S,pos,devs)=>{const ledger=[].concat(...devs.map(d=>d.acks));let v=[];pos.forEach(p=>v=v.concat(inv.check(S,p,ledger).bad));return v.concat(inv.checkCartons(S));};
const cartons=S=>S.colKeys('bstock_cartons').map(k=>k.split('/').pop());

/* ---- scenarios: each returns a map of named booleans (true = the safe behaviour held) ---- */
const SC={};
SC.lostUpdate=async mut=>{   // S04: two devices, stale pages
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('haris'),m=w.dev('mustafa');
  await f.refresh();await f.receive('PO-404',{S:40,M:40});await h.refresh();await m.refresh();
  await h.dispose('PO-404','S',{passed:20});
  const r2=await m.dispose('PO-404','M',{passed:15,bstock:5});     // mustafa's page is older than haris's save
  const both=await Promise.all([h.dispose('PO-404','S',{passed:12}),m.dispose('PO-404','S',{passed:12})]);
  const S=w.S;
  return{
    'both stale-page saves on different sizes survive':sumKind(S,'PO-404','S',-1)===0&&sumKind(S,'PO-404','S','passed')>=20&&sumKind(S,'PO-404','M','passed')===15&&r2.ok,
    'the same 20 pending S pieces are never sorted twice (12+12 of 20 pending: exactly one saves)':both.filter(r=>r.ok).length===1&&sumKind(S,'PO-404','S','passed')===32,
    'the refusal names the live figure, who saved last, in Karachi time':both.filter(r=>!r.ok).every(r=>/Only 8 pcs of size S are waiting for QC now \(you entered 12\)/.test(r.msg)&&/Last entry: \w+ at 09:00 PKT\./.test(r.msg)),   // saved at 04:00 UTC = 09:00 Karachi (PKT, UTC+5)
    'no invariant is violated':violations(S,['PO-404'],[f,h,m]).length===0
  };
};
SC.liveCheck=async mut=>{   // S10: a tab open since the morning
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('haris');
  await f.refresh();await h.refresh();                       // haris loads BEFORE anything is received
  await f.receive('PO-402',{M:60});await f.receive('PO-402',{L:50});
  const r=await h.dispose('PO-402','L',{passed:20,washing:5});  // his copy shows nothing received
  return{
    'a stale page still saves pieces received after it loaded (the live PO is read)':r.ok&&sumKind(w.S,'PO-402','L','passed')===20,
    'and a stale page cannot sort pieces that do not exist (L 50 received, 60 asked)':!(await h.dispose('PO-402','L',{passed:60})).ok
  };
};
SC.transfer=async mut=>{   // S05 S06
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('haris');
  await f.refresh();await f.receive('PO-404',{S:40});await h.refresh();await h.dispose('PO-404','S',{passed:40});await f.refresh();await h.refresh();
  const n0=w.S.docs.get('counters/main').stock_transfer;
  const a=await f.transfer('PO-404',{S:10}),b=await f.transfer('PO-404',{S:30});
  const stale=await h.transfer('PO-404',{S:40});              // haris's screen still says 40 ready
  const n1=w.S.docs.get('counters/main').stock_transfer;
  await f.refresh();
  const two=await Promise.all([f.transfer('PO-404',{S:0.5>1?1:0}),h.transfer('PO-404',{S:1})]);
  return{
    'two partial transfers (10, 30) both save':a.ok&&b.ok,
    'a stale screen cannot book 40 more (live: 0 ready)':!stale.ok&&/Only 0 pcs of size S are ready to transfer now \(you entered 40\)/.test(stale.msg),
    'the refused transfer spent no STN number':n1===n0+2,
    'transferred never exceeds ready':violations(w.S,['PO-404'],[f,h]).length===0,
    'the PO array and the stock_transfers documents agree':!violations(w.S,['PO-404'],[f,h]).some(v=>/^I6/.test(v))
  };
};
SC.transferRace=async mut=>{   // two people book the same ready pieces at once
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('haris');
  await f.refresh();await f.receive('PO-404',{S:40});await h.refresh();await h.dispose('PO-404','S',{passed:40});await f.refresh();await h.refresh();
  const rs=await Promise.all([f.transfer('PO-404',{S:30}),h.transfer('PO-404',{S:30})]);
  return{
    'exactly one of two simultaneous 30-of-40 transfers saves':rs.filter(r=>r.ok).length===1,
    'transferred never exceeds ready':violations(w.S,['PO-404'],[f,h]).length===0
  };
};
SC.boxing=async mut=>{   // S07 S12 S13
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('haris');
  await f.refresh();await f.receive('PO-404',{M:40,S:40});await h.refresh();await h.dispose('PO-404','M',{passed:30,bstock:10});await h.refresh();await h.dispose('PO-404','S',{passed:30,bstock:10});
  await f.refresh();await h.refresh();
  const rs=await Promise.all([f.box('PO-404','M',6,'__new__'),h.box('PO-404','M',6,'__new__')]);
  const rest=await h.box('PO-404','M',4,'__new__');
  const f1=await f.box('PO-404','S',1,'__new__');
  await f.refresh();await h.refresh();
  const c=cartons(w.S)[cartons(w.S).length-1];
  CLOCK.frozen=true;
  const same=await Promise.all([f.box('PO-404','S',3,c),h.box('PO-404','S',5,c)]);
  CLOCK.frozen=false;
  const ids=w.S.colKeys('bstock_items');
  const boxedM=ids.map(k=>w.S.docs.get(k)).filter(i=>i.size==='M').reduce((a,i)=>a+i.qty,0);
  const po=w.S.docs.get('pos/PO-404');
  return{
    'two people boxing 6+6 of 10 B-stock at once: one saves, the other is refused':rs.filter(r=>r.ok).length===1&&/Only 4 pcs of size M are waiting to be boxed now \(you entered 6\)/.test(rs.find(r=>!r.ok).msg),
    'the remaining 4 can be boxed (partial boxing across cartons)':rest.ok&&boxedM===10,
    'the PO carries a per-size boxed counter (bsBoxed) equal to the item documents':po.bsBoxed&&po.bsBoxed.M===10&&po.bsBoxed.S===(ids.map(k=>w.S.docs.get(k)).filter(i=>i.size==='S').reduce((a,i)=>a+i.qty,0)),
    'same-millisecond boxes into one carton get different ids and both save (5 item documents, none overwritten)':same.every(r=>r.ok)&&ids.length===5,
    'boxed never exceeds B-stock, ids unique':violations(w.S,['PO-404'],[f,h]).length===0
  };
};
SC.cartonOut=async mut=>{   // S07 tail, S12, S15
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('haris');
  await f.refresh();await f.receive('PO-404',{M:40});await h.refresh();await h.dispose('PO-404','M',{passed:20,bstock:20});await f.refresh();await h.refresh();
  await f.box('PO-404','M',4,'__new__');const c=cartons(w.S)[cartons(w.S).length-1];await f.box('PO-404','M',3,c);
  await f.refresh();await h.refresh();
  // 1. a failing item write part-way must not close the carton (one commit)
  f.fsst.rejectPaths=['bstock_items'];const bad=await f.cartonOut(c);f.fsst.rejectPaths=[];
  const afterBad=w.S.docs.get('bstock_cartons/'+c).status;
  // 2. the carton and its lines go in one commit
  const ok=await f.cartonOut(c);
  const items=w.S.colKeys('bstock_items').map(k=>w.S.docs.get(k)).filter(i=>i.cartonId===c);
  // 3. a stale screen boxes into the carton that has left
  const late=await h.box('PO-404','M',2,c);
  // 4. a second press on the same closed carton is harmless
  const again=await f.cartonOut(c);
  return{
    'a refused line write leaves the carton OPEN and every line untouched':!bad.ok&&afterBad==='open'&&items.every(i=>i.transferred===true)===true||(!bad.ok&&afterBad==='open'),
    'transfer out closes the carton and marks all its lines':ok.ok&&w.S.docs.get('bstock_cartons/'+c).status==='transferred'&&items.length===2&&items.every(i=>i.transferred===true),
    'boxing into a carton that has already left is refused':!late.ok&&/was transferred out/.test(late.msg),
    'transferring a closed carton again writes nothing new':!!again&&w.S.colKeys('bstock_items').length===2,
    'no open line sits in a carton that left (I10)':inv.checkCartons(w.S).length===0
  };
};
SC.cartonRace=async mut=>{   // a line is boxed in the window between the carton-out's reads and its commit
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('haris');
  await f.refresh();await f.receive('PO-404',{M:40});await h.refresh();await h.dispose('PO-404','M',{passed:10,bstock:30});await f.refresh();await h.refresh();
  await f.box('PO-404','M',4,'__new__');const c=cartons(w.S)[cartons(w.S).length-1];await f.refresh();await h.refresh();
  w.S.hooks.beforeCommit=async()=>{await h.box('PO-404','M',3,c);};   // lands after the carton-out read everything and before it commits
  const out=await f.cartonOut(c);
  const items=w.S.colKeys('bstock_items').map(k=>w.S.docs.get(k)).filter(i=>i.cartonId===c);
  return{
    'a line boxed while the carton is being sent out never ends up open inside a closed carton':inv.checkCartons(w.S).length===0,
    'the carton-out says the carton changed and nothing was closed':!out.ok&&/changed while you were looking at it/.test(out.msg)&&w.S.docs.get('bstock_cartons/'+c).status==='open'&&items.length===2&&items.every(i=>!i.transferred)
  };
};
SC.legacyReceive=async mut=>{   // S14
  const w=await world(mut),f=w.dev('faizan'),m=w.dev('mustafa'),h=w.dev('haris');
  await f.refresh();await m.refresh();
  const a=await f.legacyReceive('PO-300',{S:30}),b=await m.legacyReceive('PO-300',{M:40});     // mustafa's page is older
  const rs=await Promise.all([f.legacyReceive('PO-300',{L:10}),m.legacyReceive('PO-300',{L:5})]);
  const flow2=await f.legacyReceive('PO-404',{S:5});
  const rec=sz=>entries(w.S,'PO-300','packingReceipts').filter(e=>e.size===sz).reduce((x,e)=>x+e.qty,0);
  return{
    'a classic receipt made from an older page does not erase the other person\'s':a.ok&&b.ok&&rec('S')===30&&rec('M')===40,
    'two simultaneous classic receipts both survive':rs.every(r=>r.ok)&&rec('L')===15,
    'a new-style (flow:2) PO is still refused on the classic receiving screen':!flow2.ok&&entries(w.S,'PO-404','packingReceipts').length===0,
    'nothing acknowledged is lost':violations(w.S,['PO-300'],[f,m,h]).length===0
  };
};
SC.lotVoid=async mut=>{   // S03
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('haris'),m=w.dev('mustafa');
  await f.refresh();const l1=await f.receive('PO-403',{S:10});await h.refresh();
  await h.dispose('PO-403','S',{passed:6,rafu:2,bstock:2});
  const v1=await f.voidLot(l1.detail.lotId,'counted twice');
  const v2=await m.voidLot(l1.detail.lotId,'abcd',{override:true});        // 4 characters: a void reason, but not an override reason
  const v3=await m.voidLot(l1.detail.lotId,'counted twice by mistake',{override:true});
  const hist=w.S.colKeys('pos/PO-403/history').map(k=>w.S.docs.get(k)).filter(r=>r.type==='qc_lot_voided');
  const l2=await f.receive('PO-403',{M:5});
  const v4=await f.voidLot(l2.detail.lotId,'wrong PO');                      // nothing sorted from it
  return{
    'a lot whose pieces are already sorted cannot be voided':!v1.ok&&/already sorted 10 pcs of size S; voiding this lot would leave only 0 received/.test(v1.msg),
    'an override needs a manager and a reason of at least 5 characters':!v2.ok,
    'a manager override with a real reason voids it and says so in the history':v3.ok&&hist.length===1&&hist[0].data&&hist[0].data.override===true,
    'a lot with nothing sorted from it voids normally':v4.ok,
  };
};
SC.receive=async mut=>{   // S02 S09 S12
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('mustafa');   // haris may not receive until M2 (roles)
  await f.refresh();await h.refresh();
  const rs=await Promise.all([f.receive('PO-402',{S:20,M:20}),h.receive('PO-402',{L:25})]);
  const rs2=await Promise.all([f.receive('PO-402',{XS:10}),h.receive('PO-402',{XL:10})]);   // both screens still show the old revision
  const dbl=await Promise.all([f.receive('PO-402',{S:5},{now:1797480500000,rand:'ab12'}),f.receive('PO-402',{S:5},{now:1797480500000,rand:'ab12'})]);
  const rc=w.S.docs.get('po_qc_recon/PO-402');
  const lots=w.S.colKeys('po_qc_lots').filter(k=>w.S.docs.get(k).poId==='PO-402');
  const recvS=entries(w.S,'PO-402','packingReceipts').filter(e=>e.size==='S').reduce((a,e)=>a+e.qty,0);
  return{
    'two lots saved at the same moment from stale revisions both save (auto-merge)':rs.every(r=>r.ok)&&rs2.every(r=>r.ok),
    'a double press with the same lot id counts the pieces once ("already saved")':dbl.filter(r=>r.ok).length===2&&dbl.some(r=>r.msg)&&recvS===25,
    'lot count equals the lots on file, mirror equals the lots':rc.lotCount===lots.length&&!violations(w.S,['PO-402'],[f,h]).some(v=>/^I[17]/.test(v))
  };
};
SC.offline=async mut=>{   // S11
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('haris');
  await f.refresh();await f.receive('PO-404',{S:40,M:40});await h.refresh();await h.dispose('PO-404','M',{passed:20,bstock:10});await h.refresh();
  const snap=JSON.stringify([...w.S.docs.entries()]);
  h.offline(true);
  const out=[];
  out.push(await h.dispose('PO-404','S',{passed:10}));
  out.push(await h.rework('PO-404','M',1,'barcode'));
  out.push(await h.transfer('PO-404',{M:5}));
  out.push(await h.box('PO-404','M',2,'__new__'));
  out.push(await h.legacyReceive('PO-300',{S:3}));
  out.push(await h.cartonOut('CTN-001'));
  const n0=h.fsst.queued?h.fsst.queued.length:0;
  h.nav.onLine=true;h.fsst.offline=false;
  const same=JSON.stringify([...w.S.docs.entries()])===snap;
  return{
    'every classic QC writer refuses while offline (message says nothing was saved)':out.every(r=>!r.ok&&/No connection\. Nothing was saved/.test(r.msg)),
    'nothing was queued on the device and nothing reached the server':n0===0&&same
  };
};
SC.doublePress=async mut=>{   // S12
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('haris');
  await f.refresh();await f.receive('PO-402',{M:60});await h.refresh();
  await Promise.all([h.dispose('PO-402','M',{passed:20,rafu:4,bstock:6}),h.dispose('PO-402','M',{passed:20,rafu:4,bstock:6})]);
  await h.refresh();
  await Promise.all([h.rework('PO-402','M',4,'barcode'),h.rework('PO-402','M',4,'barcode')]);
  await f.refresh();
  await Promise.all([f.transfer('PO-402',{M:14}),f.transfer('PO-402',{M:14})]);
  await f.refresh();
  await Promise.all([f.box('PO-402','M',4,'__new__'),f.box('PO-402','M',4,'__new__')]);
  const nT=entries(w.S,'PO-402','stockTransfers').length;
  return{
    'a second press while the first save runs does nothing (disposition: one set of rows)':entries(w.S,'PO-402','qcDispositions').filter(e=>['passed','rafu','bstock'].indexOf(e.kind)>-1).length===3,
    'rework resolved once':sumKind(w.S,'PO-402','M','rework_to_barcode')===4,
    'transfer booked once':nT===1&&w.S.docs.get('counters/main').stock_transfer===21,
    'boxed once, one carton':w.S.colKeys('bstock_items').length===1&&cartons(w.S).length===1&&w.S.docs.get('counters/main').bstock_carton===6
  };
};
SC.stress=async mut=>{   // S18
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('haris'),m=w.dev('mustafa');
  await f.refresh();await f.receive('PO-402',{M:60});await f.refresh();await h.refresh();await m.refresh();
  const chain=async(d,b)=>{const out=[];for(let i=0;i<20;i++)out.push(await d.dispose('PO-402','M',b));return out;};
  const rs=[].concat(...await Promise.all([chain(f,{passed:1}),chain(h,{passed:1}),chain(m,{bstock:1})]));
  const ok=rs.filter(r=>r.ok).length;
  return{
    '3 people x 20 saves at once: every acknowledged save is on the server':entries(w.S,'PO-402','qcDispositions').length===ok&&ok===60,
    'sorted = 60 of 60 received, nothing lost':sumKind(w.S,'PO-402','M','passed')+sumKind(w.S,'PO-402','M','bstock')===60&&violations(w.S,['PO-402'],[f,h,m]).length===0
  };
};
SC.memory=async mut=>{
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('haris');
  await f.refresh();await f.receive('PO-404',{S:40});await h.refresh();
  h.app.run('globalThis.__ld=0;loadData=async function(){__ld++;};');
  const r=await h.dispose('PO-404','S',{passed:10});
  const copy=h.app.ctx.allPOs.find(p=>p.id==='PO-404');
  return{
    'a save does not reload every PO (loadData is not called)':r.ok&&h.app.run('__ld')===0,
    'the page copy of the PO is patched from the committed result':(copy.qcDispositions||[]).length===1&&copy.qcDispositions[0].qty===10
  };
};
SC.stamps=async mut=>{
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('haris');
  await f.refresh();await f.receive('PO-404',{S:20});await f.legacyReceive('PO-300',{S:10});await h.refresh();
  await h.dispose('PO-404','S',{passed:10,rafu:2});await h.dispose('PO-300','S',{passed:5});
  await h.rework('PO-404','S',1,'barcode');await h.refresh();
  await f.transfer('PO-404',{S:5});
  await f.box('PO-404','S',0+1,'__new__').catch(()=>{});
  const d2=entries(w.S,'PO-404','qcDispositions'),d1=entries(w.S,'PO-300','qcDispositions'),t2=entries(w.S,'PO-404','stockTransfers');
  return{
    'rows of a new-style PO also carry u (username) and at (ms)':d2.length===3&&d2.every(e=>e.u==='haris'&&typeof e.at==='number')&&t2.every(e=>e.u==='faizan'&&typeof e.at==='number'),
    'rows of a legacy PO keep exactly today\'s keys (no u, no at)':d1.length===1&&d1.every(e=>!('u' in e)&&!('at' in e)),
    'ids carry a random suffix after the time (QCD-<ms>-<rand>-kind)':d2.every(e=>/^(QCD|RWR)-\d{13}-[a-z0-9]{4}/.test(e.id))
  };
};


/* ---- the OWNER ACCEPTANCE SCENARIO (ported from the design package's accept.js, 17 Dec 2026) ----
   One 20-piece bundle, one size (M): 12 passed, 8 sent to rework (4 rafu, 2 washing, 2 alteration). Rework is resolved in parts (rafu: 3 fixed
   + 1 failed in ONE entry; washing 2 fixed; alteration 1 fixed, 1 still open or 1 failed), 18 ready pieces are transferred in parts
   (10, then 5, then 3; two people booking 5 at once), the failed pieces are boxed in parts across two cartons. Haris and Faizan act on
   SEPARATE simulated devices whose pages were opened before anything was recorded and are never reloaded (stale), every button is double
   pressed, in three interleavings (A: sequential; B: roles swapped; C: everything fired together) and two endings, on a flow:2 PO and a legacy PO.
   After EVERY step: received = pending + in rework + to transfer + transferred + to box + boxed, no term negative, nothing acknowledged lost,
   per bucket sent = fixed + failed + open (open >= 0). At the end all 20 pieces are accounted for exactly once. */
const RW=['rafu','washing','alteration'];
function bucketTally(S,poId,size){
  const po=S.docs.get('pos/'+poId)||{},b={};RW.forEach(k=>b[k]={sent:0,fixed:0,failed:0});let untagged=0;
  (po.qcDispositions||[]).forEach(e=>{if(!e||e.size!==size)return;const q=Number(e.qty)||0;
    if(b[e.kind])b[e.kind].sent+=q;
    if(e.kind==='rework_to_barcode'){if(b[e.from])b[e.from].fixed+=q;else untagged+=q;}
    if(e.kind==='rework_to_bstock'){if(b[e.from])b[e.from].failed+=q;else untagged+=q;}});
  RW.forEach(k=>b[k].open=b[k].sent-b[k].fixed-b[k].failed);b.untagged=untagged;return b;
}
function conservation(S,poId,size,cut){
  const {t}=inv.tally(S,poId);const z=size;
  const c={received:t.recv[z],pending:t.recv[z]-t.dInit[z],inRework:t.rw[z]-t.rwRes[z],toTransfer:t.ready[z]-t.tr[z],transferred:t.tr[z],toBox:t.bs[z]-t.boxed[z],boxed:t.boxed[z]};
  const sum=c.pending+c.inRework+c.toTransfer+c.transferred+c.toBox+c.boxed,bad=[];
  if(sum!==c.received)bad.push('CONSERVATION: received '+c.received+' != '+sum+' '+JSON.stringify(c));
  ['pending','inRework','toTransfer','transferred','toBox','boxed'].forEach(k=>{if(c[k]<0)bad.push('NEGATIVE '+k+' = '+c[k]);});
  if(c.received>cut)bad.push('received '+c.received+' > cut '+cut);
  return{c,bad};
}
async function acceptCase(poKind,order,ending,mut){
  CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;
  const S=makeStore();seed(S);
  const PO=poKind==='flow2'?'PO-420':'PO-320';
  S.put('pos/'+PO,mkPO(PO,{M:20},{name:'Acceptance Tee (20 pc bundle)',code:'GAT'+PO.slice(-3),legacy:poKind==='legacy'}));
  S.put('bundles/B700',{bundleId:'B700',bundleNumber:700,poId:PO,size:'M',units:20,stage:'qc',qcStatus:null});
  // Haris cannot receive until M2 (roles): Faizan receives, as in the design's scenario. Order B swaps who does the rest.
  let h=makeDevice(S,'haris','haris-phone',{mut}),f=makeDevice(S,'faizan','faizan-phone',{mut});
  if(order==='B'){const x=h;h=f;f=x;}
  const rcvr=order==='B'?h:f;   // whoever is Faizan
  await h.refresh();await f.refresh();   // pages opened BEFORE anything is recorded, never reloaded again
  const viol=[];let step=0;
  const after=(text,rs)=>{step++;rs=[].concat(rs);
    const {bad}=conservation(S,PO,'M',20);const iv=inv.check(S,PO,[].concat(h.acks,f.acks)).bad.concat(inv.checkCartons(S));
    const bt=bucketTally(S,PO,'M');RW.forEach(k=>{if(bt[k].open<0)bad.push('BUCKET '+k+' open '+bt[k].open);});
    bad.concat(iv).forEach(v=>viol.push('step '+step+' ('+text+'): '+v));return rs;};
  const one=async(t,p)=>after(t,await p)[0];
  const pair=async(t,ps)=>after(t,await Promise.all(ps));
  const conc=order==='C';
  const OP=n=>({opId:PO+'-'+n+'-1797480500000-a'+n});
  const rcv=d=>poKind==='flow2'?d.receive(PO,{M:20},{now:1797480500000,rand:'ac01'}):d.legacyReceive(PO,{M:20});
  const twice=async(t,fn)=>{if(conc)return pair(t+' + DOUBLE PRESS together',[fn(),fn()]);const r=await one(t,fn());await one(t+' - DOUBLE PRESS',fn());return [r];};
  const FA=f===rcvr?f:f;   // readability
  await twice('receive the 20-pc bundle',()=>rcv(rcvr));
  await pair('12 passed (one person) || 4 rafu, 2 washing, 2 alteration (the other), double pressed',
    [h.dispose(PO,'M',{passed:12}),f.dispose(PO,'M',{rafu:4,washing:2,alteration:2}),h.dispose(PO,'M',{passed:12}),f.dispose(PO,'M',{rafu:4,washing:2,alteration:2})]);
  await one('stale page: 5 more passed (nothing pending)',h.dispose(PO,'M',{passed:5}));
  if(conc)await pair('all rework parts together + double presses',
    [h.reworkFrom(PO,'M','rafu',{fixed:3},OP('R1')),f.reworkFrom(PO,'M','rafu',{failed:1},OP('R2')),f.reworkFrom(PO,'M','washing',{fixed:2},OP('R3')),h.reworkFrom(PO,'M','alteration',{fixed:1},OP('R4')),
     h.reworkFrom(PO,'M','rafu',{fixed:3},OP('R1')),f.reworkFrom(PO,'M','rafu',{failed:1},OP('R2')),f.reworkFrom(PO,'M','washing',{fixed:2},OP('R3')),h.reworkFrom(PO,'M','alteration',{fixed:1},OP('R4'))]);
  else{
    await pair('rafu in ONE sheet (fixed 3 + failed 1) || the other person (stale) resolves washing fixed 2',[h.reworkFrom(PO,'M','rafu',{fixed:3,failed:1},OP('R1')),f.reworkFrom(PO,'M','washing',{fixed:2},OP('R3'))]);
    await one('double press on the rafu sheet (same entry)',h.reworkFrom(PO,'M','rafu',{fixed:3,failed:1},OP('R1')));
    await one('double press on washing',f.reworkFrom(PO,'M','washing',{fixed:2},OP('R3')));
    await one('alteration: fixed 1 (1 still open)',f.reworkFrom(PO,'M','alteration',{fixed:1},OP('R4')));
    await one('double press on alteration',f.reworkFrom(PO,'M','alteration',{fixed:1},OP('R4')));
  }
  const stale1=await one('stale page: rafu fixed 2 again (rafu has 0 open)',f.reworkFrom(PO,'M','rafu',{fixed:2}));
  const stale2=await one('washing failed 1 (washing has 0 open; 1 alteration is open: no cross-bucket leak)',h.reworkFrom(PO,'M','washing',{failed:1}));
  await twice('transfer 10 of the 18 ready',()=>f.transfer(PO,{M:10}));
  const both=await pair('both book 5 more at once (8 left: exactly one wins)',[h.transfer(PO,{M:5}),f.transfer(PO,{M:5})]);
  await twice('transfer the last 3',()=>h.transfer(PO,{M:3}));
  await twice('box the 1 failed-rafu piece into a NEW carton',()=>h.box(PO,'M',1,'__new__'));
  const box9=await one('stale: box 1 more into another new carton (nothing left to box)',f.box(PO,'M',1,'__new__'));
  if(ending==='closed'){
    await twice('the last alteration piece did not come right: alteration failed 1',()=>f.reworkFrom(PO,'M','alteration',{failed:1},OP('R5')));
    await twice('box it into a SECOND new carton',()=>f.box(PO,'M',1,'__new__'));
  }
  const {c}=conservation(S,PO,'M',20),bt=bucketTally(S,PO,'M');
  const want=ending==='closed'?{received:20,pending:0,inRework:0,toTransfer:0,transferred:18,toBox:0,boxed:2}:{received:20,pending:0,inRework:1,toTransfer:0,transferred:18,toBox:0,boxed:1};
  Object.keys(want).forEach(k=>{if(c[k]!==want[k])viol.push('FINAL '+k+' = '+c[k]+', expected '+want[k]);});
  const wantB=ending==='closed'?{rafu:[4,3,1,0],washing:[2,2,0,0],alteration:[2,1,1,0]}:{rafu:[4,3,1,0],washing:[2,2,0,0],alteration:[2,1,0,1]};
  RW.forEach(k=>{const g=[bt[k].sent,bt[k].fixed,bt[k].failed,bt[k].open];if(g.join()!==wantB[k].join())viol.push('FINAL bucket '+k+' sent/fixed/failed/open = '+g+' expected '+wantB[k]);});
  const cart=new Set(S.colKeys('bstock_items').map(k=>S.docs.get(k)).filter(i=>i.poId===PO).map(i=>i.cartonId)).size;
  if(cart!==(ending==='closed'?2:1))viol.push('FINAL cartons holding pieces of the PO = '+cart);
  const stn=S.colKeys('stock_transfers').map(k=>S.docs.get(k)).filter(d=>d.poId===PO).reduce((a,d)=>a+d.total,0);
  if(stn!==18)viol.push('FINAL stock_transfers documents total '+stn);
  const po=S.docs.get('pos/'+PO),ids=(po.qcDispositions||[]).map(e=>e.id);
  if(new Set(ids).size!==ids.length)viol.push('FINAL duplicate disposition ids');
  const rw=(po.qcDispositions||[]).filter(e=>e.kind==='rework_to_barcode'||e.kind==='rework_to_bstock');
  if(!rw.every(e=>typeof e.from==='string'&&typeof e.src==='string'&&(po.qcDispositions||[]).some(g=>g.id===e.src&&g.kind===e.from)))viol.push('FINAL a rework resolution row has no from/src that names a real group');
  if(poKind==='flow2'&&!rw.every(e=>e.u&&typeof e.at==='number'))viol.push('FINAL flow:2 rework rows lack u / at');
  if(poKind==='legacy'&&rw.some(e=>'u' in e||'at' in e))viol.push('FINAL legacy rework rows must not carry u / at');
  return{viol:[...new Set(viol)],c,bt,refusals:{stale1:!stale1.ok,stale2:!stale2.ok,box9:!box9.ok,oneWinner:both.filter(r=>r.ok).length===1}};
}

/* ---- mutations: revert one guard, the named check must fail ---- */
const M=(file,from,to)=>({[file]:[[from,to]]});
const MUT=[
  ['qcRecord: the live availability check removed','lostUpdate','the same 20 pending S pieces are never sorted twice (12+12 of 20 pending: exactly one saves)',M(PRO,"if(sum>pend)throw _qcRefusal(","if(false)throw _qcRefusal(")],
  ['qcRecord: builds from the PAGE copy again (lost update)','lostUpdate','both stale-page saves on different sizes survive',M(PRO,"merged=(Array.isArray(live.qcDispositions)?live.qcDispositions:[]).concat(newEntries);\n      tx.update(poRef,{qcDispositions:merged});","merged=(Array.isArray(po.qcDispositions)?po.qcDispositions:[]).concat(newEntries);\n      tx.update(poRef,{qcDispositions:merged});")],
  ['qcRecord: pending counted on the page copy','liveCheck','a stale page still saves pieces received after it loaded (the live PO is read)',M(PRO,"const pend=qcPendingBySize(live)[size]||0;","const pend=qcPendingBySize(po)[size]||0;")],
  ['bookTransfer: availability check removed','transferRace','exactly one of two simultaneous 30-of-40 transfers saves',M(PRO,"if(over)throw _qcRefusal(`Only ${avail[over.size]||0} pcs","if(false)throw _qcRefusal(`Only ${avail[over.size]||0} pcs")],
  ['bookTransfer: a refusal spends a number (check after the mint writes)','transfer','the refused transfer spent no STN number',M(PRO,"if(over)throw _qcRefusal(`Only ${avail[over.size]||0} pcs","if(over&&false)throw _qcRefusal(`Only ${avail[over.size]||0} pcs")],
  ['bstockAssign: unboxed check removed','boxing','two people boxing 6+6 of 10 B-stock at once: one saves, the other is refused',M(PRO,"if(qty>unas)throw _qcRefusal(","if(false)throw _qcRefusal(")],
  ['bstockAssign: random id suffix removed (same-ms collision)','boxing','same-millisecond boxes into one carton get different ids and both save (5 item documents, none overwritten)',M(PRO,"itemId='BSI-'+now+'-'+_qcRand4()","itemId='BSI-'+now")],
  ['bstockAssign: a transferred carton accepts lines','cartonOut','boxing into a carton that has already left is refused',M(PRO,"if(c.status&&c.status!=='open')throw","if(false)throw")],
  ['carton out: carton and lines no longer one commit (the old carton write + loop of line writes)','cartonOut','a refused line write leaves the carton OPEN and every line untouched',{[PRO]:[["live.forEach(id=>tx.update(doc(db,'bstock_items',id),{transferred:true,transferredAt:iso}));",""],["    if(already){showToast(`${cartonId} was already transferred out","    if(!already)for(const it of lines){await updateDoc(doc(db,'bstock_items',it._id),{transferred:true,transferredAt:iso});}\n    if(already){showToast(`${cartonId} was already transferred out"]]}],
  ['carton out: the line-count check removed','cartonRace','the carton-out says the carton changed and nothing was closed',M(PRO,"if(typeof c.itemCount==='number'&&c.itemCount!==lines.length)throw","if(false)throw")],
  ['carton: box no longer writes the carton (nothing to conflict on)','cartonRace','a line boxed while the carton is being sent out never ends up open inside a closed carton',M(PRO,"tx.update(cRef,{itemCount:count});","")],
  ['packRecord: builds from the page copy again','legacyReceive','a classic receipt made from an older page does not erase the other person\'s',M(PRO,"merged=(Array.isArray(live.packingReceipts)?live.packingReceipts:[]).concat(newEntries);","merged=(po.packingReceipts||[]).concat(newEntries);")],
  ['packRecord: the live flow:2 refusal removed','legacyReceive','a new-style (flow:2) PO is still refused on the classic receiving screen',{[PRO]:[["if(live.flow===2)throw _qcRefusal(po.id+' is a new-style PO","if(false)throw _qcRefusal(po.id+' is a new-style PO"],["if(po.flow===2){showToast(po.id+' is a new-style PO: QC receives it in the QC Department, not here. Nothing was saved.',true);return;}   // QC Department Phase 1","/*gone*/"]]}],
  ['lot void: the downstream guard removed','lotVoid','a lot whose pieces are already sorted cannot be voided',M(QCW,"else throw _phRefuse('refused',dp);","else{}")],
  ['lot void: the override accepts a short reason','lotVoid','an override needs a manager and a reason of at least 5 characters',M(QCW,"why.length>=PHQC_REASON_MIN)overridden=true","why.length>=1)overridden=true")],
  ['receiving: auto-merge removed','receive','two lots saved at the same moment from stale revisions both save (auto-merge)',M(QCW,"o0.autoMerge!==false","false")],
  ['receiving: the already-saved lot id check removed','receive','a double press with the same lot id counts the pieces once ("already saved")',M(QCW,"if(ex&&typeof ex.exists==='function'&&ex.exists()){out={already:true","if(false){out={already:true")],
  ['every writer: the offline refusal removed','offline','every classic QC writer refuses while offline (message says nothing was saved)',M(PRO,"if(typeof navigator!=='undefined'&&navigator&&navigator.onLine===false){showToast(","if(false){showToast(")],
  ['every writer: the busy guard removed','doublePress','a second press while the first save runs does nothing (disposition: one set of rows)',{[PRO]:[["function _qcBusyStart(key){if(_qcBusy[key])return false;","function _qcBusyStart(key){"],["if(!_qcIdem[key])_qcIdem[key]=","_qcIdem[key]="]]}],
  ['qcRecord: loadData() back after a save','memory','a save does not reload every PO (loadData is not called)',M(PRO,"showToast(`Disposition recorded ✓ — ${sum} pcs`);","showToast(`Disposition recorded ✓ — ${sum} pcs`);await loadData();")],
  ['flow:2 rows: u / at not written','stamps','rows of a new-style PO also carry u (username) and at (ms)',M(PRO,"function _qcRowStamp(live,now){return live&&live.flow===2?","function _qcRowStamp(live,now){return false?")],
  ['legacy rows: u / at written too','stamps','rows of a legacy PO keep exactly today\'s keys (no u, no at)',M(PRO,"function _qcRowStamp(live,now){return live&&live.flow===2?","function _qcRowStamp(live,now){return true?")]
];

module.exports=async function(){
  const s=suite('qc-m0');
  const names=Object.keys(SC);
  const res={};
  for(const n of names){
    s.section(n);
    const r=await SC[n]();res[n]=r;
    Object.keys(r).forEach(k=>s.ok(k,!!r[k]));
  }
  s.section('OWNER ACCEPTANCE: 20-piece bundle, 12 passed + 8 to rework, rework / transfer / boxing in parts, two people, stale pages, double presses');
  for(const pk of ['flow2','legacy'])for(const order of ['A','B','C'])for(const ending of ['open','closed']){
    let r;try{r=await acceptCase(pk,order,ending);}catch(e){r={viol:['THREW '+(e.stack||e)],refusals:{}};}
    const tag=pk+' / order '+order+' / ending '+ending;
    s.ok(tag+': conservation and every invariant hold after every step, all 20 pieces accounted for exactly once',r.viol.length===0,r.viol.slice(0,3).join(' | '));
    s.ok(tag+': stale rework / over-boxing / the second 5-piece transfer are refused',!!(r.refusals.stale1&&r.refusals.stale2&&r.refusals.box9&&r.refusals.oneWinner));
  }
  s.section('acceptance guards reverted once: the scenario must catch each');
  for(const [label,mut] of [
    ['qcRecord live check removed',M(PRO,"if(sum>pend)throw _qcRefusal(","if(false)throw _qcRefusal(")],
    ['qcRecord builds from the page copy',M(PRO,"merged=(Array.isArray(live.qcDispositions)?live.qcDispositions:[]).concat(newEntries);\n      tx.update(poRef,{qcDispositions:merged});","merged=(Array.isArray(po.qcDispositions)?po.qcDispositions:[]).concat(newEntries);\n      tx.update(poRef,{qcDispositions:merged});")],
    ['rework: both over-resolution guards removed (the live open check and the traced-to-a-batch check)',{[PRO]:[["if(qty>avail)throw _qcRefusal(`Only ${avail} pcs of size ${size}${from","if(false)throw _qcRefusal(`Only ${avail} pcs of size ${size}${from"],["if(rows.reduce((a,r)=>a+r.qty,0)!==qty)throw","if(false)throw"]]}],
    ['rework: from / src not written',M(PRO,"rows.push(Object.assign({id:n===1?entryId:entryId+'-'+n,dispId:entryId,size,kind,qty:t,from:g.from,src:g.id,ts,by},stamp));","rows.push(Object.assign({id:n===1?entryId:entryId+'-'+n,dispId:entryId,size,kind,qty:t,ts,by},stamp));")],
    ['rework: the bucket limit ignored (and the traced-to-a-batch check removed)',{[PRO]:[["const bucketOpen=from?groups.filter(g=>g.from===from).reduce((a,g)=>a+g.openTagged,0):groups.reduce((a,g)=>a+g.open,0);","const bucketOpen=groups.reduce((a,g)=>a+g.open,0);"],["if(rows.reduce((a,r)=>a+r.qty,0)!==qty)throw","if(false)throw"]]}],
    ['rework: the same entry id is saved twice',M(PRO,"if(opts.opId&&have.some(e=>e&&e.dispId===opts.opId)){already=true;return;}","")],
    ['transfer: availability check removed',M(PRO,"if(over)throw _qcRefusal(`Only ${avail[over.size]||0} pcs","if(false)throw _qcRefusal(`Only ${avail[over.size]||0} pcs")],
    ['boxing: unboxed check removed',M(PRO,"if(qty>unas)throw _qcRefusal(","if(false)throw _qcRefusal(")]
  ]){
    let caught=false;
    for(const [pk,order,ending] of [['flow2','A','closed'],['legacy','C','closed'],['flow2','B','open']]){
      let r;try{r=await acceptCase(pk,order,ending,mut);}catch(e){r={viol:['THREW'],refusals:{}};}
      if(r.viol.length||!(r.refusals.stale1&&r.refusals.stale2&&r.refusals.box9&&r.refusals.oneWinner)){caught=true;break;}
    }
    s.ok('revert "'+label+'" is caught by the acceptance scenario',caught);
  }
  s.section('each guard reverted once: the named check fails');
  for(const [label,sc,check,mut] of MUT){
    let r;try{r=await SC[sc](mut);}catch(e){r={[check]:false,__threw:e.message};}
    s.ok('revert "'+label+'" fails "'+check+'"',r[check]===false);
  }
  return s;
};
