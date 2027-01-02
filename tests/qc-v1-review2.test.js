/* QC flow v1: the SECOND outside review (commit ccc4d53d), findings 1, 2 and 3. Each is PROVEN by a test that failed on the code before its fix.
   1  a dropped connection books one transfer twice / a sort twice (one client id per press, checked INSIDE the transaction)
   2  the same bundle counted twice under another spelling (0521, #521), and a bundle with no ticket
   3  a PO already counted by size (old style) must not be counted again by bundle
   Simulated devices of tests/qc-m0-kit.js over one shared store; the switch is turned on in a test COPY of the sources (QCV1_ALL mutated), as in qc-v1-writers.
   The fake store (tests/qc-m0-fs.js) can now lose the answer of a commit that did reach the server: S.hooks.lostAck (the SDK runs the callback again) and S.hooks.ackError (the call ends in an error). */
'use strict';
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK}=require('./qc-m0-kit');
const J=JSON.stringify;
const EXTRA=['js/qc-flow.js','js/qc-v1-write.js'];
const ON={'js/qc-v1-write.js':[['const QCV1_ALL=false;','const QCV1_ALL=true;']],
  'js/ph-data.js':[["Object.freeze(['faizan','haris','shahmeer'])","Object.freeze(['faizan','haris','shahmeer','qcteam','packing'])"]]};
