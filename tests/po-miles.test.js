/* The miles of a PO (js/por-core.js): where it is, since when, stuck or not, Live or Old, and the track. Pure functions, hand-worked days,
   now = Sun 27 Dec 2026 14:00 PKT. Made-up POs. Logic only: not Firestore, not a screen (tests/po-registry.test.js draws it). */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const {suite,ROOT}=require('./harness');
const SRC=fs.readFileSync(path.join(ROOT,'js/por-core.js'),'utf8');
const J=JSON.stringify;
function core(src){const m={exports:{}};vm.runInNewContext('(function(module){'+(src||SRC)+'\n})',{console})(m);return m.exports;}

const at=(d,h)=>Date.parse('2026-12-'+String(d).padStart(2,'0')+'T'+(h||'11')+':00:00+05:00'),NOW=at(27,'14');
const base=o=>Object.assign({id:'PO-900',fbKey:'PO-900',name:'Test Tee | Blue',code:'GT001',ts:at(10),createdAt:'2026-12-10',createdBy:'Afnan',qty:150,sizes:{M:150}},o);
const draft=o=>base(Object.assign({flow:2,poStatus:'reserved'},o));
const entry=o=>base(Object.assign({flow:2,poStatus:'in_production',currentStage:'cutting',entryStartedAt:at(12),stages:{cutting:{done:false}}},o));
const cut=o=>base(Object.assign({flow:2,poStatus:'in_production',currentStage:'qc',entryStartedAt:at(12),cutAt:new Date(at(14)).toISOString(),cutQty:{M:146},stages:{cutting:{done:true}}},o));
const move=(to,day,rec,by)=>({to:to,day:'2026-12-'+String(day).padStart(2,'0'),at:rec,by:(by||'afnan').toLowerCase(),byName:by||'Afnan'});
const got=(day,qty,x)=>Object.assign({receiptId:'r'+day,size:'M',qty:qty,ts:new Date(at(day)).toISOString(),by:'Faizan'},x);
const old=o=>base(Object.assign({id:'PO-300',fbKey:'PO-300',ts:Date.parse('2026-11-01T11:00:00+05:00'),createdAt:'2026-11-01',poStatus:'in_production',currentStage:'cutting',releasedAt:'2026-11-02T06:00:00.000Z'},o));
const pass=(day,x)=>Object.assign({id:'GP-1',gpType:'fabric',poId:'PO-300',date:day,cutMaster:'Alam'},x);

