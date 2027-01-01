/* tests/qc-with-v1.test.js: our QC screens and writers with the switch of QC flow v1 ON (js/qc-v1-write.js QCV1_ALL): repairs, the PIN, taking a repair back, asking and closing. Real writers over the
   in-memory Firestore (tests/qc-dye-kit.js). The whole chain with the switch on is in tests/qc-chain.test.js. NOT proved here: the rules for the new entry types (they are not in this repository) and the
   signature of a stamp. */
'use strict';
const {suite}=require('./harness');
const {world,person,stamp,ON,PO,DAY,CLOCK,domkit,J}=require('./qc-dye-kit');
const sleep=n=>new Promise(r=>setTimeout(r,n||25));
const PLAIN={work:{},jobs:[],cutQty:{S:60,M:40},sizes:{S:60,M:40},qty:100,stitch:[]};
module.exports=async function(){
  const s=suite('qc-with-v1');
  const live=S=>S.get('pos/'+PO),ents=(S,t)=>S.colKeys('po_qc_entries').map(k=>Object.assign({id:k.split('/')[1]},S.get(k))).filter(e=>!t||e.type===t);
  const fixOf=(d,o)=>d._classic('back','window.qcResolveRework('+J(PO)+',null,'+J(Object.assign({pin:d.pin&&d.pin()},o.failed&&!o.faults?{type:'fabric'}:{},o))+')',o);
  const open=d=>JSON.parse(d.app.run('JSON.stringify(qcsRepairs(allPOs.find(p=>p.id==='+J(PO)+')).map(g=>[g.more,g.second]))'));
  const repairs=async(po,bucket)=>{   // 60 S counted, 10 of them out for repair
    const S=world(Object.assign({},PLAIN,po)),q=await person(S,'qcteam',{v1:true});await q.lot({S:60,M:40});await q.sync();await q.dispose(PO,'S',{[bucket||'rafu']:10});await q.sync();
    return{S,q,g:live(S).qcDispositions[0].id};
  };

  s.section('a repair: one entry for each outcome');
  {
    const{S,q,g}=await repairs(),n0=live(S).qcEntryCount,c0=S.log.length;
    let r=await fixOf(q,{size:'S',src:g,round:1,fixed:4,failed:2,again:1,faults:[{f:'Hole',n:2},{f:'Open seam',n:1}],opId:'RWR-1797480000000-ab1z'});await q.sync();
    const e=ents(S,'rework'),rows=live(S).qcDispositions.slice(1);
    s.ok('fixed and failed in one save',r.ok,r.msg);
    s.eq('two entries, each with its own outcome and id',J(e.map(x=>[x.id,x.outcome,x.total,x.fault||'']).sort()),J([[PO+'-W-1797480000000-ab10','failed',2,'fabric'],[PO+'-W-1797480000000-ab1z','fixed',4,'']]));
    s.ok('the PO and both entries are ONE write, qcEntryCount one higher: what the rules compare for each entry',live(S).qcEntryCount===n0+1&&S.log.slice(c0).filter(x=>x.paths.includes('pos/'+PO)).length===1&&S.log.slice(c0).some(x=>x.paths.filter(p=>p.startsWith('po_qc_entries/')).length===2&&x.paths.includes('pos/'+PO)));
    s.eq('the rows keep our words, the round and the person',J(rows.map(x=>[x.kind,x.qty,x.round,x.src===g,x.by,x.emp,x.faults||0])),J([['rework_to_barcode',4,1,true,'Haris (QC Team)','EMP-PLACEHOLDER-haris',0],['rework_to_bstock',2,1,true,'Haris (QC Team)','EMP-PLACEHOLDER-haris',[{f:'Hole',n:2},{f:'Open seam',n:1}]]]));
    s.ok('the entry says who and which faults',e.every(x=>x.byName==='Haris (QC Team)'&&/\[emp EMP-PLACEHOLDER-haris\]$/.test(x.note))&&/Hole 2, Open seam 1/.test(e.find(x=>x.outcome==='failed').note));
    s.eq('repair again stays our own line, no entry of its own',J([live(S).qcLog.map(x=>[x.what,x.qty,x.byName]),e.length]),J([[['again',1,'Haris (QC Team)']],2]));
    s.eq('3 may be sent again, 1 is in its last repair',J(open(q)),J([[3,1]]));
    r=await fixOf(q,{size:'S',src:g,round:1,fixed:4,failed:2,again:1,faults:[{f:'Hole',n:2}],opId:'RWR-1797480000000-ab1z'});
    s.ok('the same save again: nothing twice',r.already&&ents(S,'rework').length===2&&live(S).qcDispositions.length===3,r.msg);
    r=await fixOf(q,{size:'S',src:g,round:2,again:1});s.ok('a third repair is refused',!r.ok&&/already repaired twice/.test(r.msg),r.msg);
  }
  {
    const{S,q,g}=await repairs(),p=await person(S,'shahmeer',{v1:true}),k=await person(S,'packing',{v1:true}),o={size:'S',src:g,round:1,fixed:6,opId:undefined},card=d=>d.app.run('qcbRepairCard(allPOs.find(p=>p.id==='+J(PO)+'))');
    for(const[n,x]of[['a result',{fixed:1}],['"repair again"',{again:1}]]){
      let r=await fixOf(k,Object.assign({},o,{fixed:0},x));s.ok('the Packing Team may not save '+n,!r.ok&&/not the Packing Team/.test(r.msg),r.msg);
      r=await fixOf(q,Object.assign({},o,{fixed:0},x,{pin:stamp('qcteam',{employeeId:'EMP-PLACEHOLDER-basit'})}));s.ok('nor a packer on another login, '+n,!r.ok&&ents(S,'rework').length===0&&!(live(S).qcLog||[]).length,r.msg);
    }
    s.ok('and it has no fields for it, the checker has',!/data-qcb="backsave"/.test(card(k))&&/data-qcb="backsave"/.test(card(q)),card(k).slice(0,300));
    const two=await Promise.all([fixOf(q,o),fixOf(p,o)]);
    s.ok('two people at once: 6 of 10 once, the other is told',two.filter(r=>r.ok).length===1&&ents(S,'rework').length===1&&/Only 4 pcs/.test(two.find(r=>!r.ok).msg),J(two.map(r=>r.msg)));
    const a=Object.assign({},o,{fixed:1,failed:1,opId:'RWR-1797480000001-zzzz'}),d=await Promise.all([fixOf(p,a),fixOf(p,a)]);
    s.ok('pressed twice at once: saved once',d.some(r=>r.ok)&&ents(S,'rework').length===3,J(d.map(r=>r.msg)));
    p.offline(true);const r=await fixOf(p,{size:'S',src:g,round:1,fixed:1});s.ok('no internet: refused, nothing waits',!r.ok&&!r.hung&&ents(S,'rework').length===3,r.msg);p.offline(false);
  }
  {
    const{q}=await repairs(),types=JSON.parse(q.app.run('JSON.stringify(QCF_FAULT_TYPES)')),map=JSON.parse(q.app.run('JSON.stringify(QCB_FAULTS.map(x=>[x.f,qcbV1Type([x])]))'));
    s.eq('labels without a fault type of their own: they are asked',J(map.filter(x=>!x[1]).map(x=>x[0])),J(['Zip or button','Label']));
    s.ok('every other label has one of the nine',map.every(x=>!x[1]||types.includes(x[1])));
    s.eq('every type has words',J(JSON.parse(q.app.run('JSON.stringify(Object.keys(QCB_V1_WORDS))')).sort()),J(types.slice().sort()));
    const{S:S2,q:q2,g:g2}=await repairs();await fixOf(q2,{size:'S',src:g2,round:1,failed:1,faults:[{f:'Label',n:1}],type:'count'});await q2.sync();await fixOf(q2,{size:'S',src:g2,round:1,failed:1,faults:[{f:'Zip or button',n:1}]});await q2.sync();
    s.eq('no type of its own: the choice, else other',J(ents(S2,'rework').map(e=>e.fault).sort()),J(['count','other']));
    s.ok('other goes with our words, on the entry and on the row',/other: Zip or button/.test(ents(S2,'rework').find(e=>e.fault==='other').note)&&live(S2).qcDispositions.some(x=>x.fault==='other'&&x.faultText==='Zip or button'),J(ents(S2,'rework')));
    const bare=await fixOf(q2,{size:'S',src:g2,round:1,failed:1,type:'other'});s.ok('other without a word is refused, nothing is saved',!bare.ok&&/write what the fault was/.test(bare.msg)&&ents(S2,'rework').length===2,bare.msg);
    s.eq('too many words: whole labels, as many as fit',J(JSON.parse(q2.app.run('JSON.stringify(qcbV1Fault([{f:"a".repeat(30),n:1},{f:"b".repeat(25),n:1},{f:"c".repeat(9),n:1}]))'))),J({type:'other',text:'a'.repeat(30)+', '+'b'.repeat(25)}));
  }

  s.section('taking a repair back');
  const undo=(d,e,w)=>d.go('window.qcUndoRework('+J(e)+','+J(w||'typed wrong')+','+J(d.pin?{pin:d.pin()}:{})+')');
  {
    const{S,q,g}=await repairs();await fixOf(q,{size:'S',src:g,round:1,fixed:4,again:3});await q.sync();await fixOf(q,{size:'S',src:g,round:2,fixed:1,failed:2,faults:[{f:'Stain',n:2}]});await q.sync();
    s.eq('before',J(open(q)),J([[3,0]]));
    const list=()=>JSON.parse(q.app.run('JSON.stringify(qcbV1Results(allPOs.find(p=>p.id==='+J(PO)+')).map(e=>[e.entry,e.kind,e.round,e.qty]))')),L=list(),of=(k,r)=>L.find(x=>x[1]===k&&x[2]===r)[0];
    s.eq('the screen lists three results',L.length,3);
    s.eq('B-stock waiting, with its fault',J(JSON.parse(q.app.run('JSON.stringify(qcbWaiting(allPOs.find(p=>p.id==='+J(PO)+'),[]).map(w=>[w.size,w.qty,w.faults]))'))),J([['S',2,[{f:'Stain',n:2}]]]));
    let r=await undo(q,of('rework_to_bstock',2));await q.sync();
    s.ok('the two B-stock pieces go back',r.ok,J(r));
    s.eq('into their SECOND repair: they cannot be sent a third time',J(open(q)),J([[3,2]]));
    s.eq('nothing waits for a box, no fault is left behind',q.app.run('JSON.stringify(qcbWaiting(allPOs.find(p=>p.id==='+J(PO)+'),[]))'),'[]');
    r=await undo(q,of('rework_to_barcode',1));await q.sync();s.eq('the first 4 go back to the first repair',J([r.ok,open(q)]),J([true,[[7,2]]]));
    s.eq('the list is shorter',list().length,1);
    r=await undo(q,of('rework_to_barcode',1));s.ok('once only',!r.ok&&/already undone/.test(r.error),J(r));
    r=await undo(q,of('rework_to_barcode',2),'no');s.ok('a reason is needed',!r.ok&&/reason/.test(r.error));
    const p=await person(S,'shahmeer',{v1:true});r=await undo(p,of('rework_to_barcode',2));s.ok('not by somebody else',!r.ok&&/someone else/.test(r.error),J(r));
    const k=await person(S,'packing',{v1:true});r=await undo(k,of('rework_to_barcode',2));s.ok('and not by the Packing Team',!r.ok&&/Packing Team cannot/.test(r.error),J(r));
    const a=await person(S,'afnan',{v1:true});r=await undo(a,of('rework_to_barcode',2));s.ok('a manager may, without a PIN',r.ok,J(r));
    s.eq('an undo entry for each',ents(S,'rework_undo').length,3);
    await q.sync();const st=q.app.run('JSON.stringify([qcInReworkBySize(allPOs.find(p=>p.id==='+J(PO)+')).S,_qcReworkGroups(allPOs.find(p=>p.id==='+J(PO)+'),"S").map(x=>x.open)])');s.eq('all 10 are in repair again, in every count',st,J([10,[10]]));
  }
  {
    const{S,q,g}=await repairs();await fixOf(q,{size:'S',src:g,round:1,failed:2});await q.sync();await q.box(PO,'S',2);await q.sync();
    const r=await undo(q,ents(S,'rework')[0].id);s.ok('boxed B-stock: first out of the box',!r.ok&&/already in B-stock cartons/.test(r.error),J(r));
  }
  {
    const{S,q,g}=await repairs();await fixOf(q,{size:'S',src:g,round:1,fixed:2});await q.sync();await q.dispose(PO,'S',{passed:50});await q.sync();const p=await person(S,'packing',{v1:true});await p.transfer(PO,{S:52});await q.sync();
    const r=await undo(q,ents(S,'rework')[0].id);s.ok('pieces that left for the warehouse stay',!r.ok&&/already on a stock transfer/.test(r.error),J(r));
  }
  {
    const S=world({qcLog:[{id:'A1',what:'after',sizes:{S:30},at:1,by:'x'}],packingReceipts:[{size:'S',qty:80,ts:new Date(CLOCK.t).toISOString()}]}),q=await person(S,'qcteam',{v1:true});await q.dispose(PO,'S',{rafu:4,passed:27});await q.sync();const g=live(S).qcDispositions.find(x=>x.kind==='rafu').id;
    const room=()=>q.app.run('qcsPassRoom(allPOs[0],"S")'),r0=room();let r=await fixOf(q,{size:'S',src:g,round:1,fixed:4});
    s.ok('a dye PO: only what was counted after the dye can pass',!r.ok&&/garment dye/.test(r.msg),r.msg);
    r=await fixOf(q,{size:'S',src:g,round:1,fixed:3,failed:1});await q.sync();const r1=room();r=await undo(q,ents(S,'rework').find(e=>e.outcome==='fixed').id);await q.sync();
    s.eq('taking back 3 fixed gives their room back',J([r0,r1,room(),r.ok]),J([3,0,3,true]));
  }

  s.section('closing');
  const shut=(d,S,o)=>d.go('phQcClose('+J(PO)+','+J(Object.assign({expectedRev:S.get('po_qc_recon/'+PO).rev},d.pin?{pin:d.pin()}:{},o||{}))+')'),plan=d=>JSON.parse(d.app.run('_gppPassState=()=>({ok:true});JSON.stringify((()=>{const po=allPOs.find(p=>p.id==='+J(PO)+'),rc=phQcReconcile(po,__rc,__lt,{lost:0});return qcdClosePlan(rc,session.u,qcdGate(po));})())'));
  const data=(d,S)=>{d.app.ctx.__rc=S.get('po_qc_recon/'+PO);d.app.ctx.__lt=S.colKeys('po_qc_lots').map(k=>S.get(k));};
  for(const[name,m,want]of[['all of them',40,'ready'],['one short, inside the old 2 %',39,'short']]){
    const S=world(PLAIN),P={};for(const u of['qcteam','packing','shahmeer','mustafa','afnan'])P[u]=await person(S,u,{v1:true});
    await P.qcteam.lot({S:60,M:m});for(const d of Object.values(P)){await d.sync();data(d,S);}
    s.eq(name+': the checkers ask, the managers close',J(['qcteam','packing','shahmeer','mustafa','afnan'].map(u=>plan(P[u]).kind)),J(['blocked','blocked',want,want,want]));
    let r=await shut(P.qcteam,S,{reason:'please close',cause:'other'});s.ok(name+': the writer refuses a checker',!r.ok&&r.code==='forbidden',J(r));
    r=await P.qcteam.go('phQcAsk('+J(PO)+','+J({recv:60+m,want:100})+','+J({pin:P.qcteam.pin()})+')');s.ok(name+': a checker asks, by name',r.ok&&live(S).qcAsk.byName==='Haris (QC Team)',J(r));
    for(const d of Object.values(P))await d.sync();
    s.eq(name+': the question reaches the QC manager, the Operations Manager and the owners',J(Object.keys(P).filter(u=>P[u].app.run('phQcAskBells(allPOs,'+J(u)+').length')===1)),J(['shahmeer','mustafa','afnan']));
    if(m===39){r=await shut(P.shahmeer,S);s.ok('short: a reason is needed',!r.ok&&/reason/.test(r.error),J(r));r=await shut(P.shahmeer,S,{reason:'one piece lost'});s.ok('and a cause',!r.ok&&/cause/i.test(r.error),J(r));}
    r=await shut(P.shahmeer,S,m===39?{reason:'one piece lost',cause:'lost_in_line'}:{});
    s.ok(name+': the QC manager closes, the other three are told',r.ok&&J(r.told.sort())===J(['afnan','ammar','mustafa'])&&live(S).currentStage==='completed',J(r).slice(0,300));
  }
  {
    const S=world(Object.assign({},PLAIN,{work:{dye:{vendor:'Febknit'}}})),q=await person(S,'qcteam',{v1:true}),m=await person(S,'shahmeer',{v1:true});await q.lot({S:60,M:40});for(const d of[q,m]){await d.sync();data(d,S);}
    s.eq('a dye PO that did not go to the dyer: our rule first, for both',J([plan(q).kind,plan(m).kind,!!plan(m).drop]),J(['none','ready',true]));
    let r=await shut(m,S);s.ok('the QC manager is stopped by it',!r.ok&&r.code==='job_undone'&&/garment dye/i.test(r.error),J(r));
    const drop=JSON.parse(m.app.run('JSON.stringify(vgpNotDone(allPOs[0],allPasses).map(j=>j.kind))'));
    r=await shut(q,S,{drop,reason:'not needed any more'});s.ok('a checker cannot drop the job',!r.ok&&r.code==='job_undone',J(r));
    r=await shut(m,S,{drop});s.ok('dropping it needs a reason',!r.ok&&/Write why/.test(r.error),J(r));
    r=await shut(m,S,{drop,reason:'sold undyed'});s.ok('with a reason it closes, and the notice says so',r.ok&&S.colKeys('hrm_notifications').some(k=>/Closed without/.test(S.get(k).message)),J(r).slice(0,300));
  }
  // a count that was open before the switch keeps its 2 %, but the checkers only ask there too. m: how many M of 40; want: what the managers see
  const old=async m=>{const S=world(PLAIN),off=await person(S,'haris');await off.lot({S:60,M:m});const P={};for(const u of['haris','faizan','qcteam','shahmeer','mustafa','afnan','ammar']){P[u]=await person(S,u,{v1:true});data(P[u],S);}return{S,P};};
  for(const[name,m,want,words]of[['all',40,'ready','Exact match: 100 of 100'],['99 of 100',39,'ready','99 of 100, 1 short'],['101 of 100',41,'ready','101 of 100, 1 over'],['90 of 100',30,'short','Receiving: 10 still to come']]){
    const{S,P}=await old(m),all=Object.keys(P);
    s.eq('open before the switch, '+name+': 2 % stays, checkers ask, managers close',J([S.get('po_qc_recon/'+PO).tolPct,...all.map(u=>plan(P[u]).kind),!!plan(P.haris).v1]),J([2,'blocked','blocked','blocked',want,want,want,want,true]));
    const q=P.qcteam,rec=S.get('po_qc_recon/'+PO),chip=q.app.run('(()=>{const po=allPOs.find(p=>p.id==='+J(PO)+');return qcdRowOf({id:po.id,group:"open",stage:"qc",po,recon:__rc,rec:phQcReconcile(po,__rc,__lt,{lost:0}),lots:__lt});})()');
    s.ok('its row says "'+words+'" and no tolerance',chip.chip.text===words&&chip.exact===true,J(chip.chip));
    const press=async(d,o)=>{d.app.ctx.__n=0;d.app.ctx.__o=o||{};d.app.run('_qcd.detail='+J(PO)+';_qcdUi.dlg=__o;__real=globalThis.__real||phQcClose;phQcClose=(...a)=>{__n++;return __real(...a);};_qcdDetailData=()=>{const po=allPOs.find(p=>p.id==='+J(PO)+');return{po,recon:__rc,rc:phQcReconcile(po,__rc,__lt,{lost:0}),gate:{}};};_qcdDlgRun=(b,f)=>f();');return[await d.go('qcdCloseSave(null)'),d.app.ctx.__n];};
    for(const u of['haris','faizan','qcteam']){const[r,n]=await press(P[u],{reason:'please close',cause:'other'});s.ok(u+' cannot close it: refused before the writer is called',!r.ok&&r.code==='forbidden'&&n===0,J([r,n]));}
    let r=await q.go('phQcAsk('+J(PO)+','+J({recv:60+m,want:100})+','+J({pin:q.pin()})+')');s.ok('the ask is saved by name',r.ok&&live(S).qcAsk.byName==='Haris (QC Team)',J(r));for(const u of all)await P[u].sync();
    s.eq('and reaches the managers',J(all.filter(u=>P[u].app.run('phQcAskBells(allPOs,'+J(u)+').length')===1)),J(['shahmeer','mustafa','afnan','ammar']));
    const who={40:'mustafa',39:'afnan',41:'ammar',30:'mustafa'}[m];
    for(const u of['shahmeer',who]){const S2=u==='shahmeer'?{S,P}:await old(m),d=S2.P[u];data(d,S2.S);const[x,n]=await press(d,{reason:'ten were lost',cause:'lost_in_line'});s.ok(u+' closes it',x.ok&&n===1&&S2.S.get('po_qc_recon/'+PO).closedBy===u&&live(S2.S).currentStage==='completed',J([x,n]).slice(0,300));}
  }
  {
    const S=world(Object.assign({},PLAIN,{work:{dye:{vendor:'Febknit'}}})),off=await person(S,'haris');await off.lot({S:60,M:40});const m=await person(S,'shahmeer',{v1:true});data(m,S);const drop=JSON.parse(m.app.run('JSON.stringify(vgpNotDone(allPOs[0],allPasses).map(j=>j.kind))'));
    const r=await shut(m,S,{drop,reason:'sold undyed'});s.ok('and he may close an older count without the dye, with a reason',r.ok,J(r).slice(0,300));
    const sh=await person(S,'shahmeer');s.ok('switch off: he may not close short, as today',plan((data(sh,S),sh)).kind!=='short');
  }
  {
    const S=world(PLAIN),h=await person(S,'haris'),sh=await person(S,'shahmeer');await h.lot({S:60,M:39});for(const d of[h,sh]){await d.sync();data(d,S);}
    s.eq('switch off: no PIN, 2 %, QC closes inside it, as today',J([await h.go('qcsPin()')===undefined,S.get('po_qc_recon/'+PO).tolPct,plan(h).kind,plan(sh).kind,h.app.run('qcsPinEl()')]),J([true,2,'ready','ready',null]));
    s.ok('and no entry of the new kind',(await h.dispose(PO,'S',{rafu:2})).ok&&(await h.sync(),await fixOf(h,{size:'S',src:live(S).qcDispositions[0].id,round:1,fixed:1,failed:1})).ok&&!ents(S,'rework').length&&!live(S).qcDispositions.some(x=>x.entry||x.emp));
  }

  s.section('the PIN box');
  {
    const S=world(PLAIN),q=await person(S,'qcteam',{v1:true}),c=q.app.ctx,dom=domkit.install(c),kept={},calls=[];q.app.run('_qcsHeld=null');
    c.localStorage={getItem:k=>k in kept?kept[k]:null,setItem(k,v){kept[k]=String(v);},removeItem(k){delete kept[k];}};c.auth={currentUser:{getIdToken:async()=>'tok'}};
    let answer=null;c.fetch=async(u,o)=>{calls.push([u,JSON.parse(o.body)]);if(answer==='down')throw new Error('net 4321');return{ok:answer.ok===true,status:answer.ok?200:403,json:async()=>answer};};
    const el=id=>c.document.getElementById(id),key=()=>{const e=el('qcs-pin-in');return e;},type=async v=>{key().value=v;dom.click(el('qcs-pin-ok'));await sleep();await sleep();};
    let got='?';const ask=()=>{got='?';q.go('qcsPin()').then(r=>{got=r;});return sleep();};
    await ask();s.eq('the box lists the people of this login',J(dom.all(el('qcs-pin-who'),n=>n.tagName==='OPTION').map(o=>o.textContent)),J(['Haris','Rida','Usman','Shahmeer']));
    el('qcs-pin-who').value='EMP-PLACEHOLDER-haris';
    await type('12');s.ok('too short: not even asked',!calls.length&&/4 to 6 digits/.test(el('qcs-pin-say').textContent));
    answer={ok:false,error:'Wrong PIN.',code:'wrong'};await type('4321');s.ok('a wrong PIN: said, the field is empty, the box stays',got==='?'&&/Wrong PIN/.test(el('qcs-pin-say').textContent)&&key().value==='');
    answer={ok:false,error:'This PIN is locked. Ask the QC manager.',code:'locked'};await type('4321');s.ok('locked: said',/locked/.test(el('qcs-pin-say').textContent));
    answer='down';await type('4321');s.ok('no answer: said, without what was typed',/No connection/.test(el('qcs-pin-say').textContent)&&!/4321/.test(el('qcs-pin').textContent));
    const st=stamp('qcteam');answer={ok:true,stamp:st.stamp,expiresAt:CLOCK.t+300000};await type('4321');
    s.ok('right: the stamp comes back and the box is gone',J(got)===J(st)&&!el('qcs-pin'),J(got));
    s.ok('the function gets verify, the person and the sign-in',calls[0][0]==='/.netlify/functions/qc-pin'&&calls[0][1].action==='verify'&&calls[0][1].idToken==='tok'&&calls[0][1].employeeId===st.employeeId);
    s.ok('the PIN is kept nowhere: not in memory, the device, a notice or the log',![q.app.run('JSON.stringify(_qcsHeld)'),J(kept),J(q.app.state.toasts),q.app.run('JSON.stringify(__act)'),J([...S.docs.values()])].some(t=>/4321/.test(t)));
    const n=calls.length;await ask();s.ok('the next save within its 5 minutes does not ask',J(got)===J(st)&&calls.length===n);
    s.ok('and the page says who is saving',/Saving as Haris/.test(q.app.run('qcsPinEl()').textContent));
    CLOCK.t+=400000;await ask();s.ok('later it asks again',!!el('qcs-pin')&&got==='?');
    dom.click(dom.all(el('qcs-pin'),x=>x.textContent==='Cancel'&&x.tagName==='BUTTON')[0]);await sleep();s.ok('cancel: no stamp',got===null&&!el('qcs-pin'));
    const r=q.go('qcsSave('+J(PO)+',{id:"QF-1",what:"lotdone",have:1,want:2,why:"x"})');await sleep();dom.click(dom.all(el('qcs-pin'),x=>x.textContent==='Cancel'&&x.tagName==='BUTTON')[0]);s.ok('a save without a PIN saves nothing',(await r).code==='pin'&&!live(S).qcLog);
    answer={ok:true,stamp:st.stamp,expiresAt:CLOCK.t+300000};await ask();el('qcs-pin-who').value='EMP-PLACEHOLDER-haris';await type('4321');const before=calls.length;q.app.run('qcsPinForget()');answer={ok:false,error:'x',code:'wrong'};await ask();el('qcs-pin-who').value='EMP-PLACEHOLDER-haris';await type('9999');
    s.ok('"Change": a wrong PIN is refused, also while an older stamp of that person still holds',got==='?'&&calls.length===before+1&&/Wrong PIN/.test(el('qcs-pin-say').textContent));
  }
  {
    const S=world(PLAIN),q=await person(S,'qcteam',{v1:true}),old=stamp('qcteam',{exp:CLOCK.t-1000});
    let r=await q.lot({S:5},null,{pin:old});s.ok('a stamp that ran out is refused',!r.ok&&r.code==='pin'&&!S.colKeys('po_qc_lots').length,J(r));
    r=await q.lot({S:5},null,{pin:stamp('qcteam',{station:'packing'})});s.ok('so is one of another login',!r.ok&&r.code==='pin',J(r));
    const h=await person(S,'haris',{v1:true}),hd=domkit.install(h.app.ctx);
    let own='?';h.go('qcsPin()').then(x=>{own=x;});await sleep();
    s.eq('on his own login Haris is the only name that is offered',J(JSON.parse(h.app.run("JSON.stringify([...document.getElementById('qcs-pin-who').childNodes].map(o=>o.textContent))"))),'["Haris"]');
    h.app.run("_qcsHeld=null");hd.click(hd.all(hd.body,n=>n.tagName==='BUTTON'&&n.textContent==='Cancel')[0]);await sleep();s.ok('closing it gives no stamp',own===null,J(own));
    h.app.run('qcfEmployeeIds=()=>[]');s.ok('a login with nobody on the list is told so and cannot save',await h.go('qcsPin()')===null&&/Nobody on the QC list/.test(h.toast()),h.toast());
  }

  s.section('the sort and the transfer');
  {
    const S=world(PLAIN),q=await person(S,'qcteam',{v1:true}),K=PO+'|S',R=()=>live(S).qcDispositions||[];await q.lot({S:60,M:40});await q.sync();
    let r=await q.dispose(PO,'S',{rafu:2},{fault:undefined});s.ok('a group that did not pass needs a fault type',!r.ok&&!R().length,r.msg);
    q.app.run('_qcbDr().sort['+J(K)+']={rafu:"2",washing:"1",passed:"5"};_qcbDr().f['+J('s|'+K+'|rafu')+']=[{f:"Open seam",n:2}]');
    const ed=b=>q.app.run('_qcbEditorIn('+J('s|'+K+'|')+'+'+J(b)+')');
    s.ok('the screen says the type our label has, and asks where there is none',/Counts as: Stitching/.test(ed('rafu'))&&/What kind of fault is it/.test(ed('washing'))&&/If it is Other, add the fault in words/.test(ed('washing')));
    r=await q.dispose(PO,'S',{rafu:2,washing:1,passed:5},{fault:JSON.parse(q.app.run('JSON.stringify(qcbSortTypes('+J(PO)+',"S"))'))});s.ok('Other with no word: refused, nothing is saved',!r.ok&&/write what the fault was/.test(r.msg)&&!R().length,r.msg);
    q.app.run('_qcbDr().ty['+J('s|'+K+'|washing')+']="fabric"');r=await q.dispose(PO,'S',{rafu:2,washing:1,passed:5});await q.sync();
    s.eq('each row has its type beside our own words',J(R().map(x=>[x.kind,x.qty,x.fault||'',(x.faults||[]).map(f=>f.f+f.n).join()]).sort()),J([['passed',5,'',''],['rafu',2,'stitching','Open seam2'],['washing',1,'fabric','']]));
    s.eq('and the entry too',ents(S,'disp')[0].fault,'mixed');s.eq('the draft is gone',q.app.run('JSON.stringify(_qcbDr().ty)'),'{}');
    const k=await person(S,'packing',{v1:true}),n=()=>S.colKeys('stock_transfers').length;r=await k.transfer(PO,{S:5},{pin:undefined});s.ok('a transfer without a PIN is refused, no number is used',!r.ok&&n()===0,r.msg);
    r=await k.transfer(PO,{S:5});s.ok('with one it names the person',r.ok&&live(S).stockTransfers[0].emp==='EMP-PLACEHOLDER-faizan',J(live(S).stockTransfers));
    const act=(d,f,need)=>d.app.run('_qcPinAct('+J(f)+',{fbKey:"X"},'+need+')'),off=await person(S,'haris');
    s.eq('the buttons ask for the PIN first, only with the switch on and only where it is needed',J([act(k,'bookTransfer',true),act(k,'bookTransfer',false),act(off,'bookTransfer',true)]),J(["window.qcbWithPin('bookTransfer','X')","window.bookTransfer('X')","window.bookTransfer('X')"]));
  }

  s.section('each guard taken out once: a check must fail');
  {
    const mut={'js/qc-steps.js':[["&&isRes(x)&&roundOf(x)===2)","&&isRes(x)&&x.round===2)"]]},S=world(PLAIN),q=await person(S,'qcteam',{v1:true,mut});await q.lot({S:60,M:40});await q.sync();await q.dispose(PO,'S',{rafu:3});await q.sync();const g=live(S).qcDispositions[0].id;
    await fixOf(q,{size:'S',src:g,round:1,again:3});await q.sync();await fixOf(q,{size:'S',src:g,round:2,fixed:3});await q.sync();await undo(q,ents(S,'rework')[0].id);await q.sync();
    s.ok('without the round of a taken-back row a third repair slips in',open(q)[0][0]>0,J(open(q)));
  }
  return s;
};
