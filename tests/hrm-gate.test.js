/* ------------------------------------------------------------------
   HRM portal server-side gate: netlify/lib/hrm-gate.mjs (pure), netlify/functions/hrm-session.js, the thin edge
   function, and the wiring in netlify.toml. All with LOCALLY GENERATED RSA keys and an injected key fetcher: no
   network, no Firebase, no Deno needed (the Deno run is tests/deno/hrm-gate-edge.deno.js, run by hand).

   G1  ID token verification: valid, expired, wrong aud, wrong iss, tampered, missing kid, alg none / HS256, unknown
       kid (one forced refresh), future iat/auth_time, empty sub, key fetch failure
   G2  X.509 -> key: the hand-built certificate and, when openssl exists, a real one
   G3  cookie: sign / verify, tamper, expiry, wrong secret, short secret, shape
   G4  access switch x role matrix (owner|managers|all x owner|manager|worker|unapproved|no cookie) via gateDecision
   G5  edge decision details: navigation vs asset, enter page, status endpoint, no secret, bad cookie
   G6  role derivation + the generated USER_DEFS table equals js/auth.js; PROJECT_ID equals index.html's
   G7  hrm-session handler: issue, deny without a cookie, DELETE, rate limit, origin, secret missing
   G8  wiring: netlify.toml edge declarations, the edge file is thin and imports the shared module
   ------------------------------------------------------------------ */
'use strict';
const fs=require('fs');
const path=require('path');
const crypto=require('crypto');
const cp=require('child_process');
const {pathToFileURL}=require('url');
const harness=require('./harness');
const {suite,ROOT}=harness;
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const b64u=b=>Buffer.from(b).toString('base64url');

// ---- DER helpers: a certificate that is structurally real (the gate only reads its public key)
function tlv(tag,body){const len=body.length;let h;
  if(len<128)h=Buffer.from([tag,len]);else if(len<256)h=Buffer.from([tag,0x81,len]);else h=Buffer.from([tag,0x82,len>>8,len&255]);
  return Buffer.concat([h,body]);}
function fakeCertPem(publicKey){
  const spki=publicKey.export({type:'spki',format:'der'});
  const empty=tlv(0x30,Buffer.alloc(0));
  const tbs=tlv(0x30,Buffer.concat([tlv(0xa0,tlv(0x02,Buffer.from([2]))),tlv(0x02,Buffer.from([1,2,3])),empty,empty,empty,empty,spki]));
  const cert=tlv(0x30,Buffer.concat([tbs,empty,tlv(0x03,Buffer.from([0]))]));
  return '-----BEGIN CERTIFICATE-----\n'+cert.toString('base64').replace(/(.{64})/g,'$1\n')+'\n-----END CERTIFICATE-----\n';
}
function makeKey(){return crypto.generateKeyPairSync('rsa',{modulusLength:2048});}
function jwt(priv,claims,header,opts){
  const h=Object.assign({alg:'RS256',kid:'k1',typ:'JWT'},header||{});
  Object.keys(h).forEach(k=>h[k]===undefined&&delete h[k]);
  const body=b64u(JSON.stringify(h))+'.'+b64u(JSON.stringify(claims));
  const sig=(opts&&opts.hs)?crypto.createHmac('sha256','x').update(body).digest():crypto.sign('RSA-SHA256',Buffer.from(body),priv);
  return body+'.'+b64u(sig);
}

