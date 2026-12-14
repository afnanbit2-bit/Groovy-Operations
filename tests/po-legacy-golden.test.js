/* ─────────────────────────────────────────────────────────────────────────
   Legacy PO golden tests (PO flow redesign, Phase 0 "safety net").

   WHY. A later phase adds a new PO model (`flow:2`). Every PO already in
   production has NO `flow` key and must behave exactly as it does today. This
   suite freezes today's behaviour: ~30 legacy-shaped PO fixtures are run
   through the CURRENT functions that decide status, stage, next action,
   pipeline counts, the registry row and its actions, the print button / info /
   data handed to the print engine, the job-copy buttons — plus the complete
   write set of markCuttingDone and the gate pass submitFabricIssue writes. The
   outputs live in tests/fixtures/po-legacy-golden.json and are compared byte
   for byte. A failure names the fixture and the function.

   REGENERATE (only against code you trust, never to make a red run green):
       PO_WRITE_GOLDEN=1 node tests/run.js po-legacy-golden
   The normal run never writes the file.

   WHAT IS CAPTURED: fixtures are plain objects shaped like pos documents as
   submitPO / markCuttingDone / phBuildIssuedPo write them (read from the code
   and the existing suites), NOT live documents. Date is pinned (NOW below);
   the print-log date and the gate pass `date` (the latter is the DEVICE's local
   day, not PKT: observed here, not changed) are zone-dependent, so the pinned
   instant is 12:00 UTC, which gives the same day in every zone from UTC-11 to
   UTC+11:59. Verified under UTC, Asia/Karachi, America/Los_Angeles; it differs
   under Pacific/Kiritimati (UTC+14), which no real device here uses.
   NOT CAPTURED: anything needing a browser or the real SDK.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const {installMint}=require('./mint-helper');

const GOLDEN_FILE=path.join(ROOT,'tests/fixtures/po-legacy-golden.json');
const NOW=Date.UTC(2026,9,20,12,0,0);              // 20 Oct 2026 12:00 UTC
class FixedDate extends Date{constructor(...a){if(a.length===0)super(NOW);else super(...a);}static now(){return NOW;}}
const clone=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
// Canonical JSON: object keys sorted, arrays kept in order.
function canon(v){
  if(v===null||typeof v!=='object')return JSON.stringify(v===undefined?null:v);
  if(Array.isArray(v))return '['+v.map(canon).join(',')+']';
  return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}';
}
const D=n=>NOW-n*86400000;

/* ── the fixtures ──────────────────────────────────────────────────────── */
const STAGE_KEYS=['cutting','bundling','stitching','printing','washing','qc'];
function stagesDone(upTo){
  const s={};let hit=false;
  STAGE_KEYS.forEach((k,i)=>{
    const done=upTo>i;
    s[k]={done,doneAt:done?new Date(D(20-i*2)).toISOString():null,doneBy:done?'Uzaib':null,dueDate:'',notes:''};
  });
  return s;
}
let _seq=0;
function base(id,o){
  _seq++;
  return Object.assign({
    fbKey:id,id:id,ts:D(30-_seq),name:'Live In Pants '+_seq,code:'GD0'+String(10+_seq),pattern:'',qty:100,sizes:{XS:0,S:20,M:40,L:30,XL:10,'2XL':0},
    ratio:'2:4:3:1',fabric:'Denim 12oz',fabricCode:'FAB-D12',store:'Main',totalRoll:'12',fabrics:[],
    imgFront:'https://res.cloudinary.com/x/'+id+'.jpg',imgBack:'',poStatus:'in_production',currentStage:'cutting',stages:stagesDone(0),
    bundlingParts:[{name:'Full Garment',notes:'',dest:'Warehouse'}],embellishment:{required:false},
    jobCopies:{embroidery:false,printing:false,washing:false},notes:'',createdBy:'Afnan',createdAt:'2026-10-0'+(1+_seq%9)
  },o||{});
}
const CUT=(o)=>Object.assign({cutQty:{XS:0,S:20,M:40,L:30,XL:10,'2XL':0},cutBySize:{XS:0,S:20,M:40,L:30,XL:10,'2XL':0},cutBy:'Uzaib',cutAt:new Date(D(8)).toISOString(),cutDate:'2026-10-12',bundleIds:['B-0001','B-0002'],totalWeight:55,avgPerUnit:'550g',fabricConsumed:{fabType:'Denim',gsm:300,color:'Blue',rollCodes:['R1','R2'],qty:55}},o||{});
function fixtures(){
  _seq=0;
  const F={};
  const add=(name,po)=>{F[name]=po;};
  const legacyNoStatus=base('PO-001',{});delete legacyNoStatus.poStatus;delete legacyNoStatus.currentStage;add('legacy_no_status_no_stage',legacyNoStatus);
  const legacyCut=base('PO-002',{});delete legacyCut.poStatus;add('legacy_no_status_at_cutting',legacyCut);
  const legacyDone=base('PO-003',Object.assign(CUT(),{currentStage:'completed',stages:stagesDone(6)}));delete legacyDone.poStatus;add('legacy_no_status_completed_stage',legacyDone);
  add('reserved_explicit',base('PO-004',{poStatus:'reserved',currentStage:null}));
  add('reserved_with_fabric_rolls',base('PO-005',{poStatus:'reserved',currentStage:null,fabrics:[{fabType:'Denim',gsm:300,color:'Blue',rollCodes:['R1','R2'],qty:55}]}));
  add('in_production_cutting',base('PO-006',{releasedAt:new Date(D(12)).toISOString()}));
  add('in_production_cutting_released_number',base('PO-007',{releasedAt:D(10)}));
  add('in_production_bundling',base('PO-008',Object.assign(CUT(),{currentStage:'bundling',stages:stagesDone(1)})));
  add('in_production_stitching',base('PO-009',Object.assign(CUT(),{currentStage:'stitching',stages:stagesDone(2)})));
  add('in_production_printing',base('PO-010',Object.assign(CUT(),{currentStage:'printing',stages:stagesDone(3),embellishment:{required:true,recipeStatus:'locked',articleCode:'GD020'},jobCopies:{embroidery:true,printing:true,washing:false}})));
  add('in_production_washing',base('PO-011',Object.assign(CUT(),{currentStage:'washing',stages:stagesDone(4)})));
  add('in_production_qc',base('PO-012',Object.assign(CUT(),{currentStage:'qc',stages:stagesDone(5),packingReceipts:[{size:'S',qty:10,at:D(1)},{size:'M',qty:20,at:D(1)}]})));
  add('completed',base('PO-013',Object.assign(CUT(),{poStatus:'complete',currentStage:'completed',stages:stagesDone(6),stockTransfers:[{size:'S',qty:20},{size:'M',qty:40}]})));
  add('cancelled_from_cutting',base('PO-014',{poStatus:'cancelled',currentStage:null,cancelledAt:new Date(D(3)).toISOString(),cancelledBy:'Afnan',cancelledReason:'wrong fabric',cancelledFromStatus:'in_production',cancelledFromStage:'cutting'}));
  add('cancelled_from_stitching_cut_done',base('PO-015',Object.assign(CUT(),{poStatus:'cancelled',currentStage:null,stages:stagesDone(2),cancelledAt:new Date(D(2)).toISOString(),cancelledBy:'Mustafa',cancelledReason:'buyer pulled out',cancelledFromStatus:'in_production',cancelledFromStage:'stitching'})));
  add('cut_override_present',base('PO-016',Object.assign(CUT({cutQty:{XS:0,S:40,M:80,L:60,XL:20,'2XL':0}}),{currentStage:'bundling',stages:stagesDone(1),cutOverride:{by:'afnan',at:new Date(D(9)).toISOString(),reason:'extra fabric',usedAt:new Date(D(8)).toISOString(),actualTotal:200,pct:200}})));
  add('cut_done_fabric_consume_failed',base('PO-017',Object.assign(CUT({fabricConsumed:undefined}),{currentStage:'bundling',stages:stagesDone(1),fabricConsumeFailed:{rollCodes:['R9'],partial:false,error:'1 roll not deducted (R9)',code:'fabric/rolls-skipped',at:new Date(D(8)).toISOString(),by:'Uzaib'}})));
  add('issued_from_draft',base('PO-018',{fromDraftId:'DRAFT-1760000000000-ab12',enteredBy:'uzaib',issuedBy:'mustafa',season:'winter',releasedAt:D(6),ts:D(6)}));
  add('print_log_before_and_after_cut',base('PO-019',Object.assign(CUT(),{currentStage:'bundling',stages:stagesDone(1),printLog:[{at:D(9),by:'afnan',byName:'Afnan',stage:'before-cut'},{at:D(5),by:'mustafa',byName:'Mustafa',stage:'after-cut'}]})));
  add('instructions_snapshot',base('PO-020',{instructions:{placements:[{en:'Left chest',ur:'',side:'front'}],pantones:[{system:'C',code:'485',name:'Red',hex:'#DA291C',use:'logo'}],embroidery:[],notes:{en:'wash cold',ur:''},reason:''},instructionsRev:3,instructionsAt:D(7),fromDraftId:'DRAFT-1760000000001-cd34',issuedBy:'mustafa',enteredBy:'uzaib'}));
  add('bare_digit_id',base('090',{fbKey:'090',id:'090'}));
  add('job_copies_partial',base('PO-021',{jobCopies:{embroidery:true,printing:false,washing:true}}));
  add('job_copies_absent_legacy',(function(){const p=base('PO-022',{});delete p.jobCopies;return p;})());
  add('job_copies_all_off',base('PO-023',{jobCopies:{embroidery:false,printing:false,washing:false}}));
  add('qty_mismatch_damage_flag_embellishment_missing',base('PO-024',{qty:120,damageFlagged:true,embellishment:{required:true,recipeStatus:'missing',articleCode:'GD099'},jobCopies:{embroidery:true,printing:false,washing:false}}));
  add('unknown_stage',base('PO-025',{currentStage:'dispatch'}));
  add('released_from_reserve_iso',base('PO-026',{poStatus:'in_production',currentStage:'cutting',releasedAt:new Date(D(14)).toISOString(),releasedBy:'Mustafa'}));
  add('pattern_hub_fields',base('PO-027',{patternId:'ptn_1',patternCode:'PTN-0007',patternHook:'Hook 3 / Slot 2',pattern:'Boxy tee'}));
  add('junk_qty_and_sizes',base('PO-028',{qty:'abc',sizes:null,currentStage:'stitching',stages:stagesDone(2)}));
  add('cut_done_no_cutat',base('PO-029',{currentStage:'bundling',stages:stagesDone(1),cutQty:{S:20,M:40,L:30,XL:10}}));
  add('completed_cancel_fields_absent_poStatus_complete',base('PO-030',Object.assign(CUT(),{poStatus:'complete',currentStage:'completed',stages:stagesDone(6),printLog:[{at:D(2),by:'afnan',byName:'Afnan',stage:'after-cut'}]})));
  return F;
}

