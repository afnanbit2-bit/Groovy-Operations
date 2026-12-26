/* js/po-new.js, the New PO screen, without a page: what comes in for a product, what stops a save, what warns, the fields a PO gets, the selling panel's words,
   the printed sheet's data; then the writers on an in-memory Firestore with optimistic transactions (tests/po-entry-fs.js): two presses, a lost answer, a
   change by two people, cutting that started, an approval that went away, and notices that fail. The page itself: tests/e2e/po-new.e2e.js. */
'use strict';
const fs=require('fs'),path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const {installMint}=require('./mint-helper');
const {makeFs,clone}=require('./po-entry-fs');
const J=JSON.stringify;
const AFNAN={uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner',canPO:true};
const ART={code:'GP001',name:'Orbit Tee',colour:'Black',active:true,images:['https://res.cloudinary.com/x/a.jpg','https://res.cloudinary.com/x/b.jpg'],fabricTypes:['Jersey 220'],work:{printing:'V1',dye:'V2'},sizes:['S','M','L','XXS'],
  sizeChart:{rows:[{m:'Chest',v:{S:'19',M:'20',L:'21',XXS:'17'}}]},approved:{by:'afnan',at:'2026-01-01T00:00:00.000Z'}};
function boot(o){
  o=o||{};const f=makeFs(),ls=o.ls||{},toasts=[],box={lose:0,badSet:null};
  const api=Object.assign({},f.api,{
    runTransaction:async(d,fn)=>{let r;await f.api.runTransaction(d,async tx=>{r=await fn(tx);});if(box.lose){box.lose--;throw Object.assign(new Error('the client is offline'),{code:'unavailable'});}return r;},
    setDoc:async(r,d,x)=>{if(box.badSet&&box.badSet.test(r.path))throw new Error('refused');return f.api.setDoc(r,d,x);}});
  const a=loadApp({files:['js/ph-core.js','js/por-core.js','js/po-flow.js','js/ph-write.js','js/pos.js','js/trims.js','js/store.js','js/product-library.js','js/product-library-edit.js','js/po-flow-create.js','js/stock-calc.js','js/stock-plan-data.js','js/po-work-core.js','js/po-new.js'],session:o.session||AFNAN,currentPage:'x',
    globals:Object.assign(api,{allPOs:[],allPasses:[],allItems:[{code:'L1',name:'Main label',balance:1000}],allPoIssueRequests:[],console:{log(){},error(){},warn(){},info(){}},printingDataLoaded:true,allRecipes:[],_lookupRate:()=>null,
      localStorage:{getItem:k=>k in ls?ls[k]:null,setItem(k,v){if(box.full)throw new Error('full');ls[k]=String(v);},removeItem(k){delete ls[k];}}})});
  installMint(a);
  a.run(/const STAGES=\[[\s\S]*?\n\];/.exec(fs.readFileSync(path.join(ROOT,'js/shared.js'),'utf8'))[0]+';const STAGE_KEYS=STAGES.map(s=>s.key);');
  a.run('poFlowIsPc=()=>true;loadData=async()=>{};');
  f.put('counters/main',{pos:120});f.put('articles/GP001',o.art||ART);
  a.ctx.__f=null;
  return Object.assign(a,{f,ls,box,F:x=>Object.assign({code:'GP001',name:'Orbit Tee',colour:'Black',imgs:ART.images,retired:false,approved:true,fabs:['Jersey 220'],fab:'Jersey 220',sizes:{on:['S','M','L'],other:['XXS'],known:true},work:{printing:'V1',dye:'V2'},workFrom:'library',
    chart:ART.sizeChart,trims:true,first:false,last:null,open:[],oldies:[]},x)});
}
const call=(a,fn,...x)=>{a.ctx.__x=x;return a.run(fn+'(...__x)');};
module.exports=async function(){
  const s=suite('po-new'),eq=(a,b,n)=>s.eq(n,J(a),J(b)),ok=(v,n,d)=>s.ok(n,!!v,d);
  let a=boot(),S,F;
  const form=x=>Object.assign(call(a,'ponPick',call(a,'ponBlank','try-1'),a.F()),{over:'no',total:'30',sizes:{S:'10',M:'10',L:'10'}},x);
  const chk=(x,f)=>call(a,'ponCheck',form(x),f===undefined?a.F():f).map(r=>r[0]+': '+r[1]);

  s.section('a product comes in');
  S=form();eq([S.fab,S.colour,S.work,S.none,S.reason],['Jersey 220','Black',{printing:true,dye:true},false,'restock'],'fabric, colour and extra work are filled in');
  eq(call(a,'ponPick',call(a,'ponBlank'),a.F({work:null})).none,false,'extra work not known: nothing is ticked, also not "No vendor"');
  eq(call(a,'ponPick',call(a,'ponBlank'),a.F({work:{}})).none,true,'the library says no extra work: "No vendor"');
  eq(call(a,'ponPick',call(a,'ponBlank'),a.F({first:true})).reason,'new_drop','the first PO of a product starts as a new drop');
  {const x=form();x.last='GH001';call(a,'ponPick',x,a.F());eq([x.total,x.sizes],['',{}],'another product clears the quantity');}
  eq(call(a,'ponSizesOf',['XXS','S','2XL','28']),{on:['S','2XL'],other:['XXS','28'],known:true},'only the sizes the cutting screen accepts');
  {const it=(p,w,x)=>Object.assign({code:'GP001',name:'Orbit Tee | Black',a:Object.assign({},ART,{colour:''}),mine:p,img:'',ret:false,colour:'',po:{},made:['S'],work:w,ok:{trims:false}},x),po=x=>Object.assign({id:'PO-9',flow:2,poStatus:'reserved',qty:5},x);
   const fx=(p,w,x)=>call(a,'ponFacts',it(p,w,x),{pos:true,now:1e12});
   eq([fx([],null).work,fx([],null).first,fx([],null).colour],[null,true,'Black'],'no answer anywhere is "not known"');
   eq([fx([po({jobCopies:{printing:true,washing:true}})],null).work,fx([po({jobCopies:{}})],null).work],[{printing:true,dye:true},{}],'the last PO answers; its washing copy is garment dye');
   eq(fx([po({jobCopies:{},embellishment:{required:true}})],null).work,null,'a last PO that needs a vendor but does not say which answers nothing');
   eq([fx([po({flow:undefined,ts:1e12-1e9}),po({flow:undefined,ts:1})],{}).oldies.length,fx([po()],{}).open.length],[1,1],'old style POs: only those with something in the last 30 days');
   eq(call(a,'ponFacts',it([],null),{pos:false,now:1}).first,null,'POs that did not load: not known, never "first"');}

  s.section('what stops a save');
  eq(chk(),[],'a full form is fine');
  eq(chk({},null),['prod: Pick a product from the list.'],'no product');
  eq(chk({},a.F({approved:false})),['prod: This product is not approved yet. Check its details and approve it.'],'not approved');
  eq([chk({},a.F({retired:true}))[0],chk({},a.F({imgs:[]}))[0],chk({},a.F({fab:''}))[0]].map(x=>/retired|picture|fabric type/.exec(x)[0]),['retired','picture','fabric type'],'retired, no picture, no fabric type');
  eq([chk({total:''}),chk({sizes:{S:'10'}}),chk({total:'20'})],[['qty: Enter the total quantity.'],['qty: Sizes add up to 10. Place 20 more to reach 30.'],['qty: Sizes add up to 30. Take off 10 to reach 20.']],'the sizes must add up');
  eq(chk({total:'1.5'}),['qty: Use whole numbers only.'],'whole numbers');eq(chk({sizes:{S:'-3',M:'33'}}),['qty: Use whole numbers only.'],'no minus');
  eq(chk({sizes:{S:'10',M:'10',XL:'10'}}),['qty: Size XL is not made for this product.'],'a size the product does not have');
  eq(chk({},a.F({sizes:{on:[],other:['28','30'],known:true}}))[0],'qty: This product comes only in 28, 30. The cutting screen takes XS to 2XL, so it cannot be on a PO.','a product with no size the cutting screen takes');
  const big={total:'151',sizes:{S:'151'}};
  eq([chk(big),chk(big,a.F({first:true})),chk(Object.assign({reason:'new_drop'},big)),chk(Object.assign({type:'sample'},big),a.F({first:true}))],
    [[],['qty: The first PO of a product stops at 150. Lower the total.'],['qty: A new drop stops at 150. Lower the total.'],[]],'above 150: only a first PO and a new drop stop, a sample does not');
  eq(chk({total:'150',sizes:{S:'150'},reason:'new_drop'}),[],'150 itself is fine');
  eq([chk({over:''}),chk({over:'',type:'sample'})],[['over: Choose Yes or No.'],[]],'overselling needs an answer, not on a sample');
  eq([chk({fab:' '}),chk({colour:''}),chk({work:{},none:false}),chk({work:{},none:true})],[['fab: Choose the fabric type.'],['col: Enter the fabric colour.'],['work: Tick the extra work, or "No vendor".'],[]],'fabric, colour, extra work');

  s.section('priority');
  {const x=form({prio:'high'});call(a,'ponSet',x,'over','yes');eq([x.prio,call(a,'ponLocked',x)],['urgent',true],'overselling is Urgent and locked');call(a,'ponSet',x,'over','no');eq(x.prio,'high','No gives the old choice back');
   call(a,'ponSet',x,'type','sample');eq([x.prio,x.over,call(a,'ponLocked',x)],['urgent','',true],'a sample is always Urgent');}

  s.section('warnings stop nothing');
  eq(call(a,'ponWarn',a.F({chart:null,trims:false,open:[{id:'PO-9',flow:2,poStatus:'reserved',qty:40}]})).map(x=>x[0]),['No size chart in the library. The sheet prints without measures.','No trims list in the library. The store is told to add it.','PO-9 is already open: a draft, 40 pieces.'],'no chart, no trims, another open PO');
  eq(call(a,'ponWarn',a.F({trims:null})),[],'trims that did not load are not called missing');

  s.section('the document');
  {const f=call(a,'ponFields',form({notes:' rush ',due:'2027-01-05'}),a.F(),{});
   eq(f,{name:'Orbit Tee',code:'GP001',qty:30,sizes:{XS:0,S:10,M:10,L:10,XL:0,'2XL':0},ratio:'0:1:1:1:0:0',fabric:'Jersey 220',colour:'Black',imgFront:ART.images[0],imgBack:ART.images[1],jobCopies:{embroidery:false,printing:true,washing:true},embellishment:{required:false},
     work:{printing:true,embroidery:false,dye:true},notes:'rush',poType:'production',reason:'restock',oversell:false,priority:'normal',dueDate:'2027-01-05',sampleRoll:'',sizeChart:{img:'',rows:[{m:'Chest',v:{S:'19',M:'20',L:'21'}}]},suggestion:null},'every field');
   const g=call(a,'ponFields',form({type:'sample',roll:'R-12',prio:'normal',over:'yes'}),a.F(),{sug:{qty:5,date:'x'}});eq([g.poType,g.reason,g.oversell,g.priority,g.sampleRoll,g.suggestion],['sample','',false,'urgent','R-12',null],'a sample: no reason, no overselling, no suggestion, Urgent');
   eq(call(a,'ponFields',form({roll:'R-12'}),a.F(),{}).sampleRoll,'','a roll never goes on a production PO');}
  {const w={printing:true},r=x=>Object.assign({_id:'R1',articleName:'Orbit',status:'draft'},x);
   eq([call(a,'ponEmb',{dye:true},a.F(),null,null),call(a,'ponEmb',w,a.F(),null,null).recipeStatus,call(a,'ponEmb',w,a.F(),r(),null).recipeStatus],[{required:false},'missing','draft'],'garment dye alone needs no print recipe');
   const l=call(a,'ponEmb',w,a.F(),r({status:'locked',printing:{processTypes:['dtf'],complexityTier:2,ratePerPiece:40}}),null);eq([l.recipeStatus,l.processType,l.complexityTier,l.ratePerPiece],['locked','dtf',2,40],'a locked recipe gives the job its rate');}

  s.section('the recipe book');
  {const D=864e5,t=Date.UTC(2026,5,1),p={id:'PO-7',flow:2,qty:50,sizes:{M:50},fabric:'Jersey',jobCopies:{washing:true},releasedAt:t,poStatus:'complete',currentStage:'completed',stages:{cutting:{doneAt:t+2*D},stitching:{doneAt:t+8*D},qc:{doneAt:t+9*D}}};
   const r=call(a,'ponRecipe',p);eq([r.days,r.slow,r.work],[9,['Stitching',6],'garment dye'],'days and the slowest step of a finished PO');
   const o=call(a,'ponRecipe',Object.assign({},p,{currentStage:'qc',poStatus:'in_production'}));eq([o.days,o.slow,o.qty],[null,null,50],'an open PO has none');}

  s.section('the selling panel');
  {const z=(n,q,l,m)=>({z:n,q,lasts:l,pace:1,make:m||0}),it=x=>Object.assign({make:40,sizes:[z('S',5,5,30),z('M',50,60,10)],days:{live:true,wait:0},making:{days:20,sure:true},stock:55,pace:1.25,p:{pos:0},onOrder:0,made:true,isPO:true},x);
   const R=(i,m)=>{const by=new Map(i?[['GP001',i]]:[]);return{st:'ok',plan:{by,missing:m||[],state:{stock:'2026-12-25'},today:'2026-12-26'}};},v=(i,m)=>call(a,'ponSell',R(i,m),'GP001',i===null?null:[{id:'PO-9',flow:2,poStatus:'reserved',qty:40},{id:'PO-8',flow:2,poStatus:'in_production',currentStage:'cutting',qty:9}]);
   let r=v(it());eq([r.cls,r.head,r.use.qty,r.use.sizes,r.rows[0]],['red','Size S ends in 5 days',40,{S:30,M:10},['S','5','5']],'a size that runs out first');
   eq(r.dl.map(x=>x[1]),['1.3 a day','55 pieces','None','40 pieces','20 days','40 pieces'],'pace, stock, on order, open drafts, making time, suggestion');
   r=v(it({pace:null,stock:null,p:{pos:null},sizes:[{z:'S',q:null,lasts:null,pace:null,make:0}]}));eq([r.dl.slice(0,3).map(x=>x[1]),r.rows[0]],[['Not known','Not known','Not known'],['S','?','?']],'what is not known is never 0');
   eq(!!v(it({ignored:true})).use,false,'no suggestion to use for an ignored product');
   eq(!!v(it({make:0})).use,false,'nothing to make: nothing to use');
   r=v(null,[{code:'GP001',why:'No season yet'}]);eq([r.head,r.say,r.link,!!r.use],['No selling numbers yet',['No season yet.','Set its season in the Product Library.'],true,false],'the reason when there are no numbers');
   r=call(a,'ponSell',{st:'fail',why:'x',again:true},'GP001');eq([r.head,r.say,r.again],['No selling numbers yet',['x'],true],'and when the load failed');}

  s.section('the sheet');
  {const po=Object.assign(call(a,'ponFields',form({roll:'R-12',due:'2027-01-05'}),a.F(),{}),{id:'PO-121',sheetVersion:3,fabrics:[{roll:'FB-1'}]}),d=call(a,'ponSheet',po,{now:Date.UTC(2026,11,26,21),by:'Afnan',bars:[1],state:'DRAFT'});
   eq([d.sizes,d.total,d.chart,d.work,d.due,d.version,d.printed,d.roll],[[['S',10],['M',10],['L',10]],30,[['Chest',['19','20','21']]],'Printing, Garment dye','05/01/2027',3,'27/12/2026',''],'the PO in the sheet, with the day in Pakistan');
   ok(!/FB-1|R-12/.test(J(d)),'never a roll');eq(call(a,'ponSheet',Object.assign({},po,{poType:'sample',sampleRoll:'R-12'}),{now:1,state:'DRAFT'}).roll,'R-12','except on a sample');}

  s.section('typed work on this device');
  {const ls={},b=boot({ls});b.run("_ponState();_ponS.notes='half';_ponS.dirty=true;_ponKeep()");const id=b.run('_ponS.tryId'),c=boot({ls});eq([c.run('_ponState().notes'),c.run('_ponS.tryId')],['half',id],'it is there after a refresh, with the same try');
   const d=boot({ls,session:Object.assign({},AFNAN,{u:'ammar',name:'Ammar'})});eq(d.run('_ponState().notes'),'','another person does not see it');
   c.run('_ponWipe()');eq(Object.keys(ls),[],'cleared');b.box.full=true;b.run('_ponKeep()');ok(b.run('_ponKeepBad'),'a full device is noticed');}

  s.section('saving');
  const make=(b,S,F)=>call(b,'ponCreate',S,F||b.F());
  {const b=boot();S=form();const [x,y]=await Promise.all([make(b,S),make(b,S)]);eq([x.ok,y.ok,y.code,b.f.keys('pos/').filter(k=>k.split('/').length===2)],[true,false,'busy',['pos/PO-121']],'pressed twice: one PO '+(x.error||''));
   const p=b.f.store.get('pos/PO-121');eq([p.poStatus,p.flow,p.sheetVersion,p.tryId,p.priority,p.createdBy,p.fabrics,p.currentStage===undefined,p.jobCopies.washing],['reserved',2,1,'try-1','normal','Afnan',[],true,true],'a flow:2 draft with the new fields');
   ok(b.f.keys('pos/PO-121/history/').length===1,'and its history row');
   ok(call(b,'ponOwns',p)&&call(b,'ponDraft',p),'New PO knows it as its own draft');ok(!call(b,'ponOwns',{id:'PO-1',flow:2}),'a PO of the old form stays with the old Edit PO');}
  {const b=boot();S=form();b.box.lose=1;let r=await make(b,S);eq([r.ok,S.tried],[false,['PO-121']],'the answer is lost');ok(/not known yet/.test(r.error),'and that is what it says',r.error);
   r=await make(b,S);eq([r.ok,r.again,r.id,b.f.store.get('counters/main').pos,b.f.keys('pos/').filter(k=>k.split('/').length===2).length],[true,true,'PO-121',121,1],'pressed again: the same PO is found, no second one');
   const c=boot();S=form();c.box.lose=1;await make(c,S);S.notes='late';r=await make(c,S);const p=c.f.store.get('pos/PO-121');eq([r.ok,r.id,p.notes,p.sheetVersion],[true,'PO-121','late',2],'what was typed after the lost answer is saved on it');
   const d=boot();S=form();d.f.st.failCommit='boom';r=await make(d,S);ok(!r.ok,'a save that failed');r=await make(d,S);eq([r.ok,r.id,!!r.again],[true,'PO-121',false],'is made on the next press, with no number lost');}
  {const b=boot({art:Object.assign({},ART,{approved:null})}),r=await make(b,form());eq([r.ok,r.code,b.f.store.get('counters/main').pos,b.f.keys('pos/').length],[false,'blocked',120,0],'not approved any more on the server: nothing is made');
   const c=boot();c.ctx.navigator={onLine:false};const q=await make(c,form());eq([q.ok,q.code,c.f.keys('pos/').length],[false,'offline',0],'no connection: nothing is made');}

  s.section('changing a draft');
  const saved=async x=>{const b=boot(),r=await make(b,form(x));b.E=v=>Object.assign(call(b,'ponFromPO',Object.assign({fbKey:r.id},b.f.store.get('pos/'+r.id))),v);b.edit=(E,F)=>call(b,'ponSaveEdit',E,F||b.F());b.po=()=>b.f.store.get('pos/PO-121');return b;};
  {const b=await saved({notes:'n',due:'2027-01-05'}),E=b.E();eq([E.edit,E.ver,E.total,E.sizes,E.over,E.work,E.notes,E.due],['PO-121',1,'30',{S:'10',M:'10',L:'10'},'no',{printing:true,dye:true},'n','2027-01-05'],'the draft comes back as it was');
   Object.assign(E,{total:'40',sizes:{S:'20',M:'10',L:'10'}});b.f.put('articles/GP001',Object.assign({},ART,{name:'Renamed'}));const r=await b.edit(E,b.F({name:'Renamed'})),p=b.po();
   eq([r.ok,p.qty,p.sizes.S,p.sheetVersion,p.editedBy,p.name,p.id,p.tryId,r.list],[true,40,20,2,'Afnan','Orbit Tee','PO-121','try-1',['quantity 30 to 40','S 10 to 20']],'version 2; a later library name does not reach the PO');
   ok(b.f.keys('pos/PO-121/history/').some(k=>b.f.store.get(k).type==='po_edited'),'with a history row');
   const again=await b.edit(b.E(),b.F());eq([again.ok,b.po().sheetVersion],[true,3],'and again');}
  {const b=await saved(),A=b.E({notes:'a'}),B=b.E({notes:'b'});await b.edit(A);const r=await b.edit(B);eq([r.ok,b.po().notes,b.po().sheetVersion],[false,'a',2],'somebody else saved first: refused');ok(/Someone else changed this PO first/.test(r.error),'and said');}
  for(const [n,x,re] of [['cutting started',{entryStartedAt:5},/Cutting has started, so the quantity is fixed/],['the PO was cancelled',{poStatus:'cancelled'},/cancelled/]]){
    const b=await saved();Object.assign(b.f.store.get('pos/PO-121'),x);const was=J(b.po()),r=await b.edit(b.E({notes:'x'}));eq([r.ok,J(b.po())===was],[false,true],n+': nothing changes');ok(re.test(r.error),'and it says so',r.error);}
  {const b=await saved(),E=b.E({notes:'x'});b.f.st.beforeCommit=()=>{const p=clone(b.po());p.entryStartedAt=9;b.f.put('pos/PO-121',p);};const r=await b.edit(E);ok(!r.ok&&/Cutting has started/.test(r.error)&&b.po().entryStartedAt===9,'cutting that starts in the same moment wins',r.error);}
  {const b=await saved(),E=b.E({notes:'x'});b.box.lose=1;let r=await b.edit(E);ok(!r.ok&&/not saved twice/.test(r.error),'a lost answer on a change',r.error);r=await b.edit(E);eq([r.ok,b.po().sheetVersion],[true,2],'pressed again: still version 2');}
  {const b=await saved(),r=await b.edit(b.E());eq([r.ok,r.list],[true,[]],'a change of nothing');b.ctx.session=Object.assign({},AFNAN,{u:'raees'});b.run("session.u='raees'");eq((await b.edit(b.E())).ok,false,'only the three change a PO');}

  s.section('who is told');
  const tell=async(b,po,F,ed)=>{const L=call(b,'ponTell',po,F||b.F(),ed),out=[];for(const j of L)try{await j[2]();out.push(j[0]);}catch(e){out.push(j[0]+' failed');b.why=e;}return out;};
  const bells=b=>b.f.keys('hrm_notifications/').map(k=>b.f.store.get(k)).map(n=>[n.forUser,n.title]);
  {const b=await saved();eq(await tell(b,b.po(),b.F({trims:false})),['Raees'],'a new draft: Raees');eq(bells(b),[['raees','PO-121: add the trims list']],'also with no trims list');
   await tell(b,b.po(),b.F({trims:false}));eq(bells(b).length,1,'told again: the same bell, not a second');}
  {const b=await saved({over:'yes',prio:'urgent'});b.f.put('trim_templates/T1',{productCode:'GP001',productName:'Orbit Tee',items:[{itemCode:'L1',itemName:'Main label',qtyPerPiece:1}]});b.f.put('store_items/L1',{code:'L1',name:'Main label',balance:1000});
   eq(await tell(b,b.po()),['Raees','Mustafa'],'overselling: Mustafa too '+(b.why&&b.why.stack||''));eq(bells(b),[['raees','Trim issue needed: PO-121'],['mustafa','Put PO-121 up early in TU']],'the words');
   const q=()=>b.f.store.get('po_issue_requests/PIR-PO-121');eq(q().snapshot[0].required,30,'the store request counts 30');
   const r=await b.edit(b.E({total:'40',sizes:{S:'20',M:'10',L:'10'}}));eq(await tell(b,r.po,null,r),['Raees','Mustafa'],'a change of quantity');eq(q().snapshot[0].required,40,'nothing was given out: counted again');
   const n=J(q());Object.assign(b.f.store.get('po_issue_requests/PIR-PO-121').snapshot[0],{issued:5});const r2=await b.edit(b.E({total:'50',sizes:{S:'30',M:'10',L:'10'}}));const was=J(q());await tell(b,r2.po,null,r2);
   eq(J(q())===was,true,'something was given out: the request stays');ok(bells(b).some(x=>/changed after trims were given out/.test(x[1])),'and a bell says what changed',J(bells(b)));
   const r3=await b.edit(b.E({notes:'only notes'}));eq(await tell(b,r3.po,null,r3),[],'a change that moves no pieces rings nobody');}
  {const b=await saved({over:'yes'});b.box.badSet=/hrm_notifications/;eq(await tell(b,b.po(),b.F({trims:false})),['Raees failed','Mustafa failed'],'a notice that fails is known');ok(b.po().qty===30&&b.po().poStatus==='reserved','and the PO is untouched');}

  s.section('source');
  {const src=fs.readFileSync(path.join(ROOT,'js/po-work-core.js'),'utf8')+fs.readFileSync(path.join(ROOT,'js/po-new.js'),'utf8'),css=fs.readFileSync(path.join(ROOT,'css/workbench.css'),'utf8');
   ok(!/\b(alert|confirm|prompt)\(/.test(src),'no browser dialogs');ok(!/wash(ed|ing)[^:k]/i.test((src.match(/>[^<>${}]*</g)||[]).join(' ')),'the words on the screen say garment dye');
   {const set=new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map(m=>m[1]).filter(v=>!/^--(wb-|n$|v$|zn$)/.test(v)));eq([...set],[],'it sets no variable of the app');}
   ok(!/blur\(/.test(css),'no blur');}
  return s;
};
