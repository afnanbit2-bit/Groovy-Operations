/* Project Denim v2 phase 7 (Dec 2026): line comments and the team chat, js/pdv2-chat.js (globals pdv2ch*).
   Comments: project_denim_threads/{targetKey} is a tiny parent (type, count, lastAt, lastBy) plus messages/{ts-rand} (the append-only text). A target is a parcel CN, a statement line, a ledger payment or a cost
   proposal; targetKey = type + '_' + a sanitised id (pdv2chKey). Chat: ONE room, project_denim_chat/{ts-rand}, the same message shape.
   Message = {kind:'msg'|'hide', text, by, byName, role, at, ref}. Nobody edits or deletes: an owner hides a message by adding a 'hide' event whose ref is the message id (the text stays in the database, the
   screen shows "Hidden by an owner"). Mirror of the rules in firestore.rules (tests/project-denim-chat.test.js holds PDV2CH_FIELDS equal to pdchMsgOk).
   Badge counts: ONE read of project_denim_threads per page visit (one document per thread that has comments, NOT one read per row); refreshed locally after a post. A thread's messages are read only when it is opened.
   Chat: a realtime listener ONLY while the chat sheet is open (unsubscribed on close), the newest 50 with "Load earlier"; the unread dot is a throttled one-off read of the newest 10 messages against a per-user
   lastSeen kept in localStorage (no writes). Rendering is textContent only.
   Roles: pdv2chRole() answers owner / accounts / '' from the signed-in username until Phase 6's role module exists. The rules force the stored role to match the signed-in email. */
const PDV2CH_THREADS='project_denim_threads',PDV2CH_CHAT='project_denim_chat';
const PDV2CH_TYPES=['parcel','stmt','pay','prop'];
const PDV2CH_FIELDS=['kind','text','by','byName','role','at','ref'];
const PDV2CH_PARENT_FIELDS=['type','count','lastAt','lastBy','lastByName'];
const PDV2CH_MAX=2000,PDV2CH_HIDE_MAX=200,PDV2CH_PAGE=50,PDV2CH_THREAD_CAP=300,PDV2CH_PROBE_MS=120000;
const PDV2CH_TZ='Asia/Karachi';
const PDV2CH_RULES_MSG='Chat and comments need the Firestore rules update (owner publishes from the Console).';
const PDV2CH_ROLE_WORDS={owner:'Owner',accounts:'Accounts',partner:'Babar'};

