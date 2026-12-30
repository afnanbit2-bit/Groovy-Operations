/* Store stock core (js/store-stock-core.js) and its wiring in js/store.js and js/store-accounts.js.
   A stock change is a delta on the item as it is NOW, with a key that is the same on a retry, refused when the screen is out of date.
   Part 1: the pure decisions. Part 2: the real Store handlers on an in-memory Firestore (tests/gp-fs.js), two pages at once.
   Part 3: a Store Accounts purchase whose stock commit never happened (crash between the money and the stock).
   Never real Firestore, never a phone. */
'use strict';
const core=require('../js/store-stock-core.js');
const {loadApp,suite}=require('./harness');
const {makeFs,clone}=require('./gp-fs');
const J=JSON.stringify;

function page(fs,user,over){
  const all=c=>fs.keys(c+'/').map(k=>Object.assign(clone(fs.store.get(k)),{_id:k.split('/')[1]}));
  const A=loadApp({files:['js/store-stock-core.js','js/trims.js','js/store.js'],session:{u:user||'raees',name:user||'raees',role:'store'},globals:Object.assign({},fs.api,{
    allItems:all('store_items'),allTransactions:[],allTemplates:[],allRequests:[],allActivePOs:[],allPOs:all('pos').map(p=>Object.assign(p,{fbKey:p._id})),allStoreCategories:[],
    allPoIssueRequests:all('po_issue_requests'),allPoEditRequests:all('po_edit_requests'),allPoShortfalls:[],_rcvNewMode:false,
    auth:{currentUser:{getIdToken:async()=>'tok'}},currentPage:'store',
    fetch:async()=>({ok:true,status:200,statusText:'OK',json:async()=>({documents:[]})})
  },over||{})});
  A.ctx.window.showPage=()=>{};
  A.last=()=>A.state.toasts.slice(-1)[0]||'';
  return A;
}
const world=o=>{const fs=makeFs();Object.entries(o).forEach(([k,v])=>fs.put(k,v));fs.moves=()=>fs.keys('store_transactions/').map(k=>fs.store.get(k)).map(m=>[m.type,m.itemCode,m.qty]);fs.stock=c=>{const i=fs.store.get('store_items/'+c);return i.sizes||i.balance;};return fs;};
const HT=(b,x)=>Object.assign({code:'HT01',name:'Hangtag',unit:'pcs',sizeSpecific:false,balance:b},x);
const NL=z=>({code:'NL3',name:'Neck label',unit:'pcs',sizeSpecific:true,sizes:z});
const PO=x=>Object.assign({id:'PO-1',name:'Tee',code:'GP001',qty:20,sizes:{S:5,M:15},currentStage:'stitching',poStatus:'active'},x);

