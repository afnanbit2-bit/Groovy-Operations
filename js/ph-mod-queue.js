/* ─────────────────────────────────────────────────────────────────────────
   Production Ops ▸ PO Queue (12 Oct 2026) -- the tile board.  Tab id `queue` in js/ph-ui.js's PH_TABS.

   What it is (QC Department phase 4): every NEW-STYLE (flow:2) PO as a tile in the five-step lifecycle: Draft, In progress,
   Live (made live, QC not started), QC (receiving started), Done (closed in the last 7 days). Cancelled POs are hidden and
   counted. Each tile: PO number, article code and name, quantity, season, the step's facts (draft age, rolls held, waiting for
   QC, in QC since, closed), the manager's marks, and the data-entry clock chips. Older POs are not monitored (one honest line).

   What it writes -- and ONLY this:
     PLAN   js/ph-write.js phSaveCutJob(): po_cut_jobs/{PO-nnn} plus the pos/{id}/history row, in one
            transaction. Managers only (afnan, ammar, mustafa), offered on In progress tiles. Nothing else here ever writes.
   (The owner's force-advance was removed: a new-style PO moves by data entry, make-live and the QC close, never by a stage override.)
   The cutting floor's Kashif (login `uzaib`, a viewer) sees this tab too, READ-ONLY: no Plan button is ever drawn for him.
   (Phase 5: the Drafts sub-panel and js/ph-mod-drafts.js are gone; a new PO is a flow:2 draft made on the PO page.)

   Honesty rules (CLAUDE.md "Loading must never hang"): the pos read is this file's own, bounded and
   timed out; it NEVER rejects; a read that failed is named and prints no number and no tiles, and a
   refresh that failed keeps the old tiles but says so and when they are from. Cut plans / masters that
   failed to load read not loaded, never "unassigned". Days are PKT strings (ph-core). Every stored
   string reaches the page through textContent; nothing here parses a string as HTML. Globals are
   phq / _phq / PHQ_ prefixed (classic scripts, ONE lexical scope with ph-core / ph-data / ph-write /
   ph-ui, which this file reuses and does not copy or edit).
   ───────────────────────────────────────────────────────────────────────── */

/* QC Department phase 4 (16 Dec 2026): the board is the FIVE-STEP lifecycle of a new-style PO (js/po-flow.js poFlowLifecycle):
   Draft, In progress, Live (made live, QC not started), QC (receiving started), Done (closed in the last PHQ_DONE_DAYS days).
   Production Ops monitors flow:2 POs only, so the six legacy stage lanes, the reserved / completed side lanes, the "later stages" line and
   the owner's force-advance are gone from here (they only ever held older POs; the PO Registry still shows those). */
const PHQ_STEPS=Object.freeze([
  Object.freeze({id:'draft',     n:1,label:phI18nD('queue.step_draft'),     sub:phI18nD('queue.step_draft_sub')}),
  Object.freeze({id:'inprogress',n:2,label:phI18nD('queue.step_inprogress'),sub:phI18nD('queue.step_inprogress_sub')}),
  Object.freeze({id:'live',      n:3,label:phI18nD('queue.step_live'),      sub:phI18nD('queue.step_live_sub')}),
  Object.freeze({id:'qc',        n:4,label:phI18nD('queue.step_qc'),        sub:phI18nD('queue.step_qc_sub')}),
  Object.freeze({id:'done',      n:5,label:phI18nD('queue.step_done'),      sub:phI18nD('queue.step_done_sub')})
]);
const PHQ_UNKNOWN_STEP=Object.freeze({id:'unknown',n:0,label:phI18nD('queue.lane_unknown'),sub:''});
const PHQ_DONE_DAYS=7;            // a closed PO stays in Done this long
const PHQ_LANE_CAP=40;            // tiles drawn per lane before "Show more"
const PHQ_POS_LIMIT=1000;         // newest POs read
const PHQ_STALE_MS=60000;         // a visit to the tab after this long re-reads the POs
const PHQ_TIMEOUT_MS=20000;
const PHQ_MONTHS=Object.freeze(['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']);

/* ── who ──────────────────────────────────────────────────────────────── */
function _phqUser(u){
  if(u!==undefined)return typeof u==='string'?u:'';
  return(typeof session!=='undefined'&&session&&typeof session.u==='string')?session.u:'';
}
// Plan = write a cut plan: managers only. Fails closed when the data layer did not load.
function phqCanPlan(u){return typeof phCanManage==='function'&&phCanManage(_phqUser(u))===true;}
/* ── small helpers (pure) ──────────────────────────────────────────────── */
function _phqStr(x){return typeof phStr==='function'?phStr(x):(x==null?'':String(x));}
function _phqDayLabel(day,today){
  if(typeof phIsDay!=='function'||!phIsDay(day))return'';
  const y=day.slice(0,4),m=+day.slice(5,7),d=+day.slice(8,10);
  return d+' '+PHQ_MONTHS[m-1]+(today&&today.slice(0,4)!==y?' '+y:'');
}
// HH:MM in Pakistan time (fixed UTC+5) for a moment in ms.
function _phqClock(ms){
  if(typeof ms!=='number'||!isFinite(ms))return'';
  const d=new Date(ms+5*3600000);
  const p=function(n){return(n<10?'0':'')+n;};
  return p(d.getUTCHours())+':'+p(d.getUTCMinutes());
}
// The id a PO is stored under (= its document id). Plan / advance need the PO-nnn shape.
function _phqIdOf(po){return _phqStr(po&&(po.fbKey||po.id)).trim();}
function _phqPlannable(id){return /^PO-[0-9]{3,}$/.test(id);}

