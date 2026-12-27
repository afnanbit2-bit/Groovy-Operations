/* Groovy Operations — activity.js
   Plain global JS (NO modules). Loaded via <script src>. Firebase globals
   (db, auth, rtdb, setDoc, doc, collection, query, ...) are provided on
   window by the bootstrap module in index.html before __bootApp() runs.
   Code is byte-identical to the original single-file index.html. */

// The rows the new-look Activity screen shows: what the old page showed (same 150 rows), plus each row's type and watched flag from
// this file's own _monitorCategorize / _monitorIsWatched. Plain data in, plain data out; nothing is written.
function _activityKitModel(docs){
  return{now:Date.now(),rows:docs.map(d=>{
    const a=d.data();
    const c=_monitorCategorize(a.action);
    return{id:d.id,user:a.user||'?',action:a.action||'',detail:a.detail||'',ts:a.ts||0,dateText:a.date||'',typeKey:c.key,typeLabel:c.label,watched:_monitorIsWatched(a)};
  })};
}

async function loadActivity(){
  const m=document.getElementById('main-content');
  m.innerHTML='<div class="page-head"><div class="page-title">Activity Log</div></div>'+gvLoaderSection('Loading');
  try{
    const snap=await getDocs(query(collection(db,'activity'),orderBy('ts','desc'),limit(150)));
    const items=snap.docs.map(d=>d.data());
    const drawOld=()=>{
    m.innerHTML=`<div class="page-head"><div class="page-title">Activity Log</div><div class="page-sub">${items.length} recent actions</div></div>
    <div class="card">${items.length?items.map(a=>`<div style="display:flex;align-items:flex-start;gap:10px;padding:10px 0;border-bottom:1px solid var(--border)">
      <div style="width:28px;height:28px;border-radius:50%;background:var(--dark);display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;color:var(--on-dark);flex-shrink:0">${(a.user||'?')[0].toUpperCase()}</div>
      <div style="flex:1"><div style="font-size:14px"><strong>${a.user||'?'}</strong> <span style="color:var(--muted)">— ${a.action||''}</span></div>
        <div style="font-size:12px;color:var(--muted)">${_monitorEsc(a.detail||'')}</div>
        <div style="font-size:11px;color:var(--muted);margin-top:1px">${a.ts?new Date(a.ts).toLocaleString('en-GB'):a.date||''}</div>
      </div></div>`).join(''):'<div class="empty">No activity yet.</div>'}
    </div><div style="height:80px"></div>`;
    };
    // New look (ui-kit/src/screens/Activity.tsx), behind the per-user flag in js/kit-mount.js: same rows, same query, read-only.
    // Flag off (everyone today) or the kit fails to load / throws: drawOld() runs, byte for byte the page above.
    if(typeof kitEnabled==='function'&&kitEnabled()){
      m.innerHTML='<div id="activity-kit-host"></div>';
      const host=document.getElementById('activity-kit-host');
      kitMount(host,'Activity',{vm:_activityKitModel(snap.docs)},()=>{if(host.isConnected!==false)drawOld();});
    }else drawOld();
  }catch(e){m.innerHTML=`<div class="empty">Error: ${e.message}</div>`;}
}

// ── Monitor (owner-only): summary dashboard + per-person drill-down ──
// Built alongside Sept 2026's expanded permissions for Mustafa (loan
// create/pause/resume, payslip override/mark-paid, fabric delete/edit/
// correct). Reads the same `activity` collection loadActivity() reads.
//
// Two views, both driven off the same fetched+filtered item set:
//   Overview   — stat tiles, a pinned "watched activity" panel, and every
//                person as a clickable summary card grouped by role tier
//                (owners → managers → everyone else).
//   Drilldown  — one person's full log (still respecting the active date
//                filter), grouped by action category, logins collapsed to
//                one line, every other entry collapsed to one line with
//                click-to-expand for the detail/timestamp.
//
// Design decisions from the Sept 2026 planning round (Afnan): logins
// collapse rather than list one-per-block; summary-first with drill-down;
// watched items get their own pinned panel, not just an inline marker;
// date range incl. a custom calendar range; search is mandatory; people
// sort by role tier; entries group by category within a person; entries
// collapse-by-default with click-to-expand; categories get a colour/icon
// so the page scans visually; a compact version lives on the Dashboard.

