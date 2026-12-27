/* Confirm step on the final QC report (js/embellishments.js).
   Haris enters the report, Shahmeer confirms it, then Billing can be approved. A report made by the new submit code carries
   qcNeedsConfirm:true; a report without it (made before) is never held. The mockup this follows is NOT yet approved by Ammar.
   Drives the REAL submitQCReport, confirmQCReport, approveBilling and renderQCReportPage against an in-memory Firestore. */
'use strict';
const {loadApp,suite}=require('./harness');
const {makeFs}=require('./gp-fs');
const FILES=['js/shared.js','js/auth.js','js/pos.js','js/embellishments.js'];
const J=JSON.stringify;
const USERS={
  haris:{uid:'u1',u:'haris',name:'Haris',role:'worker',email:'haris@groovy.op'},
  shahmeer:{uid:'u2',u:'shahmeer',name:'Shahmeer',role:'worker',email:'shahmeer@groovy.op'},
  ammar:{uid:'u3',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op'},
  afnan:{uid:'u4',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'},
  mustafa:{uid:'u5',u:'mustafa',name:'Mustafa',role:'manager',email:'mustafa@groovy.op'}
};
const JOB=()=>({_id:'J1',poNumber:'PO-001',articleCode:'GD007',articleName:'Live In Pants',processType:'rubber',priority:'normal',
  totalQty:99,actualTotal:99,printedQty:99,ratePerPiece:25,currentStage:'final_qc',stageHistory:[{stage:'final_qc'}]});
const FORM={'qc-total-recv':'99','qc-checked':'99','qc-clear':'90','qc-minor':'5','qc-rework':'0','qc-rejected':'4','rw-qty':'0','rw-cost':'0','rej-mat-cost':'0','qc-outcome':'approved'};

async function world(){
  const fs=makeFs();
  // gp-fs commits the writes but does not hand back what the callback returned; the real SDK does (submit and approve read it)
  const rt=fs.api.runTransaction,api=Object.assign({},fs.api,{runTransaction:async(d,fn)=>{let out;await rt(d,async tx=>{out=await fn(tx);});return out;}});
  const a=loadApp({files:FILES,session:USERS.haris,currentPage:'dashboard',globals:Object.assign({localStorage:{getItem:()=>null,setItem(){},removeItem(){}}},api,{prompt:()=>'',confirm:()=>true})});
  a.run('printingDataLoaded=true;allRecipes=[];allSLAEvents=[];allPOs=[]');
  a.run('window.__say=[];showToast=(m,b)=>window.__say.push(m);logActivity=async()=>{};renderPrintingJobDetailPage=()=>{};window.showPage=()=>{};window.openPrintingJob=()=>{}');
  fs.put('printing_jobs/J1',JOB());
  a.run('allPrintingJobs='+J([JOB()])+';allQCReports=[];allPrintBilling=[]');
  const w={a,fs,as(u){a.run('session='+J(USERS[u]));},
    said:()=>a.run('window.__say.join(" | ")'),
    page(){a.run("viewingPrintJob='J1';currentPage='qc-report-page';renderQCReportPage()");return a.el('main-content').innerHTML;},
    rep:()=>fs.store.get('qc_reports/final_J1'),bill:()=>fs.store.get('printing_billing/final_J1'),
    async submit(u){w.as(u);Object.entries(FORM).forEach(([k,x])=>{a.el(k).value=x;});await a.run("window.submitQCReport('J1')");},
    // the screens read allQCReports / allPrintBilling: make them equal the saved documents
    sync(){a.run('allQCReports='+J(w.rep()?[Object.assign({_id:'final_J1'},w.rep())]:[])+';allPrintBilling='+J(w.bill()?[Object.assign({_id:'final_J1'},w.bill())]:[]));}};
  return w;
}
// a report saved before the confirm step existed: no qcNeedsConfirm, no submittedByU
function legacy(w){
  const r=Object.assign({},w.rep());delete r.qcNeedsConfirm;delete r.submittedByU;w.fs.put('qc_reports/final_J1',r);w.sync();
}

module.exports=async function(){
  const s=suite('qc-confirm');

  s.section('a new report is saved waiting for confirmation');
  let w=await world();
  await w.submit('haris');
  s.eq('one report, one bill',J([w.fs.keys('qc_reports/').length,w.fs.keys('printing_billing/').length]),J([1,1]));
  s.eq('marked as needing confirmation, entered by haris',J([w.rep().qcNeedsConfirm,w.rep().submittedByU,w.rep().qcConfirmedAt]),J([true,'haris',undefined]));
  s.eq('the bill is ready (Approve is locked on the screen and in the transaction, not in the data)',w.bill().status,'ready');
  w.sync();

  s.section('what each person sees');
  const view=u=>{w.as(u);return w.page();};
  let h=view('haris');
  s.ok('Haris: the three steps',/QC report entered/.test(h)&&/QC report confirmed/.test(h)&&/Billing approved/.test(h));
  s.ok('Haris: waiting for Shahmeer, no button',/Waiting for Shahmeer to confirm/.test(h)&&!/Confirm QC report<\/button>/.test(h));
  s.ok('Haris: the submitted time is in PKT',/at \d{2} \w{3} \d{4}, \d{2}:\d{2} [AP]M PKT/.test(h),h.slice(h.indexOf('submitted by'),h.indexOf('submitted by')+90));
  s.ok('Haris: no Approve button (not his job) and the lock line is shown',!/Approve Billing/.test(h)&&/Locked until Shahmeer confirms the QC report/.test(h));
  h=view('shahmeer');
  s.ok('Shahmeer: has the Confirm button and the Haris line',/Confirm QC report<\/button>/.test(h)&&/Haris entered this report. It needs your confirmation./.test(h));
  h=view('ammar');
  s.ok('Ammar: waiting, no confirm button',/Waiting for Shahmeer to confirm/.test(h)&&!/Confirm QC report<\/button>/.test(h));
  s.ok('Ammar: Approve Billing is there but disabled, with the lock line',/<button class="btn-primary" disabled[^>]*>Approve Billing/.test(h)&&/Locked until Shahmeer confirms the QC report/.test(h));
  h=view('afnan');
  s.ok('Afnan: waiting, no confirm button',/Waiting for Shahmeer to confirm/.test(h)&&!/Confirm QC report<\/button>/.test(h));

  s.section('Approve Billing is locked until the report is confirmed');
  w.as('ammar');await w.a.run("window.approveBilling('final_J1')");
  s.ok('refused by the transaction, bill still ready',w.bill().status==='ready'&&/Locked until Shahmeer confirms/.test(w.said()),w.said());
  w.as('ammar');await w.a.run("window.disputeBilling('final_J1')");
  s.ok('Dispute is locked too (no note typed, so nothing either way)',w.bill().status==='ready');

  s.section('who may confirm');
  for(const u of ['haris','ammar','afnan','mustafa']){
    w.as(u);await w.a.run("window.confirmQCReport('J1')");
    s.ok(u+' cannot confirm a report Haris entered',!w.rep().qcConfirmedAt,w.said());
  }
  w.as('shahmeer');await w.a.run("window.confirmQCReport('J1')");
  s.eq('Shahmeer confirms: name, user and time are stamped',J([w.rep().qcConfirmedBy,w.rep().qcConfirmedByU,typeof w.rep().qcConfirmedAt]),J(['Shahmeer','shahmeer','string']));
  s.ok('the rest of the report is untouched',w.rep().qcNeedsConfirm===true&&w.rep().submittedBy==='Haris'&&w.rep().final.totalCleared===95);
  const stamp=w.rep().qcConfirmedAt;

  s.section('a second confirm is refused');
  w.a.run("allQCReports[0].qcConfirmedAt=null");          // an old page that does not know yet
  w.as('shahmeer');await w.a.run("window.confirmQCReport('J1')");
  s.ok('the saved report is not re-stamped, and the page is told',w.rep().qcConfirmedAt===stamp&&/already confirmed/.test(w.said()),w.said());
  w.sync();
  h=view('shahmeer');
  s.ok('after confirming: the stamp, no button',/Confirmed by Shahmeer, \d{2} \w{3} \d{4}, \d{2}:\d{2} [AP]M PKT/.test(h)&&!/Confirm QC report<\/button>/.test(h));

  s.section('billing opens after the confirm');
  h=view('ammar');
  s.ok('Ammar: stamp shown, Approve enabled, no lock line',/Confirmed by Shahmeer/.test(h)&&/<button class="btn-primary"  onclick="window.approveBilling/.test(h)&&!/Locked until/.test(h.replace(/Locked until the report is confirmed/g,'')));
  w.as('ammar');await w.a.run("window.approveBilling('final_J1')");
  s.eq('Ammar approves the bill',J([w.bill().status,w.bill().approvedBy]),J(['approved','Ammar']));
  w.sync();h=view('afnan');
  s.ok('the third step now reads Approved by Ammar',/Ammar, \d{2} \w{3} \d{4}/.test(h));

  s.section('a report that is gone is not confirmed');
  w=await world();await w.submit('haris');w.sync();w.fs.store.delete('qc_reports/final_J1');
  w.as('shahmeer');await w.a.run("window.confirmQCReport('J1')");
  s.ok('refused, nothing created',!w.fs.store.has('qc_reports/final_J1')&&/not there any more/.test(w.said()),w.said());

  s.section('Shahmeer entered it himself: a manager confirms');
  w=await world();await w.submit('shahmeer');w.sync();
  s.eq('entered by shahmeer',w.rep().submittedByU,'shahmeer');
  w.as('shahmeer');h=w.page();
  s.ok('he sees waiting for a manager, no button',/Waiting for a manager to confirm/.test(h)&&!/Confirm QC report<\/button>/.test(h));
  await w.a.run("window.confirmQCReport('J1')");
  s.ok('and cannot confirm his own',!w.rep().qcConfirmedAt);
  w.as('haris');h=w.page();
  s.ok('Haris sees waiting for a manager',/Waiting for a manager to confirm/.test(h)&&!/Confirm QC report<\/button>/.test(h));
  w.as('afnan');h=w.page();
  s.ok('Afnan sees the button',/Confirm QC report<\/button>/.test(h)&&/Shahmeer entered this report/.test(h));
  await w.a.run("window.confirmQCReport('J1')");
  s.eq('Afnan confirms',J([w.rep().qcConfirmedBy,w.rep().qcConfirmedByU]),J(['Afnan','afnan']));

  s.section('a report made before the step is never held');
  w=await world();await w.submit('haris');legacy(w);
  h=view2(w,'ammar');
  s.ok('no Confirmation card, no Billing card, no lock line',!/Confirmation/.test(h)&&!/Locked until/.test(h)&&!/Approve Billing/.test(h));
  s.ok('nobody sees a confirm button',!/Confirm QC report<\/button>/.test(view2(w,'shahmeer')));
  w.as('ammar');await w.a.run("window.approveBilling('final_J1')");
  s.eq('and the bill is approved as before',w.bill().status,'approved');
  s.ok('the report was not rewritten',w.rep().qcNeedsConfirm===undefined&&w.rep().qcConfirmedAt===undefined);

  s.section('the Billing page uses the same lock');
  w=await world();await w.submit('haris');w.sync();w.as('ammar');
  w.a.run("viewingPrintJob='J1';currentPage='billing-detail';renderBillingDetailPage()");
  h=w.a.el('main-content').innerHTML;
  s.ok('Approve disabled, lock line shown',/<button class="btn-primary" disabled/.test(h)&&/Locked until Shahmeer confirms the QC report/.test(h));
  w.as('shahmeer');await w.a.run("window.confirmQCReport('J1')");w.sync();w.as('ammar');
  w.a.run("renderBillingDetailPage()");h=w.a.el('main-content').innerHTML;
  s.ok('after the confirm it is enabled and the lock line is gone',!/<button class="btn-primary" disabled/.test(h)&&!/Locked until/.test(h));
  return s;
};
function view2(w,u){w.as(u);w.sync();return w.page();}
