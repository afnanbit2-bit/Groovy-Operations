/* QC M3 (18 Dec 2026): the ENTRY LOG (po_qc_entries), voids, the entry-count invariant.

   Simulated DEVICES (tests/qc-m0-kit.js: the REAL app files in one vm context each, now including js/qc-write.js) over ONE shared in-memory
   Firestore with optimistic transactions (tests/qc-m0-fs.js) and a fake onSnapshot (tests/qc-m1-fs.js). Proves LOGIC over a stand-in: NOT real
   Firestore, NOT the rules engine (the rules are checked as TEXT here: allow-list, delete false, bound stamp, count binding; the emulator file
   tests/rules-emulator-qc-m3.js drives the real rules when Java + the Firebase emulator exist), NOT a phone. Each guard is REVERTED once in a
   scratch copy of its source and the named check must fail. */
'use strict';
const fs=require('fs'),path=require('path');
const {suite}=require('./harness');
const domkit=require('./ph-dom');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK,REPO}=require('./qc-m0-kit');
const {installLive,fakeTimers,richDom,settle}=require('./qc-m1-fs');
const vm=require('vm');
const J=JSON.stringify;
const read=f=>fs.readFileSync(path.join(REPO,f),'utf8');
const QCW='js/qc-write.js',PRO='js/production.js',QCWR='js/ph-qc-write.js',DEPT='js/qc-dept.js',LIVE='js/qc-live.js';
const M=(file,from,to)=>({[file]:[[from,to]]});
const H=3600000;

