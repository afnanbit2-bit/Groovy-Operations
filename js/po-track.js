/* js/po-track.js: a person says where a cut PO is ("Where is it now?" on the PO screen, js/por-screens.js). Prefix: pot. Loaded after js/por-core.js, js/po-registry.js and js/ph-write.js.
   One Firestore transaction for each PO: `pos/{id}.moves` gets one more {to, day, at, by, byName}, or {undo, day, at, by, byName} which takes the last word back, and
   pos/{id}/history one row (po_moved). Nothing else on the PO is touched: currentStage, poStatus and stages belong to the QC Department, Kashif's queue and Inventory
   Intel. No entry is ever dropped. The days count from the day it CAME, not from when it was pressed.
   No internet: the word waits on this device (localStorage, one list for each user) and goes through the same transaction, with what the person saw when he said it. If somebody
   said something newer, or QC counted, it is not written over: it stays in the list and the person is asked.
   Who: afnan, ammar, mustafa (poCanCreate), as the live rules allow. docs/claude/po-flow.md, "PO Registry as a tracking hub". */
const POT_MAX=200;

function _potPo(id){return(typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[]).find(p=>p&&(p.fbKey===id||p.id===id))||null;}
function _potLast(po){const l=Array.isArray(po&&po.moves)?po.moves:[];return l.length?l[l.length-1]:null;}   // the last entry of the log, a word or an undo
const _potF=po=>porFull(po,_porIdxNow(),Object.assign({now:Date.now()},_porLibs()));
// What a screen knew when it was drawn: the last entry, and the last time QC counted.
function potSeen(po){const l=_potLast(po);return{at:l?l.at:null,qc:porQc(po).lastMs};}
const _potDayText=d=>_porDayShort(d)||d;
// Why this PO cannot be moved, or ''. Asked for the button, and again on the fresh record inside the transaction.
function potWhyNot(po){
  if(!po)return'This PO is not on file any more.';
  const st=porStageOf(po);
  if(st==='cancelled')return'This PO is cancelled.';
  if(st==='completed'&&porEvents(po).some(e=>e.how==='closed'))return'This PO is finished: QC closed it.';
  if(po.flow===2&&_potF(po).mile.id==='draft')return'Still a draft. Its place can be set after the cut.';
  return'';
}
function potCan(po){return typeof poCanCreateNow==='function'&&poCanCreateNow()&&!potWhyNot(po);}
// The first day a new word may carry: the day it came to its last place.
const potMinDay=f=>f.mile.sinceMs!==null?porDay(f.mile.sinceMs):porDay(f.po.cutAt)||'';

/* ── the writers: never throw, {ok, po?, at?, text?, error?} ── */
// make(po, day of today, f) checks the fresh record and gives {entry, to, day} for the log, {} when it is saved already, or throws.
async function _potWrite(id,now,make){
  const a=_phActor(),t=typeof now==='number'?now:Date.now();
  if(!(typeof poCanCreate==='function'&&poCanCreate(a.u)))return _phFail('forbidden','Only Afnan, Ammar and Mustafa say where a PO is.');
  if(_phOffline())return _phFail('offline','No connection.');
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
  const today=porDay(typeof now==='number'?now:Date.now()),was=seen||{at:null,qc:null};
  if(POR_MOVE_TO.indexOf(to)<0)return _phFail('invalid','Pick a place first.');
  const r=await _potWrite(id,now,(po,a,f)=>{
    const last=_potLast(po),Q=f.qc,min=potMinDay(f);
    if(last&&last.at!==was.at){
      if(last.by===a.u&&last.to===to&&last.day===day)return null;                       // pressed twice, or the answer was lost: it is saved already
      throw _phRefuse('stale',last.undo?`${_potWho(last)} took the last word back.`:`${_potWho(last)} already said ${porMileLabel(last.to)}, ${_potDayText(last.day)}.`);
    }
    if(Q.lastMs!==was.qc)throw _phRefuse('stale',`QC counted pieces${Q.lastMs?' on '+_potDayText(porDay(Q.lastMs)):''}: ${_porQcOf(f)}.`);
    if(f.mile.id===to)throw _phRefuse('stale',`It is at ${porMileLabel(to)} already.`);
    if(porDaysBetween(day,today)===null)throw _phRefuse('invalid','Pick the day it came.');
    if(day>today)throw _phRefuse('invalid','The day cannot be after today.');
    if(min&&day<min)throw _phRefuse('invalid',`It came to ${f.mile.label} on ${_potDayText(min)}. Pick that day or later.`);
    return{entry:{to:to},to:to,day:day};
  });
  if(r.ok)r.text=`${r.po.id} is ${to==='done'?'finished':'at '+porMileLabel(to)}`;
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
  if(r.ok){const m=porFull(r.po,_porIdxNow(),{now:Date.now()}).mile;r.text=`${r.po.id}: taken back. Its place is ${m.label} again`;}
  return r;
}
// The word that Undo takes back, or null: only the last entry of the log.
function potUndoable(po){const l=_potLast(po);return l&&!l.undo&&potCan(po)?l:null;}
function _potHold(id,po){const at=allPOs.findIndex(p=>p&&p.fbKey===id);if(at>=0&&po)allPOs[at]=po;}

