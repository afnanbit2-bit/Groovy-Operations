/* Roles, not names, step 3 in the app: a check passes for "on the old name list OR holds the role".
   1. session.r: this login's own codes from its own ID token, through the real sign-in, restore and act-as code; [] whenever anything fails.
   2. gvHasRole / gvUserHasRole.
   3. Every row of tests/role-checks-table.js, with a made-up login: each role code alone, so a role that opens too much fails as well as one that
      opens too little. A label opens nothing anywhere. The old lists still answer alone.
   NOT proved here: that a real Auth server puts `r` in the token, also in a token made for acting as somebody (no Firebase in this place). */
'use strict';
const fs=require('fs');
const path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const {ROLE_CHECKS,openApp}=require('./role-checks-table');
const J=JSON.stringify;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const user=(uid,email,claims)=>({uid,email,getIdToken:async()=>'t',getIdTokenResult:typeof claims==='function'?claims:async()=>({claims})});

module.exports=async function(){
  const s=suite('roles-beside-names');
  const quietly=()=>{};process.on('unhandledRejection',quietly);
  try{await body(s);}catch(e){s.ok('suite ran to the end',false,String(e&&e.stack||e));}
  finally{process.removeListener('unhandledRejection',quietly);}
  return s;
};

async function body(s){
  const app=openApp(loadApp,ROOT),run=c=>app.run(c),ctx=app.ctx;
  const T=run('ROL_TABLE.map(x=>({code:x.code,kind:x.kind}))'),codes=T.map(x=>x.code),labels=T.filter(x=>x.kind==='label').map(x=>x.code);
  const be=(role,r,u)=>run(`session={uid:'u-t',u:${J(u||'testa')},name:'Test A',role:${J(role)},title:'x',canPO:false,canFabric:false,stages:[],r:${J(r)}}`);
  const r=()=>run('JSON.stringify(session&&session.r)');

  s.section('session.r: reading the token');
  const take=async(claims,o)=>{
    run(`session=_gvSessionFrom(${J({u:'testa',role:(o||{}).role||'worker',name:'Test A'})},'u-t')`);
    s.eq((o||{}).label?'[] before the read: '+o.label:'the session starts with []',r(),'[]');
    ctx.__fb=user((o||{}).uid||'u-t','testa@groovy.op',claims);await run('_gvTakeRoles(session,__fb)');return r();
  };
  s.eq('known codes only, in table order, no label, no unknown',await take({r:['qcc','zzz','bnd','fac','own']}),'["own","qcc"]');
  for(const [l,c] of [['no r in the token',{}],['r is not a list',{r:'own'}],['no claims',undefined],['the read fails',async()=>{throw new Error('offline');}],['the read gives nothing',async()=>null]])
    s.eq(l+' = no roles',await take(c),'[]');
  s.eq('a token of another login gives nothing',await take({r:['own']},{uid:'u-other'}),'[]');
  run(`session=_gvSessionFrom({u:'testa',role:'worker',r:['own']},'u-t')`);
  s.eq('codes written on a user definition are not taken over',r(),'[]');
  run('_gvTakeRoles(session,null)');run('_gvTakeRoles(null,__fb)');
  s.eq('no Firebase user, or no session: nothing thrown',r(),'[]');
  {
    let go;ctx.__fb=user('u-t','testa@groovy.op',()=>new Promise(x=>{go=x;}));
    run(`session=_gvSessionFrom({u:'testa',role:'worker'},'u-t');__p=_gvTakeRoles(session,__fb)`);
    const t0=Date.now();await run('_gvRolesSoon()');
    s.ok('a token that does not come holds the start back 150 ms at most',Date.now()-t0<1000&&r()==='[]',(Date.now()-t0)+' ms');
    run(`__old=session;session=_gvSessionFrom({u:'testb',role:'worker'},'u-t')`);
    go({claims:{r:['own']}});await run('__p');
    s.ok('codes that come after somebody else took over land on neither',r()==='[]'&&run('__old.r.length')===0);
  }
  {
    run('startApp.__n=0;__nav=0;__bn=buildNav;buildNav=()=>{__nav++;}');
    ctx.document.getElementById('scr-app').style.display='none';await take({r:['opm']},{label:'app not open yet'});
    s.eq('before the app is open the menu is left alone',run('__nav'),0);
    ctx.document.getElementById('scr-app').style.display='flex';await take({r:['opm']},{label:'app open'});
    s.eq('codes that come after the menu was drawn draw it again',run('__nav'),1);
    await take({},{label:'app open, no codes'});
    s.eq('a login without codes never causes a second drawing',run('__nav'),1);
    run('buildNav=__bn');
  }

  s.section('session.r: the real ways in');
  run('__starts=0;startApp=()=>{__starts++;};logActivity=async()=>{};_loginLeave=f=>f();authLoginNeedsPasswordChange=()=>false;window.authLoginNeedsPasswordChange=()=>false;window.PasswordCredential=undefined;_lockEnableAfterLogin=()=>{};signOut=async()=>{}');
  const signIn=async(name,fb,acct)=>{
    run('session=null;__starts=0');ctx.__fb=fb;
    ctx.document.getElementById('l-user').value=name;ctx.document.getElementById('l-pass').value='x-Long-pass-9';
    ctx.signInWithEmailAndPassword=async()=>({user:fb});ctx.getDoc=async()=>({exists:()=>!!acct,data:()=>acct});
    await run('window.doLogin()');await sleep(320);
  };
  const builtIn=run("USER_DEFS.find(x=>x.role==='worker')"),owner=run("USER_DEFS.find(x=>x.role==='owner')");
  await signIn(builtIn.u,user('u-b',builtIn.email,{r:['str']}));
  s.ok('password, a built-in login: its codes, and the app starts',r()==='["str"]'&&run('session.u')===builtIn.u&&run('__starts')===1,r());
  const acct={status:'active',role:'viewer',username:'testa'};
  await signIn('testa',user('u-t','testa@groovy.op',{role:'viewer',r:['ctl']}),acct);
  s.ok('password, a signed-up account: its codes, and its base role stays',r()==='["ctl"]'&&run('session.role')==='viewer'&&run('session.signup')===true&&run('__starts')===1,r());
  let hung=0;const never=()=>{hung++;return new Promise(()=>{});};
  await signIn(builtIn.u,user('u-b',builtIn.email,never));
  s.ok('a token read that never ends does not hold up the sign-in',hung===1&&run('__starts')===1&&r()==='[]');
  await signIn(builtIn.u,user('u-b',builtIn.email,async()=>{throw new Error('x');}));
  s.ok('a token read that fails does not break the sign-in',run('__starts')===1&&r()==='[]');

  // act-as: the owner's token is in hand first, the acted session gets the target's codes and only those
  const actAs=async claims=>{
    run('session=null;__starts=0;loginInProgress=true;_aaFlow=true;_aaBusy=false;_aaPicked={employeeId:"E1",name:"x"};_aaCall=async()=>({token:"t",email:__target.email,expiresAt:Date.now()+1e6})');
    ctx.auth.currentUser=user('u-owner',owner.email,{r:['own','acl']});ctx.signInWithCustomToken=async()=>({user:user('u-b',builtIn.email,claims)});
    await run('window.aaStart()');await sleep(320);
  };
  ctx.__target=builtIn;if(!ctx.auth)ctx.auth={};
  await actAs({actAs:'u-owner',actAsExp:Date.now()+1e6,r:['qcc']});
  s.ok("acting as somebody: the target's codes",run('session&&session.u')===builtIn.u&&r()==='["qcc"]',r());
  s.ok("and no power of the owner's",run('gvHasRole("own","acl")')===false&&run('gvHasRole("qcc")')===true);
  await actAs({actAs:'u-owner',actAsExp:Date.now()+1e6});
  s.eq('acting as somebody without roles: none',r(),'[]');
  ctx.auth.currentUser=null;

  // Every place that builds a session asks for the codes at once, and none waits for them.
  const src=['js/auth.js','js/actas.js','js/shared.js'].map(f=>fs.readFileSync(path.join(ROOT,f),'utf8').replace(/\r\n/g,'\n')).join('\n');
  const built=src.match(/session=(?:\(typeof _gvSessionFrom==='function'\)\?)?_gvSessionFrom\((?:def|d\.def),[^\n]*\n[^\n]*/g)||[];
  s.ok('four places build a session (password, passkey, act-as, restore) and each reads the codes on the next line',built.length===4&&built.every(x=>/\n\s*(if\(typeof _gvTakeRoles==='function'\))?_gvTakeRoles\(session,(cred\.user|c\.user|user)\);/.test(x)),built.length);
  s.ok('nobody awaits the read',!/await _gvTakeRoles/.test(src));

  s.section('gvHasRole and gvUserHasRole');
  be('worker',['qcc','str']);
  s.ok('holds one of the wanted codes',run('gvHasRole("own","str")')===true&&run('gvHasRole("own")')===false&&run('gvHasRole()')===false);
  s.ok('by username: the signed-in person only',run('gvUserHasRole("testa","str")')===true&&run('gvUserHasRole(" TestA ","str")')===true&&run('gvUserHasRole("testb","str")')===false&&run('gvUserHasRole("","str")')===false&&run('gvUserHasRole(undefined,"str")')===false);
  be('worker',codes);
  s.ok('a label is never held, even written on the session',labels.length===2&&labels.every(c=>run(`gvHasRole(${J(c)})`)===false));
  for(const [l,x] of [['the test login',{qa:true,role:'owner'}],['a raw test-login session',{role:'qa'}],['an outside Denim login',{role:'denim_partner'}]]){
    run(`session=Object.assign({uid:'q',u:'testa',name:'T',stages:[],r:${J(codes)}},${J(x)})`);
    s.ok(l+' holds no role, whatever its token says',codes.every(c=>run(`gvHasRole(${J(c)})`)===false));
  }
  run('session=null');s.eq('signed out',run('gvHasRole("own")'),false);
  run('session={u:"testa",role:"worker"}');s.eq('a session from before this version (no r)',run('gvHasRole("own")'),false);
  be('worker',['own']);
  s.eq('js/roles-core.js missing: closed, not an error',run('(()=>{const f=rolHas;rolHas=undefined;try{return gvHasRole("own");}finally{rolHas=f;}})()'),false);

  s.section('every check: the list or the role ('+ROLE_CHECKS.length+')');
  for(const c of ROLE_CHECKS){
    const open=[];let none=null,all=null,err='';
    try{
      be(c.base,[]);none=!!await run(c.check);
      be(c.base,labels);const l=!!await run(c.check);
      if(l)open.push('labels');
      for(const x of codes){be(c.base,[x]);if(await run(c.check))open.push(x);}
    }catch(e){err=String(e&&e.message||e);}
    const want=c.codes.slice().sort().join(),got=open.sort().join();
    s.ok(c.check.slice(0,70)+' : '+(c.codes.join(' ')||'no role'),!err&&none===false&&got===want,err||(none?'open without any role':got===want?undefined:'opened by: '+got));
  }

  s.section('the old lists answer alone');
  {
    const lists={BOARD_USERS:'isBoardUser()',BOARD_OWNERS:'isBoardOwner()',BRG_USERS:'brgCanBook()',FULFILL_SETTINGS_USERS:'_fulfillCanSettings()',GP_MANAGE_USERS:'gpeIsManager(session.u)',GPC_PARTY_USERS:'gpcCanEditParty(session.u)',
      GPE_OWNERS:'gpeIsOwner(session.u)',GPX_OWNERS:'gpxCanClearGateOut(session.u)',GPR_DECIDERS:'gprCanSee(session.u)',HCL_USERS:'hclCanUse()',HCORR_USERS:'hcorrCanCorrect()',HEXIT_USERS:'hexitCanManage()',HLEAVE_USERS:'hleaveCanManage()',
      HSHIFT_EXCUSE_USERS:'hshiftCanExcuse()',HSHIFT_OT_USERS:'hovtCanApprove()',_MA_USERS:'maCanSee()',_PHIST_OWNERS:'_phistIsOwner()',_PH_USERS:'phCanSee()',_PH_MANAGE_USERS:'phCanManage()',_PH_QC_USERS:'phCanQc()',POE_ENTRY_USERS:'poeCanEnter(session.u)',
      POE_MANAGERS:'poeIsManager(session.u)',PO_FLOW2_CREATORS:'poCanCreateNow()',_PB_USERS:'pbCanUse()',_PLIB_USERS:'plibCanEdit()',_PLIB_TRIMMERS:'plibCanTrim()',_PROFILE_ADMINS:'_profIsAdmin()',_PBUY_USERS:'pbuyCanSee()',_PBUY_ERP_USERS:'pbuyCanErp()',
      _CREATIVE_HUB_USERS:'_canSeeCreativeHub()',_SD_OWNERS:'sdCanRebuild()',_ACCT_SUPER_USERS:'_acctIsSuper()',ACCT_OUTSIDE_USERS:'_acctSeesOutside()',_STORE_SUPER_USERS:'_storeIsSuper()',_WRT_USERS:'wrtCanSee()',_WHS_USERS:'whsCanView()',VGP_MAKERS:"vgpCanMake(null,'x')"};
    for(const [l,check] of Object.entries(lists)){
      const us=run('Array.from('+l+')'),bad=us.filter(u=>{be('worker',[],u);return !run(check);});
      s.ok(l+' opens '+check+' for each of its '+us.length+' logins, without a role',us.length>0&&!bad.length,bad.length?bad.length+' refused':undefined);
    }
  }

  s.section('a role never takes anything away');
  {
    run(`rcCard=()=>_recPlacementHTML({name:'x',notesEn:'Keep it flat'},0)`);
    be('manager',[]);const list=run('renderPrintingJobsPage()'),card=run('rcCard()');
    be('manager',['stl','qcc']);
    s.ok('the full job list stays for a manager who also leads stitching or QC',list.length>0&&run('renderPrintingJobsPage()')===list);
    s.ok('and so do the worker instructions on a recipe',card.includes('Keep it flat')&&run('rcCard()')===card);
    be('worker',['stl']);s.ok('a stitching lead alone gets the stitching queue',run('renderPrintingJobsPage()')!==list);
    be('worker',['qcc']);s.ok('a QC checker alone gets the short recipe card',!run('rcCard()').includes('Keep it flat'));
    s.ok("a role holder's own entry is not shown under the cutting desk's old name",/POE_ENTRY_USERS\.includes\(po\.entryStartedBy\)/.test(fs.readFileSync(path.join(ROOT,'js/po-entry.js'),'utf8')));
  }

  s.section('without the app (functions, plain node)');
  {
    const c=require('../js/ma-core.js'),g=require('../js/gp-core.js');
    s.ok('a file a server also reads answers from the list alone and does not fail',!!c.maDisputePatch({dt:'cpr',derived:true},'testa',{},{}).error&&g.gpcCanEditParty('testa')===false);
    s.ok('no list and no role: closed in every sandbox of the harness',loadApp({files:['js/ph-data.js'],session:{u:'testa',role:'worker'}}).run('phCanSee()')===false);
    s.ok('and the role opens there too',loadApp({files:['js/ph-data.js'],session:{u:'testa',role:'worker',r:['ctl']}}).run('phCanSee()')===true);
  }
}
