/* New-password policy (Phase A0, Dec 2026): window.authCheckNewPassword in
   js/auth.js and its self-contained copy in netlify/functions/admin-reset-password.js.
   Both are run against ONE table of cases and must agree. Neither is run in a
   browser or against Firebase. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {suite}=require('./harness');

function loadClient(){
  const src=fs.readFileSync(path.join(__dirname,'..','js','auth.js'),'utf8');
  const a=src.indexOf('window.authCheckNewPassword=function');
  const b=src.indexOf('\n};\n',a)+4;
  const sb={window:{}};
  vm.runInNewContext(src.slice(a,b),sb);
  return sb.window.authCheckNewPassword;
}
function loadServer(){
  // CI installs nothing, so firebase-admin is absent: a stub is enough, the helper never touches it.
  const Module=require('module'),orig=Module._load;
  Module._load=function(req){return req==='firebase-admin'?{apps:[]}:orig.apply(this,arguments);};
  try{return require('../netlify/functions/admin-reset-password.js').checkNewPassword;}finally{Module._load=orig;}
}

// [label, password, ctx, shouldPass]
const CTX={username:'kashif',name:'Kashif Ahmed'};
const CASES=[
  ['good passphrase','blue-train-ladder-42',CTX,true],
  ['good 12 chars exactly','Tq7!mRw2#xLp',CTX,true],
  ['good spaced words with a number','correct horse battery staple 9',CTX,true],
  ['12-char all lowercase rejected (1 type)','kjhgfdsapoiu',CTX,false],
  ['spaced lowercase words rejected (2 types: small letter, symbol)','correct horse battery staple',CTX,false],
  ['12-char lower + digit rejected (2 types)','kjhgfd7sapo2',CTX,false],
  ['12-char upper + lower rejected (2 types)','KjhgfdSapoiu',CTX,false],
  ['12-char lower + symbol rejected (2 types)','kjhgfd!sapo#',CTX,false],
  ['lower + upper + digit accepted','KjhgfdSapo72',CTX,true],
  ['lower + digit + symbol accepted','kjhgfd7sapo#',CTX,true],
  ['upper + digit + symbol accepted','KJHGFD7SAPO#',CTX,true],
  ['all four types accepted','Kjhgfd7sap!o',CTX,true],
  ['non-ASCII letters count as symbols, not letters','kjhgfd7sapoé',CTX,true],
  ['older message wins over the class message (blocklist)','PassWord1234',CTX,false],
  ['11 chars rejected','Tq7!mRw2#xL',CTX,false],
  ['empty rejected','',CTX,false],
  ['blocklist: password1234','password1234',CTX,false],
  ['blocklist: 123456789012','123456789012',CTX,false],
  ['blocklist: qwertyuiop12','qwertyuiop12',CTX,false],
  ['blocklist: groovy123456','groovy123456',CTX,false],
  ['blocklist is case-insensitive','PassWord1234',CTX,false],
  ['blocklist hit inside a longer password','xx-password1234-yy',CTX,false],
  ['groovy + digits only','Groovy2026999',CTX,false],
  ['groovy + digits only (short digits)','groovy12345678',CTX,false],
  ['contains username','my-kashif-secret-9',CTX,false],
  ['contains username, mixed case','MY-KASHIF-secret-9',CTX,false],
  ['contains full name (no space)','kashifahmed-is-here',CTX,false],
  ['contains first name of the account','x7-Kashif-q2-zz',CTX,false],
  ['username not in a different user\'s password','my-kashif-secret-9',{username:'ammar',name:'Ammar Shah'},true],
  ['all same character','aaaaaaaaaaaa',CTX,false],
  ['all same digit','777777777777',CTX,false],
  ['short repeated pattern','abababababab',CTX,false],
  ['repeated triple','xyzxyzxyzxyz',CTX,false],
  ['ascending digits','234567890123',CTX,false],
  ['descending digits','987654321098',CTX,false],
  ['ascending letters','abcdefghijklm',CTX,false],
  ['descending letters','zyxwvutsrqpon',CTX,false],
  ['non-string rejected','',CTX,false],
  ['no ctx given still works','blue-train-ladder-42',undefined,true]
];

module.exports=async function(){
  const s=suite('auth password policy');
  const client=loadClient(),server=loadServer();
  s.ok('client function is loaded',typeof client==='function');
  s.ok('server helper is exported',typeof server==='function');
  s.section('one table, both copies');
  CASES.forEach(([label,pw,ctx,pass])=>{
    const c=client(pw,ctx),v=server(pw,ctx);
    s.ok(label+' (client '+(pass?'accepts':'rejects')+')',pass?c===null:typeof c==='string'&&c.length>0,c===null?'null':c);
    s.ok(label+' (server agrees)',c===v,String(v));
  });
  s.section('class rule message');
  s.eq('the class rule says exactly this',client('kjhgfdsapoiu',CTX),'Use at least 3 of: capital letter, small letter, number, symbol.');
  s.eq('server says the same',server('kjhgfdsapoiu',CTX),'Use at least 3 of: capital letter, small letter, number, symbol.');
  s.eq('the length message still comes first',client('Kjh7!',CTX),'Use at least 12 characters.');
  s.eq('the blocklist message still comes before the class one',client('password1234',CTX),'That password is too common. Pick something less guessable.');
  s.section('sign-in gate helper (authLoginNeedsPasswordChange)');
  {
    const src=fs.readFileSync(path.join(__dirname,'..','js','auth.js'),'utf8');
    const a=src.indexOf('window.authLoginNeedsPasswordChange=function');
    const b=src.indexOf('\n};\n',a)+4;
    const sb={window:{authCheckNewPassword:client}};
    vm.runInNewContext(src.slice(a,b),sb);
    const need=sb.window.authLoginNeedsPasswordChange;
    const U={username:'someone',name:'Some One',role:'worker'};
    s.eq('123456 must change',need('123456',U),true);
    s.eq('an empty password must change',need('',U),true);
    s.eq('Groovy@123 (10 chars) must change',need('Groovy@123',U),true);
    s.eq('Groovy@123456 (blocklisted) must change',need('Groovy@123456',U),true);
    s.eq('12 lowercase letters must change',need('kjhgfdsapoiu',U),true);
    s.eq('a password holding the username must change',need('xx-Someone-72-qq',U),true);
    s.eq('a strong password passes the gate',need('Zq7!mRw2#xLp',U),false);
    s.eq('a long passphrase with a number passes',need('blue-train-ladder-42',U),false);
    s.eq('the QA account (role qa) is exempt',need('123456',{username:'claude',name:'Claude (QA)',role:'qa'}),false);
    s.eq('the QA flag is exempt too',need('123456',{username:'claude',qa:true}),false);
    s.eq('no ctx at all still gates a weak password',need('123456'),true);
  }
  s.section('sign-in gate wiring');
  {
    const src=fs.readFileSync(path.join(__dirname,'..','js','auth.js'),'utf8');
    const dl=src.slice(src.indexOf('window.doLogin=async function'),src.indexOf('function _loginBusy'));
    const iSign=dl.indexOf('await signInWithEmailAndPassword'),iGate=dl.indexOf('authLoginNeedsPasswordChange'),iSess=dl.indexOf('session=_gvSessionFrom'),iStart=dl.indexOf('startApp()');
    s.ok('the gate runs after the password sign-in and before the session is built and the app starts',iSign>0&&iGate>iSign&&iSess>iGate&&iStart>iGate);
    s.ok('the QA account is exempt in doLogin',/qa:def\.role===QA_ROLE/.test(dl));
    s.ok('the gate also covers sign-up accounts (it runs after the account def is resolved)',dl.indexOf('_gvLoadAccountDef')<iGate);
    s.ok('a reload while the gate is open cannot restore the sign-in (keep flags cleared first)',/groovy-keep-signed-in','0'\);_authStore\('groovy_remembered_user',null\);\s*const np=await authForcePasswordChange/.test(dl));
    const md=src.slice(src.indexOf('window.openChangePasswordModal=function'),src.indexOf('window.closeChangePasswordModal=function'));
    s.ok('forced modal: no backdrop close, Sign out instead of Cancel',/if\(!forced\)back\.onclick/.test(md)&&/forced\?'<button[^']*authForcedSignOut/.test(md));
    s.ok('forced modal shows the plain reason line',md.indexOf('Your password is too weak. Choose a new one to continue.')>0);
    s.ok('the typed password is only ever put in the field, never stored',!/(localStorage|sessionStorage|_authStore)[^;\n]*\bcurrent\b/.test(md));
    const act=fs.readFileSync(path.join(__dirname,'..','js','actas.js'),'utf8');
    s.ok('act-as sign-in never calls the gate',act.indexOf('authLoginNeedsPasswordChange')<0&&act.indexOf('openChangePasswordModal')<0);
    s.ok('the gate message has no em dash',/Your password is too weak\. Choose a new one to continue\./.test(src));
  }
  s.section('messages');
  const msgs=CASES.map(x=>client(x[1],x[2])).filter(Boolean);
  s.ok('no message contains an em dash',msgs.every(m=>m.indexOf('\u2014')<0));
  s.ok('no message echoes the password',CASES.every(([,pw,ctx])=>{const m=client(pw,ctx);return !m||!pw||m.indexOf(pw)<0;}));
  s.section('wiring');
  const auth=fs.readFileSync(path.join(__dirname,'..','js','auth.js'),'utf8');
  const fn=fs.readFileSync(path.join(__dirname,'..','netlify','functions','admin-reset-password.js'),'utf8');
  s.ok('change-password uses the policy',/submitChangePassword[^]*?authCheckNewPassword\(next/.test(auth));
  s.ok('owner reset uses the policy',/submitOwnerReset[^]*?authCheckNewPassword\(newPassword/.test(auth));
  s.ok('no 8-character rule is left on those screens',!/At least 8 characters|at least 8 characters/.test(auth));
  s.ok('server minimum is 12 and the check runs before the Admin SDK',/newPassword\.length < 12/.test(fn)&&fn.indexOf('checkNewPassword(newPassword')<fn.indexOf('getAdmin();'));
  s.section('login does not reveal which usernames exist');
  s.ok('unknown username shows the wrong-password message',/if\(!def&&!_gvSignupUsernameOk\(u\)\)\{[^}]*Wrong username or password\. Try again\./.test(auth));
  s.ok('a sign-up account with no active user_accounts doc gets the same message (invalid-credential)',/er\.code='auth\/invalid-credential'/.test(auth));
  s.ok('wrong password shows the same text',/\?'Wrong username or password\. Try again\.'/.test(auth));
  s.ok('"Username not found" is gone',auth.indexOf('Username not found')<0);
  s.section('display name');
  s.ok('uzaib login: username and email unchanged, display name Kashif',/\{u:'uzaib',\s+email:'uzaib@groovy\.op',\s+name:'Kashif'/.test(auth));
  return s;
};
