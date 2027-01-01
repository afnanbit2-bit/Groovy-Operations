/* Groovy Operations: actas.js (Dec 2026)
   Owner-only "Sign in as an employee" (act-as). Plan: hrm/auth-plan.md sections 13 and 15.
   Plain global JS, classic script, loaded after js/auth.js. Every top-level name is prefixed `_aa` / `aa`.

   THE FLOW (all sheets live in index.html, inside #scr-login):
   1. The key sheet (js/auth.js) gets ONE extra row, but only on a device whose saved accounts include an
      owner. That is a display hint. The server decides who is an owner (netlify/functions/act-as.js).
   2. "Confirm it's you": the owner's password (or passkey) signs the OWNER in again, every time, to get a fresh
      ID token. The password is cleared the moment it is used; nothing is stored.
   3. The picker lists what the server returns (owners greyed, accounts with no login greyed).
   4. "Sign in as X?" -> act-as `start` -> signInWithCustomToken. The token carries claims actAs / actAsExp.
   5. While the token says actAs: an amber banner above the app with a countdown and Exit, the tab title is
      prefixed, and the security actions are refused with a toast (the functions refuse them too).
   6. Exit or expiry: act-as `end` (best effort), sign out like Sign out does, and the sign-in screen says so.

   Not kept anywhere: the owner's password, the owner's session after this (Exit signs out, the owner signs in
   again as themselves), and the picker list (memory only, dropped when the flow ends).
   The acting session uses SESSION persistence: closing the tab ends it. */
'use strict';

const _AA_FN='/.netlify/functions/act-as';
const _AA_SHEETS=['aa-confirm','aa-pick','aa-sure'];
const _AA_INFO_KEY='gv-aa';          // sessionStorage: {exp,dept} for this tab, a fallback if the token cannot be read
const _AA_ENDED_KEY='gv-aa-ended';   // sessionStorage: the next sign-in screen shows the "session ended" note
let _aaFlow=false;                   // the owner is mid-flow (signed in on the sheets, not yet acting)
let _aaBusy=false;
let _aaRows=[];
let _aaPicked=null;
let _aaActing=null;                  // {exp, owner} while this tab is an acting session
let _aaTimer=null;
let _aaLeavingNow=false;
let _aaBaseTitle='';
let _aaTitleObs=null;

