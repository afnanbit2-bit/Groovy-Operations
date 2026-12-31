/* Groovy Operations — auth.js
   Plain global JS (NO modules). Loaded via <script src>. Firebase globals
   (db, auth, rtdb, setDoc, doc, collection, query, ...) are provided on
   window by the bootstrap module in index.html before __bootApp() runs.
   Code is byte-identical to the original single-file index.html. */

// Account directory: identity, role and permissions only.
// NEVER put a password in this file. It is a public static asset served to
// every visitor before login — anything here is readable by anyone on the
// internet. Passwords live in Firebase Auth and nowhere else. New accounts
// are created in the Firebase Console, then given an entry here.
const USER_DEFS=[
  {u:'afnan',  email:'afnan@groovy.op',  name:'Afnan',  role:'owner',  title:'Co-founder',        canPO:true, canFabric:true,  stages:null},
  {u:'ammar',  email:'ammar@groovy.op',  name:'Ammar',  role:'owner',  title:'Co-founder',        canPO:true, canFabric:true,  stages:null, canApprovePaidPR:true, canEditScoring:true},
  {u:'mustafa',email:'mustafa@groovy.op',name:'Mustafa',role:'manager',title:'Operations Manager',canPO:true, canFabric:true,  stages:null},
  {u:'arfat',  email:'arfat@groovy.op',  name:'Arfat',  role:'manager',title:'Advisory',          canPO:false, canFabric:true,  stages:null},
  {u:'raees',  email:'raees@groovy.op',  name:'Raees',  role:'store',  title:'Store Manager',     canPO:false,canFabric:false, stages:[]},
  {u:'haris',  email:'haris@groovy.op',  name:'Haris',  role:'worker', title:'QC Manager',        canPO:false,canFabric:false, stages:['qc']},
  {u:'abbas',  email:'abbas@groovy.op',  name:'Abbas',  role:'worker', title:'Washing Assistant', canPO:false,canFabric:false, stages:['washing']},
  {u:'waqas',  email:'waqas@groovy.op',  name:'Waqas',  role:'worker', title:'Stitching Incharge',canPO:false,canFabric:false, stages:['stitching']},
  {u:'asghar', email:'asghar@groovy.op', name:'Asghar', role:'worker', title:'Printing Manager',  canPO:false,canFabric:false, stages:['printing']},
  {u:'zohaib', email:'zohaib@groovy.op', name:'Zohaib', role:'worker', title:'Bundling Incharge',  canPO:false,canFabric:false, stages:['bundling']},
  {u:'uzaib',  email:'uzaib@groovy.op',  name:'Kashif', role:'viewer', title:'Cutting & Fabric',   canPO:false,canFabric:true,  stages:['cutting']},
  {u:'faizan', email:'faizan@groovy.op', name:'Faizan', role:'packing',title:'QC Ops · Packing', canPO:false,canFabric:false, stages:[]},
  {u:'umair',  email:'umair@groovy.op',  name:'Umair',  role:'fulfillment', title:'Fulfilment',    canPO:false,canFabric:false, stages:[]},
  // Marketing module (Sept 2026). Keep isContentOpsLead() in
  // firestore.rules in step with this email.
  {u:'daniyal',email:'daniyal@groovy.op',name:'Daniyal Tufail',role:'creator_content_ops_lead',title:'Creator & Content Operations Lead',canPO:false,canFabric:false,stages:[]},
  // Customer support (Sept 2026). A scoped, VIEW-ONLY role — see
  // CSR_LEAD_PAGES below and "CSR Team Lead" in CLAUDE.md.
  {u:'sami',   email:'sami@groovy.op',   name:'Sami',   role:'csr_lead', title:'CSR Team Lead',     canPO:false,canFabric:true,  stages:[]},
  // The Board (Sept 2026). Saim is a graphic designer: he needs the board
  // and nothing else, so he gets a role of his own rather than `manager`
  // (POs, gate passes, HRM, store) or `viewer` (a fixed 3-button phone nav
  // with no More sheet, and My Work, which means nothing to him). Scoped in
  // showPage to tb-* + the chrome pages; see DESIGNER_PAGES below.
  // NOTE the handle: `saim`, one letter from the existing `sami`. They are
  // two different people. Sami is not a Board user and is therefore never a
  // mention candidate inside The Board, so the two never appear in one list.
  {u:'saim',   email:'saim@groovy.op',   name:'Saim',   role:'designer', title:'Graphic Designer',  canPO:false,canFabric:false, stages:[]},
  // Project Denim external logins (Dec 2026, phase 6): people OUTSIDE Groovy. One scoped role, `denim_partner`; WHICH Denim tabs each one gets is js/pdv2-roles.js PDV2RL_TABLE
  // (babar + takhlique = Babar's master logins, denim_accounts = ledger / payments / statement, denim_restock = Restock only). REAL Babar Enterprise addresses (not @groovy.op); the owner creates
  // the Auth users in the Console. Changing one: here, PDV2RL_TABLE, firestore.rules (isDenimExternal and the helpers) and database.rules.json in ONE commit. Scoped in showPage like the designer.
  // None of them sees Groovy's share (js/pdv2-roles.js).
  {u:'babar',  email:'baberb26@gmail.com',  name:'Babar',  role:'denim_partner', title:'Babar Enterprise',   canPO:false,canFabric:false, stages:[]},
  {u:'takhlique',email:'takhlique@baberenterprises.biz',name:'Takhlique',role:'denim_partner',title:'Babar Enterprise',canPO:false,canFabric:false,stages:[]},
  {u:'denim_accounts',email:'accounts@baberenterprises.biz',name:'Accounts',role:'denim_partner',title:'Project Denim accounts',canPO:false,canFabric:false,stages:[]},
  {u:'denim_restock', email:'ahmed@baberenterprises.biz', name:'Restock', role:'denim_partner',title:'Project Denim restock', canPO:false,canFabric:false,stages:[]},
  // QA (26 Sept 2026). NOT A PERSON: the account Claude Code's test
  // harness signs in as, so a subagent can drive the real platform. A Board
  // MEMBER (never an owner) whose every write is fenced into lists it owns
  // and flags qa:true -- see QA_ROLE below, isQa() in firestore.rules and
  // "The QA identity" in BOARD.md. Its password lives in Ammar's shell and
  // nowhere else.
  {u:'claude', email:'claude@groovy.op', name:'Claude (QA)', role:'qa', title:'Test harness',  canPO:false,canFabric:false, stages:[]},
];

// ── Accounts made by the sign-up flow (Dec 2026) ──
// A person who signs up is NOT in USER_DEFS. Their Firebase Auth user is
// `<username>@groovy.op` with custom claims {role, empId, k40} and a
// `user_accounts/{uid}` document, both written by netlify/functions/
// signup-activate.js. After a normal password sign-in the session is built
// from that document plus ROLE_TEMPLATES below. Keys MUST equal
// netlify/lib/signup-core.js ROLE_TEMPLATES (tests/signup-account.test.js
// fails if they drift). These are ordinary staff roles only: no owner, no
// manager, no scoped lead role, so nobody gains owner or manager rights by
// signing up. Shape matches a USER_DEFS entry, so permission helpers, nav
// building and startApp treat the session identically.
const ROLE_TEMPLATES={
  worker:     {label:'Worker',     title:'Worker',     canPO:false,canFabric:false,stages:[]},
  viewer:     {label:'Viewer',     title:'Viewer',     canPO:false,canFabric:false,stages:[]},
  store:      {label:'Store',      title:'Store',      canPO:false,canFabric:false,stages:[]},
  packing:    {label:'Packing',    title:'Packing',    canPO:false,canFabric:false,stages:[]},
  fulfillment:{label:'Fulfilment', title:'Fulfilment', canPO:false,canFabric:false,stages:[]}
};
// Display title only (never a right) for sign-up accounts that have a stated job title; every other sign-up shows its role template's title.
const _GV_SIGNUP_TITLES=Object.freeze({shahmeer:'QC Manager'});
// Same rule as signup-core usernameError (3 to 20 of a-z 0-9 . _), so a typed
// name can never carry an @ or anything else into the sign-in address.
function _gvSignupUsernameOk(u){return typeof u==='string'&&/^[a-z0-9._]{3,20}$/.test(u);}
// Pure: user_accounts doc + the signed-in Firebase user -> a USER_DEFS-shaped
// def, or null when the account must be refused. The display name comes only
// from Auth displayName or the doc, never from anything typed. `claims` is
// optional; when present its role must agree with the document.
function _gvDefFromAccount(acct,fbUser,claims){
  if(!acct||typeof acct!=='object'||!fbUser)return null;
  if(acct.status!=='active')return null;
  const role=String(acct.role||'');
  if(!Object.prototype.hasOwnProperty.call(ROLE_TEMPLATES,role))return null;
  const email=String(fbUser.email||'').toLowerCase();
  const m=/^([a-z0-9._]{3,20})@groovy\.op$/.exec(email);
  if(!m)return null;
  const u=m[1];
  if(acct.username!==u)return null;
  if(claims&&claims.role!=null&&String(claims.role)!==role)return null;
  const t=ROLE_TEMPLATES[role];
  const name=String(fbUser.displayName||acct.displayName||u).trim().slice(0,60)||u;
  const empId=acct.employeeId!=null?String(acct.employeeId):(claims&&claims.empId!=null?String(claims.empId):'');
  return{u,email,name,role,title:Object.prototype.hasOwnProperty.call(_GV_SIGNUP_TITLES,u)?_GV_SIGNUP_TITLES[u]:t.title,canPO:t.canPO,canFabric:t.canFabric,stages:t.stages.slice(),
    employeeId:empId,empId:empId,k40:acct.k40Id!=null?String(acct.k40Id):(claims&&claims.k40!=null?String(claims.k40):''),signup:true};
}
// Reads the person's OWN user_accounts doc (rules: own read only). Any
// failure (missing doc, read error) is a refusal, never a guess.
async function _gvLoadAccountDef(fbUser){
  try{
    if(!fbUser||!fbUser.uid||typeof getDoc!=='function')return null;
    const snap=await getDoc(doc(db,'user_accounts',fbUser.uid));
    if(!snap||!snap.exists())return null;
    let claims=null;
    try{if(typeof fbUser.getIdTokenResult==='function'){const r=await fbUser.getIdTokenResult();claims=r&&r.claims||null;}}catch(_){}
    return _gvDefFromAccount(snap.data(),fbUser,claims);
  }catch(_){return null;}
}

// ── CSR Team Lead (Sept 2026) ──
// Customer support needs to SEE production, QC outcomes, B-stock, fabric and
// stock levels to answer customers — not to change them. The role is scoped
// to exactly these pages in showPage (js/shared.js), and QC Disposition and
// Fabric Inventory hide their write actions for it (B-Stock already limits
// boxing and transfers to packing/owners/managers). Creative Hub children
// (notes, boards) are part of the hub. Firestore rules are unchanged: every
// collection these pages touch is already `signedIn()`, so this — like the
// other role scopes in this app — is an app-layer limit, not a rules one.
const CSR_LEAD_ROLE='csr_lead';
const CSR_LEAD_PAGES=['dashboard','qc-disposition','bstock','fabric-inventory','shopify-intel','gatepass',
  'creative-hub','notes','note-detail','boards','boards-all','board-canvas','order-lookup'];
function isCsrLead(){ return !!(session && session.role===CSR_LEAD_ROLE); }

// == Designer (Sept 2026) ==
// One page list, one role, added for The Board. Everything tb-* plus the
// chrome pages (profile, bug tracker) that every role reaches. showPage
// (js/shared.js) rewrites anything else to the board's home, the same shape
// the fulfilment and CSR scopes use. Deliberately NOT given Creative Hub:
// widening that audience is one name in _CREATIVE_HUB_USERS (js/shared.js)
// plus its invariants assertion, and it has not been asked for.
const DESIGNER_ROLE='designer';
// A Project Denim external login (Babar, accounts, restock): scoped in showPage and buildNav to the Denim page and the chrome pages, nothing else.
const DENIM_PARTNER_ROLE='denim_partner';
function isDesigner(){ return !!(session && session.role===DESIGNER_ROLE); }

// == QA (26 Sept 2026) ==
// The harness account. It reaches The Board (tb-*), Mood Boards (the
// Milanote half of the Creative Hub) and its own Profile -- nothing else:
// no HRM, no POs, no store, no Users, not even the bug tracker, whose
// collection it cannot read. showPage (js/shared.js) rewrites anything
// else to the Board. Its nav mirrors the designer's.
//
// THE CONTAINMENT IS THE RULES, NOT THIS. firestore.rules redefines
// signedIn() to exclude it, so every collection the app opens to "any
// signed-in user" stays shut to it, and grants it back only what the Board
// and Mood Boards read -- with every WRITE fenced to lists it admins and
// flags qa:true. The client half (hiding qa lists and items from real
// people, never notifying a real person from it) is js/theboard.js.
const QA_ROLE='qa';
const QA_PAGES=['boards','boards-all','board-canvas'];
// 17 Dec 2026 (Ammar approved): the harness may SEE every page, with every write refused. Its session is
// owner-STYLED (role 'owner', so owner-gated navigation and pages render) and carries qa:true, which is what
// identifies it. isQaSession() is the ONE test for "this is the harness"; never test role==='qa' (a session never
// has it any more) and never test role==='owner' to mean a person. The writes are refused by firestore.rules (the
// real fence) and, as a convenience, by _gvInstallQaWriteGuard (js/shared.js).
function _gvSessionFrom(def,uid){
  const s={...def,uid,r:[]};   // role codes: none until _gvTakeRoles has read this login's own token
  if(s.role===QA_ROLE){s.qa=true;s.role='owner';s.canPO=true;s.canFabric=true;s.stages=null;}
  return s;
}
function isQaSession(){ return !!(typeof session!=='undefined' && session && (session.qa===true || session.role===QA_ROLE)); }

// == Roles on the session (roles, not names, step 3; docs/claude/roles.md) ==
// session.r = the role codes in this login's OWN ID token (js/roles-core.js), [] for everything that goes wrong. Called at every place
// that builds a session, right after it. NEVER awaited there: a token past its hour needs the network, and nothing on the way into the
// app may wait for that. The codes are put on the session they were asked for and no other, so an owner's never land on the login they
// act as, nor the other way round. Codes that arrive after the menu was drawn draw it again.
let _gvRolesRead=null;
function _gvTakeRoles(s,fbUser){
  const read=(async()=>{
    try{
      if(!s||!fbUser||fbUser.uid!==s.uid||typeof fbUser.getIdTokenResult!=='function'||typeof rolCodes!=='function')return;
      const t=await fbUser.getIdTokenResult(),codes=rolCodes(t&&t.claims);
      if(!codes.length||session!==s)return;
      s.r=codes;
      const a=document.getElementById('scr-app');
      if(a&&a.style.display==='flex'){buildNav();document.getElementById('nav-'+currentPage)?.classList.add('on');}
    }catch(_){}
  })();
  _gvRolesRead=read;
  return read;
}
// startApp has just waited for the same token, so the codes are there a moment later: the first page opens with them. At most 150 ms.
function _gvRolesSoon(){return Promise.race([_gvRolesRead,new Promise(r=>setTimeout(r,150))]);}
// ROLE CHECKS
// Does the signed-in login hold one of these roles? The mirror of hasRole() in firestore.rules: never for the test login or an outside
// Denim login, and never for a label. Stands BESIDE the old name lists ("on the list OR holds the role"), which stay as they are.
function gvHasRole(...codes){
  const s=typeof session!=='undefined'?session:null;
  return !!s&&s.qa!==true&&s.role!=='qa'&&s.role!=='denim_partner'&&typeof rolHas==='function'&&rolHas(s.r,...codes);
}
// The same for a check that is handed a username: only the signed-in person's roles are known here, so anybody else gets false.
function gvUserHasRole(u,...codes){
  return typeof u==='string'&&!!u&&typeof session!=='undefined'&&!!session&&u.trim().toLowerCase()===session.u&&gvHasRole(...codes);
}
// END ROLE CHECKS

