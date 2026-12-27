/* Phase 6 (Dec 2026): the classic cutting screen cannot touch a flow:2 PO that is not live. A flow:2 PO's cut is recorded ONLY by
   make-live (js/po-entry.js poeMakeLive -> poCutTxPlan with entry:true). Held here, by driving the real handlers of js/pos.js:
     - poFlow2NotLive / poCutLiveCheck (state 'flow2', make-live and the manager's variance approval opt in), legacy POs untouched;
     - markCuttingDone refuses BEFORE any read, transaction or fabric-stock call; openStageWork, completeStage, completeBundling and
       bundlingOverride refuse without drawing or writing;
     - the three "Go to stage" / My Work buttons are replaced by "Open data entry (PC)" for such a PO (source + rendered);
     - the Fabric page: a flow:2 PO is refused by a SERVER read when the page's list does not hold it, and an issue cannot be re-pointed at one;
     - the packing list leaves such a PO out.
   Each guard is reverted once in a scratch copy of the source and a named check must fail. Logic only: not Firestore, not a screen. */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const {loadApp,suite,ROOT}=require('./harness');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const POS_SRC=read('js/pos.js'),FAB_SRC=read('js/fabric.js'),PROD_SRC=read('js/production.js');
const F2_INPROG={id:'PO-021',fbKey:'PO-021',flow:2,poStatus:'in_production',currentStage:'cutting',name:'Prog',code:'GST1',qty:100,stages:{cutting:{done:false}}};
const F2_DRAFT={id:'PO-020',fbKey:'PO-020',flow:2,poStatus:'reserved',name:'Draft',code:'GST1',qty:100};
const F2_LIVE={id:'PO-022',fbKey:'PO-022',flow:2,poStatus:'in_production',currentStage:'bundling',cutAt:'2026-12-14T00:00:00Z',stages:{cutting:{done:true}},cutQty:{S:100}};
const LEG={id:'PO-010',fbKey:'PO-010',poStatus:'in_production',currentStage:'cutting',name:'Legacy',code:'GST2',qty:100,stages:{cutting:{done:false}}};

function mk(posSrc){
  const n={getDoc:0,tx:0,upsert:0,update:0,render:0};
  const a=loadApp({files:['js/shared.js','js/ph-core.js'],currentPage:'dashboard',session:{uid:'u1',u:'uzaib',name:'Kashif',role:'viewer',canPO:false,stages:['cutting']},globals:{
    getDoc:async()=>{n.getDoc++;return{exists:()=>false,data:()=>undefined};},
    runTransaction:async()=>{n.tx++;throw new Error('should not be reached');},
    updateDoc:async()=>{n.update++;},
    _fabInvUpsert:async()=>{n.upsert++;},
    confirm:()=>true,prompt:()=>''}});
  vm.runInContext(posSrc,a.ctx,{filename:'pos.js'});
  a.run("session={uid:'u1',u:'uzaib',name:'Kashif',role:'viewer',canPO:false,stages:['cutting']};");
  a.run('globalThis.__t=[];showToast=function(m){__t.push(String(m));};loadData=async function(){};renderPage=function(){};');
  a.ctx.__n=n;
  a.run('renderPage=function(){__n.render++;};');
  a.run('allPOs='+J([F2_INPROG,F2_DRAFT,F2_LIVE,LEG]));
  a.run("cutState={poId:'PO-021',actualQty:{XS:0,S:100,M:0,L:0,XL:0,'2XL':0},pendingBundles:[{size:'S',units:100}]};");
  return{a,n};
}
const toasts=a=>a.run('__t.slice()');

