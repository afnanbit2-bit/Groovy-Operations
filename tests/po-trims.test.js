/* Trims for POs (js/po-trims-core.js, js/po-trims-save.js, js/po-trims.js): what a PO needs, before and after the cut; setting aside, putting back and giving the bags; what is urgent; the lists.
   The real functions for two people ("a" and "b") on one in-memory Firestore (tests/gp-fs.js). Never real Firestore. How it looks: the browser. */
'use strict';
const {loadApp,suite}=require('./harness');
const {makeFs,clone}=require('./gp-fs');
const J=JSON.stringify,NOW=Date.now();

// The files in the order of the real index.html: a screen that uses another file while it loads must come after it.
const HTML=require('fs').readFileSync(require('path').join(__dirname,'../index.html'),'utf8'),at=f=>{const i=HTML.indexOf('src="/'+f+'?');if(i<0)throw new Error('not in index.html: '+f);return i;};
const FILES=['js/ph-core.js','js/por-core.js','js/po-flow.js','js/vendor-pass.js','js/stitch-core.js','js/trims.js','js/store-stock-core.js','js/store.js','js/product-library.js','js/product-library-edit.js','js/product-library-new.js','js/product-library-trims.js','js/po-work-core.js','js/po-new.js','js/scan-box.js','js/po-trims-core.js','js/po-trims-save.js','js/po-trims.js'].sort((a,b)=>at(a)-at(b));
function page(fs,user){
  const all=c=>fs.keys(c+'/').map(k=>Object.assign(clone(fs.store.get(k)),{_id:k.split('/')[1]})),box={lose:0,ls:{}};
  const A=loadApp({files:FILES,
    session:{u:user||'raees',name:user||'raees',role:user==='claude'?'qa':'store'},globals:Object.assign({},fs.api,{
      runTransaction:async(d,fn)=>{await fs.api.runTransaction(d,fn);if(box.lose){box.lose--;throw Object.assign(new Error('the client is offline'),{code:'unavailable'});}},
      allItems:all('store_items'),allTransactions:[],allTemplates:all('trim_templates'),allRequests:[],allActivePOs:[],allPOs:[],allPasses:[],allStoreCategories:[],allPoIssueRequests:all('po_issue_requests').map(r=>{delete r._id;return r;}),
      allPoEditRequests:all('po_edit_requests'),allPoShortfalls:[],_issueViewingId:null,localStorage:{getItem:k=>k in box.ls?box.ls[k]:null,setItem:(k,v)=>{box.ls[k]=v;},removeItem(){}},
      auth:{currentUser:{getIdToken:async()=>'tok'}},currentPage:'po-issue-list',console:{log(){},warn(){},error(){},info(){}},
      fetch:async()=>({ok:true,status:200,statusText:'OK',json:async()=>({documents:[]})})})});
  A.run('var __paint=_trpPaint;_trpPaint=()=>{}');A.ctx.window.scrollY=0;A.ctx.history={state:null,pushState(){}};A.ctx.window.scrollTo=(x,y)=>{A.ctx.window.scrollY=y;};A.box=box;A.call=(f,...x)=>{A.ctx.__a=x;return A.run(f+'(...__a)');};
  A.load=async()=>{await A.run('trpLoad(true)');return A;};
  A.list=()=>{const L=A.call('trpList');return Object.fromEntries(Object.keys(L).map(k=>[k,L[k].map(r=>r.po.id+(L[k].length&&r.bag==='labels'?'/labels':'')+(r.urgent?'!':'')+':'+r.state)]));};
  A.open=async id=>{A.run(`_trp.open=${J(id)}`);await A.call('_trpFresh',id);return A;};   // as the screen does it, without a page
  return A;
}
const world=o=>{const fs=makeFs();Object.entries(o).forEach(([k,v])=>fs.put(k,v));
  fs.moves=()=>fs.keys('store_transactions/').map(k=>fs.store.get(k)).sort((a,b)=>a.ts-b.ts).map(m=>[m.type,m.itemCode,m.qty]);fs.stock=c=>{const i=fs.store.get('store_items/'+c);return i.sizes||i.balance;};fs.req=id=>fs.store.get('po_issue_requests/PIR-'+(id||'PO-120'));
  fs.lines=id=>fs.req(id).snapshot.map(l=>[l.itemCode,l.required,l.issued]);fs.edit=(k,x)=>fs.put(k,Object.assign(clone(fs.store.get(k)),x));return fs;};
const item=(code,name,b,x)=>Object.assign({code,name,unit:'pcs',category:'trims',lowStockThreshold:0},typeof b==='object'?{sizeSpecific:true,sizes:b}:{sizeSpecific:false,balance:b},x);
const PO=x=>Object.assign({id:'PO-120',flow:2,poStatus:'reserved',sheetVersion:1,name:'Orbit Tee',code:'GP001',qty:100,sizes:{S:40,M:40,XL:20},ts:NOW-9e8,createdBy:'afnan'},x);
const cut=(c,x)=>Object.assign({cutQty:c,poStatus:'in_production',currentStage:'qc',cutAt:new Date(NOW-1e7).toISOString(),liveAt:NOW-1e7,cutEntry:{committedAt:NOW-1e7}},x);
const T=(code,name,n,x)=>Object.assign({itemCode:code,itemName:name,qtyPerPiece:n,pricePerUnit:3},x);
const TPL={productCode:'GP001',productName:'Orbit Tee',items:[T('HT01','Hangtag',1),T('L1','Main label',1),T('Z1','Short zip',1,{bySize:{XL:T('Z2','Long zip',1)}})]};
const ITEMS={'store_items/HT01':item('HT01','Hangtag',500),'store_items/L1':item('L1','Main label',{S:100,M:100,XL:100},{category:'neck_labels'}),'store_items/Z1':item('Z1','Short zip',500),'store_items/Z2':item('Z2','Long zip',500)};
const W=(x,po)=>world(Object.assign({'pos/PO-120':PO(po),'trim_templates/TT-GP001':TPL},ITEMS,x));

