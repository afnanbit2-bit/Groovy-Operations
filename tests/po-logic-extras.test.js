/* tests/po-logic-extras.test.js: js/po-logic-extras.js, the extra pure PO rules (split first PO, respread sizes, why not suggested, qty vs need, snapshot). */
'use strict';
const {suite}=require('./harness');
const X=require('../js/po-logic-extras.js');
const W=require('../js/po-work-core.js');

module.exports=async function(){
  const s=suite('po-logic-extras');
  const sum=o=>Object.values(o).reduce((a,b)=>a+b,0),J=JSON.stringify;

  s.section('plxSplitFirstPo');
  let r=X.plxSplitFirstPo(200);
  s.ok('200 on a new drop: needs split, 70/100/150',r.capped&&r.needsSplit&&J(r.options)===J([{first:70,later:130},{first:100,later:100},{first:150,later:50}]));
  r=X.plxSplitFirstPo(150);s.ok('exactly 150: no split needed, all three options, 150 leaves 0',!r.needsSplit&&r.options.length===3&&r.options[2].later===0);
  r=X.plxSplitFirstPo(100);s.ok('100: options 70 and 100 only',J(r.options.map(o=>o.first))==='[70,100]');
  r=X.plxSplitFirstPo(69);s.ok('below 70: no options, no split',r.options.length===0&&!r.needsSplit&&r.capped);
  r=X.plxSplitFirstPo(0);s.ok('0 and garbage: nothing',r.options.length===0&&X.plxSplitFirstPo('x').suggested===0);
  s.ok('restock with earlier POs: cap does not apply',X.plxSplitFirstPo(400,{reason:'restock',first:false}).capped===false);
  s.ok('restock, PO list not loaded (first null): capped',X.plxSplitFirstPo(400,{reason:'restock',first:null}).capped===true);
  s.ok('restock, first PO: capped',X.plxSplitFirstPo(400,{reason:'restock',first:true}).capped===true);
  s.ok('new drop even if first=false: capped (as ponCapped)',X.plxSplitFirstPo(400,{reason:'new_drop',first:false}).capped===true);
  s.ok('sample: never capped',X.plxSplitFirstPo(400,{type:'sample'}).capped===false);
  s.ok('agrees with ponCapped for every combination',['production','sample'].every(t=>['new_drop','restock'].every(re=>[true,false,null].every(f=>X.plxSplitFirstPo(300,{type:t,reason:re,first:f}).capped===!!W.ponCapped({type:t,reason:re},{first:f})))));
  s.ok('options never above PON_CAP',X.plxSplitFirstPo(9999).options.every(o=>o.first<=W.PON_CAP));

  s.section('plxRespreadSizes / plxSizesAdd');
  let z=X.plxRespreadSizes({S:10,M:20,L:10},80,['S','M','L']);
  s.ok('proportional 1:2:1 of 80',z.S===20&&z.M===40&&z.L===20&&sum(z)===80);
  z=X.plxRespreadSizes({S:1,M:1,L:1},10,['S','M','L']);s.ok('odd remainder: sum exact, ties to earlier size',sum(z)===10&&z.S===4&&z.M===3&&z.L===3);
  z=X.plxRespreadSizes({S:10,M:20,XL:5},35,['S','M']);s.ok('sizes the product lacks stay 0',z.XL===0&&z.L===0&&sum(z)===35);
  s.ok('total 0: all zero',sum(X.plxRespreadSizes({S:5},0,['S']))===0);
  z=X.plxRespreadSizes({},10,['S','M','L']);s.ok('empty old boxes: shared evenly, exact',sum(z)===10&&z.S===4);
  z=X.plxRespreadSizes({S:3,M:4},12);s.ok('missing size list = all six, sum exact',sum(z)===12&&z.S+z.M===12);
  z=X.plxRespreadSizes({S:3},7,[]);s.ok('empty size list = all six',sum(z)===7);
  s.ok('always every size key',Object.keys(X.plxRespreadSizes(null,5,['M'])).length===6);
  s.ok('sum exact over many totals',[1,7,13,99,150,151].every(t=>sum(X.plxRespreadSizes({XS:3,S:7,M:11,L:5},t,['XS','S','M','L']))===t));
  s.ok('sizes add up: ok',J(X.plxSizesAdd({S:10,M:20},30))===J({ok:true,diff:0}));
  s.ok('sizes add up: 5 to place',J(X.plxSizesAdd({S:10,M:20},35))===J({ok:false,diff:5}));
  s.ok('sizes add up: 5 too many',J(X.plxSizesAdd({S:40},35))===J({ok:false,diff:-5}));
  s.ok('sizes add up: total 0 is not ok',X.plxSizesAdd({},0).ok===false);
  s.ok('diff agrees with ponLeft wording',W.ponLeft({total:'35',sizes:{S:'10',M:'20'}})==='5 left to place'&&X.plxSizesAdd({S:10,M:20},35).diff===5);

  s.section('plxQtyVsNeed');
  s.ok('0.69 short, 0.7 close',X.plxQtyVsNeed(69,100).label==='short'&&X.plxQtyVsNeed(70,100).label==='close');
  s.ok('1.3 close, 1.31 high',X.plxQtyVsNeed(130,100).label==='close'&&X.plxQtyVsNeed(131,100).label==='high');
  s.ok('backtest average 1.23x is close',J(X.plxQtyVsNeed(123,100))===J({ratio:1.23,label:'close'}));
  s.ok('need 0, qty 50: ratio null, high',J(X.plxQtyVsNeed(50,0))===J({ratio:null,label:'high'}));
  s.ok('need 0, qty 0: none',X.plxQtyVsNeed(0,0).label==='none'&&X.plxQtyVsNeed(null,undefined).label==='none');
  s.ok('qty 0 with a need: short, ratio 0',J(X.plxQtyVsNeed(0,100))===J({ratio:0,label:'short'}));

  s.section('plxWhyNotSuggested');
  const it=(code,o)=>Object.assign({code,id:code,ignored:false,made:true,buy:false,isOrder:false,isPO:false,isSmall:false,make:0,onOrder:0,p:{}},o);
  const P={make:{now:[it('A',{isPO:true,make:80})],small:[it('SM',{isSmall:true,make:10})],next:[],empty:[],order:[]},
    missing:[{code:'NS',why:'No season yet'},{code:'NK',why:'The stock is not known'},{code:'NP',why:'No sales in its season last year to go on'},{code:'DR',why:'No season yet'},{code:'SK',why:'No season yet'}],
    items:[it('A',{isPO:true,make:80}),it('IG',{ignored:true}),it('NM',{made:false}),it('RT',{made:false,p:{retired:true}}),it('BY',{made:false,buy:true,isOrder:true,make:50}),
      it('EN',{}),it('OP',{onOrder:120}),it('TS',{make:12})]};
  const draft={flow:2,id:'PO-1',poStatus:'reserved'},w=(c,x)=>X.plxWhyNotSuggested({code:c},Object.assign({plan:P},x));
  s.eq('on the list',w('A').reason,'suggested');
  s.eq('on the list with a draft',w('A',{fact:()=>({open:[draft]})}).reason,'draft_exists');
  s.eq('no season',w('NS').reason,'no_season');
  s.eq('stock not known',w('NK').reason,'no_stock');
  s.eq('no pace keeps the plan words',w('NP').text,'No sales in its season last year to go on.');
  s.eq('missing + draft',w('DR',{fact:()=>({open:[draft]})}).reason,'draft_exists');
  s.eq('missing + skip',w('SK',{skip:c=>c==='SK'}).reason,'never_po');
  s.eq('ignored',w('IG').reason,'ignored');
  s.eq('not made here',w('NM').reason,'not_made_here');
  s.eq('retired',w('RT').reason,'retired');
  s.eq('bought in',w('BY').reason,'bought_in_not_po');
  s.eq('enough stock',w('EN').reason,'enough_stock');
  s.eq('open PO covers it',w('OP').reason,'covered_by_open_po');
  s.eq('too small, off season',w('TS').reason,'too_small_off_season');
  s.eq('not in the stock list',w('ZZ').reason,'not_in_stock_list');
  s.eq('no plan',X.plxWhyNotSuggested({code:'A'},{}).reason,'no_plan');
  s.eq('accepts a bare code string',X.plxWhyNotSuggested('IG',{plan:P}).reason,'ignored');

  s.section('plxBuildSuggestionSnapshot');
  const rows=[{code:'A',list:'now',rank:1,it:{make:80,pace:2.5,stock:10,price:999,lostDay:500},late:{head:'Sold out now'}},{code:'B',list:'now',rank:2,m:{why:'No season yet'}},null,{}];
  const sn=X.plxBuildSuggestionSnapshot(rows,'2026-12-28T05:00:00.000Z');
  s.ok('shape',sn.day==='2026-12-28'&&sn.count===2&&sn.at==='2026-12-28T05:00:00.000Z');
  s.ok('row has code, qty, reason, pace, stock',J(sn.rows[0])===J({code:'A',qty:80,reason:'Sold out now',pace:2.5,stock:10,rank:1,list:'now'}));
  s.ok('no money or people keys',!/price|lost|name|pay|salary/i.test(J(sn)));
  s.ok('row without numbers: nulls',sn.rows[1].qty===null&&sn.rows[1].reason==='No season yet');
  s.ok('empty and bad input',X.plxBuildSuggestionSnapshot(null,null).count===0&&X.plxBuildSuggestionSnapshot([],'').day==='');
  return s;
};
