/* js/stitch-save.js: the saves of Stitching. Prefix: stc. Loaded after js/stitch-core.js (the rules), js/ph-write.js and js/po-track.js (_potHold).
   One transaction for each entry: the PO is read fresh, judged again, and `pos/{id}.stitch` gets one more entry. Nothing else on the PO is touched, and no history row is
   written (the live rules let only the managers, Kashif and QC write one): the list is the log.
   An entry gets its id on the device and is put in the list of this device (localStorage, one list for each user) BEFORE the first try, and leaves it when the server has it or the person
   saw why not. So an answer that never came, a closed page or a second send never counts it twice. No internet: it waits there and is sent later. The entries of one PO go in their order; one that
   was refused holds back only that PO. A receipt of a PO with outside jobs is not judged before the gate passes are read. Nothing is called saved before the server has it.
   Who: phCanStitch (js/ph-data.js). docs/claude/po-flow.md, "Stitching". */

/* ── kept on this device: a JSON value for each user. False: the device keeps nothing ── */
const _stcKeep={wait:{k:'groovy-stc-wait:',raw:null,v:[]},typed:{k:'groovy-stc-typed:',raw:null,v:{}}},_stcHere={};   // _stcHere: what is typed, by user, when the device keeps nothing: it stays as long as the page is open
function _stcKept(name){
  if(name==='typed'&&_stcHere[_phActor().u])return _stcHere[_phActor().u];
  const x=_stcKeep[name],raw=(()=>{try{return localStorage.getItem(x.k+_phActor().u);}catch(e){return null;}})();
  if(raw===null)return name==='wait'?[]:{};
  if(raw!==x.raw){x.raw=raw;try{x.v=JSON.parse(raw);}catch(e){x.v=name==='wait'?[]:{};}}
  return x.v;
}
function _stcKeepSet(name,v){try{localStorage.setItem(_stcKeep[name].k+_phActor().u,JSON.stringify(v));return true;}catch(e){return false;}}

/* ── typed and not saved yet: {in:{S:'10'}, made, bad, out, obad} of one lot of one PO, only the sizes somebody touched ── */
const stcTyped=(id,lot)=>_stcKept('typed')[id+'|'+lot]||{};
function stcType(id,lot,row,q){
  const all=Object.assign({},_stcKept('typed')),k=id+'|'+lot,x=Object.assign({},all[k]);
  if(!q&&!x[row])return;
  if(q)x[row]=q;else delete x[row];
  if(Object.keys(x).length)all[k]=x;else delete all[k];
  _stcHere[_phActor().u]=_stcKeepSet('typed',all)?null:all;
}

/* ── entries that wait: [{id (the PO), entry, seen (the last entry the person saw), bad:{code,key,p,error} (why it was refused)}] ── */
const stcWaiting=()=>_stcKept('wait');
const stcDrop=eid=>_stcKeepSet('wait',stcWaiting().filter(x=>x.entry.id!==eid));
// The refused entry of a PO: what was written after it waits until somebody decides.
const stcStuck=id=>stcWaiting().find(x=>x.id===id&&x.bad);
/* A PO as this device knows it: with the entries that still wait to be sent. */
function stcView(po){
  const id=po.fbKey||po.id,have=new Set(stcLog(po).map(e=>e.id)),w=stcStuck(id)?[]:stcWaiting().filter(x=>x.id===id&&!have.has(x.entry.id)).map(x=>x.entry);
  return w.length?Object.assign({},po,{stitch:stcLog(po).concat(w)}):po;
}

