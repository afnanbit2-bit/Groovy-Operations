/* tests/po-logic-extras.test.js: js/po-logic-extras.js, the extra pure PO rules (qty vs need, suggestion snapshot). */
'use strict';
const {suite}=require('./harness');
const X=require('../js/po-logic-extras.js');

module.exports=async function(){
  const s=suite('po-logic-extras');
  const J=JSON.stringify;

  s.section('plxQtyVsNeed');
  s.ok('0.69 short, 0.7 close',X.plxQtyVsNeed(69,100).label==='short'&&X.plxQtyVsNeed(70,100).label==='close');
  s.ok('1.3 close, 1.31 high',X.plxQtyVsNeed(130,100).label==='close'&&X.plxQtyVsNeed(131,100).label==='high');
  s.ok('backtest average 1.23x is close',J(X.plxQtyVsNeed(123,100))===J({ratio:1.23,label:'close'}));
  s.ok('need 0, qty 50: ratio null, high',J(X.plxQtyVsNeed(50,0))===J({ratio:null,label:'high'}));
  s.ok('need 0, qty 0: none',X.plxQtyVsNeed(0,0).label==='none'&&X.plxQtyVsNeed(null,undefined).label==='none');
  s.ok('qty 0 with a need: short, ratio 0',J(X.plxQtyVsNeed(0,100))===J({ratio:0,label:'short'}));

  s.section('plxBuildSuggestionSnapshot');
  const rows=[{code:'A',list:'now',rank:1,fit:{total:84},it:{make:80,pace:2.5,stock:10,price:999,lostDay:500},late:{head:'Sold out now'}},{code:'B',list:'now',rank:2,m:{why:'No season yet'}},null,{}];
  const sn=X.plxBuildSuggestionSnapshot(rows,'2026-12-28T05:00:00.000Z');
  s.ok('shape',sn.day==='2026-12-28'&&sn.count===2&&sn.at==='2026-12-28T05:00:00.000Z');
  s.ok('row has code, qty, reason, pace, stock',J(sn.rows[0])===J({code:'A',qty:84,reason:'Sold out now',pace:2.5,stock:10,rank:1,list:'now'}));
  s.ok('no fit: falls back to the plan quantity',X.plxBuildSuggestionSnapshot([{code:'C',it:{make:80}}],'2026-12-28').rows[0].qty===80);
  s.ok('no money or people keys',!/price|lost|name|pay|salary/i.test(J(sn)));
  s.ok('row without numbers: nulls',sn.rows[1].qty===null&&sn.rows[1].reason==='No season yet');
  s.ok('empty and bad input',X.plxBuildSuggestionSnapshot(null,null).count===0&&X.plxBuildSuggestionSnapshot([],'').day==='');
  return s;
};
