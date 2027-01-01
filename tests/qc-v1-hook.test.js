/* QC v1 close-blocker hook (js/qc-v1-write.js: qcv1RegisterCloseBlocker, qcv1CloseDecide, qcv1BellRows stage note). Same simulated devices as qc-v1-writers.
   A blocker that answers a message stops a close (switch ON); an empty registry changes nothing; switch OFF never calls a blocker. */
'use strict';
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK,dropTickets}=require('./qc-m0-kit');
const J=JSON.stringify;
const EXTRA=['js/qc-flow.js','js/qc-v1-write.js'];
const ON={'js/qc-v1-write.js':[['const QCV1_ALL=false;','const QCV1_ALL=true;']]};
const bundlesOf=sz=>Object.keys(sz).map(k=>({id:'B'+k,size:k,qty:sz[k]}));
async function run(on,blockerSrc){
  CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;
  const S=makeStore();seed(S);dropTickets(S);
  const o={extraFiles:EXTRA};if(on)o.mut=ON;
  const f=makeDevice(S,'afnan','f',o),m=makeDevice(S,'shahmeer','m',o);
  if(blockerSrc)m.app.run(blockerSrc);
  await f.refresh();
  await f.receive('PO-404',{S:40,M:40,L:40},on?{bundles:bundlesOf({S:40,M:40,L:40})}:undefined);
  await f.refresh();await m.refresh();
  const r=await m.close('PO-404',{});
  return{S,m,r,calls:m.app.run('typeof __bcalls==="undefined"?0:__bcalls')};
}
module.exports=async function(){
  const s=suite('qc-v1-hook');
  const BL="globalThis.__bcalls=0;qcv1RegisterCloseBlocker(function(po,rc,ctx){__bcalls++;return 'Garments sent to the dye are not counted back yet.';});";
  s.section('ON: a blocker stops the close');
  let x=await run(true,BL);
  s.ok('the close is refused with the blocker\'s message',!x.r.ok&&/dye/.test(x.r.msg)&&x.r.code==='refused',x.r.msg);
  s.ok('nothing closed: recon still open, no bell',x.S.get('po_qc_recon/PO-404').status!==(await run(true,null)).S.get('po_qc_recon/PO-404').status&&x.S.colKeys('hrm_notifications').length===0,J(x.S.get('po_qc_recon/PO-404')).slice(0,200));
  s.eq('the blocker was called once',x.calls,1);
  x=await run(true,"qcv1RegisterCloseBlocker(function(){throw new Error('boom');});");
  s.ok('a blocker that throws refuses too',!x.r.ok&&/boom/.test(x.r.msg),x.r.msg);
  s.section('ON: an empty registry or a blocker answering null changes nothing');
  const a=await run(true,null),b=await run(true,"qcv1RegisterCloseBlocker(function(){return null;});");
  s.ok('no blocker: the close saves',a.r.ok,a.r.msg);
  s.ok('a null blocker: the same close, same documents',b.r.ok&&J(b.S.colKeys('hrm_notifications').length)===J(a.S.colKeys('hrm_notifications').length),b.r.msg);
  s.ok('the bell message has no stage note when po.qcStage is absent',a.S.colKeys('hrm_notifications').length>0&&a.S.colKeys('hrm_notifications').every(k=>!/Stage:/.test(a.S.get(k).message)));
  s.section('OFF: blockers are never called');
  x=await run(false,BL);
  s.ok('switch off: the close saves the old way',x.r.ok,x.r.msg);
  s.eq('switch off: the blocker was never called',x.calls,0);
  s.section('stage note in the bell text');
  const m2=makeDevice(makeStore(),'shahmeer','m2',{extraFiles:EXTRA,mut:ON});
  const snap={total:{recv:38,cut:40}},ctx={u:'shahmeer',name:'Shahmeer',now:CLOCK.t};
  const w=m2.app.run('qcv1BellRows("PO-404",'+J(snap)+',"close_short","cutting_miscount","two short",'+J(ctx)+','+J('Dye done')+')'),n=m2.app.run('qcv1BellRows("PO-404",'+J(snap)+',"close_short","cutting_miscount","two short",'+J(ctx)+')');
  s.ok('a stage is appended',w.length>0&&w.every(r=>/ Stage: Dye done$/.test(r.data.message)));
  s.ok('no stage: blank',n.length>0&&n.every(r=>!/Stage/.test(r.data.message)));
  return s;
};
