/* js/wh-core.js: the rules of the warehouse receiving, and what they do to the PO Registry (js/por-core.js). Pure functions, hand-worked numbers, made-up POs.
   now = Sat 9 Jan 2027 14:00 PKT; WHI_FROM is 30 Dec 2026. Logic only: the screen and the saves are in tests/wh-receive.test.js. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {suite,ROOT}=require('./harness');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8'),J=JSON.stringify;
const WH=read('js/wh-core.js').replace(/const WHI_FROM='[^']+'/,"const WHI_FROM='2026-12-30'"),POR=read('js/por-core.js'),URG=read('js/urgent-core.js');   // the release day may change, the tests keep theirs
function core(o){
  const ctx=vm.createContext({console});vm.runInContext(POR,ctx);vm.runInContext(URG,ctx);if(!(o&&o.without))vm.runInContext(o&&o.src||WH,ctx);
  return(name,...a)=>{ctx.__a=a;return JSON.parse(vm.runInContext('JSON.stringify('+name+'(...__a)??null)',ctx));};
}
const at=(day,h)=>Date.parse(day+'T'+(h||'11')+':00:00+05:00'),iso=(d,h)=>new Date(at(d,h)).toISOString(),NOW=at('2027-01-09','14');
const stn=(n,day,m)=>Object.keys(m).map(z=>({id:'STN-'+n+'-'+z,transferId:'STN-'+n,size:z,qty:m[z],ts:iso(day),by:'Faizan'}));
const cntd=(id,n,sent,sizes,day,o)=>Object.assign({id:id,what:'in',stn:'STN-'+n,sent:sent,sizes:sizes,scanned:0,typed:1,day:day,at:at(day,'12'),by:'umair',byName:'Umair'},o);
const A={S:10,M:20},B={M:5,L:5};
const po=o=>Object.assign({id:'PO-901',fbKey:'PO-901',name:'Tee',code:'GT1',flow:2,ts:at('2026-12-20'),qty:40,sizes:{S:10,M:25,L:5},poStatus:'in_production',currentStage:'qc',entryStartedAt:at('2026-12-21'),cutAt:iso('2026-12-22'),cutQty:{S:10,M:25,L:5},stages:{cutting:{done:true}},
  packingReceipts:[{receiptId:'r1',size:'S',qty:10,ts:iso('2026-12-28')},{receiptId:'r1',size:'M',qty:25,ts:iso('2026-12-28')},{receiptId:'r1',size:'L',qty:5,ts:iso('2026-12-28')}],
  qcDispositions:[{size:'S',kind:'passed',qty:10,ts:iso('2027-01-01')},{size:'M',kind:'passed',qty:25,ts:iso('2027-01-01')},{size:'L',kind:'passed',qty:5,ts:iso('2027-01-01')}],oversell:false},o);
const shut=o=>po(Object.assign({poStatus:'complete',currentStage:'completed',qcReconClosedAt:at('2027-01-04'),stockTransfers:stn(1,'2027-01-02',A).concat(stn(2,'2027-01-03',B))},o));
const U={u:'umair',name:'Umair',job:'warehouse'},M={u:'mustafa',name:'Mustafa',job:'boss'};

function run(o){
  const c=core(o),S=p=>c('whiState',p),mile=p=>{const f=c('porFull',p,null,{now:NOW});return[f.mile.id,f.days,f.stuck,f.live?'live':'old'].join(' ');};
  const add=(p,e,who,now)=>c('whiAdd',p,e,who||U,now||NOW),err=r=>r.code||(r.same?'same':'ok');
  const two=po({stockTransfers:stn(1,'2027-01-02',A).concat(stn(2,'2027-01-03',B))}),I=(n,sent,sizes)=>({id:'x'+n,what:'in',stn:'STN-'+n,sent:sent,sizes:sizes,scanned:0,typed:1});
  const r1=cntd('w1',1,A,A,'2027-01-04'),r2=cntd('w2',2,B,B,'2027-01-05'),tu=(id,m,o)=>Object.assign({id:id,what:'tu',sizes:m,day:'2027-01-06',at:at('2027-01-06'),by:'mustafa',byName:'Mustafa'},o);
  const over=o=>shut(Object.assign({oversell:true,whIn:[r1,cntd('w2',2,B,{M:3,L:6},'2027-01-05')]},o));
  const count=(typed,scan,first,again)=>({typed:typed||{},scan:scan||{},first:first||null,again:again||[]});
  const known=['S','M','2XL'],bars=(()=>{const x={};['8961','8962','8963','GT1-S','GT1-XXL','gt1-m','GT1-XL','GT1-30','GT1-ZZ','GT2-S','99','GT1-'].forEach(k=>{
    x[k]=c('((k,known)=>whiPiece(whiBars({variants:{S:[{barcode:"8961"},{barcode:"8963"}],XXL:{barcode:" 8962 ",also:[{barcode:"8964"}]}}},{bars:{M:"8963"}},known),"GT1",known,k))',k,known).join('/');});return x;})();
  /* urgent units: the lines of js/urgent-core.js against what was received. STN-1 is received 4 Jan 12:00, STN-2 5 Jan 12:00 */
  const line=(id,units,o)=>Object.assign({id:id,code:'GT1',name:'Tee',units:units,at:at('2027-01-03'),by:'umair',byName:'Umair',open:true},o),both=po({stockTransfers:two.stockTransfers,whIn:[r1,r2]});
  const urg=(l,p,since)=>c('whiUrgent',l,p,since||0).map(x=>[x.line.id,x.got,x.left,x.enough?'enough':'',x.sure?'':'older'].join(':')).join(' '),open2=po({stockTransfers:two.stockTransfers,whIn:[r1]});
  const mark=(l,...p)=>Object.entries(c('whiUrgMarks',c('whiUrgent',l,p,0),p.flatMap(x=>S(x).open.map(b=>({po:x,b:b}))))).map(([k,m])=>k.slice(-5)+' '+m.map(x=>x.n+(x.of>1?' any of '+x.of:'')).join(' + ')).join(),wait=n=>po({id:'PO-'+n,fbKey:'PO-'+n,stockTransfers:stn(n,'2027-01-02',{S:5,M:10})}),other=po({id:'PO-902',fbKey:'PO-902',stockTransfers:stn(3,'2027-01-02',{S:6}),whIn:[cntd('w3',3,{S:6},{S:6},'2027-01-04')]});
  return{
    /* urgent units */
    'urgent: what was received after the line was written counts, by article code':[urg([line('a',50)],[both]),'a:40:10::'],
    'urgent: a receipt from before the line does not count':[urg([line('a',50,{at:at('2027-01-04','13')})],[both]),'a:10:40::'],
    'urgent: a receipt that was taken back does not count':[urg([line('a',50)],[po({stockTransfers:two.stockTransfers,whIn:[r1,r2,{id:'u',what:'undo',undo:'w1',at:at('2027-01-05'),by:'umair'}]})]),'a:10:40::'],
    'urgent: two lines of one article, no piece fills both, the older line first':[urg([line('b',30,{at:at('2027-01-03','12')}),line('a',25)],[both]),'a:25:0:enough: b:15:15::'],
    'urgent: the earliest due is filled first, before an older line':[urg([line('a',25),line('b',30,{at:at('2027-01-03','12'),due:'2027-01-09'})],[both]),'b:30:0:enough: a:10:15::'],
    'urgent: the size another line names is left for that line':[urg([line('a',15),line('b',25,{sizes:{M:25},at:at('2027-01-03','12')})],[both]),'a:15:0:enough: b:25:0:enough:'],
    'urgent: a line that arrived keeps its pieces, one taken back gives them free':[[urg([line('a',25,{open:false,done:{at:at('2027-01-06')}}),line('b',30)],[both]),urg([line('a',25,{open:false,back:{at:at('2027-01-06')}}),line('b',30)],[both]),urg([line('a',25,{open:false,done:{at:at('2027-01-03','13')}}),line('b',30)],[both])].join(' | '),'b:15:15:: | b:30:0:enough: | b:30:0:enough:'],
    'urgent: by size, only these sizes':[urg([line('a',12,{sizes:{S:4,M:8}}),line('b',9,{sizes:{L:9}})],[both]),'a:12:0:enough: b:5:4::'],
    'urgent: a line with a PO counts only that PO':[urg([line('a',20,{poId:'PO-902'})],[both,other]),'a:6:14::'],
    'urgent: a line that names a PO is not left short by an older line that takes any':[urg([line('a',40),line('b',6,{poId:'PO-902',at:at('2027-01-03','12')})],[other,both]),'a:40:0:enough: b:6:0:enough:'],
    'urgent: no POs read: not known, never 0':[urg([line('a',20)],null),'a:::' +':older'],
    'urgent: a line from before the days this page knows: what is seen may not be all':[urg([line('a',50),line('b',5)],[both],at('2027-01-03','12')),'a:40:10::older b:0:5::older'],
    'urgent: another article, a cancelled PO: nothing':[urg([line('a',5,{code:'GT2'}),line('b',5)],[po({poStatus:'cancelled',currentStage:'cancelled',stockTransfers:two.stockTransfers,whIn:[r1]})]),'a:0:5:: b:0:5::'],
    'urgent: a waiting batch is marked with what it could still fill':[[mark([line('a',45)],open2),mark([line('a',30)],open2),mark([line('a',20,{sizes:{S:20}})],open2),mark([line('a',40,{sizes:{M:25,L:15}})],open2),mark([line('a',45,{poId:'PO-902'})],open2),mark([line('a',45),line('b',7)],open2)].join(' | '),'STN-2 15 |  |  | STN-2 20 |  | STN-2 22'],
    'urgent: units that any of two POs here can fill are one number, a line for one PO apart':[[mark([line('a',40)],wait(1),wait(2)),mark([line('a',40),line('b',5,{poId:'PO-1'})],wait(1),wait(2)),mark([line('a',12,{sizes:{S:3,XL:9}})],wait(1),wait(2))].join(' | '),'STN-1 40 any of 2,STN-2 40 any of 2 | STN-1 40 any of 2 + 5,STN-2 40 any of 2 | STN-1 3 any of 2,STN-2 3 any of 2'],
    /* batches */
    'two papers = two batches, the oldest first, both to receive':[S(two).batches.map(b=>[b.stn,b.n,b.day,b.before,!!b.got].join()).join(' | '),'STN-1,30,2027-01-02,false,false | STN-2,10,2027-01-03,false,false'],
    'one is received: the other still waits':[(()=>{const s=S(po({stockTransfers:two.stockTransfers,whIn:[r1]}));return[s.open.map(b=>b.stn).join(),s.sent,s.received,s.short,s.over,s.finished].join('/');})(),'STN-2/40/30/0/0/false'],
    'an STN from before the release day is never waited for':[(()=>{const s=S(po({stockTransfers:stn(1,'2026-12-29',A)}));return[s.any,s.open.length,s.before,s.sent].join('/');})(),'false/0/30/0'],
    'the release day itself counts':[S(po({stockTransfers:stn(1,'2026-12-30',A)})).open.length,1],
    'a row that names no paper cannot be received: from before':[S(po({stockTransfers:[{size:'S',qty:4,ts:iso('2027-01-02')}]})).any,false],
    'a row with no day is from before':[S(po({stockTransfers:stn(1,'2027-01-02',A).map(r=>Object.assign(r,{ts:null}))})).any,false],
    'an STN taken off again (minus rows) does not travel':[S(po({stockTransfers:stn(1,'2027-01-02',A).concat(stn(1,'2027-01-02',{S:-10,M:-20}))})).any,false],
    'short and too many are kept apart, never set off against each other':[(()=>{const s=S(po({stockTransfers:stn(1,'2027-01-02',A),whIn:[cntd('w',1,A,{S:8,M:21},'2027-01-04')]}));return[s.short,s.over,J(s.batches[0].diff)].join('/');})(),'2/1/{"S":-2,"M":1}'],
    'a size that was not sent is a difference':[J(S(po({stockTransfers:stn(1,'2027-01-02',A),whIn:[cntd('w',1,A,{S:10,M:19,'3XL':1},'2027-01-04')]})).batches[0].diff),'{"M":-1,"3XL":1}'],
    'QC changes the paper after it was received: the difference is against the paper as it is now':[J(S(po({stockTransfers:stn(1,'2027-01-02',{S:9,M:20}),whIn:[r1]})).batches[0].diff),'{"S":1}'],
    'the paper is gone from the PO: the receipt stays, as a difference':[(()=>{const s=S(po({stockTransfers:[],whIn:[r1]}));return[s.batches[0].gone,s.received,s.over,s.open.length].join('/');})(),'true/30/30/0'],
    'taken back: it waits again, the entry stays in the list':[(()=>{const p=po({stockTransfers:stn(1,'2027-01-02',A),whIn:[r1,{id:'u',what:'undo',undo:'w1',why:'wrong',at:at('2027-01-05'),by:'umair'}]}),s=S(p);return[s.open.length,s.received,p.whIn.length].join('/');})(),'1/0/2'],
    'old-style PO: its papers are received too, QC has no open pieces to wait for':[(()=>{const s=S(po({flow:undefined,currentStage:'completed',stockTransfers:stn(1,'2027-01-02',A),whIn:[r1]}));return[s.any,s.left,s.finished].join('/');})(),'true/0/true'],
    'junk never throws':[[null,{},{whIn:'x',stockTransfers:7},{whIn:[null,3],stockTransfers:[null,{size:1}]}].map(p=>S(p).finished).join(),'false,false,false,false'],
    /* finished */
    'QC closed, one paper open: not finished, and it says for what it waits':[J(c('whiWaits',S(shut({whIn:[r1]})))),'["STN-2 is not received yet (10 pieces)"]'],
    'the last paper received: finished by itself':[S(shut({whIn:[r1,r2]})).finished,true],
    'finished also with a difference':[S(over()).finished,true],
    'QC still has pieces: not finished, though every paper is in':[(()=>{const s=S(po({stockTransfers:stn(1,'2027-01-02',A),whIn:[r1]}));return s.finished+' '+c('whiWaits',s).join(' / ');})(),'false QC still has 10 pieces / QC has not closed this PO'],
    'the table by size':[(()=>{const p=over(),t=c('whiTable',p,S(p));return t.sizes.join()+' '+t.rows.map(r=>r.label+' '+r.n+' '+t.sizes.map(z=>r.by[z]||0).join(',')).join(' | ');})(),'S,M,L Cut 40 10,25,5 | Passed 40 10,25,5 | Sent 40 10,25,5 | Received 39 10,23,6 | Short or over -1 0,-2,1 | B-stock 0 0,0,0'],
    /* the barcode */
    'a barcode of either record gives its size, in the spelling of the PO':[bars['8961']+' '+bars['8962'],'S 2XL'],
    'one barcode on two sizes: both, so he is asked':[bars['8963'],'S/M'],
    'no barcode on file: CODE-SIZE is read, any spelling':[[bars['GT1-S'],bars['GT1-XXL'],bars['gt1-m']].join(),'S,2XL,M'],
    'the right article in a size that is not on the PO is counted':[[bars['GT1-XL'],bars['GT1-30']].join(),'XL,30'],
    'another article, an unknown code, no size: nothing':[J([bars['GT2-S'],bars['99'],bars['GT1-'],bars['GT1-ZZ']]),'["","","",""]'],
    /* counting */
    'an empty count is not saved':[c('whiStep',count(),A).go,'empty'],
    'as sent: saved at once, no second count':[(()=>{const r=c('whiStep',count({S:'10'},{M:20}),A);return[r.go,J(r.sizes),r.first,r.scanned,r.typed].join('/');})(),'save/{"S":10,"M":20}//20/10'],
    'not as sent: only the sizes that differ are emptied and counted again':[(()=>{const r=c('whiStep',count({S:'10',M:'18'}),A);return[r.go,r.sizes.join(),J(r.count.typed),J(r.count.first),r.count.again.join()].join(' ');})(),'again M {"S":"10"} {"S":10,"M":18} M'],
    'a blank box is a 0 the first time, so it is counted again':[c('whiStep',count({S:'10'}),A).sizes.join(),'M'],
    'a size that was not sent is counted again too':[c('whiStep',count({S:'10',M:'20',XL:'1'}),A).sizes.join(),'XL'],
    'the second time every one of these sizes must be counted':[(()=>{const r=c('whiStep',count({S:'10'},null,{S:10,M:18},['M']),A);return r.go+' '+r.sizes;})(),'miss M'],
    'the second count wins, the first is kept beside it, whatever it says':[(()=>{const r=c('whiStep',count({S:'10',M:'19'},null,{S:10,M:18},['M']),A);return[r.go,J(r.sizes),J(r.first)].join(' ');})(),'save {"S":10,"M":19} {"S":10,"M":18}'],
    'scanned on top of typed':[c('whiOf',count({M:'12'},{M:3}),'M'),15],
    /* adding */
    'received: stamped with the server\'s PO, one entry more':[(()=>{const r=add(two,I(1,A,A)),e=r.list[0];return[r.list.length,e.stn,e.day,e.at===NOW,e.by,e.byName].join('/');})(),'1/STN-1/2027-01-09/true/umair/Umair'],
    'the same entry sent twice is saved once':[err(add(po({stockTransfers:two.stockTransfers,whIn:[Object.assign({},r1,{id:'x1'})]}),I(1,A,{S:9,M:20}))),'same'],
    'two devices, one paper: the second is refused and told who has it':[(()=>{const r=add(po({stockTransfers:two.stockTransfers,whIn:[r1]}),I(1,A,A),M);return r.code+' '+r.error;})(),'stale Umair received STN-1 already: 30 pieces.'],
    'QC changed the paper while he counted: refused':[err(add(two,I(1,{S:9,M:20},{S:9,M:20}))),'stale'],
    'another paper, one from before, a cancelled PO: refused':[[add(two,I(7,A,A)),add(po({stockTransfers:stn(1,'2026-12-29',A)}),I(1,A,A)),add(po({poStatus:'cancelled',stockTransfers:two.stockTransfers}),I(1,A,A))].map(err).join(),'refused,refused,refused'],
    'half pieces, minus, no sizes: refused':[[{S:1.5},{S:-1},{}].map(m=>err(add(two,I(1,A,m)))).join(),'invalid,invalid,invalid'],
    'only the warehouse and the three receive, by job and not by name':[['warehouse','boss','',undefined,'owner'].map(j=>err(add(two,I(1,A,A),{u:'umair',name:'Umair',job:j}))).join(),'ok,ok,forbidden,forbidden,forbidden'],
    'take back: his own within a day, then only the three':[(()=>{const p=po({stockTransfers:two.stockTransfers,whIn:[r1]}),e={id:'u1',what:'undo',undo:'w1',why:'wrong size'},t=r1.at;return[add(p,e,U,t+3600000),add(p,e,U,t+25*3600000),add(p,e,M,t+25*3600000),add(po({stockTransfers:two.stockTransfers,whIn:[Object.assign({},r1,{by:'mustafa'})]}),e,U,t+1000)].map(err).join();})(),'ok,forbidden,ok,forbidden'],
    'take back needs a reason, and happens once':[(()=>{const l=[r1,{id:'u0',what:'undo',undo:'w1',why:'x',at:r1.at+5,by:'umair'}];return[add(po({stockTransfers:two.stockTransfers,whIn:[r1]}),{id:'u1',what:'undo',undo:'w1',why:'  '},M),add(po({stockTransfers:two.stockTransfers,whIn:l}),{id:'u1',what:'undo',undo:'w1',why:'y'},M)].map(err).join();})(),'invalid,same'],
    'after a take back it can be received again':[(()=>{const l=[r1,{id:'u0',what:'undo',undo:'w1',why:'x',at:r1.at+5,by:'umair'}],r=add(po({stockTransfers:two.stockTransfers,whIn:l}),I(1,A,{S:9,M:20}));return r.list.length;})(),3],
    'a clock that is behind: the entry still comes last':[(()=>{const r=add(po({stockTransfers:two.stockTransfers,whIn:[Object.assign({},r1,{at:NOW+9})]}),I(2,B,B));return r.list[1].at===NOW+10;})(),true],
    'the answer was lost and he saves again, with a new id: it is said saved, not refused as his own':[[err(add(po({stockTransfers:two.stockTransfers,whIn:[r1]}),I(1,A,A))),err(add(po({stockTransfers:two.stockTransfers,whIn:[r1]}),I(1,A,{S:9,M:20})))].join(),'same,stale'],
    'a count that waited on a device while the batch was received and taken back: refused, a count made after that is not':[(()=>{const p=po({stockTransfers:two.stockTransfers,whIn:[r1,{id:'u0',what:'undo',undo:'w1',why:'x',at:r1.at+5,by:'umair'}]}),f=n=>err(c('whiAdd',p,I(1,A,A),U,NOW,n));return[f(0),f(1),f(2)].join();})(),'stale,stale,ok'],
    'the take back of another paper does not hold up a count that waited':[err(c('whiAdd',po({stockTransfers:two.stockTransfers,whIn:[r1,{id:'u0',what:'undo',undo:'w1',why:'x',at:r1.at+5,by:'umair'}]}),I(2,B,B),U,NOW,0)),'ok'],
    'QC changed the paper between the first and the second count: no size stays locked, every size is held against the new paper':[(()=>{const o=c('whiOnPaper',c('whiStep',count({S:'10',M:'18'}),A).count,{S:9,M:20}),k=c('whiOnPaper',c('whiStep',count({S:'10',M:'18'}),A).count,A),r=c('whiStep',Object.assign(o,{typed:{S:'10',M:'20'}}),{S:9,M:20});return[o.first,k.first&&k.first.M,r.go,r.sizes.join()].join('/');})(),'/18/again/S'],
    'sizes in words and in numbers: ONE SIZE, 32':[(()=>{const m={'ONE SIZE':3,'32':4,'30':1},p=po({sizes:m,cutQty:m,stockTransfers:stn(1,'2027-01-02',m)}),r=add(p,I(1,m,{'ONE SIZE':3,'32':3,'30':1})),s=S(Object.assign({},p,{whIn:r.list}));return[c('whiSizes',Object.keys(m)).join(),s.received,J(s.batches[0].diff),c('((k)=>whiPiece(new Map(),"GT1",k,"GT1-ONE SIZE"))',Object.keys(m)).join()].join('/');})(),'ONE SIZE,30,32/7/{"32":-1}/ONE SIZE'],
    'a batch of which nothing came: 0 is a count, after the second time':[(()=>{const z={S:'0',M:'0'},a=c('whiStep',count(z),A),b=c('whiStep',Object.assign(a.count,{typed:z}),A),r=add(two,I(1,A,b.sizes)),s=S(po({stockTransfers:two.stockTransfers,whIn:r.list}));return[a.go,b.go,s.open.map(x=>x.stn).join(),s.received,s.short].join('/');})(),'again/save/STN-2/0/30'],
    /* TU */
    'not for overselling: what was received goes into TU, less what was marked':[[J(S(po({stockTransfers:two.stockTransfers,whIn:[r1]})).tu),J(S(po({stockTransfers:two.stockTransfers,whIn:[r1,tu('t',A)]})).tu.due),J(S(po({stockTransfers:two.stockTransfers,whIn:[r1,tu('t',A),r2]})).tu.due)].join(' '),'{"kind":"add","due":{"S":10,"M":20}} {} {"M":5,"L":5}'],
    'marked, then the receipt is taken back: TU must come down again':[J(S(po({stockTransfers:two.stockTransfers,whIn:[r1,tu('t',A),{id:'u',what:'undo',undo:'w1',at:at('2027-01-07'),by:'mustafa'}]})).tu.due),'{"S":-10,"M":-20}'],
    'overselling and not finished: nothing is due yet':[J(S(po({oversell:true,stockTransfers:two.stockTransfers,whIn:[r1]})).tu),'{"kind":"wait","due":{}}'],
    'overselling and finished: received against ordered':[J(S(over()).tu),'{"kind":"fix","due":{"M":-2,"L":1}}'],
    'overselling, part went over before this screen: that part stands as sent':[J(S(shut({oversell:true,stockTransfers:stn(1,'2026-12-28',A).concat(stn(2,'2027-01-03',B)),whIn:[r2]})).tu),'{"kind":"fix","due":{}}'],
    'the PO does not say: not known, no number':[J(S(po({oversell:undefined,stockTransfers:two.stockTransfers,whIn:[r1]})).tu),'{"kind":"unknown","due":{}}'],
    'a sample: nothing for TU':[S(po({poType:'sample',stockTransfers:two.stockTransfers,whIn:[r1]})).tu.kind,'none'],
    'Done in TU: only the three, only the numbers that are due now':[(()=>{const p=po({stockTransfers:two.stockTransfers,whIn:[r1]}),e=m=>({id:'t1',what:'tu',sizes:m});return[add(p,e(A),U),add(p,e(A),M),add(p,e({S:10}),M),add(po({stockTransfers:two.stockTransfers}),e(A),M)].map(err).join();})(),'forbidden,ok,stale,stale'],
    /* the Registry */
    'Registry: QC closed and a paper open = Warehouse since the close, stuck from 4 days':[mile(shut()),'warehouse 5 stuck live'],
    'Registry: 3 days in the Warehouse is not stuck':[mile(shut({qcReconClosedAt:at('2027-01-06')})),'warehouse 3  live'],
    'Registry: the last paper received = Finished, since that receipt':[(()=>{const f=c('porFull',shut({whIn:[r1,r2]}),null,{now:NOW});return[f.mile.id,f.mile.sinceMs===r2.at,f.live,f.visits.map(v=>v.id).slice(-2).join('>')].join('/');})(),'done/true/false/warehouse>done'],
    'Registry: taken back = Warehouse again':[mile(shut({whIn:[r1,r2,{id:'u',what:'undo',undo:'w2',at:at('2027-01-06'),by:'umair'}]})).split(' ')[0],'warehouse'],
    'Registry: a person\'s word after the close wins':[mile(shut({moves:[{to:'done',day:'2027-01-06',at:at('2027-01-06'),by:'afnan',byName:'Afnan'}]})).split(' ')[0],'done'],
    'Registry: QC closed it but still has pieces: at QC, as before':[mile(shut({packingReceipts:po().packingReceipts.concat({receiptId:'r2',size:'S',qty:5,ts:iso('2026-12-29')})})).split(' ')[0],'qc'],
    'Registry: the track shows Warehouse to come from the release day on, for a new-style PO':[[c('porSteps',c('porFull',po(),null,{now:NOW}),NOW),c('porSteps',c('porFull',po(),null,{now:at('2026-12-29')}),at('2026-12-29'))].map(l=>l.filter(x=>x.id==='warehouse').map(x=>x.state).join()).join('|'),'todo|']
  };
}
/* POs as they are today: with and without this file the Registry says the same. */
const TODAY=[po(),po({stockTransfers:stn(1,'2026-12-20',A)}),shut({qcReconClosedAt:at('2026-12-24'),stockTransfers:stn(1,'2026-12-20',A).concat(stn(2,'2026-12-23',B))}),shut({stockTransfers:[]}),shut({qcReconClosedAt:undefined,stockTransfers:stn(1,'2026-12-20',A)}),
  po({flow:undefined,currentStage:'completed',poStatus:'complete',stages:{qc:{done:true,doneAt:iso('2026-12-20')}},stockTransfers:stn(1,'2026-12-19',A)}),
  po({flow:undefined,currentStage:'completed',poStatus:'complete',stages:{qc:{done:true,doneAt:iso('2027-01-05')}},stockTransfers:stn(1,'2027-01-04',A)}),po({flow:undefined,currentStage:'cutting',cutAt:null}),
  po({poStatus:'cancelled'}),po({poStatus:'reserved',entryStartedAt:null,cutAt:null,packingReceipts:[],qcDispositions:[]}),po({moves:[{to:'done',day:'2026-12-29',at:at('2026-12-29'),by:'afnan'}]})];