// == The Board (Sept 2026) ==
// Audience by USERNAME here, mirrored BY EMAIL in firestore.rules
// (isBoardUser / isBoardOwner). A test in tests/theboard.test.js fails if
// the two ever disagree -- the guard isPaidPRApprover() and isScoringAdmin()
// already carry, and the only thing that keeps a nav grant and a rules
// grant from drifting apart.
//
// BOARD_OWNERS is not the app's `owner` role: it is who can override a
// lock, manage access and run the seed. It happens to be the same two
// people today, and is a separate list so that stays a decision rather
// than a coincidence.
//
// To widen: add the username here AND the email in firestore.rules.
const BOARD_OWNERS=['ammar','afnan'];
// `claude` is the QA harness (see QA_ROLE): a MEMBER so it can drive the
// member paths -- including being refused on someone else's locked item --
// and never an owner.
const BOARD_USERS=['ammar','afnan','daniyal','mustafa','saim','claude'];
function isBoardUser(){  return !!(typeof session!=='undefined' && session && (BOARD_USERS.indexOf(session.u)>-1||gvHasRole('own','opm','col','dsg'))); }
function isBoardOwner(){ return !!(typeof session!=='undefined' && session && (BOARD_OWNERS.indexOf(session.u)>-1||gvHasRole('own'))); }