function _aaEl(id){return document.getElementById(id);}
function _aaFirst(name){return String(name||'').trim().split(/\s+/)[0]||'';}
async function _aaCall(body){
  const r=await fetch(_AA_FN,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  let j={};try{j=await r.json();}catch(_){}
  if(!r.ok||j.ok===false){const e=new Error(j.error||('HTTP '+r.status));e.status=r.status;e.code=j.code||'';throw e;}
  return j;
}
async function _aaSessionPersistence(){
  if(typeof setPersistence==='function'&&typeof browserSessionPersistence!=='undefined'){
    try{await setPersistence(auth,browserSessionPersistence);}catch(_){}
  }
}

/* ── Step 1: the extra row on the key sheet ─────────────────────────────── */
function _aaOwnerRows(){
  try{
    return _loginAccountRows().filter(r=>{const d=USER_DEFS.find(x=>x.u===r.u);return !!d&&d.role==='owner';});
  }catch(_){return[];}
}
// The key sheet on a device with an owner saved shows only the owner's own account(s), then the row below.
// No owner saved: the list comes back unchanged.
window.aaOnlyOwners=function(rows){
  const own=_aaOwnerRows();
  if(!own.length)return rows;
  return rows.filter(r=>own.some(o=>o.u===r.u));
};
window.aaRenderEntry=function(list){
  if(!list||!_aaOwnerRows().length)return;
  const sep=document.createElement('div');sep.className='aa-sep';list.appendChild(sep);
  const row=document.createElement('button');row.type='button';row.className='login-acct aa-entry';
  const av=document.createElement('span');av.className='login-acct-av';
  av.innerHTML='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6z"/><path d="m9 12 2.2 2.2L15.2 10"/></svg>';
  const t=document.createElement('span');t.className='login-acct-t';
  const n=document.createElement('span');n.className='login-acct-n';n.textContent='Sign in as an employee';
  const h=document.createElement('span');h.className='login-acct-h';h.textContent='Owners only';
  t.appendChild(n);t.appendChild(h);
  const ch=document.createElement('span');ch.className='aa-chev';
  ch.innerHTML='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  row.appendChild(av);row.appendChild(t);row.appendChild(ch);
  row.onclick=()=>window.aaOpen();
  list.appendChild(row);
};

/* ── Sheets ─────────────────────────────────────────────────────────────── */
function _aaShow(id){
  _AA_SHEETS.forEach(s=>{if(s!==id)_loginSheet(_aaEl(s),false);});
  _loginSheet(_aaEl(id),true);
}
function _aaAnyOpen(){return _AA_SHEETS.some(s=>{const e=_aaEl(s);return e&&!e.hidden;});}
function _aaErr(msg){
  const e=_aaEl('aa-err');if(!e)return;
  e.textContent=msg||'';e.hidden=!msg;
}
function _aaSetBusy(on,label){
  _aaBusy=!!on;
  const b=_aaEl('aa-confirm-btn'),l=_aaEl('aa-confirm-lbl'),pk=_aaEl('aa-pk-btn');
  if(b)b.disabled=!!on;if(pk)pk.disabled=!!on;
  if(l)l.textContent=on?(label||'Checking…'):'Confirm';
  const go=_aaEl('aa-sure-go');if(go)go.disabled=!!on;
}
function _aaCurOwner(){
  const rows=_aaOwnerRows();if(!rows.length)return null;
  const sel=_aaEl('aa-owner-sel');
  const u=sel&&!sel.hidden?sel.value:rows[0].u;
  const r=rows.find(x=>x.u===u)||rows[0];
  const d=USER_DEFS.find(x=>x.u===r.u);
  return d?{u:d.u,name:d.name,email:d.email}:null;
}
function _aaPaintPasskey(){
  const o=_aaCurOwner(),b=_aaEl('aa-pk-btn');if(!b)return;
  b.hidden=!(o&&_lockSupported()&&(passkeyFor(o.u)||_loginIsDesktop()));
}
window.aaOpen=function(){
  const rows=_aaOwnerRows();if(!rows.length)return;
  const inp=_aaEl('aa-owner'),sel=_aaEl('aa-owner-sel');
  if(rows.length>1&&sel){
    sel.textContent='';
    rows.forEach(r=>{const o=document.createElement('option');o.value=r.u;o.textContent='@'+r.u;sel.appendChild(o);});
    sel.hidden=false;if(inp)inp.hidden=true;sel.onchange=_aaPaintPasskey;
  }else{
    if(sel)sel.hidden=true;if(inp){inp.hidden=false;inp.value='@'+rows[0].u;}
  }
  const p=_aaEl('aa-pass');if(p){p.value='';p.type='password';}
  _aaErr('');_aaSetBusy(false);_aaPaintPasskey();
  _aaFlow=true;
  _loginSheet(_aaEl('login-accounts'),false);
  _aaShow('aa-confirm');
  setTimeout(()=>{if(p&&_aaFlow)p.focus();},300);
};
window.aaTogglePass=function(){
  const p=_aaEl('aa-pass');if(!p)return;
  p.type=p.type==='password'?'text':'password';
  const b=_aaEl('aa-eye');if(b)b.setAttribute('aria-label',p.type==='password'?'Show password':'Hide password');
};
// Back out of everything: close the sheets and sign the owner out again (they were only signed in for the check).
async function _aaAbort(){
  _aaFlow=false;_aaRows=[];_aaPicked=null;
  const p=_aaEl('aa-pass');if(p)p.value='';
  const q=_aaEl('aa-q');if(q)q.value='';
  const l=_aaEl('aa-list');if(l)l.textContent='';
  _AA_SHEETS.forEach(s=>_loginSheet(_aaEl(s),false));
  _aaSetBusy(false);
  try{if(typeof auth!=='undefined'&&auth&&auth.currentUser&&!session)await signOut(auth);}catch(_){}
  loginInProgress=false;
}
window.aaCancel=function(){return _aaAbort();};
// Watching the sheets: a swipe down or a tap outside that closes the last open one ends the flow, so the owner is
// never left signed in behind a closed sheet.
(function(){
  try{
    const obs=new MutationObserver(()=>{if(_aaFlow&&!_aaBusy&&!_aaAnyOpen())_aaAbort();});
    _AA_SHEETS.forEach(s=>{const e=_aaEl(s);if(e){obs.observe(e,{attributes:true,attributeFilter:['hidden']});_loginSheetDrag(e);}});
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&_aaFlow&&!_aaBusy)_aaAbort();});
  }catch(_){}
})();

