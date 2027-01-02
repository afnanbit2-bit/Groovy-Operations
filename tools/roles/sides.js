/* The app and server sides of tools/roles/compare.js, and the table of checks that exist on more than one side.
   App: every script of index.html in one node sandbox (the version's own tests/harness.js), a session per login, then
     1. each row of tests/role-checks-table.js,
     2. every function of js/ whose NAME says it is a yes-or-no question (found by reading the files, so a check nobody listed is asked too),
     3. what the side menu, the phone menu and its More sheet hold, and two role words.
   Server: each function that lets people in by address, called with a made-up token on an in-memory Firestore and Auth. Refused = 401 or 403.
   No person is named here, and none may be. */
'use strict';
const fs=require('fs');
const path=require('path');
const Module=require('module');
const {ASSIGN}=require('../../netlify/lib/roles-server.js');   // the collection's name; here it is only filled in memory

/* ── app ── */
const ASK=/^_?(?:[a-z][a-z0-9]*)?(?:Can|Is|May|Sees?|Allowed)[A-Z]\w*$|^_?(?:can|is|may|sees?)[A-Z]\w*$/;
function questions(root){
  const out=new Map(),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  for(const f of [...html.matchAll(/<script[^>]*src="\/?(js\/[^"?]+)/g)].map(m=>m[1])){
    const t=fs.readFileSync(path.join(root,f),'utf8');
    for(const m of t.matchAll(/^(?:async\s+)?function\s+(\w+)\s*\(([^)]*)\)|^const\s+(\w+)\s*=\s*(?:\(([^)]*)\)|(\w+))\s*=>/gm)){
      const name=m[1]||m[3],args=(m[2]===undefined?(m[4]===undefined?m[5]:m[4]):m[2]).split(',').map(x=>x.trim()).filter(Boolean);
      if(!ASK.test(name)||args.length>1)continue;
      const who=args.length&&/^(u|user|username|who|login|n|name)\b/.test(args[0]);
      if(args.length&&!who&&!/=/.test(args[0]))continue;                      // asks about a thing, not about a login
      out.set(name,who?`${name}(session.u)`:`${name}()`);
    }
  }
  return out;
}
function openVersion(root,table){
  const h=path.join(root,'tests/harness.js');
  delete require.cache[require.resolve(h)];
  const app=table.openApp(require(h).loadApp,root);
  app.run(`function rcIds(h){return [...new Set([...h.matchAll(/showPage\\('([^']+)'/g)].map(m=>m[1]))].sort().join();}`);
  return app;
}
const WORDS={'side menu':'rcIds(rcNav())','phone menu':'rcIds(rcPhone())','More sheet':'rcMore().slice().sort().join()','Project Denim role':"String(typeof pdv2rlRole==='function'?pdv2rlRole():'').replace(/^none$/,'')"};
// Three checks inside a larger piece of page that the table does not hold.
const MORE={
  'Seasons tab: may save':`(()=>{const d=_plibD;_plibD={P:{}};try{return _plibSeasonsTab().includes('data-k="seasons"');}finally{_plibD=d;}})()`,
  'phone menu without the QC Department: the QC button':`(()=>{const f=qcdCanSee;qcdCanSee=()=>false;try{return rcPhone().includes("showPage('qc-disposition')");}finally{qcdCanSee=f;}})()`,
  'phone menu with the QC Department: the QC button':`(()=>{const f=qcdCanSee;qcdCanSee=()=>true;try{return rcPhone().includes("showPage('qc-dept')");}finally{qcdCanSee=f;}})()`
};
/* p = {login,email,baseRole,signup,codes}; `bare` = only the codes: another login name, nothing that is written on the login itself. */
function sessionOf(app,p,bare){
  const J=JSON.stringify,uid='U-'+p.login;
  const own=`USER_DEFS.find(x=>x.u===${J(p.login)})`;
  let def;
  if(!bare&&app.run(`!!${own}`))def=own;
  else if(p.signup)def=`_gvDefFromAccount({status:'active',role:${J(p.baseRole)},username:${J(bare?'zz.roles':p.login)}},{uid:${J(uid)},email:${J((bare?'zz.roles':p.login)+'@groovy.op')},displayName:'Test'},null)`;
  else def=`({u:${J(bare?'zz.roles':p.login)},email:${J(p.email)},name:'Test',role:${J(p.baseRole)},title:'',canPO:false,canFabric:false,stages:[]})`;
  app.run(`session=_gvSessionFrom(${def},${J(uid)});session.r=typeof rolCodes==='function'?rolCodes({r:${J(p.codes)}}):[];`);
}
async function appRights(app,asks,p,bare){
  const out={};
  sessionOf(app,p,bare);
  for(const [k,code] of asks){
    let v;try{v=await app.run(code);}catch(e){v='error: '+String(e&&e.message||e).slice(0,90);}
    out[k]=k in WORDS?String(v):typeof v==='string'&&v.startsWith('error: ')?v:!!v;
  }
  return out;
}