// ── The Sales Team ▸ Marketing (Sept 2026) ──
// Access keys off ROLE, never a name: whoever holds creator_content_ops_lead
// gets the module. Paid PR approval is a per-account FLAG
// (canApprovePaidPR on the USER_DEFS entry) rather than a role, because the
// approver and the other owner share the `owner` role — moving the flag
// moves the approval right without touching any record. Mirrored in
// firestore.rules (isMarketing / isContentOpsLead / isPaidPRApprover — the
// last lists the EMAIL of every account carrying canApprovePaidPR; moving
// the flag means moving that email too, and a test fails until you do).
const MKT_LEAD_ROLE='creator_content_ops_lead';
function isContentOpsLead(){ return !!(session && session.role===MKT_LEAD_ROLE); }
function canAccessMarketing(){ return !!(session && (session.role==='owner' || session.role===MKT_LEAD_ROLE)); }
function canApprovePaidPR(){ return !!(session && (session.canApprovePaidPR===true||gvHasRole('xpr'))); }
// Scoring settings (the bands and tier thresholds every creator is scored
// by) are another per-account FLAG — Ammar only, not the other owner and
// not the lead. Mirrored in firestore.rules isScoringAdmin(), by email.
function canEditScoring(){ return !!(session && (session.canEditScoring===true||gvHasRole('xsc'))); }
// Packing/dispatch role (Faizan) — receives finished pieces, runs QC handoff
// reconciliation, and books stock transfers. Username/role gated.
function isPacking(){ return !!(session && session.role==='packing'); }
window.doLogin=async function(){
  const uEl=document.getElementById('l-user');
  const pEl=document.getElementById('l-pass');
  let u=uEl.value.trim().toLowerCase();
  let p=pEl.value;
  // Empty field validation with inline highlighting
  let valid=true;
  if(!u){uEl.classList.add('l-error');valid=false;}else{uEl.classList.remove('l-error');}
  if(!p){pEl.classList.add('l-error');valid=false;}else{pEl.classList.remove('l-error');}
  if(!valid){_loginShake();showToast('Please fill in both fields.',true);return;}
  // The login now paints from static HTML before Firebase has loaded (index.html, STATIC LOGIN). Say so rather than fail silently.
  if(typeof signInWithEmailAndPassword!=='function'||typeof auth==='undefined'){showToast('Still connecting. Please wait a moment and try again.',true);return;}
  // The Denim externals sign in with their full email (their username is only a key); an exact, lowercased match on a USER_DEFS email maps to that username.
  let def=USER_DEFS.find(x=>x.u===u)||USER_DEFS.find(x=>String(x.email||'').toLowerCase()===u);
  if(def)u=def.u;
  // Not in USER_DEFS: maybe a sign-up account. Only a well-formed username
  // goes on to Firebase; the account is resolved after sign-in (below).
  if(!def&&!_gvSignupUsernameOk(u)){uEl.classList.add('l-error');_loginShake();showToast('Wrong username or password. Try again.',true);return;}
  const btn=document.getElementById('login-btn');
  const _rm=document.getElementById('l-remember');
  const keep=!!(_rm&&_rm.checked);
  _loginBusy(btn,true);_loginSetBusy(true);
  uEl.disabled=true;pEl.disabled=true;
  loginInProgress=true;
  let gateChanged=false;
  try{
    // Remember me = STAY SIGNED IN. Local persistence survives closing the
    // app; session persistence ends with the tab. Set BEFORE signing in so
    // the new session is written to the right store. A build whose
    // index.html predates the bridge simply keeps Firebase's default.
    if(typeof setPersistence==='function'&&typeof browserLocalPersistence!=='undefined'){
      try{await setPersistence(auth,keep?await _authKeepIn():browserSessionPersistence);}catch(_){}
    }
    const cred=await signInWithEmailAndPassword(auth,def?def.email:u+'@groovy.op',p);
    if(!def){
      def=await _gvLoadAccountDef(cred.user);
      if(!def){try{await signOut(auth);}catch(_){}session=null;const er=new Error('no active account');er.code='auth/invalid-credential';throw er;}
    }
    if(window.authLoginNeedsPasswordChange(p,{username:def.u,name:def.name,role:def.role,qa:def.role===QA_ROLE})){
      // Weak password: not into the app until it is changed. A reload while the modal is open must not restore this sign-in,
      // so the keep-signed-in flags are cleared first (doLogin sets them properly below once the gate is passed).
      _authStore('groovy-keep-signed-in','0');_authStore('groovy_remembered_user',null);
      const np=await authForcePasswordChange(def,p);
      p='';pEl.value='';
      if(np===null){   // signed out from the modal: back to a clean login screen
        loginInProgress=false;
        uEl.disabled=false;pEl.disabled=false;
        _loginBusy(btn,false);_loginSetBusy(false);
        showToast('You were signed out. Sign in again with a new password when you are ready.');
        return;
      }
      p=np;
      gateChanged=true;
    }
    session=_gvSessionFrom(def,cred.user.uid);
    _gvTakeRoles(session,cred.user);
    window._loginFailCount=0;
    _authStore('groovy-keep-signed-in',keep?'1':'0');
    if(keep)_authStore('groovy_remembered_user',u);
    else _authStore('groovy_remembered_user',null);
    // Offer the PHONE'S password manager the password (Chrome/Android shows
    // "Save password?"). Never awaited, never stored by us, and only when
    // the person asked to be remembered — an unticked box on a shared PC
    // must not leave a saved password behind.
    if(keep){_loginOfferSave(u,p,def.name);window._loginRememberAccount(def.u,def.name);}
    loginInProgress=false;
    btn.classList.remove('busy');btn.classList.add('ok');
    {const lab=document.getElementById('login-btn-label');if(lab)lab.textContent='Signed in';}
    setTimeout(()=>_loginLeave(()=>startApp()),260);
    logActivity('Login',`${def.name} signed in`);
    if(gateChanged)logActivity('Password changed',`${def.name} changed their password at sign-in (it was too weak)`);
    // NO tick box (Afnan, 27 Sept): a password sign-in on a phone that can
    // check a fingerprint, with no key for this person yet, sets one up
    // straight away — the phone asks, once. From then on the login screen
    // uses the fingerprint. Not on a shared device (Remember me unticked),
    // and not again for someone who said no (Profile turns it on).
    // Keyed on the SIGN-IN key, never the lock record: a lock left behind
    // by a failed server half used to block this forever (recording 5).
    if(_fpShouldSetUp(u,keep))_lockEnableAfterLogin();
  }catch(e){
    loginInProgress=false;
    uEl.disabled=false;pEl.disabled=false;
    _loginBusy(btn,false);_loginSetBusy(false);
    pEl.classList.add('l-error');
    window._loginFailCount=(window._loginFailCount||0)+1;
    _loginShake();
    let msg=e.code==='auth/wrong-password'||e.code==='auth/invalid-credential'
      ?'Wrong username or password. Try again.'
      :e.code==='auth/too-many-requests'
        ?'Too many attempts. Wait a few minutes, or ask Afnan or Ammar to reset it.'
        :(e.message||'').toLowerCase().includes('fetch')||e.code==='auth/network-request-failed'
          ?'No internet connection. Check your network.'
          :'Error: '+e.message;
    if(window._loginFailCount>=3&&e.code!=='auth/too-many-requests')msg+=' ('+window._loginFailCount+' attempts — check Caps Lock)';
    showToast(msg,true);
  }
};
function _loginBusy(btn,on){
  if(!btn)return;
  btn.disabled=on;
  const lab=document.getElementById('login-btn-label');
  if(lab)lab.textContent=on?'Signing in…':'Sign in';
  else btn.textContent=on?'Signing in…':'Sign in';
  btn.classList.toggle('busy',!!on);
}
// Chrome's "Sign in as" list shows a credential's NAME and PICTURE
// (iconURL) when the site gives them. The picture is only known once the
// profile loads (after sign-in), so the password is held IN MEMORY ONLY for
// up to 30s and the credential is stored once more with the photo
// (window._loginStoreCredIcon, called from js/profile.js). Never written
// anywhere by the app.
let _loginPendingCred=null;
function _loginOfferSave(u,p,name){
  try{
    if(typeof window.PasswordCredential!=='function'||!navigator.credentials||!navigator.credentials.store)return;
    navigator.credentials.store(new window.PasswordCredential({id:u,password:p,name:name||u})).catch(()=>{});
    _loginPendingCred={u,p,name:name||u};
    setTimeout(()=>{_loginPendingCred=null;},30000);
  }catch(_){}
}
window._loginStoreCredIcon=function(iconURL,name){
  const c=_loginPendingCred;_loginPendingCred=null;
  if(!c||!/^https:\/\//.test(String(iconURL||'')))return false;
  try{
    navigator.credentials.store(new window.PasswordCredential({id:c.u,password:c.p,name:name||c.name,iconURL})).catch(()=>{});
    return true;
  }catch(_){return false;}
};
// Leaving the login: the screen fades out instead of vanishing mid-frame.
function _loginLeave(then){
  const l=document.getElementById('scr-login');
  if(!l||l.style.display==='none'){then();return;}
  l.classList.add('leaving');
  setTimeout(()=>{l.classList.remove('leaving','is-busy');then();},230);
}
function _loginSetBusy(on,label){
  const l=document.getElementById('scr-login');if(l)l.classList.toggle('is-busy',!!on);
  const f=document.getElementById('login-finger');
  if(f){const sp=f.querySelector('span');if(sp)sp.textContent=on&&label?label:(f.dataset.label||'Sign in with fingerprint');}
}
// ONE way out per tab (V7, 29 Sept 2026): a second Sign out — or "Use
// password instead" while a sign-out is running, or the other way round —
// gets the FIRST one's promise. A second run met a Firestore the first had
// already stopped, and told the owner the books were KEPT while the first
// was deleting them.
// A way out that FAILED (signOut refused, say) is forgotten, so the next
// press tries again instead of being handed the same failure for ever — and
// the failure is re-thrown, not handled here, so it still reaches
// js/diagnostics.js as an unhandled rejection, as it did before.
let _authLeaving=null;
function _authLeave(run){
  if(!_authLeaving)_authLeaving=(async()=>{try{return await run();}catch(e){_authLeaving=null;throw e;}})();
  return _authLeaving;
}
// Inventory Intel's saved copy (js/si-cache.js, IndexedDB) holds orders and
// customer-linked line items. Signing out takes it off this device, the way
// Master Accounts takes the books (maBooksOffDevice) — but BOUNDED and never
// blocking: it waits at most ~3 s, a rejection, a hang or a missing
// window.siCache all fall through to the sign-out. When it did not finish, a
// flag is kept and the clear is retried the next time the page loads.
const _SI_CLEAR_MS=3000, _SI_PENDING_KEY='groovy-si-clear-pending', _SI_OFF_KEY='groovy-si-signout';
// Set at the start of every sign-out path so js/shopify.js can refuse to write a saved copy while the person is leaving (a pending save
// could otherwise re-create the records after the clear). Reset by startApp. Also removes the folded stock-history copy (localStorage).
function _authSiStart(){
  try{window.__gvSignOutStarted=true;}catch(_){}
  try{localStorage.removeItem('groovy-si-histfold');}catch(_){}
}
async function _authSiClear(){
  let c=null;try{c=window.siCache;}catch(_){}
  if(!c||typeof c.clear!=='function')return 'absent';
  let t=null;
  const res=await Promise.race([
    Promise.resolve().then(()=>c.clear()).then(v=>v===false?'failed':'ok',()=>'failed'),   // js/si-cache.js never rejects: it resolves false when it could not clear
    new Promise(r=>{t=setTimeout(()=>r('timeout'),_SI_CLEAR_MS);})
  ]);
  if(t)clearTimeout(t);
  if(res==='ok'){try{localStorage.removeItem(_SI_PENDING_KEY);}catch(_){}}
  else{try{localStorage.setItem(_SI_PENDING_KEY,'1');}catch(_){}}
  return res;
}
// Tell this person's other tabs (localStorage 'storage' event: it reaches
// only OTHER tabs, so this tab never reacts to its own sign-out). Only when a
// saved copy exists to remove, so nothing else changes for anyone.
function _authSiTell(){
  try{
    if(!window.siCache||typeof window.siCache.clear!=='function')return;
    const uid=(session&&session.uid)||(auth&&auth.currentUser&&auth.currentUser.uid)||'';
    if(!uid)return;
    localStorage.setItem(_SI_OFF_KEY,JSON.stringify({uid:String(uid),at:Date.now(),n:Math.random().toString(36).slice(2,10)}));
  }catch(_){}
}
// A tab signed in as the person who just signed out elsewhere: clear the copy
// (this tab could write it back from memory) and go to the login. One way out
// per tab (_authLeave).
function _authSiHeard(m){
  try{
    if(!m||typeof m.uid!=='string'||!m.uid)return false;
    const mine=String((session&&session.uid)||(auth&&auth.currentUser&&auth.currentUser.uid)||'');
    if(!mine||m.uid!==mine)return false;
    _authLeave(async()=>{
      _authSiStart();
      await _authSiClear();
      try{sessionStorage.removeItem('u');sessionStorage.setItem('gv-no-auto-fp','1');}catch(_){}
      try{await signOut(auth);}catch(_){}
      session=null;
      location.reload();
    }).catch(()=>{});
    return true;
  }catch(_){return false;}
}
try{
  if(typeof window!=='undefined'&&window&&typeof window.addEventListener==='function'){
    window.addEventListener('storage',e=>{
      if(!e||e.key!==_SI_OFF_KEY||!e.newValue)return;
      let m=null;try{m=JSON.parse(e.newValue);}catch(_){return;}
      _authSiHeard(m);
    });
    // A clear that failed or timed out at sign-out is tried again at the next load.
    if(localStorage.getItem(_SI_PENDING_KEY)==='1')setTimeout(()=>{_authSiClear();},2000);
  }
}catch(_){}
// A copy left by a DIFFERENT account must not stay on the device. Sign-out clears it, but not every way out passes through sign-out (a session that
// ends when the browser closes, an expired or revoked login). siCache reads are already per uid; this removes the previous person's records too:
// the first start-up of a new uid clears the saved copy (fire-and-forget, bounded) and remembers whose device session this is.
const _SI_OWNER_KEY='groovy-si-owner';
function _authSiOwnerCheck(uid){
  try{
    if(!uid||!window.siCache||typeof window.siCache.clear!=='function')return;
    let prev=null;try{prev=localStorage.getItem(_SI_OWNER_KEY);}catch(_){}
    if(prev===String(uid))return;
    try{localStorage.setItem(_SI_OWNER_KEY,String(uid));}catch(_){return;}   // cannot remember it: do not clear on every start
    _authSiClear();
  }catch(_){}
}
window.doLogout=function(){
  // Acting as someone (js/actas.js): Sign out is Exit, which also writes the end of the log first.
  if(window.aaIsActing&&window.aaIsActing()&&!(window.aaLeaving&&window.aaLeaving()))return window.aaExit();
  return _authLeave(async()=>{
  // Master Accounts: an owner's sign-out takes the books off this device
  // first (js/master-accounts.js); while another tab holds them, nothing is
  // signed out and it says so.
  if(typeof window.maBooksOffDevice==='function'){
    let r=null;try{r=await window.maBooksOffDevice();}catch(_){}
    if(r&&r.stay){
      // Still signed in, so the reload comes back into the app — but if the
      // fingerprint lock came up while the books were being taken off, it
      // must come back up: a cold reload asks for it (V1).
      if(_lockShowing){try{sessionStorage.removeItem('u');}catch(_){}}
      location.reload();return;
    }
  }
  if(typeof window.stkmOffDevice==='function'){try{await window.stkmOffDevice();}catch(_){}}   // Money's unsent costs: sent if the database answers, then off this device
  _authSiStart();_authSiTell();await _authSiClear();   // Inventory Intel's saved copy (bounded, never blocks)
  await signOut(auth);session=null;sessionStorage.clear();
  try{sessionStorage.setItem('gv-no-auto-fp','1');}catch(_){}   // signing out on purpose: may be switching account
  try{if(window.aaMarkEnded)window.aaMarkEnded();}catch(_){}      // an acting session ended: the sign-in says so
  location.reload();
});};


// The old in-app "first time setup" flow was removed: it shipped every
// account's password to the browser in order to create them via the Auth
// REST API. Create new accounts in the Firebase Console (Authentication →
// Add user), then add an entry to USER_DEFS above.

// ── App start & nav ──
async function startApp(){
  // The app's own start-up writes must not raise "Saving…" (js/shared.js).
  if(typeof window._gvQuietFor==='function')window._gvQuietFor(8000);
  document.getElementById('scr-login').style.display='none';
  document.documentElement.classList.remove('gv-login');
  // The app fades in where the login faded out — one continuous handover.
  {const a=document.getElementById('scr-app');if(a){a.classList.remove('gv-enter');void a.offsetWidth;a.classList.add('gv-enter');setTimeout(()=>a.classList.remove('gv-enter'),700);}}
  document.getElementById('scr-app').style.display='flex';
  document.getElementById('user-name').textContent=session.name;
  document.getElementById('user-title').textContent=session.title;
  sessionStorage.setItem('u',session.u);
  try{window.__gvSignOutStarted=false;}catch(_){}   // a fresh sign-in: saving the copy is allowed again
  _authSiOwnerCheck(session.uid);   // a different account than last time on this device: its saved Inventory Intel copy goes
  try{if(window.aaInit)window.aaInit();}catch(_){}   // owner act-as: the amber banner while the token says so (js/actas.js); never awaited
  // Whatever name and photo this person chose on their Profile.
  //
  // NEVER AWAIT THIS. It was awaited when Profiles shipped, so that
  // session.name was settled before the first render — and it took the
  // whole app down: a Firestore getDoc that never SETTLES (not one that
  // rejects — a rejection was handled) left startApp parked forever, so
  // buildNav() and showPage() never ran. The topbar painted and everything
  // below it stayed white. Reported from a phone, reproduced in
  // tests/smoke-startapp.js, which now fails if anything is awaited here
  // again.
  //
  // The cost of not awaiting is that a chosen display name lands a moment
  // after the first paint. That is a flicker. The alternative was a blank
  // app. Nothing on the critical path may wait on the network.
  // A Project Denim external login reads nothing but its own Denim documents (the rules refuse the staff directory, the notification and marketing collections): none of the three below runs for it.
  const denimExt=session.role===DENIM_PARTNER_ROLE;
  if(!denimExt&&typeof profileBootstrap==='function'){try{profileBootstrap();}catch(_){}}
  // Marketing reminders + the lead's bell. Same rule: never awaited.
  if(!denimExt&&typeof mktBootstrap==='function'){try{mktBootstrap();}catch(_){}}
  // Inject the notification bell for everyone (HRM notifs are routed by user/role).
  if(!denimExt&&typeof _ensureNotifBell==='function')_ensureNotifBell();
  // Show the bug-report FAB for every signed-in user -- except the QA
  // harness, which the rules refuse bug_reports: a button that can only
  // fail is not one to hand it.
  const qa=isQaSession();
  if(qa&&typeof _gvInstallQaWriteGuard==='function')_gvInstallQaWriteGuard();   // before anything below can write
  const bugFab=document.getElementById('bug-report-fab');
  if(bugFab)bugFab.style.display=(qa||denimExt)?'none':'flex';
  // Background-load bug reports so the dashboard widget can populate
  if(!qa&&!denimExt&&typeof loadBugReports==='function'&&!bugsLoaded)loadBugReports().catch(()=>{});
  if(session.role==='owner'){loadStoreNotifications();}
  buildNav();
  if(typeof shellStart==='function')shellStart();   // the new menu (js/app-shell.js), off for everyone; never awaited
  if(auth.currentUser){try{await auth.currentUser.getIdToken();}catch(_){}}
  await _gvRolesSoon();
  // THE BOARD IS HOME for its five users (session 2, Ammar's decision 4):
  // the drop runs on it, so it is the first thing they see. Each role's
  // own data still loads exactly as before -- only the page they land on
  // changes, and every other account lands where it always did.
  // ONLY WHEN THE BOARD LOADED: if js/theboard.js failed to parse, four of
  // these five have a normal home, and landing them on "The Board did not
  // load" would strand them there (review of b43a3db). Saim has no other
  // page, and showPage's designer scope still sends him to the Board.
  const boardHome=(typeof isBoardUser==='function'&&isBoardUser()&&typeof tbRenderPage==='function')
    ?((typeof TB_HOME!=='undefined'&&TB_HOME)||'tb-dash'):null;
  if(session.role===DENIM_PARTNER_ROLE){
    // Project Denim external login: no PO / store data is loaded (the rules would refuse it anyway); the page reads its own partner-safe documents.
    showPage('project-denim');
  }else if(session.role==='store'){
    loadStoreData();
    if(typeof loadHRMData==='function')loadHRMData();   // own staff record and notices (the bell); no PO loader runs for this login to start it
    showPage('store-dashboard');
  }else if(session.role==='fulfillment'){
    // Fulfilment account (Umair) — scoped to Daily Performance only.
    if(typeof loadHRMSession4Data==='function')loadHRMSession4Data();   // the notices (the bell); the rules refuse this login any staff record
    showPage('fulfillment');
  }else if(session.role===MKT_LEAD_ROLE){
    // Creator & Content Operations Lead — The Sales Team ▸ Marketing and a
    // view-only Inventory Intel. No PO data is needed, so none is loaded.
    showPage(boardHome||'mkt-creators');
  }else if(qa){
    // The QA harness (17 Dec 2026): it loads like an owner so every page has data to show, but it still LANDS
    // on the Board. Reads the rules refuse (a collection with no isQaRead) are not toasted (see loadData);
    // every write is refused by the rules and by _gvInstallQaWriteGuard.
    loadData();
    showPage(boardHome||'tb-dash');
  }else if(session.role==='packing'){
    // Packing account (Faizan) — receives finished pieces against POs.
    loadData();
    showPage(typeof qcdCanSee==='function'&&qcdCanSee()===true?'qc-dept':'packing');   // QC Department phase 4 (packing stays an alias)
  }else{
    loadData();
    showPage(boardHome||(session.role==='worker'||(typeof poeCanEnter==='function'&&poeCanEnter(session.u))?'my-work':'dashboard'));   // Kashif: showPage turns his 'my-work' into the Cutting tab
  }
  _oldPatternLink();
}

// What each role is called on screen. The raw keys (csr_lead,
// creator_content_ops_lead) are code, and the Users page used to print them
// as "Csr_lead" (phone sweep, 27 Sept 2026).
const _ROLE_LABELS={owner:'Owner',manager:'Manager',store:'Store',worker:'Worker',viewer:'Viewer',
  packing:'Packing',fulfillment:'Fulfilment',creator_content_ops_lead:'Content Ops Lead',
  csr_lead:'CSR Lead',designer:'Designer',denim_partner:'Project Denim partner'};
function _roleLabel(r){return _ROLE_LABELS[r]||String(r||'').replace(/_/g,' ').replace(/^./,c=>c.toUpperCase());}
function renderUsers(){
  if(session.role!=='owner')return'<div class="empty">Owners only.</div>';
  // New look (ui-kit/src/screens/Users.tsx), behind the per-user flag in js/kit-mount.js: the owner gate above has already passed.
  // shared.js sets this string with innerHTML, so the mount waits one tick for the host to be in the page. Flag off (everyone today)
  // or the kit fails: _usersOldHtml() is drawn, byte for byte today's page.
  if(typeof kitEnabled==='function'&&kitEnabled()){setTimeout(_usersKitMount,0);return'<div id="users-kit-host"></div>';}
  return _usersOldHtml();
}
function _usersKitModel(){
  return{
    rows:USER_DEFS.map(u=>({u:u.u,name:u.name,title:u.title,role:u.role,roleLabel:_roleLabel(u.role),canPO:!!u.canPO,initial:String(u.name||'?').charAt(0).toUpperCase()})),
    stages:STAGES.map(s=>({label:s.label,owner:s.owner})),
    backup:typeof pbUsersEntry==='function'&&pbUsersEntry()!=='',
  };
}
// Every action is the function the old buttons call (same checks, same server call); nothing new is written from the kit screen.
const _usersKitActions={
  resetPassword:u=>window.openOwnerResetModal(u),
  backup:()=>window.pbOpen(),
};
function _usersKitMount(){
  const host=document.getElementById('users-kit-host');
  if(!host||session.role!=='owner')return;
  kitMount(host,'Users',{vm:_usersKitModel(),actions:_usersKitActions},()=>{if(host.isConnected!==false)host.innerHTML=_usersOldHtml();});
}
function _usersOldHtml(){
  return`<div class="page-head"><div class="page-title">Users</div><div class="page-sub">${USER_DEFS.length} accounts · Role-based access</div></div>
  <div class="card"><div class="card-title">User accounts</div>
    ${USER_DEFS.map(u=>`<div class="user-row">
      <div style="width:36px;height:36px;border-radius:50%;background:${u.role==='owner'?'var(--dark)':u.role==='manager'?'var(--red)':'var(--green)'};display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;color:var(--on-dark);flex-shrink:0">${u.name[0]}</div>
      <div class="user-row-id"><div style="font-weight:600;font-size:14px">${u.name} <span style="font-size:12px;font-weight:400;color:var(--muted)">@${u.u}</span></div><div style="font-size:12px;color:var(--muted)">${u.title}</div></div>
      <div class="user-row-role"><div style="font-size:12px;font-weight:600;color:${u.role==='owner'?'var(--dark)':u.role==='manager'?'var(--red)':'var(--green)'}">${_roleLabel(u.role)}</div><div style="font-size:11px;color:var(--muted);margin-top:1px">${u.canPO?'Can create PO':'View only'}</div></div>
      <button class="btn-outline user-row-btn" onclick="window.openOwnerResetModal('${u.u}')">Reset password</button>
    </div>`).join('')}
  </div>
  <div class="card"><div class="card-title">Stage assignments</div>
    ${STAGES.map(s=>`<div style="display:flex;justify-content:space-between;align-items:center;padding:9px 0;border-bottom:1px solid var(--border);font-size:14px"><span style="font-weight:500">${s.label}</span><span style="font-weight:600;color:var(--text)">${s.owner}</span></div>`).join('')}
  </div>
  ${typeof pbUsersEntry==='function'?pbUsersEntry():''}
  <div style="height:80px"></div>`;
}

// ── Change password (any signed-in user, self-service) ──
// Firebase Console's per-user "Reset password" only sends an email link,
// and the @groovy.op addresses are not real inboxes — so this is the only
// working way for anyone to change their password. Requires re-entering
// the CURRENT password (Firebase's own rule for a sensitive change), then
// sets the new one via the client SDK. No admin/server step needed.
window.openChangePasswordModal=function(){
  if(window.aaBlock&&window.aaBlock())return;   // acting as someone (js/actas.js): nothing that could lock them out
  const forced=_authForced;   // set only by the weak-password sign-in gate (authForcePasswordChange); null for the normal Profile / header button
  const who=forced?forced.who:session;
  document.getElementById('cp-modal-back')?.remove();
  const back=document.createElement('div');
  back.className='hrm-modal-back';back.id='cp-modal-back';
  if(!forced)back.onclick=ev=>{ if(ev.target===back)window.closeChangePasswordModal(); };   // forced: no backdrop, Escape or Cancel exit; Sign out is the only other way out
  back.innerHTML=`<div class="hrm-modal" onclick="event.stopPropagation()" style="max-width:400px">
    <h3>Change password</h3>
    <div class="sub">Signed in as ${who.name} (@${who.u})</div>
    ${forced?'<div id="cp-reason" style="font-size:13px;line-height:1.5;margin-bottom:12px">Your password is too weak. Choose a new one to continue.</div>':''}
    <div class="field" style="margin-bottom:12px"><label>Current password</label><input id="cp-current" type="password" autocomplete="current-password"></div>
    <div class="field" style="margin-bottom:12px"><label>New password</label><input id="cp-new" type="password" autocomplete="new-password" placeholder="12+ characters, 3 of 4 types"></div>
    <div class="field" style="margin-bottom:14px"><label>Confirm new password</label><input id="cp-confirm" type="password" autocomplete="new-password"></div>
    <div id="cp-error" style="display:none;color:var(--accent-urgent);font-size:13px;margin-bottom:12px;line-height:1.5"></div>
    <div style="display:flex;gap:10px">
      ${forced?'<button class="btn-outline" style="flex:1" onclick="window.authForcedSignOut()">Sign out</button>':'<button class="btn-outline" style="flex:1" onclick="window.closeChangePasswordModal()">Cancel</button>'}
      <button class="btn-primary" id="cp-submit-btn" style="flex:1;margin-top:0" onclick="window.submitChangePassword()">Change password</button>
    </div>
  </div>`;
  document.body.appendChild(back);
  // The person just typed this password at sign-in; it is put in the field from memory only (never stored) and cleared once used.
  if(forced&&forced.current){const c=document.getElementById('cp-current');if(c)c.value=forced.current;}
  document.getElementById(forced?'cp-new':'cp-current')?.focus();
};
window.closeChangePasswordModal=function(){
  document.getElementById('cp-modal-back')?.remove();
};
let _authForced=null;   // {who,current,resolve} while the weak-password sign-in gate is open
window.submitChangePassword=async function(){
  if(window.aaBlock&&window.aaBlock())return;
  const cur=document.getElementById('cp-current').value;
  const next=document.getElementById('cp-new').value;
  const confirm=document.getElementById('cp-confirm').value;
  const errEl=document.getElementById('cp-error');
  const showErr=msg=>{errEl.textContent=msg;errEl.style.display='block';};
  errEl.style.display='none';
  if(!cur||!next||!confirm){showErr('Fill in all three fields.');return;}
  const who=_authForced?_authForced.who:session;
  {const pe=window.authCheckNewPassword(next,{username:who.u,name:who.name});if(pe){showErr(pe);return;}}
  if(next!==confirm){showErr('New password and confirmation do not match.');return;}
  if(next===cur){showErr('New password must be different from your current one.');return;}
  const btn=document.getElementById('cp-submit-btn');
  btn.disabled=true;btn.textContent='Changing…';
  try{
    const cred=EmailAuthProvider.credential(who.email,cur);
    await reauthenticateWithCredential(auth.currentUser,cred);
    await updatePassword(auth.currentUser,next);
    window.closeChangePasswordModal();
    if(_authForced){const f=_authForced;_authForced=null;f.current=null;f.resolve(next);return;}   // sign-in gate: doLogin carries on into the app and logs it
    showToast('Password changed. Use your new password next time you sign in.');
    logActivity('Password changed',`${session.name} changed their password`).catch(()=>{});
  }catch(e){
    btn.disabled=false;btn.textContent='Change password';
    if(e.code==='auth/wrong-password'||e.code==='auth/invalid-credential')showErr('Current password is incorrect.');
    else if(e.code==='auth/weak-password')showErr('Firebase rejected that password as too weak — try a longer one.');
    else if(e.code==='auth/requires-recent-login')showErr('For security, please sign out, sign back in, then try again.');
    else showErr('Error: '+e.message);
  }
};

// ── New-password policy (A0, Dec 2026) ──
// Applies to NEW or CHANGED passwords only; existing passwords keep working.
// 12+ characters with at least 3 of 4 character types (capital, small, number, symbol), paste allowed, plus the checks below.
// Returns null when the password is fine, otherwise a short error string.
// ctx = {username, name}. The same logic is copied into
// netlify/functions/admin-reset-password.js (bundled separately, cannot import
// from js/); tests/auth-password-policy.test.js holds both copies to one table.
window.authCheckNewPassword=function(password,ctx){
  const p=typeof password==='string'?password:'';
  const c=ctx||{};
  if(p.length<12)return'Use at least 12 characters.';
  const low=p.toLowerCase();
  const BAD=['password1234','password12345','passw0rd1234','123456789012','1234567890123','12345678901234','111111111111','000000000000','qwertyuiop12','qwertyuiopas','qwertyuiop123','qwertyuiopasdf','asdfghjkl123','asdfghjklqwe','zxcvbnm12345','1q2w3e4r5t6y','1qaz2wsx3edc','qazwsxedcrfv','abcdefghijkl','abcdefg12345','abc123abc123','iloveyou1234','letmein12345','welcome12345','administrator','adminadmin12','admin1234567','changeme1234','trustno1trustno1','monkey123456','dragon123456','football1234','baseball1234','master123456','sunshine1234','princess1234','whatever1234','shadow123456','superman1234','pakistan1234','pakistan12345','karachi12345','lahore123456','islamabad123','bismillah1234','allahuakbar12','muhammad1234','groovy123456','groovy1234567','groovyops1234','groovyops12345','groovy@123456','groovy#123456','groovyoperations'];
  if(BAD.some(b=>low.indexOf(b)>=0))return'That password is too common. Pick something less guessable.';
  if(/^groovy\d*$/.test(low.replace(/[^a-z0-9]/g,'')))return'Do not use the company name with numbers.';
  const squeeze=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  const flat=squeeze(p);
  const un=squeeze(c.username),nm=squeeze(c.name);
  if(un.length>=3&&flat.indexOf(un)>=0)return'Do not include your username in the password.';
  if(nm.length>=3&&flat.indexOf(nm)>=0)return'Do not include your name in the password.';
  if(/^(.)\1+$/.test(p))return'Do not repeat one character.';
  // a short unit (1 to 3 characters) repeated across the whole password
  for(let n=2;n<=3;n++){if(p.length%n===0&&p===p.slice(0,n).repeat(p.length/n))return'Do not repeat a short pattern.';}
  // simple sequences: every step is +1 (or every step is -1), digits wrap 9 to 0
  const stepOf=(a,b)=>{
    const da=/\d/.test(a),db=/\d/.test(b);
    if(da&&db){const d=(b.charCodeAt(0)-a.charCodeAt(0)+10)%10;return d===1?1:(d===9?-1:0);}
    if(!da&&!db){const d=b.toLowerCase().charCodeAt(0)-a.toLowerCase().charCodeAt(0);return d===1||d===-1?d:0;}
    return 0;
  };
  const s0=stepOf(p[0],p[1]);
  if(s0!==0){let seq=true;for(let i=1;i<p.length-1;i++){if(stepOf(p[i],p[i+1])!==s0){seq=false;break;}}if(seq)return'Do not use a simple sequence like 123456 or abcdef.';}
  // character classes: at least 3 of capital, small, number, symbol (any non-alphanumeric). Checked last so every older message stays first.
  {const k=(/[A-Z]/.test(p)?1:0)+(/[a-z]/.test(p)?1:0)+(/[0-9]/.test(p)?1:0)+(/[^A-Za-z0-9]/.test(p)?1:0);if(k<3)return'Use at least 3 of: capital letter, small letter, number, symbol.';}
  return null;
};

// ── Weak-password sign-in gate (Dec 2026) ──
// A password sign-in whose typed password fails today's policy (the staff set short ones in the Firebase Console before
// the policy existed) must change it before entering the app. Pure, so tests/auth-password-policy.test.js can run it.
// ctx = {username,name,role,qa}. The QA account is exempt (its password lives in Ammar's shell). Passkey / fingerprint
// sign-ins never see a password, so they are out of scope here. js/actas.js has its own sign-in and never calls this.
window.authLoginNeedsPasswordChange=function(p,ctx){
  const c=ctx||{};
  if(c.qa===true||c.role==='qa')return false;
  return !!window.authCheckNewPassword(p,{username:c.username,name:c.name});
};
// Opens the forced change-password modal and resolves with the NEW password once it is changed, or null if the person
// signed out. Reuses the normal modal; the current password is prefilled from the typed one and cleared after use.
function authForcePasswordChange(def,current){
  return new Promise(resolve=>{
    _authForced={who:{u:def.u,name:def.name,email:def.email},current,resolve};
    window.openChangePasswordModal();
  });
}
window.authForcedSignOut=async function(){
  const f=_authForced;if(!f)return;
  _authForced=null;f.current=null;
  document.getElementById('cp-modal-back')?.remove();
  try{await signOut(auth);}catch(_){}
  f.resolve(null);
};

// ── Owner password reset (locked-out teammate) ──
// Change password (above) needs the CURRENT password, so it can't help
// someone locked out. This calls a server-side Netlify Function
// (netlify/functions/admin-reset-password.js) that verifies the caller is
// really an owner via their own Firebase ID token — never trust a
// client-asserted role for something this sensitive — then uses the Admin
// SDK to set the target's password directly. Owners page is already
// gated to session.role==='owner' in renderUsers(); this adds no new
// client-side gate because the function re-checks server-side regardless.
function _genPassword(){
  const chars='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%';
  // Draw again until today's new-password policy accepts it: a plain draw is all letters about 1 time in 20, which the
  // Set password check then refuses ("Use at least 3 of ..."). Bounded so a broken random source cannot loop forever.
  let pw='';
  for(let i=0;i<50;i++){
    const bytes=new Uint32Array(12);
    crypto.getRandomValues(bytes);
    pw=Array.from(bytes,b=>chars[b%chars.length]).join('');
    if(window.authCheckNewPassword(pw,{})===null)break;
  }
  return pw;
}
window.openOwnerResetModal=function(username){
  if(window.aaBlock&&window.aaBlock())return;
  const target=USER_DEFS.find(x=>x.u===username);
  if(!target)return;
  document.getElementById('or-modal-back')?.remove();
  const back=document.createElement('div');
  back.className='hrm-modal-back';back.id='or-modal-back';
  back.dataset.targetEmail=target.email;
  back.onclick=ev=>{ if(ev.target===back)window.closeOwnerResetModal(); };
  back.innerHTML=`<div class="hrm-modal" onclick="event.stopPropagation()" style="max-width:400px">
    <h3>Reset password</h3>
    <div class="sub">For ${target.name} (@${target.u}) — this sets it immediately, no email involved.</div>
    <div class="field" style="margin-bottom:8px"><label>New password</label>
      <div style="display:flex;gap:8px">
        <input id="or-new" type="text" autocomplete="off" placeholder="12+ characters, 3 of 4 types" style="flex:1">
        <button type="button" class="btn-outline" style="flex-shrink:0;padding:0 12px" onclick="document.getElementById('or-new').value=window._genPassword_()">Generate</button>
      </div>
    </div>
    <div style="font-size:12px;color:var(--muted);margin-bottom:14px;line-height:1.5">Copy this and share it with ${target.name} privately — direct message, not a group chat. It will not be shown again.</div>
    <div id="or-error" style="display:none;color:var(--accent-urgent);font-size:13px;margin-bottom:12px;line-height:1.5"></div>
    <div style="display:flex;gap:10px">
      <button class="btn-outline" style="flex:1" onclick="window.closeOwnerResetModal()">Cancel</button>
      <button class="btn-primary" id="or-submit-btn" style="flex:1;margin-top:0" onclick="window.submitOwnerReset('${target.u}')">Set password</button>
    </div>
  </div>`;
  document.body.appendChild(back);
  document.getElementById('or-new')?.focus();
};
window._genPassword_=_genPassword;
window.closeOwnerResetModal=function(){
  document.getElementById('or-modal-back')?.remove();
};
window.submitOwnerReset=async function(username){
  if(window.aaBlock&&window.aaBlock())return;
  const target=USER_DEFS.find(x=>x.u===username);
  const newPassword=document.getElementById('or-new').value;
  const errEl=document.getElementById('or-error');
  const showErr=msg=>{errEl.textContent=msg;errEl.style.display='block';};
  errEl.style.display='none';
  if(!target){showErr('Unknown account.');return;}
  if(!newPassword){showErr('Enter a password.');return;}
  {const pe=window.authCheckNewPassword(newPassword,{username:target.u,name:target.name});if(pe){showErr(pe);return;}}
  const btn=document.getElementById('or-submit-btn');
  btn.disabled=true;btn.textContent='Setting…';
  try{
    const idToken=await auth.currentUser.getIdToken();
    const res=await fetch('/.netlify/functions/admin-reset-password',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({idToken,targetEmail:target.email,targetName:target.name,newPassword})
    });
    const data=await res.json().catch(()=>({}));
    if(!res.ok){showErr(data.error||`Failed (${res.status}).`);btn.disabled=false;btn.textContent='Set password';return;}
    window.closeOwnerResetModal();
    showToast(`Password set for ${target.name}. Share it with them now — it won't be shown again.`);
    logActivity('Password reset by owner',`${session.name} reset the password for ${target.name}`).catch(()=>{});
  }catch(e){
    btn.disabled=false;btn.textContent='Set password';
    showErr('Network error: '+e.message);
  }
};

