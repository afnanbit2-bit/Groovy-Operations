/* Gate Pass > Returns > "Find by GP number" (js/gatepass.js).
   Bug: the box's handler only picked an EXACT, fully typed id and never filtered the list,
   so typing anything partial (or in another case/format) did nothing visible.
   Drives the real window.gpFindReturn handler and reads back what the list host holds. */
'use strict';
const {loadApp,suite}=require('./harness');

module.exports=async function(){
  const s=suite('gatepass-return-find');
  const mk=(id,article,dest,ts)=>({id,article,dest,expectReturn:true,totalUnits:10,ts,gpReason:'wash'});
  const a=loadApp({files:['js/gatepass.js'],globals:{
    allReturns:[],allGPEditRequests:[],loadData:async()=>{},
    allPasses:[mk('GP-132','ASDASD','Wash House',1),mk('GP-134','GSO006 — Aim Shorts | Black','Dye <b>Co</b>',2),
               mk('GP-113','Tee','Stitch',3),mk('GP-140','Done','X',4)]
  }});
  a.run('allReturns.push({gpNum:"GP-140",returnedQty:10,unit:"pcs"})');   // GP-140 is fully back: not outstanding
  a.el('gp-ret-form-card').scrollIntoView=()=>{};
  const host=()=>a.el('gp-outstanding').innerHTML;
  const ids=()=>(host().match(/GP-\d+(?=<\/span>)/g)||[]);
  const type=v=>{a.run('window.gpFindReturn('+JSON.stringify(v)+')');};

  s.section('Returns find box filters the outstanding list');
  a.run('_gpRenderOutstanding()');
  s.ok('all three outstanding shown, the returned one is not',ids().join()==='GP-132,GP-134,GP-113',ids().join());
  type('GP-132');   s.ok('"GP-132" finds only GP-132',ids().join()==='GP-132',ids().join());
  type('gp132');    s.ok('"gp132" (no dash, lower case)',ids().join()==='GP-132',ids().join());
  type('GP 132');   s.ok('"GP 132" (space)',ids().join()==='GP-132',ids().join());
  type('132');      s.ok('"132" (no prefix)',ids().join()==='GP-132',ids().join());
  type('gp-13');    s.ok('"gp-13" partial: 132, 134 and 113 all contain 13',ids().join()==='GP-132,GP-134,GP-113',ids().join());
  type('gp-134');   s.ok('"gp-134"',ids().join()==='GP-134',ids().join());
  type('aim');      s.ok('article text matches too',ids().join()==='GP-134',ids().join());
  type('');         s.ok('clearing restores the full list',ids().length===3,ids().join());
  type('   ');      s.ok('spaces only restores the full list',ids().length===3,ids().join());
  type('999');      s.ok('no match says so, not a blank list',/No pass matches/.test(host())&&!ids().length,host());
  type('<img src=x>');s.ok('typed text is escaped in the empty message',!/<img/.test(host())&&/&lt;img/.test(host()),host());
  type('GP-140');   s.ok('a fully returned pass is never listed',/No pass matches/.test(host()),host());

  s.section('The filter does not rebuild the input, and resets with the tab');
  s.ok('handler repaints only #gp-outstanding',!/ret-gp-find/.test(host()));
  type('132');
  a.run("window.switchGPTab('returns')");
  s.ok('re-opening the tab starts unfiltered (the box is blank again)',ids().length===3,ids().join());
  return s;
};
