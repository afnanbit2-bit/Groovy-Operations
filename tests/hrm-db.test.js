/* ------------------------------------------------------------------
   HRM second database (js/hrm-db.js, plan: groovy-project-files/hrm/second-db/PLAN.md). Flag OFF by default.
   A  the flag: off by default, localStorage override
   B  routing with fake db objects: flag off = nothing wrapped, hdb is db; flag on = moved names -> hrmdb, everything else stays
   C  the list: exactly the planned collections, hrm_notifications is NOT in it
   D  invariants over js/: no runTransaction/writeBatch passes `db` while touching a moved collection (it must pass `hdb`),
      and every HRM-looking collection name used in js/ is in the list (or is the one named exception)
   E  wiring: script tag before the other modules, precache entry, bootstrap creates the 'hrm' handle only behind the flag
   ------------------------------------------------------------------ */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const {suite}=require('./harness');
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');

const PLANNED=['employees','payslips','payroll_runs','hrm_policies','hrm_policy_public','hrm_public','leave_adjustments','hrm_discounts','increment_logs','staff_directory','employee_purchases','pay_rates','piece_paid','advance_requests','loans','policy_change_log','attendance_excuses','overtime_approvals','attendance_corrections','leave_requests','employee_exits','attendance_requests','purchase_prices','announcements','announcement_reads','kiosk_requests','shift_requests','job_openings','job_applicants','interviews','onboarding_tasks','loan_requests','loan_limits'];
// Names that look like HRM but deliberately stay in the default database.
const STAYS=['hrm_notifications'];
const HRM_LOOKING=/^(hrm_|payslip|payroll|loan|employee|leave_|attendance_|overtime_|staff_|pay_rates|piece_|advance_|increment_|policy_change|announcement|kiosk_|shift_|job_|interview|onboarding|purchase_prices)/;

function load(ls,withHrm){
  const calls=[];
  const dflt={id:'default'},hrm={id:'hrm'};
  const win={db:dflt,hrmdb:withHrm?hrm:null,
    doc:function(){calls.push(['doc'].concat(Array.prototype.slice.call(arguments)));return{via:'doc',args:arguments};},
    collection:function(){calls.push(['collection'].concat(Array.prototype.slice.call(arguments)));return{via:'collection',args:arguments};}};
  const ctx={window:win,localStorage:ls};
  vm.createContext(ctx);
  vm.runInContext(read('js/hrm-db.js'),ctx,{filename:'hrm-db.js'});
  return{ctx,win,calls,dflt,hrm,run:c=>vm.runInContext(c,ctx)};
}
const LS_ON={getItem:k=>k==='gv_hrm_db'?'1':null};
const LS_OFF={getItem:k=>k==='gv_hrm_db'?'0':null};   // QA / kill switch: forces OFF
const LS_DEFAULT={getItem:()=>null};