const b64=o=>Buffer.from(J(o)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const ROS={haris:['zCuTdnXxgp0LfQbWZ2d8','Haris','qc_checker'],basit:['23emq8kecqo1G7P7eO68','Basit','packing'],shahmeer:['qtfh2MUMV0n0L8elTr4f','Shahmeer','qc_manager']};
const stampFor=(who,station)=>{const r=ROS[who],now=CLOCK.t;return{employeeId:r[0],stamp:b64({employeeId:r[0],name:r[1],role:r[2],station:station,iat:now,exp:now+300000})+'.sig'};};
const HQ=()=>stampFor('haris','qcteam'),BP=()=>stampFor('basit','packing'),SM=()=>stampFor('shahmeer','qcteam');
const fresh=()=>{CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;const S=makeStore();seed(S);return S;};
const mk=(S,u,l)=>makeDevice(S,u,l||u,{extraFiles:EXTRA,mut:ON});
const unavailable=()=>Object.assign(new Error('The service is currently unavailable.'),{code:'unavailable'});
const stns=S=>S.colKeys('stock_transfers').map(k=>S.get(k));
const disps=S=>(S.get('pos/PO-404').qcDispositions||[]);
// PO-404 (S 40, M 40, L 40): bundles 521 and 522 are its two S tickets (20 pcs each), see seed() in tests/qc-m0-kit.js
async function readyToSort(S,q){
  await q.refresh();
  const r=await q.receive('PO-404',{S:40},{pin:HQ(),bundles:[{id:'521',size:'S',qty:20},{id:'522',size:'S',qty:20}]});
  if(!r.ok)throw new Error('setup: '+r.msg);
  await q.refresh();
}

/* The small patch for MAIN (switch-independent; /mnt/project-files/qc-rules/main-patch-double-book.patch): QC_MAIN_TREE=<a checkout of origin/main, patched or not> node tests/run.js qc-v1-review2
   runs ONLY this scenario against that tree's own js files (no switch, no PIN there). Without the variable the suite runs the branch checks below. */
async function mainScenario(s,tree){
  const fs=require('fs'),path=require('path');
  const srcOf=f=>fs.readFileSync(path.join(tree,f),'utf8');
  const mkm=(S,u)=>makeDevice(S,u,u,{srcOf});
  s.section('main tree '+tree+': a dropped connection, transfer and sort (no switch, no PIN)');
  const S=fresh(),f=mkm(S,'faizan'),h=mkm(S,'shahmeer');
  await f.refresh();await f.receive('PO-404',{S:40});await f.refresh();
  await h.refresh();await h.dispose('PO-404','S',{passed:20});await f.refresh();
  const sum=()=>(S.get('pos/PO-404').stockTransfers||[]).reduce((a,e)=>a+e.qty,0);
  S.hooks.lostAck=true;
  let r=await f.transfer('PO-404',{S:10});
  s.eq('lost answer + SDK retry: ONE transfer document',stns(S).length,1);
  s.ok('the screen names the saved transfer',/STN-021/.test(r.msg)&&!/STN-022/.test(r.msg),r.msg);
  s.eq('10 pcs on the PO, not 20',sum(),10);
  await f.refresh();S.hooks.ackError=unavailable();
  r=await f.transfer('PO-404',{S:5});s.ok('first press shows an error',!r.ok,r.msg);
  const n=stns(S).length;
  r=await f.transfer('PO-404',{S:5});
  s.eq('pressing again books nothing more',stns(S).length,n);
  s.eq('15 pcs on the PO',sum(),15);
  await f.refresh();r=await f.transfer('PO-404',{S:5});
  s.ok('after a success the same numbers are a NEW booking',r.ok&&/booked/.test(r.msg)&&!/already/i.test(r.msg),r.msg);
  await h.refresh();S.hooks.ackError=unavailable();
  r=await h.dispose('PO-404','S',{passed:5});s.ok('sort: first Save shows an error',!r.ok,r.msg);
  const d1=disps(S).length;
  r=await h.dispose('PO-404','S',{passed:5});
  s.eq('sort: Save again records nothing more',disps(S).length,d1);
  await h.refresh();S.hooks.lostAck=true;
  const d2=disps(S).length;await h.dispose('PO-404','S',{passed:4});
  s.eq('sort: lost answer + SDK retry: one more sort',disps(S).length,d2+1);
  return s;
}
module.exports=async function(){
  const s=suite('qc-v1-review2');
  if(process.env.QC_MAIN_TREE)return mainScenario(s,process.env.QC_MAIN_TREE);

  /* ───────── finding 1: a dropped connection books one transfer twice ───────── */
  s.section('finding 1: the STN (transfer) booking survives a dropped connection');
  {
    const S=fresh(),q=mk(S,'qcteam'),p=mk(S,'packing');
    await readyToSort(S,q);
    let r=await q.dispose('PO-404','S',{passed:40},{pin:HQ()});
    s.ok('setup: 40 S passed',r.ok,r.msg);
    await p.refresh();
    // the commit reaches the server, the answer is lost, the SDK runs the transaction again (and the counter has moved on)
    S.hooks.lostAck=true;
    r=await p.transfer('PO-404',{S:10},{pin:BP()});
    s.eq('lost answer + SDK retry: exactly ONE transfer document (not STN-021 and STN-022)',stns(S).length,1);
    s.ok('the screen names the transfer that was really saved',/STN-021/.test(r.msg)&&!/STN-022/.test(r.msg),r.msg);
    s.eq('the PO holds 10 pcs of transfer, not 20',(S.get('pos/PO-404').stockTransfers||[]).reduce((a,e)=>a+e.qty,0),10);
    s.eq('one number was used',S.get('counters/main').stock_transfer,21);

    // the call ends in an error although the write is saved; the person presses the button again with the same numbers
    await p.refresh();
    S.hooks.ackError=unavailable();
    r=await p.transfer('PO-404',{S:5},{pin:BP()});
    s.ok('the first press shows an error',!r.ok,r.msg);
    const after1=stns(S).length;
    r=await p.transfer('PO-404',{S:5},{pin:BP()});
    s.eq('pressing again with the same numbers books NOTHING more',stns(S).length,after1);
    s.ok('and says the first press was saved',/STN-022/.test(r.msg)&&/already/i.test(r.msg),r.msg);
    s.eq('the PO holds 15 pcs of transfer',(S.get('pos/PO-404').stockTransfers||[]).reduce((a,e)=>a+e.qty,0),15);

    // a NEW booking of the same numbers after a success is a new booking
    await p.refresh();
    r=await p.transfer('PO-404',{S:5},{pin:BP()});
    s.ok('after a success, the same numbers again is a NEW transfer (not swallowed)',r.ok&&/STN-023/.test(r.msg),r.msg);
    // different numbers after an error are a different booking
    await p.refresh();
    S.hooks.ackError=unavailable();
    await p.transfer('PO-404',{S:2},{pin:BP()});
    await p.refresh();
    r=await p.transfer('PO-404',{S:3},{pin:BP()});
    s.ok('after an error, DIFFERENT numbers are a different booking and save',r.ok&&/STN-025/.test(r.msg),r.msg);
    s.eq('pieces booked in all: 10 + 5 + 5 + 2 + 3 (each real booking once)',stns(S).reduce((a,t)=>a+t.total,0),25);
  }
  s.section('finding 1: the sort (disposition) save survives an error that did save');
  {
    const S=fresh(),q=mk(S,'qcteam');
    await readyToSort(S,q);
    S.hooks.ackError=unavailable();
    let r=await q.dispose('PO-404','S',{passed:10},{pin:HQ()});
    s.ok('the first Save shows an error',!r.ok,r.msg);
    s.eq('(it did go through)',disps(S).length,1);
    r=await q.dispose('PO-404','S',{passed:10},{pin:HQ()});
    s.eq('Save again with the same numbers records NOTHING more',disps(S).length,1);
    s.ok('and says it was already saved',/already saved/i.test(r.msg),r.msg);
    await q.refresh();
    r=await q.dispose('PO-404','S',{passed:10},{pin:HQ()});
    s.ok('after that, the same numbers again are a NEW sort',r.ok&&!/already/i.test(r.msg),r.msg);
    s.eq('two sorts of 10 now',disps(S).length,2);
    // lost answer with an SDK retry on the entry-log PO (already safe: the entry id is fixed per press)
    await q.refresh();
    S.hooks.lostAck=true;
    await q.dispose('PO-404','S',{passed:4},{pin:HQ()});
    s.eq('lost answer + SDK retry: one more sort, not two',disps(S).length,3);
  }
  s.section('finding 1: the switch OFF leaves the transfer and the sort exactly as they were');
  {
    const S=fresh(),f=makeDevice(S,'faizan','f',{extraFiles:EXTRA}),h=makeDevice(S,'shahmeer','h',{extraFiles:EXTRA});
    await f.refresh();await f.receive('PO-404',{S:40});await f.refresh();
    await h.refresh();await h.dispose('PO-404','S',{passed:40});await f.refresh();
    const r=await f.transfer('PO-404',{S:10});
    s.ok('booked',r.ok,r.msg);
    const t=stns(S)[0];
    s.ok('no extra field is written, switch on or off (the press is recognised by its time and its dispId)',!('opId' in t)&&!(S.get('pos/PO-404').stockTransfers||[]).some(e=>'opId' in e)&&!disps(S).some(e=>'opId' in e));
  }

  /* ───────── finding 2: the same bundle counted twice; a number with no ticket ───────── */
  s.section('finding 2: one bundle, many spellings');
  {
    const S=fresh(),q=mk(S,'qcteam');await q.refresh();
    const lot=(dev,po,sz,id,qty,pin,extra)=>dev.receive(po,sz,{bundles:[Object.assign({id:id,size:Object.keys(sz)[0],qty:qty},extra||{})],pin:pin||HQ()});
    let r=await lot(q,'PO-404',{S:20},'521',20);
    s.ok('bundle 521 is counted (it has a ticket)',r.ok,r.msg);
    for(const spell of ['0521','#521',' 521 ','00521','B521','b0521','# 521']){
      await q.refresh();
      r=await lot(q,'PO-404',{S:20},spell,20);
      s.ok('the same bundle typed as "'+spell+'" is REFUSED as already counted',!r.ok&&/521/.test(r.msg)&&/already/i.test(r.msg),r.msg);
    }
    s.eq('only one live lot holds bundle 521',S.colKeys('po_qc_lots').filter(k=>/PO-404/.test(k)).length,1);
    // a number that is not on any ticket of this PO
    await q.refresh();
    r=await lot(q,'PO-404',{S:20},'9999',20);
    s.ok('bundle 9999 (no ticket on this PO) is refused, in plain words',!r.ok&&/9999/.test(r.msg)&&/ticket/i.test(r.msg)&&/QC manager/i.test(r.msg),r.msg);
    r=await lot(q,'PO-404',{S:500},'9999',500);
    s.ok('bundle 9999 with 500 pcs is refused',!r.ok&&/ticket/i.test(r.msg),r.msg);
    // a ticket of ANOTHER PO is not a ticket of this one
    r=await lot(q,'PO-404',{S:8},'501',8);
    s.ok('bundle 501 is a ticket of another PO (PO-401): refused here',!r.ok&&/ticket/i.test(r.msg),r.msg);
    s.eq('still one lot, 20 pcs received on PO-404',S.colKeys('po_qc_lots').filter(k=>/PO-404/.test(k)).map(k=>S.get(k).total).reduce((a,b)=>a+b,0),20);
    // no ticket: the QC manager only, with a flag and a reason
    r=await lot(q,'PO-404',{S:20},'9999',20,HQ(),{noTicket:true,noTicketReason:'ticket was torn at the table'});
    s.ok('a plain checker (Haris) cannot count with no ticket, even with a reason',!r.ok&&/QC manager/i.test(r.msg),r.msg);
    await q.refresh();
    r=await lot(q,'PO-404',{S:20},'9999',20,SM(),{noTicket:true});
    s.ok('the QC manager without a reason is refused',!r.ok&&/reason/i.test(r.msg),r.msg);
    r=await lot(q,'PO-404',{S:20},'9999',20,SM(),{noTicket:true,noTicketReason:'abc'});
    s.ok('a reason under 5 characters is refused',!r.ok&&/reason/i.test(r.msg),r.msg);
    r=await lot(q,'PO-404',{M:20},'523',20,SM(),{noTicket:true,noTicketReason:'thought it was lost'});
    s.ok('no-ticket counting of a bundle that HAS a ticket is refused (count it normally)',!r.ok&&/ticket/i.test(r.msg),r.msg);
    r=await lot(q,'PO-404',{S:20},'9999',20,SM(),{noTicket:true,noTicketReason:'ticket was torn at the table'});
    s.ok('the QC manager counts 9999 with a reason: saved',r.ok,r.msg);
    const saved=S.colKeys('po_qc_lots').map(k=>S.get(k)).find(l=>(l.bundles||[]).some(b=>b.id==='9999'));
    const b9=saved&&saved.bundles.find(b=>b.id==='9999');
    s.ok('the lot keeps the flag and the reason inside the bundle item (no new rule needed)',b9&&b9.nt===1&&b9.nr==='ticket was torn at the table',J(b9));
    await q.refresh();
    r=await lot(q,'PO-404',{S:20},'09999',20,SM(),{noTicket:true,noTicketReason:'counted again by mistake'});
    s.ok('and the no-ticket bundle cannot be counted twice either',!r.ok&&/already/i.test(r.msg),r.msg);
    // the manager's own login (no stamp needed)
    const m=mk(S,'shahmeer');await m.refresh();
    r=await m.receive('PO-404',{M:20},{bundles:[{id:'8888',size:'M',qty:20,noTicket:true,noTicketReason:'lost ticket, counted by hand'}]});
    s.ok('the QC manager on his own login (no PIN needed there) counts a lost-ticket bundle with a reason',r.ok,r.msg);
  }
  s.section('finding 2: two PCs, two spellings, one moment');
  {
    const S=fresh(),a=mk(S,'qcteam','pcA'),b=mk(S,'qcteam','pcB');await a.refresh();await b.refresh();
    const [r1,r2]=await Promise.all([
      a.receive('PO-404',{S:20},{bundles:[{id:'522',size:'S',qty:20}],pin:HQ()}),
      b.receive('PO-404',{S:20},{bundles:[{id:'0522',size:'S',qty:20}],pin:HQ()})]);
    s.ok('exactly one of "522" and "0522" at the same moment is saved',(r1.ok?1:0)+(r2.ok?1:0)===1,r1.msg+' | '+r2.msg);
  }
  s.section('finding 2: a PO without any bundle tickets keeps counting what is typed');
  {
    const S=fresh();
    S.colKeys('bundles').filter(k=>S.get(k).poId==='PO-403').forEach(k=>S.docs.delete(k));
    const q=mk(S,'qcteam');await q.refresh();
    const r=await q.receive('PO-403',{S:20},{bundles:[{id:'77',size:'S',qty:20}],pin:HQ()});
    s.ok('PO-403 has no tickets: a typed bundle number is accepted as before',r.ok,r.msg);
  }

  /* ───────── finding 3: a PO already counted by size before the switch ───────── */
  s.section('finding 3: old by-size lots and the new bundle flow do not mix on one PO');
  {
    const S=fresh();
    const off=makeDevice(S,'faizan','old',{extraFiles:EXTRA}),q=mk(S,'qcteam');
    await off.refresh();
    let r=await off.receive('PO-404',{S:40});
    s.ok('before the switch: 40 S received by size (old way)',r.ok,r.msg);
    await q.refresh();
    r=await q.receive('PO-404',{S:20},{bundles:[{id:'521',size:'S',qty:20}],pin:HQ()});
    s.ok('after the switch: counting the same S bundles by bundle is REFUSED, telling the user to finish the PO the old way',!r.ok&&/old way/i.test(r.msg)&&/by size/i.test(r.msg),r.msg);
    r=await q.receive('PO-404',{S:40},{bundles:[{id:'521',size:'S',qty:20},{id:'522',size:'S',qty:20}],pin:HQ()});
    s.ok('both S bundles together: refused too',!r.ok&&/old way/i.test(r.msg),r.msg);
    await q.refresh();
    r=await q.receive('PO-404',{M:20},{pin:HQ()});
    s.ok('the old way carries on with the switch on: a by-size lot is accepted on that PO',r.ok,r.msg);
    const lots=S.colKeys('po_qc_lots').map(k=>S.get(k)).filter(l=>l.poId==='PO-404'&&l.status==='live');
    s.eq('received 60 pcs in two by-size lots, 40 S not counted twice',lots.reduce((a,l)=>a+l.total,0),60);
    // void every by-size lot: the PO can go the new way
    await q.refresh();
    const mg=mk(S,'afnan');   // an owner voids lots someone else received
    for(const k of S.colKeys('po_qc_lots').filter(k=>/PO-404/.test(k))){await mg.refresh();const rr=await mg.voidLot(k.split('/')[1],'counted by size by mistake',{});s.ok('void '+k,rr.ok,rr.msg);}
    await q.refresh();
    r=await q.receive('PO-404',{S:20},{bundles:[{id:'521',size:'S',qty:20}],pin:HQ()});
    s.ok('with no by-size lot left (all voided) the bundle flow is open again',r.ok,r.msg);
    await q.refresh();
    r=await q.receive('PO-404',{M:20},{pin:HQ()});
    s.ok('and the other way round: a by-size lot on a PO counted by bundle is refused (needs its bundle numbers)',!r.ok&&/bundle number/i.test(r.msg),r.msg);
  }
  s.section('finding 3: a legacy PO (no flow) is untouched');
  {
    const S=fresh(),q=mk(S,'qcteam');await q.refresh();
    const r=await q.receive('PO-300',{S:10},{pin:HQ()});
    s.ok('PO-300 (no flow): a by-size lot, as before',r.ok,r.msg);
  }
  return s;
};
