/* QC flow v1 writers (js/qc-v1-write.js + its hooks in ph-qc-write.js, ph-write.js, production.js). Simulated devices of tests/qc-m0-kit.js over one shared store.
   OFF (the default): the module loaded but the switch off writes the SAME documents as a run without the module (and qc-m0-golden, po-legacy-golden pass unchanged).
   ON (QCV1_ALL mutated to true in the test copy): checker only asks, QC manager closes, reason + cause, bell in the close transaction, tolPct 0 on new recons,
   rework + undo entries, fault type, PIN stamp, one undo per original. NOT proved: the rules engine, the stamp signature (browser cannot check it). */
'use strict';
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK,dropTickets}=require('./qc-m0-kit');
const J=JSON.stringify;
const EXTRA=['js/qc-flow.js','js/qc-v1-write.js'];
const ON={'js/qc-v1-write.js':[['const QCV1_ALL=false;','const QCV1_ALL=true;']],
  // the two station logins are NOT in the QC lists of ph-data.js until go-live (they need the rules lists too): the test copy adds them
  'js/ph-data.js':[["Object.freeze(['faizan','haris','shahmeer'])","Object.freeze(['faizan','haris','shahmeer','qcteam','packing'])"]]};
const b64=o=>Buffer.from(J(o)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
// a stamp as netlify/functions/qc-pin.js signs it (the signature is NOT checked in the browser, so a fake one stands in): {employeeId, name, role, station, iat, exp}
const ROS={haris:['zCuTdnXxgp0LfQbWZ2d8','Haris','qc_checker'],rida:['rYUYvHOW5d99nCQUTFYI','Rida','qc_checker'],faizan:['EgngetnoSn4o5lX0o6sa','Faizan','packing'],basit:['23emq8kecqo1G7P7eO68','Basit','packing'],shahmeer:['qtfh2MUMV0n0L8elTr4f','Shahmeer','qc_manager']};
const stampFor=(who,station,exp)=>{const r=ROS[who],now=CLOCK.t;return{employeeId:r[0],stamp:b64({employeeId:r[0],name:r[1],role:r[2],station:station,iat:now,exp:exp||now+3600000})+'.sig'};};
const bundlesOf=sz=>Object.keys(sz).map(k=>({id:'B'+k,size:k,qty:sz[k]}));
function norm(v){
  if(Array.isArray(v))return v.map(norm);
  if(v&&typeof v==='object'){const o={};Object.keys(v).sort().forEach(k=>{o[k]=norm(v[k]);});return o;}
  if(typeof v==='number'&&v>1e12)return '<ms>';
  if(typeof v==='string')return v.replace(/\d{13}/g,'<T>').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g,'<iso>').replace(/-[a-z0-9]{4}(?=$|-)/g,'-<r>');
  return v;
}
const snapshot=S=>{const o={};['pos','po_qc_recon','po_qc_lots','po_qc_entries','hrm_notifications'].forEach(c=>S.colKeys(c).forEach(k=>{o[norm(k)]=norm(S.get(k));}));return o;};
async function offRun(extra){
  CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;
  const S=makeStore();seed(S);dropTickets(S);
  const f=makeDevice(S,'faizan','f',{extraFiles:extra}),m=makeDevice(S,'shahmeer','m',{extraFiles:extra}),a=makeDevice(S,'afnan','a',{extraFiles:extra});
  await f.refresh();
  await f.receive('PO-404',{S:40,M:40,L:40});await f.refresh();
  await f.dispose('PO-404','S',{passed:30,rafu:10});await f.refresh();
  await f.rework('PO-404','S',4,'barcode');await f.refresh();
  await a.refresh();await a.close('PO-404',{});
  return snapshot(S);
}
module.exports=async function(){
  const s=suite('qc-v1-writers');
  s.section('switch OFF: identical to a run without the module');
  const base=await offRun([]),withMod=await offRun(EXTRA);
  s.ok('same pos / recon / lots / entries / bells with the module loaded and the switch off',J(base)===J(withMod),J(Object.keys(base))+' vs '+J(Object.keys(withMod)));
  s.ok('the off run made a recon with tolPct 2 and no rework entry',(()=>{const r=Object.keys(withMod).filter(k=>k.startsWith('po_qc_recon'));return r.length===1&&withMod[r[0]].tolPct===2&&!Object.keys(withMod).some(k=>/-W-/.test(k));})());

  CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;
  const S=makeStore();seed(S);dropTickets(S);
  const mk=(u,l)=>makeDevice(S,u,l||u,{extraFiles:EXTRA,mut:ON});
  const f=mk('faizan'),q=mk('qcteam'),p=mk('packing'),m=mk('shahmeer'),a=mk('afnan');
  const HQ=()=>stampFor('haris','qcteam'),BP=()=>stampFor('basit','packing');
  const rcv=(dev,po,sizes,pin,extra)=>dev.receive(po,sizes,Object.assign({bundles:bundlesOf(sizes),pin:pin},extra||{}));
  await f.refresh();
  // an older OPEN recon (tolPct 2) made with the switch off stays on the old way
  const old=makeDevice(S,'faizan','old',{extraFiles:EXTRA});await old.refresh();
  await old.receive('PO-402',{XS:20,S:40,M:60,L:50,XL:20,'2XL':8});   // 198 of 200
  await f.refresh();await m.refresh();await a.refresh();await q.refresh();await p.refresh();
  s.eq('the old recon keeps tolPct 2',S.get('po_qc_recon/PO-402').tolPct,2);
  const oc=await f.close('PO-402',{});
  s.ok('switch ON: an open old recon still closes the old way (the floor, inside 2 %, no PIN)',oc.ok,oc.msg);

  s.section('ON: every save is stamped (lot count), bundle numbers required');
  const nE=()=>S.colKeys('po_qc_entries').length,nE0=nE();
  let r=await q.receive('PO-404',{S:40,M:40,L:30},{bundles:bundlesOf({S:40,M:40,L:30})});
  s.ok('a lot with no PIN stamp is refused, nothing written',!r.ok&&/PIN/.test(r.msg)&&!S.get('po_qc_recon/PO-404')&&nE()===nE0,r.msg);
  r=await rcv(q,'PO-404',{S:40,M:40,L:30},stampFor('haris','qcteam',CLOCK.t-1));
  s.ok('an expired stamp is refused',!r.ok&&/PIN/.test(r.msg),r.msg);
  r=await rcv(q,'PO-404',{S:40,M:40,L:30},stampFor('faizan','packing'));
  s.ok('a stamp made on the Packing Team login is refused on the QC Team login',!r.ok&&/another login/.test(r.msg),r.msg);
  r=await rcv(q,'PO-404',{S:40,M:40,L:30},stampFor('basit','qcteam'));
  s.ok('a packer (Basit) does not work under the QC Team login',!r.ok&&/does not work under|belong/.test(r.msg),r.msg);
  r=await rcv(f,'PO-404',{S:40,M:40,L:30},stampFor('haris','faizan'));
  s.ok('a personal checker login (faizan) takes only the stamp of the person whose own login it is (transition: personal logins); Haris\'s stamp is refused',!r.ok,r.msg);
  r=await q.receive('PO-404',{S:40,M:40,L:30},{pin:HQ()});
  s.ok('a new lot with no bundle numbers is refused, nothing written',!r.ok&&/bundle numbers/.test(r.msg)&&nE()===nE0&&!S.get('po_qc_recon/PO-404'),r.msg);
  r=await q.receive('PO-404',{S:40,M:40,L:30},{pin:HQ(),bundles:[{id:'B1',size:'S',qty:40},{id:'B1',size:'M',qty:40}]});
  s.ok('a repeated bundle number is refused',!r.ok&&/twice/.test(r.msg),r.msg);
  r=await rcv(q,'PO-404',{S:40,M:40,L:30},HQ());
  s.ok('a lot with bundle numbers and Haris\'s stamp saves',r.ok,r.msg);
  await q.refresh();await m.refresh();
  s.eq('a new recon is created with tolPct 0',S.get('po_qc_recon/PO-404').tolPct,0);
  const lk=S.colKeys('po_qc_lots').filter(k=>/PO-404/.test(k)),lot=S.get(lk[0]);
  s.ok('the lot: by the login, byName the person, the bundles kept',lot.by==='qcteam'&&lot.byName==='Haris (QC Team)'&&J(lot.bundles.map(b=>b.id))===J(['BS','BM','BL']),J(lot));
  const ek=S.colKeys('po_qc_entries').filter(k=>/PO-404-R-/.test(k)),en=S.get(ek[0]);
  s.ok('the receive entry: by the login, byName the person, `bundles` and the employee tag in `note`',en.type==='receive'&&en.by==='qcteam'&&en.byName==='Haris (QC Team)'&&en.note==='[emp zCuTdnXxgp0LfQbWZ2d8]'&&en.bundles.length===3&&en.bundles[0].id==='BS',J(en));
  s.ok('only keys the v2 rules allow (bundles and note included)',Object.keys(en).every(k=>'poId,type,status,flow,by,byName,byUid,at,day,month,dev,total,code,article,cutMaster,firstRecvAt,sizes,lotId,size,buckets,outcome,fault,note,undoes,reason,bundles'.split(',').indexOf(k)>-1)&&en.byName.length<=60&&en.note.length<=200&&en.bundles.length<=60);
  const lh=S.colKeys('pos/PO-404/history').map(k=>S.get(k)).filter(h=>h.type==='qc_lot_added')[0];
  s.ok('the history row names the person too (byName and data.employeeId)',lh.byName==='Haris (QC Team)'&&lh.data.employeeId==='zCuTdnXxgp0LfQbWZ2d8'&&lh.by==='qcteam');
  s.ok('qcEntryCount moved by one with the entry',S.get('pos/PO-404').qcEntryCount===1);

  s.section('ON: checker asks only, QC manager closes; bells by role');
  r=await q.close('PO-404',{});
  s.ok('the QC Team login cannot close: told to ask the QC manager',!r.ok&&r.code==='forbidden'&&/Ask the QC manager/.test(r.msg),r.msg);
  r=await m.close('PO-404',{});
  s.ok('short without reason and cause is refused',!r.ok&&/reason/i.test(r.msg),r.msg);
  r=await m.close('PO-404',{reason:'ok',cause:'other'});
  s.ok('a reason under 5 characters is refused',!r.ok,r.msg);
  r=await m.close('PO-404',{reason:'ten pieces never came from cutting'});
  s.ok('short without a cause is refused',!r.ok&&/cause/i.test(r.msg),r.msg);
  const nB=S.colKeys('hrm_notifications').length;
  r=await m.close('PO-404',{reason:'ten pieces never came from cutting',cause:'cutting_miscount'});
  s.ok('the QC manager closes a short count with reason + cause (his own login: no PIN needed)',r.ok,r.msg);
  const recon=S.get('po_qc_recon/PO-404'),bells=S.colKeys('hrm_notifications').slice(nB).map(k=>({k,d:S.get(k)}));
  s.ok('closed with a close_short override',J([recon.status,recon.overrides.length,recon.overrides[0].kind,recon.overrides[0].cause])===J(['closed',1,'close_short','cutting_miscount']));
  s.ok('bells: the Operations Manager and both owners, one each, not the closer',J(bells.map(b=>b.d.forUser).sort())===J(['afnan','ammar','mustafa']));
  const b0=bells[0].d;
  s.ok('bell shape = qcBellOk (type, source, link, id, empty readBy, only the allowed keys)',b0.type==='po_qc_close'&&b0.source==='qc'&&b0.actionUrl==='qc-dept:PO-404'&&b0.relatedTo==='PO-404'&&J(b0.readBy)==='[]'&&b0.forRole===''
    &&new RegExp('^qcclose-PO-404-'+b0.forUser+'-\\d{13}$').test(bells[0].k.split('/')[1])&&b0.id===bells[0].k.split('/')[1]
    &&Object.keys(b0).every(k=>'id,type,source,title,message,forUser,forRole,relatedTo,createdAt,readBy,priority,actionRequired,actionUrl'.split(',').indexOf(k)>-1)&&b0.title.length<=120&&b0.message.length<=300,J(b0));
  s.ok('all bells are in the close commit: four at most (the v2 rules allow four in one batch)',S.get('po_qc_recon/PO-404').status==='closed'&&bells.length===3&&bells.length<=4);
  const hist=S.colKeys('pos/PO-404/history').map(k=>S.get(k)).filter(h=>/^qc_closed/.test(h.type));
  s.ok('the QC manager\'s history row is a floor type (qc_closed), with override data',J([hist[0].type,hist[0].data.override])===J(['qc_closed',true]));
  // exact close by the owner: the four recipients minus the closer
  await rcv(q,'PO-401',{XS:5,S:8,M:9,L:5,XL:3},HQ());await q.refresh();await a.refresh();
  r=await q.close('PO-401',{});
  s.ok('the checker login cannot close an exact count either',!r.ok&&r.code==='forbidden',r.msg);
  r=await a.close('PO-401',{});
  s.ok('an owner closes an exact count with no reason',r.ok,r.msg);
  s.eq('an owner\'s close: bells to the QC manager, the Operations Manager and the other owner',J(S.colKeys('hrm_notifications').filter(k=>/qcclose-PO-401/.test(k)).map(k=>S.get(k).forUser).sort()),J(['ammar','mustafa','shahmeer']));
  r=await makeDevice(S,'mustafa','mu',{extraFiles:EXTRA,mut:ON}).close('PO-404',{});
  s.ok('a closed recon cannot be closed again',!r.ok);

  s.section('ON: sort (disposition) is stamped');
  await q.refresh();
  const e0=nE();
  r=await q.dispose('PO-401','S',{passed:4,rafu:4},{fault:'stitching'});
  s.ok('a sort with no stamp is refused, nothing written',!r.ok&&/PIN/.test(r.msg)&&nE()===e0,r.msg);
  r=await q.dispose('PO-401','S',{passed:4,rafu:4},{pin:stampFor('haris','qcteam',CLOCK.t-1),fault:'stitching'});
  s.ok('an expired stamp is refused',!r.ok&&/PIN/.test(r.msg),r.msg);
  r=await q.dispose('PO-401','S',{passed:4,rafu:4},{pin:stampFor('rida','packing'),fault:'stitching'});
  s.ok('a stamp for another login is refused',!r.ok&&/another login/.test(r.msg),r.msg);
  r=await q.dispose('PO-401','S',{passed:4,rafu:4},{pin:HQ(),fault:'stitching'});
  s.ok('a sort with a valid stamp saves',r.ok,r.msg);
  const dk=S.colKeys('po_qc_entries').filter(k=>/-D-/.test(k)).pop(),de=S.get(dk);
  s.ok('the sort entry names the person (byName, note tag); the rows on the PO name them too',de.type==='disp'&&de.by==='qcteam'&&de.byName==='Haris (QC Team)'&&de.note==='rafu:stitching [emp zCuTdnXxgp0LfQbWZ2d8]'&&de.fault==='stitching'&&S.get('pos/PO-401').qcDispositions.every(x=>x.by==='Haris (QC Team)'&&x.emp==='zCuTdnXxgp0LfQbWZ2d8'),J(de));
  r=await q.dispose('PO-401','M',{passed:5,washing:4},{pin:stampFor('rida','qcteam'),fault:'fabric'});
  s.ok('a different person on the same login is named on their own save',r.ok&&S.get('po_qc_entries/'+S.colKeys('po_qc_entries').filter(k=>/-D-/.test(k)).pop().split('/')[1]).byName==='Rida (QC Team)',r.msg);
  await q.refresh();

  s.section('ON: rework entries (fault type, PIN stamp, one entry per save, who + fault kept)');
  const RW=(dev,opts)=>dev._classic('rework','window.qcResolveRework("PO-401",null,'+J(opts)+')',{});
  r=await RW(q,{size:'S',fixed:2});
  s.ok('a rework with no PIN stamp is refused, nothing written',!r.ok&&/PIN/.test(r.msg)&&S.colKeys('po_qc_entries').filter(k=>/-W-/.test(k)).length===0,r.msg);
  r=await RW(q,{size:'S',failed:1,pin:HQ()});
  s.ok('failed without a fault type is refused',!r.ok&&/fault type/.test(r.msg),r.msg);
  r=await RW(q,{size:'S',fixed:1,failed:1,fault:{type:'other',text:'odd smell'},pin:HQ()});
  s.ok('fixed and failed in one save is refused (one entry per save)',!r.ok,r.msg);
  r=await RW(q,{size:'S',fixed:2,pin:stampFor('haris','qcteam',CLOCK.t-1)});
  s.ok('an expired stamp is refused',!r.ok&&/PIN/.test(r.msg),r.msg);
  const c0=S.get('pos/PO-401').qcEntryCount;
  r=await RW(q,{size:'S',fixed:2,pin:HQ()});
  s.ok('fixed with a valid stamp saves',r.ok,r.msg);
  let wk=S.colKeys('po_qc_entries').filter(k=>/-W-/.test(k));
  s.ok('one rework entry and qcEntryCount + 1',J([wk.length,S.get('pos/PO-401').qcEntryCount])===J([1,c0+1]));
  const e1=S.get(wk[0]);
  s.ok('entry: type rework, outcome fixed, size, total, by the login, byName the person, employee tag, no fault',e1.type==='rework'&&e1.outcome==='fixed'&&e1.size==='S'&&e1.total===2&&e1.by==='qcteam'&&e1.byName==='Haris (QC Team)'&&e1.status==='live'&&e1.flow===2&&!('fault' in e1)&&/\[emp zCuTdnXxgp0LfQbWZ2d8\]/.test(e1.note),J(e1));
  s.ok('entry id is PO-nnn-W-<13>-<4>',/^po_qc_entries\/PO-401-W-\d{13}-[A-Za-z0-9]{4}$/.test(wk[0]));
  s.ok('only keys the drafted rules allow',Object.keys(e1).every(k=>'poId,type,status,flow,by,byName,byUid,at,day,month,dev,total,code,article,cutMaster,firstRecvAt,sizes,lotId,size,buckets,outcome,fault,note,undoes,reason,bundles'.split(',').indexOf(k)>-1));
  r=await RW(q,{size:'S',failed:1,fault:{type:'other',text:'seam open'},pin:stampFor('rida','qcteam')});
  s.ok('failed with a fault goes to B-stock',r.ok,r.msg);
  const fk=S.colKeys('po_qc_entries').filter(k=>/-W-/.test(k)).map(k=>S.get(k)).filter(e=>e.outcome==='failed')[0];
  s.ok('CLAIMS GROUNDWORK: the failed entry keeps PO, article, code, size, count, fault, who (name + employee id), when',fk.poId==='PO-401'&&fk.article&&fk.code&&fk.size==='S'&&fk.total===1&&fk.fault==='other'&&fk.byName==='Rida (QC Team)'&&/\[emp rYUYvHOW5d99nCQUTFYI\]/.test(fk.note)&&/seam open/.test(fk.note)&&typeof fk.at==='number'&&fk.day,J(fk));
  const bs=S.get('pos/PO-401').qcDispositions.filter(x=>x.kind==='rework_to_bstock');
  s.ok('the B-stock row on the PO carries the fault and the employee id too',bs.length===1&&bs[0].fault==='other'&&bs[0].emp==='rYUYvHOW5d99nCQUTFYI'&&bs[0].by==='Rida (QC Team)'&&bs[0].size==='S'&&bs[0].qty===1,J(bs));
  // the manager needs no stamp
  r=await RW(m,{size:'M',fixed:1});
  s.ok('the QC manager on his own login needs no PIN stamp',r.ok,r.msg);

  s.section('ON: undo');
  wk=S.colKeys('po_qc_entries').filter(k=>/-W-/.test(k));
  const id1=wk.map(k=>k.split('/')[1]).filter(i=>S.get('po_qc_entries/'+i).outcome==='fixed'&&S.get('po_qc_entries/'+i).size==='S')[0];
  const UN=(dev,id,why,opts)=>dev.app.run('window.qcUndoRework('+J(id)+','+J(why)+','+J(opts||{})+')');
  r=await UN(q,id1,'wrong count',{});
  s.ok('undo by the QC Team login with no stamp is refused',!r.ok&&r.code==='pin',J(r));
  r=await UN(q,id1,'abc',{pin:HQ()});
  s.ok('undo needs a reason of 5+ characters',!r.ok&&/reason/.test(r.error),J(r));
  const n0=S.get('pos/PO-401').qcEntryCount;
  r=await UN(q,id1,'typed the wrong pieces',{pin:stampFor('rida','qcteam')});
  s.ok('undo saves, named by Rida',r.ok,J(r));
  const undo=S.get('po_qc_entries/'+id1.replace('-W-','-U-'));
  s.ok('undo entry: type rework_undo, undoes the original, reason, count + 1, the person named, original stays live',undo&&undo.type==='rework_undo'&&undo.undoes===id1&&undo.reason==='typed the wrong pieces'&&undo.byName==='Rida (QC Team)'&&/\[emp rYUYvHOW5d99nCQUTFYI\]/.test(undo.note)&&S.get('pos/PO-401').qcEntryCount===n0+1&&S.get('po_qc_entries/'+id1).status==='live');
  const after=S.get('pos/PO-401').qcDispositions;
  s.ok('the rework pieces are taken back by negative rows',after.filter(e=>e.voidOf).length===1&&after.filter(e=>e.voidOf)[0].qty===-2&&after.filter(e=>e.voidOf)[0].kind==='rework_to_barcode'&&after.filter(e=>e.voidOf)[0].emp==='rYUYvHOW5d99nCQUTFYI');
  r=await UN(m,id1,'second try to undo it');
  s.ok('a second undo of the same entry is refused',!r.ok&&/already undone/.test(r.error),J(r));
  r=await UN(m,id1.replace('-W-','-U-'),'undo the undo please');
  s.ok('an undo cannot be undone',!r.ok,J(r));
  r=await UN(m,'PO-401-W-1700000000000-abcd','does not exist really');
  s.ok('an unknown entry is refused',!r.ok&&/does not exist/.test(r.error),J(r));

  s.section('ON: rework outcome is the QC checker side only (Ammar: the Packing Team may not record or undo it)');
  const nW=()=>S.colKeys('po_qc_entries').filter(k=>/-W-/.test(k)).length,w0=nW(),cc=S.get('pos/PO-401').qcEntryCount;
  r=await RW(p,{size:'S',fixed:1,pin:BP()});
  s.ok('the Packing Team login with a packer stamp is refused, nothing written',!r.ok&&/Packing Team cannot/.test(r.msg)&&nW()===w0&&S.get('pos/PO-401').qcEntryCount===cc,r.msg);
  r=await RW(p,{size:'S',fixed:1});
  s.ok('the Packing Team login with no stamp is refused with the same clear message',!r.ok&&/Packing Team cannot/.test(r.msg)&&nW()===w0,r.msg);
  r=await RW(q,{size:'S',fixed:1,pin:stampFor('basit','qcteam')});
  s.ok('a packer stamp on the QC Team login is refused too (roster role packing)',!r.ok&&nW()===w0,r.msg);
  r=await RW(a,{size:'S',fixed:1});
  s.ok('an owner may record a rework outcome (fallback chain)',r.ok&&nW()===w0+1,r.msg);
  r=await RW(q,{size:'S',fixed:1,pin:HQ()});
  s.ok('a QC checker (Haris on the QC Team login) may',r.ok&&nW()===w0+2,r.msg);
  const wid=S.colKeys('po_qc_entries').filter(k=>/-W-/.test(k)).map(k=>k.split('/')[1]).pop();
  r=await UN(p,wid,'packing tries to undo',{pin:BP()});
  s.ok('the Packing Team login cannot undo a rework',!r.ok&&r.code==='forbidden'&&/Packing Team cannot/.test(r.error)&&!S.get('po_qc_entries/'+wid.replace('-W-','-U-')),J(r));
  r=await UN(p,wid,'packing tries to undo');
  s.ok('same with no stamp: forbidden, not a PIN question',!r.ok&&r.code==='forbidden',J(r));
  r=await UN(a,wid,'owner takes it back');
  s.ok('an owner may undo (the existing void rule)',r.ok,J(r));
  s.ok('qcfCanReworkOutcome by role: checker, station, manager, ops manager, owner yes; packing station, viewer, unknown no',
    J(await m.app.run("['haris','faizan','qcteam','shahmeer','mustafa','afnan','packing','claude','nobody'].map(function(u){return qcfCanReworkOutcome(u);})"))===J([true,true,true,true,true,true,false,false,false]));
  const offp=makeDevice(S,'packing','offp',{extraFiles:EXTRA});await offp.refresh();
  r=await offp.app.run('qcv1Rework({flow:2},"packing",{fixed:1,failed:0})');
  s.ok('switch OFF: qcv1Rework is null for the Packing Team (no new rule, the old path runs)',r===null,J(r));

  s.section('ON: ask is stamped');
  await rcv(q,'PO-403',{S:20,M:30,L:10},HQ());await q.refresh();
  r=await q.app.run('phQcAsk("PO-403",{recv:60,want:70},{})');
  s.ok('phQcAsk without a stamp is refused for the QC Team login',!r.ok&&r.code==='pin',J(r));
  r=await q.app.run('phQcAsk("PO-403",{recv:60,want:70},{pin:'+J(stampFor('haris','packing'))+'})');
  s.ok('phQcAsk with a stamp made on another login is refused',!r.ok&&r.code==='pin',J(r));
  r=await q.app.run('phQcAsk("PO-403",{recv:60,want:70},{pin:'+J(HQ())+'})');
  s.ok('phQcAsk with Haris\'s stamp saves and names him on the question',r.ok&&S.get('pos/PO-403').qcAsk.byName==='Haris (QC Team)'&&S.get('pos/PO-403').qcAsk.employeeId==='zCuTdnXxgp0LfQbWZ2d8',J(r));

  s.section('ON: missing-bundle decision (history row qc_bundle_decision)');
  await m.refresh();await q.refresh();await a.refresh();
  const BD=(dev,po,missing,dec,note,pin,opts)=>dev.app.run('window.qcRecordBundleDecision(allPOs.find(function(x){return x.fbKey==='+J(po)+';}),'+J(missing)+','+J(dec)+','+J(note)+','+J(pin===undefined?null:pin)+','+J(opts||{})+')');
  s.ok('the missing list comes from qcfMissingBundles(tickets, received)',J(await m.app.run('qcv1MissingFor(["B1","B2","B3","B4"],["B1","B3"])'))===J(['B2','B4']));
  r=await BD(q,'PO-403',['B2'],'hold','waiting for cutting to confirm',HQ());
  s.ok('a checker (QC Team login, with a stamp) is refused',!r.ok&&r.code==='forbidden',J(r));
  r=await BD(f,'PO-403',['B2'],'hold','waiting for cutting to confirm',null);
  s.ok('a personal checker login is refused',!r.ok&&r.code==='forbidden',J(r));
  r=await BD(p,'PO-403',['B2'],'hold','waiting for cutting to confirm',BP());
  s.ok('the Packing Team login is refused',!r.ok&&r.code==='forbidden',J(r));
  r=await BD(m,'PO-403',['B2'],'sell_it','waiting for cutting to confirm');
  s.ok('a decision outside hold / ask_production / close_short is refused',!r.ok&&r.code==='invalid',J(r));
  r=await BD(m,'PO-403',['B2'],'hold','no');
  s.ok('a note under 5 characters is refused',!r.ok&&r.code==='invalid',J(r));
  r=await BD(m,'PO-403',[],'hold','waiting for cutting to confirm');
  s.ok('an empty missing list is refused',!r.ok&&r.code==='invalid',J(r));
  r=await BD(m,'PO-403',['B2','B9'],'hold','waiting for cutting to confirm',null,{tickets:['B1','B2'],received:['B1']});
  s.ok('a list that is not what the tickets and receipts give is refused (stale)',!r.ok&&r.code==='stale',J(r));
  const h0=S.colKeys('pos/PO-403/history').length;
  r=await BD(m,'PO-403',['B2','B9'],'ask_production','two bundles never reached QC, asked production',null);
  s.ok('the QC manager saves (own login, no PIN needed)',r.ok,J(r));
  const bd=S.colKeys('pos/PO-403/history').map(k=>S.get(k)).filter(h=>h.type==='qc_bundle_decision');
  s.ok('ONE history row: type, data {decision, bundles, note}, by the login, reason = the note',S.colKeys('pos/PO-403/history').length===h0+1&&bd.length===1&&bd[0].data.decision==='ask_production'&&J(bd[0].data.bundles)===J(['B2','B9'])&&bd[0].data.note==='two bundles never reached QC, asked production'&&bd[0].by==='shahmeer'&&bd[0].reason===bd[0].data.note&&J(Object.keys(bd[0]).sort())===J(['at','by','byName','data','from','reason','to','type']),J(bd));
  r=await BD(a,'PO-403',['B2'],'close_short','owner decides, bundle never cut',null);
  s.ok('an owner may too',r.ok,J(r));
  r=await BD(m,'PO-403',['B2'],'hold','held until Monday',stampFor('shahmeer','shahmeer'));
  const bd2=S.colKeys('pos/PO-403/history').map(k=>S.get(k)).filter(h=>h.type==='qc_bundle_decision'&&h.data.decision==='hold')[0];
  s.ok('a stamp brought by the manager is kept (data.employeeId)',r.ok&&bd2.data.employeeId==='qtfh2MUMV0n0L8elTr4f',J(r));
  r=await BD(m,'PO-403',['B2'],'hold','held until Monday',stampFor('haris','qcteam'));
  s.ok('a stamp made on another login is refused even for the manager',!r.ok&&r.code==='pin',J(r));

  s.section('switch OFF: undo, bundle decision are not available');
  const off=makeDevice(S,'faizan','off',{extraFiles:EXTRA});await off.refresh();
  r=await off.app.run('window.qcUndoRework('+J(id1)+',"not switched on")');
  s.ok('qcUndoRework refuses while the switch is off',!r.ok&&r.code==='off');
  const offm=makeDevice(S,'shahmeer','offm',{extraFiles:EXTRA});await offm.refresh();
  r=await offm.app.run('window.qcRecordBundleDecision(allPOs.find(function(x){return x.fbKey==="PO-403";}),["B2"],"hold","held until Monday",null,{})');
  s.ok('qcRecordBundleDecision refuses while the switch is off',!r.ok&&r.code==='off',J(r));
  s.section('source breaks: each guard removed fails its named check');
  const brk=async(file,from,to,run)=>{
    CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;
    const S2=makeStore();seed(S2);dropTickets(S2);
    const mut=Object.assign({},ON,{[file]:(ON[file]||[]).concat([[from,to]])});
    const d=makeDevice(S2,'qcteam','b',{extraFiles:EXTRA,mut});await d.refresh();
    return run(d,S2);
  };
  s.ok('break: no stamp check on the lot count is caught (a lot with no PIN would save)',await brk('js/ph-qc-write.js',"if(sg){if(sg.error)throw _phRefuse('pin',sg.error);","if(sg){if(false)throw 0;",async d=>(await d.receive('PO-404',{S:40,M:40,L:40},{bundles:bundlesOf({S:40,M:40,L:40})})).ok===true));
  s.ok('break: no bundle rule on the lot is caught (a lot with no bundles would save)',await brk('js/ph-qc-write.js',"if(bp)throw _phRefuse('invalid',bp);","",async d=>(await d.receive('PO-404',{S:40,M:40,L:40},{pin:HQ()})).ok===true));
  s.ok('break: no stamp check on the sort is caught',await brk('js/production.js',"if(sg&&sg.error)throw _qcRefusal(sg.error);","",async d=>{await d.receive('PO-401',{XS:5,S:8,M:9,L:5,XL:3},{bundles:bundlesOf({XS:5,S:8,M:9,L:5,XL:3}),pin:HQ()});await d.refresh();return(await d.dispose('PO-401','S',{passed:4})).ok===true;}));
  s.ok('break: the bell list without the Operations Manager is caught',await brk('js/qc-flow.js',"qcfHasRole(k,'ops_manager')||","",async d=>d.app.run('qcfBellRecipients("")').indexOf('mustafa')<0));
  return s;
};
