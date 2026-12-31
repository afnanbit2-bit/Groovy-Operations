/* Groovy Operations — roles-page.js (Roles, not names: the role-giving screens)
   The page "Roles" (page id 'roles'): Give or remove, Cover, Log, and any tab another file registers (rpgRegisterTab). Every tab has its own
   per-user flag in js/kit-mount.js (RPG_TABS below), all off: no flag = no menu entry, no fetch, no banner. The test login (qaCanLook)
   sees every tab, look only.

   This file loads, decides and words; ui-kit/src/screens/roles/ only draws what rpgVm() says and calls rpgActions. The rules themselves are in
   js/roles-core.js (the table) and js/roles-give.js (may this role be given), which the server asks too: a screen that says yes is
   still only asking. Reads and saves go through netlify/functions/role-grant.js; the browser reads no role record itself.
   Prefix rpg / RPG. No person and no role name is typed here. */

const RPG_FN='/.netlify/functions/role-grant';
const RPG_CALL_MS=20000, RPG_PKT=5*3600000, RPG_LOG_PAGE=50;
const RPG_TABS=[
  {id:'people',flag:'Roles:people',label:'Give or remove',screen:'RolesPeople'},
  {id:'cover',flag:'Roles:cover',label:'Cover',screen:'RolesCover'},
  {id:'leaver',flag:'Roles:leaver',label:'Leaver',screen:'Leaver'},   // its own file registers it (rpgRegisterTab); until then there is no such tab
  {id:'log',flag:'Roles:log',label:'Log',screen:'RolesLog'}
];
const RPG_LOG_WORDS={given:'Given',removed:'Removed',cover:'Cover started','cover-ended':'Cover ended',expired:'Ended on its date',signup:'Given at sign-up',exit:'Ended (exit closed)'};
/* The pages of a one-holder seat, by role id: where the covering person sees the banner. A page id, or the start of one with a '*'. */
const RPG_SEAT_PAGES={
  operations_manager:['dashboard','po-*','prod-ops','qc-*','bstock','packing','fabric-inventory','gatepass','fulfillment','shopify-intel'],
  qc_manager:['qc-*','bstock','packing'],
  cutting_lead:['prod-ops','po-entry','po-detail','fabric-inventory','my-work'],
  store_manager:['store-*','acct-*','po-issue-*','po-edit-inbox'],
  printing_vendor:['printing-*','recipe-*','billing-detail','qc-report-page','color-library']
};

/* ── words and dates (pure): Pakistan has no summer time, so +5 hours is always right ── */
const RPG_MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function rpgDay(ms){if(typeof ms!=='number'||!isFinite(ms))return'';const d=new Date(ms+RPG_PKT);return d.getUTCDate()+' '+RPG_MON[d.getUTCMonth()]+' '+d.getUTCFullYear();}
const rpgLastDay=to=>rpgDay(to-1);   // an end is the first moment that no longer counts: its last day is the day just before it
function rpgIso(ms){return new Date(ms+RPG_PKT).toISOString().slice(0,10);}
function rpgFromIso(iso){const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso||''));if(!m)return null;const t=Date.UTC(+m[1],m[2]-1,+m[3])-RPG_PKT;return rpgIso(t)===iso?t:null;}
/* The two dates of the Add dialog as typed → {ok, reason, from, to}: from is left out for today (it starts now), to is the end of that day. Whether they are allowed is rogCheck's. */
function rpgDates(from,to,now){
  const f=rpgFromIso(from),t=to?rpgFromIso(to):null;
  if(f===null)return{ok:false,reason:'Choose the day it starts'};
  if(to&&t===null)return{ok:false,reason:'The end is not a date'};
  const o={ok:true,reason:''};if(from!==rpgIso(now))o.from=f;if(t!==null)o.to=rogDayEnd(t);return o;
}

