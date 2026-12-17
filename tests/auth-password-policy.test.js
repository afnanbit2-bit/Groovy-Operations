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
  ['good spaced words','correct horse battery staple',CTX,true],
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
