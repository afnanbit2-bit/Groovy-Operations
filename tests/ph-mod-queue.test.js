/* Production Ops ▸ PO Queue (QC Department phase 4, 16 Dec 2026): js/ph-mod-queue.js, the five-step lifecycle board.

   Drives the REAL js/ph-core.js, ph-data.js, ph-write.js, ph-i18n.js, po-flow.js, pos.js and ph-ui.js over tests/ph-dom.js and an in-memory
   Firestore with transaction semantics that records every write. The fixture is NEW-STYLE (flow:2) POs only (Production Ops monitors those):
     · the model: Draft / In progress / Live / QC / Done; Done keeps the last 7 days and counts older closes apart; a stage nobody recognises
       has its own column; cancelled is hidden and counted; season stored vs guessed; the plan from po_cut_jobs; the step facts
     · the filters, the repaint of the board alone, the 40-tile cap
     · honesty: a failed pos read prints an error and NO tile; a failed refresh keeps the old tiles and says so; failed plans / masters read "not loaded"
     · the ONE write: Plan -> phSaveCutJob only (offered on In progress tiles); a stale revision is refused; every recorded write path is checked
     · the owner's force-advance is GONE (no button, no function); the audiences (managers: full board; Kashif: read-only)
     · XSS: stored text only ever reaches textContent
   Each "break" mutates the source and requires the named check to FAIL. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const domkit=require('./ph-dom');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC=read('js/ph-mod-queue.js');
const CSS=read('css/main.css');
const J=JSON.stringify;
const NOW=Date.UTC(2026,9,12,5,0,0);          // 12 Oct 2026, 10:00 PKT
const DAY=86400000;
class FixedDate extends Date{
  constructor(...a){if(a.length===0)super(NOW);else super(...a);}
  static now(){return NOW;}
}
const USERS={
  afnan:{uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'},
  ammar:{uid:'u-ammar',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op'},
  mustafa:{uid:'u-mustafa',u:'mustafa',name:'Mustafa',role:'manager',email:'mustafa@groovy.op'},
  uzaib:{uid:'u-uzaib',u:'uzaib',name:'Uzaib',role:'viewer',email:'uzaib@groovy.op'},
  arfat:{uid:'u-arfat',u:'arfat',name:'Arfat',role:'manager',email:'arfat@groovy.op'},
  raees:{uid:'u-raees',u:'raees',name:'Raees',role:'store',email:'raees@groovy.op'}
};
const STAGES=['cutting','bundling','stitching','printing','washing','qc'];
const FSTAGES=['cutting','bundling','stitching','printing','washing','qc'];
function po(id,o){
  const stages={};FSTAGES.forEach(k=>{stages[k]={done:false,doneAt:null,doneBy:null,dueDate:'',notes:''};});
  return Object.assign({id:id,flow:2,name:'Effortless Tee',code:'GST073',qty:300,sizes:{S:100,M:200},poStatus:'in_production',currentStage:'cutting',
    stages:stages,ts:NOW-30*DAY,createdAt:'2026-09-12',entryStartedAt:NOW-1*DAY,releasedAt:NOW-1*DAY},o||{});
}
function livePO(id,o){
  const o2=po(id,Object.assign({currentStage:'qc',cutAt:NOW-4*DAY,liveAt:NOW-4*DAY,cutQty:{S:100,M:195}},o||{}));
  o2.stages.cutting={done:true,doneAt:new Date(NOW-4*DAY).toISOString(),doneBy:'Uzaib'};
  return o2;
}
function fixture(){
  const done3=livePO('PO-106',{code:'GST100',name:'Closed Recently',poStatus:'complete',currentStage:'completed',qcStartedAt:NOW-6*DAY,ts:NOW-20*DAY});
  done3.stages.qc={done:true,doneAt:new Date(NOW-3*DAY).toISOString(),doneBy:'Faizan'};
  const done10=livePO('PO-108',{code:'GST102',name:'Closed Long Ago',poStatus:'complete',currentStage:'completed',qcStartedAt:NOW-14*DAY,ts:NOW-40*DAY});
  done10.stages.qc={done:true,doneAt:new Date(NOW-10*DAY).toISOString(),doneBy:'Faizan'};
  return{
    'pos/PO-101':po('PO-101',{code:'GST073',name:'Effortless Tee',poStatus:'reserved',currentStage:undefined,entryStartedAt:undefined,releasedAt:undefined,ts:NOW-2*DAY}),
    'pos/PO-102':po('PO-102',{code:'GD007',name:'Live In Pants',qty:200,season:'summer',seasonYear:2026,ts:NOW-20*DAY,cutEntry:{rev:1,rolls:[{rollCode:'R1'}],sizes:{S:100,M:100}}}),
    'pos/PO-103':po('PO-103',{code:'GHW001',name:'Winter Hoodie',qty:6000,season:'winter',seasonYear:2026,ts:NOW-10*DAY,entryStartedAt:NOW-10*DAY}),
    'pos/PO-104':livePO('PO-104',{code:'GST073',name:'Effortless Tee Live',ts:NOW-25*DAY}),
    'pos/PO-105':livePO('PO-105',{code:'GD009',name:'Baggy Denim',qcStartedAt:NOW-2*DAY,ts:NOW-40*DAY}),
    'pos/PO-106':done3,
    'pos/PO-107':po('PO-107',{code:'GST101',name:'Cancelled Tee',poStatus:'cancelled',currentStage:null,ts:NOW-50*DAY}),
    'pos/PO-108':done10,
    'pos/PO-109':po('PO-109',{code:'GX<b>1',name:'<img src=x onerror=alert(1)>',qty:50,ts:NOW-1*DAY}),
    'pos/PO-110':po('PO-110',{code:'GZZ',name:'Odd Stage',currentStage:'zzz',ts:NOW-60*DAY}),
    'pos/PO-111':po('PO-111',{code:'GST200',name:'Unplanned Tee',qty:80,ts:NOW-5*DAY}),
    'pos/PO-112':livePO('PO-112',{code:'GST103',name:'Closed Undated',poStatus:'complete',currentStage:'completed',qcStartedAt:NOW-14*DAY,ts:NOW-41*DAY}),
    'pos/PO-099':{id:'PO-099',name:'Old legacy',code:'GLG1',qty:10,poStatus:'in_production',currentStage:'cutting',ts:NOW-90*DAY},
    'po_cut_jobs/PO-102':{poId:'PO-102',status:'open',rev:1,plannedCutDate:'2026-10-09',masterId:'CM-001',masterName:'Hassan',createdAt:NOW-3*DAY,createdBy:'afnan',updatedAt:NOW-3*DAY,updatedBy:'afnan'},
    'po_cut_jobs/PO-103':{poId:'PO-103',status:'open',rev:3,plannedCutDate:'2026-10-20',masterId:'CM-002',masterName:'Alam',createdAt:NOW-3*DAY,createdBy:'afnan',updatedAt:NOW-1*DAY,updatedBy:'afnan'},
    'cutting_masters/CM-001':{id:'CM-001',name:'Hassan',nameKey:'hassan',kind:'inhouse',active:true},
    'cutting_masters/CM-002':{id:'CM-002',name:'Alam',nameKey:'alam',kind:'inhouse',active:true},
    'cutting_masters/CM-003':{id:'CM-003',name:'Retired Master',nameKey:'retired master',kind:'inhouse',active:false},
    'ph_settings/main':{dailyCapacity:400}
  };
}

/* ── an in-memory Firestore with transaction semantics, recording every write ── */
function makeStore(seed,o){
  o=o||{};
  const docs=new Map(),clone=x=>x===undefined?x:JSON.parse(JSON.stringify(x));
  Object.keys(seed).forEach(p=>{if(seed[p]!==undefined)docs.set(p,clone(seed[p]));});
  const log={reads:{},writes:[],tx:0,plain:0};
  const setPath=(obj,p,val)=>{const ks=p.split('.');let t=obj;for(let i=0;i<ks.length-1;i++){if(typeof t[ks[i]]!=='object'||t[ks[i]]===null)t[ks[i]]={};t=t[ks[i]];}t[ks[ks.length-1]]=val;};
  const snap=p=>({id:p.split('/').pop(),exists:()=>docs.has(p),data:()=>clone(docs.get(p)),metadata:{fromCache:false}});
  const colOf=p=>p.split('/').slice(0,-1).join('/');
  const api={
    db:{},
    doc:(db,...s)=>({path:s.join('/'),id:s[s.length-1]}),
    collection:(db,...s)=>({path:s.join('/')}),
    query:(c)=>({path:c.path}),orderBy:()=>({}),limit:()=>({}),where:()=>({}),
    getDoc:async r=>{log.reads[r.path]=(log.reads[r.path]||0)+1;return snap(r.path);},
    getDocs:async q=>{
      log.reads[q.path]=(log.reads[q.path]||0)+1;
      if(log.reads[q.path]>60)return new Promise(()=>{});     // a runaway read loop (a broken build) is cut off here instead of hanging the suite
      if(o.gate&&o.gate[q.path])await o.gate[q.path].p;
      if(o.fail&&o.fail[q.path]){const f=o.fail[q.path];if(f.times===undefined||f.times>0){if(f.times!==undefined)f.times--;throw f.err();}}
      const rows=[...docs.keys()].filter(p=>colOf(p)===q.path).sort();
      return{docs:rows.map(snap),metadata:{fromCache:false}};
    },
    setDoc:async(r,d)=>{log.plain++;log.writes.push({op:'set',path:r.path,tx:0,data:clone(d)});docs.set(r.path,clone(d));},
    updateDoc:async(r,d)=>{log.plain++;log.writes.push({op:'update',path:r.path,tx:0,data:clone(d)});},
    addDoc:async(c,d)=>{log.plain++;log.writes.push({op:'add',path:c.path,tx:0});return{id:'x'};},
    deleteDoc:async r=>{log.plain++;log.writes.push({op:'delete',path:r.path,tx:0});docs.delete(r.path);},
    writeBatch:()=>{const ops=[];return{set(r,d){ops.push({op:'set',path:r.path});return this;},update(r,d){ops.push({op:'update',path:r.path});return this;},delete(r){ops.push({op:'delete',path:r.path});return this;},async commit(){log.tx++;ops.forEach(x=>log.writes.push(Object.assign({tx:log.tx},x)));}};},
    runTransaction:async(db,fn)=>{
      const id=++log.tx,buf=[];
      const tx={
        get:async r=>snap(r.path),
        set:(r,d)=>{buf.push({op:'set',path:r.path,data:clone(d)});return tx;},
        update:(r,d)=>{if(!docs.has(r.path))throw new Error('No document to update: '+r.path);buf.push({op:'update',path:r.path,data:clone(d)});return tx;},
        delete:r=>{buf.push({op:'delete',path:r.path});return tx;}
      };
      const res=await fn(tx);
      buf.forEach(b=>{
        log.writes.push({op:b.op,path:b.path,tx:id,data:b.data});
        if(b.op==='set')docs.set(b.path,b.data);
        else if(b.op==='update'){const cur=clone(docs.get(b.path));Object.keys(b.data).forEach(k=>setPath(cur,k,b.data[k]));docs.set(b.path,cur);}
        else docs.delete(b.path);
      });
      return res;
    }
  };
  return{docs,log,api,get:p=>clone(docs.get(p)),put:(p,v)=>docs.set(p,clone(v))};
}
const settle=(ms)=>new Promise(r=>setTimeout(r,ms||25));
const PERM=()=>Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});