/* ── the pure + print capture, in ONE app (shared.js, pos.js, ph-core, por, registry) ─ */
function fakeDb(){
  const store=new Map();
  const ref=(c,i)=>({path:c+'/'+i});
  const api={
    db:{},collection:(_d,c)=>({col:c}),
    doc:(_d,c,i)=>ref(c,i),
    query:(c,...cs)=>({col:c.col,cs}),where:(f,op,v)=>({f,op,v}),
    getDocs:async q=>{
      const docs=[];
      store.forEach((v,k)=>{const i=k.indexOf('/');if(k.slice(0,i)!==q.col)return;if((q.cs||[]).every(w=>w.op!=='=='||v[w.f]===w.v))docs.push({id:k.slice(i+1),data:()=>clone(v)});});
      return{docs,empty:!docs.length,size:docs.length,metadata:{fromCache:false}};
    },
    runTransaction:async(_d,fn)=>{
      const w=[];
      const tx={get:async r=>({exists:()=>store.has(r.path),data:()=>clone(store.get(r.path))}),update(r,data){w.push([r,data]);return tx;},set(r,data){w.push([r,data]);return tx;}};
      const out=await fn(tx);
      w.forEach(([r,data])=>store.set(r.path,Object.assign({},store.get(r.path)||{},clone(data))));
      return out;
    }
  };
  return{store,api};
}
const OWNER={uid:'u1',u:'afnan',name:'Afnan',role:'owner',canPO:true,stages:null};
const WORKER={uid:'u9',u:'haris',name:'Haris',role:'worker',stages:['qc']};

