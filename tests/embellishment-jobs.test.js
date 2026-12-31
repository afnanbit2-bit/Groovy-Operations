/* ─────────────────────────────────────────────────────────────────────────
   Fabric issue → Embellishment job (js/embellishments.js)

   The printing floor used to hear about a PO only when cutting finished, and
   the job it got was sized off what was ORDERED — the caller passed the real
   cut in and the payload read `po.qty`/`po.sizes` instead. This suite holds
   the chain that replaced it: the fabric issue creates the job carrying the
   fabric and the PLANNED cut, cutting-done tops up the SAME job with the
   ACTUAL cut, and the two are never allowed to overwrite each other.

   Everything here DRIVES the real entry points (`embOnFabricIssued`,
   `embOnCuttingDone`) rather than asserting the helpers — the helpers were
   green against the old wiring once already, which is the lesson CLAUDE.md
   records about `_boardsColumnForCard`.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const {loadApp,suite}=require('./harness');
const {makeFs}=require('./gp-fs');

const FILES=['js/shared.js','js/auth.js','js/pos.js','js/vendor-pass.js','js/embellishments.js'];
const SESSION={uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'};
const J=v=>JSON.stringify(v);

/* A PO that needs embellishment. `sizes` is what was ORDERED — deliberately
   different from everything cut below, so a job reading it is visible. */
function po(o){
  return Object.assign({
    id:'PO-001',name:'Live In Pants',code:'GD007',qty:500,
    sizes:{XS:100,S:100,M:100,L:100,XL:100},
    embellishment:{required:true,articleCode:'GD007',articleName:'Live In Pants',
      processType:'rubber',complexityTier:2,ratePerPiece:35,recipeStatus:'locked'}
  },o);
}
/* The gate pass `submitFabricIssue` writes — the fabric-issue record. */
function gp(o){
  return Object.assign({
    id:'GP-010',poId:'PO-001',date:'2026-09-21',cutMaster:'Hassan',
    gpType:'fabric',fabricUnit:'kg',fabricQty:120,
    fabricType:'Denim',fabricGsm:310,fabricColor:'Indigo',rollCodes:['R1','R2'],
    fabrics:[{inventoryKey:'k1',fabType:'Denim',gsm:310,color:'Indigo',unit:'kg',
      rollCodes:['R1','R2'],rollsCount:2,weight:120,avgConsumption:0.6}],
    sizeBreakdown:[{size:'30',qty:80,bundleCount:4},{size:'32',qty:120,bundleCount:6}],
    cutQty:200,plannedQty:200,totalBundles:10
  },o);
}

async function app(globals){
  const a=loadApp({files:FILES,session:SESSION,currentPage:'dashboard',
    globals:Object.assign({localStorage:{getItem:()=>null,setItem(){},removeItem(){}}},globals||{})});
  a.run('session='+J(SESSION));
  a.run('printingDataLoaded=true');       // the loader is not what is under test
  a.run('allPrintingJobs=[];allRecipes=[];allSLAEvents=[]');
  return a;
}
const jobs=a=>a.run('allPrintingJobs.map(j=>({...j}))');

const _pending=[];

