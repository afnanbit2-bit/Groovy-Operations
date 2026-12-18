/* QC Department, M1 (17 Dec 2026): LIVE SYNC. Names: qcl / _qcl / QCL_, CSS .qcd-live* (inside the qc-dept block of css/main.css).
   Classic script, loaded after js/qc-dept.js. Every cross-file call is typeof-guarded and fails closed: without `onSnapshot` (an old cached
   index.html) or without this file the QC tabs behave exactly as before (one-off reads).

   WHAT: while the QC Department page is open, Firestore listeners keep the copies the QC tabs draw from current:
     pos   three overlay listeners (stage 'qc', qcOpen == true, poStatus == 'in_production') merged by PO id into BOTH copies of the POs
           (allPOs, which the hosted Ready to Barcode / Disposition / Older POs screens read, and the Live POs tab's own rows);
           a PO that leaves a query is read once more (getDoc) so its last state is not lost
     recon + lots   the two collections the Live POs tab and the receiving screen read (the same queries the one-off read used), applied
           through ph-data.js phLiveApply, so phQcReconOf / phQcLotsOf are unchanged
     bstock_items + bstock_cartons   the whole B-Stock lists the B-Stock tab draws (attached when that tab is first wanted)
   Listeners are torn down on leaving the page (the showPage wrap in js/qc-dept.js) and re-attached with a back-off after an error.
   STATE: one indicator (text + glyph, never colour alone) in the page head: Live / Offline (as of hh:mm) / Reconnecting / Connecting.
   A remote update never rebuilds a form being typed in: js/qc-dept.js qcdLiveRepaint decides, this file parks the update and retries when
   focus leaves (js/boards.js remote-merge discipline). The writers stay the safe M0 transactions: a refusal names the live figure and who
   saved last, and qclConflict puts that line on the screen. NOTHING here writes to Firestore. */

const QCL_POS_QUERIES=Object.freeze([
  Object.freeze({id:'pos-qc',   field:'currentStage',value:'qc'}),
  Object.freeze({id:'pos-open', field:'qcOpen',      value:true}),
  Object.freeze({id:'pos-prod', field:'poStatus',    value:'in_production'})
]);
const QCL_GROUPS=Object.freeze({
  qc:     Object.freeze(['recon','lots']),
  bstock: Object.freeze(['bitems','bcartons'])
});
const QCL_BACKOFF_MS=Object.freeze([4000,8000,16000,32000,60000]);
const QCL_COALESCE_MS=60;
const QCL_PARK_RECHECK_MS=2500;

let _qcl={on:false,subs:{},pos:{},entries:null,everLive:false,ready:{},gen:0,flushT:0,parkT:0,parked:false,parkWhy:'',conflict:'',seen:{},wired:false,statusEl:null,deliveries:0,lastServerAt:0};

function _qclNav(){return typeof navigator!=='undefined'&&navigator?navigator:{};}
function qclAvailable(){return typeof onSnapshot==='function'&&typeof query==='function'&&typeof collection==='function'&&typeof db!=='undefined';}
function _qclRowOf(d){return Object.assign({},d.data(),{fbKey:d.id});}

