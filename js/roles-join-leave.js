/* Groovy Operations — roles-join-leave.js (Roles, not names: roles when a person joins and when they leave)
   Two screens, each behind its own per-user flag in js/kit-mount.js, off:
     'Roles:signup'  the roles area inside the HR portal's sign-up approval (its RolesArea.vue)
     'Roles:leaver'  closing an HR exit asks the server to end the person's roles; the Leaver screen shows what ended, the empty seats and the
                     owner task "disable this login". The Leaver is a tab of the Roles page (rpgRegisterTab) and a tab of the portal's Exits.
   Loaded by the app after js/roles-page.js; by the portal on demand (its src/lib/kit.ts), with the same
   files. The rules are in js/roles-give.js, the calls and the words of a role in js/roles-page.js, the drawing in
   ui-kit/src/screens/roles/. The app never disables a login: an owner does it by hand and ticks the steps here.
   Prefix rjl / RJL. No person and no role name is typed here. */

const RJL_SIGNUP='Roles:signup',RJL_LEAVER='Roles:leaver',RJL_LOG_ROWS=200;
const rjlOn=()=>typeof rpgFlag==='function'&&rpgFlag(RJL_LEAVER);

/* ── sign-up: the roles area ── */
// May this role go to that person, beside the other ticked ones? The server asks the same again before it saves anything.
function rjlCheck(b,role,employeeId,extra,now){return rpgCheck(b,role,employeeId,{extra,target:{employeeId}},now);}
/* What the area draws. b = the board, t = {employeeId, name}, ticked = role ids. The ticks are asked together, so a pair that may not be on
   one person and a seat somebody holds are seen at once. Nothing is ever ticked here: the job title only marks a suggestion. */
function rjlSignupVm(b,t,ticked,now){
  const p=rpgPerson(b,t.employeeId),codes=rpgCodes(b.me),owner=!!b.me.isOwner,groups=[],suggested=p?rogSuggest(p.title,p.department):[];
  ROL_TABLE.filter(r=>r.grantable).forEach(r=>{
    const c=rjlCheck(b,r.id,t.employeeId,ticked.filter(x=>x!==r.id),now),on=ticked.includes(r.id);
    let g=groups.find(x=>x.name===r.group);if(!g)groups.push(g={name:r.group,rows:[]});
    g.rows.push({id:r.id,label:r.label,on,can:c.ok,text:c.ok||on?r.hint:c.reason,one:r.one===true,suggested:suggested.includes(r.id)});
  });
  const mine=ROL_TABLE.filter(r=>codes.includes(r.code)&&ROL_TABLE.some(x=>x.grantedBy.includes(r.code))).map(r=>r.label);
  return{state:p?'ready':'pick',look:rpgLook()||!!b.look,groups,count:ticked.length,
    as:owner?'Approving as an Owner':mine.length?'Approving as '+mine.join(', '):'Approving',
    can:owner?'You can give any role.':'You can give the roles that are not greyed out. A greyed role says why.'};
}
/* The area on one host element. o = {onChange(list), approve()}: list = [{id,label}] of what is ticked, and [] whenever nothing can be given, so a
   request without roles is today's request. approve() opens today's own Approve question.
   → {target(t), ready(yes, why), done(username), again(), stop()} */
