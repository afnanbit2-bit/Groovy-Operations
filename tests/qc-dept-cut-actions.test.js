/* QC Department: Lock cut now / Replace the cut snapshot / Adopt old receipts (26 Dec 2026), the three PO actions Production Ops ▸ Afloat POs
   had and the QC Department did not. Drives the REAL screen (js/qc-dept.js over js/qc-shared.js + js/qc-confirms.js) and the REAL writers
   (phQcLockCut, phQcRelock, phQcAdoptLegacy) over the in-memory Firestore of tests/qc-dept-receiving.test.js (real transaction semantics).
   Held: WHO sees which button (Lock: managers; Replace: owners live, other managers disabled with the reason, nobody else; Adopt: managers),
   and that it is the same answer as Afloat's phqcCutActions; the confirm is required (nothing is written when the dialog opens, on step 1,
   or on Not yet); the revision the person confirmed is the one sent (a change underneath is refused as stale, nothing written, the person
   told); the writer's own refusals are printed in the dialog; a double press writes once; the three buttons are not drawn on a closed PO;
   Faizan / Haris / view-only accounts get none.
   Each important guard is reverted once in a scratch copy of the source and a named check must FAIL.
   NOT proved here: geometry (a layout fragment would be needed), real Firestore / rules (tests/rules-emulator-qc.js), a real phone. */
'use strict';
const path=require('path');
const {suite}=require('./harness');
const RC=require('./qc-dept-receiving.test.js');
const fs=require('fs'),vm=require('vm');
// the receiving screen's boot, plus js/ph-ui.js: the shared confirm dialogs (js/qc-confirms.js) build their nodes with ph-ui's phEl, which
// index.html loads long before the QC Department
// open(): the shared open() waits up to 3 s for the PO detail, which accounts without access (Arfat, Kashif) never get: the screen draws
// "This page is not for your account" at once, so each such open burned the full 3 s (6 per pass x 13 passes = ~230 s). Same wait, but it
// also ends on that refusal text (a condition, not a shorter timeout); the 20 ms settle after it is unchanged.
const boot=function(o){const m=RC.boot(o);vm.runInContext(fs.readFileSync(path.join(__dirname,'..','js/ph-ui.js'),'utf8'),m.ctx,{filename:'ph-ui.js'});
  m.open=async function(po){po=po||'PO-366';const ctx=m.ctx,dom=m.dom;ctx.location.hash='#qc/'+po;ctx.document.getElementById('main-content').textContent='';
    ctx.qcdRenderPage(ctx.document.getElementById('main-content'));
    await settle(()=>!!dom.all(dom.body,n=>n.getAttribute&&n.getAttribute('data-qcd-detail')).length||/not found|not a new-style|Could not|not for your account/.test(dom.body.textContent),3000);
    await sleep(20);};
  return m;};
const J=JSON.stringify;
const NOW=Date.UTC(2026,11,16,7,0,0),DAY=86400000;
const PO='PO-366';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const settle=async(pred,ms)=>{const t0=Date.now();while(Date.now()-t0<(ms||2000)){if(pred())return true;await sleep(10);}return pred();};

// a reconciliation locked at the cut the PO was printed with (M 34, L 36 = 70)
const lockedRecon=function(o){
  return Object.assign({poId:PO,status:'locked',rev:1,
    cutLock:{sizes:{M:34,L:36},total:70,cutAt:new Date(NOW-DAY).toISOString(),cutBy:'Alam',lockedAt:NOW-DAY,lockedBy:'faizan',source:'first_lot'},
    lotCount:0,voidCount:0,lastLotAt:0,overrides:[],legacyIds:[],closedAt:0,closedBy:'',closedByName:'',closeVerdict:null,tolPct:2,tolBasis:'total',
    createdAt:NOW-DAY,createdBy:'faizan',updatedAt:NOW-DAY,updatedBy:'faizan',updatedByName:'Faizan'},o||{});
};
const seedRecon=function(o){return function(fk){fk.store['po_qc_recon/'+PO]=lockedRecon(o);};};
const drifted=function(fk){fk.store['pos/'+PO].cutQty={M:34,L:38};fk.store['pos/'+PO].cutBySize={M:34,L:38};};   // the recorded cut moved after the lock
const OLD=[{id:'RCV-1-M',receiptId:'RCV-1',size:'M',qty:10,by:'Faizan',ts:'2026-12-10T05:00:00.000Z'}];

