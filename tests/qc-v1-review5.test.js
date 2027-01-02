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

  s.section('2 Fulfilment arrival counts: the QC manager and the Operations Manager read, close and take back (REAL writer; rules are the only limit)');
  {
    const STN={id:'STN-001',poId:'PO-404',productCode:'GLS404',items:[{size:'S',qty:10},{size:'M',qty:20}],total:30,by:'Haris',ts:'2026-12-17T04:00:00.000Z',status:'booked'};
    const EX2=EXTRA.concat(['js/qc-flow-recv.js','js/receive-core.js','js/qc-recv-write.js']);
    const dev=(S,u)=>{const d=makeDevice(S,u,u,{extraFiles:EX2,mut:ON});d.app.run('globalThis.serverTimestamp=function(){return {__ts:true,ms:Date.now()};};');return d;};
    for(const who of ['shahmeer','mustafa','afnan']){
      const S=fresh();S.put('stock_transfers/STN-001',JSON.parse(J(STN)));
      const c=await dev(S,'umair').app.run('qcrwCount("STN-001",{S:8,M:20},"two short in the box")');
      const d=dev(S,who),rd=await d.app.run('qcrwRead("STN-001")');
      s.ok(who+' reads the count',rd.ok&&rd.state==='received_short'&&rd.records.length===1,J(rd).slice(0,200));
      const v=await d.app.run('qcrwVoid("STN-001",'+J(c.id)+',"counted the wrong carton",{})');
      s.ok(who+' takes the count back',v.ok===true,J(v));
      const c2=await dev(S,'umair').app.run('qcrwCount("STN-001",{S:8,M:20},"two short in the box")');
      const cl=await d.app.run('qcrwClose("STN-001",'+J(c2.id)+',"accepted short","lost_in_line",{})');
      s.ok(who+' closes it',cl.ok===true&&cl.state==='closed',J(cl));
    }
    const S=fresh();S.put('stock_transfers/STN-001',JSON.parse(J(STN)));
    const c=await dev(S,'umair').app.run('qcrwCount("STN-001",{S:8,M:20},"two short in the box")');
    const h=await dev(S,'haris').app.run('qcrwClose("STN-001",'+J(c.id)+',"accepted short","lost_in_line",{})');
    s.ok('a checker still may not',h.ok===false&&h.code!=='permission',J(h));
    // the rules limit: a login the database refuses to read answers a plain sentence (the fake does not enforce rules)
    const m=dev(S,'mustafa');m.app.ctx.getDocs=async()=>{throw Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});};
    const r=await m.app.run('qcrwClose("STN-001",'+J(c.id)+',"accepted short","lost_in_line",{})');
    s.ok('refused by the database: code permission, plain sentence, nothing written',r.ok===false&&r.code==='permission'&&/owner/.test(r.error)&&!S.get('stock_transfers/STN-001').recvClose,J(r));
  }
  return s;
};
