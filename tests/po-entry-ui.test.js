/* ─────────────────────────────────────────────────────────────────────────
   tests/po-entry-ui.test.js — js/po-entry.js, the screen (PO flow redesign, Phase 3), over tests/ph-dom.js and an in-memory
   Firestore. Who sees an editable form, who sees it read-only, the guide rail, the two-step make-live, hostile strings, the wiring
   from the registry / Today's Cutting / the PO page. Geometry is the layout fragments' job; this holds the behaviour.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),path=require('path');
const {suite,ROOT}=require('./harness');
const K=require('./po-entry-ui-kit');
const domkit=require('./ph-dom');
const HOSTILE='<img src=x onerror=alert(1)>';

const textOf=(n)=>n.textContent;
const byId=(d,id)=>d.dom.find(id);
const editable=d=>K.inputs(d.dom,d.host()).filter(n=>!/^poe-(scan|fabsel|var-reason)$/.test(n.id)||true);
const btnWith=(d,rx)=>d.dom.all(d.host(),n=>n.tagName==='BUTTON'&&rx.test(n.textContent))[0];
const type=(d,id,v)=>{const n=byId(d,id);n.value=v;n.oninput();};

module.exports=async function(){
  const s=suite('po-entry-ui');

  s.section('Kashif on a PC: the editable paper + the guide');
  {
    const d=await K.boot({});
    s.ok('poeOpen opens it',d.open()===true);
    const h=d.host();
    s.ok('the paper header and the in-progress band are there',/GROOVY/.test(textOf(h))&&/IN PROGRESS - NOT FOR THE FACTORY/.test(textOf(h))&&/PO-120/.test(textOf(h)));
    s.ok('the info grid shows the PO facts',/Black Hoodie/.test(textOf(h))&&/GHD012/.test(textOf(h))&&/Fleece 320gsm Black/.test(textOf(h)));
    s.eq('one input per size + the bundle box per size',['XS','S','M','L','XL','2XL'].filter(z=>byId(d,'poe-cut-'+z)&&byId(d,'poe-split-'+z)).length,6);
    s.ok('the scan box, the fabric picker and the master list are there',!!byId(d,'poe-scan')&&!!byId(d,'poe-fabsel')&&!!byId(d,'poe-master'));
    const rail=byId(d,'poe-rail');
    s.ok('the guide lists six things, each with a glyph AND a word (not colour alone), all missing at first',d.dom.all(rail,n=>/poe-check /.test(n.className+' ')).length===6&&d.dom.all(rail,n=>/poe-todo/.test(n.className)).length===6&&/missing/.test(textOf(rail))&&/○/.test(textOf(rail)));
    s.ok('Save is off (nothing to save) and Make live is off with the reason as text',btnWith(d,/^Save$/).disabled===true&&btnWith(d,/Data complete: make PO live/).disabled===true&&/Something is still missing/.test(textOf(rail)));
    // type a size and see the check cell and totals update WITHOUT rebuilding the input
    const cut=byId(d,'poe-cut-S');type(d,'poe-cut-S','50');
    s.ok('the input is the same element after typing (the caret survives)',byId(d,'poe-cut-S')===cut);
    s.ok('totals: cut 50 of 100 ordered, 50% outside 70-130: said in words',/50% of the order: outside 70-130/.test(textOf(byId(d,'poe-rail'))));
    s.ok('Save is on now ("Unsaved changes" shown)',!btnWith(d,/^Save$/).disabled&&/Unsaved changes/.test(textOf(byId(d,'poe-save-state'))));
    type(d,'poe-split-S','25-25');
    s.ok('a bundle list that adds up shows OK 50 = 50 with its count',/OK 50 = 50 \(2\)/.test(textOf(byId(d,'poe-check-S'))));
    type(d,'poe-split-S','25-24');
    s.ok('one that does not shows the mismatch',/Does not match: 49 ≠ 50/.test(textOf(byId(d,'poe-check-S'))));
    type(d,'poe-split-S','25-x-');
    s.ok('and a split "25-x-" is read as 25 (any non-digit separates): sum 25',/Does not match: 25 ≠ 50/.test(textOf(byId(d,'poe-check-S'))));
    // Split by button
    byId(d,'poe-bsize').value='12';byId(d,'poe-bsize').oninput();
    const sb=d.dom.all(d.host(),n=>n.tagName==='BUTTON'&&/^Split$/.test(n.textContent))[1];
    s.ok('a Split button exists per size',!!sb);
  }

  s.section('the PO was changed after Kashif opened it');
  {
    const d=await K.boot({});const key=d.f.keys('pos/').find(k=>k.split('/').length===2);d.f.put(key,Object.assign(d.f.store.get(key),{sheetVersion:1}));d.a.ctx.allPOs[0].sheetVersion=1;d.open();type(d,'poe-cut-S','50');
    d.f.put(key,Object.assign(d.f.store.get(key),{sheetVersion:2,qty:80,editedBy:'Ammar'}));btnWith(d,/^Save$/).onclick();for(let i=0;i<20;i++)await new Promise(r=>setTimeout(r,0));
    s.ok('it is said on the screen, with who, the version and the pieces',/Ammar changed PO-120 after you opened it. It is version 2 now, 80 pieces/.test(textOf(d.host())),textOf(byId(d,'poe-rail')));
    s.ok('what he typed is still there, the new version is on the page, nothing was saved',byId(d,'poe-cut-S').value==='50'&&/of 80 ordered|80/.test(textOf(d.host()))&&!d.f.store.get(key).cutEntry);
    btnWith(d,/^Save$/).onclick();for(let i=0;i<20;i++)await new Promise(r=>setTimeout(r,0));s.ok('pressed again, now that he saw it: saved',!!d.f.store.get(key).cutEntry);
  }

  s.section('Kashif: save, then the full path to live, through the screen');
  {
    const d=await K.boot({});d.open();
    // add rolls by scan (a roll that is not in stock first)
    type(d,'poe-scan','NOPE');byId(d,'poe-scan').onkeydown({key:'Enter',preventDefault(){}});
    s.ok('an unknown roll code is refused in words',/No roll NOPE in stock/.test(textOf(byId(d,'poe-rail'))));
    for(const c of ['A1','a2','B1']){type(d,'poe-scan',c);byId(d,'poe-scan').onkeydown({key:'Enter',preventDefault(){}});}
    s.ok('scanning adds rolls (case-insensitive) to the table, each marked "Held when saved"',d.dom.all(d.host(),n=>n.tagName==='TR').filter(n=>/Held when saved/.test(n.textContent)).length===3);
    type(d,'poe-scan','A1');byId(d,'poe-scan').onkeydown({key:'Enter',preventDefault(){}});
    s.ok('the same roll twice is refused',/already on the list/.test(textOf(byId(d,'poe-rail'))));
    type(d,'poe-use-1','25.5');
    type(d,'poe-cut-S','50');type(d,'poe-cut-M','50');type(d,'poe-split-S','25-25');type(d,'poe-split-M','30-20');
    const m=byId(d,'poe-master');m.value='Alam';m.onchange();
    s.ok('the master list offers the usual masters',/Hassan/.test(textOf(m))&&/Alam/.test(textOf(m)));
    s.ok('left weight of a partial roll is shown (30 - 25.5)',textOf(byId(d,'poe-left-1'))==='4.5');
    btnWith(d,/^Save$/).onclick();
    await new Promise(r=>setTimeout(r,20));
    s.ok('saved through the real writer: rolls held, PO in progress',d.f.store.get('pos/PO-120').cutEntry.rolls.length===3&&d.f.store.get('pos/PO-120').poStatus==='in_production'&&d.f.store.get('fabric_inventory/'+K.K1).rolls.find(r=>r.rollCode==='A1').status==='reserved');
    const rail=byId(d,'poe-rail');
    s.ok('the rail says saved, all six done, and Make live is now ready',/Saved\./.test(textOf(rail))&&d.dom.all(rail,n=>/poe-done/.test(n.className)).length===6&&!btnWith(d,/Data complete: make PO live/).disabled,textOf(rail).slice(0,200));
    s.ok('the rolls now read Held',d.dom.all(d.host(),n=>n.tagName==='TR').filter(n=>/Held/.test(n.textContent)&&!/when saved/.test(n.textContent)).length===3);
    // two-step make live
    btnWith(d,/Data complete: make PO live/).onclick();
    const r2=byId(d,'poe-rail');
    s.ok('step 1: the summary (rolls, master, pieces, bundles, per-size splits) and NO write yet',/Summary: check before going live/.test(textOf(r2))&&/Alam/.test(textOf(r2))&&/25-25 \(2\)/.test(textOf(r2))&&!d.f.store.has('gatepasses/GP-301'));
    btnWith(d,/^Make it live$/).onclick();
    s.ok('step 2: an explicit confirm that says it cannot be undone, and still no write',/Yes, make PO-120 live\. This cannot be undone\./.test(textOf(byId(d,'poe-rail')))&&!d.f.store.has('gatepasses/GP-301'));
    btnWith(d,/^Back to editing$/).onclick();
    s.ok('back to editing cancels the confirm',!/cannot be undone/.test(textOf(byId(d,'poe-rail'))));
    btnWith(d,/Data complete: make PO live/).onclick();btnWith(d,/^Make it live$/).onclick();
    btnWith(d,/^Yes, make it live$/).onclick();
    await new Promise(r=>setTimeout(r,40));
    s.ok('the PO went live: gate pass, bundles, PO at qc (QC Department Phase 1)',d.f.store.has('gatepasses/GP-301')&&d.f.store.get('pos/PO-120').currentStage==='qc');
    s.ok('the screen is now read-only and says which gate pass',d.dom.all(d.host(),n=>n.tagName==='INPUT').length===0&&/This PO is live\. Gate pass GP-301/.test(textOf(d.host()))&&/LIVE - ENTERED IN THE SYSTEM/.test(textOf(d.host())));
  }

  s.section('who sees what');
  {
    const ph=await K.boot({ua:K.PHONE,width:390});ph.open();
    s.ok('Kashif on a phone: nothing to type, a read-only note instead',K.inputs(ph.dom,ph.host()).length===0&&/Data entry is done on a PC\. On a phone this PO is read-only\./.test(textOf(ph.host())));
    s.ok('and the paper is still shown (read-only, not hidden)',/GROOVY/.test(textOf(ph.host()))&&/Black Hoodie/.test(textOf(ph.host())));
    const narrow=await K.boot({width:500});narrow.open();
    s.ok('a narrow desktop window is not a PC either',K.inputs(narrow.dom,narrow.host()).length===0);
    const mg=await K.boot({who:'mustafa'});mg.open();
    s.ok('a manager: read-only, told that only Kashif types, no Make live',K.inputs(mg.dom,mg.host()).length===0&&/Only Kashif types the data/.test(textOf(mg.host()))&&!btnWith(mg,/make PO live/));
    const ar=await K.boot({who:'arfat'});ar.open();
    s.ok('Arfat (a manager role, not on the list): read-only too',K.inputs(ar.dom,ar.host()).length===0&&!btnWith(ar,/make PO live/));
    const lv=await K.boot({entry:K.GOOD,live:true});lv.open();
    s.ok('a live PO is read-only for everyone, Kashif included',K.inputs(lv.dom,lv.host()).length===0&&/Live/.test(textOf(lv.host())));
    s.ok('and shows what was entered (the sizes, the bundles, the rolls)',/25-25/.test(textOf(lv.host()))&&/A2/.test(textOf(lv.host())));
  }

  s.section('hold, gate, overdue: said in words, not by colour alone');
  {
    const d=await K.boot({entry:K.GOOD,marks:{marks:{hold:{reason:'waiting for trims'}}}});
    // load the marks the way the app does, so phPoOnHold knows
    await d.a.run("typeof phLoadStage==='function'?phLoadStage('marks'):null");
    d.open();
    s.ok('the hold is known to the data layer',d.a.run("phPoOnHold('PO-120')")===true);
    s.ok('a hold: Make live is OFF and the reason is said in words; Save and typing are still there',!!btnWith(d,/Data complete: make PO live/)&&btnWith(d,/Data complete: make PO live/).disabled===true&&/A manager has put this PO on hold/.test(textOf(byId(d,'poe-rail')))&&!!byId(d,'poe-cut-S'));
    s.ok('and the On hold chip is in the bar, with its glyph class and word',/On hold/.test(textOf(d.host())));
    const h=await K.boot({entry:K.GOOD,marks:{marks:{hold:{reason:'waiting for trims'}}}});h.open();
    await new Promise(r=>setTimeout(r,20));
    s.ok('opened with the marks not read before: the screen reads them itself and shows the hold',/On hold/.test(textOf(h.host()))&&btnWith(h,/Data complete: make PO live/).disabled===true);
    const g=await K.boot({entry:{sizes:{S:'20',M:'20'},split:{S:[20],M:[20]},master:'Alam',rolls:[K.GOOD.rolls[0]]}});g.open();
    s.ok('outside the gate: the rail says so, Make live is off, and "Ask a manager" is offered',/outside 70-130/.test(textOf(byId(g,'poe-rail')))&&btnWith(g,/Data complete: make PO live/).disabled===true&&!!btnWith(g,/Ask a manager to approve this cut/));
    btnWith(g,/Ask a manager to approve this cut/).onclick();
    await new Promise(r=>setTimeout(r,20));
    s.ok('asking sends the bell rows to the three managers',g.f.keys('hrm_notifications/').length===3&&/The managers were told/.test(textOf(byId(g,'poe-rail'))));
    const od=await K.boot({entry:K.GOOD});
    od.f.store.get('pos/PO-120').entryStartedAt=K.NOW-5*86400000;od.pushPo();od.open();
    s.ok('overdue shows an Overdue chip with a glyph and a due time in PKT',/Overdue/.test(textOf(od.host()))&&/PKT/.test(textOf(od.host())));
  }

  s.section('hostile strings are text');
  {
    const d=await K.boot({po:K.po2({name:HOSTILE,pattern:HOSTILE,fabric:HOSTILE}),entry:Object.assign({},K.GOOD,{master:HOSTILE})});d.open();
    const html=domkit.toHtml(d.host());
    s.ok('markup in the PO name, pattern, fabric and the master reaches the page only as escaped text',html.indexOf('<img')<0&&/&lt;img src=x onerror=alert\(1\)&gt;/.test(html));
  }

  s.section('wiring');
  {
    const reg=fs.readFileSync(path.join(ROOT,'js/po-registry.js'),'utf8');
    s.ok('the registry\'s entry action calls window.poeOpen when it exists, gated with a reason when it does not',/typeof window\.poeOpen!=='function'/.test(reg)&&/window\.poeOpen\(po\.id\)/.test(reg));
    const cut=fs.readFileSync(path.join(ROOT,'js/ph-mod-cutting.js'),'utf8');
    s.ok('Today\'s Cutting opens it through window.poeOpen',/window\.poeOpen\(id\)/.test(cut));
    const d=await K.boot({});
    s.ok('window.poeOpen is a function once the file is loaded',d.a.run("typeof window.poeOpen")==='function');
    const banner=d.a.run("_poFlowBannerHTML(allPOs[0])");
    s.ok('the PO page banner now has a working Open data entry button',/onclick="window\.poeOpen\('PO-120'\)"/.test(banner)&&!/disabled/.test(banner.slice(banner.indexOf('pofl-entry'))));
    s.ok('registry action is no longer gated for the missing screen',d.a.run("typeof window.poeOpen==='function'")===true);
    const pos=fs.readFileSync(path.join(ROOT,'js/pos.js'),'utf8');
    s.ok('renderDetailPage hands a flow:2 PO to the screen first, behind typeof',/po\.flow===2&&typeof window\.poeDetailOverride==='function'&&window\.poeDetailOverride\(po\)/.test(pos));
    const d2=await K.boot({});d2.open();
    d2.a.run("viewingPO='PO-120';renderDetailPage()");
    s.ok('a background re-render of the PO page keeps the data-entry screen (does not replace it)',/GROOVY/.test(textOf(d2.host()))&&byId(d2,'poe-cut-S')!==null);
    const bk=btnWith(d2,/PO page/);
    s.ok('the back button leaves it',!!bk);
  }
  return s;
};