function rjlSignupArea(host,o){
  let board=null,state='loading',error='',t=null,may={yes:false,why:''},ticked=[],done=null,skew=0,dead=false,n=0;
  const list=()=>state==='ready'&&!dead?ticked.map(id=>({id,label:rpgLabel(id)})):[];
  const vm=()=>done?{state:'done',name:t?t.name:'',username:done.username,roles:done.roles}
    :state!=='ready'?{state,error}:!t||!t.employeeId?{state:'pick'}:Object.assign(rjlSignupVm(board,t,ticked,Date.now()+skew),{name:t.name,approve:may.yes,why:may.why});
  const paint=()=>{if(!dead)kitMount(host,'RolesSignup',{vm:vm(),actions},()=>{dead=true;ticked=[];host.innerHTML='';o.onChange([]);},RJL_SIGNUP);};
  const load=async()=>{
    const mine=++n;state='loading';paint();
    const r=await rpgCall('board');
    if(dead||mine!==n)return;
    if(r.ok){board=r.data;if(board.look)board.me=Object.assign({},board.me,{isOwner:true});   // as on the Roles page: the test login is shown what an Owner sees, and ticks nothing
      skew=(Number(r.data.now)||Date.now())-Date.now();state='ready';}
    else{state=r.code==='off'?'off':r.status===403?'refused':'error';error=r.error;ticked=[];}
    // somebody took a seat meanwhile: what may no longer be given comes off by itself
    if(state==='ready'&&t)ticked=ticked.filter((id,i)=>rjlCheck(board,id,t.employeeId,ticked.filter((x,j)=>j!==i),Date.now()+skew).ok);
    o.onChange(list());paint();
  };
  const actions={
    approve:()=>o.approve(),
    toggle:(id,on)=>{
      if(state!=='ready'||!t||done||rpgLook()||board.look)return;
      const rest=ticked.filter(x=>x!==id);
      if(on&&!rjlCheck(board,id,t.employeeId,rest,Date.now()+skew).ok)return;
      ticked=on?rest.concat(id):rest;o.onChange(list());paint();
    },
    retry:load
  };
  load();
  return{
    target:x=>{if(done||t&&x&&t.employeeId===x.employeeId)return;t=x;ticked=[];o.onChange([]);paint();},   // another record: another person, so nothing stays ticked
    ready:(yes,why)=>{if(may.yes===yes&&may.why===why)return;may={yes,why};paint();},
    done:username=>{done={username,roles:list().map(x=>x.label)};paint();},
    again:load,
    stop:()=>{dead=true;kitUnmount(host);}
  };
}

/* ── leaver: after an exit is closed ── */
const rjlJoin=a=>a.join(', ');
/* What to say after the server was asked to end the roles. The exit is closed by then and stays closed, whatever this says. */
function rjlLeaverText(r){
  if(r.code==='off')return'Roles are not switched on, so none were ended.';
  if(r.code==='stale')return'No role was ended: '+r.error;   // the server says why, and its own clock would not end them either
  if(!r.ok)return'The roles could not be ended from here ('+String(r.error||'no answer').replace(/\.$/,'')+'). The server ends them by itself, within about 15 minutes.';
  const d=r.data;if(!d.ended)return'The person\'s open roles are ended.';   // whoever may not see the roles is told no more than that
  const ended=(d.ended||[]).map(rpgLabel),vacant=(d.vacant||[]).map(rpgLabel);
  return(ended.length?'Roles ended today: '+rjlJoin(ended)+'.':'No role was open.')+(vacant.length?' Seat now vacant: '+rjlJoin(vacant)+'.':'')
    +((d.kept||[]).length?' Not ended: '+rjlJoin(d.kept.map(rpgLabel))+'. Another Owner is needed first.':'')
    +(d.task?' The owners have a task: disable this login.':'');
}
/* Asked once the close is saved. → {text}; never rejects, so it cannot fail an exit. Flag off or the test login: no call, null. */
async function rjlAfterClose(employeeId){
  if(!rjlOn()||rpgLook())return null;
  let r;try{r=await rpgCall('leaver',{employeeId});}catch(e){r={ok:false,code:'network',error:'no answer'};}
  const S=_rjlMine();S.pid=employeeId;S.last[employeeId]=r.ok?r.data:null;S.loaded=false;
  return{text:rjlLeaverText(r)};
}

/* ── the Leaver screen ── */
/* host: what differs between the app and the portal, set once by each.
     exits()   -> Promise of [{employeeId, name, status, statusLabel}]   closed and running exits
     board()   the list of roles, as rpgCall answers (left out: asked here)
     close(id) opens today's own Close question for that exit (this screen never closes one itself)
     paint()   draws again */
