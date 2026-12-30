/* js/gvd-core.js: the pure half of the shared data layer (docs/claude/data-layer.md).
   Held: gvdBalance equals the OLD store.js getBalance and gvdStockStatus the old getStatus on 36 item shapes (the old functions are copied VERBATIM below as the oracle);
   the low-stock default is 200 on every path (the old _thresholdOf said 500: the one deliberate difference, shown below); gvdFabricLevel equals _fabAlertLevel and gvdFabricTotals the gatepass.js sums;
   gvdPoStage returns exactly what phStageOf returns; gvdMergeProduct precedence; gvdCheckExpect.
   NOT proved: that live Firestore data has no shape outside these fixtures. */
'use strict';
const path=require('path');
const {suite,ROOT}=require('./harness');
const G=require(path.join(ROOT,'js/gvd-core.js'));
const PH=require(path.join(ROOT,'js/ph-core.js'));

/* ---- ORACLE, js/store.js on origin/main, verbatim. Delete with the callers' switch to gvd*. ---- */
const _storeNum=v=>Math.round((parseFloat(v)||0)*1e6)/1e6;
function getBalance(item){
  if(item.sizeSpecific)return _storeNum(Object.values(item.sizes||{}).reduce((s,v)=>s+_storeNum(v),0));
  return _storeNum(item.balance);
}
function _thresholdOf(item){   // main: 500 when unset
  return(item&&item.lowStockThreshold!=null)?item.lowStockThreshold:500;
}
function getStatus(item){const b=getBalance(item);if(b<=0)return'red';if(b<_thresholdOf(item))return'amber';return'green';}
// origin/claude/fix-store-low-default (174209a1): the same, with the one default 200
function _thresholdOf200(item){return(item&&item.lowStockThreshold!=null)?item.lowStockThreshold:200;}
function getStatus200(item){const b=getBalance(item);if(b<=0)return'red';if(b<_thresholdOf200(item))return'amber';return'green';}
/* ---- ORACLE, js/fabric.js _fabAlertLevel, verbatim ---- */
function _fabAlertCfg(s){const t=(s&&s.thresholds)||{};return{t1:Number(t.t1)||50,t2:Number(t.t2)||25,t3:Number(t.t3)||10};}
function _fabAlertLevel(s){
  const w=(s&&s.totalWeight)||0;const{t1,t2,t3}=_fabAlertCfg(s);
  if(w<=0)return{label:'Out of stock',color:'#6b7280',dot:'#9ca3af'};
  if(w<=t3)return{label:'Critical',color:'#dc2626',dot:'#dc2626'};
  if(w<=t2)return{label:'Very low',color:'#ea580c',dot:'#ea580c'};
  if(w<=t1)return{label:'Low',color:'#b45309',dot:'#f59e0b'};
  return{label:'OK',color:'#16a34a',dot:'#16a34a'};
}
/* ---- ORACLE, js/gatepass.js ~2086, verbatim ---- */
function gpTotals(rolls){
  const inStock=rolls.filter(r=>(r.status||'in_stock')==='in_stock');
  const reserved=rolls.filter(r=>r.status==='reserved');
  return{totalWeight:parseFloat(inStock.reduce((s,r)=>s+(r.weight||0),0).toFixed(2)),
    reservedWeight:parseFloat(reserved.reduce((s,r)=>s+(r.weight||0),0).toFixed(2)),
    rollsCount:inStock.length,reservedCount:reserved.length};
}