const PURE_FN=`(function(po,idxs,now){
  const out={};
  const T=(k,f)=>{try{out[k]=f();}catch(e){out[k]={threw:String(e&&e.message||e)};}};
  T('poStatusOf',()=>poStatusOf(po));
  T('phStageOf',()=>phStageOf(po));
  T('phPoUnits',()=>phPoUnits(po));
  T('phNextAction_noctx',()=>phNextAction(po,{}));
  T('phNextAction_hasFabricIssue_false',()=>phNextAction(po,{hasFabricIssue:false}));
  T('phNextAction_hasFabricIssue_true',()=>phNextAction(po,{hasFabricIssue:true}));
  T('phPipeline_single',()=>phPipeline([po]));
  T('_poJobCopyKinds',()=>_poJobCopyKinds(po));
  T('_poJobCopiesHTML',()=>_poJobCopiesHTML(po));
  T('_poPdfData',()=>_poPdfData(po));
  T('poPrintButtonHTML_open',()=>window.poPrintButtonHTML(po,false));
  T('poPrintButtonHTML_cancelled',()=>window.poPrintButtonHTML(po,true));
  T('poPrintInfoHTML',()=>window.poPrintInfoHTML(po));
  ['empty','full'].forEach(function(name){
    const idx=idxs[name];
    T('porFacts_'+name,()=>{const f=porFacts(po,idx,{now:now});const c=Object.assign({},f);delete c.po;return c;});
    const f=porFacts(po,idx,{now:now});
    f.progress=porProgress(f);f.age=porAge(f,now);f.delay=porDelay(f,{now:now});f.needs=porNeeds(f,{now:now,stuckDays:7,noFabricDays:3});
    T('porProgress_'+name,()=>f.progress);T('porAge_'+name,()=>f.age);T('porDelay_'+name,()=>f.delay);T('porNeeds_'+name,()=>f.needs);
    T('porRowHTML_'+name,()=>porRowHTML(f));
    T('porActionsFor_'+name+'_owner',()=>{session=ownerS;return porActionsFor(f);});
    T('porActionsFor_'+name+'_worker',()=>{session=workerS;return porActionsFor(f);});
    session=ownerS;
  });
  return JSON.stringify(out);
})`;