module.exports=async function(){
  const s=suite('po-trims'),eq=(a,b,m)=>s.eq(m,J(a),J(b)),ok=(c,m,d)=>s.ok(m,c,d);
  let F,a,b,r;

  s.section('A new draft');
  F=W();a=await page(F).load();eq(a.list(),{prepare:['PO-120:count'],ready:[],given:[]},'it is in To prepare before it is counted, and is not urgent');
  b=await page(F,'claude').load();await b.open('PO-120');eq([F.keys('po_issue_requests/').length,b.call('_trpReqNow',b.call('trpPo','PO-120')).snapshot.map(l=>l.required)],[0,[100,100,80,20]],'who only looks sees the need as a preview, and nothing is saved');
  await a.open('PO-120');eq(F.lines(),[['HT01',100,0],['L1',100,0],['Z1',80,0],['Z2',20,0]],'the Store opens it: counted from the ordered pieces, XL with its own zip');
  eq(F.req().trims.map(t=>t.itemCode),['HT01','L1','Z1'],'the PO keeps its own copy of the trims list');
  F.edit('trim_templates/TT-GP001',{items:[T('HT01','Hangtag',5)]});a=await page(F).load();F.edit('pos/PO-120',{qty:110,sizes:{S:50,M:40,XL:20}});await a.open('PO-120');
  eq(F.lines().map(l=>l[1]),[110,110,90,20],'the product changed, then the draft: counted again from the list the PO started with');
  r=await a.call('trpMake',a.call('trpPo','PO-120'),F.store.get('trim_templates/TT-GP001'));eq([r.state,F.lines()[0][1]],['recounted',110],'also when New PO asks for the count');

  s.section('Set aside');
  F=W();a=await page(F).load();await a.open('PO-120');b=await page(F,'mustafa').load();
  const pir=clone(F.req());r=await Promise.all([a.call('trpMove','PO-120'),a.call('trpMove','PO-120')]);eq([r[0].ok,r[1].ok],[true,false],'a double press: the second waits');
  eq([F.stock('HT01'),F.stock('L1'),F.stock('Z1'),F.stock('Z2'),F.moves().length,F.req().status],[400,{S:60,M:60,XL:80},420,480,4,'fully_issued'],'all is taken off the shelf once');
  r=await b.call('trpMove','PO-120');eq([r.ok,F.moves().length],[false,4],'a second person with an old page takes nothing');
  eq(a.list(),{prepare:[],ready:['PO-120:ready'],given:[]},'the bag is ready');
  F=W();a=await page(F).load();await a.open('PO-120');const id=c=>F.req().snapshot.find(l=>l.itemCode===c).lineId;
  await a.call('trpMove','PO-120',{line:id('HT01'),what:30});eq([F.stock('HT01'),F.lines()[0]],[470,['HT01',100,30]],'a typed amount');
  a.box.lose=1;r=await a.call('trpMove','PO-120',{line:id('HT01'),what:20});ok(!r.ok&&/not known if this was saved/.test(r.error),'the answer is lost: it is not said that it was saved',r.error);
  r=await a.call('trpMove','PO-120',{line:id('HT01'),what:20});eq([r.ok,r.dup,F.stock('HT01')],[true,true,450],'the same press again counts once');
  r=await a.call('trpMove','PO-120',{line:id('HT01'),what:20});eq([r.ok,!!r.dup,F.stock('HT01'),F.lines()[0][2]],[true,false,430,70],'the next press is a new one');
  b=await page(F,'mustafa').load();await a.call('trpMove','PO-120',{line:id('HT01'),what:10});r=await b.call('trpMove','PO-120',{line:id('HT01'),what:10});ok(!r.ok&&/Somebody changed/.test(r.error),'two people on one line: the second is told and nothing is taken',r.error);
  eq(F.stock('HT01'),420,'only the first is counted');
  F=W({'store_items/HT01':item('HT01','Hangtag',30),'store_items/Z2':item('Z2','Long zip',0)});a=await page(F).load();await a.open('PO-120');await a.call('trpMove','PO-120');
  eq([F.lines(),F.req().status,F.stock('HT01')],[[['HT01',100,30],['L1',100,100],['Z1',80,80],['Z2',20,0]],'partial',0],'too few: what is there is set aside, the rest stays short');
  eq(a.call('trpBuy',a.call('trpList').prepare,a.run('_findItem')).map(x=>[x.code,x.need,x.stock,x.short,x.pos]),[['HT01',70,0,70,['PO-120']],['Z2',20,0,20,['PO-120']]],'To buy adds up what is short');
  a.run('window.__n=[];_notifyStoreRole=async m=>{window.__n.push(m.message);}');for(const c of ['HT01','Z2']){a.run(`_findItem('${c}').balance=500`);await a.run(`_checkShortfallsOnReceive('${c}')`);}
  eq(a.run('window.__n.map(m=>m.slice(0,4))'),['HT01','Z2 i'],'when it comes in, the Store is told: also for the item it had none of');
  a.run("window.__n=[];_storeKitOn=()=>false");

  s.section('Two POs and one shelf');
  F=W({'store_items/HT01':item('HT01','Hangtag',130),'pos/PO-121':PO({id:'PO-121',priority:'urgent'})});a=await page(F).load();await a.open('PO-120');await a.open('PO-121');
  eq([a.list().prepare,a.call('trpBuy',a.call('trpList').prepare,a.run('_findItem')).map(x=>[x.code,x.short,x.pos])],[['PO-121:prepare','PO-120:prepare'],[['HT01',70,['PO-120']]]],'the urgent PO is first and gets the shelf stock first; 70 are to buy for the other');

  s.section('It goes live');
  F=W();a=await page(F).load();await a.open('PO-120');await a.call('trpMove','PO-120');F.edit('pos/PO-120',cut({S:45,M:38,XL:15}));
  const k=page(F,'uzaib');k.ctx.allPOs=[Object.assign(clone(F.store.get('pos/PO-120')),{fbKey:'PO-120'})];k.ctx.allItems=[];k.ctx.allPoIssueRequests=[];
  eq(await k.call('trpAfterLive','PO-120'),'',"Kashif's save, with no Store list on his page: it is counted and the bell is written");
  eq(F.lines(),[['HT01',98,100],['L1',98,100],['Z1',83,80],['Z2',15,20]],'counted from the cut pieces; what is set aside stays');
  const bell=F.store.get('hrm_notifications/pon-PO-120-live');eq([bell.forUser,bell.actionUrl,/2 items still to set aside\. 3 items to put back\./.test(bell.message)],['raees','po-issue-detail:PIR-PO-120',true],'the bell says what is left to do');
  const once=J(F.req());await k.call('trpAfterLive','PO-120');a=await page(F).load();await a.open('PO-120');eq([J(F.req())===once,F.keys('hrm_notifications/').length],[true,1],'again, and when Raees opens it: the count is taken once, one bell');
  eq(a.list().prepare,['PO-120!:prepare'],'live and not ready is urgent');eq(a.call('trpUrgent'),1,'and counted on the menu');
  await a.call('trpMove','PO-120');r=await a.call('trpMove','PO-120',{back:true});eq([r.ok,r.n,F.lines(),F.stock('L1')],[true,3,[['HT01',98,98],['L1',98,98],['Z1',83,83],['Z2',15,15]],F.stock('L1')],'set aside 3 more, put back what is too many');
  eq(Object.values(F.stock('L1')).reduce((x,y)=>x+y,0),202,'the sized labels add up');eq(a.list(),{prepare:[],ready:['PO-120:ready'],given:[]},'then it is ready');
  F=W();a=await page(F).load();await a.open('PO-120');F.edit('pos/PO-120',cut({S:40,M:40,XL:20}));F.st.offline=true;await a.call('trpAfterLive','PO-120');ok(/Open it to count/.test(F.store.get('hrm_notifications/pon-PO-120-live').message),'the count got no answer: it does not throw, and the bell asks him to open the PO');
  F.st.offline=false;F.st.rejectPaths=['hrm_notifications/pon-PO-120-live'];ok(/permissions/.test(await a.call('trpAfterLive','PO-120')),'a refused bell: the same');eq(F.store.get('pos/PO-120').cutQty.S,40,'and the PO is live');
  F=W({'trim_templates/TT-GP001':{productCode:'X',items:[]}},cut({S:40,M:40,XL:20}));k.ctx.allPOs=[];b=page(F,'uzaib');await b.call('trpAfterLive','PO-120');ok(/not listed yet/.test(F.store.get('hrm_notifications/pon-PO-120-live').message),'a product with no list: the bell says so');
  a=await page(F).load();eq(a.list().prepare,['PO-120!:list'],'and it is his urgent task');

  s.section('Changed by hand and approved, then counted again');
  F=W();a=await page(F).load();await a.open('PO-120');await a.call('trpMove','PO-120',{line:id('Z2')});
  const ask=(n,x)=>F.put('po_edit_requests/'+n,Object.assign({issueRequestId:'PIR-PO-120',poId:'PO-120',status:'pending',requestedBy:'x'},x));
  ask('E1',{type:'qty',lineId:id('HT01'),currentItemCode:'HT01',newQty:150});ask('E2',{type:'swap',lineId:id('Z2'),currentItemCode:'Z2',newItemCode:'Z1',newItemName:'Short zip'});ask('E3',{type:'remove',lineId:id('L1'),currentItemCode:'L1'});ask('E4',{type:'add',newItemCode:'Z2',newItemName:'Long zip',newQty:7});
  b=page(F,'ammar');b.el('_rv-update-tpl').checked=false;for(const e of ['E1','E2','E3','E4'])await b.run(`window.decideEditRequest('${e}')`);
  eq([F.lines(),F.req().snapshot.map(l=>l.hand||'')],[[['HT01',150,0],['L1',0,0],['Z1',80,0],['Z1',20,0],['Z2',0,20],['Z2',7,0]],['qty','remove','','swap','remove','add']],'approved: the exchanged item starts at 0, what was set aside of the old one waits to go back');
  F.edit('pos/PO-120',cut({S:40,M:30,XL:10}));a=await page(F).load();await a.open('PO-120');
  eq([F.lines(),F.req().snapshot.map(l=>l.hand||'')],[[['HT01',150,0],['L1',0,0],['Z1',70,0],['Z1',10,0],['Z2',0,20],['Z2',7,0]],['qty','remove','','swap','remove','add']],'after the cut: the typed amount, the removed and the added line stay; the exchanged item follows the cut');
  F.edit('pos/PO-120',{cutQty:{S:40,M:30,XL:12}});a=await page(F).load();await a.open('PO-120');eq(F.lines().map(l=>l[1]),[150,0,70,12,0,7],'and once more, with the same result');
  ask('E5',{type:'qty',lineId:F.req().snapshot[2].lineId,currentItemCode:'Z1',newQty:9});a=await page(F).load();r=await a.call('trpMove','PO-120');eq(F.lines()[2],['Z1',70,0],'a line that waits for an approval is not touched');

  s.section('Cancelled');
  F=W();a=await page(F).load();await a.open('PO-120');await a.call('trpMove','PO-120');const before=F.moves().length;eq(await a.call('ponTrail',F.store.get('pos/PO-120')),false,'trims are set aside: a draft cannot be deleted');
  F.edit('pos/PO-120',{poStatus:'cancelled'});a=await page(F).load();eq(a.list().prepare,['PO-120:back'],'it is listed to put back');ok(!(await a.call('trpMove','PO-120')).ok,'nothing more is set aside for it');
  a.box.lose=1;await a.call('trpMove','PO-120',{back:true,all:true});r=await a.call('trpMove','PO-120',{back:true,all:true});
  eq([r.ok,F.stock('HT01'),F.stock('L1'),F.stock('Z1'),F.stock('Z2')],[true,500,{S:100,M:100,XL:100},500,500],'all goes back, each size to its own box, once, also when the first answer was lost');
  const back=F.keys('store_transactions/').map(x=>F.store.get(x)).filter(m=>m.putBack);eq([back.length,back.every(m=>m.type==='issued'&&m.qty<0&&m.poRef==='PO-120')],[4,true],'it is written as minus what was used: no receipt and no purchase');
  eq(F.moves().slice(0).reduce((n,m)=>n+m[2],0),0,'what was used is 0 again');ok(back.every(m=>!('supplier' in m)&&!('noBill' in m)&&!('billId' in m)),'it is no delivery without a bill');
  a=await page(F).load();eq(a.list(),{prepare:[],ready:[],given:[]},'then it is off the list');
  F=W();a=await page(F).load();await a.open('PO-120');await a.call('trpMove','PO-120');await a.call('trpMove','PO-120',{back:true,all:true});eq(await a.call('ponTrail',F.store.get('pos/PO-120')),true,'a draft whose trims are all back can be deleted');
  F=W({'po_issue_requests/PIR-PO-120':{id:'PIR-PO-120',poId:'PO-120',status:'partial',poQty:100,productCode:'GP001',snapshot:[{lineId:'x',itemCode:'L1',itemName:'Main label',qtyPerPiece:1,required:100,issued:100}]}},{poStatus:'cancelled'});a=await page(F).load();
  r=await a.call('trpMove','PO-120',{back:true,all:true});eq([r.ok,r.code,F.moves().length],[false,'sizes',0],'an old request that does not know its sizes: it asks');
  r=await a.call('trpMove','PO-120',{back:true,line:'x',what:{S:90,Q:10}});eq([r.ok,F.moves().length],[false,0],'a size the Store does not have is refused');r=await a.call('trpMove','PO-120',{back:true,line:'x',what:{S:60,M:40}});eq([r.ok,F.stock('L1')],[true,{S:160,M:140,XL:100}],'typed: it goes back');
  r=await a.call('trpMove','PO-120',{back:true,line:'x',what:{S:1}});ok(!r.ok,'more than was set aside is refused',r.error);

  s.section('Given to stitching');
  F=W();a=await page(F).load();await a.open('PO-120');await a.call('trpMove','PO-120');r=await a.call('trpGive','PO-120','sew',true);ok(!r.ok&&/not cut yet/.test(r.error),'a draft: the bag stays',r.error);
  F.edit('pos/PO-120',cut({S:40,M:40,XL:20}));a=await page(F).load();await a.open('PO-120');b=await page(F,'mustafa').load();await a.call('trpGive','PO-120','sew',true);await b.call('trpGive','PO-120','sew',true);
  eq([F.req().bags.sew.by,a.list()],['raees',{prepare:[],ready:[],given:['PO-120:given']}],'who gave it first stands');eq([a.call('trpWord',PO(),F.req(),'sew')],['given'],'Stitching reads "given"');
  await a.call('trpGive','PO-120','sew',false);eq(F.req().bags.sew,null,'and it can be taken back');
  F.edit('pos/PO-120',{stitch:[{id:'e1',what:'stop',lot:'sew',why:'trims',at:NOW,by:'waqas',day:'2026-12-31'}]});a=await page(F).load();eq(a.list().prepare,['PO-120!:prepare'],'stitching stopped because trims are missing: urgent, although all was set aside');
  F.edit('pos/PO-120',{stitch:[{id:'e1',what:'stop',lot:'sew',why:'trims',at:NOW},{id:'e2',what:'go',lot:'sew',at:NOW+1}]});a=await page(F).load();eq(a.list().ready,['PO-120:ready'],'they went on: not any more');

  s.section('Garment dye: two bags');
  const dye={work:{dye:{vendor:'Febknit'}}};F=W({},Object.assign(cut({S:40,M:40,XL:20}),dye));a=await page(F).load();await a.open('PO-120');
  eq(F.req().snapshot.map(l=>l.bag),['sew','labels','sew','sew'],'a label is guessed into the second bag');eq(a.list().prepare,['PO-120!:prepare','PO-120/labels:prepare'],'live: the sewing bag is urgent, the labels are not yet');
  F.put('gatepasses/GP-9',{id:'GP-9',poId:'PO-120',ts:NOW,gpType:'garments',gpReason:'process',purpose:'Garment dye',dest:'Febknit',expectReturn:true,totalUnits:100});a=await page(F).load();eq(a.list().prepare.filter(x=>/labels/.test(x)),['PO-120/labels!:prepare'],'sent to the garment dye: now the labels are urgent too');
  await a.call('trpMove','PO-120',{bag:'labels'});eq([F.stock('HT01'),F.lines()[1][2]],[500,100],'one bag at a time');
  r=await a.call('trpToBag','PO-120',id('HT01'),'labels');eq([r.ok,F.req().snapshot[0].bag,F.store.get('trim_templates/TT-GP001').items[0].bag],[true,'labels','labels'],'moved with one press: kept on the PO and on the product');
  F.put('pos/PO-122',PO(Object.assign({id:'PO-122'},dye)));a=await page(F).load();await a.open('PO-122');eq(F.req('PO-122').snapshot[0].bag,'labels','the next PO of the product does the same');

  s.section('A product with no trims list');
  F=W({'trim_templates/TT-GP001':{productCode:'OTHER',items:[T('Z1','Short zip',1)]}});a=await page(F).load();await a.open('PO-120');b=await page(F,'mustafa').load();
  r=await a.call('trpSaveList','PO-120',[{itemCode:'',itemName:'nothing',qtyPerPiece:1}]);ok(!r.ok&&/not an item of the Store/.test(r.error),'the rules of the Trims box of a product',r.error);
  F.keys('trim_templates/').forEach(x=>F.store.delete(x));
  r=await a.call('trpSaveList','PO-120',[{itemCode:'HT01',itemName:'Hangtag',qtyPerPiece:2},{itemCode:'Z1',itemName:'Short zip',qtyPerPiece:1,bySize:{XL:{itemCode:'Z2',itemName:'Long zip'}}}]);
  eq([r.ok,F.store.get('trim_templates/TT-GP001').items.length,F.lines()],[true,2,[['HT01',200,0],['Z1',80,0],['Z2',20,0]]],'the list is on the product and this PO is counted from it');
  r=await b.call('trpSaveList','PO-120',[{itemCode:'Z1',itemName:'Short zip',qtyPerPiece:1}]);ok(!r.ok&&/Somebody made a trims list/.test(r.error)&&F.store.get('trim_templates/TT-GP001').items.length===2,'a second person does not write over it',r.error);

  s.section('Old records and who may change');
  const old={id:'PIR-PO-120',poId:'PO-120',poName:'Orbit Tee',productCode:'GP001',poQty:100,status:'partial',snapshot:[{lineId:'x',itemCode:'HT01',itemName:'Hangtag',qtyPerPiece:1,required:100,issued:40,shortfall:0},{lineId:'y',itemCode:'Z1',itemName:'Short zip',qtyPerPiece:0,required:5,issued:0,shortfall:0}]};
  F=W({'po_issue_requests/PIR-PO-120':old},cut({S:50,M:50,XL:20}));a=await page(F).load();await a.open('PO-120');eq(F.lines(),[['HT01',120,40],['Z1',5,0]],'a request without the new fields: counted from its own lines, not from the product of today; the added line stays');
  F=W({'pos/PO-90':PO({id:'PO-90',flow:undefined,poStatus:'active'}),'po_issue_requests/PIR-PO-90':Object.assign({},old,{id:'PIR-PO-90',poId:'PO-90'})});a=await page(F).load();ok(!J(a.list()).includes('PO-90'),'an old-style PO is not in the lists');
  await a.call('_trpOld');eq(a.run('_trp.old.map(r=>r.poId)'),['PO-90'],'it is under Older POs');const o1=J(F.req('PO-90').snapshot.map(l=>l.required));await a.open('PO-90');eq(J(F.req('PO-90').snapshot.map(l=>l.required)),o1,'opening it counts nothing again');
  r=await a.call('trpMove','PO-90');eq([r.ok,F.lines('PO-90'),F.stock('HT01')],[true,[['HT01',100,100],['Z1',5,5]],440],'and its trims go out as before');
  F=W({},cut({S:40,M:40,XL:20}));a=await page(F).load();await a.open('PO-120');const now=J(F.dump());
  for(const u of ['claude','uzaib','arfat']){b=await page(F,u).load();const R=[await b.call('trpMove','PO-120'),await b.call('trpMove','PO-120',{back:true,all:true}),await b.call('trpGive','PO-120','sew',true),await b.call('trpToBag','PO-120',id('HT01'),'labels'),await b.call('trpSaveList','PO-120',[T('HT01','Hangtag',1)])];await b.open('PO-120');eq([R.map(x=>x.ok),J(F.dump())===now],[[false,false,false,false,false],true],u+' looks: every save is refused and nothing is written');}

  s.section('Changed by hand: the same item twice');
  const approve=async x=>{ask('A',x);const m=page(F,'ammar');m.el('_rv-update-tpl').checked=false;await m.run("window.decideEditRequest('A')");};
  const nth=(c,n)=>F.req().snapshot.filter(l=>l.itemCode===c)[n].lineId,goLive=async c=>{F.edit('pos/PO-120',cut(c||{S:40,M:40,XL:18}));await page(F,'uzaib').call('trpAfterLive','PO-120');};
  const start=async(x,po)=>{F=W(x,po);a=await page(F).load();await a.open('PO-120');await a.call('trpMove','PO-120');},ht=()=>F.lines().filter(l=>l[0]==='HT01').map(l=>l.slice(1));
  for(const[how,x,want]of[['removed',{type:'remove'},[[98,100],[0,0]]],['given another amount',{type:'qty',newQty:10},[[98,100],[10,0]]]]){
    await start();await approve({type:'add',newItemCode:'HT01',newItemName:'Hangtag',newQty:7});await approve({...x,lineId:nth('HT01',1),currentItemCode:'HT01'});await goLive();
    eq([ht(),F.stock('HT01')],[want,400],'an added line of the same item, then '+how+': what is set aside of the first line is still there after the cut');}
  await start();await approve({type:'remove',lineId:id('HT01'),currentItemCode:'HT01'});await goLive();eq(ht(),[[0,100]],'a removed trim does not come back when the PO goes live; it only goes back to the shelf');
  await start();await approve({type:'swap',lineId:id('HT01'),currentItemCode:'HT01',newItemCode:'Z1',newItemName:'Short zip'});{const l=F.req().snapshot.find(l=>l.hand==='swap').lineId;a=await page(F).load();await a.call('trpMove','PO-120',{line:l});await approve({type:'swap',lineId:l,currentItemCode:'Z1',newItemCode:'Z2',newItemName:'Long zip'});}
  await goLive();eq([F.lines().filter(l=>!l[1]&&l[2]),F.req().snapshot.length],[[['Z1',0,100],['HT01',0,100]],6],'exchanged twice with trims set aside: both old ones wait to go back');

  s.section('An item kept by size, each size for itself');
  await start({},{qty:120,sizes:{S:40,M:40,XL:40}});eq(F.req().snapshot[1].issuedBySize,{S:40,M:40,XL:40},'size labels: from the boxes of the sizes');
  await goLive({S:40,M:42,XL:38});a=await page(F).load();eq([a.call('trpGap',F.req().snapshot[1]),a.list().prepare],[{more:2,over:2},['PO-120!:prepare']],'the same total and other sizes: not ready');
  eq(a.call('_trpStock',F.req().snapshot[1],a.call('trpPo','PO-120')).can,2,'the button says 2');await a.call('trpMove','PO-120');await a.call('trpMove','PO-120',{back:true});eq([F.req().snapshot[1].issuedBySize,F.stock('L1'),a.list().ready],[{S:40,M:42,XL:38},{S:60,M:58,XL:62},['PO-120:ready']],'2 M more and 2 XL back');
  a.ctx._bscBars=()=>[];a.ctx.window.printDocument=d=>{a.slip=d;};a.call('trpSlip','PO-120','sew');eq(a.slip.data.lines[1].by,'S: 40, M: 42, XL: 38','the bag slip has the amount of each size');
  F=W({'trim_templates/TT-GP001':{productCode:'GP001',items:[T('L1','Main label',0.333)]}},{sizes:{S:9,M:10,XL:8},qty:27});a=await page(F).load();await a.open('PO-120');await a.call('trpMove','PO-120');await goLive({S:5,M:3,XL:3});a=await page(F).load();
  await a.call('trpMove','PO-120',{back:true});eq([a.call('trpGap',F.req().snapshot[0]),a.list().ready,F.lines()[0]],[{more:0,over:0},['PO-120:ready'],['L1',4,4]],'parts of a piece: when every size is right, the line is settled, not 0.4 short');
  {const l={itemCode:'L1',required:37,issued:37.5,bySize:{S:19,M:18},issuedBySize:{S:19,M:18}};eq([a.call('trpGap',l),a.call('trpBackPlan',item('L1','x',{S:1,M:1}),l,PO())],[{more:0,over:0},0],'nor half a piece too many');}

  s.section('A trims list made later');
  F=W({'trim_templates/TT-GP001':{productCode:'X',items:[]}},cut({S:40,M:40,XL:20}));a=await page(F).load();await page(F,'ammar').call('trpMake',PO(cut({S:40,M:40,XL:20})),{items:[]});eq(F.lines(),[],'the request is empty');
  a=await page(F).load();eq(a.list().prepare,['PO-120!:list'],'no list: urgent');F.put('trim_templates/TT-GP001',TPL);await a.open('PO-120');eq([F.lines().map(l=>l[1]),a.list().prepare],[[100,100,80,20],['PO-120!:prepare']],'made in the Product Library on another device: opening the PO reads it and counts');
  F.edit('po_issue_requests/PIR-PO-120',{snapshot:[],trims:[]});F.store.delete('trim_templates/TT-GP001');a=await page(F).load();F.put('trim_templates/TT-GP001',TPL);await a.load();eq(a.list().prepare,['PO-120!:count'],'Refresh sees it too');
  await start();F.edit('pos/PO-120',{code:'GP777'});await page(F,'ammar').call('trpMake',F.store.get('pos/PO-120'),{items:[]});F.edit('pos/PO-120',cut({S:40,M:40,XL:20}));a=await page(F).load();{const r=a.call('trpList').prepare[0];eq([r.state,r.urgent,r.over,a.call('_trpSays',r)],['list',true,4,'Make the trims list, 4 items to put back'],'live, old trims set aside, and nothing listed: urgent, and it says what goes back');}
  await a.open('PO-120');ok(/Make the trims list/.test(r=a.call('_trpOne',a.call('trpPo','PO-120')))&&/Put back 100/.test(r),'its page has both',r);

  s.section('What another device did');
  F=W();a=await page(F).load();await a.open('PO-120');ask('H',{type:'qty',lineId:id('HT01'),currentItemCode:'HT01',newQty:120});await a.open('PO-120');ok(/waits for an approval/.test((await a.call('trpMove','PO-120',{line:id('HT01')})).error),'a new request to change a line: opening the PO reads it');
  F.edit('po_edit_requests/H',{status:'approved'});await a.open('PO-120');ok((await a.call('trpMove','PO-120',{line:id('HT01')})).ok,'approved there: the line is free again');
  F=W();a=await page(F).load();await a.open('PO-120');b=await page(F,'mustafa').load();await b.call('trpMove','PO-120');F.edit('pos/PO-120',{poStatus:'cancelled',cancelledAt:new Date().toISOString()});await a.load();eq(a.list().prepare,['PO-120:back'],'set aside and cancelled there: Refresh lists it to put back');
  F=W({'pos/PO-120':PO({poStatus:'complete'})});a=await page(F).load();F.edit('pos/PO-120',{poStatus:'reserved'});b=await page(F,'mustafa').load();await b.open('PO-120');await b.call('trpMove','PO-120');F.edit('pos/PO-120',{poStatus:'cancelled',cancelledAt:new Date().toISOString()});await a.load();eq(a.list().prepare,['PO-120:back'],'also a PO this page never had');
  a=page(F);a.run("window.__p=[];window.showPage=p=>window.__p.push(p)");await a.call('ponBellOpen','po-issue-detail','PIR-PO-120');eq([a.run('window.__p'),a.run('_issueViewingId')],[['po-issue-detail'],'PIR-PO-120'],'the cancel bell opens it');await a.open('PO-120');ok(/Put everything back/.test(a.call('_trpOne',a.call('trpPo','PO-120'))),'with its button');
  {const o={};for(let i=0;i<200;i++)o['pos/PO-'+(500+i)]=PO({id:'PO-'+(500+i),poStatus:'cancelled',cancelledAt:'2026-01-05T00:00:00.000Z'});await start(o);F.edit('pos/PO-120',{poStatus:'cancelled',cancelledAt:'2026-01-06T00:00:00.000Z'});a=page(F);let n=0;const g=a.ctx.getDocs;a.ctx.getDocs=async q=>{const x=await g(q);n+=x.docs.length;return x;};await a.load();eq([a.list().prepare,n],[['PO-120:back'],2],'201 cancelled POs, one still holds pieces: 2 records are read, that PO and its request');}
  await start();F.store.delete('store_items/HT01');F.edit('pos/PO-120',{poStatus:'cancelled'});a=await page(F).load();r=await a.call('trpMove','PO-120',{back:true,all:true});eq([r.ok,r.n,r.left,F.lines().map(l=>l[2])],[true,3,['HT01'],[100,0,0,0]],'one item is deleted from the Store: the others go back');
  ok(/3 items put back on the shelf\. HT01 is not in the Store any more/.test(a.call('_trpMoved',1)(r)),'and it is said');ok(!(await a.call('trpMove','PO-120',{back:true,all:true})).ok,'only that one is left: nothing is saved');
  F=W();a=await page(F).load();await a.open('PO-120');a.box.lose=1;await a.call('trpMove','PO-120',{line:id('HT01'),what:30});await a.open('PO-120');await a.call('trpMove','PO-120',{line:id('HT01'),back:true,what:30});r=await a.call('trpMove','PO-120',{line:id('HT01'),what:30});
  eq([r.ok,!!r.dup,F.stock('HT01'),ht()],[true,false,470,[[100,30]]],'a lost answer, then the page is read again, put back, and the same amount: it is a new press and takes 30');

  s.section('The screen');
  const one=x=>x.call('_trpOne',x.call('trpPo','PO-120')),row=x=>x.call('_trpRow',x.call('trpList').prepare[0]),red=h=>(h.match(/trp-tag bad/g)||[]).length;
  F=W();a=await page(F).load();ok(a.run('!!_trpScan'),'the scan box works with the scripts in the order of index.html');
  a.run("_trp.q='PO-999';document.getElementById('trp-scan').value='PO-999'");await a.run('trpFind()');eq([a.el('trp-scan').value,a.run('_trp.q'),a.run('_trp.msg.text')],['','','PO-999 was not found.'],'an unknown scan leaves the box empty for the next one, and is said');
  a.ctx.window.scrollY=700;await a.call('trpOpen','PO-120');eq(a.ctx.window.scrollY,0,'a PO opens at its top');a.run('_trpClose()');eq(a.ctx.window.scrollY,700,'Back goes to where the list was');
  F.put('pos/PO-121',PO({id:'PO-121'}));await a.load();a.run("_trp.open='PO-120';_trp.q='orbit'");await a.run('trpFind()');eq([a.run('_trp.open'),a.run('_trp.q'),a.run('_trp.msg.text')],[null,'orbit','2 POs fit "orbit". Press one, or type a longer name.'],'a name that several have, typed on the page of a PO: the list shows them');
  await start();F.edit('pos/PO-120',{poStatus:'cancelled'});a=await page(F).load();await a.call('trpMove','PO-120',{back:true,all:true});r=one(a);ok(/>Cancelled</.test(r)&&!/Draft/.test(r)&&/Cancelled, nothing left to do/.test(r)&&!/data-do="(set|give|add)"/.test(r),'cancelled and all back: it says so and offers nothing',r);
  F=W({'gatepasses/GP-9':{id:'GP-9',poId:'PO-120',ts:NOW,gpType:'garments',gpReason:'process',purpose:'Garment dye',dest:'Febknit',expectReturn:true,totalUnits:100}},Object.assign(cut({S:40,M:40,XL:20}),dye));a=await page(F).load();await a.open('PO-120');await a.call('trpMove','PO-120',{bag:'sew'});a=await page(F).load();
  ok(/Urgent: labels, sent to garment dye/.test(one(a).split('<section')[0]),'garment dye, the labels are urgent: said at the top of the page');
  b=await page(F,'claude').load();await b.open('PO-120');ok(!/data-do="(?!back|print)/.test(one(b)),'the look-only login has no button that changes');ok(/Ask to add a trim/.test(one(a)),'the Store has "Ask to add a trim"');
  await start({},cut({S:40,M:40,XL:20}));r=one(a);ok(/>Give to stitching</.test(r)&&!/changed by hand stayed/.test(r),'the button is "Give to stitching"');await a.call('trpGive','PO-120','sew',true);ok(/>Given to stitching</.test(one(a)),'and then it says "Given to stitching"');
  F=W();a=await page(F).load();await a.open('PO-120');await goLive();a=await page(F).load();ok(/Counted from the cut pieces\.</.test(one(a)),'counted again, nothing was changed by hand: that is not said');
  await start({'store_items/Z2':item('Z2','Long zip',0)},cut({S:40,M:40,XL:20},{priority:'urgent'}));eq(a.call('_trpSays',a.call('trpList').prepare[0]),'Buy 1 item','a line that is only short');eq(red(row(a)),1,'an urgent PO that is urgent for the Store too has one red tag');
  F=W({'store_items/Z2':item('Z2','Long zip',0)});a=await page(F).load();await a.open('PO-120');eq(a.call('_trpSays',a.call('trpList').prepare[0]),'3 items to set aside, buy 1 item','both');
  await start({},cut({S:40,M:40,XL:20},{stitch:[{id:'e1',what:'stop',lot:'sew',why:'trims',at:NOW,by:'waqas',day:'2026-12-31'}]}));ok(/Work goes on/.test(row(a))&&/When the trims are there, stitching presses/.test(one(a)),'stitching stopped: it says who ends that, and how');
  ok(/\.trp-no\{min-height:40px/.test(r=require('fs').readFileSync(require('path').join(__dirname,'../css/po-trims.css'),'utf8'))&&/\.trp-no\.small\{min-height:40px/.test(r),'PO links are 40 px high');
  F=W({'pos/PO-121':PO({id:'PO-121',code:'NOLIST'}),'pos/PO-122':PO(cut({S:40,M:40,XL:20},{id:'PO-122',code:'NOLIST'})),'pos/PO-90':PO({id:'PO-90',flow:undefined,poStatus:'active'}),'po_issue_requests/PIR-PO-90':Object.assign({},old,{id:'PIR-PO-90',poId:'PO-90'})});a=page(F);
  eq(a.call('_storePirRows').map(r=>r.poId),['PO-90'],'the dashboard, before the POs are read: the open requests');await a.load();eq(a.call('_storePirRows').map(r=>r.poId+': '+r.say),['PO-122: Urgent. Make the trims list','PO-121: Make the trims list','PO-120: Open it to count the trims','PO-90: 2 item(s) remaining'],'then urgent first, with the POs that have no list, and older POs last');

  s.section('What it reads');
  F=W();a=page(F);F.st.reads=[];await a.load();eq(F.st.reads.filter(x=>!/where/.test(x)),[],'never a whole collection');eq(F.st.reads.length,4,'four small reads: the open POs, those cancelled since the last look, the marks, their requests');F.st.reads=[];await a.run('trpLoad()');eq(F.st.reads,[],'and not again within a minute');
  eq([await a.call('trpNeed',['PO-120']),F.st.reads.length],[false,0],'a request that was read is not read again');
  return s;
};
