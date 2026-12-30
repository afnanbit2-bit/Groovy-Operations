/* Production Ops monitors NEW-STYLE POs ONLY (owner decision, 16 Dec 2026): a PO is monitored when it carries flow === 2.
   Drives the REAL models (phmBuildModel, phqcModel, phhBuildModel, phrBuild, phaMasterLogModel) over ONE mixed fixture and
   asserts that every figure counts only the flow:2 POs. This suite does NOT use
   tests/ph-monitor-all.js: it loads the app as shipped. Each guard is reverted once (the named source is mutated; its check must FAIL).
   NOT proved: anything on a real screen; real data. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const FILES=['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js','js/ph-ui.js','js/vendor-pass.js','js/ph-mod-monitor.js','js/qc-shared.js','js/qc-confirms.js','js/ph-mod-health.js','js/ph-mod-reports.js','js/ph-mod-admin.js'];
const NOW=Date.UTC(2026,11,16,4,0);                       // 16 Dec 2026 09:00 PKT
const d=n=>NOW-n*86400000;
const day=n=>new Date(d(n)+5*3600000).toISOString().slice(0,10);
const USER={u:'afnan',role:'owner',name:'Afnan'};
// legacy: 300 stuck at cutting, 301 reserved, 302 in bundling, 303 cancelled, 304 over the gate; new: 365 draft, 366 in progress overdue, 367 live in bundling, 368 held
const POS=[
  {fbKey:'PO-300',id:'PO-300',name:'Old stuck',code:'GST1',qty:400,poStatus:'in_production',currentStage:'cutting',releasedAt:d(11),ts:d(12)},
  {fbKey:'PO-301',id:'PO-301',name:'Old reserved',code:'GST2',qty:300,poStatus:'reserved',ts:d(20)},
  {fbKey:'PO-302',id:'PO-302',name:'Old bundling',code:'GST3',qty:200,poStatus:'in_production',currentStage:'bundling',cutAt:d(5),cutQty:{M:200},ts:d(30)},
  {fbKey:'PO-303',id:'PO-303',name:'Old cancelled',code:'GST4',qty:100,poStatus:'cancelled',ts:d(30)},
  {fbKey:'PO-304',id:'PO-304',name:'Old over gate',code:'GST9',qty:100,poStatus:'in_production',currentStage:'bundling',cutAt:d(3),cutQty:{M:300},ts:d(9)},
  {fbKey:'PO-365',id:'PO-365',flow:2,name:'New draft',code:'GST5',qty:100,poStatus:'reserved',ts:d(1)},
  {fbKey:'PO-366',id:'PO-366',flow:2,name:'New in progress',code:'GST6',qty:150,poStatus:'in_production',currentStage:'cutting',releasedAt:d(10),entryStartedAt:d(10),ts:d(10)},
  {fbKey:'PO-367',id:'PO-367',flow:2,name:'New live',code:'GST7',qty:250,poStatus:'in_production',currentStage:'bundling',cutAt:d(1),cutQty:{M:250},releasedAt:d(3),ts:d(4)},
  {fbKey:'PO-368',id:'PO-368',flow:2,name:'New held',code:'GST8',qty:120,poStatus:'in_production',currentStage:'cutting',releasedAt:d(9),entryStartedAt:d(9),ts:d(9)}
];
const NOFLOW=[POS[0],POS[1],POS[2],POS[4]];                // a PO with no flow key is NEVER monitored, whatever its stage
const JOBS=[{fbKey:'PO-300',id:'PO-300',status:'open',plannedCutDate:day(-2),masterName:'Hassan'},{fbKey:'PO-366',id:'PO-366',status:'open',plannedCutDate:day(-1),masterName:'Alam'}];
const clone=x=>JSON.parse(JSON.stringify(x));
function load(srcOverride){
  const a=harness.loadApp({files:FILES.filter(f=>!srcOverride||!srcOverride[f]),session:USER,currentPage:'dashboard'});
  if(srcOverride)Object.keys(srcOverride).forEach(f=>{vm.runInContext(srcOverride[f],a.ctx,{filename:f});});
  return a;
}
const ids=l=>(l||[]).map(x=>x.id||x.poId||x.po||x.fbKey).sort();

function part1(s){
  const a=load(),C=a.ctx;
  s.section('the predicate');
  s.ok(C.phIsMonitored({flow:2})===true,'flow 2 is monitored');
  s.ok(C.phIsMonitored({})===false&&C.phIsMonitored({flow:1})===false&&C.phIsMonitored({flow:'2'})===false&&C.phIsMonitored(null)===false&&C.phIsMonitored(undefined)===false,'no flow key, flow 1, flow "2", null: never monitored');
  s.ok(C.phIsMonitored({id:'PO-100',poStatus:'in_production',currentStage:'qc',cutAt:1})===false,'a legacy PO is not monitored whatever its stage');
  s.eq(C.phMonitoredRows(POS).map(p=>p.id).join(),'PO-365,PO-366,PO-367,PO-368','phMonitoredRows keeps only the flow:2 rows');
  s.eq(C.phMonitoredRows(null),null,'a list that was not read stays null (never an empty list)');

  s.section('Monitor (phmBuildModel)');
  const M=C.phmBuildModel({pos:clone(POS),jobs:clone(JOBS),now:NOW,range:{from:day(30),to:day(0)}});
  const tv=id=>M.tiles[id]&&M.tiles[id].value;
  s.eq(String(tv('pipeline')),'3','pipeline counts the 3 live new POs (366, 367, 368), not the old ones');
  s.eq(String(tv('reserved')),'1','reserved = the one new draft (365), not the old reserved PO');
  s.eq(String(tv('afloat')),'270','units afloat = new POs at cutting only (150 + 120)');
  s.eq(String(tv('inProduction')),'520','units in production = new only (150 + 250 + 120)');
  s.eq(String(tv('stuck')),'2','stuck = 366 and 368 (not the old stuck 300)');
  s.ok(M.attention.items.every(i=>['PO-366','PO-368'].indexOf(i.ep&&i.ep.fbKey)>-1),'every attention item is a new PO: '+M.attention.items.map(i=>i.ep&&i.ep.fbKey).join());
  s.ok(!JSON.stringify(M.attention).match(/PO-30[0-4]/),'no legacy PO id anywhere in the attention data');
  const none=C.phmBuildModel({pos:null,jobs:null,now:NOW,range:{from:day(30),to:day(0)}});
  s.ok(none.tiles.pipeline&&none.tiles.pipeline.state==='unavailable'||none.attention.unavailable,'and the tiles say unavailable');
  const allOld=C.phmBuildModel({pos:clone(NOFLOW),jobs:[],now:NOW,range:{from:day(30),to:day(0)}});
  s.eq(String(allOld.tiles.pipeline.value),'0','a book of only legacy POs: monitored pipeline is a real 0 (the POs were read)');
  s.section('Needs attention: On hold / Marked groups use new POs only');
  {
    const b=load();
    b.ctx.phMarksState=function(){return{ok:true};};
    b.ctx.phMarkOf=function(id){return id==='PO-300'||id==='PO-368'?{marks:{hold:{reason:'waiting'},priority:'urgent'}}:null;};
    const H=b.ctx.phmBuildModel({pos:clone(POS),jobs:[],now:NOW,range:{from:day(30),to:day(0)}});
    const held=((H.attention.held)||[]).map(r=>r.id||r.po||r.fbKey||(r.ep&&r.ep.fbKey));
    s.ok(JSON.stringify(H.attention).indexOf('PO-368')>-1,'the held NEW PO is listed');
    s.ok(JSON.stringify(H.attention).indexOf('PO-300')===-1,'the held OLD PO is not listed');
  }

  s.section('Afloat (phqcModel)');
  const A=C.phqcModel(clone(POS),[],[],{now:NOW});
  s.eq(A.counts.afloat,3,'afloat: 366, 367, 368 (not 300/302/304)');
  s.eq(A.reserved,1,'afloat reserved = the one new draft');
  s.eq(A.cancelled,0,'a cancelled OLD PO is not counted as a cancelled monitored one');

  s.section('Data health (phhBuildModel)');
  const HM=C.phhBuildModel({pos:clone(POS),passes:[],jobs:clone(JOBS),qc:false,bundles:[]});
  const chk=id=>HM.checks.filter(c=>c.id===id)[0];
  s.eq(ids(chk('cutting_no_pass').items).join(),'PO-366,PO-368','"at cutting, no fabric issue": new POs only (not old 300)');
  s.eq(chk('jobs_no_fabric').items.map(i=>i.id).join(),'PO-366','open cut job with no fabric: the new PO only (the job on legacy PO-300 is not checked)');
  s.eq(HM.counts.pos,4,'health counts monitored POs only');
  const HP=C.phhBuildModel({pos:clone(POS),passes:[{id:'GP-1',gpType:'fabric',poId:'300',date:day(5),cutMaster:''}],jobs:[],qc:false,bundles:[]});
  s.eq(HP.checks.filter(c=>c.id==='orphan_passes')[0].items.length,0,'a fabric pass for an OLD PO is NOT an orphan (old POs still exist)');
  s.eq(HP.checks.filter(c=>c.id==='pass_no_master')[0].items.length,0,'a fabric pass of an old PO with no master is not flagged');

  s.section('Reports (phrBuild)');
  const R=C.phrBuild({pos:{state:'ok',rows:clone(POS),truncated:false},passes:{state:'ok',rows:[],truncated:false},jobs:{ok:true,rows:[]},filters:{},today:day(0)});
  s.ok(R.counts.posLoaded===4,'reports count monitored POs only (got '+R.counts.posLoaded+')');
  const R2=C.phrBuild({pos:{state:'error',rows:null,text:'pos: read failed.'},passes:{state:'ok',rows:[]},filters:{},today:day(0)});

  s.section('the masters log (phaMasterLogModel)');
  const L=C.phaMasterLogModel({mode:'month',month:day(0).slice(0,7),week:day(0)},{pos:C.phMonitoredRows(clone(POS)),passes:[],passesLoaded:true,jobRows:[],masters:[],standards:[],settings:{}});
  s.ok(L&&L.state!=='unloaded','the masters log model builds over monitored rows');

  s.section('wiring: every consumer filters at its entry point');
  const src=f=>read(f);
  s.ok(/phMonitoredRows\(I0\.pos\)/.test(src('js/ph-mod-monitor.js')),'monitor model');
  s.ok(/phMonitoredRows\(pos\)/.test(src('js/qc-shared.js')),'afloat model');
  s.ok(/phMonitoredRows\(I0\.pos\)/.test(src('js/ph-mod-health.js')),'health model');
  s.ok(/phMonitoredRows\(P0\.rows\)/.test(src('js/ph-mod-reports.js')),'reports model');
  s.ok(/phMonitoredRows\(allPOs\)/.test(src('js/ph-mod-admin.js')),'masters log');
  s.ok(!/legacyBack|__phMonitorAll|phMonitorAll/.test(src('js/ph-core.js')),'no test back door in the production file');
}

/* revert checks: mutate ONE source, reload, and the named check must FAIL */
function part2(s){
  const mutate=(f,from,to)=>{let t=read(f);const pairs=Array.isArray(from)?from:[[from,to]];pairs.forEach(pr=>{if(t.indexOf(pr[0])<0)throw new Error('mutation did not land: '+f+' '+pr[0]);t=t.replace(pr[0],pr[1]);});return t;};
  const run=(name,f,from,to,check)=>{
    let ok;
    const src=mutate(f,from,to);   // a mutation that does not land THROWS here and fails the suite (never counts as a pass)
    try{const a=load({[f]:src});ok=check(a.ctx)===false;}catch(e){ok=true;}
    s.ok(ok,'revert "'+name+'" -> a named check fails');
  };
  const pos=()=>clone(POS);
  run('the predicate accepts everything','js/ph-core.js',"return !!po&&typeof po==='object'&&po.flow===2;","return !!po&&typeof po==='object';",c=>c.phIsMonitored({})===false);
  run('flow 1 counts','js/ph-core.js',"po.flow===2;","po.flow>=1;",c=>c.phIsMonitored({flow:1})===false);
  run('monitor model unfiltered','js/ph-mod-monitor.js',"{pos:phMonitoredRows(I0.pos)}","{pos:I0.pos}",c=>String(c.phmBuildModel({pos:pos(),jobs:[],now:NOW,range:{from:day(30),to:day(0)}}).tiles.pipeline.value)==='3');
  run('afloat model unfiltered','js/qc-shared.js',"phMonitoredRows(pos):pos","pos",c=>c.phqcModel(pos(),[],[],{now:NOW}).counts.afloat===3);
  run('health model unfiltered','js/ph-mod-health.js',[["{pos:phMonitoredRows(I0.pos)}","{pos:I0.pos}"],["    if(!phIsMonitored(po))return;\n    live.push","    live.push"]],null,c=>c.phhBuildModel({pos:pos(),passes:[],jobs:[],qc:false,bundles:[]}).checks.filter(k=>k.id==='cutting_no_pass')[0].items.length===2);
  run('health: old POs stop existing','js/ph-mod-health.js',"allPosRaw.forEach(function(po){\n    if(!_phhObj(po))return;\n    const k=phPoKey(_phhPoId(po));\n    if(k!==null&&(phMs","I.pos.forEach(function(po){\n    if(!_phhObj(po))return;\n    const k=phPoKey(_phhPoId(po));\n    if(k!==null&&(phMs",c=>c.phhBuildModel({pos:pos(),passes:[{id:'GP-1',gpType:'fabric',poId:'300',date:day(5)}],jobs:[],qc:false,bundles:[]}).checks.filter(k=>k.id==='orphan_passes')[0].items.length===0);
  run('reports model unfiltered','js/ph-mod-reports.js',"rows:phMonitoredRows(P0.rows)","rows:P0.rows",c=>c.phrBuild({pos:{state:'ok',rows:pos()},passes:{state:'ok',rows:[]},jobs:{ok:true,rows:[]},filters:{},today:day(0)}).counts.posLoaded===4);
}

module.exports=async function(){
  const base=suite('ph-monitor-new-only');
  const s={section:base.section,ok:(c,m,d)=>base.ok(m,!!c,d),eq:(a,e,m)=>base.eq(m,a,e)};
  part1(s);part2(s);
  return base;
};