module.exports=async function(){
  const s=suite('hrm-db');

  s.section('A. the flag');
  s.eq('HRMDB_ENABLED constant is true in the source (cutover)',/const HRMDB_ENABLED=true;/.test(read('js/hrm-db.js')),true);
  s.eq('on by default with no override',load(LS_DEFAULT,false).ctx.hrmDbEnabled(),true);
  s.eq('off with localStorage gv_hrm_db=0 (kill switch)',load(LS_OFF,false).ctx.hrmDbEnabled(),false);
  s.eq('on with localStorage gv_hrm_db=1',load(LS_ON,false).ctx.hrmDbEnabled(),true);
  s.eq('a throwing localStorage means the constant (on)',load({getItem(){throw new Error('denied');}},false).ctx.hrmDbEnabled(),true);

  s.section('B. routing');
  {
    const t=load(LS_OFF,false);
    const od=t.win.doc,oc=t.win.collection;
    s.eq('flag off: install returns false',t.ctx.hrmDbInstall(t.win),false);
    s.ok('flag off: doc and collection are NOT wrapped (identity)',t.win.doc===od&&t.win.collection===oc);
    s.ok('flag off: hdb is db',t.run('hdb')===t.dflt);
    t.win.doc(t.dflt,'employees','e1');
    s.ok('flag off: employees stays on db',t.calls[0][1]===t.dflt);
  }
  {
    const t=load(LS_ON,false);   // flag on but no second handle (bootstrap failed): fall back, no wrapping
    const od=t.win.doc;
    s.eq('flag on without a handle: install returns false',t.ctx.hrmDbInstall(t.win),false);
    s.ok('flag on without a handle: not wrapped, hdb is db',t.win.doc===od&&t.run('hdb')===t.dflt);
  }
  {
    const t=load(LS_ON,true);
    s.eq('flag on: install returns true',t.ctx.hrmDbInstall(t.win),true);
    s.ok('flag on: hdb is the hrm handle',t.run('hdb')===t.hrm);
    const other={id:'other-db'};
    PLANNED.forEach(n=>{
      t.calls.length=0;
      t.win.doc(t.dflt,n,'x');t.win.collection(t.dflt,n);t.win.doc(t.dflt,n+'/x/sub','y');
      s.ok(n+': doc, collection and a nested path go to hrm',t.calls.length===3&&t.calls.every(c=>c[1]===t.hrm));
    });
    ['hrm_notifications','pos','settings','user_profiles','gatepasses','activity','shopify_products','employees_old','articles'].forEach(n=>{
      t.calls.length=0;t.win.doc(t.dflt,n,'x');t.win.collection(t.dflt,n);
      s.ok(n+' stays on the default db',t.calls.every(c=>c[1]===t.dflt));
    });
    t.calls.length=0;
    t.win.doc(other,'employees','x');
    s.ok('a call on some other db is never rerouted',t.calls[0][1]===other);
    t.calls.length=0;
    const colRef={path:'employees'};t.win.doc(colRef,'x');
    s.ok('doc(collectionRef, id) passes the ref through untouched',t.calls[0][1]===colRef&&t.calls[0][2]==='x');
    t.calls.length=0;t.win.doc(t.dflt);
    s.ok('a call with no path does not throw and stays',t.calls.length===1&&t.calls[0][1]===t.dflt);
    t.calls.length=0;t.win.collection(t.dflt,'loans','id1','payments','p');
    s.ok('extra arguments are passed through',t.calls[0].slice(2).join('/')==='loans/id1/payments/p');
    const w1=t.win.doc;t.ctx.hrmDbInstall(t.win);
    s.ok('installing twice does not double wrap',t.win.doc===w1);
  }

  s.section('C. the list');
  {
    const t=load(LS_OFF,false);
    const list=t.run('HRMDB_COLLECTIONS');
    s.eq('exactly the planned collections',JSON.stringify(Array.from(list).sort()),JSON.stringify(PLANNED.slice().sort()));
    s.eq('no duplicates',new Set(list).size,list.length);
    STAYS.forEach(n=>s.ok(n+' is not in the list',!list.includes(n)));
  }

  s.section('D. invariants over js/');
  const files=fs.readdirSync(path.join(ROOT,'js')).filter(f=>f.endsWith('.js'));
  const moved=new Set(PLANNED);
  const bad=[],unlisted=[];let hdbCalls=0;
  for(const f of files){
    const src=read('js/'+f);
    const re=/\b(runTransaction|writeBatch)\(\s*(db|hdb)\b/g;let m;
    while(m=re.exec(src)){
      const line=src.slice(0,m.index).split('\n').length;
      // the call's body: a transaction to its closing paren; a batch to 2500 characters on; plus the 12 lines before it (refs built just above)
      let end;
      if(m[1]==='runTransaction'){let i=src.indexOf('(',m.index),d=0,j=i;for(;j<src.length;j++){if(src[j]==='(')d++;else if(src[j]===')'){d--;if(!d)break;}}end=j;}
      else end=Math.min(src.length,m.index+2500);
      const body=src.slice(0,m.index).split('\n').slice(-12).join('\n')+'\n'+src.slice(m.index,end);
      const touches=[...moved].filter(n=>new RegExp('[\'"`/]'+n+'[\'"`/]').test(body));
      if(m[2]==='hdb')hdbCalls++;
      else if(touches.length)bad.push(f+':'+line+' '+m[1]+'(db) touches '+touches.join(','));
    }
    const lit=/\b(?:doc|collection)\(\s*db\s*,\s*['"`]([A-Za-z0-9_]+)/g;
    while(m=lit.exec(src)){
      const n=m[1];
      if(HRM_LOOKING.test(n)&&!moved.has(n)&&!STAYS.includes(n))unlisted.push(f+': '+n);
    }
  }
  s.ok('no runTransaction/writeBatch passes db while touching a moved collection (use hdb)',bad.length===0,bad.join(' | ')||undefined);
  s.ok('HRM transactions/batches do use hdb (guards against the scan matching nothing)',hdbCalls>=20,'hdb calls: '+hdbCalls);
  s.ok('every HRM-looking collection name used in js/ is in the moved list (or is hrm_notifications)',unlisted.length===0,unlisted.join(' | ')||undefined);
  // Known mixed case: the piece-payslip transactions run on hdb but check gate passes and POs (NOT moved). Those two are read with a plain getDoc
  // (one transaction cannot span two databases); every moved collection in that function stays a tx.get.
  {const pi=read('js/payroll-individual.js'),i=pi.indexOf('async function pindPieceTxRead'),body=pi.slice(i,pi.indexOf('\n}\n',i));
    s.ok('pindPieceTxRead found',i>0&&body.length>100);
    s.ok('pindPieceTxRead reads gatepasses and pos with getDoc, never tx.get',/getDoc\(doc\(db,'gatepasses'/.test(body)&&/getDoc\(doc\(db,'pos'/.test(body)&&!/tx\.get\(doc\(db,'(gatepasses|pos)'/.test(body));
    s.ok('…and piece_paid / pay_rates (moved) still use tx.get',/tx\.get\(doc\(db,'piece_paid'/.test(body)&&/tx\.get\(doc\(db,'pay_rates'/.test(body));
    const pw=read('hrm-portal/src/stores/payrollWriter.ts');
    s.ok('portal txExtRead reads gatepasses and pos through the plain store read, the rest through tx.get',/PLAIN_READ_COLLS = new Set\(\['gatepasses', 'pos'\]\)/.test(pw)&&/plain\.getRaw/.test(pw)&&/tx\.get\(DOCTYPE_OF\[coll\]/.test(pw));}
  // the QA write guard in shared.js wraps runTransaction/writeBatch by forwarding the first argument, so hdb passes through
  const sh=read('js/shared.js');
  s.ok('shared.js QA guard forwards the db argument of runTransaction untouched',/rt\.apply\(this,\[d,function\(tx\)/.test(sh)&&/rt\.apply\(this,arguments\)/.test(sh));
  s.ok('shared.js QA guard wraps writeBatch with wb.apply(this,arguments)',/wb\.apply\(this,arguments\)/.test(sh));
  s.ok('hrm_notifications writers stay on db (never routed through hdb)',!files.some(f=>/hrm_notifications/.test(read('js/'+f).split('\n').filter(l=>/hdb/.test(l)).join('\n'))));

  s.section('E. wiring');
  const idx=read('index.html'),sw=read('sw.js');
  const iEnv=idx.indexOf('/js/env.js'),iHrmDb=idx.indexOf('/js/hrm-db.js'),iShared=idx.indexOf('/js/shared.js'),iBoot=idx.indexOf('<script type="module">');
  s.ok('index.html loads js/hrm-db.js after env.js and before shared.js and the module bootstrap',iEnv>0&&iHrmDb>iEnv&&iHrmDb<iShared&&iShared<iBoot);
  s.ok('sw.js precaches /js/hrm-db.js',sw.indexOf("'/js/hrm-db.js'")>0);
  s.ok("bootstrap creates the 'hrm' database only behind hrmDbEnabled()",/if\(typeof window\.hrmDbEnabled==='function'&&window\.hrmDbEnabled\(\)\)\{[\s\S]*?'hrm-db'\)[\s\S]*?\}\s*const authInst/.test(idx));
  s.ok('bootstrap exposes window.hrmdb and installs routing before __bootApp',/window\.hrmdb=firestoreHrmDb;[\s\S]*?hrmDbInstall\(window\)[\s\S]*?window\.__bootApp\(\)/.test(idx));
  s.ok("emulator mode connects the 'hrm' handle to the emulator",/getFirestore\(app,'hrm-db'\);\s*connectFirestoreEmulator\(firestoreHrmDb/.test(idx));

  return s;
};
