/* Sign-up accounts at login (Dec 2026): a person who is NOT in USER_DEFS signs in with
   <username>@groovy.op and the session is built from their own user_accounts/{uid} doc
   plus the client ROLE_TEMPLATES in js/auth.js. Same style and harness as login.test.js. */
'use strict';
const {loadApp,suite}=require('./harness');
const core=require('../netlify/lib/signup-core.js');
const J=JSON.stringify;

const DEFS=[
  {u:'afnan',name:'Afnan',email:'afnan@groovy.op',role:'owner',title:'Co-Founder',canPO:true,canFabric:true,stages:null},
  {u:'haris',name:'Haris',email:'haris@groovy.op',role:'worker',title:'QC Manager',canPO:false,canFabric:false,stages:['qc']}
];
function memStore(){const m={};return{m,getItem:k=>k in m?m[k]:null,setItem:(k,v)=>{m[k]=String(v);},removeItem:k=>{delete m[k];}};}

function boot(accounts,opts){
  opts=opts||{};
  const rec={signIns:[],signOuts:0,reads:[],started:0};
  const app=loadApp({files:['js/auth.js'],USER_DEFS:DEFS,globals:{
    localStorage:memStore(),sessionStorage:memStore(),
    btoa:s=>Buffer.from(s,'binary').toString('base64'),atob:s=>Buffer.from(s,'base64').toString('binary'),
    crypto:{getRandomValues:a=>a},Uint8Array,Buffer,
    setPersistence:async()=>{},browserLocalPersistence:'LOCAL',browserSessionPersistence:'SESSION',
    db:{},doc:(d,col,id)=>col+'/'+id,
    getDoc:async ref=>{rec.reads.push(ref);const id=ref.split('/')[1];const a=accounts[id];return{exists:()=>!!a,data:()=>a};},
    signInWithEmailAndPassword:async(a,email)=>{rec.signIns.push(email);
      const u=email.split('@')[0];
      return{user:{uid:'uid-'+u,email,displayName:opts.displayName!==undefined?opts.displayName:'Real Name',
        getIdTokenResult:async()=>({claims:opts.claims||{role:(accounts['uid-'+u]||{}).role}})}};},
    signOut:async()=>{rec.signOuts++;},
    navigator:{credentials:{store:async()=>{}}},
    window:{PasswordCredential:function(d){Object.assign(this,d);},
      PublicKeyCredential:{isUserVerifyingPlatformAuthenticatorAvailable:async()=>false},
      isSecureContext:true,addEventListener(){},matchMedia:()=>({matches:false})}
  }});
  app.run('session=null;startApp=function(){__started++};var __started=0;');
  return{app,rec,run:app.run};
}
const acct=(o)=>Object.assign({username:'newbie',role:'worker',employeeId:'E-7',k40Id:'4021',status:'active'},o||{});
async function login(b,user){
  b.app.el('l-user').value=user;b.app.el('l-pass').value='Zq7!mRw2#xLp';b.app.el('l-remember').checked=false;
  await b.run('window.doLogin()');
}