// Category buckets. Order matters — money/approval is checked before edit
// so "Edit request approved/rejected" lands with the other approvals, not
// with edits (see js/activity.js comment in loadMonitor for the node
// script that validated this against every real logActivity() string).
const _MONITOR_CATEGORIES=[
  {key:'auth',   label:'Sign-in',        color:'#6b7280', icon:'🔑', match:a=>/^Login$/.test(a)||/^Password/.test(a)},
  {key:'delete', label:'Delete',         color:'#dc2626', icon:'🗑️', match:a=>/delet|remov|cleared|cleanup|withdraw|^QC lot voided$/i.test(a)},
  {key:'money',  label:'Approve / Money',color:'#059669', icon:'💰', match:a=>/approv|rejected|paid|processed|^Loan |^Advance |withhold|billing/i.test(a)},
  {key:'edit',   label:'Edit',           color:'#d97706', icon:'✎',  match:a=>/edit|correct|override|renamed|updated|fetched|tidied|dedup|overwritten|reconstructed|policy chang|^Article (ignored|restored)|^QC (PO closed with shortfall|cut relocked|PO reopened)$/i.test(a)},
  {key:'create', label:'Create',         color:'#2563eb', icon:'➕', match:a=>/^Fabric In$|created|issued|added|submitted|reserved|restocked|reported|import|recorded|logged|captured|^QC (lot received|legacy receipts adopted|receiving started)$/i.test(a)},
  {key:'other',  label:'Process',        color:'#7c3aed', icon:'⚙️', match:()=>true}
];
// QC reconciliation verbs (Oct 2026, written by js/ph-qc-write.js). They are
// matched by their WHOLE QC-prefixed string on purpose: the bare words
// "voided" / "reopened" / "received" also appear in other modules' verbs
// ("Warehouse sale voided", "Bug reopened (verify failed)") and a generic
// pattern would move those too. Buckets: a lot received and the legacy
// adoption are records created (Create); a voided lot removes a record
// (Delete); closing with a shortfall, re-locking a cut and reopening a PO
// are overrides of the normal flow (Edit, like "Payslip override"); "QC cut
// locked" and "QC PO closed" are plain state steps and stay in Process.
function _monitorCategorize(action){
  for(const c of _MONITOR_CATEGORIES){ if(c.key!=='other'&&c.match(action||'')) return c; }
  return _MONITOR_CATEGORIES[_MONITOR_CATEGORIES.length-1];
}

// Rows matching this action set, from one of these people, get the red
// ⚠ marker. Scoped to them and these actions only — not a blanket flag on
// every owner-level action by anyone.
//
// It was a single name until Sept 2026, when Marketing gained deletes
// (a dispatch, a creator, a pending Paid PR, a niche tag). Those remove
// business records that reports and rollups are built on, and they are
// done by an account that is not an owner, which is exactly what this
// panel exists to surface. **It is a LIST now** — the CLAUDE.md note said
// several places assumed a string, and each of those is a call to
// _monitorIsWatched / _monitorWatchLabel below.
const _MONITOR_WATCH_ACTIONS=new Set([
  'Fabric In deleted','Fabric In edited','Fabric roll deleted','Fabric roll edited',
  'Fabric corrected','Fabric issue deleted','Fabric issue edited','Fabric issues cleared',
  'Loan created','Loan paused','Loan resumed',
  'Payslip override','Payslip paid',
  // Marketing (Sept 2026) — removals only. Logging and editing a dispatch
  // are ordinary daily work and are deliberately NOT watched.
  'Dispatch deleted','Creator deleted','Paid PR request withdrawn','Niche tag removed',
  // QC reconciliation (Oct 2026) — the removal and the overrides only. A lot
  // received, a cut locked and a PO closed in full are the QC person's
  // ordinary work and are deliberately NOT watched.
  'QC lot voided','QC PO closed with shortfall','QC cut relocked','QC PO reopened'
]);
// By USERNAME, with the display name kept only for matching rows written
// before logActivity started carrying `u` (see Profiles in CLAUDE.md).
const _MONITOR_WATCH_USERS=['mustafa','daniyal','faizan'];
/** Is this activity row one of the watched people? Pure. */
function _monitorIsWatchedUser(a){
  if(!a)return false;
  if(a.u)return _MONITOR_WATCH_USERS.indexOf(a.u)>=0;
  const defs=(typeof USER_DEFS!=='undefined'?USER_DEFS:[]);
  return _MONITOR_WATCH_USERS.some(u=>{
    const d=defs.find(x=>x.u===u);
    return !!(d&&d.name===a.user);
  });
}
/** A watched row: the right person AND one of the watched actions. Pure. */
function _monitorIsWatched(a){
  return !!a&&_MONITOR_WATCH_ACTIONS.has(a.action)&&_monitorIsWatchedUser(a);
}
/** "Mustafa, Daniyal Tufail and Faizan" — for the panel headings. */
function _monitorWatchLabel(){
  const defs=(typeof USER_DEFS!=='undefined'?USER_DEFS:[]);
  const names=_MONITOR_WATCH_USERS.map(u=>{const d=defs.find(x=>x.u===u);return d?d.name:u;});
  return names.length<2?(names[0]||''):names.slice(0,-1).join(', ')+' and '+names[names.length-1];
}
const _MONITOR_FETCH_LIMIT=1000; // single orderBy('ts','desc') query, no composite index needed
const _MONITOR_WATCHED_PANEL_CAP=8;