/* ── server ── */
const CALLS={
  'board-seed':{},'denim-ledger-sync-now-background':{},'postex-reconcile-now-background':{},'shopify-order-backfill':{since:'x'},'shopify-order-refresh-now-background':{},
  'shopify-sync-repair-background':{from:'x'},'shopify-catalog-now-background':{},'marketing-discounts':{action:'x'},'instagram-business-discovery':{action:'x'},
  'bridge-ping':{},'bridge-book':{},'bridge-cancel':{},'bridge-label':{},'bridge-cities':{},'bridge-advise':{},'bridge-charges':{},
  'admin-reset-password':{targetEmail:'testb@groovy.op',newPassword:'Quiet-Lamp-4417-Rope'},'admin-seed-profiles':{accounts:[{username:'testb',email:'testb@groovy.op'}]},'admin-rename-display':{},
  'denim-ledger-redact':{orderId:'1'},'signup-admin':{action:'x'},'act-as':{action:'start',employeeId:'E-b',reason:'Test reason'},'ma-attach':{action:'x'},'ma-share':{action:'x'},
  'ma-rollup-now-background':{},'shopify-article-rollup-now-background':{}
};
const ENV={FIREBASE_SERVICE_ACCOUNT:'{"project_id":"demo-test","client_email":"x@demo-test","private_key":"k"}',SHOPIFY_CLIENT_ID:'x',SHOPIFY_CLIENT_SECRET:'x',SHOPIFY_STORE_DOMAIN:'x.invalid',
  SX_RUN:'1',SIGNUP_ENABLED:'1',SIGNUP_PEPPER:'pepper-for-the-test-only-0123456789',ACTAS_ENABLED:'1',POSTEX_API_TOKEN:undefined,HRM_DB:undefined,DENIM_LEDGER_WRITE:undefined,SHOPIFY_ACCESS_TOKEN:undefined};
/* Opens the functions of one version. ask(p, bare) answers {function: true | false}. targetClaims = the claims of the login
   that is acted on (a password reset, acting as somebody): only the count of call sites uses it. */
