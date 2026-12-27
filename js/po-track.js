/* js/po-track.js: "Where is it now?" A person says where a cut PO is. Prefix: pot. Loaded after js/por-core.js, js/po-registry.js and js/ph-write.js.
   One Firestore transaction for each PO: `pos/{id}.moves` gets one more {to, day, at, by, byName}, or {undo, day, at, by, byName} which takes the last word back, and
   pos/{id}/history one row (po_moved). Nothing else on the PO is touched: currentStage, poStatus and stages belong to the QC Department, Kashif's queue and Inventory
   Intel. No entry is ever dropped. The days count from when it CAME, not from when it was pressed: the same place again keeps its first day.
   Who: afnan, ammar, mustafa (poCanCreate), as the live rules allow. Look: css/workbench.css. docs/claude/po-flow.md, "PO Registry as a tracking hub". */
const POT_MAX=200;
let _pot=null,_potSaving=false;   // _pot: {ids, seen:{id:potSeen()}, to, day ('' = not picked), msg, fails, ask (ms: "Finished anyway?" was asked)}

function _potPo(id){return(typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[]).find(p=>p&&(p.fbKey===id||p.id===id))||null;}
function _potLast(po){const l=Array.isArray(po&&po.moves)?po.moves:[];return l.length?l[l.length-1]:null;}   // the last entry of the log, a word or an undo
const _potF=po=>porFull(po,_porIdxNow(),{now:Date.now(),lib:_porLib()});
// What a screen knew when it was drawn: the last entry, and if QC had the whole cut.
function potSeen(po){const l=_potLast(po);return{at:l?l.at:null,qc:porQc(po).whole};}
const _potDayText=d=>_porDayShort(d)||d;
// Why this PO cannot be moved, or ''. Asked for the button, and again on the fresh record inside the transaction.
function potWhyNot(po){
  if(!po)return'This PO is not on file any more.';
  const st=porStageOf(po);
  if(st==='cancelled')return'This PO is cancelled.';
  if(st==='completed'&&porEvents(po).some(e=>e.how==='closed'))return'This PO is finished: QC closed it.';
  if(po.flow===2&&!(po.cutAt||(po.stages&&po.stages.cutting&&po.stages.cutting.done)))return'This PO is not cut yet. It can be moved after the cut.';
  return'';
}
function potCan(po){return typeof poCanCreateNow==='function'&&poCanCreateNow()&&!potWhyNot(po);}
const _potCutDay=po=>porDay(po&&po.cutAt)||'';
const _potFirstDay=pos=>pos.map(_potCutDay).sort()[0]||'';   // several POs: the earliest cut day. The writer holds each PO to its own and says so

