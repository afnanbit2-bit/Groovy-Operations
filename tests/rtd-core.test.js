/* js/rtd-core.js: the rules of "Returns by scan". No page, no database. Made-up orders. The screen and its saves: tests/returns-desk.test.js. */
'use strict';
const {suite}=require('./harness'),R=require('../js/rtd-core.js');
const J=JSON.stringify,CN='20550870009039',NOW=Date.parse('2027-01-05T09:00:00Z'),U={u:'umair',name:'Umair',wh:true,qc:false},M={u:'mustafa',name:'Mustafa',wh:true,qc:true},Q={u:'faizan',name:'Faizan',wh:false,qc:true};
const items=[{title:'Hoodie',variant:'M / Black',sku:'GH043-M',qty:2},{title:'Tee',variant:'L',sku:'GST073-L',qty:1}];
const draft=(lines,x)=>Object.assign({holds:'parcel',listed:true,only:false,lines:lines||R.rtdLines(items),note:''},x);
const ev=(d,x)=>Object.assign({sid:'C1',seen:0,cn:CN,courier:'PostEx',order:'#6001',exchangeOf:'',denim:false},d,x);
module.exports=async function(){
  const s=suite('Returns by scan: the rules (js/rtd-core.js)'),ok=(n,c)=>s.ok(n,c===true);
  s.section('codes');
  ok('a label: article and size; XXL is 2XL; a cap has no size; a barcode is no label',J(R.rtdSku('gh043-xxl'))===J({art:'GH043',size:'2XL'})&&R.rtdSku('GC011').size==='One size'&&R.rtdSku('8900123456789')===null&&R.rtdLabel('gh043-xxl')==='GH043-2XL');
  ok('14 digits and a Bridge number are a box, a label is a piece',R.rtdKind(CN,true,true)==='box'&&R.rtdKind('BRG1234567',true,false)==='box'&&R.rtdKind('GH043-M',false,false)==='piece');
  ok('13 digits are a piece in an open box; 12 digits may be a Bridge box; a known barcode is always a piece',R.rtdKind('8900123456789',true,false)==='piece'&&R.rtdKind('123456789012',true,false)==='box'&&R.rtdKind('123456789012',false,true)==='piece');
  ok('an order number out of every spelling',J(['#6001','6001','EX6001','#6001_2','PR1',''].map(R.rtdOrderNo))===J(['6001','6001','6001','6001','','']));
  s.section('the check');
  let d=draft();
  ok('it starts empty and cannot be saved',d.lines.every(l=>!l.good&&!l.bad&&!l.miss)&&/Mark each piece/.test(R.rtdTodo(d)));
  let p=R.rtdPiece(d,{sku:'GH043-M'});ok('a scanned piece is one good',p.said==='good'&&p.d.lines[0].good===1&&R.rtdLeft(p.d.lines[0])===1);
  p=R.rtdPiece(R.rtdPiece(d,{sku:'GST073-L'}).d,{sku:'GST073-L'});ok('a full line asks before one more',p.said==='full'&&p.d.lines[1].good===1);
  p=R.rtdPiece(p.d,{sku:'GST073-L',title:'Tee',size:'L'},true);ok('the one more stands on its own line, as not ordered',p.said==='extra'&&p.d.lines.length===3&&p.d.lines[2].extra===true&&p.d.lines[1].good===1);
  p=R.rtdPiece(d,{sku:'GX001-S',title:'Other tee',size:'S'});ok('a piece that is not in the order is an extra line',p.said==='extra'&&p.d.lines[2].want===0&&p.d.lines[2].good===1);
  const all=R.rtdAllGood(d);ok('All good marks what is left',R.rtdTodo(all)===''&&all.lines[0].good===2&&all.lines[1].good===1);
  const part=R.rtdAllGood(R.rtdMark(d,0,'miss'));ok('All good keeps what was marked missing',part.lines[0].miss===1&&part.lines[0].good===1);
  let b=R.rtdMark(all,0,'bad');ok('a press on a full line moves one piece over; a damaged piece needs a reason',b.lines[0].good===1&&b.lines[0].bad===1&&/what is wrong/.test(R.rtdTodo(b)));
  ok('Other needs words',/Write what is wrong/.test(R.rtdTodo(R.rtdWhy(b,0,'Other')))&&R.rtdTodo(R.rtdWhy(b,0,'Other: cut'))==='');
  ok('a voided order keeps its pieces: the ordered number counts',R.rtdLines([{title:'A',sku:'GH043-M',qty:2,current:0}])[0].want===2);
  ok('Babar pieces are left out of the check',R.rtdLines(items.concat({title:'Jean',sku:'GD017-30',qty:1}),k=>/^GD017/.test(k)).length===2);
  s.section('saving');
  const c0=R.rtdSave(null,ev(R.rtdWhy(b,0,'Stain')),U,NOW).doc;
  ok('the document has exactly the fields the rules allow',J(Object.keys(c0).sort())===J(R.RTD_FIELDS.slice().sort()));
  ok('and nothing about the customer or money',!/name"|phone|address|city|cod|price/i.test(J(c0).replace(/ByName"/g,'')));
  ok('the same press sent twice is the same check',R.rtdSave(c0,ev(all),U,NOW).same===true);
  ok('the second person is told who checked it',/Umair checked this box already/.test(R.rtdSave(c0,ev(all,{sid:'C2'}),M,NOW).error));
  ok('unfinished, or by somebody else: refused',R.rtdSave(null,ev(d),U,NOW).code==='invalid'&&R.rtdSave(null,ev(all),Q,NOW).code==='forbidden');
  s.section('for TU');
  ok('two good pieces are due, the damaged is not',J(R.rtdDue(c0))===J({'GH043-M':1,'GST073-L':1})&&c0.tuDue===true&&c0.qcDue===true);
  const t1=R.rtdTu(c0,{id:'T1',m:{'GH043-M':1}},U,NOW).doc;ok('one article-size done, the other stays',J(R.rtdDue(t1))===J({'GST073-L':1})&&t1.tuDue===true&&t1.tuLog[0].byName==='Umair'&&t1.tuLog[0].at===NOW);
  ok('a mark on other numbers than he saw: refused',R.rtdTu(t1,{id:'T2',m:{'GH043-M':1}},M,NOW).code==='stale');
  ok('the same press twice marks once',R.rtdTu(t1,{id:'T1',m:{'GH043-M':1}},U,NOW).same===true);
  const tb=R.rtdTuBack(t1,{id:'T3',undo:'T1'},M,NOW).doc;ok('a mark taken back is due again, and both entries stay',R.rtdDue(tb)['GH043-M']===1&&R.rtdDue(tb)['GST073-L']===1&&tb.tuLog.length===2&&R.rtdTuBack(tb,{id:'T4',undo:'T1'},U,NOW).same===true);
  const u1=R.rtdUndo(t1,{id:'U1',sid:'C1',why:'wrong box'},U,NOW).doc,r=R.rtdTuRows([u1]);
  ok('a check taken back after TU: take one off, the other is gone',r.length===1&&r[0].n===-1&&r[0].sku==='GH043-M'&&r[0].title==='Hoodie'&&u1.tuDue===true&&u1.qcDue===false&&u1.undone[0].why==='wrong box');
  const c2=R.rtdSave(u1,ev(all,{sid:'C2',seen:u1.rev}),M,NOW).doc;ok('checked again: only the difference is due',J(R.rtdDue(c2))===J({'GH043-M':1,'GST073-L':1})&&c2.undone.length===1);
  ok('a late send of the first check does not come back',R.rtdSave(c2,ev(all),U,NOW).same===true);
  ok('taking back needs a reason',R.rtdUndo(c0,{id:'U',sid:'C1',why:' '},U,NOW).code==='invalid');
  const other=R.rtdSave(null,ev(draft(R.rtdLines(items.slice(0,1)).map(l=>Object.assign(l,{good:2}))),{cn:'20550870009040',sid:'C9'}),U,NOW).doc;
  const rows=R.rtdTuRows([c0,other,u1]);ok('plus and minus of one article-size stay two rows, the boxes are added up',rows.find(x=>x.id==='+GH043-M').n===3&&rows.find(x=>x.id==='+GH043-M').boxes.length===2&&rows.find(x=>x.id==='-GH043-M').n===-1);
  s.section('labels and boxes');
  ok('a label typed with a space in it is the same label',R.rtdSku('GH043 -M').size==='M'&&R.rtdLabel(' gh043- xxl ')==='GH043-2XL'&&R.rtdLines([{sku:'GH043-M',qty:1},{sku:'GH043 -M',qty:1}]).length===1);
  {const l=R.rtdLines([{sku:'GH043-M',qty:2},{sku:'GST073-L',qty:1}]),w=x=>J(R.rtdInBox(l,x).map(y=>y.want));ok('the courier says one of two is in this box: one is expected; it never adds a piece',w([{sku:'GH043-m',qty:1}])==='[1,1]'&&w([{sku:'GH043-M',qty:5}])==='[2,1]'&&w([])==='[2,1]');}
  {let x=7,id=0,good=true,n=0;const rnd=k=>(x=(x*1103515245+12345)%2147483648)%k,sum=m=>Object.values(m).reduce((p,q)=>p+q,0),A={u:'afnan',name:'Afnan',wh:true,qc:true};   // any order of presses: every piece that came back is in one place
    for(let k=0;k<300;k++){let c=null;for(let j=0;j<20;j++){const op=rnd(6),due=c?R.rtdDue(c):{},left=c?R.rtdQcLeft(c):{},open=(l,y)=>l.filter(e=>y(e)&&!l.some(z=>z.undo===e.id));let r=null;
      if(!c||c.status==='undone'&&op<3){let d=draft(R.rtdLines(items));for(let q=0;q<5;q++)d=R.rtdMark(d,rnd(d.lines.length),['good','bad','miss'][rnd(3)]);d=R.rtdAllGood(d);d.lines.forEach((l,i)=>{if(l.bad)d=R.rtdWhy(d,i,'Tear');});r=R.rtdSave(c,ev(d,{sid:'s'+id++,seen:c?c.rev:0}),A,NOW);}
      else if(op===0)r=R.rtdUndo(c,{id:'u'+id++,sid:c.sid,why:'test'},A,NOW);
      else if(op===1||op===2){const s1=Object.keys(due)[0];if(s1)r=R.rtdTu(c,{id:'t'+id++,m:op===1?due:{[s1]:due[s1]}},A,NOW);}
      else if(op===3){const e=open(c.tuLog,y=>!y.undo)[0];if(e)r=R.rtdTuBack(c,{id:'b'+id++,undo:e.id},A,NOW);}
      else if(op===4){const s1=Object.keys(left)[0];if(s1)r=R.rtdQc(c,{id:'q'+id++,sku:s1,to:rnd(2)?'good':'b'},A,NOW);}
      else{const e=open(c.qcLog,y=>y.to!=='back')[0];if(e)r=R.rtdQcBack(c,{id:'r'+id++,undo:e.id},A,NOW);}
      if(r&&r.doc){c=r.doc;n++;const here=c.status==='checked',inTu=c.tuLog.reduce((p,e)=>p+sum(e.m),0),b=here?open(c.qcLog,y=>y.to==='b').length:0,all=here?c.lines.reduce((p,l)=>p+l.good+l.bad,0):0;if(all!==sum(R.rtdDue(c))+inTu+sum(R.rtdQcLeft(c))+b)good=false;}}}
    ok('pieces add up after any row of presses: due, in TU, at QC or B grade',good&&n>2000);}
  s.section('damaged');
  ok('one row per damaged piece, with why',R.rtdQcRows([c0]).length===1&&R.rtdQcRows([c0])[0].why==='Stain');
  ok('Umair does not decide, QC does',R.rtdQc(c0,{id:'Q1',sku:'GH043-M',to:'good'},U,NOW).code==='forbidden'&&!!R.rtdQc(c0,{id:'Q1',sku:'GH043-M',to:'good'},Q,NOW).doc);
  const g=R.rtdQc(c0,{id:'Q1',sku:'GH043-M',to:'good'},Q,NOW).doc,bg=R.rtdQc(c0,{id:'Q1',sku:'GH043-M',to:'b'},Q,NOW).doc;
  ok('repaired goes to TU, B grade does not',R.rtdDue(g)['GH043-M']===2&&R.rtdDue(bg)['GH043-M']===1&&g.qcDue===false&&bg.qcDue===false);
  ok('decided once',R.rtdQc(g,{id:'Q2',sku:'GH043-M',to:'b'},M,NOW).code==='stale');
  ok('a check with a QC decision is not taken back before the decision is',R.rtdUndo(g,{id:'U1',sid:'C1',why:'wrong box'},U,NOW).code==='refused'&&!!R.rtdUndo(R.rtdQcBack(g,{id:'Q3',undo:'Q1'},Q,NOW).doc,{id:'U1',sid:'C1',why:'wrong box'},U,NOW).doc);
  s.section('exchange and lists');
  const old=draft(null,{holds:'old'});ok('the old piece: one of the order is enough, the rest is not missing',R.rtdTodo(old)==='Mark the piece that is in the box.'&&R.rtdTodo(R.rtdMark(old,1,'good'))==='');
  const oc=R.rtdSave(null,ev(R.rtdMark(old,1,'good'),{exchangeOf:'#5999'}),U,NOW).doc;ok('and only that piece is kept and due',oc.lines.length===1&&J(R.rtdDue(oc))===J({'GST073-L':1}));
  const rc=(cn,at,x)=>Object.assign({trackingNumber:cn,status:'received',receivedAt:at,receivedDay:R.rtdDay(at)},x);
  ok('to check: received since the start day, not voided, not checked, the oldest first',J(R.rtdToCheck([rc('B2',NOW),rc('B1',NOW-9e7),rc('B3',NOW,{status:'void'}),rc('B4',NOW-20*864e5),rc(CN,NOW)],new Map([[CN,c0]])).map(x=>x.trackingNumber))===J(['B1','B2']));
  ok('on the way since the courier turned it, else since booked',J(R.rtdSince({transactionDate:'2026-12-01T10:00',statusHistory:[{category:'pending',at:NOW-9e8},{category:'returned',at:NOW-2*864e5},{category:'returned',at:NOW}]}))===J({day:'2027-01-03',booked:false})&&R.rtdSince({transactionDate:'2026-12-01T10:00'}).day==='2026-12-01');
  ok('a Bridge row only for a returned real parcel',R.rtdBridgeRow('6001',{trackingNumber:'BRG1234567',stage:'returned',lastSyncAt:NOW}).order==='#6001'&&R.rtdBridgeRow('1',{trackingNumber:'BRG1234567',stage:'delivered'})===null&&R.rtdBridgeRow('1',{trackingNumber:'TEST-123456',stage:'returned',mode:'test'})===null);
  ok('the day is the day in Pakistan',R.rtdDay(Date.parse('2027-01-01T20:00:00Z'))==='2027-01-02'&&R.rtdDays('2027-01-01',NOW)===4);
  return s;
};