/* ── Step 2: confirm it's the owner ─────────────────────────────────────── */
window.aaConfirmPassword=async function(){
  if(_aaBusy||!_aaFlow)return;
  const pEl=_aaEl('aa-pass'),pw=pEl?pEl.value:'';
  if(!pw){_aaErr('Enter your password.');return;}
  if(typeof signInWithEmailAndPassword!=='function'||typeof auth==='undefined'){_aaErr('Still connecting. Please wait a moment and try again.');return;}
  const o=_aaCurOwner();if(!o){_aaErr('Not available on this device.');return;}
  _aaErr('');_aaSetBusy(true);loginInProgress=true;
  let user=null;
  try{
    await _aaSessionPersistence();
    const cred=await signInWithEmailAndPassword(auth,o.email,pw);
    user=cred.user;
  }catch(e){
    loginInProgress=false;
    _aaErr(e&&(e.code==='auth/wrong-password'||e.code==='auth/invalid-credential')?'That password is not right. Try again.'
      :e&&e.code==='auth/too-many-requests'?'Too many attempts. Wait a few minutes, then try again.'
      :e&&(e.code==='auth/network-request-failed'||String(e.message||'').toLowerCase().includes('fetch'))?'No internet connection. Check your network.'
      :'Could not confirm. Try again.');
    _aaSetBusy(false);
  }
  if(pEl)pEl.value='';   // nothing is kept: the password is gone from the page as soon as it was used
  if(user)await _aaAfterOwner(user);
};
window.aaConfirmPasskey=async function(){
  if(_aaBusy||!_aaFlow)return;
  const o=_aaCurOwner();if(!o)return;
  const rec=passkeyFor(o.u);
  const discoverable=!rec&&_loginIsDesktop();
  if(!rec&&!discoverable){_aaErr('Passkey is not set up on this device.');return;}
  _aaErr('');_aaSetBusy(true,'Waiting…');loginInProgress=true;
  let user=null;
  try{
    const res=await _loginPasskeyAssert(rec,discoverable,label=>{const l=_aaEl('aa-confirm-lbl');if(l)l.textContent=label;});
    await _aaSessionPersistence();
    const c=await signInWithCustomToken(auth,res.token);
    user=c.user;
  }catch(e){
    loginInProgress=false;
    _aaErr(e&&e.name==='NotAllowedError'?'Passkey not checked. Try again, or use your password.':'Could not confirm with the passkey. Try again.');
    _aaSetBusy(false);
  }
  if(user)await _aaAfterOwner(user);
};
// The owner is signed in with a fresh token. The SERVER now decides whether they are an owner: it returns the
// list only for one. Anything else is a refusal and the owner session is dropped.
async function _aaAfterOwner(user){
  try{
    const idToken=await user.getIdToken();
    const r=await _aaCall({action:'list',idToken});
    _aaRows=Array.isArray(r.employees)?r.employees:[];
    _aaSetBusy(false);
    const q=_aaEl('aa-q');if(q)q.value='';
    window.aaFilter();
    _aaShow('aa-pick');
    setTimeout(()=>{const x=_aaEl('aa-q');if(x&&_aaFlow&&_loginIsDesktop())x.focus();},350);
  }catch(e){
    _aaSetBusy(false);
    _aaErr(e&&e.code==='reauth'?'That took too long. Confirm it is you again.':(e&&e.status===403?'Not allowed.':'Could not load the list. Try again.'));
    if(e&&e.code!=='reauth'){await _aaAbort();showToast(e&&e.status===403?'Not allowed.':'Could not load the list. Try again.',true);}
  }
}