module.exports=async function(){
  const s=suite('wh-core');
  s.section('the rules');
  const R=run();Object.keys(R).forEach(k=>s.eq(k,R[k][0],R[k][1]));
  s.section('the POs of today: the Registry says what it said before');
  const now=core(),was=core({without:true}),far=at('2026-12-29','14');   // the day before the release: also the tracks are the same
  TODAY.forEach((p,i)=>{
    const strip=f=>{delete f.wh;return J(f);},say=c=>strip(c('porFull',p,null,{now:NOW})),steps=c=>J(c('porSteps',c('porFull',p,null,{now:far}),far));
    s.ok(`PO ${i+1} (${JSON.parse(say(now)).mile.id})`,say(now)===say(was)&&steps(now)===steps(was));
  });
  s.section('each rule undone once: a named check fails');
  [
    ['an STN from before the release day is never waited for',"||b.day<WHI_FROM",""],
    ['urgent: a receipt that was taken back does not count',"e.what==='in'&&!undone.has(e.id)).flatMap","e.what==='in').flatMap"],
    ['urgent: units that any of two POs here can fill are one number, a line for one PO apart',"of:pos.length","of:1"],
    ['urgent: no POs read: not known, never 0',"got=pos?r.n.wh:null","got=r.n.wh||0"],
    ['urgent: a waiting batch is marked with what it could still fill',"b.sent[z]>0?","true?"],
    ['short and too many are kept apart, never set off against each other',"if(n<0)S.short-=n;else S.over+=n;","S.short-=n;"],
    ['QC still has pieces: not finished, though every paper is in',"S.closedByQc&&!(v2&&Q.open)&&",""],
    ['taken back: it waits again, the entry stays in the list',"&&!undone.has(e.id)",""],
    ['one barcode on two sizes: both, so he is asked',"if(l.indexOf(s)<0)l.push(s)","l[0]=s"],
    ['another article, an unknown code, no size: nothing',"if(own.length<2||c.indexOf(own)!==0)return[];",""],
    ['not as sent: only the sizes that differ are emptied and counted again',"if(bad.length){","if(false){"],
    ['the second time every one of these sizes must be counted',"if(miss.length)","if(false)"],
    ['the same entry sent twice is saved once',"if(log.some(x=>x.id===e.id))return{same:true};",""],
    ['two devices, one paper: the second is refused and told who has it',"if(b.got)return no('stale'","if(false)return no('stale'"],
    ['the answer was lost and he saves again, with a new id: it is said saved, not refused as his own',"if(b.got&&b.got.by===who.u&&","if(false&&"],
    ['a count that waited on a device while the batch was received and taken back: refused, a count made after that is not',"if(typeof seen==='number'&&","if(false&&"],
    ['QC changed the paper between the first and the second count: no size stays locked, every size is held against the new paper',"c.first&&!_whiSame(_whiMap(c.sent),sent)?","false?"],
    ['QC changed the paper while he counted: refused',"if(!_whiSame(b.sent,_whiMap(e.sent)))","if(false)"],
    ['only the warehouse and the three receive, by job and not by name',"if(!whiMay(who.job,e.what==='tu'?'tu':'in'))","if(false)"],
    ['take back: his own within a day, then only the three',"&&now-(porMs(e.at)||0)<=WHI_OWN_MS",""],
    ['overselling, part went over before this screen: that part stands as sent',"_whiPlus(_whiPlus(due,old),","_whiPlus(due,"],
    ['Done in TU: only the three, only the numbers that are due now',"if(!_whiSame(S.tu.due,_whiMap(e.sizes)))","if(false)"],
    ['a clock that is behind: the entry still comes last',"const at=Math.max(now,","const at=Math.min(now,"]
  ].forEach(b=>{
    if(WH.indexOf(b[1])<0){s.ok('"'+b[0]+'": the source line is there',false);return;}
    let r;try{r=run({src:WH.split(b[1]).join(b[2])})[b[0]];}catch(e){r=['threw',''];}
    s.ok('undone, "'+b[0]+'" fails',r[0]!==r[1]);
  });
  return s;
};
