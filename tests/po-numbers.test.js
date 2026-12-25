/* PO numbers and small PO faults (25 Dec 2026): bundling damage, the average per piece in kg and metres, Edit PO, and the
   embellishment question for an article without a recipe. Drives the REAL js/pos.js and js/po-flow-create.js. */
'use strict';
const {loadApp,suite}=require('./harness');
const J=JSON.stringify;
function app(extra,files){
  const said=[],ask=[];
  const a=loadApp({files:files||['js/pos.js'],globals:Object.assign({
    currentPage:'',allPOs:[],allPasses:[],allReturns:[],allFabricIn:[],allGPEditRequests:[],allFabricInventory:[],allFabricMovements:[],
    STAGE_KEYS:['cutting','bundling'],PO_STATUS:{RESERVED:'reserved'},poImages:{front:null,back:null},editingPO:null,_poEmbellishment:null,_poEmbAsk:false,
    printingDataLoaded:true,allRecipes:[],PROCESS_TYPES:{},TIER_INFO:{},_lookupRate:()=>null,currentBundles:[],bundleDamage:{},
    session:{uid:'u1',name:'Afnan',u:'afnan',role:'owner',canPO:true},loadData:async()=>{},_gpEsc:s=>String(s)
  },extra||{})});
  a.said=said;a.asked=ask;
  a.ctx.__say=m=>said.push(m);a.ctx.__ask=m=>{ask.push(m);return a.yes===false?null:{ok:true};};
  a.run('showToast=__say;logs=[];logActivity=async(x,y)=>{logs.push(y);};poAsk=async m=>__ask(m);window.openPODetail=()=>{}');
  return a;
}
module.exports=async function(){
  const s=suite('po-numbers');
  s.section('bundling damage');
  {
    const a=app();
    a.run("currentBundles=[{bundleId:'B-1',units:22,size:'M',bundlingDone:true}];allPOs=[{fbKey:'k',id:'PO-001',qty:22,cutQty:{M:22}}];");
    a.run("window.saveBundleDamage('B-1','12','Warehouse','k')");
    s.eq('two digits are kept',a.run("bundleDamage['B-1'].dmg"),12);
    a.run("window.saveBundleDamage('B-1','99','Warehouse','k');window.saveBundleDamage('B-1','-1','Warehouse','k')");
    s.eq('more than the bundle, or a minus, is refused and the last number stays',J([a.run("bundleDamage['B-1'].dmg"),a.said.length]),J([12,2]));
    const html=a.run("renderBundlingWork(allPOs[0])");
    s.ok('the box saves when it is left, not on each key',/onchange="window\.saveBundleDamage/.test(html)&&!/oninput="window\.saveBundleDamage/.test(html));
  }
  s.section('average per piece');
  {
    const a=app(),f=(...x)=>a.run('poCutAvgText('+x.map(v=>J(v)).join(',')+')');
    s.eq('kilos stay grams, as printed before',J([f(50,100,'kg'),f(50,100,''),f(61.7,68)]),J(['500g','500g','907g']));
    s.eq('metres are metres',J([f(105,90,'m'),f(105,90,'meters')]),J(['1.17 m','1.17 m']));
    s.eq('nothing to divide',J([f(0,90,'m'),f(5,0,'kg')]),J(['','']));
  }
  s.section('Edit PO');
  {
    const go=async(po,v,yes)=>{const a=app();a.yes=yes;a.run('allPOs=['+J(Object.assign({fbKey:'k',id:'PO-002',qty:10,fabric:'f',sizes:{S:4,M:6}},po))+'];_poCanEdit=()=>true;');
      Object.entries(Object.assign({'po-qty':'10','po-fabric':'f','sz-S':'4','sz-M':'6'},v)).forEach(([k,x])=>{a.el(k).value=x;});
      await a.run("window.savePOEdit('k')");return{a,w:a.state.writes.filter(x=>x.op==='update')};};
    let r=await go({}, {'sz-S':'-4'});
    s.eq('a minus size is refused',r.w.length,0);
    r=await go({},{'sz-S':'5'});
    s.eq('before the cut it saves without a question',J([r.w.length,r.a.asked.length]),J([1,0]));
    s.ok('the log keeps old and new',/S 4 to 5/.test(r.a.run('logs[0]')),r.a.run('logs[0]'));
    r=await go({stages:{cutting:{done:true}}},{'sz-S':'5'},false);
    s.eq('after the cut it asks, and No saves nothing',J([r.w.length,r.a.asked.length]),J([0,1]));
    r=await go({stages:{cutting:{done:true}}},{'sz-S':'5'},true);
    s.eq('Yes saves',r.w.length,1);
    r=await go({currentStage:'completed'},{'po-notes':'x'},false);
    s.eq('a note on a finished PO needs no question',J([r.w.length,r.a.asked.length]),J([1,0]));
  }
  s.section('an article without a recipe');
  {
    const a=app({poCanCreateNow:()=>true,poFlowIsPc:()=>true,uploadToCloudinary:async()=>{throw new Error('must not upload');}},['js/pos.js','js/po-flow-create.js']);
    await a.run("window._checkEmbRecipe('ZZ1','Plain hoodie')");
    s.eq('no answer is picked',J([a.run('_poEmbellishment'),a.run('_poEmbAsk')]),J([null,true]));
    a.run("poImages.front='x'");
    Object.entries({'po-name':'Plain hoodie','po-code':'ZZ1','po-qty':'5','po-fabric':'Terry'}).forEach(([k,v])=>{a.el(k).value=v;});
    await a.run('window.poCreateSubmit()');
    s.ok('the PO waits for one',/needs printing or embroidery/.test(a.said.join()),a.said.join());
    a.run('window.poEmbAnswer(false)');
    s.eq('No: nothing to print',J([a.run('_poEmbellishment'),a.run('_poEmbAsk')]),J([{required:false},false]));
    a.run('window.poEmbAnswer(true)');
    s.eq('Yes: needed, recipe missing',J([a.run('_poEmbellishment.required'),a.run('_poEmbellishment.recipeStatus'),a.run('_poEmbAsk')]),J([true,'missing',false]));
    a.el('emb-not-required').checked=false;
    a.run("allRecipes=[{_id:'R1',articleCode:'ZZ2',status:'locked',printing:{processTypes:['rubber']}}]");
    await a.run("window._checkEmbRecipe('ZZ2','x')");
    s.eq('with a recipe nothing is asked',J([a.run('_poEmbellishment.recipeId'),a.run('_poEmbAsk')]),J(['R1',false]));
  }
  return s;
};
