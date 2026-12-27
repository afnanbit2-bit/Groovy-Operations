/* Gate Pass Stage 5 — loading, freshness, speed, PKT days (Dec 2026).

   WHY THIS FILE EXISTS (measured 11 Dec 2026 against a counting fake with the live
   volumes, tests/gatepass-speed.test.js):
   - Every gate pass issue and every return ended in loadData() (js/pos.js): seven
     collections, 2,251 documents (pos 336, gatepasses 536, returns 25, fabricin 211,
     requests 10, fabric_inventory 214, fabric_movements 919), plus the HRM, product
     and printing loaders it starts, plus a full renderPage(). The new pass was
     already in hand (the transaction returns the record it wrote) and the fabric
     engine already patches the stock it changed, so the re-read added nothing.
     After this file an issue costs 0 reads.
   - The page never refreshed: allPasses / allReturns were read at sign-in and then
     never again, so a second phone's passes did not show until a full reload, and
     nothing on screen said how old the copy was.
   - Dates: _gpDayStr and the Overdue test used the DEVICE clock and zone, not Pakistan's.

   WHAT IT DOES
   - PKT day helpers (gplTodayPkt, gplDayOfMs, gplAddDays, gplTimePkt, gplIsOverdue).
     Pure; the day is computed from a +5 h shifted instant read with UTC getters, so it
     is the same under every TZ (held by three TZ child processes in the test).
   - A freshness line under the page title: "Updated 10:42 · 4 min ago · Refresh",
     amber from 10 minutes, a red alert with Retry when a read failed. A read that
     FAILED is never drawn as an empty list: it is named, and (when nothing was ever
     loaded) recorded in _posLoadFailed, which the list cards read.
   - gplReload(): re-reads ONLY gatepasses, returns and gatepass_edit_requests
     (570 documents, not 2,251), each bounded to 20 s, a permission failure retried once
     behind a token refresh, an offline-cache answer never replacing a copy read from
     the server. It never rejects. A reload that overlaps a write is discarded (its
     answer may pre-date the write) and run once again afterwards.
   - gplEnsureFresh(): called after the page is painted (first paint never waits on
     the network) when the copy is older than 60 s; also when the tab becomes visible.
   - The Outward pane is kept: switching to Returns or Registry and back shows the same
     form, with what was typed in it, and only redraws the list when the data changed
     (gplSig). Returns and Registry are rebuilt on every visit, as before (1-2 ms).
   - Offline pre-check on every write handler (they are transactions): said before
     anything is attempted, the form is kept.

   Names: gpl* / _gpl* / GPL_* (not used by any other file). Plain classic script, loaded
   right after js/gatepass.js; every call into it from gatepass.js is typeof-guarded, so
   a build without this file behaves as before. */
const GPL_PKT_MS=5*3600000;          // Pakistan is UTC+5, no daylight saving
const GPL_FRESH_MS=60000;            // younger than this: no re-read when the page opens
const GPL_STALE_MS=600000;           // older than this: shown amber
const GPL_READ_MS=20000;             // one read gives up after this
const GPL_WRITE_GRACE_MS=20000;      // no background re-read right after a local write
const GPL_TICK_MS=30000;             // the "N min ago" text repaints at most this often

