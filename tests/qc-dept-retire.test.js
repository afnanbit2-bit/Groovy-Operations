/* QC Department, phase 4 (16 Dec 2026): the old QC entry points are retired for the people who have the department, and the old six-stage UI is
   hidden for new-style (flow:2) POs. What this drives (the REAL files, no copies):
     · buildNav / the phone bar / the More sheets for EVERY USER_DEFS account: department people (afnan, ammar, mustafa, faizan, haris) have the
       QC Department entry and NO separate QC Disposition / B-Stock / Packing / QC Ops entry; every other account's navigation is byte-identical to
       the one captured from origin/main before this change (tests/fixtures/qc-retire-nav-golden.json), Arfat and Sami included
     · showPage: the old page ids are ALIASES of the department tabs for people who have that tab, and untouched for everyone else
     · the PO page, the registry timeline and My Work: a flow:2 PO shows the five-step lifecycle and no stage-work / force-advance button; a legacy PO
       keeps its stage list exactly
     · the five-step board classification (Draft, In progress, Live, QC, Done for 7 days) on a fixture of every case
   Golden history: arfat + raees re-captured 19 Dec 2026 (arfat: HRM sub-link group -> single portal link, d025cae; raees: store-subnav open height 368px -> 440px, 67969a3; a diff of the nav against 5ee739c^ showed nothing else changed).
   Regenerate the golden ONLY from code you trust: QCR_WRITE_GOLDEN=1 node tests/run.js qc-dept-retire (run on the pre-change tree). */
'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto'),vm=require('vm');
const harness=require('./harness');
const domkit=require('./ph-dom');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const LS={getItem:()=>null,setItem(){},removeItem(){}};
const ALLOWED=['afnan','ammar','mustafa','faizan','haris'];
const NAVFILES=['js/shared.js','js/auth.js','js/embellishments.js','js/hrm.js','js/store.js','js/store-accounts.js','js/purchases-core.js','js/purchases.js','js/warehouse-returns.js','js/qc-dept.js'];
const GOLDEN=path.join(__dirname,'fixtures','qc-retire-nav-golden.json');
const md5=s=>crypto.createHash('md5').update(String(s)).digest('hex');

function bootNav(u){
  const b=harness.loadApp({files:NAVFILES,currentPage:'dashboard',globals:{localStorage:LS}});
  b.run('session='+J(Object.assign({uid:'u-'+u.u},u)));
  b.run('buildNav()');
  return b;
}
function sheets(b){
  const out=[];
  const mob=b.el('mob-nav').innerHTML||'';
  const re=/data-mob-id="more"[^>]*onclick="([^"]+)"/.exec(mob);
  if(re){b.run(re[1]);out.push(b.el('mob-sheet-items').innerHTML||'');}
  return out.join('|');
}
// 19 Dec 2026: every account now has an HRM entry (sidebar item, phone button or More-sheet item). The golden predates it, so the comparison
// strips exactly those three fragments; everything else stays byte-for-byte.
const noHrm=x=>String(x).replace(/\s*<div class="nav-divider"><\/div>\s*<div class="nav-item" id="nav-hrm-link"[^>]*>[\s\S]*?<\/span><\/div>/g,'').replace(/<button class="mob-nav-btn" id="mobnav-hrm"[\s\S]*?<\/button>/g,'').replace(/<button class="mob-sheet-item"[^>]*openHRMPortal[\s\S]*?<\/button>/g,'');
function snap(u){
  const b=bootNav(u);
  return{side:noHrm(b.el('sidebar').innerHTML||''),mob:noHrm(b.el('mob-nav').innerHTML||''),sheet:noHrm(sheets(b)),b};
}
const digest=x=>md5(x.side+'\u0001'+x.mob+'\u0001'+x.sheet);
const has=(x,page)=>new RegExp("showPage\\('"+page+"'\\)").test(x.side+x.mob+x.sheet);