function run(C){
  const full=(po,idx)=>C.porFull(po,C.porIndex(Object.assign({passes:[],marks:[],jobs:[]},idx||{})),{now:NOW});
  const say=(po,idx)=>{const f=full(po,idx);return[f.mile.id,f.days,f.stuck,f.live?'live':'old'].join(' ');};
  const visits=po=>full(po).visits.map(v=>v.id).join(' > ');
  const dyeTrip=cut({qcStartedAt:at(16),packingReceipts:[got(16,40)],moves:[move('dye',18,at(18))]}),PJ={jobs:[{kind:'printing',vendor:'Vendor A'},{kind:'embroidery',vendor:'Vendor B'}],work:{}},gp=(d,o)=>Object.assign({id:'GP-1',poId:cut().id,gpType:'garments',gpReason:'process',purpose:'Printing',dest:'Vendor A',ts:at(d),date:'2026-12-'+d,totalUnits:146,returnedQty:0,expectReturn:true},o),
    OVER={returnedQty:146,expectReturn:false,closedAt:at(26),returnStatus:'Complete'},pf=(l,o)=>C.porFull(cut(Object.assign({},PJ,o)),C.porIndex({passes:l}),{now:NOW}),dyeBack=cut({packingReceipts:[got(16,140),got(24,6)],moves:[move('dye',18,at(18))]});
  const qd=(kind,qty,x)=>Object.assign({size:'M',kind:kind,qty:qty,ts:new Date(at(26)).toISOString()},x),sent=(day,qty)=>({size:'M',qty:qty,ts:new Date(at(day)).toISOString()});
  const closed=o=>cut(Object.assign({currentStage:'completed',qcReconClosedAt:at(22),packingReceipts:[got(21,146)]},o)),open=po=>{const q=full(po).qc;return[q.sort,q.repair,q.ready,q.box,q.odd].join('/');};
  const tag=(code,name,m,w)=>({code:code,name:name,tags:{method:m,washed:w||[]}}),LIB={GT001:tag('GT001','Test Tee | Blue',['Screen print'],['Garment dye']),GH1:tag('GH1','Classic Hoodie | Red',['Basic']),GH2:tag('GH2','Classic Hoodie | Navy',['Basic']),GH3:{code:'GH3',name:'Classic Hoodie | Teal',tags:{}},GS1:tag('GS1','Odd One',['Patch or applique']),GX1:{code:'GX1',name:'Extra | Black',approved:{by:'a'},work:{embroidery:{vendor:'x'}},tags:{method:['Basic']}},GX2:{code:'GX2',name:'Extra | Grey',work:{embroidery:{vendor:'x'}},tags:{method:['Basic']}}};
  const nx=(po,lib)=>{const f=C.porFull(po,C.porIndex({}),{now:NOW,lib:lib===undefined?LIB:lib});return f.next?f.next.label+(f.next.sure?'':'?')+' '+f.due.how:'none';};
  return{
    /* the way through */
    'a draft of 17 days waits long, it is not "stuck"':[say(draft()),'draft 17 waiting live'],
    'a draft of 6 days: nothing':[say(draft({ts:at(21),createdAt:'2026-12-21'})),'draft 6  live'],
    'data entry started: cutting, since that day':[say(entry({entryStartedAt:at(25)})),'cutting 2  live'],
    'cut, nobody said where: since the cut day, stuck from 4 days':[say(cut()),'cut 13 stuck live'],
    '3 days is not stuck, 4 is':[[say(cut({cutAt:new Date(at(24)).toISOString()})),say(cut({cutAt:new Date(at(23)).toISOString()}))].join('|'),'cut 3  live|cut 4 stuck live'],
    'told printing / embroidery / stitching':[['printing','embroidery','stitching'].map(x=>say(cut({moves:[move(x,25,at(25))]}))).join('|'),'printing 2  live|embroidery 2  live|stitching 2  live'],
    'garment dye is stuck from 10 days, not from 4':[[say(cut({moves:[move('dye',18,at(18))]})),say(cut({moves:[move('dye',17,at(17))]}))].join('|'),'dye 9  live|dye 10 stuck live'],
    'QC pressed Start and counted nothing: nothing moves':[say(cut({qcStartedAt:at(26)})),'cut 13 stuck live'],
    'the first pieces QC counts: at QC from that day, also when it is a part':[[say(cut({packingReceipts:[got(18,100),got(25,46)]})),say(cut({packingReceipts:[got(25,5)]}))].join('|'),'qc 9 stuck live|qc 2  live'],
    'the first receipt voided: the day is the first one that stands':[say(cut({packingReceipts:[got(18,5),got(19,-5,{receiptId:'v',voidOf:'r18'}),got(25,40)]})),'qc 2  live'],
    'a minus with no name of a receipt, and nothing left: QC has nothing':[say(cut({packingReceipts:[got(18,5),got(19,-5,{receiptId:'v'})]})),'cut 13 stuck live'],
    /* the numbers */
    'after a word, QC counts 5 more: it is at QC again, since that count':[(()=>{const p=cut({moves:[move('stitching',18,at(18))],packingReceipts:[got(27,5)]});return say(p)+' | '+visits(p);})(),'qc 0  live | draft > cutting > cut > stitching > qc'],
    'pieces: what was cut, else what was ordered, also when QC sent some on':[[cut({packingReceipts:[got(19,5)],stockTransfers:[sent(19,4)]}),draft()].map(p=>C.porPieces(full(p))).join(),'146,150'],
    'a word after QC counted all moves it':[say(cut({packingReceipts:[got(24,146)],moves:[move('stitching',26,at(26))]})),'stitching 1  live'],
    'the only receipt voided: not at QC any more':[say(cut({qcStartedAt:at(25),packingReceipts:[got(25,5),got(26,-5,{receiptId:'v',voidOf:'r25'})]})),'cut 13 stuck live'],
    /* back and forth */
    'a part at QC, then garment dye: a later word stays':[say(dyeTrip)+' | '+visits(dyeTrip),'dye 9  live | draft > cutting > cut > qc > dye'],
    'garment dye comes back: QC counts pieces after the word, it is at QC again':[say(dyeBack)+' | '+visits(dyeBack),'qc 3  live | draft > cutting > cut > qc > dye > qc'],
    'a person says it is back at QC, then QC counts: the day he said stays':[say(cut({packingReceipts:[got(16,140),got(26,6)],moves:[move('dye',18,at(18)),move('qc',25,at(25))]})),'qc 2  live'],
    'a word said after QC wins, also when it is about an earlier day':[say(cut({packingReceipts:[got(20,146)],moves:[move('stitching',19,at(22))]})),'stitching 8 stuck live'],
    'a word said before QC counted loses to QC':[say(cut({packingReceipts:[got(26,146)],moves:[move('stitching',19,at(19))]})),'qc 1  live'],
    'the same place said again keeps its first day, one visit':[(()=>{const p=cut({moves:[move('stitching',16,at(16)),move('stitching',25,at(26),'Ammar')]});return say(p)+' | '+visits(p);})(),'stitching 11 stuck live | draft > cutting > cut > stitching'],
    /* undo */
    'the last word taken back: the old place and its days return':[(()=>{const p=cut({moves:[move('stitching',18,at(18)),move('qc',27,at(27)),{undo:at(27),day:'2026-12-27',at:at(27)+1,by:'afnan'}]});return say(p)+' | '+visits(p);})(),'stitching 9 stuck live | draft > cutting > cut > stitching'],
    'the only word taken back: "place not told" again':[say(cut({moves:[move('done',26,at(26)),{undo:at(26),day:'2026-12-27',at:at(27),by:'afnan'}]})),'cut 13 stuck live'],
    /* closed by QC */
    'QC closed it, 27 to sort and 8 in repair: still live, at QC':[(()=>{const p=closed({qcDispositions:[qd('passed',111),qd('rafu',5),qd('washing',3)],stockTransfers:[sent(26,111)]});return say(p)+' | '+open(p);})(),'qc 6 stuck live | 27/8/0/0/false'],
    'passed and not sent, B-stock not boxed: still live':[(()=>{const p=closed({qcDispositions:[qd('passed',136),qd('bstock',10)],stockTransfers:[sent(26,126)],bsBoxed:{M:4}});return say(p)+' | '+open(p);})(),'qc 6 stuck live | 0/0/10/6/false'],
    'every piece sent or boxed: finished, on the day the last one left':[say(closed({qcDispositions:[qd('passed',130),qd('alteration',6),qd('rework_to_barcode',4),qd('rework_to_bstock',2),qd('bstock',10)],stockTransfers:[sent(26,134)],bsBoxed:{M:12}})),'done 1  old'],
    'closed short at 98 of 146 with all 98 sent: finished, 48 never came':[(()=>{const p=closed({packingReceipts:[got(21,98)],qcDispositions:[qd('passed',98)],stockTransfers:[sent(26,98)]});return say(p)+' | '+(full(p).qc.cut-full(p).qc.rec);})(),'done 1  old | 48'],
    'closed with pieces open, then sent to garment dye by a person':[say(closed({qcDispositions:[],moves:[move('dye',26,at(26))]})),'dye 1  live'],
    'a cancelled sorting line (minus) opens the pieces again':[open(closed({qcDispositions:[qd('rafu',8),qd('rafu',-8)]})),'146/0/0/0/false'],
    'more sorted than received: said, never a minus':[open(closed({qcDispositions:[qd('passed',150)]})).split('/').pop(),'true'],
    'QC opened it again after a word: at QC since that day':[say(cut({qcReopenedAt:at(26),qcReconClosedAt:at(22),packingReceipts:[got(21,98)],moves:[move('stitching',24,at(24))]})),'qc 1  live'],
    'an old-style PO that was completed stays finished':[say(old({currentStage:'completed',stages:{qc:{done:true,doneAt:new Date(at(20)).toISOString()}},packingReceipts:[got(20,50)]})),'done 7  old'],
    /* a vendor's gate pass */
    'a pass: at that vendor since the pass day, a record, no "?"':[(()=>{const f=pf([gp(24)]);return[f.mile.id,f.days,f.stuck,f.vendor.dest,f.next.id,f.next.sure].join();})(),'printing,3,,Vendor A,embroidery,true'],
    'part of it back: it stays, with the numbers':[(()=>{const f=pf([gp(20,{returnedQty:80})]);return[f.mile.id,f.days,f.stuck,f.vendor.back+' of '+f.vendor.sent,f.vendor.over].join();})(),'printing,7,stuck,80 of 146,false'],
    'all back: not at the vendor any more, place not told, next job kept':[(()=>{const f=pf([gp(20,OVER)]);return[f.mile.id,f.days,f.place,f.next.id,f.visits.map(v=>v.id).join('>')].join();})(),'cut,1,Back from Vendor A,embroidery,draft>cutting>cut>printing>cut'],
    'its track: the job done, the next one to come, nothing twice':[(()=>C.porSteps(pf([gp(20,OVER)]),NOW).map(x=>x.id+':'+x.state).join(' '))(),'draft:done cutting:done cut:done printing:done cut:now embroidery:todo stitching:todo qc:todo done:todo'],
    'closed short: what will not come back is missing, with the reason':[(()=>{const v=pf([gp(20,Object.assign({},OVER,{returnedQty:140,closedShort:true,closeReason:'burnt'}))]).vendor;return[v.short,v.why,v.over].join();})(),'6,burnt,true'],
    'all back within the tolerance, 2 fewer: never called missing':[pf([gp(20,Object.assign({},OVER,{returnedQty:144}))]).vendor.short,0],
    'a cancelled, a removed and a sale pass count nothing':[[{cancelled:true},{voided:{at:1}},{sale:{amount:1}}].map(x=>pf([gp(20,x)]).mile.id).join(),'cut,cut,cut'],
    'a pass of fabric, or for another reason, is no vendor job':[[{gpType:'fabric'},{gpReason:'sale'},{purpose:'Repair'},{poId:'PO-999'}].map(x=>pf([gp(20,x)]).mile.id).join(),'cut,cut,cut,cut'],
    'the newest pass wins':[pf([gp(20,OVER),gp(26,{id:'GP-2',purpose:'Embroidery',dest:'Vendor B'})]).vendor.dest,'Vendor B'],
    'two passes of one job, one is back: still there, added up':[(()=>{const f=pf([gp(20,Object.assign({},OVER,{totalUnits:100,returnedQty:100})),gp(21,{id:'GP-2',totalUnits:46})]);return[f.mile.id,f.vendor.back+' of '+f.vendor.sent].join();})(),'printing,100 of 146'],
    'a later word wins, and a return after it says nothing':[(()=>{const f=pf([gp(20,OVER)],{moves:[move('stitching',22,at(22))]});return f.mile.id;})(),'stitching'],
    'a word before the pass: the pass wins':[pf([gp(24)],{moves:[move('stitching',22,at(22))]}).mile.id,'printing'],
    'QC counts pieces after the pass: at QC':[pf([gp(20)],{packingReceipts:[got(25,6)]}).mile.id,'qc'],
    'a pass made by hand on the Gate Pass page names no PO: it tells no place':[(()=>{const f=C.porFull(cut(),C.porIndex({passes:[gp(24,{poId:undefined,spec:'PO-900'})]}),{now:NOW});return[f.mile.id,!!f.vendor].join();})(),'cut,false'],
    'a pass does not end garment dye':[pf([gp(24)],{moves:[move('dye',22,at(22))]}).mile.id,'dye'],
    '"Sublimation print" is sublimation':[pf([gp(24,{purpose:'Sublimation print'})]).mile.id,'sublimation'],
    'an old-style PO with a vendor pass is live':[C.porFull(old({currentStage:'cutting',releasedAt:null}),C.porIndex({passes:[gp(24,{poId:old({}).id})]}),{now:NOW}).live,true],
    'the vendor is found by the search':[C.porMatches(pf([gp(24)]),'vendor a'),true],
    /* the jobs New PO saves */
    'jobs: in the order they travel, with the vendor, no "?"':[(()=>{const o={jobs:[{kind:'sublimation',vendor:'Vendor S',after:'cut'},{kind:'printing',vendor:'Vendor P',after:'cut'}],work:{printing:true,sublimation:true,dye:true}},f=full(cut(o)),g=full(cut(Object.assign({moves:[move('sublimation',25,at(25))]},o)));
      return[f.next.label,f.next.sure,f.next.why,g.next.label,C.porSteps(g,NOW).map(x=>x.id+':'+x.state).join(' ')].join('|');})(),'Sublimation|true|Vendor S|Printing|draft:done cutting:done cut:done sublimation:now printing:todo stitching:todo qc:todo dye:todo done:todo'],
    'garment dye PO: stitching, QC, garment dye, QC, then the jobs with no mark':[(()=>{const o=m=>Object.assign({jobs:[{kind:'printing',vendor:'Vendor P'}],work:{printing:true,dye:true}},m),l=[gp(20,{purpose:'Garment dye',dest:'Febknit'})],back=[Object.assign({},l[0],OVER)],rec={packingReceipts:[got(18,146)]},nxt=f=>f.mile.id+'>'+(f.next?f.next.id:'');
      const F=(m,p)=>C.porFull(cut(o(m)),C.porIndex({passes:p||[]}),{now:NOW}),b=F(rec,back);
      return[nxt(F({})),nxt(F({moves:[move('stitching',17,at(17))]})),nxt(F(rec)),nxt(F(rec,l)),nxt(b),b.place,nxt(F(rec,back.concat(gp(27,{purpose:'Printing'})))),C.porSteps(b,NOW).map(x=>x.id+':'+x.state).join(' ')].join('|');})(),
      'cut>stitching|stitching>qc|qc>dye|dye>qc|qc>printing|Back from Febknit|printing>qc|draft:done cutting:done cut:done stitching:missed qc:done dye:done qc:now printing:todo done:todo'],
    'jobs empty: straight to stitching, a fact; it wins over old ticks':[nx(cut({jobs:[],sheetVersion:1,work:{printing:true}})),'Stitching tick'],
    /* the next job */
    'ticks: a fact, in the order printing, embroidery, sublimation':[[nx(draft({sheetVersion:1,work:{printing:true,embroidery:true,sublimation:true}})),nx(cut({sheetVersion:1,work:{printing:true,embroidery:true,sublimation:true},moves:[move('printing',25,at(25))]})),nx(cut({sheetVersion:1,work:{printing:true,embroidery:true,sublimation:true},moves:[move('printing',25,at(25)),move('embroidery',26,at(26))]}))].join('|'),'Printing tick|Embroidery tick|Sublimation tick'],
    'ticks with nothing ticked: straight to stitching':[nx(cut({sheetVersion:2,work:{}})),'Stitching tick'],
    'tags: with "?"':[nx(cut()),'Printing? tags'],
    'late pieces QC counts while Febknit has the lot do not end the dye; its pass coming back does':[(()=>{const l=gp(20,{purpose:'Garment dye',dest:'Febknit'}),po=cut({work:{dye:true},jobs:[],packingReceipts:[got(18,100),got(22,46)]}),g=p=>say(po,{passes:p});
      return[g([l]),g([Object.assign({},l,OVER)]),g([Object.assign({},l,{returnedQty:140,closedShort:true,expectReturn:false,closedAt:at(26)})])].join('|');})(),'dye 7  live|qc 1  live|qc 1  live'],
    'after stitching: garment dye when the tag says so':[nx(cut({moves:[move('printing',20,at(20)),move('stitching',26,at(26))]})),'Garment dye? tags'],
    'approved extra work comes before the tags; not approved, it does not count':[[nx(cut({code:'GX1',name:'Extra'})),nx(cut({code:'GX2',name:'Extra'}))].join('|'),'Embroidery? extra|Stitching? tags'],
    'two other colours that say the same':[nx(cut({code:'GH3',name:'Classic Hoodie | Teal'})),'Stitching? colours'],
    'one other colour is not enough; a patch says nothing; no library: not known':[[nx(cut({code:'GH3',name:'Classic Hoodie | Teal'}),{GH1:LIB.GH1}),nx(cut({code:'GS1',name:'Odd One'})),nx(cut(),null)].join('|'),'not known unknown|not known unknown|not known unknown'],
    'embellishment.required and old job copies are never used':[nx(cut({code:'GZ9',embellishment:{required:true},jobCopies:{embroidery:true}})),'not known unknown'],
    'the code decides the article: the shop\'s name, and the PO\'s own where it is really another one':[['Other thing','Test Tees | Blue','Blue | test tee',''].map(n=>{const f=C.porFull(cut({name:n}),C.porIndex({}),{now:NOW,lib:LIB});return f.name+':'+f.article.written;}).concat(full(cut({name:'Own'})).name).join('/'),'Test Tee | Blue:Other thing/Test Tee | Blue:/Test Tee | Blue:/Test Tee | Blue:/Own'],
    'the name is chosen as on the library page':[[[{},['Shop B']],[{log:[{f:'name'}]},['Shop B']],[{},['Shop B','list a']],[{},[]],[null,['Shop B']]].map(x=>C.porArticle({code:'q1',name:'z'},{Q1:x[0]&&Object.assign({name:'List A'},x[0])},{Q1:{titles:x[1]}}).name).join('/'),'Shop B/List A/List A/List A/Shop B'],
    'a code nobody knows: said only when both lists are read, never for a product of the library or a sample':[[[{},{}],[null,{}],[{},null],[{Q1:{name:'New'}},{}],[{},{Q1:{titles:['x']}}],[{},{},{poType:'sample'}],[{},{},{code:''}]].map(x=>C.porArticle(Object.assign({code:'q1',name:'z'},x[2]),x[0],x[1]).missing).join(),'true,false,false,false,false,false,false'],
    'search finds both names':[['tee blue','other thing','sublime'].map(q=>C.porMatches(C.porFull(cut({name:'Other thing'}),C.porIndex({}),{now:NOW,lib:LIB}),q)).join(),'true,true,false'],
    'the next job changes no place, no day, no Stuck':[J(['mile','days','stuck','visits'].map(k=>C.porFull(cut(),C.porIndex({}),{now:NOW,lib:LIB})[k])),J(['mile','days','stuck','visits'].map(k=>C.porFull(cut(),C.porIndex({}),{now:NOW})[k]))],
    /* search */
    'plurals: trousers, black hoodies, and a word that ends in s by itself':[[['Essential Trouser | Black','trousers'],['Classic Hoodie | Black','black hoodies'],['Classic Hoodie | Navy','black hoodies'],['Boss Tee','boss']].map(x=>C.porMatches(full(cut({name:x[0]})),x[1])).join(),'true,true,false,true'],
    /* clocks */
    'a day after today (a clock ahead) gives no number and no stuck':[(()=>{const f=full(cut({moves:[{to:'stitching',day:'2026-12-30',at:at(26),by:'afnan'}]}));return[f.mile.id,f.days,f.stuck].join('/');})(),'stitching//'],
    'a phone clock behind: the order is by "at", so the writer must put it last':[say(cut({packingReceipts:[got(20,146)],moves:[move('dye',26,at(20)+1)]})),'dye 1  live'],
    'a word that is no place is not used':[say(cut({moves:[{to:'moon',day:'2026-12-20',at:at(20)},null,'x']})),'cut 13 stuck live'],
    /* hold */
    'on hold is never stuck':[say(cut(),{marks:[{fbKey:'PO-900',marks:{hold:{reason:'trims'}}}]}),'cut 13  live'],
    /* the end */
    'told finished: off the Live list':[say(cut({moves:[move('done',26,at(26))]})),'done 1  old'],
    'finished by mistake, then said again: Live again':[say(cut({moves:[move('done',25,at(25)),move('stitching',26,at(26))]})),'stitching 1  live'],
    'closed by QC: finished, whatever was said before':[say(cut({currentStage:'completed',poStatus:'complete',moves:[move('stitching',26,at(26))]})).split(' ')[0],'done'],
    'cancelled: old':[say(draft({poStatus:'cancelled',cancelledAt:new Date(at(20)).toISOString()})).replace(/ .* /,' '),'cancelled old'],
    /* old-style POs: live only with news since 13 Dec 2026 */
    'fabric given 13 Dec: live, at cutting since that day':[say(old(),{passes:[pass('2026-12-13')]}),'cutting 14 stuck live'],
    'fabric given 12 Dec: old':[say(old(),{passes:[pass('2026-12-12')]}).split(' ').pop(),'old'],
    'no fabric at all: old':[say(old()).split(' ').pop(),'old'],
    'a voided gate pass is no news':[say(old(),{passes:[pass('2026-12-20',{voided:true})]}).split(' ').pop(),'old'],
    'cut after 13 Dec: live':[say(old({currentStage:'bundling',cutAt:new Date(at(20)).toISOString(),cutQty:{M:9}})),'cut 7 stuck live'],
    'an old PO somebody spoke about: live, at that place':[say(old({moves:[move('stitching',26,at(26))]})),'stitching 1  live'],
    'gate passes not read: old, and its days are not known (never a wrong number)':[(()=>{const f=C.porFull(old(),C.porIndex({passes:null,marks:null,jobs:null}),{now:NOW});return[f.live,f.days,f.stuck,f.fabric.state].join('/');})(),'false///unread'],
    /* a broken record */
    'junk never throws':[[null,{},{flow:2},{moves:7,packingReceipts:'x',stages:[]}].map(p=>{try{return typeof full(p).mile.id;}catch(e){return'THREW '+e.message;}}).join(),'string,string,string,string'],
    /* the track */
    'the track: done, now, passed with no word, to come':[C.porSteps(C.porFull(cut({packingReceipts:[got(16,146)]}),C.porIndex({}),{now:NOW,lib:LIB}),NOW).map(x=>x.id+':'+x.state+(x.sure?'':'?')).join(' '),'draft:done cutting:done cut:done printing:missed? stitching:missed dye:missed? qc:now done:todo'],
    'a sheet that asks for a dye job shows garment dye to come; one that does not, does not':[[true,false].map(w=>C.porSteps(full(draft({sheetVersion:1,work:{dye:w}})),NOW).some(x=>x.id==='dye')).join(),'true,false'],
    'days at each mile: cutting 12 to 14 Dec = 2, cut 14 to 16 Dec = 2':[(()=>{const t=C.porSteps(full(cut({packingReceipts:[got(16,146)]})),NOW),d=id=>t.find(x=>x.id===id).days;return[d('cutting'),d('cut'),d('qc')].join();})(),'2,2,11'],
    /* the list */
    'every list: the longest first, then the most pieces':[C.porModel([draft({id:'PO-901',fbKey:'PO-901',ts:at(25),createdAt:null}),cut({id:'PO-902',fbKey:'PO-902',cutAt:new Date(at(20)).toISOString()}),cut({id:'PO-903',fbKey:'PO-903',cutQty:{M:9}}),cut({id:'PO-904',fbKey:'PO-904',cutAt:new Date(at(20)).toISOString(),cutQty:{M:200}})],C.porIndex({}),{now:NOW}).live.map(f=>f.id).join(),'PO-903,PO-904,PO-902,PO-901'],
  };
}
module.exports=async function(){
  const s=suite('po-miles');
  s.section('where a PO is, since when, stuck or not');
  const R=run(core());Object.keys(R).forEach(k=>s.eq(k,R[k][0],R[k][1]));
  s.section('each rule undone once: a named check fails');
  [
    ['the first pieces QC counts: at QC from that day, also when it is a part',"Q.counts.forEach(c=>ev.push(","Q.counts.slice(1).forEach(c=>ev.push("],
    ['the first receipt voided: the day is the first one that stands',"&&gone.indexOf(e.receiptId)<0",""],
    ['a minus with no name of a receipt, and nothing left: QC has nothing',"Q.counts=Q.rec>0?","Q.counts=true?"],
    ['garment dye comes back: QC counts pieces after the word, it is at QC again',"(!e.counted||dyeOut(e.at))","true"],
    ['the code decides the article: the shop\'s name, and the PO\'s own where it is really another one',"low.indexOf(x.slice(0,-1))>=0","false"],
    ['a code nobody knows: said only when both lists are read, never for a product of the library or a sample',"&&!a&&!s}","}"],
    ['search finds both names',"f.po&&f.po.name,",""],
    ['every list: the longest first, then the most pieces',"porPieces(b)-porPieces(a)","porPieces(a)-porPieces(b)"],
    ['all back: not at the vendor any more, place not told, next job kept',"if(_porPassOver(g)&&","if(false&&"],
    ['a cancelled, a removed and a sale pass count nothing',"!g.voided&&!g.cancelled&&!g.sale","true"],
    ['a later word wins, and a return after it says nothing',"if(e.how!=='back'||(l&&l.id===e.of))",""],
    ['a pass does not end garment dye',"e.how==='pass'&&e.id!=='dye'||",""],
    ['late pieces QC counts while Febknit has the lot do not end the dye; its pass coming back does',"||dyeOut(e.at)",""],
    ['all back within the tolerance, 2 fewer: never called missing',"l.filter(g=>g.closedShort&&_porPassOver(g))","l"],
    ['jobs: in the order they travel, with the vendor, no "?"',"if(J)return{","if(0)return{"],
    ['a word said after QC wins, also when it is about an earlier day',"ev.sort((a,b)=>a.at-b.at)","ev.sort((a,b)=>a.sinceMs-b.sinceMs)"],
    ['the same place said again keeps its first day, one visit',"if(l.sinceMs===null)l.sinceMs=e.sinceMs;","l.sinceMs=e.sinceMs;"],
    ['the last word taken back: the old place and its days return',"&&gone.indexOf(m.at)<0",""],
    ['QC closed it, 27 to sort and 8 in repair: still live, at QC',"&&!(Q.closed&&Q.open)){","){"],
    ['embellishment.required and old job copies are never used',"if(P.sheetVersion>0&&_porObj(P.work))return Object.assign(_porWorkJobs(P.work)","if(P.jobCopies)return Object.assign(_porWorkJobs(P.jobCopies)"],
    ['plurals: trousers, black hoodies, and a word that ends in s by itself',"/^[a-z]{4,}s$/.test(w)","false"],
    ['on hold is never stuck',"if(held||typeof days","if(typeof days"],
    ['garment dye is stuck from 10 days, not from 4',"mile==='dye'?POR_STUCK.dye:POR_STUCK.mile","POR_STUCK.mile"],
    ['a day after today (a clock ahead) gives no number and no stuck',"d===null||d<0?null:d","d"],
    ['fabric given 12 Dec: old',"POR_OLD_FROM='2026-12-13'","POR_OLD_FROM='2026-12-12'"],
    ['told finished: off the Live list',"if(f.mile.id==='done'||f.mile.id==='cancelled')return false;",""]
  ].forEach(b=>{
    if(SRC.indexOf(b[1])<0){s.ok('"'+b[0]+'": the source line is there',false);return;}
    let r;try{r=run(core(SRC.split(b[1]).join(b[2])))[b[0]];}catch(e){r=['threw',''];}
    s.ok('undone, "'+b[0]+'" fails',r[0]!==r[1]);
  });
  return s;
};
