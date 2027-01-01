/* QC flow v1: every save of the Packing, manager and PO screens pressed over the REAL writers (js/production.js, js/ph-qc-write.js, js/qc-write.js, js/qc-v1-write.js) on the fake
   store of tests/qc-m0-fs.js with the made-up floor of tests/e2e-qc/screens-seed.js. The other suites of these screens stub the writers, so a writer that changes its terms would pass
   there; here it is refused as in the app. The checker's own saves are in tests/qc-v1-checker.test.js (real writers too). Every result is read from the store. */
'use strict';
const {suite}=require('./harness.js'),{makeStore,clone}=require('./qc-m0-fs.js'),{CLOCK}=require('./qc-m0-kit.js'),{buildSeed,PEOPLE}=require('./e2e-qc/screens-seed.js');
const {page,T:{tick,until}}=require('./qc-v1-checker.test.js');
const J=JSON.stringify,FILES=['js/qc-datacheck.js','js/qc-v1-manager.js','js/qc-v1-packing.js','js/qc-v1-po.js'];
module.exports=async function(){
  const s=suite('qc-v1-real-saves'),eq=(n,a,b)=>s.ok(n,J(a)===J(b),J(a)+' wanted '+J(b));
  CLOCK.frozen=false;
  const seed=await buildSeed(CLOCK.t),POS=seed.pos,fresh=()=>{const S=makeStore();Object.keys(seed.docs).forEach(k=>S.put(k,clone(seed.docs[k])));return S;};
  const rows=(S,c)=>S.colKeys(c).map(k=>Object.assign(S.get(k),{_id:k.split('/').pop()})),po=(S,id)=>S.get('pos/'+id);
  const on=async(S,u)=>{
    const P=await page(S,u,{files:FILES,ready:u==='packing'?"(_posLoadAt=_posLoadAt||Date.now(),true)&&_qcsPkPos().state==='ok'&&_qcsPkStock().state==='ok'":''});P.R('_posLoadAt=_posLoadAt||Date.now()');P.ctx.window.printDocument=async()=>{};P.ctx.window.bstockPrintCarton=async()=>{};
    P.lab=t=>{const n=P.dom.all(P.dom.body,x=>/^(INPUT|SELECT|TEXTAREA)$/.test(x.tagName)&&x.getAttribute('aria-label')===t)[0];if(!n)throw new Error('no field '+t+' in '+P.text().slice(0,600));return n;};
    P.set=(t,v)=>P.lab(t).tagName==='SELECT'?P.pick(P.lab(t),v):P.type(P.lab(t),v);
    P.last=t=>{const l=P.btns(t);P.press(t,l.length-1);};
    P.why=t=>P.type(P.dom.all(P.dom.body,x=>x.tagName==='TEXTAREA'||(x.tagName==='INPUT'&&x.type!=='search')).slice(-1)[0],t);
    P.end=async()=>{await tick(5);await until(()=>!P.busy(),'the save to end');await tick(5);};
    P.say=()=>P.alerts().join(' | ')+' / '+P.toasts().slice(-2).join(' | ');
    return P;
  };
  const basit=PEOPLE.basit.employeeId,stored=x=>/Basit/.test(x);

  s.section('packing');
  {
    const S=fresh(),P=await on(S,'packing'),id=POS.readyForStn;
    await P.go('pk-stn',id);P.set('Size M in this note','10');P.press(/^Book stock transfer/);await P.pin('Basit');
    const t=po(S,id).stockTransfers.slice(-1)[0];s.ok('STN: booked, by the person',t&&t.size==='M'&&t.qty===10&&t.emp===basit&&stored(t.by)&&/is booked/.test(P.text()),J(t)+P.say());

    const n=rows(S,'bstock_items').length,box=async(q,c)=>{await P.go('pk-bstock');P.press('Box '+POS.bstock+' size L');P.set('Pieces into the carton',q);P.set('Carton',c);P.last('Box');await P.pin('Basit');};
    await box('4','__new__');let it=rows(S,'bstock_items');const a=it.filter(x=>x.poId===POS.bstock&&x.size==='L')[0];
    s.ok('box, new carton: saved, by the person',it.length===n+1&&a&&a.qty===4&&stored(a.assignedBy),J(a||null)+P.say());
    await box('1',a.cartonId);it=rows(S,'bstock_items');s.ok('box, the same carton',it.length===n+2&&it.filter(x=>x.cartonId===a.cartonId).length===2,P.say());
    const r0=P.dev.app.ctx.window.bstockAssign;P.ctx.window.bstockAssign=(k,z)=>r0(k,z);await box('1','__new__');
    s.ok('(the real writer refuses a box without the PIN check, and the screen says so)',rows(S,'bstock_items').length===n+2&&/Enter your PIN first/.test(P.say()),P.say());P.ctx.window.bstockAssign=r0;P.key('Escape');

    // the answer of a box gets lost: found by the person's name, not put in twice
    await P.go('pk-bstock');P.R("__rt=runTransaction;runTransaction=async function(d,f){await __rt(d,f);runTransaction=async function(){throw Object.assign(new Error('net'),{code:'unavailable'});};throw Object.assign(new Error('net'),{code:'unavailable'});}");
    await box('1',a.cartonId);P.R('runTransaction=__rt');eq('a lost answer of a box: found, one line more',[rows(S,'bstock_items').length,P.toasts().some(x=>/It was boxed already, into/.test(x))],[n+3,true]);

    await P.go('pk-bstock');P.press('Transfer '+a.cartonId+' out');s.ok('transfer out: says the login is shown',/transfer record cannot keep your name yet/.test(P.text()));P.last(/^Transfer out/);await P.pin('Basit');
    const c=S.get('bstock_cartons/'+a.cartonId);s.ok('transfer out: the carton and its lines',c.status==='transferred'&&rows(S,'bstock_items').filter(x=>x.cartonId===a.cartonId).every(x=>x.transferred),P.say());
    eq('and that is so: the record has the login',c.transferBy,'Packing Team');
  }
  {
    const S=fresh(),P=await on(S,'qcteam'),had=po(S,POS.olderA).packingReceipts.length;
    await P.go('older');P.set('Receive now '+POS.olderA+' M','3');const i=P.btns(/^Record receipt/).findIndex(b=>{for(let n=b;n;n=n.parentNode)if(/\bqcs-card\b/.test(n.className||''))return n.textContent.includes(POS.olderA);});P.press(/^Record receipt/,i);await P.pin('Rida');
    const r=po(S,POS.olderA).packingReceipts;s.ok('older receipt: once, 3 pieces',r.length===had+1&&r[had].qty===3&&/Rida/.test(J(r[had])),J(r.slice(-1))+P.say());
  }

  s.section('the QC manager and the Operations Manager');
  {
    const S=fresh(),P=await on(S,'shahmeer'),close=async(id,f)=>{await P.go('mg-short');P.press(new RegExp('^Close (short|as Ready|over|.*) ?'+id));if(f)f();P.press('Confirm close');await P.end();return S.get('po_qc_recon/'+id);};
    let r=await close(POS.askedExact);s.ok('close as Ready',r.status==='closed'&&r.closedBy==='shahmeer',P.say());
    r=await close(POS.askedShort,()=>{P.pick(P.selects().slice(-1)[0],'lost_in_line');P.why('fourteen never came');});s.ok('close short, with reason and cause',r.status==='closed'&&r.overrides.slice(-1)[0].cause==='lost_in_line'&&r.overrides.slice(-1)[0].reason==='fourteen never came',P.say());
    const H=POS.manyBundles,h0=rows(S,'pos/'+H+'/history').length;await P.go('mg-bundles',H);P.type(P.inputs()[0],'look in cutting');P.press(/^Hold the bundle/);await P.end();
    const h=rows(S,'pos/'+H+'/history').filter(x=>x.type==='qc_bundle_decision');s.ok('a bundle decision',h.length===1&&rows(S,'pos/'+H+'/history').length===h0+1&&/look in cutting/.test(J(h)),J(h)+P.say());
    const O=await on(S,'afnan');await O.go('po',POS.askedExact);O.press('Reopen');O.why('count it again');O.press('Reopen PO');await O.end();r=S.get('po_qc_recon/'+POS.askedExact);s.ok('reopen, by the owner\'s own login',r.status!=='closed'&&/afnan/i.test(J(rows(S,'pos/'+POS.askedExact+'/history').filter(x=>/reopen/.test(x.type)))),P.say());
  }

  s.section('PO in QC: void and undo');
  {
    const S=fresh(),id=POS.halfCounted,P=await on(S,'qcteam'),act=async(tab,re,why,go,who)=>{if(tab){P.press(tab);await until(()=>P.btns(re).length,tab+': '+re);}P.press(re);P.why(why);P.last(go);await P.pin(who);};
    // the station's own fresh saves, so the 24 hours of a void still run
    await P.go('po',id);await act('',/^Void Lot 1/,'counted only part','Void lot','Haris');
    const l=rows(S,'po_qc_lots').filter(x=>x.poId===id)[0],h=rows(S,'pos/'+id+'/history').filter(x=>x.type==='qc_lot_voided')[0];
    s.ok('a lot is void, and the history has the person',l.status==='void'&&h&&/Haris/.test(h.byName)&&h.data.employeeId===PEOPLE.haris.employeeId,J(h||null)+P.say());
    s.ok('so has the PO',po(S,id).packingReceipts.filter(x=>x.qty<0).every(x=>/Haris/.test(x.by))&&po(S,id).packingReceipts.some(x=>x.qty<0));

    const RS=POS.readyToSort;await P.go('ck-sort',RS);const seg=P.dom.all(P.dom.body,x=>x.tagName==='BUTTON'&&x.textContent==='Passed'||x.tagName==='BUTTON'&&/^Passed/.test(x.textContent))[0];P.dom.click(seg);P.press(/^Save sort · size S/);await P.pin('Haris');
    const n=po(S,RS).qcDispositions.length;s.ok('(a sort to void)',n===1,P.say());
    await P.go('po',RS);await act('Entries',/^Void: Sorted/,'sorted wrong','Void entry','Haris');
    const d=po(S,RS).qcDispositions,e=rows(S,'po_qc_entries').filter(x=>x.poId===RS&&x.type==='disp')[0];
    s.ok('a sort is void, and its minus row has the person',d.length===2&&d[1].qty===-d[0].qty&&d[1].emp===PEOPLE.haris.employeeId&&/Haris/.test(d[1].by)&&e.status==='void',J(d)+P.say());

    const RW=POS.inRework,m=po(S,RW).qcDispositions.length;const O=await on(S,'mustafa');await O.go('po',RW);O.press('Entries');await until(()=>O.btns(/^Undo: Rework fixed/).length,'the entries');O.press(/^Undo: Rework fixed/);O.why('typed wrong');O.last('Undo rework');await O.end();
    s.ok('a rework result is undone, on the Operations Manager\'s own login',po(S,RW).qcDispositions.length>m&&rows(S,'po_qc_entries').some(x=>x.poId===RW&&x.type==='rework_undo'&&/Mustafa/.test(x.byName)),O.say());
  }
  return s;
};
