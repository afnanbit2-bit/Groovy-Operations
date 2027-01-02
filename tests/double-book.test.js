/* One transfer (STN) or one sort must never be booked twice when the connection drops (Jan 2027).
   Simulated devices of tests/qc-m0-kit.js over one shared store (tests/qc-m0-fs.js): S.hooks.lostAck = the commit reached the server, its answer is lost and the SDK runs
   the transaction again; S.hooks.ackError = the call ends in an error although the write is saved and the person presses the button again.
   Proven to FAIL on js/production.js before the fix. No new stored field: a press is recognised by its time (`ts`) and its `dispId`. */
'use strict';
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK}=require('./qc-m0-kit');
const unavailable=()=>Object.assign(new Error('The service is currently unavailable.'),{code:'unavailable'});
const stns=S=>S.colKeys('stock_transfers').map(k=>S.get(k));
const disps=S=>(S.get('pos/PO-404').qcDispositions||[]);
const sum=S=>(S.get('pos/PO-404').stockTransfers||[]).reduce((a,e)=>a+e.qty,0);
module.exports=async function(){
  const s=suite('double-book');
  CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;
  const S=makeStore();seed(S);
  const f=makeDevice(S,'faizan','f'),h=makeDevice(S,'haris','h');
  await f.refresh();await f.receive('PO-404',{S:40});await f.refresh();
  await h.refresh();await h.dispose('PO-404','S',{passed:30});await f.refresh();
  s.section('transfer: a dropped connection books ONE transfer');
  S.hooks.lostAck=true;
  let r=await f.transfer('PO-404',{S:10});
  s.eq('lost answer + SDK retry: ONE transfer document',stns(S).length,1);
  s.ok('the screen names the saved transfer (not a second number)',/STN-021/.test(r.msg)&&!/STN-022/.test(r.msg),r.msg);
  s.eq('10 pcs on the PO, not 20',sum(S),10);
  await f.refresh();S.hooks.ackError=unavailable();
  r=await f.transfer('PO-404',{S:5});s.ok('first press shows an error',!r.ok,r.msg);
  const n=stns(S).length;
  r=await f.transfer('PO-404',{S:5});
  s.eq('pressing Save again books nothing more',stns(S).length,n);
  s.ok('and says it was already booked',/already/i.test(r.msg),r.msg);
  s.eq('15 pcs on the PO',sum(S),15);
  await f.refresh();r=await f.transfer('PO-404',{S:5});
  s.ok('after a success the same numbers are a NEW booking',r.ok&&/booked/.test(r.msg)&&!/already/i.test(r.msg),r.msg);
  s.eq('20 pcs on the PO after the real third booking',sum(S),20);
  await f.refresh();S.hooks.ackError=unavailable();
  await f.transfer('PO-404',{S:2});await f.refresh();
  r=await f.transfer('PO-404',{S:3});
  s.ok('after an error, DIFFERENT numbers are a different booking and save',r.ok,r.msg);
  const t=stns(S)[0];
  s.ok('no new stored field',Object.keys(t).sort().join()==='by,id,items,poId,poName,productCode,status,total,ts');
  s.section('sort: a dropped connection records ONE sort');
  await h.refresh();S.hooks.ackError=unavailable();
  r=await h.dispose('PO-404','S',{passed:5});s.ok('first Save shows an error',!r.ok,r.msg);
  const d1=disps(S).length;
  await h.dispose('PO-404','S',{passed:5});
  s.eq('Save again records nothing more',disps(S).length,d1);
  await h.refresh();S.hooks.lostAck=true;
  const d2=disps(S).length;await h.dispose('PO-404','S',{passed:4});
  s.eq('lost answer + SDK retry: one more sort, not two',disps(S).length,d2+1);
  return s;
};