/* ── Step 3: the picker ─────────────────────────────────────────────────── */
function _aaRow(r){
  const dis=!r.hasLogin||r.isOwner;
  const b=document.createElement('button');b.type='button';b.className='login-acct aa-row';
  if(dis){b.disabled=true;}
  b.appendChild(_loginAvatarEl({name:r.name,u:r.username}));
  const t=document.createElement('span');t.className='login-acct-t';
  const n=document.createElement('span');n.className='login-acct-n';n.textContent=r.name||('@'+r.username);
  if(r.grade){const g=document.createElement('em');g.className='aa-grade';g.textContent=r.grade;n.appendChild(g);}
  t.appendChild(n);
  const sub=[r.designation,r.department].filter(Boolean).join(' · ');
  if(sub){const h=document.createElement('span');h.className='login-acct-h';h.textContent=sub;t.appendChild(h);}
  if(r.username){const u=document.createElement('span');u.className='login-acct-h aa-user';u.textContent='@'+r.username;t.appendChild(u);}
  if(dis){const w=document.createElement('span');w.className='aa-why';w.textContent=r.isOwner?'Owners can’t be impersonated':'No login yet';t.appendChild(w);}
  b.appendChild(t);
  if(!dis)b.onclick=()=>_aaPick(r);
  return b;
}
window.aaFilter=function(){
  const list=_aaEl('aa-list');if(!list)return;
  const q=String((_aaEl('aa-q')||{}).value||'').trim().toLowerCase();
  const rows=_aaRows.filter(r=>!q||[r.name,r.department,r.designation,r.username].some(v=>String(v||'').toLowerCase().includes(q)));
  list.textContent='';
  if(!rows.length){const e=document.createElement('div');e.className='aa-empty';e.textContent='Nobody matches that.';list.appendChild(e);return;}
  rows.forEach(r=>list.appendChild(_aaRow(r)));
};
function _aaPick(r){
  _aaPicked=r;
  const f=_aaFirst(r.name)||r.username;
  const av=_aaEl('aa-sure-av');if(av){av.textContent='';av.appendChild(_loginAvatarEl({name:r.name,u:r.username}));}
  const set=(id,v)=>{const e=_aaEl(id);if(e)e.textContent=v;};
  set('aa-sure-t','Sign in as '+f+'?');
  set('aa-sure-n',r.name);
  set('aa-sure-d',[r.designation,r.department,r.username?'@'+r.username:''].filter(Boolean).join(' · '));
  set('aa-sure-f',f);set('aa-sure-lbl','Sign in as '+f);
  _aaShow('aa-sure');
}
window.aaBack=function(){_aaPicked=null;_aaShow('aa-pick');};

