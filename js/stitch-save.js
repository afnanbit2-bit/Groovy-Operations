/* js/stitch-save.js: the saves of Stitching. Prefix: stc. Loaded after js/stitch-core.js (the rules), js/ph-write.js and js/po-track.js (_potHold).
   One transaction for each entry: the PO is read fresh, judged again, and `pos/{id}.stitch` gets one more entry. Nothing else on the PO is touched, and no history row is
   written (the live rules let only the managers, Kashif and QC write one): the list is the log.
   An entry gets its id on the device before the first try, so the same entry sent twice is saved once. No internet, or the answer was lost: it waits on this device
   (localStorage, one list for each user) and is sent later through the same transaction. It is never called saved before the server has it.
   Who: phCanStitch (js/ph-data.js). docs/claude/po-flow.md, "Stitching". */

/* ── kept on this device: a JSON value for each user. False: the device keeps nothing ── */
const _stcKeep={wait:{k:'groovy-stc-wait:',raw:null,v:[]},typed:{k:'groovy-stc-typed:',raw:null,v:{}}};
function _stcKept(name){
  const x=_stcKeep[name],raw=(()=>{try{return localStorage.getItem(x.k+_phActor().u);}catch(e){return null;}})();
  if(raw===null)return name==='wait'?[]:{};
  if(raw!==x.raw){x.raw=raw;try{x.v=JSON.parse(raw);}catch(e){x.v=name==='wait'?[]:{};}}
  return x.v;
}
function _stcKeepSet(name,v){try{localStorage.setItem(_stcKeep[name].k+_phActor().u,JSON.stringify(v));return true;}catch(e){return false;}}

/* ── typed and not saved yet: {in:{S:'10'}, out:{..}, bad:{..}} of one lot of one PO ── */
const stcTyped=(id,lot)=>_stcKept('typed')[id+'|'+lot]||{};
function stcType(id,lot,row,q){
  const all=Object.assign({},_stcKept('typed')),k=id+'|'+lot,x=Object.assign({},all[k]);
  if(q)x[row]=q;else delete x[row];
  if(Object.keys(x).length)all[k]=x;else delete all[k];
  _stcKeepSet('typed',all);
}

/* ── entries that wait: [{id (the PO), entry, seen (the last entry the person saw), bad:{key,p}|text, ask}] ── */
const stcWaiting=()=>_stcKept('wait');
const stcDrop=eid=>_stcKeepSet('wait',stcWaiting().filter(x=>x.entry.id!==eid));
/* A PO as this device knows it: with the entries that still wait to be sent. */
function stcView(po){
  const have=new Set(stcLog(po).map(e=>e.id)),w=stcWaiting().filter(x=>x.id===(po.fbKey||po.id)&&!x.bad&&!have.has(x.entry.id)).map(x=>x.entry);
  return w.length?Object.assign({},po,{stitch:stcLog(po).concat(w)}):po;
}
const _stcLast=po=>{const l=stcLog(po);return l.length?l[l.length-1].id:null;};
const _stcNo=(code,key,p)=>_phRefuse(code,phI18nT(key,p,'en'),{key,p:p||{}});