/* ── one signed-in device ── */
function load(src,opts){
  opts=opts||{};
  const st=makeStore(opts.seed||fixture(),{fail:opts.fail,gate:opts.gate});
  const shown=[];
  const detail={calls:0};
  const globals=Object.assign({},st.api,{
    Date:FixedDate,currentPage:'dashboard',
    allPOs:[],allPasses:[],allReturns:[],allFabricIn:[],allGPEditRequests:[],allFabricMovements:[],allFabricInventory:[],currentBundles:[],viewingPO:null,
    localStorage:{getItem:()=>null,setItem(){},removeItem(){}},
    history:{replaceState(){},pushState(){}},
    auth:{currentUser:{getIdToken:async()=>{}}},
    confirm:opts.confirm||undefined
  },opts.globals||{});
  if(globals.confirm===undefined)delete globals.confirm;
  const files=['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js','js/po-flow.js','js/pos.js'];
  const a=harness.loadApp({files:files,session:opts.session===undefined?USERS.afnan:opts.session,globals:globals});
  const ctx=a.ctx;if(typeof ctx.phI18nSetLang==='function')ctx.phI18nSetLang('en');
  // what loadData left in the app's own PO list
  if(!opts.noAllPOs)ctx.allPOs=[...st.docs.keys()].filter(k=>/^pos\/[^/]+$/.test(k)).map(k=>Object.assign({},st.get(k),{fbKey:k.slice(4)}));
  const dom=domkit.install(ctx);
  // spy on renderDetailPage (pos.js defined the real one): the board must hold it off while ownerAdvance runs
  ctx.renderDetailPage=function(){detail.calls++;};
  detail.stub=ctx.renderDetailPage;
  ctx.window.showPage=function(id){
    shown.push(id);
    if(id==='dashboard'&&opts.noNav)return Promise.resolve();
    ctx.currentPage=id;
    if(id==='prod-ops')ctx.phRenderPage(id);
    return Promise.resolve();
  };
  ctx.window.startApp=async function(){};
  ctx.console={warn(){},log(){},error(){}};
  vm.runInContext(read('js/ph-ui.js'),ctx,{filename:'ph-ui.js'});
  vm.runInContext(src,ctx,{filename:'ph-mod-queue.js'});
  const T={a,ctx,dom,st,log:st.log,shown,detail,
    R:c=>a.run(c),
    as(u){ctx.session=u;},
    panel:()=>dom.find('ph-panel'),
    text:n=>n?n.textContent:'',
    html:n=>n?domkit.toHtml(n):'',
    q:(root,pred)=>dom.all(root||dom.main,pred),
    byClass:(c,root)=>dom.byClass(root||dom.main,c),
    tile:id=>dom.all(dom.main,n=>/\bphq-tile\b/.test(n.className)&&n.getAttribute('data-po')===id)[0]||null,
    tiles:()=>dom.all(dom.main,n=>/\bphq-tile\b/.test(n.className)),
    btn:(root,re)=>dom.all(root,n=>n.tagName==='BUTTON'&&re.test(n.textContent))[0]||null,
    lane:id=>dom.all(dom.main,n=>hc(n,'phq-lane')&&n.getAttribute('data-lane')===id)[0]||null,
    show:async(tab,sub)=>{
      ctx.currentPage='dashboard';
      if(tab)ctx.phGoTab&&vm.runInContext('_phUiTab='+J(tab),ctx);
      await ctx.window.showPage('prod-ops');
      await settle(40);
    },
    tab:async(sub)=>{if(sub)vm.runInContext('_phqSub='+J(sub),ctx);vm.runInContext('_phUiTab="queue";_phUiPaintPanel()',ctx);await settle(40);},
    paths:()=>st.log.writes.map(w=>w.path)
  };
  return T;
}
async function open(user,opts,sub){
  const s0=opts&&opts.src||SRC;
  const T=load(s0,Object.assign({session:USERS[user]},opts||{}));
  await T.show('queue');
  if(sub)T.R('_phqSub='+J(sub));
  T.R('_phUiTab="queue"');T.R('_phUiPaintPanel()');
  await settle(60);
  return T;
}
const hc=(n,c)=>String(n.className||'').split(/\s+/).indexOf(c)>=0;
const ev=(extra)=>Object.assign({currentTarget:null,preventDefault(){}},extra||{});

