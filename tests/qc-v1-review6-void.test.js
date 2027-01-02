/* QC flow v1, review 6, item 3: a VOID done from the shared QC station (the qcteam login) needs the QC MANAGER's PIN when it takes back ANOTHER person's count or sort.
   Whatever the database rules end up letting through (the station login is the same for every checker), the CODE refuses a checker's PIN for someone else's lot or sort entry.
   Real writers on the fake store (tests/qc-m0-kit.js): phQcVoidLot, qcwVoidEntry (a sort, and a count through its lot), qcv1VoidBundle, qcrwVoid (a receiving count).
   Refused with a plain message: a checker's PIN on someone else's. Accepted: the QC manager's PIN, an owner / the Operations Manager on their own login, and a checker's PIN on their OWN entry. */
'use strict';
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK,dropTickets}=require('./qc-m0-kit');
const J=JSON.stringify;
const EXTRA=['js/qc-flow.js','js/qc-v1-write.js','js/qc-flow-recv.js','js/receive-core.js','js/qc-recv-write.js'];
const ON={'js/qc-v1-write.js':[['const QCV1_ALL=false;','const QCV1_ALL=true;']],
  'js/ph-data.js':[["Object.freeze(['faizan','haris','shahmeer'])","Object.freeze(['faizan','haris','shahmeer','qcteam','packing'])"]]};