/* ── the writers: never throw, {ok, po?, at?, text?, error?} ── */
// make(po, day of today, f) checks the fresh record and gives {entry, to, day} for the log, {} when it is saved already, or throws.
async function _potWrite(id,now,make){
  const a=_phActor(),t=typeof now==='number'?now:Date.now();
  if(!(typeof poCanCreate==='function'&&poCanCreate(a.u)))return _phFail('forbidden','Only Afnan, Ammar and Mustafa say where a PO is.');
  if(_phOffline())return _phFail('offline','No connection. Nothing was saved. Your choice stays here: press Save again when the internet is back.');
  let po=null,at=null;
  try{
    await _phSilent(true,()=>runTransaction(db,async tx=>{
      const ref=doc(db,'pos',id),s=await tx.get(ref);
      po=s.exists()?Object.assign({},s.data(),{fbKey:id}):null;at=null;
      const no=potWhyNot(po);if(no)throw _phRefuse('refused',no);
      const f=porFull(po,_porIdxNow(),{now:t}),w=make(po,a,f),moves=Array.isArray(po.moves)?po.moves:[];if(!w)return;
      if(moves.length>=POT_MAX)throw _phRefuse('refused','This PO was moved '+POT_MAX+' times. Tell Afnan.');
      at=Math.max(t,moves.concat(porEvents(po,f.qc,f.out)).reduce((m,e)=>isFinite(e.at)?Math.max(m,e.at+1):m,0));   // always after what is on the PO, also when this clock is behind
      po=Object.assign({},po,{moves:moves.concat(Object.assign(w.entry,{day:w.day,at:at,by:a.u,byName:a.name}))});
      const h=phBuildHistoryRow({type:'po_moved',from:f.mile.id,to:w.to||porFull(po,_porIdxNow(),{now:t}).mile.id,data:Object.assign({day:w.day},w.entry.undo?{undo:w.entry.undo}:{})},{u:a.u,name:a.name,now:t});
      if(h.error)throw _phRefuse('invalid',h.error);
      tx.update(ref,{moves:po.moves});
      tx.set(doc(db,'pos',id,'history',h.id),h.data);
    }));
    _potHold(id,po);if(typeof phHistoryForget==='function')phHistoryForget(id);
    return{ok:true,po:po,at:at};
  }catch(e){
    const r=_phFromError(e);if(r.code==='stale')_potHold(id,po);                       // the screen gets the newer word
    return r;
  }
}
const _potWho=e=>e.byName||e.by;
async function potSave(id,to,day,seen,now){
  const today=porDay(typeof now==='number'?now:Date.now()),was=seen||{at:null,qc:false};
  if(POR_MOVE_TO.indexOf(to)<0)return _phFail('invalid','Pick a place first.');
  const r=await _potWrite(id,now,(po,a,f)=>{
    const last=_potLast(po),cut=_potCutDay(po),Q=f.qc,same=f.mile.id===to&&f.mile.sinceMs!==null,d=same?porDay(f.mile.sinceMs):day;   // still there: its first day stays
    if(last&&last.at!==was.at){
      if(last.by===a.u&&last.to===to&&last.day===d)return null;                         // pressed twice, or the answer was lost: it is saved already
      throw _phRefuse('stale',last.undo?`${_potWho(last)} took the last word back. Look again, then save if it is still right.`:`${_potWho(last)} already said ${porMileLabel(last.to)}, ${_potDayText(last.day)}. Look again, then save if it is still right.`);
    }
    const full=porDay(Q.fullMs!==null?Q.fullMs:Q.closedMs);
    if(Q.whole&&!was.qc)throw _phRefuse('stale',`QC has counted all of it (${Q.rec}${Q.cut!==null?' of '+Q.cut:''}${full?', '+_potDayText(full):''}). Look again, then save if it is still right.`);   // a part batch does not block
    if(same)return{entry:{to:to},to:to,day:d};
    if(porDaysBetween(day,today)===null)throw _phRefuse('invalid','Pick the day it came.');
    if(day>today)throw _phRefuse('invalid','The day cannot be after today.');
    if(cut&&day<cut)throw _phRefuse('invalid',`It was cut on ${_potDayText(cut)}. Pick that day or later.`);
    if(Q.whole&&to!=='qc'&&full&&day<full)throw _phRefuse('invalid',`QC had all of it on ${_potDayText(full)}. Pick that day or later.`);
    return{entry:{to:to},to:to,day:day};
  });
  if(r.ok)r.text=`${r.po.id} is at ${porMileLabel(to)}`;
  return r;
}
// Takes the last word back: the old place and its days return. at: the word on the screen.
async function potUndo(id,at,now){
  const r=await _potWrite(id,now,(po,a)=>{
    const last=_potLast(po);
    if(last&&last.undo===at)return null;                                                // taken back already
    if(!last||last.at!==at||last.undo)throw _phRefuse('stale',last?`${_potWho(last)} ${last.undo?'took a word back':'said '+porMileLabel(last.to)} after that. Nothing was undone.`:'There is no word to take back.');
    return{entry:{undo:at},day:porDay(typeof now==='number'?now:Date.now())};
  });
  if(r.ok){const m=porFull(r.po,_porIdxNow(),{now:Date.now()}).mile;r.text=`${r.po.id}: taken back. It is ${m.id==='cut'?'cut, place not told':'at '+m.label} again`;}
  return r;
}
// The word that Undo takes back, or null: only the last entry of the log.
function potUndoable(po){const l=_potLast(po);return l&&!l.undo&&potCan(po)?l:null;}
function _potHold(id,po){const at=allPOs.findIndex(p=>p&&p.fbKey===id);if(at>=0&&po)allPOs[at]=po;}

