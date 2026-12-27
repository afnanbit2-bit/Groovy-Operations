/* js/po-track.js: "Where is it now?" The writer potSave against an in-memory Firestore with optimistic transactions (tests/po-entry-fs.js), with the real
   js/por-core.js, js/po-flow.js, js/ph-write.js. What it holds: one transaction per PO, only `moves` changes on the PO, one history row beside it, nothing lost, nothing
   written twice, and a refusal always says why. Made-up POs. Logic only: the live rules are checked by reading firestore.rules here, not by a real Firestore. */
'use strict';
const fs=require('fs');
const path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const {makeFs,clone}=require('./po-entry-fs');
const J=JSON.stringify,read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const FILES=['js/shared.js','js/ph-core.js','js/por-core.js','js/po-flow.js','js/ph-write.js','js/po-track.js','js/po-registry.js'];
const at=(d,h)=>Date.parse('2026-12-'+String(d).padStart(2,'0')+'T'+(h||'11')+':00:00+05:00'),NOW=at(27,'14');
const cut=(id,o)=>Object.assign({id:id,name:'Tee <b>'+id+'</b>',code:'GT1',flow:2,ts:at(10),createdAt:'2026-12-10',createdBy:'Afnan',qty:100,sizes:{M:100},poStatus:'in_production',currentStage:'qc',entryStartedAt:at(12),
  cutAt:new Date(at(20)).toISOString(),cutQty:{M:98},stages:{cutting:{done:true,doneAt:'x'}},notes:'keep me',bundleIds:['B-1']},o);
const POS=[cut('PO-801'),cut('PO-802'),cut('PO-803',{moves:[{to:'printing',day:'2026-12-22',at:at(22),by:'ammar',byName:'Ammar'}]}),
  cut('PO-804',{poStatus:'reserved',currentStage:null,cutAt:null,cutQty:null,stages:{}}),cut('PO-805',{poStatus:'cancelled',cancelledAt:'2026-12-21T06:00:00.000Z'}),
  cut('PO-806',{currentStage:'completed',poStatus:'complete'}),
  {id:'PO-807',name:'Old one',ts:at(1),createdAt:'2026-10-01',poStatus:'in_production',currentStage:'cutting',releasedAt:'2026-10-02T06:00:00.000Z',qty:50,sizes:{M:50}}];

