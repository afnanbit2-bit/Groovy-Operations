/* Gate Pass integration 5 (Stage 9 + Stage 10 on main): Stage 10's gp-extras.js wraps gp-nav's gpnDetailBodyHtml / gpnOutRowHtml.
   Its own suite proved that against stand-ins; this one loads the REAL js/gp-nav.js and js/gp-extras.js together and checks
   the gate-out / photos / QR UI appears in the real detail drawer and the real Out-now row when the flags are on, and that
   nothing changes (byte for byte) when they are off. Also: the settings builder and the Stage 9 rules list four extras alike. */
'use strict';
const fs=require('fs'),path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const J=JSON.stringify;
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const U=(u,role)=>({uid:'x-'+u,u,name:u[0].toUpperCase()+u.slice(1),role:role||'owner',email:u+'@groovy.op'});
const FILES=['js/gp-core.js','js/gatepass.js','js/gp-parties.js','js/gp-edit.js','js/gp-load.js','js/gp-nav.js','js/gp-extras.js'];
const pkt=n=>new Date(Date.now()+5*3600000+n*86400000).toISOString().slice(0,10);
const PASS=()=>({id:'GP-501',dest:'Mill A',date:pkt(-3),gpType:'garments',gpReason:'process',expectReturn:true,totalUnits:100,ts:Date.now()-3*86400000,article:'Tee',
  gateOut:{at:Date.UTC(2026,11,14,9,30),by:'abbas',byName:'Abbas'},photos:[{url:'https://res.cloudinary.com/demo/image/upload/v1/a.jpg',at:1,by:'abbas',byName:'Abbas'}]});
const FLAGS={extraQr:true,extraGateOut:true,extraPhotos:true,extraBarcode:true};
function mk(flags,settingsRead,withExtras){
  const a=loadApp({files:FILES,currentPage:'gatepass',session:U('afnan','owner'),globals:{db:{},allPasses:[PASS()],allReturns:[],allGPEditRequests:[],allFabricIn:[],_posLoadFailed:false}});
  // The harness gives scripts a separate stub `window`; in a browser a classic script's top-level function IS a window property and a
  // reassignment replaces the binding gp-nav's own callers use. Make window the global object to get that real behaviour, then install.
  a.ctx.window=a.ctx;
  if(withExtras!==false)a.run('_gpx.installed=false;gpxInstall();');
  a.run('_gpp.settingsLoaded='+(settingsRead===false?'false':'true')+';_gpp.settingsDoc='+J(flags)+';');
  return a;
}
module.exports=async function(){
  const s=suite('gp-integ5');
  s.section('the real gp-nav is wrapped by the real gp-extras');
  {
    const on=mk(FLAGS),off=mk({}),unread=mk(FLAGS,false);
    s.ok('gp-extras installed over the real gp-nav (detail body and out row)',on.run('window.gpnDetailBodyHtml.__gpx===true&&window.gpnOutRowHtml.__gpx===true&&_gpx.installed===true'));
    const bodyOn=on.run('gpnDetailBodyHtml(allPasses[0])');
    s.ok('the real drawer still has gp-nav\'s own sections (History, Returns)',/>History</.test(bodyOn)&&/>Returns</.test(bodyOn));
    s.ok('flags on: the drawer shows the gate-out, photos sections',/gpx-sec/.test(bodyOn)&&/Left the gate|gone/i.test(bodyOn)&&/Photos/.test(bodyOn));
    s.ok('the extras come AFTER gp-nav\'s own body',bodyOn.indexOf('gpx-sec')>bodyOn.indexOf('>History<'));
    s.ok('the real _gpnDetailInner (what the drawer opens) carries them',/gpx-sec/.test(on.run('_gpnDetailInner("GP-501").body')));
    const rowsOn=on.run('gpnOutBodyHtml()');
    s.ok('flags on: the real Out-now list shows the Left-the-gate chip, inside the row, before its foot',/gpx-chip/.test(rowsOn)&&rowsOn.indexOf('gpx-chip')<rowsOn.indexOf('gpn-card-foot'));
    // off: identical to the same app with gp-extras not loaded at all
    const bare=loadApp({files:FILES.slice(0,-1),currentPage:'gatepass',session:U('afnan','owner'),globals:{db:{},allPasses:[PASS()],allReturns:[],allGPEditRequests:[],allFabricIn:[],_posLoadFailed:false}});bare.ctx.window=bare.ctx;
    s.ok('flags off: the drawer body is byte for byte gp-nav\'s own (gp-extras not loaded)',off.run('gpnDetailBodyHtml(allPasses[0])')===bare.run('gpnDetailBodyHtml(allPasses[0])'));
    s.ok('flags off: the Out-now list is byte for byte gp-nav\'s own',off.run('gpnOutBodyHtml()')===bare.run('gpnOutBodyHtml()'));
    s.ok('settings not read yet: nothing changes either (drawer and list)',unread.run('gpnDetailBodyHtml(allPasses[0])')===bare.run('gpnDetailBodyHtml(allPasses[0])')&&unread.run('gpnOutBodyHtml()')===bare.run('gpnOutBodyHtml()'));
    s.ok('Out-now chip only with gateOut on (photos only: no chip)',!/gpx-chip/.test(mk({extraPhotos:true}).run('gpnOutBodyHtml()')));
  }
  s.section('the settings builder and the four extras');
  {
    const a=loadApp({files:['js/gp-core.js'],session:U('afnan','owner')});
    const keys=a.run('GPC_SETTINGS_FIELDS');
    s.ok('GPC_SETTINGS_FIELDS includes extraQr, extraGateOut, extraPhotos, extraBarcode',['extraQr','extraGateOut','extraPhotos','extraBarcode'].every(k=>keys.indexOf(k)>=0));
    const rules=read('firestore.rules');
    const sb=(rules.match(/function gpSettingsShapeOk[\s\S]*?\/\/ END gp_settings/)||[''])[0];
    const m=/hasOnly\(\[([^\]]*)\]\)/.exec(sb);const rl=m?m[1].split(',').map(x=>x.trim().replace(/'/g,'')).sort():[];
    s.eq('the Stage 9 rules key list equals the JS list',J(rl),J(keys.slice().sort()));
  }
  return s;
};