async function world(mut){
  CLOCK.t=Date.UTC(2026,11,18,4,0,0);CLOCK.frozen=false;
  const S=makeStore();seed(S);
  return{S,dev:(u,l,o)=>makeDevice(S,u,l||u,Object.assign({mut},o||{}))};
}
const entries=S=>S.colKeys('po_qc_entries').map(k=>Object.assign({id:k.split('/').pop()},S.docs.get(k)));
const entriesOf=(S,po)=>entries(S).filter(e=>e.poId===po);
const po=(S,id)=>S.docs.get('pos/'+id);
// the invariant: every flow:2 PO's qcEntryCount equals the number of entry documents of that PO (voids do not change it)
const invariant=S=>S.colKeys('pos').every(k=>{const p=S.docs.get(k),id=k.split('/').pop();return(p.flow===2?(p.qcEntryCount||0):0)===entriesOf(S,id).length&&(p.flow===2||!('qcEntryCount' in p));});
const run=(d,expr)=>d.app.run(expr);
const voidE=(d,id,reason,o)=>run(d,'qcwVoidEntry('+J(id)+','+J(reason===undefined?'counted twice':reason)+','+J(o||{})+')');
const sumKind=(p,size,kind)=>(p.qcDispositions||[]).filter(e=>e.size===size&&e.kind===kind).reduce((a,e)=>a+e.qty,0);
const pending=(d,k)=>JSON.parse(run(d,'JSON.stringify(qcPendingBySize(allPOs.find(function(p){return p.fbKey==='+J(k)+';})))'));
// the rules' own lists, read out of firestore.rules
const RULES=read('firestore.rules');
const ruleList=(fn,kind)=>{const m=new RegExp('function '+fn+'[\\s\\S]*?d\\.keys\\(\\)\\.'+kind+'\\(\\[([^\\]]*)\\]').exec(RULES);return m?m[1].split(',').map(x=>x.trim().replace(/'/g,'')).filter(Boolean):[];};

const SC={};
/* 1. one entry per save, bound to the PO's count */
SC.oneEntry=async mut=>{
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('haris');
  await f.refresh();const r1=await f.receive('PO-404',{S:40,M:40});
  await h.refresh();
  const d1=await h.dispose('PO-404','S',{passed:30,rafu:5});
  const d2=await h.dispose('PO-404','M',{passed:20,bstock:2});
  const E=entriesOf(w.S,'PO-404'),rcv=E.filter(e=>e.type==='receive'),dsp=E.filter(e=>e.type==='disp');
  const p=po(w.S,'PO-404');
  const idOk=/^PO-404-(R|D)-\d{13}-[A-Za-z0-9]{4}$/;
  return{
    'the saves succeeded':r1.ok&&d1.ok&&d2.ok,
    'a receive writes exactly one receive entry':rcv.length===1&&rcv[0].total===80&&rcv[0].sizes.S===40&&rcv[0].lotId===r1.detail.lotId,
    'the receive entry id is the lot id with -R- (same ms and random part)':rcv[0]&&rcv[0].id===r1.detail.lotId.replace('PO-404-','PO-404-R-'),
    'each disposition save writes exactly one disp entry (two saves, two entries)':dsp.length===2,
    'a disp entry carries the size, the buckets and the total':dsp.some(e=>e.size==='S'&&e.total===35&&e.buckets.passed===30&&e.buckets.rafu===5)&&dsp.some(e=>e.size==='M'&&e.total===22&&e.buckets.bstock===2),
    'ids match the rule pattern (PO id, type letter, 13 digits, 4 chars)':E.every(e=>idOk.test(e.id)),
    'the stamp: by = the caller, byUid = the caller uid, byName, at, PKT day and month, dev':rcv[0].by==='faizan'&&rcv[0].byUid==='u4'&&dsp.every(e=>e.by==='haris'&&e.byUid==='u5'&&e.byName==='Haris')&&E.every(e=>typeof e.at==='number'&&/^2026-12-18$/.test(e.day)&&e.month==='2026-12'&&/^(pc|phone)/.test(e.dev)),
    'status live, flow 2, and the reporting fields of the PO (code, article, cut master)':E.every(e=>e.status==='live'&&e.flow===2&&e.code==='GLS404'&&e.article==='Sand Linen Shirt'&&e.cutMaster==='Alam'),
    'pos.qcEntryCount counts the entries (3)':p.qcEntryCount===3,
    'the invariant holds: qcEntryCount == number of entry documents':invariant(w.S),
    'the PO arrays are still written (receipts, dispositions)':(p.packingReceipts||[]).length>0&&sumKind(p,'S','passed')===30,
    'a lot of one PO and an entry of another do not mix (the entry poId is the PO doc id)':E.every(e=>e.poId==='PO-404')
  };
};
/* 2. idempotent retry */
SC.idempotent=async mut=>{
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('haris');
  await f.refresh();
  const o={now:Date.UTC(2026,11,18,4,5,0),rand:'ab12'};
  const a=await f.receive('PO-404',{S:40},o);
  const b=await f.receive('PO-404',{S:40},Object.assign({},o));   // a retry of a save that did commit: same id
  const afterRecv=entriesOf(w.S,'PO-404').length;
  // disposition: freeze the clock and the random part, press twice
  await h.refresh();
  CLOCK.frozen=true;
  h.app.run('_qcRand4=function(){return "zz99";};');
  const d1=await h.dispose('PO-404','S',{passed:10});
  const d2=await h.dispose('PO-404','S',{passed:10});   // same id: "already saved"
  CLOCK.frozen=false;
  const p=po(w.S,'PO-404');
  return{
    'the first receive saves':a.ok,
    'a retry of the same receive answers "already saved" and writes nothing':b.ok===true&&afterRecv===1&&(p.packingReceipts||[]).length===1,
    'the first disposition saves':d1.ok,
    'the repeated disposition (same entry id) is "already saved": the rows are NOT doubled':d2.ok&&d2.already===true&&sumKind(p,'S','passed')===10,
    'one disp entry only, count 2':entriesOf(w.S,'PO-404').filter(e=>e.type==='disp').length===1&&p.qcEntryCount===2,
    'the invariant holds':invariant(w.S)
  };
};
/* 3. void of a disposition: who, when, the compensating rows, the guards */
SC.voidDisp=async mut=>{
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('haris'),m=w.dev('mustafa');
  await f.refresh();await f.receive('PO-404',{S:40,M:40});await h.refresh();await m.refresh();await f.refresh();
  await h.dispose('PO-404','S',{passed:20,rafu:5});
  const e1=entriesOf(w.S,'PO-404').filter(e=>e.type==='disp')[0];
  const before=po(w.S,'PO-404').qcEntryCount;
  const short=await voidE(h,e1.id,'ab');
  const others=await voidE(f,e1.id,'wrong size entered');   // Faizan voiding Haris's entry
  const own=await voidE(h,e1.id,'wrong size entered');
  const E=entriesOf(w.S,'PO-404').filter(e=>e.id===e1.id)[0],p=po(w.S,'PO-404');
  await h.refresh();
  const again=await voidE(m,e1.id,'second void attempt');
  // a manager voids any time, even a day later; the owner of the entry cannot after 24 h
  await h.refresh();
  await h.dispose('PO-404','M',{passed:10});
  const e2=entriesOf(w.S,'PO-404').filter(e=>e.type==='disp'&&e.size==='M')[0];
  CLOCK.t+=25*H;
  const late=await voidE(h,e2.id,'too late for me');
  const mgr=await voidE(m,e2.id,'manager override later');
  const p2=po(w.S,'PO-404');
  return{
    'a reason shorter than 3 characters is refused':short.ok===false&&short.code==='invalid',
    'another floor person cannot void someone else\'s entry':others.ok===false&&others.code==='forbidden',
    'the author voids their own entry within 24 h':own.ok===true,
    'the entry stays on file: status void, who, when, why':E.status==='void'&&E.voidedBy==='haris'&&typeof E.voidedAt==='number'&&E.voidReason==='wrong size entered'&&E.total===25,
    'the void changed only status / voidedAt / voidedBy / voidReason':JSON.stringify(Object.keys(E).sort())===JSON.stringify(Object.keys(e1).concat(['voidedAt','voidedBy','voidReason']).sort())&&E.by==='haris'&&E.at===e1.at,
    'compensating NEGATIVE rows were appended (voidOf the disposition), the originals stay':sumKind(p,'S','passed')===0&&sumKind(p,'S','rafu')===0&&(p.qcDispositions||[]).filter(r=>r.voidOf&&r.qty<0).length===2&&(p.qcDispositions||[]).filter(r=>r.qty>0&&r.kind==='passed').length===1,
    'the voided pieces are waiting for QC again (40 pending of S)':pending(h,'PO-404').S===40,
    'a void does not change the entry count and the invariant holds':p.qcEntryCount===before&&invariant(w.S),
    'a void of a void is refused':again.ok===false&&/already void/.test(again.error),
    'after 24 hours the author is refused ...':late.ok===false&&late.code==='forbidden'&&/24 hours/.test(late.error),
    '... and a manager still can':mgr.ok===true&&p2.qcEntryCount===before+1&&invariant(w.S)
  };
};
/* 4. the void guards: lot <- disposition <- (transfer | boxing | rework resolution) */
SC.guards=async mut=>{
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('haris'),m=w.dev('mustafa');
  await f.refresh();await f.receive('PO-404',{S:40,M:40,L:40});await h.refresh();await m.refresh();
  await h.dispose('PO-404','S',{passed:40});
  await h.dispose('PO-404','M',{passed:10,rafu:10,bstock:6});
  await h.dispose('PO-404','L',{passed:10,bstock:10});
  await f.refresh();await h.refresh();
  await f.transfer('PO-404',{S:10});
  await f.refresh();await h.refresh();
  const D=size=>entriesOf(w.S,'PO-404').filter(e=>e.type==='disp'&&e.size===size)[0];
  const vS=await voidE(m,D('S').id,'cancel S sorting');         // 10 of its 40 already transferred
  // rework: resolve 4 of the 10 rafu pieces of M
  const rw=await h.reworkFrom('PO-404','M','rafu',{fixed:4,failed:0});
  await h.refresh();
  const vM=await voidE(m,D('M').id,'cancel M sorting');          // rework already resolved
  const vL=await voidE(m,D('L').id,'cancel L sorting');          // nothing downstream: allowed
  const lotId=entriesOf(w.S,'PO-404').filter(e=>e.type==='receive')[0].lotId;
  await f.refresh();
  const vLot=await f.voidLot(lotId,'wrong lot');                  // sorted pieces depend on this lot
  const ents=entriesOf(w.S,'PO-404');
  return{
    'a disposition whose pieces are already on a transfer cannot be voided (names the size and what to undo)':vS.ok===false&&/already on a stock transfer/.test(vS.error)&&/size S/.test(vS.error),
    'a refused void leaves the entry live and writes no row':D('S').status==='live'&&sumKind(po(w.S,'PO-404'),'S','passed')===40,
    'a disposition whose rework was already resolved cannot be voided':rw.ok&&vM.ok===false&&/rework/i.test(vM.error)&&D('M').status==='live',
    'a disposition with nothing downstream can be voided':vL.ok===true&&D('L').status==='void'&&sumKind(po(w.S,'PO-404'),'L','bstock')===0,
    'a lot cannot be voided while live dispositions depend on it (lot <- disposition)':vLot.ok===false&&/already sorted|already on a stock transfer/.test(vLot.msg)&&ents.filter(e=>e.type==='receive')[0].status==='live',
    'the invariant holds after refusals and voids':invariant(w.S)
  };
};
/* 5. lot void voids the receive entry in the same transaction */
SC.lotVoid=async mut=>{
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('haris'),m=w.dev('mustafa');
  await f.refresh();const r=await f.receive('PO-404',{S:40});await h.refresh();
  const lotId=r.detail.lotId;
  const via=await f.voidLot(lotId,'counted twice');
  const E=entriesOf(w.S,'PO-404').filter(e=>e.type==='receive')[0];
  // the entry route for a receive entry is the lot void
  const r2=await f.receive('PO-404',{M:40});
  await f.refresh();
  const E2=entriesOf(w.S,'PO-404').filter(e=>e.type==='receive'&&e.status==='live')[0];
  const via2=await voidE(f,E2.id,'wrong lot, via the entry');
  await h.refresh();
  // guard order: dispose, then the lot cannot go; void the disposition, then it can
  const r3=await f.receive('PO-404',{L:40});await f.refresh();await h.refresh();
  await h.dispose('PO-404','L',{passed:40});
  const E3=entriesOf(w.S,'PO-404').filter(e=>e.type==='receive'&&e.status==='live')[0];
  const blocked=await voidE(f,E3.id,'blocked while sorted');
  const D=entriesOf(w.S,'PO-404').filter(e=>e.type==='disp')[0];
  await f.refresh();
  const dv=await voidE(m,D.id,'sorted by mistake');
  await f.refresh();
  const after=await voidE(f,E3.id,'now the lot may go');
  return{
    'the lot void succeeded':via.ok,
    'the lot\'s receive entry is void in the same commit (who, why)':E.status==='void'&&E.voidedBy==='faizan'&&E.voidReason==='counted twice',
    'no extra entry was created by a void (count 1 for the one receive)':invariant(w.S),
    'voiding a receive entry from the entry log voids its lot':r2.ok&&via2.ok===true&&entriesOf(w.S,'PO-404').filter(e=>e.id===E2.id)[0].status==='void'&&w.S.docs.get('po_qc_lots/'+E2.lotId).status==='void',
    'a lot with a live disposition behind it cannot be voided through its entry':r3.ok&&blocked.ok===false,
    'after the disposition is voided the lot can be (lot <- disposition order)':dv.ok===true&&after.ok===true,
    'the invariant holds at the end':invariant(w.S)
  };
};
/* 6. legacy POs: no entry, rows byte-identical */
SC.legacy=async mut=>{
  async function leg(skip){
    CLOCK.t=Date.UTC(2026,11,18,4,0,0);CLOCK.frozen=true;
    const S=makeStore();seed(S);
    const f=makeDevice(S,'faizan','f',{mut,skip}),h=makeDevice(S,'haris','h',{mut,skip});
    [f,h].forEach(d=>d.app.run('_qcRand4=function(){return "q1w2";};'));
    await f.refresh();await f.legacyReceive('PO-300',{S:30,M:40});await h.refresh();
    await h.dispose('PO-300','S',{passed:20,rafu:5});
    await f.refresh();await h.refresh();
    await f.transfer('PO-300',{S:10});
    const out={S,po:S.get('pos/PO-300'),entries:S.colKeys('po_qc_entries').length};
    CLOCK.frozen=false;return out;
  }
  const withM=await leg([]),without=await leg([QCW]);
  // a flow:2 PO: the same writes except the one additive key
  async function flow2(skip){
    CLOCK.t=Date.UTC(2026,11,18,4,0,0);CLOCK.frozen=true;
    const S=makeStore();seed(S);
    const f=makeDevice(S,'faizan','f',{mut,skip}),h=makeDevice(S,'haris','h',{mut,skip});
    [f,h].forEach(d=>d.app.run('_qcRand4=function(){return "q1w2";};'));
    await f.refresh();await f.receive('PO-404',{S:40},{now:Date.UTC(2026,11,18,4,0,0),rand:'r3t4'});await h.refresh();
    await h.dispose('PO-404','S',{passed:20,rafu:5});
    const p=S.get('pos/PO-404');CLOCK.frozen=false;return{p,S};
  }
  const a=await flow2([]),b=await flow2([QCW]);
  const strip=p=>{const c=JSON.parse(JSON.stringify(p));delete c.qcEntryCount;return c;};
  const w=await world(mut),f=w.dev('faizan'),ar=w.dev('arfat');
  await f.refresh();await f.receive('PO-404',{S:40});await ar.refresh();
  const arf=await ar.dispose('PO-404','S',{passed:10});
  return{
    'a legacy PO (no flow key) writes no entry document':withM.entries===0,
    'the legacy PO row is BYTE-IDENTICAL with and without the entry module':J(withM.po)===J(without.po),
    'the legacy PO row never gets qcEntryCount':!('qcEntryCount' in withM.po),
    'without js/qc-write.js a flow:2 PO still saves (old cached page): rows written, no entry, no count':b.p.qcEntryCount===undefined&&(b.p.packingReceipts||[]).length>0&&sumKind(b.p,'S','passed')===20&&b.S.colKeys('po_qc_entries').length===0,
    'a flow:2 PO row differs only by the one additive key qcEntryCount':J(strip(a.p))===J(b.p)&&a.p.qcEntryCount===2&&!('qcEntryCount' in b.p),
    'a person who is not QC ops (arfat) saves the disposition as before and writes no entry':arf.ok&&entriesOf(w.S,'PO-404').filter(e=>e.type==='disp').length===0&&po(w.S,'PO-404').qcEntryCount===1&&sumKind(po(w.S,'PO-404'),'S','passed')===10,
    'the invariant still holds with an unlogged save (count = documents)':invariant(w.S)
  };
};
/* 7. concurrency: two saves on one PO, count stays equal to the documents */
SC.concurrent=async mut=>{
  const w=await world(mut),f=w.dev('faizan'),h=w.dev('haris'),m=w.dev('mustafa');
  await f.refresh();await f.receive('PO-404',{S:40,M:40});await h.refresh();await m.refresh();
  const both=await Promise.all([h.dispose('PO-404','S',{passed:10}),m.dispose('PO-404','M',{passed:10})]);
  const p=po(w.S,'PO-404');
  return{
    'two simultaneous disposition saves both succeed':both.every(r=>r.ok),
    'qcEntryCount is 3 and there are 3 entry documents (the transaction re-ran on the live count)':p.qcEntryCount===3&&entriesOf(w.S,'PO-404').length===3,
    'no two entries share an id':new Set(entries(w.S).map(e=>e.id)).size===entries(w.S).length,
    'the invariant holds':invariant(w.S)
  };
};
/* 8. the screen: history list, void button, struck-through voids, one listener with teardown */
async function observer(mut){
  const w=await world(mut);
  const dev=makeDevice(w.S,'afnan','obs',{page:'qc-dept',extraFiles:['js/ph-i18n.js'],mut});
  const ctx=dev.app.ctx;
  const dom=domkit.install(ctx);richDom(dom,ctx.document);
  const T=fakeTimers(ctx);
  const L=installLive(w.S,dev.fsst,ctx);
  ctx.history={replaceState(){}};
  ctx.window.showPage=function(id){ctx.currentPage=id;return Promise.resolve();};
  ['js/qc-shared.js','js/qc-confirms.js','js/qc-dept.js','js/qc-live.js'].forEach(f=>{
    let src=read(f);((mut||{})[f]||[]).forEach(([x,y])=>{if(src.indexOf(x)<0)throw new Error('mutation target missing in '+f+': '+x);src=src.split(x).join(y);});
    vm.runInContext(src,ctx,{filename:f});
  });
  if(typeof ctx.phI18nSetLang==='function')ctx.phI18nSetLang('en');
  await dev.refresh();ctx.currentPage='qc-dept';
  const pump=async n=>{await settle(n||10);T.advance(100);await settle(n||10);};
  return{w,dev,ctx,dom,L,T,pump,
    render(){ctx.document.getElementById('main-content').textContent='';ctx.qcdRenderPage(ctx.document.getElementById('main-content'));},
    rows:()=>dom.all(dom.body,n=>n.getAttribute&&n.getAttribute('data-entry')!==null&&n.getAttribute('data-entry')!==undefined&&n.getAttribute('data-entry')!==''),
    R:c=>dev.app.run(c)};
}
SC.screen=async mut=>{
  const o=await observer(mut),S=o.w.S;
  const f=o.w.dev('faizan'),h=o.w.dev('haris');
  await f.refresh();await f.receive('PO-404',{S:40});await h.refresh();await h.dispose('PO-404','S',{passed:25,washing:5});
  o.render();await o.pump();
  o.R('qcdOpenPO("PO-404")');o.render();await o.pump(20);o.R('qcdOpenPO("PO-404")');await o.pump(20);
  const listenersEntries=o.L.activePaths().filter(p=>p==='po_qc_entries').length;
  const rows1=o.rows();
  const hasVoidBtn=rows1.length&&rows1.every(r=>o.dom.all(r,n=>/Void/.test(n.textContent||'')&&n.tagName==='BUTTON').length===1);
  // a void from another device arrives live and is struck through with who and why
  const e=entries(S).filter(x=>x.type==='disp')[0];
  const mu=o.w.dev('mustafa');await mu.refresh();
  await voidE(mu,e.id,'sorted the wrong bundle');
  await o.pump(20);
  const voided=o.rows().filter(r=>/qcd-void/.test(r.className||''));
  const txt=voided.length?voided[0].textContent:'';
  // a different PO replaces the listener (never two); Back and leaving tear it down
  o.R('qcdOpenPO("PO-402")');await o.pump(20);
  const afterSwap=o.L.activePaths().filter(p=>p==='po_qc_entries').length;
  const swapped=o.R('qclEntriesOf("PO-402")!==null&&qclEntriesOf("PO-404")===null');
  o.R('qcdBack()');await o.pump(20);
  const afterBack=o.L.activePaths().filter(p=>p==='po_qc_entries').length;
  o.R('qcdOpenPO("PO-404")');await o.pump(20);
  const reopened=o.L.activePaths().filter(p=>p==='po_qc_entries').length;
  o.R('window.showPage("dashboard")');await o.pump(20);
  const afterLeave=o.L.active.size;
  const att=o.L.attached,det=o.L.detached;
  return{
    'opening a PO attaches exactly ONE entry listener':listenersEntries===1,
    'the entry log lists the receipt and the disposition with who and what':rows1.length===2&&/Faizan/.test(rows1.map(r=>r.textContent).join(' '))&&/Haris/.test(rows1.map(r=>r.textContent).join(' '))&&/Sorted 30 pcs of S/.test(rows1.map(r=>r.textContent).join(' ')),
    'every live entry has a Void button for a manager':hasVoidBtn,
    'a remote void arrives live: the row is struck through (class qcd-void) with who and why':voided.length===1&&/mustafa/.test(txt)&&/sorted the wrong bundle/.test(txt),
    'a voided row has no Void button':voided.length===1&&o.dom.all(voided[0],n=>n.tagName==='BUTTON').length===0,
    'opening another PO swaps the listener (still one)':afterSwap===1,
    'the swapped listener holds the NEW PO\'s log, not the old one':swapped===true,
    'Back detaches the entry listener':afterBack===0,
    'the entry listener comes back with the next PO':reopened===1,
    'leaving the page leaves NO listener running (all detached)':afterLeave===0&&att===det
  };
};
SC.voidFromScreen=async mut=>{
  const o=await observer(mut),S=o.w.S;
  const f=o.w.dev('faizan'),h=o.w.dev('haris');
  await f.refresh();await f.receive('PO-404',{S:40});await h.refresh();await h.dispose('PO-404','S',{passed:25});
  o.render();await o.pump();
  o.R('qcdOpenPO("PO-404")');o.render();await o.pump(20);o.R('qcdOpenPO("PO-404")');await o.pump(20);
  const e=entries(S).filter(x=>x.type==='disp')[0];
  o.R('qcdDlgOpen({kind:"voidEntry",entryId:'+J(e.id)+'})');await o.pump(5);
  const dlg=o.ctx.document.getElementById('qcd-dlg');
  const shown=!!dlg&&/Void this entry/.test(dlg.textContent);
  const shortR=await o.R('(function(){_qcdUi.dlg.reason="x";return qcdVoidEntrySave(null);})()');
  const rs=await o.R('(function(){_qcdUi.dlg.reason="entered on the wrong size";return qcdVoidEntrySave(null);})()');
  await o.pump(20);
  return{
    'the Void dialog opens for an entry':shown,
    'a reason shorter than 3 characters is refused on the screen':shortR&&shortR.ok===false&&shortR.code==='invalid',
    'a valid reason voids the disposition through the writer':rs&&rs.ok===true&&entries(S).filter(x=>x.id===e.id)[0].status==='void',
    'the dialog closes and the row is struck through':!o.ctx.document.getElementById('qcd-dlg')&&o.rows().filter(r=>/qcd-void/.test(r.className||'')).length===1,
    'the PO count is untouched by the void':po(S,'PO-404').qcEntryCount===2&&invariant(S)
  };
};

/* mutations: [label, scenario, check name, mut] */
const MUT=[
  ['the disposition writes no entry','oneEntry','each disposition save writes exactly one disp entry (two saves, two entries)',M(PRO,"        tx.set(eref,eb.data);\n","")],
  ['the disposition does not move qcEntryCount','oneEntry','the invariant holds: qcEntryCount == number of entry documents',M(PRO,"entryCount=qcwNextCount(live);patch.qcEntryCount=entryCount;","entryCount=qcwNextCount(live);")],
  ['the receive does not move qcEntryCount','oneEntry','pos.qcEntryCount counts the entries (3)',M(QCWR,"          ppatch.qcEntryCount=qcwNextCount(po);\n","")],
  ['no entry id check on retry (disposition)','idempotent','the repeated disposition (same entry id) is "already saved": the rows are NOT doubled',{[PRO]:[["if(ex&&typeof ex.exists==='function'&&ex.exists()){already=true;return;}",""],["some(e=>e&&e.dispId===dispId)","some(e=>false)"]]}],
  ['the author may void after 24 hours','voidDisp','after 24 hours the author is refused ...',M(QCW,"if(now-(typeof entry.at==='number'?entry.at:0)>QCW_VOID_WINDOW_MS)return","if(false)return")],
  ['anyone may void anyone\'s entry','voidDisp','another floor person cannot void someone else\'s entry',M(QCW,"if(entry.by!==u)return'Only a manager","if(false)return'Only a manager")],
  ['no compensating rows','voidDisp','compensating NEGATIVE rows were appended (voidOf the disposition), the originals stay',M(QCW,"qty:-Number(e.qty),ts:ts","qty:0,ts:ts")],
  ['a void of a void goes through','voidDisp','a void of a void is refused',M(QCW,"if(E.status!=='live')throw _qcwRefuse('refused','QC entry '+entryId+' is already void.');","")],
  ['the transfer guard is off','guards','a disposition whose pieces are already on a transfer cannot be voided (names the size and what to undo)',M(QCW,"if(tr>ready)return","if(false)return")],
  ['the rework guards are off','guards','a disposition whose rework was already resolved cannot be voided',{[QCW]:[["if(res>init)return","if(false)return"],["if(g&&g.tagged>0)return","if(false)return"]]}],
  ['a lot void leaves its entry live','lotVoid','the lot\'s receive entry is void in the same commit (who, why)',M(QCWR,"        if(eref)tx.update(eref,{status:'void',voidedAt:now,voidedBy:a.u,voidReason:why});\n","")],
  ['legacy POs get an entry','legacy','a legacy PO (no flow key) writes no entry document',M(QCW,"return!!po&&po.flow===2&&typeof phCanQcOps","return!!po&&typeof phCanQcOps")],
  ['non-ops people get an entry','legacy','a person who is not QC ops (arfat) saves the disposition as before and writes no entry',M(QCW,"typeof phCanQcOps==='function'&&phCanQcOps(u)===true;","true;")],
  ['the listener is never detached on Back','screen','Back detaches the entry listener',M(DEPT,"  if(typeof qclStopEntries==='function')qclStopEntries();\n","")],
  ['the listener is never swapped for another PO','screen','the swapped listener holds the NEW PO\'s log, not the old one',M(LIVE,"  qclStopEntries();\n  _qclAttach('entries'","  _qclAttach('entries'")]
];

module.exports=async function(){
  const s=suite('qc-m3');
  const res={};
  for(const n of Object.keys(SC)){
    s.section(n);
    let r;try{r=await SC[n]();}catch(e){r={['THREW '+n+': '+(e.stack||e).toString().split('\n').slice(0,3).join(' | ')]:false};}
    res[n]=r;Object.keys(r).forEach(k=>s.ok(k,!!r[k]));
  }

  s.section('firestore.rules (as TEXT: the emulator file drives the real engine)');
  {
    const i=RULES.indexOf('match /po_qc_entries/{id}');
    const blk=i>-1?RULES.slice(i,RULES.indexOf('}',RULES.indexOf('allow delete',i))+1):'';
    const fn=name=>{const j=RULES.indexOf('function '+name);return j>-1?RULES.slice(j,RULES.indexOf('\n    function ',j+10)>-1?Math.min(RULES.indexOf('\n    function ',j+10),RULES.indexOf('\n    match ',j)>-1?RULES.indexOf('\n    match ',j):1e9):RULES.length):'';};
    const create=fn('qcEntryCreateOk'),voidF=fn('qcEntryVoidOk');
    const only=ruleList('qcEntryCreateOk','hasOnly'),all=ruleList('qcEntryCreateOk','hasAll');
    s.ok('the block exists',/match \/po_qc_entries\/\{id\}/.test(RULES)&&blk.length>0);
    s.ok('read is the usual (QA read or signed in)',/allow read: if isQaRead\(\) \|\| signedIn\(\);/.test(blk));
    s.ok('create needs isQcOps() AND the shape helper (never signedIn() alone)',/allow create: if isQcOps\(\) && qcEntryCreateOk\(request\.resource\.data, id\);/.test(blk)&&!/allow create: if signedIn\(\)/.test(blk));
    s.ok('update needs isQcOps() AND the void shape',/allow update: if isQcOps\(\) && qcEntryVoidOk\(request\.resource\.data, resource\.data\);/.test(blk));
    s.ok('delete is false',/allow delete: if false;/.test(blk));
    s.ok('the create shape has an allow-list (hasOnly) and a required list (hasAll)',only.length>10&&all.length>5&&all.every(k=>only.indexOf(k)>-1));
    s.ok('the types are exactly receive and disp',/d\.type in \['receive','disp'\]/.test(create));
    s.ok('status must be live and flow must be 2 (no legacy PO)',/d\.status == 'live' && d\.flow == 2/.test(create));
    s.ok('the stamp is bound: by = caller (phBy), byUid = request.auth.uid',/phBy\(d\.by\) && d\.byUid == request\.auth\.uid/.test(create));
    s.ok('at is bound to +-5 minutes of the server clock (no serverTimestamp bridge)',/qcEntryAtOk\(d\.at\)/.test(create)&&/<= 300000/.test(RULES.slice(RULES.indexOf('function qcEntryAtOk'),RULES.indexOf('function qcEntryAtOk')+200)));
    s.ok('the id is tied to the PO and the type',/id\.matches\('\^' \+ d\.poId \+ '-' \+ \(d\.type == 'receive' \? 'R' : 'D'\)/.test(create));
    s.ok('the entry is bound to the PO write: getAfter(pos).qcEntryCount == get(pos).qcEntryCount + 1',/getAfter\(\/databases\/\$\(database\)\/documents\/pos\/\$\(d\.poId\)\)\.data\.get\('qcEntryCount', 0\)\s*==\s*get\(\/databases\/\$\(database\)\/documents\/pos\/\$\(d\.poId\)\)\.data\.get\('qcEntryCount', 0\) \+ 1/.test(create));
    s.ok('size limits (byName 60, total <= 100000, sizes 1..12, buckets 1..5)',/byName\.size\(\) <= 60/.test(create)&&/d\.total <= 100000/.test(create)&&/phqcSizesOk\(d\.sizes\)/.test(create)&&/d\.buckets\.keys\(\)\.size\(\) <= 5/.test(create));
    s.ok('the void changes only status / voidedAt / voidedBy / voidReason, live -> void',/affectedKeys\(\)\.hasOnly\(\['status','voidedAt','voidedBy','voidReason'\]\)/.test(voidF)&&/r\.status == 'live' && d\.status == 'void'/.test(voidF));
    s.ok('the void is bound: voidedBy = caller, time within 5 min, reason 3+ characters',/phBy\(d\.get\('voidedBy', ''\)\)/.test(voidF)&&/qcEntryAtOk\(d\.get\('voidedAt', null\)\)/.test(voidF)&&/size\(\) >= 3/.test(voidF));
    s.ok('the void is the manager or the author within 24 hours',/isProdOpsManager\(\) \|\| \(phBy\(r\.by\) && request\.time\.toMillis\(\) - r\.at <= 86400000\)/.test(voidF));
    s.ok('the pos rule and the stock_transfers / bstock_* rules were NOT touched (still signedIn() writes)',/match \/stock_transfers\/\{doc\}\s*\{[^}]*allow write: if signedIn\(\)/.test(RULES)&&/match \/bstock_items\/\{doc\}\s*\{[^}]*allow write: if signedIn\(\)/.test(RULES)&&/match \/bstock_cartons\/\{doc\}\s*\{[^}]*allow write: if signedIn\(\)/.test(RULES));
    // the documents the JS builds satisfy the rules' own lists
    const w=await world(),f=w.dev('faizan'),h=w.dev('haris');
    await f.refresh();await f.receive('PO-404',{S:40});await h.refresh();await h.dispose('PO-404','S',{passed:10});
    const E=entries(w.S);
    s.ok('every key the JS writes is in the rules\' hasOnly list, and every hasAll key is written',E.length===2&&E.every(e=>{const k=Object.keys(e).filter(x=>x!=='id');return k.every(x=>only.indexOf(x)>-1)&&all.every(x=>k.indexOf(x)>-1);}));
    s.ok('the receive entry has sizes + lotId and no size / buckets; the disp entry the reverse',E.filter(e=>e.type==='receive').every(e=>e.sizes&&e.lotId&&!e.size&&!e.buckets)&&E.filter(e=>e.type==='disp').every(e=>e.size&&e.buckets&&!e.sizes&&!e.lotId));
    // the QC ops list of the JS equals isQcOps() in the rules (floor + managers)
    const floor=/function isQcFloor\(\)\s*\{[^}]*userEmail\(\) in \[([^\]]*)\]/.exec(RULES)[1].split(',').map(x=>x.trim().replace(/'/g,'')).filter(Boolean);
    const mgr=/function isProdOpsManager\(\)\s*\{[^}]*userEmail\(\) in \[([^\]]*)\]/.exec(RULES)[1].split(',').map(x=>x.trim().replace(/'/g,'')).filter(Boolean);
    const ruleOps=floor.concat(mgr).map(e=>e.replace('@groovy.op','')).sort();
    const names=['afnan','ammar','mustafa','faizan','haris','shahmeer','arfat','sami','raees','umair','kashif','claude'];
    const jsOps=names.filter(u=>f.app.run('phCanQcOps('+J(u)+')')===true).sort();
    s.eq('the JS list of who gets an entry (phCanQcOps) equals isQcOps() in the rules',J(jsOps),J(ruleOps));
    // the 24 h window and the 5 min window equal the rules
    s.ok('the JS windows equal the rules (24 h void, 5 min at)',/QCW_VOID_WINDOW_MS=86400000/.test(read(QCW))&&/QCW_AT_WINDOW_MS=300000/.test(read(QCW)));
    // QA / Arfat cannot create: isQcOps is the only gate
    s.ok('Arfat and QA are not in isQcOps (floor = faizan, haris, shahmeer; managers = afnan, ammar, mustafa)',J(floor.sort())===J(['faizan@groovy.op','haris@groovy.op','shahmeer@groovy.op'])&&J(mgr.sort())===J(['afnan@groovy.op','ammar@groovy.op','mustafa@groovy.op']));
  }

  s.section('wiring: files, cache, index, backup, delete guard');
  {
    const idx=read('index.html'),sw=read('sw.js');
    s.ok('index.html loads js/qc-write.js with a ?v= tag, after qc-live.js',/qc-live\.js\?v=[^"]+"><\/script>\n<script src="\/js\/qc-write\.js\?v=[0-9a-z]+"><\/script>/.test(idx));
    s.ok('sw.js precaches /js/qc-write.js',/'\/js\/qc-write\.js'/.test(sw));
    const v=Number((/CACHE_VERSION = 'v(\d+)'/.exec(sw)||[])[1]);
    s.ok('CACHE_VERSION is v438 or higher (origin/main was v437)',v>=438,String(v));
    s.ok('the backup list exports po_qc_entries',/'po_qc_entries'/.test(read('js/prod-backup.js')));
    s.ok('a PO with entries cannot be deleted (_PO_LINKS has po_qc_entries by poId)',/col:'po_qc_entries',\s*field:'poId'/.test(read('js/pos.js')));
    const ix=JSON.parse(read('firestore.indexes.json')).indexes.filter(x=>x.collectionGroup==='po_qc_entries');
    s.ok('the composite index poId ASC + at ASC exists for po_qc_entries',ix.length===1&&ix[0].fields.map(f=>f.fieldPath+':'+f.order).join()==='poId:ASCENDING,at:ASCENDING');
    const code=t=>t.split('\n').map(l=>l.replace(/\/\/.*$/,'')).join('\n');
    s.ok('only the writers (qc-write.js, production.js qcRecord, ph-qc-write.js) touch po_qc_entries; qc-live.js only reads it',!/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction)\s*\(/.test(code(read(LIVE))));
  }

  s.section('each guard reverted once: the named check must fail');
  for(const [label,sc,check,mut] of MUT){
    let r;try{r=await SC[sc](mut);}catch(e){r={[check]:false,__threw:String(e&&e.message||e).slice(0,160)};}
    const hit=Object.keys(r).filter(k=>k===check);
    s.ok('revert "'+label+'" fails "'+check+'"',hit.length===1?r[check]===false:false,hit.length?'':'(check name not found: '+Object.keys(r).join(' / ')+')');
  }
  return s;
};
