/* HRM is ONE nav entry that leaves for the portal (18 Dec 2026, Afnan: "just a HRM tab ... forwarded to the HRM portal").
   Replaces hrm-subnav-height.test.js: the sub-link group, toggleHRMNav and the phone HRM sheet are gone.
   The old in-app pages stay reachable by showPage / hash route (guarded below). */
'use strict';
const fs=require('fs');
const harness=require('./harness');
const {suite}=harness;
const LS={getItem:()=>null,setItem(){},removeItem(){}};
const FILES=['js/shared.js','js/auth.js','js/embellishments.js','js/hrm.js','js/hrm-leave.js','js/hrm-exit.js','js/store-stock-core.js','js/store.js','js/store-accounts.js','js/purchases-core.js','js/purchases.js','js/warehouse-returns.js'];

function boot(sess){
  const b=harness.loadApp({files:FILES,globals:{localStorage:LS}});
  b.run('currentPage="dashboard"');
  b.run('session='+JSON.stringify(sess));
  b.run('buildNav()');
  return b;
}
const OWNER={uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner',title:'Co-Founder'};
const MGR={uid:'u-arfat',u:'arfat',name:'Arfat',role:'manager',title:'Manager'};
const WORKER={uid:'u-w',u:'waqas',name:'W',role:'worker',title:'Worker'};

module.exports=async function(){
  const s=suite('hrm-nav-portal');
  s.section('sidebar: one HRM item, no sub-links');
  for(const [n,sess] of [['owner',OWNER],['manager',MGR]]){
    const html=boot(sess).el('sidebar').innerHTML||'';
    s.eq(n+' sees exactly one HRM item',(html.match(/id="nav-hrm-link"/g)||[]).length,1);
    s.ok(n+' HRM item calls openHRMPortal',/id="nav-hrm-link" onclick="window\.openHRMPortal\(\)"/.test(html));
    s.ok(n+' has no HRM sub-links or toggle',!/hrm-subnav|hrm-nav-arrow|nav-hrm-toggle|nav-hrm-employees|nav-hrm-payroll|nav-hrm-policy|id="nav-attendance"/.test(html));
  }
  // 19 Dec 2026 (Ammar): every signed-in user gets the HRM item, including each role-scoped sidebar.
  const ALL_ROLES=['worker','viewer','store','fulfillment','packing','csr_lead','designer','creator_content_ops_lead','qa'];
  for(const r of ALL_ROLES){
    const html=boot({uid:'u-'+r,u:'x'+r,name:'X',role:r,title:'T',qa:r==='qa'}).el('sidebar').innerHTML||'';
    s.eq(r+' sees exactly one HRM item',(html.match(/id="nav-hrm-link"/g)||[]).length,1);
  }
  // 19 Dec 2026 (Ammar): the external Project Denim logins (outside Groovy, no employee record) get NO HRM entry anywhere.
  const DENIM={uid:'u-d',u:'xdenim',name:'X',role:'denim_partner',title:'T'};
  s.eq('denim_partner sidebar has no HRM item',((boot(DENIM).el('sidebar').innerHTML||'').match(/nav-hrm-link/g)||[]).length,0);

  s.section('phone bar');
  const mob=boot(OWNER).el('mob-nav').innerHTML||'';
  s.ok('owner phone bar HRM button goes to the portal, not a sheet',/id="mobnav-hrm"[^>]*onclick="window\.openHRMPortal\(\)"/.test(mob));
  for(const r of ['worker','viewer','packing','designer','qa']){
    const m=boot({uid:'u-'+r,u:'x'+r,name:'X',role:r,title:'T'}).el('mob-nav').innerHTML||'';
    s.eq(r+' phone bar has one HRM button to the portal',(m.match(/id="mobnav-hrm"[^>]*onclick="window\.openHRMPortal\(\)"/g)||[]).length,1);
  }
  s.eq('denim_partner phone bar has no HRM button',((boot(DENIM).el('mob-nav').innerHTML||'').match(/mobnav-hrm/g)||[]).length,0);
  // Roles whose phone bar is full keep HRM in the More sheet instead (store, fulfillment, csr_lead, mkt lead).
  const shSrc=fs.readFileSync(__dirname+'/../js/shared.js','utf8');
  for(const fn of ['openStoreMoreSheet','openFulfillMoreSheet','openCsrMoreSheet','openMktMoreSheet']){
    const i=shSrc.indexOf('window.'+fn+'=function');const body=shSrc.slice(i,shSrc.indexOf('\n};',i));
    s.ok(fn+' lists HRM',body.includes('_HRM_MORE_ITEM'));
  }

  s.section('navigation');
  const c=boot(OWNER);
  c.run('var __go=[];window.location={assign:function(u){__go.push(u)}}');
  c.run('window.openHRMPortal()');
  s.eq('owner click navigates to /hrm/',c.run('__go.join(",")'),'/hrm/');
  const w=boot(WORKER);
  w.run('var __go=[];window.location={assign:function(u){__go.push(u)}}');
  w.run('window.openHRMPortal()');
  s.eq('a worker session navigates to /hrm/ too',w.run('__go.join(",")'),'/hrm/');

  const d=boot(DENIM);
  d.run('var __go=[];window.location={assign:function(u){__go.push(u)}}');
  d.run('window.openHRMPortal()');
  s.eq('a denim_partner session never navigates to /hrm/',d.run('__go.join(",")'),'');
  s.ok('More-sheet entries are guarded by the same predicate',(shSrc.match(/if\(_canSeeHRM\(\)\)items\.push\(_HRM_MORE_ITEM\)/g)||[]).length===4);

  s.section('old in-app pages remain reachable');
  const sh=fs.readFileSync(__dirname+'/../js/shared.js','utf8');
  s.ok('router still handles the hrm pages',['hrm-employees','hrm-payroll','hrm-leave','hrm-exits','hrm-advances','hrm-loans','hrm-policy','attendance'].every(id=>sh.includes("'"+id+"'")));
  s.ok('no stale references to the removed sheet/toggle',!/openHRMSheet|toggleHRMNav|hrmSubItems/.test(sh));
  return s.done?s.done():s;
};
