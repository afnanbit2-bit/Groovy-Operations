/* The sheet of a PO of the New PO form before this one (flow 2, no sheetVersion) that is still to be cut: the same sheet, from what the PO holds, and nothing is written.
   The PO documents are made by poCreateClean and poCreateBuildDraft (js/po-flow-create.js), the writer that form used, with the fields it sent. */
'use strict';
const fs=require('fs'),path=require('path'),harness=require('./harness'),K=require('./po-entry-ui-kit'),J=JSON.stringify,W=ms=>new Promise(r=>setTimeout(r,ms));
const FORM=o=>Object.assign({name:'Classic Hoodie | Dark Green',code:'GH049',qty:200,sizes:{XS:0,S:40,M:60,L:60,XL:40,'2XL':0},fabric:'Dark Green Fleece',pattern:'Classic Hoodie',ratio:'0:1:2:2:1:0',fabricCode:'',store:'',notes:'',jobCopies:{embroidery:false,printing:false,washing:false},
  embellishment:{required:true,recipeId:null,articleCode:'GH049',articleName:'Classic Hoodie | Dark Green',recipeStatus:'missing',recipeRequiredBefore:'pp_approval',rateMasterPreview:null},bundlingParts:[{name:'Full Garment',notes:'',dest:'Warehouse'}],imgFront:'https://res.cloudinary.com/x/f.jpg',imgBack:'',extra:{}},o);
