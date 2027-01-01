/* QC flow v1 writers (js/qc-v1-write.js + its hooks in ph-qc-write.js, ph-write.js, production.js). Simulated devices of tests/qc-m0-kit.js over one shared store.
   OFF (the default): the module loaded but the switch off writes the SAME documents as a run without the module (and qc-m0-golden, po-legacy-golden pass unchanged).
   ON (QCV1_ALL mutated to true in the test copy): checker only asks, QC manager closes, reason + cause, bell in the close transaction, tolPct 0 on new recons,
   rework + undo entries, fault type, PIN stamp, one undo per original. NOT proved: the rules engine, the stamp signature (browser cannot check it). */
'use strict';
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK}=require('./qc-m0-kit');
const J=JSON.stringify;
const EXTRA=['js/qc-flow.js','js/qc-v1-write.js'];
const ON={'js/qc-v1-write.js':[['const QCV1_ALL=false;','const QCV1_ALL=true;']]};
const b64=o=>Buffer.from(J(o)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const stampFor=(person,now,exp)=>({personId:person,stamp:b64({personId:person,role:'qc_checker',by:'faizan',iat:now,exp:exp||now+300000})+'.sig'});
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
  const S=makeStore();seed(S);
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
  const S=makeStore();seed(S);
  const mk=(u,l)=>makeDevice(S,u,l||u,{extraFiles:EXTRA,mut:ON});
  const f=mk('faizan'),m=mk('shahmeer'),a=mk('afnan');
  await f.refresh();
  // an older OPEN recon (tolPct 2) made with the switch off stays on the old way
  const old=makeDevice(S,'faizan','old',{extraFiles:EXTRA});await old.refresh();
  await old.receive('PO-402',{XS:20,S:40,M:60,L:50,XL:20,'2XL':8});   // 198 of 200
  await f.refresh();await m.refresh();await a.refresh();
  s.eq('the old recon keeps tolPct 2',S.get('po_qc_recon/PO-402').tolPct,2);
  const oc=await f.close('PO-402',{});
  s.ok('switch ON: an open old recon still closes the old way (the floor, inside 2 %)',oc.ok,oc.msg);

  s.section('ON: new recon tolPct 0, checker asks only, manager closes');
  await f.receive('PO-404',{S:40,M:40,L:30});await f.refresh();await m.refresh();
  s.eq('a new recon is created with tolPct 0',S.get('po_qc_recon/PO-404').tolPct,0);
  let r=await f.close('PO-404',{});
  s.ok('the checker cannot close: told to ask the QC manager',!r.ok&&r.code==='forbidden'&&/Ask the QC manager/.test(r.msg),r.msg);
  r=await m.close('PO-404',{});
  s.ok('short without reason and cause is refused',!r.ok&&/reason/i.test(r.msg),r.msg);
  r=await m.close('PO-404',{reason:'ok',cause:'other'});
  s.ok('a reason under 5 characters is refused',!r.ok,r.msg);
  r=await m.close('PO-404',{reason:'ten pieces never came from cutting'});
  s.ok('short without a cause is refused',!r.ok&&/cause/i.test(r.msg),r.msg);
  const nB=S.colKeys('hrm_notifications').length;
  r=await m.close('PO-404',{reason:'ten pieces never came from cutting',cause:'cutting_miscount'});
  s.ok('the QC manager closes a short count with reason + cause',r.ok,r.msg);
  const recon=S.get('po_qc_recon/PO-404'),bells=S.colKeys('hrm_notifications').slice(nB).map(k=>({k,d:S.get(k)}));
  s.ok('closed with a close_short override',J([recon.status,recon.overrides.length,recon.overrides[0].kind,recon.overrides[0].cause])===J(['closed',1,'close_short','cutting_miscount']));
  s.ok('bells go to afnan and ammar (not the closer)',J(bells.map(b=>b.d.forUser).sort())===J(['afnan','ammar']));
  const b0=bells[0].d;
  s.ok('bell shape = qcBellOk (type, source, link, id, empty readBy, only the allowed keys)',b0.type==='po_qc_close'&&b0.source==='qc'&&b0.actionUrl==='qc-dept:PO-404'&&b0.relatedTo==='PO-404'&&J(b0.readBy)==='[]'&&b0.forRole===''
    &&new RegExp('^qcclose-PO-404-'+b0.forUser+'-\\d{13}$').test(bells[0].k.split('/')[1])&&b0.id===bells[0].k.split('/')[1]
    &&Object.keys(b0).every(k=>'id,type,source,title,message,forUser,forRole,relatedTo,createdAt,readBy,priority,actionRequired,actionUrl'.split(',').indexOf(k)>-1)&&b0.title.length<=120&&b0.message.length<=300,J(b0));
  s.ok('bell and recon close are ONE commit (the close wrote both before anything else)',S.get('po_qc_recon/PO-404').status==='closed'&&bells.length===2);
  const hist=S.colKeys('pos/PO-404/history').map(k=>S.get(k)).filter(h=>/^qc_closed/.test(h.type));
  s.ok('the QC manager\'s history row is a floor type (qc_closed), with override data',J([hist[0].type,hist[0].data.override])===J(['qc_closed',true]));
  // exact close
  await f.receive('PO-401',{XS:5,S:8,M:9,L:5,XL:3});await f.refresh();await m.refresh();
  r=await f.close('PO-401',{});
  s.ok('checker cannot close an exact count either',!r.ok&&r.code==='forbidden',r.msg);
  r=await m.close('PO-401',{});
  s.ok('the QC manager closes an exact count with no reason',r.ok,r.msg);
  s.ok('exact close: plain qc_closed and bells to afnan, ammar',S.colKeys('hrm_notifications').filter(k=>/qcclose-PO-401/.test(k)).length===2);
  r=await makeDevice(S,'mustafa','mu',{extraFiles:EXTRA,mut:ON}).close('PO-404',{});
  s.ok('a closed recon cannot be closed again',!r.ok);

  s.section('ON: rework entries (fault type, PIN stamp, one entry per save)');
  await f.refresh();
  await f.dispose('PO-401','S',{passed:4,rafu:4});await f.dispose('PO-401','M',{passed:5,washing:4});await f.refresh();
  const RW=(dev,opts)=>dev._classic('rework','window.qcResolveRework("PO-401",null,'+J(opts)+')',{});
  const now=CLOCK.t+5000;
  const pinF=stampFor('faizan',now);
  r=await RW(f,{size:'S',fixed:2});
  s.ok('a checker with no PIN stamp is refused, nothing written',!r.ok&&/PIN/.test(r.msg)&&S.colKeys('po_qc_entries').filter(k=>/-W-/.test(k)).length===0,r.msg);
  r=await RW(f,{size:'S',failed:1,pin:pinF});
  s.ok('failed without a fault type is refused',!r.ok&&/fault type/.test(r.msg),r.msg);
  r=await RW(f,{size:'S',fixed:1,failed:1,fault:'other',pin:pinF});
  s.ok('fixed and failed in one save is refused (one entry per save)',!r.ok,r.msg);
  r=await RW(f,{size:'S',fixed:2,pin:stampFor('faizan',now,CLOCK.t-1)});
  s.ok('an expired stamp is refused',!r.ok&&/PIN/.test(r.msg),r.msg);
  const c0=S.get('pos/PO-401').qcEntryCount;
  r=await RW(f,{size:'S',fixed:2,pin:pinF});
  s.ok('fixed with a valid stamp saves',r.ok,r.msg);
  let wk=S.colKeys('po_qc_entries').filter(k=>/-W-/.test(k));
  s.ok('one rework entry and qcEntryCount + 1',J([wk.length,S.get('pos/PO-401').qcEntryCount])===J([1,c0+1]));
  const e1=S.get(wk[0]);
  s.ok('entry shape: type rework, outcome fixed, size, total, by, status live, flow 2, no fault, personId in the note',e1.type==='rework'&&e1.outcome==='fixed'&&e1.size==='S'&&e1.total===2&&e1.by==='faizan'&&e1.status==='live'&&e1.flow===2&&!('fault' in e1)&&e1.note==='[by faizan]',J(e1));
  s.ok('entry id is PO-nnn-W-<13>-<4>',/^po_qc_entries\/PO-401-W-\d{13}-[A-Za-z0-9]{4}$/.test(wk[0]));
  s.ok('only keys the drafted rules allow',Object.keys(e1).every(k=>'poId,type,status,flow,by,byName,byUid,at,day,month,dev,total,code,article,cutMaster,firstRecvAt,sizes,lotId,size,buckets,outcome,fault,note,undoes,reason'.split(',').indexOf(k)>-1),J(Object.keys(e1)));
  r=await RW(f,{size:'S',failed:1,fault:'other',pin:pinF});
  s.ok('failed with a fault goes to B-stock with the fault on the entry',r.ok&&S.get('pos/PO-401').qcDispositions.some(e=>e.kind==='rework_to_bstock'&&e.qty===1)&&S.colKeys('po_qc_entries').map(k=>S.get(k)).some(e=>e.type==='rework'&&e.outcome==='failed'&&e.fault==='other'),r.msg);
  // the manager needs no stamp
  r=await RW(m,{size:'M',fixed:1});
  s.ok('the QC manager needs no PIN stamp',r.ok,r.msg);

  s.section('ON: undo');
  wk=S.colKeys('po_qc_entries').filter(k=>/-W-/.test(k));
  const id1=wk.map(k=>k.split('/')[1]).filter(i=>S.get('po_qc_entries/'+i).outcome==='fixed'&&S.get('po_qc_entries/'+i).size==='S')[0];
  const UN=(dev,id,why,opts)=>dev.app.run('window.qcUndoRework('+J(id)+','+J(why)+','+J(opts||{})+')');
  r=await UN(f,id1,'wrong count',{});
  s.ok('undo by a checker with no stamp is refused',!r.ok&&r.code==='pin',J(r));
  r=await UN(f,id1,'abc',{pin:stampFor('faizan',CLOCK.t+5000)});
  s.ok('undo needs a reason of 5+ characters',!r.ok&&/reason/.test(r.error),J(r));
  const n0=S.get('pos/PO-401').qcEntryCount;
  r=await UN(f,id1,'typed the wrong pieces',{pin:stampFor('faizan',CLOCK.t+5000)});
  s.ok('undo saves',r.ok,J(r));
  const undo=S.get('po_qc_entries/'+id1.replace('-W-','-U-'));
  s.ok('undo entry: type rework_undo, undoes the original, reason, count + 1, original stays live',undo&&undo.type==='rework_undo'&&undo.undoes===id1&&undo.reason==='typed the wrong pieces'&&S.get('pos/PO-401').qcEntryCount===n0+1&&S.get('po_qc_entries/'+id1).status==='live'&&undo.total===2&&!('size' in undo),J(undo));
  const after=S.get('pos/PO-401').qcDispositions;
  s.ok('the rework pieces are taken back by negative rows',after.filter(e=>e.voidOf).length===1&&after.filter(e=>e.voidOf)[0].qty===-2&&after.filter(e=>e.voidOf)[0].kind==='rework_to_barcode');
  r=await UN(m,id1,'second try to undo it');
  s.ok('a second undo of the same entry is refused',!r.ok&&/already undone/.test(r.error),J(r));
  r=await UN(m,id1.replace('-W-','-U-'),'undo the undo please');
  s.ok('an undo cannot be undone',!r.ok,J(r));
  r=await UN(m,'PO-401-W-1700000000000-abcd','does not exist really');
  s.ok('an unknown entry is refused',!r.ok&&/does not exist/.test(r.error),J(r));

  s.section('ON: ask needs a PIN for a checker');
  await f.refresh();
  r=await f.app.run('phQcAsk("PO-404",{recv:110,want:120},{})');
  s.ok('phQcAsk without a stamp is refused for a checker',!r.ok&&r.code==='pin',J(r));

  s.section('switch OFF: undo is not available');
  const off=makeDevice(S,'faizan','off',{extraFiles:EXTRA});await off.refresh();
  r=await off.app.run('window.qcUndoRework('+J(id1)+',"not switched on")');
  s.ok('qcUndoRework refuses while the switch is off',!r.ok&&r.code==='off');
  return s;
};