/* ── who sees it ── */
const _rpgReg={};   // tab id -> {load(force), vm(), actions}
let _rpg=_rpgFresh('');
function _rpgFresh(u){return{u,tab:'',pid:'',board:null,skew:0,state:'loading',error:'',loading:null,busy:'',seat:'',log:null,work:{},timer:null,down:false};}
function rpgLook(){return typeof qaCanLook==='function'&&qaCanLook()===true;}
function rpgFlag(key){return typeof kitEnabled==='function'&&typeof kitMount==='function'&&kitEnabled(key);}
// May this login give anything at all? The built-in owners before the first record, or a token with a code that grants something. The server decides.
function rpgMayGive(){return !!(typeof session!=='undefined'&&session)&&(rpgLook()||session.role==='owner'||gvHasRole('own','opm','qcm'));}   // the codes in a grantedBy of js/roles-core.js: tests/kit-roles.test.js keeps the two the same
function rpgTabs(){return rpgMayGive()?RPG_TABS.filter(t=>rpgFlag(t.flag)&&(t.id!=='leaver'||!!_rpgReg[t.id])):[];}
function rpgCanSee(){return rpgTabs().length>0;}
/* A tab of another file (loaded after this one): {load(force)?, vm(), actions}. vm() is what its screen gets as vm.body; its screen is drawn in the page's own frame. */
function rpgRegisterTab(id,o){_rpgReg[id]=o;}

/* ── the server ── */
/* → {ok, status, code, error, data}; never rejects. code: '' | 'offline' | 'network' | 'off' (not switched on) | 'stale' (409) | 'refused'.
   A read names itself in the address too: only those pass the test login's write guard (js/shared.js), and the server refuses its saves anyway. */
const RPG_READS=['board','log','tasks','mine'];
async function rpgCall(action,body){
  const read=RPG_READS.includes(action),bad=(code,error,status,data)=>({ok:false,status:status||0,code,error,data:data||{}});
  if(!read&&rpgLook())return bad('refused','The test login can look, not save.');
  if(typeof navigator!=='undefined'&&navigator.onLine===false)return bad('offline','You are offline.'+(read?'':' Nothing was saved.'));
  try{
    const u=typeof auth!=='undefined'&&auth?auth.currentUser:null;
    if(!u)return bad('refused','Sign in again and retry.');
    const idToken=await u.getIdToken(),ctl=new AbortController(),t=setTimeout(()=>ctl.abort(),RPG_CALL_MS);
    let r,j={};
    try{
      r=await fetch(RPG_FN+(read?'?look='+action:''),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.assign({},body,{action,idToken})),signal:ctl.signal});
      try{j=await r.json();}catch(e){}
    }finally{clearTimeout(t);}
    if(r.ok&&j&&j.ok===true)return{ok:true,status:r.status,code:'',error:'',data:j};
    const why=j&&typeof j.error==='string'&&j.error;
    if(r.status===503)return bad('off',why||'Roles are not switched on yet.',503);
    return bad(r.status===409?'stale':'refused',why||'Something went wrong. Try again.',r.status,j);
  }catch(e){return bad('network',read?'The server did not answer. Check the connection.':'The server did not answer. It may or may not be saved: look at the list before you try again.');}
}

/* ── the board ── */
const rpgNow=()=>Date.now()+_rpg.skew;   // the server's clock, so a wrong phone clock changes no date
function rpgMine(){const u=typeof session!=='undefined'&&session?session.u:'';if(_rpg.u!==u){clearTimeout(_rpg.timer);_rpg=_rpgFresh(u);}return _rpg;}
function rpgLoad(){
  const S=rpgMine();
  if(S.loading)return S.loading;
  S.loading=rpgCall('board').then(r=>{
    S.loading=null;
    if(S!==_rpg)return;
    if(r.ok&&r.data.look)r.data.me=Object.assign({},r.data.me,{isOwner:true});   // the test login is shown what an Owner sees; every button that saves stays off, and the server refuses it
    if(r.ok){S.board=r.data;S.skew=(Number(r.data.now)||Date.now())-Date.now();S.state='ready';S.error='';_rpgClock();}
    else if(r.code==='off'||!S.board){S.state=r.code==='off'?'off':r.code==='offline'?'offline':'error';S.error=r.error;if(r.code==='off')S.board=null;}
    else S.error=r.error;   // the last list stays on the screen, with a line that it is old
    rpgPaint();
  });
  rpgPaint();
  return S.loading;
}
// The next start or end on the board: draw again at that moment, and ask the server what it made of it.
function _rpgClock(){
  const S=_rpg,now=rpgNow(),next=S.board.assignments.flatMap(a=>[a.from,a.to]).filter(x=>typeof x==='number'&&x>now).sort((a,b)=>a-b)[0];
  clearTimeout(S.timer);
  if(next)S.timer=setTimeout(()=>{if(S!==_rpg||currentPage!=='roles')return;if(rpgNow()>=next)rpgLoad();else _rpgClock();},Math.min(next-now+500,1800000));
}

