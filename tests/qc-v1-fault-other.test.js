/* QC flow v1: the fault type "other" carries what the fault actually was (Ammar, mock comment, 2 Jan 2027).
   Pure helpers qcfFaultNormalize / qcfFaultLabel, then every writer that takes a fault (bundle check, sort, rework) on one flow:2 PO with the switch ON:
   the text is stored in a field the drafted v2 rules accept (fault = the type, 1 to 40 characters; note up to 200; bundle items hold any shape) and the entry passes the same
   field checks as tests/qc-v1-shape.test.js. With the switch OFF nothing new is written. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite}=harness;
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK,dropTickets}=require('./qc-m0-kit');
const J=JSON.stringify;
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const EXTRA=['js/qc-flow.js','js/qc-v1-write.js'];
const ON={'js/qc-v1-write.js':[['const QCV1_ALL=false;','const QCV1_ALL=true;']],
  'js/ph-data.js':[["Object.freeze(['faizan','haris','shahmeer'])","Object.freeze(['faizan','haris','shahmeer','qcteam','packing'])"]]};
const KEYS='poId,type,status,flow,by,byName,byUid,at,day,month,dev,total,code,article,cutMaster,firstRecvAt,sizes,lotId,size,buckets,outcome,fault,note,undoes,reason,bundles'.split(',');
// the drafted v2 field checks that matter here: only known keys, fault a string of 1..40, note a string of at most 200
const rulesOk=d=>Object.keys(d).every(k=>KEYS.indexOf(k)>-1)&&(!('fault' in d)||(typeof d.fault==='string'&&d.fault.length>=1&&d.fault.length<=40))&&(!('note' in d)||(typeof d.note==='string'&&d.note.length<=200))&&(!('bundles' in d)||(Array.isArray(d.bundles)&&d.bundles.length<=60));
const ROS={haris:['zCuTdnXxgp0LfQbWZ2d8','Haris','qc_checker']};
const b64=o=>Buffer.from(J(o)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const HQ=()=>{const r=ROS.haris,now=CLOCK.t;return{employeeId:r[0],stamp:b64({employeeId:r[0],name:r[1],role:r[2],station:'qcteam',iat:now,exp:now+3600000})+'.sig'};};
const IDS=['count','size_article','shade','stitching','fabric','shape','measured_pieces','print'];
const sheet=(bundle,fail,fault)=>{
  const checks={};IDS.forEach(id=>{checks[id]=fail&&fail[id]?{ok:false,note:fail[id]}:{ok:true};});
  checks.measured_pieces.measures=[{spec:30,actual:30.5}];
  return Object.assign({bundle:bundle,checks:checks},fault!==undefined?{fault:fault}:{});
};
module.exports=async function(){
  const s=suite('qc-v1-fault-other');
  const a=harness.loadApp({files:[]});
  for(const f of ['js/ph-core.js','js/qc-flow.js'])vm.runInContext(read(f),a.ctx,{filename:f});
  const N=x=>JSON.parse(a.run('JSON.stringify(qcfFaultNormalize('+J(x)+'))'));
  const L=x=>a.run('qcfFaultLabel('+J(x)+')');
  s.section('1. qcfFaultNormalize / qcfFaultLabel');
  let n=N('fabric');
  s.ok('a plain type is ok, canonical value is the plain string',n.ok&&n.type==='fabric'&&n.text===''&&n.message===''&&n.value==='fabric',J(n));
  n=N({type:'other',text:'  glue stain on the cuff  '});
  s.ok('other with text: trimmed, canonical {type,text}',n.ok&&n.type==='other'&&n.text==='glue stain on the cuff'&&J(n.value)===J({type:'other',text:'glue stain on the cuff'}),J(n));
  s.ok('other as a plain string (no text) is refused with a message',!N('other').ok&&/write what the fault was/.test(N('other').message));
  s.ok('other with empty / spaces / 2 characters is refused',!N({type:'other'}).ok&&!N({type:'other',text:'   '}).ok&&!N({type:'other',text:'ab'}).ok&&N({type:'other',text:'abc'}).ok);
  s.ok('60 characters is accepted, 61 is refused (never cut)',N({type:'other',text:'x'.repeat(60)}).ok&&!N({type:'other',text:'x'.repeat(61)}).ok&&/too long/.test(N({type:'other',text:'x'.repeat(61)}).message)&&/61 characters/.test(N({type:'other',text:'x'.repeat(61)}).message));
  s.ok('text on a non-other type is ignored',(r=>r.ok&&r.text===''&&r.value==='shade')(N({type:'shade',text:'whatever'})));
  s.ok('an unknown type, a number, null are refused',!N('vibes').ok&&!N(5).ok&&!N(null).ok&&!N({type:'vibes',text:'abcd'}).ok);
  s.ok('label: plain type, other: text, invalid = empty',L('fabric')==='fabric'&&L({type:'other',text:'glue stain'})==='other: glue stain'&&L('other')===''&&L('vibes')==='');
  s.ok('the longest note prefix fits the rules: "other: "+60 = 67 characters',('other: '+'x'.repeat(60)).length===67);

  s.section('2. bundle check (qcfBundleCheckEncode / Decode): f = type, ft = the text inside the bundle item');
  const E=(o)=>JSON.parse(a.run('JSON.stringify(qcfBundleCheckEncode('+J(o)+'))'));
  let e=E(sheet('B1',{fabric:'odd thing'},{type:'other',text:'needle hole in the back'}));
  s.ok('stored as f:other + ft',e.ok&&e.value.f==='other'&&e.value.ft==='needle hole in the back',J(e));
  e=E(sheet('B1',{fabric:'odd thing'},'other'));
  s.ok('other without text refused on a bundle',!e.ok&&/write what the fault was/.test(e.errors[0]),J(e));
  e=E(sheet('B1',{fabric:'odd thing'},{type:'other',text:'x'.repeat(61)}));
  s.ok('too long refused on a bundle',!e.ok&&/too long/.test(e.errors[0]),J(e));
  e=E(sheet('B1',{fabric:'odd thing'},{type:'fabric',text:'ignored'}));
  s.ok('text on a non-other type is not stored on a bundle',e.ok&&e.value.f==='fabric'&&!('ft' in e.value),J(e));
  e=E(sheet('B1',{fabric:'odd thing'},{type:'other',text:'needle hole'}));
  const d=JSON.parse(a.run('JSON.stringify(qcfBundleCheckDecode('+J(Object.assign({id:'B1',size:'S',qty:5},e.value))+'))'));
  s.ok('decode gives {type,text} back for other, and a plain string for the rest',d.ok&&J(d.fault)===J({type:'other',text:'needle hole'}),J(d));
  e=E(sheet('B1'));
  s.ok('a bundle that passed has no f / ft',e.ok&&!('f' in e.value)&&!('ft' in e.value));

  s.section('3. the writers, one flow:2 PO, switch ON (sort, rework, lot)');
  CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;
  const S=makeStore();seed(S);dropTickets(S);
  const q=makeDevice(S,'qcteam','qcteam',{extraFiles:EXTRA,mut:ON});
  await q.refresh();
  const PO='PO-404',poNow=()=>S.get('pos/'+PO);
  const RW=o=>q._classic('rework','window.qcResolveRework('+J(PO)+',null,'+J(o)+')',{});
  const entries=t=>S.colKeys('po_qc_entries').map(k=>S.get(k)).filter(x=>x.type===t);
  let r=await q.receive(PO,{S:40},{pin:HQ(),bundles:[{id:'B1',size:'S',qty:20},{id:'B2',size:'S',qty:20}],
    checks:[sheet('B1'),sheet('B2',{stitching:'loose thread'},{type:'other',text:'needle hole in the back'})]});
  s.ok('a lot with an "other" fault on a bundle saves',r.ok,r.msg);
  const rec=S.colKeys('po_qc_entries').map(k=>S.get(k)).find(x=>x.type==='receive');
  const b2=rec&&rec.bundles&&rec.bundles.find(b=>b.id==='B2');
  s.ok('the receive entry keeps f + ft inside the bundle item and passes the field checks',b2&&b2.f==='other'&&b2.ft==='needle hole in the back'&&rulesOk(rec),J(b2));
  await q.refresh();
  r=await q.receive(PO,{M:10},{pin:HQ(),bundles:[{id:'B3',size:'M',qty:10}],checks:[sheet('B3',{stitching:'loose thread'},'other')]});
  s.ok('a lot with "other" and no text is refused, clearly',!r.ok&&/write what the fault was/.test(r.msg),r.msg);
  await q.refresh();
  // sort
  r=await q.dispose(PO,'S',{passed:30,rafu:5,bstock:5},{pin:HQ(),fault:{rafu:'other',bstock:'fabric'}});
  s.ok('sort: other with no text refused',!r.ok&&/write what the fault was/.test(r.msg)&&/rafu/.test(r.msg),r.msg);
  r=await q.dispose(PO,'S',{passed:30,rafu:5,bstock:5},{pin:HQ(),fault:{rafu:{type:'other',text:'x'.repeat(61)},bstock:'fabric'}});
  s.ok('sort: text of 61 characters refused (nothing cut, nothing saved)',!r.ok&&/too long/.test(r.msg)&&!entries('disp').length,r.msg);
  r=await q.dispose(PO,'S',{passed:30,rafu:5,bstock:5},{pin:HQ(),fault:{rafu:{type:'other',text:'glue stain on the cuff'},bstock:{type:'fabric',text:'dropped'}}});
  s.ok('sort saves with other (text) on rafu and a plain type (text ignored) on B-stock',r.ok,r.msg);
  const ds=entries('disp');
  s.ok('the sort entries: fault = the type only, the text in the note, rules-shaped',ds.length>0&&ds.every(rulesOk)&&ds.some(x=>x.fault==='mixed'&&/rafu:other "glue stain on the cuff"/.test(x.note)&&/bstock:fabric/.test(x.note)&&!/dropped/.test(x.note)),J(ds.map(x=>[x.fault,x.note])));
  const rafuRow=poNow().qcDispositions.filter(x=>x.kind==='rafu')[0],bRow=poNow().qcDispositions.filter(x=>x.kind==='bstock')[0];
  s.ok('the PO rows: fault + faultText on other, no faultText on a plain type',rafuRow.fault==='other'&&rafuRow.faultText==='glue stain on the cuff'&&bRow.fault==='fabric'&&!('faultText' in bRow));
  await q.refresh();
  r=await q.receive(PO,{M:10},{pin:HQ(),bundles:[{id:'B3',size:'M',qty:10}],checks:[sheet('B3',{stitching:'loose thread'},{type:'other',text:'stain near the collar'})]});
  s.ok('a lot with a valid other fault saves',r.ok,r.msg);
  await q.refresh();
  r=await q.dispose(PO,'M',{passed:6,washing:2,alteration:2},{pin:HQ(),fault:{type:'other',text:'stain near the collar'}});
  s.ok('sort: ONE {type:other,text} applies to every non-passed bucket; the entry fault is other',r.ok&&entries('disp').some(x=>x.fault==='other'&&/washing:other "stain near the collar" alteration:other "stain near the collar"/.test(x.note)),r.msg);
  // rework
  r=await RW({size:'S',from:'rafu',failed:2,fault:'other',pin:HQ()});
  s.ok('rework failed: other with no text refused',!r.ok&&/write what the fault was/.test(r.msg),r.msg);
  r=await RW({size:'S',from:'rafu',failed:2,fault:{type:'other',text:'ab'},pin:HQ()});
  s.ok('rework failed: a 2-character text refused',!r.ok&&/at least 3/.test(r.msg),r.msg);
  r=await RW({size:'S',from:'rafu',failed:2,fault:{type:'other',text:'x'.repeat(61)},pin:HQ()});
  s.ok('rework failed: 61 characters refused',!r.ok&&/too long/.test(r.msg)&&!entries('rework').length,r.msg);
  r=await RW({size:'S',from:'rafu',failed:2,fault:{type:'other',text:'zip teeth missing'},note:'sent back once',pin:HQ()});
  s.ok('rework failed with other (text) saves',r.ok,r.msg);
  const rw=entries('rework')[0];
  s.ok('the rework entry: fault "other", note "other: text · own note · [emp tag]", within 200, rules-shaped',rw&&rw.fault==='other'&&/^other: zip teeth missing · sent back once/.test(rw.note)&&rw.note.length<=200&&rulesOk(rw),J(rw&&[rw.fault,rw.note]));
  s.ok('the rework row on the PO carries fault + faultText',poNow().qcDispositions.some(x=>x.faultText==='zip teeth missing'&&x.fault==='other'));
  r=await RW({size:'S',from:'rafu',fixed:2,fault:{type:'other',text:'zip'},pin:HQ()});
  s.ok('rework fixed: the fault is not needed and not stored',r.ok&&entries('rework').filter(x=>x.outcome==='fixed').every(x=>!('fault' in x)&&!/other/.test(x.note||'')),r.msg);
  r=await RW({size:'S',from:'rafu',failed:1,fault:{type:'fabric',text:'no'},pin:HQ()});
  s.ok('rework failed: text on a plain type is ignored',r.ok&&entries('rework').some(x=>x.fault==='fabric'&&!/no/.test(x.note||'')),r.msg);
  s.ok('every document written passes the field checks',S.colKeys('po_qc_entries').every(k=>rulesOk(S.get(k))));

  s.section('4. pure qcfReworkEntry');
  const RE=o=>JSON.parse(a.run('JSON.stringify(qcfReworkEntry('+J(Object.assign({poId:'PO-321',size:'L',total:5,outcome:'failed',rand:'Zz09',by:'faizan',byName:'F',byUid:'u',at:1767225600000,dev:'pc'},o))+'))'));
  let x=RE({fault:{type:'other',text:'hole in the pocket'}});
  s.ok('failed + other(text): fault other, note other: text',x.ok&&x.entry.fault==='other'&&x.entry.note==='other: hole in the pocket'&&rulesOk(x.entry),J(x));
  s.ok('failed + other without text refused',!RE({fault:'other'}).ok);
  s.ok('failed + plain type: no text in the note',(y=>y.ok&&!('note' in y.entry))(RE({fault:{type:'shape',text:'zzzz'}})));
  s.ok('an own note of 200 characters keeps the other-prefix and stays within 200',(y=>y.ok&&y.entry.note.length===200&&/^other: hole in the pocket/.test(y.entry.note))(RE({fault:{type:'other',text:'hole in the pocket'},note:'n'.repeat(200)})));

  s.section('5. switch OFF: nothing changes (an object fault is not even read)');
  {
    CLOCK.t=Date.UTC(2026,11,17,4,0,0);
    const S2=makeStore();seed(S2);
    const o=makeDevice(S2,'qcteam','qcteam',{extraFiles:EXTRA,mut:{'js/ph-data.js':ON['js/ph-data.js']}});
    await o.refresh();
    const r1=await o.receive(PO,{S:40},{pin:HQ(),bundles:[{id:'B1',size:'S',qty:40}],checks:[sheet('B1',{stitching:'x'},{type:'other',text:'abc def'})]});
    await o.refresh();
    const r2=await o.dispose(PO,'S',{passed:30,rafu:5},{fault:{type:'other',text:'abc def'}});
    const row=(S2.get('pos/'+PO).qcDispositions||[]).filter(z=>z.kind==='rafu')[0];
    s.ok('OFF: a sort with a fault option writes no fault, no faultText',r2.ok&&row&&!('fault' in row)&&!('faultText' in row),r2.msg);
    s.ok('OFF: no new-style entry carries fault / note from the fault option',S2.colKeys('po_qc_entries').every(k=>!('fault' in S2.get(k))),r1.msg);
  }
  return s;
};