/* ── the panel ── */
const _potKnown=f=>porDay(Math.max(f.mile.sinceMs||0,f.mile.seen?f.mile.seen.ms:0)||null);   // the last day somebody knew where it was
function _potNew(list){
  const today=porDay(Date.now()),late=list.some(id=>{const n=porDaysBetween(_potKnown(_potF(_potPo(id))),today);return n===null||n>=2;});
  const P={ids:list,seen:{},to:'',day:late?'':today,msg:'',fails:{},ask:0};            // late news: nobody picks the day for him, or it would count from today
  list.forEach(id=>{P.seen[id]=potSeen(_potPo(id));});
  return P;
}
function potOpen(ids){
  const list=[].concat(ids).filter(id=>potCan(_potPo(id)));if(!list.length)return false;
  _pot=_potNew(list);
  let host=document.getElementById('pot');
  if(!host){host=document.createElement('div');host.id='pot';host.className='wb';document.body.appendChild(host);}
  host.innerHTML='<dialog class="wb-modal pot" aria-labelledby="pot-t"></dialog>';
  const d=host.firstChild;
  d.addEventListener('click',e=>{if(e.target===d){_potClose();return;}const b=e.target.closest('button');if(b)_potClick(b);});
  d.addEventListener('change',e=>{if(e.target.id==='pot-date'&&e.target.value){_pot.day=e.target.value;_potDraw();}});
  d.addEventListener('cancel',e=>{if(_potSaving)e.preventDefault();});
  _potDraw();d.showModal();return true;
}
function _potClose(){if(_potSaving)return;const d=document.querySelector('#pot dialog');if(d)d.close();_pot=null;}
function _potClick(b){
  if(b.dataset.to){_pot.to=b.dataset.to;_pot.msg='';_pot.ask=0;}
  else if(b.dataset.day)_pot.day=b.dataset.day;
  else if(b.id==='pot-x')return _potClose();
  else if(b.id==='pot-save')return _potGo();
  _potDraw();
}
const _potSame=(f,to)=>f.mile.id===to&&f.mile.sinceMs!==null;
// Finished with pieces nobody counted: what is missing, in words, or ''.
function _potLack(F){
  const l=F.map(f=>{const all=f.qc.cut!==null?f.qc.cut:f.ordered||0,n=all-Math.max(0,f.qc.rec);return n>0?{f:f,n:n,all:all}:null;}).filter(Boolean);
  if(!l.length)return'';
  return(F.length===1?`QC has counted ${Math.max(0,l[0].f.qc.rec)} of ${l[0].all}. ${_porCount(l[0].n,'piece')} not counted.`:'Not counted by QC: '+l.map(x=>`${x.f.id} ${x.n} of ${x.all}`).join(', ')+'.')+' Finished anyway?';
}
function _potDraw(){
  const d=document.querySelector('#pot dialog');if(!d||!_pot)return;
  const E=_porEsc,P=_pot,pos=P.ids.map(_potPo),F=pos.map(_potF),one=F.length===1?F[0]:null,same=P.to?F.filter(f=>_potSame(f,P.to)):[],still=!!P.to&&same.length===F.length;
  const today=porDay(Date.now()),yest=porDay(Date.now()-86400000),min=_potFirstDay(pos),other=P.day&&P.day!==today&&P.day!==yest,ready=P.to&&(still||P.day);
  const focus=document.activeElement&&d.contains(document.activeElement)?document.activeElement.id:'',fails=Object.keys(P.fails),nx=one&&one.next;
  const hint=id=>one&&_potSame(one,id)?'here since '+_potDayText(porDay(one.mile.sinceMs)):nx&&nx.id===id?'next'+(nx.sure?'':'?'):'';
  d.innerHTML=`<div><h2 id="pot-t">${one?`Where is ${E(one.id)} now?`:`Where are these ${pos.length} POs now?`}</h2>
    <p class="wb-mute">${one?`${E(one.name)}. On the list now: ${E(one.mile.label)}${one.mile.sinceMs?', since '+E(_potDayText(porDay(one.mile.sinceMs))):''}${one.mile.how==='move'&&one.mile.by?', told by '+E(one.mile.by):one.vendor?', '+E(_porVendorText(one)):''}.`:E(pos.map(p=>p.id).join(', '))}</p></div>
  <div class="pot-to" role="group" aria-label="Place">${POR_MOVE_TO.map(id=>`<button type="button" id="pot-${id}" data-to="${id}" class="wb-btn wb-press" aria-pressed="${P.to===id}"><span>${porMileLabel(id)}${hint(id)?`<small>${E(hint(id))}</small>`:''}</span></button>`).join('')}</div>
  ${still?`<p class="wb-note">Still there. The days go on from ${one?E(_potDayText(porDay(one.mile.sinceMs))):'the first day of each'}.</p>`:same.length?`<p class="wb-note">${E(same.map(f=>f.id).join(', '))}: there already, the days go on.</p>`:''}
  ${P.to==='qc'&&!still?'<p class="wb-note">This only says where it is. QC still counts the pieces in the QC Department.</p>':P.to==='done'?'<p class="wb-note">Finished takes it off the Live list. You find it under Old POs.</p>':''}
  ${still?'':`<div><span class="wb-lab">When did it come?</span><div class="pot-day" role="group" aria-label="Day">
    <button type="button" id="pot-d0" data-day="${today}" class="wb-btn wb-press" aria-pressed="${P.day===today}">Today</button>
    <button type="button" id="pot-d1" data-day="${yest}" class="wb-btn wb-press" aria-pressed="${P.day===yest}"${min&&yest<min?' disabled':''}>Yesterday</button>
    <input id="pot-date" class="wb-in" type="date" aria-label="Another day" max="${today}"${min?` min="${min}"`:''} value="${other?E(P.day):''}"></div></div>`}
  <div role="alert">${P.msg?`<p class="wb-err">${E(P.msg)}</p>`:''}${fails.length?`<ul class="wb-err">${fails.map(id=>`<li>${E(id)}: ${E(P.fails[id])}</li>`).join('')}</ul>`:''}</div>
  <div class="wb-row"><button type="button" id="pot-save" class="wb-btn key wb-press wb-busy" aria-busy="${_potSaving}"${ready&&!_potSaving?'':' disabled'}><span>${!P.to?'Pick a place':!ready?'Pick the day it came':P.ask?'Finished anyway':still?'Save: still at '+porMileLabel(P.to):'Save: '+porMileLabel(P.to)}</span></button><button type="button" id="pot-x" class="wb-btn wb-press"${_potSaving?' disabled':''}>Close</button></div>`;
  const f=focus&&document.getElementById(focus);if(f)f.focus();
}
async function _potGo(){
  if(_potSaving||!_pot||!_pot.to)return;
  const P=_pot,ok=[];
  if(P.to==='done'){
    const lack=_potLack(P.ids.map(id=>_potF(_potPo(id))));
    if(lack&&!P.ask){P.ask=Date.now();P.msg=lack;_potDraw();return;}
    if(lack&&Date.now()-P.ask<500)return;                                              // the same double press is no answer
  }
  _potSaving=true;P.msg='';P.fails={};_potDraw();
  for(const id of P.ids){
    const r=await potSave(id,P.to,P.day,P.seen[id]);
    if(r.ok)ok.push({id:id,at:r.at,text:r.text});
    else{P.fails[id]=r.error;P.seen[id]=potSeen(_potPo(id));}                          // the newer word is on the panel now: a second Save is meant
  }
  _potSaving=false;
  if(ok.length)potSaid(ok.length===1?ok[0].text:ok.length+' POs are at '+porMileLabel(P.to),ok.filter(x=>x.at));
  P.ids=P.ids.filter(id=>P.fails[id]);
  if(P.ids.length){if(P.ids.length===1){P.msg=P.fails[P.ids[0]];P.fails={};}_potDraw();}else _potClose();
  porAfterMove();
}