/* ── the model of the page (pure from here: s = a state with a board, now in ms) ── */
const rpgOpen=(b,now)=>b.assignments.filter(a=>rogState(a,now)!=='expired');
const rpgPerson=(b,id)=>b.people.find(p=>p.employeeId===id)||null;
const rpgName=(b,id)=>{const p=rpgPerson(b,id);return p?p.name:'Somebody no longer listed';};
const rpgLabel=id=>{const r=rolById(id);return r?r.label:id&&id!=='-'?String(id):'-';};
const rpgCodes=me=>me.isOwner&&!me.codes.includes('own')?me.codes.concat('own'):me.codes;
function rpgCheck(b,role,employeeId,o,now){
  const p=rpgPerson(b,employeeId);
  if(!p||!rolById(role))return{ok:false,reason:'Choose a person and a role'};
  return rogCheck(Object.assign({codes:rpgCodes(b.me),bootstrapOwner:!!b.me.bootstrap,self:b.me.employeeIds.includes(employeeId),role,target:{employeeId,login:!!p.login},assignments:b.assignments,now,nameOf:id=>(rpgPerson(b,id)||{}).name},o));
}
const RPG_STATE={pending:'Waits for the first sign-in',ending:'Being removed'};
function rpgPeopleVm(b,pid,now){
  const list=b.people.filter(p=>p.active!==false).sort((x,y)=>x.name.localeCompare(y.name)),p=list.find(x=>x.employeeId===pid)||list[0]||null,codes=rpgCodes(b.me);
  const row=a=>{const r=rolById(a.role),st=rogState(a,now),own=b.me.employeeIds.includes(a.employeeId),may=!!r&&rolCanGrant(codes,r.code,{self:own});
    return{id:a.id,role:rpgLabel(a.role),since:rpgDay(a.from),until:a.to?rpgLastDay(a.to):'',cover:!!a.cover,coverFor:a.cover?rpgName(b,a.cover.forEmployeeId):'',state:st,note:st==='scheduled'?'Starts '+rpgDay(a.from):RPG_STATE[st]||'',
      label:!!r&&r.kind==='label',one:!!r&&r.one===true,canRemove:may&&st!=='ending',why:may||st==='ending'?'':own?'Not your own':'Only an owner can'};};
  return{list:list.map(x=>({value:x.employeeId,label:x.name,sub:[x.title,x.department].filter(Boolean).join(', ')})),
    person:p&&{id:p.employeeId,name:p.name,title:[p.title,p.department].filter(Boolean).join(', '),login:!!p.login},
    rows:p?rpgOpen(b,now).filter(a=>a.employeeId===p.employeeId).sort((x,y)=>x.from-y.from).map(row):[],
    seats:rogSeats(b.assignments,now).map(s=>({role:s.role,label:rpgLabel(s.role),holders:s.holders.map(h=>rpgName(b,h)).join(', '),held:s.state==='held',covers:s.covers.map(c=>rpgName(b,c.employeeId)+' covering until '+rpgLastDay(c.to)),
      next:s.next.filter(n=>n.state!=='ending').map(n=>rpgName(b,n.employeeId)+(n.state==='pending'?' waits for the first sign-in':' starts '+rpgDay(n.from)))})),
    roles:ROL_TABLE.filter(r=>r.grantable).map(r=>({value:r.id,label:r.label,group:r.group,hint:r.hint})),today:rpgIso(now)};
}
/* What the Add dialog says about one role for the chosen person, before anything is sent. */
function rpgAddVm(b,pid,role,from,to,now){
  if(!role)return{ok:false,kind:'none',text:''};
  const d=rpgDates(from,to,now),c=rpgCheck(b,role,pid,{from:d.from,to:d.to},now),p=rpgPerson(b,pid),r=rolById(role);
  if(!c.ok)return{ok:false,kind:c.has?'has':c.why==='date'?'dates':'no',text:c.reason,useCover:!!c.useCover};
  if(!d.ok)return{ok:false,kind:'dates',text:d.reason};
  return{ok:true,kind:'ok',hint:r.hint||'',text:r.kind==='label'?'A label only: it opens no page and needs no login.'
    :!p.login?'No login yet: the role waits as pending and starts at first sign-in.'
    :d.from?'It starts on '+rpgDay(d.from)+', within about 15 minutes of that day beginning.':'Active within an hour, or at the next sign-in.'};
}
const rpgCoverSeats=(b)=>ROL_TABLE.filter(r=>r.one===true&&r.grantable&&rolCanGrant(rpgCodes(b.me),r.code,{self:false}));
function rpgCoverVm(b,seat,now){
  const seats=rpgCoverSeats(b),id=seats.some(r=>r.id===seat)?seat:seats[0]?seats[0].id:'',s=rogSeats(b.assignments,now).find(x=>x.role===id);
  const run=rpgOpen(b,now).find(a=>a.role===id&&a.cover)||null,holders=s?s.holders:[];
  return{seats:seats.map(r=>({value:r.id,label:r.label})),seat:id,label:rpgLabel(id),holder:holders.map(h=>rpgName(b,h)).join(', '),isOwner:!!b.me.isOwner,
    running:run&&{id:run.id,name:rpgName(b,run.employeeId),forName:rpgName(b,run.cover.forEmployeeId),until:rpgLastDay(run.to),canEnd:rogState(run,now)!=='ending'},
    people:b.people.filter(p=>p.active!==false&&!holders.includes(p.employeeId)).sort((x,y)=>x.name.localeCompare(y.name)).map(p=>({value:p.employeeId,label:p.name,sub:[p.title,p.department].filter(Boolean).join(', ')}))};
}
/* What the Cover form says about a person and a number of days. forEmployeeId = who holds the seat now. */
function rpgCoverAsk(b,seat,who,days,ext,now){
  const n=/^\d{1,3}$/.test(String(days))?+days:0,s=rogSeats(b.assignments,now).find(x=>x.role===seat),holder=s&&s.holders[0]||'';
  const t=rogCover({days:n,isOwner:!!b.me.isOwner,reason:ext,now}),o={ok:false,ends:n>0&&t.end?rpgLastDay(t.end):'',end:t.end,over:!!t.over,extended:!!t.over&&t.ok,no:'',forEmployeeId:holder};
  if(!holder)return Object.assign(o,{no:'Nobody holds this seat. Give the role instead.'});
  if(!who)return o;
  const c=rpgCheck(b,seat,who,{cover:{forEmployeeId:holder,days:n,reason:ext}},now);
  if(!c.ok&&n>0&&(t.ok||c.reason!==t.reason))o.no=c.reason;   // a cover that is only too long has its own box
  o.ok=n>0&&t.ok&&c.ok;
  return o;
}
function rpgLogVm(l){
  return{rows:(l.rows||[]).map((r,i)=>({key:r.at+'-'+i,when:rpgDay(r.at),what:RPG_LOG_WORDS[r.what]||String(r.what||''),role:rpgLabel(r.role),person:r.name||'-',by:r.byName||'-',why:[r.reason,r.forName&&'For '+r.forName,r.handToName&&'Open work to '+r.handToName].filter(Boolean).map(x=>x.replace(/\.$/,'')).join('. ')})),more:!!l.more,loading:!!l.loading,error:l.error||'',first:!l.rows};
}
/* Everything the screens draw. */
function rpgVm(S,tabs,now){
  const b=S.board,vm={tab:S.tab,tabs:tabs.map(t=>({id:t.id,label:t.label})),state:S.state,error:S.error,look:rpgLook()||!!(b&&b.look),busy:S.busy,loading:!!S.loading,who:''};
  if(b&&!vm.look){const mine=ROL_TABLE.filter(r=>rpgCodes(b.me).includes(r.code)&&ROL_TABLE.some(x=>x.grantedBy.includes(r.code))).map(r=>r.label);vm.who=mine.join(', ');}
  if(S.state!=='ready')return vm;
  const reg=_rpgReg[S.tab];
  vm.body=S.tab==='people'?rpgPeopleVm(b,S.pid,now):S.tab==='cover'?rpgCoverVm(b,S.seat,now):S.tab==='log'?rpgLogVm(S.log||{loading:true}):reg?reg.vm():{};
  return vm;
}

