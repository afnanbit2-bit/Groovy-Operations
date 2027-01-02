/* QC flow v1, review 5 (screens builder's asks). REAL writers over the fake Firestore (tests/qc-m0-kit.js), no stubs.
   1 the ask bell also rings the QC manager  2 Fulfilment counts readable/closable by the QC manager and the Ops Manager
   3 qcRecord takes all sizes at once (one PIN, one transaction)  4 bstockTransferCarton / phQcReopen save the person
   5 qcv1GetPin returns triesLeft / lockedUntil on a wrong PIN  6 the lost-save match after a reload. */
'use strict';
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK}=require('./qc-m0-kit');
const J=JSON.stringify;
const EXTRA=['js/qc-flow.js','js/qc-v1-write.js','js/qc-v1-pin.js'];
const ON={'js/qc-v1-write.js':[['const QCV1_ALL=false;','const QCV1_ALL=true;']],
  'js/ph-data.js':[["Object.freeze(['faizan','haris','shahmeer'])","Object.freeze(['faizan','haris','shahmeer','qcteam','packing'])"]]};
const b64=o=>Buffer.from(J(o)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const ROS={haris:['zCuTdnXxgp0LfQbWZ2d8','Haris','qc_checker'],basit:['23emq8kecqo1G7P7eO68','Basit','packing'],shahmeer:['qtfh2MUMV0n0L8elTr4f','Shahmeer','qc_manager']};
const stampFor=(who,station)=>{const r=ROS[who],now=CLOCK.t;return{employeeId:r[0],stamp:b64({employeeId:r[0],name:r[1],role:r[2],station,iat:now,exp:now+300000})+'.sig'};};
const fresh=()=>{CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;const S=makeStore();seed(S);return S;};
const mk=async(S,u,on)=>{const d=makeDevice(S,u,u,{extraFiles:EXTRA,mut:on===false?undefined:ON});await d.refresh();return d;};

module.exports=async function(){
  const s=suite('qc-v1-review5');

  s.section('1 the ask bell rings the QC manager too');
  {
    const S=fresh(),d=await mk(S,'shahmeer');
    const po={id:'PO-404',fbKey:'PO-404',flow:2,currentStage:'qc',packingReceipts:[{qty:90}],qcAsk:{at:CLOCK.t,by:'qcteam',byName:'Haris (QC Team)',recv:90,want:100,readBy:[]},name:'Tee'};
    const rings=u=>d.app.run('phQcAskBells('+J([po])+','+J(u)+').length');
    s.eq('Shahmeer gets one bell',await rings('shahmeer'),1);
    s.eq('Mustafa still gets one',await rings('mustafa'),1);
    s.eq('an owner still gets one',await rings('afnan'),1);
    s.eq('a checker gets none',await rings('haris'),0);
    const b=await d.app.run('phQcAskBells('+J([po])+',"shahmeer")[0]');
    s.ok('the bell opens the PO in the QC Department and is addressed to him',b.forUser==='shahmeer'&&b.actionUrl==='qc-dept:PO-404',J(b));
    const po2=Object.assign({},po,{qcAsk:Object.assign({},po.qcAsk,{readBy:['shahmeer']})});
    s.eq('once he put it away it does not ring him again',await d.app.run('phQcAskBells('+J([po2])+',"shahmeer").length'),0);
  }
  return s.done?s.done():s;
};