let _monitorItems=[];       // raw fetch, ts desc, {..., _id}
let _monitorLoaded=false;
let _monitorFilter={preset:'today',from:'',to:''};
let _monitorSearch='';
let _monitorPerson=null;    // display name (activity doc's `user` field), or null = overview
let _monitorExpanded=new Set();      // expanded entry _ids, drilldown
let _monitorAuthExpanded=false;      // login block expanded, drilldown (reset per person)

// Neither loadMonitor() nor _monitorPopulateDashboard() had a timeout —
// if the Firestore call genuinely never settles (the real-world cause is
// IndexedDB's multi-tab lock, from the persistentMultipleTabManager setup
// in index.html, getting stuck if another tab/window of the app didn't
// close cleanly), the page sat on "Loading…" forever with no error and no
// way out short of a manual reload. This races the fetch against a plain
// timer so there's always an end state — success, a real error, or a
// timeout with a retry button — never an indefinite spinner.
function _monitorWithTimeout(promise,ms){
  return Promise.race([
    promise,
    new Promise((_,reject)=>setTimeout(()=>reject(new Error('timeout')),ms))
  ]);
}

async function loadMonitor(){
  const m=document.getElementById('main-content');
  if(!session||session.role!=='owner'){m.innerHTML='<div class="empty">Owners only.</div>';return;}
  m.innerHTML='<div class="page-head"><div class="page-title">Monitor</div></div>'+gvLoaderSection('Loading');
  try{
    const snap=await _monitorWithTimeout(getDocs(query(collection(db,'activity'),orderBy('ts','desc'),limit(_MONITOR_FETCH_LIMIT))),12000);
    _monitorItems=snap.docs.map(d=>({...d.data(),_id:d.id}));
    _monitorLoaded=true;
    _monitorFilter={preset:'today',from:'',to:''};
    _monitorSearch='';
    _monitorPerson=null;
    _monitorExpanded=new Set();
    _monitorAuthExpanded=false;
    // New look (ui-kit/src/screens/Monitor.tsx), behind the per-user flag in js/kit-mount.js: the same fetched rows, read-only.
    // Flag off (everyone today) or the kit fails to load / throws: _renderMonitorPage() draws today's page, unchanged.
    if(typeof kitEnabled==='function'&&kitEnabled()){
      m.innerHTML='<div id="monitor-kit-host"></div>';
      const host=document.getElementById('monitor-kit-host');
      kitMount(host,'Monitor',{vm:_monitorKitModel()},()=>{if(host.isConnected!==false)_renderMonitorPage();});
    }else _renderMonitorPage();
  }catch(e){
    const timedOut=e&&e.message==='timeout';
    m.innerHTML=`<div class="empty">${timedOut?'Taking too long to load. If another Groovy Ops tab/window is open, close it and try again.':'Error: '+_monitorEsc(e.message)}<div style="margin-top:12px"><button class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" onclick="window.loadMonitor()">Retry</button></div></div>`;
  }
}

// The rows the new-look Monitor shows: the rows loadMonitor() just fetched (same query, same limit), each with its category, watched flag
// and role tier decided by this file's own _monitorCategorize / _monitorIsWatched / _monitorRoleTier. Plain data; nothing is written.
function _monitorKitModel(){
  return{now:Date.now(),fetchLimit:_MONITOR_FETCH_LIMIT,watchLabel:_monitorWatchLabel(),
    cats:_MONITOR_CATEGORIES.map(c=>({key:c.key,label:c.label})),
    rows:_monitorItems.map(a=>{const c=_monitorCategorize(a.action);
      return{id:a._id,user:a.user||'',u:a.u||'',action:a.action||'',detail:a.detail||'',ts:a.ts,dateText:a.date||'',typeKey:c.key,typeLabel:c.label,watched:_monitorIsWatched(a),tier:_monitorRoleTier(a.user,a.u)};})};
}