// ── PKT days (pure) ───────────────────────────────────────────────────────
// toISOString() is used on a SHIFTED instant, so the UTC fields it prints are the
// Pakistan fields. That is TZ-independent by construction (the device zone is never read).
function gplDayOfMs(ms){
  const n=Number(ms);if(!isFinite(n))return'';
  const d=new Date(n+GPL_PKT_MS);if(isNaN(d.getTime()))return'';
  return d.toISOString().slice(0,10);
}
function gplTodayPkt(now){return gplDayOfMs(now==null?Date.now():now);}
function gplTimePkt(now){
  const n=now==null?Date.now():Number(now);if(!isFinite(n))return'';
  const d=new Date(n+GPL_PKT_MS);if(isNaN(d.getTime()))return'';
  const p=x=>String(x).padStart(2,'0');
  return p(d.getUTCHours())+':'+p(d.getUTCMinutes());
}
function gplDayValid(s){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const y=+s.slice(0,4),m=+s.slice(5,7),d=+s.slice(8,10);
  const t=new Date(Date.UTC(y,m-1,d));
  return t.getUTCFullYear()===y&&t.getUTCMonth()===m-1&&t.getUTCDate()===d;
}
function gplAddDays(day,n){
  if(!gplDayValid(day))return'';
  const t=new Date(Date.UTC(+day.slice(0,4),+day.slice(5,7)-1,+day.slice(8,10)+(parseInt(n,10)||0)));
  return isNaN(t.getTime())?'':t.toISOString().slice(0,10);
}
// A pass is overdue when its expected-back DAY is before today (PKT). The old test was
// "the end of that day on THIS DEVICE has passed", the same answer on a PKT phone and a
// different one anywhere else.
function gplIsOverdue(expectedBack,today){
  if(!gplDayValid(expectedBack))return false;
  return expectedBack<(today||gplTodayPkt());
}
function gplAgeText(ms){
  if(!isFinite(ms)||ms<0)ms=0;
  const m=Math.floor(ms/60000);
  if(ms<45000)return'just now';
  if(m<1)return'1 min ago';
  if(m<60)return m+' min ago';
  const h=Math.floor(m/60),r=m%60;
  if(h<24)return h+' h'+(r?' '+r+' min':'')+' ago';
  const d=Math.floor(h/24);
  return d+' day'+(d===1?'':'s')+' ago';
}
// A timer must never keep a node process (tests, the layout probe) alive; in a browser setTimeout returns a number.
function _gplT(fn,ms){const t=setTimeout(fn,ms);if(t&&typeof t==='object'&&typeof t.unref==='function')t.unref();return t;}
function _gplEsc(s){return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

// ── state ─────────────────────────────────────────────────────────────────
const _gpl={
  passes:{at:0,err:'',fromCache:false},returns:{at:0,err:'',fromCache:false},reqs:{at:0,err:'',fromCache:false},
  seeded:false,readMs:0,busy:null,writing:0,writeSeq:0,writeAt:0,lastTry:0,rerun:false,tick:null,offline:false,reloads:0
};
const _GPL_COLS={passes:'gatepasses',returns:'returns',reqs:'gatepass_edit_requests'};
function _gplLoadFailedNames(){
  try{return(typeof _posLoadFailed!=='undefined'&&Array.isArray(_posLoadFailed))?_posLoadFailed:[];}catch(e){return[];}
}
// What loadData() (js/pos.js) did before this file ever ran counts as the first load.
function _gplSeed(){
  if(_gpl.seeded)return;
  _gpl.seeded=true;
  try{
    if(typeof _posLoadAt!=='undefined'&&typeof _posLoadAt==='number'&&_posLoadAt){
      const failed=_gplLoadFailedNames();
      Object.keys(_GPL_COLS).forEach(k=>{if(failed.indexOf(_GPL_COLS[k])<0)_gpl[k].at=_posLoadAt;});
    }
  }catch(e){}
}
// When did this collection last come from the server? Another module's loadData() counts
// too (it also re-reads these), unless it reported that collection as failed.
function _gplColAt(k){
  _gplSeed();
  let at=_gpl[k].at||0;
  try{
    if(typeof _posLoadAt!=='undefined'&&typeof _posLoadAt==='number'&&_posLoadAt>at&&_gplLoadFailedNames().indexOf(_GPL_COLS[k])<0)at=_posLoadAt;
  }catch(e){}
  return at;
}
/* Can the lists be shown? {state:'ok'|'loading'|'error',names}. loadData() (js/pos.js) says it for most people (_posLoadFailed is a list once it ran). A login it never runs for (store, fulfilment)
   gets the passes from this file only, so its own reads count. Never "none" before a read finished. */
function gplPassState(){
  const ran=typeof _posLoadFailed==='undefined'||Array.isArray(_posLoadFailed);
  const bad=ran?_gplLoadFailedNames().filter(n=>n==='gatepasses'||n==='returns'):['passes','returns'].filter(k=>_gpl[k].err&&!_gplColAt(k)).map(k=>_GPL_COLS[k]);
  if(bad.length)return{state:'error',names:bad};
  return{state:ran||['passes','returns'].every(k=>_gplColAt(k)>0||_gpl[k].fromCache)?'ok':'loading',names:[]};
}
/* For another page that shows passes: reads them once when nobody has. A promise, or null when there is nothing to wait for (loaded, or tried less than a minute ago). */
function gplEnsureLoaded(){
  if(gplPassState().state==='ok')return null;
  if(_gpl.busy)return _gpl.busy;
  return _gpl.lastTry&&Date.now()-_gpl.lastTry<GPL_FRESH_MS?null:gplReload({});
}
function gplFreshness(now){
  now=now==null?Date.now():now;
  _gplSeed();
  const at=Math.min(_gplColAt('passes'),_gplColAt('returns'));
  const failed=[];
  ['passes','returns'].forEach(k=>{
    if(_gpl[k].err||(_gplColAt(k)===0&&_gplLoadFailedNames().indexOf(_GPL_COLS[k])>=0))failed.push(_GPL_COLS[k]);
  });
  const errs=['passes','returns'].map(k=>_gpl[k].err).filter(Boolean);
  const hasCopy=at>0;
  const o={at,ageMs:at?Math.max(0,now-at):0,failed,hasCopy,error:errs[0]||'',busy:!!_gpl.busy,fromCache:!!(_gpl.passes.fromCache||_gpl.returns.fromCache)};
  if(o.busy)o.state='refreshing';
  else if(failed.length)o.state='error';
  else if(_gpl.offline||o.fromCache)o.state='offline';
  else if(!at)o.state='loading';
  else if(o.ageMs>=GPL_STALE_MS)o.state='stale';
  else o.state='ok';
  return o;
}

// ── the line under the title ──────────────────────────────────────────────
function gplStripHtml(now){
  const f=gplFreshness(now);
  const btn=(label,aria)=>'<button type="button" class="gpl-btn" onclick="window.gplRefresh()" aria-label="'+aria+'">'+label+'</button>';
  const when=f.at?('Updated '+_gplEsc(gplTimePkt(f.at))+' &middot; '+_gplEsc(gplAgeText(f.ageMs))):'';
  if(f.state==='refreshing')return'<span class="gpl-age" role="status">Refreshing&hellip;</span><button type="button" class="gpl-btn" aria-disabled="true" disabled>Refreshing</button>';
  if(f.state==='error'){
    const names=_gplEsc(f.failed.join(' and '));
    const why=f.error?(' ('+_gplEsc(f.error)+')'):'';
    const msg=f.hasCopy
      ?'Could not refresh '+names+why+'. Showing the copy from '+_gplEsc(gplTimePkt(f.at))+' ('+_gplEsc(gplAgeText(f.ageMs))+').'
      :'Could not read '+names+why+'. Nothing is shown from it until it loads.';
    return'<span class="gpl-note gpl-err" role="alert">'+msg+'</span>'+btn('Retry','Retry reading gate pass data');
  }
  if(f.state==='offline')return'<span class="gpl-note gpl-warn" role="status">Offline. Showing the copy saved on this device'+(f.at?' ('+_gplEsc(gplAgeText(f.ageMs))+')':'')+'. New passes and returns need a connection.</span>'+btn('Refresh','Refresh gate pass data');
  if(f.state==='loading')return'<span class="gpl-age" role="status">Loading gate pass data&hellip;</span>'+btn('Refresh','Refresh gate pass data');
  if(f.state==='stale')return'<span class="gpl-note gpl-warn" role="status">Data is '+_gplEsc(gplAgeText(f.ageMs).replace(' ago',''))+' old. '+when+'</span>'+btn('Refresh','Refresh gate pass data');
  return'<span class="gpl-age" role="status">'+when+'</span>'+btn('Refresh','Refresh gate pass data');
}
function gplPaintStrip(){
  let el=null;
  try{el=document.getElementById('gp-fresh');}catch(e){}
  if(!el)return false;
  el.innerHTML=gplStripHtml();
  try{if(typeof gpPaintUnposted==='function')gpPaintUnposted();}catch(e){}
  _gplTickArm();
  return true;
}
// One self-cancelling timer: it re-arms only while the strip is on screen.
function _gplTickArm(){
  if(_gpl.tick)return;
  _gpl.tick=_gplT(()=>{
    _gpl.tick=null;
    let on=false;try{on=!!document.getElementById('gp-fresh');}catch(e){}
    if(on){gplPaintStrip();}
  },GPL_TICK_MS);
}

// ── reading ───────────────────────────────────────────────────────────────
function _gplWithTimeout(p,ms,label){
  let t;
  return Promise.race([p,new Promise((_,rej)=>{t=setTimeout(()=>{const e=new Error(label+' did not answer in '+Math.round(ms/1000)+' s');e.code='timeout';rej(e);},ms);})])
    .finally(()=>clearTimeout(t));
}
function _gplIsPermission(e){return!!e&&(e.code==='permission-denied'||String(e.message||'').indexOf('permissions')>-1);}
function _gplJobs(inventory){
  const jobs=[
    {key:'passes',name:'gatepasses',run:()=>getDocs(query(collection(db,'gatepasses'),orderBy('ts','desc'))),apply:s=>{allPasses=s.docs.map(d=>d.data());}},
    {key:'returns',name:'returns',run:()=>getDocs(query(collection(db,'returns'),orderBy('ts','desc'))),apply:s=>{allReturns=s.docs.map(d=>d.data());}},
    {key:'reqs',name:'gatepass_edit_requests',optional:true,run:()=>getDocs(query(collection(db,'gatepass_edit_requests'),orderBy('ts','desc'))),apply:s=>{allGPEditRequests=s.docs.map(d=>d.data());}}
  ];
  if(inventory)jobs.push({key:'inv',name:'fabric_inventory',optional:true,run:()=>getDocs(collection(db,'fabric_inventory')),apply:s=>{allFabricInventory=s.docs.map(d=>({...d.data(),_id:d.id}));}});
  return jobs;
}
async function _gplRunJobs(jobs){
  const settled=await Promise.allSettled(jobs.map(j=>_gplWithTimeout(Promise.resolve().then(j.run),_gpl.readMs||GPL_READ_MS,j.name)));
  return settled.map((r,i)=>({job:jobs[i],ok:r.status==='fulfilled',snap:r.status==='fulfilled'?r.value:null,err:r.status==='rejected'?r.reason:null}));
}
// Never rejects. Resolves {ok, skipped?, offline?, failed:[names]}.
function gplReload(o){
  o=o||{};
  if(_gpl.busy)return _gpl.busy;
  const p=_gplReloadRun(o).catch(e=>({ok:false,failed:[],error:String(e&&e.message||e)})).then(r=>{_gpl.busy=null;gplPaintStrip();return r;});
  _gpl.busy=p;
  gplPaintStrip();
  return p;
}
async function _gplReloadRun(o){
  _gpl.lastTry=Date.now();
  _gpl.reloads++;
  try{if(typeof navigator!=='undefined'&&navigator.onLine===false){_gpl.offline=true;return{ok:false,offline:true,failed:[]};}}catch(e){}
  _gpl.offline=false;
  if(_gpl.writing>0){_gpl.rerun=true;return{ok:false,skipped:'writing',failed:[]};}
  const seq0=_gpl.writeSeq;
  let res=await _gplRunJobs(_gplJobs(!!o.inventory));
  // A stale ID token is the one cause a retry can fix (the pos loader does the same).
  const again=res.filter(r=>!r.ok&&_gplIsPermission(r.err)).map(r=>r.job);
  if(again.length&&typeof auth!=='undefined'&&auth&&auth.currentUser){
    try{
      await auth.currentUser.getIdToken(true);
      const second=await _gplRunJobs(again);
      res=res.map(r=>second.find(x=>x.job===r.job)||r);
    }catch(e){}
  }
  // A write that started or finished while we were reading makes this answer suspect: it may
  // pre-date the write. Drop it; one more read runs when the write has settled.
  if(_gpl.writing>0||_gpl.writeSeq!==seq0){_gpl.rerun=true;return{ok:false,skipped:'write-overlap',failed:[]};}
  const now=Date.now(),failedHard=[];
  res.forEach(r=>{
    const k=r.job.key;
    if(k==='inv'){
      if(r.ok&&!(r.snap&&r.snap.metadata&&r.snap.metadata.fromCache)){try{r.job.apply(r.snap);}catch(e){}}
      return;
    }
    const col=_gpl[k];
    if(r.ok){
      const fc=!!(r.snap&&r.snap.metadata&&r.snap.metadata.fromCache);
      if(fc&&_gplColAt(k)>0){col.fromCache=true;_gpl.offline=true;return;}   // never replace a server copy with a device copy
      try{r.job.apply(r.snap);}catch(e){console.warn('[gplReload] could not apply '+r.job.name,e);}
      col.err='';
      if(fc){col.fromCache=true;_gpl.offline=true;}else{col.fromCache=false;col.at=now;}
    }else{
      col.err=_gplReason(r.err);
      if(!r.job.optional)failedHard.push(r.job.name);
    }
  });
  // _posLoadFailed is what the list cards read: success clears a name; a failure is recorded only
  // when there is no copy at all to show (a failed REFRESH keeps the old list and says so in the strip).
  try{
    if(typeof _posLoadFailed!=='undefined'){
      let list=Array.isArray(_posLoadFailed)?_posLoadFailed.slice():null;
      res.forEach(r=>{
        if(r.job.optional||r.job.key==='inv')return;
        const name=r.job.name;
        if(r.ok){if(list)list=list.filter(n=>n!==name);}
        else if(_gplColAt(r.job.key)===0){list=(list||[]);if(list.indexOf(name)<0)list.push(name);}
      });
      if(list)_posLoadFailed=list;
    }
  }catch(e){}
  if(failedHard.length)console.warn('[gplReload] failed:',failedHard.join(', '));
  gplRepaintBodies();
  return{ok:failedHard.length===0,failed:failedHard,offline:_gpl.offline};
}
function _gplReason(e){
  if(_gplIsPermission(e))return'permission denied: check that the published firestore.rules match the repo';
  const m=String(e&&e.message||e||'unknown error');
  return m.length>140?m.slice(0,137)+'...':m;
}
// Re-draws only the list bodies of the tab on screen, never a form or a search box, so a
// background answer cannot cost anyone the thing they are typing.
function gplRepaintBodies(){
  try{
    if(typeof gpnRepaintAll==='function')gpnRepaintAll();   // Stage 7: Out now, the tab counts and an open pass detail
    if(!document.getElementById('gp-tab-content'))return;
    const t=typeof gpActiveTab!=='undefined'?gpActiveTab:'';
    if(t==='outward'&&typeof renderGPPage==='function')renderGPPage();
    else if(t==='returns'&&typeof _gpRenderOutstanding==='function'){_gpRenderOutstanding();if(typeof renderReturnsList==='function')renderReturnsList();}
    else if(t==='registry'&&typeof _gpRegRender==='function')_gpRegRender();
    else if(t==='reports'&&typeof gprPaint==='function')gprPaint();   // Stage 8
    const pa=document.getElementById('gp-pending-approvals');
    if(pa&&typeof _renderGPPendingApprovals==='function')pa.innerHTML=_renderGPPendingApprovals();
    const pane=document.getElementById('gp-pane-'+t);
    if(pane&&pane.dataset&&pane.dataset.gplBuilt==='1')pane.dataset.gplSig=gplSig();
  }catch(e){console.warn('[gplRepaintBodies]',e);}
}
if(typeof window!=='undefined')window.gplRefresh=async function(){
  const r=await gplReload({force:true,inventory:true});
  if(r&&r.skipped)showToast('Saving in progress. Refreshing when it is done.');
  else if(r&&r.offline)showToast('You are offline. Showing the copy saved on this device.',true);
  else if(r&&!r.ok)showToast('Could not refresh '+(r.failed&&r.failed.length?r.failed.join(' and '):'gate pass data')+'. Showing the older copy.',true);
  else if(r&&r.ok)showToast('Gate pass data refreshed.');
  return r;
};
// Called after the page is painted and when a tab opens. Cheap when the copy is young.
function gplEnsureFresh(){
  try{
    if(typeof currentPage!=='undefined'&&currentPage!=='gatepass')return null;
    if(_gpl.busy)return _gpl.busy;
    if(Date.now()-_gpl.writeAt<GPL_WRITE_GRACE_MS)return null;
    const f=gplFreshness();
    if(f.state!=='loading'&&f.state!=='error'&&f.ageMs<GPL_FRESH_MS)return null;
    if(_gpl.lastTry&&Date.now()-_gpl.lastTry<GPL_FRESH_MS)return null;   // after a try (good or bad) wait a minute
    return gplReload({});
  }catch(e){return null;}
}

// ── what changed? one cheap signature of everything the three tabs draw ─────
function gplSig(){
  let h=2166136261>>>0;
  const mix=s=>{for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)>>>0;}};
  const ps=(typeof allPasses!=='undefined'&&Array.isArray(allPasses))?allPasses:[];
  const rs=(typeof allReturns!=='undefined'&&Array.isArray(allReturns))?allReturns:[];
  const qs=(typeof allGPEditRequests!=='undefined'&&Array.isArray(allGPEditRequests))?allGPEditRequests:[];
  mix('P'+ps.length+'R'+rs.length+'Q'+qs.length);
  for(let i=0;i<ps.length;i++){const p=ps[i];if(!p)continue;
    mix((p.id||'')+'|'+(p.rev||0)+'|'+(p.returnedQty==null?'':p.returnedQty)+'|'+(p.expectReturn?1:0)+'|'+(p.returnStatus||'')+'|'+(p.closedAt||'')+'|'+(p.updatedAt||'')+'|'+(p.closedShort?1:0)+'|'+(p.cancelled?1:0)+'|'+(p.voided?1:0)+'|'+(p.willComeBack===true?1:p.willComeBack===false?0:'')+'|'+((p.log&&p.log.length)||0)+';');}
  for(let i=0;i<rs.length;i++){const r=rs[i];if(!r)continue;
    mix((r.id||'')+'|'+(r.status||'')+'|'+(r.returnedQty==null?'':r.returnedQty)+'|'+(r.updatedAt||'')+'|'+(r.voided?1:0)+'|'+(r.rev||0)+';');}
  for(let i=0;i<qs.length;i++){const q=qs[i];if(!q)continue;mix((q.id||'')+'|'+(q.status||'')+';');}
  return h.toString(36)+'.'+ps.length+'.'+rs.length;
}