/* ── the model: ONE pure function, no DOM, no clock unless given ───────── */
// phqModel(pos, jobs, o) -> {tiles:[...all non-cancelled], pipeline, cancelled, lanes:{id:[tile]}}
//   pos: array of PO docs (with fbKey) | jobs: array of po_cut_jobs rows (with fbKey) or null (not loaded)
//   o: {now(ms), settings (resolved), jobsLoaded}
function phqModel(pos,jobs,o){
  const x=o||{};
  const now=typeof x.now==='number'&&isFinite(x.now)?x.now:Date.now();
  const today=phDay(now);
  const S=typeof phSettings==='function'?phSettings(x.settings||{}):(x.settings||{});
  const legacyN=phLegacyCount(pos);
  const list=Array.isArray(pos)?phMonitoredRows(pos):[];
  const jobBy=Object.create(null);
  (Array.isArray(jobs)?jobs:[]).forEach(function(j){if(j&&j.fbKey)jobBy[j.fbKey]=j;});
  const pipeline=phPipeline(list);
  const tiles=[];
  let cancelled=0,doneOlder=0;
  list.forEach(function(p){
    const st=phStageOf(p);
    if(st===null)return;
    if(st==='cancelled'){cancelled++;return;}
    const t=phqTileOf(p,jobBy[_phqIdOf(p)]||null,{today:today,now:now,S:S,jobsLoaded:x.jobsLoaded!==false&&Array.isArray(jobs)});
    // Done is the last PHQ_DONE_DAYS days: a PO closed longer ago (or with no recorded close time, which cannot be shown to be recent) is counted apart
    if(t.lane==='done'&&(t.doneMs===null||now-t.doneMs>PHQ_DONE_DAYS*86400000)){doneOlder++;return;}
    tiles.push(t);
  });
  const lanes={unknown:[]};
  PHQ_STEPS.forEach(function(l){lanes[l.id]=[];});
  tiles.forEach(function(t){(lanes[t.lane]||lanes.unknown).push(t);});
  Object.keys(lanes).forEach(function(k){lanes[k].sort(_phqTileCmp);});
  return{legacy:legacyN,tiles:tiles,pipeline:pipeline,cancelled:cancelled,doneOlder:doneOlder,lanes:lanes,today:today,settings:S};
}
function _phqTileCmp(a,b){
  if(a.entry&&b.entry&&a.entry.overdue!==b.entry.overdue)return a.entry.overdue?-1:1;   // data entry: overdue first, then the oldest
  if(a.lane==='done'&&b.lane==='done'&&a.doneMs!==b.doneMs)return(b.doneMs||0)-(a.doneMs||0);   // Done: newest close first
  const pa=a.plan.day||'9999-99-99',pb=b.plan.day||'9999-99-99';
  if(pa!==pb)return pa<pb?-1:1;
  if(a.ts!==b.ts)return a.ts<b.ts?-1:1;
  return a.id<b.id?-1:a.id>b.id?1:0;
}
function phqTileOf(po,job,x){
  const stage=phStageOf(po);
  const id=_phqIdOf(po);
  const planDay=job&&phIsDay(job.plannedCutDate)?job.plannedCutDate:null;
  const onHold=typeof phPoOnHold==='function'&&phPoOnHold(id);
  const lc=typeof poFlowLifecycle==='function'?poFlowLifecycle(po,{passes:null,now:x.now,settings:x.S,onHold:onHold}):null;
  const step=lc&&lc.step!=='cancelled'?lc.step:'unknown';
  const u=phPoUnits(po);
  const season=phSeasonOf(Object.assign({},po,{plannedCutDate:planDay||po.plannedCutDate}));
  const qcDone=po.stages&&po.stages.qc?phMs(po.stages.qc.doneAt):null;
  const tile={
    id:id,po:_phqStr(po.id||id),fbKey:id,code:_phqStr(po.code!=null?po.code:po.articleCode).trim(),name:_phqStr(po.name).trim(),
    stage:stage,lane:step,step:step,flow:true,units:u.units,unitsBasis:u.basis,
    ts:phMs(po.ts)||0,
    season:{key:season.key,label:season.key?phSeasonLabel(season.key):'No season',lkey:season.key?null:'queue.no_season',guess:!!season.guess&&season.key!==null},
    afloat:step==='inprogress',
    plan:{day:planDay,masterId:job&&job.masterId?_phqStr(job.masterId):null,masterName:job?_phqStr(job.masterName).trim():'',status:job?_phqStr(job.status):'',rev:job&&typeof job.rev==='number'?job.rev:null,exists:!!job},
    age:null,delay:{level:'none',text:'',delayed:false},doneMs:qcDone,facts:[]
  };
  const f=lc?lc.flow:null,facts=tile.facts;
  const dur=function(ms){const h=Math.max(0,Math.floor((x.now-ms)/3600000));return h<24?{key:'queue.dur_h',n:h}:{key:'queue.dur_d',n:Math.floor(h/24)};};
  if(step==='draft'||step==='inprogress'){
    tile.entry={state:f.state,due:f.due,overdue:f.overdue,stale:f.stale};
    if(f.overdue)tile.delay={level:'overdue',text:'',delayed:true};   // data entry past its 48 hours is the one delay left on the board (its badge is drawn from tile.entry)
    if(step==='draft'&&tile.ts)facts.push({key:'queue.f_draft_age',dur:dur(tile.ts)});
    if(step==='inprogress'){
      const ce=po.cutEntry&&typeof po.cutEntry==='object'?po.cutEntry:{};
      if(Array.isArray(ce.rolls)&&ce.rolls.length)facts.push({key:'queue.f_rolls_held'});
      const sz=ce.sizes&&typeof ce.sizes==='object'?Object.keys(ce.sizes).some(function(k){return Number(ce.sizes[k])>0;}):false;
      if(sz)facts.push({key:'queue.f_sizes_entered'});
    }
  }else if(step==='live'){
    const since=phMs(po.cutAt)||phMs(po.liveAt);
    if(since)facts.push({key:'queue.f_waiting_qc',dur:dur(since)});
  }else if(step==='qc'){
    if(typeof po.qcStartedAt==='number')facts.push({key:'queue.f_qc_since',day:_phqDayLabel(phDay(po.qcStartedAt),x.today)});
  }else if(step==='done'){
    if(qcDone!==null)facts.push({key:'queue.f_closed',day:_phqDayLabel(phDay(qcDone),x.today)});
  }
  if(onHold){tile.onHold=true;tile.delay={level:'none',text:'',delayed:false};}   // shown as "On hold" by the marks badge, never as a delay
  return tile;
}

/* ── filters (pure) ────────────────────────────────────────────────────── */
// f: {season:'' | 'none' | key, master:'' | '__none' | masterKey, q:'', delayed:false}
function phqFilterTiles(tiles,f){
  const F=f||{};
  const q=_phqStr(F.q).trim().toLowerCase();
  return tiles.filter(function(t){
    if(F.season){if(F.season==='none'){if(t.season.key!==null)return false;}else if(t.season.key!==F.season)return false;}
    if(F.master){
      if(F.master==='__none'){if(t.plan.masterName)return false;}
      else if(phMasterKey(t.plan.masterName)!==F.master)return false;
    }
    if(q&&(t.code+' '+t.name+' '+t.po+' '+t.id).toLowerCase().indexOf(q)<0)return false;
    if(F.delayed&&!t.delayed&&!t.delay.delayed)return false;
    return true;
  });
}