function _monitorRangeMs(){
  const f=_monitorFilter,now=Date.now();
  if(f.preset==='today'){const d=new Date();d.setHours(0,0,0,0);return[d.getTime(),now];}
  if(f.preset==='week')return[now-7*86400000,now];
  if(f.preset==='month'){const d=new Date();d.setDate(1);d.setHours(0,0,0,0);return[d.getTime(),now];}
  if(f.preset==='custom'){
    const from=f.from?new Date(f.from+'T00:00:00').getTime():0;
    const to=f.to?new Date(f.to+'T23:59:59').getTime():now;
    return[from,to];
  }
  return[0,now]; // 'all'
}
function _monitorRangeItems(){
  const[from,to]=_monitorRangeMs();
  return _monitorItems.filter(a=>a.ts>=from&&a.ts<=to);
}
// `username` is passed when the activity rows for this person carry one
// (written since Profiles shipped). Matching on it survives someone
// changing their display name; matching on the name alone does not, and
// would quietly drop a renamed owner into "Everyone else".
function _monitorRoleTier(name,username){
  const defs=(typeof USER_DEFS!=='undefined'?USER_DEFS:[]);
  const u=(username?defs.find(x=>x.u===username):null)||defs.find(x=>x.name===name);
  if(!u)return 2;
  if(u.role==='owner')return 0;
  if(u.role==='manager')return 1;
  return 2;
}
const _MONITOR_TIER_LABELS=['Owners','Managers','Everyone else'];
function _monitorAvatar(name,size){
  size=size||32;
  return`<div style="width:${size}px;height:${size}px;border-radius:50%;background:var(--dark);display:flex;align-items:center;justify-content:center;font-size:${Math.round(size*0.38)}px;font-weight:700;color:var(--on-dark);flex-shrink:0">${(name||'?')[0].toUpperCase()}</div>`;
}
function _monitorFmtTime(a){ return a.ts?new Date(a.ts).toLocaleString('en-GB'):a.date||''; }
function _monitorEsc(s){ return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

function _renderMonitorPage(){
  const m=document.getElementById('main-content');
  if(!m)return;
  if(!_monitorLoaded){m.innerHTML=gvLoaderSection('Loading');return;}
  const rangeItems=_monitorRangeItems();
  const oldestFetched=_monitorItems.length?_monitorItems[_monitorItems.length-1].ts:Date.now();
  const[rangeFrom]=_monitorRangeMs();
  const mayBeIncomplete=_monitorItems.length>=_MONITOR_FETCH_LIMIT&&rangeFrom<oldestFetched;
  const filterBar=_monitorFilterBarHTML(mayBeIncomplete);
  m.innerHTML=`<div class="page-head"><div class="page-title">Monitor</div><div class="page-sub">Who's doing what, grouped by person</div></div>
    ${filterBar}
    ${_monitorPerson?_monitorDrilldownHTML(rangeItems):_monitorOverviewHTML(rangeItems)}
    <div style="height:80px"></div>`;
}

function _monitorFilterBarHTML(mayBeIncomplete){
  const f=_monitorFilter;
  const btn=(preset,label)=>`<button onclick="window.monitorSetPreset('${preset}')" style="padding:7px 13px;border:1px solid ${f.preset===preset?'var(--dark)':'var(--border)'};border-radius:8px;background:${f.preset===preset?'var(--dark)':'var(--surface)'};color:${f.preset===preset?'var(--on-dark)':'var(--text)'};font-size:13px;font-weight:600;cursor:pointer;font-family:inherit">${label}</button>`;
  return`<div class="card" style="margin-bottom:14px">
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:${f.preset==='custom'?'10px':'0'}">
      ${btn('today','Today')}${btn('week','This Week')}${btn('month','This Month')}${btn('all','All Time')}${btn('custom','Custom ▾')}
    </div>
    ${f.preset==='custom'?`<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <label style="font-size:12px;color:var(--muted)">From <input type="date" id="mon-from" value="${f.from}" style="padding:6px 8px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit;margin-left:4px"></label>
      <label style="font-size:12px;color:var(--muted)">To <input type="date" id="mon-to" value="${f.to}" style="padding:6px 8px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit;margin-left:4px"></label>
      <button class="btn-primary" style="width:auto;padding:7px 14px;margin-top:0;font-size:13px" onclick="window.monitorApplyCustom()">Apply</button>
    </div>`:''}
    ${mayBeIncomplete?`<div style="font-size:12px;color:var(--muted);margin-top:8px">Showing the most recent ${_MONITOR_FETCH_LIMIT} platform-wide actions (back to ${new Date((_monitorItems[_monitorItems.length-1]||{}).ts||Date.now()).toLocaleDateString('en-GB')}). Older activity in this range is not included.</div>`:''}
  </div>`;
}

function _monitorOverviewHTML(rangeItems){
  const q=_monitorSearch.trim().toLowerCase();
  const byUser=new Map();
  for(const a of rangeItems){
    const key=a.user||'Unknown';
    if(!byUser.has(key))byUser.set(key,[]);
    byUser.get(key).push(a);
  }
  const watchedItems=rangeItems.filter(_monitorIsWatched);
  const activePeople=byUser.size;

  const statsHTML=`<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px">
    <div class="card" style="flex:1;min-width:120px;text-align:center;padding:14px 10px">
      <div style="font-size:23px;font-weight:800">${rangeItems.length}</div>
      <div style="font-size:12px;color:var(--muted);margin-top:2px">Actions in range</div>
    </div>
    <div class="card" style="flex:1;min-width:120px;text-align:center;padding:14px 10px">
      <div style="font-size:23px;font-weight:800">${activePeople}</div>
      <div style="font-size:12px;color:var(--muted);margin-top:2px">Active accounts</div>
    </div>
    <div class="card" style="flex:1;min-width:120px;text-align:center;padding:14px 10px;${watchedItems.length?'border:1px solid var(--accent-urgent);background:var(--accent-urgent-soft)':''}">
      <div style="font-size:23px;font-weight:800;color:${watchedItems.length?'#dc2626':'inherit'}">${watchedItems.length}</div>
      <div style="font-size:12px;color:${watchedItems.length?'#dc2626':'var(--muted)'};margin-top:2px;font-weight:${watchedItems.length?'700':'400'}">Watched (${_monitorEsc(_monitorWatchLabel())})</div>
    </div>
  </div>`;

  const watchedPanel=watchedItems.length?`<div class="card" style="margin-bottom:14px;border:1px solid var(--accent-urgent);background:var(--accent-urgent-soft)">
    <div style="font-weight:700;font-size:14px;color:var(--accent-urgent);margin-bottom:8px">⚠ Recent watched activity — ${_monitorEsc(_monitorWatchLabel())}</div>
    ${watchedItems.slice(0,_MONITOR_WATCHED_PANEL_CAP).map(a=>{
      const cat=_monitorCategorize(a.action);
      return`<div style="cursor:pointer;padding:7px 0;border-bottom:1px solid var(--accent-urgent)" onclick="window.monitorOpenPerson('${_monitorEsc(a.user||'')}')">
        <div style="font-size:13px">${cat.icon} <strong>${_monitorEsc(a.action||'')}</strong></div>
        <div style="font-size:12px;color:var(--muted)">${_monitorEsc(a.detail||'')}</div>
        <div style="font-size:11px;color:var(--muted);margin-top:1px">${_monitorFmtTime(a)}</div>
      </div>`;
    }).join('')}
    ${watchedItems.length>_MONITOR_WATCHED_PANEL_CAP?`<div style="font-size:12px;color:var(--muted);padding-top:6px">+${watchedItems.length-_MONITOR_WATCHED_PANEL_CAP} more — open the person's card below to see all</div>`:''}
  </div>`:'';

  const searchHTML=`<div style="margin-bottom:14px"><input id="mon-search" value="${_monitorEsc(_monitorSearch)}" placeholder="Search people…" oninput="window.monitorSearchInput(this.value)" style="width:100%;padding:10px 12px;border:1px solid var(--border);border-radius:8px;font-size:14px;font-family:inherit;outline:none"></div>`;

  let people=[...byUser.entries()];
  if(q)people=people.filter(([name])=>name.toLowerCase().includes(q));
  // A person's rows are grouped by display name; the username comes off
  // whichever of their rows carries one (every row written since Profiles
  // shipped does), so a rename doesn't move them out of their tier.
  const tierOf=entry=>_monitorRoleTier(entry[0],(entry[1].find(a=>a&&a.u)||{}).u);
  people.sort((x,y)=>{
    const t=tierOf(x)-tierOf(y);
    if(t!==0)return t;
    return(y[1][0]?.ts||0)-(x[1][0]?.ts||0);
  });
  const tiers=[[],[],[]];
  for(const p of people)tiers[tierOf(p)].push(p);

  const cardHTML=([name,actions])=>{
    const catCounts=new Map();
    for(const a of actions){const c=_monitorCategorize(a.action);catCounts.set(c.key,(catCounts.get(c.key)||0)+1);}
    const chips=_MONITOR_CATEGORIES.filter(c=>catCounts.has(c.key)).map(c=>`<span style="font-size:11px;color:${c.color};font-weight:600;background:${c.color}18;padding:2px 7px;border-radius:10px;margin-right:4px">${c.icon} ${catCounts.get(c.key)}</span>`).join('');
    const watchedN=actions.filter(_monitorIsWatched).length;
    return`<div class="card" style="margin-bottom:10px;cursor:pointer;${watchedN?'border:1px solid var(--accent-urgent)':''}" onclick="window.monitorOpenPerson('${_monitorEsc(name)}')">
      <div style="display:flex;align-items:center;gap:10px">
        ${_monitorAvatar(name)}
        <div style="flex:1;min-width:0">
          <div style="font-weight:700;font-size:15px">${_monitorEsc(name)}${watchedN?` <span style="color:var(--accent-urgent);font-size:12px;font-weight:700">⚠ ${watchedN} watched</span>`:''}</div>
          <div style="font-size:12px;color:var(--muted);margin-top:1px">${actions.length} action${actions.length===1?'':'s'} · last ${_monitorFmtTime(actions[0])}</div>
          <div style="margin-top:6px">${chips}</div>
        </div>
        <div style="color:var(--muted);font-size:19px;flex-shrink:0">›</div>
      </div>
    </div>`;
  };

  const tierHTML=tiers.map((list,i)=>list.length?`<div style="margin-bottom:6px"><div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin:14px 0 8px">${_MONITOR_TIER_LABELS[i]}</div>${list.map(cardHTML).join('')}</div>`:'').join('');

  return statsHTML+watchedPanel+searchHTML+(people.length?tierHTML:'<div class="empty">No matching accounts.</div>');
}

function _monitorDrilldownHTML(rangeItems){
  const name=_monitorPerson;
  const all=rangeItems.filter(a=>(a.user||'Unknown')===name);
  const q=_monitorSearch.trim().toLowerCase();
  const filtered=q?all.filter(a=>(a.action||'').toLowerCase().includes(q)||(a.detail||'').toLowerCase().includes(q)):all;

  const headerHTML=`<button class="btn-outline" style="margin-bottom:12px;font-size:13px" onclick="window.monitorBackToOverview()">← All profiles</button>
  <div class="card" style="margin-bottom:14px">
    <div style="display:flex;align-items:center;gap:12px">
      ${_monitorAvatar(name,40)}
      <div><div style="font-weight:700;font-size:17px">${_monitorEsc(name)}</div><div style="font-size:13px;color:var(--muted)">${all.length} action${all.length===1?'':'s'} in range</div></div>
    </div>
  </div>
  <div style="margin-bottom:14px"><input id="mon-search" value="${_monitorEsc(_monitorSearch)}" placeholder="Search ${_monitorEsc(name)}'s actions…" oninput="window.monitorSearchInput(this.value)" style="width:100%;padding:10px 12px;border:1px solid var(--border);border-radius:8px;font-size:14px;font-family:inherit;outline:none"></div>`;

  if(!filtered.length)return headerHTML+'<div class="empty">No matching actions.</div>';

  const byCat=new Map();
  for(const a of filtered){
    const c=_monitorCategorize(a.action);
    if(!byCat.has(c.key))byCat.set(c.key,[]);
    byCat.get(c.key).push(a);
  }

  const entryRow=(a)=>{
    const flagged=_monitorIsWatched(a);
    const expanded=_monitorExpanded.has(a._id);
    return`<div style="padding:8px 0;border-bottom:1px solid var(--border);cursor:pointer;${flagged?'border-left:3px solid #dc2626;padding-left:8px;background:var(--accent-urgent-soft)':''}" onclick="window.monitorToggleEntry('${a._id}')">
      <div style="font-size:14px">${flagged?'<span style="color:var(--accent-urgent);font-weight:700">⚠ </span>':''}${_monitorEsc(a.action||'')}<span style="color:var(--muted);float:right;font-size:12px">${expanded?'▾':'▸'}</span></div>
      ${expanded?`<div style="font-size:12px;color:var(--muted);margin-top:4px">${_monitorEsc(a.detail||'')}</div><div style="font-size:11px;color:var(--muted);margin-top:1px">${_monitorFmtTime(a)}</div>`:''}
    </div>`;
  };

  const sectionsHTML=_MONITOR_CATEGORIES.filter(c=>byCat.has(c.key)).map(c=>{
    const entries=byCat.get(c.key);
    const sectionHead=`<div style="display:flex;align-items:center;gap:6px;margin:14px 0 6px"><span>${c.icon}</span><span style="font-size:13px;font-weight:700;color:${c.color}">${c.label}</span><span style="font-size:12px;color:var(--muted)">· ${entries.length}</span></div>`;
    if(c.key==='auth'&&entries.length>1){
      const last=entries[0];
      return`<div class="card" style="margin-bottom:10px">${sectionHead}
        <div style="cursor:pointer" onclick="window.monitorToggleAuth()">
          <div style="font-size:14px">${entries.length} sign-ins · last ${_monitorFmtTime(last)} <span style="color:var(--muted);float:right;font-size:12px">${_monitorAuthExpanded?'▾':'▸'}</span></div>
        </div>
        ${_monitorAuthExpanded?entries.map(entryRow).join(''):''}
      </div>`;
    }
    return`<div class="card" style="margin-bottom:10px">${sectionHead}${entries.map(entryRow).join('')}</div>`;
  }).join('');

  return headerHTML+sectionsHTML;
}

window.monitorSetPreset=function(preset){
  _monitorFilter={preset,from:_monitorFilter.from,to:_monitorFilter.to};
  _renderMonitorPage();
};
window.monitorApplyCustom=function(){
  const from=document.getElementById('mon-from')?.value||'';
  const to=document.getElementById('mon-to')?.value||'';
  _monitorFilter={preset:'custom',from,to};
  _renderMonitorPage();
};
window.monitorSearchInput=function(v){
  _monitorSearch=v||'';
  clearTimeout(window._monitorSearchTo);
  window._monitorSearchTo=setTimeout(()=>{
    _renderMonitorPage();
    const i=document.getElementById('mon-search');
    if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length);}
  },180);
};
window.monitorOpenPerson=function(name){
  _monitorPerson=name;
  _monitorSearch='';
  _monitorExpanded=new Set();
  _monitorAuthExpanded=false;
  _renderMonitorPage();
};
window.monitorBackToOverview=function(){
  _monitorPerson=null;
  _monitorSearch='';
  _renderMonitorPage();
};
window.monitorToggleEntry=function(id){
  if(_monitorExpanded.has(id))_monitorExpanded.delete(id);else _monitorExpanded.add(id);
  _renderMonitorPage();
};
window.monitorToggleAuth=function(){
  _monitorAuthExpanded=!_monitorAuthExpanded;
  _renderMonitorPage();
};