// Note: Firestore rules must allow authenticated reads/writes.
// Recommended: Firebase Console → Firestore → Rules:
// allow read, write: if request.auth != null;

// ── Login UX helpers ──
function _loginShake(){
  const box=document.querySelector('#scr-login .au-screen:not([hidden]) .au-form');
  if(!box)return;
  box.classList.remove('login-shake');
  void box.offsetWidth;
  box.classList.add('login-shake');
  box.addEventListener('animationend',()=>box.classList.remove('login-shake'),{once:true});
}
window._togglePass=function(){
  const inp=document.getElementById('l-pass');
  const btn=document.getElementById('pass-eye-btn');
  if(!inp)return;
  const showing=inp.type==='text';
  inp.type=showing?'password':'text';
  btn.innerHTML=showing
    ?'<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>'
    :'<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
};
window._checkCapsLock=function(e){
  const warn=document.getElementById('caps-warn');
  if(!warn)return;
  if(e.getModifierState&&e.getModifierState('CapsLock'))warn.classList.add('visible');
  else warn.classList.remove('visible');
};
// ══════════════════════════════════════════
// Login, persistence and the app lock (Sept 2026)
// ══════════════════════════════════════════
// Three rules this section holds:
//
// 1. THE APP NEVER STORES A PASSWORD. "Save password" is the phone's own
//    password manager (Google Password Manager, iCloud Keychain, Samsung
//    Pass) — the login is a real <form> with autocomplete attributes, and
//    on success the password is OFFERED to it through the Credential
//    Management API. The manager can ask for a fingerprint before it
//    fills, which is the phone's feature, not ours.
// 2. "Remember me" means STAY SIGNED IN. It used to remember only the
//    username: the session was restored only when sessionStorage (one tab)
//    still named the user, so closing the installed app signed everyone
//    out. The restore now resolves the account from the signed-in EMAIL
//    and respects the person's choice (_authRestoreDecision).
// 3. The fingerprint lock is an APP LOCK over a kept session, not a login.
//    WebAuthn with a platform authenticator (fingerprint / face / PIN) and
//    userVerification:'required'. Nothing is sent to a server and nothing
//    about the fingerprint ever reaches the app — the phone answers yes or
//    no. It guards an unattended phone; it does not replace the password
//    on a new device.
function _authStore(k,v){try{if(v==null)localStorage.removeItem(k);else localStorage.setItem(k,v);}catch(_){}}
function _authRead(k){try{return localStorage.getItem(k);}catch(_){return null;}}
function _authSessRead(k){try{return sessionStorage.getItem(k);}catch(_){return null;}}

// Where a kept sign-in lives. It must be the store that getAuth() (index.html, and the HRM portal) looks in first, IndexedDB:
// a sign-in kept in localStorage is MOVED to IndexedDB by the next tab that opens, and the tab that made it is signed out.
// localStorage only where IndexedDB does not open (then getAuth() uses it too). Never rejects, waits 1.5 s at most.
function _authKeepIn(){
  return new Promise(done=>{
    const no=()=>done(browserLocalPersistence);
    if(typeof indexedDBLocalPersistence==='undefined'||typeof indexedDB==='undefined'||!indexedDB)return no();
    try{
      setTimeout(no,1500);
      const r=indexedDB.open('groovy-auth-try',1);
      r.onsuccess=()=>{try{r.result.close();indexedDB.deleteDatabase('groovy-auth-try');}catch(_){}done(indexedDBLocalPersistence);};
      r.onerror=r.onblocked=no;
    }catch(_){no();}
  });
}
// The sign-in ended while the app is open (signed out in the portal or another tab, a password reset): say so. The page still looks
// signed in, but nothing can be saved. Called by js/shared.js on every change of the signed-in user. The short wait lets an
// ordinary sign-out, which reloads this page, pass without a message. The person decides when to reload: typed text stays.
function _authGone(){
  setTimeout(()=>{
    const old=document.getElementById('auth-gone'),u=auth&&auth.currentUser;
    const gone=!!session&&!loginInProgress&&!_authLeaving&&!window.__gvSignOutStarted&&(!u||u.uid!==session.uid);
    if(!gone){if(old)old.remove();return;}
    if(old)return;
    const el=document.createElement('div'),t=document.createElement('span'),b=document.createElement('button');
    el.id='auth-gone';el.setAttribute('role','alert');
    t.textContent='You are not signed in any more, so nothing can be saved. Copy what you typed, then sign in again.';
    b.type='button';b.textContent='Sign in again';b.onclick=()=>location.reload();
    el.append(t,b);document.body.appendChild(el);
  },1500);
}

// Which account a restored Firebase user is, and whether to let them in.
// PURE — every input is an argument, so the whole rule is testable.
//   user      {email}           the Firebase user being restored
//   tabU      sessionStorage 'u' (same tab: a reload, always allowed)
//   keepFlag  '1' | '0' | null  the Remember-me choice at last sign-in
//   rememberedU               the username saved by an older build
// → {def, allow, cold}. cold = a fresh app open (not a reload), which is
// when the app lock applies.
function _authRestoreDecision(user,tabU,keepFlag,rememberedU,defs){
  const list=defs||USER_DEFS;
  const email=String(user&&user.email||'').toLowerCase();
  const def=(email&&list.find(x=>String(x.email||'').toLowerCase()===email))
    ||(tabU&&list.find(x=>x.u===tabU))||null;
  if(!def)return{def:null,allow:false,cold:false};
  if(tabU&&tabU===def.u)return{def,allow:true,cold:false};
  // A session from before this shipped carries no flag: it was kept only
  // if the old build had remembered this username.
  const keep=keepFlag==='1'||(keepFlag==null&&rememberedU===def.u);
  return{def,allow:keep,cold:true};
}

// Remembered username, pre-fill, and the Remember-me box.
(function(){
  // Nothing behind the login may scroll (css: html.gv-login). Removed in
  // startApp; a sign-out reloads the page, which puts it back.
  try{document.documentElement.classList.add('gv-login');}catch(_){}
  const saved=_authRead('groovy_remembered_user');
  const r=document.getElementById('l-remember');
  if(r)r.checked=_authRead('groovy-keep-signed-in')!=='0';
  if(saved){
    const u=document.getElementById('l-user');
    if(u)u.value=saved;
    setTimeout(()=>{const p=document.getElementById('l-pass');if(p)p.focus();},60);
  }else{
    setTimeout(()=>{const u=document.getElementById('l-user');if(u)u.focus();},60);
  }
})();

