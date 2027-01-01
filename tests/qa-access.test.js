/* ─────────────────────────────────────────────────────────────────────────
   QA / debugging access (Sept 2026, branch qa-access-v2) — the parts that
   can be checked WITHOUT an emulator, so CI (which installs nothing) holds
   them:
     · js/env.js: the emulator switch is inert off localhost, opt-in on it,
       and never points the emulator at a real project
   What the RULES allow is tests/rules-emulator-qa.js (real emulator); the
   read-scope guard is tests/qa-read-guard.test.js.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const harness=require('./harness');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=v=>JSON.stringify(v);

module.exports=async function(){
  const s=suite('qa-access');
  s.section('js/env.js — which Firebase does the page talk to?');
  {
    const src=read('js/env.js');
    const run=(hostname,search,stored)=>{
      const store={};if(stored)store['gv-env']=stored;
      const sandbox={window:{},location:{hostname,search:search||''},document:{readyState:'complete',body:null,createElement(){return {setAttribute(){}}},addEventListener(){}}};
      sandbox.window.sessionStorage={getItem:k=>store[k]===undefined?null:store[k],setItem:(k,v)=>{store[k]=v;}};
      sandbox.sessionStorage=sandbox.window.sessionStorage;
      vm.runInNewContext(src,sandbox);
      return {env:sandbox.window.__GV_ENV,store};
    };
    const prod=run('groovyoperations.netlify.app','?env=emulator');
    s.eq('on the production host ?env=emulator does NOTHING',prod.env.mode,'live');
    s.eq('and points at the live project',prod.env.projectId,'groovy-gatepass');
    s.ok('and does not even remember the choice',!('gv-env' in prod.store));
    s.eq('a deploy-preview host is inert too',run('deploy-preview-12--groovyoperations.netlify.app','?env=emulator').env.mode,'live');
    s.eq('a look-alike host (localhost.evil.test) is inert',run('localhost.evil.test','?env=emulator').env.mode,'live');
    s.eq('localhost without the parameter is live (local development is unchanged)',run('localhost','').env.mode,'live');
    const emu=run('localhost','?env=emulator');
    s.eq('localhost + ?env=emulator is the emulator',emu.env.mode,'emulator');
    s.ok('on a demo- project id',/^demo-/.test(emu.env.projectId));
    s.ok('never the live project id',emu.env.projectId!=='groovy-gatepass');
    s.eq('127.0.0.1 works',run('127.0.0.1','?env=emulator').env.mode,'emulator');
    s.eq('[::1] works',run('[::1]','?env=emulator').env.mode,'emulator');
    s.eq('the choice is remembered for the tab',emu.store['gv-env'],'emulator');
    s.eq('and holds on the next page (no parameter)',run('localhost','','emulator').env.mode,'emulator');
    s.eq('?env=live turns it off again',run('localhost','?env=live','emulator').env.mode,'live');
    s.ok('the REST base points at the local emulator',/^http:\/\/127\.0\.0\.1:8080\/v1\/projects\/demo-/.test(emu.env.restBase));
    s.ok('the live REST base is the real one',/^https:\/\/firestore\.googleapis\.com\/v1\/projects\/groovy-gatepass\//.test(prod.env.restBase));
    s.ok('the source carries no API key, token or secret of any kind',!/AIza|secret|token|password/i.test(src.replace(/window\.__GV_ENV|sessionStorage|gv-env/g,'')));
  }
  {
    const html=read('index.html');
    const store=read('js/store.js');
    s.ok('index.html loads js/env.js before the Firebase bootstrap',html.indexOf('/js/env.js')>-1&&html.indexOf('/js/env.js')<html.indexOf('<script type="module">'));
    s.ok('and after diagnostics.js, so its errors are still recorded first',html.indexOf('/js/diagnostics.js')<html.indexOf('/js/env.js'));
    const emuCfg=/const app=initializeApp\(EMU\s*\?\{([^}]*)\}/.exec(html);
    s.ok('the emulator config is a fake key on a demo project',!!emuCfg&&/apiKey:'demo-/.test(emuCfg[1])&&!/AIza/.test(emuCfg[1])&&/projectId:GVENV\.projectId/.test(emuCfg[1]));
    s.ok('the live config is untouched',/projectId:'groovy-gatepass',storageBucket:'groovy-gatepass\.appspot\.com'/.test(html));
    s.ok('emulator mode uses in-memory Firestore (no stale persistent cache)',/if\(EMU\)\{[\s\S]{0,300}firestoreDb=getFirestore\(app\);[\s\S]{0,200}connectFirestoreEmulator/.test(html));
    s.ok('Auth and the Realtime Database are pointed at the emulators too',/connectAuthEmulator\(authInst/.test(html)&&/connectDatabaseEmulator\(rtdbInst/.test(html));
    s.ok('js/store.js takes its REST base from the switch',/window\.__GV_ENV&&window\.__GV_ENV\.restBase/.test(store));
    s.ok('and no client file other than env.js and store.js hard-codes the live Firestore host',!fs.readdirSync(path.join(ROOT,'js')).some(f=>f.endsWith('.js')&&f!=='store.js'&&f!=='env.js'&&/firestore\.googleapis\.com/.test(read('js/'+f))));
  }


  // ══ FULL-APP READ ACCESS, EVERY WRITE REFUSED (17 Dec 2026, Ammar approved) ═══════════
  s.section('QA sees every page; its writes are refused');
  {
    const J2=v=>JSON.stringify(v);
    const NAV=['js/shared.js','js/auth.js','js/embellishments.js','js/hrm.js','js/store-stock-core.js','js/store.js','js/store-accounts.js','js/marketing.js','js/theboard.js','js/hrm-leave.js','js/hrm-exit.js','js/vendor-accounts-core.js','js/vendor-accounts-data.js','js/vendor-accounts.js','js/master-accounts.js','js/accounts.js'];
    const a=harness.loadApp({files:NAV,currentPage:'tb-dash'});
    const def=a.run("USER_DEFS.find(x=>x.u==='claude')");
    s.eq('USER_DEFS keeps role qa (the rules and the Board key off it)',def.role,'qa');
    a.run('session=_gvSessionFrom('+J2(def)+',"u-claude")');
    s.eq('the session is owner-styled',a.run('session.role'),'owner');
    s.eq('and flagged qa:true',a.run('session.qa'),true);
    s.eq('isQaSession() is true for it',a.run('isQaSession()'),true);
    const b=harness.loadApp({files:NAV,currentPage:'tb-dash'});
    b.run('session=_gvSessionFrom('+J2(b.run("USER_DEFS.find(x=>x.u==='afnan')"))+',"u-afnan")');
    s.eq('isQaSession() is false for a real owner',b.run('isQaSession()'),false);
    s.eq('a real owner keeps role owner',b.run('session.role'),'owner');
    s.eq('a session built from a bare qa def (an old-style one) still counts as QA',a.run('(session=Object.assign({},USER_DEFS.find(x=>x.u==="claude"),{uid:"x"}),isQaSession())'),true);
    a.run('session=_gvSessionFrom('+J2(def)+',"u-claude")');

    a.run('buildNav()');
    const sb=a.el('sidebar').innerHTML;
    const ids=(sb.match(/showPage\('([a-z-]+)'\)/g)||[]).map(x=>x.slice(10,-2));
    for(const id of ['tb-dash','gatepass','fulfillment','activity'])
      s.ok('the sidebar offers '+id,ids.indexOf(id)>-1);
    s.ok('QA sees the single HRM link to the portal (18 Dec 2026: the HRM sub-links are gone from the nav)',/id="nav-hrm-link" onclick="window\.openHRMPortal\(\)"/.test(sb)&&!ids.some(i=>i==='attendance'||i.startsWith('hrm-')));
    s.ok('the Bug Tracker is in the sidebar (28 Dec 2026: bug_reports has isQaRead; its Report Bug button stays hidden)',ids.indexOf('bug-tracker')>-1);
    s.ok('Accounts shows in the sidebar for the test login, with every part, to look (28 Dec 2026)',/id="nav-accounts"/.test(sb)&&a.run('acnParts().length')===5,a.run('acnParts().map(p=>p.k).join()'));
    a.run('renderPage=function(id){globalThis.__got=id;}');
    const go=id=>{a.run('globalThis.__got=null');a.run('window.showPage('+J2(id)+')');return a.run('__got');};
    for(const id of ['dashboard','attendance','hrm-payroll','hrm-policy','po-registry','bug-tracker','notes','note-detail'])s.eq('showPage('+id+') is allowed',go(id),id);
    for(const id of ['ma-overview','ma-out','ma-in'])s.eq('showPage('+id+') is no longer refused to the test login (28 Dec 2026)',go(id),id);
    s.ok('payroll is viewable',a.run('_canViewPayroll()')===true&&a.run('_canViewHRMOps()')===true);
    s.ok('but nothing that WRITES opens: processing payroll, approving, policy edit stay named people',a.run('_canProcessPayroll()')!==true&&a.run('_canApproveHRMOps()')!==true&&a.run('_canEditPolicy()')!==true&&a.run('_canApproveAdvances()')!==true&&a.run('_canManageLoans()')!==true&&a.run('_canManagePayslips()')!==true);
    s.ok('a real non-HRM manager still cannot view payroll',(()=>{const c=harness.loadApp({files:NAV});c.run('session={u:"arfat",role:"manager"}');return c.run('_canViewPayroll()')!==true;})());
    s.ok('and Master Accounts opens for it, to look (28 Dec 2026)',a.run('maCanSee()')===true);
  }

  s.section('the write guard (js/shared.js _gvInstallQaWriteGuard)');
  {
    const J2=v=>JSON.stringify(v);
    const mk=(user)=>{
      const a=harness.loadApp({files:['js/shared.js','js/auth.js'],currentPage:'dashboard'});
      a.run(`globalThis.window=globalThis;   // a browser's window IS the global; the harness's stub is not
        globalThis.Response=class{constructor(b,i){this.status=i.status;this.ok=i.status>=200&&i.status<300;this.body=b;}};
        globalThis.__calls=[];
        const ref=p=>({path:p});
        window.doc=function(){return ref(Array.prototype.slice.call(arguments,1).join('/'));};
        window.collection=window.doc;
        ['setDoc','updateDoc','addDoc','deleteDoc'].forEach(n=>{window[n]=function(r){__calls.push(n+':'+r.path);return Promise.resolve('ok');};});
        window.writeBatch=function(){const b={set(r){__calls.push('b.set:'+r.path);return b;},update(r){__calls.push('b.update:'+r.path);return b;},delete(r){__calls.push('b.delete:'+r.path);return b;},commit(){__calls.push('b.commit');return Promise.resolve();}};return b;};
        window.runTransaction=function(d,fn){const tx={get(){return Promise.resolve({})},set(r){__calls.push('t.set:'+r.path);},update(r){__calls.push('t.update:'+r.path);},delete(r){__calls.push('t.delete:'+r.path);}};return Promise.resolve(fn(tx));};
        globalThis.__fetches=[];
        window.fetch=function(u,i){__fetches.push((i&&i.method||'GET')+' '+u);return Promise.resolve({ok:true,status:200});};
        globalThis.__toasts=[];showToast=function(m){__toasts.push(m);};
        _gvLastInput=Date.now();_gvQuietUntil=0;`);
      a.run('session=_gvSessionFrom('+J2(a.run('USER_DEFS.find(x=>x.u==='+J2(user)+')'))+',"u-'+user+'")');
      a.run('_gvInstallQaWriteGuard()');
      return a;
    };
    const q=mk('claude');
    const code=async src=>q.run('(async()=>{try{await '+src+';return "allowed"}catch(e){return e.code||String(e.message)}})()');
    s.eq('setDoc on pos is refused with permission-denied',await code('setDoc(doc(db,"pos","x"),{a:1})'),'permission-denied');
    s.eq('updateDoc on employees is refused',await code('updateDoc(doc(db,"employees","e1"),{a:1})'),'permission-denied');
    s.eq('addDoc on payslips is refused',await code('addDoc(collection(db,"payslips"),{a:1})'),'permission-denied');
    s.eq('deleteDoc on loans is refused',await code('deleteDoc(doc(db,"loans","l1"))'),'permission-denied');
    s.eq('a user_profiles write is refused (the rules do not grant it either)',await code('setDoc(doc(db,"user_profiles","u"),{a:1})'),'permission-denied');
    s.eq('a batch touching payroll_runs is refused at commit',await code('(()=>{const b=writeBatch(db);b.set(doc(db,"payroll_runs","r"),{});return b.commit();})()'),'permission-denied');
    s.eq('a transaction writing advance_requests is refused',await code('runTransaction(db,async tx=>{tx.update(doc(db,"advance_requests","a"),{});})'),'permission-denied');
    s.eq('NONE of those reached the real functions',J2(q.run('__calls')),'[]');
    for(const c of ['board_lists/L','board_items/I','board_items/I/comments/C','mood_boards/M','hrm_notifications/N'])
      s.eq('setDoc on '+c+' passes straight through to the rules',await code('setDoc(doc(db,'+J2(c)+'),{})'),'allowed');
    s.ok('and the real setDoc saw those five',q.run('__calls.filter(c=>c.indexOf("setDoc:")===0).length')===5);
    s.eq('a batch of Board writes commits',await code('(()=>{const b=writeBatch(db);b.set(doc(db,"board_items","I"),{});b.delete(doc(db,"board_items","J"));return b.commit();})()'),'allowed');
    s.eq('a transaction on a Board item runs',await code('runTransaction(db,async tx=>{tx.update(doc(db,"board_items","I"),{});})'),'allowed');
    s.eq('REST: a Firestore PATCH is refused (403, no network)',await q.run('(async()=>{const r=await fetch("https://firestore.googleapis.com/v1/projects/p/databases/(default)/documents/store_items/x",{method:"PATCH"});return r.status})()'),403);
    s.eq('REST: a Firestore :commit is refused',await q.run('(async()=>{const r=await fetch("https://firestore.googleapis.com/v1/projects/p/databases/(default)/documents:commit",{method:"POST"});return r.status})()'),403);
    s.eq('REST: a Netlify function POST is refused',await q.run('(async()=>{const r=await fetch("/.netlify/functions/anything",{method:"POST"});return r.status})()'),403);
    s.eq('REST: a :runQuery read (a POST) passes',await q.run('(async()=>{const r=await fetch("https://firestore.googleapis.com/v1/projects/p/databases/(default)/documents:runQuery",{method:"POST"});return r.status})()'),200);
    s.eq('the SDK\'s own Listen channel (a POST) passes, or every read comes back empty',await q.run('(async()=>{const r=await fetch("https://firestore.googleapis.com/google.firestore.v1.Firestore/Listen/channel?VER=8",{method:"POST"});return r.status})()'),200);
    s.eq('REST: a GET passes',await q.run('(async()=>{const r=await fetch("https://firestore.googleapis.com/v1/projects/p/databases/(default)/documents/x/y");return r.status})()'),200);
    s.eq('a Cloudinary upload (the Board uses it) passes',await q.run('(async()=>{const r=await fetch("https://api.cloudinary.com/v1_1/x/auto/upload",{method:"POST"});return r.status})()'),200);
    const toasts=q.run('__toasts');
    s.ok('the notice is ONE throttled toast, worded "QA account is read-only"',toasts.length===1&&toasts[0]==='QA account is read-only');
    // The one narrow exception: the employee detail edit save marks its transaction callback; only inside it (fn.__qaEmpEdit) may an employees update and an activity row pass.
    const okTx=src=>code('runTransaction(db,Object.assign(async tx=>{'+src+'},{__qaEmpEdit:true}))');
    q.run('__calls.length=0');
    s.eq('marked transaction: an employees update and an activity row pass to the rules',await okTx('tx.update(doc(db,"employees","e1"),{basicSalary:1});tx.set(doc(db,"activity","qa-log-0001"),{u:"claude"});'),'allowed');
    s.ok('and the real transaction saw exactly those two writes',J2(q.run('__calls'))===J2(['t.update:employees/e1','t.set:activity/qa-log-0001']));
    s.eq('marked transaction: creating an employee (set) is refused',await okTx('tx.set(doc(db,"employees","e9"),{a:1});'),'permission-denied');
    s.eq('marked transaction: deleting an employee is refused',await okTx('tx.delete(doc(db,"employees","e1"));'),'permission-denied');
    s.eq('marked transaction: an activity update or delete is refused',await okTx('tx.update(doc(db,"activity","qa-log-0001"),{a:1});'),'permission-denied');
    s.eq('marked transaction: a payslips or advances write is refused',await okTx('tx.update(doc(db,"payslips","p1"),{status:"paid"});'),'permission-denied');
    s.eq('marked transaction: a nested employees path is refused',await okTx('tx.update(doc(db,"employees","e1","private","x"),{a:1});'),'permission-denied');
    s.eq('an UNMARKED transaction on employees stays refused',await code('runTransaction(db,async tx=>{tx.update(doc(db,"employees","e1"),{a:1});})'),'permission-denied');
    s.eq('a batch on employees stays refused (the exception is the marked transaction only)',await code('(()=>{const b=writeBatch(db);b.update(doc(db,"employees","e1"),{a:1});return b.commit();})()'),'permission-denied');
    s.eq('a standalone addDoc on activity stays refused in the app',await code('addDoc(collection(db,"activity"),{u:"claude"})'),'permission-denied');
    const realTx=mk('afnan');
    s.eq('a real owner is not limited by the marked-transaction check',await realTx.run('(async()=>{try{await runTransaction(db,async tx=>{tx.set(doc(db,"employees","e9"),{})});return "allowed"}catch(e){return e.code}})()'),'allowed');
    const amb=mk('claude');
    amb.run('_gvLastInput=0');
    await amb.run('(async()=>{try{await setDoc(doc(db,"pos","x"),{})}catch(e){}})()');
    s.eq('an app-initiated (ambient) write is refused WITHOUT a toast',amb.run('__toasts.length'),0);
    const real=mk('afnan');
    s.eq('a real owner is untouched by the guard',await real.run('(async()=>{try{await setDoc(doc(db,"pos","x"),{});return "allowed"}catch(e){return e.code}})()'),'allowed');
    s.eq('a real owner\'s REST PATCH is untouched',await real.run('(async()=>{const r=await fetch("https://firestore.googleapis.com/v1/x/y",{method:"PATCH"});return r.status})()'),200);
    s.ok('the allow-list is exactly the Board, Mood Boards and notices',read('js/shared.js').indexOf("const _QA_WRITE_OK_ROOTS=['board_lists','board_items','mood_boards','hrm_notifications'];")>-1);
    s.ok('startApp installs the guard before anything else can write',/if\(qa&&typeof _gvInstallQaWriteGuard==='function'\)_gvInstallQaWriteGuard\(\)/.test(read('js/auth.js')));
    s.ok('the bug FAB stays hidden for it',/bugFab\.style\.display=\(qa\|\|denimExt\)\?'none':'flex'/.test(read('js/auth.js')));
    s.ok('firestore.rules and database.rules.json are untouched by this change (md5 pinned elsewhere; isQaRead is still the read grant)',/function isQaRead\(\) \{ return isQa\(\) && request\.method in \['get', 'list'\]; \}/.test(read('firestore.rules')));
  }

  s.section('hygiene');
  {
    const gi=read('.gitignore').split('\n').map(x=>x.trim());
    for(const p of ['.env','.env.*','*.pem','*.key','firestore-debug.log','ui-debug.log','firebase-debug.log'])
      s.ok('.gitignore lists '+p,gi.indexOf(p)>-1);
    s.eq('and lists nothing twice',gi.filter(x=>x&&x[0]!=='#').length,new Set(gi.filter(x=>x&&x[0]!=='#')).size);
    const tracked=require('child_process').execSync('git ls-files',{cwd:ROOT,encoding:'utf8'}).split('\n');
    s.ok('firestore-debug.log is no longer tracked',tracked.indexOf('firestore-debug.log')===-1);
    s.ok('no tracked file looks like a service-account key or a private key',!tracked.some(f=>/adminsdk|serviceaccount|\.pem$|\.key$|(^|\/)\.env/i.test(f)));
    const fj=JSON.parse(read('firebase.json'));
    s.ok('firebase.json has emulators for auth and firestore',fj.emulators&&fj.emulators.firestore&&fj.emulators.auth);
    s.ok('and still no hosting or storage block (a deploy cannot touch Netlify or Storage)',!fj.hosting&&!fj.storage&&!fj.database);
    s.ok('the emulators npm script names a demo- project',/emulators:start[^"]*--project demo-/.test(read('package.json')));
    s.ok('USER_DEFS holds exactly ONE claude entry and QA_ROLE is declared once',(read('js/auth.js').match(/\{u:'claude'/g)||[]).length===1&&(read('js/auth.js').match(/const QA_ROLE=/g)||[]).length===1);
  }
  return s;
};