/* ── Step 4: start ──────────────────────────────────────────────────────── */
window.aaStart=async function(){
  if(_aaBusy||!_aaFlow||!_aaPicked)return;
  const pick=_aaPicked;
  _aaSetBusy(true);
  try{
    const idToken=await auth.currentUser.getIdToken();
    const r=await _aaCall({action:'start',idToken,employeeId:pick.employeeId});
    // From here the flow is over: the observer must not treat the sheets closing as a cancel.
    _aaFlow=false;
    const c=await signInWithCustomToken(auth,r.token);
    const email=String(r.email||'').toLowerCase();
    let def=USER_DEFS.find(x=>String(x.email||'').toLowerCase()===email);
    if(!def&&typeof _gvLoadAccountDef==='function')def=await _gvLoadAccountDef(c.user);
    if(!def){try{await signOut(auth);}catch(_){}throw new Error('that account is not set up in Groovy Ops');}
    session=_gvSessionFrom(def,c.user.uid);
    _gvTakeRoles(session,c.user);   // the token is the target's, so are the roles
    // NOT remembered on this device: no "keep signed in", no saved-account row, no fingerprint offer, no Login line
    // in the activity feed (owner sign-ins leave no trace for the employee; the server log is the record).
    try{sessionStorage.setItem(_AA_INFO_KEY,JSON.stringify({exp:Number(r.expiresAt)||0,dept:pick.department||''}));}catch(_){}
    _aaRows=[];_aaPicked=null;
    _AA_SHEETS.forEach(s=>_loginSheet(_aaEl(s),false));
    _aaSetBusy(false);
    loginInProgress=false;
    setTimeout(()=>_loginLeave(()=>startApp()),260);
  }catch(e){
    _aaSetBusy(false);
    if(!_aaFlow&&!session){loginInProgress=false;try{await signOut(auth);}catch(_){}}
    if(e&&e.code==='reauth'){_aaFlow=true;_aaShow('aa-confirm');_aaErr('That took too long. Confirm it is you again.');return;}
    showToast(e&&e.status===404?'That person has no login yet.':e&&e.status===403?'Not allowed.':'Could not sign in as them. Try again.',true);
    if(!session)await _aaAbort();
  }
};

/* ── Step 5: while acting ───────────────────────────────────────────────── */
window.aaIsActing=function(){return !!_aaActing;};
window.aaLeaving=function(){return _aaLeavingNow;};
// The one gate the security actions call. True means: refuse (the toast is already shown).
window.aaBlock=function(){
  if(!_aaActing)return false;
  try{showToast('Not available while acting as someone else',true);}catch(_){}
  return true;
};
// For the activity feed: who was really behind an entry. A client claim, so a hint, not proof (the server log is the proof).
window.aaActor=function(){return _aaActing&&_aaActing.owner?{actedBy:_aaActing.owner}:{};};