// ── No long-press menus or image drags on the app's frame ──
// See css/main.css ("The app frame is not a web page"). CSS stops text
// selection and the iOS callout; Chrome on Android still opens its image
// and link menu on a long-press, which only a contextmenu preventDefault
// stops. Scoped to the frame: a field, a note or a mood board keeps its
// own menu (Mood Boards has its own right-click menu and handles it).
const _GV_FRAME='#scr-login,#scr-lock,.topbar,#sidebar,#mob-nav,#kit-shell,.mob-sheet,.login-sheet,#gv-overlay';
function _gvInFrame(t){
  try{
    if(!t||!t.closest)return false;
    if(t.closest('input,textarea,select,[contenteditable="true"],[contenteditable=""]'))return false;
    return!!t.closest(_GV_FRAME);
  }catch(_){return false;}
}
try{
  document.addEventListener('contextmenu',e=>{if(_gvInFrame(e.target))e.preventDefault();},{capture:true});
  document.addEventListener('dragstart',e=>{if(_gvInFrame(e.target))e.preventDefault();},{capture:true});
  document.addEventListener('selectstart',e=>{if(_gvInFrame(e.target))e.preventDefault();},{capture:true});
}catch(_){}

// ── Pull down to refresh (login + lock) ──
// Rebuilt 27 Sept from Afnan's screen recording, read frame by frame: the
// first cut reloaded the whole page on EVERY pull, so each release was a
// hard cut to a blank screen (brightness 42 → 12.5 in one frame), then the
// entrance animation replayed for ~0.8s, then the fingerprint row popped in
// late and shoved the form up. Three breaks in one gesture.
//
// Now a pull is a CHECK, not a reload:
//   pull     the card follows the finger with resistance (rAF, no layout),
//            the ring fills and turns; crossing the line = a light tick
//   release  a firmer tap; the card settles to a holding height with a
//            spring and the ring spins while the app asks the service
//            worker for a new build
//   current  the ring becomes a tick, a double-pulse, and the card springs
//            home — the page never goes away
//   update   only when there IS a new build: "Updating…", the card fades,
//            the page reloads and comes back WITHOUT the entrance animation
//            (html.ptr-return, set by the <head> script)
// Haptics: navigator.vibrate is Android only (iOS Safari has none) and
// Chrome ignores it until the person has tapped the page once, so the
// FIRST threshold tick of a fresh page may be silent; the release and
// completion pulses come after a touchend, which counts as that tap.
const _PTR_READY=72, _PTR_MAX=128, _PTR_HOLD=56;
const _PTR_SPRING='cubic-bezier(.22,1.25,.36,1)';   // a little overshoot
const _PTR_EASE='cubic-bezier(.2,.8,.2,1)';
function _ptrDistance(dy){           // rubber band: easy at first, harder later
  if(dy<=0)return 0;
  return Math.min(_PTR_MAX,_PTR_MAX*(1-Math.exp(-dy/140)));
}
function _ptrBuzz(p){try{if(navigator.vibrate)navigator.vibrate(p);}catch(_){}}
function _gvPullToRefresh(scroller,indicator,onRefresh){
  if(!scroller||!indicator||scroller.__ptr)return;
  scroller.__ptr=true;
  const cardNow=()=>scroller.querySelector('.login-box')||scroller.querySelector('.au-screen:not([hidden])');
  const arc=indicator.querySelector('.ptr-arc');
  const label=indicator.querySelector('.ptr-label');
  let y0=null,pull=0,ready=false,busy=false,tracking=false,raf=0;
  const set=(p,mode)=>{
    // mode: 'drag' (no transition), 'spring' (settle), 'ease' (leave)
    const tr=mode==='drag'?'none':mode==='spring'
      ?'transform .5s '+_PTR_SPRING+', opacity .25s ease'
      :'transform .38s '+_PTR_EASE+', opacity .25s ease';
    const k=Math.min(1,p/_PTR_READY);
    indicator.style.transition=tr;
    // The bubble only MOVES and grows; only the ARC turns. Rotating the
    // whole bubble (the first cut) swung the arrow sideways and tipped the
    // "Up to date" label over — both visible in the recorded frames.
    indicator.style.transform='translate(-50%,'+(p-56)+'px) scale('+(0.6+0.4*k)+')';
    indicator.style.opacity=String(Math.min(1,p/32));
    if(arc&&!indicator.classList.contains('spin')){
      arc.style.strokeDashoffset=String(53.4*(1-k));
      arc.style.transform='rotate('+(-90+p*2.6)+'deg)';
    }
    const card=cardNow();
    if(card){card.style.transition=tr;card.style.transform=p?'translate3d(0,'+(p*0.42).toFixed(1)+'px,0)':'';}
  };
  const reset=()=>{['ready','spin','done','update'].forEach(c=>indicator.classList.remove(c));if(label)label.textContent='';};
  scroller.addEventListener('touchstart',e=>{
    if(busy||e.touches.length!==1||scroller.scrollTop>0){y0=null;return;}
    try{if(e.target&&e.target.closest&&e.target.closest('.login-sheet')){y0=null;return;}}catch(_){}
    y0=e.touches[0].clientY;tracking=false;pull=0;ready=false;
  },{passive:true});
  scroller.addEventListener('touchmove',e=>{
    if(y0==null||busy)return;
    const dy=e.touches[0].clientY-y0;
    if(!tracking){if(dy<6)return;tracking=true;const cd=cardNow();if(cd)cd.style.willChange='transform';}
    if(e.cancelable)e.preventDefault();
    pull=_ptrDistance(dy);
    const nowReady=pull>=_PTR_READY;
    if(nowReady!==ready){
      ready=nowReady;indicator.classList.toggle('ready',ready);
      if(ready)_ptrBuzz(8);
    }
    if(!raf)raf=(window.requestAnimationFrame||setTimeout)(()=>{raf=0;set(pull,'drag');});
  },{passive:false});
  const end=async()=>{
    if(y0==null)return;y0=null;
    if(!tracking)return;tracking=false;
    if(raf){(window.cancelAnimationFrame||clearTimeout)(raf);raf=0;}
    if(!(ready&&!busy)){reset();set(0,'ease');const cd=cardNow();if(cd)cd.style.willChange='';return;}
    busy=true;
    _ptrBuzz(14);                                   // the release
    indicator.classList.remove('ready');indicator.classList.add('spin');
    if(arc){arc.style.strokeDashoffset='';arc.style.transform='';}
    set(_PTR_HOLD,'spring');
    let res='current';
    try{res=(await onRefresh())||'current';}catch(_){res='current';}
    indicator.classList.remove('spin');
    if(res==='update'){
      indicator.classList.add('update');if(label)label.textContent='Updating…';
      _ptrBuzz([10,40,10]);
      return;                                       // the page is about to go
    }
    indicator.classList.add('done');if(label)label.textContent='Up to date';
    _ptrBuzz([10,50,16]);                            // done: a double pulse
    await new Promise(r=>setTimeout(r,650));
    set(0,'ease');
    await new Promise(r=>setTimeout(r,420));
    reset();{const cd=cardNow();if(cd)cd.style.willChange='';}
    busy=false;
  };
  scroller.addEventListener('touchend',end,{passive:true});
  scroller.addEventListener('touchcancel',end,{passive:true});
}
// Ask the service worker for a new build. Only a build that actually
// arrived reloads the page; otherwise the screen is refreshed IN PLACE.
async function _ptrRefresh(){
  const started=Date.now();
  let updated=false;
  try{
    const swc=navigator.serviceWorker;
    const reg=swc&&swc.getRegistration?await swc.getRegistration():null;
    if(reg){
      const took=new Promise(r=>{try{swc.addEventListener('controllerchange',()=>r(true),{once:true});}catch(_){r(false);}});
      await Promise.race([reg.update(),new Promise(r=>setTimeout(r,3000))]);
      if(reg.installing||reg.waiting){
        // sw.js calls skipWaiting, so a new worker takes over by itself.
        updated=await Promise.race([took,new Promise(r=>setTimeout(()=>r(true),4000))]);
      }
    }
  }catch(_){}
  const wait=Math.max(0,650-(Date.now()-started));  // long enough to SEE it spin
  await new Promise(r=>setTimeout(r,wait));
  if(updated){_ptrReload();return'update';}
  // In place: re-read what the login screen shows.
  try{window.loginBioSync();_loginPaintFinger();}catch(_){}
  return'current';
}
function _ptrReload(){
  try{sessionStorage.setItem('gv-ptr','1');}catch(_){}
  try{document.documentElement.classList.add('ptr-leaving');}catch(_){}
  setTimeout(()=>location.reload(),220);
}
try{
  _gvPullToRefresh(document.getElementById('scr-login'),document.getElementById('login-ptr'),_ptrRefresh);
  _gvPullToRefresh(document.getElementById('scr-lock'),document.getElementById('lock-ptr'),_ptrRefresh);
}catch(_){}

function _loginSheet(h,open){
  if(!h)return;
  const show=open===undefined?h.hidden:!!open;
  if(show){h.hidden=false;requestAnimationFrame(()=>h.classList.add('open'));}
  else{h.classList.remove('open');setTimeout(()=>{if(!h.classList.contains('open'))h.hidden=true;},260);}
}
window.loginForgot=function(open){_loginSheet(document.getElementById('login-help'),open);};
// Swipe a sheet DOWN to close it (Afnan, 27 Sept: "down to close does not
// work" — it had never been built). The card follows the finger 1:1, the
// backdrop fades with it, and on release it closes if pulled past a third
// of its height or flicked (>0.45px/ms); otherwise it springs back. In the
// account list, a drag only takes over when the list is scrolled to its top
// — otherwise it is the list scrolling. Every touch here stops at the sheet,
// so the login's pull-to-refresh underneath never sees it.
function _loginSheetDrag(sheet){
  if(!sheet||sheet.__drag)return;sheet.__drag=true;
  const card=sheet.querySelector('.login-sheet-card');if(!card)return;
  let y0=null,t0=0,dy=0,lastY=0,lastT=0,v=0,on=false;
  const list=card.querySelector('.login-acct-list');
  sheet.addEventListener('touchstart',e=>{
    e.stopPropagation();
    if(e.touches.length!==1||!sheet.classList.contains('open'))return;
    const inList=list&&list.contains(e.target);
    if(inList&&list.scrollTop>0){y0=null;return;}
    y0=lastY=e.touches[0].clientY;t0=lastT=e.timeStamp||Date.now();dy=0;v=0;on=false;
  },{passive:true});
  sheet.addEventListener('touchmove',e=>{
    e.stopPropagation();
    if(y0==null)return;
    const y=e.touches[0].clientY;dy=Math.max(0,y-y0);
    const t=e.timeStamp||Date.now();v=(y-lastY)/Math.max(1,t-lastT);lastY=y;lastT=t;
    if(!on){if(dy<6)return;on=true;card.style.transition='none';sheet.style.transition='none';}
    if(e.cancelable)e.preventDefault();
    card.style.transform='translate3d(0,'+dy+'px,0)';
    const h=card.offsetHeight||400;
    sheet.style.backgroundColor='rgba(0,0,0,'+(0.5*Math.max(0,1-dy/h)).toFixed(3)+')';
  },{passive:false});
  const end=e=>{
    if(e)e.stopPropagation();
    if(y0==null)return;y0=null;
    if(!on)return;on=false;
    const h=card.offsetHeight||400;
    card.style.transition='';sheet.style.transition='';
    if(dy>h/3||v>0.45){
      card.style.transform='translate3d(0,100%,0)';sheet.style.backgroundColor='';
      _loginSheet(sheet,false);
      setTimeout(()=>{card.style.transform='';},300);
    }else{card.style.transform='';sheet.style.backgroundColor='';}
  };
  sheet.addEventListener('touchend',end,{passive:true});
  sheet.addEventListener('touchcancel',end,{passive:true});
}
try{
  _loginSheetDrag(document.getElementById('login-help'));
  _loginSheetDrag(document.getElementById('login-accounts'));
}catch(_){}

