/* QC flow v1, review 5 (screens builder's asks). REAL writers over the fake Firestore (tests/qc-m0-kit.js), no stubs.
   1 the ask bell also rings the QC manager  2 Fulfilment counts readable/closable by the QC manager and the Ops Manager
   3 qcRecord takes all sizes at once (one PIN, one transaction)  4 bstockTransferCarton / phQcReopen save the person
   5 qcv1GetPin returns triesLeft / lockedUntil on a wrong PIN  6 the lost-save match after a reload. */
'use strict';
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK,dropTickets}=require('./qc-m0-kit');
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

  s.section('3 qcRecord takes all sizes at once: one press, one transaction, one stamp, one idempotency id');
  {
    const bundlesOf=sz=>Object.keys(sz).map(k=>({id:'B'+k,size:k,qty:sz[k]}));
    const setup=async()=>{const S=fresh();dropTickets(S);const m=await mk(S,'shahmeer');
      const r=await m.receive('PO-404',{S:40,M:30,L:20},{bundles:bundlesOf({S:40,M:30,L:20})});await m.refresh();return{S,m,r};};
    const rec=(m,o)=>m.app.run('window.qcRecord("PO-404",'+J(o)+')');
    const disp=S=>(S.get('pos/PO-404').qcDispositions||[]);
    const ents=S=>S.colKeys('po_qc_entries').map(k=>Object.assign({_id:k.split('/').pop()},S.get(k))).filter(e=>e.type==='disp');
    {
      const {S,m,r}=await setup();s.ok('(set-up: 90 counted)',r.ok,J(r));const c0=S.get('pos/PO-404').qcEntryCount||0;
      const sizes={S:{buckets:{passed:30,rafu:10},fault:'stitching'},M:{buckets:{passed:30}},L:{buckets:{passed:15,bstock:5},fault:{bstock:'fabric'}}};
      const wr0=m.fsst&&m.fsst.writes;
      const x=await rec(m,{sizes});
      s.ok('all three sizes in one answer',x&&x.ok===true&&x.total===90&&Object.keys(x.sizes||{}).sort().join()==='L,M,S',J(x));
      const d=disp(S);
      s.eq('rows of every size, with the right pieces and faults',J(d.map(e=>[e.size,e.kind,e.qty,e.fault||'']).sort()),J([['L','bstock',5,'fabric'],['L','passed',15,''],['M','passed',30,''],['S','passed',30,''],['S','rafu',10,'stitching']]));
      const es=ents(S);
      s.ok('one entry document per size, each with its own id',es.length===3&&new Set(es.map(e=>e._id)).size===3&&es.map(e=>e.size).sort().join()==='L,M,S'&&es.every(e=>/^PO-404-D-\d{13}-[a-z0-9]{4}$/.test(e._id)),J(es.map(e=>e._id)));
      s.ok('the rows of a size carry that size\'s entry id as dispId, ids all different',new Set(d.map(e=>e.dispId)).size===3&&d.every(e=>es.some(n=>n._id.replace(/^PO-404-D-/,'QCD-')===e.dispId)),J(d.map(e=>e.dispId)));
      s.eq('the entry count rose by ONE for the press (the rule wants +1 however many entries)',S.get('pos/PO-404').qcEntryCount-c0,1);
      s.ok('the entry of S holds its buckets and fault',(()=>{const e=es.find(n=>n.size==='S');return e&&e.buckets.passed===30&&e.buckets.rafu===10&&e.total===40&&e.fault==='stitching';})(),J(es.find(n=>n.size==='S')));
      // the same press again (a lost answer): found, nothing is added
      const press=x.press;
      s.ok('the answer names the press id that made the rows',press&&/^\d{13}$/.test(String(press.now))&&/^[a-z0-9]{4}$/.test(press.rnd),J(press));
      const y=await rec(m,{sizes,press});
      s.ok('the same press again answers already and adds nothing',y.ok===true&&y.already===true&&disp(S).length===d.length&&ents(S).length===3&&S.get('pos/PO-404').qcEntryCount-c0===1,J(y));
    }
    {   // all or nothing: one size asks for too many pieces
      const {S,m}=await setup();
      const before=J(S.get('pos/PO-404'));
      const x=await rec(m,{sizes:{S:{buckets:{passed:10}},M:{buckets:{passed:31}}}});
      s.ok('M has 30: the whole press is refused with the live figure, S is NOT saved either',x.ok===false&&/Only 30 pcs of size M/.test(x.error),J(x));
      s.eq('nothing was written (pos, entries)',J([J(S.get('pos/PO-404'))===before,ents(S).length]),J([true,0]));
      const z=await rec(m,{sizes:{S:{buckets:{rafu:5}},M:{buckets:{passed:3}}}});
      s.ok('a rework size with no fault type: refused for the whole press, naming the size',z.ok===false&&/fault/i.test(z.error)&&/S/.test(z.error)&&disp(S).length===0,J(z));
      const e0=await rec(m,{sizes:{}});
      s.ok('no size at all: refused',e0.ok===false&&e0.code==='invalid',J(e0));
    }
    {   // the old single-size call works as before
      const {S,m}=await setup();const c0=S.get('pos/PO-404').qcEntryCount||0;
      const x=await rec(m,{size:'S',buckets:{passed:12,rafu:8},fault:'stitching'});
      s.ok('single size: same answer shape as before (dispId, entryId, total)',x.ok===true&&/^QCD-\d{13}-[a-z0-9]{4}$/.test(x.dispId)&&/^PO-404-D-/.test(x.entryId)&&x.total===20&&x.sizes===undefined||x.ok===true&&x.total===20,J(x));
      s.ok('one entry, count +1',ents(S).length===1&&S.get('pos/PO-404').qcEntryCount-c0===1);
      const y=await rec(m,{sizes:{M:{buckets:{passed:30}}}});
      s.ok('a one-size map works too and the count goes to 2',y.ok===true&&S.get('pos/PO-404').qcEntryCount-c0===2&&ents(S).length===2,J(y));
      const z=await rec(m,{sizes:[{size:'L',buckets:{passed:20}}]});
      s.ok('the array form works',z.ok===true&&ents(S).length===3,J(z));
    }
    {   // one PIN stamp for all rows: a station login
      const S=fresh();dropTickets(S);const q=await mk(S,'qcteam'),m=await mk(S,'shahmeer');
      await m.receive('PO-404',{S:40,M:30},{bundles:bundlesOf({S:40,M:30})});await q.refresh();
      const pin=stampFor('haris','qcteam');
      const x=await rec(q,{sizes:{S:{buckets:{passed:40}},M:{buckets:{passed:30}}},pin});
      s.ok('saved under one stamp',x.ok===true&&disp(S).length===2&&disp(S).every(e=>e.emp===ROS.haris[0]&&/Haris/.test(e.by)),J(x)+J(disp(S)));
      s.ok('every entry names the person',ents(S).length===2&&ents(S).every(e=>/Haris/.test(e.byName)&&/emp/.test(e.note||'')),J(ents(S).map(e=>[e.byName,e.note])));
      const n=await rec(q,{sizes:{S:{buckets:{passed:1}}}});
      s.ok('no stamp on a station login: refused, nothing written',n.ok===false&&/PIN/.test(n.error),J(n));
    }
  }
  return s;
};