/* ── open work on a seat: counts of what that seat's own pages show, read only ── */
/* role id -> a function giving {n, text} ; a role that is not here has no such list in the app, and the dialog says so. A failed read is "not known", never 0. */
const RPG_WORK={
  cutting_lead:async()=>{
    if(!_posLoadFailed||_posLoadFailed.includes('pos'))throw new Error('POs not read');
    const n=phkLists(allPOs,{q:'',now:Date.now(),settings:phSettingsNow(),mark:()=>null}).todo.filter(r=>r.started).length;return{n,text:n+(n===1?' cutting entry':' cutting entries')+' in progress'};
  },
  qc_manager:async()=>{
    const pos=await phqcLoadPos(false);await Promise.all(['recon','lots'].map(s=>phLoadStage(s,{})));
    const rc=phGet('recon'),lots=phGet('lots');if(!rc.ok||!lots.ok)throw new Error('QC lists not read');
    const m=qcdBuild(pos,rc.rows,lots.rows,Date.now());if(m.error)throw new Error('POs not read');
    const n=m.groups.ready.length;return{n,text:n+(n===1?' PO':' POs')+' ready to close'};
  },
  store_manager:async()=>{const n=(await fsList('po_issue_requests')).filter(_pirOpen).length;return{n,text:n+(n===1?' trims request':' trims requests')+' open'};},
  printing_vendor:async()=>{const n=(await getDocs(collection(db,'printing_jobs'))).docs.map(d=>d.data()).filter(j=>j.cancelled!==true&&j.currentStage!=='closed').length;return{n,text:n+(n===1?' embellishment job':' embellishment jobs')+' open'};}
};
/* → {state:'none'|'work'|'unknown', text}. Never rejects, never waits longer than 8 seconds. */
async function rpgWork(role){
  const r=rolById(role),f=RPG_WORK[role];
  if(!r||r.kind==='label')return{state:'none',text:''};
  if(!f)return{state:'unknown',text:'The app keeps no list of open work for this role.'};
  try{
    const w=await Promise.race([f(),new Promise((_,no)=>setTimeout(()=>no(new Error('slow')),8000))]);
    return{state:w.n>0?'work':'none',text:w.text};
  }catch(e){return{state:'unknown',text:'The list of open work could not be read.'};}
}