// ══════════════════════════════════════════
// Sign-up and activation (Dec 2026)
// ══════════════════════════════════════════
// The two screens behind "I am new. Create my account" and "I have a code from
// HR" (index.html #au-signup, #au-activate; Ammar's approved mockup login-v2).
// Both only talk to the Netlify functions signup-request and signup-activate;
// nothing here signs anyone in and nothing is stored on the device. A person
// activated here cannot enter the app yet: the session is still built from
// USER_DEFS (see docs/claude/login-and-phone.md, "Employee sign-up").
// authCheckNewPassword (above) and netlify/lib/password-policy.js stay the one
// password policy; the checklist below is only a live preview of it.
const _AUTH_SIGNUP_FN='/.netlify/functions/signup-request';
const _AUTH_ACTIVATE_FN='/.netlify/functions/signup-activate';
const _AUTH_CODE_RE=/^HR-[0-9]{4}-[A-Z0-9]{2}$/;
const _AUTH_PW_LABELS=['Enter a password','Weak','Okay','Strong','Excellent'];
// AUTH-PURE START (extracted by tests/signup-ui.test.js: no DOM, no globals but authCheckNewPassword)
function authNormCode(v){
  let r=String(v==null?'':v).toUpperCase().replace(/[^A-Z0-9]/g,'');
  if(r.indexOf('HR')===0)r=r.slice(2);
  let d='',l='';
  for(let i=0;i<r.length;i++){
    const c=r.charAt(i);
    if(d.length<4){if(/[0-9]/.test(c))d+=c;}
    else if(l.length<2){if(/[A-Z0-9]/.test(c))l+=c;}
  }
  if(!d)return'';
  return'HR-'+d+(d.length===4&&l?'-'+l:'');
}
function authNormPhone(v){
  let s=String(v==null?'':v).replace(/[\s\-().]/g,'');
  if(!/^\+?[0-9]+$/.test(s))return'';
  s=s.replace(/^\+/,'');
  if(s.indexOf('0092')===0)s=s.slice(4);
  else if(s.indexOf('92')===0&&s.length===12)s=s.slice(2);
  else if(s.indexOf('0')===0&&s.length===11)s=s.slice(1);
  return/^3[0-9]{9}$/.test(s)?'0'+s:'';
}
function authPwEval(p,serverBad){
  p=String(p==null?'':p);
  const n=p.length;
  if(!n)return{score:0,label:_AUTH_PW_LABELS[0],rules:[false,false,false,false]};
  const low=p.toLowerCase();
  const lenOk=n>=12;
  const cc=(/[a-z]/.test(p)?1:0)+(/[A-Z]/.test(p)?1:0)+(/[0-9]/.test(p)?1:0)+(/[^A-Za-z0-9]/.test(p)?1:0);
  const classOk=cc>=3;
  // 'Not too common' stands for every older check; the class check is the policy's last one, so its message alone means those passed.
  const pe=lenOk&&typeof authCheckNewPassword==='function'?authCheckNewPassword(p,{}):'x';
  const common=lenOk&&(pe===null||/^Use at least 3 of/.test(pe));
  const nameOk=low.indexOf('groovy')<0&&low.indexOf('grvy')<0&&!serverBad;
  const rules=[lenOk,classOk,common,nameOk];
  const all=rules.every(Boolean);
  if(!lenOk)return{score:1,label:'Too short',rules};
  let sc;
  if(!all)sc=1;else if(n>=20||(n>=16&&cc>=4))sc=4;else if(n>=14||cc>=4)sc=3;else sc=2;
  return{score:sc,label:_AUTH_PW_LABELS[sc],rules};
}
// AUTH-PURE END
function _authEl(id){return document.getElementById(id);}
// AUTH-GATE START (extracted by tests/signup-ui.test.js: needs only _authEl and a fetch function)
// The sign-up switch, page side. The server (SIGNUP_ENABLED) is the authority and refuses with 503 while off;
// this only decides what to show. Everything starts CLOSED: the two links and both forms are `hidden` in the markup,
// and stay that way on any failure (network, non-200, malformed JSON, open not exactly true).
let _authSignupOpen=false;
function authSignupOpenFrom(status,body){return status===200&&!!body&&body.open===true;}
async function authSignupFetchOpen(fetchFn){
  try{
    const r=await fetchFn('/.netlify/functions/signup-status',{cache:'no-store'});
    let j=null;try{j=await r.json();}catch(_){}
    return authSignupOpenFrom(r.status,j);
  }catch(_){return false;}
}
function authSignupPaint(){
  const open=_authSignupOpen;
  ['au-lnk-signup','au-lnk-activate'].forEach(id=>{const e=_authEl(id);if(e)e.hidden=!open;});
  [['au-signup-form','au-su-closed'],['au-act-form','au-act-closed']].forEach(p=>{
    const f=_authEl(p[0]),c=_authEl(p[1]);
    if(f)f.hidden=!open;
    if(c)c.hidden=open;
  });
}
async function authSignupRefresh(fetchFn){_authSignupOpen=await authSignupFetchOpen(fetchFn);authSignupPaint();return _authSignupOpen;}
// AUTH-GATE END
// Called by the auth-state handler (shared.js) each time the login screen is actually shown, never at script load and never
// for a restored session. One request in flight at a time, so one display costs one request.
let _authSignupAsking=false;
function authSignupOnLoginShown(){
  if(_authSignupAsking||typeof fetch!=='function')return;
  _authSignupAsking=true;
  authSignupRefresh(fetch.bind(window)).catch(()=>{}).then(()=>{_authSignupAsking=false;});
}
function _authReduced(){try{return!!(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches);}catch(_){return false;}}
function _authHint(id,text){
  const h=_authEl(id);if(!h)return;
  if(text){h.textContent=text;h.hidden=false;}else{h.textContent='';h.hidden=true;}
}
function _authShakeField(el){
  const w=el&&el.closest?el.closest('.login-input'):null;if(!w)return;
  w.classList.remove('au-shake');void w.offsetWidth;w.classList.add('au-shake');
  setTimeout(()=>w.classList.remove('au-shake'),450);
}
async function _authPost(url,body){
  const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  let j=null;try{j=await r.json();}catch(_){}
  return{status:r.status,body:j||{}};
}
window.authShowScreen=function(name){
  if(['signin','signup','activate'].indexOf(name)<0)name='signin';
  const L=_authEl('scr-login');if(!L)return;
  ['signin','signup','activate'].forEach(n=>{const e=_authEl('au-'+n);if(e){e.hidden=(n!==name);e.classList.remove('au-run','au-static');}});
  L.setAttribute('data-au',name);
  L.scrollTop=0;
  _authCelebrateStop();
  _authSignupBackStop();
  if(name==='signup')_authSignupReset();
  if(name==='activate')_authActReset();
  const first={signin:'l-user',signup:'au-su-name',activate:'au-act-code'}[name];
  setTimeout(()=>{const f=_authEl(first);if(f&&!f.disabled)f.focus();},60);
};
window.authDigitsInput=function(el){
  const v=el.value.replace(/\D/g,'');
  if(el.value!==v)el.value=v;
  _authHint('au-su-hint','');
};
// After a sent request the success state waits 2 s and returns to sign-in. One timer at most; authShowScreen clears it,
// so leaving by any route (the back link, the activate link) cancels it, and the callback re-checks the screen.
let _authSignupBackT=null;
function _authSignupBackStop(){if(_authSignupBackT){clearTimeout(_authSignupBackT);_authSignupBackT=null;}}
function _authSignupBackStart(){
  _authSignupBackStop();
  _authSignupBackT=setTimeout(()=>{
    _authSignupBackT=null;
    const L=_authEl('scr-login');
    if(L&&L.getAttribute('data-au')==='signup')window.authShowScreen('signin');
  },2000);
}
function _authSignupReset(){
  ['au-su-name','au-su-machine','au-su-cnic','au-su-mobile'].forEach(id=>{const e=_authEl(id);if(e)e.value='';});
  const b=_authEl('au-su-btn');
  if(b){b.classList.remove('done');b.removeAttribute('aria-disabled');b.disabled=false;const sp=b.querySelector('span');if(sp)sp.textContent='Send request';}
  _authHint('au-su-hint','');
}
window.authSubmitSignup=async function(){
  const b=_authEl('au-su-btn');
  if(!b||b.classList.contains('done')||b.disabled)return;
  const nameEl=_authEl('au-su-name'),mEl=_authEl('au-su-machine'),cEl=_authEl('au-su-cnic'),tEl=_authEl('au-su-mobile');
  const name=nameEl.value.replace(/\s+/g,' ').trim(),machine=mEl.value.trim(),cnic=cEl.value.trim(),mobile=authNormPhone(tEl.value);
  let bad=null,msg='';
  if(name.length<2||name.length>80){bad=nameEl;msg='Enter your full name.';}
  else if(!/^[0-9]{1,6}$/.test(machine)){bad=mEl;msg='Machine ID is 1 to 6 digits.';}
  else if(!/^[0-9]{6}$/.test(cnic)){bad=cEl;msg='Enter the last 6 digits of your CNIC.';}
  else if(!mobile){bad=tEl;msg='Enter a mobile number like 0300 1234567.';}
  if(bad){_authHint('au-su-hint',msg);_authShakeField(bad);return;}
  _authHint('au-su-hint','');
  b.disabled=true;
  try{
    const r=await _authPost(_AUTH_SIGNUP_FN,{name,machineId:machine,cnicLast6:cnic,mobile});
    if(r.status===200&&r.body&&r.body.ok){
      b.disabled=false;b.classList.add('done');b.setAttribute('aria-disabled','true');
      const sp=b.querySelector('span');if(sp)sp.textContent='Request submitted';
      _authSignupBackStart();
    }else{
      b.disabled=false;
      _authHint('au-su-hint',r.status===429?'Too many requests. Please try again later.':(r.status===400?'Please check your details and try again.':'Something went wrong. Please try again.'));
    }
  }catch(_){
    b.disabled=false;
    _authHint('au-su-hint','No internet connection. Check your network.');
  }
};
// ── Activate ──
let _authActSrvBad=null;   // the password the server refused for naming the person
function _authActReset(){
  const c=_authEl('au-act-code'),p=_authEl('au-act-pass'),e=_authEl('au-act-eye');
  if(c)c.value='';
  if(p){p.value='';p.type='password';}
  if(e){e.setAttribute('aria-pressed','false');e.setAttribute('aria-label','Show password');}
  _authActSrvBad=null;
  _authHint('au-act-hint','');
  const b=_authEl('au-act-btn');if(b){b.disabled=false;const sp=b.querySelector('span');if(sp)sp.textContent='Activate account';}
  _authPwPaint(true);
}
window.authCodeInput=function(el){
  const n=authNormCode(el.value);
  if(el.value!==n){el.value=n;try{el.setSelectionRange(n.length,n.length);}catch(_){}}
  _authHint('au-act-hint','');
};
window.authToggleActPass=function(){
  const p=_authEl('au-act-pass'),e=_authEl('au-act-eye');if(!p||!e)return;
  const on=e.getAttribute('aria-pressed')!=='true';
  e.setAttribute('aria-pressed',on?'true':'false');
  e.setAttribute('aria-label',on?'Hide password':'Show password');
  p.type=on?'text':'password';
};
let _authPwLast=-1;
function _authPwPaint(force){
  const p=_authEl('au-act-pass');if(!p)return;
  const e=authPwEval(p.value,_authActSrvBad!==null&&_authActSrvBad===p.value);
  const rows=document.querySelectorAll('#au-act-rules li');
  rows.forEach((li,i)=>li.classList.toggle('ok',!!e.rules[i]&&p.value.length>0));
  const lab=_authEl('au-act-strength'),bar=_authEl('au-act-bar'),m=_authEl('au-act-meter');
  const t='Password strength: '+e.label;
  if(lab&&lab.textContent!==t)lab.textContent=t;
  if(!force&&e.score===_authPwLast)return;
  _authPwLast=e.score;
  if(bar){
    bar.setAttribute('data-lv',String(e.score));
    [].forEach.call(bar.children,(sg,i)=>{
      const on=i<e.score;sg.classList.toggle('on',on);sg.classList.remove('pop');
      if(on&&!_authReduced()){void sg.offsetWidth;sg.style.animationDelay=(i*40)+'ms';sg.classList.add('pop');}
    });
  }
  if(lab)lab.setAttribute('data-lv',String(e.score));
  if(m)m.setAttribute('aria-label','Password strength: '+e.score+' of 4 segments');
}
window.authPwInput=function(){_authPwPaint(false);_authHint('au-act-hint','');};
window.authSubmitActivate=async function(){
  const form=_authEl('au-act-form'),c=_authEl('au-act-code'),p=_authEl('au-act-pass'),b=_authEl('au-act-btn');
  if(!form||!c||!p||!b||b.disabled)return;
  const code=authNormCode(c.value),pw=p.value;
  const codeOk=_AUTH_CODE_RE.test(code);
  const ev=authPwEval(pw,_authActSrvBad!==null&&_authActSrvBad===pw);
  const rulesOk=pw.length>0&&ev.rules.every(Boolean);
  if(!codeOk||!rulesOk){
    _authHint('au-act-hint',codeOk?'Choose a password that meets all three rules.':'Enter the full code from HR, like HR-4821-7Q.');
    _authShakeField(codeOk?p:c);
    return;
  }
  _authHint('au-act-hint','');
  b.disabled=true;const sp=b.querySelector('span');if(sp)sp.textContent='Activating…';
  let r=null;
  try{r=await _authPost(_AUTH_ACTIVATE_FN,{code,password:pw});}
  catch(_){b.disabled=false;if(sp)sp.textContent='Activate account';_authHint('au-act-hint','No internet connection. Check your network.');return;}
  if(r.status===200&&r.body&&r.body.ok){
    p.value='';
    _authCelebrate(String(r.body.username||''));
    return;
  }
  b.disabled=false;if(sp)sp.textContent='Activate account';
  if(r.body&&r.body.reason==='password'){_authActSrvBad=pw;_authPwPaint(true);}
  _authHint('au-act-hint',(r.body&&typeof r.body.error==='string'&&r.body.error)||'Something went wrong. Please try again.');
  _authShakeField(r.body&&r.body.reason==='password'?p:c);
};
// The tick, the confetti and the fade back to sign in (the mockup's own timing).
let _authCel=null;
function _authCelebrateStop(){
  if(!_authCel)return;
  _authCel.timers.forEach(clearTimeout);
  if(_authCel.raf)cancelAnimationFrame(_authCel.raf);
  if(_authCel.ov&&_authCel.ov.parentNode)_authCel.ov.parentNode.removeChild(_authCel.ov);
  const sec=_authEl('au-activate');if(sec){sec.style.transition='none';sec.style.opacity='';}
  _authCel=null;
}
function _authCelebrate(username){
  const sec=_authEl('au-activate');if(!sec||_authCel)return;
  const s=_authCel={timers:[],raf:0,ov:null,cv:null,badge:null},reduce=_authReduced();
  const at=(ms,fn)=>s.timers.push(setTimeout(fn,ms));
  const ov=document.createElement('div');ov.className='au-ov';
  const cv=document.createElement('canvas');cv.className='au-cv';cv.setAttribute('aria-hidden','true');
  const badge=document.createElement('div');badge.className='au-badge';badge.setAttribute('aria-hidden','true');
  badge.innerHTML='<svg viewBox="0 0 120 120"><circle class="au-fill" cx="60" cy="60" r="52"/><circle class="au-ring" cx="60" cy="60" r="54" pathLength="100"/><path class="au-tickline" d="M37 63 L53 78 L84 44" pathLength="100"/></svg>';
  const msg=document.createElement('div');msg.className='au-msg';msg.setAttribute('role','status');
  const h=document.createElement('h2');h.textContent='You\u2019re all set.';
  const p1=document.createElement('p');p1.textContent='Your account is active.';
  msg.appendChild(h);msg.appendChild(p1);
  if(username){const p2=document.createElement('p');p2.textContent='Your username is '+username;msg.appendChild(p2);}
  ov.appendChild(cv);ov.appendChild(badge);ov.appendChild(msg);
  s.ov=ov;s.cv=cv;s.badge=badge;
  if(document.activeElement&&document.activeElement.blur)document.activeElement.blur();
  sec.appendChild(ov);sec.classList.add('au-run');if(reduce)sec.classList.add('au-static');
  const fade=ms=>{sec.style.transition='opacity '+ms+'ms ease';sec.style.opacity='0';};
  const done=()=>_authCelebrateEnd(username);
  if(reduce){at(1200,()=>fade(400));at(1650,done);}
  else{at(1200,()=>_authConfetti(sec,s));at(3600,()=>fade(500));at(4100,done);}
}
function _authConfetti(sec,s){
  const cv=s.cv,W=sec.offsetWidth,H=sec.offsetHeight,dpr=Math.min(2,window.devicePixelRatio||1);
  cv.width=Math.round(W*dpr);cv.height=Math.round(H*dpr);
  const ctx=cv.getContext&&cv.getContext('2d');if(!ctx)return;
  ctx.scale(dpr,dpr);
  const cs=getComputedStyle(_authEl('scr-login'));
  const COLORS=[1,2,3,4,5,6].map(n=>cs.getPropertyValue('--au-conf-'+n).trim()||'#ffffff');
  const sb=sec.getBoundingClientRect(),bb=s.badge.getBoundingClientRect();
  const ox=bb.left+bb.width/2-sb.left,oy=bb.top+bb.height/2-sb.top,u=W>800?1:.55,g=1500*u,P=[];
  const rnd=(a,b)=>a+Math.random()*(b-a);
  for(let i=0;i<120;i++){
    const a=-Math.PI/2+rnd(-.95,.95),sp=rnd(650,1250)*u,w=rnd(7,13)*u;
    P.push({x:ox+rnd(-30,30)*u,y:oy+rnd(-10,10)*u,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp,w,h:w*rnd(.4,.9),r:rnd(0,6.28),vr:rnd(-9,9),c:COLORS[i%COLORS.length],round:Math.random()<.2});
  }
  const t0=performance.now();let last=t0;
  const stop=()=>{if(cv.parentNode)cv.parentNode.removeChild(cv);s.raf=0;};
  const tick=now=>{
    const t=(now-t0)/1000,dt=Math.min(.033,(now-last)/1000);last=now;
    if(t>=1.8){stop();return;}
    ctx.clearRect(0,0,W,H);
    const al=t>1.45?Math.max(0,1-(t-1.45)/.35):1,drag=Math.pow(.985,dt*60);
    ctx.globalAlpha=al;
    P.forEach(q=>{
      q.vx*=drag;q.vy=q.vy*drag+g*dt;q.x+=q.vx*dt;q.y+=q.vy*dt;q.r+=q.vr*dt;
      ctx.save();ctx.translate(q.x,q.y);ctx.rotate(q.r);ctx.fillStyle=q.c;
      if(q.round){ctx.beginPath();ctx.arc(0,0,q.w/2,0,6.283);ctx.fill();}else ctx.fillRect(-q.w/2,-q.h/2,q.w,q.h);
      ctx.restore();
    });
    s.raf=requestAnimationFrame(tick);
  };
  s.raf=requestAnimationFrame(tick);
}
function _authCelebrateEnd(username){
  _authCelebrateStop();
  const sin=_authEl('au-signin');
  window.authShowScreen('signin');
  if(sin){sin.style.transition='none';sin.style.opacity='0';void sin.offsetWidth;sin.style.transition='opacity .5s ease';sin.style.opacity='1';setTimeout(()=>{sin.style.transition='';sin.style.opacity='';},600);}
  const u=_authEl('l-user');if(u&&username){u.value=username;try{_loginPaintFinger();}catch(_){}}
  const pw=_authEl('l-pass');if(pw)pw.value='';
  const t=_authEl('au-toast');
  if(t){t.textContent='Account activated. Sign in to continue.';void t.offsetWidth;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),4000);}
  setTimeout(()=>{const f=_authEl(username?'l-pass':'l-user');if(f)f.focus();},80);
}