module.exports=async function(){
  const s=suite('signup-account');

  s.section('a sign-up account gets a session built from user_accounts + the role template');
  {
    const b=boot({'uid-newbie':acct()});
    await login(b,'  Newbie ');
    s.eq('signs in as <username>@groovy.op',b.rec.signIns[0],'newbie@groovy.op');
    s.eq('reads its OWN user_accounts doc by uid',b.rec.reads[0],'user_accounts/uid-newbie');
    const ses=JSON.parse(b.run('JSON.stringify(session)'));
    s.eq('u',ses.u,'newbie');s.eq('role from the doc',ses.role,'worker');s.eq('uid',ses.uid,'uid-newbie');
    s.eq('name from Auth displayName',ses.name,'Real Name');
    s.eq('title from the role template',ses.title,'Worker');
    s.eq('no PO right',ses.canPO,false);s.eq('no fabric right',ses.canFabric,false);
    {const b2=boot({'uid-shahmeer':acct({username:'shahmeer'})});await login(b2,'shahmeer');
      const q=JSON.parse(b2.run('JSON.stringify(session)'));
      s.eq('shahmeer: title QC Manager, rights unchanged (worker, no PO, no fabric, no stages)',[q.title,q.role,q.canPO,q.canFabric,J(q.stages)].join('|'),'QC Manager|worker|false|false|[]');}
    s.eq('stages empty array, as scoped USER_DEFS entries',J(ses.stages),'[]');
    s.eq('employeeId',ses.employeeId,'E-7');s.eq('empId',ses.empId,'E-7');s.eq('k40',ses.k40,'4021');
    s.eq('email on the session',ses.email,'newbie@groovy.op');
    s.eq('same top-level keys as a USER_DEFS entry (u,email,name,role,title,canPO,canFabric,stages,uid)',
      ['u','email','name','role','title','canPO','canFabric','stages','uid'].filter(k=>!(k in ses)).join()||'none','none');
    s.eq('not an owner or manager',['owner','manager'].includes(ses.role),false);
    s.eq('isOwner-style helpers say no',b.run('(typeof session!=="undefined"&&session.role==="owner")'),false);
    await new Promise(r=>setTimeout(r,560));
    s.eq('the app started',b.run('__started'),1);
  }
  {
    const b=boot({'uid-newbie':acct({role:'packing'})},{claims:{role:'packing'},displayName:''});
    await login(b,'newbie');
    s.eq('packing role honoured; falls back to username when no display name',b.run('session.role+"|"+session.name'),'packing|newbie');
    s.eq('isPacking() works for the new account',b.run('isPacking()'),true);
  }

  s.section('refusals: generic message, signed out, no session');
  const refuse=async(label,accounts,opts,user)=>{
    const b=boot(accounts,opts);await login(b,user||'newbie');
    s.eq(label+': no session',b.run('session'),null);
    s.eq(label+': signed out',b.rec.signOuts,1);
    s.eq(label+': generic wrong-credentials toast',b.app.state.toasts.join('|'),'Wrong username or password. Try again.');
    s.eq(label+': app never started',b.run('__started'),0);
  };
  await refuse('inactive account',{'uid-newbie':acct({status:'disabled'})});
  await refuse('missing status',{'uid-newbie':acct({status:undefined})});
  await refuse('no user_accounts doc',{});
  await refuse('owner role in the doc is not a template',{'uid-newbie':acct({role:'owner'})},{claims:{role:'owner'}});
  await refuse('manager role in the doc',{'uid-newbie':acct({role:'manager'})},{claims:{role:'manager'}});
  await refuse('prototype key as role',{'uid-newbie':acct({role:'constructor'})},{claims:{role:'constructor'}});
  await refuse('claims disagree with the doc',{'uid-newbie':acct()},{claims:{role:'store'}});
  await refuse('doc username differs from the signed-in address',{'uid-newbie':acct({username:'someoneelse'})});

  s.section('malformed usernames never reach Firebase');
  for(const bad of ['a@b.com','ab','x'.repeat(21),'has space','UPPER!','a/b/c']){
    const b=boot({});await login(b,bad);
    s.eq('"'+bad+'" makes no sign-in attempt',b.rec.signIns.length,0);
  }

  s.section('the USER_DEFS path is unchanged');
  {
    const b=boot({'uid-haris':acct({username:'haris',role:'owner'})});
    await login(b,'Haris');
    const ses=JSON.parse(b.run('JSON.stringify(session)'));
    s.eq('signs in with the def email',b.rec.signIns[0],'haris@groovy.op');
    s.eq('no user_accounts read for a listed user',b.rec.reads.length,0);
    s.eq('role/title/stages come from USER_DEFS, not from any doc',ses.role+'|'+ses.title+'|'+J(ses.stages),'worker|QC Manager|["qc"]');
    s.ok('no sign-up marker on a listed account',!('signup' in ses));
  }
  {
    const b=boot({});
    s.eq('_authRestoreDecision still finds listed accounts by email',b.run('_authRestoreDecision({email:"afnan@groovy.op"},null,"1",null).def.u'),'afnan');
    s.eq('… and still refuses unknown emails (the sign-up resolve is a separate step in shared.js)',b.run('_authRestoreDecision({email:"newbie@groovy.op"},null,"1",null).allow'),false);
  }

  s.section('session restore for a sign-up account (_gvLoadAccountDef)');
  {
    const b=boot({'uid-newbie':acct()});
    const user={uid:'uid-newbie',email:'newbie@groovy.op',displayName:'Real Name',getIdTokenResult:async()=>({claims:{role:'worker'}})};
    b.app.run('var __u='+J(user)+';__u.getIdTokenResult=async()=>({claims:{role:"worker"}});');
    const d=await b.run('_gvLoadAccountDef(__u)');
    s.eq('active account resolves',d&&d.u+'|'+d.role,'newbie|worker');
    const b2=boot({'uid-newbie':acct({status:'suspended'})});
    b2.app.run('var __u={uid:"uid-newbie",email:"newbie@groovy.op",displayName:"X"};');
    s.eq('inactive account does not',await b2.run('_gvLoadAccountDef(__u)'),null);
  }
  {
    const fs=require('fs'),path=require('path');
    const sh=fs.readFileSync(path.join(__dirname,'..','js','shared.js'),'utf8');
    s.ok('shared.js restore calls _gvLoadAccountDef only when no USER_DEFS match',/if\(!d\.def&&typeof _gvLoadAccountDef==='function'\)/.test(sh));
  }

  s.section('role template parity: client js/auth.js vs netlify/lib/signup-core.js');
  {
    const b=boot({});
    const client=JSON.parse(b.run('JSON.stringify(ROLE_TEMPLATES)'));
    s.eq('same role keys, same order',Object.keys(client).join(),Object.keys(core.ROLE_TEMPLATES).join());
    s.eq('labels match',Object.keys(core.ROLE_TEMPLATES).filter(k=>!client[k]||client[k].label!==core.ROLE_TEMPLATES[k].label).join()||'none','none');
    s.eq('default role exists on the client',client[core.DEFAULT_ROLE]!==undefined,true);
    s.eq('no privileged role on the client',['owner','manager','qa','csr_lead','designer','creator_content_ops_lead'].filter(r=>r in client).join()||'none','none');
    s.eq('no template grants PO or fabric rights',Object.keys(client).filter(k=>client[k].canPO||client[k].canFabric).join()||'none','none');
  }

  return s;
};
