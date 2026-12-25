/* ─────────────────────────────────────────────────────────────────────────
   tests/po-flow-readers.test.js — PO flow redesign, Phase 2: the READERS know a flow:2 PO.

   A flow:2 PO is a DRAFT (stored as poStatus 'reserved', no stage), then IN PROGRESS (in_production / cutting) once data entry
   starts, then LIVE (cut committed). Nothing creates one yet, so every flow:2 path here is driven by FIXTURES. What this holds:
     · the PO Registry (js/por-core.js, js/po-registry.js): the facts carry `flow` ONLY for a flow:2 PO; Draft / In progress / Live words and
       chips; entry_overdue (never excluded by a hold); the "Drafts waiting over a week" view (information only, never "attention");
       the group keys; the actions (no Release for flow:2, "Open data entry (PC)" disabled WITH its reason until window.poeOpen exists);
       passes not read = the honest "cannot be told" wording, never "no fabric"
     · Production Ops: phNextAction, the Queue lane label, the Monitor tile label, the Health row wording, the Calendar gate, Today's
       Cutting (no "Mark complete" / "Record the cut", "Open data entry (PC)", the roll checklist from po.cutEntry.rolls)
     · Inventory Intel's "on order": a flow:2 draft is not stock on order
     · LEGACY IS INERT: the same functions, handed the legacy fixtures, give what they always gave (the Phase 0 goldens hold the full output;
       here: no `flow` key on a legacy fact, the old words, the old actions), and nothing here needs js/po-flow.js to be loaded.
   Each "break" mutates the source and requires the named check to FAIL (and that the mutation landed).
   Not proven: any real screen, real Firestore, a phone. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const domkit=require('./ph-dom');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const ESC_SRC=read('js/gatepass.js').match(/function _gpEsc\(s\)\{[^\n]*\}/)[0];
const S={
  shared:read('js/shared.js'),pos:read('js/pos.js'),print:read('js/po-print.js'),core:read('js/por-core.js'),reg:read('js/po-registry.js'),
  ph:read('js/ph-core.js'),data:read('js/ph-data.js'),flow:read('js/po-flow.js')
};
const DAY=86400000,H=3600000;
const NOW=Date.UTC(2026,11,14,5,0,0);                    // Mon 14 Dec 2026, 10:00 PKT
class FixedDate extends Date{constructor(...a){if(a.length===0)super(NOW);else super(...a);}static now(){return NOW;}}
const iso=ms=>new Date(ms).toISOString();

/* ── fixtures: objects shaped like pos documents ── */
const base=(id,o)=>Object.assign({id:id,fbKey:id,name:'Tee '+id,code:'G'+id.slice(-3),qty:100,sizes:{M:100},ts:NOW-2*DAY,createdAt:'2026-12-12',createdBy:'Afnan',imgFront:'https://res.cloudinary.com/x/img.jpg'},o||{});
const CUT_DONE={done:true,doneAt:iso(NOW-H),doneBy:'Kashif'};
const FX={
  draft:base('PO-201',{flow:2,poStatus:'reserved'}),
  stale:base('PO-202',{flow:2,poStatus:'reserved',ts:NOW-8*DAY}),
  prog:base('PO-203',{flow:2,poStatus:'in_production',currentStage:'cutting',entryStartedAt:NOW-H,releasedAt:iso(NOW-H)}),
  late:base('PO-204',{flow:2,poStatus:'in_production',currentStage:'cutting',entryStartedAt:Date.UTC(2026,11,9,5,0,0),releasedAt:iso(Date.UTC(2026,11,9,5,0,0))}),
  live:base('PO-205',{flow:2,poStatus:'in_production',currentStage:'qc',releasedAt:iso(NOW-3*DAY),cutAt:iso(NOW-DAY),cutQty:{M:100},stages:{cutting:CUT_DONE}}),
  ancient:base('PO-207',{flow:2,poStatus:'in_production',currentStage:'cutting',entryStartedAt:NOW-10*DAY,releasedAt:iso(NOW-10*DAY)}),
  cancelled:base('PO-206',{flow:2,poStatus:'cancelled'}),
  legacyRes:base('PO-301',{poStatus:'reserved'}),
  legacyLive:base('PO-302',{poStatus:'in_production',currentStage:'cutting',releasedAt:iso(NOW-5*DAY)})
};
const ALL=Object.keys(FX).map(k=>FX[k]);
const PASS_P204={id:'GP-900',gpType:'fabric',poId:'PO-204',ts:NOW-DAY};

/* ═══ the registry, in the real script order (por-core / po-registry BEFORE ph-core / po-flow) ═══ */
function regApp(src,o){
  const opt=o||{};
  const a=harness.loadApp({files:[],currentPage:'po-registry',globals:{Date:FixedDate}});
  const s=Object.assign({},S,src||{});
  [s.shared,s.pos,s.print,s.core,s.reg].forEach(x=>a.run(x));
  if(opt.ph!==false){a.run(s.ph);a.run(s.data);}
  if(opt.flow!==false)a.run(s.flow);
  a.run('session='+J({u:opt.user||'afnan',name:opt.user||'afnan',role:opt.role||'owner',stages:null}));a.run(ESC_SRC);
  a.run('globalThis.__calls=[];globalThis.__toasts=[];window.generatePOPdf=function(k){__calls.push("print:"+k);};window.releaseToProduction=function(k){__calls.push("release:"+k);};window.cancelPO=function(){};window.openPODetail=function(k){__calls.push("open:"+k);};showToast=function(m){__toasts.push(String(m));};');
  if(opt.poe)a.run('window.poeOpen=function(id){__calls.push("entry:"+id);return true;};');
  a.run('allPOs='+J(ALL)+';allPasses='+J(opt.passes===undefined?[]:opt.passes)+';_posLoadFailed=[];_posLoadAt=Date.now();');
  return a;
}
const facts=(a,id,idxExpr,o)=>JSON.parse(a.run('JSON.stringify((function(){const f=porFacts(allPOs.filter(function(p){return p.id==="'+id+'";})[0],'+(idxExpr||'porIndex({passes:[],marks:[],jobs:[]})')+',{now:'+NOW+(o||'')+'});delete f.po;f.progress=porProgress(f);f.age=porAge(f,'+NOW+');f.needs=porNeeds(f,{now:'+NOW+',stuckDays:7,noFabricDays:7});return f;})())'));