const _rjlFresh=u=>({u,pid:'',last:{},exits:[],tasks:null,tasksNo:'',log:[],board:null,loaded:false,loading:false,busy:'',error:'',off:false});
const _rjl=Object.assign(_rjlFresh(''),{host:null,n:0});
// Another login on the same device starts empty.
function _rjlMine(){const u=typeof session!=='undefined'&&session?session.u:'';if(_rjl.u!==u){_rjl.n++;Object.assign(_rjl,_rjlFresh(u));}return _rjl;}
function rjlSetHost(h){_rjl.host=h;}
const _rjlPaint=()=>{if(_rjl.host)_rjl.host.paint();};
async function rjlLoad(force){
  const S=_rjlMine();
  if(S.loading||S.loaded&&!force)return;
  const mine=++S.n;S.loading=true;_rjlPaint();
  const[b,t,l,x]=await Promise.all([S.host.board?S.host.board():rpgCall('board'),rpgCall('tasks'),rpgCall('log',{limit:RJL_LOG_ROWS}),S.host.exits().catch(()=>null)]);
  if(mine!==S.n)return;
  S.loading=false;S.loaded=true;S.off=b.code==='off';S.error=b.ok?x?'':'The exits could not be read. Try again.':b.error;
  if(b.ok)S.board=b.data;
  if(t.ok)S.tasks=t.data.tasks||[];
  S.tasksNo=t.ok?'':t.status===403?'Only the owners see and tick this task.':t.error;
  S.log=l.ok?l.data.rows||[]:[];S.exits=x||[];
  _rjlPaint();
}
/* What the screen draws, pure: s = the state above with a board, now in ms. */
function rjlLeaverVm(s,now){
  const base={state:s.off?'off':s.board?'ready':s.loading||!s.loaded?'loading':'error',error:s.error,busy:s.busy,loading:s.loading};
  if(base.state!=='ready')return base;
  const b=s.board,tasks=s.tasks||[],people=s.exits.map(x=>({value:x.employeeId,label:x.name,sub:x.statusLabel}));
  tasks.forEach(t=>{if(!people.some(p=>p.value===t.employeeId))people.push({value:t.employeeId,label:t.name||rpgName(b,t.employeeId),sub:'Closed'});});
  const open=tasks.filter(t=>!t.doneAt),pid=people.some(p=>p.value===s.pid)?s.pid:open.length?open[0].employeeId:people.length?people[0].value:'';
  const ex=s.exits.find(x=>x.employeeId===pid)||null,closed=!!pid&&(!ex||ex.status==='closed'),last=s.last[pid]||null;
  const still=pid?rpgOpen(b,now).filter(a=>a.employeeId===pid).map(a=>a.role):[];
  const kept=last&&last.kept||[];
  const ended=closed?[...new Set((last&&last.ended||[]).concat(s.log.filter(r=>r.what==='exit'&&r.role&&r.employeeId===pid).map(r=>r.role)))].filter(id=>!still.includes(id)):[];
  // a seat counts as empty only while nobody has been given it since
  const vacant=rogSeats(b.assignments,now).filter(x=>x.state==='vacant'&&ended.includes(x.role)).map(x=>rpgLabel(x.role));
  const steps=rogLeaverSteps,task=tasks.find(t=>t.employeeId===pid)||null,look=rpgLook()||!!b.look;
  return Object.assign(base,{look,people,pid,name:pid?people.find(p=>p.value===pid).label:'',closed,
    canClose:!closed&&!!ex&&ex.status==='settled'&&!look,exitNow:ex?ex.statusLabel:'',
    roles:still.map(id=>({role:rpgLabel(id),state:closed?kept.includes(id)?'kept':'waiting':'active'})).concat(ended.map(id=>({role:rpgLabel(id),state:'ended'}))),
    retry:closed&&!look&&still.some(id=>!kept.includes(id)),vacant:rjlJoin(vacant),hadSeat:ended.some(id=>(rolById(id)||{}).one===true),
    steps,task:task&&{id:task.id,username:task.username||'',ticks:steps.map((x,i)=>!!(task.steps&&task.steps[i])),done:!!task.doneAt,when:rpgDay(task.doneAt),by:task.doneBy||'',back:task.returned===true},
    tasksNo:s.tasksNo,canTick:!!b.me.isOwner&&!look,
    open:open.map(t=>({id:t.id,pid:t.employeeId,name:t.name||rpgName(b,t.employeeId),ticked:(t.steps||[]).filter(Boolean).length,of:steps.length,back:t.returned===true}))});
}
async function _rjlSave(what,run){
  const S=_rjl;
  if(S.busy||rpgLook())return;
  S.busy=what;S.error='';_rjlPaint();
  const r=await run();
  S.busy='';if(!r.ok)S.error=r.error;
  _rjlPaint();
}
const rjlActions={
  pickLeaver:id=>{_rjl.pid=id;_rjl.error='';_rjlPaint();},
  closeExit:()=>{const v=rjlLeaverVm(_rjl,Date.now());if(v.canClose)_rjl.host.close(v.pid);},
  reload:()=>rjlLoad(true),
  // the same call as after the close: the server may be asked twice
  endRoles:pid=>_rjlSave('end',async()=>{const r=await rpgCall('leaver',{employeeId:pid});if(r.ok){_rjl.last[pid]=r.data;await rjlLoad(true);}return r;}),
  // step 0 to 3 ticks one of the four; step 'done' says all four are done
  tick:(id,step,done)=>_rjlSave('tick'+step,async()=>{
    const r=await rpgCall('task',{id,step,done});
    if(!r.ok)return r;
    if(r.data.task)_rjl.tasks=_rjl.tasks.map(t=>t.id===id?Object.assign({},t,r.data.task):t);else await rjlLoad(true);
    return r;
  })
};
// For the portal's tab: `const`s of a classic script are not on window, functions are.
function rjlLeaverBody(){return rjlLeaverVm(_rjlMine(),Date.now());}
function rjlLeaverActions(){return rjlActions;}
/* Opens the Leaver tab of the Roles page on one person; false when this login has no such tab. */
function rjlOpen(pid){
  if(typeof rpgTabs!=='function'||!rpgTabs().some(t=>t.id==='leaver'))return false;
  _rjlMine().pid=pid;rpgMine().tab='leaver';window.showPage('roles');return true;
}
/* The app's own side of it. The portal has no js/hrm-exit.js and sets its own (its src/lib/kit.ts). */
if(typeof hexitLoadAll==='function')rjlSetHost({
  board:()=>rpgLoad().then(()=>({ok:!!_rpg.board,data:_rpg.board,code:_rpg.state==='off'?'off':'',error:_rpg.error})),
  exits:async()=>{
    if(!hexitCanManage())return[];
    if(!hrmDataLoaded)await loadHRMData();
    if(!hexitActiveNow())return[];
    const r=await hexitLoadAll();if(r.unread)throw new Error('unread');
    return r.rows.filter(x=>x.status!=='void').map(x=>({employeeId:x.employeeId,name:x.employeeName,status:x.status,statusLabel:hexitStatusLabel(x.status)}));
  },
  close:id=>{Object.assign(_hexitUi,{tab:'open',open:id,box:{id,action:'closed',note:''}});window.showPage('hrm-exits');},
  paint:()=>rpgPaint()
});
if(typeof rpgRegisterTab==='function')rpgRegisterTab('leaver',{load:force=>rjlLoad(force),vm:rjlLeaverBody,actions:rjlActions});

if(typeof module!=='undefined'&&module.exports)module.exports={RJL_SIGNUP,RJL_LEAVER,rjlSignupVm,rjlSignupArea,rjlLeaverText,rjlAfterClose,rjlLeaverVm,rjlActions,rjlSetHost,rjlLoad};