// ── tab panes: build once, show again; rebuild only when the data changed ────
const _GPL_PANES=['outward','returns','registry'];
function gplPaneEnter(tab){
  let target;
  try{target=document.getElementById('gp-pane-'+(_GPL_PANES.indexOf(tab)>=0?tab:'other'));}catch(e){target=null;}
  if(!target)return null;
  _GPL_PANES.concat(['other']).forEach(t=>{
    const e=document.getElementById('gp-pane-'+t);
    if(e&&e.style)e.style.display=(e===target)?'':'none';
  });
  // Only Outward keeps its pane: its form holds what a person is typing. Returns and Registry cost about
  // 1-2 ms and 12-55 KB of HTML to rebuild (measured, tests/gatepass-speed.test.js notes), and Returns
  // is DEFINED to start unfiltered and unselected each time it is opened, so they are rebuilt as before.
  if(tab!=='outward')return{el:target,mode:'build',commit(){}};
  const sig=gplSig();
  const ds=target.dataset||(target.dataset={});
  const mode=ds.gplBuilt!=='1'?'build':(ds.gplSig!==sig?'refresh':'show');
  return{el:target,mode,commit(){ds.gplBuilt='1';ds.gplSig=sig;}};
}
// End of every switchGPTab: paint the line, and start the background read when the copy is old.
function gplTabShown(){
  gplPaintStrip();
  _gplT(()=>{gplEnsureFresh();},0);
}