// ── The app lock ──
const _LOCK_KEY='groovy-applock';         // {uid:{id,u,at,rpId?}} — THIS device only
const _LOCK_AFTER_MS=5*60*1000;           // background this long → lock again
const _LOCK_OFFERED_KEY='groovy-applock-offered';
function _lockAll(){try{return JSON.parse(_authRead(_LOCK_KEY)||'{}')||{};}catch(_){return{};}}
function _lockFor(uid){const a=_lockAll();return uid&&a[uid]&&a[uid].id?a[uid]:null;}
function lockEnabledFor(uid){return!!_lockFor(uid);}
function _lockSupported(){
  try{return!!(window.PublicKeyCredential&&navigator.credentials&&navigator.credentials.create&&window.isSecureContext!==false);}
  catch(_){return false;}
}
async function lockAvailable(){
  if(!_lockSupported())return false;
  try{return!!(await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());}
  catch(_){return false;}
}
function _b64u(buf){
  const b=new Uint8Array(buf);let s='';for(let i=0;i<b.length;i++)s+=String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function _b64uDec(str){
  const s=String(str).replace(/-/g,'+').replace(/_/g,'/');
  const bin=atob(s+'==='.slice((s.length+3)%4));
  const out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);
  return out;
}
function _lockRandom(n){const a=new Uint8Array(n);crypto.getRandomValues(a);return a;}
// The authenticator data's flags byte (offset 32): bit 0 = user PRESENT,
// bit 2 = user VERIFIED. A tap on a security key is presence; only
// verification means a fingerprint, face or PIN was checked. Required.
function _lockUserVerified(authData){
  try{const b=new Uint8Array(authData);return b.length>32&&(b[32]&0x04)===0x04;}catch(_){return false;}
}

