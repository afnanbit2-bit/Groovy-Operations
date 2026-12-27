/* ─────────────────────────────────────────────────────────────────────────
   tests/po-print-gate.test.js — PO flow redesign, Phase 2: THE PRINT GATE.

   A PO without `flow: 2` (every PO in production) prints exactly as before. A flow:2 PO prints — the PO traveler AND the three job copies
   (embroidery, printing, washing) — only once it is LIVE (cut committed). Until then every route is shut, with the reason
   "Printing opens when the data is complete and the PO is live.", and the gate runs FIRST: no read, no write, no print-engine call, no
   print-log write happens for a refused print. Routes held here (every caller found by grep of js/):
     generatePOPdf (engine path and the legacy jsPDF path) · poPrintRun (direct) · poJobCopyPrint · poJobCopyPrintAll ·
     generateEmbroideryJobPdf / generatePrintingJobPdf / generateWashingJobPdf (by PO object and by fbKey) · the registry's print action
     (tests/po-flow-readers.test.js) · the PO page's buttons (disabled, with the reason as visible text).
   And: a LIVE flow:2 PO hands the print engine the SAME payload a legacy after-cut PO with the same numbers does; a flow:2 PO is never
   printed "before cut"; with js/po-print.js absent a flow:2 PO still cannot print (fail closed) and a legacy PO still can.
   Each "break" mutates the source and requires the named check to FAIL. Logic only; no printer, no screen. */
'use strict';
const fs=require('fs'),path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const clone=x=>x===undefined?undefined:JSON.parse(J(x));
const NOW=Date.UTC(2026,11,14,5,0,0);
class FixedDate extends Date{constructor(...a){if(a.length===0)super(NOW);else super(...a);}static now(){return NOW;}}
const iso=ms=>new Date(ms).toISOString();
const REASON='Printing opens when the data is complete and the PO is live.';
const CUT={done:true,doneAt:iso(NOW),doneBy:'Kashif'};
const mk=(id,o)=>Object.assign({id:id,fbKey:id,name:'Effortless Tee',code:'GST073',qty:100,sizes:{S:40,M:60},ratio:'2:3',fabric:'Single Jersey',fabricCode:'FJ-1',createdBy:'Afnan',createdAt:'2026-12-10',ts:NOW-4*86400000,imgFront:'',jobCopies:{embroidery:true,printing:true,washing:true}},o||{});
const FX={
  draft:mk('PO-201',{flow:2,poStatus:'reserved'}),
  prog:mk('PO-203',{flow:2,poStatus:'in_production',currentStage:'cutting',entryStartedAt:NOW-3600000,releasedAt:iso(NOW-3600000)}),
  cancelledNever:mk('PO-206',{flow:2,poStatus:'cancelled'}),
  live:mk('PO-205',{flow:2,poStatus:'in_production',currentStage:'bundling',releasedAt:iso(NOW-86400000),cutAt:iso(NOW-3600000),cutBy:'Kashif',cutQty:{S:41,M:59},bundleIds:['B-1','B-2'],stages:{cutting:CUT}}),
  cancelledLive:mk('PO-207',{flow:2,poStatus:'cancelled',cutAt:iso(NOW-3600000),cutQty:{S:41,M:59}}),
  legacyRes:mk('PO-301',{poStatus:'reserved'}),
  legacyCut:mk('PO-302',{poStatus:'in_production',currentStage:'cutting',releasedAt:iso(NOW-86400000)}),
  legacyDone:mk('PO-303',{poStatus:'in_production',currentStage:'bundling',releasedAt:iso(NOW-86400000),cutAt:iso(NOW-3600000),cutBy:'Kashif',cutQty:{S:41,M:59},bundleIds:['B-1','B-2'],stages:{cutting:CUT}})
};
// the legacy twin of the live flow:2 PO: same id and numbers, no `flow`
const TWIN=(()=>{const t=clone(FX.live);delete t.flow;return t;})();