const act=(m,a)=>m.dom.all(m.dom.body,n=>n.getAttribute&&n.getAttribute('data-qcd-act')===a)[0]||null;
const isOff=n=>!!n&&(n.disabled===true||n.getAttribute('aria-disabled')==='true');
const dlg=m=>m.byId('phaf-dlg-back');
const txtOf=n=>n?n.textContent:'';
const wr=(m,kind)=>m.fk.log.writes.filter(w=>w.tx>0&&(!kind||w.path.indexOf(kind)===0));
const fillCause=(m,v)=>{const s=m.byId('phaf-dlg-cause');s.value=v;m.dom.dispatch(s,'change');};
const fillReason=(m,v)=>{const r=m.byId('phaf-dlg-reason');r.value=v;m.dom.dispatch(r,'input');};
const go=async m=>{const b=m.byId('phaf-dlg-go');m.click(b);await sleep(60);await settle(()=>true,50);await sleep(40);};

async function body(mut){
  const R={};const K=(k,v)=>{R[k]=!!v;};
  const SEC=async(name,fn)=>{try{await fn();}catch(e){R[name+' - section threw: '+String(e&&e.message||e).slice(0,100)]=false;}};

  /* 1. Lock cut now */
  await SEC('lock',async()=>{
    // WHO sees it
    const seen={};
    for(const u of ['afnan','ammar','mustafa','arfat','faizan','haris','uzaib']){const m=boot({mut,user:u});await m.open();seen[u]=!!act(m,'lock');}
    K('lock: a button for the managers (afnan, ammar, mustafa) on a PO with a recorded cut and no reconciliation yet',seen.afnan&&seen.ammar&&seen.mustafa);
    K('lock: NO button for Faizan, Haris, Arfat or Kashif (the same rule as Afloat: managers only)',!seen.faizan&&!seen.haris&&!seen.arfat&&!seen.uzaib);
    const m=boot({mut,user:'mustafa'});await m.open();
    const b=act(m,'lock');
    K('lock: the label is the Afloat wording (Lock cut now), the button sits in the detail action bar',/Lock cut now/.test(txtOf(b))&&/qcd-d-actions/.test(String(b.parentNode&&b.parentNode.className)));
    m.click(b);await sleep(20);
    K('lock: pressing it only OPENS a confirm (role dialog, the cut in words); NOTHING is written yet',!!dlg(m)&&/PO-366/.test(txtOf(dlg(m)))&&/M 34, L 36|L 36, M 34/.test(txtOf(dlg(m)))&&wr(m).length===0);
    m.click(m.byId('phaf-dlg-no'));await sleep(20);
    K('lock: "Not yet" closes the confirm and writes nothing',!dlg(m)&&wr(m).length===0&&!m.fk.store['po_qc_recon/'+PO]);
    m.click(act(m,'lock'));await sleep(20);
    const g=m.byId('phaf-dlg-go');m.click(g);m.click(g);await sleep(120);await settle(()=>!!m.fk.store['po_qc_recon/'+PO],1500);await sleep(80);
    const rc=m.fk.store['po_qc_recon/'+PO];
    K('lock: Lock confirmed (even pressed twice) = ONE transaction writing the reconciliation with the cut locked at 70 pcs (source manual) and a qc_cut_locked history row',
      !!rc&&rc.cutLock&&rc.cutLock.total===70&&rc.cutLock.source==='manual'&&wr(m,'po_qc_recon').length===1&&Object.keys(m.fk.store).filter(k=>k.indexOf('pos/'+PO+'/history/')===0&&m.fk.store[k].type==='qc_cut_locked').length===1);
    K('lock: the confirm closes, a toast says it, the Lock button is gone (the cut is final)',!dlg(m)&&m.toasts.some(t=>/PO-366/.test(t.m)&&!t.e)&&!act(m,'lock'));
    // the writer's own refusal is printed IN the dialog
    const m2=boot({mut,user:'mustafa'});await m2.open();
    m2.fk.store['po_qc_recon/'+PO]=lockedRecon();   // someone else locked it after the screen read
    m2.click(act(m2,'lock'));await sleep(20);await go(m2);
    K('lock: a reconciliation made underneath is refused (nothing written), the person is told it changed and the confirm closes',wr(m2).length===0&&!dlg(m2)&&/Someone else changed|PO-366/.test(m2.txt()));
    // offline
    const m3=boot({mut,user:'mustafa',offline:true});await m3.open();
    m3.click(act(m3,'lock'));await sleep(20);await go(m3);
    K('lock: offline is refused out loud IN the dialog, nothing written',!!dlg(m3)&&/connection|offline|online/i.test(txtOf(m3.byId('phaf-dlg-msg')))&&wr(m3).length===0);
  });

  /* 2. Replace the cut snapshot */
  await SEC('relock',async()=>{
    const seen={};
    for(const u of ['afnan','ammar','mustafa','arfat','faizan','haris','uzaib']){const m=boot({mut,user:u,seed:[seedRecon(),drifted]});await m.open();const b=act(m,'relock');seen[u]=b?(isOff(b)?'off':'on'):'none';}
    K('relock: LIVE for the owners (afnan, ammar) when the recorded cut differs from the lock',seen.afnan==='on'&&seen.ammar==='on');
    K('relock: Mustafa (a manager, not an owner) sees it DISABLED, with the reason beside it (so he knows whom to ask)',seen.mustafa==='off');
    K('relock: Faizan, Haris, Arfat and Kashif get none',seen.faizan==='none'&&seen.haris==='none'&&seen.arfat==='none'&&seen.uzaib==='none');
    const mm=boot({mut,user:'mustafa',seed:[seedRecon(),drifted]});await mm.open();
    K('relock: the disabled one says why in words, and the drift band shows the change (L 36 → 38)',/owner/i.test(txtOf(mm.byId('qcd-act-relock-why')))&&/L 36 → 38/.test(mm.txt()));
    // no drift: nothing is drawn
    const nd=boot({mut,user:'afnan',seed:[seedRecon()]});await nd.open();
    K('relock: with NO drift there is nothing to replace, so no button at all',!act(nd,'relock'));

    const m=boot({mut,user:'afnan',seed:[seedRecon(),drifted]});await m.open();
    m.click(act(m,'relock'));await sleep(20);
    K('relock: pressing it opens step 1 (cause and reason boxes); NOTHING is written',!!dlg(m)&&!!m.byId('phaf-dlg-cause')&&!!m.byId('phaf-dlg-reason')&&wr(m).length===0);
    await go(m);
    K('relock: Continue with no cause and no reason is refused in the dialog, still step 1, nothing written',!!m.byId('phaf-dlg-cause')&&wr(m).length===0);
    fillCause(m,'cutting_miscount');fillReason(m,'L recounted at cutting');await go(m);
    K('relock: step 2 reads the cause and the reason back (the locked cut beside the recorded one is on step 1); STILL nothing written',!!m.byId('phaf-ov-sum')&&/L recounted at cutting/.test(txtOf(m.byId('phaf-ov-sum')))&&wr(m).length===0);
    await go(m);await settle(()=>wr(m,'po_qc_recon').length>0,1500);await sleep(60);
    const rc=m.fk.store['po_qc_recon/'+PO];
    const row=(rc.overrides||[]).filter(o=>o.kind==='relock')[0];
    K('relock: confirmed = ONE transaction: the lock now holds L 38 (total 72), ONE relock override row with before and after, the cause written at the start of its reason',
      wr(m,'po_qc_recon').length===1&&rc.cutLock.sizes.L===38&&rc.cutLock.total===72&&!!row&&row.before.L===36&&row.after.L===38&&/^Cause: Cutting miscount/.test(row.reason)&&/L recounted at cutting/.test(row.reason));
    K('relock: the confirm closes, a toast says it, and with the drift gone the Replace button is gone too',!dlg(m)&&m.toasts.some(t=>/PO-366/.test(t.m)&&!t.e)&&!act(m,'relock'));

    // stale: the revision the person CONFIRMED is the one sent
    const s=boot({mut,user:'afnan',seed:[seedRecon(),drifted]});await s.open();
    s.click(act(s,'relock'));await sleep(20);fillCause(s,'lost_in_line');fillReason(s,'two lost in the line');await go(s);
    s.fk.store['po_qc_recon/'+PO].rev=7;   // someone else changed it between step 2 and the confirm
    await go(s);
    K('relock: a revision changed under the open confirm is refused as stale: nothing written, the confirm closes, the person is told "Someone else changed it"',
      wr(s).length===0&&!dlg(s)&&/Someone else changed/.test(s.txt())&&s.fk.store['po_qc_recon/'+PO].cutLock.sizes.L===36);
    // closed PO: never drawn
    const c=boot({mut,user:'afnan',seed:[seedRecon({status:'closed',closedAt:NOW-3600000,closedBy:'faizan',closedByName:'Faizan'}),drifted],po:{currentStage:'completed'}});await c.open();
    K('relock: not drawn on a closed PO (the cut is final)',!act(c,'relock')&&!act(c,'lock'));
  });

  /* 3. Adopt old receipts */
  await SEC('adopt',async()=>{
    const seen={};
    for(const u of ['afnan','ammar','mustafa','arfat','faizan','haris','uzaib']){const m=boot({mut,user:u,po:{packingReceipts:OLD}});await m.open();seen[u]=!!act(m,'adopt');}
    K('adopt: a button for the managers while old Packing receipts are not adopted yet',seen.afnan&&seen.ammar&&seen.mustafa);
    K('adopt: none for Faizan, Haris, Arfat or Kashif',!seen.faizan&&!seen.haris&&!seen.arfat&&!seen.uzaib);
    const none=boot({mut,user:'mustafa'});await none.open();
    K('adopt: nothing to adopt (no old receipts): no button',!act(none,'adopt'));
    const m=boot({mut,user:'mustafa',po:{packingReceipts:OLD}});await m.open();
    const b=act(m,'adopt');
    K('adopt: the label carries the lot number (Adopt old receipts as lot #1) and the note says 10 units are there from the old page',/Adopt old receipts as lot #1/.test(txtOf(b))&&/10/.test(txtOf(m.dom.all(m.dom.body,n=>/qcd-cut-legacy/.test(String(n.className)))[0])));
    m.click(b);await sleep(20);
    K('adopt: pressing it opens step 1 (a reason box, no cause); nothing written',!!dlg(m)&&!!m.byId('phaf-dlg-reason')&&!m.byId('phaf-dlg-cause')&&wr(m).length===0);
    fillReason(m,'abc');await go(m);
    K('adopt: a reason under 5 characters is refused in the dialog, nothing written',!!m.byId('phaf-dlg-reason')&&wr(m).length===0);
    fillReason(m,'old receipts from the Packing page');await go(m);
    K('adopt: step 2 reads the reason back and says the cut is locked at the same time; STILL nothing written',!!m.byId('phaf-ov-sum')&&wr(m).length===0);
    await go(m);await settle(()=>wr(m,'po_qc_lots').length>0,1500);await sleep(60);
    const lots=Object.keys(m.fk.store).filter(k=>k.indexOf('po_qc_lots/')===0).map(k=>m.fk.store[k]);
    const rc=m.fk.store['po_qc_recon/'+PO];
    K('adopt: confirmed = ONE transaction: a src:legacy lot of 10 (M), the reconciliation created with the cut locked and the receipt id recorded as adopted, a qc_legacy_adopted history row',
      lots.length===1&&lots[0].src==='legacy'&&lots[0].total===10&&lots[0].sizes.M===10&&!!rc&&rc.cutLock.total===70&&J(rc.legacyIds)===J(['RCV-1-M'])&&Object.keys(m.fk.store).filter(k=>k.indexOf('pos/'+PO+'/history/')===0&&m.fk.store[k].type==='qc_legacy_adopted').length===1);
    K('adopt: pos.packingReceipts is NOT changed, the confirm closes, a toast says it, and the button is gone (nothing left to adopt)',
      J(m.fk.store['pos/'+PO].packingReceipts)===J(OLD)&&!dlg(m)&&m.toasts.some(t=>/PO-366/.test(t.m)&&!t.e)&&!act(m,'adopt'));
    // stale
    const s=boot({mut,user:'mustafa',po:{packingReceipts:OLD}});await s.open();
    s.click(act(s,'adopt'));await sleep(20);fillReason(s,'old receipts from the Packing page');await go(s);
    s.fk.store['po_qc_recon/'+PO]=lockedRecon({rev:4});   // someone else locked the cut meanwhile
    await go(s);
    K('adopt: a reconciliation made under the open confirm is refused as stale: nothing written, the person is told',wr(s,'po_qc_lots').length===0&&!dlg(s)&&/Someone else changed/.test(s.txt()));
  });

  /* 4. the host: these dialogs are this screen's, not Afloat's */
  await SEC('host',async()=>{
    const m=boot({mut,user:'mustafa'});await m.open();
    m.click(act(m,'lock'));await sleep(20);
    K('host: the confirm is drawn inside the QC Department detail, with the dialog role',!!dlg(m)&&m.dom.all(dlg(m),n=>n.getAttribute&&n.getAttribute('role')==='dialog').length>0);
    const box=m.byId('phaf-dlg-back').children[0];
    m.dom.dispatch(box,'keydown',{key:'Escape',preventDefault(){}});await sleep(20);
    K('host: Escape inside the confirm closes it and writes nothing',!dlg(m)&&wr(m).length===0);
    m.click(act(m,'lock'));await sleep(20);
    m.R('qcdSheetOpen("")');await sleep(20);
    K('host: opening the QC Department receive sheet closes a cut confirm (one dialog at a time)',!dlg(m)&&!!m.byId('qcd-sheet'));
    // Back clears a half-done confirm
    m.click(act(m,'lock'));await sleep(20);
    m.R('qcdBack()');await sleep(20);await m.open();
    K('host: leaving the PO and coming back finds no half-open confirm',!dlg(m));
  });
  return R;
}

const MUTS=[
  ['Lock offered to everyone','js/qc-confirms.js',[["if(mgr&&t.exp&&t.exp.ok&&t.exp.source==='live'&&t.reconOk&&!rc)out.lock={on:true};","if(t.exp&&t.exp.ok&&t.exp.source==='live'&&t.reconOk&&!rc)out.lock={on:true};"]],'lock: NO button for Faizan'],
  ['Replace offered to managers, not only owners','js/qc-confirms.js',[["return phqcIsOwner(u)&&!!t&&t.reconOk&&t.lotsOk&&!!t.rec&&t.rec.ok&&_phqcOpenRecon(t.recon)","return phqcIsManager(u)&&!!t&&t.reconOk&&t.lotsOk&&!!t.rec&&t.rec.ok&&_phqcOpenRecon(t.recon)"]],'relock: Mustafa'],
  ['Adopt offered to the floor','js/qc-confirms.js',[["if(!phqcIsManager(u)||!t||!t.reconOk||!t.lotsOk||!t.rec||!t.rec.ok)return false;","if(!t||!t.reconOk||!t.lotsOk||!t.rec||!t.rec.ok)return false;"]],'adopt: none for Faizan'],
  ['the QC Department draws no cut buttons','js/qc-dept.js',[["  _qcdCutBar(bar,id,ct);\n","  \n"]],'lock: a button for the managers'],
  ['the QC Department does not draw the confirm','js/qc-dept.js',[["if(_qcdCutDlgOpen()&&ct)host.appendChild(_phqcDlgNode(ct,{}));","if(false)host.appendChild(_phqcDlgNode(ct,{}));"]],'lock: pressing it only OPENS a confirm'],
  ['Lock writes at once (no confirm)','js/qc-confirms.js',[["_phqcDlg={kind:'lock',poId:t.id,reason:'',msg:null,opener:opener||'phaf-lock-btn'};_phqcFocusId='phaf-dlg-go';_phqcPaint();return true;","_phqcDlg={kind:'lock',poId:t.id,reason:'',msg:null,opener:opener||'phaf-lock-btn'};_phqcFocusId='phaf-dlg-go';_phqcPaint();phqcDlgGo();return true;"]],'lock: pressing it only OPENS a confirm'],
  ['Relock step 2 skipped (Continue writes at once)','js/qc-confirms.js',[["if(d.step!=='confirm'){\n    d.step='confirm';","if(false){\n    d.step='confirm';"]],'relock: step 2 reads the cause'],
  ['the confirmed revision not sent (0 instead)','js/qc-confirms.js',[["res=await phQcRelock(t.id,{expectedRev:rev,","res=await phQcRelock(t.id,{expectedRev:0,"]],'relock: a revision changed under the open confirm'],
  ['the relock cause not written into the reason','js/qc-confirms.js',[["reason:phI18nT('afloat.ov_relock_reason',{cause:phI18nT('afloat.cause_'+d.cause,null,'en'),why:why},'en')","reason:why"]],'relock: confirmed = ONE transaction'],
  ['the double press guard removed','js/qc-confirms.js',[["if(_phqcBusy)return{ok:false,code:'busy'};\n  const t=_phqcFindTile(d.poId);if(!t){d.msg=phI18nD('afloat.rx_gone');","const t=_phqcFindTile(d.poId);if(!t){d.msg=phI18nD('afloat.rx_gone');"]],'lock: Lock confirmed (even pressed twice)'],
  ['the adopt reason minimum dropped','js/qc-confirms.js',[["if(_phqcStr(d.reason).trim().length<_phqcReasonMin())return phI18nD('afloat.ov_reason_short',{n:_phqcReasonMin()});","if(false)return phI18nD('afloat.ov_reason_short',{n:_phqcReasonMin()});"]],'adopt: a reason under 5 characters is refused'],
  ['Replace drawn on a closed PO','js/qc-confirms.js',[["if(rc&&_phqcOpenRecon(rc)&&t.reconOk&&t.exp&&t.exp.ok&&t.exp.source==='lock'){","if(rc&&t.reconOk&&t.exp&&t.exp.ok&&t.exp.source==='lock'){"]],'relock: not drawn on a closed PO'],
  ['the host never registered (dialogs cannot find the PO)','js/qc-dept.js',[["if(typeof phqcSetHost==='function')phqcSetHost(QCD_HOST);","if(false)phqcSetHost(QCD_HOST);"]],'lock: pressing it only OPENS a confirm']
];

module.exports=async function(){
  const s=suite('qc-dept-cut-actions');
  s.section('Lock cut now / Replace the cut snapshot / Adopt old receipts inside the QC Department (real js, real writers, in-memory Firestore)');
  const base=await body(null);
  Object.keys(base).forEach(k=>s.ok(k,base[k]));
  s.section('every important guard reverted once: a named check must fail');
  for(const mu of MUTS){
    let r;
    try{r=await body({[mu[1]]:mu[2]});}catch(e){s.ok('break "'+mu[0]+'" landed: '+String(e.message).slice(0,80),false);continue;}
    const failed=Object.keys(r).filter(k=>!r[k]);
    s.ok('break "'+mu[0]+'" fails a named check ('+(failed[0]||'none').slice(0,70)+')',failed.length>0&&failed.some(k=>k.indexOf(mu[3])>-1));
  }
  return s;
};