module.exports=async function(){
  const s=suite('store-stock-core'),eq=(a,b,m)=>s.eq(m,J(a),J(b)),ok=(c,m,d)=>s.ok(m,c,d);

  s.section('keys');
  eq(core.ssOpKey('rcv',['a',1])===core.ssOpKey('rcv',['a',1]),true,'the same action gives the same key');
  eq(core.ssOpKey('rcv',['a',1])===core.ssOpKey('rcv',['a',2]),false,'another action gives another key');
  ok(/^[A-Za-z0-9_-]+$/.test(core.ssOpKey('rcv',['x/y','é'])),'a key is safe as a document id');
  ok(core.ssSafe('A/B')!==core.ssSafe('A_B'),'two codes that clean to the same text do not meet');
  eq(core.ssMoveId('k',2),'k-2','a movement id is the key and its number');
  eq(core.ssAcctRowId('E1','ZP-1',0)===core.ssAcctRowId('E1','ZP-1',0)&&core.ssAcctRowId('E1','ZP-1',0)!==core.ssAcctRowId('E1','ZP-1',1),true,'a purchase row id is fixed by purchase, item and row number');
  const book={};let n=0;const rand=()=>'r'+(++n);
  const a1=core.ssAttempt(book,['x'],rand),a2=core.ssAttempt(book,['x'],rand);
  eq(a1,a2,'an action pressed again after a failure is the same attempt');
  core.ssAttemptDone(book,['x']);ok(core.ssAttempt(book,['x'],rand)!==a1,'after it landed, the same words are a new action');

  s.section('delta');
  let r=core.ssApplyDelta({code:'A',balance:10},5);eq([r.ok,r.item.balance,r.applied],[true,15,5],'a flat receive adds to what is there');
  r=core.ssApplyDelta({code:'A',balance:10},-11);eq(r.ok,false,'an issue of more than there is is refused');ok(/only 10 left/.test(r.why),'and says how many are left',r.why);
  r=core.ssApplyDelta({code:'A',balance:10},-11,{clampZero:true});eq([r.ok,r.item.balance,r.applied,r.short],[true,0,-10,-1],'a take-back takes only what is there');
  r=core.ssApplyDelta({code:'A',balance:2.5},1.25);eq(r.item.balance,3.75,'decimals add exactly');
  r=core.ssApplyDelta({code:'N',sizeSpecific:true,sizes:{S:5,M:1}},{S:2,M:-1});eq([r.ok,r.item.sizes],[true,{S:7,M:0}],'sizes move one by one');
  r=core.ssApplyDelta({code:'N',sizeSpecific:true,sizes:{S:5}},{S:-6});eq(r.ok,false,'a size cannot go below 0');
  const it={code:'N',sizeSpecific:true,sizes:{S:5}};core.ssApplyDelta(it,{S:1});eq(it.sizes.S,5,'the item given is not changed');

  s.section('stale');
  eq(core.ssStaleItem({code:'A',unit:'pcs'},{code:'A',unit:'pcs'}).ok,true,'the same item is fine');
  eq(core.ssStaleItem({code:'A'},null).ok,false,'an item that is gone is refused');
  eq(core.ssStaleItem({code:'A',sizeSpecific:false},{code:'A',sizeSpecific:true}).ok,false,'an item that became sized is refused');
  ok(/counted in packets/.test(core.ssStaleItem({code:'A',unit:'pcs'},{code:'A',unit:'packets'}).why),'an item that changed unit is refused');
  eq(core.ssStaleNeed([{itemCode:'A',required:20},{itemCode:'B',required:5}],[{itemCode:'A',required:20},{itemCode:'B',required:6}]),['B'],'a PO whose need changed names the item');

  s.section('twin door');
  const row=x=>Object.assign({type:'received',itemCode:'HT01',qty:100,ts:1e9},x);
  ok(!!core.ssLikelyTwin([row({acctEntryId:'E1'})],{itemCode:'HT01',qty:100,ts:1e9+864e5}),'the same goods by the other door a day later: a likely twin');
  ok(!!core.ssLikelyTwin([row()],{itemCode:'HT01',qty:100,ts:1e9+1}),'the same door twice is a likely twin too (a reload; Ammar, 30 Dec 2026)');
  eq(core.ssLikelyTwin([row({ts:5}),row({ts:9}),row({ts:7})],{itemCode:'HT01',qty:100,ts:10}).ts,9,'of several, the newest is named');
  eq(core.ssLikelyTwin([row({acctEntryId:'E1'})],{itemCode:'HT01',qty:90,ts:1e9}),null,'another quantity is not a twin');
  eq(core.ssLikelyTwin([row({acctEntryId:'E1'})],{itemCode:'HT01',qty:100,ts:1e9+10*864e5}),null,'ten days later is not a twin');
  eq(core.ssLikelyTwin([row({acctEntryId:'E1',correction:true})],{itemCode:'HT01',qty:100,ts:1e9}),null,'a correction row is never a twin');

  const net=x=>core.ssNetReceived(x).map(r=>r.qty);
  eq(net([row({acctEntryId:'E1'}),row({acctEntryId:'E1',qty:-100,correction:true})]),[],'a voided purchase added nothing, so it is nobody\'s twin');
  eq(net([row({acctEntryId:'E1'}),row({acctEntryId:'E1',qty:20,correction:true}),row({qty:7})]).sort(),[120,7],'a corrected purchase counts as what it added in the end; a Receive counts as it is');
  const tw=(rows,lines,now)=>core.ssTwins(rows,lines,now||1e9+864e5).map(h=>[h.itemCode,h.qty]);
  eq(tw([row({acctEntryId:'E1'})],[{itemCode:'HT01',qty:100}]),[['HT01',100]],'Receive after a purchase: asked');
  eq(tw([row()],[{itemCode:'HT01',qty:100}]),[['HT01',100]],'a purchase after a Receive: asked');
  const bk={},in1=['receive','HT01'];eq([core.ssAttemptOpen(bk,in1),(core.ssAttempt(bk,in1),core.ssAttemptOpen(bk,in1)),(core.ssAttemptDone(bk,in1),core.ssAttemptOpen(bk,in1))],[false,true,false],'an action is open from its first press until it is known to have landed');
  eq(tw([row()],[{itemCode:'HT01',qty:60},{itemCode:'HT01',qty:40},{itemCode:'',qty:100}]),[['HT01',100]],'two lines of one item are added up; a line with no item is not looked at');
  eq([tw([row()],[{itemCode:'HT01',qty:100}],1e9+3*864e5).length,tw([row()],[{itemCode:'HT01',qty:100}],1e9+3*864e5+1).length],[1,0],'three days, and not a moment more');
  eq(core.ssTwinSig([{itemCode:'B',qty:1},{itemCode:'A',qty:2}])===core.ssTwinSig([{itemCode:'A',qty:2},{itemCode:'B',qty:1}])&&core.ssTwinSig([{itemCode:'A',qty:2}])!==core.ssTwinSig([{itemCode:'A',qty:3}]),true,'an answer is about these items and quantities only');
  eq(core.SS_NO_BILL.map(x=>x[0]),['return','transfer','sample','opening','other'],'the five reasons for no bill');

  s.section('stuck purchase');
  eq(core.ssStockUnposted({stockPosted:false,ts:1000},1000+5000),false,'a purchase saved a moment ago and not posted yet is just in flight');
  eq(core.ssStockUnposted({stockPosted:false,ts:1000},1000+300000),true,'the same, minutes later with no word: stuck');
  eq(core.ssStockUnposted({stockPosted:false,ts:1000,stockError:'x'},1001),true,'with a reason written: not posted at once');
  eq(core.ssStockUnposted({stockPosted:true,ts:1},1e12)||core.ssStockUnposted({ts:1},1e12)||core.ssStockUnposted({stockPosted:false,status:'void',stockError:'x'},1e12),false,'posted, legacy (no flag) and void never count');
  eq([core.ssRetryNeedsAsk({stockV:2}),core.ssRetryNeedsAsk({})],[false,true],'only an entry from before keyed rows asks before a Retry');

  s.section('Receive: the real handler');
  const receive=async(A,code,v)=>{A.el('rcv-item').value=code;A.el('rcv-nobill').value='return';Object.entries(v).forEach(([k,x])=>{A.el(k).value=x;});A.ctx.document.querySelectorAll=q=>/rcv-qty/.test(q)?Object.values(v).map(value=>({value})):[];await A.run('submitReceive()');};
  // A commit that lands but whose answer is lost: the person sees an error and presses again.
  const lostAnswer=fs=>{const real=fs.api.runTransaction;let armed=true;return async(d,fn)=>{await real(d,fn);if(armed){armed=false;throw new Error('network lost');}};};
  let F=world({'store_items/HT01':HT(100)}),a=page(F);
  a.ctx.runTransaction=lostAnswer(F);
  await receive(a,'HT01',{'rcv-flat':'50'});ok(/Error: network lost/.test(a.last()),'the first press looks failed',a.last());eq(F.stock('HT01'),150,'though it landed');
  await receive(a,'HT01',{'rcv-flat':'50'});eq([F.stock('HT01'),F.moves().length],[150,1],'the second press of the same receipt counts once and logs once');
  await receive(a,'HT01',{'rcv-flat':'50'});eq([F.stock('HT01'),F.moves().length],[200,2],'after it landed, the same words are a new receipt');
  F=world({'store_items/HT01':HT(100)});a=page(F);let b=page(F);
  await Promise.all([receive(a,'HT01',{'rcv-flat':'30'}),receive(b,'HT01',{'rcv-flat':'20'})]);
  eq([F.stock('HT01'),F.moves().length],[150,2],'two people at once: both land and the sum is right');
  F=world({'store_items/HT01':HT(100)});a=page(F);b=page(F);
  await receive(b,'HT01',{'rcv-flat':'50'});await receive(a,'HT01',{'rcv-flat':'10'});
  eq(F.stock('HT01'),160,'a page that still shows 100 adds to the 150 there is now');
  F=world({'store_items/HT01':HT(100)});a=page(F);F.store.get('store_items/HT01').unit='packets';
  await receive(a,'HT01',{'rcv-flat':'10'});eq([F.stock('HT01'),F.moves().length],[100,0],'a page that shows pcs cannot add to an item now counted in packets');ok(/counted in packets/.test(a.last()),'and it says so',a.last());
  F=world({'store_items/NL3':NL({S:5,M:5})});a=page(F);F.store.get('store_items/NL3').sizeSpecific=false;F.store.get('store_items/NL3').balance=10;
  await receive(a,'NL3',{'rcv-S':'2'});eq(F.moves().length,0,'a sized item that became flat meanwhile takes nothing');

  s.section('Receive: no bill, and the other door');
  // the log as the server has it: the REST query answers from the in-memory database
  const logOf=fs=>async(url,init)=>({ok:true,status:200,statusText:'OK',json:async()=>/:runQuery$/.test(String(url))?fs.keys('store_transactions/').map(k=>({document:{name:'projects/p/databases/(default)/documents/'+k,fields:fs.toF(fs.store.get(k))}})):({documents:[]})});
  const open=(w,over)=>{const fs=world(w);const A=page(fs,'raees',{fetch:(u,i)=>logOf(fs)(u,i)});fs.toF=o=>{A.ctx.__o=o;return A.run('toFsFields(__o)');};return[fs,A];};
  const buy=x=>Object.assign({type:'received',itemCode:'HT01',itemName:'Hangtag',qty:120,unit:'pcs',ts:Date.now()-864e5,date:'2026-12-26',supplier:'Demo Trims',acctEntryId:'E1'},x);
  const shown=A=>A.el('rcv-twin').innerHTML;
  [F,a]=open({'store_items/HT01':HT(100)});a.el('rcv-item').value='HT01';a.el('rcv-nobill').value='';a.el('rcv-flat').value='5';
  await a.run('submitReceive()');eq(F.stock('HT01'),100,'no reason picked: nothing is saved');ok(/why there is no bill/.test(a.last()),'and it says so',a.last());
  a.el('rcv-nobill').value='other';await a.run('submitReceive()');eq(F.stock('HT01'),100,'Other with empty Notes: nothing is saved');
  a.el('rcv-notes').value='found on a shelf';await a.run('submitReceive()');eq([F.stock('HT01'),F.store.get(F.keys('store_transactions/')[0]).noBill],[105,'other'],'the reason is kept on the movement');
  [F,a]=open({'store_items/HT01':HT(220),'store_transactions/acct-E1':buy()});
  await receive(a,'HT01',{'rcv-flat':'120'});eq([F.stock('HT01'),F.moves().length],[220,1],'the same goods a purchase added: asked first, nothing saved');
  ok(/already added by a purchase on 26 Dec 2026/.test(shown(a))&&/120 pcs, from Demo Trims/.test(shown(a)),'the warning names the purchase, the day and the quantity',shown(a));
  ok(shown(a).indexOf("Same delivery, don't add")<shown(a).indexOf('Different delivery, add anyway')&&/id="twin-same" class="btn-primary"/.test(shown(a)),'the first and main button adds nothing');
  await a.run("window.storeTwinAct('same')");eq([F.stock('HT01'),F.moves().length,shown(a)],[220,1,''],'Same delivery: nothing is saved and the warning goes');
  await receive(a,'HT01',{'rcv-flat':'120'});await a.run("window.storeTwinAct('ask')");a.el('twin-reason').value='  ab ';await a.run("window.storeTwinAct('add')");
  eq(F.moves().length,1,'Add anyway without a real reason: refused');
  a.el('twin-reason').value='Second lot came later';await a.run("window.storeTwinAct('add')");
  eq([F.stock('HT01'),F.moves().length],[340,2],'with a reason it is added, once');
  eq(F.keys('store_transactions/').map(k=>F.store.get(k)).filter(m=>!m.acctEntryId).map(m=>[m.twinReason,m.noBill]),[['Second lot came later','return']],'and the reason stays on the movement');
  await receive(a,'HT01',{'rcv-flat':'120'});await a.run("window.storeTwinAct('ask')");a.el('twin-reason').value='Another lot';a.el('rcv-flat').value='121';await a.run("window.storeTwinAct('add')");
  eq(F.keys('store_transactions/').map(k=>F.store.get(k)).filter(m=>m.qty===121).map(m=>m.twinReason),[undefined],'a quantity changed after the warning is judged again, and the old reason is not put on it');
  [F,a]=open({'store_items/NL3':NL({S:50,M:46}),'store_transactions/acct-E2':buy({itemCode:'NL3',qty:96})});
  await receive(a,'NL3',{'rcv-S':'90','rcv-M':'6'});eq(F.moves().length,1,'a sized item is compared by its total: another split still asks');ok(/same total quantity/.test(shown(a)),'and says total',shown(a));
  [F,a]=open({'store_items/HT01':HT(100),'store_transactions/x1':buy({acctEntryId:undefined})});
  await receive(a,'HT01',{'rcv-flat':'120'});eq(F.stock('HT01'),100,'the same goods already typed into Receive: asked first');ok(/already added by Receive on 26 Dec 2026/.test(shown(a)),'and the warning says Receive',shown(a));
  await a.run("window.storeTwinAct('ask')");a.el('twin-reason').value='Second lot';await a.run("window.storeTwinAct('add')");eq(F.stock('HT01'),220,'it never blocks: with a reason it is added');
  // the gap this closes: save, reload (the attempt is forgotten), type the same receipt again
  {const w={'store_items/HT01':HT(100)};let A2;[F,a]=open(w);await receive(a,'HT01',{'rcv-flat':'50'});A2=page(F,'raees',{fetch:(u,i)=>logOf(F)(u,i)});
  await receive(A2,'HT01',{'rcv-flat':'50'});eq([F.stock('HT01'),F.moves().length],[150,1],'saved, page reloaded, the same receipt again: asked, not counted twice');ok(/already added by Receive/.test(shown(A2)),'with the warning on screen',shown(A2));}
  // a retry after an unclear failure is not asked: it is the same receipt
  [F,a]=open({'store_items/HT01':HT(100)});a.ctx.runTransaction=lostAnswer(F);
  await receive(a,'HT01',{'rcv-flat':'50'});await receive(a,'HT01',{'rcv-flat':'50'});eq([F.stock('HT01'),F.moves().length,shown(a)||''],[150,1,''],'a second press after a lost answer: no question, counted once');
  F=world({'store_items/HT01':HT(100)});a=page(F);await receive(a,'HT01',{'rcv-flat':'5'});
  eq(F.stock('HT01'),105,'the log cannot be read: it never blocks');ok(/received.*could not read the stock log/.test(a.last()),'but it says the check did not run',a.last());

  s.section('Issue to a PO: the real handler');
  const against=async(A,po)=>{A.ctx.__a=[Object.assign(po||PO(),{_id:'PO-1'}),{items:[{itemCode:'HT01',itemName:'x',qtyPerPiece:1}]}];A.run('_poIssueData={po:__a[0],tpl:__a[1]}');A.el('iss-chk-HT01').checked=true;await A.run('submitPoIssue()');};
  F=world({'store_items/HT01':HT(100),'pos/PO-1':PO()});a=page(F);b=page(F);
  await against(a);await against(b);
  eq([F.stock('HT01'),F.moves()],[80,[['issued','HT01',20]]],'issued to a PO twice (two pages): applies once');ok(/trims for PO-1 were already issued/.test(b.last())&&/Manual issue/.test(b.last())&&/Nothing was issued again/.test(b.last()),'and the second is told the trims went out and where extra goes',b.last());
  F=world({'store_items/HT01':HT(100),'pos/PO-1':PO()});a=page(F);F.store.get('pos/PO-1').qty=40;
  await against(a);eq([F.stock('HT01'),F.moves().length],[100,0],'a PO that changed since the screen worked out its need issues nothing');ok(/changed since you opened it/.test(a.last()),'and says so',a.last());
  F=world({'store_items/HT01':HT(10),'pos/PO-1':PO()});a=page(F);
  await against(a);eq([F.stock('HT01'),F.moves().length],[10,0],'more than there is: refused');ok(/too few/.test(a.last()),'with the existing words',a.last());
  const manual=async(A,lines)=>{A.el('iss-po-ref').value='PO-1';A.ctx.__l=lines;A.run('_miLines=__l');await A.run('submitIssueManual()');};
  F=world({'store_items/HT01':HT(100)});a=page(F);a.ctx.runTransaction=lostAnswer(F);
  await manual(a,[{itemCode:'HT01',qty:'30'}]);eq(F.stock('HT01'),70,'a manual issue whose answer was lost landed');
  a.run("_miLines=[{itemCode:'HT01',qty:'30'}]");await manual(a,[{itemCode:'HT01',qty:'30'}]);eq([F.stock('HT01'),F.moves().length],[70,1],'pressing it again issues it once');

  // The Store Accounts side (a purchase whose stock never posted, a Retry after a crash, two devices) is in tests/store-accounts.test.js, with that page's own harness.
  return s;
};