/* ── the message after a save, with Undo ── */
let _potSaidT=0,_potBack=[];
function potSaid(text,undo){
  let b=document.getElementById('pot-said');
  if(!b){b=document.createElement('div');b.id='pot-said';b.className='wb';b.setAttribute('role','status');document.body.appendChild(b);}
  _potBack=undo||[];clearTimeout(_potSaidT);
  b.innerHTML=`<div class="por-pick"><b>${_porEsc(text)}</b>${_potBack.length?'<button type="button" class="wb-btn wb-press" onclick="window.potTakeBack()">Undo</button>':''}</div>`;
  _potSaidT=setTimeout(()=>{b.innerHTML='';_potBack=[];},_potBack.length?12000:5000);
}
async function _potUndoAll(list){
  if(_potSaving||!list.length)return;
  _potSaving=true;potSaid('Taking it back');const R=[];
  for(const x of list)R.push(Object.assign(await potUndo(x.id,x.at),{id:x.id}));
  _potSaving=false;
  const bad=R.filter(r=>!r.ok),good=R.filter(r=>r.ok);
  if(bad.length)showToast(bad.map(r=>r.id+': '+r.error).join(' '),true);
  potSaid(good.length===1?good[0].text:good.length?good.length+' words taken back':'Nothing was taken back');porAfterMove();
}
if(typeof window!=='undefined'){
  window.potTakeBack=()=>_potUndoAll(_potBack);
  window.potUndoLast=function(fb){const w=potUndoable(_potPo(fb));if(w)_potUndoAll([{id:fb,at:w.at}]);};
}
