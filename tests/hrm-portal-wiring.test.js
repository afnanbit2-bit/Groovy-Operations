/* ------------------------------------------------------------------
   HRM portal wiring (hrm-portal/, served at /hrm/) — what the MAIN app must keep true so the portal and the
   main app do not collide. The portal's own tests are Vitest, in hrm-portal/tests (run: cd hrm-portal && npm test).

   W1  sw.js lets /hrm/ pass straight to the network (never cache-first, never stored), and still intercepts
       the main app's own requests.
   W2  No portal file is in PRECACHE_URLS.
   W3  netlify.toml: the /hrm/* rewrite sits ABOVE the /* catch-all; /hrm/index.html is revalidated; hashed
       assets are immutable; publish is still "." and the build command touches only hrm-portal (after the version-marker step, scripts/write-version.mjs).
   W4  The portal's Firebase config is the one in index.html (same project, same keys), and its pinned versions
       are the ones the plan names.
   W5  The portal's build output is not committed, and no main-app script mentions the portal.
   ------------------------------------------------------------------ */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const harness=require('./harness');
const {suite,ROOT}=harness;
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');

function loadSw(){
  const listeners={};
  const self={location:{origin:'https://site.test'},addEventListener:(t,fn)=>{listeners[t]=fn;},skipWaiting(){},clients:{claim(){}}};
  const ctx={self,caches:{open:async()=>({match:async()=>undefined,put:async()=>{},keys:async()=>[]}),keys:async()=>[],match:async()=>undefined,delete:async()=>true},
    fetch:async()=>({ok:true,status:200,clone(){return this;}}),URL,Response,Request,Promise,console,setTimeout};
  vm.createContext(ctx);
  vm.runInContext(read('sw.js')+'\n;globalThis.__PRECACHE=PRECACHE_URLS;',ctx);
  return {fire:(url,method)=>{
    let responded=false;
    listeners.fetch({request:{url,method:method||'GET',mode:'navigate',headers:{get:()=>null}},respondWith:()=>{responded=true;},waitUntil(){}});
    return responded;
  },precache:ctx.__PRECACHE};
}

