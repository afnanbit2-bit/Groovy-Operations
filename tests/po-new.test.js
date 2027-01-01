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
/* The browser's locks: one book for all tabs that share a storage (ls). A tab that closes gives its own back. */
const BOOK=new WeakMap();
function locksOf(ls,tab){
  const held=BOOK.get(ls)||BOOK.set(ls,new Map()).get(ls);
  return{request:(k,opt,cb)=>{if(held.has(k))return Promise.resolve(cb(null));held.set(k,tab);return Promise.resolve(cb({name:k})).then(()=>{if(held.get(k)===tab)held.delete(k);});},close(){[...held].forEach(([k,t])=>{if(t===tab)held.delete(k);});}};
}
function boot(o){
  o=o||{};const f=makeFs(),ls=o.ls||{},ss=o.ss||{},toasts=[],box={lose:0,badSet:null};
  const api=Object.assign({},f.api,{
    runTransaction:async(d,fn)=>{let r;await f.api.runTransaction(d,async tx=>{r=await fn(tx);});if(box.lose){box.lose--;throw Object.assign(new Error('the client is offline'),{code:'unavailable'});}return r;},
    setDoc:async(r,d,x)=>{if(box.badSet&&box.badSet.test(r.path))throw new Error('refused');return f.api.setDoc(r,d,x);}});
  const a=loadApp({files:['js/ph-core.js','js/por-core.js','js/po-flow.js','js/ph-write.js','js/pos.js','js/trims.js','js/store-stock-core.js','js/store.js','js/product-library.js','js/product-library-edit.js','js/product-library-new.js','js/product-library-fill.js','js/po-print.js','js/po-flow-create.js','js/stock-calc.js','js/stock-plan-data.js','js/po-work-core.js','js/po-new.js','js/po-suggest.js'],session:o.session||AFNAN,currentPage:'x',
    globals:Object.assign(api,{allPOs:[],allPasses:[],allItems:[{code:'L1',name:'Main label',balance:1000}],allPoIssueRequests:[],console:{log(){},error(){},warn(){},info(){}},printingDataLoaded:true,allRecipes:[],_lookupRate:()=>null,showToast:t=>toasts.push(t),navigator:o.nolocks?{onLine:true}:{onLine:true,locks:locksOf(ls,toasts)},sessionStorage:{getItem:k=>k in ss?ss[k]:null,setItem(k,v){ss[k]=String(v);},removeItem(k){delete ss[k];}},
     
      localStorage:{get length(){return Object.keys(ls).length;},key:i=>Object.keys(ls)[i],getItem:k=>k in ls?ls[k]:null,setItem(k,v){if(box.full)throw new Error('full');ls[k]=String(v);},removeItem(k){delete ls[k];}}})});
  installMint(a);
  a.run(/const STAGES=\[[\s\S]*?\n\];/.exec(fs.readFileSync(path.join(ROOT,'js/shared.js'),'utf8'))[0]+';const STAGE_KEYS=STAGES.map(s=>s.key);');
  a.run('poFlowIsPc=()=>true;loadData=async()=>{};');
  f.put('counters/main',{pos:120});f.put('articles/GP001',o.art||ART);
  a.ctx.__f=null;
  return Object.assign(a,{f,ls,ss,box,toasts,close(){a.ctx.navigator.locks.close();},mine:()=>a.run('_ponMine()'),F:x=>Object.assign({code:'GP001',name:'Orbit Tee',colour:'Black',imgs:ART.images,retired:false,raw:ART,made:ART.sizes,miss:[],gaps:[],po:{},id:'GP001',fabs:['Jersey 220'],fab:'Jersey 220',sizes:{on:['S','M','L'],other:['XXS'],known:true},work:{printing:'V1',dye:'V2'},workFrom:'library',
    chart:ART.sizeChart,trims:true,first:false,last:null,open:[],others:[],oldies:[]},x)});
}
const call=(a,fn,...x)=>{a.ctx.__x=x;return a.run(fn+'(...__x)');};
module.exports=async function(){
  const s=suite('po-new'),eq=(a,b,n)=>s.eq(n,J(a),J(b)),ok=(v,n,d)=>s.ok(n,!!v,d);
  let a=boot(),S,F;
  const re=(S,z)=>Object.assign(S,call(a,'ponLoose',Object.assign(clone(S),{ratio:{},layers:'',sizes:z})));   // these pieces, laid in a ratio
  const form=x=>{const S=Object.assign(call(a,'ponPick',call(a,'ponBlank','try-1'),a.F()),{over:'no',colour:'Black'},x);return x&&(x.ratio||'layers' in x||'typed' in x)?S:re(S,x&&x.sizes||{S:'10',M:'10',L:'10'});};
  const chk=(x,f)=>call(a,'ponCheck',form(x),f===undefined?a.F():f).map(r=>r[0]+': '+r[1]);

  s.section('a product comes in');
  S=call(a,'ponPick',call(a,'ponBlank'),a.F());eq([S.fab,S.colour,S.work,S.none,S.reason],['Jersey 220','',{printing:true,dye:true},false,'restock'],'fabric and extra work are filled in; garment dye: the colour of the fabric is not known, so it is empty');
  eq(call(a,'ponPick',call(a,'ponBlank'),a.F({work:{printing:'V1'}})).colour,'Black','no garment dye: the colour is filled in');
  eq(call(a,'ponPick',call(a,'ponBlank'),a.F({work:null})).none,false,'extra work not known: nothing is ticked, also not "None"');
  eq(call(a,'ponPick',call(a,'ponBlank'),a.F({work:{}})).none,true,'the library says no extra work: "None"');
  eq(call(a,'ponPick',call(a,'ponBlank'),a.F({first:true})).reason,'new_drop','the first PO of a product starts as a new drop');
  {const x=form({notes:'n',due:'2027-01-05',over:'yes',prio:'high',fab2:'Rib',colour2:'Red'});call(a,'ponSet',x,'over','yes');x.last='GH001';ok(call(a,'ponTold',x),'something was typed for the old product: it is asked');call(a,'ponPick',x,a.F());eq([x.total,x.sizes,x.ratio,x.layers,x.notes,x.due,x.over,x.fab2,x.prio],['',{},{},'','','','','','high'],'another product clears the quantity, the note, the due date and overselling');}
  eq(call(a,'ponSizesOf',['XXS','S','2XL','28']),{on:['S','2XL'],other:['XXS','28'],known:true},'only the sizes the cutting screen accepts');
  {const it=(p,w,x)=>Object.assign({code:'GP001',name:'Orbit Tee | Black',a:Object.assign({},ART,{colour:''}),mine:p,img:'',ret:false,colour:'',po:{},made:['S'],work:w,ok:{trims:false}},x),po=x=>Object.assign({id:'PO-9',flow:2,poStatus:'reserved',qty:5},x);
   const fx=(p,w,x)=>call(a,'ponFacts',it(p,w,x),{pos:true,now:1e12});
   eq([fx([],null).work,fx([],null).first,fx([],null).colour],[null,true,'Black'],'no answer anywhere is "not known"');
   eq([fx([po({jobCopies:{printing:true,washing:true}})],null).work,fx([po({jobCopies:{}})],null).work],[{printing:true,dye:true},{}],'the last PO answers; its washing copy is garment dye');
   eq(fx([po({jobCopies:{},embellishment:{required:true}})],null).work,null,'a last PO that needs a vendor but does not say which answers nothing');
   eq([fx([po({flow:undefined,ts:1e12-1e9}),po({flow:undefined,ts:1})],{}).oldies.length,fx([po()],{}).open.length],[1,1],'old style POs: only those with something in the last 30 days');
   eq(call(a,'ponFacts',it([],null),{pos:false,now:1}).first,null,'POs that did not load: not known, never "first"');}

  {const po=(id,x)=>Object.assign({id,flow:2,poStatus:'reserved',qty:5,sizes:{M:5},ts:1},x),it=l=>({code:'GP001',name:'Orbit Tee',a:ART,mine:l,img:'',ret:false,colour:'',po:{},made:['S'],work:null,ok:{trims:false}}),smp=po('PO-9',{poType:'sample',jobCopies:{washing:true}});
   const f=call(a,'ponFacts',it([smp]),{pos:true,now:1e12});eq([f.first,f.last,f.open.length,f.samples.map(p=>p.id)],[true,null,0,['PO-9']],'a sample is no first PO, no last PO, not on order; it is shown as a sample');
   eq(call(a,'ponCheck',form({sizes:{S:'151'}}),call(a,'ponFacts',it([smp,po('PO-10',{poType:'sample'})]),{pos:true,now:1})).map(x=>/150/.test(x[1])),[true],'two samples later it is still the first PO: 150');
   eq(call(a,'ponRecipe',smp)===null||f.last===null,true,'and not in the recipe book');}

  s.section('the cutting ratio');
  {const lay=(w,o)=>call(a,'powLay',w,o||{}),say=(w,o)=>{const f=lay(w,o);return call(a,'powRatioText',f.ratio)+' x '+f.layers+' = '+f.total+', off '+f.off;};
   eq([say({S:30,M:30}),say({S:15,M:30,L:15})],['1:1 x 30 = 60, off 0','1:2:1 x 15 = 60, off 0'],"the owner's examples");
   eq([say({XS:30,S:50,M:80,L:50,XL:15,'2XL':10}),say({S:40,M:30}),say({S:97,M:186,L:118,XL:39})],['1:1:3:1:1:1 x 27 = 216, off 79','4:3 x 10 = 70, off 0','2:3:2:1 x 59 = 472, off 50'],'real ones');
   eq([say({M:1}),say({M:3}),say({S:1,M:1,L:1}),say({S:1,M:2})],['1 x 1 = 1, off 0','1 x 3 = 3, off 0','1:1:1 x 1 = 3, off 0','1:2 x 1 = 3, off 0'],'samples of 1 to 3 pieces');
   eq([lay({}),lay({S:0}),lay(null)],[null,null,null],'nothing wanted');
   let r=11,bad='';const rnd=n=>(r=r*16807%2147483647)%n,Z=['XS','S','M','L','XL','2XL'],sum=o=>Object.values(o).reduce((x,y)=>x+y,0);
   for(let i=0;i<400&&!bad;i++){
     const w={};Z.forEach(z=>{if(rnd(3))w[z]=1+rnd(rnd(2)?12:220);});if(!sum(w))w.M=5;const cap=rnd(2)?150:0,f=lay(w,{cap}),k=Object.keys(w),all=sum(w),sc=cap&&all>cap?cap/all:1;
     if(k.some(z=>!(f.ratio[z]>=1))||Object.keys(f.ratio).length!==k.length||sum(f.ratio)>8||k.some(z=>f.sizes[z]!==f.ratio[z]*f.layers)||f.total!==sum(f.sizes)||cap&&f.total>cap||f.layers<1)bad='rule '+J([w,f]);
     const off=(q,L)=>k.reduce((n,z,j)=>n+Math.abs(q[j]*L-w[z]*sc),0);let best=1e9;const go=(q,left)=>{if(q.length===k.length){const s=8-left;for(let L=1;L<=(cap?Math.floor(cap/s):230);L++)best=Math.min(best,off(q,L));return;}for(let n=1;n<=left-(k.length-q.length-1);n++)go([...q,n],left-n);};
     if(i<60){go([],8);if(off(k.map(z=>f.ratio[z]),f.layers)>best+.02*all*sc+1e-6)bad='not the nearest '+J([w,f,best]);}
   }
   eq(bad,'','400 invented orders: every wanted size at least 1, at most 8 in a layer, never above the cap; 60 of them against every ratio and every number of layers');}
  {const T=(x,n,f)=>{const S=form(x);call(a,'ponTotal',S,n,f||a.F());return S;},L4={sizes:{on:['S','M','L','XL'],other:[],known:true}};
   let x=T({ratio:{S:'1',M:'2',L:'2',XL:'1'},layers:'3'},100);eq([x.layers,x.total,x.sizes,call(a,'ponSaid',x)],['17','102',{S:'17',M:'34',L:'34',XL:'17'},'100 at 1:2:2:1 is 17 layers, 102 pieces.'],'a typed total sets the layers to the nearest, and says so');
   x=T({ratio:{},layers:''},100,a.F(L4));eq([x.ratio,x.total],[{S:'1',M:'2',L:'2',XL:'1'},'102'],'no ratio yet: 1:2:2:1');x=T({ratio:{},layers:''},100,a.F(Object.assign({last:{id:'PO-1',sizes:{S:10,M:10}}},L4)));eq([x.ratio,x.total],[{S:'1',M:'1',L:'1',XL:'1'},'100'],'or the sizes of the last PO, and every other size it is made in gets its share');
   x=T({ratio:{S:'3',M:'3',L:'2'},layers:'1',reason:'new_drop'},150);eq([x.total,chk(x).length],['144',0],'a test run of 150 never goes above 150');
   x=T({ratio:{S:'1',M:'1'},layers:'5'},200,a.F({first:true}));ok(/stops at 150/.test(chk(x,a.F({first:true}))[0]),'a first PO of 200 is refused, not made smaller in silence');}
  {const old=z=>call(a,'ponFromPO',{id:'PO-9',code:'GP001',qty:47,sizes:z,ratio:'0:1:4:0:0:0',sheetVersion:1,colour:'Black',fabric:'Jersey 220',jobCopies:{},work:{},fabrics:[]}),S=old({S:10,M:37});
   eq([S.loose,S.layers,S.sizes,S.total,call(a,'ponCheck',S,a.F()).map(x=>x[0])],[true,'',{S:'10',M:'37'},'47',['over'].slice(1)],'a draft from before: its pieces are shown as they are, and it can be saved like that');
   const f=call(a,'ponFields',S,a.F(),{});eq([f.sizes.M,f.ratio,'layers' in f],[37,'0:1:4:0:0:0',false],'and nothing of them changes');
   call(a,'ponTotal',S,60,a.F());eq([S.loose,Number(S.total)>50,/Fitted to whole layers\. It was S 10, M 37, 47 pieces\./.test(call(a,'ponSaid',S))],[false,true,true],'on a change they are fitted, and it is said');
   eq([old({S:10,M:20}).ratio,old({S:10,M:20}).layers],[{S:'1',M:'2'},'10'],'pieces that are a ratio already get it without a word');}
  eq([call(a,'ponBig',{total:'1200'},0),call(a,'ponBig',{total:'200'},60),call(a,'ponBig',{total:'180'},60),call(a,'ponBig',{total:'200',big:200},60)].map(x=>x&&x[0]),['1,200 pieces. Is that right?','200 pieces. Is that right?',null,null],'above 1,000, or more than 3 times the suggestion: asked, once');
  {const z=(n,m,e)=>({z:n,make:m,estMake:e||null}),it=x=>Object.assign({make:60,sizes:[z('S',20),z('M',20),z('L',20),z('XL',0,21)]},x),L4=a.F({sizes:{on:['S','M','L','XL'],other:[],known:true}}),fit=(i,F,c)=>call(a,'powFit',i,F||L4,c||0);
   let f=fit(it());eq([f.want,f.est,f.raw,f.sizes,call(a,'powFitSay',f)],[{S:20,M:20,L:20,XL:21},['XL'],81,{S:20,M:20,L:20,XL:20},['1:1:1:1, 20 layers','Counted: 81','XL is an estimate']],'a size that was empty all month is wanted too, as an estimate');
   f=fit(it({sizes:[z('S',0)]}));eq([f.from,f.ratio,f.total,call(a,'powFitSay',f)[1]],['std',{S:1,M:2,L:2,XL:1},60,'Standard ratio, check it'],'only a total: the standard ratio, and it says so');
   f=fit(it({sizes:[]}),a.F({last:{id:'PO-1',sizes:{S:10,M:20}}}));eq([f.from,f.ratio,f.total],['last',{S:1,M:2},60],'or split as the last PO');ok(fit(it({make:300,sizes:[z('S',150),z('M',150)]}),null,150).total===150,'a first PO: 150');eq(fit(it({make:0})),null,'nothing to make');}
  {const n=k=>'x'.repeat(k);eq([chk({notes:n(600)}),chk({notes:n(601)}),chk({notes:Array(13).fill('a').join('\n')})].map(l=>l.map(x=>x.slice(0,24))),[[],['notes: The note is 601 c'],['notes: The note has 13 l']],'a note that would not print readably is refused');eq(chk({notes:n(900),own:{notes:n(900)}}),[],'but one that a draft has already stops nothing');}

  s.section('what stops a save');
  eq(chk(),[],'a full form is fine');
  eq(chk({},null),['prod: Pick a product from the list.'],'no product');
  eq([chk({},a.F({retired:true})),chk({},a.F({imgs:[]})),chk({},a.F({gaps:[{k:'sizes',imp:true}]})),chk({fin:''}),chk({type:'sample',over:''},a.F({gaps:[{k:'sizes',imp:true}]}))],[['prod: This product is retired. Pick it again to bring it back.'],['pic: Add a picture. The floor needs it on the sheet.'],['sizes: Choose the sizes this product is made in.'],['fin: Enter the colour after dyeing.'],[]],'retired, no picture, no sizes, no finished colour; a sample needs no sizes in the library');
  eq(chk({},a.F({gaps:[{k:'chart',imp:false},{k:'trims',imp:false},{k:'season',imp:false}],chart:null,trims:false})),[],'size chart, trims and season never stop a PO');
  eq([chk({ratio:{},layers:''}),chk({ratio:{S:'1'},layers:''}),chk({ratio:{S:'4',M:'5'},layers:'10',total:'90'})],[['qty: Put a quantity: the total, or how many of each size are in one layer.'],['qty: Put a quantity: the layers or the total.'],['qty: 9 pieces in one layer. 8 is the most the cutting table takes: make a size smaller.']],'a ratio, layers, and at most 8 in one layer');
  eq([chk({typed:'12.5',ratio:{S:'1'},layers:'12',total:'12'}),chk({ratio:{S:'1.5'},layers:'3'}),chk({ratio:{S:'1'},layers:'-3'})].map(l=>l[0]),Array(3).fill('qty: Whole numbers only, no points or minus.'),'whole numbers in every box; 12.5 is refused, it does not become 125');
  eq(chk({sizes:{S:'10',M:'10',XL:'10'}}),['qty: Size XL is not made for this product.'],'a size the product does not have');
  eq(chk({},a.F({sizes:{on:[],other:['28','30'],known:true}}))[0],'qty: This product comes only in 28, 30. The cutting screen takes XS to 2XL, so it cannot be on a PO.','a product with no size the cutting screen takes');
  const big={sizes:{S:'151'}};
  eq([chk(big),chk(big,a.F({first:true})),chk(Object.assign({reason:'new_drop'},big)),chk(Object.assign({type:'sample'},big),a.F({first:true}))],
    [[],['qty: The first PO of a product stops at 150. Lower the total.'],['qty: A new drop stops at 150. Lower the total.'],[]],'above 150: only a first PO and a new drop stop, a sample does not');
  ok(/PO list is not loaded.*150 is the most/.test(chk(big,a.F({first:null})).join()),'while the PO list is not loaded 150 is the most, and it says why',J(chk(big,a.F({first:null}))));eq(chk({},a.F({first:null})),[],'30 is fine then');
  eq([call(a,'ponCheck',form({due:'2026-12-25'}),a.F(),'2026-12-26'),call(a,'ponCheck',form({due:'2026-12-26'}),a.F(),'2026-12-26')].map(l=>l.map(x=>x[0])),[['due'],[]],'a due date in the past is refused, today is fine');
  eq(chk({sizes:{S:'150'},reason:'new_drop'}),[],'150 itself is fine');
  eq([chk({over:''}),chk({over:'',type:'sample'})],[['over: Choose Yes or No.'],[]],'overselling needs an answer, not on a sample');
  eq([chk({fab:' '}),chk({colour:''}),chk({work:{},none:false}),chk({work:{},none:true})],[['fab: Choose the fabric type.'],['col: Enter the colour of the fabric before dyeing.'],['work: Tick the extra work, or "None".'],[]],'fabric, colour, extra work');

  s.section('priority');
  {const x=form({prio:'high'});call(a,'ponSet',x,'over','yes');eq([x.prio,call(a,'ponLocked',x)],['urgent',true],'overselling is Urgent and locked');call(a,'ponSet',x,'over','no');eq(x.prio,'high','No gives the old choice back');
   call(a,'ponSet',x,'type','sample');eq([x.prio,x.over,call(a,'ponLocked',x)],['urgent','',true],'a sample is always Urgent');
   const y=call(a,'ponFromPO',{id:'PO-9',code:'GP001',qty:30,sizes:{S:30},ratio:'0:1:0:0:0:0',layers:30,oversell:true,priority:'urgent',sheetVersion:1});call(a,'ponSet',y,'over','no');eq(y.prio,'normal','a saved overselling draft put back to No is not left on Urgent');}

  s.section('warnings stop nothing');
  eq(call(a,'ponWarn',a.F({chart:null,trims:false,open:[{id:'PO-9',flow:2,poStatus:'reserved',qty:40}]})).map(x=>x[0]),['PO-9 is already open: a draft, 40 pieces.'],'another open PO; a missing chart or trims list is asked in Product details');
  ok(/not loaded/.test(call(a,'ponWarn',a.F({first:null}))[0][0]),'the PO list did not load: said, with a way to load it');
  eq(call(a,'ponWarn',a.F({trims:null})),[],'trims that did not load are not called missing');

  s.section('the document');
  {const f=call(a,'ponFields',form({notes:' rush ',due:'2027-01-05'}),a.F(),{});
   eq(f,{name:'Orbit Tee',code:'GP001',qty:30,sizes:{XS:0,S:10,M:10,L:10,XL:0,'2XL':0},ratio:'0:1:1:1:0:0',fabric:'Jersey 220',colour:'Black',finishedColour:'Black',fabric2:null,imgFront:ART.images[0],imgBack:ART.images[1],jobCopies:{embroidery:false,printing:true,washing:true},embellishment:{required:false},
     work:{printing:true,embroidery:false,sublimation:false,dye:true},jobs:[{kind:'printing',vendor:'Asghar Printing'}],dyeVendor:'Febknit',notes:'rush',poType:'production',reason:'restock',oversell:false,priority:'normal',dueDate:'2027-01-05',sampleRoll:'',sizeChart:{img:'',rows:[{m:'Chest',v:{S:'19',M:'20',L:'21'}}]},suggestion:null,layers:10},'every field');
   const h=call(a,'ponFields',form({fab2:' Rib ',colour2:'Red',work:{printing:true}}),a.F(),{});eq([h.fabric2,h.finishedColour],[{type:'Rib',colour:'Red'},''],'a second fabric; no finished colour without garment dye');eq([chk({fab2:'Rib'}),chk({colour2:'Red'})],[['two: Enter the colour of the second fabric.'],['two: Enter the second fabric, or empty its colour.']],'the second fabric needs both');
   const dy=(x,own)=>call(a,'ponFields',Object.assign(form({work:{dye:true}}),x),own||a.F(),{}).dyeVendor;eq([dy({work:{printing:true}}),dy(),dy({},a.F({raw:{work:{dye:{vendor:'X Dyers'}}}}))],['','Febknit','X Dyers'],'the vendor of the garment dye is kept on the PO: by the library, else the usual one');
   {const po=Object.assign(call(a,'ponFields',form({work:{dye:true}}),a.F(),{}),{id:'PO-5',sheetVersion:1,flow:2});delete po.dyeVendor;const back=call(a,'ponFromPO',po);ok(!call(a,'ponSame',po,{dyeVendor:call(a,'ponFields',back,a.F({raw:{work:{dye:{vendor:'X Dyers'}}}}),{}).dyeVendor})===false,'an older dyed PO opened to be changed: no change of its own');}
   const g=call(a,'ponFields',form({type:'sample',roll:'R-12',prio:'normal',over:'yes'}),a.F(),{sug:{qty:5,date:'x'}});eq([g.poType,g.reason,g.oversell,g.priority,g.sampleRoll,g.suggestion],['sample','',false,'urgent','R-12',null],'a sample: no reason, no overselling, no suggestion, Urgent');
   eq(call(a,'ponFields',form({roll:'R-12'}),a.F(),{}).sampleRoll,'','a roll never goes on a production PO');}
  {const w=[{kind:'printing'}],r=x=>Object.assign({_id:'R1',articleName:'Orbit',status:'draft'},x);
   eq([call(a,'ponEmb',[],a.F(),null,null),call(a,'ponEmb',w,a.F(),null,null).recipeStatus,call(a,'ponEmb',w,a.F(),r(),null).recipeStatus],[{required:false},'missing','draft'],'garment dye alone needs no print recipe');
   const l=call(a,'ponEmb',w,a.F(),r({status:'locked',printing:{processTypes:['dtf'],complexityTier:2,ratePerPiece:40}}),null);eq([l.recipeStatus,l.processType,l.complexityTier,l.ratePerPiece],['locked','dtf',2,40],'a locked recipe gives the job its rate');}

  {const w=[{kind:'embroidery'}],r={_id:'R1',status:'locked',printing:{processTypes:['dtf'],complexityTier:2,ratePerPiece:40}},t=(w,r)=>call(a,'ponEmb',w,a.F(),r,null);
   eq([t(w,null).processType,t(w,Object.assign({},r,{status:'draft'})).processType,t(w,r).processType,t(w,r).ratePerPiece],['embroidery','embroidery','embroidery',0],'only embroidery is ticked: an embroidery job, never a print, and not at the rate of a print');
   eq([t([{kind:'printing'}],null).processType,t([{kind:'embroidery'},{kind:'printing'}],r).processType],[undefined,'dtf'],'with printing it is a print, also when the pieces go to embroidery first');
   const sub={_id:'R2',status:'locked',printing:{processTypes:['sublimation','dtf'],complexityTier:3,ratePerPiece:70}};
   eq([t([{kind:'sublimation'}],null).processType,t([{kind:'sublimation'}],r).ratePerPiece,t([{kind:'sublimation'}],sub).ratePerPiece,t([{kind:'embroidery'},{kind:'sublimation'}],null).processType,t([{kind:'printing'}],sub).processType],['sublimation',0,70,'embroidery','dtf'],'sublimation alone is a sublimation job; its rate only from a recipe that has it; two others: the first; a print is never made a sublimation');}

  s.section('the barcode of the sheet, as it is printed');
  {const p=loadApp({files:['js/print-engine.js']}),rects=[],doc=new Proxy({},{get:(t,k)=>k==='rect'?(x,y,w,h,m)=>rects.push([x,y,w,h,m]):k==='splitTextToSize'?x=>[].concat(x):k==='getTextWidth'?()=>10:k==='internal'?{pageSize:{getWidth:()=>595.28,getHeight:()=>841.89}}:()=>doc});
   /* 1 0 1 1 0 0 ...: 101 modules, the length of "PO-121" in Code 128; and 145, a number twice as long */
   for(const n of [101,145]){rects.length=0;p.ctx.__x=[doc,{id:'PO-121',barcode:Array.from({length:n},(x,i)=>i%2?0:1),sizes:[['M',10]],chart:[],work:[['Extra work','None']],total:10,version:1}];p.run('_renderPoDraft(...__x)');const l=rects.filter(r=>r[3]===38&&r[4]==='F'),mm=25.4/72,X=l[0][2],r=l[l.length-1];
    ok(l.length===(n+1)/2&&X*mm>=.33&&38*mm>=12&&595.28-r[0]-r[2]>=10*X&&l[0][0]-10*X>200,n+' modules: narrow bar at least 0.33 mm, 12 mm high, 10 narrow bars free on both sides',[X*mm,l[0][0],r[0]+r[2]]);}}
  {const p=loadApp({files:['js/print-engine.js']}),T=[],H=[],V=[],doc=new Proxy({},{get:(t,k)=>k==='text'?(x,X,Y)=>T.push([[].concat(x)[0],X,Y]):k==='line'?(x,y,X,Y)=>(y===Y?H:V).push([x,y,X,Y]):k==='splitTextToSize'?x=>[].concat(x):k==='getTextWidth'?()=>10:k==='internal'?{pageSize:{getWidth:()=>595.28,getHeight:()=>841.89}}:()=>doc}),at=t=>T.find(x=>x[0]===t);
   for(const n of [1,2]){T.length=H.length=V.length=0;p.ctx.__x=[doc,{id:'PO-121',sizes:[['M',10],['L',10]],chart:[['Chest',['20','21']]],work:[['Extra work','None']],total:20,version:n}];p.run('_renderPoDraft(...__x)');const v=T.filter(x=>x[0]==='Version '+n);ok(v.length===1&&v[0][2]===at('PO-121')[2],'"Version '+n+'" stands beside the PO number, once',v);}
   const ys=[...new Set(H.map(l=>l[1]))].sort((a,b)=>a-b),box=t=>{const y=at(t)[2],i=ys.findIndex(v=>v>y);return[ys[i-1],ys[i]];},c=box('Cut'),r=box('Rolls used'),mm=25.4/72;
   ok((c[1]-c[0])*mm>=9&&(r[1]-r[0])*mm>=9&&c[0]===box('To cut')[1]&&!T.some(x=>x[1]>160&&[c,r].some(b=>x[2]>b[0]&&x[2]<=b[1])),'under "To cut": "Cut", and "Rolls used", both empty and at least 9 mm high',[c,r]);
   eq([c,r].map(b=>V.filter(l=>l[1]<=b[0]&&l[3]>=b[1]).length),[4,3],'one box per size to write in, one line for the rolls');}

  s.section('the vendor jobs, in the order the pieces travel');
  {const LIB=a.F({raw:Object.assign({},ART,{work:{embroidery:{vendor:'V1'},sublimation:{}}})}),j=(x,F)=>call(a,'ponJobs',form(x),F||LIB);
   eq(j({work:{sublimation:true,dye:true,embroidery:true,printing:true}}),[{kind:'printing',vendor:'Asghar Printing'},{kind:'embroidery',vendor:'V1'},{kind:'sublimation',vendor:'Aqib Sublimation'}],'the usual order; the vendor of the product, else the usual one; garment dye is no vendor job here');
   eq([j({work:{}}),j({work:{dye:true}})],[[],[]],'none: an empty list');
   eq(j({work:{printing:true,sublimation:true,embroidery:true},order:['sublimation','printing']}).map(x=>x.kind),['sublimation','printing','embroidery'],'the order chosen here; one ticked later goes behind it');
   eq(j({work:{printing:true},order:['sublimation','printing']}).map(x=>x.kind),['printing'],'one that is no longer ticked is gone');
   const po=Object.assign(call(a,'ponFields',form({work:{printing:true,embroidery:true},order:['embroidery','printing']}),LIB,{}),{id:'PO-9',fbKey:'PO-9',sheetVersion:1,flow:2,poStatus:'reserved'});
   eq([po.jobs,po.work,Object.keys(po.jobCopies)],[[{kind:'embroidery',vendor:'V1'},{kind:'printing',vendor:'Asghar Printing'}],{printing:true,embroidery:true,sublimation:false,dye:false},['embroidery','printing','washing']],'saved on the PO; the job copies stay the three that the rest of the app knows');
   const E=call(a,'ponFromPO',po),NEW=a.F({raw:Object.assign({},ART,{work:{embroidery:{vendor:'Other'}}})});eq([E.order,call(a,'ponJobs',E,NEW)],[['embroidery','printing'],po.jobs],'a draft comes back with its order, and keeps its vendors when the library has another one now');
   const ch=(w,f)=>call(a,'ponChanges',call(a,'ponSlim',w),Object.assign({},w,f)),turn={jobs:[po.jobs[1],po.jobs[0]]};
   eq([ch(po,turn),ch(po,{}),ch(po,{work:{printing:true},jobs:[po.jobs[1]]})],[['order of the jobs embroidery, printing to printing, embroidery'],[],['extra work embroidery, printing to printing']],'a changed order is a change, in words');
   const old=Object.assign({},po,{work:{printing:true,embroidery:true,dye:false}});delete old.jobs;eq(ch(old,{work:po.work,jobs:po.jobs}),[],'a draft from before the jobs: no false change');
   eq([call(a,'ponSheetWork',po,po.jobs),call(a,'ponSheetWork',old,[]),call(a,'ponSheetWork',{work:{}},[]),call(a,'ponSheetWork',{work:{dye:true}},[])],[[['Extra work','Embroidery: V1'],['Then','Printing: Asghar Printing']],[['Extra work','Printing, Embroidery']],[['Extra work','None']],[['Extra work','Garment dye']]],'the sheet: one line for each stop; an older PO as before');
   const w=p=>call(a,'ponWorkOf',p);eq([w({jobCopies:{},work:{sublimation:true}}),w({jobCopies:{washing:true}}),w({work:{sublimation:true}}),w(null)],[{sublimation:true},{dye:true},null,null],'the work of an earlier PO, sublimation too');
   const last=Object.assign({},po,{jobCopies:{},work:{sublimation:true},jobs:[{kind:'sublimation',vendor:'Aqib Sublimation'}]});eq([call(a,'ponRecipe',last).work,call(a,'ponRecipe',po).work],['sublimation','embroidery, printing'],'and in the words about the last PO');
   eq(call(a,'ponPick',call(a,'ponBlank'),a.F({work:{sublimation:'Aqib Sublimation',printing:'V'},last:Object.assign({},po,{jobs:[{kind:'sublimation'},{kind:'printing'}]})})).order,['sublimation','printing'],'the next PO of the product starts with the order of the last one');}

  s.section('the recipe book');
  {const D=864e5,t=Date.UTC(2026,5,1),p={id:'PO-7',flow:2,qty:50,sizes:{M:50},fabric:'Jersey',jobCopies:{washing:true},releasedAt:t,poStatus:'complete',currentStage:'completed',stages:{cutting:{doneAt:t+2*D},stitching:{doneAt:t+8*D},qc:{doneAt:t+9*D}}};
   const r=call(a,'ponRecipe',p);eq([r.days,r.slow,r.work],[9,['Stitching',6],'garment dye'],'days and the slowest step of a finished PO');
   const o=call(a,'ponRecipe',Object.assign({},p,{currentStage:'qc',poStatus:'in_production'}));eq([o.days,o.slow,o.qty],[null,null,50],'an open PO has none');}

  s.section('the selling panel');
  {const z=(n,q,l,m)=>({z:n,q,lasts:l,pace:1,make:m||0}),it=x=>Object.assign({make:40,sizes:[z('S',5,5,30),z('M',50,60,10)],days:{live:true,wait:0},making:{days:20,sure:true},stock:55,pace:1.25,p:{pos:0},onOrder:0,made:true,isPO:true},x);
   const R=(i,m)=>{const by=new Map(i?[['GP001',i]]:[]);return{st:'ok',plan:{by,missing:m||[],state:{stock:'2026-12-25'},today:'2026-12-26'}};},v=(i,m)=>call(a,'ponSell',R(i,m),'GP001',a.F({sizes:{on:['S','M','L','XL'],other:[],known:true},open:[{id:'PO-9',flow:2,poStatus:'reserved',qty:40},{id:'PO-8',flow:2,poStatus:'in_production',currentStage:'cutting',qty:9}]}));
   let r=v(it());eq([r.cls,r.head,r.use.qty,r.use.fit.sizes,r.use.fit.ratio,r.draft.id,r.rows[0]],['red','Size S ends in 5 days',40,{S:30,M:10},{S:3,M:1},'PO-9',['S','5','5']],'a size that runs out first');
   eq(r.dl.map(x=>x[1]),['1.3 a day','55 pieces','None','40 pieces, not counted','20 days','40 pieces'],'pace, stock, on order, open drafts, making time, suggestion');
   r=v(it({pace:null,stock:null,p:{pos:null},sizes:[{z:'S',q:null,lasts:null,pace:null,make:0}]}));eq([r.dl.slice(0,3).map(x=>x[1]),r.rows[0]],[['Not known','Not known','Not known'],['S','?','?']],'what is not known is never 0');
   eq(!!v(it({ignored:true})).use,false,'no suggestion to use for an ignored product');
   eq(!!v(it({make:0})).use,false,'nothing to make: nothing to use');
   r=v(null,[{code:'GP001',why:'No season yet'}]);eq([r.head,r.say,r.link,!!r.use],['No selling numbers yet',['No season yet.','Set its season under "Product details".'],true,false],'the reason when there are no numbers');
   r=call(a,'ponSell',{st:'fail',why:'x',again:true},'GP001');eq([r.head,r.say,r.again],['No selling numbers yet',['x'],true],'and when the load failed');}

  s.section('the sheet');
  {const po=Object.assign(call(a,'ponFields',form({roll:'R-12',due:'2027-01-05',notes:'n',fab2:'Rib',colour2:'Red'}),a.F(),{}),{id:'PO-121',sheetVersion:3,sheetChange:'quantity 20 to 30',addNotes:[{at:Date.UTC(2026,11,26,21),by:'ammar',byName:'Ammar',text:'cut slowly'}],fabrics:[{roll:'FB-1'}]}),d=call(a,'ponSheet',po,{now:Date.UTC(2026,11,26,21),by:'Afnan',bars:[1],state:'DRAFT'});
   eq([d.sizes,d.total,d.chart,d.work,d.due,d.version,d.printed,d.roll],[[['S',10],['M',10],['L',10]],30,[['Chest',['19','20','21']]],[['After stitching','Garment dye'],['After the dye','Printing: Asghar Printing']],'05/01/2027',3,'27/12/2026',''],'the PO in the sheet, with the day in Pakistan');
   eq([d.ratio,d.layers,d.changed,d.notes,d.colourName,d.finished,d.second,/b\.jpg/.test(d.backImage)],[['1','1','1'],10,'quantity 20 to 30','n\nAdded 27/12 by Ammar: cut slowly','Colour before dyeing','Black','Rib, Red',true],'ratio, layers, what changed, added notes, both colours, the second fabric and the back picture');
   ok(!/FB-1|R-12/.test(J(d)),'never a roll');eq(call(a,'ponSheet',Object.assign({},po,{poType:'sample',sampleRoll:'R-12'}),{now:1,state:'DRAFT'}).roll,'R-12','except on a sample');}

  s.section('typed work on this device');
  const type=(b,x)=>b.run("Object.assign(_ponS,"+J(Object.assign({dirty:true},x))+");_ponKeep()"),notes=b=>b.run('_ponS.notes'),tryId=b=>b.run('_ponS.tryId');
  {const ls={},b=boot({ls});await b.mine();type(b,{notes:'half'});const id=tryId(b);b.close();const c=boot({ls,ss:b.ss});await c.mine();eq([notes(c),tryId(c)],['half',id],'it is there after a refresh, with the same try');
   const d=boot({ls,session:Object.assign({},AFNAN,{u:'ammar',name:'Ammar'})});await d.mine();eq(notes(d),'','another person does not see it');
   c.run('_ponWipe()');eq(Object.keys(ls),[],'cleared');c.box.full=true;c.run('_ponKeep()');ok(c.run('_ponKeepBad'),'a full device is noticed');}
  for(const nolocks of [false,true]){
    const w=nolocks?'without locks: ':'',ls={},b=boot({ls,nolocks});await b.mine();type(b,{notes:'first tab'});
    const c=boot({ls,nolocks,ss:Object.assign({},b.ss)});await c.mine();ok(notes(c)===''&&tryId(c)!==tryId(b),w+'a second tab, also a copy of the first, starts a form of its own');
    type(c,{notes:'second tab'});c.run('_ponWipe()');const kept=()=>Object.keys(ls).filter(k=>/^groovy-pon:/.test(k)).map(k=>JSON.parse(ls[k]).notes);eq(kept(),['first tab'],w+'and what it does never touches the form of the first');
    if(nolocks)Object.keys(ls).filter(k=>/^groovy-pon-tab:/.test(k)).forEach(k=>{const x=JSON.parse(ls[k]);x.at-=200000;ls[k]=JSON.stringify(x);});else b.close();
    const d=boot({ls,nolocks});await d.mine();eq([notes(d),tryId(d)===tryId(b)],['first tab',true],w+'the form that a closed tab left comes back in the next tab');
    if(!nolocks){const e=boot({ls});await e.mine();eq(notes(e),'','but only in one');}
  }
  {const ls={},b=boot({ls});b.ctx.navigator.locks.request=()=>Promise.reject(new Error('SecurityError'));await b.mine();ok(b.run('_ponPlace.key')!=='','a frame that may not use locks still gets a form');}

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
  {const b=boot({art:Object.assign({},ART,{approved:null})}),r=await make(b,form());eq([r.ok,r.id],[true,'PO-121'],'a product that nobody approved can be on a PO');}
  {const b=boot({art:Object.assign({},ART,{active:false})}),r=await make(b,form());eq([r.ok,r.code,b.f.store.get('counters/main').pos,b.f.keys('pos/').length],[false,'blocked',120,0],'retired meanwhile on the server: nothing is made');
   const c=boot();c.ctx.navigator={onLine:false};const q=await make(c,form());eq([q.ok,q.code,c.f.keys('pos/').length],[false,'offline',0],'no connection: nothing is made');}

  {const ls={},b=boot({ls});await b.mine();b.run('Object.assign(_ponS,'+J(Object.assign(form(),{dirty:true}))+')');b.run('_ponKeep()');let seen=null;const tx=b.ctx.runTransaction;b.ctx.runTransaction=async(d,fn)=>tx(d,async t=>{const r=await fn(t);seen=JSON.parse(ls[b.run('_ponPlace.key')]).tried;return r;});
   await b.run('ponCreate(_ponS,__x=0||'+J(b.F())+')');eq(seen,['PO-121'],'the number is on this device before the request goes out');
   b.run('_ponS.tried=[]');const r=await b.run('ponCreate(_ponS,'+J(b.F())+')');eq([r.ok,r.again,r.id],[true,true,'PO-121'],'and it is read back from there before the next try');}
  for(const [n,x,re] of [['a colleague changed it',{sheetVersion:2,qty:77,editedBy:'Mustafa',editTry:'other'},/Mustafa changed it after that. It is version 2 now, 77 pieces/],['it was cancelled',{poStatus:'cancelled',cancelledBy:'Ammar'},/cancelled after that by Ammar/],['cutting has started',{entryStartedAt:5},/cutting has started/]]){
    const b=boot();S=form();b.box.lose=1;await make(b,S);b.f.put('pos/PO-121',Object.assign(b.f.store.get('pos/PO-121'),x));const was=J(b.f.store.get('pos/PO-121')),r=await make(b,S);
    eq([r.ok,r.code,r.id,J(b.f.store.get('pos/PO-121'))===was,b.f.keys('pos/').filter(k=>k.split('/').length===2).length],[false,'moved','PO-121',true,1],'pressed again after a lost answer, and '+n+': nothing is saved');ok(re.test(r.error),'and it says what happened',r.error);}

  s.section('somebody else made one meanwhile');
  const PO=(id,x)=>Object.assign({id,code:'GP001',name:'Orbit Tee',flow:2,poStatus:'reserved',qty:40,sheetVersion:1,createdBy:'Mustafa'},x),go=(b,S,F)=>call(b,'_ponTry',S,F||b.F());
  {const b=boot();b.f.put('pos/PO-90',PO('PO-90'));b.f.put('pos/PO-91',PO('PO-91',{flow:undefined}));b.f.put('pos/PO-92',PO('PO-92',{poStatus:'cancelled'}));b.f.put('pos/PO-93',PO('PO-93',{code:'GP002'}));b.f.put('pos/PO-94',PO('PO-94',{poType:'sample'}));
   S=form();const r=await go(b,S);eq([r.ok,r.ids,r.ask&&r.ask[0],b.f.keys('pos/PO-121').length],[undefined,['PO-90'],'PO-90 was made for this product by Mustafa. Make another?',0],'it is asked, with who made it; old, cancelled, sample and other POs are not');
   ok(b.run('allPOs.some(p=>p.id==="PO-90")'),'and this page knows that PO now');S.okay=['PO-90'];const q=await go(b,S);eq([q.ok,q.id],[true,'PO-121'],'yes: it is made');
   const c=boot();c.f.put('pos/PO-90',PO('PO-90'));eq((await go(c,form(),c.F({open:[PO('PO-90')]}))).ok,true,'one that the form showed is not asked again');
   const d=boot();d.f.put('pos/PO-90',PO('PO-90',{tryId:'try-1'}));ok(!(await go(d,form())).ask,'and the PO of this same form is not another one');
   const e=boot();e.f.st.cacheOnly=true;const x=await go(e,form());ok(!x.ok&&/could not be checked/.test(x.error)&&!e.f.keys('pos/').length,'when it cannot be checked, nothing is saved',x.error);}

  {const b=boot(),two=a.F({others:[PO('PO-80',{name:'Arctyc White'})]});b.f.put('pos/PO-80',PO('PO-80',{name:'Arctyc White'}));ok(/PO-80 is under this code with another name: Arctyc White\. It is a draft, 40 pieces/.test(call(b,'ponWarn',two)[0][0]),'a PO of the same code with another name is shown');
   S=form();const r=await go(b,S,two);eq([r.ids,r.ask&&r.ask[0]],[['PO-80'],'PO-80 is under this code with another name: Arctyc White. Make another?'],'and asked about before a second one is made');S.okay=['PO-80'];ok((await go(b,S,two)).ok,'yes: it is made');}

  s.section('changing a draft');
  const saved=async x=>{const b=boot(),r=await make(b,form(x));b.E=v=>{const E=Object.assign(call(b,'ponFromPO',Object.assign({fbKey:r.id},b.f.store.get('pos/'+r.id))),v);return v&&v.sizes?re(E,v.sizes):E;};b.edit=(E,F)=>call(b,'ponSaveEdit',E,F||b.F());b.po=()=>b.f.store.get('pos/PO-121');return b;};
  {const b=await saved({notes:'n',due:'2027-01-05'}),E=b.E();eq([E.edit,E.ver,E.total,E.sizes,E.over,E.work,E.notes,E.due],['PO-121',1,'30',{S:'10',M:'10',L:'10'},'no',{printing:true,dye:true},'n','2027-01-05'],'the draft comes back as it was');
   re(E,{S:'20',M:'10',L:'10'});b.f.put('articles/GP001',Object.assign({},ART,{name:'Renamed'}));const r=await b.edit(E,b.F({name:'Renamed'})),p=b.po();
   eq([r.ok,p.qty,p.sizes.S,p.sheetVersion,p.editedBy,p.name,p.id,p.tryId,r.list],[true,40,20,2,'Afnan','Orbit Tee','PO-121','try-1',['quantity 30 to 40','in one layer 1:1:1 to 2:1:1']],'version 2; a later library name does not reach the PO');
   eq([p.layers,p.sheetChange],[10,'quantity 30 to 40, in one layer 1:1:1 to 2:1:1'],'with the layers, and what changed for the sheet');ok(b.f.keys('pos/PO-121/history/').some(k=>b.f.store.get(k).type==='po_edited'),'with a history row');
   const h=b.f.keys('pos/PO-121/history/').length,again=await b.edit(b.E(),b.F({name:'Renamed'}));eq([again.ok,again.none,b.po().sheetVersion,b.f.keys('pos/PO-121/history/').length],[true,true,2,h],'saved with nothing changed: no new version, no history row');}
  {const b=await saved(),A=b.E({notes:'a'}),B=b.E({notes:'b'});await b.edit(A);const r=await b.edit(B);eq([r.ok,b.po().notes,b.po().sheetVersion],[false,'a',2],'somebody else saved first: refused');ok(/Someone else changed this PO first/.test(r.error)&&r.code==='other'&&r.po.notes==='a'&&r.po.sheetVersion===2,'and said, with the version of the other');}
  {const b=await saved({sizes:{S:'10',XL:'20'}}),E=b.E({notes:'x'}),lib=b.F({name:'New name',imgs:['https://res.cloudinary.com/x/new.jpg'],sizes:{on:['S','M'],other:[],known:true}}),K=call(b,'ponKept',E,lib);
   eq([K.name,K.imgs[0],call(b,'ponCheck',E,K).length],['Orbit Tee',ART.images[0],0],'the library changed its name, picture and sizes: the draft keeps its own (also in the preview) and can be saved');
   const gone=call(b,'ponKept',E,call(b,'ponFacts',call(b,'ponOwnItem',E,[]),{pos:true,now:1,not:'PO-121'}));eq([call(b,'ponCheck',E,gone),gone.fab,gone.colour],[[],'Jersey 220','Black'],'the product left the library: the draft can still be changed, with its own details');
   const r=await b.edit(E,gone);eq([r.ok,b.po().name,b.po().imgFront],[true,'Orbit Tee',ART.images[0]],'and it is saved with them');}
  {const b=boot(),r=await make(b,form({work:{sublimation:true}})),p=()=>b.f.store.get('pos/PO-121'),E=()=>call(b,'ponFromPO',Object.assign({fbKey:r.id},p()));eq([p().work.sublimation,p().jobs,p().embellishment.required,p().embellishment.processType],[true,[{kind:'sublimation',vendor:'Aqib Sublimation'}],true,'sublimation'],'a sublimation PO is made with everything the later stages need');
   const o=p();delete o.jobs;delete o.work.sublimation;b.f.put('pos/PO-121',Object.assign(o,{work:{printing:true,embroidery:false,dye:false}}));let x=await call(b,'ponSaveEdit',E(),b.F());eq([x.none,p().sheetVersion,'jobs' in p()],[true,1,false],'a draft from before the jobs, saved with nothing changed: it stays as it is');
   const e=E();e.work={printing:true,embroidery:true};e.order=['printing','embroidery'];await call(b,'ponSaveEdit',e,b.F());const t=E();t.order=['embroidery','printing'];x=await call(b,'ponSaveEdit',t,b.F());eq([x.ok,p().sheetVersion,p().jobs.map(j=>j.kind),p().sheetChange],[true,3,['embroidery','printing'],'order of the jobs printing, embroidery to embroidery, printing'],'only the order changed: a new version of the sheet');}
  for(const [n,x,re] of [['cutting started',{entryStartedAt:5},/Cutting has started, so the quantity is fixed/],['the PO was cancelled',{poStatus:'cancelled'},/cancelled/]]){
    const b=await saved();Object.assign(b.f.store.get('pos/PO-121'),x);const was=J(b.po()),r=await b.edit(b.E({notes:'x'}));eq([r.ok,J(b.po())===was],[false,true],n+': nothing changes');ok(re.test(r.error),'and it says so',r.error);}
  {const b=await saved(),E=b.E({notes:'x'});b.f.st.beforeCommit=()=>{const p=clone(b.po());p.entryStartedAt=9;b.f.put('pos/PO-121',p);};const r=await b.edit(E);ok(!r.ok&&/Cutting has started/.test(r.error)&&b.po().entryStartedAt===9,'cutting that starts in the same moment wins',r.error);}
  {const b=await saved(),E=b.E({notes:'x'});b.box.lose=1;let r=await b.edit(E);ok(!r.ok&&/not saved twice/.test(r.error),'a lost answer on a change',r.error);r=await b.edit(E);eq([r.ok,b.po().sheetVersion],[true,2],'pressed again: still version 2');}
  {const b=await saved({over:'yes'}),E=b.E({sizes:{S:'20',M:'10',L:'10'}});b.box.lose=1;await b.edit(E);let r=await b.edit(E);
   eq([r.ok,r.list,r.was.qty,r.po.qty],[true,['quantity 30 to 40','in one layer 1:1:1 to 2:1:1'],30,40],'a lost answer on a change of quantity: the next press still knows what changed');
   eq(call(b,'ponTell',r.po,null,r).map(j=>j[0]),['Raees','Mustafa','Kashif'],'and who must be told');
   E.notes='later';b.box.lose=1;await b.edit(E);r=await b.edit(E);eq([r.was.qty,r.po.notes,r.po.sheetVersion],[30,'later',3],'also when more was typed after it');}
  {const b=await saved();b.po().printLog=[{stage:'draft',ver:1}];const E=b.E({notes:'x'});b.box.lose=1;await b.edit(E);eq((await b.edit(E)).printed,true,'"print the sheet again" is not lost either');}
  {const b=boot();S=form();b.box.lose=1;await make(b,S);re(S,{S:'20',M:'10',L:'10'});const r=await make(b,S);eq([r.ok,r.po.qty,call(b,'ponTell',r.po,b.F(),null).map(j=>j[0])],[true,40,['Raees','Kashif']],'made, answer lost, then changed: the notices of a new PO, with the new quantity');}
  {const b=await saved();b.ctx.session=Object.assign({},AFNAN,{u:'raees'});b.run("session.u='raees'");eq((await b.edit(b.E())).ok,false,'only the three change a PO');}

  s.section('who is told');
  const tell=async(b,po,F,ed)=>{const L=call(b,'ponTell',po,F||b.F(),ed),out=[];for(const j of L)try{await j[2]();out.push(j[0]);}catch(e){out.push(j[0]+' failed');b.why=e;}return out;};
  const bells=b=>b.f.keys('hrm_notifications/').map(k=>b.f.store.get(k)).map(n=>[n.forUser,n.title]);
  {const b=await saved();eq(await tell(b,b.po(),b.F({trims:false})),['Raees','Kashif'],'a new draft: Raees and Kashif');eq(bells(b),[['raees','PO-121: add the trims list'],['uzaib','New PO to cut: PO-121']],'also with no trims list');eq(b.f.store.get('hrm_notifications/pon-PO-121-cut').actionUrl,'po-entry:PO-121','his bell opens data entry, where the sheet is printed');
   await tell(b,b.po(),b.F({trims:false}));eq(bells(b).length,2,'told again: the same bells, not new ones');}
  {const b=await saved({over:'yes',prio:'urgent'});b.f.put('trim_templates/T1',{productCode:'GP001',productName:'Orbit Tee',items:[{itemCode:'L1',itemName:'Main label',qtyPerPiece:1}]});b.f.put('store_items/L1',{code:'L1',name:'Main label',balance:1000});
   eq(await tell(b,b.po()),['Raees','Mustafa','Kashif'],'overselling: Mustafa too '+(b.why&&b.why.stack||''));eq(bells(b),[['raees','Trim issue needed: PO-121'],['mustafa','Put PO-121 up early in TU'],['uzaib','URGENT: cut PO-121 first']],'the words; Urgent is said to Kashif');
   const q=()=>b.f.store.get('po_issue_requests/PIR-PO-121');eq(q().snapshot[0].required,30,'the store request counts 30');
   const r=await b.edit(b.E({sizes:{S:'20',M:'10',L:'10'}}));eq(await tell(b,r.po,null,r),['Raees','Mustafa','Kashif'],'a change of quantity: cutting too');ok(b.f.keys('hrm_notifications/').map(k=>b.f.store.get(k)).some(n=>n.forUser==='uzaib'&&n.title==='PO-121 changed, version 2. Print the new sheet.'),'with the words for Kashif');eq(q().snapshot[0].required,40,'nothing was given out: counted again');
   const n=J(q());Object.assign(b.f.store.get('po_issue_requests/PIR-PO-121').snapshot[0],{issued:5});const r2=await b.edit(b.E({sizes:{S:'30',M:'10',L:'10'}}));const was=J(q());await tell(b,r2.po,null,r2);
   eq(J(q())===was,true,'something was given out: the request stays');ok(bells(b).some(x=>/changed after trims were given out/.test(x[1])),'and a bell says what changed',J(bells(b)));
   const r3=await b.edit(b.E({notes:'only notes'}));eq(await tell(b,r3.po,null,r3),[],'a change that moves no pieces, on a sheet that is not printed, rings nobody');
   b.po().printLog=[{stage:'draft',ver:4}];const r4=await b.edit(b.E({notes:'other notes'}));eq(await tell(b,r4.po,null,r4),['Kashif'],'on a printed sheet: Kashif');}
  {const b=boot();await b.mine();const r=await make(b,form()),po=r.po||b.f.store.get('pos/PO-121');b.run('_ponS.owe.push('+J({po:Object.assign({},po,{stages:undefined}),was:null,list:[],printed:false,trims:false,left:['Raees']})+');_ponKeep()');
   b.close();const c=boot({ls:b.ls});c.f.put('pos/PO-121',po);c.ctx._ponHere=()=>false;await c.mine();c.box.badSet=/hrm/;await c.run('_ponSendOwed()');eq(c.run('_ponS.owe.length'),1,'a notice that did not go out is kept with the form');
   c.box.badSet=null;await c.run('_ponSendOwed()');eq([bells(c).map(x=>x[0]),c.run('_ponS.owe.length'),Object.keys(c.ls).filter(k=>/^groovy-pon:/.test(k)).length],[['raees'],0,0],'and sent the next time');
   const d=boot();await d.mine();d.f.put('pos/PO-121',Object.assign({},po,{poStatus:'cancelled'}));d.run('_ponS.owe.push('+J({po,was:null,list:[],trims:false,left:['Raees']})+')');await d.run('_ponSendOwed()');eq([bells(d),d.run('_ponS.owe.length')],[[],0],'not for a PO that was cancelled since');}
  s.section('cancelled');
  {const b=await saved({over:'yes'});eq([await call(b,'ponTellCancel',b.po()),bells(b).sort()],['',[['mustafa','PO-121 was cancelled. Take its 30 pieces off in TU.'],['raees','PO-121 was cancelled'],['uzaib','PO-121 was cancelled. Do not cut it.']]],'an overselling PO: Mustafa, Raees and Kashif');
   const c=await saved();await call(c,'ponTellCancel',c.po());eq(bells(c).map(x=>x[0]).sort(),['raees','uzaib'],'another one: Raees and Kashif');
   const d=await saved({over:'yes'});d.box.badSet=/off-tu/;eq(await call(d,'ponTellCancel',d.po()),'Mustafa could not be told. Tell him yourself.','a bell that fails is said');
   const e=boot();eq([await call(e,'ponTellCancel',{id:'PO-1',flow:2,qty:5}),bells(e)],['',[]],'a PO of the old form: nobody');}
  s.section('a draft is deleted, and its bells');
  {const b=await saved(),trail=()=>call(b,'ponTrail',b.po());b.f.put('trim_templates/T1',{productCode:'GP001',items:[{itemCode:'L1',itemName:'Main label',qtyPerPiece:1}]});b.f.put('store_items/L1',{code:'L1',name:'Main label',balance:1000});await tell(b,b.po());b.f.put('hrm_notifications/other',{relatedTo:'PO-121',title:'kept'});
   eq([await trail(),bells(b).length],[true,3],'nothing was given out: its request is no reason to keep it');const po=clone(b.po()),pir=b.f.store.get('po_issue_requests/PIR-PO-121');
   pir.snapshot[0].issued=3;eq(await trail(),false,'trims were given out: it is one');let e='';try{await call(b,'ponDelete',po);}catch(x){e=x.message;}ok(/Trims were given out/.test(e)&&!!b.po(),'and the delete itself looks again',e);pir.snapshot[0].issued=0;
   await call(b,'ponDelete',po);eq([!!b.po(),b.f.keys('po_issue_requests/').length,b.f.keys('hrm_notifications/')],[false,0,['hrm_notifications/other']],'the PO, its request and its own bells are gone; another bell stays');
   b.run('window.scrollTo=()=>{};window.showPage=p=>toasts2.push(p);toasts2=[];poeOpen=k=>toasts2.push("entry "+k);window.openPODetail=k=>toasts2.push("po "+k);window.openPoIssueDetail=k=>toasts2.push("store "+k)');const open=async(p,i)=>{b.toasts.length=0;b.run('toasts2=[]');await call(b,'ponBellOpen',p,i);return[b.toasts.join(),b.run('toasts2').join()];};
   eq([await open('po-entry','PO-121'),await open('po-issue-detail','PIR-PO-121')],[['PO-121 was deleted. There is nothing left to do for it.',''],['PO-121 was deleted. There is nothing left to do for it.','']],'a bell that stayed says that the PO was deleted');
   b.f.put('pos/PO-121',po);eq([await open('po-entry','PO-121'),await open('po-issue-detail','PIR-PO-121')],[['','entry PO-121'],['','store PIR-PO-121']],'else it opens data entry, or the store request');b.po().poStatus='cancelled';eq(await open('po-entry','PO-121'),['','po PO-121'],'a cancelled one: the PO page');}
  s.section('a note after cutting started');
  {const b=await saved(),ask=t=>{b.run('poAsk=async()=>('+J(t==null?null:{ok:true,value:t})+')');b.toasts.length=0;return b.run('ponAddNote("PO-121")');};b.run('viewingPO=null;renderDetailPage=()=>{}');
   eq([await ask('x'),!!b.po().addNotes],[false,false],'not on a draft: that is changed');Object.assign(b.po(),{poStatus:'in_production',currentStage:'cutting',entryStartedAt:5});await ask('cut slowly');await ask('cut slowly');await ask('second');
   eq([b.po().addNotes.map(n=>[n.by,n.byName,n.text]),bells(b)],[[['afnan','Afnan','cut slowly'],['afnan','Afnan','second']],[['uzaib','New note on PO-121'],['uzaib','New note on PO-121']]],'added at the end, the same words twice only once, and Kashif is told');
   eq([await ask('y'.repeat(301)),b.po().addNotes.length,await ask(null)],[false,2,false],'300 characters at most');Object.assign(b.po(),{poStatus:'in_production',currentStage:'stitching',releasedAt:5,cutAt:5});await ask('third');eq([b.po().addNotes.length,bells(b).length],[3,2],'after the cut: on the PO, no bell');
   ok(/Afnan, .*cut slowly/.test(call(b,'ponAddedHtml',b.po())),'shown with the name');}

  s.section('open POs and the printed sheet, from the server');
  {const b=boot(),mk=(id,x)=>PO(id,x);b.f.put('pos/PO-90',mk('PO-90',{qty:55}));b.f.put('pos/PO-91',mk('PO-91',{poStatus:'cancelled'}));b.f.put('pos/PO-92',mk('PO-92',{poStatus:'complete'}));b.f.put('pos/PO-93',mk('PO-93',{flow:undefined}));
   b.run('_posLoadAt=1;_posLoadFailed=[];allPOs='+J([mk('PO-90'),mk('PO-91'),mk('PO-93',{flow:undefined})].map(p=>Object.assign({fbKey:p.id},p))));b.f.st.reads.length=0;await b.run('_ponPosNow()');
   eq([b.run('allPOs.map(p=>p.id+":"+p.poStatus+":"+p.qty)').sort(),b.f.st.reads],[['PO-90:reserved:55','PO-91:cancelled:40','PO-93:reserved:40'],['getDocs pos where','getDoc pos/PO-91']],'changed, new and closed ones; old POs are not read');
   b.f.st.cacheOnly=true;let bad='';try{await b.run('_ponPosNow()');}catch(e){bad=e.message;}ok(bad,'only the copy of this device answered: that is a failure');}
  {const b=await saved();b.run('_posLoadAt=1;_posLoadFailed=[]');const say=async()=>{b.toasts.length=0;return[await b.run('ponPrint("PO-121")'),b.toasts.join()];};
   b.run('_bscBars=()=>null;__prints=[];poPrintRecord=async p=>{__prints.push(p.sheetVersion);};window.printDocument=async o=>{__prints.push(o.data.version);return true;};allPOs[0]&&(allPOs[0].sheetVersion=1)');Object.assign(b.po(),{sheetVersion:7});let r=await say();eq([r[0],b.run('__prints')],[true,[7,7]],'the version on the server is printed, not the one in memory');
   {b.run('window.printDocument=async o=>{__d=o.data;return true;};phMarkOf=()=>null;phMarksState=()=>({ok:false});');const pr=async()=>{await say();return b.run('[__d.priority,__d.hold,__d.notes.split("\\n")[0]]');};
    b.f.put('po_marks/PO-121',{marks:{priority:'urgent',hold:{reason:'waiting for trims'}}});eq(await pr(),['urgent',true,'On hold: waiting for trims'],'marked Urgent and on hold after it was made: the sheet says both');
    b.f.put('po_marks/PO-121',{marks:{}});eq((await pr()).slice(0,2),['normal',false],'taken off again: as it was made');
    b.run('poPrintReadMark=async()=>({ok:false,mark:null})');ok(/^The marks of the managers did not load/.test((await pr())[2]),'marks that were not read are said');}
   b.run('__prints=[];window.printDocument=async()=>false');r=await say();eq([r[0],b.run('__prints')],[false,[]],'no PDF was made: not noted as a print');
   b.f.st.offline=true;r=await say();ok(r[0]===false&&/No connection.*nothing was printed/.test(r[1]),'no connection: not printed from memory',J(r));b.f.st.offline=false;
   Object.assign(b.po(),{currentStage:'stitching',poStatus:'in_production',cutAt:5,releasedAt:5});r=await say();ok(r[0]===false&&/live already/.test(r[1]),'it went live meanwhile: said',J(r));
   Object.assign(b.po(),{poStatus:'cancelled'});r=await say();ok(r[0]===false&&/is cancelled/.test(r[1]),'cancelled: said',J(r));}
  {const b=await saved({over:'yes'});b.box.badSet=/hrm_notifications/;eq(await tell(b,b.po(),b.F({trims:false})),['Raees failed','Mustafa failed','Kashif failed'],'a notice that fails is known');ok(b.po().qty===30&&b.po().poStatus==='reserved','and the PO is untouched');}

  s.section('one screen: the list, and the form beside it');
  {const b=boot({ss:{}});await b.mine();const put=x=>b.run('_ponPutS(Object.assign(ponBlank(),'+J(Object.assign({code:'GP001',name:'Orbit Tee',total:'30',sizes:{S:'30'},ratio:{S:'1'},layers:'30',on:true},x))+'));_ponKeep()'),kept=()=>Object.keys(b.ls).filter(k=>/^groovy-pon:/.test(k)).length;
   put({dirty:true});b.run('ponLeave()');eq([b.run('_ponS.on'),b.run('_ponS.total'),kept()],[false,'30',1],'another page: the form closes, what was typed is kept');
   eq([call(b,'ponRest',b.run('_ponS')),call(b,'ponRest',Object.assign(call(b,'ponBlank'),{edit:'PO-9',code:'X1'}))],['Unfinished PO: Orbit Tee, 30 pieces.','Unfinished change of PO-9: X1, no pieces.'],'and the list says what waits');
   put({dirty:false});b.run('ponLeave()');eq([b.run('_ponS.code'),kept()],['',0],'a suggestion that was only looked at is dropped: New PO opens on the list');
   put({dirty:true});b.run('_ponKeep()');b.close();const same=boot({ls:b.ls,ss:b.ss});await same.mine();eq([same.run('_ponS.on'),same.run('_ponS.total')],[true,'30'],'a refresh stays in the form');same.close();
   const next=boot({ls:b.ls});await next.mine();eq([next.run('_ponS.on'),next.run('_ponS.total')],[false,'30'],'the form of a closed tab waits above the list');}
  {const sh=fs.readFileSync(path.join(ROOT,'js/shared.js'),'utf8'),sw=fs.readFileSync(path.join(ROOT,'sw.js'),'utf8');ok(!/po-suggest|Suggested POs/.test(sh),'one entry in the menu, no page of its own for the suggestions');eq((sh.match(/pageId:'po-create'/g)||[]).length,2,'and one in each of the two phone menus');ok(/'\/js\/po-suggest\.js'/.test(sw),'its file is still kept for offline');}

  s.section('fifty dummy POs: nothing typed is nothing saved, every size has a share, a library value is changed only on a yes');
  {const b=boot();await b.mine();
   const type=(data,value)=>{b.ctx.__t={dataset:data,value};try{b.run('_ponInput({target:__t})');}catch(e){}},S=()=>b.run('_ponS'),start=x=>{b.ctx.__s=form(x);b.run('_ponS=__s');},bad=()=>call(b,'ponCheck',S(),b.F(),'').filter(x=>x[0]==='qty').map(x=>x[1]);
   for(const [d,v,n] of [[{q:'total'},'0','total 0'],[{q:'total'},'','total empty'],[{q:'layers'},'0','layers 0'],[{q:'layers'},'','layers empty']]){
     start({ratio:{S:'1',M:'2',L:'1'},layers:'14',sizes:{S:'14',M:'28',L:'14'},total:'56'});type(d,v);
     eq([S().total,S().sizes,bad().length,/^Put a quantity/.test(bad()[0])],['',{},1,true],n+' means nothing, and the save is refused');}
   start({ratio:{S:'1',M:'2'},layers:'10',sizes:{S:'10',M:'20'},total:'30'});type({r:'S'},'0');eq([S().total,S().sizes],['20',{M:'20'}],'a 0 in a ratio box takes the size off');type({r:'M'},'');eq([S().total,/^Put a quantity/.test(bad()[0])],['',true],'no size in a layer: nothing');
   start({loose:true,ratio:{},layers:'',sizes:{S:'10',M:'37'},total:'47'});type({q:'total'},'0');eq([S().total,S().loose,/^Put a quantity/.test(bad()[0])],['',false,true],'also on old pieces with no ratio');type({q:'total'},'60');ok(Number(S().total)>0&&Object.keys(S().sizes).length>0,'and a total typed after it is laid again',J(S().sizes));b.close();}
  {const F4=a.F({sizes:{on:['S','M','L','XL'],other:[],known:true}}),sug=x=>form(Object.assign({ratio:{S:'2',M:'3',L:'3'},layers:'5',sizes:{S:'10',M:'15',L:'15'},total:'40'},x)),T=(S,n)=>{call(a,'ponTotal',S,n,F4);return S;},all=S=>Object.values(S.ratio).reduce((x,y)=>x+Number(y),0);
   let x=T(sug(),240);ok(['S','M','L','XL'].every(z=>Number(x.sizes[z])>0)&&all(x)<=8&&Number(x.total)>=232,'a bigger total than the app sized: XL gets a share, 8 at most',J([x.ratio,x.total]));
   x=sug();[2,24,240,24].forEach(n=>T(x,n));eq(Object.keys(x.ratio),['S','M','L'],'typed smaller again: the ratio of the app is back');
   x=T(sug(),32);eq(Object.keys(x.ratio),['S','M','L'],'a total no bigger than the app sized keeps its ratio');
   x=T(sug({hand:true}),240);eq([x.ratio,x.total],[{S:'2',M:'3',L:'3'},'240'],'a ratio that was typed is never changed');
   eq(call(a,'ponNoSize',x,F4),['XL'],'and the missing size is named');
   call(a,'ponAdd',x,'XL',F4);ok(x.ratio.XL==='1'&&all(x)<=8&&Number(x.sizes.XL)>0&&Math.abs(Number(x.total)-240)<=4&&x.hand,'one tap adds it, within 8, at the same total',J([x.ratio,x.total]));
   eq(call(a,'ponNoSize',x,F4),[],'then nothing is missing');
   x=T(sug({hand:true,ratio:{S:'',M:''},layers:'',sizes:{},total:''}),60);ok(Number(x.total)>0,'ratio boxes that were emptied: a total typed after it is still laid');
   eq([call(a,'ponNoSize',sug(),a.F({sizes:{on:['XS','S','M','L','XL','2XL'],other:[],known:false}})),call(a,'ponNoSize',sug({type:'sample'}),F4)],[[],[]],'sizes that are not known, and samples: nothing is said');}
  {const LIB=a.F({raw:Object.assign({},ART,{work:{printing:{vendor:'V1'}},seasons:null}),work:{printing:'V1'}}),P=x=>Object.assign(call(a,'ponPick',call(a,'ponBlank','t'),LIB),{over:'no'},x),want=S=>Object.keys(call(a,'ponLib',S,LIB)),asks=S=>call(a,'ponAsks',S,LIB).filter(q=>q.change).map(q=>[q.k,q.go]);
   const x=P({fab:'Fleece 300',colour:'Red',work:{},none:true,seas:['winter'],mades:['S','M']});
   eq([want(x),asks(x)],[['seasons'],[['fab',false],['col',false],['sizes',false],['work',false]]],'a value the library has stays unless it is said; a missing detail is filled');
   call(a,'ponSayLib',x,'work',true,LIB);eq(want(x),['work','seasons'],'"Change in library" sends that one');
   x.work={sublimation:true};x.none=false;eq(want(x),['seasons'],'the choice was for that value: another value is asked again');
   call(a,'ponSayLib',x,'work',true,LIB);call(a,'ponSayLib',x,'work',false,LIB);eq(want(x),['seasons'],'and "Only this PO" takes it back');}

  s.section('what goes to the Product Library with a PO');
  {const BARE=Object.assign({},ART,{images:[],fabricTypes:[],work:null,colour:'',sizeChart:null,approved:null}),FB=x=>a.F(Object.assign({raw:BARE,imgs:[],fabs:[],fab:'',colour:'',work:null,workFrom:'',chart:null,bare:true},x)),P='https://res.cloudinary.com/x/p.jpg';
   const lib=(S,F)=>{return call(a,'ponLib',S,F);},yes=(S,F)=>{call(a,'ponAsks',S,F).filter(q=>q.change).forEach(q=>call(a,'ponSayLib',S,q.k,true,F));return S;},pk=(F,x)=>Object.assign(call(a,'ponPick',call(a,'ponBlank','t'),F),{over:'no'},x);
   let S=pk(FB(),{fab:'Fleece 300',colour:'Red',work:{printing:true},pics:[P],chart:P,seas:['winter']});
   eq(lib(S,FB()),{images:[[],[P]],fabricTypes:[[],['Fleece 300']],colour:['','Red'],work:[null,{printing:{vendor:'Asghar Printing'}}],sizeChart:[null,{img:P,rows:[]}],seasons:[null,['winter']]},'what was missing is filled, with the usual vendor');
   eq(Object.keys(lib(Object.assign(clone(S),{only:{fab:true,col:true,work:true}}),FB())),['images','sizeChart','seasons'],'"Only for this PO" keeps fabric, colour and extra work off the library');
   eq([lib(Object.assign(clone(S),{type:'sample'}),FB()),lib(Object.assign(clone(S),{type:'sample'}),FB({bare:false}))],[{images:[[],[P]]},{}],'a sample gives a missing picture and nothing else');
   eq(lib(pk(a.F({work:{printing:'V1'}}),{colour:'black'}),a.F({raw:Object.assign({},ART,{work:{printing:{vendor:'V1'}}})})),{},'nothing is different: nothing is written, also when a capital differs');
   const TWO=a.F({raw:Object.assign({},ART,{fabricTypes:['Jersey 220','Rib'],work:{printing:{vendor:'V1'},dye:{vendor:'V2'}}})});
   eq(lib(yes(pk(TWO,{fab:'jersey-220 ',colour:'Raw',fin:'Black',work:{printing:true}}),TWO),TWO),{colour:['Black','Raw'],work:[{printing:{vendor:'V1'},dye:{vendor:'V2'}},{printing:{vendor:'V1'}}]},'a change has the old and the new; a vendor that is known stays');
   eq(lib(yes(pk(TWO,{fab:'Fleece 300',colour:'Raw',fin:'Black',work:{printing:true,dye:true}}),TWO),TWO),{fabricTypes:[['Jersey 220','Rib'],['Fleece 300','Rib']]},'garment dye: the colour of the product is the finished one, and a second fabric stays');
   eq(lib(pk(a.F({raw:null})),a.F({raw:null})),{},'a product that left the library: nothing');
   eq(lib(pk(FB(),{fab:'Fleece 300',colour:'Red',work:{sublimation:true}}),FB()).work,[null,{sublimation:{vendor:'Aqib Sublimation'}}],'sublimation is saved with its vendor');eq(call(a,'ponLibSay',{work:[{printing:{vendor:'V1'}},{sublimation:{vendor:'Aqib Sublimation'}}]}),['','extra work from Printing (V1) to Sublimation (Aqib Sublimation)'],'and said, also before the library page knows it');
   const w=call(a,'ponWith',S,FB());eq([w.imgs,w.chart,w.sizes.on],[[P],{img:P,rows:[]},['S','M','L']],'the PO has the new picture and size chart too');
   eq(call(a,'ponWith',Object.assign(clone(S),{mades:['XL','3XL']}),FB()).sizes,{on:['XL'],other:['3XL'],known:true},'and the new sizes');
   eq([call(a,'ponFrom',pk(a.F()),a.F(),'fab'),call(a,'ponFrom',pk(FB({fab:'Fleece',po:{id:'PO-7'}})),FB({fab:'Fleece',po:{id:'PO-7'}}),'fab'),call(a,'ponFrom',S,FB(),'fab'),call(a,'ponFrom',pk(FB()),FB(),'fab')],['From the library','From PO-7. Check it','Typed now',''],'where a detail comes from');}
  {const P='https://res.cloudinary.com/x/p.jpg',BARE=Object.assign({},ART,{images:[],approved:null,work:{printing:{vendor:'V1'}},updatedAt:'2026-12-01T00:00:00.000Z',log:[]});
   const lb=async(art,o)=>{const b=boot({art});b.run('_plibD={P:{},art:{GP001:'+J(art)+'},shop:{},season:{},sea:{list:null},tg:{lists:{}},trims:{},sold:{}};_plibM=null;plibCanEdit=()=>true;getProductCatalog=()=>[]');b.save=async()=>{b.ctx.__o=b.ctx.__o||Object.assign({id:'PO-1',code:'GP001',name:'Orbit Tee',want:{images:[[],[P]]},theirs:[],sample:false},o);return b.run('_ponLibSave(__o)');};b.a=()=>b.f.store.get('articles/GP001');return b;};
   let b=await lb(BARE),r=await b.save();eq([r,b.a().images,b.a().approved&&b.a().approved.by,b.a().log.map(l=>l.f)],['',[P],'afnan',['images','approved']],'the missing picture is saved with its line in the log, and the product is approved');
   b=await lb(Object.assign({},BARE,{fabricTypes:[]}));r=await b.save();eq([r,b.a().images,b.a().approved],['',[P],null],'something important is still missing: saved, not approved');
   b=await lb(BARE,{sample:true});await b.save();eq([b.a().images,b.a().approved],[[P],null],'a sample is no approval');
   b=await lb(BARE,{want:{images:[[],[P]],colour:['Black','Red']}});b.f.put('articles/GP001',Object.assign({},BARE,{colour:'Blue'}));r=await b.save();eq([r,b.a().images,b.a().colour,b.ctx.__o.theirs],['',[P],'Blue',[['colour','Blue']]],'somebody changed the colour meanwhile: theirs stays and is said, the rest is saved');
   b=await lb(BARE);b.ctx.navigator.onLine=false;r=await b.save();ok(/No connection/.test(r)&&b.a().images.length===0&&Object.keys(b.ctx.__o.want).length===1,'no connection: not saved, said, and kept',r);b.ctx.navigator.onLine=true;eq([await b.save(),b.a().images],['',[P]],'tried again: saved');
   b=await lb(BARE);b.box.lose=1;r=await b.save();ok(r,'a lost answer is not called saved');eq([await b.save(),b.a().images,b.a().log.length],['',[P],2],'and tried again it is not written twice');}
  {const it={make:200,sizes:Object.entries({XS:30,S:50,M:80,L:50,XL:15,'2XL':10}).map(([z,make])=>({z,make}))},f=call(a,'powFit',it,null,0);
   ok(/^Not exact, because of the 8 in a layer: /.test(call(a,'powFitOff',f))&&call(a,'powFitSay',f).some(x=>/^Not exact/.test(x)),'a fit more than 10% away says so in numbers',call(a,'powFitOff',f));
   eq(call(a,'powFitOff',call(a,'powFit',{make:60,sizes:[{z:'S',make:30},{z:'M',make:30}]},null,0)),'','an exact one says nothing');}

  s.section('review of 04f781ea: what was wrong stays right');
  {const press=(b,data)=>{b.ctx.__b={closest:q=>q==='button'?b.ctx.__b:null,getAttribute:()=>null,dataset:data};return b.run("_ponClick({composedPath:()=>[{id:'pon-form'}],target:__b})");};
   const lib=async(art,x)=>{const b=boot();await b.mine();b.run('_ponOut=()=>{};_ponReplay2=0');b.run('_plibD={P:{},art:{GP001:'+J(art)+'},shop:{},season:{},sea:{list:null},tg:{lists:{}},trims:{},sold:{}};_plibM=null;plibCanEdit=()=>true;getProductCatalog=()=>[];_posLoadAt=1;_posLoadFailed=[]');b.run('allPOs='+J(x||[]));b.pick=()=>b.run('_ponS.code="GP001";ponPick(_ponS,_ponF());_ponS.dirty=true;_ponS.on=true');return b;},S1=b=>b.run('_ponS');
   const BASE=Object.assign({},ART,{work:{printing:{vendor:'V1'}},colour:'Black'});
   /* 1 */
   {const b=await lib(BASE,[{id:'PO-9',code:'GP001',name:ART.name,flow:2,sheetVersion:1,poStatus:'complete',currentStage:'completed',qty:40,sizes:{},jobCopies:{printing:true},fabric:'Old fleece',ts:1}]);b.pick();b.run("Object.assign(_ponS,{ratio:{S:'1',M:'1'},layers:'20',over:'no'});ponCount(_ponS)");
    try{press(b,{do:'last'});}catch(e){}   // the drawing after it has no page here
    eq([S1(b).total,S1(b).sizes,S1(b).ratio,S1(b).fab],['40',{S:'20',M:'20'},{S:'1',M:'1'},'Old fleece'],'"Use last settings" of a PO without sizes leaves the pieces alone');
    ok(call(b,'ponCheck',Object.assign(form(),{total:'40',sizes:{}}),b.F()).some(x=>x[0]==='qty')&&call(b,'ponCheck',Object.assign(form(),{total:'0'}),b.F()).some(x=>x[0]==='qty'),'and pieces that are not in the sizes, or none at all, stop the save');b.close();}
   /* 3 */
   {const b=await lib(BASE),NEW=Object.assign({},BASE,{fabricTypes:['Fleece 300'],colour:'Navy',work:{embroidery:{vendor:'V9'}}}),turn=x=>b.run('_plibD.art.GP001='+J(x)+';_plibM=null'),want=()=>b.run('ponLib(_ponS,_ponF())');
    b.pick();turn(NEW);eq(want(),{},'a colleague corrected fabric, colour and extra work: what was only filled in here is not written back');
    b.run('ponSync(_ponS,_ponF())');eq([S1(b).fab,S1(b).colour,S1(b).work,S1(b).none,want()],['Fleece 300','Navy',{embroidery:true},false,{}],'and the boxes that nobody touched follow the library');
    eq(S1(b).news,['The Product Library changed after you picked this product: fabric type is Fleece 300 now, it was Jersey 220; colour is Navy now, it was Black; extra work is Embroidery now, it was Printing.'],'which is said');b.run('ponSync(_ponS,_ponF())');eq(S1(b).news.length,1,'once');
    const c=await lib(BASE);c.pick();c.run("_ponS.fab='Rib 200';ponSayLib(_ponS,'fab',true,_ponF())");c.run('_plibD.art.GP001='+J(NEW)+';_plibM=null;ponSync(_ponS,_ponF());ponSync(_ponS,_ponF())');eq([S1(c).fab,S1(c).colour,c.run('ponLib(_ponS,_ponF())')],['Rib 200','Navy',{fabricTypes:[['Jersey 220'],['Rib 200']]}],'what was typed stays, and is offered against the value from before: the save then finds the change');
    eq(S1(c).news.length===1&&/fabric type is Fleece 300 there now, and this PO keeps yours/.test(S1(c).news[0]),true,'and that is said too');
    c.f.put('articles/GP001',NEW);c.ctx.__o={id:'PO-1',code:'GP001',name:'x',want:c.run('ponLib(_ponS,_ponF())'),theirs:[],sample:true};eq([await c.run('_ponLibSave(__o)'),c.f.store.get('articles/GP001').fabricTypes,c.ctx.__o.theirs],['',['Fleece 300'],[['fabricTypes','Fleece 300']]],'the colleague is not written over');
    const d=await lib(BASE);d.pick();d.run('_plibD.art.GP001='+J(Object.assign({},BASE,{work:{printing:{vendor:'V1'},dye:{vendor:'V2'}}}))+';_plibM=null;ponSync(_ponS,_ponF())');eq([S1(d).work,S1(d).colour,S1(d).fin],[{printing:true,dye:true},'','Black'],'garment dye was added there: the colour is the finished one');[b,c,d].forEach(x=>x.close());}
   /* 4 */
   {const b=await lib(Object.assign({},BASE,{sizes:[]}));b.pick();b.run('ponTotal(_ponS,120,_ponF())');const T=z=>{try{press(b,{mzt:z});}catch(e){}const S=S1(b);return[S.sizes,S.total];};
    eq([S1(b).total,T('S'),T('M'),T('L'),T('XL')],['120',[{S:'120'},'120'],[{S:'40',M:'80'},'120'],[{S:'24',M:'48',L:'48'},'120'],[{S:'20',M:'40',L:'40',XL:'20'},'120']],'sizes ticked one at a time: the 120 pieces are laid over them each time');
    ok(/The sizes changed, so the pieces are laid again: S 20, M 40, L 40, XL 20, 120 pieces/.test(call(b,'ponSaid',S1(b))),'and it is said',call(b,'ponSaid',S1(b)));eq([T('L')[1],T('L')],['120',[{S:'20',M:'40',L:'40',XL:'20'},'120']],'a size off and on again: as it was');
    b.run("Object.assign(_ponS,{ratio:{S:'3',M:'2',L:'1',XL:'1'},layers:'10',typed:''});ponCount(_ponS)");T('L');eq([T('L'),S1(b).ratio,call(b,'ponSaid',S1(b))===''],[[{S:'30',M:'20',L:'10',XL:'10'},'70'],{S:'3',M:'2',L:'1',XL:'1'},false],'a ratio that was typed comes back too');b.close();}
   /* 6, 7 */
   {const art=Object.assign({},BASE,{images:[],updatedAt:'x',log:[]}),P='https://res.cloudinary.com/x/p.jpg',b=boot();await b.mine();b.f.put('articles/GP001',art);b.f.put('articles/GP002',Object.assign({},art,{code:'GP002',colour:'Blue'}));b.run('plibCanEdit=()=>true;getProductCatalog=()=>[];_plibD=null;_plibM=null');let loads=0;
    b.ctx._plibLoad=async()=>{loads++;b.run('_plibD={P:{},art:{GP001:'+J(art)+',GP002:'+J(Object.assign({},art,{code:'GP002',colour:'Blue'}))+'},shop:{},season:{},sea:{list:null},tg:{lists:{}},trims:{},sold:{}};_plibM=null');};b.run('_plibLoad=globalThis._plibLoad||_plibLoad');
    const L=(code,want,x)=>({lib:Object.assign({id:'PO-1',code,name:code,want,theirs:[],sample:false},x),why:'x'});b.run('_ponS.owe='+J([L('GP001',{images:[[],[P]]}),L('GP002',{colour:['Black','Red'],images:[[],[P]]}),L('GP001',{},{mark:true})]));
    await b.run('_ponSendOwed()').catch(()=>{});eq([b.run('_ponS.owe.length'),b.f.store.get('articles/GP001').images,!!b.f.store.get('articles/GP001').approved,b.f.store.get('articles/GP002').images],[0,[P],true,[P]],'owed after a refresh: the library is waited for, each one is done, the approval too');
    ok(b.toasts.some(t=>/theirs stays: colour, Blue/.test(t))&&b.run('_ponOwedNews.length')===1,'a later try says that a colleague\'s value stayed',b.toasts);
    b.run('_ponS.owe='+J([L('GP001',{colour:['Black','Red']}),L('GP002',{leadDays:[null,3]})])+';__real=_plibWrite;_plibWrite=async j=>{if(j[0].code==="GP001")throw new Error("x");return __real(j,true);}');await b.run('_ponSendOwed()').catch(()=>{});
    eq([b.run('_ponS.owe.map(o=>[o.lib.code,o.busy,!!o.why])'),b.f.store.get('articles/GP002').leadDays],[[['GP001',false,true]],3],'one that breaks is kept with its reason and can be tried again; the next one is sent');b.close();}
   /* 2 */
   {const b=boot(),S=form({notes:'at the press'}),Z=call(b,'ponFrozen',S);S.ratio.S='9';S.notes='typed later';b.run('ponCount')(S);const r=await make(b,Z);eq([r.po?r.po.notes:b.f.store.get('pos/PO-121').notes,b.f.store.get('pos/PO-121').sizes.S,S.tried],['at the press',10,['PO-121']],'what was in the form at the press is saved, and the form knows the number that was tried');}
  }

  s.section('source');
  {const src=fs.readFileSync(path.join(ROOT,'js/po-work-core.js'),'utf8')+fs.readFileSync(path.join(ROOT,'js/po-new.js'),'utf8'),css=fs.readFileSync(path.join(ROOT,'css/workbench.css'),'utf8');
   ok(!/\b(alert|confirm|prompt)\(/.test(src),'no browser dialogs');ok(!/wash(ed|ing)[^:k]/i.test((src.match(/>[^<>${}]*</g)||[]).join(' ')),'the words on the screen say garment dye');
   {const set=new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map(m=>m[1]).filter(v=>!/^--(wb-|prs-|n$|v$|zn$)/.test(v)));eq([...set],[],'it sets no variable of the app');}
   ok(!/blur\(/.test(css),'no blur');}
  return s;
};