/* ── saving ── */
/* One save at a time. After it the board is read again, whatever the answer: a 409 means somebody else was first, a lost answer may still have been saved. → {ok, error} */
async function _rpgSave(what,body,done){
  const S=rpgMine();
  if(S.busy)return{ok:false,error:'Still saving. Wait a moment.'};
  S.busy=what;rpgPaint();
  const r=await rpgCall(what,body);
  const half=r.data&&r.data.recorded===true;   // written down, and the server finishes the rest by itself
  if(S!==_rpg)return{ok:false,error:r.error};
  if(r.status||r.code==='network'){S.loading=null;await rpgLoad();if(S.log)rpgLogLoad(true);}
  S.busy='';rpgPaint();
  if(r.ok||half)showToast(half?r.error:done,half?'warn':false);
  return{ok:r.ok||half,error:r.error};
}
async function rpgLogLoad(fresh){
  const S=rpgMine(),L=S.log=S.log||{rows:null,more:false};
  if(L.loading&&!fresh)return;
  const n=L.n=(L.n||0)+1,last=!fresh&&L.rows&&L.rows.length?L.rows[L.rows.length-1].at:null;
  L.loading=true;L.error='';rpgPaint();
  const r=await rpgCall('log',Object.assign({limit:RPG_LOG_PAGE},last?{before:last}:{}));
  if(S!==_rpg||L.n!==n)return;
  L.loading=false;
  if(r.ok){L.rows=(last?L.rows:[]).concat(r.data.rows||[]);L.more=!!r.data.more;}else L.error=r.error;
  rpgPaint();
}
const rpgActions={
  tab:id=>{const S=rpgMine();if(!rpgTabs().some(t=>t.id===id))return;S.tab=id;_rpgOpenTab(false);rpgPaint();},
  retry:()=>{const S=rpgMine();if(!S.board)S.state='loading';rpgLoad();_rpgOpenTab(true);},
  pick:id=>{rpgMine().pid=id;rpgPaint();},
  seat:id=>{rpgMine().seat=id;rpgPaint();},
  goCover:role=>{const S=rpgMine();S.seat=role;rpgActions.tab('cover');},
  canCover:()=>rpgTabs().some(t=>t.id==='cover'),
  ask:(pid,role,from,to)=>rpgAddVm(rpgMine().board,pid,role,from,to,rpgNow()),
  askCover:(seat,who,days,ext)=>rpgCoverAsk(rpgMine().board,seat,who,days,ext,rpgNow()),
  work:id=>{const a=_rpg.board&&_rpg.board.assignments.find(x=>x.id===id);return a&&!a.cover?rpgWork(a.role):Promise.resolve({state:'none',text:''});},   // ending a cover: the work goes back to the holder
  give:(pid,role,from,to,reason)=>{
    const b=rpgMine().board,now=rpgNow(),c=rpgAddVm(b,pid,role,from,to,now);
    if(!c.ok||!rogReason(reason))return Promise.resolve({ok:false,error:c.text||'Write a reason'});
    const d=rpgDates(from,to,now),body={role,employeeId:pid,reason:rogReason(reason)};if(d.from)body.from=d.from;if(d.to)body.to=d.to;
    return _rpgSave('grant',body,rpgLabel(role)+' given to '+rpgName(b,pid)+'. '+c.text);
  },
  cover:(seat,who,days,ext)=>{
    const b=rpgMine().board,c=rpgCoverAsk(b,seat,who,days,ext,rpgNow());
    if(!c.ok)return Promise.resolve({ok:false,error:c.no||'Check the form'});
    const body={role:seat,employeeId:who,to:c.end,cover:{forEmployeeId:c.forEmployeeId},reason:'Cover, '+days+(+days===1?' day':' days')};if(c.over)body.extendReason=rogReason(ext);
    return _rpgSave('grant',body,rpgName(b,who)+' now covers '+rpgLabel(seat)+' until '+c.ends+'.');
  },
  remove:(id,reason,handTo)=>{
    const b=rpgMine().board,a=b.assignments.find(x=>x.id===id);
    if(!a)return Promise.resolve({ok:false,error:'This role is not held any more.'});
    if(!rogReason(reason))return Promise.resolve({ok:false,error:'Write a reason'});
    const r=rolById(a.role),body={id,reason:rogReason(reason)};if(handTo)body.handTo=handTo;
    const last=!a.cover&&r&&r.one&&!rogSeats(b.assignments.filter(x=>x.id!==id),rpgNow()).find(x=>x.role===a.role).holders.length;
    return _rpgSave('remove',body,a.cover?'Cover ended.':rpgLabel(a.role)+' removed from '+rpgName(b,a.employeeId)+'.'+(last?' The seat is vacant: the owners are told.':''));
  },
  logMore:()=>rpgLogLoad(false),
  logRetry:()=>rpgLogLoad(!(_rpg.log&&_rpg.log.rows))
};

