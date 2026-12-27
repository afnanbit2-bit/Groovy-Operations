/* QC Department: OVER-RECEIVING is a warning, not a block (16 Dec 2026, owner: "If you receive more it should not be hard").
   Drives the REAL screen and the REAL writers (helpers of qc-dept-receiving.test.js: in-memory Firestore with transaction semantics).
   Held: a flow:2 total-basis lot may take the total / a size / a bundle above the cut; the screen says "Over by N pcs" (glyph + words, never
   colour alone) on the PO total, the size, the bundle row and in the Receive sheet; over INSIDE the tolerance closes as Ready; over BEYOND it
   (and any excess under 40 units) needs a manager with a reason (Faizan sees a disabled button saying who can); the Live POs list shows it;
   LEGACY POs and older per-size recons still refuse exactly as before. Each important guard is reverted once and a named check must fail.
   NOT proved here: the rules (tests/rules-emulator-qc.js replays the commits), geometry (smoke-layout), real Firestore. */
'use strict';
const harness=require('./harness');
const rx=require('./qc-dept-receiving.test.js');
const {boot,receive}=rx;
const {suite}=harness;
const J=JSON.stringify;
const PO='PO-366';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

async function body(mut){
  const R={};const K=(k,v)=>{R[k]=!!v;};
  const SEC=async(name,fn)=>{try{await fn();}catch(e){R[name+' - section threw: '+String(e&&e.message||e).slice(0,90)]=false;}};
  /* 1. the core */
  await SEC('core',async()=>{const m=boot({mut});
    const lp=(cut,recv,lot,o)=>m.R('phQcLotProblem('+J(cut)+','+J(recv)+','+J(lot)+','+J(o)+')');
    K('core: total basis, 103 of 100: no refusal',lp({S:50,M:50},{S:50,M:50},{S:3},{tolBasis:'total'})===null);
    K('core: total basis, 1 over on a 30 pc PO (exact match needed at close): no refusal',lp({S:15,M:15},{S:15,M:15},{S:1},{tolBasis:'total'})===null);
    K('core: total basis, a size that was not cut: no refusal',lp({S:50},{S:50},{XL:2},{tolBasis:'total'})===null);
    K('core: nothing entered is still refused on the total basis',/Nothing was entered/.test(lp({S:50,M:50},{},{S:0},{tolBasis:'total'})||''));
    K('core: the SIZE basis (older recon / legacy) still refuses over the total and over a size',/more than was cut/.test(lp({S:50,M:50},{S:50,M:50},{S:3},{})||'')&&/more than was cut in total/.test(lp({S:50,M:50},{S:49,M:50},{S:3},{})||'')||/more than was cut/.test(lp({S:50},{S:50},{S:3},{})||''));
    const pl=m.R('qcdClosePlan({ok:true,phase:"short",verdict:{total:{diff:5}}},"faizan")'),pl2=m.R('qcdClosePlan({ok:true,phase:"short",verdict:{total:{diff:-5}}},"faizan")');
    K('core: close plan for Faizan names "Close over" when over and "Close short" when short (plan.why)',pl.kind==='blocked'&&pl.why==='Close over: ask an owner or Mustafa'&&pl2.why==='Close short: ask an owner or Mustafa');
    const bt=m.R('qcdBundleTable([{bundleNumber:329,size:"M",units:15}],[{status:"live",total:20,bundles:[{id:"329",qty:20}]}])');
    K('core: the bundle row status words are "Over by 5 pcs" with a glyph',bt.rows[0].status.text==='Over by 5 pcs'&&bt.rows[0].status.glyph==='▲');
    const rec=(tot,o)=>m.R('(function(){const po={id:"PO-1",flow:2,poStatus:"in_production",currentStage:"qc",cutQty:{M:'+tot+'},stages:{cutting:{done:true}}};return phQcReconcile(po,{status:"locked",tolBasis:"total",tolPct:2,cutLock:{sizes:{M:'+tot+'},total:'+tot+'}},[{status:"live",sizes:{M:'+o+'}}]);})()');
    const a=rec(100,101),b=rec(100,103),c=rec(30,31);
    K('core: 101 of 100 -> phase ready (inside the 2 pc tolerance), state over',a.phase==='ready'&&a.verdict.total.state==='over'&&a.canClose.floor===true);
    K('core: 103 of 100 -> phase short (beyond), a manager closes, the floor cannot',b.phase==='short'&&b.verdict.total.diff===3&&b.canClose.floor===false&&b.canClose.manager===true);
    K('core: 31 of 30 -> phase short (exact match under 40)',c.phase==='short'&&c.canClose.floor===false);
  });
  /* 2. over inside the tolerance: warning, then closes as Ready */
  await SEC('within',async()=>{const m=boot({mut});await m.open();
    await receive(m,'329',15);await receive(m,'330',19);await receive(m,'331',18);await receive(m,'332',18);
    await m.press('Receive pieces');m.setIn('qcd-rs-bundle','329');m.setIn('qcd-rs-pcs','1');
    const w=m.byId('qcd-rs-warn').textContent;
    K('sheet: 1 more piece on bundle #329 warns on the bundle, the size and the total ("inside the tolerance"), with a glyph, and says it can still be saved',
      /Over by 1 pcs on bundle #329/.test(w)&&/Over by 1 pcs on size M/.test(w)&&/Over by 1 pcs on the PO total/.test(w)&&/inside the tolerance/.test(w)&&/▲/.test(w)&&/can still be saved/.test(w));
    await m.press('Save receipt');await sleep(60);
    K('the receipt is saved (71 of 70)',m.lots().length===5&&m.recon().lotCount===5&&/71 of 70 received/.test(m.txt()));
    K('total chip: "Over by 1 pcs (inside the tolerance): can close as Ready", glyph ▲',/Over by 1 pcs \(inside the tolerance\): can close as Ready/.test(m.txt()));
    K('bundle row #329 shows "Over by 1 pcs" and the size chip says over by 1 pcs',/Over by 1 pcs/.test(m.txt())&&/Size M: over by 1 pcs, 35 of 34 \(flagged, does not block\)/.test(m.txt()));
    m.who('mustafa');await m.open();   // only a manager closes
    await m.press('Close PO as Ready');
    K('dialog A: Over by 1 pcs, inside the tolerance',/Over by 1 pcs, inside the tolerance/.test(m.txt())&&!!m.btn('Close as Ready'));
    await m.press('Close as Ready');
    K('Mustafa closes it as Ready (no reason needed): recon closed, PO completed, no override row',m.recon().status==='closed'&&m.pos().currentStage==='completed'&&!(m.recon().overrides||[]).some(x=>x.kind==='close_short'));
  });
  /* 3. over beyond the tolerance: manager with a reason */
  await SEC('beyond',async()=>{const m=boot({mut});await m.open();
    await receive(m,'329',15);await receive(m,'330',19);await receive(m,'331',18);await receive(m,'332',18);
    await receive(m,'329',5);
    K('75 of 70 is accepted by the writer (a fifth lot)',m.lots().length===5&&/75 of 70 received/.test(m.txt()));
    K('total chip: "Over by 5 pcs, beyond the tolerance (limit 1)" and the owner is named',/Over by 5 pcs, beyond the tolerance \(limit 1\): an owner or Mustafa closes it with a reason/.test(m.txt()));
    K('bundle #329 row "Over by 5 pcs"; sheet history untouched',/Over by 5 pcs/.test(m.txt()));
    await m.press('Close PO');
    K('Faizan: the dialog says it is over, the disabled button reads "Close over: ask an owner or Mustafa", no reason box',!!m.btn('Close over: ask an owner or Mustafa')&&m.btn('Close over: ask an owner or Mustafa').disabled===true&&!m.byId('qcd-dlg-reason')&&/Over by 5/.test(m.txt()));
    const r=await m.R('phQcClose("'+PO+'",{expectedRev:'+m.recon().rev+'})');
    K('and the writer refuses Faizan (forbidden, nothing closed)',r.ok===false&&r.code==='forbidden'&&m.recon().status!=='closed');
    m.who('mustafa');await m.open();
    K('Mustafa sees "Close PO over"',!!m.btn('Close PO over'));
    await m.press('Close PO over');
    K('his dialog says "over": title, "Over by 5 pcs", the question about the extra pieces, reason box and cause',/Close PO-366 over/.test(m.txt())&&/Over by 5 pcs, beyond the tolerance/.test(m.txt())&&/more pieces received than were cut/.test(m.byId('qcd-dlg-reason').placeholder)&&!!m.byId('qcd-dlg-cause')&&!!m.btn('Close over'));
    await m.press('Close over');
    K('empty reason refused (5+ characters), nothing written',/at least 5/.test(m.byId('qcd-dlg-msg').textContent)&&m.recon().status!=='closed');
    m.setIn('qcd-dlg-reason','bundle 329 counted twice by cutting');m.setIn('qcd-dlg-cause','cutting_miscount');await m.press('Close over');
    K('closed: override row close_short with the reason and cause, PO completed',m.recon().status==='closed'&&m.recon().overrides.some(x=>x.kind==='close_short'&&x.cause==='cutting_miscount'&&/counted twice/.test(x.reason||''))&&m.pos().currentStage==='completed');
    m.ctx.location.hash='';m.ctx.document.getElementById('main-content').textContent='';m.ctx.qcdRenderPage(m.ctx.document.getElementById('main-content'));
    await sleep(300);
    K('the closed PO is listed as "Closed over: over by 5 pcs (75 of 70)" (Closed last 7 days)',/Closed over: over by 5 pcs \(75 of 70\)/.test(m.txt()));
  });
  /* 4. under 40: exact match, any excess needs a manager */
  await SEC('under40',async()=>{const m=boot({mut,po:{qty:30,sizes:{M:15,L:15},cutQty:{M:15,L:15}}});
    m.fk.store['bundles/B329'].units=15;m.fk.store['bundles/B330'].units=15;m.fk.store['bundles/B330'].size='L';delete m.fk.store['bundles/B331'];delete m.fk.store['bundles/B332'];
    await m.open();await receive(m,'329',15);await receive(m,'330',16);
    K('31 of 30 is accepted, the chip says over by 1 pcs, exact match needed',/31 of 30 received/.test(m.txt())&&/Over by 1 pcs, beyond the tolerance \(exact match needed\)/.test(m.txt()));
    await m.press('Close PO');
    K('Faizan: cannot close it as Ready; "Close over: ask an owner or Mustafa" disabled',!!m.btn('Close over: ask an owner or Mustafa')&&!m.btn('Close as Ready'));
  });
  /* 5. the Live POs list */
  await SEC('list',async()=>{const m=boot({mut,user:'mustafa'});await m.open();
    await receive(m,'329',15);await receive(m,'330',19);await receive(m,'331',18);await receive(m,'332',18);await receive(m,'329',5);
    m.ctx.location.hash='';m.ctx.document.getElementById('main-content').textContent='';m.ctx.qcdRenderPage(m.ctx.document.getElementById('main-content'));
    await sleep(300);
    K('Live POs: group "Short or over" with the chip "Over by 5 pcs (limit 1). Owner closes."',/Short or over/.test(m.txt())&&/Over by 5 pcs \(limit 1\)\. Owner closes\./.test(m.txt()));
  });
  /* 6. legacy POs and older recons keep their rules */
  await SEC('legacy',async()=>{const m=boot({mut,legacy:true,user:'faizan'});
    const r=await m.R('phQcAddLot("PO-300",{sizes:{M:60}},{expectedRev:0})');
    K('a LEGACY PO still refuses more than was cut (writer, nothing written)',r.ok===false&&/more than was cut/.test(r.error||'')&&!m.fk.store['po_qc_recon/PO-300']);
    const m2=boot({mut});
    m2.fk.store['po_qc_recon/'+PO]={poId:PO,status:'locked',rev:1,cutLock:{sizes:{M:34,L:36},total:70},lotCount:0,voidCount:0,overrides:[],legacyIds:[],createdAt:1,createdBy:'x'};
    const r2=await m2.R('phQcAddLot("'+PO+'",{sizes:{M:40}},{expectedRev:1})');
    K('an OLDER per-size recon (no tolBasis) on a flow:2 PO still refuses over the size',r2.ok===false&&/more than was cut/.test(r2.error||''));
  });
  return R;
}
const MUTS=[
  ['the total refusal restored on the total basis','js/ph-core.js',[["  if(totalBasis)return null;\n  const tAllow=overAllowed?phQcAllowance(c.total,pct):0;","  const tAllow=overAllowed?(totalBasis?phQcTolerance(c.total,pct).pieces:phQcAllowance(c.total,pct)):0;"]],'core: total basis, 103 of 100'],
  ['the Receive sheet warning removed','js/qc-dept.js',[["function qcdOverWarn(rc,bundleRows,pick){\n  const out=[];","function qcdOverWarn(rc,bundleRows,pick){\n  const out=[];return out;"]],'sheet: 1 more piece'],
  ['the blocked wording loses "over" (plan and dialog)','js/qc-dept.js',[["why:ov?'Close over: ask an owner or Mustafa':'Close short: ask an owner or Mustafa'","why:'Close short: ask an owner or Mustafa'"],["ov?'Close over: ask an owner or Mustafa':m.tol.exact?","m.tol.exact?"]],'Faizan'],
  ['the close dialog treats over as short','js/qc-dept.js',[["const over=m.over>0;\n      dl.appendChild(_qcdEl('div','qcd-sh-title','Close '+id+(over?' over':' short'))","const over=false;\n      dl.appendChild(_qcdEl('div','qcd-sh-title','Close '+id+(over?' over':' short'))"]],'his dialog says "over"'],
  ['bundle over wording back to " over"','js/qc-dept.js',[["text:'Over by '+(recv-exp)+' pcs'}","text:(recv-exp)+' over'}"]],'core: the bundle row status words'],
  ['list chip for over dropped','js/qc-dept.js',[["if(ov>0)chip={tone:'warn',glyph:'▲',text:'Over by '+ov+' pcs (limit '","if(false)chip={tone:'warn',glyph:'▲',text:'Over by '+ov+' pcs (limit '"]],'Live POs: group'],
  ['legacy size basis given the total basis cap lifted','js/ph-core.js',[["    if(totalBasis)continue;                                // total basis: a size is flagged on the screen, never refused","    if(true)continue;"]],'an OLDER per-size recon'],
  ['Faizan may close an over PO as Ready','js/qc-dept.js',[["return mgr?{kind:'short',why:''}:{kind:'blocked'","return true?{kind:'short',why:''}:{kind:'blocked'"]],'core: close plan for Faizan']
];
module.exports=async function(){
  const s=suite('qc-dept-overreceive');
  s.section('over-receiving is a warning, the close decides (real js, in-memory Firestore)');
  const base=await body(null);
  Object.keys(base).forEach(k=>s.ok(k,base[k]));
  if(process.env.QCO_BASE_ONLY)return s;
  s.section('every important guard reverted once: a named check must fail');
  for(const mu of MUTS){
    let r;
    try{r=await body({[mu[1]]:mu[2]});}catch(e){s.ok('break "'+mu[0]+'" landed: '+String(e.message).slice(0,80),false);continue;}
    const failed=Object.keys(r).filter(k=>!r[k]);
    s.ok('break "'+mu[0]+'" fails a named check ('+(failed[0]||'none').slice(0,70)+')',failed.length>0&&failed.some(k=>k.indexOf(mu[3])>-1));
  }
  return s;
};