module.exports=async function(){
  const s=suite('gvd-core');

  s.section('golden: gvdBalance / gvdStockStatus against the old store.js functions');
  const items=[
    {balance:0},{balance:1},{balance:199},{balance:200},{balance:201},{balance:499},{balance:500},{balance:501},{balance:100000},{balance:-5},
    {balance:'250'},{balance:'abc'},{balance:null},{},{balance:12.3456789},{balance:0.1+0.2},
    {balance:300,lowStockThreshold:0},{balance:1,lowStockThreshold:0},{balance:300,lowStockThreshold:300},{balance:299,lowStockThreshold:300},{balance:5,lowStockThreshold:10},{balance:600,lowStockThreshold:1000},{balance:50,lowStockThreshold:null},
    {sizeSpecific:true,sizes:{S:100,M:100,L:100}},{sizeSpecific:true,sizes:{S:0,M:0}},{sizeSpecific:true,sizes:{}},{sizeSpecific:true},{sizeSpecific:true,sizes:{S:'50',M:'x',L:70.5}},
    {sizeSpecific:true,sizes:{S:150,M:100},lowStockThreshold:200},{sizeSpecific:true,sizes:{S:150,M:100},lowStockThreshold:250},{sizeSpecific:true,sizes:{S:1,M:2},balance:900},
    {sizeSpecific:false,sizes:{S:900},balance:40},{balance:400,lowStockThreshold:undefined},{balance:'',lowStockThreshold:100},{balance:150,lowStockThreshold:150},{balance:1e6}
  ];
  s.ok('at least 30 shapes',items.length>=30,String(items.length));
  items.forEach((it,i)=>{
    const lab='#'+i+' '+JSON.stringify(it);
    s.eq('balance '+lab,G.gvdBalance(it),getBalance(it));
    s.eq('status = old status with the one default 200 '+lab,G.gvdStockStatus(it),getStatus200(it));
    if(it.lowStockThreshold!=null)s.eq('status = main getStatus when a threshold is set '+lab,G.gvdStockStatus(it),getStatus(it));
  });
  s.ok('the old main status really differs on an unset item between 200 and 500 (the bug this settles)',getStatus({balance:300})==='amber'&&G.gvdStockStatus({balance:300})==='green');
  s.eq('gvdBalance(null) reads 0 (getBalance would throw)',G.gvdBalance(null),0);

  s.section('golden: gvdBalance = the old stock-on-hand copy of js/product-library-trims.js (_plibItStock, parseInt on sizes)');
  const oldTrimStock=i=>i.sizeSpecific?Object.values(i.sizes||{}).reduce((n,x)=>n+(parseInt(x)||0),0):Number(i.balance)||0;
  const whole=v=>v==null||v===''||!Number.isFinite(Number(v))||Number.isInteger(Number(v));   // a non-number reads 0 on both sides
  items.filter(it=>whole(it.balance)&&Object.values(it.sizes||{}).every(whole)).forEach((it,i)=>
    s.eq('trims stock = gvdBalance on whole-number stock #'+i,G.gvdBalance(it),oldTrimStock(it)));
  s.eq('the one difference: a size with a fraction. Old trims copy cut it to 2 (parseInt), the Store shows 2.5',JSON.stringify([oldTrimStock({sizeSpecific:true,sizes:{S:2.5}}),G.gvdBalance({sizeSpecific:true,sizes:{S:2.5}})]),'[2,2.5]');

  s.section('threshold default 200 on every path');
  s.eq('GVD_STORE_DEFAULT_LOW',G.GVD_STORE_DEFAULT_LOW,200);
  s.eq('thresholdOf({})',G.gvdThresholdOf({}),200);
  s.eq('thresholdOf(null)',G.gvdThresholdOf(null),200);
  s.eq('thresholdOf(undefined)',G.gvdThresholdOf(),200);
  s.eq('thresholdOf null threshold',G.gvdThresholdOf({lowStockThreshold:null}),200);
  s.eq('explicit 0 stays 0 (never flag)',G.gvdThresholdOf({lowStockThreshold:0}),0);
  s.eq('explicit 75 stays 75',G.gvdThresholdOf({lowStockThreshold:75}),75);
  s.eq('balance 199 unset is amber',G.gvdStockStatus({balance:199}),'amber');
  s.eq('balance 200 unset is green',G.gvdStockStatus({balance:200}),'green');
  s.eq('sized item unset: 199 total amber',G.gvdStockStatus({sizeSpecific:true,sizes:{S:99,M:100}}),'amber');
  s.eq('threshold 0 and balance 1 is green',G.gvdStockStatus({balance:1,lowStockThreshold:0}),'green');

  s.section('product merge precedence');
  const art={id:'GB001',code:'gb001',name:'Library name',images:['a.jpg','b.jpg'],active:true};
  const shop={id:'GB001',title:'Shop title',titles:['T1'],img:'shop.jpg'};
  const leg={code:'GB001',name:'Custom name'},cat={code:'GB001',name:'Static name'};
  const all=G.gvdMergeProduct({article:art,shop,legacy:leg,catalog:cat});
  s.eq('code upper-cased',all.code,'GB001');
  s.eq('article name wins',all.name,'Library name');
  s.eq('image: article first',all.image,'a.jpg');
  s.eq('sources in fixed order',all.sources.join(','),'article,shop,legacy,catalog');
  s.eq('custom flag',all.custom,true);
  s.eq('no article: shop title wins',G.gvdMergeProduct({shop,legacy:leg,catalog:cat}).name,'Shop title');
  s.eq('shop titles[0] when no title',G.gvdMergeProduct({shop:{id:'X1',titles:['T1']}}).name,'T1');
  s.eq('no article, no shop: custom beats static',G.gvdMergeProduct({legacy:leg,catalog:cat}).name,'Custom name');
  s.eq('static only',G.gvdMergeProduct({catalog:cat}).name,'Static name');
  s.eq('static only is not custom',G.gvdMergeProduct({catalog:cat}).custom,false);
  s.eq('image falls to shop',G.gvdMergeProduct({article:{code:'A1',name:'n',images:[]},shop}).image,'shop.jpg');
  s.eq('blank article name falls through',G.gvdMergeProduct({article:{code:'A1',name:'  '},catalog:{code:'A1',name:'Static'}}).name,'Static');
  s.eq('name falls back to the code',G.gvdMergeProduct({article:{code:'A1'}}).name,'A1');
  s.eq('retired only by the article',G.gvdMergeProduct({article:{code:'A1',active:false},shop}).active,false);
  s.eq('active when no article',G.gvdMergeProduct({shop}).active,true);
  s.eq('code from shop id when article has none',G.gvdMergeProduct({article:{name:'n'},shop:{id:'zz9'}}).code,'ZZ9');
  s.eq('nothing -> null',G.gvdMergeProduct({}),null);
  s.eq('no code -> null',G.gvdMergeProduct({article:{name:'n'}}),null);
  s.eq('undefined -> null',G.gvdMergeProduct(),null);
  const frozen=Object.freeze({code:'F1',name:'n',images:Object.freeze(['i'])});
  s.ok('inputs are not mutated (frozen input is fine)',G.gvdMergeProduct({article:frozen}).image==='i');

  s.section('fabric');
  const sh=[{totalWeight:0},{totalWeight:5},{totalWeight:10},{totalWeight:11},{totalWeight:25},{totalWeight:26},{totalWeight:50},{totalWeight:51},{totalWeight:500},{},{totalWeight:null},
    {totalWeight:30,thresholds:{t1:100,t2:40,t3:20}},{totalWeight:30,thresholds:{t1:100,t2:30,t3:20}},{totalWeight:30,thresholds:{t1:'x',t2:0}},{totalWeight:15,thresholds:{t1:0,t2:0,t3:0}},{totalWeight:-3}];
  sh.forEach((x,i)=>s.eq('level #'+i+' '+JSON.stringify(x),JSON.stringify(G.gvdFabricLevel(x.totalWeight,x.thresholds)),JSON.stringify(_fabAlertLevel(x))));
  s.eq('level with no levels argument',G.gvdFabricLevel(12).label,'Very low');
  const rolls=[[],[{weight:10.005}],[{weight:5,status:'in_stock'},{weight:7.25,status:'reserved'},{weight:1}],[{weight:0.1},{weight:0.2}],[{status:'reserved',weight:3},{status:'reserved',weight:4}],[{},{weight:2.555}]];
  rolls.forEach((r,i)=>s.eq('totals #'+i,JSON.stringify(G.gvdFabricTotals(r)),JSON.stringify(gpTotals(r))));
  s.eq('a non-numeric weight counts 0',G.gvdFabricTotals([{weight:'x'},{weight:4}]).totalWeight,4);
  s.eq('totals of nothing',G.gvdFabricTotals(null).totalWeight,0);
  s.eq('floating sum is rounded to 2 places',G.gvdFabricTotals([{weight:0.1},{weight:0.2}]).totalWeight,0.3);

  s.section('gvdPoStage is phStageOf, not a copy');
  const pos=[{poStatus:'cancelled'},{poStatus:'complete'},{currentStage:'completed'},{currentStage:'cutting'},{currentStage:'stitching'},{currentStage:'bundling',flow:2},{currentStage:'bogus'},{poStatus:'reserved'},{},{poStatus:'in_production'},null,undefined,'x',[]];
  pos.forEach((p,i)=>s.eq('po #'+i,G.gvdPoStage(p),PH.phStageOf(p)));

  s.section('gvdCheckExpect');
  const live={rev:3,updatedAt:1000,name:'A',sizes:{S:1,M:2},tags:['x','y']};
  s.eq('nothing expected: ok',G.gvdCheckExpect(live,undefined).ok,true);
  s.eq('empty expect: ok',G.gvdCheckExpect(live,{}).ok,true);
  s.eq('nothing expected and no doc: ok (a create)',G.gvdCheckExpect(null,{}).ok,true);
  s.eq('rev match',G.gvdCheckExpect(live,{rev:3}).ok,true);
  const r4=G.gvdCheckExpect(live,{rev:2});
  s.ok('rev mismatch is stale on rev',r4.ok===false&&r4.code==='stale'&&r4.field==='rev');
  s.eq('doc with no rev is rev 0',G.gvdCheckExpect({name:'x'},{rev:0}).ok,true);
  s.eq('doc with no rev is not rev 1',G.gvdCheckExpect({name:'x'},{rev:1}).field,'rev');
  s.eq('updatedAt match',G.gvdCheckExpect(live,{updatedAt:1000}).ok,true);
  s.eq('updatedAt mismatch',G.gvdCheckExpect(live,{updatedAt:999}).field,'updatedAt');
  s.eq('updatedAt Timestamp-like',G.gvdCheckExpect({updatedAt:{toMillis:()=>1000}},{updatedAt:1000}).ok,true);
  s.eq('field match deep',G.gvdCheckExpect(live,{fields:{sizes:{M:2,S:1},tags:['x','y']}}).ok,true);
  s.eq('field mismatch names the field',G.gvdCheckExpect(live,{fields:{name:'A',sizes:{S:1,M:3}}}).field,'sizes');
  s.eq('field changed elsewhere does not clash',G.gvdCheckExpect(Object.assign({},live,{name:'B'}),{fields:{sizes:{S:1,M:2}}}).ok,true);
  s.eq('field expected absent',G.gvdCheckExpect({a:1},{fields:{b:undefined}}).ok,true);
  s.eq('missing doc with rev expected: stale _exists',G.gvdCheckExpect(null,{rev:1}).field,'_exists');
  s.eq('missing doc with fields expected: stale',G.gvdCheckExpect(null,{fields:{a:1}}).code,'stale');
  s.eq('first failing part is named (rev before fields)',G.gvdCheckExpect(live,{rev:9,fields:{name:'Z'}}).field,'rev');

  s.section('the module is pure');
  const src=require('fs').readFileSync(path.join(ROOT,'js/gvd-core.js'),'utf8').replace(/\/\*[\s\S]*?\*\//g,'');
  s.ok('no DOM, Firebase, clock or window reference',!/\b(document|window|firebase|getDocs?|setDoc|runTransaction|localStorage|Date\.now|new Date)\b/.test(src));
  return s;
};
