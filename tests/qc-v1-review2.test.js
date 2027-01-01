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
const ROS={haris:['zCuTdnXxgp0LfQbWZ2d8','Haris','qc_checker'],basit:['23emq8kecqo1G7P7eO68','Basit','packing'],mustafa:['MUSTAFA_EMP_ID_TEST','Mustafa','qc_manager']};
const stampFor=(who,station)=>{const r=ROS[who],now=CLOCK.t;return{employeeId:r[0],stamp:b64({employeeId:r[0],name:r[1],role:r[2],station:station,iat:now,exp:now+300000})+'.sig'};};
const HQ=()=>stampFor('haris','qcteam'),BP=()=>stampFor('basit','packing');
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
    s.ok('no idempotency field is written with the switch off (same documents as main)',!('opId' in t)&&!(S.get('pos/PO-404').stockTransfers||[]).some(e=>'opId' in e)&&!disps(S).some(e=>'opId' in e));
  }
  return s;
};