async function capturePure(F){
  const db=fakeDb();
  const a=loadApp({files:['js/shared.js','js/auth.js','js/pos.js','js/po-print.js','js/ph-core.js','js/por-core.js','js/po-registry.js'],currentPage:'dashboard',
    globals:Object.assign({},db.api,{Date:FixedDate,localStorage:{getItem:()=>null,setItem(){},removeItem(){}}})});
  a.run('var ownerS='+JSON.stringify(OWNER)+',workerS='+JSON.stringify(WORKER)+';session=ownerS;');
  a.run('globalThis.__toasts=[];showToast=function(m){__toasts.push(String(m));};');
  a.run('globalThis.__printed=[];window.__usePrintEngine=true;window.printDocument=async function(o){__printed.push(JSON.parse(JSON.stringify(o)));return {ok:true};};');
  a.run('globalThis.__cap='+PURE_FN);
  const out={};
  const names=Object.keys(F);
  const poIdx=po=>({
    empty:a.run('porIndex({passes:[],bundles:[],marks:[],jobs:[],recon:[]})'),
    full:a.run('porIndex('+JSON.stringify({
      passes:[{gpType:'fabric',poId:po.id,ts:D(7),date:'2026-10-13',cutMaster:'Hassan',totalWeight:55}],
      bundles:[{poId:po.id,bundleId:'B-1',stitchingDone:true}],
      marks:[{fbKey:po.fbKey,marks:{priority:'urgent',hold:{reason:'waiting trims'}}}],
      jobs:[{fbKey:po.fbKey,plannedCutDate:'2026-10-15'}],
      recon:[]})+')')
  });
  for(const n of names){
    const po=F[n];
    const o=JSON.parse(a.ctx.__cap(a.run('('+JSON.stringify(po)+')'),poIdx(po),NOW));
    // the full print entry: generatePOPdf -> poPrintRun -> printDocument + the print log
    db.store.clear();
    db.store.set('pos/'+po.fbKey,clone(po));
    (po.bundleIds||[]).forEach((bid,i)=>db.store.set('bundles/'+bid,{bundleId:bid,bundleNumber:i+1,poId:po.id,size:['S','M','L','XL'][i%4],units:20+i}));
    a.run('allPOs=['+JSON.stringify(po)+'];__printed.length=0;__toasts.length=0;');
    await a.run("window.generatePOPdf("+JSON.stringify(po.fbKey)+")");
    o.generatePOPdf_printDocument=a.run('JSON.parse(JSON.stringify(__printed))');
    o.generatePOPdf_printLogAfter=clone((db.store.get('pos/'+po.fbKey)||{}).printLog||null);
    o.generatePOPdf_toasts=a.run('JSON.parse(JSON.stringify(__toasts))');
    out[n]=o;
  }
  return out;
}