function app(src,opt){
  const o=opt||{};
  const s=Object.assign({shared:read('js/shared.js'),auth:read('js/auth.js'),pos:read('js/pos.js'),print:read('js/po-print.js')},src||{});
  const rec={reads:[],writes:[],printed:[],toasts:[],jspdf:0};
  const store=new Map();
  Object.keys(FX).forEach(k=>store.set('pos/'+FX[k].fbKey,clone(FX[k])));
  const api={db:{},collection:(_d,c)=>({col:c}),doc:(_d,c,i)=>({path:c+'/'+i}),query:(c,...cs)=>({col:c.col,cs}),where:(f,op,v)=>({f,op,v}),
    getDocs:async q=>{rec.reads.push('getDocs '+q.col);const docs=[];(o.bundles||[]).forEach((b,i)=>docs.push({id:'b'+i,data:()=>clone(b)}));return{docs:q.col==='bundles'?docs:[],metadata:{fromCache:false}};},
    getDoc:async r=>{rec.reads.push('getDoc '+r.path);return{exists:()=>store.has(r.path),data:()=>clone(store.get(r.path))};},
    runTransaction:async(_d,fn)=>{rec.writes.push('runTransaction');const tx={get:async r=>({exists:()=>store.has(r.path),data:()=>clone(store.get(r.path))}),update(r,d){rec.writes.push('tx.update '+r.path);store.set(r.path,Object.assign({},store.get(r.path),clone(d)));return tx;},set(){return tx;}};return fn(tx);},
    updateDoc:async r=>{rec.writes.push('updateDoc '+r.path);},setDoc:async r=>{rec.writes.push('setDoc '+r.path);},addDoc:async()=>{rec.writes.push('addDoc');},deleteDoc:async()=>{rec.writes.push('deleteDoc');},writeBatch:()=>{rec.writes.push('writeBatch');return{set(){},update(){},delete(){},commit:async()=>{}};}};
  const a=loadApp({files:[],currentPage:'dashboard',globals:Object.assign({},api,{Date:FixedDate,localStorage:{getItem:()=>null,setItem(){},removeItem(){}}})});
  [s.shared,s.auth,s.pos].forEach(x=>a.run(x));
  ['js/production.js','js/gatepass.js','js/gp-core.js','js/gp-parties.js','js/gp-extras.js','js/vendor-pass.js'].forEach(f=>a.run(read(f)));
  if(o.noPrint!==true)a.run(s.print);
  a.run('session='+J({uid:'u1',u:'afnan',name:'Afnan',role:'owner',stages:null}));
  a.ctx.__rec=rec;
  a.run('showToast=function(m){__rec.toasts.push(String(m));};');
  a.run('window.__usePrintEngine='+(o.engine===false?'false':'true')+';window.printDocument=async function(x){__rec.printed.push(JSON.parse(JSON.stringify(x)));return {ok:true};};');
  if(o.engine===false)a.run('window.jspdf={jsPDF:function(){__rec.jspdf++;throw new Error("jsPDF must not be reached for a gated PO");}};');
  const list=Object.keys(FX).map(k=>o.twin&&k==='live'?clone(TWIN):FX[k]);
  if(o.twin)store.set('pos/PO-205',clone(TWIN));
  a.run('allPOs='+J(list)+';allPasses=[];_posLoadFailed=[];');
  return{a,rec,run:c=>a.run(c)};
}
const reset=T=>{T.rec.reads.length=0;T.rec.writes.length=0;T.rec.printed.length=0;T.rec.toasts.length=0;T.rec.jspdf=0;};
const quiet=T=>T.rec.reads.length===0&&T.rec.writes.length===0&&T.rec.printed.length===0&&T.rec.jspdf===0;
const refused=T=>quiet(T)&&T.rec.toasts.length>0&&T.rec.toasts.every(m=>m===REASON);
async function settle(){for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));}