// ── Monitor Dashboard widget (owner-only) ──
// Compact version of the "watched activity" panel, injected into the
// owner's home Dashboard. Placeholder rendered synchronously by
// renderMonitorDashboardWidget() (called from renderDashboard() in
// js/embellishments.js, guarded with typeof since embellishments.js loads
// before activity.js); populated async by _monitorPopulateDashboard(),
// hooked into the 'dashboard' page dispatch in js/shared.js next to
// _hrmPopulateDashboard / _fulfillDashboardInject.
function renderMonitorDashboardWidget(){
  if(!session||session.role!=='owner')return'';
  return`<div class="card" id="monitor-dash-widget" style="margin-bottom:14px;cursor:pointer" onclick="window.showPage('monitor')">
    <div style="display:flex;align-items:center;justify-content:space-between">
      <div style="font-weight:700;font-size:14px">👁 Monitor</div>
      <div style="font-size:12px;color:var(--muted)">View all ›</div>
    </div>
    <div id="monitor-dash-body" style="font-size:13px;color:var(--muted);margin-top:6px">${gvLoaderSection('Loading')}</div>
  </div>`;
}
async function _monitorPopulateDashboard(){
  if(!session||session.role!=='owner')return;
  const body=document.getElementById('monitor-dash-body');
  if(!body)return;
  try{
    const dayStart=new Date();dayStart.setHours(0,0,0,0);
    const snap=await _monitorWithTimeout(getDocs(query(collection(db,'activity'),orderBy('ts','desc'),limit(300))),12000);
    const items=snap.docs.map(d=>d.data()).filter(a=>a.ts>=dayStart.getTime());
    const watched=items.filter(_monitorIsWatched);
    const activePeople=new Set(items.map(a=>a.user)).size;
    body.innerHTML=watched.length
      ?`<span style="color:var(--accent-urgent);font-weight:700">⚠ ${watched.length} watched action${watched.length===1?'':'s'} today</span> · ${items.length} total · ${activePeople} active`
      :`${items.length} action${items.length===1?'':'s'} today · ${activePeople} active · no watched activity`;
  }catch(e){
    const timedOut=e&&e.message==='timeout';
    body.innerHTML=timedOut
      ?`Taking too long. <a href="#" onclick="event.preventDefault();event.stopPropagation();_monitorPopulateDashboard();" style="color:inherit;text-decoration:underline">Retry</a>`
      :'Could not load.';
  }
}

