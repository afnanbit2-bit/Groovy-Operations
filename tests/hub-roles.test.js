/* ────────────────────────────────────────────────────────────────────────
   Hub (js/hub.js) and the role scopes of js/shared.js showPage / buildNav.

   Guards: every INTERNAL office role on the pilot lists can open 'hub' and finds it in its sidebar and phone bar or More sheet; the external
   partner can not, even when named on the list; a person who is not on the list never sees it; the QA harness (owner-styled,
   qa:true) can open it. What it does NOT prove: how the bars look, or that the pilot lists name the right people (they are empty).
   ──────────────────────────────────────────────────────────────────────── */
'use strict';
const harness=require('./harness');
const {suite}=harness;
const LS={getItem:()=>null,setItem(){},removeItem(){}};
const J=v=>JSON.stringify(v);
const def=(u,role,extra)=>Object.assign({uid:'x-'+u,u,name:u,role,title:role,email:u+'@groovy.op',canPO:false,canFabric:false,stages:[]},extra||{});

// [label, session, expected reach]. One entry per role in USER_DEFS / ROLE_TEMPLATES.
const ROLES=[
  ['owner (afnan, ammar)',def('afnan','owner',{canPO:true,canFabric:true,stages:null}),true],
  ['QA harness (owner-styled, qa:true)',def('claude','owner',{qa:true,canPO:true,canFabric:true,stages:null}),true],
  ['manager (mustafa, arfat)',def('mustafa','manager',{canPO:true,canFabric:true,stages:null}),true],
  ['store manager (raees)',def('raees','store'),true],
  ['worker, QC (haris)',def('haris','worker',{stages:['qc']}),true],
  ['worker, production lead (asghar)',def('asghar','worker',{stages:['printing']}),true],
  ['viewer, cutting and fabric (uzaib)',def('uzaib','viewer',{canFabric:true,stages:['cutting']}),true],
  ['packing (faizan)',def('faizan','packing'),true],
  ['fulfilment (umair)',def('umair','fulfillment'),true],
  ['CSR lead (sami)',def('sami','csr_lead',{canFabric:true}),true],
  ['designer (saim)',def('saim','designer'),true],
  ['creator and content ops lead (daniyal)',def('daniyal','creator_content_ops_lead'),true],
  ['denim partner (babar): external',def('babar','denim_partner'),false],
  ['unknown future role',def('newbie','intern'),false]
];

function boot(sess,listed){
  const a=harness.loadApp({files:['js/shared.js','js/auth.js','js/embellishments.js','js/hrm.js','js/hrm-leave.js','js/hrm-exit.js','js/store.js','js/store-accounts.js','js/purchases-core.js','js/purchases.js','js/warehouse-returns.js','js/hub.js'],currentPage:'dashboard',globals:{localStorage:LS}});
  a.run('kitEnabled=function(){return true;}');   // js/kit-mount.js is not loaded here; its own flag is tested in kit tests
  if(listed)a.run('HUB_PILOT_USERS.push('+J(sess.u)+')');
  a.run('session='+J(sess));
  a.run('renderPage=function(id){globalThis.__got=id;}');
  return a;
}
const go=(a,id)=>{a.run('globalThis.__got=null');a.run('window.showPage('+J(id)+')');return a.run('__got');};

