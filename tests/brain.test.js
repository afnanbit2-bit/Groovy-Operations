/* ─────────────────────────────────────────────────────────────────────────
   GRVY's Operating Brain: netlify/functions/brain.js, brain-upload.js, the
   /brain/ shell, the secrets scan and the generator's rules (tools/brain/).

   What this holds: only an owner gets the page and nobody else gets a byte;
   an upload needs the shared secret and FAILS CLOSED without one; a page
   that fails the secrets scan, or is not the Operating Brain, is never
   stored; the stored copy round-trips exactly; a newer upload replaces the
   old chunks; the shell holds no data; the service worker never caches it.
   Cannot prove: that Netlify and Firestore behave as the fake does (the
   first real upload is that test), or how fast the page draws on a person's
   GPU (tools/brain/smoke.mjs measures a floor in CI).
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const zlib=require('zlib');
const {suite,ROOT}=require('./harness');
const {loadFn,TOKENS,FAKE_SA,withEnv}=require('./ma-fake-admin');
const {scan}=require('../netlify/lib/brain-scan.js');
const J=v=>JSON.stringify(v);
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');

const UP='u'.repeat(32);
const ENV={FIREBASE_SERVICE_ACCOUNT:FAKE_SA,BRAIN_UPLOAD_TOKEN:UP};
const PAGE="<!DOCTYPE html><html><head><title>GRVY's Operating Brain</title></head><body><p id=\"built\">Built 1 Jan 2027 UTC from main abc1234</p><script>const D=\"x\"</script></body></html>";
const post=(o,token)=>({httpMethod:'POST',headers:token===null?{}:{authorization:'Bearer '+(token||UP)},body:J(o)});
const gz=h=>zlib.gzipSync(Buffer.from(h||PAGE)).toString('base64');
const body=(h,o)=>Object.assign({gz:gz(h||PAGE),commit:'abc1234def',builtAt:'2027-01-01T00:00:00Z',build:'1 Jan 2027 UTC from main abc1234'},o||{});
async function run(fn,ev,now){const r=await fn._handle(ev,now||1000);let b=null;try{b=JSON.parse(r.body);}catch(e){}return{status:r.statusCode,headers:r.headers||{},raw:r.body,body:b};}
const get=t=>({httpMethod:'GET',headers:t===null?{}:{authorization:'Bearer '+t}});

module.exports=async function(){
  const s=suite('brain');

  await withEnv(ENV,async()=>{
    s.section('upload: the shared secret, and failing closed');
    {
      const st={tokens:TOKENS};const up=loadFn('netlify/functions/brain-upload.js',st);
      s.eq('no token sent: 401',(await run(up,post(body(),null))).status,401);
      s.eq('wrong token: 401',(await run(up,post(body(),'w'.repeat(32)))).status,401);
      s.eq('an owner ID token is not the upload secret: 401',(await run(up,post(body(),'t_afnan'))).status,401);
      s.eq('GET: 405',(await run(up,{httpMethod:'GET',headers:{}})).status,405);
      s.ok('nothing was written by any refusal',Object.keys(st.docs||{}).filter(k=>k.indexOf('brain_pages/')===0).length===0);
      await withEnv({BRAIN_UPLOAD_TOKEN:undefined},async()=>{
        const r=await run(up,post(body(),UP));
        s.eq('secret not set on the server: 503, even with a token sent',r.status,503);
      });
      await withEnv({BRAIN_UPLOAD_TOKEN:UP+'\n'},async()=>{
        s.eq('a secret saved with a trailing line break still matches: not 401',(await run(up,post(body(),UP))).status===401,false);
      });
      await withEnv({BRAIN_UPLOAD_TOKEN:'short'},async()=>{
        s.eq('a too-short secret counts as not set: 503',(await run(up,post(body(),'short'))).status,503);
      });
    }

    s.section('upload: what is refused before it is stored');
    {
      const st={tokens:TOKENS};const up=loadFn('netlify/functions/brain-upload.js',st);
      const stored=()=>Object.keys(st.docs||{}).filter(k=>k.indexOf('brain_pages/')===0);
      s.eq('not JSON: 400',(await run(up,{httpMethod:'POST',headers:{authorization:'Bearer '+UP},body:'nope'})).status,400);
      s.eq('no commit: 400',(await run(up,post({gz:gz()}))).status,400);
      s.eq('a commit that is not hex: 400',(await run(up,post(body(null,{commit:'../x'})))).status,400);
      s.eq('not gzip: 400',(await run(up,post(body(null,{gz:Buffer.from('plain').toString('base64')})))).status,400);
      s.eq('some other page: 422',(await run(up,post(body('<html><title>x</title></html>')))).status,422);
      const leaky=PAGE.replace('const D="x"','const D="mail ops@example.com"');
      const r=await run(up,post(body(leaky)));
      s.eq('a page with an outside e-mail address: 422',r.status,422);
      s.eq('… and the answer says secrets',(r.body||{}).code,'secrets');
      s.eq('nothing stored after all of that',stored().length,0);
    }

    s.section('upload then serve: round trip, owners only');
    {
      const {QA_EMAIL,QA_UID}=require('../netlify/lib/bridge-core.js');
      const TK=Object.assign({t_qa:{uid:QA_UID,email:QA_EMAIL},t_qa_other:{uid:'someone-else',email:QA_EMAIL}},TOKENS);
      const st={tokens:TK};const up=loadFn('netlify/functions/brain-upload.js',st);const br=loadFn('netlify/functions/brain.js',st);
      const big=PAGE.replace('const D="x"','const D="'+Array.from(require('crypto').randomBytes(1000000),(b,i)=>i%40===39?' ':String.fromCharCode(97+b%26)).join('')+'"');
      const r=await run(up,post(body(big)),5000);
      s.eq('upload 200',r.status,200);
      s.ok('a page this size is split into more than one chunk, all under 1 MB',r.body.parts>1&&Object.keys(st.docs).every(k=>J(st.docs[k]).length<900000),J(r.body));
      const cur=st.docs['brain_pages/current']||{};
      s.eq('current points at the new generation',cur.gen,r.body.gen);
      s.eq('current keeps the commit',cur.commit,'abc1234def');
      s.eq('no client-readable data is added elsewhere',Object.keys(st.docs).filter(k=>k.indexOf('brain_pages/')!==0).length,0);

      const a=await run(br,get('t_afnan'));
      s.eq('Afnan: 200',a.status,200);
      s.eq('… the exact page, byte for byte',a.raw,big);
      s.ok('… served as html, no-store, noindex',/text\/html/.test(a.headers['Content-Type'])&&a.headers['Cache-Control']==='no-store'&&/noindex/.test(a.headers['X-Robots-Tag']));
      s.eq('the QA test login (email and uid both pinned): 200, read only',(await run(br,get('t_qa'))).status,200);
      s.eq('the QA email on another uid: refused',(await run(br,get('t_qa_other'))).status,403);
      s.eq('Ammar: 200',(await run(br,get('t_ammar'))).status,200);
      const no=await run(br,get(null));
      s.eq('no token: 401',no.status,401);
      s.ok('… and not one byte of the page in the refusal',no.raw.indexOf('const D')<0);
      for(const t of ['t_mustafa','t_raees','t_noemail','t_ammar_mixed','t_afnan_caps','t_qa_other','garbage']){
        const x=await run(br,get(t));
        s.ok(t+': refused with no page',(x.status===403||x.status===401)&&x.raw.indexOf('const D')<0,x.status);
      }
      s.eq('POST to the page: 405',(await run(br,{httpMethod:'POST',headers:{authorization:'Bearer t_afnan'}})).status,405);

      const old=Object.keys(st.docs).filter(k=>k!=='brain_pages/current');
      const r2=await run(up,post(body(PAGE,{commit:'fffffff0'})),9000);
      s.eq('a newer upload: 200',r2.status,200);
      s.ok('the old chunks are gone, only the new generation remains',old.every(k=>st.docs[k]===undefined)&&Object.keys(st.docs).length===r2.body.parts+1,Object.keys(st.docs).join(','));
      s.eq('serve now returns the new page',(await run(br,get('t_ammar'))).raw,PAGE);
    }

    s.section('serve: nothing stored, or damaged');
    {
      const st={tokens:TOKENS};const br=loadFn('netlify/functions/brain.js',st);
      s.eq('nothing uploaded yet: 404',(await run(br,get('t_afnan'))).status,404);
      st.docs={'brain_pages/current':{gen:'g',parts:2,commit:'abc1234'},'brain_pages/g_0':{b64:'AAAA'}};
      s.eq('a missing chunk: 503',(await run(br,get('t_afnan'))).status,503);
      st.docs['brain_pages/g_1']={b64:'AAAA'};
      s.eq('chunks that are not gzip: 503',(await run(br,get('t_afnan'))).status,503);
      s.eq('an owner is still needed to learn that: a stranger gets 403',(await run(br,get('t_mustafa'))).status,403);
    }
    await withEnv({FIREBASE_SERVICE_ACCOUNT:undefined},async()=>{
      const st={tokens:TOKENS};const br=loadFn('netlify/functions/brain.js',st);
      const r=await run(br,get('t_afnan'));
      s.eq('server not set up: 503',r.status,503);
    });
  });

  s.section('secrets scan');
  {
    s.eq('clean text passes',scan('departments, files, vue@3.5.47, claude@groovy.op').length,0);
    const bad={
      'google key':'AIzaSyAcIrudpSPLbZMmoWMyTM1l8Z7GnxwelFw',
      'private key':'-----BEGIN PRIVATE KEY-----',
      'github token':'ghp_'+'a'.repeat(30),
      'bearer':'Authorization: Bearer '+'a'.repeat(40),
      'password':'password: "hunter22x"',
      'cnic':'42101-1234567-1',
      'phone':'0300 1234567',
      'home path':'/Users/someone/code',
      'outside e-mail':'write to a.b@example.com'
    };
    Object.keys(bad).forEach(k=>s.ok(k+' is caught',scan(bad[k]).length>0));
  }

  s.section('the generator and the page template');
  {
    const re=read('tools/brain/restructure.py'),mk=read('tools/brain/make.mjs'),tpl=read('tools/brain/template.html'),bd=read('tools/brain/build.py');
    s.ok('reads only files git tracks (git ls-files -z)',/ls-files/.test(re)&&/-z/.test(re));
    s.ok('refuses an untracked file',/TRACKED/.test(re)&&/def rd\(/.test(re));
    s.ok('no home folder path in the generator',!/\/Users\/|expanduser|Path\.home|~\//.test(re+bd+mk));
    s.ok('title is GRVY\'s Operating Brain',/<title>GRVY's Operating Brain<\/title>/.test(tpl)&&/<h1>[^<]*GRVY's Operating Brain/.test(tpl));
    s.ok('the template shows the build line and the behind banner',/id="built"/.test(tpl)&&/__BUILD__/.test(tpl)&&/behind the live app/.test(tpl)&&/version\.json/.test(tpl));
    s.ok('the build line names date, branch, commit and graphify',/UTC from/.test(mk)&&/graphify/.test(mk)&&/local changes/.test(mk));
    s.ok('make.mjs runs the secrets scan and writes nothing when it fails',/scan\(/.test(mk));
    s.ok('graphify and numpy are pinned',/graphifyy==\d+\.\d+\.\d+/.test(read('tools/brain/requirements.txt'))&&/numpy==\d/.test(read('tools/brain/requirements.txt')));
    s.ok('no person or login names are hard-coded in the new code',!/\b(afnan|ammar)\b/i.test(read('netlify/functions/brain.js')+read('netlify/functions/brain-upload.js')+read('brain/index.html')));
  }

  s.section('the /brain/ shell, the service worker, the redirects');
  {
    const sh=read('brain/index.html');
    s.ok('the shell holds no map data',sh.length<6000&&!/const D=/.test(sh));
    s.ok('it signs in with the vendored Firebase and asks the function',/firebase-auth-10\.12\.2\.js/.test(sh)&&/\/\.netlify\/functions\/brain/.test(sh));
    s.ok('the vendored files it imports exist',fs.existsSync(path.join(ROOT,'assets/vendor/firebase-app-10.12.2.js'))&&fs.existsSync(path.join(ROOT,'assets/vendor/firebase-auth-10.12.2.js')));
    s.ok('it is not indexed',/noindex/.test(sh));
    const sw=read('sw.js');
    s.ok('sw.js never intercepts /brain/',/function isBrain\(/.test(sw)&&/if \(isBrain\(url\)\) return;/.test(sw));
    s.ok('the shell is not precached',!/brain/.test((/PRECACHE_URLS\s*=\s*\[[\s\S]*?\]/.exec(sw)||[''])[0]));
    const toml=read('netlify.toml');
    const i=toml.indexOf('from = "/brain"'),c=toml.indexOf('from = "/*"');
    s.ok('/brain redirects to /brain/ ahead of the catch-all',i>0&&c>i);
    s.ok('the shell is served no-store',/for = "\/brain\/\*"[\s\S]{0,200}no-store/.test(toml));
    s.ok('brain_pages has no client rule, so the client is denied by default',!/match \/brain_pages\//.test(read('firestore.rules')));
    s.ok('the workflow is not part of the required tests job',!/brain/.test(read('.github/workflows/tests.yml')));
  }
  return s;
};
