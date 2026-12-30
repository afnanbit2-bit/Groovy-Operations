/* js/po-marks.js: Urgent, High, Hold and notes on the PO. The real phMarksSave, phMarkComment and phMarkNotesOf (js/ph-write.js) against an in-memory Firestore
   (tests/po-entry-fs.js). Holds: only po_marks is written, the marks nobody touched stay, a refusal is said and what was typed stays. Made-up POs. Not the live rules
   (tests/rules-emulator-poflow.js runs the same writes against firestore.rules) and not the look. */
'use strict';
const fs=require('fs'),path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const {makeFs}=require('./po-entry-fs');
const J=JSON.stringify,read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const FILES=['js/shared.js','js/ph-core.js','js/ph-data.js','js/por-core.js','js/po-flow.js','js/ph-write.js','js/po-track.js','js/po-registry.js','js/po-marks.js'];
const DAY=864e5,cut=(id,o)=>Object.assign({id,fbKey:id,name:'Tee '+id,flow:2,ts:Date.now()-20*DAY,createdBy:'Afnan',qty:100,sizes:{M:100},poStatus:'in_production',currentStage:'qc',cutAt:new Date(Date.now()-9*DAY).toISOString(),cutQty:{M:98},stages:{cutting:{done:true}}},o);
const POS=[cut('PO-801'),cut('PO-802'),cut('PO-803',{sheetVersion:1,priority:'urgent'})];
const MARK={poId:'PO-802',rev:3,marks:{priority:'high',highlight:'blue',label:'photo first'},noteCount:0,lastNote:'',lastNoteBy:'',lastNoteAt:0,createdAt:1,createdBy:'ammar',updatedAt:1,updatedBy:'ammar',updatedByName:'Ammar'};
async function boot(o){
  const opt=o||{},f=makeFs(),a=loadApp({files:[],currentPage:'po-detail',globals:Object.assign({},f.api,{logActivity:async()=>{},navigator:opt.nav||{onLine:true},_gpEsc:s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')})});
  FILES.forEach(x=>a.run(opt.src&&opt.src[x]||read(x)));a.run('prsDraw=()=>{};');
  a.run('session='+J(opt.session||{u:'mustafa',name:'Mustafa',role:'manager',canPO:true})+';allPOs='+J(POS)+';allPasses=[];_posLoadFailed=[];_posLoadAt=1;');
  POS.forEach(p=>f.put('pos/'+p.id,p));f.put('po_marks/PO-802',MARK);
  await a.run('phLoadStage("marks")');a.run('_porSide={state:"done"}');
  const html=id=>a.run('pomHTML(_porOf(allPOs.find(p=>p.id==='+J(id)+')))'),row=id=>a.run('porRowHTML(_porOf(allPOs.find(p=>p.id==='+J(id)+')))');
  // a press on a button of the drawn row, by its id
  const press=async(id,b)=>{const m=new RegExp('<button[^>]* id="pom-'+b+'"[^>]*>').exec(html(id));if(!m)throw new Error('no button '+b);const at=n=>{const x=new RegExp(' '+n+'="([^"]*)"').exec(m[0]);return x?x[1]:null;};a.ctx.__b={id:'pom-'+b,getAttribute:at,closest(){return this;}};await a.run('window.pomClick({target:__b})');};
  const type=(id,k,v)=>{a.ctx.__i={getAttribute:()=>id,value:v};a.run('window.pomType(__i,'+J(k)+')');};
  return{a,f,html,row,press,type,doc:id=>f.store.get('po_marks/'+id),facts:id=>a.run('(f=>({held:f.held,stuck:f.stuck,priority:f.priority}))(_porOf(allPOs.find(p=>p.id==='+J(id)+')))')};
}
async function checks(src){
  const out={},R=(k,v)=>{out[k]=v===true;};
  {const d=await boot({src}),was=d.facts('PO-801').stuck;await d.press('PO-801','urgent');
    R('Urgent in one press: written to po_marks, seen at once',d.doc('PO-801').marks.priority==='urgent'&&/id="pom-urgent"[^>]*aria-pressed="true"/.test(d.html('PO-801'))&&/>Urgent</.test(d.row('PO-801')));
    await d.press('PO-801','hold');await d.press('PO-801','hold-go');
    R('a hold asks for the reason first',/Write why it is on hold/.test(d.html('PO-801'))&&!d.doc('PO-801').marks.hold);
    d.type('PO-801','hold','zips are late <b>');await d.press('PO-801','hold-go');const h=d.facts('PO-801');
    R('on hold: not stuck any more, the reason is on the row as text, Urgent stays',was==='stuck'&&h.held===true&&h.stuck===''&&h.priority==='urgent'&&/On hold: zips are late &lt;b&gt;/.test(d.row('PO-801'))&&d.doc('PO-801').marks.priority==='urgent');
    await d.press('PO-801','off');R('taken off hold: stuck again',!d.doc('PO-801').marks.hold&&d.facts('PO-801').stuck==='stuck');
    await d.press('PO-801','normal');R('Normal clears it',!d.doc('PO-801').marks.priority&&d.facts('PO-801').priority==='');
    R('nothing on the PO itself is written',J(d.f.store.get('pos/PO-801'))===J(POS[0]));}
  {const d=await boot({src});await d.press('PO-802','urgent');
    R('the marks nobody touched stay (old colour and text mark)',J(d.doc('PO-802').marks)===J({priority:'urgent',highlight:'blue',label:'photo first'})&&/photo first/.test(d.row('PO-802')));
    d.f.put('po_marks/PO-802',Object.assign({},d.doc('PO-802'),{rev:9,marks:{priority:'high'}}));await d.press('PO-802','normal');
    R('changed by somebody else meanwhile: refused in words, the new state is read',/Not saved\. Somebody changed it a moment ago/.test(d.html('PO-802'))&&d.doc('PO-802').rev===9&&d.facts('PO-802').priority==='high');}
  {const d=await boot({src});await d.press('PO-801','notes');d.type('PO-801','note','call the vendor');await d.press('PO-801','note-go');const h=d.html('PO-801');
    R('a note: saved with who and when, listed, the box is empty',d.f.keys('po_marks/PO-801/notes/').length===1&&/<li>call the vendor<small>Mustafa, \d+ \w+ \d\d:\d\d</.test(h)&&/<textarea[^>]*><\/textarea>/.test(h));
    R('the last note is on the row of the list',/Note: call the vendor <span>\(Mustafa, /.test(d.row('PO-801')));
    d.f.api.runTransaction&&d.a.run('navigator.onLine=false');d.type('PO-801','note','second one');await d.press('PO-801','note-go');
    R('no internet: said, and the text stays',/Not saved\./.test(d.html('PO-801'))&&/>second one<\/textarea>/.test(d.html('PO-801'))&&d.f.keys('po_marks/PO-801/notes/').length===1);}
  {const d=await boot({src});await d.press('PO-803','normal');
    R('Urgent from the New PO form cannot be made Normal here: said, nothing written',/made as Urgent on the New PO form/.test(d.html('PO-803'))&&!d.doc('PO-803'));
    await d.press('PO-803','high');R('but High can',d.facts('PO-803').priority==='high');}
  {const d=await boot({src,session:{u:'uzaib',name:'K',role:'viewer'}});R('the cutter reads and has no buttons',!/<button/.test(d.html('PO-802'))&&/>High</.test(d.row('PO-802')));}
  return out;
}
module.exports=async function(){
  const s=suite('po-marks');
  s.section('Urgent, hold and notes on the PO');
  const c=await checks();Object.keys(c).forEach(k=>s.ok(k,c[k]));
  s.section('each guard undone once: a named check fails');
  const REV=[
    ['the marks nobody touched stay (old colour and text mark)',"row&&row.marks,ch","ch"],
    ['changed by somebody else meanwhile: refused in words, the new state is read',"row?{expectedRev:row.rev}:{}","{}"],
    ['no internet: said, and the text stays',"if(r.ok){if(D.note===text)D.note='';","D.note='';if(r.ok){"],
    ['the cutter reads and has no buttons',"if(!pomCan(f))return pomLastHTML(f);",""],
    ['on hold: not stuck any more, the reason is on the row as text, Urgent stays',"row&&row.marks,ch","ch"]
  ];
  const F='js/po-marks.js',src=read(F);
  for(const [name,from,to] of REV){
    if(src.indexOf(from)<0){s.ok('"'+name+'": the source line is there',false);continue;}
    let r;try{r=await checks({[F]:src.split(from).join(to)});}catch(e){r={};}
    s.ok('undone: "'+name+'" fails',r[name]!==true);
  }
  const IX=read('index.html');
  s.ok('loaded after js/po-registry.js, and in the offline list',IX.indexOf('/js/po-marks.js?v=')>IX.indexOf('/js/po-registry.js?v=')&&read('sw.js').split("'/js/po-marks.js'").length===2);
  return s;
};