function regChecks(src,tag){
  const o={};
  const a=regApp(src);
  const f=id=>facts(a,id);
  /* legacy: no flow key, the old words */
  const lr=f('PO-301'),ll=f('PO-302');
  o['legacy: a legacy reserved PO carries NO flow key and still reads "Reserved"']=!('flow' in lr)&&lr.stageLabel==='Reserved'&&lr.age.words.indexOf('not released')>-1;
  o['legacy: a legacy cutting PO carries no flow key and reads "Cutting"']=!('flow' in ll)&&ll.stageLabel==='Cutting';
  o['legacy: a legacy PO has no entry_overdue and no stale-drafts view']=lr.needs.indexOf('entry_overdue')<0&&a.run('porViewOf("stale_drafts",'+J(lr)+')')===false;
  /* flow:2 words */
  const d=f('PO-201'),pg=f('PO-203'),lt=f('PO-204'),lv=f('PO-205'),cn=f('PO-206');
  o['draft: reads Draft (never Reserved), state draft, no chips, no repair when passes were read']=d.flow&&d.flow.state==='draft'&&d.stageLabel==='Draft'&&d.flow.chips.length===0&&d.flow.repair===null;
  o['draft: the age says "not started", not "not released"']=/not started/.test(d.age.words)&&!/not released/.test(d.age.words);
  o['in progress: reads In progress with no chips while inside the 48 hours']=pg.flow.state==='in_progress'&&pg.stageLabel==='In progress'&&pg.flow.chips.length===0&&pg.flow.overdue===false;
  o['in progress, 5 days old: Overdue chip and the entry_overdue need']=lt.flow.overdue===true&&lt.flow.chips.indexOf('Overdue')>-1&&lt.needs.indexOf('entry_overdue')>-1;
  o['in progress inside 48 hours: no entry_overdue']=pg.needs.indexOf('entry_overdue')<0;
  o['live: reads "Live · Final QC" and carries state live (QC Department Phase 1: make-live sends the PO to qc)']=lv.flow.state==='live'&&lv.stageLabel==='Live · Final QC';
  o['cancelled flow:2 PO: state cancelled, label unchanged ("Cancelled")']=cn.flow.state==='cancelled'&&cn.stageLabel==='Cancelled';
  const an=f('PO-207');
  o['no "fabric not issued" or "stuck" is judged on a flow:2 draft or in-progress PO (the fabric is typed on the PO)']=an.needs.indexOf('no_fabric')<0&&an.needs.indexOf('stuck')<0&&an.needs.indexOf('entry_overdue')>-1;
  /* hold does not pause the clock: both chips, both needs */
  const idxHold='porIndex({passes:[],marks:[{fbKey:"PO-204",marks:{hold:{reason:"waiting trims"}}}],jobs:[]})';
  const lh=facts(a,'PO-204',idxHold);
  o['hold + overdue: BOTH chips show and BOTH needs stand (entry_overdue is not excluded by a hold)']=lh.flow.chips.join()==='Overdue,On hold'&&lh.needs.indexOf('hold')>-1&&lh.needs.indexOf('entry_overdue')>-1;
  /* stale drafts */
  const sd=f('PO-202');
  o['stale draft: flagged stale, in the Drafts-over-a-week view, NOT in the attention view']=sd.flow.stale===true&&a.run('porViewOf("stale_drafts",'+J(sd)+')')===true&&a.run('porViewOf("attention",'+J(Object.assign({},sd,{needs:sd.needs}))+')')===false;
  o['a fresh draft is not in the stale view']=a.run('porViewOf("stale_drafts",'+J(d)+')')===false;
  const mod=JSON.parse(a.run('JSON.stringify((function(){const m=porModel(allPOs,porIndex({passes:[],marks:[],jobs:[]}),{now:'+NOW+',stuckDays:7,noFabricDays:7});return{counts:m.counts,att:m.rows.filter(function(r){return porViewOf("attention",r);}).map(function(r){return r.id;})};})())'));
  o['model: stale_drafts counted once (PO-202); a draft never makes "attention" by being old']=mod.counts.stale_drafts===1&&mod.att.indexOf('PO-202')<0;
  const legacyCounts=JSON.parse(a.run('JSON.stringify(porModel('+J([FX.legacyRes,FX.legacyLive])+',porIndex({passes:[],marks:[],jobs:[]}),{now:'+NOW+'}).counts)'));
  o['model: a book of legacy POs has NO stale_drafts key in its counts (unchanged)']=!('stale_drafts' in legacyCounts);
  /* groups */
  const gk=id=>a.run('porGroupKey('+J(facts(a,id))+',"stage")');
  o['group by stage: a draft and an in-progress PO have their own groups, labelled Draft / In progress (never "Reserved (legacy)")']=gk('PO-201').key==='draft'&&gk('PO-201').label==='Draft'&&gk('PO-203').key==='in_progress'&&gk('PO-203').label==='In progress';
  o['group by stage: a LEGACY reserved PO is still "Reserved (legacy)", a live flow:2 PO sits in its real stage']=gk('PO-301').label==='Reserved (legacy)'&&gk('PO-205').key==='qc';
  /* row html */
  const row=id=>a.run('porRowHTML(Object.assign('+J(facts(a,id))+',{po:allPOs.filter(function(p){return p.id==="'+id+'";})[0]}))');
  const rd=row('PO-201'),rl=row('PO-204');
  o['row: a draft row says Draft and "data entry not started", and never "Reserved" or "not released"']=/>Draft</.test(rd)&&/data entry not started/.test(rd)&&!/Reserved|not released/.test(rd);
  o['row: an overdue in-progress row shows the Overdue chip and the due time in PKT']=/data-flow-chip="Overdue"/.test(rl)&&/due \d+ [A-Z][a-z]{2} \d\d:\d\d PKT/.test(rl);
  o['row: the draft chip class is por-st-draft, in progress is por-st-inprog']=/por-st-draft/.test(rd)&&/por-st-inprog/.test(row('PO-203'));
  /* passes not read */
  const au=regApp(src,{passes:null});
  au.run('_posLoadFailed=["gatepasses"]');
  const ru=au.run('(function(){const f=porFacts(allPOs.filter(function(p){return p.id==="PO-201";})[0],_porIdxNow(),{now:'+NOW+'});return porRowHTML(Object.assign(f,{progress:porProgress(f),age:porAge(f,'+NOW+'),needs:[]}));})()');
  o['passes not read: the draft says it CANNOT BE TOLD, and never "no fabric" / "not issued"']=/could not be read, so this cannot be told/.test(ru)&&!/no fabric|not issued/i.test(ru);
  /* actions */
  const acts=(app,id)=>app.run('porActionsFor(porFacts(allPOs.filter(function(p){return p.id==="'+id+'";})[0],porIndex({passes:[],marks:[],jobs:[]}),{now:'+NOW+'}))').join();
  o['actions: a flow:2 draft offers "entry" and NEVER "release"; a legacy reserved PO still offers release and no entry']=/\bentry\b/.test(acts(a,'PO-201'))&&acts(a,'PO-201').indexOf('release')<0&&/release/.test(acts(a,'PO-301'))&&acts(a,'PO-301').indexOf('entry')<0;
  o['actions: an in-progress flow:2 PO offers entry; a LIVE flow:2 PO does not']=/entry/.test(acts(a,'PO-203'))&&acts(a,'PO-205').indexOf('entry')<0;
  const ah=a.run('porActionsHTML(Object.assign('+J(facts(a,'PO-201'))+',{po:allPOs[0]}))');
  o['actions html: without window.poeOpen the entry item is DISABLED and its reason is visible text']=/<button[^>]*disabled[^>]*data-act="entry"/.test(ah)&&/Data entry screen not available yet/.test(ah)&&/Open data entry \(PC\)/.test(ah);
  const ap=regApp(src,{poe:true});
  const ah2=ap.run('porActionsHTML(Object.assign('+J(facts(ap,'PO-201'))+',{po:allPOs[0]}))');
  o['actions html: with window.poeOpen the entry item is enabled (no disabled button for it)']=!/disabled[^>]*data-act="entry"/.test(ah2)&&/data-act="entry"/.test(ah2);
  ap.run('window.porDo("entry","PO-201")');
  o['porDo entry calls window.poeOpen with the PO id']=ap.run('__calls').join()==='entry:PO-201';
  a.run('window.porDo("entry","PO-201")');
  o['porDo entry without window.poeOpen: a toast, nothing called']=a.run('__calls').length===0&&/not available yet/.test(a.run('__toasts').join());
  a.run('__calls.length=0;__toasts.length=0;window.porDo("print","PO-201")');
  o['porDo print on a flow:2 draft: the gate refuses in the registry (toast), generatePOPdf is never called']=a.run('__calls').length===0&&/Printing opens when the data is complete/.test(a.run('__toasts').join());
  a.run('__calls.length=0;window.porDo("print","PO-205")');
  o['porDo print on a LIVE flow:2 PO is allowed']=a.run('__calls').join()==='print:PO-205';
  o['actions html: print of a not-live flow:2 PO is drawn disabled with the gate reason as text']=/disabled[^>]*data-act="print"/.test(a.run('porActionsHTML(Object.assign('+J(facts(a,'PO-201'))+',{po:allPOs[0]}))'));
  /* without po-flow.js: the fallback state, legacy untouched */
  const nf=regApp(src,{flow:false});
  const nfd=JSON.parse(nf.run('JSON.stringify((function(){const f=porFacts(allPOs[0],porIndex({passes:[],marks:[],jobs:[]}),{now:'+NOW+'});return{s:f.flow&&f.flow.state,l:f.stageLabel};})())'));
  o['without js/po-flow.js a flow:2 draft still reads Draft (own fallback), no throw']=nfd.s==='draft'&&nfd.l==='Draft';
  const nfl=JSON.parse(nf.run('JSON.stringify(porFacts(allPOs.filter(function(p){return p.id==="PO-301";})[0],porIndex({}),{now:'+NOW+'}).stageLabel)'));
  o['without js/po-flow.js a legacy PO is exactly as before']=nfl==='Reserved';
  /* phNextAction */
  const na=(id)=>JSON.parse(a.run('JSON.stringify((function(){const r=phNextAction(allPOs.filter(function(p){return p.id==="'+id+'";})[0],{hasFabricIssue:false});return{a:r.action,l:r.label,n:r.next};})())'));
  o['phNextAction: a flow:2 draft -> enter_data (not release)']=na('PO-201').a==='enter_data'&&/Enter data/.test(na('PO-201').l)&&na('PO-201').n==='cutting';
  o['phNextAction: a flow:2 in-progress PO -> enter_data (never issue_fabric / record_cut), next stays bundling']=na('PO-203').a==='enter_data'&&/Continue data entry/.test(na('PO-203').l)&&na('PO-203').n==='bundling';
  o['phNextAction: a LIVE flow:2 PO at qc -> receive_qc (QC Department Phase 1), never the classic complete_qc']=na('PO-205').a==='receive_qc';
  o['phNextAction: legacy reserved -> release, legacy cutting with no issue -> issue_fabric']=na('PO-301').a==='release'&&na('PO-302').a==='issue_fabric';
  return o;
}

