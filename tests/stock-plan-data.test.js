/* js/stock-plan-data.js: the stock plan built from what Inventory Intel and the Product library hold, on the real shopify.js with invented products.
   Today is 2026-12-25 (Pakistan). Stock records of 70 days, built with the page's own fold. Returns are synced on every line. Hand numbers are in the comments.
   Also: the sizes in stock survive the fold and the device copy, the rest of the history is unchanged, and nothing is read from the database. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {loadApp,suite}=require('./harness');
const J=JSON.stringify,F=f=>fs.readFileSync(path.join(__dirname,'../js',f),'utf8'),SI=F('shopify.js'),AD=F('stock-plan-data.js');
const TODAY='2026-12-25',N0=Date.parse(TODAY)/864e5,D=n=>new Date((N0+n)*864e5).toISOString().slice(0,10);
/* The state. H1 hoodie, winter, printed on its record: S in stock on the first 10 of the last 30 days only, 4 a day; M empty all 70 days; L always in stock, 1 a day, 200 left.
   T1 tee, all year, ignored. B1 no season. X1 archived, nothing left. */
function state(A,o){
  o=o||{};
  const R=c=>A.run(c),lines=[],prods=[],snaps=[];let id=0;
  const li=(sku,q,n,x)=>lines.push(Object.assign({order_id:++id,line_item_id:id,sku,quantity:q,price:3000,order_created_at:D(n)+'T12:00:00+05:00',financial_status:'paid',status_synced_at:'x'},x));
  const pr=(c,z,x)=>prods.push(Object.assign({_id:c+z,sku:c+'-'+z,product_title:'Name of '+c,product_type:'Hoodie',size:z,color:'Black',price:'3000',status:'active',published_at:'2025-10-01T10:00:00+05:00'},x));
  ['S','M','L','XXL'].forEach(z=>pr('GH901',z));pr('GP901','M',{product_type:'Graphic Tee'});pr('GP902','M',{product_type:'Graphic Tee'});pr('GP903','M',{status:'archived',product_type:'Graphic Tee'});
  li('GP902-M',1,-400);
  for(let n=-70;n<0;n++){
    const s=n>=-30&&n<-20?1:0;                                                         // S: at the close of days -30..-21; so it could be bought on -30..-20 = 11 days (day -20 opens with stock)
    if(s)li('GH901-S',4,n);li('GH901-L',1,n);li('GP901-M',2,n);
    snaps.push({date:D(n),snapshot_at:D(n)+'T17:00:00Z',items:{1:{sku:'GH901-S',available:s?20:n>=-20&&n<-5?0:-3},2:{sku:'gh901-m',available:0},3:{sku:'GH901-L',available:200},4:{sku:'GP901-M',available:9},5:{sku:'GP902-M',available:6},6:{sku:'GP903-M',available:0},7:{sku:'GH901-XXL',available:5}}});
  }
  li('GH901-L',5,-10,{financial_status:'refunded'});li('GH901-L',7,-10,{financial_status:'voided'});li('GH901-L',4,-40,{refunded_quantity:3});
  if(o.lines)o.lines(li);
  A.ctx.__s={lines,prods,snaps:o.snaps?o.snaps(snaps):snaps};
  R('_siPktDate=function(off){return _siAxDayStr(_siAxDayNum("'+TODAY+'")+(off||0));};_siNow=function(){return Date.parse("'+TODAY+'T10:00:00Z");}');
  R('_siProducts=__s.prods;_siLineItems=__s.lines;_siOrders=[];_siSnapshot={date:"'+TODAY+'",items:Object.assign({},__s.snaps[__s.snaps.length-1].items)};_siLoaded=true;_siAxCache=null;'
    +'{const ins=new Map();_siHist=_siAxHistoryFromFolds(__s.snaps.map(_siAxFoldDoc),ins);_siHistIn=ins;}_siHistState="ok";'
    +'_siMetaState="ok";_siMeta=new Map([["GP901",{code:"GP901",ignoreForever:true}],["GP902",{code:"GP902",season:"winter"}]]);_siPoState="ok";_siPoVer++;'
    +'_siPoByCode=new Map([["GH901",[_siPoClean("PO-9",{id:"PO-9",flow:2,code:"GH901",qty:12,ts:Date.parse("'+D(-3)+'T08:00:00Z"),createdAt:"'+D(-3)+'",sizes:{S:10,L:2}}),_siPoClean("PO-8",{id:"PO-8",code:"GH901",qty:500,createdAt:"'+D(-5)+'",sizes:{S:500}})]]])');
  if(o.lib!==false)R('_plibD='+J({P:{},shop:{},season:{},sea:{list:null},tg:{lists:{}},art:{
    GH901:{code:'GH901',name:'Name of GH901',active:true,approved:{by:'x'},seasons:['winter'],work:{printing:{vendor:'V'}},tags:{design:['Printed']}},
    GP901:{code:'GP901',name:'Name of GP901',active:true,seasons:['spring','summer','autumn','winter']},
    GP902:{code:'GP902',name:'Name of GP902',active:true}}})+';_plibM=null');
  return A;
}
function app(o){
  o=o||{};let reads=0;const ls={};
  const A=loadApp({files:['js/ph-core.js','js/por-core.js','js/trims.js','js/product-library.js','js/product-library-edit.js','js/stock-calc.js'],globals:Object.assign({getDocs:async()=>{reads++;return{docs:[],forEach(){}};},getDoc:async()=>{reads++;return{exists:()=>false};},allPOs:[],
    localStorage:{getItem:k=>ls[k]==null?null:ls[k],setItem:(k,v)=>{ls[k]=String(v);},removeItem:k=>{delete ls[k];}}},o.globals||{})});
  vm.runInContext(o.si||SI,A.ctx,{filename:'shopify.js'});vm.runInContext(o.ad||AD,A.ctx,{filename:'stock-plan-data.js'});
  return Object.assign(state(A,o),{reads:()=>reads,ls});
}
async function checks(si,ad){
  const o={},A=app({si,ad}),r=A.run('stkPlanNow()'),h=r.by.get('GH901')||{sizes:[]},z=n=>h.sizes.find(x=>x.z===n)||{};
  o['only what is sold or in stock: 3 products, the archived empty one is left out']=r.T.all===3;
  // S: 11 days it could be bought, 40 sold. Before returns.
  o['S: 40 sold on 11 days in stock (the day after its last stock counts)']=z('S').on===11&&z('S').sold===40;
  // L: the last 30 days in stock, 1 a day = 30, plus the 5 that came back later (counted as sold before returns), the voided 7 not
  o['L: 30 days, 35 sold before returns; a voided order is not a sale']=z('L').on===30&&z('L').sold===35;
  o['M: empty all month: 0 days, no pace, no number']=z('M').on===0&&z('M').pace===null&&z('M').make===null&&z('M').empty===true;
  o['XXL is shown as 2XL, in stock and never sold: a pace of 0, which is known']=z('2XL').q===5&&z('2XL').on===30&&z('2XL').pace===0;
  o['stock below 0 is kept: S -3, 3 pieces owed']=z('S').q===-3&&h.owed===3;
  // returns, orders of 35 to 90 days ago: GH901 ordered 36 + 4 = 40, back 3 (the 5 back of 10 days ago are too young). GP901 72, GP902 0. Shop 3 / 112.
  const share=3/112,ret=(3+20*share)/(40+20);
  o['returns of 35 to 90 days ago: 3 of 40 ordered, steadied by the shop (3 of 112)']=h.p.ord===40&&h.p.rtd===3&&Math.abs(r.returns-share)<1e-9&&Math.abs(h.returns-ret)<1e-9;
  o['making: 13 days from the work on its library record']=h.making.days===13&&h.making.sure===true;
  // S: pace 40 / 11 x keep, 37 days, PO of 10 raised 3 days ago arrives in 10: 3 go to waiting customers, 7 are sold in the 3 days until a new PO -> pace x 24 = 83 (3.64 x .941 = 3.42 -> 82.1 -> 83)
  o['S: the open PO is taken off by its own sizes and pays the waiting orders first']=z('S').po===10&&z('S').make===Math.ceil(40/11*(1-ret)*24);
  o['L: 200 in stock, left when winter ends in 37 days']=z('L').left===Math.floor(200-35/30*(1-ret)*37)&&r.sell.end[0].code==='GH901';
  o['an old-style PO of 500 on the same product is in no quantity: it is only named beside it']=h.p.pos.length===1&&h.onOrder===12&&J(h.p.oldPos)===J([{id:'PO-8',q:500}]);
  o['the PO is named on the product']=h.onOrder===12&&h.why.some(w=>/12 pieces are on an open PO/.test(w.t));
  o['ignored: GP901 is in no list, only in ignored']=r.ignored.length===1&&r.ignored[0].code==='GP901'&&!r.sell.long.concat(r.sell.end,r.make.small,r.make.now,r.sell.dead).some(i=>i.code==='GP901');
  o['no season: GP902 is missing, its old mark is only a hint']=r.missing.some(m=>m.code==='GP902'&&m.why==='No season yet'&&m.hint==='Winter')&&!r.items.some(i=>i.code==='GP902');
  o['what is known is said: everything here']=r.state.sizeDaysOk&&r.state.library&&r.state.returns&&r.state.pos==='ok'&&r.state.ignore==='ok'&&r.state.stock===TODAY&&r.state.sizeDays===30;
  o['months are counted before returns: all 119 ordered pieces of GH901']=Object.values(h.p.months).reduce((a,b)=>a+b,0)===119;
  o['nothing is read from the database and nothing is written']=A.reads()===0&&A.state.writes.length===0&&A.state.batches.length===0;
  o['the same data gives the same plan object; another careful count gives another, from the same input']=A.run('stkPlanNow()===stkPlanNow()&&stkPlanNow({slow:.5})!==stkPlanNow()&&stkPlanNow({slow:.5}).items[0].p===stkPlanNow().items[0].p');
  A.run('_siMeta.set("GP901",{code:"GP901"});_siIgVer++');
  o['a restored product comes back at once']=A.run('stkPlanNow()').ignored.length===0;
  // ── what is missing ──
  A.run('_siPoState="error";_siPoVer++');let m=A.run('stkPlanNow()');
  o['open POs not read: said on the product and in the state, not counted as none']=m.state.pos==='error'&&m.by.get('GH901').why.some(w=>/could not be read/.test(w.t));
  const u=app({si,ad,lib:false}),up=u.run('stkPlanNow()');
  o['library not on this device: every product waits for its season, none is counted']=up.state.library===false&&up.items.length===0&&up.missing.length===2;
  o['before the page has loaded there is no plan']=u.run('_siLoaded=false,stkPlanNow()')===null;
  const f=app({si,ad});f.run('_siHistIn=new Map([..._siHistIn].slice(-15))');m=f.run('stkPlanNow()');
  o['a device copy from before the sizes were kept (14 known days): days in stock not known, nothing counted as 0']=m.state.sizeDaysOk===false&&m.by.get('GH901').make===null&&/days in stock are not known/.test(m.missing.find(x=>x.code==='GH901').why);
  const g=app({si,ad});g.run('_siHistIn.delete("'+D(-15)+'")');
  o['one missing stock day: it and the day after are left out on both sides (L still finds 30 days further back)']=(x=>x.on===30&&x.sold===35)(g.run('stkPlanNow()').by.get('GH901').sizes.find(x=>x.z==='L'));
  const nr=app({si,ad});nr.run('_siLineItems.forEach(l=>{delete l.status_synced_at;});_siAxCache=null');m=nr.run('stkPlanNow()');
  o['returns not synced: null, not 0%']=m.returns===null&&m.state.returns===false&&m.by.get('GH901').returns===null;
  // ── extra work ──
  const sb=app({si,ad});sb.run("_plibD.art.GH901.work={sublimation:{vendor:'V'}};_plibM=null");o['sublimation on the record: 3 days more']=sb.run('stkPlanNow()').by.get('GH901').making.days===13;
  const st=app({si,ad});st.run("Object.assign(_plibD.art.GH901,{work:null,tags:{design:['Printed'],method:['Sublimation']}});_plibM=null");o['tagged Printed and only by sublimation: one job, not two']=(m=>m.days===13&&!m.sure)(st.run('stkPlanNow()').by.get('GH901').making);
  // ── a PO under the same code with another product's name ──
  const nm=app({si,ad,globals:{allPOs:[{id:'PO-9',code:'GH901',name:'Another product',qty:12,ts:1},{id:'PO-8',code:'GH901',name:'Another product',qty:500,ts:1}]}}),nh=nm.run('stkPlanNow()').by.get('GH901');
  o['a PO of another product on this code is not on order here, as New PO says']=nh.onOrder===0&&nh.p.pos.length===0&&nh.p.oldPos.length===0;
  // ── the library copy of the device ──
  const c=app({si,ad,lib:false});c.ctx.window.siCache={get:async k=>k==='plib2'?{value:JSON.parse(J({P:{},art:{GH901:{code:'GH901',name:'Name of GH901',seasons:['winter']}}}))}:null};
  const got=await c.run('stkLibrary()');
  o['stkLibrary takes the copy on the device, without a read; its season counts, marked as not approved']=got===true&&c.reads()===0&&(i=>i&&i.p.seasonOk===false&&i.made)(c.run('stkPlanNow()').by.get('GH901'));
  // ── the fold ──
  const fold=JSON.parse(A.run('JSON.stringify(_siAxFoldDoc(__s.snaps[45]))'));
  o['the fold keeps the sizes in stock by code']=J(fold.ins)===J([['GH901','S L XXL'],['GP901','M'],['GP902','M']]);
  o['the history itself is the same with and without the sizes']=A.run('(()=>{const s=h=>JSON.stringify(h,(k,v)=>v instanceof Map?[...v]:v),f=__s.snaps.map(_siAxFoldDoc),g=f.map(x=>{const y=Object.assign({},x);delete y.ins;return y;});return s(_siAxHistoryFromFolds(f,new Map()))===s(_siAxHistoryFromFolds(g));})()');
  A.run('_siHistCacheWrite(__s.snaps.map(_siAxFoldDoc),Date.now())');
  const kept=JSON.parse(A.ls['groovy-si-histfold']).folds;
  o['the device copy keeps the sizes for 65 days only, and every day itself']=kept.length===69&&kept.filter(x=>x.ins).length===64&&kept.every(x=>x.sums.length===4);
  return o;
}
module.exports=async function(){
  const s=suite('stock plan data');s.section('the plan from the loaded records');
  const o=await checks(SI,AD);Object.keys(o).forEach(k=>s.ok(k,o[k]===true));
  s.section('each rule broken once');
  const brk=async(name,from,to,label)=>{
    const inAd=AD.split(from).length===2;if(!inAd&&SI.split(from).length!==2){s.ok('break "'+name+'": its text stands once',false);return;}
    let r;try{r=await checks(inAd?SI:SI.replace(from,to),inAd?AD.replace(from,to):AD);}catch(e){s.ok('break "'+name+'" runs',false,e.message);return;}
    const k=Object.keys(r).find(x=>x.startsWith(label));s.ok('break "'+name+'" is caught',!!k&&r[k]!==true,label);
  };
  await brk('sales on days out of stock divide by 30',"if(s>0||stock&&(","if(true||stock&&(",'S: 40 sold');
  await brk('pieces that came back are not a sale',"if(!_siIsBack(x))return;","return;",'L: 30 days');
  await brk('voided orders are sales',"if(!_siIsBack(x))return;","",'L: 30 days');
  await brk('young orders judge returns','d<=retTo)rtd','d<today)rtd','returns of 35 to 90');
  await brk('stock below 0 becomes 0',"+(Number(x.available)||0)","+Math.max(0,Number(x.available)||0)",'stock below 0');
  await brk('an old-style PO counts','_siPoOpenFor(a.code,today)','(p=>Object.assign({},p,{qty:p.qty+p.legacy.reduce((s,x)=>s+x.qty,0),open:p.open.concat(p.legacy)}))(_siPoOpenFor(a.code,today))','an old-style PO of 500');
  await brk('PO sizes dropped',"sizes:(raised.get(o.id)||{}).sizes||null","sizes:null",'S: the open PO');
  await brk('ignore list not asked','ignored:_siIgnored(a.code)','ignored:false','ignored:');
  await brk('old mark used as a season','seasons:it&&it.seasons||null','seasons:it&&it.seasons&&it.seasons.length?it.seasons:old?[old]:null','no season');
  await brk('unread POs are none',":null,\n      oldPos",":[],\n      oldPos",'open POs not read');
  await brk('unknown days are 0','known<STKD_KNOWN?{on:null,sold:null}:','','a device copy');
  await brk('unsynced returns are 0%','ord:synced?ord:null,rtd:synced?rtd:null','ord,rtd:0','returns not synced');
  await brk('sizes lost in the fold','ins:[...ins]};','};','the fold keeps');
  await brk('all sizes kept on the device',"f.ins&&String(f.date)<insLim?","false?",'the device copy');
  await brk('the plan forgets the ignore list changed','_siIgKey(),_siMetaState','_siMetaState','a restored product');
  return s;
};
module.exports.app=app;