/* ── the gate passes a receipt is judged by ── */
const stcPassesOk=()=>_posLoadAt!==null&&!(_posLoadFailed||[]).includes('gatepasses');
const stcBlind=po=>!stcPassesOk()&&vgpJobs(po).length>0;
/* The passes of one PO again, with those typed by hand that it names. False: they could not be read. */
async function stcPassesNow(po){
  if(!po||!stcPassesOk()||!vgpJobs(po).length)return false;
  try{
    await porPassesAgain([po.id]);
    for(const n of Object.values(po.jobsBefore||{}).map(b=>b&&b.pass).filter(n=>n&&!allPasses.some(g=>g.id===n&&g.poId===po.id))){
      const s=await getDoc(doc(db,'gatepasses',n));if(s.metadata&&s.metadata.fromCache)return false;
      if(s.exists())allPasses=allPasses.filter(g=>g.id!==n).concat(s.data()).sort((x,y)=>(y.ts||0)-(x.ts||0));
    }
    return true;
  }catch(e){return false;}
}
/* stcJudge with the passes of this page. While they are not read nobody is asked about "more than was sent here". */
const _stcJudge=(po,e)=>stcJudge(po,stcBlind(po)?Object.assign({},e,{extra:true}):e,allPasses);

const _stcLast=po=>{const l=stcLog(po);return l.length?l[l.length-1].id:null;};
const _stcNo=(code,key,p)=>_phRefuse(code,phI18nT(key,p,'en'),{key,p:p||{}});

/* One entry into the PO on the server. Never throws: {ok} or {ok:false,code,error,key,p}. code 'offline': the connection is lost; 'passes': the gate passes are not read yet. */
async function stcSave(id,entry,seen){
  const a=_phActor();
  if(!phCanStitch(a.u))return _phFail('forbidden',phI18nT('stc.no_right',{},'en'),{key:'stc.no_right'});
  if(_phOffline())return _phFail('offline',phI18nT('stc.no_net',{},'en'),{key:'stc.no_net'});
  const r=await _stcTry(id,entry,seen);
  return r.code==='ask'&&await stcPassesNow(allPOs.find(p=>(p.fbKey||p.id)===id))?_stcTry(id,entry,seen):r;      // a vendor's return may be newer than this page
}
async function _stcTry(id,entry,seen){
  let po=null;
  try{
    await _phSilent(true,()=>runTransaction(db,async tx=>{
      const ref=doc(db,'pos',id),s=await tx.get(ref);
      po=s.exists()?Object.assign({},s.data(),{fbKey:id}):null;
      const l=stcLog(po),last=l[l.length-1];
      if(l.some(e=>e.id===entry.id))return;                                          // sent before, only the answer was lost
      if((last?last.id:null)!==(seen||null))throw _stcNo('stale','stc.stale',{who:last?last.byName||last.by:'?'});
      const no=_stcJudge(po,entry);if(no)throw _stcNo(no.code,no.key,no.p);
      if(entry.what==='in'&&!entry.extra&&stcBlind(po))throw _stcNo('passes','stc.kept_passes');
      po.stitch=(Array.isArray(po.stitch)?po.stitch:[]).concat(entry);
      tx.update(ref,{stitch:po.stitch});
    }));
    _potHold(id,po);
    return{ok:true};
  }catch(e){
    const r=_phFromError(e);if(r.code==='stale')_potHold(id,po);                      // the screen gets the newer entry
    return r.code==='failed'&&(_phOffline()||/network|failed to fetch/i.test(r.detail||''))?Object.assign(r,{code:'offline'}):r;
  }
}
/* What the screen calls. x: {what, lot, sizes, bad, why, extra, undo, day (today when it is left out)}. {ok}; {ok, kept:true, why}: it waits on this device; or a refusal. code 'ask' wants a yes (extra:true);
   code 'failed': the server gave an error, so it stays in the list with that reason (it may have been stored: only the same entry may be sent again). */