module.exports=async function(){
  const s=suite('hub-roles');

  s.section('1 showPage: who reaches hub (on the pilot list)');
  ROLES.forEach(([label,sess,ok])=>{
    const a=boot(sess,true);
    const got=go(a,'hub');
    const open=got==='hub'&&a.run('hubCanSee()')===true;   // a role with no scope lands on 'hub' but the page then says "not available"
    s.ok(label+(ok?' reaches hub':' cannot open hub'),open===ok,'landed on '+got);
  });

  s.section('2 not on the pilot list: Hub is off for every role (the page itself then shows "not available"); the test login looks without being listed');
  { const q=ROLES.find(r=>r[1].qa)[1],a=boot(q,false);
    s.ok('the pilot list is empty as shipped',a.run('HUB_PILOT_USERS.length')===0);
    s.ok('the test login opens Hub through the shared look-only check, with no name in the list',a.run('hubCanSee()')===true&&go(a,'hub')==='hub');
    s.ok('and cannot write there',a.run('hubLookOnly(session)')===true);
    a.run('qaCanLook=function(){return false;}');s.ok('the shared check is what lets it in: without it, off',a.run('hubCanSee()')===false); }
  ROLES.filter(r=>!r[1].qa).forEach(([label,sess])=>{
    const a=boot(sess,false);
    s.ok(label+' (not listed): Hub is off (hubCanSee false)',a.run('hubCanSee()')===false);
    s.ok(label+' (not listed): not offered in the navigation',!/showPage\('hub'\)/.test((a.run('buildNav()'),String(a.el('sidebar').innerHTML))));
  });

  s.section('3 scoped roles keep their other limits (hub opens nothing else)');
  {
    const csr=boot(ROLES.find(r=>r[1].u==='sami')[1],true);
    s.eq('csr_lead still sent home from the PO registry',go(csr,'po-registry'),'dashboard');
    s.eq('csr_lead still reaches B-Stock',go(csr,'bstock'),'bstock');
    const ful=boot(ROLES.find(r=>r[1].u==='umair')[1],true);
    s.eq('fulfilment still sent to fulfilment from users',go(ful,'users'),'fulfillment');
    const des=boot(ROLES.find(r=>r[1].u==='saim')[1],true);
    s.eq('designer still sent to the board from users',go(des,'users'),'tb-dash');
    const den=boot(ROLES.find(r=>r[1].u==='babar')[1],true);
    s.eq('denim partner still lands on Project Denim',go(den,'hub'),'project-denim');
    s.ok('denim partner cannot reach hub even when listed (hubCanSee false)',den.run('hubCanSee()')===false);
    const cr=boot(ROLES.find(r=>r[1].u==='daniyal')[1],true);
    s.eq('creator lead still sent to Creators from users',go(cr,'users'),'mkt-creators');
    s.eq('creator lead reaches hub',go(cr,'hub'),'hub');
  }

  s.section('4 navigation: sidebar entry for each role that reaches hub');
  ROLES.forEach(([label,sess,ok])=>{
    for(const listed of [true,false]){
      const on=ok&&(listed||!!sess.qa);
      const a=boot(sess,listed);
      a.run('buildNav()');
      const side=String(a.el('sidebar').innerHTML);
      const has=/showPage\('hub'\)/.test(side);
      s.ok(label+(listed?' (listed)':' (not listed)')+(on?' has a Hub sidebar entry':' has no Hub sidebar entry'),has===on);
    }
  });

  s.section('5 navigation: phone bar or More sheet for each role that reaches hub');
  ROLES.forEach(([label,sess,ok])=>{
    const a=boot(sess,true);
    a.run('buildNav()');
    let sheet='';
    a.run('window.openMobSheet=function(t,items){globalThis.__sheet=JSON.stringify(items);}');
    ['openMoreSheet','openStoreMoreSheet','openCsrMoreSheet','openFulfillMoreSheet'].forEach(fn=>{
      a.run('globalThis.__sheet="";try{if(typeof window.'+fn+"==='function')window."+fn+'();}catch(e){}');
      sheet+=String(a.run('__sheet'));
    });
    const bar=String(a.el('mob-nav').innerHTML);
    const reach=/showPage\('hub'\)/.test(bar)||/"pageId":"hub"/.test(sheet);
    s.ok(label+(ok?' reaches hub from the phone bar or its More sheet':' has no Hub on the phone'),reach===ok);
  });

  s.section('6 the role list itself');
  {
    const a=boot(def('x','owner'),false);
    const roles=a.run('HUB_ROLES');
    s.ok('denim_partner is not in HUB_ROLES',roles.indexOf('denim_partner')<0);
    s.ok('creator_content_ops_lead (Daniyal) is in HUB_ROLES',roles.indexOf('creator_content_ops_lead')>-1);
    s.ok('no external role is in HUB_ROLES',['denim_partner'].every(r=>roles.indexOf(r)<0));
    s.ok('every signup role (ROLE_TEMPLATES) is an internal one that is in HUB_ROLES',a.run('Object.keys(ROLE_TEMPLATES)').every(r=>roles.indexOf(r)>-1));
    s.ok('the flag is still empty by default',a.run('HUB_PILOT_USERS.length')===0);
  }

  s.section('7 the QA login is read only in Hub (hubReadOnly)');
  {
    const a=boot(def('x','owner'),false);
    const ro=x=>a.run('hubReadOnly('+J(x)+')');
    s.ok('the QA harness (owner-styled, qa:true) is read only',ro(ROLES.find(r=>r[1].qa)[1])===true);
    s.ok('role "qa" alone is read only',ro({u:'claude',role:'qa'})===true);
    s.ok('an owner is not read only',ro(ROLES.find(r=>r[1].u==='afnan')[1])===false);
    s.ok('every other role is not read only',ROLES.filter(r=>!r[1].qa).every(r=>ro(r[1])===false));
    s.ok('no session is not read only (false, not an error)',a.run('hubReadOnly(null)')===false&&a.run('hubReadOnly(undefined)')===false);
    s.ok('qa:"true" (a string) does not count',ro({u:'x',role:'owner',qa:'true'})===false);
    s.ok('hub.js passes readOnly to the screen',/readOnly:\s*hubLookOnly\(me\)/.test(require('fs').readFileSync(require('path').join(__dirname,'..','js','hub.js'),'utf8')));
  }
  return s.done?s.done():s;
};
