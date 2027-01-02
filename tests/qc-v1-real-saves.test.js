/* QC flow v1: every save of the Packing, manager and PO screens pressed over the REAL writers (js/production.js, js/ph-qc-write.js, js/qc-write.js, js/qc-v1-write.js) on the fake
   store of tests/qc-m0-fs.js with the made-up floor of tests/e2e-qc/screens-seed.js. The other suites of these screens stub the writers, so a writer that changes its terms would pass
   there; here it is refused as in the app. The checker's own saves are in tests/qc-v1-checker.test.js (real writers too). Every result is read from the store. */
'use strict';
const {suite}=require('./harness.js'),{makeStore,clone}=require('./qc-m0-fs.js'),{CLOCK}=require('./qc-m0-kit.js'),{buildSeed,PEOPLE}=require('./e2e-qc/screens-seed.js');
const {page,T:{tick,until}}=require('./qc-v1-checker.test.js');
const J=JSON.stringify,FILES=['js/qc-datacheck.js','js/receive-core.js','js/qc-flow-recv.js','js/qc-recv-write.js','js/qc-v1-manager.js','js/qc-v1-packing.js','js/qc-v1-po.js','js/receive-stock.js','js/qc-v1-receive.js'];
const LOSE="__rt=runTransaction;runTransaction=async function(d,f){await __rt(d,f);throw Object.assign(new Error('net'),{code:'unavailable'});};";   // the save arrives, its answer does not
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
    s.ok('(the real writer refuses a box without the PIN check, and the screen says so)',rows(S,'bstock_items').length===n+2&&/Boxing B-stock needs your PIN/.test(P.say()),P.say());P.ctx.window.bstockAssign=r0;P.key('Escape');

    // the answer of a box gets lost: found by the person's name, not put in twice
    await P.go('pk-bstock');P.R("__rt=runTransaction;runTransaction=async function(d,f){await __rt(d,f);runTransaction=async function(){throw Object.assign(new Error('net'),{code:'unavailable'});};throw Object.assign(new Error('net'),{code:'unavailable'});}");
    await box('1',a.cartonId);P.R('runTransaction=__rt');eq('a lost answer of a box: found, one line more',[rows(S,'bstock_items').length,P.toasts().some(x=>/It was boxed already, into/.test(x))],[n+3,true]);

    await P.go('pk-bstock');P.press('Transfer '+a.cartonId+' out');s.ok('transfer out: no word that the login is shown instead of the person',!/cannot keep your name/.test(P.text()));P.last(/^Transfer out/);await P.pin('Basit');
    const c=S.get('bstock_cartons/'+a.cartonId);s.ok('transfer out: the carton and its lines',c.status==='transferred'&&rows(S,'bstock_items').filter(x=>x.cartonId===a.cartonId).every(x=>x.transferred),P.say());
    s.ok('and the record has the person and the login',/Basit/.test(c.transferBy)&&c.transferEmp===basit&&c.transferLogin==='packing',J(c));
  }
  {
    const S=fresh(),P=await on(S,'qcteam'),had=po(S,POS.olderA).packingReceipts.length;
    await P.go('older');P.set('Receive now '+POS.olderA+' M','3');const i=P.btns(/^Record receipt/).findIndex(b=>{for(let n=b;n;n=n.parentNode)if(/\bqcs-card\b/.test(n.className||''))return n.textContent.includes(POS.olderA);});P.press(/^Record receipt/,i);await P.pin('Rida');
    const r=po(S,POS.olderA).packingReceipts;s.ok('older receipt: once, 3 pieces',r.length===had+1&&r[had].qty===3&&/Rida/.test(J(r[had])),J(r.slice(-1))+P.say());
  }

  s.section('a lost answer, then the same numbers again for real');
  {
    // the save arrives, its answer does not: the writer ends in an error and keeps the id of that press; the screen asks the server and says saved. The next save is a NEW one.
    const lose="__rt=runTransaction;runTransaction=async function(d,f){await __rt(d,f);runTransaction=__rt;throw Object.assign(new Error('net'),{code:'unavailable'});}";
    const S=fresh(),P=await on(S,'packing'),id=POS.readyForStn,stns=()=>new Set((po(S,id).stockTransfers||[]).map(x=>x.transferId)).size,k0=stns();
    const book=async()=>{await P.go('pk-stn',id);P.set('Size M in this note','2');P.press(/^Book stock transfer/);await P.pin('Basit');await P.end();};
    P.R(lose);await book();eq('STN: the lost one is booked once',stns(),k0+1);await book();eq('STN: the next one, same pieces, is a second note',stns(),k0+2);

    const n=rows(S,'bstock_items').length,box=async c=>{await P.go('pk-bstock');P.press('Box '+POS.bstock+' size L');P.set('Pieces into the carton','1');P.set('Carton',c);P.last('Box');await P.pin('Basit');await P.end();};
    await box('__new__');const c=rows(S,'bstock_items').filter(x=>x.poId===POS.bstock).slice(-1)[0].cartonId;
    P.R(lose);await box(c);eq('box: the lost one is in once',rows(S,'bstock_items').length,n+2);await box(c);s.ok('box: the next one, same piece count, is boxed too',rows(S,'bstock_items').length===n+3,rows(S,'bstock_items').length+' wanted '+(n+3)+P.say());

    const Q=await on(S,'qcteam'),h=()=>(po(S,POS.olderA).packingReceipts||[]).length,h0=h();
    const rec=async()=>{await Q.go('older');Q.set('Receive now '+POS.olderA+' M','3');const i=Q.btns(/^Record receipt/).findIndex(b=>{for(let n=b;n;n=n.parentNode)if(/\bqcs-card\b/.test(n.className||''))return n.textContent.includes(POS.olderA);});Q.press(/^Record receipt/,i);await Q.pin('Rida');await Q.end();};
    Q.R(lose);await rec();eq('older receipt: the lost one is there once',h(),h0+1);await rec();s.ok('older receipt: the next one, same pieces, is recorded too',h()===h0+2,h()+' wanted '+(h0+2)+Q.say());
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

  s.section('arrivals: closed or counted again by the QC manager, the Operations Manager and an owner');
  {
    const S=fresh(),O=await on(S,'afnan');O.R('globalThis.serverTimestamp=function(){return{__ts:true,ms:Date.now()};}');
    const stns=rows(S,'stock_transfers').filter(x=>x.status==='booked').map(x=>x._id),key=(id,f)=>{const m=S.get('stock_transfers/'+id)[f]||{};return Object.keys(m).map(k=>m[k]);};
    const cnt=async(id,d)=>{const t=S.get('stock_transfers/'+id),c={};t.items.forEach((i,n)=>{c[i.size]=(c[i.size]||0)+i.qty+(n?0:d);});O.ctx.__c=c;const r=await O.R('qcrwCount('+J(id)+',__c,'+J(d?'counted by hand twice':'')+',{counter:"Umair"})');if(!r.ok)throw new Error(J(r));return r.id;};
    const A=stns[0],B=stns[1],C=stns[2],a1=await cnt(A,-2),b1=await cnt(B,1);await cnt(C,0);
    const go=async(u,X)=>{const P=X||await on(S,u);await P.go('mg-short');P.R('qcsmaArrivals(true)');await until(()=>!P.R('qcsmaArrivals().busy'),'the arrivals');P.R('qcsRepaint(true)');return P;};
    const close=async(P,w,id,why)=>{P.press('Close '+w+' '+id);P.pick(P.selects().slice(-1)[0],'lost_in_line');P.why(why);P.press('Confirm close');await P.end();};
    const M=await go('shahmeer');s.ok('the short and the over arrival are listed, the exact one is not',M.btns('Close short '+A).length===1&&M.btns('Close over '+B).length===1&&!M.text().includes(C+' ·'),M.text().slice(-900));
    await close(M,'short',A,'searched twice');let k=key(A,'recvClose');s.ok('closed by the QC manager, with reason and cause',k.length===1&&k[0].of===a1&&k[0].by==='shahmeer'&&k[0].role==='qc_manager'&&k[0].reason==='searched twice'&&k[0].cause==='lost_in_line',J(k)+M.say());
    await until(()=>!M.btns('Close short '+A).length,'the list to follow');s.ok('and it leaves the list',/Close over|Count /.test(M.text()));
    const W=await go('mustafa');W.press('Count '+B+' again');W.why('wrong carton counted');W.press('Take the count back');await W.end();k=key(B,'recvVoid');
    s.ok('taken back by the Operations Manager',k.length===1&&k[0].of===b1&&k[0].by==='mustafa'&&k[0].role==='ops_manager'&&!key(B,'recvClose').length,J(k)+W.say());
    const b2=await cnt(B,-1);await go('afnan',O);O.R(LOSE);await close(O,'short',B,'we looked for it');O.R('runTransaction=__rt');k=key(B,'recvClose');
    s.ok('counted again, closed by an owner; its answer got lost, and the server was asked',k.length===1&&k[0].of===b2&&k[0].role==='owner'&&O.toasts().some(t=>t===B+' closed short.'),J(k)+O.say());
    s.ok('the notes themselves stay booked',stns.every(x=>S.get('stock_transfers/'+x).status==='booked'));
    // a login the database does not let read the counts
    const D=await on(S,'shahmeer');D.R("__gd=getDocs;getDocs=async function(q){if(q.path==='warehouse_receipts')throw Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});return __gd(q);}");await go('',D);
    s.ok('not allowed to read: said, never an empty list',/may not read what Fulfilment counted/.test(D.text())&&!/No arrival to close/.test(D.text()));
  }

  s.section('a bundle counted wrong, and pieces above the ticket');
  {
    const S=fresh(),H=POS.halfCounted,lots=()=>rows(S,'po_qc_lots').filter(x=>x.poId===H),bad=lots()[0].bundles.slice(-1)[0].id,others=lots()[0].bundles.slice(0,-1).map(x=>'B-'+x.id);
    const M=await on(S,'shahmeer');await M.go('mg-bundles');M.press('Void bundle '+bad+' of '+H+' and count it again');
    s.ok('the other bundles of the lot are named first',others.every(x=>M.text().includes(x)),M.text().slice(-700));M.R(LOSE);M.why('one piece turned up');M.press('Void and count again',M.btns('Void and count again').length-1);await M.end();M.R('runTransaction=__rt');
    s.ok('the lot is void (its answer got lost, the server was asked), and every bundle to count again is told',lots()[0].status==='void'&&lots()[0].voidReason==='one piece turned up'&&M.toasts().some(t=>/Count again: /.test(t)&&others.every(x=>t.includes(x))),J(lots()[0].status)+M.say());
    const P=await on(S,'qcteam'),t=rows(S,'bundles').filter(x=>String(x.bundleNumber)===String(bad))[0],n=t.units+2;
    await P.go('ck-bundle',H+'/'+bad);P.type('qcsck-n',n);
    [2,3,4,5,6,8].forEach(c=>P.dom.click(P.dom.all(P.dom.body,x=>x.getAttribute&&x.getAttribute('aria-label')==='Check '+c)[0].children[0]));P.type('qcsck-ms-0','20');P.type('qcsck-ma-0','20');
    P.press('Save bundle');s.ok('above the ticket: a reason first',/Write why there are more pieces/.test(P.say())&&!P.box());P.type('qcsck-xwhy','two more in the bag');
    P.press('Save bundle');await P.pin('Haris');s.ok('a checker\'s PIN is refused',/Only the QC manager can record extra pieces/.test(P.say())&&lots().filter(x=>x.status==='live').length===0,P.say());
    P.press('Save bundle');await until(P.box,'the box');P.last('Not you?');await P.pin('Shahmeer');const l=lots().filter(x=>x.status==='live')[0];
    s.ok('the QC manager\'s PIN saves them, with the reason',l&&l.bundles[0].qty===n&&l.bundles[0].xs===1&&l.bundles[0].xr==='two more in the bag'&&/Shahmeer/.test(l.byName),J(l||null)+P.say());
    s.ok('and the bundle says so',/More than the ticket, recorded by the QC manager: two more in the bag/.test(P.text()),P.text().slice(0,500));

    // by size: one bundle above its ticket
    const t2=rows(S,'bundles').filter(x=>x.poId===H&&x.size===t.size&&x.bundleNumber!==t.bundleNumber&&!lots().some(y=>y.status==='live'&&y.bundles.some(z=>z.id===String(x.bundleNumber))))[0];
    await P.go('ck-recv',H);P.pick(P.id('qcsck-sz-size'),t2.size);P.type('qcsck-sz-n',t2.units+1);P.type('qcsck-sz-nos',String(t2.bundleNumber));P.press('Save lot by size');s.ok('by size too: a reason first',/the ticket says/.test(P.say())&&/Write why/.test(P.say()),P.say());
    P.type('qcsck-sz-xwhy','one more in the bag');P.press('Save lot by size');await until(P.box,'the box');if(P.dom.byClass(P.dom.body,'qcs-pinwho').length&&P.btns('Not you?').length&&!/Shahmeer/.test(P.dom.byClass(P.dom.body,'qcs-pinwho')[0].textContent))P.last('Not you?');await P.pin('Shahmeer');
    s.ok('by size: saved with the reason',lots().some(x=>x.status==='live'&&x.bundles[0].id===String(t2.bundleNumber)&&x.bundles[0].qty===t2.units+1&&x.bundles[0].xs===1),P.say());

    // on the station, a lot of another login: only the QC manager's PIN
    const Q=await on(S,'haris');const t3=rows(S,'bundles').filter(x=>x.poId===H&&!lots().some(y=>y.status==='live'&&y.bundles.some(z=>z.id===String(x.bundleNumber))))[0];
    await Q.go('ck-recv',H);Q.pick(Q.id('qcsck-sz-size'),t3.size);Q.type('qcsck-sz-n',t3.units);Q.type('qcsck-sz-nos',String(t3.bundleNumber));Q.press('Save lot by size');await Q.pin('Haris');
    Q.type('qcsck-sz-n','99');await P.dev.refresh();await P.go('ck-bundle',H+'/'+t3.bundleNumber);P.press('Void with the QC manager\'s PIN');P.why('counted only part');P.last('Void and count again');await until(P.box,'the box');P.last('Not you?');await P.pin('Haris');
    s.ok('a checker\'s PIN voids nothing of another login',/Only the QC manager \(or the Operations Manager or an owner\) can void a bundle/.test(P.say()),P.say());
    P.last('Void and count again');await until(P.box,'the box');P.last('Not you?');await P.pin('Shahmeer');const v=lots().filter(x=>x.bundles[0].id===String(t3.bundleNumber))[0];
    s.ok('the QC manager\'s PIN does',v.status==='void',J(v)+P.say());
  }
  return s;
};
