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
  cut('PO-804',{poStatus:'reserved',entryStartedAt:null,currentStage:null,cutAt:null,cutQty:null,stages:{}}),cut('PO-805',{poStatus:'cancelled',cancelledAt:'2026-12-21T06:00:00.000Z'}),
  cut('PO-806',{currentStage:'completed',poStatus:'complete'}),
  {id:'PO-807',name:'Old one',ts:at(1),createdAt:'2026-10-01',poStatus:'in_production',currentStage:'cutting',releasedAt:'2026-10-02T06:00:00.000Z',qty:50,sizes:{M:50}}];

const porDayNow=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Karachi',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function boot(o){
  const opt=o||{},f=opt.fs||makeFs(),toasts=[],kept=opt.kept||new Map(),store={getItem:k=>kept.has(k)?kept.get(k):null,setItem:(k,v)=>{if(opt.full)throw new Error('full');kept.set(k,v);}};
  const a=loadApp({files:[],currentPage:'po-registry',globals:Object.assign({},f.api,{logActivity:async()=>{},localStorage:store,navigator:opt.nav||{onLine:true},_gpEsc:s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')})});
  FILES.forEach(x=>a.run(opt.src&&opt.src[x]||read(x)));
  a.ctx.__toast=m=>toasts.push(m);a.run('showToast=__toast;session='+J(opt.session||{u:'afnan',name:'Afnan',role:'owner'})+';');
  if(!opt.fs)POS.forEach(p=>f.put('pos/'+p.id,p));
  a.run('allPOs='+J(POS.map(p=>Object.assign({fbKey:p.id},p)))+';allPasses=[];_posLoadFailed=[];_posLoadAt=1;');
  const save=(id,to,day,seen,now)=>a.run('potSave('+[id,to,day].map(J).join()+','+J(typeof seen==='number'?{at:seen,qc:null}:seen===undefined?null:seen)+','+(now||NOW)+')');
  const wait=()=>JSON.parse(a.run('JSON.stringify(potWaiting())')),tell=(id,to,day)=>a.run('potTell('+J(id)+','+J(to)+','+J(day)+',potSeen(_potPo('+J(id)+')))'),send=()=>a.run('potSend()');
  const undo=(id,w,now)=>a.run('potUndo('+J(id)+','+w+','+(now||NOW)+')');
  const doc=id=>clone(f.store.get('pos/'+id)),hist=id=>f.keys('pos/'+id+'/history/').map(k=>f.store.get(k));
  return{a,f,kept,save,undo,wait,tell,send,doc,hist,toasts,held:id=>JSON.parse(a.run('JSON.stringify(allPOs.find(p=>p.id==='+J(id)+'))'))};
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
  {const d=boot({src}),t=[];for(const [id,re] of [['PO-804',/Still a draft/],['PO-805',/cancelled/],['PO-899',/not on file/]]){const r=await d.save(id,'qc','2026-12-27');t.push(r.ok===false&&re.test(r.error));}
    R('a draft, a cancelled and a missing PO are refused with the reason',t.every(Boolean)&&d.f.st.commits.length===0);}
  {const d=boot({src}),bad=[['PO-801','qc','2026-12-28',/after today/],['PO-801','qc','2026-12-19',/It came to After the cut on 20 Dec\. Pick that day or later/],['PO-801','moon','2026-12-27',/Pick a place/],['PO-801','qc','soon',/Pick the day it came/],['PO-801','cut','2026-12-27',/Pick a place/]],t=[];
    for(const b of bad){const r=await d.save(b[0],b[1],b[2]);t.push(r.ok===false&&b[3].test(r.error));}
    R('a future day, a day before the cut, no place, no day: refused, nothing written',t.every(Boolean)&&d.f.st.commits.length===0);}
  {const d=boot({src,nav:{onLine:false}}),r=await d.save('PO-801','qc','2026-12-27');
    R('no internet: said, nothing written',r.code==='offline'&&/No connection/.test(r.error)&&!d.doc('PO-801').moves);
    const e=boot({src});e.f.st.offline=true;const r2=await e.save('PO-801','qc','2026-12-27');
    R('the internet goes while saving: a refusal, never "saved"',r2.ok===false&&!!r2.error&&!e.doc('PO-801').moves&&!e.held('PO-801').moves);}
  {const d=boot({src});d.f.st.rejectPaths=d.f.st.rejectPaths.concat('pos/PO-801');const r=await d.save('PO-801','qc','2026-12-27');
    R('the rules refuse the PO: no history row either',r.ok===false&&d.hist('PO-801').length===0);}
  {const d=boot({src});d.f.put('pos/PO-803',Object.assign(d.doc('PO-803'),{moves:[{to:'printing',day:'2026-12-21',at:at(22),by:'ammar',byName:'Ammar'}]}));const r=await d.save('PO-803','qc','2026-12-21',at(22),at(21));
    R('a clock that is behind: the new word still comes last',r.ok===true&&d.doc('PO-803').moves[1].at===at(22)+1&&d.a.run('porFull(allPOs.find(p=>p.id==="PO-803"),porIndex({}),{now:'+NOW+'}).mile.id')==='qc');}
  {const t=[];for(const u of ['ammar','mustafa']){t.push((await boot({src,session:{u:u,name:u,role:'manager'}}).save('PO-801','qc','2026-12-27')).ok===true);}
    for(const u of ['arfat','uzaib','faizan','haris']){const d=boot({src,session:{u:u,name:u,role:'manager'}});t.push((await d.save('PO-801','qc','2026-12-27')).code==='forbidden'&&!d.doc('PO-801').moves&&d.a.run('potCan(allPOs[0])')===false);}
    R('only Afnan, Ammar and Mustafa may say it',t.every(Boolean));}
  {const d=boot({src}),r=await d.save('PO-807','stitching','2026-12-26');
    R('an old PO comes back to Live',r.ok===true&&d.a.run('porModel(allPOs,porIndex({}),{now:'+NOW+'}).live.some(f=>f.id==="PO-807")')===true);}
  {const d=boot({src}),many=Array.from({length:200},(x,i)=>({to:i%2?'qc':'dye',day:'2026-12-21',at:at(21)+i,by:'afnan',byName:'Afnan'}));d.f.put('pos/PO-801',Object.assign(d.doc('PO-801'),{moves:many}));
    const r=await d.save('PO-801','stitching','2026-12-26',at(21)+199);
    R('the 200 cap refuses, it never drops an old word',r.ok===false&&/200 times/.test(r.error)&&d.doc('PO-801').moves.length===200);}
  {const d=boot({src}),p=Object.assign(d.doc('PO-801'),{cutAt:null,cutQty:null,currentStage:'cutting',entryStartedAt:at(21)});d.f.put('pos/PO-801',p);const r=await d.save('PO-801','printing','2026-12-26');
    R('a PO still at Cutting can be moved',r.ok===true&&d.doc('PO-801').moves.length===1);}
  const rcv=(day,qty,x)=>Object.assign({receiptId:'r'+day,size:'M',qty:qty,ts:new Date(at(day)).toISOString(),by:'QC'},x),put=(d,id,x)=>{const p=Object.assign(d.doc(id),x);d.f.put('pos/'+id,p);d.a.run('Object.assign(allPOs.find(p=>p.id==='+J(id)+'),'+J(x)+')');};
  {const d=boot({src}),r=await d.save('PO-803','printing','2026-12-27',at(22));
    R('the place it is at already: refused, nothing written',r.code==='stale'&&/It is at Printing already/.test(r.error)&&d.doc('PO-803').moves.length===1);}
  {const d=boot({src});await d.save('PO-803','qc','2026-12-27',at(22));const w=d.doc('PO-803').moves[1].at,r=await d.undo('PO-803',w,NOW+9000),p=d.doc('PO-803'),h=d.hist('PO-803');
    R('undo adds an entry, nothing goes, the old place and day return',r.ok===true&&p.moves.length===3&&p.moves[2].undo===w&&p.moves[2].by==='afnan'&&/Its place is Printing again/.test(r.text)&&d.a.run('_potF(_potPo("PO-803")).mile.id')==='printing'&&h.length===2&&h.some(x=>x.from==='qc'&&x.to==='printing'&&x.data.undo===w));
    const again=await d.undo('PO-803',w,NOW+9900);R('undo pressed twice: once',again.ok===true&&d.doc('PO-803').moves.length===3);
    R('only the last word: there is no second undo behind it',d.a.run('potUndoable(_potPo("PO-803"))')===null&&(await d.undo('PO-803',at(22))).code==='stale'&&d.doc('PO-803').moves.length===3);
    const n=await d.save('PO-803','stitching','2026-12-27',{at:w,qc:null});R('a screen from before the undo is refused, in words',n.code==='stale'&&/Afnan took the last word back/.test(n.error));}
  {const d=boot({src}),l=[];await d.save('PO-801','printing','2026-12-26');const w=d.doc('PO-801').moves[0].at;await d.save('PO-801','stitching','2026-12-27',w,NOW+5);l.push((await d.undo('PO-801',w)).code==='stale');
    const e=boot({src,session:{u:'uzaib',name:'U',role:'manager'}});l.push((await e.undo('PO-803',at(22))).code==='forbidden'&&e.doc('PO-803').moves.length===1);
    R('undo of a word somebody spoke after, or by another person\'s login: refused',l.every(Boolean)&&d.doc('PO-801').moves.length===2);}
  {const d=boot({src});await d.save('PO-801','done','2026-12-26');const r=await d.undo('PO-801',d.doc('PO-801').moves[0].at,NOW+1);
    R('Finished by mistake comes back to Live, place not told',r.ok===true&&/taken back\. Its place is After the cut again/.test(r.text)&&d.a.run('_potF(_potPo("PO-801")).live')===true);}
  {const d=boot({src}),seen={at:null,qc:null};put(d,'PO-801',{packingReceipts:[rcv(25,5)]});
    const was=await d.save('PO-801','stitching','2026-12-26',seen),now=JSON.parse(d.a.run('JSON.stringify(potSeen(_potPo("PO-801")))'));
    R('QC counted since the screen was drawn: refused, with the numbers',was.code==='stale'&&/QC counted pieces on 25 Dec: QC has 5 of 98/.test(was.error)&&!d.doc('PO-801').moves);
    const early=await d.save('PO-801','stitching','2026-12-24',now),ok=await d.save('PO-801','stitching','2026-12-26',now);
    R('at QC since the 25th: a day before that is refused, a later one is fine',early.code==='invalid'&&/It came to QC on 25 Dec/.test(early.error)&&ok.ok===true);}
  {const d=boot({src});put(d,'PO-806',{poStatus:'in_production',currentStage:'completed',qcReconClosedAt:at(26),packingReceipts:[rcv(26,98)]});
    const r=await d.save('PO-806','dye','2026-12-27',{at:null,qc:at(26)});R('closed by QC with pieces open: a person can still move it',r.ok===true&&d.a.run('_potF(_potPo("PO-806")).mile.id')==='dye');}
  // a vendor's gate pass is a record too
  const GP=(o)=>Object.assign({id:'GP-901',poId:'PO-801',gpType:'garments',gpReason:'process',purpose:'Printing',dest:'Vendor A',ts:at(23),date:'2026-12-23',totalUnits:98,returnedQty:0,expectReturn:true},o);
  {const d=boot({src});d.a.run('allPasses='+J([GP()]));const n=await d.save('PO-801','stitching','2026-12-27',null,NOW+9);const u=await d.undo('PO-801',d.doc('PO-801').moves[0].at,NOW+99);
    R('a word wins over the pass before it, and Undo brings the vendor back',n.ok===true&&u.ok===true&&/Its place is Printing again/.test(u.text));}
  {const d=boot({src});d.a.run('allPasses='+J([GP({ts:NOW+5000})]));const r=await d.save('PO-801','qc','2026-12-27');
    R('a pass made on a computer whose clock is ahead: the word still comes last',r.ok===true&&d.a.run('_potF(_potPo("PO-801")).mile.id')==='qc');}
  // no internet: the word waits on this device. potTell uses the clock of the machine, so the days are its own
  const T=porDayNow(),nav={onLine:false};
  {const d=boot({src,nav}),r=await d.tell('PO-801','printing',T),w=d.wait();
    R('no internet: kept on the device, never called saved',r.ok===true&&!!r.kept&&/kept on this device, not sent yet/.test(r.text)&&w.length===1&&w[0].to==='printing'&&w[0].day===T&&!d.doc('PO-801').moves);
    const e=boot({src,fs:d.f,kept:d.kept});
    const two=await Promise.all([e.send(),e.send()]);
    R('back after a reload: sent once, and it leaves the list',two[0].sent===1&&e.doc('PO-801').moves.length===1&&e.doc('PO-801').moves[0].day===T&&e.wait().length===0&&e.hist('PO-801').length===1);
    await d.tell('PO-802','printing',T);await d.tell('PO-802','dye',T);R('a second word for the same PO takes the place of the first',d.wait().filter(x=>x.id==='PO-802').length===1&&d.wait().find(x=>x.id==='PO-802').to==='dye');
    const n=d.wait().find(x=>x.id==='PO-802').n;d.a.run('potDrop('+J(n)+')');R('taken back before it was sent: gone, nothing written',!d.wait().some(x=>x.id==='PO-802')&&!d.doc('PO-802').moves);
    d.a.run('session.u="ammar"');R('another person on the same device: his own list',d.wait().length===0);}
  {const n={onLine:false},d=boot({src,nav:n});await d.tell('PO-801','stitching',T);await d.tell('PO-802','stitching',T);
    const p=d.doc('PO-801');p.moves=[{to:'dye',day:T,at:Date.now()-5,by:'ammar',byName:'Ammar'}];d.f.put('pos/PO-801',p);n.onLine=true;await d.send();const w=d.wait();
    R('somebody said something newer meanwhile: his stays, mine is asked, the rest goes',J(d.doc('PO-801').moves.map(m=>m.to))===J(['dye'])&&w.length===1&&/Ammar already said Garment dye/.test(w[0].bad)&&d.doc('PO-802').moves.length===1);
    await d.send();R('what was asked is not sent again by itself',d.doc('PO-801').moves.length===1&&d.wait().length===1);
  {const n={onLine:false},d=boot({src,nav:n}),now=Date.now(),wasNow=Date.now;d.a.run('_phRand=()=>"aaaa"');Date.now=()=>now;   // the same millisecond, the same tail
    try{await d.tell('PO-801','stitching',T);await d.tell('PO-802','stitching',T);}finally{Date.now=wasNow;}
    const p=d.doc('PO-801');p.moves=[{to:'dye',day:T,at:now-5,by:'ammar',byName:'Ammar'}];d.f.put('pos/PO-801',p);n.onLine=true;await d.send();const w=d.wait();
    R('two words kept in the same millisecond never share a key: the refused one stays when the other is sent',w.length===1&&w[0].id==='PO-801'&&!!w[0].bad&&d.doc('PO-802').moves.length===1);}
    const r=await d.tell('PO-801','stitching',T);R('said again after looking: saved, and the old one leaves the list',r.ok===true&&d.wait().length===0&&d.doc('PO-801').moves.length===2);}
  {const n={onLine:false},d=boot({src,nav:n});await d.tell('PO-801','stitching',T);const p=d.doc('PO-801');p.packingReceipts=[{receiptId:'n',size:'M',qty:5,ts:new Date().toISOString(),by:'QC'}];d.f.put('pos/PO-801',p);n.onLine=true;await d.send();
    R('QC counted meanwhile: asked, not written over',/QC counted pieces/.test((d.wait()[0]||{}).bad)&&!d.doc('PO-801').moves);}
  {const n={onLine:false},d=boot({src,nav:n});await d.tell('PO-801','stitching',T);n.onLine=true;d.f.st.offline=true;const x=await d.send();
    R('the line goes again while sending: it stays in the list',x.sent===0&&d.wait().length===1&&!d.wait()[0].bad);}
  {const d=boot({src,nav,full:true});const r=await d.tell('PO-801','stitching',T);
    R('the device cannot keep it: said, never lost in silence',r.ok===false&&/could not keep it\. Press Save again/.test(r.error));}
  return out;
}
module.exports=async function(){
  const s=suite('po-track');
  s.section('the writer');
  const ck=await checks();Object.keys(ck).forEach(k=>s.ok(k,ck[k]));
  s.section('received at Stitching (js/stitch-core.js): the registry has it there from that day');
  {
    const d=boot();['js/vendor-pass.js','js/ph-i18n.js','js/stitch-core.js'].forEach(f=>d.a.run(read(f)));
    let n=0;const e=(day,h,what,x)=>Object.assign({id:'s'+(++n),what,lot:'sew',day:'2026-12-'+day,at:at(day,h),by:'waqas',byName:'Waqas'},x);
    const got=(o,passes)=>JSON.parse(d.a.run('(function(){allPasses='+J(passes||[])+';const f=porFull('+J(cut('PO-820',o))+',porIndex({passes:allPasses}),{now:'+NOW+'});return JSON.stringify([f.mile.id,porDay(f.mile.sinceMs),_porSay(f)]);})()'));
    const IN=e('23','10','in',{sizes:{M:96}}),MADE=e('25','09','made',{sizes:{M:70},bad:{M:1}}),OUT=e('25','10','out',{sizes:{M:70},bad:{M:1}});
    s.eq('a receipt: at Stitching from its day, not from the cut',J(got({stitch:[IN]})),J(['stitching','2026-12-23','At Stitching since 23 Dec. Stitching received 96 of 98, 2 short']));
    s.eq('finished pieces do not move it; how many, the difference and the damaged ones are said',J(got({stitch:[IN,MADE,OUT]})),J(['stitching','2026-12-23','At Stitching since 23 Dec. Stitched 70 of 98, 2 short, 1 damaged']));
    s.eq('a receipt that was taken back does not count',got({stitch:[IN,e('24','10','undo',{undo:IN.id,why:'x'})]})[0],'cut');
    s.eq('QC counted after it: at QC, and still how many were stitched',J(got({stitch:[IN,MADE,OUT],packingReceipts:[{receiptId:'r',size:'M',qty:70,ts:at(26),by:'faizan'}]}).map((x,i)=>i===2?/Stitched 70 of 98/.test(x)&&/QC received 70 of 98/.test(x):x)),J(['qc','2026-12-26',true]));
    const QC=(d,q)=>({receiptId:'r'+d,size:'M',qty:q,ts:at(d),by:'faizan'}),IN2=e('27','10','in',{sizes:{M:2}});
    s.eq('a part delivery received after QC began to count: it stays at QC, from the first count',J(got({stitch:[IN,MADE,OUT,IN2],packingReceipts:[QC(26,70)]}).map((x,i)=>i===2?/Stitched 70 of 98/.test(x):x)),J(['qc','2026-12-26',true]));
    s.eq('QC took its count back: that receipt counts again',got({stitch:[IN,MADE,OUT,IN2],packingReceipts:[QC(26,70),{receiptId:'v',voidOf:'r26',size:'M',qty:-70,ts:at(26)+1,by:'faizan'}]})[0],'stitching');
    s.ok('a stop is said with its reason',/work stopped: Machine down/.test(got({stitch:[IN,MADE,OUT,e('26','10','stop',{why:'machine'})]})[2]));
    const DYE={work:{dye:true},sheetVersion:1,jobs:[]},g=(x)=>Object.assign({id:'GP-9',poId:'PO-820',gpType:'garments',gpReason:'process',purpose:'Garment dye',dest:'Febknit',ts:at(24),date:'2026-12-24',totalUnits:96,expectReturn:true,items:[{size:'M',units:96}]},x);
    s.eq('at the dyer: a late entry of the sewing does not pull it back',got(Object.assign({stitch:[IN,e('25','10','in',{sizes:{M:2}})]},DYE),[g()])[0],'dye');
    s.eq('back from the dyer and received for labels: at Stitching again',J(got(Object.assign({stitch:[IN,e('26','10','in',{lot:'labels',sizes:{M:96}})]},DYE),[g({expectReturn:false,returnedQty:96,returnStatus:'Complete',closedAt:at(25)})]).slice(0,2)),J(['stitching','2026-12-26']));
    s.eq('labels move it to Stitching though QC counted the sewn pieces before',J(got(Object.assign({stitch:[IN,e('26','10','in',{lot:'labels',sizes:{M:96}})],packingReceipts:[QC(23,96)]},DYE),[g({expectReturn:false,returnedQty:96,returnStatus:'Complete',closedAt:at(25)})]).slice(0,2)),J(['stitching','2026-12-26']));
    d.a.run('allPasses=[]');const h=d.a.run('_porStitchHTML('+J(cut('PO-821',{stitch:[IN,MADE,Object.assign({},OUT,{byName:'<b>x</b>'})]}))+')');
    s.ok('the PO page lists every entry, as text',/Received 96: M 96/.test(h)&&/Stitched 70: M 70\. Damaged 1: M 1/.test(h)&&/Handed to QC 70: M 70\. Damaged 1: M 1/.test(h)&&!/<b>x/.test(h),h);
    s.eq('a PO without entries has no such card',d.a.run('_porStitchHTML('+J(cut('PO-822'))+')'),'');
  }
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
  }
  s.section('each guard undone once: a named check fails');
  for(const b of [
    ['a screen that is behind is refused, and names the newer word',"if(last&&last.at!==was.at){","if(false){"],
    ['pressed twice: saved once, and the second says saved',"if(last.by===a.u&&last.to===to&&last.day===day)return null;",""],
    ['a clock that is behind: the new word still comes last',"at=Math.max(t,moves.concat(porEvents(po,f.qc,f.out)).reduce((m,e)=>isFinite(e.at)?Math.max(m,e.at+1):m,0));","at=t;"],
    ['only Afnan, Ammar and Mustafa may say it',"if(!(typeof poCanCreate==='function'&&poCanCreate(a.u)))","if(false)"],
    ['a draft, a cancelled and a missing PO are refused with the reason',"if(st==='cancelled')return'This PO is cancelled.';",""],
    ['a future day, a day before the cut, no place, no day: refused, nothing written',"if(day>today)","if(false)"],
    ['no internet: said, nothing written',"if(_phOffline())return _phFail('offline','No connection.');",""],
    ['only `moves` changes on the PO',"tx.update(ref,{moves:po.moves})","tx.update(ref,{moves:po.moves,currentStage:to})"],
    ['one history row in the SAME transaction: from, to, day, who',"tx.set(doc(db,'pos',id,'history',h.id),h.data);",""],
    ['the place it is at already: refused, nothing written',"if(f.mile.id===to)","if(false)"],
    ['undo of a word somebody spoke after, or by another person\'s login: refused',"if(!last||last.at!==at||last.undo)","if(!last)"],
    ['QC counted since the screen was drawn: refused, with the numbers',"if(Q.lastMs!==was.qc)","if(false)"],
    ['at QC since the 25th: a day before that is refused, a later one is fine',"if(min&&day<min)","if(false)"],
    ['two words kept in the same millisecond never share a key: the refused one stays when the other is sent',"const n=id+'-'+Date.now()","const n=Date.now()"],
    ['somebody said something newer meanwhile: his stays, mine is asked, the rest goes',"else _potWaitSet(l=>l.map(y=>y.n===x.n?Object.assign({},y,{bad:r.error}):y))",""],
    ['QC counted meanwhile: asked, not written over',"if(Q.lastMs!==was.qc)","if(false)"],
    ['back after a reload: sent once, and it leaves the list',"sent++;potDrop(x.n);","sent++;"],
    ['another person on the same device: his own list',"'groovy-pot-wait:'+_phActor().u;\n","'groovy-pot-wait:';\n"],
    ['a second word for the same PO takes the place of the first',"l.filter(x=>x.id!==id).concat(","l.concat("],
    ['the device cannot keep it: said, never lost in silence',"_potWaitL=null;return false;","return true;"],
    ['the line goes again while sending: it stays in the list',"r.code==='offline'||r.code==='failed'","false"],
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
