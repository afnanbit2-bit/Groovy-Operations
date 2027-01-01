/* tests/e2e-qc/guard.js: the refusal guard for the QC end-to-end run (emulator only). Proves it refuses when the emulator env is missing, when a host is not
   local, when the project id is not demo-, and that a live URL is aborted AND recorded as a violation. */
'use strict';
const {suite}=require('./harness');
const G=require('./e2e-qc/guard.js');
module.exports=async function(){
  const s=suite('e2e-guard');
  const ok={FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080',FIREBASE_AUTH_EMULATOR_HOST:'localhost:9099'};
  s.section('start refusal');
  s.ok('emulator env + demo project: allowed',G.checkStart(ok,'demo-groovy-ops').ok===true);
  s.ok('no env at all: refused, both variables named',(r=>!r.ok&&r.problems.some(p=>/FIRESTORE_EMULATOR_HOST is not set/.test(p))&&r.problems.some(p=>/FIREBASE_AUTH_EMULATOR_HOST is not set/.test(p)))(G.checkStart({},'demo-groovy-ops')));
  s.ok('null env: refused',G.checkStart(null,'demo-groovy-ops').ok===false);
  s.ok('Firestore variable missing: refused',G.checkStart({FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099'},'demo-x').ok===false);
  s.ok('Auth variable missing: refused',G.checkStart({FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080'},'demo-x').ok===false);
  s.ok('blank variable: refused',G.checkStart(Object.assign({},ok,{FIRESTORE_EMULATOR_HOST:'  '}),'demo-x').ok===false);
  s.ok('Firestore host not local (firestore.googleapis.com): refused',G.checkStart(Object.assign({},ok,{FIRESTORE_EMULATOR_HOST:'firestore.googleapis.com:443'}),'demo-x').ok===false);
  s.ok('Auth host a LAN address: refused',G.checkStart(Object.assign({},ok,{FIREBASE_AUTH_EMULATOR_HOST:'10.0.0.5:9099'}),'demo-x').ok===false);
  s.ok('look-alike host (127.0.0.1.evil.com): refused',G.checkStart(Object.assign({},ok,{FIRESTORE_EMULATOR_HOST:'127.0.0.1.evil.com:8080'}),'demo-x').ok===false);
  s.ok('IPv6 loopback allowed',G.checkStart(Object.assign({},ok,{FIRESTORE_EMULATOR_HOST:'[::1]:8080'}),'demo-x').ok===true);
  s.ok('live project id groovy-gatepass: refused',G.checkStart(ok,'groovy-gatepass').ok===false);
  s.ok('project id without demo- prefix: refused',G.checkStart(ok,'my-demo-project').ok===false);
  s.ok('missing / non-string project id: refused',!G.checkStart(ok,'').ok&&!G.checkStart(ok,undefined).ok&&!G.checkStart(ok,42).ok);
  s.section('request classification');
  s.ok('localhost page and emulator ports are local',['http://127.0.0.1:8123/index.html','http://localhost:8080/v1/x','http://[::1]:9099/a','data:text/plain,x','blob:http://127.0.0.1/1'].every(u=>G.classifyUrl(u)==='local'));
  s.ok('Firestore / Identity Toolkit / token hosts are live',['https://firestore.googleapis.com/v1/projects/groovy-gatepass/databases/(default)/documents','https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword','https://securetoken.googleapis.com/v1/token','https://groovy-gatepass-default-rtdb.firebaseio.com/x','https://groovy-gatepass.firebaseapp.com/__/auth','https://us-central1-groovy-gatepass.cloudfunctions.net/f'].every(u=>G.classifyUrl(u)==='live'));
  s.ok('a path that merely says identitytoolkit on localhost is still local',G.classifyUrl('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp')==='local');
  s.ok('a look-alike host is not local',G.classifyUrl('http://localhost.evil.com/x')==='external'&&G.classifyUrl('http://127.0.0.1.evil.com/x')==='external');
  s.ok('other sites are external (blocked, not a violation)',G.classifyUrl('https://res.cloudinary.com/x.png')==='external'&&G.classifyUrl('not a url')==='external');
  s.section('guardPage: aborts and records');
  const fake=()=>{const f={handler:null,route:async (p,h)=>{f.handler=h;}};return f;};
  const hit=async(page,url)=>{const r={aborted:null,continued:false};await page.handler({request:()=>({url:()=>url}),abort:async c=>{r.aborted=c;},continue:async()=>{r.continued=true;}});return r;};
  const p=fake(),st=await G.guardPage({route:p.route});
  const a=await hit(p,'http://127.0.0.1:8123/js/auth.js'),b=await hit(p,'https://firestore.googleapis.com/v1/projects/groovy-gatepass/databases/(default)/documents:runQuery'),c=await hit(p,'https://identitytoolkit.googleapis.com/v1/accounts:lookup'),d=await hit(p,'https://res.cloudinary.com/x.png');
  s.ok('local request continues',a.continued&&a.aborted===null);
  s.ok('live Firestore request aborted and recorded as a violation',b.aborted==='blockedbyclient'&&st.violations.length===2&&/firestore\.googleapis\.com/.test(st.violations[0]));
  s.ok('live identitytoolkit request aborted and recorded',c.aborted==='blockedbyclient'&&/identitytoolkit/.test(st.violations[1]));
  s.ok('external request aborted, listed as blocked, not a violation',d.aborted==='blockedbyclient'&&st.blocked.length===1&&st.violations.length===2);
  return s;
};
