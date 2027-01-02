/* QC flow v1: outside review 3, findings 4 and 9 (Ammar's decision: "void and recount a partly counted bundle"). Each is PROVEN by a test that failed before its fix.
   4  count 18 of a 20-piece bundle and sort them: the other 2 are refused as "already counted" and a 21st piece is refused too; only Mustafa / an owner could void
      the lot and no screen offered it. Now the QC manager (stamped role qc_manager, or the next closers) voids ONE bundle (= its lot; a lot is never edited, the
      rules allow only the void fields on it) with a reason, and the bundle is counted again in full. Refused while pieces counted since have been sorted.
   9  a PO with more than 400 bundle tickets could not receive anything (the ticket read stopped at 400). Now only the tickets of the bundles being counted are read.
   Simulated devices of tests/qc-m0-kit.js over one shared store; the switch is turned on in a test COPY of the sources (QCV1_ALL mutated), as in qc-v1-review3. */
'use strict';
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK}=require('./qc-m0-kit');
const J=JSON.stringify;
const EXTRA=['js/qc-flow.js','js/qc-v1-write.js'];
const ON={'js/qc-v1-write.js':[['const QCV1_ALL=false;','const QCV1_ALL=true;']],
  'js/ph-data.js':[["Object.freeze(['faizan','haris','shahmeer'])","Object.freeze(['faizan','haris','shahmeer','qcteam','packing'])"]]};