/* ── the page ── */
function rpgRenderPage(m){
  const tabs=rpgTabs();
  if(!tabs.length){m.innerHTML='<div class="empty">Roles is not open for this login.</div>';return;}
  const S=rpgMine();
  if(!tabs.some(t=>t.id===S.tab))S.tab=tabs[0].id;
  m.innerHTML='<div id="rpg-host">'+gvSkeleton(4)+'</div>';
  if(typeof kitPrepare==='function')kitPrepare(tabs[0].flag);
  S.down=false;
  if(!S.board)S.state='loading';
  rpgLoad();_rpgOpenTab(true);
}
function _rpgOpenTab(force){const S=_rpg,r=_rpgReg[S.tab];if(S.tab==='log'){if(force||!S.log)rpgLogLoad(true);}else if(r&&r.load)r.load(force);}
function rpgPaint(){
  const host=document.getElementById('rpg-host'),S=rpgMine(),tabs=rpgTabs(),t=RPG_TABS.find(x=>x.id===S.tab);
  if(currentPage!=='roles'||!host||!t||S.down)return;
  const reg=_rpgReg[S.tab];
  kitMount(host,t.screen,{vm:rpgVm(S,tabs,rpgNow()),actions:reg?Object.assign({},rpgActions,reg.actions):rpgActions},()=>{   // a new page: there is no older screen to fall back to
    S.down=true;if(typeof kitUnmount==='function')kitUnmount(host);
    host.innerHTML='<div class="empty">The Roles page could not be opened. Check the connection. <button type="button" class="btn-outline" onclick="window.showPage(\'roles\')">Try again</button></div>';
  },t.flag);
}

