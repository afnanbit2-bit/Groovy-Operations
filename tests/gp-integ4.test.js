/* Gate Pass integration of Stage 7 (navigation) + Stage 8 (reports): the seams between js/gp-nav.js and js/gp-reports.js.
   Held: the Reports tab appears in the Stage 7 tab strip only for Abbas, Mustafa, Afnan, Ammar; it repaints after a background
   read (gplRepaintBodies -> gprPaint); Out now and Reports count the same passes (void excluded from both); a find result for a
   void pass says Void; every write handler is still wrapped; the script order and wiring. Plain node; fake data. */
'use strict';
const fs=require('fs'),path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const U=(u,role)=>({uid:'x-'+u,u,name:u[0].toUpperCase()+u.slice(1),role:role||(u==='afnan'||u==='ammar'?'owner':u==='abbas'?'worker':'manager'),email:u+'@groovy.op'});
const pkt=n=>new Date(Date.now()+5*3600000+n*86400000).toISOString().slice(0,10);
const P=(id,dest,ago,o)=>Object.assign({id,dest,date:pkt(-ago),gpType:'garments',gpReason:'process',expectReturn:true,totalUnits:100,ts:Date.now()-ago*86400000,article:'Art '+id,items:[{size:'M',bundles:[50,50],bundleCount:2,units:100}]},o||{});
const FILES=['js/gp-core.js','js/gatepass.js','js/gp-parties.js','js/gp-load.js','js/gp-edit.js','js/gp-nav.js','js/gp-reports.js'];
const PASSES=()=>[
  P('GP-101','Mill A',40,{expectedBack:pkt(-33)}),
  P('GP-102','Mill A',12,{totalUnits:75}),
  P('GP-103','Kilo Works',5,{expectReturn:false}),
  P('GP-104','Kilo Works',9,{gpType:'fabric',gpReason:'return_vendor',fabricQty:40,fabricUnit:'kg',rollCodes:['R-77'],items:[],totalUnits:0}),
  P('GP-105','Mill A',20,{voided:{at:Date.now(),by:'afnan',byName:'Afnan',reason:'test entry'}}),
  P('GP-106','Lima',3,{qtyUnit:'m',totalUnits:60})
];
function mk(user,passes){
  return loadApp({files:FILES,currentPage:'gatepass',session:user,globals:{db:{},allPasses:passes,allReturns:[],allGPEditRequests:[],allFabricIn:[],allFabricInventory:[],allFabricMovements:[],gpActiveTab:'out',gpPage:1,gpRowIdx:0,_posLoadFailed:[]}});
}
module.exports=async function(){
  const s=suite('gp-integ4');
  s.section('the Reports tab inside the Stage 7 tab strip');
  for(const u of ['abbas','mustafa','afnan','ammar']){
    const a=mk(U(u),PASSES());
    s.ok(u+': the strip carries a Reports button',/id="gptab-reports"/.test(a.run('gpnPage()')));
  }
  for(const u of ['umair','arfat']){
    const a=mk(U(u,'manager'),PASSES());
    s.ok(u+': no Reports button',!/gptab-reports/.test(a.run('gpnPage()')));
  }
  {
    const a=mk(U('abbas'),PASSES());
    const h=a.run('gpnPage()');
    s.ok('Reports button is the last tab and is styled like the others (gpn-tab)',/class="gp-tab gpn-tab" id="gptab-reports"/.test(h));
    a.run('document.getElementById("main-content")');
  }
  s.section('Reports tab opens and repaints after a background read');
  {
    const a=mk(U('abbas'),PASSES());
    a.el('main-content').innerHTML=a.run('renderGatePass()');
    a.run('window.switchGPTab("reports")');
    s.eq('active tab is reports',a.run('gpActiveTab'),'reports');
    const before=a.el('gp-pane-other').innerHTML;
    s.ok('the report is drawn into the pane',/Passes out now/.test(before));
    a.run('allPasses.push('+J(P('GP-107','Zed Mill',2,{totalUnits:11}))+')');
    a.run('gplRepaintBodies()');
    s.ok('after gplRepaintBodies the report shows the new pass count',a.el('gp-pane-other').innerHTML!==before);
  }
  s.section('Out now and Reports agree');
  {
    const a=mk(U('abbas'),PASSES());
    const ids=a.run('gpnOutList().map(r=>r.p.id).sort()');
    const m=a.run('gprBuild({passes:allPasses,returns:allReturns,today:gplTodayPkt()})');
    s.ok('void GP-105 is in neither',ids.indexOf('GP-105')<0);
    s.eq('Out now count equals the report out-now count',ids.length,m.outstanding.totals.passes);
    s.eq('overdue counts agree',a.run('gpnOutList().filter(r=>r.st.key==="overdue").length'),m.outstanding.totals.overdue);
    const f=a.run('gpnFindHtml("GP-105")');
    s.ok('find labels the void pass as Void',/Void/.test(f),f.slice(0,200));
  }
  s.section('write handlers, scripts and wiring');
  {
    const a=mk(U('afnan'),PASSES());
    const names=['submitGP','submitReturn','gpTrackReturn','gpCloseShort','gpReopen','gpeEditGo','gpeRemoveGo','gpeDeleteGo','gpeReturnRequestGo','gpeRejectGo','gpApproveRequest','gpRejectRequest','gpRetModalGo'];
    const unwrapped=names.filter(n=>a.run('typeof window.'+n+'==="function"&&!window.'+n+'.__gpl'));
    s.eq('every defined write handler is wrapped',J(unwrapped),'[]');
  }
  const idx=read('index.html'),sw=read('sw.js');
  const order=['gatepass.js','gp-core.js','gp-parties.js','gp-load.js','gp-edit.js','gp-nav.js','gp-reports.js','fabric.js'].map(f=>idx.indexOf('/js/'+f+'?v='));
  s.ok('script order: gatepass, core, parties, load, edit, nav, reports, fabric',order.every((x,i)=>x>0&&(i===0||x>order[i-1])),J(order));
  s.ok('gp-nav and gp-reports are precached',/'\/js\/gp-nav\.js'/.test(sw)&&/'\/js\/gp-reports\.js'/.test(sw));
  return s;
};
