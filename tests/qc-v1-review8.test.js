/* QC flow v1, outside review 8 (Mac reviewer findings, batch 1). Real writers and real screens over the fake store; nothing under test is stubbed.
   Each section is named after the finding it reproduces (B1 ...). */
'use strict';
const fs=require('fs'),path=require('path');
const {suite}=require('./harness.js');
const {makeStore,clone}=require('./qc-m0-fs.js');
const {CLOCK}=require('./qc-m0-kit.js');
const {buildSeed,PEOPLE}=require('./e2e-qc/screens-seed.js');
const CK=require('./qc-v1-checker.test.js');
const RV=require('./qc-v1-receive.test.js');
const FILES=['js/qc-datacheck.js','js/receive-core.js','js/qc-flow-recv.js','js/qc-recv-write.js','js/qc-v1-manager.js','js/qc-v1-packing.js','js/qc-v1-po.js','js/receive-stock.js','js/qc-v1-receive.js'];
const J=JSON.stringify,ROOT=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const {tick,until}=CK.T;
const segBtn=(P,lab,t)=>{const g=P.dom.all(P.dom.body,x=>x.getAttribute&&x.getAttribute('aria-label')===lab);return g.map(x=>x.children.find(b=>b.textContent===t));};

module.exports=async function(){
  const s=suite('qc-v1-review8');
  const R=async(f,name)=>{try{await f();}catch(e){s.ok(name+': the section ran to the end',false,String(e&&e.message||e).slice(0,300));}};
  CLOCK.frozen=false;
  const seed=await buildSeed(CLOCK.t),POS=seed.pos;
  const fresh=()=>{const S=makeStore();Object.keys(seed.docs).forEach(k=>S.put(k,clone(seed.docs[k])));return S;};
  const opened=[];
  const page=async(S,u,o)=>{const P=await CK.page(S,u,o);opened.push(P);return P;};

  s.section('B1: one lock for every sort of a PO');
  await R(async()=>{
    const RS=POS.readyToSort,S=fresh(),P=await page(S,'qcteam'),say=()=>P.alerts().join(' | ');
    const D=()=>(S.get('pos/'+RS).qcDispositions||[]),passedOf=z=>D().filter(r=>r.size===z&&r.kind==='passed'&&!r.voidOf).reduce((a,r)=>a+r.qty,0);
    await P.go('ck-sort',RS);
    const before={S:passedOf('S'),M:passedOf('M'),L:passedOf('L')};
    const ten=(P,z)=>{P.press('Some pieces of size '+z+' go another way');P.type('qcsck-g-'+z+'-1',10);P.dom.click(segBtn(P,'Where this group of size '+z+' goes','Passed')[1]);};
    ten(P,'M');P.R("qcsRepaint=(function(o){return function(f){return f?o(f):true;};})(qcsRepaint)");   // offline: the live listener has not redrawn yet
    // the save lands, the answer is lost, the PO cannot be read to ask
    P.R("__rt=runTransaction;runTransaction=async function(d,f){const r=await __rt(d,f);runTransaction=__rt;throw Object.assign(new Error('deadline'),{code:'unavailable'});};__gd=getDoc;getDoc=async function(){throw new Error('offline');}");
    P.press('Save all sizes');await P.pin('Haris');
    s.ok('B1 the all-sizes save landed and is not known',passedOf('M')===before.M+10&&/It is not known if this was saved/.test(P.text()),say()+' '+J([before,passedOf('M')]));
    const n=D().length;
    P.press('Save sort · size M');await tick(20);
    if(P.box())await P.pin('Haris');else await P.done();
    s.ok('B1 the other button is locked too: no second write of the same pieces',D().length===n&&passedOf('M')===before.M+10,'rows '+D().length+' wanted '+n+' M passed '+passedOf('M'));
    s.ok('B1 and it says so, as "not known", never "Not saved"',/It is not known if this was saved/.test(P.text())&&!/Not saved/.test(P.text()));
    // the reverse: a single-size save lost, then Save all sizes
    const S2=fresh(),Q=await page(S2,'qcteam'),D2=()=>(S2.get('pos/'+RS).qcDispositions||[]);
    await Q.go('ck-sort',RS);
    ten(Q,'M');Q.R("qcsRepaint=(function(o){return function(f){return f?o(f):true;};})(qcsRepaint)");
    Q.R("__rt=runTransaction;runTransaction=async function(d,f){const r=await __rt(d,f);runTransaction=__rt;throw Object.assign(new Error('deadline'),{code:'unavailable'});};__gd=getDoc;getDoc=async function(){throw new Error('offline');}");
    Q.press('Save sort · size M');await Q.pin('Haris');
    const m=D2().length;
    Q.press('Save all sizes');await tick(20);if(Q.box())await Q.pin('Haris');else await Q.done();
    s.ok('B1 the reverse: Save all sizes after a lost single save writes nothing',D2().length===m,'rows '+D2().length+' wanted '+m);
  },'B1');

  s.section('B2: a count the page did not see is never hidden by, or hiding, another');
  await R(async()=>{
    // (a1) two pages on one transfer: PC 1 saves 4+4 of 6+4 with a reason, PC 2 (opened before) then saves 6+4
    const S=RV.store(),A=RV.load('umair','fulfillment',{S}),B=RV.load('umair','fulfillment',{S});
    await A.open();await B.open();await B.press('Receive STN-141');
    await A.count('STN-141',{M:4,L:4});A.fill('qcsr-why','two pieces short in each');await A.save();
    B.fill('qcsr-n-M',6);B.fill('qcsr-n-L',4);await B.save();
    s.ok('B2a the page opened earlier cannot save a matching count over a short one',A.recs().length===1,'receipts '+A.recs().length);
    s.ok('B2a and it says why, in plain words',/was counted on another page after you opened this one/.test(B.text())&&/Nothing was saved/.test(B.text()),B.text().slice(0,400));
    // (a2) a conflict already on file (made before this rule): the manager's list shows it, with Count again
    const S2=RV.store(),W=RV.load('umair','fulfillment',{S:S2});
    await W.open();await W.count('STN-141',{M:4,L:4});W.fill('qcsr-why','two pieces short in each');await W.save();
    W.ctx.__x=1;const r=await W.R("qcrwCount('STN-141',{M:6,L:4},'',{counter:'Umair'})");
    s.ok('B2a2 (setup) a writer called without seen still saves, as before',r.ok===true&&W.recs().length===2,JSON.stringify(r).slice(0,200));
    const st=JSON.parse(W.R("JSON.stringify(qcrwStateOf("+JSON.stringify(RV.STN(141))+","+JSON.stringify(W.recs())+"))")||'{}');
    s.ok('B2a2 the state alone says received, and that an earlier short count is hidden under it',st.state==='received'&&st.hides===true,JSON.stringify([st.state,st.hides]));
    // the manager's list, read by the REAL reader
    const F=fresh(),O=await page(F,'afnan',{files:FILES}),M=await page(F,'shahmeer',{files:FILES}),stns=F.colKeys('stock_transfers').map(k=>k.split('/')[1]);
    O.R('globalThis.serverTimestamp=function(){return{__ts:true,ms:Date.now()};}');
    const cnt=async(id,d,why,seen)=>{const t0=F.get('stock_transfers/'+id),c={};t0.items.forEach((i,n)=>{c[i.size]=(c[i.size]||0)+i.qty+(n?0:d);});O.ctx.__c=c;const o={counter:'Umair'};if(seen)o.seen=seen;O.ctx.__o=o;const r=await O.R('qcrwCount('+JSON.stringify(id)+',__c,'+JSON.stringify(why||'')+',__o)');return r;};
    M.why=x=>M.type(M.dom.all(M.dom.body,n=>n.tagName==='TEXTAREA'||(n.tagName==='INPUT'&&n.type!=='search')).slice(-1)[0],x);
    const [X,Y]=stns;
    let r1=await cnt(X,-2,'two not in the carton'),r2=await cnt(X,0,'');
    s.ok('B2a3 (setup) X: short, then matching, saved without the guard',r1.ok&&r2.ok);
    const go=async P=>{await P.go('mg-short');P.R('qcsmaArrivals(true)');await until(()=>!P.R('qcsmaArrivals().busy'),'the arrivals');P.R('qcsRepaint(true)');};
    await go(M);
    s.ok('B2a3 the manager\'s list shows X with Count again, though its newest count matched',M.btns('Count '+X+' again').length===1,M.text().slice(-700));
    M.press('Count '+X+' again');M.why('the first count was right');M.press('Take the count back');await tick(20);await M.done();
    const vd=F.get('stock_transfers/'+X).recvVoid||{};
    s.ok('B2a3 Count again takes the newest count back, and the short one stands again',Object.keys(vd).length===1&&vd[r2.id]&&!vd[r1.id],JSON.stringify(Object.keys(vd)));
    await go(M);
    s.ok('B2a3 then it is listed as a short arrival to close',M.btns('Close short '+X).length===1,M.text().slice(-500));
    // (b) a matching count saved by mistake: found by its number
    const r3=await cnt(Y,0,'');
    await go(M);
    s.ok('B2b Y is counted and matches: it is not in the table',r3.ok&&M.btns('Count '+Y+' again').length===0);
    M.type(M.id('qcsma-find'),Y);
    s.ok('B2b typing its number shows it, with Count again',M.btns('Count '+Y+' again').length===1,M.text().slice(-500));
    M.press('Count '+Y+' again');M.why('a shortage was found later');M.press('Take the count back');await tick(20);await M.done();
    s.ok('B2b the matching count is taken back',Object.keys(F.get('stock_transfers/'+Y).recvVoid||{}).length===1);
    // the guard with seen: the count that is on file has been seen
    const r4=await cnt(Y,-1,'one missing',[]),r5=await cnt(Y,-1,'one missing',[r3.id]);
    s.ok('B2 the writer: a count with a seen list that lacks a count on file is refused; one that lists it is saved',!r4.ok&&r4.code==='refused'&&/counted on another page/.test(r4.error)&&r5.ok,JSON.stringify([r4.code,r5.ok]));
  },'B2');
  s.section('B6: a count that commits just after the manager\'s close does not replace the closed result');
  await R(async()=>{
    const F=fresh(),O=await page(F,'afnan',{files:FILES}),M=await page(F,'shahmeer',{files:FILES});
    O.R('globalThis.serverTimestamp=function(){return{__ts:true,ms:Date.now()};}');
    const X=F.colKeys('stock_transfers')[0].split('/')[1],t0=F.get('stock_transfers/'+X),cs=d=>{const c={};t0.items.forEach((i,n)=>{c[i.size]=(c[i.size]||0)+i.qty+(n?0:d);});return c;};
    O.ctx.__c=cs(-2);const r1=await O.R("qcrwCount("+JSON.stringify(X)+",__c,'two not in the carton',{counter:'Umair'})");
    // the close lands between the writer's read and its transaction
    O.ctx.__close=()=>M.R('qcrwClose('+JSON.stringify(X)+','+JSON.stringify(r1.id)+",'searched twice','lost_in_line',{})");
    O.R("__rt=runTransaction;runTransaction=async function(d,f){runTransaction=__rt;const c=await __close();if(!c.ok)throw new Error('close: '+JSON.stringify(c));return __rt(d,f);};");
    O.ctx.__c=cs(-1);const r2=await O.R("qcrwCount("+JSON.stringify(X)+",__c,'one missing',{counter:'Umair'})");
    const recs=F.colKeys('warehouse_receipts').filter(k=>F.get(k).poRef===X),st=JSON.parse(O.R("JSON.stringify(qcrwStateOf("+JSON.stringify(Object.assign({id:X},F.get('stock_transfers/'+X)))+","+JSON.stringify(recs.map(k=>Object.assign({id:k.split('/')[1]},F.get(k))))+").state)"));
    s.ok('B6 the late count is refused, in plain words, and nothing is written',r1.ok&&!r2.ok&&r2.code==='refused'&&/closed by the QC manager while you were counting/.test(r2.error)&&recs.length===1,JSON.stringify([r2.code,r2.error,recs.length]));
    s.ok('B6 the transfer stays closed',st==='closed',st);
  },'B6');

  s.section('B3: a transfer nothing arrived for can be closed; "Undo the transfer first" says the real way out');
  await R(async()=>{
    const F=fresh(),O=await page(F,'afnan',{files:FILES}),M=await page(F,'shahmeer',{files:FILES}),U=await page(F,'haris',{files:FILES});
    O.R('globalThis.serverTimestamp=function(){return{__ts:true,ms:Date.now()};}');
    M.why=x=>M.type(M.dom.all(M.dom.body,n=>n.tagName==='TEXTAREA'||(n.tagName==='INPUT'&&n.type!=='search')).slice(-1)[0],x);
    const X=F.colKeys('stock_transfers')[0].split('/')[1];
    let r=await O.R('qcrwCloseNone('+JSON.stringify(X)+',"abc",{})');
    s.ok('B3 a reason of 5 characters is needed',!r.ok&&/reason of at least 5/.test(r.error||''),JSON.stringify(r));
    const UM=RV.load('umair','fulfillment',{S:F}),bad=await UM.R('qcrwCloseNone('+JSON.stringify(X)+',"nothing came, carton lost",{})');
    s.ok('B3 Fulfilment cannot close it',!bad.ok&&/Only the QC manager/.test(bad.error||''),JSON.stringify(bad));
    const noPin=await U.R('qcrwCloseNone('+JSON.stringify(X)+',"nothing came, carton lost",{})');
    s.ok('B3 a checker with no PIN check is sent to the PIN first',!noPin.ok&&noPin.code==='pin',JSON.stringify(noPin));
    const go=async P=>{await P.go('mg-short');P.R('qcsmaArrivals(true)');await until(()=>!P.R('qcsmaArrivals().busy'),'the arrivals');P.R('qcsRepaint(true)');};
    await go(M);M.type(M.id('qcsma-find'),X);
    s.ok('B3 the manager finds the uncounted note and is offered to close it',M.btns('Close '+X+', nothing arrived').length===1,M.text().slice(-400));
    M.press('Close '+X+', nothing arrived');M.why('the carton never left the line');M.press('Confirm close');await tick(20);await M.done();
    const cl=F.get('stock_transfers/'+X).recvClose||{};
    s.ok('B3 it is closed with the reason, by the QC manager',Object.keys(cl).length===1&&/never left the line/.test(JSON.stringify(cl))&&JSON.stringify(cl).includes('qc_manager'),JSON.stringify(cl));
    const t1=F.get('stock_transfers/'+X),cc={};t1.items.forEach(i=>{cc[i.size]=i.qty;});O.ctx.__c=cc;const cnt=await O.R("qcrwCount("+JSON.stringify(X)+",__c,'',{counter:'Umair'})");
    s.ok('B3 a closed note cannot be counted',!cnt.ok&&/already closed/.test(cnt.error||''),JSON.stringify(cnt));
    const again=await O.R('qcrwCloseNone('+JSON.stringify(X)+',"once more",{})');
    s.ok('B3 closing twice answers already',again.ok&&again.already===true,JSON.stringify(again));
    const rec=await O.R('qcrwRead('+JSON.stringify(X)+')');
    s.ok('B3 the state is closed, with no count and the words "nothing arrived"',rec.ok&&rec.state==='closed'&&rec.count===null&&rec.none===true,JSON.stringify(rec).slice(0,300));
    // Fulfilment sees it as finished, in words, without a failure
    const A=RV.load('afnan','owner',{S:F});await A.open();
    s.ok('B3 Fulfilment lists it as closed, nothing arrived',/Closed: nothing arrived/.test(A.text()),A.text().slice(0,500));
    await A.press('Look at '+X);
    s.ok('B3 and the note opens without a failure',/Nothing arrived/.test(A.text())&&/never left the line/.test(A.text()),A.text().slice(0,500));
    // the messages
    const down=sw=>O.R('_phQcwVoidDownstream({packingReceipts:[{size:"S",qty:10}],qcDispositions:[],stockTransfers:[{size:"S",qty:8}]},{S:5}'+(sw?',true':'')+')');
    s.ok('B3 lot void, switch off: main\'s sentence, unchanged',/Undo the transfer first \(a manager can override with a reason\)\./.test(down(false)),down(false));
    s.ok('B3 lot void, switch on: no "Undo the transfer first"; it says a transfer cannot be cancelled and what can be done',!/Undo the transfer first/.test(down(true))&&/cannot be cancelled in the app yet/.test(down(true))&&/QC manager/.test(down(true)),down(true));
    const g=O.R('qcv1VoidBundleGuard({flow:2,qcDispositions:[],stockTransfers:[{size:"S",qty:5,ts:1e13}]},{id:"L1",at:1,bundles:[{id:"521",size:"S",qty:10}]},"521")');
    s.ok('B3 bundle void: names the whole lot from the PO page',!/Undo the transfer first/.test(g)&&/void the whole lot from the PO page/.test(g)&&/cannot be cancelled in the app yet/.test(g),g);
    const old=O.R('qcv1LotProblem({flow:2},"afnan",[{id:"9",size:"S",qty:1}],{S:1},[{id:"LX",status:"live",sizes:{S:3}}],[])');
    s.ok('B3 (F) part-counted by size before the switch: the refusal names who voids the first part, and where',typeof old==='string'&&/the QC manager must first void the by-size lot from the PO page/.test(old),String(old));
    // a sort that cannot be voided: the same
    await O.go('ck-sort',POS.readyToSort);
    const rs=await O.R("window.qcRecord("+JSON.stringify(POS.readyToSort)+",{size:'S',buckets:{passed:40}})");
    const eid=F.colKeys('po_qc_entries').find(k=>/sort|disp/i.test(JSON.stringify(F.get(k)).slice(0,200))||true);
    const po=F.get('pos/'+POS.readyToSort);po.stockTransfers=(po.stockTransfers||[]).concat([{size:'S',qty:40,ts:new Date().toISOString(),by:'x'}]);F.put('pos/'+POS.readyToSort,po);
    const ent=F.colKeys('po_qc_entries').map(k=>Object.assign(F.get(k),{_id:k.split('/')[1]})).find(e=>e.poId===POS.readyToSort&&e.type!=='receive'&&e.status==='live');
    const vr=ent?await O.R("qcwVoidEntry("+JSON.stringify(ent._id)+",'entered by mistake',{})"):{error:'no entry '+JSON.stringify(rs).slice(0,200)};
    s.ok('B3 a sort under a transfer: the refusal says a transfer cannot be cancelled in the app',!vr.ok&&!/Undo the transfer first/.test(vr.error||vr.msg||'')&&/cannot be cancelled in the app yet/.test(vr.error||vr.msg||''),JSON.stringify(vr).slice(0,300));
  },'B3');

  s.section('B4: a sort that landed, was voided, can be saved again with the same numbers');
  await R(async()=>{
    const RS=POS.readyToSort,S=fresh(),P=await page(S,'qcteam'),say=()=>P.alerts().join(' | ');
    const live=z=>{const rows=(S.get('pos/'+RS).qcDispositions||[]);return rows.filter(r=>r.size===z&&r.kind==='passed').reduce((a,r)=>a+r.qty,0);};
    await P.go('ck-sort',RS);
    P.press('Some pieces of size M go another way');P.type('qcsck-g-M-1',10);P.dom.click(segBtn(P,'Where this group of size M goes','Passed')[1]);
    P.R("qcsRepaint=(function(o){return function(f){return f?o(f):true;};})(qcsRepaint)");
    P.R("__rt=runTransaction;runTransaction=async function(d,f){const r=await __rt(d,f);runTransaction=__rt;throw Object.assign(new Error('deadline'),{code:'unavailable'});};__gd=getDoc;getDoc=async function(){throw new Error('offline');}");
    P.press('Save sort · size M');await P.pin('Haris');
    s.ok('B4 (setup) the sort landed, the answer is lost',live('M')===10&&/It is not known if this was saved/.test(P.text()),say());
    // the QC manager voids it (the compensating rows, as the writer makes them)
    const po=S.get('pos/'+RS),row=po.qcDispositions.filter(r=>r.size==='M'&&r.kind==='passed').pop();
    po.qcDispositions.push(Object.assign({},row,{id:'QCV-'+row.id,voidOf:row.dispId,src:row.id,qty:-row.qty}));S.put('pos/'+RS,po);
    P.R('getDoc=__gd');P.press('Check again');await P.done();
    s.ok('B4 asked again: it is not there (it was voided)',/not there|voided/i.test(say()),say());
    P.press('Save sort · size M');await P.pin('Haris');
    s.ok('B4 the same numbers are saved again, as a new sort',live('M')===10&&S.get('pos/'+RS).qcDispositions.filter(r=>r.size==='M'&&r.kind==='passed'&&!r.voidOf).length===2,JSON.stringify(S.get('pos/'+RS).qcDispositions.filter(r=>r.size==='M').map(r=>[r.dispId,r.qty]))+' '+say());
    s.ok('B4 and it is not told as refused',!/Nothing was saved now/.test(say()),say());
  },'B4');

  s.section('B5: a save that worked is not reported as "Not saved" after a lost answer and a re-run by the SDK');
  await R(async()=>{
    // the SDK re-runs a transaction whose answer was lost: the first run committed, the second finds its own result
    const RERUN="__rt=runTransaction;runTransaction=async function(d,f){await __rt(d,f);runTransaction=__rt;return __rt(d,f);};";
    // the same, and a history row may only be created, never written over (the database rule)
    const RERUN_CREATE="__rt=runTransaction;runTransaction=async function(d,f){await __rt(d,f);runTransaction=__rt;return __rt(d,async function(tx){const t2=Object.create(tx);t2.set=function(ref,data,o){if(/\\/history\\//.test(ref.path)&&__S.get(ref.path))throw Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});return tx.set(ref,data,o);};return f(t2);});};";
    const mk=async(S,u)=>{const P=await page(S,u,{files:FILES});P.ctx.__S=S;P.why=x=>P.type(P.dom.all(P.dom.body,n=>n.tagName==='TEXTAREA'||(n.tagName==='INPUT'&&n.type!=='search')).slice(-1)[0],x);
      P.say=()=>P.alerts().join(' | ')+' / '+P.toasts().slice(-2).join(' | ');P.end=async()=>{await tick(5);await until(()=>!P.busy(),'the save to end');await tick(5);};return P;};
    // 1. one bundle voided: the lot is void already on the re-run
    {
      const S=fresh(),H=POS.halfCounted,lots=()=>S.colKeys('po_qc_lots').map(k=>S.get(k)).filter(x=>x.poId===H),bad=lots()[0].bundles.slice(-1)[0].id;
      const M=await mk(S,'shahmeer');await M.go('mg-bundles');M.press('Void bundle '+bad+' of '+H+' and count it again');M.R(RERUN);M.why('one piece turned up');M.press('Void and count again',M.btns('Void and count again').length-1);await M.end();
      s.ok('B5 a bundle void that worked is not "Not saved"',lots()[0].status==='void'&&!/Not saved|already void/.test(M.say()),lots()[0].status+' '+M.say());
    }
    // 2. a PO closed: closed already on the re-run
    {
      const S=fresh(),id=POS.askedExact,M=await mk(S,'shahmeer');await M.go('mg-short');M.press(new RegExp('^Close (short|as Ready|over|.*) ?'+id));M.R(RERUN);M.press('Confirm close');await M.end();
      s.ok('B5 a PO close that worked is not "Not saved"',S.get('po_qc_recon/'+id).status==='closed'&&!/Not saved|already closed/.test(M.say()),M.say());
    }
    // 2b. two managers close the same PO at once: the second is told, it is not "saved" by the first one's close
    {
      const S=fresh(),id=POS.askedExact,M=await mk(S,'shahmeer'),W=await mk(S,'mustafa');
      await M.go('mg-short');await W.go('mg-short');
      M.press(new RegExp('^Close (short|as Ready|over|.*) ?'+id));W.press(new RegExp('^Close (short|as Ready|over|.*) ?'+id));
      M.press('Confirm close');await M.end();W.press('Confirm close');await W.end();
      s.ok('B5 the second manager is told it was closed already (not shown as saved)',S.get('po_qc_recon/'+id).closedBy==='shahmeer'&&/already closed/.test(W.say())&&!/closed as Ready\./.test(W.toasts().slice(-1).join('')),W.say());
    }
    // 3. a bundle decision: the history row may only be created
    {
      const S=fresh(),H=POS.manyBundles,M=await mk(S,'shahmeer'),hist=()=>S.colKeys('pos/'+H+'/history').map(k=>S.get(k)).filter(x=>x.type==='qc_bundle_decision');
      await M.go('mg-bundles',H);M.type(M.inputs()[0],'look in cutting');M.R(RERUN_CREATE);M.press(/^Hold the bundle/);await M.end();
      s.ok('B5 a bundle decision that worked is not "Refused by the database rules"',hist().length===1&&!/Refused by the database rules|Not saved/.test(M.say()),hist().length+' '+M.say());
    }
    // 3b. the writer itself: the same press twice, a history row that may only be created
    {
      const S=fresh(),H=POS.manyBundles,M=await mk(S,'shahmeer'),po=Object.assign({id:H},S.get('pos/'+H));
      M.R("__rt=runTransaction;runTransaction=async function(d,f){return __rt(d,async function(tx){const t2=Object.create(tx);t2.set=function(ref,data,o){if(/\\/history\\//.test(ref.path)&&__S.get(ref.path))throw Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});return tx.set(ref,data,o);};return f(t2);});};");
      M.ctx.__po=po;const T0=Date.now(),h0=S.colKeys('pos/'+H+'/history').map(k=>S.get(k)).filter(x=>x.type==='qc_bundle_decision').length,call=()=>M.R("window.qcRecordBundleDecision(__po,['77'],'hold','look in cutting',undefined,{now:"+T0+",rand:'zz01'})");
      const a=await call(),b=await call();
      s.ok('B5 the same decision pressed again: answered as already saved, not refused by the database',a.ok&&b.ok&&b.already===true,JSON.stringify([a.ok,a.code,b.ok,b.code,b.already]));
      s.ok('B5 and it is one row more, not two',S.colKeys('pos/'+H+'/history').map(k=>S.get(k)).filter(x=>x.type==='qc_bundle_decision').length===h0+1);
    }
    // 4. a question to the QC manager
    {
      const S=fresh(),H=POS.halfCounted,P=await mk(S,'qcteam');
      await P.go('ck-recv',H);P.R(RERUN);P.press(/^Ask the QC manager to close/);await until(P.box,'box');await P.pin('Haris');
      s.ok('B5 an ask that worked is not "Not saved"',!!S.get('pos/'+H).qcAsk&&!/Not saved/.test(P.say()),JSON.stringify(S.get('pos/'+H).qcAsk)+' '+P.say());
    }
  },'B5');

  s.section('B9: a go-live day, older transfers findable, an open short count never cut by the 200 limit');
  await R(async()=>{
    // (a) 260 notes, the short one is the 261st by the reader's order (the fake store returns the first 200 keys): it must still be listed
    const rows=[];for(let n=100;n<360;n++)rows.push(RV.STN(n));rows.push(RV.STN(9999));
    const S=RV.store(rows),O=RV.load('afnan','owner',{S});
    O.R('globalThis.serverTimestamp=function(){return{__ts:true,ms:Date.now()};}');
    const c=await O.R("qcrwCount('STN-9999',{M:6,L:2},'two not in the carton',{counter:'Umair'})");
    const r=await O.R('qcsrRead()');
    const x=r.ok&&r.rows.find(q=>q.id==='STN-9999');
    s.ok('B9 the old short count is read although 200 newer notes come first',c.ok&&!!x&&x.i.state==='received_short',JSON.stringify([c.ok,r.ok,r.full,x&&x.i.state]));
    s.ok('B9 and the list still says only the newest 200 notes are read',r.ok&&r.full===true);
    // the manager's list: read with the real reader, listed with Close short
    const M=RV.load('shahmeer','worker',{S});
    // (b) the go-live day
    const S2=RV.store([RV.STN(150,{ts:'2026-12-20T05:00:00.000Z'}),RV.STN(151),RV.STN(152,{ts:'2026-12-20T05:00:00.000Z'})]);
    const A=RV.load('afnan','owner',{S:S2});A.R('globalThis.serverTimestamp=function(){return{__ts:true,ms:Date.now()};}');
    await A.R("qcrwCount('STN-152',{M:6,L:2},'two not in the carton',{counter:'Umair'})");
    await A.open();const t=A.text();
    s.ok('B9 a note booked after the go-live day is Waiting; one before it is not listed',/STN-151/.test(t)&&!/STN-150/.test(t),t.slice(0,400));
    s.ok('B9 an old note that has a short count is listed at once',/STN-152/.test(t)&&/Received short/.test(t),t.slice(0,600));
    s.ok('B9 "Older transfers" says how many, and shows them on a tap',!!A.btn(/^Older transfers \(1\)/));
    await A.press(/^Older transfers/);
    s.ok('B9 an older note can still be received',/STN-150/.test(A.text())&&!!A.btn('Receive STN-150'),A.text().slice(0,500));
    const B=RV.load('afnan','owner',{S:S2});await B.open();B.fill('qcsr-find','STN-150');
    s.ok('B9 it is found by its number, without the Older button',/STN-150/.test(B.text()),B.text().slice(0,400));
    // (c) a note beyond the 200 read is found by its number
    const S3=RV.store(rows.filter(q=>q.id!=='STN-9999').concat([RV.STN(9999)])),C=RV.load('afnan','owner',{S:S3});await C.open();C.fill('qcsr-find','STN-9999');
    s.ok('B9 a note the list did not read: it says so and offers to look for it',/Not among the notes read/.test(C.text())&&!!C.btn('Look for STN-9999'),C.text().slice(0,300));
    await C.press('Look for STN-9999');await tick(10);
    s.ok('B9 looked for by its number: it is there, to receive',!!C.btn('Receive STN-9999'),C.text().slice(0,400));
    // (d) the constant
    const src=read('js/qc-v1-write.js'),day=/const QCV1_GOLIVE_DAY='([^']*)';/.exec(src);
    s.ok('B9 the go-live day is a constant in the switch settings, a real date',!!day&&/^\d{4}-\d{2}-\d{2}$/.test(day[1])&&!isNaN(Date.parse(day[1])),day&&day[1]);
    const bf=q=>O.R('qcv1BookedBeforeGoLive('+JSON.stringify(q)+')');
    s.ok('B9 before the day: older; on or after it: not; no usable time: not older',bf('2027-01-05T18:59:59.000Z')===true&&bf('2027-01-05T19:00:00.000Z')===false&&bf('')===false&&bf(undefined)===false);
  },'B9');

  s.section('B7: the press id of a sort is kept for a while after the server said it is not there');
  await R(async()=>{
    const RS=POS.readyToSort,S=fresh(),P=await page(S,'qcteam'),say=()=>P.alerts().join(' | ');
    const presses=()=>P.calls.filter(c=>c.f==='qcRecord').map(c=>JSON.stringify(c.a[1].press));
    const rows=()=>(S.get('pos/'+RS).qcDispositions||[]).filter(r=>r.size==='M'&&r.kind==='passed'&&!r.voidOf);
    const choose=()=>{P.press('Some pieces of size M go another way');P.type('qcsck-g-M-1',10);P.dom.click(segBtn(P,'Where this group of size M goes','Passed')[1]);};
    await P.go('ck-sort',RS);choose();
    P.R("qcsRepaint=(function(o){return function(f){return f?o(f):true;};})(qcsRepaint)");
    // the save is sent, and neither its answer nor the check gets through; the write reaches the server only later
    P.R("__rt=runTransaction;__held=null;runTransaction=async function(d,f){runTransaction=__rt;throw Object.assign(new Error('deadline'),{code:'unavailable'});};__gd=getDoc;getDoc=async function(){throw new Error('offline');}");
    P.press('Save sort · size M');await P.pin('Haris');
    s.ok('B7 (setup) not known, nothing on the server yet',/It is not known if this was saved/.test(P.text())&&rows().length===0,say());
    P.R('getDoc=__gd');P.press('Check again');await P.done();
    s.ok('B7 the server was asked: it is not there',/not there/.test(say()),say());
    // the page is loaded again: what was typed is gone
    P.R("qcsDraftClear('sort:"+RS+":M')");P.R('qcsRepaint(true)');await tick(10);choose();
    // the first write arrives now, late
    const first=JSON.parse(presses()[0]);
    const po=S.get('pos/'+RS);po.qcDispositions=(po.qcDispositions||[]).concat([{id:'QCD-'+first.now+'-'+first.rnd+'-passed',dispId:'QCD-'+first.now+'-'+first.rnd,size:'M',kind:'passed',qty:10,ts:new Date().toISOString(),by:'Haris (QC Team)',u:'qcteam',at:Date.now(),emp:PEOPLE.haris.employeeId}]);S.put('pos/'+RS,po);
    P.R("qcsRepaint(true)");await tick(10);
    s.ok('B7 (setup) the late write is on the server: 10 passed',rows().length===1);
    await tick(10);P.R("qcsRepaint(true)");await tick(10);
    // the numbers changed by the late arrival (55 wait now): the person chooses again and saves the same 10
    P.R("qcsDraftClear('sort:"+RS+":M')");P.R('qcsRepaint(true)');await tick(10);choose();
    P.press('Save sort · size M');await P.pin('Haris');
    const ps=presses();
    s.ok('B7 the second save used the press id of the first (so the late write is found, not doubled)',ps.length===2&&ps[0]===ps[1],ps.join(' | '));
    s.ok('B7 the same 10 pieces are on the server once',rows().reduce((a,r)=>a+r.qty,0)===10,JSON.stringify(rows().map(r=>[r.dispId,r.qty])));
  },'B7');

  s.section('B8: the old Receive stock screen names nobody while Receive from QC exists');
  {
    const src=read('js/receive-stock.js');
    s.ok('B8 WHR_PILOT_USERS is empty (a name added here lets one arrival be received twice)',/^const WHR_PILOT_USERS=\[\];/m.test(src),(/const WHR_PILOT_USERS=[^;]*;/.exec(src)||[''])[0]);
    s.ok('B8 and the guard comment stands beside it',/DO NOT ADD A NAME HERE/.test(src));
  }

  opened.forEach(P=>{try{P.R("typeof qclStop==='function'&&qclStop()");}catch(e){}});
  return s;
};