/* ── pure helpers ─────────────────────────────────────────────────────────── */
function pdv2chRole(u){
  const n=u===undefined?_pdSessionU():String(u||'');
  if(n==='afnan'||n==='ammar')return 'owner';
  if(n==='mustafa')return 'accounts';
  return '';
}
function pdv2chCanUse(){return pdv2chRole()!=='';}
function pdv2chIsOwner(){return pdv2chRole()==='owner';}
// type + one or more id parts -> 'parcel_PX123', 'stmt_6001-30-classic-straight-leg', or '' when the type is unknown or nothing usable is left.
function pdv2chKey(type,parts){
  if(PDV2CH_TYPES.indexOf(type)<0)return '';
  const a=(Array.isArray(parts)?parts:[parts]).map(p=>String(p==null?'':p).replace(/[^A-Za-z0-9]+/g,'-').replace(/^-+|-+$/g,'')).filter(Boolean);
  const id=a.join('-').slice(0,60).replace(/-+$/,'');
  return id?type+'_'+id:'';
}
function pdv2chText(raw,max){
  const t=String(raw==null?'':raw).replace(/\r\n?/g,'\n').trim();
  const cap=max||PDV2CH_MAX;
  if(!t)return{ok:false,problem:'Write something first.'};
  if(t.length>cap)return{ok:false,problem:'Too long: '+t.length+' of '+cap+' characters.'};
  return{ok:true,text:t};
}
function pdv2chId(now,rnd){
  const r=typeof rnd==='number'?rnd:Math.random();
  let s='';for(let i=0;i<4;i++)s+='abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(((r*1e9)/Math.pow(36,i))%36)];
  return String(Math.floor(now)).padStart(13,'0')+'-'+s;
}
// A message exactly as the rules want it. role comes from pdv2chRole (the rules re-derive it from the email).
function pdv2chBuild(raw,user,name,role,now){
  const t=pdv2chText(raw);if(!t.ok)return t;
  if(!user||!role)return{ok:false,problem:'You are not signed in to Project Denim.'};
  return{ok:true,doc:{kind:'msg',text:t.text,by:user,byName:String(name||user).slice(0,60),role,at:now,ref:''}};
}
function pdv2chHideBuild(refId,reason,user,name,role,now){
  if(role!=='owner')return{ok:false,problem:'Only an owner can hide a message.'};
  if(!/^[0-9]{13}-[a-z0-9]{4}$/.test(String(refId||'')))return{ok:false,problem:'That message cannot be hidden.'};
  const t=String(reason==null?'':reason).trim();
  if(t.length>PDV2CH_HIDE_MAX)return{ok:false,problem:'Reason too long.'};
  return{ok:true,doc:{kind:'hide',text:t,by:user,byName:String(name||user).slice(0,60),role,at:now,ref:refId}};
}
// Rows as read -> only well-formed ones (a stray document never breaks the list).
function pdv2chClean(rows){
  return(rows||[]).filter(r=>r&&(r.kind==='msg'||r.kind==='hide')&&typeof r.text==='string'&&typeof r.by==='string'&&typeof r.at==='number'&&isFinite(r.at)&&typeof r._id==='string');
}
// Messages oldest first, each marked hidden when a 'hide' event points at it.
function pdv2chFold(rows){
  const c=pdv2chClean(rows),hid={};
  c.forEach(r=>{if(r.kind==='hide'&&r.ref)hid[r.ref]=r;});
  return c.filter(r=>r.kind==='msg').map(r=>Object.assign({},r,{hidden:!!hid[r._id],hiddenBy:hid[r._id]?(hid[r._id].byName||hid[r._id].by):''}))
    .sort((a,b)=>a.at-b.at||(a._id<b._id?-1:(a._id>b._id?1:0)));
}
function pdv2chUnread(msgs,seen,me){return(msgs||[]).filter(m=>!m.hidden&&m.by!==me&&m.at>(seen||0)).length;}
function pdv2chTime(ms){
  if(typeof ms!=='number'||!isFinite(ms))return '';
  try{return new Intl.DateTimeFormat('en-GB',{timeZone:PDV2CH_TZ,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(ms));}catch(e){return '';}
}
function _pdv2chSeenKey(){return 'pdv2ch-seen:'+_pdSessionU();}
function pdv2chSeenGet(){try{return Number(localStorage.getItem(_pdv2chSeenKey()))||0;}catch(e){return 0;}}
function pdv2chSeenSet(ms){try{if(ms>pdv2chSeenGet())localStorage.setItem(_pdv2chSeenKey(),String(ms));}catch(e){}}

/* ── state and reads ──────────────────────────────────────────────────────── */
let _pdv2ch={counts:{state:'idle',map:{}},probeAt:0,unread:0,chat:null};
function pdv2chErrText(e){
  if(e&&e.code==='permission-denied')return PDV2CH_RULES_MSG;
  if(e&&e.code==='timeout')return 'That took too long. Check the connection and try again.';
  return 'Could not reach the server. Try again in a moment.';
}
async function pdv2chLoadCounts(){
  if(!pdv2chCanUse()||_pdv2ch.counts.state==='loading')return;
  _pdv2ch.counts.state='loading';
  try{
    const snap=await _pdRace(_pdRetry(()=>getDocs(collection(db,PDV2CH_THREADS))),PD_READ_MS);
    const map={};snap.forEach(d=>{const x=d.data();if(x&&Number(x.count)>0)map[d.id]=Number(x.count);});
    _pdv2ch.counts={state:'ok',map};
  }catch(e){_pdv2ch.counts={state:'error',map:{}};} // badges simply stay absent; opening a thread still works and shows its own error
  pdv2chRefreshBadges();
}
function pdv2chRefreshBadges(){
  Array.prototype.forEach.call(document.querySelectorAll('.pdv2-ch-cb[data-key]'),b=>_pdv2chBadge(b));
}
function _pdv2chBadge(b){
  const n=_pdv2ch.counts.map[b.getAttribute('data-key')]||0,em=b._pdv2chEm;
  if(em){em.textContent=n>99?'99+':String(n);em.hidden=n<1;}
  b.setAttribute('aria-label',(b.getAttribute('data-what')||'Comments')+(n>0?', '+n+(n===1?' comment':' comments'):''));
}
async function pdv2chProbe(force){
  if(!pdv2chCanUse())return;
  const now=Date.now();
  if(!force&&now-_pdv2ch.probeAt<PDV2CH_PROBE_MS)return;
  _pdv2ch.probeAt=now;
  try{
    const snap=await _pdRace(getDocs(query(collection(db,PDV2CH_CHAT),orderBy('at','desc'),limit(10))),PD_READ_MS);
    const rows=[];snap.forEach(d=>{const x=d.data();if(x)rows.push(Object.assign({},x,{_id:d.id}));});
    _pdv2ch.unread=pdv2chUnread(pdv2chFold(rows),pdv2chSeenGet(),_pdSessionU());
  }catch(e){_pdv2ch.unread=0;}
  _pdv2chPaintDot();
}
function _pdv2chPaintDot(){
  Array.prototype.forEach.call(document.querySelectorAll('.pdv2-ch-fab'),f=>{
    const on=_pdv2ch.unread>0;
    f.classList.toggle('unread',on);
    f.setAttribute('aria-label',on?'Team chat, new messages':'Team chat');
  });
}

/* ── writes ───────────────────────────────────────────────────────────────── */
function _pdv2chWho(){const u=_pdSessionU();return{user:u,name:(typeof session!=='undefined'&&session&&session.name)||u,role:pdv2chRole()};}
async function pdv2chPostThread(type,key,raw){
  const w=_pdv2chWho(),now=Date.now(),b=pdv2chBuild(raw,w.user,w.name,w.role,now);
  if(!b.ok)return{ok:false,problem:b.problem};
  if(!key||PDV2CH_TYPES.indexOf(type)<0)return{ok:false,problem:'This line cannot take comments.'};
  if(_pdOffline())return{ok:false,problem:'No connection. Nothing was sent.'};
  const id=pdv2chId(now);
  try{
    let count=1;
    await runTransaction(db,async tx=>{
      const pr=doc(db,PDV2CH_THREADS,key),ps=await tx.get(pr);
      const n=ps.exists()?(Number((ps.data()||{}).count)||0):0;count=n+1;
      tx.set(doc(db,PDV2CH_THREADS,key,'messages',id),b.doc);
      if(ps.exists())tx.update(pr,{count:n+1,lastAt:now,lastBy:w.user,lastByName:b.doc.byName});
      else tx.set(pr,{type,count:1,lastAt:now,lastBy:w.user,lastByName:b.doc.byName});
    });
    _pdv2ch.counts.map[key]=count;pdv2chRefreshBadges();
    try{if(typeof logActivity==='function')logActivity('Denim comment',key);}catch(_){}
    return{ok:true,row:Object.assign({},b.doc,{_id:id})};
  }catch(e){return{ok:false,denied:!!(e&&e.code==='permission-denied'),problem:pdv2chErrText(e)};}
}
async function pdv2chPostChat(raw){
  const w=_pdv2chWho(),now=Date.now(),b=pdv2chBuild(raw,w.user,w.name,w.role,now);
  if(!b.ok)return{ok:false,problem:b.problem};
  if(_pdOffline())return{ok:false,problem:'No connection. Nothing was sent.'};
  try{await setDoc(doc(db,PDV2CH_CHAT,pdv2chId(now)),b.doc);return{ok:true};}
  catch(e){return{ok:false,denied:!!(e&&e.code==='permission-denied'),problem:pdv2chErrText(e)};}
}
async function pdv2chHide(path,refId){
  const w=_pdv2chWho(),now=Date.now(),b=pdv2chHideBuild(refId,'',w.user,w.name,w.role,now);
  if(!b.ok)return{ok:false,problem:b.problem};
  if(_pdOffline())return{ok:false,problem:'No connection. Nothing was changed.'};
  try{const id=pdv2chId(now);await setDoc(doc(db,...path,id),b.doc);return{ok:true,row:Object.assign({},b.doc,{_id:id})};}
  catch(e){return{ok:false,problem:pdv2chErrText(e)};}
}

/* ── render ───────────────────────────────────────────────────────────────── */
function _pdv2chBubble(m,me,canHide,onHide){
  const mine=m.by===me;
  const n=_pdv2El('div','pdv2-ch-msg'+(mine?' me':'')+(m.hidden?' hid':''));
  const h=_pdv2El('div','pdv2-ch-meta');
  h.appendChild(_pdv2El('b','',m.byName||m.by));
  const rw=PDV2CH_ROLE_WORDS[m.role];if(rw)h.appendChild(_pdv2El('span','pdv2-ch-role',rw));
  h.appendChild(_pdv2El('time','pdv2-ch-time',pdv2chTime(m.at)));
  n.appendChild(h);
  n.appendChild(_pdv2El('div','pdv2-ch-text',m.hidden?'Hidden by '+(m.hiddenBy||'an owner'):m.text));
  if(canHide&&!m.hidden){
    const b=_pdv2El('button','pdv2-ch-hide','Hide');b.setAttribute('type','button');b.setAttribute('aria-label','Hide this message from everyone (owners only)');
    b.addEventListener('click',()=>onHide(m));n.appendChild(b);
  }
  return n;
}
function _pdv2chComposer(placeholder,label,onSend){
  const f=_pdv2El('form','pdv2-ch-compose');f.setAttribute('novalidate','');
  const ta=document.createElement('textarea');ta.className='pdv2-ch-in';ta.setAttribute('rows','1');ta.setAttribute('maxlength',String(PDV2CH_MAX));
  ta.setAttribute('placeholder',placeholder);ta.setAttribute('aria-label',label);ta.setAttribute('autocomplete','off');
  const b=_pdv2El('button','pdv2-ch-send');b.setAttribute('type','submit');b.setAttribute('aria-label','Send');b.appendChild(pdv2Icon('send'));
  const err=_pdv2El('p','pdv2-ch-err');err.setAttribute('role','alert');err.hidden=true;
  let busy=false;
  const submit=async()=>{
    if(busy)return;
    const t=pdv2chText(ta.value);
    if(!t.ok){err.textContent=t.problem;err.hidden=false;return;}
    busy=true;b.disabled=true;ta.setAttribute('aria-busy','true');err.hidden=true;b.classList.add('busy');
    const r=await onSend(ta.value);
    busy=false;b.disabled=false;ta.removeAttribute('aria-busy');b.classList.remove('busy');
    if(r&&r.ok){ta.value='';ta.style.height='';}
    else{err.textContent=(r&&r.problem)||'Not sent.';err.hidden=false;}
    ta.focus();
  };
  f.addEventListener('submit',ev=>{ev.preventDefault();submit();});
  ta.addEventListener('keydown',ev=>{if(ev.key==='Enter'&&!ev.shiftKey&&!ev.isComposing){ev.preventDefault();submit();}});
  ta.addEventListener('input',()=>{ta.style.height='auto';ta.style.height=Math.min(ta.scrollHeight,120)+'px';});
  f.appendChild(ta);f.appendChild(b);
  const wrap=_pdv2El('div','pdv2-ch-cwrap');wrap.appendChild(err);wrap.appendChild(f);
  return{node:wrap,focus:()=>ta.focus()};
}
function _pdv2chNear(el){return el.scrollHeight-el.scrollTop-el.clientHeight<80;}

// The small comment button a row carries. parts = the id parts of pdv2chKey; what = a short label for screen readers.
function pdv2chBtn(type,parts,what){
  const key=pdv2chKey(type,parts);
  const b=_pdv2El('button','pdv2-ch-cb');b.setAttribute('type','button');b.setAttribute('aria-haspopup','dialog');
  b.setAttribute('data-key',key);b.setAttribute('data-what','Comments on '+what);
  b.appendChild(pdv2Icon('comment'));
  b._pdv2chEm=_pdv2El('em');b.appendChild(b._pdv2chEm);
  _pdv2chBadge(b);
  b.addEventListener('click',ev=>{ev.stopPropagation();pdv2chOpenThread(type,key,what);});
  if(_pdv2ch.counts.state==='idle')pdv2chLoadCounts();
  return b;
}
function pdv2chOpenThread(type,key,what){
  if(!key||!pdv2chCanUse())return;
  const me=_pdSessionU(),canHide=pdv2chIsOwner();
  const body=_pdv2El('div','pdv2-ch-body');
  body.appendChild(_pdv2El('p','pdv2-ch-sub',what));
  const list=_pdv2El('div','pdv2-ch-list');list.setAttribute('aria-label','Comments');
  const sr=_pdv2El('div','pdv2-ch-sr');sr.setAttribute('role','status');sr.setAttribute('aria-live','polite');
  body.appendChild(list);body.appendChild(sr);
  let rows=[],state='loading',err='';
  const paint=()=>{
    list.textContent='';
    if(state==='loading'){list.appendChild(_pdv2El('p','pdv2-ch-empty','Loading comments…'));return;}
    if(state==='error'){const p=_pdv2El('p','pdv2-ch-empty pdv2-ch-bad',err);p.setAttribute('role','alert');list.appendChild(p);return;}
    const ms=pdv2chFold(rows);
    if(!ms.length){list.appendChild(_pdv2El('p','pdv2-ch-empty','No comments yet. Start the thread below.'));return;}
    ms.forEach(m=>list.appendChild(_pdv2chBubble(m,me,canHide,async mm=>{
      const r=await pdv2chHide([PDV2CH_THREADS,key,'messages'],mm._id);
      if(r.ok){rows.push(r.row);paint();}else{sr.textContent=r.problem;}
    })));
  };
  const comp=_pdv2chComposer('Add a comment','Comment',async raw=>{
    const r=await pdv2chPostThread(type,key,raw);
    if(r.ok){rows.push(r.row);state='ok';paint();list.scrollTop=list.scrollHeight;sr.textContent='Comment posted.';}
    return r;
  });
  body.appendChild(comp.node);
  pdv2SheetOpen('Comments',body);
  paint();comp.focus();
  (async()=>{
    try{
      const snap=await _pdRace(_pdRetry(()=>getDocs(query(collection(db,PDV2CH_THREADS,key,'messages'),orderBy('at'),limit(PDV2CH_THREAD_CAP)))),PD_READ_MS);
      const got=[];snap.forEach(d=>{const x=d.data();if(x)got.push(Object.assign({},x,{_id:d.id}));});
      const have={};got.forEach(r=>{have[r._id]=1;});
      rows=got.concat(rows.filter(r=>!have[r._id]));state='ok';
    }catch(e){state='error';err=pdv2chErrText(e);}
    if(document.body.contains(list))paint();
  })();
}

/* ── the team chat ────────────────────────────────────────────────────────── */
function pdv2chFab(){
  const b=_pdv2El('button','pdv2-ch-fab');b.setAttribute('type','button');b.setAttribute('aria-haspopup','dialog');b.setAttribute('aria-label','Team chat');
  b.appendChild(pdv2Icon('chat'));b.appendChild(_pdv2El('span','pdv2-ch-dot'));
  b.addEventListener('click',pdv2chOpenChat);
  pdv2chProbe(false);
  if(_pdv2ch.counts.state==='idle')pdv2chLoadCounts(); // the page's badges, once per visit, whichever tab opened first
  if(_pdv2ch.unread>0){b.classList.add('unread');b.setAttribute('aria-label','Team chat, new messages');}
  return b;
}
function pdv2chOpenChat(){
  if(!pdv2chCanUse())return;
  const me=_pdSessionU(),canHide=pdv2chIsOwner();
  const body=_pdv2El('div','pdv2-ch-body');
  const list=_pdv2El('div','pdv2-ch-list tall');list.setAttribute('aria-label','Team chat messages');
  const sr=_pdv2El('div','pdv2-ch-sr');sr.setAttribute('role','status');sr.setAttribute('aria-live','polite');
  const more=_pdv2El('button','pdv2-ch-more','Load earlier');more.setAttribute('type','button');more.hidden=true;
  body.appendChild(more);body.appendChild(list);body.appendChild(sr);
  const st={limit:PDV2CH_PAGE,docs:0,rows:[],state:'loading',err:'',first:true,known:{},unsub:null,closed:false};
  const stop=()=>{st.closed=true;if(st.unsub){try{st.unsub();}catch(e){}st.unsub=null;}_pdv2ch.chat=null;};
  const paint=()=>{
    const stick=_pdv2chNear(list);
    list.textContent='';
    if(st.state==='loading'){list.appendChild(_pdv2El('p','pdv2-ch-empty','Loading messages…'));more.hidden=true;return;}
    if(st.state==='error'){const p=_pdv2El('p','pdv2-ch-empty pdv2-ch-bad',st.err);p.setAttribute('role','alert');list.appendChild(p);more.hidden=true;return;}
    const ms=pdv2chFold(st.rows);
    more.hidden=!(st.docs>=st.limit);
    if(!ms.length)list.appendChild(_pdv2El('p','pdv2-ch-empty','No messages yet. Say hello to the team.'));
    ms.forEach(m=>list.appendChild(_pdv2chBubble(m,me,canHide,async mm=>{const r=await pdv2chHide([PDV2CH_CHAT],mm._id);if(!r.ok)sr.textContent=r.problem;})));
    if(stick||st.first)list.scrollTop=list.scrollHeight;
    st.first=false;
  };
  const subscribe=()=>{
    if(st.unsub){try{st.unsub();}catch(e){}st.unsub=null;}
    st.unsub=onSnapshot(query(collection(db,PDV2CH_CHAT),orderBy('at','desc'),limit(st.limit)),snap=>{
      if(st.closed)return;
      const rows=[];snap.forEach(d=>{const x=d.data();if(x)rows.push(Object.assign({},x,{_id:d.id}));});
      st.docs=rows.length;st.rows=rows;st.state='ok';
      const ms=pdv2chFold(rows);
      const fresh=ms.filter(m=>!st.known[m._id]&&m.by!==me);
      const wasKnown=Object.keys(st.known).length>0;
      ms.forEach(m=>{st.known[m._id]=1;});
      if(wasKnown&&fresh.length){const m=fresh[fresh.length-1];sr.textContent='New message from '+(m.byName||m.by)+': '+(m.hidden?'hidden':m.text);}
      const top=ms.length?ms[ms.length-1].at:0;if(top)pdv2chSeenSet(top);
      _pdv2ch.unread=0;
      paint();
    },e=>{if(st.closed)return;st.state='error';st.err=pdv2chErrText(e);paint();});
  };
  more.addEventListener('click',()=>{st.limit+=PDV2CH_PAGE;st.first=false;subscribe();});
  const comp=_pdv2chComposer('Message the team','Message',raw=>pdv2chPostChat(raw));
  body.appendChild(comp.node);
  const sh=pdv2SheetOpen('Team chat',body,false,()=>{stop();_pdv2chPaintDot();});
  _pdv2ch.chat=st;
  paint();comp.focus();
  if(sh)subscribe();
}
