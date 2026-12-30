/* The Store's stock (js/store.js): an issue or a receipt is one transaction on the stock as it is NOW, so a double press counts once and two
   people do not lose each other's work; a PO's trims go out once; a cancelled PO's trims do not go out; edits of an issue request.
   Runs the real handlers for two people ("a" and "b") on one in-memory Firestore (tests/gp-fs.js). Never real Firestore. */
'use strict';
const {loadApp,suite}=require('./harness');
const {makeFs,clone}=require('./gp-fs');
const J=JSON.stringify;

// One page: its own copy of the lists, taken from the database when it "opens".
function page(fs,user){
  const all=c=>fs.keys(c+'/').map(k=>Object.assign(clone(fs.store.get(k)),{_id:k.split('/')[1]}));
  const A=loadApp({files:['js/store-stock-core.js','js/trims.js','js/store.js'],session:{u:user||'raees',name:user||'raees',role:'store'},globals:Object.assign({},fs.api,{
    allItems:all('store_items'),allTransactions:[],allTemplates:[],allRequests:[],allActivePOs:[],allPOs:all('pos').map(p=>Object.assign(p,{fbKey:p._id})),allStoreCategories:[],
    allPoIssueRequests:all('po_issue_requests'),allPoEditRequests:all('po_edit_requests'),allPoShortfalls:[],_rcvNewMode:false,
    auth:{currentUser:{getIdToken:async()=>'tok'}},currentPage:'store',
    fetch:async(url,init)=>{const p=decodeURIComponent(String(url).split('/documents/')[1]||'').split('?')[0];if(init&&init.method==='PATCH')fs.put(p,A.ctx.fromFsDoc({fields:JSON.parse(init.body).fields}));return{ok:true,status:200,statusText:'OK',json:async()=>({documents:[]})};}
  })});
  A.ctx.window.showPage=()=>{};
  A.last=()=>A.state.toasts.slice(-1)[0]||'';
  return A;
}
const world=o=>{const fs=makeFs();Object.entries(o).forEach(([k,v])=>fs.put(k,v));fs.moves=()=>fs.keys('store_transactions/').map(k=>fs.store.get(k)).map(m=>[m.type,m.itemCode,m.qty]);fs.stock=c=>{const i=fs.store.get('store_items/'+c);return i.sizes||i.balance;};return fs;};
const HT=(b,x)=>Object.assign({code:'HT01',name:'Hangtag',unit:'pcs',sizeSpecific:false,balance:b},x);
const NL=z=>({code:'NL3',name:'Neck label',unit:'pcs',sizeSpecific:true,sizes:z});
const PIR=(snapshot,x)=>Object.assign({id:'PIR-PO-1',poId:'PO-1',poName:'Tee',poQty:20,status:'pending',createdAt:1,snapshot},x);
const line=(id,code,required,issued)=>({lineId:id,itemCode:code,itemName:code,qtyPerPiece:1,required,issued:issued||0,shortfall:0});
const PO=x=>Object.assign({id:'PO-1',name:'Tee',code:'GP001',qty:20,sizes:{S:5,M:15},currentStage:'stitching',poStatus:'active'},x);