async function checks(src){
  const o={};
  const GATED=['PO-201','PO-203','PO-206'];
  /* ── the pure gate ── */
  const T=app(src);
  const gate=po=>JSON.parse(T.run('JSON.stringify(window.poPrintGate('+J(po)+'))'));
  o['gate: a legacy PO is ALWAYS open (reserved, cutting, done, cancelled, junk)']=[FX.legacyRes,FX.legacyCut,FX.legacyDone,Object.assign({},FX.legacyDone,{poStatus:'cancelled'}),{},{poStatus:'weird'}].every(p=>gate(p).ok===true);
  o['gate: a flow:2 draft, an in-progress PO and a cancelled PO that never went live are CLOSED, with the reason']=[FX.draft,FX.prog,FX.cancelledNever].every(p=>{const g=gate(p);return g.ok===false&&g.reason===REASON;});
  o['gate: a LIVE flow:2 PO is open; a cancelled flow:2 PO that did go live is open (like a legacy cancelled PO)']=gate(FX.live).ok===true&&gate(FX.cancelledLive).ok===true;
  o['gate: live means stages.cutting.done OR cutAt (either alone)']=gate(mk('X',{flow:2,stages:{cutting:CUT}})).ok===true&&gate(mk('Y',{flow:2,cutAt:iso(NOW)})).ok===true&&gate(mk('Z',{flow:2,stages:{cutting:{done:false}}})).ok===false;
  o['gate: junk input never throws (null, a string)']=(()=>{try{return T.run('window.poPrintGate(null).ok')===true&&T.run('window.poPrintGate("x").ok')===true;}catch(e){return false;}})();

  /* ── every route, gated ── */
  for(const id of GATED){
    const t=app(src);
    reset(t);
    await t.run('window.generatePOPdf("'+id+'")');await settle();
    o['route generatePOPdf (engine path): '+id+' refused with the reason, no read, no write, no print, no print log']=refused(t);
    const t2=app(src,{engine:false});
    reset(t2);
    await t2.run('window.generatePOPdf("'+id+'")');await settle();
    o['route generatePOPdf (legacy jsPDF path): '+id+' refused before jsPDF is touched']=refused(t2);
    const t3=app(src);
    reset(t3);
    await t3.run('window.poPrintRun('+J(clone(t3.run('allPOs.filter(function(p){return p.id==="'+id+'";})[0]')))+',{})');await settle();
    o['route poPrintRun (called directly): '+id+' refused first, before any read or write']=refused(t3);
    for(const k of ['embroidery','printing','washing']){
      const t4=app(src);
      t4.run('window.generateEmbroideryJobPdf=window.generatePrintingJobPdf=window.generateWashingJobPdf=function(){__rec.printed.push("stub");return true;};');   // isolates poJobCopyRun's OWN gate
      reset(t4);
      await t4.run('window.poJobCopyPrint("'+id+'","'+k+'")');await settle();
      o['route poJobCopyPrint '+k+': '+id+' refused']=refused(t4);
    }
    const t5=app(src);
    t5.run('window.generateEmbroideryJobPdf=window.generatePrintingJobPdf=window.generateWashingJobPdf=function(){__rec.printed.push("stub");return true;};');
    reset(t5);
    await t5.run('window.poJobCopyPrintAll("'+id+'")');await settle();
    o['route poJobCopyPrintAll: '+id+' refused ONCE (one toast, not three)']=refused(t5)&&t5.rec.toasts.length===1;
    for(const fn of ['generateEmbroideryJobPdf','generatePrintingJobPdf','generateWashingJobPdf']){
      const t6=app(src);
      reset(t6);
      await t6.run('window.'+fn+'("'+id+'")');await settle();
      const byKey=refused(t6);
      reset(t6);
      await t6.run('window.'+fn+'(allPOs.filter(function(p){return p.id==="'+id+'";})[0])');await settle();
      o['route '+fn+': '+id+' refused by fbKey and by PO object']=byKey&&refused(t6);
    }
  }

  /* ── every route, open for legacy and for live flow:2 ── */
  for(const id of ['PO-301','PO-302','PO-303','PO-205','PO-207']){
    const t=app(src,{bundles:[{bundleNumber:1,size:'S',units:41},{bundleNumber:2,size:'M',units:59}]});
    reset(t);
    await t.run('window.generatePOPdf("'+id+'")');await settle();
    o['open: generatePOPdf prints '+id+' (the engine is called once)']=t.rec.printed.length===1&&t.rec.printed[0].type==='po'&&t.rec.toasts.every(m=>m!==REASON);
    for(const fn of ['generateEmbroideryJobPdf','generatePrintingJobPdf']){
      const t2=app(src);
      reset(t2);
      await t2.run('window.'+fn+'("'+id+'")');await settle();
      o['open: '+fn+' prints '+id]=t2.rec.printed.length===1;
    }
    const t3=app(src);reset(t3);
    await t3.run('window.poJobCopyPrintAll("'+id+'")');await settle();
    o['open: poJobCopyPrintAll runs all three copies for '+id]=t3.rec.printed.length===3&&t3.rec.toasts.every(m=>m!==REASON);
  }

  /* ── never "before cut" for flow:2; the live payload equals the legacy after-cut payload ── */
  {
    const t=app(src,{bundles:[{bundleNumber:1,size:'S',units:41},{bundleNumber:2,size:'M',units:59}]});
    const noCut=mk('PO-208',{flow:2,poStatus:'in_production',currentStage:'cutting',stages:{cutting:{done:true}}});   // "live" but no recorded cut quantities
    reset(t);
    await t.run('window.poPrintRun('+J(noCut)+',{})');await settle();
    o['no before-cut: a flow:2 PO with no recorded cut is refused (never printed as "ordered quantities")']=t.rec.printed.length===0&&/no recorded cut/.test(t.rec.toasts.join());
    reset(t);
    await t.run('window.generatePOPdf("PO-205")');await settle();
    const live=clone(t.rec.printed[0]);
    const t2=app(src,{twin:true,bundles:[{bundleNumber:1,size:'S',units:41},{bundleNumber:2,size:'M',units:59}]});
    reset(t2);
    await t2.run('window.generatePOPdf("PO-205")');await settle();
    const twin=clone(t2.rec.printed[0]);
    // 16 Dec 2026 (owner-approved): a live flow:2 PO also carries the printed-PO extras (data.cut.flow2, tests/po-print-flow2.test.js).
    // With exactly those keys removed the payload is deep-equal to the legacy after-cut one.
    const liveBase=clone(live);
    if(liveBase.data&&liveBase.data.cut){['flow2','master','cutDay','gpId','ordered','weightText','rolls','rollTotal','unit','fabricUsed','barcode','outside'].forEach(k=>{delete liveBase.data.cut[k];});}
    if(liveBase.data)delete liveBase.data.fabricCodeDerived;
    if(twin&&twin.data&&twin.data.cut)delete twin.data.cut.fabricUsed;
    o['payload: a LIVE flow:2 PO is printed with the same data a legacy after-cut PO with the same numbers gets (deep equal, `flow` leaks nowhere)']=!!live&&!!twin&&J(liveBase)===J(twin)&&J(live).indexOf('"flow"')<0&&live.data.cut&&live.data.cut.sizes&&!live.data.qtyBasis&&live.data.cut.flow2===true;
    o['payload: it is the AFTER-cut print (actual cut block, bundles read), never the ordered one']=live.data.cut&&live.data.cut.bundles&&live.data.cut.bundles.length===2;
  }

  /* ── the buttons ── */
  {
    const t=app(src);
    const btn=po=>t.run('window.poPrintButtonHTML('+J(po)+',false)');
    const jc=po=>t.run('_poJobCopiesHTML('+J(po)+')');
    const bd=btn(FX.draft),jd=jc(FX.draft);
    o['button: a not-live flow:2 PO has a DISABLED print button with the reason as visible text and no onclick']=/<button[^>]*disabled/.test(bd)&&bd.indexOf('onclick')<0&&bd.indexOf(REASON)>-1&&/<span class="pofl-why">/.test(bd);
    o['job copies: a not-live flow:2 PO has three DISABLED buttons, the reason as visible text, no onclick, no call to the print functions']=(jd.match(/<button[^>]*disabled/g)||[]).length===3&&jd.indexOf('onclick')<0&&jd.indexOf(REASON)>-1&&jd.indexOf('poJobCopyPrint')<0&&jd.indexOf('Print all')<0;
    o['button: a cancelled flow:2 PO that never went live is disabled too (the cancelled branch is not a way round)']=/disabled/.test(t.run('window.poPrintButtonHTML('+J(FX.cancelledNever)+',true)'));
    o['button: a LIVE flow:2 PO gets the enabled "Print PO - after cut" button']=/Print PO - after cut/.test(btn(FX.live))&&btn(FX.live).indexOf('disabled')<0;
    o['job copies: a LIVE flow:2 PO gets the three enabled buttons and "Print all selected"']=(jc(FX.live).match(/onclick="window\.poJobCopyPrint\(/g)||[]).length===3&&/Print all selected/.test(jc(FX.live));
    o['legacy: the legacy buttons are the old ones (enabled, before-cut wording for an uncut PO)']=/Print PO \(before cut\)/.test(btn(FX.legacyCut))&&btn(FX.legacyCut).indexOf('disabled')<0&&jc(FX.legacyCut).indexOf('disabled')<0&&/Print all selected/.test(jc(FX.legacyCut));
  }

  /* ── fail closed without js/po-print.js; legacy still prints ── */
  {
    const t=app(src,{noPrint:true});
    reset(t);
    await t.run('window.generatePOPdf("PO-201")');await settle();
    o['without js/po-print.js: a flow:2 draft still CANNOT print (fail closed)']=refused(t);
    reset(t);
    await t.run('window.generatePOPdf("PO-302")');await settle();
    o['without js/po-print.js: a legacy PO still prints (the engine is called)']=t.rec.printed.length===1;
    reset(t);
    await t.run('window.poJobCopyPrint("PO-201","printing")');await settle();
    o['without js/po-print.js: the job copies of a flow:2 draft are shut too']=refused(t);
  }
  return o;
}

const BREAKS=[
  ['route poPrintRun (called directly): PO-201 refused first, before any read or write','js/po-print.js',"const gate = window.poPrintGate(po);   // the gate FIRST","const gate = { ok: true };   // the gate FIRST"],
  ['route generatePOPdf (engine path): PO-201 refused with the reason, no read, no write, no print, no print log','js/pos.js',"{const _g=_poPrintGateOf(po);if(!_g.ok){showToast(_g.reason,true);return;}}   // PO flow redesign: flow:2 prints only once live","{const _g={ok:true};}   // PO flow redesign: flow:2 prints only once live"],
  ['route poJobCopyPrint embroidery: PO-201 refused','js/pos.js',"const _g=_poPrintGateOf(po);   // PO flow redesign: a flow:2 PO is printed only once live (checked FIRST, before anything else)\n  if(!_g.ok){showToast(_g.reason,true);return false;}","const _g={ok:true};"],
  ['route poJobCopyPrintAll: PO-201 refused ONCE (one toast, not three)','js/pos.js',"const _g=_poPrintGateOf(po);if(!_g.ok){showToast(_g.reason,true);return;}\n  for(const k of _poJobCopyKinds(po))","const _g={ok:true};\n  for(const k of _poJobCopyKinds(po))"],
  ['route generateEmbroideryJobPdf: PO-201 refused by fbKey and by PO object','js/pos.js',"{const _g=_poPrintGateOf(po);if(!_g.ok){showToast(_g.reason,true);return;}}\n  if(typeof window.printDocument!=='function'){showToast('Print engine not loaded.',true);return;}\n  return window.printDocument({type:'embroidery-job'","if(typeof window.printDocument!=='function'){showToast('Print engine not loaded.',true);return;}\n  return window.printDocument({type:'embroidery-job'"],
  ['route generatePrintingJobPdf: PO-201 refused by fbKey and by PO object','js/pos.js',"{const _g=_poPrintGateOf(po);if(!_g.ok){showToast(_g.reason,true);return;}}\n  if(typeof window.printDocument!=='function'){showToast('Print engine not loaded.',true);return;}\n  return window.printDocument({type:'printing-job'","if(typeof window.printDocument!=='function'){showToast('Print engine not loaded.',true);return;}\n  return window.printDocument({type:'printing-job'"],
  ['route generateWashingJobPdf: PO-201 refused by fbKey and by PO object','js/pos.js',"{const _g=_poPrintGateOf(po);if(!_g.ok){showToast(_g.reason,true);return;}}\n  if(typeof window.printDocument!=='function'){showToast('Print engine not loaded.',true);return;}\n  const urduImages","if(typeof window.printDocument!=='function'){showToast('Print engine not loaded.',true);return;}\n  const urduImages"],
  ['without js/po-print.js: a flow:2 draft still CANNOT print (fail closed)','js/pos.js',"return{ok:false,reason:_PO_PRINT_GATE_REASON};\n}","return{ok:true};\n}"],
  ['gate: a flow:2 draft, an in-progress PO and a cancelled PO that never went live are CLOSED, with the reason','js/po-print.js',"if (poPrintWentLive(po)) return { ok: true };\n  return { ok: false, reason: PO_PRINT_GATE_REASON };","return { ok: true };"],
  ['gate: a legacy PO is ALWAYS open (reserved, cutting, done, cancelled, junk)','js/po-print.js',"if (!po || po.flow !== 2) return { ok: true };","if (!po || po.flow !== 2) return { ok: po && po.poStatus !== 'reserved' };"],
  ['button: a not-live flow:2 PO has a DISABLED print button with the reason as visible text and no onclick','js/po-print.js',"if (!gate.ok) return '<span class=\"pofl-gated\"","if (false) return '<span class=\"pofl-gated\""],
  ['job copies: a not-live flow:2 PO has three DISABLED buttons, the reason as visible text, no onclick, no call to the print functions','js/pos.js',"if(!_g.ok){\n    // flow:2 and not live yet","if(false){\n    // flow:2 and not live yet"],
  ['no before-cut: a flow:2 PO with no recorded cut is refused (never printed as "ordered quantities")','js/po-print.js',"if (po && po.flow === 2 && !poPrintCutRecorded(po))","if (false)"]
];

module.exports=async function(){
  const s=suite('po-print-gate');
  s.section('the gate: every route shut for a not-live flow:2 PO, open for legacy and live');
  const r=await checks(null);
  Object.keys(r).forEach(k=>s.ok(k,r[k]===true));
  s.section('deliberate breaks: each guard, undone once, fails by name');
  for(const b of BREAKS){
    const text=read(b[1]);
    if(text.indexOf(b[2])<0){s.ok('break "'+b[0].slice(0,80)+'" landed in '+b[1],false,'source text not found');continue;}
    const key=b[1]==='js/pos.js'?'pos':'print';
    const mod={};mod[key]=text.split(b[2]).join(b[3]);
    let rr;try{rr=await checks(mod);}catch(e){rr={};rr[b[0]]=false;}
    s.ok('break "'+b[0].slice(0,90)+'" fails its check ('+b[1]+')',rr[b[0]]!==true);
  }
  return s;
};