/* ── the indicator ───────────────────────────────────────────────────── */
function _qclClock(ms){
  if(!ms)return'';
  const d=new Date(ms+5*3600000);   // Pakistan time, the app's day
  return String(d.getUTCHours()).padStart(2,'0')+':'+String(d.getUTCMinutes()).padStart(2,'0');
}
// -> {state: off|live|offline|reconnecting|connecting|unavailable, glyph, label, asOf, parked}
function qclStatusInfo(){
  if(!_qcl.on)return{state:qclAvailable()?'off':'unavailable',glyph:'○',label:qclAvailable()?'Not live':'Not live (this device cannot listen)',asOf:'',parked:false};
  const subs=Object.keys(_qcl.subs).map(function(k){return _qcl.subs[k];});
  const asOf=_qclClock(_qcl.lastServerAt);
  let state;
  if(subs.some(function(s){return s.refused;}))return{state:'refused',glyph:'\u2715',label:'Not live - this account is refused (check the published rules)',asOf:asOf,parked:_qcl.parked};
  if(_qclNav().onLine===false)state='offline';
  else if(subs.some(function(s){return s.err;}))state='reconnecting';
  else if(subs.length&&subs.every(function(s){return s.server;}))state='live';
  else state=_qcl.everLive?'reconnecting':'connecting';
  const word={live:'Live',offline:'Offline',reconnecting:'Reconnecting',connecting:'Connecting'}[state];
  const glyph={live:'●',offline:'○',reconnecting:'◐',connecting:'◐'}[state];
  let label=word;
  if(state==='offline'||state==='reconnecting')label+=asOf?' - numbers as of '+asOf:'';
  if(_qcl.parked)label+=' - updates waiting';
  return{state:state,glyph:glyph,label:label,asOf:asOf,parked:_qcl.parked};
}
// the page head asks for this element once; qclPaintStatus keeps it current
function qclStatusEl(){
  const e=document.createElement('span');
  e.id='qcd-live';e.className='qcd-live';e.setAttribute('role','status');e.setAttribute('aria-live','polite');
  _qcl.statusEl=e;
  _qclPaintInto(e);
  return e;
}
function _qclPaintInto(e){
  const i=qclStatusInfo();
  e.setAttribute('data-state',i.state);
  while(e.firstChild)e.removeChild(e.firstChild);
  const g=document.createElement('span');g.className='qcd-live-g';g.textContent=i.glyph;
  e.appendChild(g);
  e.appendChild(document.createTextNode(' '+i.label));
}
function qclPaintStatus(){
  const e=(typeof document!=='undefined'&&document.getElementById)?document.getElementById('qcd-live'):null;
  if(!e)return;
  _qclPaintInto(e);
  const bn=document.getElementById('qcd-livebanner');
  if(bn){
    const i=qclStatusInfo();
    while(bn.firstChild)bn.removeChild(bn.firstChild);
    if(i.state==='refused'){
      bn.hidden=false;
      bn.className='qcd-banner qcd-b-err';
      bn.appendChild(document.createTextNode('\u2715 Live updates are off: this account is refused by the published rules. The numbers on screen are the ones read when the page opened.'));
    }else if(i.state==='offline'||i.state==='reconnecting'){
      bn.hidden=false;
      bn.className='qcd-banner qcd-b-warn';
      bn.appendChild(document.createTextNode((i.state==='offline'?'Offline. ':'Reconnecting. ')+(i.asOf?'Numbers as of '+i.asOf+'. ':'')+'You can look, but saving needs a connection.'));
    }else{bn.hidden=true;bn.className='';}
  }
}

/* ── listeners ───────────────────────────────────────────────────────── */
function _qclSub(id){return _qcl.subs[id]||null;}
function _qclServer(sub,snap){
  const fromCache=!!(snap&&snap.metadata&&snap.metadata.fromCache===true);
  sub.server=!fromCache;
  if(!fromCache){_qcl.lastServerAt=Date.now();}
  sub.err=null;sub.refused=false;sub.retry=0;
}
function _qclAttach(id,q,kind,extra){
  if(!_qcl.on||_qcl.subs[id])return;
  const sub={id:id,kind:kind,unsub:null,server:false,err:null,first:false,retry:0,timer:0,keys:{},q:q,extra:extra||{},gen:_qcl.gen};
  _qcl.subs[id]=sub;
  _qclOpen(sub);
}
function _qclOpen(sub){
  const gen=sub.gen;
  const live=function(){return _qcl.on&&_qcl.gen===gen&&_qcl.subs[sub.id]===sub;};
  try{
    sub.unsub=onSnapshot(sub.q,{includeMetadataChanges:true},function(snap){
      if(!live())return;
      _qcl.deliveries++;
      _qclServer(sub,snap);
      const first=!sub.first;sub.first=true;
      let changed=false;
      try{changed=_qclHandle(sub,snap,first);}catch(e){if(typeof console!=='undefined')console.warn('[qc-live] '+sub.id+' handler failed:',e&&e.message||e);}
      if(sub.server&&_qclAllFirst())_qcl.everLive=true;
      if(first)_qclResolveReady(sub);
      qclPaintStatus();
      if(changed)_qclSchedule();
    },function(err){
      if(!live())return;
      sub.err=err||{code:'unknown'};sub.server=false;
      const refused=!!(err&&(err.code==='permission-denied'||/permission/i.test(String(err&&err.message||''))));
      if(!sub.first){sub.first=true;_qclResolveReady(sub);}
      qclPaintStatus();
      sub.refused=refused;
      if(refused)return;   // a refused listener is not retried in a loop: the screen says so through the indicator and the one-off reads
      const wait=QCL_BACKOFF_MS[Math.min(sub.retry,QCL_BACKOFF_MS.length-1)];sub.retry++;
      sub.timer=setTimeout(function(){
        if(!live())return;
        sub.timer=0;
        try{if(sub.unsub)sub.unsub();}catch(e){}
        sub.unsub=null;sub.first=false;
        _qclOpen(sub);
      },wait);
    });
  }catch(e){
    sub.err={code:'attach',message:String(e&&e.message||e)};sub.first=true;_qclResolveReady(sub);qclPaintStatus();
  }
}
function _qclAllFirst(){return Object.keys(_qcl.subs).every(function(k){return _qcl.subs[k].first;});}
function _qclDetach(id){
  const s=_qcl.subs[id];if(!s)return;
  if(s.timer)clearTimeout(s.timer);
  try{if(s.unsub)s.unsub();}catch(e){}
  delete _qcl.subs[id];
}
// which sub ids belong to which group
function _qclIdsOf(group){
  if(group==='pos')return QCL_POS_QUERIES.map(function(q){return q.id;});
  if(group==='entries')return['entries'];
  return(QCL_GROUPS[group]||[]);
}
let _qclReadyW={};
function _qclResolveReady(sub){
  const w=_qclReadyW[sub.id];
  if(w){delete _qclReadyW[sub.id];w();}
}
// one promise per group: resolves (never rejects) when each of its listeners has delivered once or failed
function _qclGroupReady(group){
  const ids=_qclIdsOf(group);
  return Promise.all(ids.map(function(id){
    const s=_qcl.subs[id];
    if(!s||s.first)return Promise.resolve();
    return new Promise(function(res){const prev=_qclReadyW[id];_qclReadyW[id]=prev?function(){prev();res();}:res;});
  })).then(function(){return true;});
}