/* ═══ Production Ops readers, over the real ph files ═══ */
function phApp(extraFiles,opt){
  const o=opt||{};
  const a=harness.loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js'].concat(extraFiles||[]),session:o.session||{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},currentPage:'dashboard',
    globals:Object.assign({Date:FixedDate,localStorage:{getItem:()=>null,setItem(){},removeItem(){}},history:{replaceState(){},pushState(){}}},o.globals||{})});
  const ctx=a.ctx;if(typeof ctx.phI18nSetLang==='function')ctx.phI18nSetLang('en');
  return a;
}
function phChecks(src,tag){
  const o={};
  const qa=phApp([]);
  const dom=domkit.install(qa.ctx);
  qa.ctx.console={warn(){},log(){},error(){}};
  vm.runInContext(read('js/ph-ui.js'),qa.ctx,{filename:'ph-ui.js'});
  vm.runInContext(read('js/po-flow.js'),qa.ctx,{filename:'po-flow.js'});   // WP11: the queue reads poFlowState to place a flow:2 draft in the Data entry lane
  vm.runInContext(src.queue,qa.ctx,{filename:'ph-mod-queue.js'});
  const tile=po=>JSON.parse(qa.run('JSON.stringify((function(){const t=phqTileOf('+J(po)+',null,{today:"2026-12-14",now:'+NOW+',S:phSettings({}),jobsLoaded:true});return{lane:t.lane,flow:t.flow===undefined?"absent":t.flow};})())'));
  o['queue: a flow:2 draft sits in the Draft column and its tile is marked flow']=tile(FX.draft).lane==='draft'&&tile(FX.draft).flow===true;   // QC Department phase 4: the board is the five-step lifecycle (the old Data entry / Reserved lanes are gone); the name of this check is kept so its break stays named
  o['queue: the old "Not started (drafts / reserved)" lane label is gone (no reserved lane exists on the board)']=!/queue\.lane_not_started|Not started \(drafts/.test(src.queue);

  /* calendar gate */
  const ca=phApp([]);
  vm.runInContext(src.calendar,ca.ctx,{filename:'ph-mod-calendar.js'});
  const move=po=>JSON.parse(ca.run('JSON.stringify(phcPlanMove({canManage:true,jobsOk:true,settings:{known:true,failed:false,settings:phSettings({})},job:null,po:'+J(po)+',poId:'+J(po.id)+',to:"2026-12-16",today:"2026-12-14",isOwner:true}))'));
  o['calendar: a flow:2 draft CAN be planned']=move(FX.draft).ok===true;
  o['calendar: a LEGACY reserved PO is still refused ("reserved (not released)")']=move(FX.legacyRes).ok===false&&/reserved \(not released\)/.test(move(FX.legacyRes).why);
  o['calendar: a flow:2 PO already at bundling is refused like any PO past cutting']=move(FX.live).ok===false;

  /* health */
  const ha=phApp([]);
  domkit.install(ha.ctx);ha.ctx.console={warn(){},log(){},error(){}};
  vm.runInContext(read('js/ph-ui.js'),ha.ctx,{filename:'ph-ui.js'});
  vm.runInContext(src.health,ha.ctx,{filename:'ph-mod-health.js'});
  const hp=(pos,passes)=>JSON.parse(ha.run('JSON.stringify((function(){const m=phhBuildModel('+J({pos:pos,passes:passes,jobs:[],picks:{}})+');const c=m.checks.filter(function(x){return x.id==="reserved_issued";})[0];return c.items.map(function(i){return i.detail||i.text||i.why||"";});})())'));
  const gp=poId=>({id:'GP-1',gpType:'fabric',poId:poId,ts:NOW-DAY,cutMaster:'Hassan',totalWeight:10});
  const hpf=hp([FX.draft],[gp('PO-201')]),hpl=hp([FX.legacyRes],[gp('PO-301')]);
  o['health: a flow:2 draft with a fabric issue on file reads "entry started, not recorded: open data entry"']=hpf.length===1&&/entry started, not recorded: open data entry/.test(hpf[0]);
  o['health: a legacy reserved PO with fabric issued is no longer checked at all (Production Ops monitors new-style POs only, 16 Dec 2026)']=hpl.length===0;
  return o;
}

/* ═══ Today's Cutting ═══ */
const CUT_PO=(id,o)=>Object.assign({id:id,name:'Tee',code:'GST073',qty:100,sizes:{M:100}},o||{});
function cutApp(src,pos,jobs,opt){
  const o=opt||{};
  const store={},data={};
  data.po_cut_jobs=jobs;data.cutting_masters=[];data.po_drafts=[];data.ph_standards=[];data.gatepasses=o.gatepasses||[];
  pos.forEach(p=>{store['pos/'+p.id]=p;});
  const reads={};
  const api={db:{},collection:(db,...s)=>({path:s.join('/')}),doc:(db,...s)=>({path:s.join('/')}),query:(c,...cs)=>({path:c.path,w:cs.filter(x=>x&&x.w).map(x=>x.w)}),where:(f,op,v)=>({w:[f,op,v]}),orderBy:()=>({}),limit:()=>({}),
    getDocs:async q=>{reads[q.path]=(reads[q.path]||0)+1;let rows=data[q.path]||[];(q.w||[]).forEach(w=>{rows=rows.filter(r=>w[1]==='in'?w[2].indexOf(r[w[0]])>-1:r[w[0]]===w[2]);});return{docs:rows.map(r=>({id:r.id,data:()=>{const c=Object.assign({},r);delete c.id;return c;}})),metadata:{fromCache:false}};},
    getDoc:async r=>{reads[r.path]=(reads[r.path]||0)+1;const d=store[r.path]||(r.path==='ph_settings/main'?{}:null);return{exists:()=>!!d,data:()=>Object.assign({},d),metadata:{fromCache:false}};},
    setDoc:async()=>{},updateDoc:async()=>{},addDoc:async()=>{},deleteDoc:async()=>{},writeBatch:()=>({set(){},update(){},delete(){},commit:async()=>{}}),
    runTransaction:async()=>{reads.tx=(reads.tx||0)+1;}};
  const a=harness.loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js'],session:o.session||{uid:'u2',u:'uzaib',name:'Kashif',role:'viewer'},currentPage:'dashboard',
    globals:Object.assign({},api,{Date:FixedDate,allPOs:o.allPOs,localStorage:{getItem:()=>null,setItem(){},removeItem(){}},history:{replaceState(){},pushState(){}}})});
  const ctx=a.ctx;ctx.phI18nSetLang('en');
  const dom=domkit.install(ctx);
  ctx.window.showPage=function(id){ctx.currentPage=id;if(id==='prod-ops')ctx.phRenderPage(id);return Promise.resolve();};
  ctx.window.startApp=async function(){};
  const opened=[];ctx.window.openStageWork=function(id,st){opened.push([id,st]);return Promise.resolve();};
  if(o.poe){ctx.__entered=[];ctx.window.poeOpen=function(id){ctx.__entered.push(id);return true;};}
  ctx.console={warn(){},log(){},error(){}};
  vm.runInContext(read('js/ph-ui.js'),ctx,{filename:'ph-ui.js'});
  vm.runInContext(src,ctx,{filename:'ph-mod-cutting.js'});
  return{a,ctx,dom,opened,reads,R:c=>a.run(c),
    text:n=>n?n.textContent:'',
    card:id=>dom.all(dom.body,n=>n.getAttribute&&n.getAttribute('data-po')===id)[0]||null,
    btns:(root,t)=>dom.all(root||dom.body,n=>n.tagName==='BUTTON'&&n.textContent===t),
    open:async()=>{await ctx.window.showPage('prod-ops');for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));ctx.phGoTab('cutting');for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r));}};
}
const JOB=(id)=>({id:id,poId:id,status:'open',rev:2,plannedCutDate:'2026-12-14',masterId:'CM-001',masterName:'Hassan',plannedFabric:{qty:10,unit:'kg',note:''},rollsChecklist:null,note:'',createdAt:1});
const ENTRY_ROLLS=[{rollCode:'R-1',invKey:'Jersey|180|Black',weight:20,useWeight:20,unit:'kg'},{rollCode:'R-2',invKey:'Jersey|180|Black',weight:21,useWeight:21,unit:'kg'},{rollCode:'RB-1',invKey:'Rib|220|Black',weight:3,useWeight:3,unit:'kg'}];
async function cutChecks(src,tag){
  const o={};
  const d2=CUT_PO('PO-201',{flow:2,poStatus:'reserved',cutEntry:{rolls:ENTRY_ROLLS}});
  const lg=CUT_PO('PO-301',{poStatus:'in_production',currentStage:'cutting'});
  const lv=CUT_PO('PO-205',{flow:2,poStatus:'in_production',currentStage:'bundling',cutAt:iso(NOW),stages:{cutting:CUT_DONE}});
  /* pure */
  const T0=cutApp(src,[d2],[JOB('PO-201')]);
  o['cutting: phkIsFlow2Pre is true for a flow:2 draft and in-progress PO, false for legacy, false once live (cutAt or stages.cutting.done)']=T0.R('phkIsFlow2Pre('+J(d2)+')')===true&&T0.R('phkIsFlow2Pre('+J(CUT_PO('p',{flow:2,poStatus:'in_production',currentStage:'cutting'}))+')')===true&&T0.R('phkIsFlow2Pre('+J(lg)+')')===false&&T0.R('phkIsFlow2Pre('+J(lv)+')')===false&&T0.R('phkIsFlow2Pre('+J(CUT_PO('q',{flow:2,stages:{cutting:CUT_DONE}}))+')')===false;
  const iss=JSON.parse(T0.R('JSON.stringify((function(){const i=phkIssueFromCutEntry('+J(d2)+');return{n:i.rolls.length,g:i.groups.map(function(g){return[g.label,g.rolls,g.weight];}),w:i.weight,u:i.unit,codes:i.rolls.map(function(r){return r.code;}),by:Object.keys(i.byCode)};})())'));
  o['cutting: the checklist issue is built from po.cutEntry.rolls: 3 rolls, grouped by inventory key, weight 44 kg, one unit']=iss.n===3&&iss.g.length===2&&iss.g[0][1]===2&&iss.g[0][2]===41&&iss.g[1][2]===3&&iss.w===44&&iss.u==='kg'&&iss.codes.join()==='R-1,R-2,RB-1'&&iss.by.length===3;
  const iss2=JSON.parse(T0.R('JSON.stringify((function(){const i=phkIssueFromCutEntry({cutEntry:{rolls:[{rollCode:" r-1 ",weight:5},{rollCode:"R-1",weight:5},null,{rollCode:""},{rollCode:"X",weight:"junk",unit:"m"}]}});return{n:i.rolls.length,w:i.weight};})())'));
  o['cutting: codes are normalised, a repeated or empty code is dropped, junk rows never throw, one unknown weight makes the total unknown']=iss2.n===2&&iss2.w===null;
  o['cutting: no cutEntry at all gives an empty issue, no throw']=T0.R('phkIssueFromCutEntry({}).rolls.length')===0&&T0.R('phkIssueFromCutEntry(null).rolls.length')===0;
  /* the card */
  const T=cutApp(src,[d2,lg],[JOB('PO-201'),JOB('PO-301')],{allPOs:[d2,lg],gatepasses:[],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'}});
  await T.open();
  const c2=T.card('PO-201'),cl=T.card('PO-301');
  o['cutting: both cards drawn (flow:2 draft and legacy)']=!!c2&&!!cl;
  o['cutting: the flow:2 card has NO "Mark complete" and NO "Record the cut", and has "Open data entry (PC)"']=!!c2&&T.btns(c2,'Mark complete').length===0&&T.btns(c2,'Record the cut').length===0&&T.btns(c2,'Open data entry (PC)').length===1;
  o['cutting: the LEGACY card keeps "Mark complete" and "Record the cut"']=!!cl&&T.btns(cl,'Mark complete').length===1&&T.btns(cl,'Record the cut').length===1&&T.btns(cl,'Open data entry (PC)').length===0;
  o['cutting: without window.poeOpen the entry button says why in visible text']=/Data entry screen not available yet/.test(T.text(c2));
  o['cutting: the roll checklist of the flow:2 card lists the rolls typed on the PO (R-1, R-2, RB-1), read from NO gate pass']=/R-1/.test(T.text(c2))&&/R-2/.test(T.text(c2))&&/RB-1/.test(T.text(c2))&&/3 of 3|0 of 3|of 3/.test(T.text(c2));
  const err=await T.R('phkMarkComplete("PO-201")');
  o['cutting: phkMarkComplete REFUSES a flow:2 PO before live (the button is not the boundary)']=err&&err.ok===false&&err.code==='refused';
  const rc=T.R('phkRecordCut("PO-201")');
  o['cutting: phkRecordCut refuses a flow:2 PO before live and never opens the cutting screen']=rc.ok===false&&rc.code==='refused'&&T.opened.length===0;
  const op=T.R('phkOpenEntry("PO-201")');
  o['cutting: phkOpenEntry without poeOpen says so and opens nothing']=op.ok===false&&op.code==='unavailable';
  const T2=cutApp(src,[d2],[JOB('PO-201')],{allPOs:[d2],poe:true,session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'}});
  await T2.open();
  T2.dom.click(T2.btns(T2.card('PO-201'),'Open data entry (PC)')[0]);
  o['cutting: with window.poeOpen the button calls it with the PO id']=T2.R('__entered').join()==='PO-201';
  /* a live flow:2 PO is NOT special-cased */
  const T3=cutApp(src,[lv],[JOB('PO-205')],{allPOs:[lv],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'}});
  await T3.open();
  const c3=T3.card('PO-205');
  o['cutting: a LIVE flow:2 PO has no entry button']=!!c3&&T3.btns(c3,'Open data entry (PC)').length===0;
  return o;
}

/* ═══ Inventory Intel: a flow:2 draft is not stock on order ═══ */
function onOrderChecks(src){
  const o={};
  const store={};
  const a=harness.loadApp({files:['js/ph-core.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
    globals:{localStorage:{getItem:k=>store[k]==null?null:store[k],setItem(k,v){store[k]=String(v);},removeItem(k){delete store[k];}},getDocs:()=>Promise.resolve({forEach(){}}),getDoc:()=>Promise.resolve({exists:()=>false})}});
  vm.runInContext(src,a.ctx,{filename:'shopify.js'});
  const clean=d=>a.run('(function(){const r=_siPoClean("x",'+J(d)+');return r?JSON.stringify(r):null;})()');
  const mk=(o2)=>Object.assign({id:'PO-1',code:'GST073',qty:100,createdAt:'2026-12-10',ts:NOW-4*DAY},o2||{});
  o['on order: a legacy reserved PO still counts (unchanged)']=clean(mk({poStatus:'reserved'}))!==null;
  o['on order: a flow:2 DRAFT (reserved, no stage) does NOT count']=clean(mk({flow:2,poStatus:'reserved'}))===null;
  o['on order: a flow:2 PO in progress counts']=clean(mk({flow:2,poStatus:'in_production',currentStage:'cutting'}))!==null;
  o['on order: a flow:2 PO that is live counts']=clean(mk({flow:2,poStatus:'in_production',currentStage:'bundling'}))!==null;
  const qty=d=>{const r=JSON.parse(clean(mk(d))||'null');return r&&r.qty;};
  const cut={currentStage:'qc',cutAt:iso(NOW-DAY),cutQty:{M:50,L:42}};
  o['on order: a cancelled PO does NOT count (legacy and flow:2, cut or not)']=[{},{flow:2},cut,Object.assign({flow:2},cut)].every(d=>clean(mk(Object.assign({},d,{poStatus:'cancelled',currentStage:null})))===null);
  o['on order: once cut, the CUT pieces count (92 of 100 ordered), legacy and flow:2']=qty(Object.assign({poStatus:'in_production'},cut))===92&&qty(Object.assign({poStatus:'in_production',flow:2},cut))===92;
  o['on order: more cut than ordered counts what was cut']=qty({poStatus:'in_production',currentStage:'bundling',cutAt:iso(NOW-DAY),cutQty:{M:110}})===110;
  o['on order: cut numbers typed but not final (no cutAt, or still at cutting) keep the ordered quantity']=
    qty({flow:2,poStatus:'in_production',currentStage:'cutting',cutEntry:{sizes:{M:40},rev:2}})===100
    &&qty({poStatus:'in_production',currentStage:'cutting',cutQty:{M:40}})===100
    &&qty({poStatus:'in_production',currentStage:'bundling',cutQty:{M:40}})===100;
  o['on order: a PO moved past cutting with no recorded cut keeps the ordered quantity, not its planned sizes']=qty({poStatus:'in_production',currentStage:'bundling',sizes:{M:70}})===100;
  return o;
}

/* ═══ the breaks ═══ */
const REG_BREAKS=[
  ['draft: reads Draft (never Reserved), state draft, no chips, no repair when passes were read','js/por-core.js',"R.stageLabel=fl.state==='draft'?'Draft'","R.stageLabel=fl.state==='draft'?'Reserved'"],
  ['in progress, 5 days old: Overdue chip and the entry_overdue need','js/por-core.js',"if(F.flow&&F.flow.state==='in_progress'&&F.flow.overdue)out.add('entry_overdue');","if(false)out.add('entry_overdue');"],
  ['hold + overdue: BOTH chips show and BOTH needs stand (entry_overdue is not excluded by a hold)','js/por-core.js',"if(F.flow&&F.flow.state==='in_progress'&&F.flow.overdue)out.add('entry_overdue');","if(F.flow&&F.flow.state==='in_progress'&&F.flow.overdue&&!held)out.add('entry_overdue');"],
  ['stale draft: flagged stale, in the Drafts-over-a-week view, NOT in the attention view','js/por-core.js',"if(view==='stale_drafts')return!!(f&&f.flow&&f.flow.state==='draft'&&f.flow.stale);","if(view==='stale_drafts')return false;"],
  ['model: stale_drafts counted once (PO-202); a draft never makes "attention" by being old','js/por-core.js',"if(F.flow&&F.flow.state==='in_progress'&&F.flow.overdue)out.add('entry_overdue');","if(F.flow&&F.flow.state==='draft'&&F.flow.stale)out.add('entry_overdue');"],
  ['model: a book of legacy POs has NO stale_drafts key in its counts (unchanged)','js/por-core.js',"if(v.info&&n===0)return;","if(false)return;"],
  ['group by stage: a draft and an in-progress PO have their own groups, labelled Draft / In progress (never "Reserved (legacy)")','js/por-core.js',"if(f.flow&&f.flow.state==='draft')return{key:'draft',label:'Draft'};","if(false)return{key:'draft',label:'Draft'};"],
  ['no "fabric not issued" or "stuck" is judged on a flow:2 draft or in-progress PO (the fabric is typed on the PO)','js/por-core.js',"if(F.stage==='cutting'&&!flowPre&&F.fabric","if(F.stage==='cutting'&&F.fabric"],
  ['row: a draft row says Draft and "data entry not started", and never "Reserved" or "not released"','js/po-registry.js',"return{text:'data entry not started'","return{text:'not released'"],
  ['passes not read: the draft says it CANNOT BE TOLD, and never "no fabric" / "not issued"','js/po-registry.js',"if(f.flow.repair==='unread')return{text:'data entry not started? fabric issues could not be read, so this cannot be told'","if(false)return{text:'x'"],
  ['actions: a flow:2 draft offers "entry" and NEVER "release"; a legacy reserved PO still offers release and no entry','js/po-registry.js',"else if(f.stage==='reserved'&&(role==='owner'||role==='manager'))out.push('release');","if(f.stage==='reserved'&&(role==='owner'||role==='manager'))out.push('release');"],
  ['actions html: without window.poeOpen the entry item is DISABLED and its reason is visible text','js/po-registry.js',"if(a==='entry'&&(typeof window==='undefined'||typeof window.poeOpen!=='function'))return'Data entry screen not available yet';","if(false)return'';"],
  ['porDo print on a flow:2 draft: the gate refuses in the registry (toast), generatePOPdf is never called','js/po-registry.js',"if(po.flow===2&&typeof window.poPrintGate==='function'){const g=window.poPrintGate(po);","if(false){const g=null;"],
  ['phNextAction: a flow:2 draft -> enter_data (not release)','js/ph-core.js',"if(po.flow===2&&(st==='reserved'||st==='cutting')){","if(false){"],
  ['without js/po-flow.js a flow:2 draft still reads Draft (own fallback), no throw','js/por-core.js',"else if(st==='reserved'&&cs===''){out.state='draft';","else if(false){out.state='draft';"]
];
const PH_BREAKS=[
  ['queue: a flow:2 draft sits in the Draft column and its tile is marked flow','queue','js/ph-mod-queue.js',"lane:step,step:step,flow:true","lane:'unknown',step:step,flow:true"],
  ['calendar: a flow:2 draft CAN be planned','calendar','js/ph-mod-calendar.js',"if(!(po.flow===2&&st==='reserved')){","if(true){"],
  ['calendar: a LEGACY reserved PO is still refused ("reserved (not released)")','calendar','js/ph-mod-calendar.js',"if(!(po.flow===2&&st==='reserved')){","if(false){"],
  ['health: a flow:2 draft with a fabric issue on file reads "entry started, not recorded: open data entry"','health','js/ph-mod-health.js',"e.po&&e.po.flow===2?'entry started","false?'entry started"]
];
const CUT_BREAKS=[
  ['cutting: the flow:2 card has NO "Mark complete" and NO "Record the cut", and has "Open data entry (PC)"','js/ph-mod-cutting.js',"const flow2=!!_phkFlow2PreOf(poId);","const flow2=false;"],
  ['cutting: phkMarkComplete REFUSES a flow:2 PO before live (the button is not the boundary)','js/ph-mod-cutting.js',"if(_phkFlow2PreOf(id))return Promise.resolve({ok:false,code:'refused',error:phI18nD('cut.err_flow2_complete')});","if(false)return Promise.resolve({});"],
  ['cutting: phkRecordCut refuses a flow:2 PO before live and never opens the cutting screen','js/ph-mod-cutting.js',"if(_phkFlow2PreOf(id)){const m=","if(false){const m="],
  ['cutting: the roll checklist of the flow:2 card lists the rolls typed on the PO (R-1, R-2, RB-1), read from NO gate pass','js/ph-mod-cutting.js',"if(r[0]&&r[0].state==='ok'&&phkIsFlow2Pre(r[0].data))r[1]=","if(false)r[1]="],
  ['cutting: the LEGACY card keeps "Mark complete" and "Record the cut"','js/ph-mod-cutting.js',"if(phkIsFlow2Pre(po)){","if(true){"],
  ['cutting: phkIsFlow2Pre is true for a flow:2 draft and in-progress PO, false for legacy, false once live (cutAt or stages.cutting.done)','js/ph-mod-cutting.js',"if(c&&c.done===true)return false;","if(false)return false;"]
];
const ONORDER_BREAKS=[['on order: a flow:2 DRAFT (reserved, no stage) does NOT count','js/shopify.js',"if(d.flow===2&&d.poStatus==='reserved'&&!d.currentStage)return null;","if(false)return null;"],
  ['on order: a cancelled PO does NOT count (legacy and flow:2, cut or not)','js/shopify.js',"if(d.poStatus==='cancelled')return null;",""],
  ['on order: once cut, the CUT pieces count (92 of 100 ordered), legacy and flow:2','js/shopify.js',"u.basis==='cut'?u.units:Number(d.qty)","Number(d.qty)"]];

module.exports=async function(){
  const s=suite('po-flow-readers');
  const sections=[
    ['the PO Registry: facts, needs, views, groups, actions, labels (and legacy untouched)',()=>regChecks(null,'')],
    ['Production Ops readers: Queue, Calendar, Health',()=>phChecks({queue:read('js/ph-mod-queue.js'),calendar:read('js/ph-mod-calendar.js'),health:read('js/ph-mod-health.js')},'')],
    ["Today's Cutting",()=>cutChecks(read('js/ph-mod-cutting.js'),'')],
    ['Inventory Intel on order',()=>onOrderChecks(read('js/shopify.js'))]
  ];
  const results={};
  for(const sec of sections){
    s.section(sec[0]);
    const r=await sec[1]();
    Object.keys(r).forEach(k=>{s.ok(k,r[k]===true);results[k]=r[k];});
  }

  s.section('deliberate breaks: each guard, undone once, fails by name');
  for(const b of REG_BREAKS){
    const f=b[1],text=read(f);
    if(text.indexOf(b[2])<0){s.ok('break "'+b[0]+'" landed in '+f,false,'source text not found');continue;}
    const patched=text.split(b[2]).join(b[3]);
    const key={'js/por-core.js':'core','js/po-registry.js':'reg','js/pos.js':'pos','js/ph-core.js':'ph'}[f];
    const mod={};mod[key]=patched;
    let r;try{r=regChecks(mod,'');}catch(e){r={};r[b[0]]=false;}
    s.ok('break "'+b[0].slice(0,90)+'" fails its check ('+f+')',r[b[0]]===false);
  }
  for(const b of PH_BREAKS){
    const text=read(b[2]);
    if(text.indexOf(b[3])<0){s.ok('break "'+b[0]+'" landed in '+b[2],false,'source text not found');continue;}
    const patched=text.split(b[3]).join(b[4]);
    const src={queue:read('js/ph-mod-queue.js'),calendar:read('js/ph-mod-calendar.js'),health:read('js/ph-mod-health.js')};
    src[b[1]]=patched;
    let r;try{r=phChecks(src,'');}catch(e){r={};r[b[0]]=false;}
    s.ok('break "'+b[0].slice(0,90)+'" fails its check ('+b[2]+')',r[b[0]]===false);
  }
  for(const b of CUT_BREAKS){
    const text=read(b[1]);
    if(text.indexOf(b[2])<0){s.ok('break "'+b[0]+'" landed in '+b[1],false,'source text not found');continue;}
    let r;try{r=await cutChecks(text.split(b[2]).join(b[3]),'');}catch(e){r={};r[b[0]]=false;}
    s.ok('break "'+b[0].slice(0,90)+'" fails its check ('+b[1]+')',r[b[0]]===false);
  }
  for(const b of ONORDER_BREAKS){
    const text=read(b[1]);
    if(text.indexOf(b[2])<0){s.ok('break landed',false);continue;}
    const r=onOrderChecks(text.split(b[2]).join(b[3]));
    s.ok('break "'+b[0].slice(0,90)+'" fails its check',r[b[0]]===false);
  }
  return s;
};