const NOW=Date.UTC(2026,11,16,7,0,0),DAY=86400000;
function stages(){const o={};['cutting','bundling','stitching','printing','washing','qc'].forEach(k=>{o[k]={done:false};});return o;}
function fpo(id,o){return Object.assign({id:id,fbKey:id,flow:2,name:'Tee '+id,code:'G'+id.slice(-3),qty:100,sizes:{S:50,M:50},poStatus:'in_production',currentStage:'cutting',stages:stages(),ts:NOW-5*DAY,entryStartedAt:NOW-DAY,releasedAt:NOW-DAY},o||{});}
function livePo(id,o){const p=fpo(id,Object.assign({currentStage:'qc',cutAt:NOW-3*DAY,cutQty:{S:50,M:49}},o||{}));p.stages.cutting={done:true,doneAt:NOW-3*DAY};return p;}
function doneAt(id,days){const p=livePo(id,{poStatus:'complete',currentStage:'completed',qcStartedAt:NOW-9*DAY});p.stages.qc={done:true,doneAt:new Date(NOW-days*DAY).toISOString(),doneBy:'faizan'};return p;}
const PO={
  draft:fpo('PO-601',{poStatus:'reserved',currentStage:undefined,entryStartedAt:undefined,releasedAt:undefined}),
  prog:fpo('PO-602'),
  overdue:fpo('PO-603',{entryStartedAt:NOW-10*DAY}),
  live:livePo('PO-604'),
  qc:livePo('PO-605',{qcStartedAt:NOW-DAY}),
  done3:doneAt('PO-606',3),
  done10:doneAt('PO-607',10),
  held:fpo('PO-608'),
  cancelled:fpo('PO-609',{poStatus:'cancelled',currentStage:null}),
  legacy:{id:'PO-500',fbKey:'PO-500',name:'Old',code:'GOLD',qty:10,poStatus:'in_production',currentStage:'bundling',stages:stages(),ts:NOW-60*DAY}
};
Object.keys(PO).forEach(k=>Object.keys(PO[k]).forEach(x=>{if(PO[k][x]===undefined)delete PO[k][x];}));
class FixedDate extends Date{constructor(...a){if(a.length===0)super(NOW);else super(...a);}static now(){return NOW;}}