// ── Fingerprint sign-in (passkeys) + the lock, set up in ONE prompt ──
// Afnan's second ask (26 Sept): the lock alone was not it — he wanted to
// SIGN IN with a fingerprint from the login screen. So the credential the
// phone makes is now a real passkey registered with
// netlify/functions/passkey.js, which verifies the fingerprint signature
// server-side and mints the Firebase sign-in. The SAME credential id is the
// lock's record, so setting it up is one fingerprint, not two.
// If the server is unreachable the lock still turns on, locally, exactly as
// before — the sign-in part is said to have failed, not silently skipped.
const _PASSKEY_KEY='groovy-passkey';      // {username:{id,name,at}} — THIS device
const _PASSKEY_FN='/.netlify/functions/passkey';
// Why fingerprint SIGN-IN last failed to set up, per username, on this
// phone. A toast is gone in four seconds; Profile shows this until it works.
const _PASSKEY_ERR_KEY='groovy-passkey-err';
function passkeyError(u){try{return(JSON.parse(_authRead(_PASSKEY_ERR_KEY)||'{}')||{})[u]||'';}catch(_){return'';}}
function _passkeyErrSave(u,msg){
  let a={};try{a=JSON.parse(_authRead(_PASSKEY_ERR_KEY)||'{}')||{};}catch(_){}
  if(msg)a[u]=String(msg).slice(0,200);else delete a[u];
  _authStore(_PASSKEY_ERR_KEY,Object.keys(a).length?JSON.stringify(a):null);
}
function _passkeyAll(){try{return JSON.parse(_authRead(_PASSKEY_KEY)||'{}')||{};}catch(_){return{};}}
function passkeyFor(u){const a=_passkeyAll();return u&&a[u]&&a[u].id?a[u]:null;}
function _passkeySave(u,rec){const a=_passkeyAll();if(rec)a[u]=rec;else delete a[u];_authStore(_PASSKEY_KEY,JSON.stringify(a));}
async function _passkeyCall(body){
  const r=await fetch(_PASSKEY_FN,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  let j={};try{j=await r.json();}catch(_){}
  if(!r.ok){const e=new Error(j.error||('HTTP '+r.status));e.status=r.status;throw e;}
  return j;
}
let _lockLastErr='';
window.lockEnable=async function(opts){
  if(window.aaBlock&&window.aaBlock())return false;   // adding a passkey while acting is refused (here and on the server)
  _lockLastErr='';
  if(!session){showToast('Sign in first.',true);return false;}
  if(!(await lockAvailable())){showToast('This phone or browser cannot do a fingerprint lock.',true);return false;}
  // 1. Ask the server for a challenge. Failure here is not fatal: the lock
  //    can still be made locally.
  let srv=null,idToken=null,srvErr='';
  try{
    idToken=auth&&auth.currentUser?await auth.currentUser.getIdToken():null;
    if(idToken)srv=await _passkeyCall({action:'register-options',idToken});
  }catch(e){srvErr=e&&e.message||String(e);srv=null;}
  let cred;
  try{
    cred=await navigator.credentials.create({publicKey:{
      rp:srv?{id:srv.rpId,name:'Groovy Operations'}:{name:'Groovy Operations'},
      user:{id:srv?_b64uDec(srv.userId):_lockRandom(16),name:session.u,displayName:session.name||session.u},
      challenge:srv?_b64uDec(srv.challenge):_lockRandom(32),
      pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
      authenticatorSelection:{authenticatorAttachment:'platform',userVerification:'required',residentKey:'preferred'},
      timeout:60000,attestation:'none'
    }});
    if(!cred||!cred.rawId)throw new Error('no credential');
  }catch(e){
    _lockLastErr=(e&&e.name)||'Error';
    if(!(opts&&opts.quietCancel&&_lockLastErr==='NotAllowedError'))
      showToast(_lockLastErr==='NotAllowedError'?'Fingerprint was not set up. You can do it any time in Profile.':'Could not set up the fingerprint: '+(e&&e.message||e),true);
    return false;
  }
  const id=_b64u(cred.rawId);
  const all=_lockAll();
  // rpId the credential was made under: unlock must ask for the same one (related origins).
  const rpId=srv&&srv.rpId?srv.rpId:(typeof location!=='undefined'&&location.hostname)||'';
  all[session.uid]=rpId?{id,u:session.u,at:Date.now(),rpId}:{id,u:session.u,at:Date.now()};
  _authStore(_LOCK_KEY,JSON.stringify(all));
  // 2. Register the public key so the login screen can use it.
  const r=cred.response||{};
  const pk=typeof r.getPublicKey==='function'?r.getPublicKey():null;
  const alg=typeof r.getPublicKeyAlgorithm==='function'?r.getPublicKeyAlgorithm():null;
  const ad=typeof r.getAuthenticatorData==='function'?r.getAuthenticatorData():null;
  if(srv&&pk&&ad&&alg!=null){
    try{
      await _passkeyCall({action:'register',idToken,challengeId:srv.challengeId,label:(navigator.userAgent||'').slice(0,80),
        credential:{id,alg,publicKey:_b64u(pk),authenticatorData:_b64u(ad),clientDataJSON:_b64u(r.clientDataJSON)}});
      _passkeySave(session.u,{id,name:session.name||session.u,at:Date.now()});
      _passkeyErrSave(session.u,null);_fpDeclineSave(session.u,false);
      try{_loginPaintFinger();}catch(_){}
      showToast('Fingerprint is on: sign in with it, and it locks the app on this phone.');
      return true;
    }catch(e){srvErr=e&&e.message||String(e);}
  }else if(srv&&!srvErr){srvErr='this browser cannot hand over the key';}
  if(!srv&&!srvErr)srvErr='not signed in to the server';
  _passkeyErrSave(session.u,srvErr||'unknown error');
  showToast('Fingerprint lock is on. Fingerprint SIGN-IN could not be set up'+(srvErr?': '+srvErr:'')+'.',true);
  return true;
};
window.lockDisable=function(opts){
  if(!session)return;
  if(window.aaBlock&&window.aaBlock())return;
  _passkeyErrSave(session.u,null);
  const all=_lockAll();delete all[session.uid];
  _authStore(_LOCK_KEY,JSON.stringify(all));
  const pk=passkeyFor(session.u);
  _passkeySave(session.u,null);
  if(pk&&auth&&auth.currentUser){
    auth.currentUser.getIdToken().then(t=>_passkeyCall({action:'remove',idToken:t,id:pk.id})).catch(()=>{});
  }
  try{_loginPaintFinger();window.loginBioSync();}catch(_){}
  if(!(opts&&opts.quiet))showToast('Fingerprint is off for this phone.');
};

// ── The login screen: sign in with the fingerprint ──
// The passkey ceremony, shared by the sign-in below and the owner's "Confirm it's you" sheet (js/actas.js):
// a challenge from the server, the phone's fingerprint check, and the server's verdict {token,email}. It signs
// nobody in; the caller does that with signInWithCustomToken. `onStage(label)` is told what the person is waiting for.
async function _loginPasskeyAssert(rec,discoverable,onStage){
  const say=typeof onStage==='function'?onStage:()=>{};
  const opt=await _passkeyCall({action:'login-options'});
  say(discoverable?'Waiting for your passkey…':'Waiting for your fingerprint…');
  const pk={challenge:_b64uDec(opt.challenge),rpId:opt.rpId,userVerification:'required',timeout:120000};
  if(rec)pk.allowCredentials=[{type:'public-key',id:_b64uDec(rec.id),transports:['internal','hybrid']}];
  const a=await navigator.credentials.get({publicKey:pk});
  if(!a||!a.response)throw new Error('no answer from the phone');
  say('Signing you in…');
  return _passkeyCall({action:'login',challengeId:opt.challengeId,assertion:{
    id:_b64u(a.rawId),clientDataJSON:_b64u(a.response.clientDataJSON),
    authenticatorData:_b64u(a.response.authenticatorData),signature:_b64u(a.response.signature)}});
}
window.loginWithFingerprint=async function(pick,opts){
  const auto=!!(opts&&opts.auto);
  const uEl=document.getElementById('l-user');
  const typed=typeof pick==='string'&&pick?pick:(uEl?uEl.value.trim().toLowerCase():'');
  const all=_passkeyAll();
  const u=typed?typed:(passkeyFor(_authRead('groovy_remembered_user'))?_authRead('groovy_remembered_user'):Object.keys(all)[0]);
  const rec=passkeyFor(u);
  // No key on THIS device. On a computer that is normal — the key lives on
  // the phone — so ask for ANY passkey this site has: Chrome/Edge/Safari
  // then offer a key synced to the browser's account, or "use a phone"
  // (a QR code the phone scans, then the phone asks for the fingerprint).
  // The server finds the person from the key itself, so nothing about who
  // is signing in needs to be known here.
  const discoverable=!rec&&_loginIsDesktop();
  if(!rec&&!discoverable){showToast('Fingerprint sign-in is not set up on this phone. Sign in with your password once and the phone will ask to set it up.',true);return;}
  const btn=document.getElementById('login-finger');
  if(btn){btn.disabled=true;btn.classList.add('busy');}
  loginInProgress=true;
  try{
    const res=await _loginPasskeyAssert(rec,discoverable,label=>_loginSetBusy(true,label));
    if(typeof setPersistence==='function'&&typeof browserLocalPersistence!=='undefined'){
      try{await setPersistence(auth,await _authKeepIn());}catch(_){}
    }
    const c=await signInWithCustomToken(auth,res.token);
    const email=String((c.user&&c.user.email)||res.email||'').toLowerCase();
    const def=USER_DEFS.find(x=>String(x.email||'').toLowerCase()===email);
    if(!def){await signOut(auth);throw new Error('this account is not set up in Groovy Ops');}
    session=_gvSessionFrom(def,c.user.uid);
    _gvTakeRoles(session,c.user);
    _authStore('groovy-keep-signed-in','1');_authStore('groovy_remembered_user',def.u);
    window._loginRememberAccount(def.u,def.name);
    loginInProgress=false;
    if(btn){btn.classList.remove('busy');btn.classList.add('ok');}
    _loginSetBusy(true,'Signed in');
    setTimeout(()=>_loginLeave(()=>startApp()),260);   // let the fill be SEEN
    logActivity('Login',`${def.name} signed in with fingerprint`);
  }catch(e){
    loginInProgress=false;
    if(btn){btn.disabled=false;btn.classList.remove('busy');btn.classList.remove('ok');}
    _loginSetBusy(false);
    if(e&&e.status===404){_passkeySave(u,null);_loginPaintFinger();}
    if(auto&&e&&e.name==='NotAllowedError')return;   // dismissed, or no tap yet: the button is right there
    showToast(e&&e.name==='NotAllowedError'?'Fingerprint not checked. Try again, or use your password.':'Fingerprint sign-in failed: '+(e&&e.message||e),true);
  }
};
// A computer: a mouse and a wide screen. Where the fingerprint key usually
// is NOT (it lives on the phone that made it).
function _loginIsDesktop(){
  try{return!!(window.matchMedia&&window.matchMedia('(min-width:561px) and (hover:hover) and (pointer:fine)').matches);}catch(_){return false;}
}
// The username in the field decides: a phone shared by five people shows
// the fingerprint button only for the person whose key it holds, and the
// password form for everyone else (it used to follow ANY key on the
// phone). An empty field falls back to any key here.
function _loginTypedUser(){const e=document.getElementById('l-user');return e?e.value.trim().toLowerCase():'';}
function _loginPaintFinger(){
  const b=document.getElementById('login-finger');
  const typed=_loginTypedUser();
  const any=(typed?!!passkeyFor(typed):Object.keys(_passkeyAll()).length>0)&&_lockSupported();
  const desk=!any&&_loginIsDesktop()&&_lockSupported();
  if(b){
    b.hidden=!(any||desk);
    b.dataset.label=any?'Sign in with fingerprint':'Sign in with a passkey';
    const sp=b.querySelector('span');if(sp)sp.textContent=b.dataset.label;
    b.title=desk?'Use the fingerprint key on your phone (scan a QR code) or one saved in this browser':'';
  }
}
// Typing or picking a username repaints both.
(function(){
  try{
    const e=document.getElementById('l-user');
    if(e)e.addEventListener('input',()=>{try{_loginPaintFinger();window.loginBioSync();}catch(_){}});
  }catch(_){}
})();
// The key inside the password field: ask the phone's password manager for
// the password it saved, then sign in — one tap. Chrome can require the
// fingerprint before it hands it over (its own setting).
// ── Accounts on this phone: our own "Choose an account" sheet ──
// Afnan, 27 Sept, recording 3: the key opened CHROME's "Sign in as" list —
// full-screen, and blank grey avatars for everyone whose password Chrome
// had saved on its own. That window belongs to Chrome: a site cannot size,
// style or add pictures to it. So the key opens OUR sheet instead: half
// height, one row per account used on this phone, with the profile picture.
//   • The list is who has signed in HERE with Remember me (recorded on each
//     sign-in) — Chrome's own list cannot be read by any site.
//   • Pictures cannot be fetched before sign-in (profiles need a signed-in
//     reader), so they are cached on this device: after any sign-in the
//     profile module refreshes the photo of every account on this list from
//     the team directory (_profileCacheAccountPhotos).
//   • A row with a fingerprint key on this phone signs straight in; any other
//     row fills the username and puts the cursor in the password, where the
//     phone's password manager offers that account's saved password.
//   • Chrome's full list is still one tap away ("All saved passwords").
const _ACCTS_KEY='groovy-accounts';
function _loginAccounts(){try{return JSON.parse(_authRead(_ACCTS_KEY)||'{}')||{};}catch(_){return{};}}
function _loginPhotoOk(u){return/^https:\/\/res\.cloudinary\.com\/[^\s"'<>]+$/.test(String(u||''));}
// photo: a URL to set, null to clear, undefined to keep. `refresh` = a
// directory update, not a sign-in, so the list order (most recent sign-in
// first) is not disturbed.
window._loginRememberAccount=function(u,name,photo,refresh){
  if(!u||!USER_DEFS.some(x=>x.u===u))return;
  const all=_loginAccounts();const prev=all[u];
  if(refresh&&!prev)return;           // a refresh never ADDS someone to this phone's list
  const p=prev||{};
  all[u]={name:String(name||p.name||u).slice(0,60),photo:_loginPhotoOk(photo)?photo:(photo===null?'':p.photo||''),at:refresh?(p.at||0):Date.now()};
  _authStore(_ACCTS_KEY,JSON.stringify(all));
  try{_loginPaintKey();}catch(_){}
};
window._loginAccountsKnown=function(){return Object.keys(_loginAccounts());};
window.loginForgetAccount=function(u){
  const all=_loginAccounts();delete all[u];_authStore(_ACCTS_KEY,JSON.stringify(all));
  _loginRenderAccounts();_loginPaintKey();
  if(!Object.keys(all).length)_loginSheet(document.getElementById('login-accounts'),false);
};
function _loginAccountRows(){
  const all=_loginAccounts(),first=_authRead('groovy_remembered_user');
  return Object.keys(all).filter(u=>USER_DEFS.some(x=>x.u===u))
    .map(u=>Object.assign({u},all[u]))
    .sort((a,b)=>(b.u===first)-(a.u===first)||(b.at||0)-(a.at||0));
}
function _loginAvatarEl(r){
  const wrap=document.createElement('span');wrap.className='login-acct-av';
  const ini=document.createElement('span');ini.className='login-acct-ini';
  ini.textContent=String(r.name||r.u).trim().split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase();
  wrap.appendChild(ini);
  if(_loginPhotoOk(r.photo)){
    const img=document.createElement('img');img.alt='';img.loading='lazy';img.decoding='async';
    img.src=typeof _profAvatarUrl==='function'?_profAvatarUrl(r.photo,64):r.photo;
    img.onerror=()=>img.remove();
    wrap.appendChild(img);
  }
  return wrap;
}
function _loginRenderAccounts(){
  const list=document.getElementById('login-acct-list');if(!list)return;
  list.textContent='';
  let shown=_loginAccountRows();
  if(typeof window.aaOnlyOwners==='function'){try{shown=window.aaOnlyOwners(shown);}catch(_){}}   // a device with an owner saved lists only the owner's own account(s) (js/actas.js)
  shown.forEach(r=>{
    const row=document.createElement('button');row.type='button';row.className='login-acct';
    row.appendChild(_loginAvatarEl(r));
    const t=document.createElement('span');t.className='login-acct-t';
    const n=document.createElement('span');n.className='login-acct-n';n.textContent=r.name||r.u;
    const h=document.createElement('span');h.className='login-acct-h';h.textContent='@'+r.u;
    t.appendChild(n);t.appendChild(h);row.appendChild(t);
    if(passkeyFor(r.u)&&_lockSupported()){
      const b=document.createElement('span');b.className='login-acct-fp';b.title='Fingerprint sign-in';
      b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M6.5 5.5A8 8 0 0120 12v1.5"/><path d="M4 9.5A8 8 0 004 13c0 2 .5 3.6 1.3 5"/><path d="M8.3 20.3A11 11 0 017 13a5 5 0 0110 0v1"/><path d="M12 13c0 3.2.9 5.8 2.4 7.8"/><path d="M9.6 9.2A3 3 0 0115 11"/></svg>';
      row.appendChild(b);
    }
    row.onclick=()=>window.loginPickAccount(r.u);
    list.appendChild(row);
  });
  if(typeof window.aaRenderEntry==='function'){try{window.aaRenderEntry(list);}catch(_){}}   // owners only: "Sign in as an employee"
  const all=document.getElementById('login-acct-all');
  if(all)all.hidden=!(typeof window.PasswordCredential==='function'&&navigator.credentials&&navigator.credentials.get);
}
window.loginPickAccount=function(u){
  const sheet=document.getElementById('login-accounts');
  const uEl=document.getElementById('l-user'),pEl=document.getElementById('l-pass');
  if(uEl)uEl.value=u;if(pEl)pEl.value='';
  _loginSheet(sheet,false);
  try{_loginPaintFinger();window.loginBioSync();}catch(_){}
  if(passkeyFor(u)&&_lockSupported()){setTimeout(()=>window.loginWithFingerprint(u),200);return;}
  setTimeout(()=>{if(pEl)pEl.focus();},260);
};
window.loginOpenAccounts=function(){
  if(!_loginAccountRows().length){window.loginFillSaved();return;}
  _loginRenderAccounts();
  _loginSheet(document.getElementById('login-accounts'),true);
};
window.loginCloseAccounts=function(){_loginSheet(document.getElementById('login-accounts'),false);};
window.loginOtherAccount=function(){
  _loginSheet(document.getElementById('login-accounts'),false);
  const uEl=document.getElementById('l-user'),pEl=document.getElementById('l-pass');
  if(uEl)uEl.value='';if(pEl)pEl.value='';
  setTimeout(()=>{if(uEl)uEl.focus();},260);
};
window.loginAllSaved=function(){
  _loginSheet(document.getElementById('login-accounts'),false);
  setTimeout(()=>window.loginFillSaved(),200);
};
function _loginPaintKey(){
  const k=document.getElementById('pass-fill-btn');if(!k)return;
  const chrome=typeof window.PasswordCredential==='function'&&!!(navigator.credentials&&navigator.credentials.get);
  k.hidden=!(chrome||_loginAccountRows().length);
}
window.loginFillSaved=async function(){
  try{
    const t0=Date.now();
    const c=await navigator.credentials.get({password:true,mediation:'required'});
    if(!c||!c.password){
      // Closing the list is not an error. But an answer that comes back at once means the browser had nothing to show
      // (a new phone, a new address, a deploy preview: no saved account here yet) and the key looked dead.
      if(Date.now()-t0<900)showToast('No saved accounts on this device yet. Sign in once with Remember me ticked and it will be listed here.',true);
      return;
    }
    const uEl=document.getElementById('l-user'),pEl=document.getElementById('l-pass');
    if(uEl)uEl.value=c.id||'';if(pEl)pEl.value=c.password;
    window.doLogin();
  }catch(e){showToast('Could not read a saved password: '+(e&&e.message||e),true);}
};
(function(){
  try{
    _loginPaintKey();
    _loginPaintFinger();
  }catch(_){}
})();

let _lockPending=null;   // what to run once unlocked (the cold-start startApp)
let _lockShowing=false;
let _lockHiddenAt=0;
// "Use password instead" is signing this person out: the lock stays on
// screen, and nothing unlocks it, until the reload (V1, 29 Sept 2026).
let _lockLeaving=false;
function _lockShow(def,onUnlock){
  _lockPending=onUnlock||null;
  _lockShowing=true;
  const scr=document.getElementById('scr-lock');
  if(!scr){_lockDone(false);return;}   // an old cached index.html: never strand anyone
  const n=document.getElementById('lock-name');
  if(n)n.textContent=((def&&def.name)||'').split(' ')[0]+'.';
  const m=document.getElementById('lock-msg');if(m)m.textContent='';
  scr.hidden=false;
  document.documentElement.classList.add('app-locked');
  // Try once without a tap; Safari needs a user gesture and will refuse,
  // which is fine — the button is right there.
  setTimeout(()=>{if(_lockShowing)window.lockUnlock(true);},250);
}
// `verified` is TRUE only when a fingerprint (face, PIN) was really checked
// just now. The app lock's own callback ignores it — a lock whose record is
// gone has nothing to guard and must never strand anyone — but Master
// Accounts' unlock (js/master-accounts.js, V9) opens the books on true
// alone: "nothing to guard" is not a fingerprint.
function _lockDone(verified){
  _lockShowing=false;
  const scr=document.getElementById('scr-lock');
  if(scr)scr.hidden=true;
  document.documentElement.classList.remove('app-locked');
  const f=_lockPending;_lockPending=null;
  if(f)f(verified===true);
}
let _lockBusy=false;
window.lockUnlock=async function(auto){
  if(!_lockShowing||_lockBusy||_lockLeaving)return;
  const uid=(session&&session.uid)||(auth&&auth.currentUser&&auth.currentUser.uid);
  const rec=_lockFor(uid);
  const m=document.getElementById('lock-msg');
  if(!rec||!_lockSupported()){_lockDone(false);return;}   // lock record gone: nothing to guard
  _lockBusy=true;
  try{
    const lpk={
      challenge:_lockRandom(32),
      allowCredentials:[{type:'public-key',id:_b64uDec(rec.id),transports:['internal']}],
      userVerification:'required',timeout:60000
    };
    if(rec.rpId)lpk.rpId=rec.rpId;   // old records (no field) keep the page-host default
    const res=await navigator.credentials.get({publicKey:lpk});
    if(res&&res.response&&_lockUserVerified(res.response.authenticatorData)){_lockDone(true);return;}
    if(m)m.textContent='Your fingerprint was not checked. Try again.';
  }catch(e){
    if(m&&!auto)m.textContent=e&&e.name==='NotAllowedError'
      ?'Not unlocked. Tap the fingerprint to try again.'
      :'This phone could not check your fingerprint. Use your password instead.';
  }finally{_lockBusy=false;}
};
// "Use password instead" SIGNS OUT, whatever happens to the books (V1,
// 29 Sept 2026). It used to take the lock down FIRST and, when the books
// could not come off the device ("stay"), reload WITHOUT signing out —
// and a same-tab reload is not a cold open, so the lock was never asked
// for again: whoever held the phone was in the app as its owner. Now:
// - the lock stays up (nothing unlocks it) until the books are dealt with;
// - `u` goes from sessionStorage FIRST, so any reload from here is cold
//   and the lock is asked for again;
// - every answer signs out: "stay" and "failed" say the copy stayed, the
//   way "kept" does (js/master-accounts.js phrases it for `leaving`).
window.lockUsePassword=function(){return _authLeave(async()=>{
  _lockLeaving=true;_lockPending=null;
  try{sessionStorage.removeItem('u');}catch(_){}
  const msg=document.getElementById('lock-msg');if(msg)msg.textContent='Signing out…';
  const u=(session&&session.u)||'';
  if(typeof window.maBooksOffDevice==='function'){try{await window.maBooksOffDevice({leaving:true});}catch(_){}}
  if(typeof window.stkmOffDevice==='function'){try{await window.stkmOffDevice();}catch(_){}}   // Money's unsent costs: sent if the database answers, then off this device
  _authSiStart();_authSiTell();await _authSiClear();   // Inventory Intel's saved copy (bounded, never blocks)
  try{await signOut(auth);}catch(_){}
  session=null;
  try{sessionStorage.clear();sessionStorage.setItem('gv-no-auto-fp','1');}catch(_){}
  if(u)_authStore('groovy_remembered_user',u);
  location.reload();
});};
// Coming back after a while in the background locks again — the banking
// app rule. A reload in the same tab does not (sessionStorage says so).
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){_lockHiddenAt=Date.now();return;}
  if(!session||_lockShowing||!lockEnabledFor(session.uid))return;
  if(_lockHiddenAt&&Date.now()-_lockHiddenAt>=_LOCK_AFTER_MS)_lockShow(session,null);
});
// The login screen's fingerprint row: visible only where the phone can
// check a fingerprint, and only while Remember me is ticked.
// The fingerprint row must not POP IN after the page has drawn (the
// recording showed it shoving the form up). The last answer this phone gave
// is remembered and applied synchronously; the async check only corrects it.
let _lockCapable=_authRead('groovy-bio-capable')==='1';
// The tick box is gone; the name stays because the Remember-me box and
// older cached markup still call it. It repaints the fingerprint button.
window.loginBioSync=function(){try{_loginPaintFinger();}catch(_){}};
// Said no to the phone's fingerprint dialog: not asked again on every
// sign-in. Per username, this phone. Profile → Turn on clears it.
const _FP_DECLINED_KEY='groovy-fp-declined';
function _fpDeclined(u){try{return!!(JSON.parse(_authRead(_FP_DECLINED_KEY)||'{}')||{})[u];}catch(_){return false;}}
function _fpDeclineSave(u,on){
  let a={};try{a=JSON.parse(_authRead(_FP_DECLINED_KEY)||'{}')||{};}catch(_){}
  if(on)a[u]=Date.now();else delete a[u];
  _authStore(_FP_DECLINED_KEY,Object.keys(a).length?JSON.stringify(a):null);
}
// The whole rule for "set it up now", pure apart from what this phone knows.
function _fpShouldSetUp(u,keep){
  return!!(keep&&u&&_lockCapable&&!passkeyFor(u)&&!_fpDeclined(u));
}
// The login screen came up (not a kept session). If the account in the
// field has a key on this phone, ask for the fingerprint straight away —
// the banking-app rule. Once per page load, never right after a deliberate
// sign-out or "Use password instead", never on a computer (the key is on
// the phone). If the browser wants a tap first it refuses quietly and the
// button is there.
let _loginAutoDone=false;
function _loginAutoFinger(){
  if(_loginAutoDone)return;_loginAutoDone=true;
  let no=false;try{no=sessionStorage.getItem('gv-no-auto-fp')==='1';sessionStorage.removeItem('gv-no-auto-fp');}catch(_){}
  if(no||_loginIsDesktop()||!_lockSupported())return;
  const u=_loginTypedUser();
  if(!u||!passkeyFor(u))return;
  setTimeout(()=>{if(!session&&!(typeof loginInProgress!=='undefined'&&loginInProgress)&&_loginTypedUser()===u)window.loginWithFingerprint(u,{auto:true});},450);
}
(function(){
  try{
    window.loginBioSync();
    lockAvailable().then(ok=>{_lockCapable=!!ok;_authStore('groovy-bio-capable',ok?'1':'0');window.loginBioSync();}).catch(()=>{});
  }catch(_){}
})();
function _lockClear(uid){
  const all=_lockAll();delete all[uid];_authStore(_LOCK_KEY,JSON.stringify(all));
}
// Straight after a sign-in with the box ticked. Chrome on Android asks for
// the fingerprint here; Safari refuses WebAuthn outside a tap, and the
// sign-in's tap has gone stale by the time Firebase answers. A refusal
// that comes back almost at once (no dialog was ever shown) therefore
// falls back to the offer card, whose own button IS a tap. A refusal after
// a second or more is the person cancelling the dialog, and is left alone.
async function _lockEnableAfterLogin(){
  const t0=Date.now();
  const ok=await window.lockEnable({quietCancel:true});
  if(!ok&&_lockLastErr==='NotAllowedError'){
    if(Date.now()-t0<1000)_lockMaybeOffer(true);
    else if(session)_fpDeclineSave(session.u,true);
  }
}
// The offer card. Recorded as offered only once the person ANSWERS it — the
// first cut marked it when shown, so a card that went unseen was never
// shown again.
async function _lockMaybeOffer(force){
  if(!session||(lockEnabledFor(session.uid)&&passkeyFor(session.u)))return;
  let offered={};try{offered=JSON.parse(_authRead(_LOCK_OFFERED_KEY)||'{}')||{};}catch(_){}
  if(offered[session.uid]&&!force)return;
  if(!(await lockAvailable()))return;
  const mark=()=>{offered[session.uid]=Date.now();_authStore(_LOCK_OFFERED_KEY,JSON.stringify(offered));};
  if(document.getElementById('lock-offer'))return;
  const d=document.createElement('div');
  d.id='lock-offer';d.className='lock-offer';
  d.innerHTML='<div class="lock-offer-t">Unlock with your fingerprint?</div>'
    +'<div class="lock-offer-s">You stay signed in on this phone. The app asks for your fingerprint, face or phone PIN when you open it. Change it any time in Profile.</div>'
    +'<div class="lock-offer-b"><button type="button" class="lock-offer-ghost" id="lock-offer-no">Not now</button><button type="button" class="btn-sm" id="lock-offer-yes">Turn on</button></div>';
  document.body.appendChild(d);
  d.querySelector('#lock-offer-no').onclick=()=>{mark();_fpDeclineSave(session.u,true);d.remove();};
  d.querySelector('#lock-offer-yes').onclick=async()=>{mark();d.remove();await window.lockEnable();};
}

// ══════════════════════════════════════════
// STORE — RENDER FUNCTIONS
// ══════════════════════════════════════════

// Sign-up switch: a direct #signup / #activate lands on the "not open yet" note; the status request itself is made by
// authSignupOnLoginShown() when the login screen is displayed (not at load).
(function(){
  if(typeof document==='undefined')return;
  try{const h=String(location.hash||'');if(h==='#signup'||h==='#activate')window.authShowScreen(h.slice(1));}catch(_){}
})();