/* ── state ─────────────────────────────────────────────────────────────── */
let _phqPos={state:'idle',rows:null,at:0,err:null,truncated:false,stale:false};
let _phqPosP=null;
let _phqF={season:'',master:'',q:'',delayed:false};
let _phqShowAll={};
let _phqDlg=null;               // the open body-level dialog {node, opener}
let _phqBoardEl=null;
let _phqCountEl=null;

// WP11: the one read of `pos` this tab holds, for the other Production Ops screens that list flow:2 POs (a copy of the state, never the live object)
function phqPosSnapshot(){return Object.assign({},_phqPos);}
function _phqTimeout(p,ms){
  if(typeof _phWithTimeout==='function')return _phWithTimeout(p,ms);
  return p;
}
function _phqErr(e){
  if(typeof phErrInfo==='function')return phErrInfo(e);
  return{code:e&&e.code?String(e.code):'',message:e&&e.message?String(e.message):String(e),permission:false,quota:false};
}
async function _phqReadPos(){
  const snap=await _phqTimeout(getDocs(query(collection(db,'pos'),orderBy('ts','desc'),limit(PHQ_POS_LIMIT))),PHQ_TIMEOUT_MS);
  // an answer from this device's offline copy is not a read of the collection
  if(snap&&snap.metadata&&snap.metadata.fromCache===true){const e=new Error('the read was answered from this device\'s offline copy');e.code='from-cache';throw e;}
  const docs=(snap&&snap.docs)||[];
  return{rows:docs.map(function(d){return Object.assign({},d.data(),{fbKey:d.id});}),truncated:docs.length>=PHQ_POS_LIMIT};
}
// Read the POs (the existing `pos` collection, read-only). NEVER rejects. A failed read keeps older rows (if any)
// and records the error; it never turns into an empty list. Concurrent calls share one read.
function phqLoadPos(force){
  if(_phqPosP)return _phqPosP;
  if(!force&&_phqPos.state==='ok'&&!_phqPos.stale&&Date.now()-_phqPos.at<PHQ_STALE_MS)return Promise.resolve(_phqPos);
  _phqPos.state='loading';
  const p=(async function(){
    let r=null,err=null;
    try{r=await _phqReadPos();}
    catch(e){
      err=_phqErr(e);
      // one retry behind a forced token refresh, for a permission failure only (ph-data.js, js/pos.js loadData)
      if(err.permission&&typeof auth!=='undefined'&&auth&&auth.currentUser&&typeof auth.currentUser.getIdToken==='function'){
        try{await auth.currentUser.getIdToken(true);r=await _phqReadPos();err=null;}catch(e2){err=_phqErr(e2);}
      }
    }
    if(err){
      _phqPos={state:'error',rows:_phqPos.rows,at:_phqPos.at,err:err,truncated:_phqPos.truncated,stale:true};
      if(typeof console!=='undefined')console.warn('[ph-mod-queue] pos read failed:',err.code||err.message);
    }else{
      _phqPos={state:'ok',rows:r.rows,at:Date.now(),err:null,truncated:r.truncated,stale:false};
    }
    return _phqPos;
  })().catch(function(e){
    _phqPos={state:'error',rows:_phqPos.rows,at:_phqPos.at,err:_phqErr(e),truncated:_phqPos.truncated,stale:true};
    return _phqPos;
  }).then(function(v){_phqPosP=null;return v;});
  _phqPosP=p;
  return p;
}
function _phqPosErrText(){
  const e=_phqPos.err;if(!e)return'';
  return phI18nErr(_phqPosErrPlain(e));
}
function _phqPosErrPlain(e){
  if(e.permission)return'pos: could not be read - the signed-in account is refused. Retry; if it persists, check the published firestore.rules.';
  if(e.code==='from-cache')return'pos: only this device\'s offline copy was available, so it was not read - get a connection and retry.';
  if(e.code==='timeout')return'pos: the read did not finish in '+Math.round(PHQ_TIMEOUT_MS/1000)+'s - check the connection and retry.';
  if(e.quota)return'pos: the Firestore read quota is used up - retry later.';
  return'pos: read failed ('+(e.message||e.code||'unknown')+').';
}
// Is the queue still the tab on screen? (A read that settles after the person left repaints nothing.)
function _phqIsHere(){
  return typeof _phUiTab==='undefined'||_phUiTab==='queue';
}

/* ── the tab ───────────────────────────────────────────────────────────── */
let _phqSeenUser='';
function phqRender(host,ctx){
  _phqCloseDlg();
  // another person on the same page load (sign out / in without a reload) starts from their own defaults
  if(_phqSeenUser&&_phqSeenUser!==ctx.user){_phqF={season:'',master:'',q:'',delayed:false};_phqPos={state:'idle',rows:null,at:0,err:null,truncated:false,stale:false};}
  _phqSeenUser=ctx.user;
  const manage=phqCanPlan(ctx.user)&&ctx.canManage!==false;
  const el=ctx.el;
  const head=el('header','ph-head');
  const row=el('div','ph-head-row',null,[el('h2','ph-title',phI18nD('shell.tab_queue'))]);
  if(!manage&&(typeof phViewChipOn!=='function'||phViewChipOn(ctx)))row.appendChild(el('span','ph-chip ph-chip-view',phI18nD('shell.view_only')));
  head.appendChild(row);
  head.appendChild(el('p','ph-blurb',manage
    ?phI18nD('queue.blurb_mgr')
    :phI18nD('queue.blurb_floor')));
  host.appendChild(head);
  const body=el('div','phq-body');host.appendChild(body);
  _phqBoard(body,ctx,manage);
}
function _phqCard(title,kids){
  const c=phEl('section','ph-card');
  if(title)c.appendChild(phEl('h3','ph-card-title',title));
  (kids||[]).forEach(function(k){if(k)c.appendChild(k);});
  return c;
}
function _phqErrCard(title,msg,btn){
  const c=phEl('section','ph-card ph-card-err');c.setAttribute('role','alert');
  c.appendChild(phEl('h3','ph-card-title',title));
  c.appendChild(phEl('p','ph-note',msg));
  if(btn)c.appendChild(btn);
  return c;
}
function _phqBtn(cls,text,onclick,attrs){
  const b=phEl('button',cls,text);b.setAttribute('type','button');
  if(attrs)Object.keys(attrs).forEach(function(k){b.setAttribute(k,attrs[k]);});
  if(onclick)b.addEventListener('click',onclick);
  return b;
}