// ── after a write: patch memory instead of re-reading seven collections ──────
function gplMarkWrite(){_gpl.writeSeq++;_gpl.writeAt=Date.now();}
// The pass the issue transaction just wrote. The fabric engine has already patched the stock
// and movements it changed (_fabInvUpsert), so nothing else needs reading.
function gplAfterIssue(rec){
  if(!rec||!rec.id)return false;
  try{
    gplMarkWrite();
    allPasses=[rec].concat((Array.isArray(allPasses)?allPasses:[]).filter(p=>p&&p.id!==rec.id));
    return true;
  }catch(e){return false;}
}

// ── write handlers: offline pre-check + write bookkeeping ───────────────────
const _GPL_WRITERS={
  submitGP:{what:'Issuing a pass'},submitReturn:{what:'Recording a return'},vgpNextGo:{what:'Making a gate pass'},
  gpActConfirm:{what:'This change'},
  gpTrackReturn:{what:'Tracking a return',obj:true},gpCloseShort:{what:'Closing a pass',obj:true},gpReopen:{what:'Reopening a pass',obj:true},
  submitGPEdit:{what:'Saving this edit'},requestDeleteGP:{what:'This request'},gpRetModalGo:{what:'This change to a return'},
  gpApproveRequest:{what:'Approving this request'},gpRejectRequest:{what:'Rejecting this request'},
  // Stage 3 (js/gp-edit.js loads after this file and calls gplWrapWrites() again at its end).
  gpeEditGo:{what:'Saving this edit'},gpeRemoveGo:{what:'Removing this pass',obj:true},gpeDeleteGo:{what:'Deleting this pass',obj:true},
  gpeReturnRequestGo:{what:'This request',obj:true},gpeRejectGo:{what:'Rejecting this request',obj:true}
};
// Only the transactions refuse offline (they cannot queue); the plain edits are still counted as writes.
const _GPL_NEEDS_NET=['submitGP','submitReturn','vgpNextGo','gpActConfirm','gpTrackReturn','gpCloseShort','gpReopen','gpRetModalGo','gpeEditGo','gpeRemoveGo','gpeDeleteGo','gpeReturnRequestGo','gpeRejectGo'];
function gplWrapWrites(){
  if(typeof window==='undefined')return;   // required from node for the pure day helpers
  Object.keys(_GPL_WRITERS).forEach(name=>{
    const orig=window[name];
    if(typeof orig!=='function'||orig.__gpl)return;
    const cfg=_GPL_WRITERS[name];
    const w=async function(){
      if(_GPL_NEEDS_NET.indexOf(name)>=0){
        let off=false;try{off=typeof navigator!=='undefined'&&navigator.onLine===false;}catch(e){}
        if(off){
          const msg='You are offline. '+cfg.what+' needs a connection, so nothing was saved. What you entered is kept.';
          showToast(msg,true);
          return cfg.obj?{ok:false,code:'offline',error:msg}:undefined;
        }
      }
      _gpl.writing++;_gpl.writeSeq++;
      try{return await orig.apply(this,arguments);}
      finally{
        _gpl.writing--;_gpl.writeSeq++;_gpl.writeAt=Date.now();
        if(_gpl.writing===0&&_gpl.rerun){_gpl.rerun=false;_gplT(()=>{gplReload({});},GPL_WRITE_GRACE_MS);}
      }
    };
    w.__gpl=true;
    window[name]=w;
  });
}
function gplInit(){
  try{gplWrapWrites();}catch(e){console.warn('[gplInit] wrap',e);}
  // The Retry button on a list's error card (Stage 4's gpRetryLoad, when present) re-reads only
  // what this page needs instead of all seven collections.
  try{
    const old=window.gpRetryLoad;
    if(typeof old==='function'&&!old.__gpl){
      const r=async function(){await gplReload({force:true});gplRepaintBodies();};
      r.__gpl=true;window.gpRetryLoad=r;
    }
  }catch(e){}
  try{
    if(typeof document!=='undefined'&&document.addEventListener&&!_gpl.vis){
      _gpl.vis=true;
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)gplEnsureFresh();});
      if(typeof window.addEventListener==='function')window.addEventListener('online',()=>{_gpl.offline=false;gplPaintStrip();gplEnsureFresh();});
    }
  }catch(e){}
}
gplInit();

if(typeof module!=='undefined'&&module.exports){
  module.exports={gplDayOfMs,gplTodayPkt,gplTimePkt,gplDayValid,gplAddDays,gplIsOverdue,gplAgeText};
}