const b64=o=>Buffer.from(J(o)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const ROS={haris:['zCuTdnXxgp0LfQbWZ2d8','Haris','qc_checker'],shahmeer:['qtfh2MUMV0n0L8elTr4f','Shahmeer','qc_manager'],basit:['23emq8kecqo1G7P7eO68','Basit','packing']};
const stampFor=(who,station)=>{const r=ROS[who],now=CLOCK.t;return{employeeId:r[0],stamp:b64({employeeId:r[0],name:r[1],role:r[2],station:station,iat:now,exp:now+300000})+'.sig'};};
const HQ=()=>stampFor('haris','qcteam'),SMq=()=>stampFor('shahmeer','qcteam');
const fresh=()=>{CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;const S=makeStore();seed(S);return S;};
const mk=(S,u,l)=>makeDevice(S,u,l||u,{extraFiles:EXTRA,mut:ON});
const mkOff=(S,u,l)=>makeDevice(S,u,l||u,{extraFiles:EXTRA});
const liveLots=S=>S.colKeys('po_qc_lots').filter(k=>/PO-404/.test(k)&&S.get(k).status==='live').map(k=>Object.assign({_k:k},S.get(k)));
const recvS=S=>(S.get('pos/PO-404').packingReceipts||[]).filter(e=>e.size==='S').reduce((a,e)=>a+(Number(e.qty)||0),0);
const soldS=S=>(S.get('pos/PO-404').qcDispositions||[]).filter(e=>e.size==='S'&&['passed','rafu','washing','alteration','bstock'].indexOf(e.kind)>-1).reduce((a,e)=>a+(Number(e.qty)||0),0);
const voidB=(dev,bundle,reason,pin,extra)=>dev.app.run('qcv1VoidBundle("PO-404",'+J(bundle)+','+J(reason)+','+J(Object.assign({},pin?{pin}:{},extra||{}))+')');
const lot=(dev,bundles,pin,po)=>{const sz={};bundles.forEach(b=>{sz[b.size]=(sz[b.size]||0)+b.qty;});return dev.receive(po||'PO-404',sz,{bundles,pin:pin||HQ()});};

module.exports=async function(){
  const s=suite('qc-v1-review4');

  /* ───────── item 4: the problem, as it is today ───────── */
  s.section('item 4: the late pieces are refused, and a checker cannot void a lot the station counted');
  {
    const S=fresh(),q=mk(S,'qcteam'),m=mk(S,'shahmeer');await q.refresh();
    let r=await lot(q,[{id:'521',size:'S',qty:18}]);
    s.ok('setup: 18 of the 20 pieces of bundle 521 are counted',r.ok,r.msg);await q.refresh();
    r=await lot(q,[{id:'521',size:'S',qty:2}]);
    s.ok('the other 2 pieces: refused as already counted',!r.ok&&/already counted/i.test(r.msg),r.msg);
    r=await lot(q,[{id:'521',size:'S',qty:21}]);
    s.ok('a 21st piece (21 typed, ticket says 20): refused',!r.ok,r.msg);
    await m.refresh();
    const lotId=liveLots(S)[0]._k.split('/').pop();
    const hz=mk(S,'haris');await hz.refresh();
    r=await hz.voidLot(lotId,'counted 18, really 20',{pin:HQ()});
    s.ok('a checker (login haris) cannot void a lot the QC Team login counted',!r.ok&&/manager/i.test(r.msg),r.msg);
    s.eq('(the lot is still live)',liveLots(S).length,1);
  }

  /* ───────── item 4: the new path ───────── */
  s.section('item 4: the QC manager voids one bundle; it is counted again in full');
  {
    const S=fresh(),q=mk(S,'qcteam'),m=mk(S,'shahmeer');await q.refresh();
    let r=await lot(q,[{id:'521',size:'S',qty:18},{id:'522',size:'S',qty:20}]);
    s.ok('setup: one lot with bundle 521 (18 of 20) and bundle 522 (20)',r.ok,r.msg);await q.refresh();await m.refresh();
    s.eq('received S = 38',recvS(S),38);
    r=await q.app.run('typeof qcv1VoidBundle');
    s.eq('the writer exists (js/qc-v1-write.js)',r,'function');
    // the checker cannot
    r=await voidB(q,'521','counted 18, really 20',HQ());
    s.ok('Haris (a checker) cannot void a bundle: only the QC manager, in plain words',r&&r.ok===false&&r.code==='forbidden'&&/QC manager/i.test(r.error),J(r));
    s.eq('(nothing changed: 1 live lot, 38 received)',[liveLots(S).length,recvS(S)].join(),'1,38');
    // the QC manager: reason, bundle must be counted
    r=await voidB(m,'521','oops');
    s.ok('a reason under 5 characters is refused',r.ok===false&&/5 characters/.test(r.error),J(r));
    r=await voidB(m,'9999','counted 18, really 20');
    s.ok('a bundle that is not on a live lot is refused',r.ok===false&&/9999/.test(r.error)&&/not counted/i.test(r.error),J(r));
    r=await voidB(q,'521','counted 18, really 20',null);
    s.ok('no PIN on a shared login: refused before anything is read',r&&r.ok===false&&/PIN/.test(r.error),J(r));
    r=await voidB(m,'0521','counted 18, really 20');
    s.ok('the QC manager voids bundle 521 (typed 0521): saved',r.ok===true&&/^PO-404-/.test(r.lotId||''),J(r));
    s.ok('the answer lists the OTHER bundle of that lot, to count again',r.ok&&Array.isArray(r.others)&&r.others.length===1&&r.others[0].id==='522'&&r.others[0].qty===20&&r.others[0].size==='S',J(r.others));
    s.ok('...and the bundle that was voided, with its counted quantity',r.ok&&r.bundle&&r.bundle.id==='521'&&r.bundle.qty===18,J(r.bundle));
    s.eq('the lot is void, no live lot is left',liveLots(S).length,0);
    s.eq('received S is back to 0 (the void rows are in the PO)',recvS(S),0);
    const h=S.colKeys('pos/PO-404/history').map(k=>S.get(k)).filter(x=>x.type==='qc_lot_voided')[0];
    s.ok('the history row names the bundle, the reason and the person',!!h&&h.data&&h.data.bundle==='521'&&/really 20/.test(h.reason)&&h.by==='shahmeer',J(h));
    const lotDoc=S.get(liveLots(S).length?'':S.colKeys('po_qc_lots').filter(k=>/PO-404/.test(k))[0]);
    s.ok('the void lot keeps who voided it and when (server time)',lotDoc.status==='void'&&lotDoc.voidedBy==='shahmeer'&&Math.abs(lotDoc.voidedAt-CLOCK.t)<120000,J(lotDoc));
    // count it again in full, and the other bundle
    await q.refresh();
    r=await lot(q,[{id:'521',size:'S',qty:20},{id:'522',size:'S',qty:20}]);
    s.ok('both bundles are counted again, 521 in full (20)',r.ok,r.msg);
    s.eq('received S = 40, each bundle once',recvS(S),40);
    await q.refresh();
    r=await q.dispose('PO-404','S',{passed:40},{pin:HQ()});
    s.ok('all 40 can be sorted as passed (nothing lost, nothing twice)',r.ok&&soldS(S)===40,r.msg);
    // a second press of the same void (or a stale screen): the bundle is no longer on a live lot
    r=await voidB(m,'521','counted 18, really 20');
    s.ok('pressing the void again voids the NEW lot only when it is there: here 521 is counted again, so it is a NEW void (sorted since: refused)',r.ok===false&&/sorted/i.test(r.error),J(r));
  }

  /* ───────── item 4: pieces already sorted ───────── */
  s.section('item 4: a bundle whose pieces were sorted is not voided; undo the sort first');
  {
    const S=fresh(),q=mk(S,'qcteam'),m=mk(S,'shahmeer');await q.refresh();
    let r=await lot(q,[{id:'521',size:'S',qty:18}]);await q.refresh();
    r=await q.dispose('PO-404','S',{passed:18},{pin:HQ()});
    s.ok('setup: the 18 pieces are sorted as passed',r.ok&&soldS(S)===18,r.msg);
    await m.refresh();
    r=await voidB(m,'521','counted 18, really 20');
    s.ok('voiding the bundle is REFUSED, and says to undo the sort first',r.ok===false&&/sorted/i.test(r.error)&&/undo|void/i.test(r.error)&&/S/.test(r.error),J(r));
    s.eq('(the lot is still live, received 18, sorted 18: the totals did not move)',[liveLots(S).length,recvS(S),soldS(S)].join(),'1,18,18');
    // undo the sort (the QC manager may void a sort, too), then void the bundle
    const eid=S.colKeys('po_qc_entries').filter(k=>S.get(k).type==='disp'&&S.get(k).status==='live')[0].split('/').pop();
    r=await m.app.run('qcwVoidEntry('+J(eid)+',"wrong count, recount it")');
    s.ok('the QC manager voids the sort (it was entered by the QC Team login)',r.ok===true,J(r));
    await m.refresh();
    r=await voidB(m,'521','counted 18, really 20');
    s.ok('now the bundle is voided',r.ok===true,J(r));
    s.eq('received 0, sorted 0 (void sort rows and void lot rows both cancel)',[recvS(S),soldS(S)].join(),'0,0');
    await q.refresh();
    r=await lot(q,[{id:'521',size:'S',qty:20}]);
    s.ok('the bundle is counted again in full (20)',r.ok,r.msg);
    await q.refresh();
    r=await q.dispose('PO-404','S',{passed:20},{pin:HQ()});
    s.ok('and sorted: 20 received, 20 passed',r.ok&&recvS(S)===20&&soldS(S)===20,r.msg);
    // booking cannot exceed passed: book 20 then try to void (transfer after the lot)
    // a transfer is booked on the Packing login (the database rules give the QC Team login no access to stock_transfers)
    const pk=mk(S,'packing');await pk.refresh();
    const t=await pk.transfer('PO-404',{S:20},{pin:stampFor('basit','packing')});
    s.ok('20 pieces are booked on a transfer',t.ok,t.msg);
    await m.refresh();
    r=await voidB(m,'521','changed my mind');
    s.ok('a bundle already booked on a transfer cannot be voided',r.ok===false&&/sorted|transfer/i.test(r.error),J(r));
  }

  /* ───────── item 4: extras above the ticket ───────── */
  s.section('item 4: a piece above the ticket quantity is recorded by the QC manager with a reason');
  {
    const S=fresh(),q=mk(S,'qcteam'),m=mk(S,'shahmeer');await q.refresh();
    let r=await lot(q,[{id:'521',size:'S',qty:21}]);
    s.ok('Haris: 21 typed against a ticket of 20 is refused (as before)',!r.ok&&/21 pcs/.test(r.msg),r.msg);
    r=await q.receive('PO-404',{S:21},{bundles:[{id:'521',size:'S',qty:21,extra:true,extraReason:'one extra piece was in the bag'}],pin:HQ()});
    s.ok('Haris with an "extra" reason: still refused (the QC manager only)',!r.ok&&/QC manager/i.test(r.msg),r.msg);
    await m.refresh();
    r=await m.receive('PO-404',{S:21},{bundles:[{id:'521',size:'S',qty:21,extra:true}],rev:0});
    s.ok('the QC manager without a reason: refused',!r.ok&&/reason/i.test(r.msg),r.msg);
    r=await m.receive('PO-404',{S:21},{bundles:[{id:'521',size:'S',qty:21,extra:true,extraReason:'one extra piece was in the bag'}],rev:0});
    s.ok('the QC manager with a reason of 5+ characters: saved',r.ok,r.msg);
    const L=liveLots(S)[0],b=L&&L.bundles&&L.bundles[0];
    s.ok('the lot keeps the extra flag and the reason inside the bundle item (no new rules field)',!!b&&b.id==='521'&&b.qty===21&&b.xs===1&&/extra piece/.test(b.xr||''),J(b));
    const e=S.colKeys('po_qc_entries').map(k=>S.get(k)).filter(x=>x.type==='receive')[0];
    s.ok('the receive entry carries the bundle item too',!!e&&Array.isArray(e.bundles)&&e.bundles[0].xs===1,J(e&&e.bundles));
  }

  /* ───────── item 4: switch OFF ───────── */
  s.section('item 4: switch OFF, nothing new works and nothing changes');
  {
    const S=fresh(),q=mkOff(S,'faizan'),m=mkOff(S,'shahmeer');await q.refresh();
    let r=await q.receive('PO-404',{S:20});
    await m.refresh();
    const lotId=S.colKeys('po_qc_lots').filter(k=>/PO-404/.test(k))[0].split('/').pop();
    r=await m.voidLot(lotId,'counted twice',{});
    s.ok('switch off: the QC manager still cannot void a lot someone else counted (as on main)',!r.ok&&/manager/i.test(r.msg),r.msg);
    r=await m.app.run('qcv1VoidBundle("PO-404","521","counted 18, really 20",{})');
    s.ok('switch off: the bundle void says it is not switched on, writes nothing',r&&r.ok===false&&/not switched on|new QC flow/i.test(r.error||''),J(r));
    s.eq('(the lot is live)',S.get('po_qc_lots/'+lotId).status,'live');
  }

  /* ───────── item 9: a PO with more than 400 tickets ───────── */
  s.section('item 9: 450 bundle tickets on one PO');
  {
    const S=fresh(),q=mk(S,'qcteam');
    S.colKeys('bundles').filter(k=>S.get(k).poId==='PO-404').forEach(k=>S.docs.delete(k));
    for(let n=0;n<450;n++)S.put('bundles/T'+n,{bundleId:'B'+(2000+n),bundleNumber:2000+n,poId:'PO-404',size:n%2?'M':'S',units:20,stage:'qc',qcStatus:null});
    await q.refresh();
    let r=await lot(q,[{id:'2000',size:'S',qty:20}]);
    s.ok('bundle 2000 (of 450 tickets) is counted',r.ok,r.msg);
    await q.refresh();
    r=await lot(q,[{id:'#02000',size:'S',qty:20}]);
    s.ok('the same bundle typed #02000 is still refused as already counted',!r.ok&&/already counted/i.test(r.msg),r.msg);
    r=await lot(q,[{id:'B2448',size:'S',qty:20}]);
    s.ok('bundle B2448 (the 449th ticket) is counted',r.ok,r.msg);
    await q.refresh();
    r=await lot(q,[{id:'9999',size:'S',qty:20}]);
    s.ok('a number on no ticket is still refused (the PO has tickets)',!r.ok&&/9999/.test(r.msg)&&/ticket/i.test(r.msg),r.msg);
    r=await lot(q,[{id:'2001',size:'S',qty:20}]);
    s.ok('a bundle under the wrong size (2001 is an M ticket) is still refused',!r.ok&&/size M/.test(r.msg),r.msg);
    r=await lot(q,[{id:'2002',size:'S',qty:25}]);
    s.ok('a bundle over its ticket (25 typed, 20 on the ticket) is still refused',!r.ok&&/20 pcs/.test(r.msg),r.msg);
    // a lot of 60 bundles at once (the most a lot can hold)
    await q.refresh();
    const many=[];for(let n=2;n<120&&many.length<60;n+=2)many.push({id:String(2000+n),size:'S',qty:20});
    r=await lot(q,many);
    s.ok('a lot of 60 bundles is counted in one save (one ticket read per 30 numbers)',r.ok,r.msg);
  }

  /* ───────── item H: qcRecord takes its numbers as arguments (switch on) ───────── */
  s.section('item H: qcRecord(fbKey,{size,buckets,pin,fault}) for a new screen; the old form is unchanged');
  {
    const S=fresh(),q=mk(S,'qcteam');await q.refresh();
    let r=await lot(q,[{id:'521',size:'S',qty:20}]);await q.refresh();
    // no form fields are filled and no size is picked on the page: everything comes from the arguments
    const out=await q.app.run('window.qcRecord("PO-404",'+J({size:'S',buckets:{passed:12,rafu:8},fault:'stitching',pin:HQ()})+')');
    s.ok('the answer is a result: {ok:true, dispId, entryId, total:20}',out&&out.ok===true&&/^QCD-/.test(out.dispId)&&out.total===20,J(out));
    s.eq('the PO holds the two rows (passed 12, rafu 8)',J((S.get('pos/PO-404').qcDispositions||[]).map(e=>[e.kind,e.qty]).sort()),J([['passed',12],['rafu',8]]));
    const bad=await q.app.run('window.qcRecord("PO-404",'+J({size:'S',buckets:{passed:50},pin:HQ()})+')');
    s.ok('a refusal is a result too, with the live figure, nothing saved',bad&&bad.ok===false&&bad.code==='refused'&&/waiting for QC/.test(bad.error),J(bad));
    const nopin=await q.app.run('window.qcRecord("PO-404",'+J({size:'S',buckets:{passed:0,rafu:0}})+')');
    s.ok('no quantity: {ok:false,code:invalid}',nopin&&nopin.ok===false&&nopin.code==='invalid',J(nopin));
    // qcResolveRework: same idea
    const rw=await q.app.run('window.qcResolveRework("PO-404",null,'+J({size:'S',from:'rafu',fixed:3,failed:0,pin:HQ(),opId:'RWR-1797480099000-ab12'})+')');
    s.ok('qcResolveRework with numbers as arguments answers {ok:true, entryId, qty:3}',rw&&rw.ok===true&&rw.entryId==='RWR-1797480099000-ab12'&&rw.qty===3,J(rw));
    const rw2=await q.app.run('window.qcResolveRework("PO-404",null,'+J({size:'S',from:'rafu',fixed:3,failed:0,pin:HQ(),opId:'RWR-1797480099000-ab12'})+')');
    s.ok('the same press again answers {ok:true, already:true}',rw2&&rw2.ok===true&&rw2.already===true,J(rw2));
    const rw3=await q.app.run('window.qcResolveRework("PO-404",null,'+J({size:'S',from:'rafu',fixed:99,pin:HQ()})+')');
    s.ok('too many: {ok:false, code:refused} with the live figure',rw3&&rw3.ok===false&&rw3.code==='refused'&&/in rework now/.test(rw3.error),J(rw3));
    // the old way still works: the page form, no opts.buckets, answers nothing
    const S2=fresh(),q2=mk(S2,'qcteam');await q2.refresh();await lot(q2,[{id:'521',size:'S',qty:20}]);await q2.refresh();
    const old=await q2.dispose('PO-404','S',{passed:10},{pin:HQ()});
    s.ok('the form path still saves (10 passed)',old.ok,old.msg);
    // switch OFF: the arguments are ignored (the form is read), the answer is nothing
    const S3=fresh(),f=mkOff(S3,'faizan');await f.refresh();await f.receive('PO-404',{S:20});await f.refresh();
    const off=await f.app.run('window.qcRecord("PO-404",'+J({size:'S',buckets:{passed:5}})+')');
    s.ok('switch off: opts.buckets is ignored and nothing is returned',off===undefined&&(S3.get('pos/PO-404').qcDispositions||[]).length===0,J(off));
  }
  return s;
};