async function checks(src){
  const o={};
  const writesOnly=(T,res)=>T.paths().every(p=>res.some(r=>r.test(p)));
  const PLAN_PATHS=[/^po_cut_jobs\/PO-\d+$/,/^pos\/PO-\d+\/history\/[0-9]{13}-[A-Za-z0-9]{4}$/];
  const dlgs=T=>T.dom.all(T.dom.body,n=>n.getAttribute('role')==='dialog');
  const MODEL='(()=>{const m=phqModel(_phqPos.rows,phGet("jobs").rows,{settings:phSettingsNow(),now:'+NOW+'});';

  /* ═══ the model (pure) ═══ */
  {
    const T=await open('afnan',{src});
    const m=JSON.parse(T.R(MODEL+'return JSON.stringify({lanes:Object.fromEntries(Object.keys(m.lanes).map(k=>[k,m.lanes[k].map(t=>t.id)])),cancelled:m.cancelled,legacy:m.legacy,doneOlder:m.doneOlder,tiles:m.tiles.map(t=>({id:t.id,step:t.step,units:t.units,basis:t.unitsBasis,afloat:t.afloat,season:t.season,plan:t.plan,delay:t.delay,facts:t.facts,entry:t.entry}))});})()'));
    const tile=id=>m.tiles.filter(t=>t.id===id)[0]||{};
    o['model: the five steps hold the new-style POs (In progress: overdue data entry first, then plan day, then oldest)']=J(m.lanes.draft)===J(['PO-101'])&&J(m.lanes.inprogress)===J(['PO-103','PO-102','PO-111','PO-109'])&&J(m.lanes.live)===J(['PO-104'])&&J(m.lanes.qc)===J(['PO-105']);
    o['model: Done is the last 7 days only; a PO closed 10 days ago, or closed with no recorded time, is counted apart, never drawn']=J(m.lanes.done)===J(['PO-106'])&&m.doneOlder===2&&m.tiles.every(t=>t.id!=='PO-108');
    o['model: a stage nobody recognises has its own column (never counted as a step)']=J(m.lanes.unknown)===J(['PO-110']);
    o['model: a cancelled PO has no tile and is counted; an older (not flow:2) PO is neither a tile nor counted as one']=m.cancelled===1&&m.legacy===1&&m.tiles.every(t=>t.id!=='PO-107'&&t.id!=='PO-099')&&m.tiles.length===9;
    o['model: Live means made live with QC not started; QC means qcStartedAt is set']=tile('PO-104').step==='live'&&tile('PO-105').step==='qc';
    o['model: afloat marks only POs still in data entry']=tile('PO-102').afloat===true&&tile('PO-104').afloat===false&&tile('PO-101').afloat===false;
    o['model: quantity is the ordered qty before the cut and the ACTUAL cut once it is cut']=tile('PO-102').units===200&&tile('PO-102').basis==='ordered'&&tile('PO-104').units===295&&tile('PO-104').basis==='cut';
    o['model: a season stored on the PO wins and is not a guess']=tile('PO-103').season.key==='winter-2026'&&tile('PO-103').season.guess===false;
    o['model: a season with nothing stored is GUESSED from the dates and flagged']=tile('PO-111').season.guess===true&&/^(summer|winter)-\d{4}$/.test(tile('PO-111').season.key||'');
    o['model: the plan comes from po_cut_jobs (day and master)']=tile('PO-102').plan.day==='2026-10-09'&&tile('PO-102').plan.masterName==='Hassan'&&tile('PO-111').plan.exists===false;
    o['facts: Draft shows its age, In progress what is entered, Live how long it waits for QC, QC since when, Done when it closed']=
      J(tile('PO-101').facts.map(f=>f.key))===J(['queue.f_draft_age'])&&J(tile('PO-102').facts.map(f=>f.key))===J(['queue.f_rolls_held','queue.f_sizes_entered'])
      &&J(tile('PO-104').facts.map(f=>f.key))===J(['queue.f_waiting_qc'])&&J(tile('PO-105').facts.map(f=>f.key))===J(['queue.f_qc_since'])&&J(tile('PO-106').facts.map(f=>f.key))===J(['queue.f_closed']);
    o['delay: data entry past its 48 hours is the one delay (a flag), nothing else is invented']=tile('PO-103').delay.delayed===true&&tile('PO-103').entry.overdue===true&&tile('PO-102').delay.delayed===false&&tile('PO-104').delay.delayed===false;
    const F=f=>T.R(MODEL+'return JSON.stringify(phqFilterTiles(m.tiles,'+J(f)+').map(t=>t.id));})()');
    o['filter: season winter-2026 keeps the stored-winter PO and drops the others']=(()=>{const r=JSON.parse(F({season:'winter-2026'}));return r.indexOf('PO-103')>=0&&r.indexOf('PO-102')<0;})();
    o['filter: master Hassan (by its registry key) keeps his tiles; Unassigned keeps the rest']=F({master:'hassan'})===J(['PO-102'])&&JSON.parse(F({master:'__none'})).indexOf('PO-102')<0&&JSON.parse(F({master:'__none'})).indexOf('PO-111')>=0;
    o['filter: article search matches code or name, case-insensitively, and the PO number']=F({q:'LIVE in'})===J(['PO-102'])&&F({q:'gd009'})===J(['PO-105'])&&F({q:'po-104'})===J(['PO-104']);
    o['filter: delayed only keeps the flagged tiles']=F({delayed:true})===J(['PO-103']);
    o['filter: filters combine (AND)']=F({delayed:true,master:'alam'})===J(['PO-103'])&&F({delayed:true,q:'zzz'})===J([]);
  }

  /* ═══ drawing: the manager's board ═══ */
  {
    const T=await open('afnan',{src});
    const board=T.byClass('phq-board')[0];
    const lanes=T.q(board,n=>hc(n,'phq-lane')).map(n=>n.getAttribute('data-lane')).join();
    o['board: five columns in lifecycle order (Draft, In progress, Live, QC, Done) plus the unrecognised-stage column that exists because one PO is odd']=lanes==='draft,inprogress,live,qc,done,unknown';
    o['board: no legacy stage lane, no reserved / completed side lane, no later-stage line']=!T.lane('cutting')&&!T.lane('bundling')&&!T.lane('reserved')&&!T.lane('completed')&&!T.byClass('phq-side').length&&!T.byClass('phq-later').some(n=>n.getAttribute('data-later')!==null);
    o['board: each column header is numbered, says what it holds and carries its count']=(()=>{const h=T.q(T.lane('live'),n=>hc(n,'phq-lane-head'))[0];return /3/.test(T.text(h))&&/Live/.test(T.text(h))&&/Made live, QC not started/.test(T.text(h))&&T.text(T.q(h,n=>hc(n,'phq-lane-count'))[0])==='1';})();
    o['board: Done says last 7 days, and one line says how many older closes are not shown']=/last 7 days/.test(T.text(T.lane('done')))&&/2 POs closed more than 7 days ago are not shown here/.test(T.text(T.panel()));
    o['board: the PO closed 10 days ago and the older PO are nowhere on screen']=!T.tile('PO-108')&&!T.tile('PO-112')&&!T.tile('PO-099')&&!T.tile('PO-107');
    const t101=T.tile('PO-101'),t102=T.tile('PO-102'),t103=T.tile('PO-103'),t104=T.tile('PO-104'),t105=T.tile('PO-105'),t106=T.tile('PO-106');
    o['tile: article code, name, quantity, season chip; Afloat only while in data entry']=/GD007/.test(T.text(t102))&&/Live In Pants/.test(T.text(t102))&&/200 pcs/.test(T.text(t102))&&/Afloat/.test(T.text(t102))&&!/Afloat/.test(T.text(t104))&&T.byClass('phq-season',t102).length===1;
    o['tile: a guessed season is marked with ~ and a title that says so']=/^~ /.test(T.text(T.byClass('phq-season',T.tile('PO-111'))[0]))&&/Guessed/.test(T.byClass('phq-season',T.tile('PO-111'))[0].getAttribute('title'))&&!/^~/.test(T.text(T.byClass('phq-season',t103)[0]));
    o['tile: planned day and master from the job; an unplanned In progress PO says "Not planned"; a Live tile shows no plan line']=/Cut 9 Oct · Hassan/.test(T.text(t102))&&/Not planned/.test(T.text(T.tile('PO-111')))&&!/Not planned/.test(T.text(t104));
    o['tile: step facts in words: Draft 2 d, Rolls held, Sizes entered, Waiting QC 4 d, In QC since 10 Oct, Closed 9 Oct']=/Draft 2 d/.test(T.text(t101))&&/Rolls held/.test(T.text(t102))&&/Sizes entered/.test(T.text(t102))&&/Waiting QC 4 d/.test(T.text(t104))&&/In QC since 10 Oct/.test(T.text(t105))&&/Closed 9 Oct/.test(T.text(t106));
    o['tile: overdue data entry is a word with a glyph, and the tile edge class repeats it']=/▲ Overdue/.test(T.text(t103))&&/phq-lvl-overdue/.test(t103.className);
    o['strip: afloat, in production and cancelled-hidden are stated']=(()=>{const s=T.text(T.byClass('phq-strip')[0]);return /Cancelled 1 \(hidden\)/.test(s);})();
    o['legacy: the honest line says one older PO is not monitored']=/1 older PO/.test(T.text(T.panel()))||/older POs? (is|are) not monitored/.test(T.text(T.panel()));
    const hostile=T.tile('PO-109');
    o['XSS: a hostile article name reaches the page only as escaped text (no element made from it)']=/<img src=x/.test(T.text(hostile))&&T.q(hostile,n=>n.tagName==='IMG'||n.tagName==='B').length===0&&!/<img src=x/.test(T.html(hostile).replace(/&lt;img src=x[^&]*&gt;/g,''));
    const input=T.byClass('phq-f-q')[0];
    input.value='live';T.dom.dispatch(input,'input');
    o['filters: typing in the search repaints the board only (the input node is the same one)']=T.byClass('phq-f-q')[0]===input&&T.tiles().map(n=>n.getAttribute('data-po')).sort().join()==='PO-102,PO-104'&&/2 of 9 POs/.test(T.text(T.dom.find('phq-count')));
    o['filters: a column with matches hidden says "No POs match the filters."']=/No POs match the filters/.test(T.text(T.lane('qc')));
    input.value='';T.dom.dispatch(input,'input');
    const dl=T.byClass('phq-f-delayed')[0];dl.checked=true;T.dom.dispatch(dl,'change');
    o['filters: Delayed only shows only the flagged tiles']=T.tiles().map(n=>n.getAttribute('data-po')).join()==='PO-103';
    dl.checked=false;T.dom.dispatch(dl,'change');
    const ms=T.byClass('phq-f-master')[0];ms.value='alam';T.dom.dispatch(ms,'change');
    o['filters: the master select filters by master']=T.tiles().map(n=>n.getAttribute('data-po')).join()==='PO-103';
    o['filters: the master list is the registry plus names on plans']=(()=>{const opts=T.q(ms,n=>n.tagName==='OPTION').map(n=>T.text(n));return opts.indexOf('Hassan')>=0&&opts.indexOf('Alam')>=0&&opts.indexOf('Unassigned')>=0&&opts.indexOf('All masters')>=0;})();
    ms.value='';T.dom.dispatch(ms,'change');
    const ss=T.byClass('phq-f-season')[0];ss.value='winter-2026';T.dom.dispatch(ss,'change');
    o['filters: the season select filters by season']=(()=>{const ids=T.tiles().map(n=>n.getAttribute('data-po'));return ids.indexOf('PO-103')>=0&&ids.indexOf('PO-102')<0&&ids.length<9;})();
    ss.value='';T.dom.dispatch(ss,'change');
    o['filters: clearing them brings every tile back']=T.tiles().length===9;
    const big=fixture();for(let i=0;i<60;i++){const id='PO-'+(300+i);big['pos/'+id]=po(id,{code:'GB'+i,ts:NOW-i*3600000});}
    const B=await open('afnan',{src,seed:big});
    o['column cap: 40 tiles are drawn, the rest sit behind a "Show N more" button that reveals them']=(()=>{
      const n0=B.q(B.lane('inprogress'),n=>/\bphq-tile\b/.test(n.className)).length;
      const more=B.btn(B.lane('inprogress'),/Show \d+ more/);
      if(!more)return false;B.dom.click(more);
      return n0===40&&B.q(B.lane('inprogress'),n=>/\bphq-tile\b/.test(n.className)).length===64;})();
  }

  /* ═══ reads and honesty ═══ */
  {
    const g={'pos':(()=>{let open;const p=new Promise(r=>{open=r;});return{p,open};})()};
    const T=load(src,{session:USERS.afnan,gate:g});
    await T.show('queue');vm_set(T,'queue');await settle(40);
    o['loading: while the pos read is out the panel is a skeleton and draws no tile']=T.byClass('ph-skelwrap').length>=1&&T.tiles().length===0;
    g.pos.open();await settle(60);
    o['loading: once it lands the tiles appear']=T.tiles().length===9;
  }
  {
    const f={pos:{err:PERM}};
    const T=await open('afnan',{src,fail:f});
    const reads0=T.log.reads.pos;
    o['failed pos read: an alert names pos, prints no tile and no PO count']=T.tiles().length===0&&/Could not read the POs/.test(T.text(T.panel()))&&/pos:/.test(T.text(T.panel()))&&!/\d+ POs?\b/.test(T.text(T.panel()))&&!!T.q(T.panel(),n=>n.getAttribute('role')==='alert')[0];
    await settle(120);
    o['failed pos read: not retried in a loop (one read plus one token-refresh retry, then it waits for the button)']=T.log.reads.pos===reads0&&reads0<=2;
    delete f.pos;
    T.dom.click(T.btn(T.panel(),/^Retry$/));await settle(80);
    o['failed pos read: Retry re-reads and the board appears']=T.tiles().length===9;
    f.pos={err:PERM};
    T.dom.click(T.btn(T.panel(),/^Refresh$/));await settle(100);
    o['failed refresh: the old tiles stay, an alert says the refresh failed and when the tiles are from']=T.tiles().length===9&&/Could not refresh the POs/.test(T.text(T.panel()))&&/read at \d\d:\d\d/.test(T.text(T.panel()));
  }
  {
    const T=await open('afnan',{src,fail:{po_cut_jobs:{err:PERM},cutting_masters:{err:PERM}}});
    const t=T.tile('PO-102');
    o['failed cut plans: tiles say "Plan: not loaded", not "Not planned"']=!!t&&/Plan: not loaded/.test(T.text(t))&&!/Not planned/.test(T.text(T.panel()));
    o['failed cut plans: the board says so and draws no Plan / Change plan button']=/po_cut_jobs\) are not loaded/.test(T.text(T.panel()))&&!T.btn(T.panel(),/Plan cut|Change plan/);
    o['failed cut plans: the master filter does not claim "Unassigned" without plans']=T.q(T.byClass('phq-f-master')[0],n=>n.tagName==='OPTION').some(n=>/plans not loaded/.test(T.text(n)));
    o['failed masters: the board says masters are not loaded']=/Cutting masters are not loaded/.test(T.text(T.panel()));
  }
  {
    const E=await open('afnan',{src,seed:{'ph_settings/main':{dailyCapacity:400}}});
    o['an empty collection is said to be empty (it was read)']=/there are none/.test(E.text(E.panel()))&&E.tiles().length===0;
    const L=await open('afnan',{src,seed:{'pos/PO-099':fixture()['pos/PO-099'],'ph_settings/main':{dailyCapacity:400}}});
    o['only older POs: the board says there are no new-style POs yet (not "no POs"), and the older-PO line is there']=L.tiles().length===0&&/older PO/.test(L.text(L.panel()));
  }
  {
    const T=await open('afnan',{src});
    o['Phase 5: no sub-tabs: the PO Queue is the board for everyone']=T.q(T.panel(),n=>/\bphq-subtab\b/.test(n.className)).length===0&&T.tiles().length===9&&!/phDraftsPanel|_phqDrafts|_phqSub/.test(src);
  }

  /* ═══ PLAN: the one write (offered on In progress tiles) ═══ */
  {
    const T=await open('afnan',{src});
    const planBtn=T.btn(T.tile('PO-111'),/Plan cut/);
    o['plan: a Plan cut button on an In progress tile without a plan; Change plan where one exists']=!!planBtn&&!!T.btn(T.tile('PO-102'),/Change plan/);
    o['plan: no Plan button on a Draft, Live, QC or Done tile']=!T.btn(T.tile('PO-101'),/Plan|Change/)&&!T.btn(T.tile('PO-104'),/Plan|Change/)&&!T.btn(T.tile('PO-105'),/Plan|Change/)&&!T.btn(T.tile('PO-106'),/Plan|Change/);
    T.dom.click(planBtn);
    const dlg=dlgs(T)[0];
    o['plan: opens a modal dialog on <body> (above the rail), titled with the PO']=!!dlg&&dlg.parentNode.parentNode===T.dom.body&&/PO-111/.test(T.text(dlg))&&dlg.getAttribute('aria-modal')==='true';
    o['plan: the master list offers active masters only, plus "No master"']=(()=>{const sel=T.byClass('phq-d-master',dlg)[0];const o2=T.q(sel,n=>n.tagName==='OPTION').map(n=>T.text(n));return o2.join()==='— No master —,Hassan,Alam';})();
    const before=T.log.writes.length;
    const day0=T.byClass('phq-d-day',dlg)[0];
    o['plan (WP10): the day field opens on a real day with room, not blank']=/^2026-\d\d-\d\d$/.test(day0.value);
    day0.value='';
    T.dom.click(T.byClass('phq-d-save',dlg)[0]);await settle(30);
    o['plan: saving with nothing changed writes nothing and says so']=T.log.writes.length===before&&/Nothing changed/.test(T.text(dlg));
    const day=T.byClass('phq-d-day',dlg)[0];day.value='2026-10-15';
    const sel=T.byClass('phq-d-master',dlg)[0];sel.value='CM-002';
    T.dom.click(T.byClass('phq-d-save',dlg)[0]);await settle(60);
    const job=T.st.get('po_cut_jobs/PO-111');
    o['plan: Save writes po_cut_jobs/PO-111 (day, master id and name) and nothing else but the history row, in ONE transaction']=!!job&&job.plannedCutDate==='2026-10-15'&&job.masterId==='CM-002'&&job.masterName==='Alam'&&T.log.writes.length===2&&new Set(T.log.writes.map(w=>w.tx)).size===1&&T.log.writes[0].tx>0&&T.log.plain===0;
    o['plan: every recorded write path is po_cut_jobs/{PO} or pos/{PO}/history/{row} (nothing in pos itself)']=T.paths().length>0&&writesOnly(T,PLAN_PATHS);
    o['plan: the dialog closes, the tile shows the plan and a toast confirms']=dlgs(T).length===0&&/Cut 15 Oct · Alam/.test(T.text(T.tile('PO-111')))&&T.a.state.toasts.some(m=>/Plan saved for PO-111/.test(m));
    o['plan: the history row carries STRUCTURED data for both changes']=(()=>{const h=T.log.writes.filter(w=>/history/.test(w.path))[0];const d=h&&h.data.data;return !!d&&d.field==='plannedCutDate+master'&&J(d.changes)===J([{field:'plannedCutDate',from:'',to:'2026-10-15'},{field:'master',from:'',to:'CM-002 Alam'}])&&d.jobRev===1;})();
    o['plan: the history row names the action (cut_job_opened) and the actor']=(()=>{const h=T.log.writes.filter(w=>/history/.test(w.path))[0];return !!h&&h.data.type==='cut_job_opened'&&h.data.by==='afnan';})();
    T.dom.click(T.btn(T.tile('PO-102'),/Change plan/));
    const d2=dlgs(T)[0];
    o['plan: an existing plan opens prefilled (day and master)']=T.byClass('phq-d-day',d2)[0].value==='2026-10-09'&&T.byClass('phq-d-master',d2)[0].value==='CM-001';
    T.byClass('phq-d-day',d2)[0].value='2026-10-14';
    T.log.writes.length=0;
    T.dom.click(T.byClass('phq-d-save',d2)[0]);await settle(60);
    const j2=T.st.get('po_cut_jobs/PO-102');
    o['plan: editing the day changes the day and leaves the master alone; revision +1']=j2.plannedCutDate==='2026-10-14'&&j2.masterId==='CM-001'&&j2.rev===2;
    o['plan: changing the day only records {field:plannedCutDate, from, to, jobRev:2} on the history row']=(()=>{const h=T.log.writes.filter(w=>/history/.test(w.path))[0];const d=h&&h.data.data;return !!d&&J(d)===J({field:'plannedCutDate',from:'2026-10-09',to:'2026-10-14',jobRev:2});})();
    o['plan: the update names ONLY the keys that changed (plus rev and the stamp)']=(()=>{const w=T.log.writes.filter(x=>x.path==='po_cut_jobs/PO-102')[0];return !!w&&!('masterId' in w.data)&&!('masterName' in w.data)&&w.data.plannedCutDate==='2026-10-14';})();
    T.dom.click(T.btn(T.tile('PO-103'),/Change plan/));
    const d3=dlgs(T)[0];
    T.byClass('phq-d-day',d3)[0].value='';T.byClass('phq-d-master',d3)[0].value='';
    T.dom.click(T.byClass('phq-d-save',d3)[0]);await settle(60);
    const j3=T.st.get('po_cut_jobs/PO-103');
    o['plan: an empty day and "No master" clear the plan (null / empty), they are not ignored']=j3.plannedCutDate===null&&j3.masterId===null&&j3.masterName==='';
    T.dom.click(T.btn(T.tile('PO-102'),/Change plan/));
    const d4=dlgs(T)[0];
    T.st.put('po_cut_jobs/PO-102',Object.assign(T.st.get('po_cut_jobs/PO-102'),{rev:9,plannedCutDate:'2026-10-30'}));
    T.byClass('phq-d-day',d4)[0].value='2026-11-02';T.log.writes.length=0;
    T.dom.click(T.byClass('phq-d-save',d4)[0]);await settle(80);
    o['plan: a plan changed by someone else since it was loaded is refused (no write) and the plans are re-read']=T.log.writes.length===0&&/changed by someone else/.test(T.text(d4))&&T.st.get('po_cut_jobs/PO-102').plannedCutDate==='2026-10-30'&&(T.log.reads.po_cut_jobs||0)>=2;
    T.dom.click(T.byClass('phq-d-cancel',d4)[0]);
    T.dom.click(T.btn(T.tile('PO-102'),/Change plan/));
    T.log.writes.length=0;
    const open1=dlgs(T).length===1;
    const guardHit=T.R('PH_ESCAPE_GUARDS.map(function(f){try{return f();}catch(e){return false;}}).some(Boolean)');
    o['plan: Escape closes the dialog through the registered guard and writes nothing']=open1&&guardHit===true&&dlgs(T).length===0&&T.log.writes.length===0;
    T.dom.click(T.btn(T.tile('PO-102'),/Change plan/));
    await T.ctx.window.showPage('dashboard');
    o['plan: leaving Production Ops by any route closes an open dialog']=dlgs(T).length===0;
    const T2=await open('afnan',{src});
    T2.dom.click(T2.btn(T2.tile('PO-111'),/Plan cut/));
    const d5=dlgs(T2)[0];
    T2.byClass('phq-d-day',d5)[0].value='2026-13-45';
    T2.dom.click(T2.byClass('phq-d-save',d5)[0]);await settle(30);
    o['plan: a bad day is refused before any write']=T2.log.writes.length===0&&/real day/.test(T2.text(d5));
    const r=await T2.R('phqSavePlan("PO-111",{plannedCutDate:"2026-10-20"},null)');
    o['plan: phqSavePlan writes through phSaveCutJob only (a call from a manager lands, one transaction)']=r.ok===true&&T2.log.tx===1;
    const noComments=src.replace(/\/\*[\s\S]*?\*\//g,'').replace(/(^|[^:])\/\/.*$/gm,'$1');
    o['source: this file calls NO Firestore write API (no setDoc / updateDoc / addDoc / deleteDoc / writeBatch / runTransaction)']=!/\b(?:setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction)\s*\(/.test(noComments);
    o['source: the only ph-write function it calls is phSaveCutJob']=(()=>{const m=noComments.match(/\b(?:phSaveDraft|phMarkDraftReady|phSendBackDraft|phAbandonDraft|phSaveCutJob|phAppendHistory|phMasterAdd|phMasterRename|phMasterSetActive|phStandardSave|phSettingsSave)\s*\(/g)||[];return m.length>=1&&m.every(x=>/^phSaveCutJob\s*\($/.test(x.replace(/\s+/g,'')));})();
  }

  /* ═══ the owner's force-advance is gone (phase 4) ═══ */
  {
    const T=await open('afnan',{src});
    const code=src.replace(/\/\*[\s\S]*?\*\//g,'').replace(/(^|[^:])\/\/.*$/gm,'$1');
    o['no force-advance: no button on any tile, for an owner']=!T.btn(T.panel(),/Force-advance/);
    o['no force-advance: the functions, the legacy stage lanes and the later-stage line are deleted from the file']=!/phqAdvance|phqCanAdvance|ownerAdvance|PHQ_LANES|PHQ_SIDE_LANES|PHQ_VISIBLE_STAGES|PHQ_ENTRY_LANE|_phqLater|phqHiddenLanes|phqIsVisibleLane/.test(code);
  }

  /* ═══ Kashif (uzaib): a read-only board ═══ */
  {
    const T=await open('uzaib',{src});
    o['uzaib: the shell lists the PO Queue tab for him (registered roles = the whole audience)']=T.R('phTabsFor("uzaib").map(t=>t.id).indexOf("queue")')>=0;
    o['uzaib: he still has no other manager tab (Calendar, Monitor, Masters, Settings stay hidden)']=T.R('phTabsFor("uzaib").map(t=>t.id).join()')==='overview,queue,cutting';
    o['uzaib: the tab opens straight on the read-only board']=T.tiles().length===9;
    o['uzaib: the tab says he cannot plan (the blurb); no per-page View only chip']=!/View only/.test(T.text(T.panel()))&&/cannot plan or move a PO/.test(T.text(T.panel()));
    o['uzaib: NO Plan cut / Change plan button anywhere on the board']=!T.btn(T.panel(),/Plan cut|Change plan|Force-advance/);
    o['uzaib: NO Open button on any tile (openPODetail bypasses page scoping), and phqOpenPO refuses him']=!T.btn(T.panel(),/^Open$/)&&(()=>{T.R('window.openPODetail=function(k){window.__opened2=k;};');return T.R('phqOpenPO("PO-101")')===false&&T.R('typeof window.__opened2')==='undefined';})();
    const r=await T.R('phqSavePlan("PO-111",{plannedCutDate:"2026-10-20"},null)');
    o['uzaib: phqSavePlan is refused (forbidden) and writes nothing, even though phSaveCutJob would let the floor save']=r.ok===false&&r.code==='forbidden'&&T.paths().length===0;
    T.R('_phqOpenPlan(phqModel(_phqPos.rows,phGet("jobs").rows,{now:'+NOW+'}).tiles[0],{user:"uzaib",canManage:false,get:phGet,repaint(){}},null)');
    o['uzaib: even calling the dialog directly opens nothing']=dlgs(T).length===0;
    const M=await open('mustafa',{src});
    o['managers: the tab opens on the board and the panel is not View only']=!/View only/.test(M.text(M.panel()))&&M.tiles().length===9;
    const SW=await open('afnan',{src});
    SW.as(USERS.uzaib);SW.R('_phUiPaintPanel()');await settle(40);
    o['switching person on one page load: the next person (uzaib) gets the read-only board, with no manager buttons']=SW.tiles().length===9&&!SW.btn(SW.panel(),/Plan cut|Change plan/);
    const RA=load(src,{session:USERS.raees});
    o['audience: raees gets no tabs at all']=RA.R('phTabsFor("raees").length')===0&&RA.R('phTabsFor("arfat").length')===0;
  }

  /* ═══ PRE-CHECK: an overridden plan (non-owner) and a done plan are refused before the writer is called ═══ */
  {
    const seed=fixture();
    seed['po_cut_jobs/PO-103'].status='overridden';
    seed['po_cut_jobs/PO-102'].status='done';
    const T=await open('mustafa',{src,seed:seed});
    o['precheck: the pure answer: overridden is an owner\'s (Mustafa refused, Afnan allowed), done is nobody\'s, open and a missing job are fine']=T.R('phqPlanProblem({status:"overridden"},"mustafa")')!==null&&/only an owner/.test(T.R('phqPlanProblem({status:"overridden"},"mustafa")'))&&T.R('phqPlanProblem({status:"overridden"},"afnan")')===null&&/done/.test(T.R('phqPlanProblem({status:"done"},"afnan")'))&&T.R('phqPlanProblem({status:"open"},"mustafa")')===null&&T.R('phqPlanProblem(null,"mustafa")')===null;
    o['precheck: Mustafa\'s tile of an overridden plan has no Plan button, it says "Plan locked" with the reason']=!T.btn(T.tile('PO-103'),/Plan|Change/)&&T.byClass('phq-plan-locked',T.tile('PO-103')).length===1&&/only an owner/.test(T.byClass('phq-plan-locked',T.tile('PO-103'))[0].getAttribute('title'));
    o['precheck: a done plan has no button']=!T.btn(T.tile('PO-102'),/Plan|Change/);
    T.R('__t=phqModel(_phqPos.rows,phGet("jobs").rows,{now:'+NOW+'}).tiles.filter(t=>t.id==="PO-103")[0]');
    T.R('_phqOpenPlan(__t,{user:"mustafa",canManage:true,get:phGet,repaint(){}},null)');
    o['precheck: calling the dialog directly for an overridden plan opens nothing and toasts the reason']=dlgs(T).length===0&&T.a.state.toasts.some(m=>/only an owner/.test(m));
    const job3=T.R('phGet("jobs").rows.filter(r=>r.fbKey==="PO-103")[0]');
    const r1=await T.R('phqSavePlan("PO-103",{plannedCutDate:"2026-10-25"},'+J(job3)+')');
    o['precheck: phqSavePlan on an overridden plan by a non-owner is refused with the reason BEFORE the writer (no transaction was even started, nothing written)']=r1.ok===false&&r1.code==='forbidden'&&/only an owner/.test(r1.error)&&T.log.tx===0&&T.paths().length===0;
    const job2=T.R('phGet("jobs").rows.filter(r=>r.fbKey==="PO-102")[0]');
    const r2=await T.R('phqSavePlan("PO-102",{plannedCutDate:"2026-10-25"},'+J(job2)+')');
    o['precheck: phqSavePlan on a done plan is refused with the reason before the writer (no transaction, nothing written)']=r2.ok===false&&/done/.test(r2.error)&&T.log.tx===0&&T.paths().length===0;
    const O=await open('afnan',{src,seed:seed});
    o['precheck: an owner (Afnan) still gets Change plan on the overridden plan and no locked note']=!!O.btn(O.tile('PO-103'),/Change plan/)&&O.byClass('phq-plan-locked',O.tile('PO-103')).length===0;
    O.dom.click(O.btn(O.tile('PO-103'),/Change plan/));
    const od=dlgs(O)[0];
    O.byClass('phq-d-day',od)[0].value='2026-10-28';
    O.dom.click(O.byClass('phq-d-save',od)[0]);await settle(60);
    o['precheck: the owner\'s plan of an overridden job lands (status stays overridden), with structured from/to']=O.st.get('po_cut_jobs/PO-103').plannedCutDate==='2026-10-28'&&O.st.get('po_cut_jobs/PO-103').status==='overridden'&&O.log.tx===1;
    const S=await open('mustafa',{src});
    S.dom.click(S.btn(S.tile('PO-103'),/Change plan/));
    const sd=dlgs(S)[0];
    S.st.put('po_cut_jobs/PO-103',Object.assign(S.st.get('po_cut_jobs/PO-103'),{status:'overridden'}));
    await S.R('phLoadStage("jobs",{force:true})');await settle(30);
    S.byClass('phq-d-day',sd)[0].value='2026-11-05';
    S.log.writes.length=0;const tx0=S.log.tx;
    S.dom.click(S.byClass('phq-d-save',sd)[0]);await settle(60);
    o['precheck: a plan that became overridden while the dialog was open is refused from the freshest copy, before the writer']=/only an owner/.test(S.text(sd))&&S.log.tx===tx0&&S.log.writes.length===0;
  }

  /* ═══ Open PO ═══ */
  {
    const T=await open('afnan',{src,globals:{}});
    T.R('window.openPODetail=function(k){window.__opened=k;};');
    const sawOn=T.R('_phUiOn');
    T.R('_phqPos.stale=true');
    await T.tab();
    T.dom.click(T.btn(T.tile('PO-105'),/^Open$/));
    o['open: the takeover comes down FIRST, then the existing PO page is opened']=sawOn===true&&T.R('_phUiOn')===false&&T.R('window.__opened')==='PO-105'&&!T.dom.body.classList.contains('ph-fullscreen');
  }

  /* ═══ the source and the stylesheet ═══ */
  {
    const code=src.replace(/\/\*[\s\S]*?\*\//g,'');
    o['XSS: the source never assigns innerHTML / outerHTML / insertAdjacentHTML or parses a string as HTML']=!/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|DOMParser|document\.write/.test(code);
    const a=CSS.indexOf('/* ph-mod-queue START */'),b=CSS.indexOf('/* ph-mod-queue END */');
    const blk=CSS.slice(a,b).replace(/\/\*[\s\S]*?\*\//g,'');
    o['css: the block exists, is in the trailing run of ph-mod-* blocks at the END of the file, and its braces balance']=a>0&&b>a&&CSS.slice(b+'/* ph-mod-queue END */'.length).replace(/\/\* ph-mod-[a-z]+ START \*\/[\s\S]*?\/\* ph-mod-[a-z]+ END \*\//g,'').trim()===''&&(blk.match(/\{/g)||[]).length===(blk.match(/\}/g)||[]).length;
    o['css: tokens only (no literal colour)']=!/#[0-9a-fA-F]{3,8}\b/.test(blk)&&!/\b(?:rgb|rgba|hsl|hsla)\(/.test(blk);
    o['css: every selector is .phq-prefixed']=(blk.match(/[^{}]+(?=\{)/g)||[]).filter(s=>!/^\s*@media/.test(s)).every(s=>s.split(',').every(p=>/phq-/.test(p)));
    o['css: nothing under 12px']=!/font-size:(?:[0-9]|10|11)(?:\.\d+)?px/.test(blk);
    o['css: touch targets are 44px (buttons, selects, checkbox rows)']=/\.phq-btn\{min-height:44px/.test(blk)&&/\.phq-sel,\.phq-in\{min-height:44px/.test(blk)&&/\.phq-check\{[^}]*min-height:44px/.test(blk);
    o['css: the board is a wrapping grid (no sideways scroll); on a phone one stacked column']=/\.phq-board\{display:grid;grid-template-columns:repeat\(auto-fit,minmax\(\d+px,1fr\)\)/.test(blk)&&!/\.phq-board\{[^}]*overflow-x:auto/.test(blk)&&/@media \(max-width:700px\)\{[\s\S]*\.phq-board\{grid-template-columns:1fr\}/.test(blk);
    o['css: the dialog sits above the rail (130 > 121) and under the bug FAB (500)']=/\.phq-ov\{[^}]*z-index:130/.test(blk);
    o['css: ink on --dark is --on-dark (the lane count chip)']=/\.phq-lane-count\{[^}]*background:var\(--dark\)[^}]*color:var\(--on-dark\)/.test(blk);
    o['css: a keyboard focus ring is drawn']=/\.phq-btn:focus-visible[^}]*outline:2px solid var\(--text\)/.test(blk);
    const idx=read('index.html'),sw=read('sw.js');
    o['wiring: the script tag follows ph-ui.js in index.html and the precache lists the file']=/ph-ui\.js\?v=[^"]*"><\/script>\s*(?:<script src="\/js\/ph-mod-health\.js\?v=[^"]*"><\/script>\s*)?<script src="\/js\/ph-mod-queue\.js\?v=[^"]*"><\/script>/.test(idx)&&/'\/js\/ph-ui\.js',\s*(?:'\/js\/ph-mod-health\.js',\s*)?'\/js\/ph-mod-queue\.js',/.test(sw);
  }
  return o;
}
function vm_set(T,tab){T.R('_phUiTab='+J(tab));T.R('_phUiPaintPanel()');}

module.exports=async function(){
  const s=suite('ph-mod-queue');
  const base=await checks(SRC);
  s.section('production ops - po queue');
  Object.keys(base).forEach(k=>s.ok(k,base[k]===true));

  if(process.env.PHQ_ONLY_BASE)return s;
  s.section('deliberate breaks - each must fail the named check');
  let broken=0;
  const brk=async(label,from,to,failing)=>{
    const pairs=Array.isArray(from)?from:[[from,to]];
    let mut=SRC;
    for(const [f,t] of pairs){
      if(mut.split(f).length-1<1){s.ok('break target exists: '+label+' ('+f.slice(0,50)+')',false);return;}
      mut=mut.split(f).join(t);
    }
    let r;try{r=await checks.call(null,mut);}catch(e){r={};failing.forEach(f=>r[f]=false);}
    failing.forEach(f=>{broken++;s.ok('break "'+label+'" fails "'+f+'"',r[f]!==true);});
  };
  await brk('plan gate widened to the whole floor',"function phqCanPlan(u){return typeof phCanManage==='function'&&phCanManage(_phqUser(u))===true;}","function phqCanPlan(u){return typeof phCanSee==='function'&&phCanSee(_phqUser(u))===true;}",['uzaib: phqSavePlan is refused (forbidden) and writes nothing, even though phSaveCutJob would let the floor save']);
  await brk('board draws manager buttons for everyone',"const manage=phqCanPlan(ctx.user)&&ctx.canManage!==false;","const manage=true;",['uzaib: NO Plan cut / Change plan button anywhere on the board']);
  await brk('tab hidden from uzaib (manager-only roles)',"roles:function(u){return typeof phCanSee==='function'&&phCanSee(u)===true;}","roles:function(u){return typeof phCanManage==='function'&&phCanManage(u)===true;}",["uzaib: the shell lists the PO Queue tab for him (registered roles = the whole audience)"]);
  await brk('the dialog opens for anyone who calls it',"function _phqOpenPlan(t,ctx,opener){\n  if(!phqCanPlan(ctx.user))return;","function _phqOpenPlan(t,ctx,opener){",['uzaib: even calling the dialog directly opens nothing']);
  await brk('plan writes the job with setDoc',"try{return await phSaveCutJob(poId,input,opts);}","try{await setDoc(doc(db,'po_cut_jobs',poId),input);return{ok:true};}",['source: this file calls NO Firestore write API (no setDoc / updateDoc / addDoc / deleteDoc / writeBatch / runTransaction)','plan: Save writes po_cut_jobs/PO-111 (day, master id and name) and nothing else but the history row, in ONE transaction']);
  await brk('plan skips the revision check',"if(job&&typeof job.rev==='number')opts.expectedRev=job.rev;","",['plan: a plan changed by someone else since it was loaded is refused (no write) and the plans are re-read']);
  await brk('an unchanged save still writes',"if(!r.changed){phI18nSet(msg,phI18nD('queue.nothing_changed'));return;}","",['plan: saving with nothing changed writes nothing and says so']);
  await brk('only changed keys is dropped (the master is always sent)',"if(sel!=='__keep'&&sel!==curId){","if(sel!=='__keep'){",['plan: the update names ONLY the keys that changed (plus rev and the stamp)']);
  await brk('clearing the master is ignored',"if(sel===''){out.masterId=null;out.masterName='';}","if(sel===''){}",['plan: an empty day and "No master" clear the plan (null / empty), they are not ignored']);
  await brk('Plan shown while plans are not loaded',"manage&&t.step==='inprogress'&&jobsOk&&_phqPlannable(t.id)&&t.plan.status!=='done'","manage&&t.step==='inprogress'&&_phqPlannable(t.id)&&t.plan.status!=='done'",['failed cut plans: the board says so and draws no Plan / Change plan button']);
  await brk('Plan offered on every tile',"manage&&t.step==='inprogress'&&jobsOk&&_phqPlannable(t.id)&&t.plan.status!=='done'","manage&&jobsOk&&_phqPlannable(t.id)&&t.plan.status!=='done'",['plan: no Plan button on a Draft, Live, QC or Done tile']);
  await brk('a failed plans read printed as "Not planned"',"if(!jobsOk)plan=phI18nD('queue.plan_not_loaded');\n    else if","if(false)plan='';\n    else if",['failed cut plans: tiles say "Plan: not loaded", not "Not planned"']);
  await brk('no Escape guard on the dialog',"if(typeof phAddEscapeGuard==='function')phAddEscapeGuard(_phqEscape);","",['plan: Escape closes the dialog through the registered guard and writes nothing']);
  await brk('the Open button is drawn for everyone',"if(phqCanOpen(ctx.user)){","if(typeof window!=='undefined'&&window&&typeof window.openPODetail==='function'){",["uzaib: NO Open button on any tile (openPODetail bypasses page scoping), and phqOpenPO refuses him"]);
  await brk('phqOpenPO does not check who',"function phqOpenPO(fbKey){\n  if(!phqCanOpen())return false;","function phqOpenPO(fbKey){\n  if(typeof window==='undefined'||typeof window.openPODetail!=='function')return false;",["uzaib: NO Open button on any tile (openPODetail bypasses page scoping), and phqOpenPO refuses him"]);
  await brk('no pre-check before the writer',"  const why=phqPlanProblem(live,_phqUser());\n  if(why)return{ok:false,code:'forbidden',error:why};\n","",['precheck: phqSavePlan on an overridden plan by a non-owner is refused with the reason BEFORE the writer (no transaction was even started, nothing written)','precheck: phqSavePlan on a done plan is refused with the reason before the writer (no transaction, nothing written)']);
  await brk('the pre-check ignores the freshest copy',"const live=_phqLiveJob(poId)||job;","const live=job;",['precheck: a plan that became overridden while the dialog was open is refused from the freshest copy, before the writer']);
  await brk('a dialog outlives the page',"try{if(typeof currentPage==='undefined'||currentPage!=='prod-ops')_phqCloseDlg();}catch(e){}","",['plan: leaving Production Ops by any route closes an open dialog']);
  await brk('cancelled POs shown',"if(st==='cancelled'){cancelled++;return;}","if(st==='cancelled'){cancelled++;}",['model: a cancelled PO has no tile and is counted; an older (not flow:2) PO is neither a tile nor counted as one']);
  await brk('a closed PO stays in Done for ever',"if(t.lane==='done'&&(t.doneMs===null||now-t.doneMs>PHQ_DONE_DAYS*86400000)){doneOlder++;return;}","",['model: Done is the last 7 days only; a PO closed 10 days ago, or closed with no recorded time, is counted apart, never drawn','board: the PO closed 10 days ago and the older PO are nowhere on screen']);
  await brk('a guessed season is not flagged',"guess:!!season.guess&&season.key!==null","guess:false",['model: a season with nothing stored is GUESSED from the dates and flagged','tile: a guessed season is marked with ~ and a title that says so']);
  await brk('data entry past its 48 hours is not a delay',"if(f.overdue)tile.delay={level:'overdue',text:'',delayed:true};","",['delay: data entry past its 48 hours is the one delay (a flag), nothing else is invented','filter: delayed only keeps the flagged tiles']);
  await brk('delayed-only filter ignored',"if(F.delayed&&!t.delayed&&!t.delay.delayed)return false;","",['filter: delayed only keeps the flagged tiles','filters: Delayed only shows only the flagged tiles']);
  await brk('search filter ignored',"if(q&&(t.code+' '+t.name+' '+t.po+' '+t.id).toLowerCase().indexOf(q)<0)return false;","",['filter: article search matches code or name, case-insensitively, and the PO number']);
  await brk('master filter ignored',"if(F.master){","if(false){",['filter: master Hassan (by its registry key) keeps his tiles; Unassigned keeps the rest']);
  await brk('season filter ignored',"if(F.season){","if(false){",['filter: season winter-2026 keeps the stored-winter PO and drops the others']);
  await brk('a failed read drawn as an empty board',"if(_phqPos.state==='error'&&!loading){\n      body.appendChild(_phqErrCard(phI18nD('queue.could_not_read')","if(false){\n      body.appendChild(_phqErrCard(phI18nD('queue.could_not_read')",['failed pos read: an alert names pos, prints no tile and no PO count']);
  await brk('a failed read retried in a loop',"const due=_phqPos.state==='idle'||(_phqPos.state==='ok'&&","const due=_phqPos.state==='idle'||_phqPos.state==='error'||(_phqPos.state==='ok'&&",['failed pos read: not retried in a loop (one read plus one token-refresh retry, then it waits for the button)']);
  await brk('a failed refresh drops the old tiles',"_phqPos={state:'error',rows:_phqPos.rows,at:_phqPos.at,err:err,truncated:_phqPos.truncated,stale:true};\n      if(typeof console","_phqPos={state:'error',rows:null,at:_phqPos.at,err:err,truncated:_phqPos.truncated,stale:true};\n      if(typeof console",['failed refresh: the old tiles stay, an alert says the refresh failed and when the tiles are from']);
  await brk('article name parsed as HTML',"if(t.name)art.appendChild(phEl('span','phq-name',t.name));","if(t.name){const sp=phEl('span','phq-name');sp.innerHTML=t.name;art.appendChild(sp);}",['XSS: the source never assigns innerHTML / outerHTML / insertAdjacentHTML or parses a string as HTML']);
  await brk('the Done column loses its older-closes line',"if(m.doneOlder)host.appendChild(","if(false)host.appendChild(",['board: Done says last 7 days, and one line says how many older closes are not shown']);
  await brk('the unrecognised-stage column dropped',"if(m.lanes.unknown.length)board.appendChild(","if(false)board.appendChild(",['board: five columns in lifecycle order (Draft, In progress, Live, QC, Done) plus the unrecognised-stage column that exists because one PO is odd']);
  s.ok('breaks run: '+broken,broken>=25);
  return s;
};
