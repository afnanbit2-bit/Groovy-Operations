/* js/trims.js and how js/store.js uses it: what a PO needs when trims differ by size, taking it from the right box, saving a trim list.
   The golden part runs the store as it was before (tests/fixtures/store-before-trim-sizes.js) beside the store as it is now: with old templates,
   the request, the screens, the stock and the movements must be the same to the letter. */
'use strict';
const {loadApp,suite}=require('./harness');
const storeTx=require('./store-tx');
const J=JSON.stringify,clone=x=>JSON.parse(J(x));
const POS=(o)=>Object.assign({id:'PO-1',name:'Orbit Tee',code:'GP001',qty:100},o);

function app(o){
  o=o||{};
  const T=o.tpl||{},writes=[],tx=[],box={};
  const A=loadApp({files:['js/store-stock-core.js','js/trims.js','js/store.js','js/po-trims-core.js','js/po-trims-save.js',...(o.old?['tests/fixtures/store-before-trim-sizes.js']:[]),...(o.files||[])],session:o.session||{u:'afnan',name:'Afnan',role:'owner'},globals:{
    allItems:clone(o.items||[]),allTransactions:[],allTemplates:Object.entries(clone(T)).map(([k,v])=>Object.assign(v,{_id:k})),allRequests:[],allPOs:clone(o.pos||[]),allActivePOs:clone(o.pos||[]),allStoreCategories:[],allPoIssueRequests:clone(o.reqs||[]),allPoEditRequests:clone(o.edits||[]),allPoShortfalls:[],_issueViewingId:'PIR-PO-1',
    auth:{currentUser:{getIdToken:async()=>'tok'}},currentPage:'store',poAsk:async()=>true,confirm:m=>{box.asked=(box.asked||[]).concat(m);return box.no?false:true;},
    fetch:async(url,init)=>{const w=init&&init.method&&init.method!=='GET'&&init.method!=='POST';if(w)writes.push({m:init.method,url:decodeURIComponent(String(url).split('/documents/')[1]||'').split('?')[0],body:init.body?JSON.parse(init.body):null});
      if(!w&&/trim_templates/.test(url))return{ok:true,status:200,json:async()=>({documents:Object.entries(T).map(([k,v])=>({name:'x/'+k,fields:Object.fromEntries(Object.entries(v).map(([a,b])=>[a,A.ctx.fsVal(b)]))}))})};
      return{ok:true,status:200,statusText:'OK',json:async()=>({documents:[]}),text:async()=>''};},
    collection:(d,n)=>({n}),query:(c,w)=>({n:c.n,w}),where:(f,op,v)=>({f,v}),doc:(d,n,id)=>({n,id}),
    getDocs:async q=>({metadata:{},docs:Object.entries(T).filter(e=>e[1][q.w.f]===q.w.v).map(([id,d])=>({id,data:()=>d}))}),
    runTransaction:async(d,fn)=>{let tpl=0;try{await fn({get:async r=>{if(r.n==='trim_templates')tpl=1;throw 0;}});}catch(e){}
      if(!tpl)return storeTx(()=>A.ctx,(r,v)=>writes.push({m:'PATCH',url:r.n+'/'+r.id,body:{fields:A.ctx.toFsFields(v)}}))(d,fn);
      const w=[];await fn({get:async r=>({exists:()=>!!T[r.id],data:()=>clone(T[r.id])}),set:(r,v)=>w.push([r,v])});if(box.fail)throw new Error('net');w.forEach(([r,v])=>{T[r.id]=clone(v);tx.push(r.n+'/'+r.id);});}}});
  A.run('trpNeed=async()=>false');   // this page's lists are the database
  if(o.old)A.ctx.getBalance=A.ctx.gvdBalance;   // the frozen fixture (store before trim sizes) calls the old name; same numbers as js/gvd-core.js gvdBalance
  return Object.assign(A,{T,writes,tx,box,doc1:re=>{const w=writes.filter(x=>re.test(x.url)).pop();return w&&w.body?A.ctx.fromFsDoc({fields:w.body.fields}):null;}});
}

