/* js/po-track.js: "Where is it now?" A person says where a cut PO is. Prefix: pot. Loaded after js/por-core.js, js/po-registry.js and js/ph-write.js.
   One Firestore transaction for each PO: `pos/{id}.moves` gets one more {to, day, at, by, byName} and pos/{id}/history one row (po_moved). Nothing else on the PO is
   touched: currentStage, poStatus and stages belong to the QC Department, Kashif's queue and Inventory Intel. A wrong word is corrected by saving again; no entry is ever dropped.
   Who: afnan, ammar, mustafa (poCanCreate), as the live rules allow. Look: css/workbench.css. docs/claude/po-flow.md, "PO Registry as a tracking hub". */
const POT_MAX=200;
let _pot=null,_potSaving=false;   // _pot: {ids, seen:{id:at of the last word on the screen}, to, day, msg, fails}

function _potPo(id){return(typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[]).find(p=>p&&(p.fbKey===id||p.id===id))||null;}
function _potLast(po){const l=Array.isArray(po&&po.moves)?po.moves:[];return l.length?l[l.length-1]:null;}
const _potDayText=d=>_porDayShort(d)||d;
// Why this PO cannot be moved, or ''. Asked for the button, and again on the fresh record inside the transaction.
function potWhyNot(po){
  if(!po)return'This PO is not on file any more.';
  const st=porStageOf(po);
  if(st==='cancelled')return'This PO is cancelled.';
  if(st==='completed')return'This PO is finished: QC closed it.';
  if(po.flow===2&&!(po.cutAt||(po.stages&&po.stages.cutting&&po.stages.cutting.done)))return'This PO is not cut yet. It can be moved after the cut.';
  return'';
}
function potCan(po){return typeof poCanCreateNow==='function'&&poCanCreateNow()&&!potWhyNot(po);}
const _potCutDay=po=>porDay(po&&po.cutAt)||'';
const _potFirstDay=pos=>pos.map(_potCutDay).sort()[0]||'';   // several POs: the earliest cut day. The writer holds each PO to its own and says so

/* ── the writer: never throws, {ok, po?, error?} ── */
async function potSave(id,to,day,seen,now){
  const a=_phActor(),t=typeof now==='number'?now:Date.now(),today=porDay(t),name=porMileLabel(to);
  if(!(typeof poCanCreate==='function'&&poCanCreate(a.u)))return _phFail('forbidden','Only Afnan, Ammar and Mustafa say where a PO is.');
  if(POR_MOVE_TO.indexOf(to)<0)return _phFail('invalid','Pick a place first.');
  if(porDaysBetween(day,today)===null)return _phFail('invalid','Pick a day.');
  if(day>today)return _phFail('invalid','The day cannot be after today.');
  if(_phOffline())return _phFail('offline','No connection. Nothing was saved. Your choice stays here: press Save again when the internet is back.');
  let po=null;
  try{
    await _phSilent(true,()=>runTransaction(db,async tx=>{
      const ref=doc(db,'pos',id),s=await tx.get(ref);
      po=s.exists()?Object.assign({},s.data(),{fbKey:id}):null;
      const no=potWhyNot(po);if(no)throw _phRefuse('refused',no);
      const moves=Array.isArray(po.moves)?po.moves:[],last=_potLast(po),cut=_potCutDay(po);
      if(last&&last.at!==(seen||null)){
        if(last.by===a.u&&last.to===to&&last.day===day)return;                         // pressed twice, or the answer was lost: it is saved already
        throw _phRefuse('stale',`${last.byName||last.by} already said ${porMileLabel(last.to)}, ${_potDayText(last.day)}. Look again, then save if it is still right.`);
      }
      if(cut&&day<cut)throw _phRefuse('invalid',`It was cut on ${_potDayText(cut)}. Pick that day or later.`);
      if(moves.length>=POT_MAX)throw _phRefuse('refused','This PO was moved '+POT_MAX+' times. Tell Afnan.');
      const from=porFull(po,porIndex({}),{now:t}).mile.id,ev=porEvents(po);
      const m={to:to,day:day,at:Math.max(t,ev.length?ev[ev.length-1].at+1:0),by:a.u,byName:a.name};   // always after what is on the PO, also when this clock is behind
      const h=phBuildHistoryRow({type:'po_moved',from:from,to:to,data:{day:day}},{u:a.u,name:a.name,now:t});
      if(h.error)throw _phRefuse('invalid',h.error);
      po=Object.assign({},po,{moves:moves.concat(m)});
      tx.update(ref,{moves:po.moves});
      tx.set(doc(db,'pos',id,'history',h.id),h.data);
    }));
    _potHold(id,po);if(typeof phHistoryForget==='function')phHistoryForget(id);
    return{ok:true,po:po,text:`${po.id} is at ${name}`};
  }catch(e){
    const r=_phFromError(e);if(r.code==='stale')_potHold(id,po);                       // the screen gets the newer word
    return r;
  }
}
function _potHold(id,po){const at=allPOs.findIndex(p=>p&&p.fbKey===id);if(at>=0&&po)allPOs[at]=po;}