/* what one snapshot means */
function _qclHandle(sub,snap,first){
  if(sub.kind==='pos')return _qclHandlePos(sub,snap);
  const docs=snap&&snap.docs?snap.docs:[];
  if(sub.kind==='stage'){
    // data changed? (metadata-only events carry no docChanges)
    const ch=typeof snap.docChanges==='function'?snap.docChanges():null;
    if(!first&&ch&&ch.length===0)return false;
    return typeof phLiveApply==='function'?phLiveApply(sub.extra.stage,docs):false;
  }
  if(sub.kind==='entries'){
    // QC M3: the entry log of ONE PO (po_qc_entries, where poId == X order by at), read-only; metadata-only events carry no docChanges
    const ch=typeof snap.docChanges==='function'?snap.docChanges():null;
    if(!first&&ch&&ch.length===0)return false;
    _qcl.entries={poId:sub.extra.poId,rows:docs.map(function(d){return Object.assign({},d.data(),{id:d.id});})};
    return true;
  }
  if(sub.kind==='bstock'){
    const ch=typeof snap.docChanges==='function'?snap.docChanges():null;
    if(!first&&ch&&ch.length===0)return false;
    const rows=docs.map(function(d){return Object.assign({},d.data(),{_id:d.id});});
    if(sub.extra.list==='items'&&typeof allBstockItems!=='undefined')allBstockItems=rows;
    else if(sub.extra.list==='cartons'&&typeof allBstockCartons!=='undefined')allBstockCartons=rows;
    sub.extra.got=true;
    const other=_qcl.subs[sub.extra.list==='items'?'bcartons':'bitems'];
    if(other&&other.extra.got&&typeof _bstockLoaded!=='undefined')_bstockLoaded=true;
    return true;
  }
  return false;
}
function _qclHandlePos(sub,snap){
  const ch=typeof snap.docChanges==='function'?snap.docChanges():[];
  const rows=[],gone=[];
  ch.forEach(function(c){
    const key=c.doc.id;
    if(c.type==='removed'){delete sub.keys[key];gone.push(key);return;}
    sub.keys[key]=true;
    const row=_qclRowOf(c.doc);
    _qcl.pos[key]=row;_qcl.seen[key]=(_qcl.seen[key]||0)+1;
    rows.push(row);
  });
  if(rows.length)_qclMergePos(rows);
  // a PO that left this query: if no other listener still holds it, read it once more so its newest state is not lost
  gone.forEach(function(key){
    const held=Object.keys(_qcl.subs).some(function(k){const s=_qcl.subs[k];return s!==sub&&s.keys&&s.keys[key];});
    if(!held)_qclRecheck(key);
  });
  return rows.length>0||gone.length>0;
}
async function _qclRecheck(key){
  try{
    if(typeof getDoc!=='function'||typeof doc!=='function')return;
    const snap=await getDoc(doc(db,'pos',key));
    if(!_qcl.on||!snap||(snap.metadata&&snap.metadata.fromCache===true))return;
    if(snap.exists()){const row=_qclRowOf(snap);_qcl.pos[key]=row;_qclMergePos([row]);}
    else{delete _qcl.pos[key];_qclMergePos([],[key]);}
    _qclSchedule();
  }catch(e){}
}
// merge into both PO copies: the page-wide allPOs (the hosted screens) and the Live POs tab's rows
function _qclMergePos(rows,removed){
  if(typeof allPOs!=='undefined'&&Array.isArray(allPOs)&&allPOs.length>0){
    rows.forEach(function(r){
      const i=allPOs.findIndex(function(p){return p&&p.fbKey===r.fbKey;});
      if(i>-1)allPOs[i]=r;else allPOs.unshift(r);
    });
    (removed||[]).forEach(function(k){const i=allPOs.findIndex(function(p){return p&&p.fbKey===k;});if(i>-1)allPOs.splice(i,1);});
  }
  if(typeof phqcLiveApplyPos==='function')phqcLiveApplyPos(rows,removed);
}
// the base read of the Live POs tab landed after some listener events: put everything the listeners know on top of it
function qclReapply(){
  const rows=Object.keys(_qcl.pos).map(function(k){return _qcl.pos[k];});
  if(rows.length)_qclMergePos(rows);
}