const b64=o=>Buffer.from(J(o)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const ROS={haris:['zCuTdnXxgp0LfQbWZ2d8','Haris','qc_checker'],rida:['rYUYvHOW5d99nCQUTFYI','Rida','qc_checker'],usman:['1ATslTw0wPhTANjZXrRo','Usman','qc_checker'],shahmeer:['qtfh2MUMV0n0L8elTr4f','Shahmeer','qc_manager']};
const at=(who,station)=>{const r=ROS[who],now=CLOCK.t;return{employeeId:r[0],stamp:b64({employeeId:r[0],name:r[1],role:r[2],station:station,iat:now,exp:now+300000})+'.sig'};};
const fresh=()=>{CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;const S=makeStore();seed(S);dropTickets(S,['PO-404']);return S;};
const mk=(S,u)=>{const d=makeDevice(S,u,u,{extraFiles:EXTRA,mut:ON});d.app.run('globalThis.serverTimestamp=function(){return {__ts:true,ms:Date.now()};};');return d;};
const STN={id:'STN-001',poId:'PO-404',poName:'Sand Linen Shirt',productCode:'GLS404',items:[{size:'S',qty:10},{size:'M',qty:20}],total:30,by:'Haris',ts:'2026-12-17T04:00:00.000Z',status:'booked'};
const NOT_YOURS=/Only the QC manager can void/;
module.exports=async function(){
  const s=suite('qc-v1-review6-void'),eq=(n,a,b)=>s.ok(n,J(a)===J(b),J(a)+' wanted '+J(b));
  // ── a count (lot), through phQcVoidLot and through qcwVoidEntry of its entry
  s.section('a count (lot): phQcVoidLot and qcwVoidEntry');
  for(const via of ['phQcVoidLot','qcwVoidEntry']){
    const S=fresh(),q=mk(S,'qcteam');await q.refresh();
    const count=async(who,id)=>{const r=await q.receive('PO-404',{S:10},{pin:at(who,'qcteam'),bundles:[{id:id,size:'S',qty:10}]});await q.refresh();return r.detail.lotId;};
    const entryOf=lot=>'PO-404-R-'+lot.replace(/^PO-404-/,'');
    const run=(lot,pin,dev)=>via==='phQcVoidLot'?(dev||q).app.run('phQcVoidLot('+J(lot)+',"counted twice"'+(pin?','+J({pin}):'')+')'):(dev||q).app.run('qcwVoidEntry('+J(S.colKeys('po_qc_entries').map(k=>k.split('/').pop()).filter(k=>S.get('po_qc_entries/'+k).type==='receive'&&S.get('po_qc_entries/'+k).poId==='PO-404'&&k.indexOf(lot.replace(/^PO-404-/,''))>-1)[0])+',"counted twice"'+(pin?','+J({pin}):'')+')');
    const lotA=await count('rida','601');
    let r=await run(lotA,at('haris','qcteam'));
    s.ok('('+via+') a checker\'s PIN on ANOTHER person\'s count: refused in plain words',r.ok===false&&NOT_YOURS.test(r.error||r.msg||''),J(r));
    eq('('+via+') (the count is still live)',S.get('po_qc_lots/'+lotA).status,'live');
    r=await run(lotA,at('usman','qcteam'));
    s.ok('('+via+') the same for a third checker',r.ok===false&&NOT_YOURS.test(r.error||r.msg||''),J(r));
    r=await run(lotA,at('rida','qcteam'));
    s.ok('('+via+') the person\'s OWN count, with their own PIN, within the window: accepted',r.ok===true,J(r));
    eq('('+via+') (void)',S.get('po_qc_lots/'+lotA).status,'void');
    const lotB=await count('rida','602');
    r=await run(lotB,at('shahmeer','qcteam'));
    s.ok('('+via+') the QC manager\'s PIN on someone else\'s count: accepted',r.ok===true,J(r));
    eq('('+via+') (void)',S.get('po_qc_lots/'+lotB).status,'void');
    for(const who of ['afnan','mustafa']){
      const lotC=await count('rida',who==='afnan'?'603':'604'),o=mk(S,who);await o.refresh();
      r=await run(lotC,null,o);
      s.ok('('+via+') '+who+' (owner / Operations Manager) on their own login: accepted',r.ok===true,J(r));
    }
    // no PIN at all from the station: still asks for the PIN (the earlier rule)
    const lotD=await count('rida','605');r=await run(lotD,null);
    s.ok('('+via+') no PIN: refused, asks for the PIN',r.ok===false&&/PIN/.test(r.error||r.msg||''),J(r));
  }
  // ── a sort
  s.section('a sort: qcwVoidEntry');
  {
    const S=fresh(),q=mk(S,'qcteam');await q.refresh();
    let r=await q.receive('PO-404',{S:40},{pin:at('rida','qcteam'),bundles:[{id:'611',size:'S',qty:40}]});await q.refresh();
    const sort=async(who,n)=>{const x=await q.dispose('PO-404','S',{passed:n},{pin:at(who,'qcteam')});await q.refresh();return S.colKeys('po_qc_entries').map(k=>Object.assign({_k:k.split('/').pop()},S.get(k))).filter(e=>e.type==='disp'&&e.status==='live').slice(-1)[0]._k;};
    const e1=await sort('rida',10),e2=await sort('rida',5),e3=await sort('usman',3);
    const v=(eid,pin,dev)=>(dev||q).app.run('qcwVoidEntry('+J(eid)+',"wrong count"'+(pin?','+J({pin}):'')+')');
    r=await v(e1,at('haris','qcteam'));
    s.ok('a checker\'s PIN on ANOTHER person\'s sort: refused in plain words',r.ok===false&&NOT_YOURS.test(r.error||''),J(r));
    eq('(the sort is still live)',S.get('po_qc_entries/'+e1).status,'live');
    r=await v(e1,at('usman','qcteam'));s.ok('the same for a second other checker',r.ok===false&&NOT_YOURS.test(r.error||''),J(r));
    r=await v(e1,at('rida','qcteam'));s.ok('the person\'s OWN sort, own PIN, within the window: accepted',r.ok===true,J(r));
    r=await v(e2,at('shahmeer','qcteam'));s.ok('the QC manager\'s PIN on someone else\'s sort: accepted',r.ok===true,J(r));
    const o=mk(S,'afnan');await o.refresh();r=await v(e3,null,o);s.ok('an owner on their own login: accepted',r.ok===true,J(r));
  }
  // ── one bundle
  s.section('one bundle: qcv1VoidBundle');
  {
    const S=fresh(),q=mk(S,'qcteam');await q.refresh();
    await q.receive('PO-404',{S:10},{pin:at('rida','qcteam'),bundles:[{id:'621',size:'S',qty:10}]});await q.refresh();
    const vb=(id,pin,dev)=>(dev||q).app.run('qcv1VoidBundle("PO-404",'+J(id)+',"counted 9, really 10"'+','+J(pin?{pin}:{})+')');
    let r=await vb('621',at('haris','qcteam'));
    s.ok('a checker\'s PIN on another person\'s bundle: refused in plain words',r.ok===false&&/Only the QC manager/.test(r.error||''),J(r));
    r=await vb('621',at('rida','qcteam'));
    s.ok('even the person who counted it needs the manager for ONE bundle (as before)',r.ok===false&&/Only the QC manager/.test(r.error||''),J(r));
    r=await vb('621',at('shahmeer','qcteam'));s.ok('the QC manager: accepted',r.ok===true,J(r));
  }
  // ── a receiving count (Fulfilment arrival)
  s.section('a receiving count: qcrwVoid');
  {
    const S=fresh();S.put('stock_transfers/STN-001',JSON.parse(J(STN)));
    const u=mk(S,'umair'),q=mk(S,'qcteam'),m=mk(S,'afnan');
    let r=await u.app.run('qcrwCount("STN-001",{S:10,M:18},"two shirts torn in the carton")');const cid=r.id;
    s.ok('setup: a count',r.ok===true&&!!cid,J(r));
    r=await q.app.run('qcrwVoid("STN-001",'+J(cid)+',"wrong transfer counted",'+J({pin:at('haris','qcteam')})+')');
    s.ok('a checker\'s PIN at the station: refused, only the QC manager / Operations Manager / owner',r.ok===false&&/Only the QC manager, the Operations Manager or an owner can void a count/.test(r.error||''),J(r));
    r=await u.app.run('qcrwVoid("STN-001",'+J(cid)+',"wrong transfer counted")');
    s.ok('the person who counted, on their own login: refused too',r.ok===false&&/Only the QC manager/.test(r.error||''),J(r));
    r=await q.app.run('qcrwVoid("STN-001",'+J(cid)+',"wrong transfer counted",'+J({pin:at('shahmeer','qcteam')})+')');
    s.ok('the QC manager\'s PIN at the station: accepted',r.ok===true,J(r));
    const S2=fresh();S2.put('stock_transfers/STN-001',JSON.parse(J(STN)));const u2=mk(S2,'umair'),m2=mk(S2,'afnan');
    const c2=(await u2.app.run('qcrwCount("STN-001",{S:10,M:18},"two shirts torn in the carton")')).id;
    r=await m2.app.run('qcrwVoid("STN-001",'+J(c2)+',"wrong transfer counted")');
    s.ok('an owner / the Operations Manager on their own login: accepted',r.ok===true,J(r));
  }
  return s;
};