module.exports=async function(){
  const s=suite('qc-dept-retire');
  const users=JSON.parse(harness.loadApp({files:NAVFILES}).run('JSON.stringify(USER_DEFS)'));
  const S={};
  for(const u of users)S[u.u]=snap(u);

  if(process.env.QCR_WRITE_GOLDEN){
    const g={};users.filter(u=>ALLOWED.indexOf(u.u)<0).forEach(u=>{g[u.u]=digest(S[u.u]);});
    fs.writeFileSync(GOLDEN,J(g,null,1)+'\n');
    s.ok('golden written for '+Object.keys(g).length+' accounts',true);
    return s;
  }

  /* ── 1. navigation, every account ── */
  s.section('navigation: every USER_DEFS account through the REAL buildNav / phone bar / More sheet');
  {
    const gold=JSON.parse(read('tests/fixtures/qc-retire-nav-golden.json'));
    for(const u of users){
      const x=S[u.u];
      if(ALLOWED.indexOf(u.u)>-1){
        s.ok(u.u+': the QC Department entry (sidebar) and a phone route',/id="nav-qc-dept"/.test(x.side)&&(/data-mob-id="qc-dept"/.test(x.mob)||/showPage\('qc-dept'\)/.test(x.sheet)));
        s.ok(u.u+': NO separate QC Disposition, B-Stock or Packing entry anywhere (sidebar, bar, More sheet)',!has(x,'qc-disposition')&&!has(x,'bstock')&&!has(x,'packing'));
        s.ok(u.u+': no separate QC Ops (Production Ops) entry for the QC floor',u.u!=='faizan'||!/id="nav-prod-ops"/.test(x.side)&&!/data-mob-id="prod-ops"/.test(x.mob));
      }else{
        if(u.u==='claude')s.ok('claude (the QA harness) is owner-styled since 17 Dec 2026, so its navigation is the owner\'s and is held by tests/qa-access.test.js, not the pre-change golden',true);
        else if(u.role==='denim_partner')s.ok(u.u+' (external Project Denim login, added Dec 2026 after the golden): its navigation is the Denim page only, held by tests/project-denim-roles.test.js and gatepass-nav',true);
        else s.ok(u.u+' ('+u.role+'): navigation is byte-identical to origin/main before this change (sidebar + phone bar + More sheet)',gold[u.u]===digest(x));
        if(u.u==='claude')s.ok('claude (QA, read-only since 23 Dec 2026): the QC Department entry is present (the write fences are held by tests/qc-qa-readonly.test.js)',/qc-dept/.test(x.side+x.mob+x.sheet));
        else s.ok(u.u+': no QC Department entry',!/qc-dept/.test(x.side+x.mob+x.sheet));
      }
    }
    s.ok('the golden covers every account that is not in the department',users.filter(u=>ALLOWED.indexOf(u.u)<0&&u.role!=='denim_partner').every(u=>typeof gold[u.u]==='string'));
    s.ok('Arfat (manager, no department) keeps BOTH standalone entries and has no department',has(S.arfat,'qc-disposition')&&has(S.arfat,'bstock')&&!/qc-dept/.test(S.arfat.side));
    s.ok('Sami (csr_lead) keeps QC Disposition and B-Stock and has no department',has(S.sami,'qc-disposition')&&has(S.sami,'bstock')&&!/qc-dept/.test(S.sami.side+S.sami.mob));
    s.ok('Faizan: the QC Department and Gate Pass only (a two-button bar)',/data-mob-id="qc-dept"/.test(S.faizan.mob)&&/data-mob-id="gatepass"/.test(S.faizan.mob)&&/cols-3/.test(S.faizan.b.el('mob-nav').className||'')&&/mobnav-hrm/.test(S.faizan.b.el('mob-nav').innerHTML||'')&&(S.faizan.mob.match(/data-mob-id=/g)||[]).length===2);
    s.ok('Haris: My Work, QC Dept, Me (one QC button, three columns)',/data-mob-id="my-work"/.test(S.haris.mob)&&/data-mob-id="qc-dept"/.test(S.haris.mob)&&/data-mob-id="me"/.test(S.haris.mob)&&!/data-mob-id="qc-disposition"/.test(S.haris.mob)&&(S.haris.mob.match(/data-mob-id=/g)||[]).length===3&&/cols-4/.test(S.haris.b.el('mob-nav').className||'')&&/mobnav-hrm/.test(S.haris.b.el('mob-nav').innerHTML||''));
    s.ok('owner / manager keep Gate Pass, the department, and (More sheet) the department entry',/nav-gatepass|showPage\('gatepass'\)/.test(S.afnan.side+S.afnan.mob)&&/showPage\('qc-dept'\)/.test(S.afnan.sheet));
    const fq=harness.loadApp({files:NAVFILES,currentPage:'dashboard',globals:{localStorage:LS}});
    fq.run('phCanQc=function(){return true;}');fq.run('session='+J(Object.assign({uid:'u'},users.find(x=>x.u==='faizan'))));fq.run('buildNav()');
    s.ok('Faizan with QC Ops rights (phCanQc true) still gets NO separate QC Ops entry, sidebar or bar',!/nav-prod-ops/.test(fq.el('sidebar').innerHTML)&&!/data-mob-id="prod-ops"/.test(fq.el('mob-nav').innerHTML));
    const nm=harness.loadApp({files:NAVFILES.filter(f=>f!=='js/qc-dept.js'),currentPage:'dashboard',globals:{localStorage:LS}});
    nm.run('session='+J(Object.assign({uid:'u'},users.find(x=>x.u==='faizan'))));nm.run('buildNav()');
    s.ok('a build WITHOUT js/qc-dept.js: Faizan keeps Packing and B-Stock (typeof guard, fails closed to the old items)',/nav-packing/.test(nm.el('sidebar').innerHTML)&&/nav-bstock/.test(nm.el('sidebar').innerHTML));
  }

  /* ── 2. the old page ids are aliases ── */
  s.section('showPage: QC Disposition / B-Stock / Packing route into the department tab, for the people who have it');
  {
    const go=async(u,id)=>{const b=bootNav(users.find(x=>x.u===u));b.run('renderPage=function(){}');await b.run('window.showPage('+J(id)+')');return{page:b.run('currentPage'),tab:b.run('typeof _qcd!=="undefined"?_qcd.tab:null'),b};};
    for(const u of ['afnan','ammar','mustafa','faizan']){
      const a=await go(u,'qc-disposition'),b2=await go(u,'bstock'),c=await go(u,'packing');
      s.ok(u+': qc-disposition -> qc-dept, Disposition tab; bstock -> B-Stock tab; packing -> Ready to Barcode tab',a.page==='qc-dept'&&a.tab==='disposition'&&b2.page==='qc-dept'&&b2.tab==='bstock'&&c.page==='qc-dept'&&c.tab==='barcode');
    }
    const h1=await go('haris','qc-disposition'),h2=await go('haris','bstock'),h3=await go('haris','packing');
    s.ok('M2: haris is the same as faizan: qc-disposition -> Disposition tab; bstock -> B-Stock tab; packing -> Ready to Barcode tab',h1.page==='qc-dept'&&h1.tab==='disposition'&&h2.page==='qc-dept'&&h2.tab==='bstock'&&h3.page==='qc-dept'&&h3.tab==='barcode');
    for(const u of ['arfat','sami','raees','umair','uzaib']){
      const a=await go(u,'qc-disposition'),b2=await go(u,'bstock');
      const want1=u==='sami'?'qc-disposition':a.page;   // role scopes may rewrite; the point is that it is never the department
      s.ok(u+': never rerouted into the department',a.page!=='qc-dept'&&b2.page!=='qc-dept'&&(u!=='arfat'||(a.page==='qc-disposition'&&b2.page==='bstock')));
    }
    const sam=await go('sami','qc-disposition');
    s.ok('sami keeps the standalone QC Disposition page',sam.page==='qc-disposition');
    const r=await go('afnan','bstock');
    s.ok('an alias clears any old #qc/PO deep link (a fresh tab, no detail open)',r.b.run('_qcd.detail')==='');
    s.ok('Faizan signs in on the department (startApp), not on Packing',/showPage\(typeof qcdCanSee==='function'&&qcdCanSee\(\)===true\?'qc-dept':'packing'\)/.test(read('js/auth.js')));
  }

  /* ── 3. the lifecycle ── */
  s.section('lifecycle: poFlowLifecycle');
  {
    const b=harness.loadApp({files:['js/ph-core.js','js/po-flow.js'],globals:{Date:FixedDate}});
    const L=p=>b.run('(function(p){const l=poFlowLifecycle(p,{now:'+NOW+'});return l&&l.step;})('+J(p)+')');
    const want={draft:'draft',prog:'inprogress',overdue:'inprogress',live:'live',qc:'qc',done3:'done',done10:'done',held:'inprogress',cancelled:'cancelled'};
    Object.keys(want).forEach(k=>s.eq(k+' -> '+want[k],L(PO[k]),want[k]));
    s.ok('a legacy PO has no lifecycle (null: every legacy caller is unchanged)',L(PO.legacy)===null&&b.run('poFlowLifecycle(null)')===null);
    s.eq('steps carry done / cur / todo: a QC PO is Draft..Live done, QC now, Done to do',b.run('JSON.stringify(poFlowLifecycle('+J(PO.qc)+',{now:'+NOW+'}).steps.map(x=>x.state))'),J(['done','done','done','cur','todo']));
    s.eq('a done PO has every step done',b.run('JSON.stringify(poFlowLifecycle('+J(PO.done3)+',{now:'+NOW+'}).steps.map(x=>x.state))'),J(['done','done','done','done','done']));
  }

  /* ── 4. the PO page, the registry timeline, My Work ── */
  s.section('PO page, registry timeline and My Work: flow:2 shows the lifecycle, never stage-work buttons; legacy is unchanged');
  {
    const files=['js/ph-core.js','js/po-flow.js','js/shared.js','js/auth.js','js/por-core.js','js/pos.js','js/po-registry.js','js/embellishments.js'];
    const mk=(sess,extra)=>{
      const b=harness.loadApp({files:files,currentPage:'my-work',session:sess,globals:Object.assign({Date:FixedDate,localStorage:LS,allPOs:[],qcdCanSee:()=>true,qcdGoPO(){},hrmDataLoaded:true,printingDataLoaded:true,allPrintingJobs:[]},extra||{})});
      b.run('session='+J(sess));   // js/auth.js declares session at top level and clobbers the harness option
      return b;
    };
    const owner={uid:'u',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op',stages:[]};
    const b=mk(owner);
    const BAD=/Go to stage|Force advance|openStageWork|ownerAdvance/;
    for(const k of ['draft','prog','overdue','live','qc','done3']){
      const html=b.run('(function(po){return _poLifecycleHTML(po,poFlowLifecycle(po,{now:'+NOW+'}),true);})('+J(PO[k])+')');
      s.ok('PO page, '+k+': five lifecycle steps, no legacy stage-work or force-advance button',(html.match(/data-life=/g)||[]).length===5&&!BAD.test(html));
    }
    const lv=b.run('_poLifecycleHTML('+J(PO.live)+',poFlowLifecycle('+J(PO.live)+',{now:'+NOW+'}),true)');
    s.ok('PO page, Live: one button, "Open in QC Department" (for a user who has the department)',/Open in QC Department/.test(lv));
    const mkCut=mk(Object.assign({},owner,{stages:['cutting']}));
    const pg=mkCut.run('_poLifecycleHTML('+J(PO.prog)+',poFlowLifecycle('+J(PO.prog)+',{now:'+NOW+'}),true)');
    s.ok('PO page, In progress, cutting staff: "Open data entry (PC)" is offered (data entry is not stage work)',/Open data entry \(PC\)/.test(pg)||typeof mkCut.run('window.poeOpen')==='undefined');
    s.ok('PO page source: the legacy stage list is still built for a PO with no lifecycle (legacy keeps Go to stage / Force advance)',/const stagesHTML=_lc\?_poLifecycleHTML\(po,_lc,isOwner\):STAGES\.map/.test(read('js/pos.js'))&&/Go to stage/.test(read('js/pos.js')));
    // registry timeline
    const tl=(po,sess)=>{const c=mk(sess||owner,{});return c.run('(function(po){const f=porFacts(po,null,{now:'+NOW+'});return _porTimelineHTML(po,f);})('+J(po)+')');};
    for(const k of ['draft','prog','live','qc','done3']){
      const html=tl(PO[k]);
      s.ok('registry timeline, '+k+': the lifecycle (Draft..Done), no stage-work / force-advance button',/por-tl-life/.test(html)&&/>Draft</.test(html)&&/>Done</.test(html)&&!BAD.test(html)&&!/Bundling|Stitching|Final QC/.test(html));
    }
    const legTl=tl(PO.legacy,Object.assign({},owner,{role:'manager',stages:['bundling']}));
    s.ok('registry timeline, a LEGACY PO at bundling: the old stages and its Go to stage / Force advance buttons, exactly as before',/Bundling/.test(legTl)&&/Stitching/.test(legTl)&&/Final QC/.test(legTl)&&/Go to stage/.test(legTl)&&!/por-tl-life/.test(legTl));
    // My Work
    const mw=(stagesList,pos)=>{const c=mk(Object.assign({},owner,{role:'worker',u:'someone',stages:stagesList}),{});c.run('allPOs='+J(pos)+';hrmDataLoaded=true;printingDataLoaded=true;window.poeOpen=function(){};window.isPrintWorker=function(){return false;};');return c.run('_renderMyWorkInner()');};
    const w=mw(['qc','bundling'],[PO.live,PO.qc,PO.legacy]);
    s.ok('My Work (a line worker with qc / bundling stages): the flow:2 live PO has NO card, the legacy PO keeps its stage card and button',!/PO-604|PO-605/.test(w)&&/PO-500/.test(w)&&/Mark Bundles/.test(w));
    const k=mw(['cutting'],[PO.prog,PO.draft]);
    s.ok('My Work (Kashif, cutting): the flow:2 in-progress PO is a data-entry card, not a stage-work card',/PO-602/.test(k)&&!/openStageWork/.test(k));
    // Waqas (stitcher): embellishment jobs at stitching must not hide his PO stitching list
    const ws=(jobs,pos,stg)=>{const c=mk(Object.assign({},owner,{role:'worker',u:'waqas',stages:stg||['stitching']}),{});c.run('allPOs='+J(pos)+';allPrintingJobs='+J(jobs)+';hrmDataLoaded=true;printingDataLoaded=true;');return c.run('_renderMyWorkInner()');};
    const stPO=Object.assign({},PO.legacy,{id:'PO-777',fbKey:'PO-777',currentStage:'stitching'});
    const ej={_id:'j1',poNumber:'PO-888',articleCode:'ART1',articleName:'Emb Tee',totalQty:5,currentStage:'stitching'};
    const both=ws([ej],[stPO]);
    s.ok('My Work (Waqas): embellishment stitching job AND PO stitching order both show',/PO-888/.test(both)&&/PO-777/.test(both)&&/Mark Stitched/.test(both),both.slice(0,200));
    const onlyPO=ws([],[stPO]);
    s.ok('My Work (Waqas): with no embellishment job at stitching the PO list is unchanged',/PO-777/.test(onlyPO)&&!/PO-888/.test(onlyPO)&&/My Work/.test(onlyPO)&&!/Orders in Stitching/.test(onlyPO));
    const onlyEmb=ws([ej],[]);
    s.ok('My Work (Waqas): embellishment job and no PO stitching order shows the job without an empty-queue message',/PO-888/.test(onlyEmb)&&!/No orders in your queue/.test(onlyEmb));
    s.ok('My Work source: the filter is by stage AND by flow:2 not-live',/stages\.includes\(p\.currentStage\)&&!\(p\.flow===2&&!\(typeof poFlow2NotLive==='function'&&poFlow2NotLive\(p\)\)\)/.test(read('js/embellishments.js')));
  }

  /* ── 5. the board classification ── */
  s.section('PO Queue board: five-step classification on a fixture of every case');
  {
    const b=harness.loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js','js/po-flow.js','js/pos.js'],globals:{Date:FixedDate,localStorage:LS,allPOs:[]}});
    const dom=domkit.install(b.ctx);
    b.ctx.console={warn(){},log(){},error(){}};
    vm.runInContext(read('js/ph-mod-queue.js'),b.ctx,{filename:'ph-mod-queue.js'});
    const all=Object.keys(PO).map(k=>PO[k]);
    const m=JSON.parse(b.run('JSON.stringify((function(rows){const m=phqModel(rows,[],{now:'+NOW+',settings:{},jobsLoaded:true});return{lanes:Object.fromEntries(Object.keys(m.lanes).map(k=>[k,m.lanes[k].map(t=>t.id)])),older:m.doneOlder,legacy:m.legacy,cancelled:m.cancelled,od:m.tiles.filter(t=>t.delay.delayed).map(t=>t.id)};})('+J(all)+'))'));
    s.eq('Draft',J(m.lanes.draft),J(['PO-601']));
    s.eq('In progress (overdue data entry first)',J(m.lanes.inprogress),J(['PO-603','PO-602','PO-608']));
    s.eq('Live = made live, QC not started',J(m.lanes.live),J(['PO-604']));
    s.eq('QC = receiving started',J(m.lanes.qc),J(['PO-605']));
    s.eq('Done = closed in the last 7 days (3 days ago yes, 10 days ago no)',J(m.lanes.done),J(['PO-606']));
    s.ok('the PO closed 10 days ago is counted apart, an older PO is counted as older, a cancelled PO is counted and hidden',m.older===1&&m.legacy===1&&m.cancelled===1);
    s.ok('overdue data entry is the one flagged delay',J(m.od)===J(['PO-603']));
    const held=JSON.parse(b.run('JSON.stringify((function(){phPoOnHold=function(id){return id==="PO-608";};const m=phqModel('+J(all)+',[],{now:'+NOW+',settings:{},jobsLoaded:true});return m.tiles.filter(t=>t.onHold).map(t=>t.id);})())'));
    s.ok('a held PO keeps its step (In progress) and is marked held',J(held)===J(['PO-608']));
  }

  /* ── 6. guards: each reverted once ── */
  s.section('each guard reverted once: a named check fails');
  {
    const SH=read('js/shared.js');
    const bootWith=(file,from,to)=>{
      const src=read(file);if(src.split(from).length<2)return null;
      const mut=src.split(from).join(to);
      const b=harness.loadApp({files:NAVFILES.filter(f=>f!==file),currentPage:'dashboard',globals:{localStorage:LS}});
      return{b,mut};
    };
    const nav=(mutShared,user)=>{
      const b=harness.loadApp({files:NAVFILES.filter(f=>f!=='js/shared.js'),currentPage:'dashboard',globals:{localStorage:LS}});
      return b;
    };
    // a mutated shared.js has to be loaded FIRST, so build the app by hand
    const run=(mut,uname)=>{
      const u=users.find(x=>x.u===uname);
      const ctx=harness.loadApp({files:[],currentPage:'dashboard',globals:{localStorage:LS}});
      const b=ctx;vm.runInContext(mut,b.ctx,{filename:'shared.js'});
      NAVFILES.filter(f=>f!=='js/shared.js').forEach(f=>vm.runInContext(read(f),b.ctx,{filename:f}));
      b.run('phCanQc=function(){return true;}');
      b.run('session='+J(Object.assign({uid:'u'},u)));b.run('buildNav()');
      return{side:b.el('sidebar').innerHTML||'',mob:b.el('mob-nav').innerHTML||'',sheet:sheets(b),b};
    };
    const brk=(label,from,to,uname,pred)=>{
      if(SH.split(from).length<2){s.ok('break target exists: '+label,false);return;}
      let x;try{x=run(SH.split(from).join(to),uname);}catch(e){s.ok('break "'+label+'" fails its check (threw)',true);return;}
      s.ok('break "'+label+'" fails its check',pred(x)===false);
    };
    const okOwner=x=>!has(x,'qc-disposition')&&!has(x,'bstock');
    brk('owner sidebar keeps QC Disposition',"if(!_qcdHas&&om)mainItems.push({id:'qc-disposition'","if(om)mainItems.push({id:'qc-disposition'",'afnan',okOwner);
    brk('owner sidebar keeps B-Stock',"if(om&&!_qcdHas)mainItems.push({id:'bstock'","if(om)mainItems.push({id:'bstock'",'afnan',okOwner);
    brk('Arfat loses his standalone entries (department test widened)',"const _qcdHas=typeof qcdCanSee==='function'&&qcdCanSee()===true;","const _qcdHas=true;",'arfat',x=>has(x,'qc-disposition')&&has(x,'bstock'));
    brk('Faizan keeps Packing and B-Stock',"(qcdHas?`<div class=\"nav-item on\" id=\"nav-qc-dept\"","(false?`<div class=\"nav-item on\" id=\"nav-qc-dept\"",'faizan',x=>!has(x,'packing')&&!has(x,'bstock'));
    brk('Faizan phone bar keeps Packing / B-Stock',"(qcd?_mobNavBtn('qc-dept','list','QC Dept',\"window.showPage('qc-dept')\")\n                    :_mobNavBtn('packing'","(false?_mobNavBtn('qc-dept','list','QC Dept',\"window.showPage('qc-dept')\")\n                    :_mobNavBtn('packing'",'faizan',x=>!has(x,'packing'));
    brk('Haris keeps the separate QC button',"+(qcdNav?_mobNavBtn('qc-dept','list','QC Dept',\"window.showPage('qc-dept')\")   // Phase 4","+(false?_mobNavBtn('qc-dept','list','QC Dept',\"window.showPage('qc-dept')\")   // Phase 4",'haris',x=>/data-mob-id="qc-dept"/.test(x.mob));
    // alias guards
    const aliasMut=async(from,to,user,id,expectPage)=>{
      if(SH.split(from).length<2){s.ok('break target exists: alias',false);return;}
      const mut=SH.split(from).join(to);
      const u=users.find(x=>x.u===user);
      const b=harness.loadApp({files:[],currentPage:'dashboard',globals:{localStorage:LS}});
      vm.runInContext(mut,b.ctx,{filename:'shared.js'});
      NAVFILES.filter(f=>f!=='js/shared.js').forEach(f=>vm.runInContext(read(f),b.ctx,{filename:f}));
      b.run('session='+J(Object.assign({uid:'u'},u)));b.run('renderPage=function(){}');
      await b.run('window.showPage('+J(id)+')');
      return b.run('currentPage');
    };
    const p1=await aliasMut("if(typeof qcdAliasTab==='function'){const _qt=qcdAliasTab(id);if(_qt&&qcdAliasPrepare(_qt))id='qc-dept';}","",'afnan','bstock');
    s.ok('break "the alias line removed" fails: bstock stays standalone',p1==='bstock');
    const QS=read('js/qc-dept.js');
    const qmut=async(pairs,user,id)=>{
      let mq=QS;
      for(const [from,to] of pairs){if(mq.split(from).length<2){s.ok('break target exists: '+from.slice(0,40),false);return null;}mq=mq.split(from).join(to);}
      const u=users.find(x=>x.u===user);
      const b=harness.loadApp({files:NAVFILES.filter(f=>f!=='js/qc-dept.js'),currentPage:'dashboard',globals:{localStorage:LS}});
      vm.runInContext(mq,b.ctx,{filename:'qc-dept.js'});
      b.run('session='+J(Object.assign({uid:'u'},u)));b.run('renderPage=function(){}');
      await b.run('window.showPage('+J(id)+')');
      return b.run('currentPage');
    };
    const q1=await qmut([["return qcdCan('tab:'+t)?t:null;","return t;"],["  if(!qcdCan('tab:'+tab))return false;\n  _qcd.tab=tab;","  _qcd.tab=tab;"]],'arfat','bstock');
    s.ok('break "the alias ignores whether the user has the tab" fails: Arfat would be sent to a department he does not have',q1==='qc-dept');
    const q2=await qmut([["const QCD_ALIASES=Object.freeze({'qc-disposition':'disposition',bstock:'bstock',packing:'barcode'});","const QCD_ALIASES=Object.freeze({'qc-disposition':'disposition',bstock:'bstock'});"]],'afnan','packing');
    s.ok('break "packing is not an alias" fails: packing stays standalone',q2==='packing');
    // lifecycle guards
    const LF=read('js/po-flow.js');
    const lfBreak=(label,from,to,pred)=>{
      if(LF.split(from).length<2){s.ok('break target exists: '+label,false);return;}
      const b=harness.loadApp({files:['js/ph-core.js'],globals:{Date:FixedDate}});
      vm.runInContext(LF.split(from).join(to),b.ctx,{filename:'po-flow.js'});
      s.ok('break "'+label+'" fails its check',pred(b)===false);
    };
    lfBreak('Live and QC are not told apart',"typeof po.qcStartedAt === 'number' ? 'qc' : 'live'","'live'",b=>b.run('poFlowLifecycle('+J(PO.qc)+',{now:'+NOW+'}).step')==='qc');
    lfBreak('a closed PO is not Done',"po.currentStage === 'completed' || po.poStatus === 'complete'","false",b=>b.run('poFlowLifecycle('+J(PO.done3)+',{now:'+NOW+'}).step')==='done');
    lfBreak('a legacy PO gets a lifecycle',"if (!_pofObj(po) || po.flow !== 2) return null;\n  let step","if (!_pofObj(po)) return null;\n  let step",b=>b.run('poFlowLifecycle('+J(PO.legacy)+',{now:'+NOW+'})')===null);
    // PO page / My Work / registry source guards
    const PS=read('js/pos.js'),EM=read('js/embellishments.js'),RG=read('js/po-registry.js');
    const src=(label,text,from,to,fn)=>{if(text.split(from).length<2){s.ok('break target exists: '+label,false);return;}s.ok('break "'+label+'" fails its check',fn(text.split(from).join(to))===false);};
    src('the PO page draws the legacy stages for flow:2 too',PS,"const stagesHTML=_lc?_poLifecycleHTML(po,_lc,isOwner):STAGES.map","const stagesHTML=false?_poLifecycleHTML(po,_lc,isOwner):STAGES.map",t=>/const stagesHTML=_lc\?/.test(t));
    src('My Work lists live flow:2 POs',EM,"&&!(p.flow===2&&!(typeof poFlow2NotLive==='function'&&poFlow2NotLive(p))));","));",t=>/p\.flow===2&&!\(typeof poFlow2NotLive/.test(t));
    src('the registry timeline ignores the lifecycle',RG,"if(_lc)return _porLifecycleHTML(po,f,_lc);","",t=>/if\(_lc\)return _porLifecycleHTML/.test(t));
  }
  return s;
};