/* ── repaint: coalesced, form-safe ───────────────────────────────────── */
function _qclSchedule(){
  if(_qcl.flushT)return;
  _qcl.flushT=setTimeout(function(){_qcl.flushT=0;_qclFlush();},QCL_COALESCE_MS);
}
function _qclFlush(){
  if(!_qcl.on)return;
  let painted=true;
  try{painted=typeof qcdLiveRepaint==='function'?qcdLiveRepaint()!==false:true;}catch(e){painted=true;if(typeof console!=='undefined')console.warn('[qc-live] repaint failed:',e&&e.message||e);}
  if(painted){_qclUnpark();return;}
  _qclPark();
}
function _qclPark(){
  _qcl.parked=true;
  qclPaintStatus();
  if(!_qcl.wired&&typeof document!=='undefined'&&document.addEventListener){
    _qcl.wired=true;
    document.addEventListener('focusout',function(){if(_qcl.parked)setTimeout(_qclFlush,0);},true);
  }
  if(!_qcl.parkT)_qcl.parkT=setInterval(function(){if(_qcl.parked)_qclFlush();else _qclUnpark();},QCL_PARK_RECHECK_MS);
}
function _qclUnpark(){
  if(_qcl.parkT){clearInterval(_qcl.parkT);_qcl.parkT=0;}
  if(_qcl.parked){_qcl.parked=false;qclPaintStatus();}
}
function qclIsParked(){return _qcl.parked===true;}