function boot(o){
  const opt=o||{},f=makeFs(),toasts=[];
  const a=loadApp({files:[],currentPage:'po-registry',globals:Object.assign({},f.api,{logActivity:async()=>{},navigator:opt.nav||{onLine:true},_gpEsc:s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')})});
  FILES.forEach(x=>a.run(opt.src&&opt.src[x]||read(x)));
  a.ctx.__toast=m=>toasts.push(m);a.run('showToast=__toast;session='+J(opt.session||{u:'afnan',name:'Afnan',role:'owner'})+';');
  POS.forEach(p=>f.put('pos/'+p.id,p));
  a.run('allPOs='+J(POS.map(p=>Object.assign({fbKey:p.id},p)))+';allPasses=[];_posLoadFailed=[];_posLoadAt=1;');
  const save=(id,to,day,seen,now)=>a.run('potSave('+[id,to,day].map(J).join()+','+J(typeof seen==='number'?{at:seen,qc:false}:seen===undefined?null:seen)+','+(now||NOW)+')');
  const undo=(id,w,now)=>a.run('potUndo('+J(id)+','+w+','+(now||NOW)+')');
  const doc=id=>clone(f.store.get('pos/'+id)),hist=id=>f.keys('pos/'+id+'/history/').map(k=>f.store.get(k));
  return{a,f,save,undo,doc,hist,toasts,held:id=>JSON.parse(a.run('JSON.stringify(allPOs.find(p=>p.id==='+J(id)+'))'))};
}
async function checks(src){
  const out={},R=(k,v)=>{out[k]=v===true;};
  {const d=boot({src}),before=d.doc('PO-801'),r=await d.save('PO-801','stitching','2026-12-25');
    const after=d.doc('PO-801'),rest=clone(after);delete rest.moves;
    R('it is saved, in easy words',r.ok===true&&r.text==='PO-801 is at Stitching');
    R('only `moves` changes on the PO',J(rest)===J(before)&&after.moves.length===1);
    R('the word: place, day, time, who',J(after.moves[0])===J({to:'stitching',day:'2026-12-25',at:NOW,by:'afnan',byName:'Afnan'}));
    const h=d.hist('PO-801')[0]||{};
    R('one history row in the SAME transaction: from, to, day, who',d.f.st.commits.length===1&&d.f.st.commits[0].length===2&&d.hist('PO-801').length===1&&h.type==='po_moved'&&h.from==='cut'&&h.to==='stitching'&&/afnan/i.test(J(h))&&/2026-12-25/.test(J(h)));
    R('no write outside the transaction',d.f.st.plain.length===0);
    R('the list on the screen has it at once',d.held('PO-801').moves.length===1);
    await d.save('PO-801','qc','2026-12-26',NOW,NOW+5000);
    R('the next word is added, the first is kept',J(d.doc('PO-801').moves.map(m=>m.to))===J(['stitching','qc'])&&d.hist('PO-801').length===2&&d.hist('PO-801').some(x=>x.from==='stitching'&&x.to==='qc'));
  }
  {const d=boot({src});await d.save('PO-801','dye','2026-12-27');const r=await d.save('PO-801','dye','2026-12-27',null,NOW+900);
    R('pressed twice: saved once, and the second says saved',r.ok===true&&d.doc('PO-801').moves.length===1&&d.hist('PO-801').length===1);}
  {const d=boot({src}),r=await d.save('PO-803','stitching','2026-12-26',null);
    R('a screen that is behind is refused, and names the newer word',r.ok===false&&r.code==='stale'&&/Ammar already said Printing, 22 Dec/.test(r.error)&&d.doc('PO-803').moves.length===1&&d.hist('PO-803').length===0);
    const again=await d.save('PO-803','stitching','2026-12-26',at(22));
    R('after looking again it saves',again.ok===true&&d.doc('PO-803').moves.length===2);}
  {const d=boot({src});d.f.st.beforeCommit=()=>{const p=d.doc('PO-801');p.moves=[{to:'printing',day:'2026-12-27',at:NOW-1,by:'mustafa',byName:'Mustafa'}];d.f.put('pos/PO-801',p);};
    const r=await d.save('PO-801','stitching','2026-12-27');
    R('two people at the same second: the second is refused, the first is kept',r.code==='stale'&&/Mustafa/.test(r.error)&&d.doc('PO-801').moves.length===1&&d.doc('PO-801').moves[0].by==='mustafa');}
  {const d=boot({src}),t=[];for(const [id,re] of [['PO-804',/not cut yet/],['PO-805',/cancelled/],['PO-806',/finished/],['PO-899',/not on file/]]){const r=await d.save(id,'qc','2026-12-27');t.push(r.ok===false&&re.test(r.error));}
    R('a draft, a cancelled, a finished and a missing PO are refused with the reason',t.every(Boolean)&&d.f.st.commits.length===0);}
  {const d=boot({src}),bad=[['PO-801','qc','2026-12-28',/after today/],['PO-801','qc','2026-12-19',/cut on 20 Dec/],['PO-801','moon','2026-12-27',/Pick a place/],['PO-801','qc','soon',/Pick the day it came/],['PO-801','cut','2026-12-27',/Pick a place/]],t=[];
    for(const b of bad){const r=await d.save(b[0],b[1],b[2]);t.push(r.ok===false&&b[3].test(r.error));}
    R('a future day, a day before the cut, no place, no day: refused, nothing written',t.every(Boolean)&&d.f.st.commits.length===0);}
  {const d=boot({src,nav:{onLine:false}}),r=await d.save('PO-801','qc','2026-12-27');
    R('no internet: said, nothing written',r.code==='offline'&&/Nothing was saved/.test(r.error)&&!d.doc('PO-801').moves);
    const e=boot({src});e.f.st.offline=true;const r2=await e.save('PO-801','qc','2026-12-27');
    R('the internet goes while saving: a refusal, never "saved"',r2.ok===false&&!!r2.error&&!e.doc('PO-801').moves&&!e.held('PO-801').moves);}
  {const d=boot({src});d.f.st.rejectPaths=d.f.st.rejectPaths.concat('pos/PO-801');const r=await d.save('PO-801','qc','2026-12-27');
    R('the rules refuse the PO: no history row either',r.ok===false&&d.hist('PO-801').length===0);}
  {const d=boot({src}),r=await d.save('PO-803','qc','2026-12-21',at(22),at(21));
    R('a clock that is behind: the new word still comes last',r.ok===true&&d.doc('PO-803').moves[1].at===at(22)+1&&d.a.run('porFull(allPOs.find(p=>p.id==="PO-803"),porIndex({}),{now:'+NOW+'}).mile.id')==='qc');}
  {const t=[];for(const u of ['ammar','mustafa']){t.push((await boot({src,session:{u:u,name:u,role:'manager'}}).save('PO-801','qc','2026-12-27')).ok===true);}
    for(const u of ['arfat','uzaib','faizan','haris']){const d=boot({src,session:{u:u,name:u,role:'manager'}});t.push((await d.save('PO-801','qc','2026-12-27')).code==='forbidden'&&!d.doc('PO-801').moves&&d.a.run('potCan(allPOs[0])')===false);}
    R('only Afnan, Ammar and Mustafa may say it',t.every(Boolean));}
  {const d=boot({src}),r=await d.save('PO-807','stitching','2026-12-26');
    R('an old PO comes back to Live',r.ok===true&&d.a.run('porModel(allPOs,porIndex({}),{now:'+NOW+'}).live.some(f=>f.id==="PO-807")')===true);}
  {const d=boot({src}),many=Array.from({length:200},(x,i)=>({to:i%2?'qc':'dye',day:'2026-12-21',at:at(21)+i,by:'afnan',byName:'Afnan'}));d.f.put('pos/PO-801',Object.assign(d.doc('PO-801'),{moves:many}));
    const r=await d.save('PO-801','stitching','2026-12-26',at(21)+199);
    R('the 200 cap refuses, it never drops an old word',r.ok===false&&/200 times/.test(r.error)&&d.doc('PO-801').moves.length===200);}
  {const d=boot({src});d.f.st.rejectPaths=['pos/PO-802'];
    await d.a.run('_pot={ids:["PO-801","PO-802"],seen:{},to:"printing",day:porDay(Date.now()),msg:"",fails:{}};_potGo()');
    R('several at once: the good one is saved, the other stays on the panel with its reason',d.doc('PO-801').moves.length===1&&!d.doc('PO-802').moves&&J(JSON.parse(d.a.run('JSON.stringify(_pot.ids)')))===J(['PO-802'])&&!!d.a.run('_pot.msg')&&/PO-801 is at Printing/.test(d.a.run('document.getElementById("pot-said").innerHTML'))&&/>Undo</.test(d.a.run('document.getElementById("pot-said").innerHTML')));}
  {const d=boot({src}),p=d.doc('PO-802');p.cutAt=new Date(at(24)).toISOString();d.f.put('pos/PO-802',p);d.a.run('allPOs.find(p=>p.id==="PO-802").cutAt='+J(p.cutAt));
    const first=ids=>d.a.run('_potFirstDay('+J(ids)+'.map(_potPo))');
    await d.a.run('_pot={ids:["PO-801","PO-802"],seen:{},to:"stitching",day:"2026-12-22",msg:"",fails:{}};_potGo()');
    R('several with different cut days: any day from the earliest can be picked; each is held to its own, in words',first(['PO-802','PO-801'])==='2026-12-20'&&first(['PO-801','PO-807'])===''&&d.doc('PO-801').moves[0].day==='2026-12-22'&&!d.doc('PO-802').moves&&/It was cut on 24 Dec\. Pick that day or later/.test(d.a.run('_pot.msg'))&&J(JSON.parse(d.a.run('JSON.stringify(_pot.ids)')))===J(['PO-802']));}
  const rcv=(day,qty,x)=>Object.assign({receiptId:'r'+day,size:'M',qty:qty,ts:new Date(at(day)).toISOString(),by:'QC'},x),put=(d,id,x)=>{const p=Object.assign(d.doc(id),x);d.f.put('pos/'+id,p);d.a.run('Object.assign(allPOs.find(p=>p.id==='+J(id)+'),'+J(x)+')');};
  {const d=boot({src}),r=await d.save('PO-803','printing','2026-12-27',at(22)),m=d.doc('PO-803').moves[1]||{};
    R('the same place again keeps its first day and is written down',r.ok===true&&m.day==='2026-12-22'&&m.at===NOW&&d.a.run('_potF(_potPo("PO-803")).mile.sinceMs')===Date.parse('2026-12-22T00:00:00+05:00'));}
  {const d=boot({src});await d.save('PO-803','qc','2026-12-27',at(22));const w=d.doc('PO-803').moves[1].at,r=await d.undo('PO-803',w,NOW+9000),p=d.doc('PO-803'),h=d.hist('PO-803');
    R('undo adds an entry, nothing goes, the old place and day return',r.ok===true&&p.moves.length===3&&p.moves[2].undo===w&&p.moves[2].by==='afnan'&&/at Printing again/.test(r.text)&&d.a.run('_potF(_potPo("PO-803")).mile.id')==='printing'&&h.length===2&&h.some(x=>x.from==='qc'&&x.to==='printing'&&x.data.undo===w));
    const again=await d.undo('PO-803',w,NOW+9900);R('undo pressed twice: once',again.ok===true&&d.doc('PO-803').moves.length===3);
    R('only the last word: there is no second undo behind it',d.a.run('potUndoable(_potPo("PO-803"))')===null&&(await d.undo('PO-803',at(22))).code==='stale'&&d.doc('PO-803').moves.length===3);
    const n=await d.save('PO-803','stitching','2026-12-27',{at:w,qc:false});R('a screen from before the undo is refused, in words',n.code==='stale'&&/Afnan took the last word back/.test(n.error));}
  {const d=boot({src}),l=[];await d.save('PO-801','printing','2026-12-26');const w=d.doc('PO-801').moves[0].at;await d.save('PO-801','stitching','2026-12-27',w,NOW+5);l.push((await d.undo('PO-801',w)).code==='stale');
    const e=boot({src,session:{u:'uzaib',name:'U',role:'manager'}});l.push((await e.undo('PO-803',at(22))).code==='forbidden'&&e.doc('PO-803').moves.length===1);
    R('undo of a word somebody spoke after, or by another person\'s login: refused',l.every(Boolean)&&d.doc('PO-801').moves.length===2);}
  {const d=boot({src});await d.save('PO-801','done','2026-12-26');const r=await d.undo('PO-801',d.doc('PO-801').moves[0].at,NOW+1);
    R('Finished by mistake comes back to Live, place not told',r.ok===true&&/cut, place not told again/.test(r.text)&&d.a.run('_potF(_potPo("PO-801")).live')===true);}
  {const d=boot({src}),seen={at:null,qc:false};put(d,'PO-801',{packingReceipts:[rcv(27,40)]});put(d,'PO-802',{packingReceipts:[rcv(27,98)]});
    const part=await d.save('PO-801','stitching','2026-12-22',seen),all=await d.save('PO-802','stitching','2026-12-22',seen);
    R('a new part batch at QC does not block, also for a day before it',part.ok===true&&d.doc('PO-801').moves.length===1);
    R('QC counted all since the screen was drawn: refused, with the numbers',all.code==='stale'&&/QC has counted all of it \(98 of 98, 27 Dec\)/.test(all.error)&&!d.doc('PO-802').moves);
    const early=await d.save('PO-802','stitching','2026-12-26',{at:null,qc:true}),ok=await d.save('PO-802','dye','2026-12-27',{at:null,qc:true});
    R('QC has all: a day before that is refused, the day itself is fine',early.code==='invalid'&&/QC had all of it on 27 Dec/.test(early.error)&&ok.ok===true);}
  {const d=boot({src});put(d,'PO-806',{poStatus:'in_production',currentStage:'completed',qcReconClosedAt:at(26),packingReceipts:[rcv(26,98)]});
    const r=await d.save('PO-806','dye','2026-12-27',{at:null,qc:true});R('closed by QC with pieces open: a person can still move it',r.ok===true&&d.a.run('_potF(_potPo("PO-806")).mile.id')==='dye');}
  {const d=boot({src}),T=id=>d.a.run('_potNew('+J([].concat(id))+').day');const old=T('PO-801');d.a.run('allPOs.find(p=>p.id==="PO-802").cutAt=new Date().toISOString()');
    R('no day is picked when the last known day is 2 or more days old; Today when it is not',old===''&&T('PO-802')===d.a.run('porDay(Date.now())')&&T(['PO-801','PO-802'])==='');}
  {const d=boot({src});put(d,'PO-801',{packingReceipts:[rcv(26,5)]});d.a.run('_pot={ids:["PO-801"],seen:{"PO-801":potSeen(_potPo("PO-801"))},to:"done",day:porDay(Date.now()),msg:"",fails:{},ask:0}');
    await d.a.run('_potGo()');const q=d.a.run('_pot.msg'),none=!d.doc('PO-801').moves;await d.a.run('_potGo()');const twice=!d.doc('PO-801').moves;d.a.run('_pot.ask-=1000');await d.a.run('_potGo()');
    R('Finished with pieces not counted: asked first, a double press is no answer, then saved',/QC has counted 5 of 98\. 93 pieces not counted\. Finished anyway\?/.test(q)&&none&&twice&&d.doc('PO-801').moves.length===1);
    R('and it keeps saying what is missing',/Finished .*, told by Afnan\. 93 not received/.test(d.a.run('_porSay(_potF(_potPo("PO-801")))')));}
  // a vendor's gate pass is a record too
  const GP=(o)=>Object.assign({id:'GP-901',poId:'PO-801',gpType:'garments',gpReason:'process',purpose:'Printing',dest:'Vendor A',ts:at(23),date:'2026-12-23',totalUnits:98,returnedQty:0,expectReturn:true},o);
  {const d=boot({src});d.a.run('allPasses='+J([GP()]));const r=await d.save('PO-801','printing','');const m=d.doc('PO-801').moves[0];
    R('"still there" at a vendor known by its pass keeps the pass day',r.ok===true&&m.day==='2026-12-23'&&d.hist('PO-801')[0].from==='printing');
    const n=await d.save('PO-801','stitching','2026-12-27',m.at,NOW+9);const u=await d.undo('PO-801',d.doc('PO-801').moves[1].at,NOW+99);
    R('a later word wins over the pass, and Undo brings the vendor back',n.ok===true&&u.ok===true&&/at Printing again/.test(u.text));}
  {const d=boot({src});d.a.run('allPasses='+J([GP({ts:NOW+5000})]));const r=await d.save('PO-801','qc','2026-12-27');
    R('a pass made on a computer whose clock is ahead: the word still comes last',r.ok===true&&d.a.run('_potF(_potPo("PO-801")).mile.id')==='qc');}
  return out;
}
module.exports=async function(){
  const s=suite('po-track');
  s.section('the writer');
  const ck=await checks();Object.keys(ck).forEach(k=>s.ok(k,ck[k]));
  s.section('the live rules, read from firestore.rules');
  {
    const R=read('firestore.rules'),T=read('js/po-track.js');
    s.ok('nothing in the rules names `moves`: no list there blocks or needs it',!/['"]moves['"]/.test(R));
    s.ok('the file writes `moves` and a history row, and nothing else',(T.match(/tx\.(update|set|delete)\(/g)||[]).length===2&&/tx\.update\(ref,\{moves:po\.moves\}\)/.test(T)&&!/updateDoc|setDoc|addDoc|deleteDoc/.test(T));
  }
  s.section('wiring');
  {
    const IX=read('index.html'),SW=read('sw.js');
    s.ok('loaded once, after ph-write.js',IX.split('/js/po-track.js?v=').length===2&&IX.indexOf('/js/po-track.js?v=')>IX.indexOf('/js/ph-write.js?v='));
    s.ok('precached once',SW.split("'/js/po-track.js'").length===2);
    s.ok('a closed panel is not drawn (.wb-modal is a grid, which undoes the browser\'s own hiding)',/\.wb \.pot:not\(\[open\]\)\{display:none\}/.test(read('css/workbench.css')));
  }
  s.section('each guard undone once: a named check fails');
  for(const b of [
    ['a screen that is behind is refused, and names the newer word',"if(last&&last.at!==was.at){","if(false){"],
    ['pressed twice: saved once, and the second says saved',"if(last.by===a.u&&last.to===to&&last.day===d)return null;",""],
    ['a clock that is behind: the new word still comes last',"at=Math.max(t,moves.concat(porEvents(po,f.qc,f.out)).reduce((m,e)=>isFinite(e.at)?Math.max(m,e.at+1):m,0));","at=t;"],
    ['only Afnan, Ammar and Mustafa may say it',"if(!(typeof poCanCreate==='function'&&poCanCreate(a.u)))","if(false)"],
    ['a draft, a cancelled, a finished and a missing PO are refused with the reason',"if(st==='cancelled')return'This PO is cancelled.';",""],
    ['a future day, a day before the cut, no place, no day: refused, nothing written',"if(cut&&day<cut)","if(false)"],
    ['no internet: said, nothing written',"if(_phOffline())","if(false)"],
    ['only `moves` changes on the PO',"tx.update(ref,{moves:po.moves})","tx.update(ref,{moves:po.moves,currentStage:to})"],
    ['one history row in the SAME transaction: from, to, day, who',"tx.set(doc(db,'pos',id,'history',h.id),h.data);",""],
    ['several with different cut days: any day from the earliest can be picked; each is held to its own, in words',".sort()[0]||''",".sort().pop()||''"],
    ['the same place again keeps its first day and is written down',"d=same?porDay(f.mile.sinceMs):day","d=day"],
    ['undo of a word somebody spoke after, or by another person\'s login: refused',"if(!last||last.at!==at||last.undo)","if(!last)"],
    ['QC counted all since the screen was drawn: refused, with the numbers',"if(Q.whole&&!was.qc)","if(false)"],
    ['a new part batch at QC does not block, also for a day before it',"if(Q.whole&&!was.qc)","if(Q.rec>0)"],
    ['QC has all: a day before that is refused, the day itself is fine',"&&full&&day<full)","&&false)"],
    ['no day is picked when the last known day is 2 or more days old; Today when it is not',"day:late?'':today","day:today"],
    ['Finished with pieces not counted: asked first, a double press is no answer, then saved',"if(lack&&!P.ask)","if(false)"],
    ['a pass made on a computer whose clock is ahead: the word still comes last',"porEvents(po,f.qc,f.out)","porEvents(po)"],
    ['the 200 cap refuses, it never drops an old word',"if(moves.length>=POT_MAX)","if(false)"]
  ]){
    const T=read('js/po-track.js');
    if(T.indexOf(b[1])<0){s.ok('"'+b[0]+'": the source line is there',false);continue;}
    let r;try{r=await checks({'js/po-track.js':T.split(b[1]).join(b[2])});}catch(e){r={};}
    s.ok('undone, "'+b[0]+'" fails',r[b[0]]!==true);
  }
  return s;
};