/* ── the board sub-tab ─────────────────────────────────────────────────── */
function _phqBoard(body,ctx,manage){
  // start (or refresh) the read; the tab repaints itself when it settles
  // A failed read is NOT retried on its own (that would loop on a persistent refusal): only the Retry button re-reads.
  const due=_phqPos.state==='idle'||(_phqPos.state==='ok'&&(_phqPos.stale||Date.now()-_phqPos.at>=PHQ_STALE_MS));
  if(due&&!_phqPosP){
    phqLoadPos(false).then(function(){if(_phqIsHere())ctx.repaint();});
  }
  const loading=!!_phqPosP;
  if(typeof phmkNoteNode==='function'){const mn=phmkNoteNode();if(mn)body.appendChild(mn);}
  if(typeof phhEnsure==='function'&&typeof phhSources==='function'&&phhSources().gatepasses.state==='idle')phhEnsure(false).then(function(){if(_phqIsHere())ctx.repaint();});   // the gate passes date a PO's time at cutting
  if(_phqPos.rows===null){
    if(_phqPos.state==='error'&&!loading){
      body.appendChild(_phqErrCard(phI18nD('queue.could_not_read'),_phqPosErrText(),_phqBtn('ph-btn ph-btn-primary',phI18nD('shell.retry'),function(){phqLoadPos(true).then(function(){ctx.repaint();});ctx.repaint();})));
    }else{
      const w=phEl('div','ph-skelwrap');w.setAttribute('aria-busy','true');w.setAttribute('role','status');w.setAttribute('aria-label',phI18nAttr(phI18nD('shell.loading_pos')));
      ['ph-skel-t','ph-skel-a','ph-skel-b'].forEach(function(c){w.appendChild(phEl('div','gv-skel ph-skel '+c));});
      body.appendChild(w);
    }
    return;
  }
  if(_phqPos.state==='error'&&!loading){
    body.appendChild(_phqErrCard(phI18nD('queue.could_not_refresh'),phI18nD('queue.err_plus_showing',{err:_phqPosErrText(),time:_phqClock(_phqPos.at)}),
      _phqBtn('ph-btn',phI18nD('shell.retry'),function(){phqLoadPos(true).then(function(){ctx.repaint();});ctx.repaint();})));
  }
  const settingsInfo=typeof phSettingsInfo==='function'?phSettingsInfo():{known:false,settings:{}};
  const jobsG=ctx.get('jobs'),mastersG=ctx.get('masters');
  const m=phqModel(_phqPos.rows,jobsG.ok?jobsG.rows:null,{settings:settingsInfo.settings,jobsLoaded:jobsG.ok,firstIssueById:typeof phhFirstIssueNow==='function'?phhFirstIssueNow():null});
  // 1. read state notes (a stage that failed says so; it never reads as "none")
  const notes=phEl('div','phq-notes');
  if(_phqPos.truncated)notes.appendChild(phEl('p','phq-note phq-warn',phI18nD('queue.only_newest',{n:PHQ_POS_LIMIT})));
  if(!jobsG.ok)notes.appendChild(phEl('p','phq-note phq-warn',phI18nD('queue.jobs_not_loaded')));
  if(!mastersG.ok)notes.appendChild(phEl('p','phq-note phq-warn',phI18nD('queue.masters_not_loaded')));
  if(!settingsInfo.known)notes.appendChild(phEl('p','phq-note',phI18nD('queue.settings_not_loaded')));
  if(notes.firstChild)body.appendChild(notes);
  if(typeof phLegacyNote==='function'){const ln=phLegacyNote(m.legacy);if(ln)body.appendChild(ln);}   // older POs are not monitored: one honest line
  // 2. the pipeline strip (all POs, before any filter)
  body.appendChild(_phqPipelineStrip(m,loading));
  // 3. filters
  body.appendChild(_phqFilters(m,ctx,mastersG,jobsG));
  // 4. the board
  const boardEl=phEl('div','phq-boardwrap');boardEl.id='phq-board';
  body.appendChild(boardEl);
  _phqBoardEl=boardEl;
  _phqPaintBoard(m,ctx,manage,jobsG.ok);
  body.appendChild(phEl('p','phq-foot',phI18nD('queue.explain')));
}
function _phqPipelineStrip(m,loading){
  const p=m.pipeline;
  const strip=phEl('div','phq-strip');strip.setAttribute('role','group');strip.setAttribute('aria-label',phI18nAttr(phI18nD('queue.aria_pipeline')));
  const chip=function(cls,text,title){const c=phEl('span','ph-chip '+cls,text);if(title)c.setAttribute('title',phI18nAttr(title));return c;};
  if(p.state!=='ok'){strip.appendChild(chip('ph-chip-wait',phI18nD(typeof m.legacy==='number'&&m.legacy>0?'queue.no_new_pos':'queue.no_pos_read')));return strip;}
  strip.appendChild(chip('ph-chip-wait',phI18nD('queue.chip_afloat',{pos:p.afloat.pos,w:phI18nD(p.afloat.pos===1?'queue.w_po_one':'queue.w_po_many'),units:p.afloat.units.toLocaleString('en-US')}),phI18nD('queue.afloat_tip')));
  strip.appendChild(chip('ph-chip-wait',phI18nD('queue.chip_inprod',{pos:p.inProduction.pos,units:p.inProduction.units.toLocaleString('en-US')}),phI18nD('queue.in_production_tip')));
  const entryN=m.tiles.filter(function(t){return !!t.entry;}).length,entryDrafts=m.tiles.filter(function(t){return t.entry&&t.entry.state==='draft';}).length;
  strip.appendChild(chip('ph-chip-wait',phI18nD('queue.entry_n',{n:entryN})));
  strip.appendChild(chip('ph-chip-wait',phI18nD('queue.reserved_n',{n:Math.max(0,p.counts.reserved-entryDrafts)})));   // a flow:2 draft is counted in Data entry, not here
  strip.appendChild(chip('ph-chip-wait',phI18nD('queue.completed_n',{n:p.counts.completed})));
  if(m.cancelled)strip.appendChild(chip('ph-chip-wait',phI18nD('queue.cancelled_hidden',{n:m.cancelled})));
  if(p.unknown)strip.appendChild(chip('ph-chip-bad',phI18nD('queue.unrecognised_n',{n:p.unknown})));
  if(p.noUnits)strip.appendChild(chip('ph-chip-wait',phI18nD('queue.without_qty',{n:p.noUnits})));
  if(loading)strip.appendChild(chip('ph-chip-wait',phI18nD('shell.refreshing')));
  return strip;
}
function _phqSeasonOptions(m){
  const seen=Object.create(null),out=[];
  m.tiles.forEach(function(t){
    const k=t.season.key===null?'none':t.season.key;
    if(!seen[k]){seen[k]=true;out.push({key:k,label:t.season.label});}
  });
  out.sort(function(a,b){return a.label<b.label?-1:a.label>b.label?1:0;});
  return out;
}
function _phqMasterOptions(m,mastersG){
  const seen=Object.create(null),out=[];
  const add=function(name){const n=_phqStr(name).trim();if(!n)return;const k=phMasterKey(n);if(!seen[k]){seen[k]=true;out.push({key:k,label:n});}};
  if(mastersG.ok)mastersG.rows.forEach(function(r){add(r.name);});
  m.tiles.forEach(function(t){add(t.plan.masterName);});
  out.sort(function(a,b){return a.label<b.label?-1:a.label>b.label?1:0;});
  return out;
}
function _phqFilters(m,ctx,mastersG,jobsG){
  const bar=phEl('div','phq-filters');bar.setAttribute('role','search');bar.setAttribute('aria-label',phI18nAttr(phI18nD('queue.filter_label')));
  const field=function(label,node){const f=phEl('label','phq-field');f.appendChild(phEl('span','phq-flabel',label));f.appendChild(node);return f;};
  const mkSel=function(cls,opts,cur,onchange){
    const s=phEl('select','phq-sel '+cls);
    opts.forEach(function(o){const op=phEl('option','',o.label);op.setAttribute('value',o.key);if(o.key===cur)op.setAttribute('selected','selected');s.appendChild(op);});
    s.value=cur;
    s.addEventListener('change',function(){onchange(s.value);});
    return s;
  };
  const sOpts=[{key:'',label:phI18nD('queue.all_seasons')}].concat(_phqSeasonOptions(m));
  const seasonSel=mkSel('phq-f-season',sOpts,_phqF.season,function(v){_phqF.season=v;_phqRepaintBoard(ctx);});
  const mOpts=[{key:'',label:phI18nD('queue.all_masters')},{key:'__none',label:jobsG.ok?phI18nD('queue.unassigned'):phI18nD('queue.unassigned_plans_not_loaded')}].concat(_phqMasterOptions(m,mastersG));
  const masterSel=mkSel('phq-f-master',mOpts,_phqF.master,function(v){_phqF.master=v;_phqRepaintBoard(ctx);});
  const q=phEl('input','phq-in phq-f-q');q.setAttribute('type','search');q.setAttribute('placeholder',phI18nAttr(phI18nD('queue.search_placeholder')));q.setAttribute('aria-label',phI18nAttr(phI18nD('queue.search_label')));
  q.value=_phqF.q;
  const onq=function(){_phqF.q=q.value;_phqRepaintBoard(ctx);};
  q.addEventListener('input',onq);
  const dl=phEl('label','phq-check');
  const cb=phEl('input','phq-f-delayed');cb.setAttribute('type','checkbox');if(_phqF.delayed){cb.setAttribute('checked','checked');cb.checked=true;}
  cb.addEventListener('change',function(){_phqF.delayed=!!cb.checked;_phqRepaintBoard(ctx);});
  dl.appendChild(cb);dl.appendChild(phEl('span','',phI18nD('queue.delayed_only')));
  const refresh=_phqBtn('ph-btn phq-refresh',phI18nD('shell.refresh'),function(){phqLoadPos(true).then(function(){ctx.repaint();});ctx.repaint();});
  const count=phEl('span','phq-count');count.id='phq-count';count.setAttribute('role','status');_phqCountEl=count;
  bar.appendChild(field(phI18nD('queue.f_season'),seasonSel));bar.appendChild(field(phI18nD('queue.f_master'),masterSel));bar.appendChild(field(phI18nD('queue.f_search'),q));
  bar.appendChild(dl);bar.appendChild(refresh);bar.appendChild(count);
  return bar;
}
// A filter changed: repaint the board only (the inputs, and the caret in the search box, stay where they are).
function _phqRepaintBoard(ctx){
  if(!_phqBoardEl||_phqPos.rows===null)return;
  const settingsInfo=typeof phSettingsInfo==='function'?phSettingsInfo():{known:false,settings:{}};
  const jobsG=ctx.get('jobs');
  const m=phqModel(_phqPos.rows,jobsG.ok?jobsG.rows:null,{settings:settingsInfo.settings,jobsLoaded:jobsG.ok,firstIssueById:typeof phhFirstIssueNow==='function'?phhFirstIssueNow():null});
  _phqPaintBoard(m,ctx,phqCanPlan(ctx.user)&&ctx.canManage!==false,jobsG.ok);
}
function _phqPaintBoard(m,ctx,manage,jobsOk){
  const host=_phqBoardEl;if(!host)return;
  phClear(host);
  let shown=0,total=m.tiles.length;
  const filtered={};
  PHQ_STEPS.concat([PHQ_UNKNOWN_STEP]).forEach(function(l){filtered[l.id]=phqFilterTiles(m.lanes[l.id],_phqF);shown+=filtered[l.id].length;});
  const cnt=_phqCountEl;
  if(cnt)phI18nSet(cnt,shown===total?phI18nD('queue.count_all',{n:total,w:phI18nD(total===1?'queue.w_po_one':'queue.w_po_many')}):phI18nD('queue.count_of',{shown:shown,total:total}));
  if(!total){host.appendChild(_phqCard(phI18nD('queue.no_pos'),[phEl('p','ph-note',phI18nD(typeof m.legacy==='number'&&m.legacy>0?'queue.no_pos_msg_new':'queue.no_pos_msg'))]));return;}
  const board=phEl('div','phq-board');board.setAttribute('role','list');board.setAttribute('aria-label',phI18nAttr(phI18nD('queue.lifecycle_aria')));
  PHQ_STEPS.forEach(function(l){board.appendChild(_phqLane(l,m.lanes[l.id],filtered[l.id],ctx,manage,jobsOk,m));});
  if(m.lanes.unknown.length)board.appendChild(_phqLane(PHQ_UNKNOWN_STEP,m.lanes.unknown,filtered.unknown,ctx,manage,jobsOk,m));
  host.appendChild(board);
  if(m.doneOlder)host.appendChild(phEl('p','phq-later',phI18nD('queue.done_older',{n:m.doneOlder,d:PHQ_DONE_DAYS})));
}
function _phqLane(l,all,list,ctx,manage,jobsOk,m){
  const lane=phEl('section','phq-lane');lane.setAttribute('data-lane',l.id);lane.setAttribute('role','listitem');
  const count=list.length===all.length?String(all.length):list.length+' of '+all.length;
  const hb=phEl('div','phq-lane-head');
  const nm=phEl('div','phq-lane-ttl');
  const nmRow=phEl('span','phq-lane-nrow');
  if(l.n)nmRow.appendChild(phEl('span','phq-lane-n',String(l.n)));
  nmRow.appendChild(phEl('span','phq-lane-name',l.label));
  nm.appendChild(nmRow);
  if(l.sub)nm.appendChild(phEl('span','phq-lane-sub',l.sub));
  hb.appendChild(nm);
  hb.appendChild(phEl('span','phq-lane-count',count));
  lane.appendChild(hb);
  const ul=phEl('ul','phq-tiles');
  if(!list.length){ul.appendChild(phEl('li','phq-empty',all.length?phI18nD('queue.no_match'):phI18nD('queue.nothing_here')));}
  const cap=_phqShowAll[l.id]?list.length:PHQ_LANE_CAP;
  list.slice(0,cap).forEach(function(t){ul.appendChild(_phqTile(t,ctx,manage,jobsOk,m));});
  lane.appendChild(ul);
  if(list.length>cap){
    lane.appendChild(_phqBtn('ph-btn phq-more',phI18nD('queue.show_more',{n:list.length-cap}),function(){_phqShowAll[l.id]=true;_phqPaintBoard(m,ctx,manage,jobsOk);}));
  }
  return lane;
}
function _phqTile(t,ctx,manage,jobsOk,m){
  const li=phEl('li','phq-tile phq-lvl-'+(t.delay.level||'none'));
  li.setAttribute('data-po',t.id);li.setAttribute('data-lane',t.lane);
  const top=phEl('div','phq-t-top');
  top.appendChild(phEl('span','phq-po',t.po));
  const chips=phEl('span','phq-chips');
  if(t.afloat){const a=phEl('span','ph-chip phq-afloat',phI18nD('queue.afloat_word'));a.setAttribute('title',phI18nAttr(phI18nD('queue.afloat_mark')));chips.appendChild(a);}
  const sc=phEl('span','ph-chip phq-season',t.season.lkey?phI18nD('queue.no_season'):(t.season.guess?'~ ':'')+t.season.label);
  sc.setAttribute('title',phI18nAttr(t.season.guess?phI18nD('queue.season_guessed'):(t.season.key?phI18nD('queue.season_stored'):phI18nD('queue.season_none'))));
  chips.appendChild(sc);
  top.appendChild(chips);
  li.appendChild(top);
  const art=phEl('div','phq-t-art');
  art.appendChild(phEl('strong','phq-code',t.code||phI18nD('queue.no_article_code')));
  if(t.name)art.appendChild(phEl('span','phq-name',t.name));
  li.appendChild(art);
  const meta=phEl('div','phq-t-meta');
  meta.appendChild(phEl('span','phq-qty',t.units===null?phI18nD('queue.qty_unknown'):phI18nD(t.unitsBasis==='cut'?'queue.pcs_cut':'queue.pcs',{n:t.units.toLocaleString('en-US')})));
  if(t.step==='inprogress'||t.plan.exists){
    let plan;
    if(!jobsOk)plan=phI18nD('queue.plan_not_loaded');
    else if(t.plan.day||t.plan.masterName)plan=phI18nD('queue.plan_line',{day:t.plan.day?phI18nD('queue.cut_on',{day:_phqDayLabel(t.plan.day,m.today)}):phI18nD('queue.no_cut_day'),master:t.plan.masterName||phI18nD('queue.no_master')});
    else plan=phI18nD('queue.not_planned');
    meta.appendChild(phEl('span','phq-plan',plan));
  }
  li.appendChild(meta);
  const badges=phEl('div','phq-t-badges');
  t.facts.forEach(function(fa){
    const text=fa.dur?phI18nD(fa.key,{d:phI18nD(fa.dur.key,{n:fa.dur.n})}):fa.day?phI18nD(fa.key,{day:fa.day}):phI18nD(fa.key);
    badges.appendChild(phEl('span','phq-badge phq-b-age',text));
  });
  if(t.entry){   // WP11: data-entry state, in words (glyph + word), then the clock
    badges.appendChild(phEl('span','phq-badge phq-b-age',phI18nD(t.entry.state==='draft'?'entry.s_draft':'entry.s_progress')));
    if(t.entry.overdue)badges.appendChild(phEl('span','phq-badge phq-b-overdue','\u25B2 '+phI18nStr(phI18nD('entry.overdue'))));
    else if(t.entry.state==='in_progress'&&typeof poFlowDueText==='function'&&t.entry.due!==null){badges.appendChild(phEl('span','phq-badge phq-b-age',phI18nD('entry.due',{when:poFlowDueText(t.entry.due)})));}
    if(t.entry.stale)badges.appendChild(phEl('span','phq-badge phq-b-delayed',phI18nD('entry.stale')));
  }
  if(badges.firstChild)li.appendChild(badges);
  // actions
  const act=phEl('div','phq-t-act');
  if(phqCanOpen(ctx.user)){
    act.appendChild(_phqBtn('ph-btn phq-btn phq-open',phI18nD('queue.btn_open'),function(){phqOpenPO(t.fbKey);},{'aria-label':phI18nAttr(phI18nD('queue.open',{po:t.po}))}));
  }
  if(t.entry&&typeof phkEntryOpen==='function'){
    const src=(_phqPos.rows||[]).filter(function(p){return _phqIdOf(p)===t.id;})[0]||null;
    const pc=typeof poFlowIsPc==='function'?poFlowIsPc():false;
    const eb=_phqBtn('ph-btn phq-btn phq-entry-open',phI18nD(ctx.canManage===false||!manage?'cut.open_entry':'entry.view'),function(){phkEntryOpen({id:t.id,src:src});},{'aria-label':phI18nAttr(phI18nD('entry.open_aria',{po:t.po}))});
    if(!pc){eb.setAttribute('disabled','');eb.setAttribute('aria-disabled','true');}
    act.appendChild(eb);
    if(!pc)act.appendChild(phEl('span','phq-plan-locked',phI18nD('entry.pc_only')));
  }
  const planWhy=manage&&t.step==='inprogress'&&jobsOk&&_phqPlannable(t.id)&&t.plan.exists?phqPlanProblem({status:t.plan.status},ctx.user):null;
  if(planWhy&&t.plan.status!=='done'){
    // locked for this person (an overridden plan, non-owner): say so instead of offering a button that would be refused
    const lk=phEl('span','phq-plan-locked',phI18nD('queue.plan_locked'));lk.setAttribute('title',phI18nAttr(planWhy));
    act.appendChild(lk);
  }else if(manage&&t.step==='inprogress'&&jobsOk&&_phqPlannable(t.id)&&t.plan.status!=='done'){
    act.appendChild(_phqBtn('ph-btn phq-btn phq-plan-btn',t.plan.exists?phI18nD('queue.change_plan'):phI18nD('queue.plan_cut'),function(ev){_phqOpenPlan(t,ctx,ev&&ev.currentTarget);},{'aria-label':phI18nAttr(phI18nD('queue.plan_cut_of',{po:t.po}))}));
  }
  // manager marks (WP2): everyone SEES them; only managers get the Marks button and panel (js/ph-mod-marks.js)
  if(typeof phmkApply==='function')phmkApply(li,t.id);
  if(typeof phmkTileControls==='function'){const mc=phmkTileControls(t.id,ctx,manage);if(mc)act.appendChild(mc);}
  if(act.firstChild)li.appendChild(act);
  if(typeof phmkTilePanel==='function'){const mp=phmkTilePanel(t.id,ctx,manage);if(mp)li.appendChild(mp);}
  return li;
}