/* ── words that wait for the internet: [{n, id, to, day, seen, t (when he said it), bad (why it was not taken)}] ── */
let _potOwn='',_potWaitL=null,_potSending=null;
function potWaiting(){
  const k='groovy-pot-wait:'+_phActor().u;
  if(k!==_potOwn||!_potWaitL){_potOwn=k;try{_potWaitL=JSON.parse(localStorage.getItem(k)||'[]');}catch(e){_potWaitL=[];}if(!Array.isArray(_potWaitL))_potWaitL=[];}
  return _potWaitL;
}
// change(list) on what is on the device now (another window may have written). False: the device keeps nothing.
function _potWaitSet(change){
  _potWaitL=null;const l=change(potWaiting());
  try{localStorage.setItem(_potOwn,JSON.stringify(l));_potWaitL=l;return true;}catch(e){_potWaitL=null;return false;}
}
const potWaitOf=id=>potWaiting().find(x=>x.id===id)||null;
const potDrop=n=>_potWaitSet(l=>l.filter(x=>x.n!==n));
// Save now, or keep it on this device. -> as potSave; {ok, kept: n} when it waits.
async function potTell(id,to,day,seen){
  const old=potWaitOf(id),r=await potSave(id,to,day,seen);
  if(r.ok){if(old)potDrop(old.n);return r;}
  if(r.code!=='offline')return r;
  const n=id+'-'+Date.now()+'-'+_phRand(4,'abcdefghjkmnp');                          // the PO is in it, one word for each PO: two words never share a key
  if(!_potWaitSet(l=>l.filter(x=>x.id!==id).concat({n:n,id:id,to:to,day:day,seen:seen,t:Date.now()})))return _phFail('offline','No internet, and this device could not keep it. Press Save again when the internet is back.');
  _potLater();return{ok:true,kept:n,text:id+': kept on this device, not sent yet'};
}
// Sends what waits, one after the other. One run at a time; the transaction itself makes a second send harmless.
function potSend(){
  if(_potSending)return _potSending;
  _potSending=(async()=>{
    let sent=0,stop=false;const key=(potWaiting(),_potOwn);
    for(const x of potWaiting().filter(x=>!x.bad)){
      const r=await potSave(x.id,x.to,x.day,x.seen);
      if(key!=='groovy-pot-wait:'+_phActor().u||r.code==='offline'||r.code==='failed'){stop=true;break;}
      if(r.ok){sent++;potDrop(x.n);}else _potWaitSet(l=>l.map(y=>y.n===x.n?Object.assign({},y,{bad:r.error}):y));
    }
    return{sent:sent,stop:stop};
  })().catch(e=>{console.warn('[po-track] sending failed:',e);return{sent:0,stop:true};}).then(r=>{_potSending=null;_potLater();if(typeof prsSent==='function')prsSent(r.sent);return r;});
  return _potSending;
}
let _potT=0;
function _potLater(){clearTimeout(_potT);if(potWaiting().some(x=>!x.bad))_potT=setTimeout(potSend,60000);}   // the browser does not always say that the internet is back
if(typeof window!=='undefined'&&typeof window.addEventListener==='function')window.addEventListener('online',()=>{if(potWaiting().some(x=>!x.bad))potSend();});