async function stcTell(id,x){
  const a=_phActor(),now=Date.now(),po=allPOs.find(p=>(p.fbKey||p.id)===id),view=po&&stcView(po),no=(code,key,p)=>_phFail(code,phI18nT(key,p||{},'en'),{key,p:p||{}});
  if(!phCanStitch(a.u))return no('forbidden','stc.no_right');
  if(stcStuck(id))return no('refused','stc.first');
  const entry=JSON.parse(JSON.stringify(Object.assign({id:now+'-'+_phRand(6,'abcdefghjkmnpqrstuvwxyz23456789')},x,{day:x.day||porDay(now),at:now,by:a.u,byName:a.name})));   // JSON: Firestore refuses undefined
  let bad=_stcJudge(view,entry);
  if(bad&&bad.code==='ask'&&!_phOffline()&&await stcPassesNow(po))bad=_stcJudge(view,entry);
  if(bad)return no(bad.code,bad.key,bad.p);
  const seen=_stcLast(view),mine=()=>stcWaiting().find(y=>y.entry.id===entry.id),busy=_stcSending;
  if(!_stcKeepSet('wait',stcWaiting().concat({id,entry,seen}))){                      // this device keeps nothing: one try
    const r=await stcSave(id,entry,seen);return r.code==='offline'?no('offline','stc.no_keep'):r;
  }
  // the typed numbers are in the entry now; they come back to the boxes only when it is refused
  const rows={in:['in'],made:['made','bad'],out:['out','obad']}[x.what]||[],was=Object.assign({},stcTyped(po.id,x.lot));rows.forEach(k=>stcType(po.id,x.lot,k,null));
  let run=await stcSend();if(busy&&mine()&&!mine().bad)run=await stcSend();              // a run that was on its way may have passed this PO already
  const left=mine();
  if(!left)return{ok:true};
  if(!left.bad)return{ok:true,kept:true,why:run.lost?'stc.kept':run.blind.has(id)?'stc.kept_passes':'stc.first'};
  const b=left.bad;
  if(b.code!=='failed'){stcDrop(entry.id);rows.forEach(k=>{if(was[k])stcType(po.id,x.lot,k,was[k]);});}
  return _phFail(b.code,b.error,{key:b.key,p:b.p});
}
/* Sends what waits, in the order it was written. One run at a time; the id makes a second send harmless. A lost connection ends the run. What is refused stays with its reason and holds back
   the later entries of its PO, never another PO. -> {lost, blind: the POs whose gate passes are not read} */
let _stcSending=null,_stcT=0;
function stcSend(){
  if(_stcSending)return _stcSending;
  const run={lost:false,blind:new Set()};
  _stcSending=(async()=>{
    const who=_phActor().u,held=new Set();
    for(let x;(x=stcWaiting().find(y=>!held.has(y.id)));){
      if(x.bad){held.add(x.id);continue;}
      const r=await stcSave(x.id,x.entry,x.seen);
      if(_phActor().u!==who)break;
      if(r.code==='offline'){run.lost=true;break;}
      if(r.code==='passes'){run.blind.add(x.id);held.add(x.id);continue;}
      if(r.ok?!stcDrop(x.entry.id):!_stcKeepSet('wait',stcWaiting().map(y=>y.entry.id===x.entry.id?Object.assign({},y,{bad:{code:r.code,key:r.key||'',p:r.p||{},error:r.error}}):y)))break;
    }
  })().catch(e=>console.warn('[stitching] sending failed:',e)).then(()=>{_stcSending=null;_stcLater(run.blind.size?5000:60000);if(typeof phsSent==='function')phsSent();return run;});
  return _stcSending;
}
/* A refused one, said again by the person who looked at the PO: on top of what is there now. */
function stcAgain(eid){
  const x=stcWaiting().find(y=>y.entry.id===eid),po=x&&allPOs.find(p=>(p.fbKey||p.id)===x.id);if(!po)return Promise.resolve();
  _stcKeepSet('wait',stcWaiting().map(y=>y!==x?y:{id:x.id,entry:x.bad&&x.bad.code==='ask'?Object.assign({},x.entry,{extra:true}):x.entry,seen:_stcLast(po)}));
  return stcSend();
}
/* A refused one is dropped: what was written after it goes on without it. */
function stcForget(eid){
  const x=stcWaiting().find(y=>y.entry.id===eid);if(!x)return Promise.resolve();
  _stcKeepSet('wait',stcWaiting().filter(y=>y!==x).map(y=>y.seen===eid?Object.assign({},y,{seen:x.seen}):y));
  return stcSend();
}
function _stcLater(ms){clearTimeout(_stcT);if(stcWaiting().some(x=>!x.bad))_stcT=setTimeout(stcSend,ms);}   // the browser does not always say that the internet is back
if(typeof window!=='undefined'&&typeof window.addEventListener==='function')window.addEventListener('online',()=>{if(stcWaiting().some(x=>!x.bad))stcSend();});
