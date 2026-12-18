/* HRM is ONE nav entry that leaves for the portal (18 Dec 2026, Afnan: "just a HRM tab ... forwarded to the HRM portal").
   Replaces hrm-subnav-height.test.js: the sub-link group, toggleHRMNav and the phone HRM sheet are gone.
   The old in-app pages stay reachable by showPage / hash route (guarded below). */
'use strict';
const fs=require('fs');
const harness=require('./harness');
const {suite}=harness;
const LS={getItem:()=>null,setItem(){},removeItem(){}};
const FILES=['js/shared.js','js/auth.js','js/embellishments.js','js/hrm.js','js/hrm-leave.js','js/hrm-exit.js','js/store.js','js/store-accounts.js','js/purchases-core.js','js/purchases.js','js/warehouse-returns.js'];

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
  s.ok('a worker sees no HRM item',!/nav-hrm-link/.test(boot(WORKER).el('sidebar').innerHTML||''));

  s.section('phone bar');
  const mob=boot(OWNER).el('mob-nav').innerHTML||'';
  s.ok('owner phone bar HRM button goes to the portal, not a sheet',/id="mobnav-hrm"[^>]*onclick="window\.openHRMPortal\(\)"/.test(mob));
  s.ok('a worker phone bar has no HRM button',!/mobnav-hrm/.test(boot(WORKER).el('mob-nav').innerHTML||''));

  s.section('navigation');
  const c=boot(OWNER);
  c.run('var __go=[];window.location={assign:function(u){__go.push(u)}}');
  c.run('window.openHRMPortal()');
  s.eq('owner click navigates to /hrm/',c.run('__go.join(",")'),'/hrm/');
  const w=boot(WORKER);
  w.run('var __go=[];window.location={assign:function(u){__go.push(u)}}');
  w.run('window.openHRMPortal()');
  s.eq('non owner/manager does not navigate',w.run('__go.length'),0);

  s.section('old in-app pages remain reachable');
  const sh=fs.readFileSync(__dirname+'/../js/shared.js','utf8');
  s.ok('router still handles the hrm pages',['hrm-employees','hrm-payroll','hrm-leave','hrm-exits','hrm-advances','hrm-loans','hrm-policy','attendance'].every(id=>sh.includes("'"+id+"'")));
  s.ok('no stale references to the removed sheet/toggle',!/openHRMSheet|toggleHRMNav|hrmSubItems/.test(sh));
  return s.done?s.done():s;
};