function _aaDept(){
  let d='';
  try{d=(session&&session.employee&&session.employee.department)||'';}catch(_){}
  if(!d){try{d=(JSON.parse(sessionStorage.getItem(_AA_INFO_KEY)||'{}')||{}).dept||'';}catch(_){}}
  return d||(session&&session.title)||'';
}
function _aaFmt(ms){
  const s=Math.max(0,Math.ceil(ms/1000)),m=Math.floor(s/60),x=s%60;
  return String(m).padStart(2,'0')+':'+String(x).padStart(2,'0');
}
function _aaBanner(){
  let b=_aaEl('aa-banner');
  if(b)return b;
  b=document.createElement('div');b.id='aa-banner';b.setAttribute('role','status');
  b.innerHTML='<span class="aa-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6z"/></svg></span>'
    +'<span class="aa-t"></span>'
    +'<span class="aa-time"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg><span><b class="aa-left"></b> left</span></span>'
    +'<button type="button" class="aa-exit">Exit</button>';
  b.querySelector('.aa-exit').onclick=()=>window.aaExit();
  document.body.appendChild(b);
  return b;
}
function _aaPaint(){
  const b=_aaEl('aa-banner');if(!b||!_aaActing)return;
  const name=(session&&session.name)||'someone';
  const dept=_aaDept();
  const t=b.querySelector('.aa-t');
  const want='Acting as '+name+(dept?' ('+dept+')':'');
  if(t.textContent!==want){t.textContent='';t.appendChild(document.createTextNode('Acting as '));const s=document.createElement('b');s.textContent=name;t.appendChild(s);if(dept)t.appendChild(document.createTextNode(' ('+dept+')'));}
  b.querySelector('.aa-left').textContent=_aaFmt(_aaActing.exp-Date.now());
}
function _aaPrefixTitle(){
  const pre='[Acting as '+_aaFirst(session&&session.name)+'] ';
  if(!document.title.startsWith('[Acting as '))document.title=pre+document.title;
}
function _aaTick(){
  if(!_aaActing)return;
  if(_aaActing.exp-Date.now()<=0){_aaLeave();return;}
  _aaPaint();
}
function _aaUnmount(){
  _aaActing=null;
  if(_aaTimer){clearInterval(_aaTimer);_aaTimer=null;}
  const b=_aaEl('aa-banner');if(b)b.remove();
  document.documentElement.classList.remove('aa-on');
  if(_aaTitleObs){_aaTitleObs.disconnect();_aaTitleObs=null;}
}
// Called from startApp, never awaited. Reads the signed-in token's claims: the banner is there exactly while the
// token says actAs, on every page, including after a reload (the claim and its expiry travel with the token).
window.aaInit=async function(){
  let claims=null;
  try{const u=auth&&auth.currentUser;if(u&&typeof u.getIdTokenResult==='function'){const r=await u.getIdTokenResult();claims=r&&r.claims||null;}}catch(_){}
  let exp=0,owner='';
  if(claims&&(claims.actAs!==undefined||claims.actAsExp!==undefined)){exp=Number(claims.actAsExp)||0;owner=String(claims.actAs||'');}
  else if(!claims){try{const i=JSON.parse(sessionStorage.getItem(_AA_INFO_KEY)||'null');if(i&&i.exp){exp=Number(i.exp)||0;owner='?';}}catch(_){}}
  if(!owner){_aaUnmount();return;}
  _aaActing={exp,owner};
  if(!(exp>Date.now())){_aaLeave();return;}
  document.documentElement.classList.add('aa-on');
  _aaBanner();_aaPaint();_aaPrefixTitle();
  if(!_aaTimer)_aaTimer=setInterval(_aaTick,1000);
  document.addEventListener('visibilitychange',_aaTick);
  try{
    const te=document.querySelector('title');
    if(te&&!_aaTitleObs){_aaTitleObs=new MutationObserver(_aaPrefixTitle);_aaTitleObs.observe(te,{childList:true,characterData:true,subtree:true});}
  }catch(_){}
};

/* ── Step 6: exit and expiry ────────────────────────────────────────────── */
async function _aaLeave(){
  if(_aaLeavingNow)return;
  _aaLeavingNow=true;
  if(_aaTimer){clearInterval(_aaTimer);_aaTimer=null;}
  // The end line of the log, bounded: never let a slow network hold the owner in someone else's session.
  try{
    const u=auth&&auth.currentUser;
    if(u){const idToken=await u.getIdToken();await Promise.race([_aaCall({action:'end',idToken}),new Promise(r=>setTimeout(r,4000))]);}
  }catch(_){}
  await window.doLogout();
}
window.aaExit=function(){return _aaLeave();};
// doLogout calls this AFTER it wipes sessionStorage, so the note survives the reload; only for a session that ended here.
window.aaMarkEnded=function(){if(!_aaLeavingNow)return;try{sessionStorage.setItem(_AA_ENDED_KEY,'1');}catch(_){}};
// The sign-in screen after an acting session (frame 8). Shown once.
(function(){
  try{
    if(!sessionStorage.getItem(_AA_ENDED_KEY))return;
    sessionStorage.removeItem(_AA_ENDED_KEY);
    const f=_aaEl('login-form'),first=f&&f.querySelector('.au-fld');
    if(!f||!first)return;
    const n=document.createElement('div');n.className='aa-endnote';n.setAttribute('role','status');
    n.innerHTML='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg><span>Your acting session ended. Sign in again as yourself.</span>';
    f.insertBefore(n,first);
  }catch(_){}
})();