_pending.push((async()=>{
  const s=suite('embellishment-jobs');

  // ── the fabric issue creates the job ─────────────────────────────────
  let r={};
  try{
    const a=await app();
    a.run('window.__po='+J(po())+';window.__gp='+J(gp()));
    await a.run('embOnFabricIssued(window.__po,window.__gp)');
    r.jobs=jobs(a);
  }catch(e){r.err=e&&e.message;}

  s.section('a fabric issue creates the job');
  try{
    const j=(r.jobs||[])[0]||{};
    s.eq('no error',r.err,undefined);
    s.eq('exactly one job',(r.jobs||[]).length,1);
    s.eq('carries the PO',j.poNumber,'PO-001');
    s.eq('the article code',j.articleCode,'GD007');
    s.eq('the article name',j.articleName,'Live In Pants');
    s.eq('the cut master',j.cutMaster,'Hassan');
    // The whole point: WHAT WAS CUT, not what was ordered.
    s.eq('the PLANNED cut per size, with the real labels',J(j.plannedSizes),J({'30':80,'32':120}));
    s.eq('planned total',j.plannedTotal,200);
    s.eq('nothing actual yet',j.actualTotal,0);
    s.eq('the display sizes are the plan',J(j.sizeBreakdown),J({'30':80,'32':120}));
    s.eq('and NOT the 500 ordered',j.totalQty,200);
  }catch(e){s.ok('the create block ran',false,e&&e.message);}

  s.section('and the fabric that was picked');
  try{
    const f=((r.jobs||[])[0]||{}).fabricIssues||[];
    s.eq('one issue recorded',f.length,1);
    s.eq('its gate pass',f[0]&&f[0].gpId,'GP-010');
    s.eq('the fabric',J((f[0]&&f[0].items||[])[0]||{}),
      J({type:'Denim',gsm:310,color:'Indigo',unit:'kg',qty:120,rolls:['R1','R2']}));
    s.eq('and the roll codes travel with it',J(((f[0]&&f[0].items||[])[0]||{}).rolls),J(['R1','R2']));
  }catch(e){s.ok('the fabric block ran',false,e&&e.message);}

  // ── cutting done tops up the SAME job ────────────────────────────────
  let c={};
  try{
    const a=await app();
    a.run('window.__po='+J(po())+';window.__gp='+J(gp()));
    await a.run('embOnFabricIssued(window.__po,window.__gp)');
    await a.run("embOnCuttingDone(window.__po,{'30':70,'32':115})");
    c.jobs=jobs(a);
  }catch(e){c.err=e&&e.message;}

  s.section('cutting done tops up the same job');
  try{
    const j=(c.jobs||[])[0]||{};
    s.eq('no error',c.err,undefined);
    s.eq('still ONE job, not a second',(c.jobs||[]).length,1);
    s.eq('the ACTUAL cut is recorded',J(j.actualSizes),J({'30':70,'32':115}));
    s.eq('actual total',j.actualTotal,185);
    // The load-bearing claim of the whole round.
    s.eq('the PLAN is still there beside it',J(j.plannedSizes),J({'30':80,'32':120}));
    s.eq('planned total untouched',j.plannedTotal,200);
    s.eq('the display switches to the actual',J(j.sizeBreakdown),J({'30':70,'32':115}));
    s.eq('and its total',j.totalQty,185);
    s.eq('the stage did NOT move',j.currentStage,'po_received');
  }catch(e){s.ok('the cutting block ran',false,e&&e.message);}

  // ── a second fabric issue adds to the plan ───────────────────────────
  let m={};
  try{
    const a=await app();
    a.run('window.__po='+J(po())+';window.__gp='+J(gp()));
    a.run('window.__gp2='+J(gp({id:'GP-011',fabricColor:'Black',
      fabrics:[{inventoryKey:'k2',fabType:'Denim',gsm:310,color:'Black',unit:'kg',rollCodes:['R9'],rollsCount:1,weight:40,avgConsumption:0.6}],
      sizeBreakdown:[{size:'32',qty:40,bundleCount:2}]})));
    await a.run('embOnFabricIssued(window.__po,window.__gp)');
    await a.run('embOnFabricIssued(window.__po,window.__gp2)');
    await a.run('embOnFabricIssued(window.__po,window.__gp2)');   // the same GP twice
    m.jobs=jobs(a);
  }catch(e){m.err=e&&e.message;}

  s.section('a second fabric issue on one PO');
  try{
    const j=(m.jobs||[])[0]||{};
    s.eq('no error',m.err,undefined);
    s.eq('still one job',(m.jobs||[]).length,1);
    s.eq('the plan ADDS UP',J(j.plannedSizes),J({'30':80,'32':160}));
    s.eq('planned total',j.plannedTotal,240);
    s.eq('both issues recorded',(j.fabricIssues||[]).length,2);
    s.eq('both fabric colours kept',
      J((j.fabricIssues||[]).map(i=>(i.items[0]||{}).color)),J(['Indigo','Black']));
    // Re-delivering the same gate pass must not double the plan.
    s.eq('the same gate pass twice changes nothing',
      J((j.fabricIssues||[]).map(i=>i.gpId)),J(['GP-010','GP-011']));
  }catch(e){s.ok('the multi-issue block ran',false,e&&e.message);}

  // ── a plain garment gets nothing, silently ───────────────────────────
  let n={};
  try{
    const a=await app();
    a.run('window.__po='+J(po({embellishment:{required:false}}))+';window.__gp='+J(gp()));
    const res=await a.run('embOnFabricIssued(window.__po,window.__gp)');
    n.jobs=jobs(a);n.res=res;n.toasts=a.state.toasts.length;
  }catch(e){n.err=e&&e.message;}

  s.section('a PO with no embellishment');
  try{
    s.eq('no error',n.err,undefined);
    s.eq('no job is created',(n.jobs||[]).length,0);
    s.eq('and nothing is returned',n.res,null);
    s.eq('silently — no toast',n.toasts,0);
  }catch(e){s.ok('the non-emb block ran',false,e&&e.message);}

  // ── cutting with no prior issue still creates one ────────────────────
  let o={};
  try{
    const a=await app();
    a.run('window.__po='+J(po()));
    await a.run("embOnCuttingDone(window.__po,{XS:90,S:95})");
    o.jobs=jobs(a);
  }catch(e){o.err=e&&e.message;}

  s.section('cutting done for a PO whose fabric never went through the issue screen');
  try{
    const j=(o.jobs||[])[0]||{};
    s.eq('no error',o.err,undefined);
    s.eq('a job is still created',(o.jobs||[]).length,1);
    s.eq('sized off the ACTUAL cut',J(j.sizeBreakdown),J({XS:90,S:95}));
    s.eq('not the 500 ordered',j.totalQty,185);
    s.eq('no fabric to record',(j.fabricIssues||[]).length,0);
  }catch(e){s.ok('the no-issue block ran',false,e&&e.message);}

  // ── alpha sizes still work exactly as before ─────────────────────────
  let al={};
  try{
    const a=await app();
    a.run('window.__po='+J(po({code:'GST073'}))+';window.__gp='+J(gp({
      sizeBreakdown:[{size:'M',qty:50},{size:'L',qty:60},{size:'XL',qty:25}]})));
    await a.run('embOnFabricIssued(window.__po,window.__gp)');
    al.jobs=jobs(a);
  }catch(e){al.err=e&&e.message;}

  s.section('alpha sizes are unchanged');
  try{
    const j=(al.jobs||[])[0]||{};
    s.eq('no error',al.err,undefined);
    s.eq('M/L/XL carried through',J(j.sizeBreakdown),J({M:50,L:60,XL:25}));
    s.eq('and totalled',j.totalQty,135);
  }catch(e){s.ok('the alpha block ran',false,e&&e.message);}

  // ── the floor's own buttons, against a database that keeps versions ──
  const world=async(o,u)=>{
    const fs=makeFs(),say=[],ask=[];
    const api=Object.assign({},fs.api,{getDocs:async c=>{   // gp-fs knows == only: `in` is answered here
      const w=(c.wheres||[]).find(x=>x[1]==='in'); if(!w)return fs.api.getDocs(c);
      return{docs:fs.keys(c.__coll+'/').filter(k=>w[2].includes((fs.store.get(k)||{})[w[0]])).map(k=>({id:k.split('/').pop(),data:()=>JSON.parse(JSON.stringify(fs.store.get(k)))}))};
    }});
    const a=await app(Object.assign({},api,{prompt:()=>'',confirm:m=>{ask.push(m);return world.yes;}}));
    a.run('session='+J(Object.assign({},SESSION,u||{})));
    a.run('window.__say=[];showToast=(m,b)=>window.__say.push(m);logActivity=async()=>{};renderPrintingJobDetailPage=()=>{};window.showPage=()=>{};window.openPrintingJob=()=>{}');
    (o.jobs||[]).forEach(j=>fs.put('printing_jobs/'+j._id,j));
    (o.recipes||[]).forEach(r=>fs.put('article_recipes/'+r._id,r));
    a.run('allPrintingJobs='+J(o.jobs||[])+';allRecipes='+J(o.seen||[])+';allPOs='+J(o.pos||[])+';allQCReports=[];allPrintBilling=[]');
    const set=v=>Object.entries(v).forEach(([k,x])=>{a.el(k).value=x;});
    return{a,fs,ask,set,said:()=>a.run('window.__say.join(" | ")'),job:id=>fs.store.get('printing_jobs/'+id)};
  };
  world.yes=true;
  const JOB=o=>Object.assign({_id:'J1',poNumber:'PO-001',articleCode:'GD007',articleName:'Live In Pants',processType:'rubber',priority:'normal',
    totalQty:99,actualTotal:99,ratePerPiece:0,currentStage:'pp_approval',ppApprovalStatus:'pending',ppMode:'new_article',ppAttempts:[{status:'pending'}],
    recipeId:null,recipeWarning:'Recipe missing — PP blocked',createdBy:'System (auto-PO)',stageHistory:[{stage:'po_received'}]},o);
  const REC=o=>Object.assign({_id:'R1',articleCode:'GD007',status:'locked',printing:{processTypes:['puff'],complexityTier:3,ratePerPiece:25}},o);

  s.section('a recipe locked after the job was made lets the sample be approved');
  try{
    let w=await world({jobs:[JOB()],recipes:[REC()]});
    await w.a.run("window.approvePP('J1')");
    let j=w.job('J1');
    s.eq('approved',j.ppApprovalStatus,'approved');
    s.eq('recipe, rate, tier, process and warning are fresh',J([j.recipeId,j.ratePerPiece,j.complexityTier,j.processType,j.recipeWarning]),J(['R1',25,3,'puff','']));
    s.eq('who may approve is not touched',j.ppMode,'new_article');
    w=await world({jobs:[JOB({createdBy:'Ammar',ratePerPiece:40})],recipes:[REC()]});
    await w.a.run("window.approvePP('J1')");j=w.job('J1');
    s.eq('a job made by hand keeps its typed rate and process',J([j.ratePerPiece,j.processType,j.recipeId]),J([40,'rubber','R1']));
    w=await world({jobs:[JOB()],recipes:[REC({status:'active'})]});
    await w.a.run("window.approvePP('J1')");
    s.eq('a recipe that is not locked still blocks',w.job('J1').ppApprovalStatus,'pending');
    s.ok('and says so',/not locked/.test(w.said()),w.said());
    w=await world({jobs:[JOB()],recipes:[]});
    await w.a.run("window.approvePP('J1')");
    s.ok('no recipe still blocks',w.job('J1').ppApprovalStatus==='pending'&&/missing/.test(w.said()),w.said());
  }catch(e){s.ok('the approval block ran',false,e&&e.stack);}

  s.section('a recipe is found by its code, the locked one first');
  try{
    const w=await world({jobs:[JOB({recipeId:'R0'})],seen:[REC({_id:'R0',status:'draft',articleCode:'gd007'}),REC({_id:'RX',status:'archived'}),REC()]});
    s.eq('the locked one',w.a.run('_embJobRecipe(allPrintingJobs[0])._id'),'R1');
    s.eq('the warning is gone',w.a.run('_embRecipeWarning(allPrintingJobs[0])'),'');
    w.a.run("allRecipes=[{_id:'R1',articleCode:'GD007',status:'locked',printing:{processTypes:['rubber','puff','embroidery']}}]");
    s.eq('the second kind of work is named, two inks are one kind',J(w.a.run('_embMissingKinds(allPrintingJobs[0])')),J(['embroidery']));
    w.a.run("allPrintingJobs.push({_id:'J2',poNumber:'PO-001',processType:'embroidery'})");
    s.eq('and not when a job covers it',w.a.run('_embMissingKinds(allPrintingJobs[0]).length'),0);
  }catch(e){s.ok('the recipe block ran',false,e&&e.stack);}

  s.section('printed and damaged pieces');
  try{
    const go=async(q,d,o)=>{const w=await world({jobs:[JOB(Object.assign({currentStage:'bulk_printing'},o))]},{u:'asghar',name:'Asghar',role:'worker'});
      w.set({'bulk-qty-J1':q,'bulk-dmg-J1':d,'bulk-note-J1':''});await Promise.all([w.a.run("window.completeBulkPrinting('J1')"),w.a.run("window.completeBulkPrinting('J1')")]);return w;};
    s.eq('more than was cut is refused',(await go('500','0')).job('J1').currentStage,'bulk_printing');
    s.eq('minus damage is refused',(await go('99','-4')).job('J1').currentStage,'bulk_printing');
    s.eq('more damaged than printed is refused',(await go('90','91')).job('J1').currentStage,'bulk_printing');
    let w=await go('','3'),j=w.job('J1');
    s.eq('an empty box is the whole job, saved once',J([j.currentStage,j.printedQty,j.damagedQty,j.stageHistory.length]),J(['final_qc',99,3,2]));
    w=await go('120','0',{actualTotal:0});
    s.eq('above a plan that is not cut yet it asks',J([w.ask.length,w.job('J1').printedQty]),J([1,120]));
  }catch(e){s.ok('the printing block ran',false,e&&e.stack);}

  s.section('one QC report and one bill for a job, never above its pieces');
  try{
    const go=async v=>{const w=await world({jobs:[JOB({currentStage:'final_qc',printedQty:99,ratePerPiece:25})]},{u:'haris',name:'Haris',role:'worker'});
      w.set(Object.assign({'qc-total-recv':'99','qc-checked':'99','qc-clear':'0','qc-minor':'0','qc-rework':'0','qc-rejected':'0','rw-qty':'0','rw-cost':'0','rej-mat-cost':'0','qc-outcome':'approved'},v));
      await Promise.all([w.a.run("window.submitQCReport('J1')"),w.a.run("window.submitQCReport('J1')")]);return w;};
    let w=await go({'qc-clear':'480','qc-minor':'15'});
    s.eq('more than the job is refused',w.fs.keys('qc_reports/').length+w.fs.keys('printing_billing/').length,0);
    w=await go({'qc-clear':'90','qc-rejected':'-10'});
    s.eq('a minus is refused',w.fs.keys('qc_reports/').length,0);
    w=await go({'qc-clear':'90','qc-minor':'5','qc-rejected':'4'});
    s.eq('a double press makes one of each',J([w.fs.keys('qc_reports/').length,w.fs.keys('printing_billing/').length]),J([1,1]));
    s.eq('the bill is 95 pieces at 25',J([w.fs.store.get('printing_billing/final_J1').grossBill,w.fs.store.get('printing_billing/final_J1').status]),J([2375,'ready']));
    s.eq('the job moved on',w.job('J1').currentStage,'qc_bundling');
    await w.a.run("window.submitQCReport('J1')");
    s.ok('a second report later is refused',w.fs.keys('qc_reports/').length===1&&/already has a QC report/.test(w.said()),w.said());
  }catch(e){s.ok('the QC block ran',false,e&&e.stack);}

  s.section('a withhold is saved on the bill, and a decided bill stays decided');
  try{
    const go=async(bill,held,evOver)=>{const w=await world({jobs:[JOB({currentStage:'final_qc',printedQty:99,ratePerPiece:25})]});
      const ev=Object.assign({printingJobId:'J1',monetaryWithholdSuggested:500,monetaryWithholdApproved:0},evOver);w.fs.store.set('sla_events/E1',Object.assign({},ev));
      if(bill)w.fs.store.set('printing_billing/B1',Object.assign({},bill));
      w.a.run('allSLAEvents=['+J(Object.assign({_id:'E1'},ev))+'];allPrintBilling='+J(bill?[Object.assign({_id:'B1'},bill)]:[])+";window._towerTab=()=>{};renderBillingDetailPage=()=>{}");
      w.set({'wh-amt-E1':String(held)});return w;};
    const B={printingJobId:'J1',poNumber:'PO-001',grossBill:2375,netPayable:2375,monetaryWithhold:0,status:'ready'};
    const of=w=>w.fs.store.get('printing_billing/B1');
    let w=await go(B,500);
    await Promise.all([w.a.run("window._approveWithhold('E1')"),w.a.run("window._approveWithhold('E1')")]);
    s.eq('500 comes off the saved bill, once',J([of(w).monetaryWithhold,of(w).netPayable,w.fs.store.get('sla_events/E1').monetaryWithholdApproved]),J([500,1875,500]));
    w=await go(B,-50);await w.a.run("window._approveWithhold('E1')");
    s.eq('a minus is refused',J([of(w).netPayable,w.fs.store.get('sla_events/E1').monetaryWithholdApproved]),J([2375,0]));
    w=await go(Object.assign({},B,{status:'approved'}),500);await w.a.run("window._approveWithhold('E1')");
    s.ok('a bill already approved is not changed, and it says so',of(w).netPayable===2375&&w.fs.store.get('sla_events/E1').monetaryWithholdApproved===0&&/already approved/.test(w.said()),w.said());
    w=await go(null,0,{monetaryWithholdApproved:300});
    w.set({'qc-total-recv':'99','qc-checked':'99','qc-clear':'99','qc-minor':'0','qc-rework':'0','qc-rejected':'0','rw-qty':'0','rw-cost':'0','rej-mat-cost':'0','qc-outcome':'approved'});
    await w.a.run("window.submitQCReport('J1')");
    s.eq('a withhold approved before the bill is on the bill when it is made',J([w.fs.store.get('printing_billing/final_J1').monetaryWithhold,w.fs.store.get('printing_billing/final_J1').netPayable]),J([300,2175]));
    w=await go(B,0);w.fs.store.set('printing_billing/B1',Object.assign({},B,{status:'disputed'}));
    await w.a.run("window.approveBilling('B1')");
    s.eq('a bill disputed meanwhile is not approved from an old page',of(w).status,'disputed');
    w=await go(B,0);await w.a.run("window.approveBilling('B1')");s.eq('a ready bill is approved',of(w).status,'approved');
  }catch(e){s.ok('the withhold block ran',false,e&&e.stack);}

  s.section('a job made by hand, and closing one after stitching');
  try{
    const go=async(poNum,o,yes)=>{world.yes=yes!==false;const w=await world(Object.assign({pos:[{id:'PO-001',name:'x'},{id:'PO-002',poStatus:'cancelled'}]},o));
      w.set({'cj-po-num':poNum,'cj-article-code':'GD007','cj-job-type':'printing','cj-process':'rubber','cj-priority':'normal','cj-qty':'50','cj-tier':'1','cj-rate':'10','cj-assigned':'asghar','cj-vendor':'','cj-sizes':'','cj-bundles':''});
      await Promise.all([w.a.run('window.createPrintingJob()'),w.a.run('window.createPrintingJob()')]);world.yes=true;return w;};
    let w=await go('PO-001');
    s.eq('a double press makes one job',w.fs.keys('printing_jobs/').length,1);
    s.ok('no error, and a time to be done by',!/Error/.test(w.said())&&!!w.fs.store.get(w.fs.keys('sla_events/')[0]).dueAt,w.said());
    s.eq('a cancelled PO gets none',(await go('PO-002')).fs.keys('printing_jobs/').length,0);
    s.eq('an unknown PO asks first',(await go('PO-999',{},false)).fs.keys('printing_jobs/').length,0);
    s.eq('a second job of the same kind asks first',(await go('PO-001',{jobs:[JOB()]},false)).fs.keys('printing_jobs/').length,1);
    w=await world({jobs:[JOB({currentStage:'final_qc_post_stitch'})]},{u:'haris',name:'Haris',role:'worker'});
    await w.a.run("window.closeEmbJob('J1')");
    s.eq('QC closes the job',J([w.job('J1').currentStage,w.job('J1').stageHistory.length]),J(['closed',2]));
    w=await world({jobs:[JOB({currentStage:'final_qc_post_stitch'})]},{u:'asghar',name:'Asghar',role:'worker'});
    await w.a.run("window.closeEmbJob('J1')");
    s.eq('a printer does not',w.job('J1').currentStage,'final_qc_post_stitch');
  }catch(e){s.ok('the job block ran',false,e&&e.stack);}

  s.section('a PO of the new flow: one job for each outside vendor');
  try{
    const JOBS=[{kind:'printing',vendor:'Asghar Printing'},{kind:'embroidery',vendor:'Nisa Embroidery'}];
    const P=o=>po(Object.assign({flow:2,sheetVersion:1,jobs:JOBS,embellishment:{required:true,articleCode:'GD007',articleName:'Live In Pants',recipeId:'R1',recipeStatus:'locked',processType:'puff',complexityTier:3,ratePerPiece:25}},o));
    const KASHIF={uid:'u9',u:'uzaib',name:'Kashif',role:'viewer',email:'uzaib@groovy.op'};
    const mk=async(o,u,p)=>{const w=await world(o||{},u);w.reads=[];const g=w.a.ctx.getDocs;w.a.ctx.getDocs=async c=>{w.reads.push(c.__coll+(c.wheres&&c.wheres.length?' '+c.wheres[0][2]:''));return g(c);};
      w.a.run('allPOs=['+J(P(p))+'];window.__gp='+J(gp()));w.go=async()=>[await w.a.run('embOnFabricIssued(allPOs[0],window.__gp)'),await w.a.run("embOnCuttingDone(allPOs[0],{'30':70,'32':115})")];
      w.all=()=>w.fs.keys('printing_jobs/').map(k=>w.fs.store.get(k));return w;};
    let w=await mk({recipes:[REC()],seen:[REC()]}),r=await w.go();
    const by=k=>w.all().find(j=>j.processType===k)||{};
    s.eq('two jobs, each with its vendor, both with the real cut',J(w.all().map(j=>[j.jobType,j.vendorName,j.actualTotal,j.plannedTotal,j.fabricIssues.length]).sort()),J([['embroidery','Nisa Embroidery',185,200,1],['printing','Asghar Printing',185,200,1]]));
    s.ok('the caller is told',r[0].ok&&r[0].jobs.length===2&&r[1].ok&&r[1].jobs.length===2,J(r));
    s.eq('the one rate of the recipe is the print\'s; the embroidery has none yet',J([by('puff').ratePerPiece,by('embroidery').ratePerPiece,by('embroidery').rateByHand]),J([25,0,true]));
    s.eq('approving the recipe gives the embroidery no print rate',J(w.a.run('_embRecipePatch('+J(by('embroidery'))+','+J(REC({printing:{processTypes:['embroidery','puff'],ratePerPiece:25}}))+')')),J({recipeId:'R1',recipeWarning:''}));
    s.eq('and the print stays a print, whatever the recipe names first',w.a.run('_embRecipePatch('+J(Object.assign(by('puff'),{processType:'rubber'}))+','+J(REC({printing:{processTypes:['embroidery','puff'],ratePerPiece:25}}))+').processType'),'puff');
    w.a.run("viewingPrintJob='PO-001-embroidery';prompt=()=>'40'");await w.a.run("window.embSetRate('PO-001-embroidery')");
    s.eq('an owner writes the embroidery rate',w.job('PO-001-embroidery').ratePerPiece,40);
    w.a.run("session.u='haris';prompt=()=>'90'");await w.a.run("window.embSetRate('PO-001-embroidery')");
    s.eq('QC cannot',w.job('PO-001-embroidery').ratePerPiece,40);
    await w.go();s.eq('again: never a second one',w.all().length,2);

    w=await mk({},KASHIF);w.a.run('printingDataLoaded=false');r=await w.go();
    s.ok('Kashif: both jobs are made',r[0].ok&&w.all().length===2,J(r));
    s.eq('and he reads only the jobs of this PO: no bills, no recipes',J([...new Set(w.reads)]),J(['printing_jobs PO-001']));
    s.eq('the print has what the PO says about its recipe',J([by('puff').recipeId,by('puff').ratePerPiece,by('puff').complexityTier,by('puff').ppMode,by('puff').recipeWarning]),J(['R1',25,3,'repeat_article','']));
    w=await mk({jobs:[JOB({_id:'old',processType:'rubber'})]},KASHIF);w.a.run('allPrintingJobs=[];printingDataLoaded=false');await w.go();
    s.eq('a job that is there already is topped up, the other one made',J([w.all().length,w.job('old').actualTotal,!!w.job('PO-001-embroidery')]),J([2,185,true]));
    w=await mk({jobs:[JOB({_id:'dead',cancelled:true})]},KASHIF);w.a.run('allPrintingJobs=[]');
    s.eq('a PO whose job was cancelled gets none',J([(await w.go())[0],w.all().length]),J([null,1]));
    w=await mk({},KASHIF);w.fs.st.beforeCommit=()=>w.fs.put('printing_jobs/PO-001-printing',Object.assign(JOB({processType:'rubber',currentStage:'bulk_printing',fabricIssues:[],stageHistory:[]}),{_id:undefined}));
    await w.a.run('embOnFabricIssued(allPOs[0],window.__gp)');
    s.eq('made on another phone in the same moment: kept, not written over',J([w.all().length,w.job('PO-001-printing').currentStage,w.job('PO-001-printing').plannedTotal]),J([2,'bulk_printing',200]));
    w=await mk({},KASHIF);w.fs.st.rejectPaths.push('printing_jobs/PO-001-embroidery');r=await w.a.run('embOnFabricIssued(allPOs[0],window.__gp)');
    s.ok('one job is refused: the other is made and the caller hears which',!r.ok&&r.jobs.length===1&&/^Embroidery: the embellishment job of PO-001 was not saved/.test(r.error),J(r));
    w=await mk({},KASHIF);w.fs.st.offline=true;r=await w.a.run('embOnFabricIssued(allPOs[0],window.__gp)');
    s.ok('the jobs could not be read: nothing is guessed',!r.ok&&/could not be read/.test(r.error)&&!w.all().length,J(r));
    w=await mk({},KASHIF,{flow:undefined,sheetVersion:undefined});w.a.run('printingDataLoaded=false');await w.go();
    s.eq('an older PO keeps its one job, also for Kashif, without the bills',J([w.all().map(j=>[j.processType,j.vendorName,'jobType' in j]),w.reads.includes('printing_billing')]),J([[['puff',null,false]],false]));

    w=await mk({},KASHIF);w.a.run('printingDataLoaded=false');await w.a.run('loadPrintingData()');
    s.ok('a recipe opened by somebody outside the printing screens never loads bills or withheld money',w.reads.includes('article_recipes')&&!w.reads.includes('printing_billing')&&!w.reads.includes('sla_events'),J(w.reads));
    w=await mk({});w.a.run('printingDataLoaded=false');await w.a.run('loadPrintingData()');
    s.ok('an owner still gets them',w.reads.includes('printing_billing')&&w.reads.includes('sla_events'));
    const X='<img src=x onerror=1>',h=w.a.run('jobListCardHTML('+J(JOB({articleName:X,articleCode:X,assignedTo:X,poNumber:X,vendorName:X}))+')');
    s.ok('the card of a job writes names as text',!h.includes('<img src=x')&&h.includes('&lt;img src=x'),h);
  }catch(e){s.ok('the outside jobs block ran',false,e&&e.stack);}

  s.section('a new recipe is new, and My Work never loops on a failed load');
  try{
    const w=await world({});
    s.eq('the last recipe opened is let go',w.a.run("viewingRecipe='R9';window.openNewRecipe();viewingRecipe"),null);
    const n=await w.a.run(`(async()=>{let n=0;session={u:'waqas',name:'W',role:'worker',stages:[]};currentPage='my-work';hrmDataLoaded=false;
      loadHRMData=async()=>{n++;};renderWorkerHRMWidget=()=>'';renderMyWork();for(let i=0;i<20;i++)await Promise.resolve();renderMyWork();for(let i=0;i<20;i++)await Promise.resolve();return n;})()`);
    s.eq('one try, not one per redraw',n,1);
  }catch(e){s.ok('the last block ran',false,e&&e.stack);}

  s.section('a PO of the New PO form: embroidery alone, and its priority');
  try{
    const mk=async(p,rec)=>{const a=await app(makeFs().api);a.run('allRecipes='+J(rec?[rec]:[]));a.run('window.__po='+J(po(p))+';window.__gp='+J(gp()));await a.run('embOnFabricIssued(window.__po,window.__gp)');return{a,j:jobs(a)[0]||{}};};
    const emb={required:true,articleCode:'GD007',articleName:'Live In Pants',recipeStatus:'missing'},rec={_id:'R1',articleCode:'GD007',status:'locked',printing:{processTypes:['dtf'],complexityTier:3,ratePerPiece:40}};
    let x=await mk({flow:2,sheetVersion:1,priority:'high',embellishment:Object.assign({processType:'embroidery'},emb)});
    s.eq('no recipe: an embroidery job for the outside vendor, with the priority of the PO',J([x.j.processType,x.j.departmentType,x.j.priority,x.a.run('inferJobType(allPrintingJobs[0])')]),J(['embroidery','external_embroidery','high','embroidery']));
    s.ok('its clocks know that priority',/^\d{4}-/.test(x.a.run("calcDue('pp_sample','high')")));
    const p=x.a.run('_embRecipePatch(allPrintingJobs[0],'+J(rec)+')');s.eq('a print recipe approved later does not turn it into a print, and gives it no rate',J([p.processType,p.ratePerPiece,p.recipeId]),J([undefined,undefined,'R1']));
    const q=x.a.run('_embRecipePatch(allPrintingJobs[0],'+J(Object.assign({},rec,{printing:{processTypes:['embroidery'],complexityTier:2,ratePerPiece:90}}))+')');s.eq('a recipe with embroidery gives its rate',q.ratePerPiece,90);
    x=await mk({flow:2,sheetVersion:1,priority:'urgent',embellishment:Object.assign({processType:'embroidery'},emb)},rec);s.eq('with a print recipe there already: still embroidery, without the rate of the print',J([x.j.processType,x.j.ratePerPiece,x.j.priority]),J(['embroidery',0,'urgent']));
    const sub={flow:2,sheetVersion:1,jobs:[{kind:'sublimation',vendor:'Aqib Sublimation'},{kind:'embroidery',vendor:'Nisa Embroidery'}],embellishment:Object.assign({processType:'sublimation'},emb)};
    x=await mk(sub);x.j=jobs(x.a).find(j=>j.processType==='sublimation')||{};s.eq('sublimation: a job for its vendor, without a PP step, as a job made by hand',J([x.j.processType,x.j.departmentType,x.j.vendorName,x.j.processSet,x.j.currentStage,x.j.ppRequired,x.j.ppApprovalStatus,x.a.run('inferJobType(allPrintingJobs.find(j=>j.processType==="sublimation"))')]),J(['sublimation','external_sublimation','Aqib Sublimation',true,'bulk_printing',false,'approved','sublimation']));
x.a.run('allPOs=[window.__po]');s.eq('and the embroidery of the same PO has its own job, so nothing is said to be missing',J([jobs(x.a).map(j=>j.processType).sort(),x.a.run('_embMissingKindsHTML(allPrintingJobs[0])')]),J([['embroidery','sublimation'],'']));
    x=await mk({priority:'urgent',embellishment:emb});s.eq('an older PO: as it always was',J([x.j.processType,x.j.priority,'processSet' in x.j]),J(['rubber','normal',false]));
  }catch(e){s.ok('the New PO block ran',false,e&&e.stack);}

  s.section('QC people: Shahmeer is added alongside Haris (repeat print sample approval, QC reports); Haris keeps the QC in-charge default');
  try{
    const a=await app();
    const as=(u,role)=>a.run('session='+J({uid:'u-'+u,u:u,name:u,role:role||'worker'}));
    const can=u=>{as(u);return a.run('['+['canApproveRepeatPP','isQCWorker','canViewQCReport','canSeePrinting'].map(f=>f+'()').join(',')+'].map(Boolean)');};
    s.eq('Shahmeer approves a repeat print sample, and is a QC worker',J(can('shahmeer')),J([true,true,true,true]));
    s.eq('Haris still approves a repeat print sample and records QC reports',J(can('haris')),J([true,true,true,true]));
    for(const u of ['ammar','afnan','arfat','mustafa']){as(u,u==='ammar'||u==='afnan'?'owner':'manager');s.ok(u+' still approves a repeat print sample',a.run('canApproveRepeatPP()')===true);}
    s.eq('a printer approves nothing here',J(can('asghar')),J([false,false,false,true]));
    // button gating on a repeat print sample awaiting approval follows canApproveRepeatPP
    const btns=u=>{as(u,u==='mustafa'?'manager':'worker');a.run('allPrintingJobs=[{_id:"jr",currentStage:"pp_approval",ppMode:"repeat_article",ppApprovalStatus:"pending",poNumber:"P1",totalQty:10}];viewingPrintJob="jr";allQCReports=[];allPrintBilling=[];allCommNotes=[];allSLAEvents=[];allRecipes=[];window.__h="";window.__el={set innerHTML(v){window.__h=v;},get innerHTML(){return window.__h;}};window.__ge=document.getElementById;document.getElementById=()=>window.__el;');try{a.run('renderPrintingJobDetailPage()');}catch(e){return 'ERR '+e.message;}finally{a.run('document.getElementById=window.__ge');}return a.run('window.__h').includes('Approve PP (Repeat)');};
    s.eq('Haris sees the Approve PP (Repeat) button',btns('haris'),true);
    s.eq('Shahmeer sees the Approve PP (Repeat) button',btns('shahmeer'),true);
    s.eq('Mustafa sees the Approve PP (Repeat) button',btns('mustafa'),true);
    s.eq('Faizan (not an approver) sees no Approve PP (Repeat) button',btns('faizan'),false);
    const x=await (async()=>{const b=await app();b.run('allRecipes=[]');b.run('window.__po='+J(po({flow:2,sheetVersion:1,priority:'high',embellishment:{required:true,articleCode:'GD007',articleName:'Live In Pants',processType:'embroidery',recipeStatus:'missing'}}))+';window.__gp='+J(gp()));await b.run('embOnFabricIssued(window.__po,window.__gp)');return jobs(b)[0]||{};})();
    s.eq('a job made from a PO keeps Haris as QC in-charge (as on main)',x.qcIncharge,'haris');
  }catch(e){s.ok('the QC people block ran',false,e&&e.stack);}

  return s;
})());

module.exports=async function(){
  const suites=await Promise.all(_pending);
  return suites[0];
};
