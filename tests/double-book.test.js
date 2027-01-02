/* One transfer (STN) or one sort must never be booked twice when the connection drops (Jan 2027). PR 359's fix is UNCONDITIONAL: it holds with the QC v1 switch OFF,
   on a flow:2 PO (PO-404) AND on a legacy PO with no `flow` key (PO-300). The QC switch is never turned on in this suite.
   Simulated devices of tests/qc-m0-kit.js over one shared store (tests/qc-m0-fs.js): S.hooks.lostAck = the commit reached the server, its answer is lost and the SDK runs
   the transaction again; S.hooks.ackError = the call ends in an error although the write is saved and the person presses the button again.
   Proven to FAIL on js/production.js before the fix. No new stored field: a press is recognised by its time (`ts`) and its `dispId`.
   MUTATION: the same story on a copy of js/production.js whose press id is new every time (the fix switched off) must FAIL on both kinds of PO (the harness of the qc-m0 "revert" tests). */
'use strict';
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK}=require('./qc-m0-kit');
const unavailable=()=>Object.assign(new Error('The service is currently unavailable.'),{code:'unavailable'});
const stns=S=>S.colKeys('stock_transfers').map(k=>S.get(k));
const disps=(S,po)=>(S.get('pos/'+po).qcDispositions||[]);
const sum=(S,po)=>(S.get('pos/'+po).stockTransfers||[]).reduce((a,e)=>a+e.qty,0);
/* the fix switched off, two ways (each a copy of js/production.js with one guard removed):
   MEM = the press id is new every time (pressing Save again cannot find the first save);
   DUP = the "this press is already saved" checks inside the transaction are gone (the SDK's second run of the transaction books again). */
const MEM={'js/production.js':[["function _qcIdemTake(key){if(!_qcIdem[key])","function _qcIdemTake(key){if(true)"]]};
const DUP={'js/production.js':[["if(hit){const dup=_qcRefusal('Already booked.');dup.qcDup={transferId:hit.transferId};throw dup;}}","}"],
  ["if(have.some(e=>e&&e.dispId===x.dispId))there=true;","/* removed */"]]};

/* One story on one PO (`po`); returns {name: true|false|detail} so the same story is asserted (fix on) and must-fail (fix off). */
async function story(po,mut,legacy){
  CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;
  const S=makeStore();seed(S);
  const o=mut?{mut}:{};
  const f=makeDevice(S,'faizan','f',o),h=makeDevice(S,'haris','h',o);
  const R={};
  await f.refresh();
  if(legacy)await f.legacyReceive(po,{S:30});else await f.receive(po,{S:30});
  await f.refresh();await h.refresh();await h.dispose(po,'S',{passed:24});await f.refresh();
  // transfer: lost answer, SDK runs the transaction again
  S.hooks.lostAck=true;let r=await f.transfer(po,{S:6});
  R['lost answer + SDK retry: ONE transfer document']=stns(S).length===1;
  R['the screen names the saved transfer, not a second number']=/STN-021/.test(r.msg)&&!/STN-022/.test(r.msg);
  R['6 pcs on the PO, not 12']=sum(S,po)===6;
  // transfer: answer lost as an error, the person presses Save again
  await f.refresh();S.hooks.ackError=unavailable();
  r=await f.transfer(po,{S:3});R['first press shows an error']=!r.ok;
  const n=stns(S).length;
  r=await f.transfer(po,{S:3});
  R['Save again books nothing more']=stns(S).length===n;
  R['and says it was already booked']=/already/i.test(r.msg);
  R['9 pcs on the PO']=sum(S,po)===9;
  await f.refresh();r=await f.transfer(po,{S:3});
  R['after a success the same numbers are a NEW booking']=r.ok&&/booked/.test(r.msg)&&!/already/i.test(r.msg)&&sum(S,po)===12;
  // transfer: after an error, DIFFERENT numbers are a different booking and save (PR 359's own case)
  await f.refresh();S.hooks.ackError=unavailable();
  await f.transfer(po,{S:2});await f.refresh();
  r=await f.transfer(po,{S:4});
  R['after an error, DIFFERENT numbers are a different booking and save']=r.ok&&!/already/i.test(r.msg);
  // transfer: a double click (two presses in the same moment)
  await f.refresh();const n2=stns(S).length;
  await Promise.all([f.transfer(po,{S:1}),f.transfer(po,{S:1})]);
  R['double click: ONE transfer']=stns(S).length===n2+1;
  // sort: error, then Save again
  await h.refresh();S.hooks.ackError=unavailable();
  r=await h.dispose(po,'S',{passed:1});R['sort: first Save shows an error']=!r.ok;
  const d1=disps(S,po).length;
  await h.dispose(po,'S',{passed:1});
  R['sort: Save again records nothing more (ONE sort)']=disps(S,po).length===d1;
  await h.refresh();S.hooks.lostAck=true;
  const d2=disps(S,po).length;await h.dispose(po,'S',{passed:1});
  R['sort: lost answer + SDK retry records ONE sort']=disps(S,po).length===d2+1;
  R['no new stored field on the transfer']=Object.keys(stns(S)[0]).sort().join()==='by,id,items,poId,poName,productCode,status,total,ts';
  return R;
}
module.exports=async function(){
  const s=suite('double-book');
  const KINDS=[['flow:2 PO, switch off','PO-404',false],['legacy PO (no flow key), switch off','PO-300',true]];
  for(const [label,po,legacy] of KINDS){
    s.section(label+': a dropped connection books ONE transfer and records ONE sort');
    const R=await story(po,null,legacy);
    Object.keys(R).forEach(k=>s.ok(k,R[k]===true));
  }
  for(const [label,po,legacy] of KINDS){
    s.section('mutation, '+label+': with the fix switched off the same story FAILS');
    let R=await story(po,MEM,legacy),failed=Object.keys(R).filter(k=>R[k]!==true);
    s.ok('revert "press id new every time" fails "Save again books nothing more"',R['Save again books nothing more']!==true);
    s.ok('revert "press id new every time" fails "sort: Save again records nothing more (ONE sort)"',R['sort: Save again records nothing more (ONE sort)']!==true);
    s.ok('revert "press id new every time": the story broke in several places',failed.length>=3,failed.join(' | '));
    R=await story(po,DUP,legacy);failed=Object.keys(R).filter(k=>R[k]!==true);
    s.ok('revert "no already-saved check" fails "lost answer + SDK retry: ONE transfer document"',R['lost answer + SDK retry: ONE transfer document']!==true);
    // a flow:2 PO has a second guard on a sort (its entry document, whose id is fixed by the press id), so only the legacy PO depends on the dispId check alone
    if(legacy)s.ok('revert "no already-saved check" fails "sort: lost answer + SDK retry records ONE sort"',R['sort: lost answer + SDK retry records ONE sort']!==true);
  }
  return s;
};