module.exports=async function(){
  const s=suite('store-stock'),eq=(a,b,m)=>s.eq(m,J(a),J(b)),ok=(c,m,d)=>s.ok(m,c,d);
  const receive=async(A,code,v,twice)=>{A.el('rcv-item').value=code;A.el('rcv-nobill').value='return';Object.entries(v).forEach(([k,x])=>{A.el(k).value=x;});A.ctx.document.querySelectorAll=q=>/rcv-qty/.test(q)?Object.values(v).map(value=>({value})):[];const p=A.run('submitReceive()');if(twice)await A.run('submitReceive()');await p;};
  const manual=async(A,lines)=>{A.el('iss-po-ref').value='PO-1';A.ctx.__l=lines;A.run('_miLines=__l');await A.run('submitIssueManual()');};

  s.section('Receive');
  let F=world({'store_items/HT01':HT(100)}),a=page(F),b=page(F);
  await receive(a,'HT01',{'rcv-flat':'100'},true);eq([F.stock('HT01'),F.moves()],[200,[['received','HT01',100]]],'a double press counts once and is logged once');
  await receive(b,'HT01',{'rcv-flat':'50'});eq([F.stock('HT01'),F.moves().length],[250,2],'a page opened before the first receipt adds to the stock there is now');
  await receive(b,'HT01',{'rcv-flat':'-50'});eq([F.stock('HT01'),F.moves().length],[250,2],'less than 0 is refused');ok(/less than 0/.test(b.last()),'and it says so',b.last());
  F=world({'store_items/DS':HT(2.5,{code:'DS',unit:'kg'})});a=page(F);await receive(a,'DS',{'rcv-flat':'1.25'});eq([F.stock('DS'),a.run('gvdBalance(allItems[0])')],[3.75,3.75],'2.5 kg and 1.25 kg are 3.75 kg, also on the screen');
  F=world({'store_items/NL3':NL({S:1.5,M:4})});a=page(F);await receive(a,'NL3',{'rcv-S':'2','rcv-M':''});eq(F.stock('NL3'),{S:3.5,M:4},'a size keeps its decimals');

  eq(a.run("_parseSizesInput('S:2.5 M:4')"),{S:2.5,M:4},'and the item form keeps them too');

  s.section('Edit an item');
  const edit=async(A,code,v)=>{A.ctx.document.createElement=()=>({style:{},addEventListener(){},remove(){}});A.ctx.document.body.appendChild=()=>{};
    const it=A.ctx.allItems.find(i=>i.code===code),f=Object.assign({'_im-code':code,'_im-orig-code':code,'_im-name':it.name,'_im-cat':it.category||'','_im-unit':it.unit,'_im-thresh':String(it.lowStockThreshold==null?200:it.lowStockThreshold),'_im-img-url':'','_im-img-status':'ready','_im-sizes':Object.entries(it.sizes||{}).map(([k,n])=>k+':'+n).join(' '),'_im-bal':String(it.balance||0)});
    Object.entries(f).forEach(([k,x])=>{A.el(k).value=x;});A.el('_im-sized').checked=!!it.sizeSpecific;A.run(`window.editStoreItem('${code}')`);
    const save=A.el('_im-save').onclick;return async()=>{Object.entries(v).forEach(([k,x])=>{A.el(k).value=x;});await save();};};
  F=world({'store_items/HT01':HT(100,{lowStockThreshold:200}),'store_items/NL3':NL({S:20,M:30})});a=page(F);b=page(F);
  let go=await edit(a,'HT01',{'_im-name':'Big hangtag'});await manual(b,[{itemCode:'HT01',qty:'30'}]);F.store.get('store_items/HT01').unit='packets';await go();
  eq([F.stock('HT01'),F.store.get('store_items/HT01').name,F.store.get('store_items/HT01').unit],[70,'Big hangtag','packets'],'a new name leaves the stock, and what others changed, as they are now');
  go=await edit(a,'HT01',{'_im-bal':'65'});await go();eq(F.stock('HT01'),65,'a stock that was typed is saved');
  go=await edit(a,'HT01',{'_im-bal':'60'});await manual(b,[{itemCode:'HT01',qty:'5'}]);await go();eq(F.stock('HT01'),60,'issued meanwhile: the typed stock is not taken');ok(/stock of HT01 changed/.test(a.last()),'and it says so',a.last());
  a=page(F);go=await edit(a,'NL3',{'_im-sizes':'S:20 M:33 L:4'});await manual(b,[{itemCode:'NL3',sizeQtys:{S:'5'}}]);await go();eq(F.stock('NL3'),{S:15,M:33,L:4},'only the size that was typed changes');
  a=page(F);a.run('_storeEnsureTransactions=async()=>true');go=await edit(a,'HT01',{'_im-code':'HT09'});await manual(b,[{itemCode:'HT01',qty:'10'}]);await go();eq([F.keys('store_items/').sort(),F.store.get('store_items/HT09').balance],[['store_items/HT09','store_items/NL3'],50],'a new code takes the stock of now with it');

  s.section('Issue by hand');
  F=world({'store_items/HT01':HT(100),'store_items/DS':HT(10.5,{code:'DS',unit:'kg'}),'store_items/NL3':NL({S:20,M:30})});a=page(F);b=page(F);
  await manual(a,[{itemCode:'HT01',qty:'60'}]);await manual(b,[{itemCode:'HT01',qty:'30'}]);eq([F.stock('HT01'),F.moves().length],[10,2],'two pages, both issues are taken');
  await manual(b,[{itemCode:'NL3',sizeQtys:{S:'5'}},{itemCode:'DS',qty:'2.25'}]);eq([F.stock('NL3'),F.stock('DS'),F.moves().length],[{S:15,M:30},8.25,4],'sizes and decimals');
  a.ctx.allItems.find(i=>i.code==='HT01').balance=100;await manual(a,[{itemCode:'NL3',sizeQtys:{S:'5'}},{itemCode:'HT01',qty:'60'}]);
  eq([F.stock('HT01'),F.stock('NL3'),F.moves().length],[10,{S:15,M:30},4],'more than there is now: nothing at all is issued');ok(/only 10 left now/.test(a.last()),'and it says how many are left',a.last());
  eq(a.run("gvdBalance(_findItem('HT01'))"),10,'the page then knows the real stock');
  F.st.failCommit='net';await manual(b,[{itemCode:'HT01',qty:'5'}]);eq([F.stock('HT01'),F.moves().length],[10,4],'a failed save leaves neither the stock nor a movement changed');

  s.section("A PO's issue request");
  const W=(x,po)=>world(Object.assign({'store_items/HT01':HT(100),'store_items/NL3':NL({S:40,M:40,L:200}),'pos/PO-1':PO(po),'po_issue_requests/PIR-PO-1':PIR([line('a','HT01',20),line('b','NL3',20)])},x));
  const all=A=>A.run("window.submitPoBatchIssue('PIR-PO-1')");
  F=W();a=page(F);b=page(F);await Promise.all([all(a),all(a)]);await all(b);
  eq([F.stock('HT01'),F.moves().length,F.store.get('po_issue_requests/PIR-PO-1').status],[80,2,'fully_issued'],'a double press, and a second person, issue it once');
  eq(F.stock('NL3'),{S:35,M:25,L:200},"labels follow the PO's sizes, though the PO list was never loaded");ok(/Nothing to issue/.test(b.last()),'the second person is told',b.last());
  const against=async A=>{A.ctx.__a=[Object.assign(PO(),{_id:'PO-1'}),{items:[{itemCode:'HT01',itemName:'x',qtyPerPiece:1}]}];A.run('_poIssueData={po:__a[0],tpl:__a[1]}');A.el('iss-chk-HT01').checked=true;await A.run('submitPoIssue()');};
  await against(a);eq([F.stock('HT01'),F.moves().length],[80,2],'"Issue against PO" does not issue what the request already covers');ok(/has an issue request/.test(a.last()),'and it says where to go',a.last());
  a.ctx.fsQueryWhere=async c=>[c==='pos'?Object.assign(PO(),{_id:'PO-1'}):F.store.get('po_issue_requests/PIR-PO-1')];await a.run("onIssPoInput('PO-1')");ok(/already issued/.test(a.el('iss-po-body').innerHTML)&&/Open the request/.test(a.el('iss-po-body').innerHTML)&&!/Confirm issue/.test(a.el('iss-po-body').innerHTML),'the screen leads to the request');
  F=world({'store_items/HT01':HT(100),'pos/PO-1':PO()});a=page(F);await against(a);eq([F.stock('HT01'),F.moves()],[80,[['issued','HT01',20]]],'a PO without a request is issued as before');

  F=W({'store_items/HT01':HT(5),'po_issue_requests/PIR-PO-1':PIR([line('a','HT01',20)])});a=page(F);a.run('window.__n=[];_notifyStoreRole=async m=>{window.__n.push(m.message);}');
  await all(a);await all(a);await all(a);a.run("allItems.find(i=>i.code==='HT01').balance=30");await a.run("_checkShortfallsOnReceive('HT01')");
  eq(a.run('window.__n.join()').match(/\d+ pcs/g),['15 pcs'],'a line short after three tries is asked for once, with what it still needs');
  a.run("window.__n=[];allPoIssueRequests.find(r=>r.id==='PIR-PO-1').snapshot[0].issued=20");await a.run("_checkShortfallsOnReceive('HT01')");eq(a.run('window.__n.length'),0,'and not again once it is issued');

  s.section('A cancelled PO');
  F=W();a=page(F);ok(/PO-1/.test(a.run('renderPoIssueList()')),'listed while it runs');F.put('pos/PO-1',PO({poStatus:'cancelled',currentStage:null}));
  await all(a);eq([F.stock('HT01'),F.moves().length],[100,0],'cancelled after the page opened: nothing is issued');ok(/PO-1 is cancelled/.test(a.last()),'and it says so',a.last());
  b=page(F);ok(!/PO-1/.test(b.run('renderPoIssueList()'))&&/is cancelled/.test((b.run("_issueViewingId='PIR-PO-1'"),b.run('renderPoIssuePickList()'))),'not listed any more, and its page says so');
  F=world({'store_items/HT01':HT(100),'pos/PO-1':PO({poStatus:'cancelled'})});a=page(F);await against(a);eq(F.moves().length,0,'also not by "Issue against PO"');
  a.ctx.fsQueryWhere=async c=>[c==='pos'?F.store.get('pos/PO-1'):PIR([line('a','HT01',20)])];await a.run("onIssPoInput('PO-1')");ok(/is cancelled/.test(a.el('iss-po-body').innerHTML)&&!/Open the request/.test(a.el('iss-po-body').innerHTML),'the screen says so and offers no way to issue it, also when it has a request');

  s.section('Edits of a request');
  const full=()=>W({'po_issue_requests/PIR-PO-1':PIR([line('a','HT01',20,20)],{status:'fully_issued'}),'po_edit_requests/E1':{issueRequestId:'PIR-PO-1',poId:'PO-1',type:'add',status:'pending',newItemCode:'NL3',newItemName:'Neck label',newQty:12,requestedBy:'x'}});
  F=full();a=page(F,'arfat');await a.run("window.decideEditRequest('E1')");let q=F.store.get('po_issue_requests/PIR-PO-1');
  eq([q.status,q.snapshot.length,F.store.get('po_edit_requests/E1').status],['partial',2,'approved'],'a line added after everything was issued opens the request again');ok(/1 item\(s\) pending/.test(a.run('renderPoIssueList()')),'and the Store sees it');
  F=W({'po_issue_requests/PIR-PO-1':PIR([line('a','HT01',20,20),line('b','NL3',12)],{status:'fully_issued'})});ok(/PO-1/.test(page(F).run('renderPoIssueList()')),'also a request saved with the wrong status before');
  b=page(F=full(),'mustafa');a=page(F,'arfat');await a.run("window.decideEditRequest('E1')");await b.run("window.decideEditRequest('E1')");eq(F.store.get('po_issue_requests/PIR-PO-1').snapshot.length,2,'two approvals of one request add one line');ok(/already approved/.test(b.last()),'the second is told',b.last());
  F=W({'po_edit_requests/E1':{issueRequestId:'PIR-PO-1',poId:'PO-1',type:'qty',lineId:'b',status:'pending',currentItemCode:'NL3',newQty:-5,requestedBy:'x'}});a=page(F,'arfat');await a.run("window.decideEditRequest('E1')");
  eq([F.store.get('po_issue_requests/PIR-PO-1').snapshot[1].required,F.store.get('po_edit_requests/E1').status],[20,'pending'],'an old request for less than 1 is not approved as it is');
  F=W();a=page(F,'arfat');const ask=async v=>{a.el('_pe-type').value='qty';a.el('_pe-qty').value=v;a.el('_pe-reason').value='r';const f="window.submitLineEditRequest('PIR-PO-1','a')";await Promise.all([a.run(f),a.run(f)]);await a.run(f);};
  await ask('-5');eq(F.keys('po_edit_requests/').length,0,'less than 1 cannot be asked for');await ask('10');eq(F.keys('po_edit_requests/').length,1,'pressed three times: one request');
  a.el('_pa-item').value='HT01';a.el('_pa-qty').value='-7';a.el('_pa-reason').value='r';await a.run("window.submitAddLineRequest('PIR-PO-1')");eq(F.keys('po_edit_requests/').length,1,'nor added');
  // the Store issued from the request while the manager had it open
  b=page(F,'arfat');await all(page(F));const id=F.keys('po_edit_requests/')[0].split('/')[1];await b.run(`window.decideEditRequest('${id}')`);eq(F.store.get('po_issue_requests/PIR-PO-1').snapshot.map(l=>[l.required,l.issued]),[[10,0],[20,20]],'an approval keeps what was issued meanwhile');
  return s;
};