/* ── markCuttingDone: the complete write set ──────────────────────────── */
function cutStore(seed){
  const docs=new Map();const rec={commits:[],plain:[]};
  Object.keys(seed).forEach(p=>docs.set(p,clone(seed[p])));
  const dref=(c,i)=>({_p:c+'/'+i,_c:c});
  const setPath=(obj,p,val)=>{const ks=p.split('.');let o=obj;for(let i=0;i<ks.length-1;i++){if(typeof o[ks[i]]!=='object'||o[ks[i]]===null)o[ks[i]]={};o=o[ks[i]];}o[ks[ks.length-1]]=val;};
  const snap=p=>({id:p.split('/')[1],exists:()=>docs.has(p),data:()=>clone(docs.get(p))});
  const api={
    doc:(_a,c,i)=>dref(c,i),collection:(_d,n)=>({_c:n}),
    query:(c,...cons)=>({_c:c._c,cons:cons.filter(Boolean)}),where:(f,op,v)=>({k:'where',f,op,v}),orderBy:()=>({k:'o'}),limit:()=>({k:'l'}),
    getDocs:async q=>({docs:[...docs.keys()].filter(p=>p.indexOf(q._c+'/')===0).filter(p=>(q.cons||[]).every(c=>c.k!=='where'||docs.get(p)[c.f]===c.v)).map(p=>({id:p.split('/')[1],data:()=>clone(docs.get(p))}))}),
    getDoc:async r=>snap(r._p),
    updateDoc:async(r,patch)=>{rec.plain.push({op:'update',path:r._p,data:clone(patch)});},
    setDoc:async(r,data)=>{rec.plain.push({op:'set',path:r._p,data:clone(data)});},
    addDoc:async()=>({id:'new'}),deleteDoc:async()=>{},
    runTransaction:async(_d,fn)=>{
      const ws=[];
      const tx={
        get:async r=>snap(r._p),
        set(r,data,o){ws.push({op:'set',path:r._p,data:clone(data),merge:!!(o&&o.merge)});return tx;},
        update(r,patch){ws.push({op:'update',path:r._p,data:clone(patch)});return tx;},
        delete(r){ws.push({op:'delete',path:r._p});return tx;}
      };
      const res=await fn(tx);
      ws.forEach(w=>{
        if(w.op==='set'){if(w.merge&&docs.has(w.path))docs.set(w.path,Object.assign(clone(docs.get(w.path)),w.data));else docs.set(w.path,w.data);}
        else if(w.op==='update'){const cur=clone(docs.get(w.path));Object.keys(w.data).forEach(k=>setPath(cur,k,clone(w.data[k])));docs.set(w.path,cur);}
        else docs.delete(w.path);
      });
      if(ws.length)rec.commits.push(ws);
      return res;
    }
  };
  return{docs,rec,api};
}
async function captureCut(){
  const sh=fs.readFileSync(path.join(ROOT,'js/shared.js'),'utf8');
  const STAGES=/const STAGES=\[[\s\S]*?\n\];/.exec(sh)[0];
  const scenarios={
    plain_legacy_at_cutting:{po:base('PO-001',{qty:100,sizes:{S:50,M:50},id:'PO-001',fbKey:'PO-001'}),inv:null,fab:false},
    with_fabric_rolls_deducted:{po:base('PO-001',{qty:100,sizes:{S:50,M:50},id:'PO-001',fbKey:'PO-001'}),inv:[{_id:'k',fabType:'Denim',gsm:300,color:'Blue',unit:'kg',totalWeight:100,rolls:[{rollCode:'R1',weight:20,status:'in_stock'},{rollCode:'R2',weight:30,status:'in_stock'}]}],fab:true},
    cut_inside_owner_override:{po:base('PO-001',{qty:100,sizes:{S:50,M:50},id:'PO-001',fbKey:'PO-001',cutOverride:{by:'afnan',at:'2026-10-09T10:00:00.000Z',reason:'extra'}}),inv:null,fab:false,qty:{S:100,M:100}}
  };
  const out={};
  for(const name of Object.keys(scenarios)){
    const sc=scenarios[name];
    const st=cutStore({['pos/PO-001']:sc.po,'counters/main':{pos:1,gatepasses:0,bundles:40}});
    const fabCalls=[],embCalls=[];
    const q=sc.qty||{S:50,M:50};
    const a=loadApp({files:['js/pos.js'],session:OWNER,globals:Object.assign({},st.api,{
      Date:FixedDate,currentPage:'stage-work',allPOs:[],allPasses:[],allReturns:[],allFabricIn:[],allGPEditRequests:[],allFabricMovements:[],
      allFabricInventory:sc.inv||[],currentBundles:[],viewingPO:null,stageWorkPO:null,
      cutState:{poId:'PO-001',actualQty:Object.assign({XS:0,S:0,M:0,L:0,XL:0,'2XL':0},q),pendingBundles:[{tempId:1,size:'S',units:Math.round(q.S*0.6)},{tempId:2,size:'S',units:q.S-Math.round(q.S*0.6)},{tempId:3,size:'M',units:q.M}]},
      _fabInvUpsert:async x=>{fabCalls.push(clone(x));return{movCodes:x.removeRollCodes,movQty:0,skipped:[]};},
      embOnCuttingDone:async(p,s)=>{embCalls.push(clone({po:p,sizes:s}));}
    })});
    a.run(STAGES+';const STAGE_KEYS=STAGES.map(s=>s.key);');
    a.ctx.window.showPage=()=>{};
    a.run('allPOs=['+JSON.stringify(sc.po)+']');
    if(sc.fab){a.el('cut-fab-stock').value='k';a.el('cut-weight').value='50';a.el('cut-rolls').value='2';a.run("_cutFabRolls=[{rollCode:'R1',weight:20},{rollCode:'R2',weight:30}]");}
    await a.run("window.markCuttingDone('PO-001')");
    out[name]={commits:st.rec.commits,plainWrites:st.rec.plain,fabricEngineCalls:fabCalls,embellishmentCalls:embCalls,toasts:a.state.toasts.slice(),activity:a.state.activity.slice()};
  }
  return out;
}