/* ── the cover banner: "Covering for B until date", on the pages of the seat, for the person who covers ── */
/* Asked once per sign-in and again every 10 minutes at a page change, only while this login's own 'Roles:cover' flag is on. Not for the test login: it covers nobody. */
let _rpgCov={u:'',at:0,rows:[],off:false,skew:0};
const rpgOnPage=(role,page)=>(RPG_SEAT_PAGES[role]||[]).some(p=>p.endsWith('*')?String(page).startsWith(p.slice(0,-1)):p===page);
// rows: the caller's own assignments. Only a cover that runs now counts.
function rpgBannerText(rows,page,now){return(rows||[]).filter(r=>r.cover&&r.state!=='ending'&&r.from<=now&&r.to>now&&rpgOnPage(r.role,page)).map(r=>'Covering for '+(r.cover.forName||'the holder')+' until '+rpgLastDay(r.to)+' ('+rpgLabel(r.role)+')').join(' · ');}
function _rpgBannerDraw(page){
  let el=document.getElementById('rpg-cover-banner');
  const text=rpgBannerText(_rpgCov.rows,page,Date.now()+_rpgCov.skew),body=text&&!el?document.querySelector('.app-body'):null;
  if(body){el=document.createElement('div');el.id='rpg-cover-banner';el.setAttribute('role','status');body.parentNode.insertBefore(el,body);}
  if(el){el.textContent=text;el.style.display=text?'':'none';}
}
function rpgBanner(page){
  const u=typeof session!=='undefined'&&session?session.u:'';
  if(_rpgCov.u!==u)_rpgCov={u,at:0,rows:[],off:false,skew:0};
  if(!u||rpgLook()||!rpgFlag('Roles:cover')){if(_rpgCov.rows.length){_rpgCov.rows=[];_rpgBannerDraw(page);}return;}
  const C=_rpgCov;_rpgBannerDraw(page);
  if(C.off||Date.now()-C.at<600000)return;
  C.at=Date.now();
  rpgCall('mine').then(r=>{if(C!==_rpgCov)return;if(r.code==='off')C.off=true;if(r.ok){C.rows=r.data.assignments||[];C.skew=(Number(r.data.now)||Date.now())-Date.now();_rpgBannerDraw(currentPage);}});
}

if(typeof module!=='undefined'&&module.exports)module.exports={RPG_TABS,RPG_SEAT_PAGES,RPG_LOG_WORDS,rpgDay,rpgLastDay,rpgIso,rpgFromIso,rpgDates,rpgOnPage,rpgBannerText};