function openServer(root,rol,stub){
  const at=path.join(fs.realpathSync(root),'netlify')+path.sep;Object.keys(require.cache).forEach(k=>{if(k.startsWith(at))delete require.cache[k];});   // a function keeps the first Firebase it was given; the cache holds real paths (on a Mac the temp folder is a link)
  let env=null;
  const live={apps:[{}],initializeApp(){},credential:{cert:()=>({})},auth:()=>env.auth,firestore:Object.assign(()=>env.db,{FieldPath:{documentId:()=>'__name__'}})};
  const jobs={'firebase-admin':()=>live,'../../scripts/board-seed-plan.js':()=>({runSeed:async()=>({})}),
    '../lib/denim-ledger-core':()=>({runSync:async()=>({}),redactName:async()=>({ok:true})}),'./shopify-catalog-sync.js':()=>({handler:async()=>({statusCode:200,body:'{}'})}),
    './ma-rollup-background.js':()=>({runRollup:async()=>({state:'done'})}),'./shopify-article-rollup-background.js':()=>({runRollup:async()=>({state:'done'})})};
  const inside=async f=>{
    const keep={},load=Module._load,log=[console.log,console.error,console.warn],net=global.fetch;
    for(const k of Object.keys(ENV)){keep[k]=process.env[k];if(ENV[k]===undefined)delete process.env[k];else process.env[k]=ENV[k];}
    Module._load=function(r){return jobs[r]?jobs[r]():load.apply(this,arguments);};
    global.fetch=async()=>{throw new Error('no network here');};console.log=console.error=console.warn=()=>{};
    try{return await f();}
    finally{
      Module._load=load;global.fetch=net;[console.log,console.error,console.warn]=log;
      for(const k of Object.keys(ENV)){if(keep[k]===undefined)delete process.env[k];else process.env[k]=keep[k];}
    }
  };
  const world=(p,targetClaims)=>{
    env=stub.make();const byUid={},uid='U-'+p.login;
    const login=(id,email,o)=>{byUid[id]=Object.assign({uid:id,email,disabled:false},o);env.users[email]=byUid[id];};
    env.auth.getUser=async id=>{if(!byUid[id])throw Object.assign(new Error('nf'),{code:'auth/user-not-found'});return byUid[id];};
    env.auth.getUsers=async l=>({users:l.map(x=>env.users[x.email]).filter(Boolean)});
    env.auth.updateUser=async()=>{};env.auth.createCustomToken=async()=>'CT';
    const coll=env.db.collection;env.db.collection=n=>{const c=coll(n);return Object.assign(c,{select:()=>c});};
    login('U-testb','testb@groovy.op',{customClaims:targetClaims});login(uid,p.email);
    env.seed('employees','E-b',{username:'testb',name:'Test B',status:'active'});
    env.tokens.T=Object.assign({uid,email:p.email,auth_time:Math.floor(Date.now()/1000),r:p.codes.filter(c=>!rol.rolIsLabel(c))},p.signup?{role:p.baseRole,empId:'E-'+p.login}:{});
    p.codes.forEach(c=>env.seed(ASSIGN,c+'-'+uid,{role:rol.rolByCode(c).id,code:c,uid,employeeId:'E-'+uid,from:Date.now()-864e5,to:null,closing:null,endedAt:null}));
  };
  return {
    names:()=>Object.keys(CALLS),
    async ask(p,bare,targetClaims){
      const who=bare?Object.assign({},p,{login:'zz.roles',email:'zz.roles@groovy.op'}):p,out={};
      await inside(async()=>{
        for(const [n,body] of Object.entries(CALLS)){
          world(who,targetClaims);
          const r=await require(path.join(root,'netlify/functions',n+'.js')).handler({httpMethod:'POST',headers:{authorization:'Bearer T'},body:JSON.stringify(Object.assign({idToken:'T'},body))},{});
          out[n]=r.statusCode!==401&&r.statusCode!==403;
        }
        if(targetClaims){world(who,targetClaims);await require(path.join(root,'netlify/functions/act-as.js')).handler({httpMethod:'POST',headers:{},body:JSON.stringify({idToken:'T',action:'list'})},{});}
      });
      return out;
    }
  };
}
/* The functions that let somebody in by address or role, read from the files: a new one must be put into CALLS. */
function doors(root){
  const d=path.join(root,'netlify/functions');
  return fs.readdirSync(d).filter(f=>f.endsWith('.js')&&!/^role-/.test(f)).filter(f=>{
    const t=fs.readFileSync(path.join(d,f),'utf8').replace(/^\s*(\/\/|\*|\/\*).*$/gm,'');
    return /\b(byToken|byRecords)\(|\bverifyOwner\(|[\w)]\.http\(/.test(t);
  }).map(f=>f.slice(0,-3)).sort();
}

/* ── the same check on more than one side ──
   app: an expression; portal: a key of portalRights; server: a function; rules / hrm: the rights a holder needs, in firestore.rules / firestore.hrm.rules.
   wide: the rule lets more people through than the screen on purpose (one right covers several actions, told apart by its fields). */
const HOLD='(()=>{OLK_PILOT_USERS.push(session.u);try{return olkCanHold();}finally{OLK_PILOT_USERS.pop();}})()';
const PAIRS=[
  {what:'approve an advance',app:'_canApproveAdvances()',portal:'advances.canApprove',hrm:'/advance_requests/{doc} update',rules:'/advance_requests/{doc} update'},
  {what:'decide or change a loan',app:'_canManageLoans()',portal:'loans.canDecide',hrm:'/loans/{doc} update',rules:'/loans/{doc} update'},
  {what:'correct attendance',app:'hcorrCanCorrect()',portal:'attendance.canCorrect',hrm:'/attendance_corrections/{id} create',rules:'/attendance_corrections/{id} create'},
  {what:'excuse a day',app:'hshiftCanExcuse()',portal:'attendance.canExcuse',hrm:'/attendance_excuses/{id} create',rules:'/attendance_excuses/{id} create'},
  {what:'take an excuse back',app:'hshiftCanUndoExcuse()',hrm:'/attendance_excuses/{id} delete',rules:'/attendance_excuses/{id} delete'},
  {what:'approve overtime',app:'hovtCanApprove()',portal:'overtime.canApprove',hrm:'/overtime_approvals/{id} create',rules:'/overtime_approvals/{id} create'},
  {what:'decide leave',app:'hleaveCanManage()',portal:'logic.leave',hrm:'/leave_requests/{id} update',rules:'/leave_requests/{id} update'},
  {what:'manage an exit',app:'hexitCanManage()',portal:'exits.canManage',hrm:'/employee_exits/{id} create',rules:'/employee_exits/{id} create'},
  {what:'answer an attendance request',portal:'requests.decide (write)',hrm:'/attendance_requests/{id} update',rules:'/attendance_requests/{id} update'},
  {what:'answer a shift request',portal:'shiftRequests.canAnswer',hrm:'/shift_requests/{id} update'},
  {what:'see payslips',app:'_canViewPayroll()',portal:'payroll.canView',hrm:'/payslips/{doc} get',rules:'/payslips/{doc} get'},
  {what:'prepare or pay a payslip',app:'_canManagePayslips()',portal:'payroll.canManage',hrm:'/payslips/{doc} update',rules:'/payslips/{doc} update'},
  {what:'check a payslip',app:'_canCheckPayslips()',portal:'payroll.canCheck',hrm:'/payslips/{doc} update',rules:'/payslips/{doc} update',wide:true},
  {what:'run payroll (the old runs)',app:'_canProcessPayroll()',portal:'payroll.canProcess',hrm:'/payroll_runs/{doc} create',rules:'/payroll_runs/{doc} create'},
  {what:'change the policy',app:'_canEditPolicy()',portal:'policy.isOwner',hrm:'/hrm_policies/{doc} update',rules:'/hrm_policies/{doc} update'},
  {what:'see the rate card',portal:'pieceRates.canView',hrm:'/pay_rates/{id} get',rules:'/pay_rates/{id} get'},
  {what:'change the rate card',portal:'pieceRates.isOwner',hrm:'/pay_rates/{id} create',rules:'/pay_rates/{id} create'},
  {what:'post an announcement',portal:'announcements.canPost',hrm:'/announcements/{id} create'},
  {what:'rebuild the staff directory',app:'sdCanRebuild()',hrm:'/staff_directory/{empId} create',rules:'/staff_directory/{empId} create',wide:true},
  {what:'the Board',app:'isBoardUser()',rules:'/board_items/{id} get'},
  {what:'the Board as an owner',app:'isBoardOwner()',rules:'/board_config/{doc} update',server:'board-seed'},
  {what:'approve a paid PR',app:'canApprovePaidPR()',rules:'/paid_pr_requests/{id} update',wide:true},
  {what:'change the scoring',app:'canEditScoring()',rules:'/scoring_config/{doc} update'},
  {what:'printing bills',app:'canApproveBilling()',rules:'/printing_billing/{doc} update',wide:true},
  {what:'QC reports of embellishment',app:'canViewQCReport()',rules:'/qc_reports/{doc} create',wide:true},
  {what:'delete fabric',app:'_fabCanDelete()',rules:'/fabric_inventory/{doc} delete'},
  {what:'fulfilment settings',app:'_fulfillCanSettings()',rules:'/fulfillment_settings/{doc} update'},
  {what:'delete a gate pass',app:'_gpCanForceDelete()',rules:'/gatepasses/{doc} delete'},
  {what:'answer a gate pass edit',app:'gpeIsManager(session.u)',rules:'/gatepass_edit_requests/{doc} update'},
  {what:'gate pass parties',app:'gpcCanEditParty(session.u)',rules:'/gp_parties/{key} create'},
  {what:'gate pass settings',app:'gpcCanEditSettings(session.u)',rules:'/gp_settings/{doc} create'},
  {what:'Master Accounts',app:'maCanSee()',rules:'/ma_journal/{docId} get',server:'ma-attach'},
  {what:'run Master Accounts',app:'_maCanRun()',rules:'/ma_journal/{docId} create',server:'ma-rollup-now-background'},
  {what:'hold an order',app:HOLD,rules:'/order_holds/{doc} create'},
  {what:'Bridge courier',app:'brgCanBook()',rules:'/bridge_parcels/{doc} get',server:'bridge-book'},
  {what:'courier returns',app:'wrtCanSee()',rules:'/courier_returns/{trackingNumber} create'},
  {what:'warehouse sales',app:'whsCanView()',rules:'/wh_sales/{orderNo} create'},
  {what:'employee purchases',app:'pbuyCanSee()',rules:'/employee_purchases/{id} create',hrm:'/employee_purchases/{id} create'},
  {what:'store cash as an owner',app:'_storeIsSuper()',rules:'/store_cash_ledger/{doc} create'},
  {what:'close the accounts',app:'_acctIsSuper()',rules:'/acct_closes/{doc} create'},
  {what:'manage production',app:'phCanManage()',rules:'/ph_settings/{doc} create'},
  {what:'QC counts',app:'phCanQcOps()',rules:'/po_qc_entries/{id} create'},
  {what:'save a cut draft',app:'poeCanEnter(session.u)||poeIsManager(session.u)',rules:'/po_drafts/{id} create'},
  {what:'create a PO',app:'poCanCreateNow()',rules:'/pos/{doc} create'},
  {what:'delete a PO',app:'_poCanDelete()',rules:'/pos/{doc} delete'},
  {what:'change the product library',app:'plibCanEdit()',rules:'/articles/{code} update',server:'shopify-catalog-now-background'},
  {what:"change somebody else's profile",app:'_profIsAdmin()',rules:'/user_profiles/{uid} update',server:'admin-seed-profiles'},
  {what:'reset a password',app:'_profIsAdmin()',server:'admin-reset-password'},
  {what:'see Project Denim',app:"pdv2rlCan('see')",rules:'/project_denim_ledger/{lid} get'},
  {what:'void a Denim payment',app:"pdv2rlCan('paymentVoid')",rules:'/project_denim_payments/{pid} update'},
  {what:'marketing codes',server:'marketing-discounts',rules:'/discount_codes/{id} get'}
];
module.exports={questions,openVersion,WORDS,MORE,appRights,openServer,doors,CALLS,PAIRS};
