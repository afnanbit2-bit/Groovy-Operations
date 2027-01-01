/* Receive stock, the counting (js/receive-core.js): scans, typed pieces, undo, what is saved, a second send. Made-up articles only.
   Not proved here: the page (tests/receive-stock.test.js), the rules (tests/rules-emulator-receipts.js), a real scanner. */
'use strict';
const C=require('../js/receive-core.js');
const {suite}=require('./harness');
const J=JSON.stringify;
const TEE='GRV-TEE-BLK',HOOD='GRV-HOOD-OLV';
const it=(code,name)=>({code,name});
const tee=it(TEE,'Everyday tee, black'),hood=it(HOOD,'Zip hoodie, olive');
const BARS={'GRV-TEE-BLK-M':[{it:tee,z:'M'}],'8901':[{it:tee,z:'M'},{it:hood,z:'M'}],'SAME':[{it:tee,z:'L'},{it:tee,z:'L'}],'NOCODE':[{it:it('','No code'),z:'M'}],'BAD':[{it:it('A|B','x'),z:'M'}]};
const draft=(...L)=>{const d=C.whrNew('r1');L.forEach(([a,z,s,t])=>{const l=C.whrTouch(d,a,z,a);l.s=s;l.t=t;for(let i=0;i<s;i++)d.hist.push([a,z]);});return d;};
const nums=d=>C.whrTexts(d.lines).join(' ');
module.exports=()=>{
  const s=suite('receive-core');
  // barcodes
  s.eq('a barcode gives its article and size',J(C.whrFind(BARS,' grv-tee-blk-m ').hits),J([{a:TEE,name:tee.name,z:'M'}]));
  s.eq('a barcode on two sizes gives both',C.whrFind(BARS,'8901').hits.length,2);
  s.eq('the same size listed twice is one answer',C.whrFind(BARS,'SAME').hits.length,1);
  s.eq('an unknown barcode gives none',C.whrFind(BARS,'0000').hits.length,0);
  s.eq('a product without a code cannot be received',C.whrFind(BARS,'NOCODE').hits.length,0);
  s.eq('a code the rules would refuse is not offered',C.whrFind(BARS,'BAD').hits.length,0);
  s.eq('no list yet: none, no crash',C.whrFind(null,'8901').hits.length,0);
  s.eq('a word like constructor is not a barcode',C.whrFind({},'constructor').hits.length,0);
  // the accidental double read
  const p={code:'X',at:1000};
  s.ok('the same code 299 ms later is one read',C.whrIsDouble(p,'X',1299));
  s.ok('the same code 300 ms later is a second piece',!C.whrIsDouble(p,'X',1300));
  s.ok('another code at once is never a double',!C.whrIsDouble(p,'Y',1001));
  s.ok('the first scan is never a double',!C.whrIsDouble(null,'X',1));
  // scans
  let d=C.whrNew('r1');for(let i=0;i<3;i++)C.whrScan(d,TEE,'M',tee.name);C.whrScan(d,HOOD,'L',hood.name);
  s.eq('each scan adds one',nums(d),HOOD+'|L|1|0 '+TEE+'|M|3|0');
  s.eq('the newest article is on top',C.whrGroups(d)[0].a,HOOD);
  C.whrUndo(d);s.eq('undo takes the newest scan, and its empty line',nums(d),TEE+'|M|3|0');
  C.whrUndo(d);C.whrUndo(d);C.whrUndo(d);s.eq('undo to nothing',C.whrTotal(d),0);s.eq('undo with nothing left',C.whrUndo(d),null);
  // typing
  d=draft([TEE,'M',1,0]);C.whrSetTotal(d,TEE,'M',40);s.eq('a typed total keeps the scanned piece scanned',nums(d),TEE+'|M|1|39');
  C.whrSetTotal(d,TEE,'M',38);s.eq('minus takes typed pieces first',nums(d),TEE+'|M|1|37');
  d=draft([TEE,'M',5,2]);C.whrSetTotal(d,TEE,'M',3);s.eq('then scanned ones',nums(d),TEE+'|M|3|0');
  C.whrSetTotal(d,TEE,'M',0);s.eq('zero removes the line',d.lines.length,0);
  C.whrSetTotal(d,HOOD,'S',12,hood.name);s.eq('no tag: all typed',nums(d),HOOD+'|S|0|12');
  s.ok('100 typed is not asked about',!C.whrMustAsk(0,100));s.ok('101 is',C.whrMustAsk(100,101));s.ok('going down is not',!C.whrMustAsk(300,200));
  s.eq('typed pieces are what is over the scanned ones',C.whrTypedFor({s:60,t:0},161),101);
  s.eq('only whole numbers count',J(['12',' 7 ','','-3','2.5','1e3','12a','99999'].map(C.whrNum)),J([12,7,null,null,null,null,null,null]));
  // remove and undo of it
  d=draft([TEE,'M',2,11],[HOOD,'L',1,0]);C.whrTake(d,TEE,'M',0);s.eq('remove takes the whole size',nums(d),HOOD+'|L|1|0');
  C.whrScan(d,TEE,'M');C.whrScan(d,HOOD,'L');C.whrTake(d,HOOD,'L',0);s.eq('two removals are kept apart',J(d.gone.map(g=>[g.a,g.s,g.t])),J([[TEE,2,11],[HOOD,2,0]]));
  C.whrBack(d);s.eq('undo of the second',nums(d),HOOD+'|L|2|0 '+TEE+'|M|1|0');
  C.whrBack(d);s.eq('undo of the first, on top of the piece scanned since',nums(d),HOOD+'|L|2|0 '+TEE+'|M|3|11');s.eq('nothing left to undo',C.whrBack(d),null);
  s.eq('a removal survives a reload',J(C.whrRestore(J(Object.assign(C.whrNew('r'),{gone:[{a:TEE,z:'M',s:1,t:0}]}))).gone),J([{a:TEE,z:'M',s:1,t:0}]));
  d=draft([TEE,'M',2,0],[HOOD,'L',1,0]);C.whrTake(d,HOOD,'L',0);C.whrUndo(d);s.eq('undo last scan skips a removed size',nums(d),TEE+'|M|1|0');
  d=draft([TEE,'M',10,3]);C.whrTake(d,TEE,'M',2);s.eq('a lower total takes typed pieces, then scans',nums(d),TEE+'|M|2|0');s.eq('and Undo knows what went',J([d.gone[0].s,d.gone[0].t]),J([8,3]));C.whrBack(d);s.eq('undo of that',nums(d),TEE+'|M|10|3');
  C.whrTake(d,TEE,'M',9);C.whrTake(d,TEE,'M',8,true);C.whrTake(d,TEE,'M',7,true);s.eq('one minus after another is one Undo',J(d.gone.map(g=>g.s)),J([3]));
  d=C.whrNew('r');C.whrScan(d,TEE,'M');C.whrTake(d,TEE,'M',0);for(let i=0;i<C.WHR_MAX_LINES;i++)C.whrScan(d,'A'+i,'M');s.eq('no room: the Undo is kept, nothing lost',J([C.whrBack(d),d.gone.length]),J([null,1]));
  // limits
  d=draft([TEE,'M',9999,0]);s.eq('a full size refuses another scan',C.whrScan(d,TEE,'M'),null);
  d=C.whrNew('r');for(let i=0;i<C.WHR_MAX_LINES;i++)C.whrScan(d,'A'+i,'M');s.eq('a full receipt refuses a new line',C.whrScan(d,'NEW','M'),null);s.ok('but still counts the old ones',!!C.whrScan(d,'A1','M'));
  // may it be saved
  d=draft([TEE,'M',1,0]);s.eq('nobody counted yet',C.whrProblem(d),'who');d.who='Someone';s.eq('only the two names',C.whrProblem(d),'who');d.who='Fawad';s.eq('ready',C.whrProblem(d),'');s.eq('nothing counted',C.whrProblem(C.whrNew('r')),'empty');
  // what is saved
  d=draft([TEE,'M',2,3],[HOOD,'L',1,0]);d.who='Umair';d.note='  one box torn ';
  const D=C.whrDoc(d,{uid:'u1',name:'Umair'});
  s.eq('the receipt has only the fields the rules allow',Object.keys(D).sort().join(),'byName,countedBy,edits,lines,note,total,uid');
  s.eq('lines keep scanned and typed apart',J(D.lines),J([HOOD+'|L|1|0',TEE+'|M|2|3']));s.eq('total',D.total,6);s.eq('note',D.note,'one box torn');
  s.eq('a saved line reads back',J(C.whrParse([TEE+'|M|2|3','broken',null])),J([{a:TEE,z:'M',s:2,t:3}]));
  const E=C.whrEdit(Object.assign({},D,{edits:[{uid:'x'}]}),draft([TEE,'M',2,1]),{uid:'o1',name:'Owner',at:5,reason:' miscounted '});
  s.eq('a correction adds one entry and keeps the earlier ones',E.edits.length,2);s.eq('with the reason',E.edits[1].reason,'miscounted');s.eq('and the old numbers',J([E.edits[1].lines,E.edits[1].total]),J([D.lines,6]));
  // a second send
  s.eq('nothing new after an earlier try',J(C.whrAfterEarlier(draft([TEE,'M',2,3]),[TEE+'|M|2|3'])),J({rest:[],less:false}));
  let r=C.whrAfterEarlier(draft([TEE,'M',5,3],[HOOD,'L',1,0]),[TEE+'|M|2|3']);s.eq('what was scanned after it stays to be saved',r.rest.map(l=>[l.a,l.s,l.t].join('|')).join(' '),TEE+'|3|0 '+HOOD+'|1|0');s.ok('and nothing is less',!r.less);
  r=C.whrAfterEarlier(draft([TEE,'M',1,3]),[TEE+'|M|2|3']);s.ok('pieces taken off after it are said, not saved',r.less&&!r.rest.length);
  s.ok('a size removed after it too',C.whrAfterEarlier(draft([HOOD,'L',1,0]),[HOOD+'|L|1|0',TEE+'|M|2|3']).less);
  // the copy on the device
  d=draft([TEE,'M',2,3]);d.note='x';s.eq('a draft comes back whole',J(C.whrRestore(J(d))),J(d));
  s.ok('a broken copy is no draft',[null,'','{','{}','{"v":1,"id":"a","lines":[{"a":"A","z":"M","s":-1,"t":0}],"hist":[]}','{"v":1,"id":"","lines":[],"hist":[]}'].every(x=>C.whrRestore(x)===null));
  return s;
};