/* ── start / stop / want ─────────────────────────────────────────────── */
function _qclWire(){
  if(_qcl.winWired||typeof window==='undefined'||!window.addEventListener)return;
  _qcl.winWired=true;
  window.addEventListener('online',function(){if(!_qcl.on)return;Object.keys(_qcl.subs).forEach(function(k){const s=_qcl.subs[k];if(s.err&&s.timer){clearTimeout(s.timer);s.timer=0;try{if(s.unsub)s.unsub();}catch(e){}s.unsub=null;s.first=false;s.retry=0;_qclOpen(s);}});qclPaintStatus();});
  window.addEventListener('offline',function(){if(_qcl.on)qclPaintStatus();});
  if(typeof document!=='undefined'&&document.addEventListener)document.addEventListener('visibilitychange',function(){
    if(!_qcl.on||document.hidden)return;
    qclPaintStatus();_qclSchedule();   // a phone that slept: show what the listeners caught up with
  });
}
// the department page is open: attach the PO listeners (idempotent)
function qclStart(){
  if(!qclAvailable())return false;
  if(!_qcl.on){_qcl.on=true;_qcl.gen++;_qclWire();}
  QCL_POS_QUERIES.forEach(function(d){
    if(_qcl.subs[d.id])return;
    const col=collection(db,'pos');
    _qclAttach(d.id,query(col,where(d.field,'==',d.value)),'pos');
  });
  qclPaintStatus();
  return true;
}
// a tab or detail needs more data: 'qc' (recon + lots) or 'bstock'. -> Promise that resolves when its first snapshots landed, or null when live is not available
function qclWant(group){
  if(!_qcl.on&&!qclStart())return null;
  if(group==='qc'){
    _qclAttach('recon',query(collection(db,'po_qc_recon'),orderBy('updatedAt','desc'),limit(1500)),'stage',{stage:'recon'});
    _qclAttach('lots', query(collection(db,'po_qc_lots'),orderBy('at','desc'),limit(3000)),'stage',{stage:'lots'});
  }else if(group==='bstock'){
    _qclAttach('bitems',  query(collection(db,'bstock_items')),'bstock',{list:'items'});
    _qclAttach('bcartons',query(collection(db,'bstock_cartons')),'bstock',{list:'cartons'});
  }else return null;
  qclPaintStatus();
  return _qclGroupReady(group);
}
// QC M3: the entry log of one PO (the detail screen). One listener at a time: asking for another PO detaches the first.
// -> Promise that resolves when its first snapshot landed, or null when live is not available
function qclWantEntries(poId){
  if(!/^PO-\d{3,}$/.test(String(poId)))return null;
  if(!_qcl.on&&!qclStart())return null;
  const cur=_qcl.subs.entries;
  if(cur&&cur.extra.poId===poId)return _qclGroupReady('entries');
  qclStopEntries();
  _qclAttach('entries',query(collection(db,'po_qc_entries'),where('poId','==',poId),orderBy('at','asc'),limit(500)),'entries',{poId:poId});
  qclPaintStatus();
  return _qclGroupReady('entries');
}
function qclStopEntries(){_qclDetach('entries');_qcl.entries=null;}
// the entries held for this PO (oldest first), or null when none are held yet
function qclEntriesOf(poId){return _qcl.entries&&_qcl.entries.poId===poId?_qcl.entries.rows:null;}
function qclStop(){
  if(!_qcl.on&&!Object.keys(_qcl.subs).length)return;
  Object.keys(_qcl.subs).forEach(_qclDetach);
  if(_qcl.flushT){clearTimeout(_qcl.flushT);_qcl.flushT=0;}
  if(_qcl.parkT){clearInterval(_qcl.parkT);_qcl.parkT=0;}
  _qcl.on=false;_qcl.parked=false;_qcl.everLive=false;_qcl.pos={};_qcl.entries=null;_qcl.conflict='';_qcl.gen++;_qclReadyW={};
  const e=typeof document!=='undefined'&&document.getElementById?document.getElementById('qcd-live'):null;
  if(e)_qclPaintInto(e);
}
// live = the PO listeners have all delivered from the server and nothing is broken: the page copies are current, so a one-off re-read
// (or a local patch of a copy the writer just saved) is not needed and would only fight the listener.
function qclIsLive(group){
  if(!_qcl.on)return false;
  const ids=_qclIdsOf(group==='qc'?'qc':'pos');
  return ids.every(function(id){const s=_qcl.subs[id];return s&&s.server&&!s.err;})&&_qclNav().onLine!==false;
}
function qclListenerCount(){return Object.keys(_qcl.subs).length;}
function qclSeen(key){return _qcl.seen[key]||0;}

/* ── conflicts: the refusal of a safe M0 writer, shown with the live figures ───────────────────────── */
function qclConflictText(){return _qcl.conflict;}
function qclConflict(e){
  const msg=typeof e==='string'?e:String(e&&e.message||'');
  if(!msg)return;
  _qcl.conflict=msg;
  _qclPaintConflict();
  _qclSchedule();   // the listener already holds the live figure; make sure the screen shows it (a form being typed stays parked)
}
function qclConflictClear(){
  if(!_qcl.conflict)return;
  _qcl.conflict='';_qclPaintConflict();
}
function _qclPaintConflict(){
  const box=typeof document!=='undefined'&&document.getElementById?document.getElementById('qcd-conflict'):null;
  if(!box)return;
  while(box.firstChild)box.removeChild(box.firstChild);
  if(!_qcl.conflict){box.hidden=true;box.className='';return;}
  box.hidden=false;box.className='qcd-banner qcd-b-err';box.setAttribute('role','alert');
  const t=document.createElement('span');t.className='qcd-b-t';t.textContent='\u2715 '+_qcl.conflict;
  box.appendChild(t);
  const b=document.createElement('button');b.type='button';b.className='qcd-btn';b.textContent='Dismiss';
  b.addEventListener('click',qclConflictClear);
  box.appendChild(b);
}
function qclConflictEl(){
  const d=document.createElement('div');d.id='qcd-conflict';d.hidden=true;return d;
}
function qclBannerEl(){
  const d=document.createElement('div');d.id='qcd-livebanner';d.hidden=true;return d;
}