/* ── open the PO (the existing detail page) ────────────────────────────── */
// openPODetail sets currentPage itself and does not go through showPage, so the takeover has to come
// down first or the PO page would paint inside a fixed Production Ops frame.
// The PO detail page is for the managers: openPODetail BYPASSES page scoping (it sets currentPage itself), so for Kashif
// (uzaib) the button is not drawn and this refuses him as well.
function phqCanOpen(u){
  return phqCanPlan(u)&&typeof window!=='undefined'&&!!window&&typeof window.openPODetail==='function';
}
function phqOpenPO(fbKey){
  if(!phqCanOpen())return false;
  _phqCloseDlg();
  try{if(typeof _phTkLeave==='function')_phTkLeave();}catch(e){}
  window.openPODetail(fbKey);
  return true;
}

/* ── PLAN: the one write of this file (js/ph-write.js phSaveCutJob) ────── */
function phqPlanInput(job,form){
  // form: {day:'' | 'YYYY-MM-DD', master:'' | '__keep' | 'CM-nnn', masters:[{fbKey,name}]}; returns only the keys that CHANGED
  const out={};
  const day=_phqStr(form.day).trim();
  const curDay=job&&job.plannedCutDate?job.plannedCutDate:'';
  if(day!==curDay){
    if(day&&!phIsDay(day))return{error:phI18nD('queue.bad_day')};
    out.plannedCutDate=day||null;
  }
  const curId=job&&job.masterId?job.masterId:'';
  const sel=_phqStr(form.master);
  if(sel!=='__keep'&&sel!==curId){
    if(sel===''){out.masterId=null;out.masterName='';}
    else{
      const m=(form.masters||[]).filter(function(r){return r.fbKey===sel;})[0];
      if(!m)return{error:phI18nD('queue.master_not_in_registry')};
      out.masterId=sel;out.masterName=_phqStr(m.name);
    }
  }
  return{input:out,changed:Object.keys(out).length>0};
}
// WP10: a PO with no plan opens the dialog on the next working day that still has ROOM for it (planned load + this PO <= daily capacity), not blank.
// Load per day = the pieces of the other OPEN planned jobs (a finished job takes no capacity). Pure of the DOM; '' when no day can be worked out.
function _phqDefaultPlanDay(t,jobsG){
  try{
    const info=typeof phSettingsInfo==='function'?phSettingsInfo():{settings:{}};
    const idx=Object.create(null);
    (_phqPos.rows||[]).forEach(function(p){const k=_phqIdOf(p);if(k)idx[k]=p;});
    const byDay=Object.create(null);
    (jobsG&&jobsG.ok?jobsG.rows:[]).forEach(function(j){
      if(!j||j.fbKey===t.id||!phIsDay(j.plannedCutDate)||j.status==='complete'||j.status==='done')return;
      const po=idx[j.fbKey];if(!po)return;
      const st=phStageOf(po);if(st!=='cutting')return;
      const u=phPoUnits(po).units;
      if(typeof u==='number'&&u>0)byDay[j.plannedCutDate]=(byDay[j.plannedCutDate]||0)+u;
    });
    return phNextDayWithRoom({from:phDay(Date.now()),units:t.units,settings:info.settings,load:byDay})||'';
  }catch(e){return'';}
}
function _phqOpenPlan(t,ctx,opener){
  if(!phqCanPlan(ctx.user))return;
  _phqCloseDlg();
  const jobsG=ctx.get('jobs');
  if(!jobsG.ok)return;
  const job=jobsG.rows.filter(function(r){return r.fbKey===t.id;})[0]||null;
  const lockWhy=phqPlanProblem(job,ctx.user);
  if(lockWhy){if(typeof showToast==='function')showToast(lockWhy,true);return;}   // refused before the dialog, let alone the writer
  const mastersG=ctx.get('masters');
  const masters=mastersG.ok?mastersG.rows.filter(function(r){return r.active!==false;}).sort(function(a,b){return a.fbKey<b.fbKey?-1:a.fbKey>b.fbKey?1:0;}):[];
  const ov=phEl('div','phq-ov');
  const dlg=phEl('div','phq-dlg');dlg.setAttribute('role','dialog');dlg.setAttribute('aria-modal','true');dlg.setAttribute('aria-labelledby','phq-dlg-title');
  const title=phEl('h3','phq-dlg-title',phI18nD('queue.plan_title',{po:t.po}));title.id='phq-dlg-title';
  dlg.appendChild(title);
  dlg.appendChild(phEl('p','phq-dlg-sub',[t.code,t.name].filter(Boolean).join(' · ')+(t.units!==null?' · '+t.units.toLocaleString('en-US')+' pcs':'')));
  const dayIn=phEl('input','phq-in phq-d-day');dayIn.setAttribute('type','date');dayIn.value=job&&job.plannedCutDate?job.plannedCutDate:_phqDefaultPlanDay(t,jobsG);
  const dayF=phEl('label','phq-field phq-field-block');dayF.appendChild(phEl('span','phq-flabel',phI18nD('queue.plan_day')));dayF.appendChild(dayIn);
  dlg.appendChild(dayF);
  const sel=phEl('select','phq-sel phq-d-master');
  const opt=function(v,label,selected){const o=phEl('option','',label);o.setAttribute('value',v);if(selected)o.setAttribute('selected','selected');sel.appendChild(o);};
  const curId=job&&job.masterId?_phqStr(job.masterId):'';
  const curName=job?_phqStr(job.masterName).trim():'';
  const inReg=curId&&masters.some(function(r){return r.fbKey===curId;});
  opt('',phI18nD('queue.no_master_opt'),!curId&&!curName);
  if((curId||curName)&&!inReg)opt('__keep',phI18nD('queue.master_current',{name:curName||curId}),true);
  masters.forEach(function(r){opt(r.fbKey,_phqStr(r.name),r.fbKey===curId);});
  sel.value=(curId||curName)&&!inReg?'__keep':curId;
  const mF=phEl('label','phq-field phq-field-block');mF.appendChild(phEl('span','phq-flabel',phI18nD('queue.master')));mF.appendChild(sel);
  if(!mastersG.ok){sel.setAttribute('disabled','disabled');mF.appendChild(phEl('span','phq-hint',phI18nD('queue.masters_unreadable')));}
  dlg.appendChild(mF);
  const msg=phEl('p','phq-dlg-msg');msg.setAttribute('role','alert');dlg.appendChild(msg);
  const foot=phEl('div','phq-dlg-foot');
  let busy=false;
  const save=_phqBtn('ph-btn ph-btn-primary phq-d-save',phI18nD('queue.save_plan'),async function(){
    if(busy)return;
    const r=phqPlanInput(job,{day:dayIn.value,master:sel.value,masters:masters});
    if(r.error){phI18nSet(msg,r.error);return;}
    if(!r.changed){phI18nSet(msg,phI18nD('queue.nothing_changed'));return;}
    busy=true;save.setAttribute('disabled','disabled');phI18nSet(msg,phI18nD('shell.saving'));
    const res=await phqSavePlan(t.id,r.input,job);
    busy=false;
    if(res&&res.ok){
      _phqCloseDlg();
      if(typeof showToast==='function')showToast(phI18nD('queue.plan_saved',{po:t.po})+' ✓');
      ctx.repaint();
      return;
    }
    save.removeAttribute('disabled');
    phI18nSet(msg,(res&&res.error)||phI18nD('queue.plan_not_saved'));
    if(res&&res.code==='stale'){
      // someone else changed it: re-read the plans so the tile shows theirs; the person reopens the dialog to see them
      if(typeof phLoadStage==='function')phLoadStage('jobs',{force:true}).then(function(){ctx.repaint();});
      phI18nSet(msg,phI18nD('queue.err_plus_reread',{err:(res&&res.error)||phI18nD('queue.plan_not_saved')}));
    }
  });
  const cancel=_phqBtn('ph-btn phq-d-cancel',phI18nD('queue.cancel'),function(){_phqCloseDlg();});
  foot.appendChild(cancel);foot.appendChild(save);dlg.appendChild(foot);
  ov.appendChild(dlg);
  ov.addEventListener('click',function(e){if(e.target===ov)_phqCloseDlg();});
  document.body.appendChild(ov);
  _phqDlg={node:ov,opener:opener||null};
  if(typeof phAddEscapeGuard==='function')phAddEscapeGuard(_phqEscape);
  try{dayIn.focus();}catch(e){}
}
function _phqEscape(){if(_phqDlg){_phqCloseDlg();return true;}return false;}
function _phqCloseDlg(){
  const d=_phqDlg;_phqDlg=null;
  if(!d)return;
  try{if(d.node.parentNode)d.node.parentNode.removeChild(d.node);}catch(e){}
  try{if(d.opener&&typeof d.opener.focus==='function')d.opener.focus();}catch(e){}
}
// Can this job's plan be changed by this person? null = yes (or no job yet: Plan creates one), else the reason.
// Reuses ph-write.js's phJobMoveProblem on the open -> open style step (status -> the same status): an 'overridden' job is an
// OWNER's, a 'done' job is never changed again, an unknown status has no step.
function phqPlanProblem(job,u){
  if(!job||typeof job!=='object'||!job.status)return null;
  if(typeof phJobMoveProblem!=='function')return null;   // the writer (and its own check) is not loaded: phqSavePlan refuses first
  const st=_phqStr(job.status);
  const p=phJobMoveProblem(st,st,_phqUser(u));
  return p?(st==='overridden'?phI18nD('queue.plan_overridden'):p):null;
}
// The freshest loaded copy of a PO's cut job (the data layer's rows), or null.
function _phqLiveJob(poId){
  try{
    if(typeof phGet!=='function')return null;
    const g=phGet('jobs');
    if(!g||!g.ok||!Array.isArray(g.rows))return null;
    return g.rows.filter(function(r){return r&&r.fbKey===poId;})[0]||null;
  }catch(e){return null;}
}
// The only function in this file that writes. Gated again here (the button is not the boundary).
async function phqSavePlan(poId,input,job){
  if(!phqCanPlan())return{ok:false,code:'forbidden',error:phI18nD('queue.planning_managers')};
  if(typeof phSaveCutJob!=='function')return{ok:false,code:'failed',error:phI18nD('queue.writers_missing')};
  if(!_phqPlannable(poId))return{ok:false,code:'invalid',error:phI18nD('queue.not_po_id',{id:poId})};
  // PRE-CHECK against the job as it is NOW (the freshest loaded copy, else the one the dialog opened on): an overridden job
  // for a non-owner, a done job, a status with no step. Said here, before the writer is called (the writer and the rules agree).
  const live=_phqLiveJob(poId)||job;
  const why=phqPlanProblem(live,_phqUser());
  if(why)return{ok:false,code:'forbidden',error:why};
  const opts={};
  const cd=typeof phCutJobChangeData==='function'?phCutJobChangeData(live,input):null;   // structured from/to for the history row
  if(cd)opts.data=cd;
  if(job&&typeof job.rev==='number')opts.expectedRev=job.rev;
  try{return await phSaveCutJob(poId,input,opts);}
  catch(e){return{ok:false,code:'failed',error:phI18nD('queue.could_not_save_why',{why:(e&&e.message||e)})};}
}

/* ── registration ──────────────────────────────────────────────────────── */
// The tab is visible to the whole Production Ops audience: managers get the board, Kashif (uzaib) gets Drafts
// and the read-only board. The render adapts to the username; the shell still checks the audience first.
if(typeof phRegisterTab==='function'){
  phRegisterTab('queue',{render:phqRender,roles:function(u){return typeof phCanSee==='function'&&phCanSee(u)===true;}});
}
(function(){   // a dialog never outlives the page: any route out of Production Ops closes it
  if(typeof window==='undefined'||!window)return;
  if(typeof window.showPage==='function'&&!window.showPage.__phq){
    const o=window.showPage;
    const w=function(){const r=o.apply(this,arguments);try{if(typeof currentPage==='undefined'||currentPage!=='prod-ops')_phqCloseDlg();}catch(e){}return r;};
    w.__phq=true;
    if(o.__phTk)w.__phTk=true;
    window.showPage=w;
  }
})();