async function checks(posSrc,fabSrc,prodSrc){
  const R={};const K=(k,v)=>{R[k]=!!v;};
  const {a,n}=mk(posSrc);
  // pure
  K('not-live: draft and in-progress are, live and legacy are not',a.run('poFlow2NotLive('+J(F2_DRAFT)+')')===true&&a.run('poFlow2NotLive('+J(F2_INPROG)+')')===true&&a.run('poFlow2NotLive('+J(F2_LIVE)+')')===false&&a.run('poFlow2NotLive('+J(LEG)+')')===false&&a.run('poFlow2NotLive(null)')===false);
  K('live check: a flow:2 PO in progress is refused with state flow2',a.run('poCutLiveCheck('+J(F2_INPROG)+').state')==='flow2');
  K('live check: make-live and the variance approval opt in (entry:true) and it reads ok',a.run('poCutLiveCheck('+J(F2_INPROG)+',{entry:true}).state')==='ok');
  K('live check: a live flow:2 PO reads done, a legacy PO ok',a.run('poCutLiveCheck('+J(F2_LIVE)+').state')==='done'&&a.run('poCutLiveCheck('+J(LEG)+').state')==='ok');
  K('the refusal words point at data entry',/data entry/.test(a.run('_poCutBlocked('+J(F2_INPROG)+',{state:"flow2"},null).msg')));
  // markCuttingDone
  await a.run("window.markCuttingDone('PO-021')");
  K('markCuttingDone on an in-progress flow:2 PO: refused with the data-entry words',toasts(a).some(t=>/not live yet.*data entry/.test(t)));
  K('markCuttingDone: no read, no transaction and no fabric stock call happened first',n.getDoc===0&&n.tx===0&&n.upsert===0&&n.update===0);
  await a.run("window.markCuttingDone('PO-020')");
  K('markCuttingDone on a draft: refused too, nothing touched',toasts(a).length>=2&&n.getDoc+n.tx+n.upsert+n.update===0);
  // openStageWork
  a.run("currentPage='po-detail'");
  await a.run("window.openStageWork('PO-021','cutting')");
  K('openStageWork: refused, the page is not changed and nothing is drawn',a.run('currentPage')==='po-detail'&&n.render===0&&toasts(a).some(t=>/PO-021 is not live yet/.test(t)));
  await a.run("window.openStageWork('PO-010','cutting')");
  K('openStageWork: a legacy PO still opens the cutting screen',a.run('currentPage')==='stage-work'&&n.render===1);
  // other stage writers
  a.run('__t.length=0');
  await a.run("window.completeStage('PO-021','cutting','bundling')");
  await a.run("window.completeBundling('PO-021')");
  a.run("session.role='owner'");
  await a.run("window.bundlingOverride('PO-021')");
  a.run("session.role='viewer'");
  K('completeStage / completeBundling / bundlingOverride refuse a non-live flow:2 PO and write nothing',toasts(a).length===3&&toasts(a).every(t=>/not live yet/.test(t))&&n.update===0&&n.tx===0);
  // buttons
  a.run("session.stages=['cutting'];session.role='viewer';viewingPO='PO-021';currentPage='po-detail';window.poeOpen=function(){};");
  const html=(()=>{try{return String(a.run('renderDetailPage()')||'')||(a.el('main-content')&&a.el('main-content').innerHTML)||'';}catch(e){return(a.el('main-content')&&a.el('main-content').innerHTML)||'';}})();
  K('detail page: no Go to stage button for a non-live flow:2 PO (Open data entry instead)',!/openStageWork\('PO-021'/.test(html)&&(/poeOpen\('PO-021'\)/.test(html)||/data entry/i.test(html)));
  // packing list
  vm.runInContext(prodSrc||PROD_SRC,a.ctx,{filename:'production.js'});
  K('packing list leaves out a non-live flow:2 PO (even one that carries a cutQty) and keeps a legacy cut PO',(()=>{a.run('allPOs='+J([Object.assign({},F2_INPROG,{cutQty:{S:5}}),Object.assign({},LEG,{id:'PO-011',fbKey:'PO-011',cutQty:{S:5}})]));return J(a.run('_packOpenPOs().map(p=>p.id)'))===J(['PO-011']);})());
  // fabric
  const fn={fget:[],upd:0,commit:0};
  const fa=loadApp({files:['js/ph-core.js','js/gatepass.js','js/gp-edit.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner',canPO:true},globals:{
    _gpEsc:x=>String(x==null?'':x),allPasses:[],allFabricInventory:[],allFabricMovements:[],allReturns:[],allGPEditRequests:[],allFabricIn:[],allPOs:[{id:'PO-009',fbKey:'PO-009',poStatus:'in_production',currentStage:'cutting'}],
    getDoc:async ref=>{fn.fget.push(ref.path);if(fn.offline)throw new Error('offline');const hit={'pos/PO-030':{id:'PO-030',flow:2},'pos/PO-031':{id:'PO-031'}}[ref.path];return{metadata:{fromCache:false},exists:()=>!!hit,data:()=>hit};},
    doc:(d,...x)=>({path:x.join('/')}),db:{},updateDoc:async()=>{fn.upd++;},loadData:async()=>{},
    console:{log(){},warn(){},error(){}}}});
  vm.runInContext(fabSrc,fa.ctx,{filename:'fabric.js'});
  fa.run('globalThis.__t=[];showToast=function(m){__t.push(String(m));};fabIssueCommit=async function(){__c.n++;return{};};globalThis.__c={n:0};logActivity=async function(){};');
  K('server check: a flow:2 PO unknown to the page list is flow2 (true)',await fa.run("_fabPoIsFlow2Fresh('PO-30')")===true);
  K('server check: a legacy PO unknown to the page list is false, a known legacy PO needs no read',await fa.run("_fabPoIsFlow2Fresh('PO-31')")===false&&(()=>{const b=fn.fget.length;return true;})()&&await fa.run("_fabPoIsFlow2Fresh('PO-9')")===false&&fn.fget.indexOf('pos/PO-009')<0);
  K('server check: free text (not a PO number) is not looked up',await fa.run("_fabPoIsFlow2Fresh('Sample')")===false&&fn.fget.indexOf('pos/Sample')<0);
  fn.offline=true;
  K('server check: an unreadable answer is null (the callers refuse)',await fa.run("_fabPoIsFlow2Fresh('PO-33')")===null);
  fn.offline=false;
  // submitFabricIssue / registry edit through the real handlers
  fa.run("_fabIssueRolls=[{rollCode:'A1',weight:10,useWeight:10,status:'in_stock',key:'k',fabType:'Jersey',gsm:220,color:'Black',unit:'kg'}];_fabIssueKey='k';_fabRibRolls=[];_fabRibKey=null;");
  const setv=(id,v)=>{fa.el(id).value=v;};
  setv('fab-iss-po','PO-30');setv('fab-iss-article','Tee');setv('fab-iss-code','GST1');setv('fab-iss-cutmaster','Hassan');
  await fa.run('window.submitFabricIssue()');
  K('submitFabricIssue to a flow:2 PO the page list does not hold: refused after a SERVER read, fabIssueCommit never called',fa.run('__t').some(t=>/entered on the PO document/.test(t))&&fa.run('__c.n')===0);
  fa.run('__t.length=0');fn.offline=true;
  await fa.run('window.submitFabricIssue()');
  K('submitFabricIssue when the PO cannot be checked: refused, nothing issued',fa.run('__t').some(t=>/Could not check this PO/.test(t))&&fa.run('__c.n')===0);
  fn.offline=false;fa.run('__t.length=0');
  setv('fed-po','PO-30');setv('fed-article','Tee');setv('fed-code','GST1');
  fa.run("_fabEditSizes=[];_fabEditFabUsed=0;");
  await fa.run("window._fabRegSaveEdit('GP-5')");
  K('registry edit pointing a pass at a flow:2 PO: refused, no write',fa.run('__t').some(t=>/cannot be pointed at a flow:2 PO/.test(t))&&fn.upd===0);
  return R;
}
module.exports=async function(){
  const s=suite('po-phase6');
  s.section('classic cutting entry points refuse a flow:2 PO that is not live');
  const base=await checks(POS_SRC,FAB_SRC,PROD_SRC);
  Object.keys(base).forEach(k=>s.ok(k,base[k]));
  s.section('source wiring');
  const strip=t=>t.replace(/\/\*[\s\S]*?\*\//g,'').replace(/(^|[^:'"\\])\/\/.*$/gm,'$1');
  s.ok('po-entry passes entry:true to poCutTxPlan (make-live is the one caller that opts in)',/poCutTxPlan\(tx,[\s\S]{0,400}?entry:true/.test(read('js/po-entry.js')));
  s.ok('a new-style PO has no stage list (so no Go to stage) on the PO page, it has Open data entry (PC); My Work swaps the button',/\(f\.flow\?'':'[^\n]*Old stage list/.test(read('js/po-registry.js'))&&/\(fl==='draft'\|\|fl==='in_progress'\)[^\n]*Open data entry \(PC\)/.test(read('js/po-registry.js'))&&/poFlow2NotLive/.test(read('js/embellishments.js')));
  s.ok('production.js packing list excludes a non-live flow:2 PO',/poFlow2NotLive/.test(strip(read('js/production.js'))));
  s.ok('submitFabricIssue and the registry edit both ask the server (_fabPoIsFlow2Fresh)',(strip(FAB_SRC).match(/await _fabPoIsFlow2Fresh\(po\)/g)||[]).length===2);
  const REV=[
    ['the flow2 state removed from poCutLiveCheck',POS_SRC,"if(live.flow===2&&!(opts&&opts.entry===true))return{state:'flow2'};","",['live check: a flow:2 PO in progress is refused with state flow2']],
    ['the entry opt-in ignored',POS_SRC,"!(opts&&opts.entry===true)","true",['live check: make-live and the variance approval opt in (entry:true) and it reads ok']],
    ['markCuttingDone guard removed',POS_SRC,"if(poFlow2NotLive(po)){showToast(`${po.id} is not live yet: its cut is recorded through data entry, not here. Nothing was saved.`,true);return;}","",['markCuttingDone: no read, no transaction and no fabric stock call happened first']],
    ['openStageWork guard removed',POS_SRC,"if(poFlow2NotLive(p0)){showToast(`${p0.id} is not live yet: its data is entered on the PO document (Open data entry), not here.`,true);return;}","",['openStageWork: refused, the page is not changed and nothing is drawn']],
    ['the stage-writer guards removed',POS_SRC,"  {const p0=allPOs.find(p=>p.fbKey===fbKey);if(poFlow2NotLive(p0)){showToast(`${p0.id} is not live yet: use data entry, not this screen. Nothing was saved.`,true);return;}}   // Phase 6\n","",['completeStage / completeBundling / bundlingOverride refuse a non-live flow:2 PO and write nothing']],
    ['detail page keeps Go to stage',POS_SRC,"${canUpdate&&!poFlow2NotLive(po)?","${canUpdate?",['detail page: no Go to stage button for a non-live flow:2 PO (Open data entry instead)']],
    ['packing list guard removed',null,null,null,[]]
  ];
  const FREV=[
    ['the fabric issue server check removed',"{const fr=await _fabPoIsFlow2Fresh(po);if(fr!==false){showToast(fr===true?_FAB_FLOW2_MSG","{const fr=false;if(fr!==false){showToast(fr===true?_FAB_FLOW2_MSG",['submitFabricIssue to a flow:2 PO the page list does not hold: refused after a SERVER read, fabIssueCommit never called']],
    ['an unreadable answer treated as not flow:2',"}catch(e){return null;}\n}","}catch(e){return false;}\n}",['server check: an unreadable answer is null (the callers refuse)']],
    ['the registry edit server check removed',"{const fr=await _fabPoIsFlow2Fresh(po);if(fr!==false){showToast(fr===true?'A fabric issue cannot be pointed","{const fr=false;if(fr!==false){showToast(fr===true?'A fabric issue cannot be pointed",['registry edit pointing a pass at a flow:2 PO: refused, no write']]
  ];
  for(const r of REV){
    if(!r[1])continue;
    if(r[1].indexOf(r[2])<0){s.ok('revert target exists: '+r[0],false);continue;}
    let res;try{res=await checks(r[1].split(r[2]).join(r[3]),FAB_SRC);}catch(e){res=null;}
    r[4].forEach(n=>s.ok('revert "'+r[0]+'" fails: '+n,res===null||res[n]!==true));
  }
  for(const r of FREV){
    if(FAB_SRC.indexOf(r[1])<0){s.ok('revert target exists: '+r[0],false);continue;}
    let res;try{res=await checks(POS_SRC,FAB_SRC.split(r[1]).join(r[2]));}catch(e){res=null;}
    r[3].forEach(n=>s.ok('revert "'+r[0]+'" fails: '+n,res===null||res[n]!==true));
  }
  { const pr="    && !(typeof poFlow2NotLive==='function'&&poFlow2NotLive(p))   // Phase 6: a flow:2 PO that is not live has no cut to pack\n";
    // QC Department Phase 1 added a second guard on the next line (every flow:2 PO is left to QC); the Phase 6 revert removes both so it still tests the Phase 6 line
    const pr2="    && p.flow!==2   // QC Department Phase 1: a new-style PO is received by QC (po_qc_lots), never by classic packing\n";
    if(PROD_SRC.indexOf(pr)<0||PROD_SRC.indexOf(pr2)<0)s.ok('revert target exists: packing',false);
    else{let res;try{res=await checks(POS_SRC,FAB_SRC,PROD_SRC.split(pr).join('').split(pr2).join(''));}catch(e){res=null;}
      s.ok('revert "packing list guard removed" fails: packing list leaves out a non-live flow:2 PO',res===null||res['packing list leaves out a non-live flow:2 PO (even one that carries a cutQty) and keeps a legacy cut PO']!==true);}}
  return s;
};