/* One entry into the PO on the server. Never throws: {ok} or {ok:false,code,error,key,p}. */
async function stcSave(id,entry,seen){
  const a=_phActor();
  if(!phCanStitch(a.u))return _phFail('forbidden',phI18nT('stc.no_right',{},'en'),{key:'stc.no_right'});
  if(_phOffline())return _phFail('offline',phI18nT('stc.no_net',{},'en'),{key:'stc.no_net'});
  let po=null;
  try{
    await _phSilent(true,()=>runTransaction(db,async tx=>{
      const ref=doc(db,'pos',id),s=await tx.get(ref);
      po=s.exists()?Object.assign({},s.data(),{fbKey:id}):null;
      const l=stcLog(po),last=l[l.length-1];
      if(l.some(e=>e.id===entry.id))return;                                          // sent before, only the answer was lost
      if((last?last.id:null)!==(seen||null))throw _stcNo('stale','stc.stale',{who:last?last.byName||last.by:'?'});
      const no=stcJudge(po,entry,allPasses);if(no)throw _stcNo(no.code,no.key,no.p);
      po.stitch=(Array.isArray(po.stitch)?po.stitch:[]).concat(entry);
      tx.update(ref,{stitch:po.stitch});
    }));
    _potHold(id,po);
    return{ok:true};
  }catch(e){
    const r=_phFromError(e);if(r.code==='stale')_potHold(id,po);                      // the screen gets the newer entry
    return r;
  }
}
/* What the screen calls. x: {what, lot, sizes, bad, why, extra, undo}. Saves now, or keeps it on this device. {ok}, {ok, kept:true}, or a refusal; code 'ask' wants a yes (extra:true). */
async function stcTell(id,x){
  const a=_phActor(),now=Date.now(),po=allPOs.find(p=>(p.fbKey||p.id)===id),view=po&&stcView(po);
  if(!phCanStitch(a.u))return _phFail('forbidden',phI18nT('stc.no_right',{},'en'),{key:'stc.no_right'});
  const entry=JSON.parse(JSON.stringify(Object.assign({id:now+'-'+_phRand(6,'abcdefghjkmnpqrstuvwxyz23456789')},x,{day:porDay(now),at:now,by:a.u,byName:a.name})));   // JSON: Firestore refuses undefined
  const no=stcJudge(view,entry,allPasses);if(no)return _phFail(no.code,phI18nT(no.key,no.p,'en'),{key:no.key,p:no.p});
  const behind=view!==po,seen=_stcLast(view);
  const r=behind?null:await stcSave(id,entry,seen);
  if(r&&r.code!=='offline'&&r.code!=='failed')return r;
  if(!_stcKeepSet('wait',stcWaiting().concat({id,entry,seen})))return _phFail('offline',phI18nT('stc.no_keep',{},'en'),{key:'stc.no_keep'});
  if(behind)stcSend();else _stcLater();
  return{ok:true,kept:true};
}
/* Sends what waits, in the order it was written. One run at a time; the id makes a second send harmless. What is refused stays in the list with its reason. */
let _stcSending=null,_stcT=0;
function stcSend(){
  if(_stcSending)return _stcSending;
  _stcSending=(async()=>{
    const who=_phActor().u;
    for(let x;(x=stcWaiting().find(y=>!y.bad));){
      const r=await stcSave(x.id,x.entry,x.seen);
      if(_phActor().u!==who||r.code==='offline'||r.code==='failed')break;
      if(r.ok?!stcDrop(x.entry.id):!_stcKeepSet('wait',stcWaiting().map(y=>y.entry.id===x.entry.id?Object.assign({},y,{bad:{key:r.key||'',p:r.p||{},error:r.error},ask:r.code==='ask'}):y)))break;
    }
  })().catch(e=>console.warn('[stitching] sending failed:',e)).then(()=>{_stcSending=null;_stcLater();if(typeof phsSent==='function')phsSent();});
  return _stcSending;
}
/* A refused one, said again by the person who looked at the PO: on top of what is there now. */
function stcAgain(eid){
  const x=stcWaiting().find(y=>y.entry.id===eid),po=x&&allPOs.find(p=>(p.fbKey||p.id)===x.id);if(!po)return Promise.resolve();
  _stcKeepSet('wait',stcWaiting().map(y=>y!==x?y:{id:x.id,entry:x.ask?Object.assign({},x.entry,{extra:true}):x.entry,seen:_stcLast(po)}));
  return stcSend();
}
function _stcLater(){clearTimeout(_stcT);if(stcWaiting().some(x=>!x.bad))_stcT=setTimeout(stcSend,60000);}   // the browser does not always say that the internet is back
if(typeof window!=='undefined'&&typeof window.addEventListener==='function')window.addEventListener('online',()=>{if(stcWaiting().some(x=>!x.bad))stcSend();});