module.exports=async function(){
  const s=suite('trims'),ok=(c,m)=>s.ok(m,c),eq=(a,b,m)=>s.eq(m,J(a),J(b));
  let A=app();
  const need=(items,po)=>{A.ctx.__a=[items,po];return A.run('trimNeed(...__a)');},short=r=>r.lines.map(l=>[l.itemCode,l.required,l.bySize||0]);
  const label=o=>Object.assign({itemCode:'L1',itemName:'Main label',qtyPerPiece:1,pricePerUnit:5},o);

  s.section('What a PO needs');
  eq(short(need([label({qtyPerPiece:0.3}),{itemCode:'T',itemName:'Thread',qtyPerUnit:2}],{qty:'11'})),[['L1',4,0],['T',22,0]],'lines without sizes: amount x quantity, rounded up');
  eq(short(need([label({bySize:{XL:{itemCode:'L2',itemName:'Large label',qtyPerPiece:1}}})],POS({sizes:{S:20,M:40,L:28,XL:12}}))),[['L1',88,{S:20,M:40,L:28}],['L2',12,{XL:12}]],'another item for XL: two lines, each with its sizes');
  eq(short(need([label({bySize:{XL:{itemCode:'L1',itemName:'Main label',qtyPerPiece:2}}})],POS({sizes:{M:88,XL:12}}))),[['L1',112,{M:88,XL:24}]],'another amount for XL');
  eq(short(need([label({bySize:{'2XL':{itemCode:'L2',itemName:'x',qtyPerPiece:1}}})],POS({sizes:{M:90,XXL:10}}))),[['L1',90,{M:90}],['L2',10,{'2XL':10}]],'XXL on a PO is 2XL');
  eq(short(need([label({bySize:{XL:{itemCode:'L1',qtyPerPiece:0}}})],POS({sizes:{M:90,XL:10}}))),[['L1',90,{M:90}]],'0 for a size: that size does not use it');
  eq(short(need([label({bySize:{XL:{itemCode:'L2',itemName:'x',qtyPerPiece:1}}})],POS({sizes:{M:50,XL:50},cutQty:{M:47,XL:49}}))),[['L1',47,{M:47}],['L2',49,{XL:49}]],'once it is cut, the cut pieces count');
  eq(short(need([label({bySize:{XL:{itemCode:'L2',itemName:'x',qtyPerPiece:1}}})],POS({sizes:{M:50,XL:50},cutQty:{M:0}}))),[['L1',50,{M:50}],['L2',50,{XL:50}]],'an empty cut is not a cut');
  eq(short(need([label({bySize:{XL:{itemCode:'Z',itemName:'x',qtyPerPiece:1}}}),{itemCode:'Q',itemName:'q',qtyPerPiece:1,bySize:{XL:{itemCode:'Z',itemName:'x',qtyPerPiece:0.25}}}],POS({qty:11,sizes:{M:4,XL:7}}))),[['L1',4,{M:4}],['Z',9,{XL:8.75}],['Q',4,{M:4}]],'one item from two lines is added up and rounded once');
  eq(short(need([label({qtyPerPiece:0.1,bySize:{M:{itemCode:'L1',qtyPerPiece:0.2}}})],POS({qty:30,sizes:{S:10,M:10,L:10}}))),[['L1',4,{S:1,M:2,L:1}]],'0.1 and 0.2 do not leave a hair over');

  s.section('Sizes that do not add up are said, not guessed');
  const by=[label({bySize:{XL:{itemCode:'L2',itemName:'x',qtyPerPiece:1}}})];
  let r=need(by,POS({}));eq(short(r),[['L1',100,{'':100}]],'no sizes: every piece is counted with the usual item');ok(/has no sizes/.test(r.note),'and it says so');
  r=need(by,POS({sizes:{M:60,XL:20}}));eq(short(r),[['L1',80,{'':20,M:60}],['L2',20,{XL:20}]].map(x=>x[0]==='L1'?['L1',80,{M:60,'':20}]:x),'20 pieces without a size stay with the usual item');ok(/add up to 80, not 100/.test(r.note),'and it says so');
  r=need(by,POS({sizes:{M:60,XL:60}}));eq(r.lines.map(l=>l.required),[60,60],'more sizes than the quantity: the sizes count');ok(/add up to 120, not 100/.test(r.note),'and it says so');
  eq([need(by,POS({sizes:{M:50,XL:50}})).note,need([label()],POS({sizes:{M:1}})).note],['',''],'no words when all is right, or when no trim differs by size');
  eq([A.run("trimSizesText({XL:12,'':3,S:1,ONE:4,M:40})"),A.run('trimCost')([label({bySize:{XL:{itemCode:'L2',qtyPerPiece:2,pricePerUnit:6}}})])],['S: 1, M: 40, XL: 12, ONE: 4, no size: 3','5.00 to 12.00'],'in words, smallest size first; the cost goes from the lowest to the highest');

  s.section('Taking it from the right box');
  const take=(item,line)=>{A.ctx.__a=[item,line];return A.run('trimTake(...__a)');},it=z=>({code:'L1',sizeSpecific:true,sizes:z});
  eq(take(it({M:100,XL:5,L:900}),{bySize:{M:40,XL:12}}),{sizes:{M:60,XL:0,L:900},take:{M:40,XL:5},qty:45,full:false},'a short size stays short; the other boxes are not touched');
  eq(take(it({XXL:9}),{bySize:{'2XL':4}}).sizes,{XXL:5},'an item that says XXL gives 2XL');
  eq(take(it({M:10,XL:9}),{bySize:{M:4,XL:9},issuedBySize:{M:4,XL:2}}).take,{XL:7},'what was given before is not given twice');
  eq([take(it({regular:9}),{bySize:{M:4}}),take({code:'x',balance:9},{bySize:{M:4}}),take(it({M:9}),{})],[null,null,null],'an item with other boxes, or none, is taken as before');

  s.section('Golden: old templates give the same as before');
  {
    let seed=7;const rnd=n=>{seed=(seed*1103515245+12345)%2147483648;return seed%n;},pick=a=>a[rnd(a.length)];let same=0,reqs=0,cases=0,diff='';
    for(let k=0;k<400;k++){
      const items=['A1','B-2','C 3','D4','E5'].map((c,i)=>i===4&&k%3?null:rnd(2)?{code:c,name:'Item '+c,unit:pick(['pcs','m','']),sizeSpecific:true,sizes:pick([{S:rnd(90),M:rnd(90),L:rnd(90),XL:rnd(90)},{XXL:rnd(200),M:rnd(50)},{regular:rnd(300)},{}])}:{code:c,name:'Item '+c,unit:'pcs',sizeSpecific:false,balance:pick([0,rnd(50),rnd(5000)])}).filter(Boolean);
      const tpl={_id:'t',productCode:'GP001',productName:pick(['Orbit','']),productType:'Tee',items:['A1','B-2','C 3','D4','E5','A1'].slice(0,1+rnd(6)).map(c=>Object.assign({itemCode:c},rnd(5)&&{itemName:'n '+c},pick([{qtyPerPiece:1+rnd(4)},{qtyPerPiece:pick([0.25,0.1,1.5])},{qtyPerUnit:2},{},{qtyPerPiece:0},{qtyPerPiece:2,bySize:{}}]),rnd(3)&&{pricePerUnit:rnd(40)}))};
      const po=POS(Object.assign({qty:pick([rnd(500),String(rnd(500)),0,'',undefined,33])},pick([{},{sizes:{S:rnd(40),M:rnd(40),XXL:rnd(9)}},{sizes:{S:3},cutQty:{S:rnd(40),L:rnd(40)}},{cutQty:{}}])));
      const run=async old=>{
        const X=app({old,items,pos:[po]});X.ctx.Date=class extends Date{constructor(...a){super(...(a.length?a:[1.8e12]));}static now(){return 1.8e12;}};X.run('_lineId=(()=>{let n=0;return()=>"L"+(++n);})()');
        X.ctx.__a=[po,tpl];X.run('_poIssueData={po:__a[0],tpl:__a[1]};renderPoIssueBody(...__a)');const screen=X.el('iss-po-body').innerHTML;
        const enough=k%2===0&&!/disabled/.test(screen)&&new Set(tpl.items.map(l=>l.itemCode)).size===tpl.items.length;   // too few: the new code refuses, the old one took what there was and logged more
        tpl.items.forEach(l=>{X.el('iss-chk-'+l.itemCode.replace(/[^a-zA-Z0-9]/g,'_')).checked=enough;});
        if(enough)await X.run('submitPoIssue()');
        X.run('_poIssueData=null');
        const toasts=X.state.toasts.slice();
        await X.run(old?'_createPoIssueRequest(...__a)':'trpMake(...__a)');
        await X.run(old?"window.submitPoBatchIssue('PIR-PO-1')":"trpMove('PO-1')");
        // the fields that came with "Trims for POs" are left out, and what the old request did not keep (the boxes of a line without sizes; shortfall is counted by both)
        const took=X.ctx.allPoIssueRequests.flatMap(q=>q.snapshot).some(l=>l.issued>0);   // nothing on the shelf at all: the old press still wrote "short" notes and "partial", now it saves nothing
        const req=X.ctx.allPoIssueRequests.map(q=>({...q,...(took?{}:{status:''}),trims:0,sig:0,bags:0,note:0,poQty:0,snapshot:q.snapshot.map(({k,bag,took,...l})=>l)}));
        // movements have ids made from chance: compare what is in them. The new code saves an item once per issue and all together, so the
        // stock is compared as it ends, and the order of the writes and of the fields is not looked at.
        const flat=x=>Array.isArray(x)?x.map(flat):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).filter(f=>f!=='_id').sort().map(f=>[f,flat(x[f])])):x;
        return{screen,writes:X.writes.filter(w=>!/^(store_items|po_issue_requests)/.test(w.url)&&(took||!/^po_shortfalls/.test(w.url))).map(w=>J([w.m,w.url.replace(/(store_transactions|po_shortfalls|notifications|hrm_notifications)\/.*/,'$1'),flat(w.body)])).sort(),items:flat(X.ctx.allItems),req:flat(req),toasts};
      };
      const a=await run(true),b=await run(false);cases++;reqs+=a.writes.length;
      if(J(a)===J(b))same++;else if(!diff){const f=Object.keys(a).find(x=>J(a[x])!==J(b[x]));diff=`case ${k} ${f}: ${(()=>{const x=J(a[f]),y=J(b[f]);let i=0;while(x[i]===y[i])i++;return x.slice(Math.max(0,i-150),i+150)+' / '+y.slice(Math.max(0,i-40),i+900);})()}`;}
    }
    s.ok('400 random templates, POs and stocks: the stock, the movements, the screens and the messages are the same',same===cases,diff);
    ok(reqs>1000,'and the cases really wrote ('+reqs+' writes)');
  }

  s.section('A PO with trims by size, through the Store');
  const L={items:[{code:'L1',name:'Main label',unit:'pcs',sizeSpecific:true,sizes:{S:0,M:500,L:500,XL:5}},{code:'Z1',name:'Short zip',unit:'pcs',sizeSpecific:false,balance:500},{code:'Z2',name:'Long zip',unit:'pcs',sizeSpecific:false,balance:500}]};
  const TPL={productCode:'GP001',productName:'Orbit Tee',items:[{itemCode:'L1',itemName:'Main label',qtyPerPiece:1,pricePerUnit:5,bySize:{XL:{itemCode:'L1',itemName:'Main label',qtyPerPiece:2,pricePerUnit:5}}},{itemCode:'Z1',itemName:'Short zip',qtyPerPiece:1,pricePerUnit:9,bySize:{XL:{itemCode:'Z2',itemName:'Long zip',qtyPerPiece:1,pricePerUnit:11}}}]};
  const po=POS({qty:50,sizes:{M:40,XL:10}});
  A=app({items:L.items,pos:[po]});A.ctx.__a=[po,Object.assign({_id:'t'},TPL)];await A.run('trpMake(...__a)');let q=A.ctx.allPoIssueRequests[0];
  eq(q.snapshot.map(l=>[l.itemCode,l.required,l.bySize,l.shortfall]),[['L1',60,{M:40,XL:20},15],['Z1',40,{M:40},0],['Z2',10,{XL:10},0]],'the request keeps how much is for which size, and what is short of a size');
  ok(!('note' in q),'no note when the sizes add up');
  let h='';await A.run("trpMove('PO-1')");q=A.ctx.allPoIssueRequests[0];
  eq([A.ctx.allItems.map(i=>i.sizes||i.balance),q.snapshot.map(l=>[l.issued,l.issuedBySize||0]),q.status],[[{S:0,M:460,L:500,XL:0},460,490],[[45,{M:40,XL:5}],[40,0],[10,0]],q.status],'each size from its own box, never from L');
  A.ctx.allItems.find(i=>i.code==='L1').sizes.XL=100;await A.run("trpMove('PO-1')");q=A.ctx.allPoIssueRequests[0];
  eq([A.ctx.allItems[0].sizes,q.snapshot[0].issued,q.snapshot[0].issuedBySize],[{S:0,M:460,L:500,XL:85},60,{M:40,XL:20}],'the rest later, only the size that was short');
  A=app({items:L.items});A.ctx.__a=[POS({qty:50}),Object.assign({_id:'t'},TPL)];await A.run('trpMake(...__a)');ok(/has no sizes/.test(A.ctx.allPoIssueRequests[0].note),'a PO with no sizes: the request says how it was counted');
  A=app({items:L.items});A.ctx.__a=[po,TPL];A.run('_poIssueData={po:__a[0],tpl:__a[1]};renderPoIssueBody(...__a)');h=A.el('iss-po-body').innerHTML;
  ok(/id="iss-chk-z-L1"  disabled/.test(h)&&/Need: 40 pcs \(M: 40\)/.test(h),'Issue Stock: too few XL labels, so that line cannot be ticked');
  A.el('iss-chk-z-Z1').checked=A.el('iss-chk-z-Z2').checked=true;await A.run('submitPoIssue()');eq(A.ctx.allItems.map(i=>i.balance||0),[0,460,490],'the ticked ones are issued');

  s.section('Issue against PO: a later change of the trims does not reach a PO');
  const T3=Object.assign({_id:'t'},TPL,{items:[label({itemCode:'Z1',itemName:'Short zip',qtyPerPiece:5})],log:[{at:'2026-03-01T00:00:00.000Z',by:'raees',f:'trims',from:'2 Short zip',to:'5 Short zip'}]}),iss=async(o,fs)=>{const X=app({items:L.items});X.ctx.allTemplates=[o.tpl||T3];X.ctx.__q=async(c)=>c==='pos'?[o.po]:o.req?[o.req]:[];X.run('fsQueryWhere=(...a)=>__q(...a)');await X.run("onIssPoInput('PO-1')");return X;};
  const early=Object.assign({},po,{ts:Date.parse('2026-02-01')}),R3={id:'PIR-PO-1',poId:'PO-1',status:'pending',snapshot:[{lineId:'a',itemCode:'Z1',itemName:'Short zip',required:100,issued:0}]};
  A=await iss({po:early,req:R3});h=A.el('iss-po-body').innerHTML;ok(/Need: 100 /.test(h)&&!/250/.test(h)&&!/Confirm issue/.test(h)&&/openPoIssueDetail\('PIR-PO-1'\)/.test(h),'the PO has a request: its amounts, and it is issued there');
  eq([A.run('_poIssueData'),A.ctx.allPoIssueRequests.map(r=>r.id)],[null,['PIR-PO-1']],'nothing can be given out beside the request');
  A=await iss({po:early,req:Object.assign({},R3,{snapshot:[Object.assign({},R3.snapshot[0],{issued:100})]})});ok(/already issued/.test(A.el('iss-po-body').innerHTML),'all issued: it says so');
  A=await iss({po:early});h=A.el('iss-po-body').innerHTML;ok(/it was then: 2 Short zip/.test(h)&&!/ checked/.test(h)&&/Need: 250/.test(h),'no request, trims changed since: it says what they were and ticks nothing');
  A=await iss({po:Object.assign({},po,{ts:Date.parse('2026-04-01')})});h=A.el('iss-po-body').innerHTML;ok(!/changed after/.test(h)&&/ checked/.test(h),'a PO made after the change is as before');
  A=await iss({po:early,tpl:Object.assign({},T3,{log:[{at:'2026-03-01T00:00:00.000Z',f:'trims',from:'5 Short zip at Rs 9',to:'5 Short zip at Rs 10'}]})});ok(!/changed after/.test(A.el('iss-po-body').innerHTML),'a new price alone is no change of what is needed');

  s.section('Saving a list');
  const T0=()=>({t9:{productCode:'GP001',productName:'Orbit Tee',items:[label()],keepMe:'yes',createdBy:'Raees'}});
  A=app({tpl:T0()});await A.run("trimTplWrite('t9',was=>[[...was.items,{itemCode:'Z',itemName:'Zip',qtyPerPiece:2,pricePerUnit:3}]])");
  eq([A.T.t9.keepMe,A.T.t9.createdBy,A.T.t9.items.length,A.T.t9.log.map(l=>[l.by,l.f,l.from,l.to]),A.ctx.allTemplates[0].items.length],['yes','Raees',2,[['afnan','trims','1 Main label','1 Main label, 2 Zip']],2],'other fields stay, the change is noted, and the Store has it at once');
  await A.run("trimTplWrite('t9',was=>[was.items.map(i=>({...i,pricePerUnit:i.pricePerUnit+1}))])");eq(A.T.t9.log[1].to,'1 Main label at Rs 6, 2 Zip at Rs 4','a new price is said with the prices');
  eq(A.run("[trimTplId('GP 1/2'),trimKey([{a:1,b:2}])===trimKey([{b:2,a:1}])]"),['TT-GP_1_2',true],'a fixed id; the order of the keys is no change');

  s.section("The Store's form");
  const row=(code,name,qty,price)=>({querySelector:x=>({'.tpl-item-code':{value:code},'.tpl-item-name':{value:name}})[x]||(/price/.test(x)?{value:String(price),style:{}}:/qty/.test(x)?{value:String(qty)}:null)});
  const form=async(X,rows,o)=>{X.ctx.__r=rows;X.ctx.document.querySelectorAll=()=>X.ctx.__r;X.run(`_tplProdCode=${J(o.code||'GP001')};_tplProdName=${J(o.name||'Orbit Tee')};_tplEditId=${J(o.id||null)}`);X.box.asked=[];await X.run('submitTemplate()');return X.state.toasts.slice(-1)[0];};
  const same='js/product-library.js',sized=()=>({t9:Object.assign(T0().t9,{items:[label({extra:1}),{itemCode:'Z1',itemName:'Short zip',qtyPerPiece:1,pricePerUnit:9,bySize:{XL:{itemCode:'Z2',itemName:'Long zip',qtyPerPiece:1,pricePerUnit:11}}}],log:[{at:'2026-01-01',by:'raees',f:'trims',from:'empty',to:'x'}]})});
  const lib={files:['js/ph-core.js','js/por-core.js',same]};
  A=app(Object.assign({tpl:sized()},lib));await form(A,[row('L1','Main label',3,5)],{id:'t9'});
  eq([A.T.t9.items.map(i=>[i.itemCode,i.qtyPerPiece,!!i.bySize,i.extra||0]),A.T.t9.log.length,A.T.t9.keepMe],[[['L1',3,false,1],['Z1',1,true,0]],2,'yes'],'an edit keeps the lines by size, the list of changes and every other field');
  A=app(Object.assign({tpl:sized()},lib));await form(A,[row('L1','Main label',4,5)],{});eq([Object.keys(A.T),A.T.t9.items.length,A.T.t9.log.length,A.writes.filter(w=>w.m==='DELETE').length],[['t9'],2,2,0],'"Replace" changes it in place and deletes nothing');
  A=app(Object.assign({tpl:sized()},lib));let m=await form(A,[row('L1','Main label',4,5)],{name:'Diesel Ice Shirt'});ok(!A.tx.length&&/are for .?"Orbit Tee"/.test(J(m).replace(/\\/g,'')),'a list of another product is never replaced');
  A=app(Object.assign({tpl:sized()},lib));await form(A,[row('Z1','Short zip',4,5)],{id:'t9'});eq(A.tx,[],'an item that is there by size cannot be added a second time');
  A=app(Object.assign({tpl:sized()},lib));A.T.t9.items[0].qtyPerPiece=7;m=await form(A,[row('L1','Main label',4,5)],{id:'t9'});ok(!A.tx.length&&/meanwhile/.test(J(m)),'someone changed it meanwhile: said, nothing saved');
  A=app(Object.assign({tpl:{}},lib));await form(A,[row('L1','Main label',4,5)],{});eq([Object.keys(A.T),A.T['TT-GP001'].createdBy],[['TT-GP001'],'Afnan'],'a new one gets the fixed id');

  s.section('Another code for a store item, and approved edits');
  A=app({tpl:sized(),items:[{code:'Z2',name:'Long zip'}]});eq(await (A.run('_storeEnsureTransactions=async()=>true'),A).run("_renameStoreItemCode('Z2','ZL',x=>x)").then(x=>[x.tplCount,x.tplBad]),[1,[]],'a rename reaches the trims');eq([A.T.t9.items[1].bySize.XL.itemCode,A.T.t9.items[1].itemCode],['ZL','Z1'],'also inside a size');
  A=app({tpl:sized(),items:[{code:'Z2',name:'x'}]});A.box.fail=1;eq((await (A.run('_storeEnsureTransactions=async()=>true'),A).run("_renameStoreItemCode('Z2','ZL',x=>x)")).tplBad,['GP001'],'a list that could not be changed is named');
  const swap=x=>A.run(`_trimSwap(${J(sized().t9.items[1])},${J(x)},'NEW','New one')`);eq([swap('Z1').itemCode,swap('Z1').bySize.XL.itemCode,swap('z2').bySize.XL.itemName],['NEW','Z2','New one'],'an exchange changes only the item that was named');
  const decide=async(type,item,x)=>{
    const X=app({tpl:sized(),reqs:[{id:'R1',poId:'PO-1',poQty:100,templateId:'t9',snapshot:[{lineId:'a',itemCode:'L1',required:100,issued:0},{lineId:'b',itemCode:'Z2',required:12,issued:0,bySize:{XL:12}}]}],edits:[{_id:'E1',issueRequestId:'R1',type,lineId:item==='L1'?'a':'b',currentItemCode:item,...x}]});
    X.el('_rv-update-tpl').checked=true;await X.run("window.decideEditRequest('E1')");return X;};
  A=await decide('qty','L1',{newQty:200});eq([A.T.t9.items[0].qtyPerPiece,A.T.t9.items[1].bySize.XL.itemCode,A.T.t9.keepMe,A.T.t9.log.length],[2,'Z2','yes',2],'an approved amount on an ordinary line changes the trims as before, and is noted');
  A=await decide('swap','Z2',{newItemCode:'Z3',newItemName:'Metal zip'});eq([A.T.t9.items[1].itemCode,A.T.t9.items[1].bySize.XL.itemCode],['Z1','Z3'],'an exchange of an item used for one size changes that size only');
  A=await decide('qty','Z2',{newQty:20});eq([A.tx,A.ctx.allPoIssueRequests[0].snapshot[1]],[[],{lineId:'b',itemCode:'Z2',required:20,issued:0,hand:'qty'}],'a new total on a by-size line changes this request, not the product');ok(/differ by size/.test(J(A.state.toasts)),'and it says so');
  A=await decide('remove','Z2',{});eq([A.tx.length,A.ctx.allPoIssueRequests[0].snapshot.map(l=>[l.required,l.hand||'']),A.T.t9.items.length],[0,[[100,''],[0,'remove']],2],'the same for removing one: the line stays as 0, so a new count does not bring it back');
  return s;
};