/* ── submitFabricIssue: the gate-pass document and the stock writes ───── */
function fabFs(){
  const store=new Map();let auto=0;
  const ref=p=>({path:p,id:p.split('/').pop()});
  const apply=b=>{const p=b.ref.path;if(b.op==='delete'){store.delete(p);return;}if(b.op==='update'||(b.op==='set'&&b.merge))store.set(p,Object.assign({},store.get(p)||{},b.data));else store.set(p,b.data);};
  const api={
    db:{__db:1},collection:(_d,n)=>({__coll:n}),
    doc:(a,...segs)=>(a&&a.__coll)?ref(a.__coll+'/auto'+(++auto)):ref(segs.join('/')),
    runTransaction:async(_d,fn)=>{
      const buf=[];let wrote=false;
      const tx={get:async r=>{if(wrote)throw new Error('read after write');return{exists:()=>store.has(r.path),data:()=>clone(store.get(r.path))};},
        set(r,data,o){wrote=true;buf.push({op:'set',ref:r,data:clone(data),merge:!!(o&&o.merge)});return tx;},
        update(r,data){wrote=true;buf.push({op:'update',ref:r,data:clone(data)});return tx;},
        delete(r){wrote=true;buf.push({op:'delete',ref:r});return tx;}};
      await fn(tx);buf.forEach(apply);
    },
    setDoc:async(r,data)=>{store.set(r.path,clone(data));},
    updateDoc:async(r,data)=>{store.set(r.path,Object.assign({},store.get(r.path)||{},clone(data)));},
    deleteDoc:async r=>{store.delete(r.path);},
    getDocs:async c=>({metadata:{fromCache:false},docs:[...store.keys()].filter(k=>k.startsWith(c.__coll+'/')).map(k=>({id:k.split('/').pop(),data:()=>clone(store.get(k))}))})
  };
  return{store,api};
}
async function captureFabricIssue(){
  const K1='jersey__220gsm__black',K2='twill__300gsm__navy',K3='rib__250gsm__black';
  const roll=(c,w)=>({rollCode:c,weight:w,gsm:220,unit:'kg',status:'in_stock',sourceFabId:'FAB-001'});
  const scenarios={
    single_fabric_issue:{picks:[[K1,'Jersey',220,'Black','A1',10]],rib:null},
    two_fabrics_and_rib:{picks:[[K1,'Jersey',220,'Black','A1',10],[K2,'Twill',300,'Navy','B1',30]],rib:['RB1',4]}
  };
  const out={};
  for(const name of Object.keys(scenarios)){
    const sc=scenarios[name];
    const f=fabFs();
    const a=loadApp({files:['js/gatepass.js','js/gp-edit.js','js/fabric.js'],session:OWNER,globals:Object.assign({},f.api,{
      Date:FixedDate,_gpEsc:s=>String(s==null?'':s),allPasses:[],allFabricInventory:[],allFabricMovements:[],allReturns:[],allGPEditRequests:[],allFabricIn:[],allPOs:[],
      currentPage:'',_fabInvDrillKey:null,_fabInvFilter:'all',_fabInvCatFilter:'',_fabInvSearchQ:'',loadData:async()=>{},
      console:{log(){},error(){},warn(){},info(){}},
      logActivity:async(act,detail)=>{a.state.activity.push({action:act,detail});},
      confirm:()=>true})});
    installMint(a);
    const seed=(rolls,key,type,gsm,color)=>{const d={key,fabType:type,gsm,color,unit:'kg',rolls:clone(rolls),totalWeight:rolls.reduce((n,r)=>n+r.weight,0),lastMovementAt:1};f.store.set('fabric_inventory/'+key,d);a.ctx.allFabricInventory.push(Object.assign(clone(d),{_id:key}));};
    seed([roll('A1',10),roll('A2',20)],K1,'Jersey',220,'Black');
    seed([roll('B1',30)],K2,'Twill',300,'Navy');
    seed([roll('RB1',4)],K3,'Rib',250,'Black');
    a.ctx.__picks=sc.picks.map(p=>({rollCode:p[4],weight:p[5],useWeight:p[5],status:'in_stock',key:p[0],fabType:p[1],gsm:p[2],color:p[3],unit:'kg'}));
    a.run('_fabIssueRolls=__picks;_fabIssueKey=__picks[0]&&__picks[0].key;_fabRibRolls=[];_fabRibKey=null');
    if(sc.rib){a.ctx.__rib=[{rollCode:sc.rib[0],weight:sc.rib[1],useWeight:sc.rib[1],status:'in_stock'}];a.run('_fabRibRolls=__rib;_fabRibKey='+JSON.stringify(K3));}
    a.el('fab-iss-po').value='PO-7';a.el('fab-iss-article').value='Two-tone tee';a.el('fab-iss-code').value='GST100';a.el('fab-iss-cutmaster').value='Hassan';
    await a.run('window.submitFabricIssue()');
    const snap={};[...f.store.keys()].sort().forEach(k=>{snap[k]=clone(f.store.get(k));});
    out[name]={store:snap,toasts:a.state.toasts.slice(),activity:a.state.activity.slice()};
  }
  return out;
}