module.exports=async function(){
  const s=suite('hrm-portal-wiring');
  const sw=loadSw();
  const O='https://site.test';

  s.section('W1 sw.js never handles /hrm/');
  for(const p of ['/hrm','/hrm/','/hrm/index.html','/hrm/leave','/hrm/assets/index-abc123.js','/hrm/assets/index-abc123.css'])
    s.ok('GET '+p+' is not intercepted',sw.fire(O+p)===false);
  s.ok('the main app is still intercepted: /index.html',sw.fire(O+'/index.html')===true);
  s.ok('… and /js/shared.js',sw.fire(O+'/js/shared.js')===true);
  s.ok('… and a look-alike path /hrmx/ (not the portal)',sw.fire(O+'/hrmx/')===true);
  s.ok('a cross-origin URL with /hrm/ in it is not skipped by the guard',sw.fire('https://other.test/hrm/x.js')===true);

  s.section('W1b nor the stock page, which has its own worker');
  for(const p of ['/stock','/stock/','/stock/?a=1','/stock/app.js?v=1','/stock/fb.js','/stock/sw.js'])
    s.ok('GET '+p+' is not intercepted',sw.fire(O+p)===false);
  s.ok('… a look-alike path /stocks/ still is',sw.fire(O+'/stocks/')===true);
  s.ok('… and js/shopify.js too',sw.fire(O+'/js/shopify.js')===true);

  s.section('W2 no portal file is precached');
  s.ok('PRECACHE_URLS has no /hrm and no /stock entry',!sw.precache.some(u=>/^\/(hrm|stock)(\/|$)/.test(u)));
  s.ok('… and the list is not empty (the vm loaded the real file)',sw.precache.length>20);

  s.section('W3 netlify.toml');
  const toml=read('netlify.toml');
  const iHrm=toml.indexOf('from = "/hrm/*"'),iAll=toml.indexOf('from = "/*"');
  s.ok('a /hrm/* rewrite exists',iHrm>0);
  s.ok('… and it is above the /* catch-all',iHrm>0&&iAll>iHrm);
  s.ok('… to /hrm/index.html with status 200, not forced',/from = "\/hrm\/\*"\s*\n\s*to = "\/hrm\/index\.html"\s*\n\s*status = 200\s*\n(?!\s*force)/.test(toml));
  s.ok('/hrm/index.html is revalidated',/for = "\/hrm\/index\.html"\s*\n\s*\[headers\.values\]\s*\n\s*Cache-Control = "public, max-age=0, must-revalidate"/.test(toml));
  s.ok('/hrm/ is revalidated',/for = "\/hrm\/"\s*\n\s*\[headers\.values\]\s*\n\s*Cache-Control = "public, max-age=0, must-revalidate"/.test(toml));
  s.ok('/hrm/assets/* is immutable',/for = "\/hrm\/assets\/\*"\s*\n\s*\[headers\.values\]\s*\n\s*Cache-Control = "public, max-age=31536000, immutable"/.test(toml));
  s.ok('publish is still the repo root',/\[build\]\s*\n(?:\s*#.*\n)*\s*publish = "\."/.test(toml));
  const cmd=/^\s*command = "([^"]+)"/m.exec(toml);
  s.ok('the build command builds only hrm-portal',!!cmd&&/^(node scripts\/write-version\.mjs && )?cd hrm-portal && /.test(cmd[1])&&/npm run build/.test(cmd[1]),cmd&&cmd[1]);
  s.ok('… and removes its node_modules so the install is not published',!!cmd&&/rm -rf node_modules$/.test(cmd[1]));

  s.section('W4 the portal uses the main app\'s Firebase project and the pinned stack');
  const idx=read('index.html'),fb=read('hrm-portal/src/auth/firebase.ts');
  // index.html has two configs (emulator, then live); the live one is the line naming the real project.
  const live=idx.split('\n').find(l=>/groovy-gatepass\.firebaseapp\.com/.test(l))||'';
  for(const k of ['apiKey','authDomain','projectId','storageBucket','messagingSenderId','appId','databaseURL']){
    const m=new RegExp(k+":'([^']+)'").exec(live);
    s.ok('firebase config '+k+' equals index.html\'s',!!m&&fb.indexOf("'"+m[1]+"'")>=0);
  }
  const enter=read('hrm-portal/public/enter.html');
  for(const k of ['apiKey','authDomain','projectId','storageBucket','messagingSenderId','appId','databaseURL']){
    const m=new RegExp(k+":'([^']+)'").exec(live);
    s.ok('the gate bootstrap (public/enter.html) uses index.html\'s firebase '+k,!!m&&enter.indexOf("'"+m[1]+"'")>=0);
  }
  const sdk=[...new Set([...idx.matchAll(/firebase-[a-z]+-(\d+\.\d+\.\d+)\.js'/g)].map(m=>m[1]))].join();
  s.eq('index.html loads one Firebase SDK version',sdk,'10.12.2');
  s.eq('the gate bootstrap loads the same SDK version as index.html',[...enter.matchAll(/firebasejs\/([\d.]+)\/firebase-(app|auth)\.js/g)].map(m=>m[2]+' '+m[1]).join(),'app '+sdk+',auth '+sdk);
  const pkg=JSON.parse(read('hrm-portal/package.json'));
  const d=Object.assign({},pkg.dependencies,pkg.devDependencies);
  s.eq('frappe-ui is pinned to 1.3.0',d['frappe-ui'],'1.3.0');
  s.eq('firebase is the version index.html loads',d.firebase,sdk);
  s.ok('tailwindcss is 3.x (frappe-ui peer: <4)',/^3\./.test(d.tailwindcss||''),d.tailwindcss);
  s.ok('the Vite base is /hrm/',/base:\s*'\/hrm\/'/.test(read('hrm-portal/vite.config.ts')));

  s.section('W5 isolation');
  s.ok('the build output /hrm/ is gitignored',/^\/hrm\/\s*$/m.test(read('.gitignore')));
  const jsFiles=fs.readdirSync(path.join(ROOT,'js')).filter(f=>f.endsWith('.js'));
  const touching=jsFiles.filter(f=>/hrm-portal/.test(read('js/'+f)));
  s.ok('no main-app script references hrm-portal',!touching.length,touching.join(', ')||undefined);
  s.ok('index.html does not load anything from /hrm/',!/["']\/hrm\//.test(idx));
  return s;
};