// ── Users page ──

// ── Bug Tracker, new look (kit screen BugTracker; flag per user, off for everyone) ──
// The page and its actions live in js/shared.js (renderBugTrackerPage, window.bug*), which is not edited: the two functions below are wrapped HERE.
// Flag off (or the Fix sessions tab, or a role the page refuses) = the original function runs, byte for byte. Flag on = a host div and the kit screen,
// handed the bug list the page already loaded (allBugs, the same query) and today's own filter / sort / open cards. Every button calls today's window.bug*
// function (the same writes as today); nothing new is read or written. A kit failure draws today's page into the host.
const _bugOldRenderPage=typeof renderBugTrackerPage==='function'?renderBugTrackerPage:null;   // typeof: a build or test without js/shared.js just skips the wrap
const _bugOldLoad=typeof loadBugReports==='function'?loadBugReports:null;
let _bugKitReadErr='';   // set only when the kit flag is on: shared.js swallows a refused read (it shows an empty list), the kit shows an error instead
function _bugKitOn(){
  if(typeof kitEnabled!=='function'||!kitEnabled('BugTracker'))return false;
  if(!session)return false;
  const isOM=['owner','manager'].includes(session.role);
  return isOM||session.role==='worker';
}
if(_bugOldRenderPage)renderBugTrackerPage=function(){
  if(!_bugKitOn()||_bugTab==='sessions')return _bugOldRenderPage();
  setTimeout(_bugKitMount,0);
  return'<div id="bug-kit-host"></div>';
};
if(_bugOldLoad)loadBugReports=async function(){
  if(!_bugKitOn())return _bugOldLoad.apply(this,arguments);
  _bugKitReadErr='';
  try{
    const snap=await getDocs(query(collection(db,'bug_reports'),orderBy('reportedAt','desc')));
    allBugs=snap.docs.map(d=>({...d.data(),_id:d.id}));
    bugsLoaded=true;
    if(typeof _populateOwnerBugBanner==='function')_populateOwnerBugBanner();
  }catch(e){
    console.warn('loadBugReports failed:',e.message);
    _bugKitReadErr=String(e&&(e.code||e.message)||'read refused');
    allBugs=[];bugsLoaded=true;
  }
};
const _BUG_KIT_PAGE=25;
function _bugKitModel(){
  const isOM=['owner','manager'].includes(session.role);
  const visible=isOM?allBugs.slice():allBugs.filter(b=>b.reportedBy===session.u);
  const ago=t=>typeof _hrmTimeAgo==='function'?_hrmTimeAgo(t):'';
  const bugs=visible.map(b=>{
    const comments=Array.isArray(b.comments)?b.comments:[];
    const cc=comments.find(c=>(c.text||'').startsWith('[CLAUDE_CODE_FIXED]'));
    return{
      id:String(b._id),title:String(b.title||''),description:String(b.description||''),expected:String(b.expectedBehavior||''),
      severity:String(b.severity||''),status:String(b.status||''),category:String(b.category||'other'),
      reporter:String(b.reporterName||''),role:String(b.reporterRole||''),page:String(b.pageWhereOccurred||''),
      ago:ago(b.reportedAt),reportedAt:b.reportedAt||0,resolvedAt:b.resolvedAt||0,
      upvotes:Array.isArray(b.upvotes)?b.upvotes.map(String):[],screenshot:String(b.screenshotUrl||''),
      assignedTo:String(b.assignedTo||''),resolution:String(b.resolution||''),duplicateOf:String(b.duplicateOfBugId||''),
      verified:!!b.verified,fixedByClaude:cc?ago(cc.at):'',
      comments:comments.map(c=>({by:String(c.by||''),text:String(c.text||''),ago:ago(c.at)}))
    };
  });
  return{isOM,me:session.u,bugs,now:Date.now(),error:_bugKitReadErr,filter:_bugFilter,sort:_bugSort,open:Object.keys(_bugExpanded).filter(k=>_bugExpanded[k]),page:_BUG_KIT_PAGE};
}
const _bugKitActions={
  report:()=>window.openBugReportModal(),
  setTab:t=>window.bugSetTab(t),
  retry:()=>{bugsLoaded=false;_bugKitReadErr='';window.showPage('bug-tracker');},
  exportFix:()=>window.exportBugsForFix(),
  upvote:id=>window.bugUpvote(id),
  comment:id=>window.bugAddComment(id),
  assign:id=>window.bugAssign(id),
  status:(id,s)=>window.bugUpdateStatus(id,s),
  duplicate:id=>window.bugMarkDuplicate(id),
  verify:id=>window.verifyFix(id),
  openUrl:u=>window.open(u,'_blank'),
  // the screen keeps its own filter / sort / open cards; these three mirror them into the page's own variables so a re-render (after an action) keeps them
  remember:st=>{
    if(st.filter!==undefined)_bugFilter=st.filter;
    if(st.sort!==undefined)_bugSort=st.sort;
    if(st.open)_bugExpanded=Object.fromEntries(st.open.map(k=>[k,true]));
  }
};
function _bugKitMount(){
  const host=document.getElementById('bug-kit-host');
  if(!host)return;
  kitMount(host,'BugTracker',{vm:_bugKitModel(),actions:_bugKitActions},()=>{if(host.isConnected!==false)host.innerHTML=_bugOldRenderPage();},'BugTracker');
}