async function captureAll(){
  const F=fixtures();
  return{
    fixtures:Object.keys(F),
    pure:await capturePure(F),
    markCuttingDone:await captureCut(),
    submitFabricIssue:await captureFabricIssue()
  };
}

module.exports=async function(){
  const s=suite('po-legacy-golden');
  const F=fixtures();
  s.section('the fixtures themselves');
  s.ok('about 30 legacy fixtures',Object.keys(F).length>=28&&Object.keys(F).length<=34,String(Object.keys(F).length));
  s.ok('none of them carries a `flow` key (they are legacy POs)',Object.keys(F).every(k=>!('flow' in F[k])));
  const now=await captureAll();
  const nowText=canon(now);
  if(process.env.PO_WRITE_GOLDEN==='1'){
    fs.writeFileSync(GOLDEN_FILE,JSON.stringify(JSON.parse(nowText),null,1)+'\n');
    s.ok('golden written (PO_WRITE_GOLDEN=1) — review the diff before committing it',true);
    return s;
  }
  if(!fs.existsSync(GOLDEN_FILE)){s.ok('the golden file exists (create it ONCE with PO_WRITE_GOLDEN=1 from unmodified code)',false,GOLDEN_FILE);return s;}
  const gold=JSON.parse(fs.readFileSync(GOLDEN_FILE,'utf8'));
  s.section('every fixture x function equals the golden');
  s.eq('the same fixtures are captured',canon(now.fixtures),canon(gold.fixtures));
  Object.keys(gold.pure).forEach(fx=>{
    const g=gold.pure[fx],n=now.pure[fx]||{};
    Object.keys(g).forEach(fn=>{
      const same=canon(n[fn])===canon(g[fn]);
      s.ok(fx+' / '+fn,same,same?'':'now: '+canon(n[fn]).slice(0,300)+'  golden: '+canon(g[fn]).slice(0,300));
    });
    Object.keys(n).filter(fn=>!(fn in g)).forEach(fn=>s.ok(fx+' / '+fn+' is not in the golden',false));
  });
  Object.keys(now.pure).filter(fx=>!(fx in gold.pure)).forEach(fx=>s.ok(fx+' is not in the golden',false));
  s.section('markCuttingDone: the complete write set');
  Object.keys(gold.markCuttingDone).forEach(sc=>{
    ['commits','plainWrites','fabricEngineCalls','embellishmentCalls','toasts','activity'].forEach(k=>{
      const same=canon((now.markCuttingDone[sc]||{})[k])===canon(gold.markCuttingDone[sc][k]);
      s.ok('markCuttingDone / '+sc+' / '+k,same,same?'':'now: '+canon((now.markCuttingDone[sc]||{})[k]).slice(0,400));
    });
  });
  s.section('submitFabricIssue: the gate pass document and every stock write');
  Object.keys(gold.submitFabricIssue).forEach(sc=>{
    ['store','toasts','activity'].forEach(k=>{
      const same=canon((now.submitFabricIssue[sc]||{})[k])===canon(gold.submitFabricIssue[sc][k]);
      s.ok('submitFabricIssue / '+sc+' / '+k,same,same?'':'now: '+canon((now.submitFabricIssue[sc]||{})[k]).slice(0,400));
    });
  });
  s.section('the golden is not trivially empty');
  const st=gold.pure.in_production_qc||{};
  s.ok('it holds real output (a row html with the PO id, a status, a pipeline)',/PO-012/.test(canon(st.porRowHTML_empty))&&st.poStatusOf==='in_production'&&st.phPipeline_single&&st.phPipeline_single.state==='ok');
  s.ok('the cut commit writes three bundles, the counter and the PO',(gold.markCuttingDone.plain_legacy_at_cutting.commits[0]||[]).map(w=>w.path).sort().join(',')==='bundles/B-0041,bundles/B-0042,bundles/B-0043,counters/main,pos/PO-001');
  s.ok('the fabric issue wrote a gate pass',!!gold.submitFabricIssue.single_fabric_issue.store['gatepasses/GP-001']);
  return s;
};