async function boot(form,over,o){
  const d=await K.boot(Object.assign({po:null,extra:['js/po-flow-create.js','js/product-library.js']},o)),run=c=>d.a.run(c);
  run(/const PROCESS_TYPES=\{[\s\S]*?\n\};/.exec(fs.readFileSync(path.join(__dirname,'../js/embellishments.js'),'utf8'))[0]);d.a.ctx.__f=FORM(form);const po=Object.assign(JSON.parse(run("JSON.stringify((function(){const c=poCreateClean(__f);if(c.problems.length)throw new Error(c.problems[0]);return poCreateBuildDraft(c.value,{user:'Mustafa',now:1797577200000,pktDay:'2026-12-18',stageKeys:STAGE_KEYS});})())")),{id:'PO-120'},over);
  d.f.put('pos/PO-120',po);d.a.ctx.allPOs.push(Object.assign(JSON.parse(J(po)),{fbKey:'PO-120'}));
  run("__p=[];window.printDocument=async o=>{__p.push(JSON.parse(JSON.stringify(o)));return o.deliver==='svg'?{svg:'<svg></svg>'}:true;};_bscBars=id=>[id];phMarkOf=()=>null;phMarksState=()=>({ok:true});showToast=t=>{(window.__t=window.__t||[]).push(t);}");
  return Object.assign(d,{run,sheet:async x=>{d.a.ctx.__o=Object.assign({now:Date.UTC(2026,11,30,8),by:'Afnan',bars:null,markOk:true},x);return JSON.parse(await run('ponSheetNow(allPOs[0],__o).then(x=>JSON.stringify(x))'));},doc:()=>d.f.store.get('pos/PO-120'),prints:()=>JSON.parse(run('JSON.stringify(__p)'))});
}
const live={poStatus:'in_production',currentStage:'qc',cutAt:'2026-12-21T07:00:00Z'},part={poStatus:'in_production',currentStage:'cutting',entryStartedAt:5,cutEntry:{rev:1,sizes:{S:20},split:{},rolls:[],master:'Alam'}};
module.exports=async function(){
  const s=harness.suite('po-old-sheet');let d,x;
  s.section('which POs');
  d=await boot();const is=o=>{d.a.ctx.__x=Object.assign(JSON.parse(J(d.doc())),o);return d.run('ponOldToCut(__x)');};
  s.eq('draft, or cut in part: yes',J([is({}),is(part)]),J([true,true]));
  s.eq('cut, finished, cancelled, old style, or a PO of the form of today: no',J([is(live),is({poStatus:'completed',currentStage:'completed'}),is({poStatus:'cancelled'}),is({flow:undefined}),is({sheetVersion:1}),is({sheetVersion:3,poStatus:'in_production',currentStage:'cutting'})]),J([false,false,false,false,false,false]));
  s.eq('and it is not taken for a PO of the form of today',d.run('ponOwns(allPOs[0])||ponDraft(allPOs[0])'),false);
  s.section('what the sheet says');
  x=await d.sheet();
  s.eq('what the PO holds',J([x.id,x.name,x.code,x.fabric,x.sizes,x.total,x.productImage,x.state]),J(['PO-120','Classic Hoodie | Dark Green','GH049','Dark Green Fleece',[['S',40],['M',60],['L',60],['XL',40]],200,'https://res.cloudinary.com/x/f.jpg','DRAFT']));
  s.eq('what it never had is empty: version, change, layers, priority, colour, due date, chart',J([x.version,x.changed,x.layers,x.ratio,x.priority,x.colour||'',x.due,x.chart,x.chartImg]),J([0,'',0,null,'','','',[],'']));
  s.eq('its other lines. The old form set "required" when it knew nothing, so no job is claimed',J(x.work),J([['Pattern','Classic Hoodie'],['Extra work','Not written on this PO'],['Size ratio','1:2:2:1, rounded'],['Made by','Mustafa, 18/12/2026']]));
  d=await boot({jobCopies:{embroidery:true,printing:true},fabricCode:'DGFLC310',store:'Main store',notes:'Thick thread',ratio:'0:1:1:1:1:0',sizes:{S:50,M:50,L:50,XL:50},imgBack:'https://res.cloudinary.com/x/b.jpg',embellishment:{required:true,recipeId:'r1',processType:'puff',recipeStatus:'locked',complexityTier:2,ratePerPiece:77},bundlingParts:[{name:'Front',notes:'logo',dest:'Printing'},{name:'Back',notes:'',dest:'Warehouse'}]});x=await d.sheet();
  s.eq('embroidery and printing it holds, the recipe, the parts and the rest',J(x.work),J([['Fabric code','DGFLC310'],['Pattern','Classic Hoodie'],['Extra work','Embroidery, Printing'],['Recipe','Puff Print'],['Parts','Front (logo) to Printing, Back'],['Size ratio','1:1:1:1'],['Supply store','Main store'],['Made by','Mustafa, 18/12/2026']]));
  s.ok('the note and the back picture, and no money',x.notes==='Thick thread'&&/b\.jpg/.test(x.backImage)&&!/77/.test(J(x)));
  d=await boot({embellishment:{required:true,recipeId:'r1',processType:'embroidery',recipeStatus:'locked'}});s.ok('only a locked recipe: its process is the extra work',J((await d.sheet()).work).includes('["Extra work","Embroidery"]'));
  d=await boot({embellishment:{required:false}});s.ok('ticked as not needed: None',J((await d.sheet()).work).includes('["Extra work","None"]'));
  d.f.put('articles/GH049',{code:'GH049',sizeChart:{img:'',rows:[{m:'Chest',v:{S:'20',M:'21'}}]}});x=await d.sheet();s.eq('the size chart of its product in the Product Library',J([x.chart,x.chartUnread]),J([[['Chest',['20','21','','']]],false]));
  d.run("_plibDoc=async()=>{throw new Error('no connection');}");s.eq('a chart that was not read is not called missing',(await d.sheet()).chartUnread,true);
  s.eq('a mark of the managers counts',J([(await d.sheet({mark:{priority:'urgent'}})).priority,(await d.sheet({mark:{hold:{reason:'rib'}}})).hold]),J(['urgent',true]));
  s.section('on the screen and on paper');
  d=await boot();const was=J(d.doc());d.open('sheet');await W(40);
  s.ok('drawn with the data of the sheet, first without its pictures, then with them',J(d.prints().map(p=>[p.type,p.deliver,p.photos,p.data.id]))===J([['po-draft','svg',false,'PO-120'],['po-draft','svg',true,'PO-120']]),J(d.prints().map(p=>p.type)));
  d.run('__p=[]');const ok=await d.run("ponPrint('PO-120')");
  s.eq('printed, and named without a version',J([ok,d.prints().map(p=>[p.type,p.filename,p.data.version])]),J([true,[['po-draft','PO-120.pdf',0]]]));
  s.ok('nothing is written to the PO by drawing or printing',J(d.doc())===was&&!d.f.st.commitsFull.length);
  d=await boot({},live);d.run("poFlowState=()=>({state:'draft'})");s.eq('a PO that is cut gets no such print',await d.run("ponPrint('PO-120')"),false);
  d=await boot({},{poStatus:'cancelled'});d.open('sheet');await W(20);s.ok('a cancelled one keeps its facts in words',!d.prints().length&&/These are its facts/.test(d.host().textContent));
  s.section('cutting goes on as before');
  d=await boot({qty:100,sizes:{S:50,M:50}});d.a.ctx.__in=K.GOOD;
  let r=await d.run("poeSaveEntry('PO-120',{input:__in,expectedRev:0,sheetVersion:0})");s.ok('Kashif saves the cut',r.ok,J(r));
  d.a.ctx.allPOs[0]=Object.assign(JSON.parse(J(d.doc())),{fbKey:'PO-120'});s.eq('cut in part: still the sheet',(await d.sheet()).state,'CUTTING');
  r=await d.run("poeMakeLive('PO-120',{expectedRev:1})");s.ok('and makes it live',r.ok&&d.doc().currentStage==='qc'&&d.doc().sheetVersion===undefined,J(r));
  d.a.ctx.__live=Object.assign(JSON.parse(J(d.doc())),{fbKey:'PO-120'});
  s.ok('then its final PO, and no draft sheet',d.run('ponOldToCut(__live)')===false&&d.run("window.poPrintGate(__live).ok")===true&&/"cut":50/.test(J(d.run("poPrintFinal(__live,[],[],true,{now:1,by:'x'})"))),d.run("JSON.stringify([window.poPrintGate(__live),poPrintFinal(__live,[],[],true,{now:1,by:'x'})])").slice(0,500));
  return s;
};