module.exports=async function(){
  const s=suite('hrm-gate');
  const G=await import(pathToFileURL(path.join(ROOT,'netlify/lib/hrm-gate.mjs')).href);
  const U=await import(pathToFileURL(path.join(ROOT,'netlify/lib/hrm-userdefs.mjs')).href);
  const NOW=1_800_000_000;
  const kp=makeKey(),other=makeKey();
  const pem=fakeCertPem(kp.publicKey);
  let fetches=[];
  const fetchKeys=async o=>{fetches.push(!!(o&&o.force));return {k1:pem};};
  const goodClaims=(o)=>Object.assign({iss:'https://securetoken.google.com/groovy-gatepass',aud:'groovy-gatepass',sub:'uid-1',iat:NOW-100,auth_time:NOW-100,exp:NOW+3000,email:'afnan@groovy.op',firebase:{sign_in_provider:'password'}},o||{});
  const V=(t,extra)=>G.verifyIdToken(t,Object.assign({now:NOW,fetchKeys},extra||{}));

  s.section('G1 ID token verification');
  let r=await V(jwt(kp.privateKey,goodClaims()));
  s.ok('a valid token verifies',r.ok===true&&r.claims.sub==='uid-1',JSON.stringify(r));
  r=await V(jwt(kp.privateKey,goodClaims({exp:NOW-1})));
  s.eq('expired -> expired',r.reason,'expired');
  r=await V(jwt(kp.privateKey,goodClaims({exp:NOW})));
  s.eq('exp equal to now is already expired',r.reason,'expired');
  r=await V(jwt(kp.privateKey,goodClaims({aud:'someone-else'})));
  s.eq('wrong aud -> bad_aud',r.reason,'bad_aud');
  r=await V(jwt(kp.privateKey,goodClaims({iss:'https://securetoken.google.com/other'})));
  s.eq('wrong iss -> bad_iss',r.reason,'bad_iss');
  r=await V(jwt(kp.privateKey,goodClaims({iss:'https://accounts.google.com'})));
  s.eq('a Google ID token (not Firebase) -> bad_iss',r.reason,'bad_iss');
  r=await V(jwt(other.privateKey,goodClaims()));
  s.eq('signed by another key -> bad_signature',r.reason,'bad_signature');
  const good=jwt(kp.privateKey,goodClaims());
  const ps=good.split('.');
  const tamperedClaims=b64u(JSON.stringify(goodClaims({sub:'uid-evil',role:'owner'})));
  r=await V(ps[0]+'.'+tamperedClaims+'.'+ps[2]);
  s.eq('payload changed after signing -> bad_signature',r.reason,'bad_signature');
  r=await V(ps[0]+'.'+ps[1]+'.'+ps[2].slice(0,-4)+'AAAA');
  s.eq('signature bytes changed -> bad_signature',r.reason,'bad_signature');
  r=await V(jwt(kp.privateKey,goodClaims(),{kid:undefined}));
  s.eq('missing kid -> no_kid',r.reason,'no_kid');
  r=await V(jwt(kp.privateKey,goodClaims(),{alg:'none'}));
  s.eq('alg none refused',r.reason,'bad_alg');
  r=await V(jwt(kp.privateKey,goodClaims(),{alg:'HS256'},{hs:true}));
  s.eq('alg HS256 refused (no key-confusion)',r.reason,'bad_alg');
  fetches=[];
  r=await V(jwt(kp.privateKey,goodClaims(),{kid:'rotated'}));
  s.eq('unknown kid -> unknown_kid',r.reason,'unknown_kid');
  s.ok('… after exactly one forced refresh',fetches.length===2&&fetches[0]===false&&fetches[1]===true,JSON.stringify(fetches));
  r=await V(jwt(kp.privateKey,goodClaims({iat:NOW+3600})));
  s.eq('iat in the future -> bad_iat',r.reason,'bad_iat');
  r=await V(jwt(kp.privateKey,goodClaims({auth_time:NOW+3600})));
  s.eq('auth_time in the future -> bad_auth_time',r.reason,'bad_auth_time');
  r=await V(jwt(kp.privateKey,goodClaims({auth_time:undefined})));
  s.eq('auth_time missing -> bad_auth_time',r.reason,'bad_auth_time');
  r=await V(jwt(kp.privateKey,goodClaims({sub:''})));
  s.eq('empty sub -> bad_sub',r.reason,'bad_sub');
  r=await V(good,{fetchKeys:async()=>{throw new Error('offline');}});
  s.eq('key fetch failure -> keys_unavailable (closed)',r.reason,'keys_unavailable');
  for(const bad of ['','abc','a.b','a.b.c.d',null,undefined,'x'.repeat(9000)]){
    r=await V(bad);
    s.ok('garbage token refused: '+String(bad).slice(0,12),r.ok===false);
  }
  r=await G.verifyIdToken(jwt(kp.privateKey,goodClaims({aud:'x',iss:'https://securetoken.google.com/x'})),{now:NOW,fetchKeys,projectId:'x'});
  s.ok('projectId is a parameter, not hard-wired',r.ok===true);

  s.section('G1b the production key fetcher');
  let calls=0,clock=0;
  const fk=G.createGoogleKeyFetcher({now:()=>clock,fetchImpl:async()=>{calls++;return {ok:true,status:200,headers:{get:()=>'public, max-age=300'},json:async()=>({k1:pem})};}});
  await fk({});await fk({});
  s.eq('cached within max-age',calls,1);
  clock=400000;await fk({});
  s.eq('refetched after max-age',calls,2);
  await fk({force:true});await fk({force:true});
  s.eq('forced refresh is limited to once a minute',calls,3);
  const fk2=G.createGoogleKeyFetcher({now:()=>clock,fetchImpl:async()=>{throw new Error('down');}});
  let threw=false;try{await fk2({});}catch(e){threw=true;}
  s.ok('no cache and no network -> throws (caller fails closed)',threw);

  s.section('G2 X.509 -> public key');
  const spki=G.spkiFromCertPem(pem);
  s.ok('the SPKI extracted from the certificate equals the key\'s own',Buffer.from(spki).equals(kp.publicKey.export({type:'spki',format:'der'})));
  let opensslOk=false;
  try{
    const d=fs.mkdtempSync(path.join(require('os').tmpdir(),'hrmgate-'));
    cp.execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',d+'/k.pem','-out',d+'/c.pem','-subj','/CN=test','-days','2'],{stdio:'ignore'});
    const c=fs.readFileSync(d+'/c.pem','utf8'),k=fs.readFileSync(d+'/k.pem','utf8');
    const want=new crypto.X509Certificate(c).publicKey.export({type:'spki',format:'der'});
    s.ok('a real openssl certificate gives the same SPKI as Node\'s X509 parser',Buffer.from(G.spkiFromCertPem(c)).equals(want));
    const t=jwt(crypto.createPrivateKey(k),goodClaims());
    const rr=await V(t,{fetchKeys:async()=>({k1:c})});
    s.ok('… and a token signed with that key verifies',rr.ok===true);
    opensslOk=true;
  }catch(e){console.log('    (openssl not available here: the real-certificate check was skipped)');}
  let bad=false;try{G.spkiFromCertPem('-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----');}catch(e){bad=true;}
  s.ok('a truncated certificate throws',bad);

  s.section('G3 cookie');
  const SECRET='s'.repeat(40);
  const c1=await G.signCookie({uid:'u1',role:'owner',now:NOW},SECRET);
  let vc=await G.verifyCookie(c1.value,SECRET,NOW+10);
  s.ok('a signed cookie verifies',vc.ok&&vc.payload.uid==='u1'&&vc.payload.role==='owner');
  s.eq('TTL is one hour',c1.payload.exp-c1.payload.iat,3600);
  vc=await G.verifyCookie(c1.value,SECRET,NOW+3600);
  s.eq('expired at exp',vc.reason,'expired');
  vc=await G.verifyCookie(c1.value,'t'.repeat(40),NOW);
  s.eq('wrong secret -> bad_signature',vc.reason,'bad_signature');
  const [pb,sg]=c1.value.split('.');
  const forged=b64u(JSON.stringify(Object.assign(JSON.parse(Buffer.from(pb,'base64url')),{role:'owner',uid:'evil'})));
  vc=await G.verifyCookie(forged+'.'+sg,SECRET,NOW);
  s.eq('payload swapped, old signature -> bad_signature',vc.reason,'bad_signature');
  const w=await G.signCookie({uid:'u2',role:'worker',now:NOW},SECRET);
  const upg=b64u(JSON.stringify(Object.assign(JSON.parse(Buffer.from(w.value.split('.')[0],'base64url')),{role:'owner'})));
  vc=await G.verifyCookie(upg+'.'+w.value.split('.')[1],SECRET,NOW);
  s.eq('a worker cookie edited to owner is refused',vc.reason,'bad_signature');
  vc=await G.verifyCookie(pb+'.'+sg.slice(0,-3)+'AAA',SECRET,NOW);
  s.ok('signature bytes changed -> refused',!vc.ok);
  for(const junk of ['','x','a.b.c',pb,'.'+sg,pb+'.']){vc=await G.verifyCookie(junk,SECRET,NOW);s.ok('malformed cookie refused: '+JSON.stringify(junk).slice(0,20),!vc.ok);}
  vc=await G.verifyCookie(c1.value,undefined,NOW);
  s.eq('no secret -> never valid',vc.reason,'no_secret');
  vc=await G.verifyCookie(c1.value,'short',NOW);
  s.eq('a short secret is treated as none',vc.reason,'no_secret');
  let signThrew=false;try{await G.signCookie({uid:'u',role:'owner',now:NOW},'short');}catch(e){signThrew=true;}
  s.ok('signing with a short secret throws',signThrew);
  const sc=G.buildSetCookie(c1.value);
  s.ok('Set-Cookie is HttpOnly, Secure, SameSite=Lax, Path=/hrm, Max-Age=3600',/HttpOnly/.test(sc)&&/; Secure/.test(sc)&&/SameSite=Lax/.test(sc)&&/Path=\/hrm/.test(sc)&&/Max-Age=3600/.test(sc)&&!/Domain=/.test(sc),sc.replace(c1.value,'<v>'));
  s.ok('the clearing cookie expires at once',/Max-Age=0/.test(G.buildClearCookie())&&/hrm_gate=;/.test(G.buildClearCookie()));

  s.section('G4 access switch x role matrix (edge decision)');
  const mk=async role=>role===null?undefined:(await G.signCookie({uid:role==='qa'?G.QA_UID:'u-'+role,role,now:NOW},SECRET)).value;
  const dec=async(cookieVal,access,more)=>{
    const h=Object.assign({'sec-fetch-mode':'navigate','sec-fetch-dest':'document'},(more&&more.headers)||{});
    if(cookieVal)h.cookie='other=1; hrm_gate='+cookieVal;
    return G.gateDecision({url:(more&&more.url)||'https://site.test/hrm/payroll',method:(more&&more.method)||'GET',get:n=>h[n.toLowerCase()]||null,secret:(more&&'secret' in more)?more.secret:SECRET,access,now:NOW+5});
  };
  const expect={ // mode -> role -> allowed
    owner:{owner:1,manager:0,worker:0,qa:1,unapproved:0,none:0},
    managers:{owner:1,manager:1,worker:0,qa:1,unapproved:0,none:0},
    all:{owner:1,manager:1,worker:1,qa:1,unapproved:0,none:0},
  };
  for(const mode of ['owner','managers','all'])for(const role of ['owner','manager','worker','qa','unapproved','none']){
    const cv=await mk(role==='none'?null:role);
    const d=await dec(cv,mode);
    const allowed=d.action==='next';
    s.ok('HRM_ACCESS='+mode+' / '+role+' -> '+(expect[mode][role]?'served':'refused'),allowed===!!expect[mode][role],d.action+' '+(d.reason||''));
    if(!allowed)s.ok('  … a page load is redirected to the bootstrap, never served',d.action==='redirect'&&d.status===302&&d.location.startsWith('/hrm/enter.html'));
  }
  for(const raw of [undefined,'','OWNER ','Owner','nonsense','everyone','1','true','null']){
    const m=G.parseAccessMode(raw);
    s.ok('switch value '+JSON.stringify(raw)+' -> '+m+(m==='owner'?' (most restrictive)':''),m==='owner'||raw==='');
  }
  s.eq('"all" is only "all" when spelled so',G.parseAccessMode(' ALL '),'all');
  s.eq('"managers" parses',G.parseAccessMode('managers'),'managers');
  s.ok('no mode lets an unknown role in',!G.roleAllowed('all','unapproved')&&!G.roleAllowed('all',undefined)&&!G.roleAllowed('all','admin')&&!G.roleAllowed('all','store')&&!G.roleAllowed('all','viewer'));
  s.ok('qa passes the switch in every mode (read-only in the portal; the identity is pinned elsewhere)',['owner','managers','all',undefined,'junk'].every(m=>G.roleAllowed(m,'qa')));
  {
    const bad=await G.signCookie({uid:'u-someone',role:'qa',now:NOW},SECRET);
    for(const mode of ['owner','managers','all']){
      const d=await dec(bad.value,mode);
      s.ok('a signed qa cookie for any OTHER uid is refused (HRM_ACCESS='+mode+')',d.action==='redirect'&&d.reason==='role_not_allowed',d.action+' '+(d.reason||''));
    }
    const noSecret=await dec(await mk('qa'),'all',{secret:undefined});
    s.ok('a qa cookie with no secret configured is refused',noSecret.action==='redirect'&&noSecret.reason==='no_secret');
    const q=await mk('qa');const [qb,qs]=q.split('.');
    const qForged=b64u(JSON.stringify(Object.assign(JSON.parse(Buffer.from(qb,'base64url')),{role:'owner'})));
    const d2=await dec(qForged+'.'+qs,'owner');
    s.ok('a qa cookie edited to owner is refused (signature)',d2.action==='redirect'&&d2.reason==='bad_signature');
    const w2=await mk('worker');const [wb,ws]=w2.split('.');
    const toQa=b64u(JSON.stringify(Object.assign(JSON.parse(Buffer.from(wb,'base64url')),{role:'qa',uid:G.QA_UID})));
    const d3=await dec(toQa+'.'+ws,'all');
    s.ok('a worker cookie edited to qa is refused (signature)',d3.action==='redirect'&&d3.reason==='bad_signature');
    const st=await dec(await mk('qa'),'owner',{url:'https://site.test/hrm/_session'});
    s.ok('the status endpoint reports role qa',st.action==='json'&&st.body.ok===true&&st.body.role==='qa');
  }
  s.ok('the default switch (unset) is owner-only',G.roleAllowed(undefined,'owner')&&!G.roleAllowed(undefined,'manager')&&!G.roleAllowed(undefined,'worker'));

  s.section('G5 edge decision details');
  const ow=await mk('owner');
  let d=await dec(undefined,'all',{headers:{'sec-fetch-mode':'no-cors','sec-fetch-dest':'script'},url:'https://site.test/hrm/assets/index-abc.js'});
  s.ok('an asset without a cookie is 403, not a redirect',d.action==='forbid'&&d.status===403);
  d=await dec(ow,'owner',{headers:{'sec-fetch-mode':'no-cors','sec-fetch-dest':'script'},url:'https://site.test/hrm/assets/index-abc.js'});
  s.ok('an asset with an allowed cookie is served',d.action==='next');
  d=await dec(undefined,'all',{headers:{'sec-fetch-mode':undefined,'sec-fetch-dest':undefined,accept:'text/html,application/xhtml+xml'}});
  s.ok('an old browser (no Sec-Fetch) asking for text/html is treated as a page load',d.action==='redirect');
  d=await dec(undefined,'all',{headers:{'sec-fetch-mode':undefined,'sec-fetch-dest':undefined,accept:'*/*'}});
  s.ok('… and */* is not',d.action==='forbid');
  d=await dec(undefined,'owner',{method:'POST'});
  s.ok('a POST without a cookie is 403 (never a redirect)',d.action==='forbid'&&d.status===403);
  d=await dec(undefined,'owner',{url:'https://site.test/hrm/enter.html'});
  s.ok('the bootstrap page is served without a cookie',d.action==='next');
  d=await dec(undefined,'owner',{url:'https://site.test/hrm/enter.html',method:'POST'});
  s.ok('… but only for GET/HEAD',d.action==='forbid');
  for(const p of ['/hrm','/hrm/','/hrm/index.html','/hrm/leave','/hrm/enter.html/../index.html','/hrm/%2e%2e/hrm/index.html','/hrm/ENTER.html','/hrm/enter.htm','/hrm//enter.html','/hrm/enter.html/x']){
    d=await dec(undefined,'owner',{url:'https://site.test'+p});
    const served=d.action==='next';
    s.ok('no cookie, '+p+(p==='/hrm/enter.html/../index.html'||p==='/hrm/%2e%2e/hrm/index.html'?' (dot segments)':'')+' -> '+(served?'SERVED':'refused'),!served);
  }
  d=await dec(undefined,'owner',{url:'https://site.test/hrm/leave?tab=2'});
  s.eq('the redirect remembers where the person was going',d.location,'/hrm/enter.html?next='+encodeURIComponent('/hrm/leave?tab=2'));
  d=await dec(undefined,'owner',{url:'https://site.test/hrm/enter.html?next=https://evil.test'});
  s.ok('no open redirect: next is always a /hrm path',G.enterLocation('/hrm/x','?y=1').startsWith('/hrm/enter.html?next=%2Fhrm%2F')&&G.enterLocation('//evil.test','')==='/hrm/enter.html');
  d=await dec(ow,'owner',{url:'https://site.test/hrm/_session'});
  s.ok('/hrm/_session reports an allowed cookie',d.action==='json'&&d.body.ok===true&&d.body.role==='owner'&&typeof d.body.exp==='number');
  d=await dec(undefined,'owner',{url:'https://site.test/hrm/_session'});
  s.ok('… and says ok:false (200) with none',d.action==='json'&&d.status===200&&d.body.ok===false);
  d=await dec(await mk('worker'),'owner',{url:'https://site.test/hrm/_session'});
  s.ok('… and for a worker while the switch is owner',d.body.ok===false);
  d=await dec(ow,'owner',{url:'https://site.test/hrm/_session',method:'POST'});
  s.ok('… and refuses non-GET',d.status===405);
  d=await dec(ow,'owner',{secret:undefined});
  s.ok('no secret configured: even a well-formed cookie gets nothing (fail closed)',d.action==='redirect'&&d.reason==='no_secret');
  d=await dec(ow,'owner',{secret:'short'});
  s.ok('a short secret is the same as none',d.action==='redirect');
  d=await dec(ow,'owner',{secret:'x'.repeat(40)});
  s.ok('a cookie signed with another secret is refused',d.action==='redirect');
  const old=await G.signCookie({uid:'u',role:'owner',now:NOW-7200},SECRET);
  d=await dec(old.value,'owner');
  s.ok('an expired cookie is refused',d.action==='redirect'&&d.reason==='expired');
  d=await dec('garbage','owner');
  s.ok('a garbage cookie is refused',d.action==='redirect');
  d=await G.gateDecision({url:'https://site.test/elsewhere',method:'GET',get:()=>null,secret:SECRET,access:'all',now:NOW});
  s.ok('a path outside /hrm is not this gate\'s to allow',d.action==='forbid');

  s.section('G6 roles, generated table, project id');
  const defs=U.HRM_USER_ROLES;
  s.ok('claim owner|manager|worker is used',['owner','manager','worker'].every(x=>G.deriveRole({role:x},defs).role===x));
  s.eq('a claim wins over the table',G.deriveRole({role:'worker',email:'afnan@groovy.op',firebase:{sign_in_provider:'password'}},defs).role,'worker');
  s.eq('an unknown claim value is unapproved (not the table)',G.deriveRole({role:'store',email:'afnan@groovy.op',firebase:{sign_in_provider:'password'}},defs).role,'unapproved');
  s.eq('no claim: the table, by email',G.deriveRole({email:'Afnan@Groovy.op',firebase:{sign_in_provider:'password'}},defs).role,'owner');
  s.eq('no claim: a manager row',G.deriveRole({email:'mustafa@groovy.op',firebase:{sign_in_provider:'password'}},defs).role,'manager');
  s.eq('no claim: a worker row',G.deriveRole({email:'haris@groovy.op',firebase:{sign_in_provider:'password'}},defs).role,'worker');
  s.eq('no claim: raees (store) is a worker (D6 superseded 19 Dec 2026)',G.deriveRole({email:'raees@groovy.op',firebase:{sign_in_provider:'password'}},defs).role,'worker');
  s.eq('no claim: umair (fulfillment) is a worker',G.deriveRole({email:'umair@groovy.op',firebase:{sign_in_provider:'password'}},defs).role,'worker');
  s.ok('no claim: every non-owner/manager/qa table role EXCEPT the external partner roles maps to worker',defs.filter(d=>!['owner','manager','qa'].includes(d.role)&&d.role!=='denim_partner').every(d=>G.deriveRole({email:d.email,firebase:{sign_in_provider:'password'}},defs).role==='worker'));
  const denimDefs=defs.filter(d=>d.role==='denim_partner');
  s.ok('the table holds the external denim_partner logins',denimDefs.length>=1);
  s.ok('no claim: every denim_partner row is refused (table_role_not_portal), 19 Dec 2026',denimDefs.every(d=>{const r=G.deriveRole({email:d.email,firebase:{sign_in_provider:'password'}},defs);return r.role==='unapproved'&&r.reason==='table_role_not_portal'}));
  s.eq('a role claim still overrides the table for a denim_partner email',G.deriveRole({role:'worker',email:denimDefs[0].email,firebase:{sign_in_provider:'password'}},defs).role,'worker');
  s.eq('no claim: an owner row stays owner',G.deriveRole({email:'afnan@groovy.op',firebase:{sign_in_provider:'password'}},defs).role,'owner');
  s.eq('no claim: an email not in the table stays unapproved',G.deriveRole({email:'nobody@groovy.op',firebase:{sign_in_provider:'password'}},defs).role,'unapproved');
  const PW={sign_in_provider:'password'};
  s.eq('no claim: claude@groovy.op with the pinned QA uid is qa',G.deriveRole({email:'claude@groovy.op',sub:G.QA_UID,firebase:PW},defs).role,'qa');
  s.eq('no claim: claude@groovy.op with a DIFFERENT uid is unapproved',G.deriveRole({email:'claude@groovy.op',sub:'uid-other',firebase:PW},defs).role,'unapproved');
  s.eq('no claim: claude@groovy.op with no uid is unapproved',G.deriveRole({email:'claude@groovy.op',firebase:PW},defs).role,'unapproved');
  s.eq('the pinned QA uid with another email is not qa',G.deriveRole({email:'afnan@groovy.op',sub:G.QA_UID,firebase:PW},defs).role,'owner');
  s.eq('no claim: the QA row needs the password provider',G.deriveRole({email:'claude@groovy.op',sub:G.QA_UID,firebase:{sign_in_provider:'google.com'}},defs).role,'unapproved');
  s.eq('a role claim qa on the real QA identity is qa',G.deriveRole({role:'qa',email:'claude@groovy.op',sub:G.QA_UID,firebase:PW},defs).role,'qa');
  s.eq('a role claim qa alone (no email) is unapproved',G.deriveRole({role:'qa',sub:G.QA_UID},defs).role,'unapproved');
  s.eq('a role claim qa on another email is unapproved',G.deriveRole({role:'qa',email:'afnan@groovy.op',sub:'uid-1',firebase:PW},defs).role,'unapproved');
  s.eq('a role claim qa on the QA email with another uid is unapproved',G.deriveRole({role:'QA',email:'claude@groovy.op',sub:'uid-x',firebase:PW},defs).role,'unapproved');
  s.eq('QA_EMAIL is the USER_DEFS qa row',defs.filter(d=>d.role==='qa').map(d=>d.email).join(),G.QA_EMAIL);
  const rules=read('firestore.rules');
  s.ok('QA_UID and QA_EMAIL equal the pins in firestore.rules isQa()',rules.includes("== '"+G.QA_EMAIL+"'")&&rules.includes("request.auth.uid == '"+G.QA_UID+"'"));
  s.eq('an unknown email is unapproved',G.deriveRole({email:'stranger@groovy.op',firebase:{sign_in_provider:'password'}},defs).role,'unapproved');
  s.eq('the right local part on another domain is unapproved',G.deriveRole({email:'afnan@evil.test',firebase:{sign_in_provider:'password'}},defs).role,'unapproved');
  s.eq('no email (anonymous) is unapproved',G.deriveRole({firebase:{sign_in_provider:'anonymous'}},defs).role,'unapproved');
  s.eq('a non-password provider does not use the table',G.deriveRole({email:'afnan@groovy.op',firebase:{sign_in_provider:'google.com'}},defs).role,'unapproved');
  s.eq('empty claims are unapproved',G.deriveRole({},defs).role,'unapproved');
  s.eq('null claims are unapproved',G.deriveRole(null,defs).role,'unapproved');
  // the table equals js/auth.js
  const src=read('js/auth.js');
  const st=src.indexOf('const USER_DEFS=[');const open=src.indexOf('[',st);const end=src.indexOf('\n];',open);
  const auth=new Function('return '+src.slice(open,end+2))();
  const want=auth.map(d=>({email:String(d.email).toLowerCase(),role:d.role}));
  s.ok('hrm-userdefs.mjs equals js/auth.js USER_DEFS (regenerate: cd hrm-portal && npm run gen:userdefs)',JSON.stringify(defs)===JSON.stringify(want),defs.length+' vs '+want.length);
  const idx=read('index.html');
  const live=idx.split('\n').find(l=>/groovy-gatepass\.firebaseapp\.com/.test(l))||'';
  const pid=/projectId:'([^']+)'/.exec(live);
  s.ok('PROJECT_ID is the projectId in index.html\'s live firebase config',!!pid&&pid[1]===G.PROJECT_ID,pid&&pid[1]);
  const key=/apiKey:'([^']+)'/.exec(live);
  s.ok('WEB_API_KEY is the public apiKey in index.html\'s live firebase config',!!key&&key[1]===G.WEB_API_KEY);
  s.eq('the certificate URL is Google\'s securetoken set',G.GOOGLE_CERTS_URL,'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');

  // Role codes (claims.r) open nothing here: who gets into the portal, and as what, is decided as before.
  {
    const C=require('../js/roles-core.js').ROL_TABLE.map(x=>x.code),base=[{email:'testa@groovy.op'},{email:'testa@groovy.op',role:'worker'},{email:'testa@groovy.op',role:'manager'},{email:'afnan@groovy.op'},{}];
    const role=c=>JSON.stringify(G.deriveRole(Object.assign({firebase:{sign_in_provider:'password'}},c),U.HRM_USER_ROLES)),bad=[];
    base.forEach(b=>C.forEach(c=>{if(role(Object.assign({r:[c]},b))!==role(b))bad.push(c);}));
    s.eq('a role code in the token changes no portal role, whichever code and whichever login',bad.join(),'');
    s.eq('a login with codes and no role of its own is still not let in',role({email:'testa@groovy.op',r:C}),role({email:'testa@groovy.op'}));
  }

  s.section('G7 hrm-session handler');
  const fn=require(path.join(ROOT,'netlify/functions/hrm-session.js'));
  const mkDeps=(env,extra)=>Object.assign({env:env,now:NOW,fetchKeys,limiter:G.createRateLimiter({max:30}),failLimiter:G.createRateLimiter({max:10})},extra||{});
  const ev=(tok,more)=>Object.assign({httpMethod:'POST',headers:Object.assign({host:'site.test','x-nf-client-connection-ip':'1.2.3.4'},tok?{authorization:'Bearer '+tok}:{})},more||{});
  const tokFor=(email,extra)=>jwt(kp.privateKey,goodClaims(Object.assign({email,sub:'uid-'+email},extra||{})));
  const ENV=a=>({HRM_COOKIE_SECRET:SECRET,HRM_ACCESS:a});
  let res=await fn._handle(ev(tokFor('afnan@groovy.op')),mkDeps(ENV(undefined)));
  s.ok('owner, default switch -> 200 and a cookie',res.statusCode===200&&/hrm_gate=/.test(res.headers['Set-Cookie']));
  const issued=/hrm_gate=([^;]+)/.exec(res.headers['Set-Cookie'])[1];
  vc=await G.verifyCookie(issued,SECRET,NOW+1);
  s.ok('… the cookie names the uid and the role',vc.ok&&vc.payload.uid==='uid-afnan@groovy.op'&&vc.payload.role==='owner'&&vc.payload.exp===NOW+3600);
  s.ok('… HttpOnly Secure SameSite=Lax',/HttpOnly/.test(res.headers['Set-Cookie'])&&/Secure/.test(res.headers['Set-Cookie'])&&/SameSite=Lax/.test(res.headers['Set-Cookie']));
  res=await fn._handle(ev(tokFor('mustafa@groovy.op')),mkDeps(ENV('owner')));
  s.ok('manager, owner-only switch -> 403 and NO cookie issued',res.statusCode===403&&!/hrm_gate=[^;\s]/.test(res.headers['Set-Cookie']||''));
  res=await fn._handle(ev(tokFor('haris@groovy.op')),mkDeps(ENV('managers')));
  s.ok('worker, managers switch -> 403, no cookie',res.statusCode===403&&!/hrm_gate=[^;\s]/.test(res.headers['Set-Cookie']||''));
  res=await fn._handle(ev(tokFor('haris@groovy.op')),mkDeps(ENV('all')));
  s.ok('worker, all -> 200',res.statusCode===200&&JSON.parse(res.body).role==='worker');
  // --- Owner act-as (D6b, 20 Dec 2026): the token is a custom-token sign-in for the TARGET uid, no email claim: role by accounts:lookup.
  const actTok=(email,extra)=>tokFor(undefined,Object.assign({sub:'uid-'+email,email:undefined,firebase:{sign_in_provider:'custom'},actAs:'uid-owner',actAsExp:(NOW+1800)*1000,actId:'L1'},extra||{}));
  const actDeps=(email,access)=>mkDeps(ENV(access),{lookup:async()=>({localId:'uid-'+email,email})});
  const noCkA=r=>!/hrm_gate=[^;\s]/.test(r.headers['Set-Cookie']||'');
  const cookieOf=async(r)=>{const m=/hrm_gate=([^;]+)/.exec(r.headers['Set-Cookie']||'');return m?await G.verifyCookie(m[1],SECRET,NOW+1):null};
  res=await fn._handle(ev(actTok('haris@groovy.op')),actDeps('haris@groovy.op','all'));
  vc=await cookieOf(res);
  s.ok('act-as worker token (valid actAsExp, all) -> 200 as worker',res.statusCode===200&&JSON.parse(res.body).role==='worker');
  s.ok('… cookie exp <= actAsExp (NOW+1800), not the 1 hour',vc&&vc.ok&&vc.payload.exp<=NOW+1800&&vc.payload.exp===NOW+1800);
  s.ok('… signed payload carries acting:true and actId, uid is the target',vc.payload.acting===true&&vc.payload.actId==='L1'&&vc.payload.uid==='uid-haris@groovy.op');
  s.ok('… Max-Age matches the shortened exp',/Max-Age=1800;/.test(res.headers['Set-Cookie']));
  res=await fn._handle(ev(actTok('haris@groovy.op',{actAsExp:(NOW+7200)*1000})),actDeps('haris@groovy.op','all'));
  vc=await cookieOf(res);
  s.ok('a far-future actAsExp is still capped by the normal 1 hour TTL',res.statusCode===200&&vc.payload.exp===NOW+3600);
  s.ok('… and the cookie is rejected after actAsExp (verifyCookie expired)',(await G.verifyCookie((/hrm_gate=([^;]+)/.exec((await fn._handle(ev(actTok('haris@groovy.op')),actDeps('haris@groovy.op','all'))).headers['Set-Cookie']))[1],SECRET,NOW+1800)).reason==='expired');
  {
    const r=await fn._handle(ev(actTok('haris@groovy.op')),actDeps('haris@groovy.op','all'));
    const val=/hrm_gate=([^;]+)/.exec(r.headers['Set-Cookie'])[1];
    const gd=(now,access)=>G.gateDecision({url:'https://site.test/hrm/leave',method:'GET',get:n=>({cookie:'hrm_gate='+val,'sec-fetch-mode':'navigate','sec-fetch-dest':'document'})[n.toLowerCase()]||null,secret:SECRET,access:access||'all',now});
    s.eq('edge logic: acting cookie serves before actAsExp',(await gd(NOW+1799)).action,'next');
    s.eq('edge logic: acting cookie redirects to enter at actAsExp',(await gd(NOW+1800)).action,'redirect');
    s.eq('edge logic: acting cookie redirects after actAsExp',(await gd(NOW+2500)).action,'redirect');
    s.eq('edge logic: HRM_ACCESS=owner still blocks the acting worker cookie',(await gd(NOW+10,'owner')).action,'redirect');
  }
  for(const [label,extra] of [['missing actAsExp',{actAsExp:undefined}],['expired actAsExp',{actAsExp:(NOW-1)*1000}],['actAsExp == now',{actAsExp:NOW*1000}],['string actAsExp',{actAsExp:String((NOW+1800)*1000)}],['NaN-like actAsExp',{actAsExp:'soon'}],['null actAsExp',{actAsExp:null}],['missing actId',{actId:undefined}],['missing actAs',{actAs:undefined}]]){
    res=await fn._handle(ev(actTok('haris@groovy.op',extra)),actDeps('haris@groovy.op','all'));
    s.ok('act-as token with '+label+' -> 403, no cookie',res.statusCode===403&&noCkA(res));
  }
  res=await fn._handle(ev(actTok('haris@groovy.op')),actDeps('haris@groovy.op','owner'));
  s.ok('HRM_ACCESS=owner still refuses an acting worker (403, no cookie)',res.statusCode===403&&noCkA(res));
  res=await fn._handle(ev(actTok('haris@groovy.op')),actDeps('haris@groovy.op','managers'));
  s.ok('HRM_ACCESS=managers still refuses an acting worker',res.statusCode===403&&noCkA(res));
  res=await fn._handle(ev(actTok('baberb26@gmail.com')),actDeps('baberb26@gmail.com','all'));
  s.ok('acting as a denim_partner target -> 403, no cookie',res.statusCode===403&&noCkA(res));
  res=await fn._handle(ev(actTok('afnan@groovy.op')),actDeps('afnan@groovy.op','all'));
  vc=await cookieOf(res);
  s.ok('acting as an owner target keeps owner (never more, never less), cookie still capped',res.statusCode===200&&vc.payload.role==='owner'&&vc.payload.exp===NOW+1800);
  res=await fn._handle(ev(actTok('mustafa@groovy.op')),actDeps('mustafa@groovy.op','all'));
  vc=await cookieOf(res);
  s.ok('acting as a manager target is manager only',res.statusCode===200&&vc.payload.role==='manager');
  res=await fn._handle(ev(actTok('haris@groovy.op')),mkDeps(ENV('all'),{lookup:async()=>({localId:'uid-someone-else',email:'afnan@groovy.op'})}));
  s.ok('acting token whose lookup names another uid (cannot borrow the owner role) -> 403, no cookie',res.statusCode===403&&noCkA(res));
  res=await fn._handle(ev(actTok('haris@groovy.op')),mkDeps(ENV('all'),{lookup:async()=>{throw new Error('down')}}));
  s.ok('acting token with the lookup down -> 403, no cookie (fails closed)',res.statusCode===403&&noCkA(res));
  res=await fn._handle(ev(actTok('haris@groovy.op',{role:'owner'})),actDeps('haris@groovy.op','all'));
  vc=await cookieOf(res);
  s.ok('claim role path is the normal one (a role claim on the target would count as for a normal sign-in)',res.statusCode===200&&vc.payload.role==='owner');
  s.ok('signCookie refuses an acting session whose end is not in the future',await G.signCookie({uid:'u',role:'worker',now:NOW,acting:{id:'x',untilSec:NOW}},SECRET).then(()=>false,()=>true));
  s.ok('signCookie without acting is unchanged (1 hour, no acting field)',await G.signCookie({uid:'u',role:'worker',now:NOW},SECRET).then(r=>r.payload.exp===NOW+3600&&!('acting' in r.payload)));
  res=await fn._handle(ev(tokFor('raees@groovy.op')),mkDeps(ENV('all')));
  s.ok('store role (worker since 19 Dec 2026), all -> 200 as worker',res.statusCode===200&&JSON.parse(res.body).role==='worker');
  res=await fn._handle(ev(tokFor('raees@groovy.op')),mkDeps(ENV('managers')));
  s.ok('store role, managers switch -> 403 (worker is not a manager)',res.statusCode===403);
  res=await fn._handle(ev(tokFor('umair@groovy.op')),mkDeps(ENV('all')));
  s.ok('fulfillment role (umair), all -> 200 as worker',res.statusCode===200&&JSON.parse(res.body).role==='worker');
  res=await fn._handle(ev(tokFor('baberb26@gmail.com')),mkDeps(ENV('all')));
  s.ok('external denim_partner (babar), all -> 403, no cookie',res.statusCode===403&&!/hrm_gate=[^;\s]/.test(res.headers['Set-Cookie']||''));
  res=await fn._handle(ev(tokFor('stranger@groovy.op')),mkDeps(ENV('all')));
  s.ok('unknown account, all -> 403',res.statusCode===403);
  const qaTok=(extra)=>tokFor('claude@groovy.op',Object.assign({sub:G.QA_UID},extra||{}));
  for(const mode of [undefined,'owner','managers','all','garbage']){
    res=await fn._handle(ev(qaTok()),mkDeps(ENV(mode)));
    const ck=/hrm_gate=([^;]+)/.exec(res.headers['Set-Cookie']||'');
    const qv=ck?await G.verifyCookie(ck[1],SECRET,NOW+1):null;
    s.ok('QA account, HRM_ACCESS='+mode+' -> 200, cookie role qa, uid pinned',res.statusCode===200&&JSON.parse(res.body).role==='qa'&&qv&&qv.ok&&qv.payload.role==='qa'&&qv.payload.uid===G.QA_UID);
  }
  res=await fn._handle(ev(tokFor('claude@groovy.op')),mkDeps(ENV('all')));
  s.ok('claude@groovy.op with a different uid -> 403, no cookie',res.statusCode===403&&!/hrm_gate=[^;\s]/.test(res.headers['Set-Cookie']||''));
  res=await fn._handle(ev(tokFor('stranger@groovy.op',{role:'qa',sub:G.QA_UID})),mkDeps(ENV('all')));
  s.ok('a qa role claim on another email (a forged claim) -> 403, no cookie',res.statusCode===403&&!/hrm_gate=[^;\s]/.test(res.headers['Set-Cookie']||''));
  res=await fn._handle(ev(qaTok()),mkDeps({HRM_ACCESS:'all'}));
  s.ok('QA account with no HRM_COOKIE_SECRET -> 503, no cookie (still closed)',res.statusCode===503&&!res.headers['Set-Cookie']);
  res=await fn._handle(ev(jwt(kp.privateKey,goodClaims({email:'claude@groovy.op',sub:G.QA_UID,exp:NOW-5}))),mkDeps(ENV('all')));
  s.ok('an expired QA token -> 401, no cookie',res.statusCode===401&&!res.headers['Set-Cookie']);
  res=await fn._handle(ev(tokFor('afnan@groovy.op')),mkDeps(ENV('all')));
  s.ok('afnan unchanged: owner cookie',res.statusCode===200&&JSON.parse(res.body).role==='owner');
  res=await fn._handle(ev(tokFor('stranger@groovy.op',{role:'owner'})),mkDeps(ENV(undefined)));
  s.ok('a role CLAIM owner is honoured over the table',res.statusCode===200);
  res=await fn._handle(ev(tokFor('afnan@groovy.op')),mkDeps({HRM_ACCESS:'owner'}));
  s.ok('no HRM_COOKIE_SECRET -> 503, no cookie (closed)',res.statusCode===503&&!res.headers['Set-Cookie']);
  res=await fn._handle(ev(tokFor('afnan@groovy.op')),mkDeps({HRM_COOKIE_SECRET:'short'}));
  s.ok('a short secret -> 503',res.statusCode===503);
  res=await fn._handle(ev(null),mkDeps(ENV('all')));
  s.ok('no Authorization header -> 401',res.statusCode===401);
  res=await fn._handle(ev(jwt(kp.privateKey,goodClaims({exp:NOW-5}))),mkDeps(ENV('all')));
  s.ok('expired token -> 401, no cookie, nothing about why',res.statusCode===401&&!res.headers['Set-Cookie']&&!/expired/.test(res.body));
  res=await fn._handle(ev('not.a.token'),mkDeps(ENV('all')));
  s.ok('garbage token -> 401',res.statusCode===401);
  res=await fn._handle(Object.assign(ev(tokFor('afnan@groovy.op')),{httpMethod:'GET'}),mkDeps(ENV('all')));
  s.ok('GET -> 405',res.statusCode===405);
  res=await fn._handle(Object.assign(ev(null),{httpMethod:'DELETE'}),mkDeps(ENV('all')));
  s.ok('DELETE clears the cookie',res.statusCode===200&&/Max-Age=0/.test(res.headers['Set-Cookie']));
  res=await fn._handle(ev(tokFor('afnan@groovy.op'),{headers:{host:'site.test',origin:'https://evil.test',authorization:'Bearer '+tokFor('afnan@groovy.op')}}),mkDeps(ENV('all')));
  s.ok('a cross-site Origin -> 403',res.statusCode===403);
  res=await fn._handle(ev(tokFor('afnan@groovy.op'),{headers:{host:'site.test',origin:'https://site.test',authorization:'Bearer '+tokFor('afnan@groovy.op')}}),mkDeps(ENV('all')));
  s.ok('the same-site Origin is fine',res.statusCode===200);
  const d1=mkDeps(ENV('all'),{limiter:G.createRateLimiter({max:3})});
  const codes=[];for(let i=0;i<5;i++)codes.push((await fn._handle(ev(tokFor('afnan@groovy.op')),d1)).statusCode);
  s.ok('the 4th request in a minute from one IP is 429',codes.join()==='200,200,200,429,429',codes.join());
  const d2=mkDeps(ENV('all'));const codes2=[];
  for(let i=0;i<12;i++)codes2.push((await fn._handle(ev('x.y.z'),d2)).statusCode);
  s.ok('bad tokens are cut off after 10 a minute (then 429, even for a good token)',codes2.slice(0,10).every(c=>c===401)&&codes2[10]===429,codes2.join());
  res=await fn._handle(ev(tokFor('afnan@groovy.op')),d2);
  s.eq('… the good token from the same IP waits too',res.statusCode,429);
  s.ok('a different IP is unaffected',(await fn._handle(ev(tokFor('afnan@groovy.op'),{headers:{host:'site.test','x-nf-client-connection-ip':'9.9.9.9',authorization:'Bearer '+tokFor('afnan@groovy.op')}}),d2)).statusCode===200);
  const rl=G.createRateLimiter({windowMs:1000,max:1});
  s.ok('the limiter window resets',rl.hit('a',0).ok&&!rl.hit('a',10).ok&&rl.hit('a',1500).ok);

  s.section('G7b passkey / custom-token sign-in: role by accounts:lookup');
  const CU={sign_in_provider:'custom'};
  const noEmail=(sub,extra)=>Object.assign({sub,firebase:CU},extra||{});
  const rr=(claims,lk)=>G.resolveRole(claims,defs,'tok.tok.tok',lk);
  const lkOf=(email,localId)=>async()=>({localId,email});
  let pr=await rr(noEmail('uid-ammar'),lkOf('Ammar@Groovy.op','uid-ammar'));
  s.ok('custom provider, no email, lookup owner row -> owner (source lookup)',pr.role==='owner'&&pr.source==='lookup');
  s.eq('… manager row',(await rr(noEmail('u2'),lkOf('mustafa@groovy.op','u2'))).role,'manager');
  s.eq('… worker row',(await rr(noEmail('u3'),lkOf('haris@groovy.op','u3'))).role,'worker');
  pr=await rr(noEmail('uid-ammar'),lkOf('ammar@groovy.op','uid-OTHER'));
  s.ok('lookup returns another localId -> refused',pr.role==='unapproved'&&pr.reason==='lookup_uid_mismatch');
  pr=await rr(noEmail('uid-ammar'),async()=>{throw new Error('boom')});
  s.ok('lookup throws -> refused',pr.role==='unapproved'&&pr.reason==='lookup_failed');
  pr=await rr(noEmail('uid-ammar'),async()=>null);
  s.ok('lookup returns nothing -> refused',pr.role==='unapproved'&&pr.reason==='lookup_failed');
  pr=await rr(noEmail('uid-ammar'),lkOf('',"uid-ammar"));
  s.ok('lookup without an email -> refused',pr.role==='unapproved'&&pr.reason==='lookup_no_email');
  pr=await rr(noEmail('u4'),lkOf('stranger@groovy.op','u4'));
  s.ok('email not in USER_DEFS -> refused',pr.role==='unapproved'&&pr.reason==='email_not_in_table');
  pr=await rr(noEmail('u5'),lkOf('raees@groovy.op','u5'));
  s.ok('email of a store role -> worker (lookup path)',pr.role==='worker'&&pr.reason===null);
  pr=await rr(noEmail('u7'),lkOf('baberb26@gmail.com','u7'));
  s.ok('email of a denim_partner -> refused (lookup path)',pr.role==='unapproved'&&pr.reason==='table_role_not_portal');
  pr=await rr(noEmail('u6'),undefined);
  s.ok('no lookup function -> refused',pr.role==='unapproved'&&pr.reason==='lookup_unavailable');
  pr=await rr(Object.assign(noEmail('uid-ammar'),{email:'ammar@groovy.op'}),lkOf('stranger@groovy.op','uid-ammar'));
  s.ok('a custom token with an email claim is not trusted: the lookup decides',pr.role==='unapproved');
  s.eq('qa via lookup with the pinned uid -> qa',(await rr(noEmail(G.QA_UID),lkOf('claude@groovy.op',G.QA_UID))).role,'qa');
  pr=await rr(noEmail('uid-x'),lkOf('claude@groovy.op','uid-x'));
  s.ok('qa email via lookup with another uid -> refused (pin holds)',pr.role==='unapproved'&&pr.reason==='qa_unpinned');
  s.eq('a role claim still wins and needs no lookup',(await rr(noEmail('u7',{role:'manager'}),async()=>{throw new Error('no call')})).role,'manager');
  let called=0;
  pr=await rr({email:'afnan@groovy.op',sub:'u8',firebase:PW},async()=>{called++;return {};});
  s.ok('password with email: table path unchanged, no lookup call',pr.role==='owner'&&called===0);
  s.eq('password without email goes through the lookup',(await rr({sub:'u9',firebase:PW},lkOf('afnan@groovy.op','u9'))).role,'owner');
  pr=await rr({sub:'u10',firebase:{sign_in_provider:'anonymous'}},async()=>{called++;return {localId:'u10',email:'afnan@groovy.op'};});
  s.ok('anonymous / google providers never reach the lookup',pr.role==='unapproved'&&called===0);
  // the production lookup
  const mkRes=(status,body)=>({ok:status===200,status,json:async()=>body});
  let seen=null;
  const lk=G.createIdentityLookup({fetchImpl:async(url,o)=>{seen={url,o};return mkRes(200,{users:[{localId:'a',email:'ammar@groovy.op'}]});},referer:'https://site.test/'});
  const out=await lk('the.id.token');
  s.ok('lookup posts the id token to accounts:lookup with the public key, 200 -> {localId,email}',out.localId==='a'&&out.email==='ammar@groovy.op'&&seen.url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+G.WEB_API_KEY)&&JSON.parse(seen.o.body).idToken==='the.id.token'&&seen.o.headers.Referer==='https://site.test/');
  let bad2=false;try{await G.createIdentityLookup({fetchImpl:async()=>mkRes(400,{})})('t');}catch{bad2=true;}
  s.ok('lookup: a non-200 rejects',bad2);
  bad2=false;try{await G.createIdentityLookup({fetchImpl:async()=>mkRes(200,{users:[]})})('t');}catch{bad2=true;}
  s.ok('lookup: no user rejects',bad2);
  bad2=false;const t0=Date.now();
  try{await G.createIdentityLookup({timeoutMs:50,fetchImpl:(u,o)=>new Promise((_,rej)=>o.signal.addEventListener('abort',()=>rej(new Error('aborted'))))})('t');}catch{bad2=true;}
  s.ok('lookup: times out and rejects (abort)',bad2&&Date.now()-t0<2000);
  // the handler
  const logs=[];const origLog=console.log;console.log=(...a)=>{logs.push(a.join(' '));};
  const pk=(sub,extra)=>jwt(kp.privateKey,goodClaims(Object.assign({sub,firebase:CU},extra||{})));
  const withLk=(env,l)=>mkDeps(env,{lookup:l});
  const noCookie=x=>!/hrm_gate=[^;\s]/.test(x.headers['Set-Cookie']||'');
  try{
    for(const [mode,want] of [[undefined,200],['owner',200],['managers',200],['all',200]]){
      res=await fn._handle(ev(pk('uid-ammar')),withLk(ENV(mode),lkOf('ammar@groovy.op','uid-ammar')));
      s.ok('passkey owner, HRM_ACCESS='+mode+' -> '+want+' and an owner cookie',res.statusCode===want&&JSON.parse(res.body).role==='owner'&&/hrm_gate=/.test(res.headers['Set-Cookie']));
    }
    res=await fn._handle(ev(pk('u2')),withLk(ENV('owner'),lkOf('mustafa@groovy.op','u2')));
    s.ok('passkey manager, owner mode -> 403, no cookie',res.statusCode===403&&noCookie(res));
    res=await fn._handle(ev(pk('u2')),withLk(ENV('managers'),lkOf('mustafa@groovy.op','u2')));
    s.ok('passkey manager, managers mode -> 200',res.statusCode===200&&JSON.parse(res.body).role==='manager');
    res=await fn._handle(ev(pk('u3')),withLk(ENV('managers'),lkOf('haris@groovy.op','u3')));
    s.ok('passkey worker, managers mode -> 403',res.statusCode===403&&noCookie(res));
    res=await fn._handle(ev(pk('u3')),withLk(ENV('all'),lkOf('haris@groovy.op','u3')));
    s.ok('passkey worker, all mode -> 200',res.statusCode===200&&JSON.parse(res.body).role==='worker');
    for(const mode of [undefined,'owner','all']){
      res=await fn._handle(ev(pk(G.QA_UID)),withLk(ENV(mode),lkOf('claude@groovy.op',G.QA_UID)));
      s.ok('passkey qa (pinned), HRM_ACCESS='+mode+' -> 200 role qa',res.statusCode===200&&JSON.parse(res.body).role==='qa');
    }
    logs.length=0;
    res=await fn._handle(ev(pk('uid-ammar')),withLk(ENV('all'),lkOf('ammar@groovy.op','uid-OTHER')));
    s.ok('passkey, lookup localId mismatch -> 403, no cookie, logged with a reason code',res.statusCode===403&&noCookie(res)&&logs.some(l=>/refused: role_lookup_uid_mismatch provider=custom mode=all/.test(l)));
    logs.length=0;
    res=await fn._handle(ev(pk('uid-ammar')),withLk(ENV('all'),async()=>{throw new Error('timeout')}));
    s.ok('passkey, lookup fails -> 403, no cookie, logged',res.statusCode===403&&noCookie(res)&&logs.some(l=>/role_lookup_failed/.test(l)));
    res=await fn._handle(ev(pk('u4')),withLk(ENV('all'),lkOf('stranger@groovy.op','u4')));
    s.ok('passkey, email not in USER_DEFS -> 403',res.statusCode===403&&noCookie(res));
    res=await fn._handle(ev(pk('uid-x')),withLk(ENV('all'),lkOf('claude@groovy.op','uid-x')));
    s.ok('passkey, claude@groovy.op with another uid -> 403 (qa pin)',res.statusCode===403&&noCookie(res));
    logs.length=0;
    res=await fn._handle(ev(tokFor('mustafa@groovy.op')),mkDeps(ENV('owner')));
    s.ok('a mode refusal logs mode_denied',res.statusCode===403&&logs.some(l=>/refused: mode_denied provider=password mode=owner role=manager/.test(l)));
    logs.length=0;
    res=await fn._handle(ev(tokFor('afnan@groovy.op')),mkDeps({HRM_COOKIE_SECRET:'short'}));
    res=await fn._handle(ev(null),mkDeps(ENV('all')));
    res=await fn._handle(ev(jwt(kp.privateKey,goodClaims({exp:NOW-5}))),mkDeps(ENV('all')));
    s.ok('secret / bearer / token refusals each log one reason line',logs.length===3&&/secret_unusable/.test(logs[0])&&/no_bearer/.test(logs[1])&&/token_expired/.test(logs[2]));
    s.ok('no log line carries a token or an email',logs.concat(['x']).every(l=>!/@|eyJ|\.tok/.test(l)));
  }finally{console.log=origLog;}

  s.section('G8 wiring');
  const toml=read('netlify.toml');
  const tomlOk=(()=>{try{
    const py=cp.spawnSync('python3',['-c','import tomllib,json,sys;print(json.dumps(tomllib.load(open("netlify.toml","rb"))))'],{cwd:ROOT,encoding:'utf8'});
    if(py.status!==0)return null;return JSON.parse(py.stdout);}catch(e){return null;}})();
  if(tomlOk){
    const ef=tomlOk.edge_functions||[];
    s.ok('netlify.toml parses and declares edge_functions',Array.isArray(ef)&&ef.length>=2);
    s.ok('… /hrm/* is routed to hrm-gate',ef.some(e=>e.function==='hrm-gate'&&e.path==='/hrm/*'));
    s.ok('… and /hrm itself',ef.some(e=>e.function==='hrm-gate'&&e.path==='/hrm'));
    s.ok('… and every declaration names the one existing function',ef.every(e=>e.function==='hrm-gate'&&fs.existsSync(path.join(ROOT,'netlify/edge-functions',e.function+'.js'))));
  }else{
    s.ok('netlify.toml declares /hrm/* for hrm-gate (text check; python3 tomllib unavailable)',/\[\[edge_functions\]\]\s*\n\s*function = "hrm-gate"\s*\n\s*path = "\/hrm\/\*"/.test(toml));
  }
  const edge=read('netlify/edge-functions/hrm-gate.js');
  s.ok('the edge file imports the shared module and decides nothing itself',/from '\.\.\/lib\/hrm-gate\.mjs'/.test(edge)&&/gateDecision\(/.test(edge)&&edge.split('\n').length<60);
  s.ok('the edge file fails closed in a catch',/catch\s*\{\s*\n?\s*return refuse\(\)/.test(edge));
  s.ok('the edge file reads the two env vars by name',/HRM_COOKIE_SECRET/.test(edge)&&/HRM_ACCESS/.test(edge));
  const lib=read('netlify/lib/hrm-gate.mjs');
  s.ok('the shared module imports nothing (runs on Deno and Node)',!/^\s*import\s/m.test(lib)&&!/require\(/.test(lib)&&!/process\.env|Deno\./.test(lib));
  const fnSrc=read('netlify/functions/hrm-session.js');
  s.ok('hrm-session never logs a token or the secret',!/console\.(log|error)\([^)]*(token|secret|authorization)/i.test(fnSrc));
  return s;
};