/* ── the panel ── */
function potOpen(ids){
  const list=[].concat(ids).filter(id=>potCan(_potPo(id)));if(!list.length)return false;
  _pot={ids:list,seen:{},to:'',day:porDay(Date.now()),msg:'',fails:{}};
  list.forEach(id=>{const l=_potLast(_potPo(id));_pot.seen[id]=l?l.at:null;});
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
  if(b.dataset.to){_pot.to=b.dataset.to;_pot.msg='';}
  else if(b.dataset.day)_pot.day=b.dataset.day;
  else if(b.id==='pot-x')return _potClose();
  else if(b.id==='pot-save')return _potGo();
  _potDraw();
}
function _potDraw(){
  const d=document.querySelector('#pot dialog');if(!d||!_pot)return;
  const E=_porEsc,P=_pot,pos=P.ids.map(_potPo),one=pos.length===1?porFull(pos[0],_porIdxNow(),{now:Date.now()}):null;
  const today=porDay(Date.now()),yest=porDay(Date.now()-86400000),min=_potFirstDay(pos),other=P.day!==today&&P.day!==yest;
  const focus=document.activeElement&&d.contains(document.activeElement)?document.activeElement.id:'',fails=Object.keys(P.fails);
  d.innerHTML=`<div><h2 id="pot-t">${one?`Where is ${E(one.id)} now?`:`Where are these ${pos.length} POs now?`}</h2>
    <p class="wb-mute">${one?`${E(one.name)}. On the list now: ${E(one.mile.label)}${one.mile.sinceMs?', since '+E(_potDayText(porDay(one.mile.sinceMs))):''}${one.mile.how==='move'&&one.mile.by?', told by '+E(one.mile.by):''}.`:E(pos.map(p=>p.id).join(', '))}</p></div>
  <div class="pot-to" role="group" aria-label="Place">${POR_MOVE_TO.map(id=>`<button type="button" id="pot-${id}" data-to="${id}" class="wb-btn wb-press" aria-pressed="${P.to===id}">${porMileLabel(id)}</button>`).join('')}</div>
  ${P.to==='qc'?'<p class="wb-note">This only says where it is. QC still counts the pieces in the QC Department.</p>':P.to==='done'?'<p class="wb-note">Finished takes it off the Live list. You find it under Old POs.</p>':''}
  <div><span class="wb-lab">Since which day?</span><div class="pot-day" role="group" aria-label="Day">
    <button type="button" id="pot-d0" data-day="${today}" class="wb-btn wb-press" aria-pressed="${P.day===today}">Today</button>
    <button type="button" id="pot-d1" data-day="${yest}" class="wb-btn wb-press" aria-pressed="${P.day===yest}"${min&&yest<min?' disabled':''}>Yesterday</button>
    <input id="pot-date" class="wb-in" type="date" aria-label="Another day" max="${today}"${min?` min="${min}"`:''} value="${other?E(P.day):''}"></div></div>
  <div role="alert">${P.msg?`<p class="wb-err">${E(P.msg)}</p>`:''}${fails.length?`<ul class="wb-err">${fails.map(id=>`<li>${E(id)}: ${E(P.fails[id])}</li>`).join('')}</ul>`:''}</div>
  <div class="wb-row"><button type="button" id="pot-save" class="wb-btn key wb-press wb-busy" aria-busy="${_potSaving}"${P.to&&!_potSaving?'':' disabled'}><span>${P.to?'Save: '+porMileLabel(P.to):'Pick a place'}</span></button><button type="button" id="pot-x" class="wb-btn wb-press"${_potSaving?' disabled':''}>Close</button></div>`;
  const f=focus&&document.getElementById(focus);if(f)f.focus();
}
async function _potGo(){
  if(_potSaving||!_pot||!_pot.to)return;
  const P=_pot,ok=[];_potSaving=true;P.msg='';P.fails={};_potDraw();
  for(const id of P.ids){
    const r=await potSave(id,P.to,P.day,P.seen[id]);
    if(r.ok)ok.push(r.text);
    else{P.fails[id]=r.error;const l=_potLast(_potPo(id));P.seen[id]=l?l.at:null;}   // the newer word is on the panel now: a second Save is meant
  }
  _potSaving=false;
  if(ok.length)showToast(ok.length===1?ok[0]:ok.length+' POs are at '+porMileLabel(P.to));
  P.ids=P.ids.filter(id=>P.fails[id]);
  if(P.ids.length){if(P.ids.length===1){P.msg=P.fails[P.ids[0]];P.fails={};}_potDraw();}else _potClose();
  porAfterMove();
}
