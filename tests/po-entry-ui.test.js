/* ─────────────────────────────────────────────────────────────────────────
   tests/po-entry-ui.test.js — js/po-entry.js, the screen (PO flow redesign, Phase 3), over tests/ph-dom.js and an in-memory
   Firestore. Who sees an editable form, who sees it read-only, the guide rail, the two-step make-live, hostile strings, the wiring
   from the registry / Cutting / the PO page, the views before and after (js/po-sheet.js). Geometry is the layout fragments' job; this holds the behaviour.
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

const J=JSON.stringify;
module.exports=async function(){
  const s=suite('po-entry-ui');

  s.section('Kashif on a PC: the editable paper + the guide');
  {
    const d=await K.boot({});
    s.ok('poeOpen opens it',d.open()===true);
    const h=d.host();
    s.ok('the bar names the PO and its state, and has Save on it',/PO-120 · Black Hoodie/.test(textOf(h))&&/Draft/.test(textOf(h))&&!!byId(d,'poe-save-state'));
    s.ok('the info grid shows the PO facts',/Black Hoodie/.test(textOf(h))&&/GHD012/.test(textOf(h))&&/Fleece 320gsm Black/.test(textOf(h)));
    s.eq('one input per size + the bundle box per size',['XS','S','M','L','XL','2XL'].filter(z=>byId(d,'poe-cut-'+z)&&byId(d,'poe-split-'+z)).length,6);
    s.ok('the scan box, the fabric picker and the master list are there',!!byId(d,'poe-scan')&&!!byId(d,'poe-fabsel')&&!!byId(d,'poe-master'));
    const rail=byId(d,'poe-rail');
    s.ok('the guide lists six things, each with a glyph AND a word (not colour alone), all missing at first',d.dom.all(rail,n=>/poe-check /.test(n.className+' ')).length===6&&d.dom.all(rail,n=>/poe-todo/.test(n.className)).length===6&&/missing/.test(textOf(rail))&&/○/.test(textOf(rail)));
    s.ok('Save is off (nothing to save) and Make live is off with the reason as text',btnWith(d,/^Save$/).disabled===true&&btnWith(d,/Data complete: make PO live/).disabled===true&&/Something is still missing/.test(textOf(rail)));
    // type a size and see the check cell and totals update WITHOUT rebuilding the input
    const cut=byId(d,'poe-cut-S');type(d,'poe-cut-S','50');
    s.ok('the input is the same element after typing (the caret survives)',byId(d,'poe-cut-S')===cut);
    s.ok('totals: cut 50 of 100 ordered, below what may go live: how many to go, in words',/50 of 100 cut, 50 to go/.test(textOf(byId(d,'poe-rail'))));
    s.ok('Save is on now ("Unsaved changes" shown)',!btnWith(d,/^Save$/).disabled&&/Unsaved changes/.test(textOf(byId(d,'poe-save-state'))));
    const chk=()=>textOf(byId(d,'poe-check-S'));
    type(d,'poe-split-S','20 17 13');
    s.eq('bundles that add up: how many pieces, in how many bundles',chk(),'50 of 50 in bundles (3)');
    type(d,'poe-split-S','20 17');
    s.eq('too few: how many are left',chk(),'37 of 50 in bundles, 13 left');
    type(d,'poe-split-S','20-17,15');
    s.eq('too many: by how many (anything between the numbers separates them)',chk(),'52 in bundles, 2 more than were cut');
    type(d,'poe-split-S','20 0');s.eq('a bundle of 0 is no bundle',chk(),'Not a bundle list');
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
    s.ok('the finished PO is shown right after, read only, with every paper of it and the pass number',d.dom.all(d.host(),n=>n.tagName==='INPUT').length===0&&/Fabric gate pass/.test(textOf(d.host()))&&/GP-301/.test(textOf(d.host()))&&/Final PO/.test(textOf(d.host())));
  }

  s.section('who sees what');
  {
    const ph=await K.boot({ua:K.PHONE,width:390});ph.open();
    s.ok('Kashif on a phone: nothing to type, a read-only note instead',K.inputs(ph.dom,ph.host()).length===0&&/Data entry is done on a PC\. On a phone this PO is read-only\./.test(textOf(ph.host())));
    s.ok('and the PO is still shown (read-only, not hidden)',/PO-120/.test(textOf(ph.host()))&&/Black Hoodie/.test(textOf(ph.host())));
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
    s.ok('cutting goes on: how many are cut and how many to go, no alarm, the pieces are not ticked, Make live is off, and finishing short can be asked',(t=>/40 of 100 cut, 60 to go\. Add the next day's cut, or ask for approval to finish short\./.test(t)&&/○3Pieces60 to go/.test(t)&&!/outside/.test(t))(textOf(byId(g,'poe-rail')))&&btnWith(g,/Data complete: make PO live/).disabled===true&&!!btnWith(g,/Ask for approval to finish short/),textOf(byId(g,'poe-rail')));
    const ov=await K.boot({entry:{sizes:{S:'80',M:'80'},split:{S:[80],M:[80]},master:'Alam',rolls:[K.GOOD.rolls[0]]}});ov.open();
    s.ok('too many: outside the gate, as before',/outside 70-130/.test(textOf(byId(ov,'poe-rail')))&&!!btnWith(ov,/Ask a manager to approve this cut/));
    btnWith(g,/Ask for approval to finish short/).onclick();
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

  s.section('typing that was not saved survives a reload; saved data is never replaced by it');
  {
    const store={},tick=()=>new Promise(r=>setTimeout(r,20));
    const a=await K.boot({store});a.open();type(a,'poe-cut-S','44');
    const b=await K.boot({store});b.open();await tick();
    s.ok('opened again: the typing is back, unsaved, and it is said',byId(b,'poe-cut-S').value==='44'&&/Unsaved changes/.test(textOf(byId(b,'poe-save-state')))&&/not saved/i.test(textOf(b.host())),textOf(byId(b,'poe-rail')).slice(0,160));
    const c=await K.boot({store,entry:K.GOOD});c.open();await tick();
    s.ok('somebody saved a newer revision meanwhile: that one is on the screen, the typing is only offered',byId(c,'poe-cut-S').value==='50'&&!!btnWith(c,/Use the typed numbers/));
    btnWith(c,/Use the typed numbers/).onclick();
    s.ok('taken on purpose: it is in the fields, not saved yet',byId(c,'poe-cut-S').value==='44'&&!btnWith(c,/^Save$/).disabled);
    btnWith(c,/^Save$/).onclick();await tick();
    s.eq('a save clears the copy on the device',Object.keys(store).filter(k=>/^groovy-poe-/.test(k)).length,0);
  }

  s.section('an offered older copy that is not answered');
  {
    const store={},tick=()=>new Promise(r=>setTimeout(r,20)),rep=d=>textOf(byId(d,'poe-rail'));
    const a=await K.boot({store});a.open();type(a,'poe-cut-S','44');
    const c=await K.boot({store,entry:K.GOOD});c.open();await tick();type(c,'poe-use-1','25');
    const e=await K.boot({store,entry:K.GOOD});e.open();await tick();
    s.ok('typing on does not write over it: after a reload both are there',byId(e,'poe-use-1').value==='25'&&byId(e,'poe-cut-S').value==='50'&&!!btnWith(e,/Use the typed numbers/));
    btnWith(e,/^Save$/).onclick();await tick();await tick();
    const f=await K.boot({store,entry:K.GOOD});f.open();await tick();
    s.ok('nor does saving: it is still offered',!!btnWith(f,/Use the typed numbers/)&&!/Unsaved changes/.test(textOf(byId(f,'poe-save-state'))));
    btnWith(f,/Use the typed numbers/).onclick();
    s.eq('taken: the older numbers are in the fields',byId(f,'poe-cut-S').value,'44');
    btnWith(f,/^Save$/).onclick();await tick();await tick();
    s.eq('answered and saved: nothing stays on the device',Object.keys(store).filter(k=>/^groovy-poe-/.test(k)).length,0);
  }

  s.section('a saved cut that was a mistake: everything taken out and saved');
  {
    const d=await K.boot({entry:K.GOOD});d.open();const tick=()=>new Promise(r=>setTimeout(r,20)),rail=()=>textOf(byId(d,'poe-rail'));
    d.a.run("_poe.w.rolls=[];_poe.dirty=true");type(d,'poe-cut-S','');
    s.ok('one size still has pieces: its bundles are judged as always',/bundles for S do not add up/.test(rail()),rail().slice(0,200));
    type(d,'poe-cut-M','');s.ok('nothing is left: no word about bundles',!/do not add up/.test(rail()),rail().slice(0,200));
    btnWith(d,/^Save$/).onclick();await tick();await tick();
    const e=d.f.store.get('pos/PO-120').cutEntry;s.ok('saved empty, and no roll is held',!e.rolls.length&&!Object.keys(e.split||{}).length&&!Object.keys(e.sizes||{}).length,JSON.stringify(e));
    s.ok('it says so, nothing is unsaved',/No roll is held for this PO/.test(rail())&&!/Unsaved changes/.test(textOf(byId(d,'poe-save-state'))),rail().slice(0,200));
  }

  s.section('Enter goes to the next box');
  {
    const d=await K.boot({});d.open();const at=()=>d.a.ctx.document.activeElement.id,key=(id,k)=>{let p=0;byId(d,id).onkeydown({key:k||'Enter',preventDefault(){p++;}});return p;};
    byId(d,'poe-cut-S').focus();
    s.ok('from S to M, not to a size that was not ordered',key('poe-cut-S')===1&&at()==='poe-cut-M');
    key('poe-cut-M');s.eq('after the last size, nothing cut and no roll: the roll box',at(),'poe-scan');
    s.ok('another key is left alone',key('poe-cut-S','5')===0&&at()==='poe-scan');
    type(d,'poe-cut-S','55');type(d,'poe-cut-M','31');key('poe-cut-M');s.eq('the pieces are typed: the bundles of the first size',at(),'poe-split-S');
    const box=byId(d,'poe-split-S'),add=t=>type(d,'poe-split-S',box.value+t);
    s.eq('nothing is filled in for him',box.value+byId(d,'poe-split-M').value+(box.placeholder||''),'');
    add('20');key('poe-split-S');s.eq('Enter makes room for the next bundle and stays',J([box.value,at()]),J(['20 ','poe-split-S']));
    add('20');key('poe-split-S');add('15');key('poe-split-S');s.eq('all pieces are in bundles: Enter goes to the next size',J([box.value,at()]),J(['20 20 15','poe-split-M']));
    type(d,'poe-split-M','18 15');key('poe-split-M');s.eq('too many pieces: it stays, and says it beside the box',J([at(),textOf(byId(d,'poe-check-M'))]),J(['poe-split-M','33 in bundles, 2 more than were cut']));
    byId(d,'poe-last-M').onclick();s.eq('the last bundle is taken off, the box is ready for another',J([byId(d,'poe-split-M').value.trim(),at()]),J(['18','poe-split-M']));
    byId(d,'poe-last-M').onclick();s.ok('and the one before, until there is none',byId(d,'poe-split-M').value.trim()===''&&byId(d,'poe-last-M').disabled===true);
    key('poe-split-M');s.eq('Enter on an empty box goes on',at(),'poe-scan');
    const m=byId(d,'poe-split-M');let stop=0;const paste=t=>m.onpaste({clipboardData:{getData:()=>t},preventDefault(){stop++;}});
    m.selectionStart=m.selectionEnd=0;paste('18 13');s.eq('a pasted line is left to the browser',stop,0);
    paste('18\n9\r\n4');s.eq('a pasted column keeps its numbers apart',J([m.value,stop,textOf(byId(d,'poe-check-M'))]),J(['18 9 4',1,'31 of 31 in bundles (3)']));
    type(d,'poe-split-S','20 20 14');btnWith(d,/^Save$/).onclick();await new Promise(r=>setTimeout(r,20));
    const e=d.f.store.get('pos/PO-120').cutEntry;s.eq('saved as before: a list for each size; the one that does not add up is named and stays typed',J([e.split,byId(d,'poe-split-S').value]),J([{M:[18,9,4]},'20 20 14']));
    s.ok('and it can not go live like that',btnWith(d,/Data complete: make PO live/).disabled===true&&/not the bundles for S/.test(textOf(byId(d,'poe-rail'))));
    const again=await K.boot({store:d.store,po:Object.assign(K.po2(),d.f.store.get('pos/PO-120'))});again.open();s.eq('opened again: the typed bundles are still there',byId(again,'poe-split-S').value,'20 20 14');
  }

  s.section('going live is asked in sight');
  {
    const d=await K.boot({entry:K.GOOD});d.open();btnWith(d,/Data complete: make PO live/).onclick();
    s.ok('the question has the focus, not its button; Save, the guide and the totals make room',d.a.ctx.document.activeElement.id==='poe-summary'&&!btnWith(d,/^Save$/)&&!/Guide/.test(textOf(byId(d,'poe-rail'))));
    btnWith(d,/^Make it live$/).onclick();
    s.eq('the last question too',d.a.ctx.document.activeElement.id,'poe-summary');
  }

  s.section('leaving by the menu');
  {
    const d=await K.boot({}),run=c=>d.a.run(c);d.open();type(d,'poe-cut-S','9');
    run("currentPage='gatepass';_phTkOnPage()");
    s.ok('the entry stops: it draws nothing over the next page and does not hold back an update',run('_poe.active')===null&&run('poeTyping()')===false);
    d.open();s.eq('the typing is back when he returns',byId(d,'poe-cut-S').value,'9');
    run("currentPage='po-detail';_phTkOnPage()");s.ok('on its own page it goes on',!!run('_poe.active'));
  }

  s.section('typing during a save is not marked as saved');
  {
    const d=await K.boot({});d.open();type(d,'poe-cut-S','50');btnWith(d,/^Save$/).onclick();type(d,'poe-cut-S','51');
    await new Promise(r=>setTimeout(r,20));
    s.ok('the first value is saved, the later one is still there and still unsaved',d.f.store.get('pos/PO-120').cutEntry.sizes.S===50&&byId(d,'poe-cut-S').value==='51'&&/Unsaved changes/.test(textOf(byId(d,'poe-save-state'))));
  }

  s.section('a roll that is not the fabric of the PO: a warning, not a stop');
  {
    const d=await K.boot({}),odd=(po,b)=>{Object.assign(d.a.ctx,{__p:po,__b:b});return d.a.run('poeRollOdd(__p,__b)');};
    const P={fabric:'Jersey 220gsm',colour:'Black'};
    s.eq('same fabric and colour: nothing',odd(P,{fabType:'Jersey',gsm:220,color:'Black'}),'');
    s.eq('another fabric',odd(P,{fabType:'Twill',gsm:300,color:'Black'}),'fabric');
    s.eq('another colour',odd(P,{fabType:'Jersey',gsm:220,color:'White'}),'colour');
    const tint=(po,roll,more)=>odd(Object.assign({fabric:'Jersey 220gsm',colour:po},more),{fabType:'Jersey',gsm:220,color:roll});
    s.eq('clearly another colour',[['Caramel Brown','Raw White'],['Black','Raw White'],['Washed Black','Navy'],['Navy Blue','Sky Blue'],['Black','Grey']].map(x=>tint(...x)).join(),'colour,colour,colour,colour,colour');
    s.eq('the same colour in other words, or a word we do not know: nothing',[['Black','Jet Black'],['Jet Black','Washed Black'],['White','Raw White'],['Off White','Raw White'],['Navy','Navy Blue'],['Blue','Royal Blue'],['Caramel Brown','Mocha'],['Charcoal','Black'],['Charcoal','Dark Grey'],['Khaki','Black'],['','White']].map(x=>tint(...x)).join(''),'');
    s.eq('garment dye: the colour before dyeing counts, and without one there is no warning',[tint('Raw White','Raw White',{finishedColour:'Caramel Brown',work:{dye:true}}),tint('Caramel Brown','Raw White',{work:{dye:true}}),tint('Raw White','Black',{finishedColour:'Black',work:{dye:true}})].join('|'),'||colour');
    s.eq('rib is a trim of any PO',odd(P,{fabType:'Rib 1x1',gsm:300,color:'White'}),'');
    s.eq('the second fabric counts',odd(Object.assign({fabric2:{type:'Twill 300gsm',colour:'Navy'}},P),{fabType:'Twill',gsm:300,color:'Navy'}),'');
    s.eq('a PO with no fabric written: no warning',odd({fabric:'',colour:''},{fabType:'Twill',gsm:300,color:'Navy'}),'');
  }

  s.section('before and after: the sheet and the finished PO');
  {
    const d=await K.boot({}),run=(fn,...a)=>{d.a.ctx.__x=a;return JSON.parse(d.a.run('JSON.stringify('+fn+'(...__x))'));},T=K.NOW;
    d.open('sheet');
    s.ok('a draft of the old form: the drawn sheet, with Print sheet and Start entering the cut for Kashif',!!byId(d,'pov-paper')&&!!btnWith(d,/^Print sheet$/)&&!!btnWith(d,/Start entering the cut/)&&!/made before sheets/.test(textOf(d.host())));
    s.ok('nothing is said about versions or prints of it',!/version|printed/i.test(textOf(d.host())),textOf(d.host()).slice(0,300));
    s.eq('never printed',run('povPrinted',{}).state,'never');
    s.eq('printed after the last change',run('povPrinted',{editedAt:T-50,printLog:[{stage:'draft',at:T}]}).state,'ok');
    s.eq('changed after it was printed: the paper is old',run('povPrinted',{editedAt:T+50,printLog:[{stage:'draft',at:T}]}).state,'old');
    s.eq('a note added after it was printed: old too',run('povPrinted',{addNotes:[{at:T+50}],printLog:[{stage:'draft',at:T}]}).state,'old');
    const c=run('povCut',{sizes:{S:50,M:50},cutQty:{S:48,M:51},cutEntry:{split:{S:[24,24],M:[51]}}});
    s.eq('ordered against cut, per size and in all',J([c.ordered,c.cut,c.bundles,c.rows.map(r=>r.z+r.ordered+'/'+r.cut)]),J([100,99,3,['S50/48','M50/51']]));
    const po={id:'PO-120',flow:2,cutEntry:{passId:'GP-1'},jobs:[{kind:"printing",vendor:"Ali"},{kind:"embroidery",vendor:"Zed"}]},fab={id:'GP-1',poId:'PO-120',gpType:'fabric'};
    const jobs=JSON.parse((d.a.ctx.__x=[po],d.a.run('JSON.stringify(vgpJobs(...__x))')));
    if(jobs.length===2){
      const none=run('povPapers',Object.assign({cutQty:{S:50},stages:{cutting:{done:true}}},po),[fab],['printing']);
      s.eq('papers: the fabric pass, the first job still to be made, the second after it',J(none.map(x=>x.pass?x.pass.id:x.due?(x.mine?'make':'ask'):x.after?'after '+x.after.vendor:'?')),J(['GP-1','make','after '+jobs[0].vendor]));
    }else s.ok('the PO of the papers check has two outside jobs',false,J(jobs));
    s.ok('a voided pass is not a paper',run('povPapers',{id:'PO-120',cutEntry:{passId:'GP-1'}},[Object.assign({voided:true},fab)])[0].pass===null);
  }

  s.section('the floor test: days, bundles, weight, old paper');
  {
    const d=await K.boot({}),val=(id,v)=>{const n=byId(d,id);n.value=v;n.oninput();},run=c=>d.a.run(c);
    s.ok('nothing is typed: the app may reload itself',run('poeTyping()')===false);
    d.open();val('poe-cut-S','30');val('poe-cut-M','20');
    s.ok('typed: it may not',run('poeTyping()')===true&&run('poeKept(allPOs[0])')===true);
    val('poe-split-S','17 13');val('poe-split-M','20');
    run("_poe.scan='A1';_poeAddScanned();_poe.w.master='Alam';0");
    val('poe-use-0','21');
    const rail=()=>textOf(byId(d,'poe-rail'));
    s.ok('more than the roll weighs: red beside the box, Weight used is not done, Fabric is',/The roll has only 20 kg/.test(textOf(byId(d,'poe-use-err-0')))&&/✓1Fabricdone/.test(rail())&&/○2Weight usedmissing/.test(rail()),rail());
    val('poe-use-0','18');
    s.ok('put right: both gone',textOf(byId(d,'poe-use-err-0'))===''&&/✓2Weight useddone/.test(rail()));
    await run('_poeDoSave()');
    s.eq('one day, typed as totals: nothing about days is stored',run("JSON.stringify([allPOs[0].cutEntry.days,allPOs[0].cutEntry.sizes])"),'[null,{"S":30,"M":20}]');
    run("allPOs[0].cutEntry.updatedAt-=86400000;_poe.po=allPOs[0]");
    byId(d,'poe-day-add').onclick();
    s.ok("Add today's cut: the saved totals are yesterday's row, today is an empty one with the focus",byId(d,'poe-day-0-S').value==='30'&&byId(d,'poe-day-1-S').value===''&&d.a.ctx.document.activeElement.id==='poe-day-1-S'&&!byId(d,'poe-cut-S')&&/Sun 13 Dec/.test(textOf(d.host()))&&/Mon 14 Dec/.test(textOf(d.host())));
    val('poe-day-1-S','20');val('poe-day-1-M','30');
    s.eq('the totals are the sum',textOf(byId(d,'poe-cut-cell-S'))+' '+textOf(byId(d,'poe-cut-cell-M'))+' '+textOf(byId(d,'poe-total-pieces')),'50 50 100');
    s.eq('the bundles of the first day stay, and it says how many pieces are left',byId(d,'poe-split-S').value+'|'+textOf(byId(d,'poe-check-S')),'17 13|30 of 50 in bundles, 20 left');
    byId(d,'poe-day-1-M').onkeydown({key:'Enter',preventDefault(){}});byId(d,'poe-split-S').onfocus();
    s.eq('Enter after the pieces of the day: behind the bundles of the day before',d.a.ctx.document.activeElement.id+'|'+byId(d,'poe-split-S').value,'poe-split-S|17 13 ');
    val('poe-split-S','17 13 11 9');val('poe-split-M','20 16 14');
    byId(d,'poe-day-add').onclick();s.ok('one row a day',!byId(d,'poe-day-2-S'));
    await run('_poeDoSave()');
    s.eq('stored: the dated rows and their sum',run("JSON.stringify([allPOs[0].cutEntry.days.map(x=>[x.by,x.sizes]),allPOs[0].cutEntry.sizes])"),'[[["uzaib",{"S":30,"M":20}],["uzaib",{"S":20,"M":30}]],{"S":50,"M":50}]');
    s.ok('a day that does not add up to the totals is refused',/do not add up/.test(run("poeEntryClean({sizes:{S:5},days:[{at:1,by:'uzaib',sizes:{S:4}}]}).problems.join()")));
    const live=JSON.parse(await run("poeMakeLive('PO-120',{expectedRev:2}).then(r=>JSON.stringify(r))"));
    s.eq('the numbers of the bundles come from the app, in the order they were typed',JSON.stringify(d.f.keys('bundles/').map(k=>d.f.store.get(k)).sort((a,b)=>a.bundleNumber-b.bundleNumber).map(b=>[b.bundleNumber,b.size,b.units])),'[[41,"S",17],[42,"S",13],[43,"S",11],[44,"S",9],[45,"M",20],[46,"M",16],[47,"M",14]]');
    s.ok('going live takes the days along',live.ok&&run("allPOs[0].cutEntry.days.length")===2,JSON.stringify(live));
    run("_poeTakeMem();_poe.dirty=false;_poeGo('done')");
    s.ok('the finished PO shows the cut of each day and one button for all papers',/CUT DAY BY DAY/.test(textOf(d.host()))&&!!byId(d,'poe-print-all'));
  }
  {
    const d=await K.boot({entry:{sizes:{S:'30',M:'20'},split:{S:[30],M:[20]},master:'Alam',rolls:[K.GOOD.rolls[0]]}}),run=c=>d.a.run(c);
    run("allPOs[0].cutEntry.updatedAt-=86400000");d.open();type(d,'poe-cut-S','45');byId(d,'poe-day-add').onclick();
    s.ok("totals changed after yesterday's save: they are today's, not yesterday's",byId(d,'poe-day-0-S').value==='45'&&!byId(d,'poe-day-1-S')&&/Mon 14 Dec/.test(textOf(d.host()))&&!/Sun 13 Dec/.test(textOf(d.host())));
  }
  {
    const d=await K.boot({}),run=c=>d.a.run(c);d.open();
    byId(d,'poe-cut-S').value='30';byId(d,'poe-cut-S').oninput();
    byId(d,'poe-day-add').onclick();
    s.ok('totals typed today and not saved are the row of today',byId(d,'poe-day-0-S').value==='30'&&!byId(d,'poe-day-1-S'));
    (d.dom.all(d.host(),n=>n.getAttribute&&/Remove the cut of/.test(n.getAttribute('aria-label')||''))[0]).onclick();
    s.ok('the last row removed: totals are typed again',byId(d,'poe-cut-S').value==='');
    const old=x=>{d.a.ctx.__p=Object.assign({qty:80,sheetVersion:2,editedAt:200,sheetChange:'quantity 296 to 80',printLog:[{stage:'draft',at:100,by:'uzaib',byName:'Kashif'}],sheetWas:[{v:1,qty:296,till:150}]},x);return run("(function(){const o=povOld(__p);return o&&phI18nT(o.key,o.params,'en')+'|'+(o.change||'');})()");};
    s.eq('the paper is an older version: said with both numbers',old(),'You printed version 1. It is now version 2: 296 to 80 pieces. Print again.|quantity 296 to 80');
    s.eq('printed after the change: nothing to say',old({printLog:[{stage:'draft',at:300,by:'uzaib'}]}),null);
    s.ok('a change from before versions were kept: the older words',/The PO changed after the last print/.test(old({sheetWas:undefined})));
  }

  s.section('wiring');
  {
    const reg=fs.readFileSync(path.join(ROOT,'js/por-screens.js'),'utf8');
    s.ok('the entry button of a PO calls window.poeOpen, and is there only when it exists',/typeof window\.poeOpen==='function'/.test(reg)&&/entry:v=>window\.poeOpen\(v\)/.test(reg));
    const d=await K.boot({});
    s.ok('window.poeOpen is a function once the file is loaded',d.a.run("typeof window.poeOpen")==='function');
    const banner=d.a.run("_poFlowBannerHTML(allPOs[0])");
    s.ok('the PO page banner now has a working Open data entry button',/onclick="window\.poeOpen\('PO-120'\)"/.test(banner)&&!/disabled/.test(banner.slice(banner.indexOf('pofl-entry'))));
    s.ok('registry action is no longer gated for the missing screen',d.a.run("typeof window.poeOpen==='function'")===true);
    const pos=fs.readFileSync(path.join(ROOT,'js/pos.js'),'utf8');
    s.ok('renderDetailPage hands a flow:2 PO to the screen first, behind typeof',/po\.flow===2&&typeof window\.poeDetailOverride==='function'&&window\.poeDetailOverride\(po\)/.test(pos));
    const d2=await K.boot({});d2.open();
    d2.a.run("viewingPO='PO-120';renderDetailPage()");
    s.ok('a background re-render of the PO page keeps the data-entry screen (does not replace it)',byId(d2,'poe-cut-S')!==null);
    const bk=btnWith(d2,/PO page/);
    s.ok('the back button leaves it',!!bk);
  }
  return s;
};
