/* ─────────────────────────────────────────────────────────────────────────
   Login, "Remember me" and the fingerprint app lock — js/auth.js

   The three rules the section in js/auth.js holds, each asserted here:
   1. The app never stores a password (only the phone's password manager
      is offered it, and only when Remember me is ticked).
   2. Remember me means STAY SIGNED IN — the restore decision reads the
      signed-in email and the person's choice, not one tab's
      sessionStorage (which a phone clears whenever the app is closed).
   3. The lock opens only on a VERIFIED user (fingerprint/face/PIN), never
      on mere presence, and never strands anyone.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const {loadApp,suite}=require('./harness');

const DEFS=[
  {u:'afnan',name:'Afnan',email:'afnan@groovy.op',role:'owner',title:'Co-Founder'},
  {u:'ammar',name:'Ammar',email:'ammar@groovy.op',role:'owner',title:'Co-Founder'},
  {u:'uzaib',name:'Uzaib',email:'uzaib@groovy.op',role:'viewer',title:'Supervisor'}
];

function memStore(init){
  const m=Object.assign({},init||{});
  return{m,getItem:k=>Object.prototype.hasOwnProperty.call(m,k)?m[k]:null,
    setItem:(k,v)=>{m[k]=String(v);},removeItem:k=>{delete m[k];},clear:()=>{for(const k in m)delete m[k];}};
}

function boot(extra){
  const ls=memStore(extra&&extra.ls);
  const rec={persist:[],stored:[],signIns:[],started:0,creates:[],gets:[]};
  const getResult={v:null};
  const app=loadApp({files:['js/auth.js'],USER_DEFS:DEFS,globals:Object.assign({
    localStorage:ls,
    sessionStorage:memStore(),
    btoa:s=>Buffer.from(s,'binary').toString('base64'),
    atob:s=>Buffer.from(s,'base64').toString('binary'),
    crypto:{getRandomValues:a=>{for(let i=0;i<a.length;i++)a[i]=i;return a;}},
    Uint8Array,Buffer,
    setPersistence:async(a,p)=>{rec.persist.push(p);},
    browserLocalPersistence:'LOCAL',browserSessionPersistence:'SESSION',
    signInWithEmailAndPassword:async(a,email,p)=>{rec.signIns.push(email);return{user:{uid:'uid-'+email.split('@')[0]}};},
    signOut:async()=>{},
    navigator:{credentials:{
      store:async c=>{rec.stored.push(c);},
      create:async o=>{rec.creates.push(o);return{rawId:new Uint8Array([1,2,3,250]).buffer};},
      get:async o=>{rec.gets.push(o);return getResult.v;}
    }},
    window:{PasswordCredential:function(d){Object.assign(this,d);},
      PublicKeyCredential:{isUserVerifyingPlatformAuthenticatorAvailable:async()=>true},
      isSecureContext:true,addEventListener(){},matchMedia:()=>({matches:false})}
  },(extra&&extra.globals)||{})});
  app.run('session=null;startApp=function(){__started++};var __started=0;');
  return{app,ls,rec,getResult,run:app.run};
}

module.exports=async function(){
  const s=suite('login');

  // ── the restore decision ──────────────────────────────────────────────
  {
    const {run}=boot();
    const D=(email,tab,flag,rem)=>run(`JSON.stringify(_authRestoreDecision({email:${JSON.stringify(email)}},${JSON.stringify(tab)},${JSON.stringify(flag)},${JSON.stringify(rem)}))`);
    const d=x=>JSON.parse(x);
    s.section('Remember me keeps a phone signed in (it used to need one tab\'s sessionStorage)');
    let r=d(D('afnan@groovy.op',null,'1',null));
    s.eq('a fresh app open with Remember me restores the account',r.allow,true);
    s.eq('… found by EMAIL, not by the tab',r.def&&r.def.u,'afnan');
    s.eq('… and it is a cold open, where the lock applies',r.cold,true);
    s.eq('Remember me unticked: a fresh open does not restore',d(D('afnan@groovy.op',null,'0',null)).allow,false);
    s.eq('a reload in the same tab always restores, whatever the box said',d(D('afnan@groovy.op','afnan','0',null)).allow,true);
    s.eq('… and a reload is not a cold open (no lock on every refresh)',d(D('afnan@groovy.op','afnan','0',null)).cold,false);
    s.eq('email matching ignores case',d(D('Ammar@Groovy.OP',null,'1',null)).def.u,'ammar');
    s.eq('an unknown email is never let in',d(D('stranger@x.com',null,'1',null)).allow,false);
    s.section('sessions signed in on the OLD build (no flag stored)');
    s.eq('kept when the old build remembered this username',d(D('uzaib@groovy.op',null,null,'uzaib')).allow,true);
    s.eq('not kept when it remembered someone else',d(D('uzaib@groovy.op',null,null,'afnan')).allow,false);
    s.eq('not kept when it remembered nobody',d(D('uzaib@groovy.op',null,null,null)).allow,false);
  }

  // ── signing in ────────────────────────────────────────────────────────
  for(const keep of [true,false]){
    const {app,ls,rec,run}=boot({ls:{groovy_remembered_user:'ammar'}});
    app.el('l-user').value='Afnan ';app.el('l-pass').value='Zs3cret-PASS-9x!';
    app.el('l-remember').checked=keep;
    await run('window.doLogin()');
    s.section('sign in with Remember me '+(keep?'TICKED':'UNTICKED'));
    s.eq('signed in as the account\'s email',rec.signIns[0],'afnan@groovy.op');
    s.eq('persistence set to '+(keep?'LOCAL (survives closing the app)':'SESSION (ends with the tab)'),rec.persist[0],keep?'LOCAL':'SESSION');
    s.eq('the choice is recorded for the next open',ls.m['groovy-keep-signed-in'],keep?'1':'0');
    s.eq('remembered username',ls.m.groovy_remembered_user||null,keep?'afnan':null);
    s.eq(keep?'the phone\'s password manager is OFFERED the password':'nothing is offered to a password manager on a shared device',rec.stored.length,keep?1:0);
    if(keep)s.eq('… under the username, which is what the login field takes',rec.stored[0]&&rec.stored[0].id,'afnan');
    s.ok('the password is NOWHERE in app storage',!JSON.stringify(ls.m).includes('Zs3cret-PASS-9x!'));
    s.eq('the app does NOT cut straight in: the login fades first',run('__started'),0);
    await new Promise(r=>setTimeout(r,560));
    s.eq('the app started, after the fade',run('__started'),1);
  }

  // ── a second tab must not take the sign-in away ───────────────────────
  {
    s.section('a kept sign-in lives where getAuth() looks first');
    const idb=ok=>({open:()=>{const r={result:{close(){}}};setTimeout(()=>ok?r.onsuccess():r.onerror(),1);return r;},deleteDatabase(){}});
    const at=async g=>boot({globals:g}).run('_authKeepIn()');
    s.eq('IndexedDB when it opens',await at({indexedDBLocalPersistence:'IDB',indexedDB:idb(true)}),'IDB');
    s.eq('localStorage when it does not',await at({indexedDBLocalPersistence:'IDB',indexedDB:idb(false)}),'LOCAL');
    s.eq('localStorage when there is none',await at({indexedDBLocalPersistence:'IDB'}),'LOCAL');
    const src=require('fs').readFileSync(require('path').join(__dirname,'..','js','auth.js'),'utf8');
    s.ok('no sign-in keeps itself in localStorage directly',!/setPersistence\([^\n]*browserLocalPersistence/.test(src));
    s.section('the sign-in ends while the app is open');
    const gone=async(user,more)=>{const B=boot({globals:{auth:{currentUser:user}}});
      B.run(`session={u:'afnan',uid:'uid-afnan'};var loginInProgress=false,__bars=0;{const g=document.getElementById;document.getElementById=id=>id==='auth-gone'?null:g.call(document,id);const c=document.createElement;document.createElement=t=>{const e=c.call(document,t);e.append=()=>{};return e;};document.body={appendChild(e){if(e.id==='auth-gone')__bars++;}};}${more||''};_authGone()`);
      await new Promise(r=>setTimeout(r,1600));return B.run('__bars');};
    s.eq('it says so',await gone(null),1);
    s.eq('also when another person signed in',await gone({uid:'uid-x'}),1);
    s.eq('not while it is still there',await gone({uid:'uid-afnan'}),0);
    s.eq('not during an ordinary sign-out',await gone(null,'window.__gvSignOutStarted=true'),0);
  }

  // ── the user-verified flag ────────────────────────────────────────────
  {
    const {run}=boot();
    const ad=flags=>`(function(){var a=new Uint8Array(37);a[32]=${flags};return a.buffer})()`;
    s.section('the lock opens on a VERIFIED user, never on mere presence');
    s.eq('UP+UV (fingerprint checked) opens',run(`_lockUserVerified(${ad(0x05)})`),true);
    s.eq('UP only (a tap) does not',run(`_lockUserVerified(${ad(0x01)})`),false);
    s.eq('short / garbage data does not',run(`_lockUserVerified(new Uint8Array(10).buffer)`),false);
    s.eq('nothing does not',run(`_lockUserVerified(null)`),false);
  }

  // ── turning the lock on, and unlocking ────────────────────────────────
  {
    const {run,ls,rec,getResult}=boot();
    run(`session={u:'afnan',name:'Afnan',uid:'uid-afnan'}`);
    s.section('turning the lock on');
    s.eq('off before',run(`lockEnabledFor('uid-afnan')`),false);
    s.eq('enable resolves true',await run('window.lockEnable()'),true);
    const o=rec.creates[0]&&rec.creates[0].publicKey;
    s.eq('asks for the PHONE\'S own authenticator',o&&o.authenticatorSelection.authenticatorAttachment,'platform');
    s.eq('… with the user VERIFIED (fingerprint/face/PIN)',o&&o.authenticatorSelection.userVerification,'required');
    s.eq('on for this person on this device',run(`lockEnabledFor('uid-afnan')`),true);
    s.eq('… and not for anyone else',run(`lockEnabledFor('uid-ammar')`),false);
    s.ok('nothing but a credential id is stored',!/pass/i.test(ls.m['groovy-applock']||''));

    s.section('unlocking');
    run('var __unlocked=0;_lockShow(session,function(){__unlocked++})');
    const ad=f=>{const a=new Uint8Array(37);a[32]=f;return a.buffer;};
    getResult.v={response:{authenticatorData:ad(0x01)}};
    await run('window.lockUnlock()');
    s.eq('presence without verification stays locked',run('__unlocked'),0);
    s.ok('… and says why',/not checked/i.test(run(`document.getElementById('lock-msg').textContent`)));
    const lastGet=rec.gets[rec.gets.length-1].publicKey;
    s.eq('the unlock asks for THIS phone\'s credential only',lastGet.allowCredentials.length,1);
    s.eq('… verified',lastGet.userVerification,'required');
    s.eq('a record without rpId (old / no server) unlocks with no rpId override',lastGet.rpId,undefined);
    run(`(function(){var a=_lockAll();a['uid-afnan'].rpId='groovyoperations.netlify.app';_authStore(_LOCK_KEY,JSON.stringify(a))})()`);
    await run('window.lockUnlock()');
    s.eq('a record made under a fixed rpId unlocks with that rpId',rec.gets[rec.gets.length-1].publicKey.rpId,'groovyoperations.netlify.app');
    getResult.v={response:{authenticatorData:ad(0x05)}};
    await run('window.lockUnlock()');
    s.eq('a verified fingerprint opens the app, once',run('__unlocked'),1);
    await run('window.lockUnlock()');
    s.eq('a second tap after unlocking does nothing',run('__unlocked'),1);

    s.section('never stranded');
    run('window.lockDisable()');
    run('_lockShow(session,function(){__unlocked++})');
    await run('window.lockUnlock()');
    s.eq('a lock whose record is gone lets the person straight in',run('__unlocked'),2);
  }

  // ── the profile switch ────────────────────────────────────────────────
  {
    const {run}=boot({globals:{}});
    s.section('the Profile card says what the lock is');
    const app2=loadApp({files:['js/auth.js','js/profile.js'],USER_DEFS:DEFS,globals:{
      localStorage:memStore(),window:{PublicKeyCredential:{},isSecureContext:true,addEventListener(){},matchMedia:()=>({matches:false})},
      navigator:{credentials:{create(){},get(){}}}
    }});
    app2.run(`session={u:'afnan',name:'Afnan',uid:'uid-afnan',role:'owner'}`);
    const html=app2.run('_profileSecurityHTML()');
    s.ok('offers Turn on where the phone can do it',/lockEnable/.test(html)&&/Turn on/.test(html));
    s.ok('says the fingerprint never leaves the phone',/never leaves it/.test(html));
    const app3=loadApp({files:['js/auth.js','js/profile.js'],USER_DEFS:DEFS,globals:{localStorage:memStore()}});
    app3.run(`session={u:'afnan',name:'Afnan',uid:'uid-afnan',role:'owner'}`);
    const h3=app3.run('_profileSecurityHTML()');
    s.ok('a browser without WebAuthn is told, and offered no button',/cannot do a fingerprint lock/.test(h3)&&!/lockEnable/.test(h3));
    void run;
  }

  // ── the markup a password manager needs ───────────────────────────────
  {
    const html=require('fs').readFileSync(require('path').join(__dirname,'..','index.html'),'utf8');
    const login=html.slice(html.indexOf('<div id="scr-login"'),html.indexOf('<!-- ══ APP LOCK'));
    s.section('the login is a real form a password manager can save and fill');
    s.ok('a <form> that submits to doLogin',/<form[^>]*id="login-form"[^>]*onsubmit="[^"]*doLogin/.test(login));
    s.ok('username field: autocomplete=username',/id="l-user"[^>]*autocomplete="username"/.test(login));
    s.ok('password field: autocomplete=current-password',/id="l-pass"[^>]*autocomplete="current-password"/.test(login));
    s.ok('Sign in is the submit button',/<button type="submit"[^>]*id="login-btn"/.test(login));
    s.ok('the password field no longer calls doLogin on Enter itself (the form does — twice would sign in twice)',
      !/id="l-pass"[^>]*doLogin/.test(login));
    s.ok('the lock screen exists and starts hidden',/<div id="scr-lock" hidden>/.test(html));
    s.ok('setPersistence is bridged from the Auth SDK',/setPersistence,browserLocalPersistence,browserSessionPersistence,signInWithCustomToken\}from'https:\/\/www\.gstatic\.com\/firebasejs\/[^']+firebase-auth\.js'/.test(html)
      &&/\n\s*setPersistence,browserLocalPersistence,browserSessionPersistence,signInWithCustomToken,\n/.test(html));
  }

  // ── the fingerprint choice on the login screen ────────────────────────
  // Afnan signed in twice and never got the lock: it was only offered in a
  // card 1.5s after the app opened, and marked "offered" when SHOWN.
  // ── no tick box: the first password sign-in sets the fingerprint up ──
  for(const [capable,keep,pre,label] of [
    [true,true,'','capable phone, Remember me: the phone is asked straight away'],
    [true,false,'','Remember me unticked (a shared device): nothing is asked'],
    [false,true,'','the phone cannot check a fingerprint: nothing is asked'],
    [true,true,'key','a key already on this phone: not asked again'],
    [true,true,'declined','said no before: not asked on every sign-in'],
    [true,true,'lockonly','a lock left by a failed server half: asked again (recording 5)']]){
    const {app,rec,run}=boot(capable?undefined:{globals:{window:{PasswordCredential:function(d){Object.assign(this,d);},
      PublicKeyCredential:{isUserVerifyingPlatformAuthenticatorAvailable:async()=>false},
      isSecureContext:true,addEventListener(){},matchMedia:()=>({matches:false})}}});
    await new Promise(r=>setTimeout(r,5));
    if(pre==='key')run(`_authStore('groovy-passkey',JSON.stringify({afnan:{id:'AQIDBAUGBwgJCgsMDQ4PEA',name:'Afnan'}}))`);
    if(pre==='declined')run(`_fpDeclineSave('afnan',true)`);
    if(pre==='lockonly')run(`_authStore('groovy-applock',JSON.stringify({'uid-afnan':{id:'AQID',u:'afnan'}}))`);
    app.el('l-user').value='afnan';app.el('l-pass').value='Zq7!mRw2#xLp';
    app.el('l-remember').checked=keep;
    await run('window.doLogin()');
    await new Promise(r=>setTimeout(r,20));
    s.section('fingerprint after a password sign-in — '+label);
    const want=capable&&keep&&(pre===''||pre==='lockonly');
    s.eq(want?'the phone is asked once':'the phone is not asked',rec.creates.length,want?1:0);
  }
  {
    const {app,run}=boot();
    s.section('no tick box on the login screen');
    s.eq('the old "Unlock with fingerprint next time" row is gone',require('fs').readFileSync(require('path').join(__dirname,'..','index.html'),'utf8').includes('l-bio'),false);
    run(`session={u:'afnan',name:'Afnan',uid:'uid-afnan'};navigator.credentials.create=async function(){await new Promise(r=>setTimeout(r,1100));var e=new Error('x');e.name='NotAllowedError';throw e}`);
    await run('_lockEnableAfterLogin()');
    s.eq('cancelling the phone\'s dialog is remembered as a no',run(`_fpDeclined('afnan')`),true);
    void app;
  }
  // ── later: the login screen asks for the fingerprint itself ──
  for(const [flag,typed,label,want] of [
    ['', 'afnan','the account in the field has a key: the fingerprint is asked for straight away',1],
    ['1','afnan','right after a deliberate sign-out: not asked (maybe switching account)',0],
    ['', 'ammar','an account with no key here: the password form, nothing asked',0]]){
    const {app,run,rec}=boot();
    await new Promise(r=>setTimeout(r,5));
    run(`_authStore('groovy-passkey',JSON.stringify({afnan:{id:'AQIDBAUGBwgJCgsMDQ4PEA',name:'Afnan'}}))`);
    if(flag)run(`sessionStorage.setItem('gv-no-auto-fp','1')`);
    app.el('l-user').value=typed;
    run(`fetch=async function(){return{ok:true,status:200,json:async()=>({challengeId:'c',challenge:'AAAA',rpId:'x'})}}`);
    run('_loginAutoFinger();_loginAutoFinger()');
    await new Promise(r=>setTimeout(r,520));
    s.section('the login screen, later — '+label);
    s.eq(want?'the phone is asked once (not twice)':'the phone is not asked',rec.gets.length,want);
  }
  {
    const {app,run,ls}=boot();
    run(`session={u:'afnan',name:'Afnan',uid:'uid-afnan'}`);
    await run('_lockMaybeOffer(true)');
    s.section('the offer card is marked offered only when ANSWERED');
    s.eq('shown, not yet answered: not marked',ls.m['groovy-applock-offered']||null,null);
    void app;
  }
  {
    const {run}=boot();
    s.section('Safari refuses WebAuthn outside a tap: the card is the fallback');
    run(`session={u:'afnan',name:'Afnan',uid:'uid-afnan'};var __offer=0;_lockMaybeOffer=function(){__offer++};`);
    run(`navigator.credentials.create=async function(){var e=new Error('x');e.name='NotAllowedError';throw e}`);
    await run('_lockEnableAfterLogin()');
    s.eq('an instant refusal (no dialog was shown) falls back to the offer card',run('__offer'),1);
    run(`navigator.credentials.create=async function(){await new Promise(r=>setTimeout(r,1100));var e=new Error('x');e.name='NotAllowedError';throw e}`);
    await run('_lockEnableAfterLogin()');
    s.eq('a refusal after the dialog was up is the person cancelling: no card',run('__offer'),1);
  }

  // ── recording 5 (27 Sept): the fingerprint follows the TYPED account ─
  {
    const {app,run}=boot();
    await new Promise(r=>setTimeout(r,5));
    run(`_authStore('groovy-passkey',JSON.stringify({afnan:{id:'AQIDBAUGBwgJCgsMDQ4PEA',name:'Afnan'}}))`);
    s.section('recording 5: a shared phone — the fingerprint follows the TYPED username');
    app.el('l-user').value='ammar';run('_loginPaintFinger()');
    s.eq('no fingerprint button that would sign in as Afnan',app.el('login-finger').hidden,true);
    app.el('l-user').value='afnan';run('_loginPaintFinger()');
    s.eq('the key\'s owner gets the button',app.el('login-finger').hidden,false);
    run(`session={u:'afnan',name:'Afnan',uid:'uid-afnan'}`);
    await run('window.lockEnable()');
    s.ok('a server half that fails keeps WHY for Profile',run(`passkeyError('afnan')`).length>0);
    run(`window.lockDisable({quiet:true})`);
    s.eq('turning it off forgets the failure',run(`passkeyError('afnan')`),'');
    s.eq('… and the key',run(`passkeyFor('afnan')`),null);
  }

  // ── pull down to refresh ──────────────────────────────────────────────
  {
    const {app,run}=boot();
    s.section('pull to refresh: the rubber band');
    const d=x=>run(`_ptrDistance(${x})`);
    s.eq('no pull, no movement',d(0),0);
    s.ok('it follows the finger',d(50)>0&&d(100)>d(50));
    s.ok('… with resistance (less than the finger moved)',d(100)<100);
    s.ok('… and never past the cap',d(5000)<=128);
    s.ok('the threshold is reachable with a normal pull (~120px)',d(120)>=72);

    run(`var __ref=0,__vib=[];navigator.vibrate=function(v){__vib.push(JSON.stringify(v));return true};
      var __sc=document.getElementById('ptr-sc');__sc.scrollTop=0;
      _gvPullToRefresh(__sc,document.getElementById('ptr-ind'),function(){__ref++;return Promise.resolve('current');})`);
    const sc=app.el('ptr-sc'),ind=app.el('ptr-ind');
    const T=y=>({touches:[{clientY:y}],cancelable:true});
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    s.section('pull to refresh: the gesture (rebuilt from the 27 Sept recording)');
    app.fire(sc,'touchstart',T(100));app.fire(sc,'touchmove',T(140));app.fire(sc,'touchend',{});
    await wait(5);
    s.eq('a short pull does not refresh',run('__ref'),0);
    s.eq('… and does not buzz',run('__vib.length'),0);
    app.fire(sc,'touchstart',T(100));
    const mv=app.fire(sc,'touchmove',T(320));
    s.ok('a pull takes the gesture from the browser (preventDefault)',mv.defaultPrevented);
    s.ok('the arrow flips when a release will refresh',ind.classList.contains('ready'));
    s.eq('crossing the line is a light tick',run('__vib[0]'),'8');
    app.fire(sc,'touchend',{});
    await wait(5);
    s.eq('a long pull, released, refreshes once',run('__ref'),1);
    s.eq('the release is a firmer tap',run('__vib[1]'),'14');
    s.ok('nothing new: the ring becomes a TICK — the page is NOT reloaded',ind.classList.contains('done'));
    s.eq('… with a double-pulse',run('__vib[2]'),'[10,50,16]');
    app.fire(sc,'touchstart',T(100));app.fire(sc,'touchmove',T(400));app.fire(sc,'touchend',{});
    await wait(5);
    s.eq('a second pull while the first is finishing is ignored',run('__ref'),1);
    await wait(1150);
    s.ok('then it settles back to rest',!ind.classList.contains('done')&&!ind.classList.contains('spin'));
    sc.scrollTop=50;
    app.fire(sc,'touchstart',T(100));app.fire(sc,'touchmove',T(400));app.fire(sc,'touchend',{});
    await wait(5);
    s.eq('not while the screen is scrolled down (keyboard open): that drag is a scroll',run('__ref'),1);
    sc.scrollTop=0;
    app.fire(sc,'touchstart',T(100));app.fire(sc,'touchmove',T(300));app.fire(sc,'touchmove',T(110));app.fire(sc,'touchend',{});
    await wait(5);
    s.eq('pulled past and back again: no refresh',run('__ref'),1);
    app.fire(sc,'touchstart',T(100));app.fire(sc,'touchmove',T(320));app.fire(sc,'touchend',{});
    await wait(5);
    s.eq('once settled, a new pull works again',run('__ref'),2);
    await wait(1150);

    run(`_gvPullToRefresh(document.getElementById('ptr-sc2'),document.getElementById('ptr-ind2'),function(){return Promise.resolve('update');})`);
    const sc2=app.el('ptr-sc2');sc2.scrollTop=0;
    app.fire(sc2,'touchstart',T(100));app.fire(sc2,'touchmove',T(320));app.fire(sc2,'touchend',{});
    await wait(5);
    s.ok('a NEW build: the ring says Updating… (the page is about to reload)',app.el('ptr-ind2').classList.contains('update'));
    s.ok('… and it does not spring back first',!app.el('ptr-ind2').classList.contains('done'));
  }

  // ── what a refresh actually does ──────────────────────────────────────
  for(const [newBuild,label] of [[false,'no new build: refreshed IN PLACE, no reload'],[true,'a new build arrived: THEN it reloads']]){
    const {run}=boot();
    run(`var __rl=0;_ptrReload=function(){__rl++};var __cc=null;
      navigator.serviceWorker={getRegistration:async function(){return{update:async function(){if(${newBuild})setTimeout(function(){__cc&&__cc()},10)},installing:${newBuild}?{}:null,waiting:null}},
        addEventListener:function(t,f){if(t==='controllerchange')__cc=f}}`);
    const out=await run('_ptrRefresh()');
    s.section('pull to refresh: '+label);
    s.eq('answers '+(newBuild?'update':'current'),out,newBuild?'update':'current');
    s.eq(newBuild?'the page reloads once':'the page is NOT reloaded',run('__rl'),newBuild?1:0);
  }
  {
    const fs=require('fs'),path=require('path');
    const idx=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
    const head=idx.slice(0,idx.indexOf('</head>'));
    s.section('coming back from an update reload is one continuous screen');
    s.ok('the <head> script marks the return before anything paints',/sessionStorage\.getItem\('gv-ptr'\)[^\n]*ptr-return/.test(head));
    const css=fs.readFileSync(path.join(__dirname,'..','css','main.css'),'utf8');
    s.ok('… and the entrance animation is skipped for it',/html\.ptr-return #scr-login \.au-screen,html\.ptr-return #scr-login \.au-form>\*\{animation:none!important\}/.test(css));
    s.ok('the fingerprint row is decided from the remembered answer at load, not popped in later',
      /let _lockCapable=_authRead\('groovy-bio-capable'\)==='1';/.test(fs.readFileSync(path.join(__dirname,'..','js','auth.js'),'utf8')));
  }

  // ── the 27 Sept recording's nitty-gritty ──────────────────────────────
  {
    const fs=require('fs'),path=require('path');
    const css=fs.readFileSync(path.join(__dirname,'..','css','main.css'),'utf8');
    const prof=fs.readFileSync(path.join(__dirname,'..','js','profile.js'),'utf8');
    s.section('the recording: every tap looked "selected"');
    s.ok('Chrome\'s blue tap boxes are off on the login, the lock and the top bar',/#scr-login,#scr-lock,\.topbar\{-webkit-tap-highlight-color:transparent\}/.test(css));
    s.ok('… replaced by each control\'s own press state',/\.login-eye:active\{/.test(css)&&/\.login-check:active \.login-box-tick\{/.test(css));
    s.ok('keyboard focus still gets a visible ring',/#scr-login button:focus-visible/.test(css));
    const outside=css.replace(/@media \(hover:hover\) and \(pointer:fine\)\{[\s\S]*?\n\}/g,'');
    s.ok('Sign in has NO hover style outside a real-hover device (it stuck grey on touch)',!/\.btn-login:hover/.test(outside));
    s.section('the recording: the top bar ran off the phone');
    s.ok('on a phone the top bar drops Change password / Sign out',/@media \(max-width:600px\)\{\s*\.topbar-user \.btn-logout\{display:none\}/.test(css));
    s.ok('… and Sign out is on the Profile card instead',/onclick="window\.doLogout\(\)">Sign out</.test(prof));
    s.section('the recording: Forgot password shoved the page up');
    const idx=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
    const card=idx.slice(idx.indexOf('<form class="login-box"'),idx.indexOf('</form>'));
    s.ok('the note is no longer inside the form',!/id="login-help"/.test(card));
    s.ok('it is a sheet over the screen',/\.login-sheet\{position:fixed;inset:0/.test(css));
  }
  {
    const {app,run}=boot();
    s.section('the recording: closing the saved-password list was an error');
    // Closing the list takes a person a moment; an answer that comes back at once means the browser had nothing to show.
    run(`navigator.credentials.get=async function(){await new Promise(r=>setTimeout(r,1000));return null}`);
    const n=app.state.toasts.length;
    await run('window.loginFillSaved()');
    s.eq('closing the list shows nothing (no red toast)',app.state.toasts.length,n);
    run(`navigator.credentials.get=async function(){return null}`);
    await run('window.loginFillSaved()');
    s.eq('an answer at once (nothing saved here) says so, never a dead key',app.state.toasts.length,n+1);
  }
  {
    const {app,rec,run}=boot();
    app.el('l-user').value='afnan';app.el('l-pass').value='Zq7!mRw2#xLp';app.el('l-remember').checked=true;
    await run('window.doLogin()');
    s.section('the saved account shows your picture in the phone\'s list');
    s.eq('first saved with the name',rec.stored[0]&&rec.stored[0].name,'Afnan');
    s.eq('then, once the profile photo is known, saved again WITH the picture',
      run(`window._loginStoreCredIcon('https://res.cloudinary.com/x/image/upload/c_fill,w_96/v1/a.jpg','Afnan Khan')`),true);
    s.eq('… as the credential\'s iconURL',rec.stored[1]&&rec.stored[1].iconURL,'https://res.cloudinary.com/x/image/upload/c_fill,w_96/v1/a.jpg');
    s.eq('… and only once (the password is then dropped from memory)',run(`window._loginStoreCredIcon('https://a/b.jpg')`),false);
  }

  {
    const fs=require('fs'),path=require('path');
    const css=fs.readFileSync(path.join(__dirname,'..','css','main.css'),'utf8');
    s.section('busy is the whole button, never a spinning fingerprint');
    s.ok('no rule spins the fingerprint button\'s icon',!/\.btn-login-alt[^{]*svg\{[^}]*ptrSpin/.test(css));
    s.ok('a sheen sweeps across the button while it works',/\.btn-login-alt\.busy::after\{[^}]*\n?[^}]*animation:loginSheen/.test(css));
    s.ok('it fills solid when you are in (.ok)',/\.btn-login-alt\.ok\{background:var\(--dark\)/.test(css));
    s.ok('reduced motion switches the sweep off',/prefers-reduced-motion:reduce\)\{\.btn-login\.busy::after/.test(css));
  }
  {
    const {app,run}=boot();
    app.el('l-user').value='afnan';app.el('l-pass').value='Zq7!mRw2#xLp';app.el('l-remember').checked=true;
    await run('window.doLogin()');
    s.section('a password sign-in ends on a beat, not a cut');
    s.ok('the button turns to "Signed in"',app.el('login-btn').classList.contains('ok'));
    s.eq('… label',app.el('login-btn-label').textContent,'Signed in');
  }

  // ── recording 3: our own "Choose an account" sheet ────────────────────
  {
    const {app,run,ls}=boot();
    s.section('accounts on this phone: who is on the list');
    run(`window._loginRememberAccount('afnan','Afnan','https://res.cloudinary.com/x/image/upload/v1/a.jpg')`);
    run(`window._loginRememberAccount('stranger','Evil','https://res.cloudinary.com/x/a.jpg')`);
    s.eq('only real accounts are recorded',run('JSON.stringify(window._loginAccountsKnown())'),'["afnan"]');
    run(`window._loginRememberAccount('ammar','Ammar','javascript:alert(1)')`);
    s.eq('a photo that is not an https Cloudinary URL is refused',JSON.parse(ls.m['groovy-accounts']).ammar.photo,'');
    run(`window._loginRememberAccount('ammar','Ammar','https://res.cloudinary.com.evil.test/a.jpg')`);
    s.eq('… including a lookalike host',JSON.parse(ls.m['groovy-accounts']).ammar.photo,'');
    run(`window._loginRememberAccount('uzaib','Uzaib','https://res.cloudinary.com/x/u.jpg',true)`);
    s.ok('a directory refresh never ADDS someone to this phone\'s list',!run('window._loginAccountsKnown()').includes('uzaib'));
    run(`window._loginRememberAccount('afnan','Afnan K','https://res.cloudinary.com/x/new.jpg',true)`);
    s.eq('… but it does refresh the picture of someone already on it',JSON.parse(ls.m['groovy-accounts']).afnan.photo,'https://res.cloudinary.com/x/new.jpg');

    s.section('the sheet');
    run(`window._loginRememberAccount('ammar','<img src=x onerror=alert(1)>')`);
    run('window.loginOpenAccounts()');
    const list=app.el('login-acct-list');
    s.eq('one row per account',list.children.length,2);
    const names=[];(function walk(n){(n.children||[]).forEach(c=>{if(c.className==='login-acct-n')names.push(c.textContent);walk(c);});})(list);
    s.ok('a name is set as TEXT, never markup',names.includes('<img src=x onerror=alert(1)>')&&!/<img/.test(list.innerHTML||''));
    s.eq('the sheet opens',app.el('login-accounts').hidden,false);
  }
  {
    const {app,run}=boot();
    run(`window._loginRememberAccount('ammar','Ammar');window._loginRememberAccount('afnan','Afnan')`);
    run(`_authStore('groovy-passkey',JSON.stringify({afnan:{id:'AQIDBAUGBwgJCgsMDQ4PEA',name:'Afnan'}}))`);
    run(`var __fp=[];window.loginWithFingerprint=function(u){__fp.push(u)}`);
    s.section('picking an account');
    run(`window.loginPickAccount('ammar')`);
    await new Promise(r=>setTimeout(r,300));
    s.eq('no fingerprint key here: the username is filled',app.el('l-user').value,'ammar');
    s.eq('… and nothing is signed in on its own',run('__fp.length'),0);
    run(`window.loginPickAccount('afnan')`);
    await new Promise(r=>setTimeout(r,300));
    s.eq('a fingerprint key here: it signs straight in with it',run('JSON.stringify(__fp)'),'["afnan"]');
  }
  {
    const {run}=boot();
    run(`var __chrome=0;window.loginFillSaved=function(){__chrome++}`);
    s.section('nobody on this phone\'s list yet');
    run('window.loginOpenAccounts()');
    s.eq('the key falls back to the phone\'s own saved-password list',run('__chrome'),1);
  }

  {
    const fs=require('fs'),path=require('path');
    const auth=fs.readFileSync(path.join(__dirname,'..','js','auth.js'),'utf8');
    s.section('swipe down closes a sheet (driven for real in Chromium; wiring held here)');
    s.ok('both sheets get the drag',/_loginSheetDrag\(document\.getElementById\('login-help'\)\);\s*_loginSheetDrag\(document\.getElementById\('login-accounts'\)\);/.test(auth));
    s.ok('a third of the height, or a flick, closes it',/if\(dy>h\/3\|\|v>0\.45\)\{/.test(auth));
    s.ok('the account list only hands over when scrolled to its top',/if\(inList&&list\.scrollTop>0\)\{y0=null;return;\}/.test(auth));
    s.ok('a touch on a sheet never reaches the pull-to-refresh underneath',/e\.target\.closest\('\.login-sheet'\)/.test(auth)&&(auth.match(/e\.stopPropagation\(\);/g)||[]).length>=2);
  }

  // ── "Saving…" only for a save somebody made ─────────────────────────
  {
    const app=loadApp({files:['js/shared.js']});
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    const shown=()=>app.run('_gvBufCount')>0;
    s.section('"Saving…" is for YOUR saves, not the app\'s own (27 Sept)');
    app.run('_gvLastInput=0;_gvQuietUntil=0');
    app.run('_gvWriteStart()');await wait(320);
    s.eq('a slow write nobody asked for (no tap in 5s) stays silent',shown(),false);
    app.run('_gvWriteStop()');
    app.run('_gvLastInput=Date.now();window._gvQuietFor(8000)');
    app.run('_gvWriteStart()');await wait(320);
    s.eq('… and so does one in the seconds after the app opens, tap or not',shown(),false);
    app.run('_gvWriteStop();_gvQuietUntil=0;_gvLastInput=Date.now()');
    app.run('_gvWriteStart()');await wait(320);
    s.eq('a slow write right after a tap still says Saving…',shown(),true);
    app.run('_gvWriteStop()');
    s.eq('… and clears when it lands',shown(),false);
    const auth=require('fs').readFileSync(require('path').join(__dirname,'..','js','auth.js'),'utf8');
    s.ok('startApp opens the quiet window and fades the app in',/window\._gvQuietFor\(8000\)/.test(auth)&&/classList\.add\('gv-enter'\)/.test(auth));
  }

  {
    const fs=require('fs'),path=require('path');
    const css=fs.readFileSync(path.join(__dirname,'..','css','main.css'),'utf8');
    const auth=fs.readFileSync(path.join(__dirname,'..','js','auth.js'),'utf8');
    s.section('the frame is not a page to select, save or search (27 Sept)');
    s.ok('no text selection or long-press callout on the login, lock and app frame',
      /#scr-login,#scr-lock,\.topbar,#sidebar,#mob-nav,\.mob-sheet,\.login-sheet,#gv-overlay,\s*button,[^{]*\{\s*-webkit-user-select:none;user-select:none;-webkit-touch-callout:none\}/.test(css));
    s.ok('… but fields keep it (you edit text there)',/#scr-login input,[^{]*\{\s*-webkit-user-select:text;user-select:text/.test(css));
    s.ok('images cannot be dragged off',/img\{-webkit-user-drag:none\}/.test(css));
    s.ok('Chrome\'s long-press image/link menu is stopped on the frame',/addEventListener\('contextmenu',e=>\{if\(_gvInFrame\(e\.target\)\)e\.preventDefault\(\);\}/.test(auth));
    s.ok('… never inside a field, a note or a mood board',/if\(t\.closest\('input,textarea,select,\[contenteditable="true"\],\[contenteditable=""\]'\)\)return false;/.test(auth));
    s.ok('page CONTENT is not in the frame list (PO numbers stay copyable)',!/_GV_FRAME='[^']*main-content/.test(auth));
  }

  // ── the login screen does not scroll (Afnan's screenshot, 26 Sept) ────
  {
    const fs=require('fs'),path=require('path');
    const css=fs.readFileSync(path.join(__dirname,'..','css','main.css'),'utf8');
    const auth=fs.readFileSync(path.join(__dirname,'..','js','auth.js'),'utf8');
    const rule=(css.match(/#scr-login\{[^}]*\}/)||[''])[0];
    s.section('the login is a fixed layer; nothing behind it scrolls');
    s.ok('#scr-login is position:fixed, full height, scrolls only itself',/position:fixed/.test(rule)&&/height:100dvh/.test(rule)&&/overflow-y:auto/.test(rule));
    s.ok('… with no rubber band / pull-to-refresh',/overscroll-behavior:none/.test(rule));
    s.ok('html.gv-login stops the page behind it scrolling',/html\.gv-login,html\.gv-login body\{[^}]*overflow:hidden/.test(css));
    s.ok('the class is set on load and removed when the app starts',
      /classList\.add\('gv-login'\)/.test(auth)&&/async function startApp\(\)\{[^]*?classList\.remove\('gv-login'\)/.test(auth));
    s.ok('on a phone the lock card is NOT stretched (a stretched card squashed Sign in to 22px with the keyboard open)',
      /#scr-lock\{align-items:flex-start\}/.test(css)&&/\.login-box>\*\{flex-shrink:0\}/.test(css));
  }

  return s;
};
