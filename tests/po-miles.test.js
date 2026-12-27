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
  const dyeTrip=cut({qcStartedAt:at(16),packingReceipts:[got(16,40)],moves:[move('dye',18,at(18))]}),dyeBack=cut({qcStartedAt:at(16),packingReceipts:[got(16,40),got(24,60)],moves:[move('dye',18,at(18))]});
  return{
    /* the way through */
    'a draft of 17 days waits long, it is not "stuck"':[say(draft()),'draft 17 waiting live'],
    'a draft of 6 days: nothing':[say(draft({ts:at(21),createdAt:'2026-12-21'})),'draft 6  live'],
    'data entry started: cutting, since that day':[say(entry({entryStartedAt:at(25)})),'cutting 2  live'],
    'cut, nobody said where: since the cut day, stuck from 4 days':[say(cut()),'cut 13 stuck live'],
    '3 days is not stuck, 4 is':[[say(cut({cutAt:new Date(at(24)).toISOString()})),say(cut({cutAt:new Date(at(23)).toISOString()}))].join('|'),'cut 3  live|cut 4 stuck live'],
    'told printing / embroidery / stitching':[['printing','embroidery','stitching'].map(x=>say(cut({moves:[move(x,25,at(25))]}))).join('|'),'printing 2  live|embroidery 2  live|stitching 2  live'],
    'garment dye is stuck from 10 days, not from 4':[[say(cut({moves:[move('dye',18,at(18))]})),say(cut({moves:[move('dye',17,at(17))]}))].join('|'),'dye 9  live|dye 10 stuck live'],
    'QC pressed Start: QC, since that day':[say(cut({qcStartedAt:at(26)})),'qc 1  live'],
    'a receipt alone also means QC':[say(cut({packingReceipts:[got(25,5)]})),'qc 2  live'],
    /* the numbers */
    '5 of 146 received: at QC since QC began, not since the newest receipt':[(()=>{const f=full(cut({qcStartedAt:at(16),packingReceipts:[got(26,5)]}));return[f.mile.id,f.days,f.stuck,f.received,f.cut].join(' ');})(),'qc 11 stuck 5 146'],
    'a voided receipt is no visit to QC':[say(cut({packingReceipts:[got(25,5),got(26,-5,{receiptId:'v',voidOf:'r25'})]})),'cut 13 stuck live'],
    /* back and forth */
    'QC, then garment dye':[say(dyeTrip)+' | '+visits(dyeTrip),'dye 9  live | draft > cutting > cut > qc > dye'],
    'QC, garment dye, QC again: since the second visit':[say(dyeBack)+' | '+visits(dyeBack),'qc 3  live | draft > cutting > cut > qc > dye > qc'],
    'a word said after QC wins, also when it is about an earlier day':[say(cut({qcStartedAt:at(20),moves:[move('stitching',19,at(22))]})),'stitching 8 stuck live'],
    'a word said before QC loses to QC':[say(cut({qcStartedAt:at(26),moves:[move('stitching',19,at(19))]})),'qc 1  live'],
    'the same place said again corrects the day, one visit':[(()=>{const p=cut({moves:[move('stitching',16,at(16)),move('stitching',25,at(26))]});return say(p)+' | '+visits(p);})(),'stitching 2  live | draft > cutting > cut > stitching'],
    /* clocks */
    'a day after today (a clock ahead) gives no number and no stuck':[(()=>{const f=full(cut({moves:[{to:'stitching',day:'2026-12-30',at:at(26),by:'afnan'}]}));return[f.mile.id,f.days,f.stuck].join('/');})(),'stitching//'],
    'a phone clock behind: the order is by "at", so the writer must put it last':[say(cut({qcStartedAt:at(20),moves:[move('dye',26,at(20)+1)]})),'dye 1  live'],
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
    'the track: done, now, passed with no word, to come':[C.porSteps(full(cut({embellishment:{required:true},qcStartedAt:at(16)})),NOW).map(x=>x.id+':'+x.state).join(' '),'draft:done cutting:done cut:done either:missed stitching:missed qc:now done:todo'],
    'a sheet that asks for a dye job shows garment dye to come; one that does not, does not':[[true,false].map(w=>C.porSteps(full(draft({jobCopies:{washing:w}})),NOW).some(x=>x.id==='dye')).join(),'true,false'],
    'days at each mile: cutting 12 to 14 Dec = 2, cut 14 to 16 Dec = 2':[(()=>{const t=C.porSteps(full(cut({qcStartedAt:at(16)})),NOW),d=id=>t.find(x=>x.id===id).days;return[d('cutting'),d('cut'),d('qc')].join();})(),'2,2,11'],
    /* the list */
    'the order: stuck, then urgent, then the longest':[C.porModel([draft({id:'PO-901',fbKey:'PO-901',ts:at(25)}),draft({id:'PO-902',fbKey:'PO-902',ts:at(26),priority:'urgent',sheetVersion:1}),cut({id:'PO-903',fbKey:'PO-903'}),cut({id:'PO-904',fbKey:'PO-904',cutAt:new Date(at(26)).toISOString()}),cut({id:'PO-905',fbKey:'PO-905',cutAt:new Date(at(25)).toISOString()})].map(p=>Object.assign(p,{createdAt:null})),C.porIndex({passes:[],marks:[{fbKey:'PO-904',marks:{priority:'urgent'}}],jobs:[]}),{now:NOW}).live.filter(f=>f.mile.id==='cut').map(f=>f.id).join(),'PO-903,PO-904,PO-905'],
    'the strip counts POs, pieces (cut, else ordered), stuck, longest':[(()=>{const L=C.porModel([draft(),cut(),cut({id:'PO-901',fbKey:'PO-901',cutAt:new Date(at(26)).toISOString()})],C.porIndex({}),{now:NOW}).live,s=C.porStrip(L);const r=id=>{const m=s.find(x=>x.id===id);return[m.n,m.pieces,m.stuck,m.waiting,m.longest].join('/');};return[r('draft'),r('cut'),r('dye')].join(' ');})(),'1/150/0/1/17 2/292/1/0/13 0/0/0/0/0']
  };
}
module.exports=async function(){
  const s=suite('po-miles');
  s.section('where a PO is, since when, stuck or not');
  const R=run(core());Object.keys(R).forEach(k=>s.eq(k,R[k][0],R[k][1]));
  s.section('each rule undone once: a named check fails');
  [
    ['5 of 146 received: at QC since QC began, not since the newest receipt',"if(porMs(P.qcStartedAt)!==null)qc.unshift(","if(false)qc.unshift("],
    ['a word said after QC wins, also when it is about an earlier day',".sort((a,b)=>a.at-b.at)",".sort((a,b)=>a.sinceMs-b.sinceMs)"],
    ['a voided receipt is no visit to QC',"&&gone.indexOf(e.receiptId)<0",""],
    ['the same place said again corrects the day, one visit',"else if(e.how==='move')Object.assign(l,{sinceMs:e.sinceMs,by:e.by,how:'move'});",""],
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
