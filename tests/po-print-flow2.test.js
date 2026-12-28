/* ─────────────────────────────────────────────────────────────────────────
   The final sheet of a LIVE new-style (flow:2) PO: js/po-print.js poPrintFinal builds the words, js/print-engine.js _renderPoFinal draws them.
   Held, through the real print path (generatePOPdf -> poPrintRun): every ordered or cut size with both numbers, also a size cut 0; the bundles once, as tickets; every gate
   pass of every outside job; the dye line; the fabric that is not the PO's; the PO barcode; always one page, everything inside the margins, nothing on top of anything; how many bundles fit.
   Old-style POs: tests/po-render-digest.test.js and po-legacy-golden. Logic and layout only: no printer, no Firestore. PO_F2_OUT=<dir> writes the PDFs, PO_F2_PHOTO a picture.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const harness=require('./harness');
const {suite,ROOT,loadApp}=harness;
const J=v=>JSON.stringify(v);
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const FAKE=`__docs=[];
FakePDF=function(opts){
  let W=595.28,H=841.89;
  const d=this;let page=1,pages=1,size=16,style='normal',ink='0,0,0',draw='0,0,0',lw=0.2;
  d.log={text:[],rect:[],line:[],pages:1};
  d.internal={pageSize:{getWidth:()=>W,getHeight:()=>H}};
  d.addPage=()=>{pages++;page=pages;d.log.pages=pages;return d;};
  d.setPage=p=>{page=p;return d;};
  d.getNumberOfPages=()=>pages;
  d.setFont=(f,s)=>{style=s||'normal';return d;};
  d.setFontSize=s=>{size=s;return d;};
  d.setTextColor=(r,g,b)=>{ink=[r,g,b].join(',');return d;};
  d.setDrawColor=(r,g,b)=>{draw=[r,g,b].join(',');return d;};
  d.setLineWidth=w=>{lw=w;return d;};
  ['setFillColor','addFileToVFS','addFont','roundedRect','circle','setLineDashPattern'].forEach(k=>{d[k]=function(){return d;};});
  d.getTextWidth=t=>String(t).length*size*0.5;
  d.splitTextToSize=(t,w)=>{const out=[];String(t).split('\\n').forEach(par=>{let cur='';par.split(' ').forEach(wd=>{const nx=cur?cur+' '+wd:wd;if(cur&&nx.length*size*0.5>w){out.push(cur);cur=wd;}else cur=nx;});out.push(cur);});return out;};
  d.addImage=(u,f,x,y,w,h)=>{(d.log.img=d.log.img||[]).push({x:Math.round(x*10)/10,y:Math.round(y*10)/10,w:Math.round(w*10)/10,h:Math.round(h*10)/10,page});return d;};
  d.text=(t,x,y,o)=>{(Array.isArray(t)?t:[t]).forEach((s,i)=>{d.log.text.push({t:String(s),x,y:y+i*size*1.15,page,size,style,ink,align:o&&o.align||'left'});});return d;};
  d.rect=(x,y,w,h,st)=>{d.log.rect.push({x,y,w,h,st:st||'',page,draw,lw});return d;};
  d.line=(x1,y1,x2,y2)=>{d.log.line.push({x1,y1,x2,y2,page,draw,lw});return d;};
  d.output=()=>({size:4096,fake:true});
  d.save=()=>{};
  __docs.push(d);
};
window.jspdf={jsPDF:FakePDF};
window.open=u=>{if(u)return null;return {closed:false,location:null,document:{open(){},write(){},close(){}},close(){this.closed=true;}};};`;
function engine(){
  const globals={console:{log(){},info(){},error(){},warn(){}},URL:{createObjectURL(){throw new TypeError('x');},revokeObjectURL(){}}};
  const e=loadApp({files:['js/print-engine.js'],currentPage:'dashboard',globals});
  e.run(FAKE);return e;
}
async function printPO(e,data){
  const n=e.run('__docs.length');
  await e.run('window.printDocument('+J({type:'po',filename:'t.pdf',deliver:'blob',data})+')');
  return e.run('__docs['+n+']');
}
/* ── the app half: the real js/po-print.js with a PO shaped like PO-366 ── */
const PO366=extra=>Object.assign({id:'PO-366',fbKey:'PO-366',flow:2,name:'Classic Sweatpants | Deep Blue',code:'GST084',qty:70,sizes:{S:30,M:20,L:20},fabric:'DEEP BLUE FLEECE',fabricCode:'',
  createdBy:'Afnan',createdAt:'2026-12-10',poStatus:'in_production',currentStage:'bundling',cutAt:'2026-12-16T08:00:00.000Z',cutDate:'2026-12-16',
  cutQty:{S:34,M:15,L:19},cutBy:'Kashif',cutMaster:'Hassan',totalWeight:61.7,avgPerUnit:'907g',bundleIds:['B1','B2','B3','B4'],
  fabricConsumed:{qty:61.7,rollCodes:['DBFLC240-01-R03','DBFLC240-01-R04']},stages:{cutting:{done:true}},
  cutEntry:{passId:'GP-410',master:'Hassan',unit:'kg',rolls:[{rollCode:'DBFLC240-01-R03',invKey:'k',weight:31.2,useWeight:31.2,unit:'kg'},{rollCode:'DBFLC240-01-R04',invKey:'k',weight:30.5,useWeight:30.5,unit:'kg'}]}},extra||{});
const BUNDLES366=[{poId:'PO-366',bundleNumber:329,size:'S',units:15},{poId:'PO-366',bundleNumber:330,size:'S',units:19},{poId:'PO-366',bundleNumber:331,size:'M',units:15},{poId:'PO-366',bundleNumber:332,size:'L',units:19}];
/* run the REAL generatePOPdf -> poPrintRun and capture the data handed to printDocument */
async function capture(po,bundles,opts){
  opts=opts||{};
  const globals={db:{},doc:(db,c,i)=>({path:c+'/'+i}),collection:(db,c)=>({col:c}),where:()=>({}),orderBy:()=>({}),limit:()=>({}),query:c=>c,
    phMarkOf:()=>opts.seen?{marks:opts.seen}:null,phMarksState:()=>({ok:!!opts.seen}),getDoc:async r=>{if(opts.failMarks)throw new Error('read failed');const m=r.path==='po_marks/'+po.id&&opts.mark;return{exists:()=>!!m,data:()=>({marks:m}),metadata:{fromCache:false}};},
    getDocs:async()=>{if(opts.failBundles)throw new Error('read failed');return{docs:bundles.map(b=>({data:()=>b})),metadata:{fromCache:false}};},
    runTransaction:async(db,fn)=>{await fn({get:async()=>({exists:()=>true,data:()=>({printLog:[]})}),update(){}});},
    localStorage:{getItem:()=>null,setItem(){},removeItem(){}}};
  const a=loadApp({files:['js/shared.js','js/auth.js','js/production.js','js/fabric.js','js/gatepass.js','js/gp-core.js','js/gp-parties.js','js/gp-extras.js','js/vendor-pass.js','js/po-work-core.js','js/pos.js','js/po-entry.js','js/po-print.js'],currentPage:'dashboard',globals});
  a.run('session='+J({uid:'u1',u:'afnan',name:'Afnan',role:'owner',canPO:true}));
  a.run('globalThis.__toasts=[];showToast=function(m,e){__toasts.push(String(m));};');
  a.run('globalThis.__printed=[];window.__usePrintEngine=true;window.printDocument=async function(o){__printed.push(o);return {ok:true};};');
  a.run('allPOs='+J([po])+';allPasses='+J(opts.passes||[])+';_posLoadFailed='+J(opts.failed||[])+';');
  await a.run('window.generatePOPdf('+J(po.fbKey)+')');
  return {data:a.run('__printed[0]&&__printed[0].data'),toasts:a.run('__toasts')};
}

const J3=[{kind:'printing',vendor:'Asghar Printing'},{kind:'embroidery',vendor:'Nisa Embroidery'},{kind:'sublimation'}];
const gp=(id,purpose,dest,n,x)=>Object.assign({id,ts:Number(id.slice(3)),poId:'PO-366',gpType:'garments',gpReason:'process',purpose,dest,date:'2026-12-16',totalUnits:n,expectReturn:true,expectedBack:'2026-12-23'},x||{});
const FAB=x=>Object.assign({id:'GP-410',poId:'PO-366',gpType:'fabric',fabricType:'Fleece',fabricGsm:240,fabricColor:'Deep Blue'},x||{});
const DYE={work:{printing:true,dye:true},jobs:[J3[0]],fabric:'Fleece 240gsm',colour:'White',finishedColour:'Washed Navy'};
module.exports=async function(){
  const s=suite('po-print-flow2'),e=engine(),fin=async(x,b,o)=>(await capture(PO366(x),b||BUNDLES366,o)).data.final;

  s.section('the words');
  const F=await fin({jobs:J3,fabric:'Fleece 240gsm',colour:'Deep Blue',avgPerUnit:'907g'},null,{passes:[FAB(),gp('GP-411','Printing','Asghar Printing',68,{returnedQty:68,expectReturn:false}),
    gp('GP-412','Embroidery','Nisa Embroidery',50,{returnedQty:49,expectReturn:false,closedShort:true,log:[{action:'close-short',damaged:1,missing:0}]}),gp('GP-413','Embroidery','Nisa Embroidery',18,{returnedQty:5}),gp('GP-414','Printing','Somebody',9,{voided:true})]});
  s.eq('each size once: ordered, cut',J(F.sizes),J([{k:'S',ordered:30,cut:34},{k:'M',ordered:20,cut:15},{k:'L',ordered:20,cut:19}]));
  s.eq('each bundle once: number, size, pieces',J(F.bundles),J([[329,'S',15],[330,'S',19],[331,'M',15],[332,'L',19]].map(b=>({no:b[0],size:b[1],units:b[2]}))));
  s.eq('bundles come in the order of the sizes, then of their numbers',(await fin({},[BUNDLES366[3],BUNDLES366[1],BUNDLES366[2],BUNDLES366[0]])).bundles.map(b=>b.no).join(),'329,330,331,332');
  s.eq('totals, and how far the cut is from the order',J([F.ordered,F.cut,F.diff,F.bundleNote]),J([70,68,'2 pieces less than planned','4 bundles, 68 pieces']));
  s.eq('every gate pass of every job; a removed one is not there',J(F.jobs),J([['Printing','Asghar Printing','GP-411','68 pieces, 16/12/2026','All 68 back'],
    ['Embroidery','Nisa Embroidery','GP-412','50 pieces, 16/12/2026','Closed short, 49 of 50 (1 damaged)'],['','Nisa Embroidery','GP-413','18 pieces, 16/12/2026','5 of 18 back, due 23/12'],['Sublimation','Aqib Sublimation','Not made yet','','']]));
  s.eq('the fabric used: weight, rolls, for one piece, its gate pass',F.fabricLine,'61.7 kg used from 2 rolls, 907g for one piece. Gate pass: GP-410. Fleece 240gsm Deep Blue.');
  s.eq('the rolls',J(F.rolls),J([['DBFLC240-01-R03','31.2 kg'],['DBFLC240-01-R04','30.5 kg']]));
  s.eq('colour, who cut, when',J(F.facts.slice(2)),J([['Fabric colour','Deep Blue'],['Cut by','Hassan'],['Cut on','16/12/2026']]));
  s.eq('the same fabric is no warning',F.odd,'');
  s.ok('no dye row without garment dye, no cut days when it was one',!J(F.jobs).includes('dye')&&F.days==='');
  s.eq('a cut of two days: one short line',(await fin({cutEntry:{rolls:[],days:[{at:Date.UTC(2026,11,15,7),by:'uzaib',sizes:{S:20,M:15}},{at:Date.UTC(2026,11,16,7),by:'uzaib',sizes:{S:14,L:19}}]}})).days,'Cut on 15/12: 35, 16/12: 33');
  s.eq('an ordered size that was not cut stays, with 0',J((await fin({sizes:{S:30,M:20,L:45}, cutQty:{S:34,M:15}},BUNDLES366.slice(0,3))).sizes[2]),J({k:'L',ordered:45,cut:0}));
  s.eq('a size that was cut but has no bundles is said',(await fin({},BUNDLES366.slice(0,3))).bundleNote,'3 bundles, 49 pieces. No bundles recorded for L');
  const D=await fin(DYE,null,{passes:[FAB({fabricType:'French Terry',fabricGsm:320})]});
  s.eq('garment dye is a job like the others, after stitching',J(D.jobs.slice(-1)),J([['Printing','Asghar Printing','Not made yet','After garment dye','']]));
  s.eq('and its own row before it',J(D.jobs[0]),J(['Garment dye','Febknit','Not made yet','After stitching','']));
  s.eq('a job after the dye says so; its pass and the dye pass show',J((await fin(Object.assign({},DYE,{jobs:[J3[0]],work:{printing:true,dye:true}}),null,{passes:[gp('GP-420','Garment dye','Febknit',68,{returnedQty:68,expectReturn:false})]})).jobs),J([['Garment dye','Febknit','GP-420','68 pieces, 16/12/2026','All 68 back'],['Printing','Asghar Printing','Not made yet','After garment dye','']]));
  s.eq('both colours in the details',J(D.facts.slice(2,4)),J([['Colour before dyeing','White'],['Finished colour','Washed Navy']]));
  s.eq('a fabric that is not the PO\'s is said',D.odd,'Not the fabric of this PO: used French Terry 320gsm Deep Blue, ordered Fleece 240gsm White.');
  s.ok('a colour that is not the PO\'s too',/^Not the colour of this PO: used Fleece 240gsm Black/.test((await fin({fabric:'Fleece 240gsm',colour:'White'},null,{passes:[FAB({fabrics:[{fabType:'Fleece',gsm:240,color:'Black'}]})]})).odd));
  const U=await fin({jobs:[J3[0]]},null,{failed:['gatepasses']});
  s.ok('passes that did not load are not called "not made", nor the fabric "right"',J(U.jobs[0]).includes('"Not known","The passes did not load"')&&/^The gate passes did not load/.test(U.odd),J([U.jobs,U.odd]));
  const N=await capture(PO366(),[],{failBundles:true});
  s.eq('bundles that could not be read: said, the cut stays',J([N.data.final.sizes[0],N.data.final.bundles,N.data.final.bundleNote]),J([{k:'S',ordered:30,cut:34},null,'Bundles unavailable. See them in the app']));
  const M=await fin({cutMaster:'',cutDate:'',cutAt:'not a date',cutEntry:{rolls:[]},fabricConsumed:null,totalWeight:'',avgPerUnit:''});
  s.eq('missing values are said, never invented',J([M.fabricLine,M.rolls,M.facts.slice(3)]),J(['Weight not recorded. Gate pass: none.',[],[['Cut by',null],['Cut on','']]]));
  const raw=BUNDLES366.map((b,i)=>i===1?{poId:b.poId,bundleNumber:b.bundleNumber,size:b.size}:b),NU=await fin({},raw);
  s.eq('bundles saved without their pieces: the number, and that the pieces are not recorded; never a made up count',J([NU.bundles[1],NU.bundleNote]),J([{no:330,size:'S',units:null},'4 bundles, pieces not recorded for 1']));
  const pr=async(x,o)=>{const f=await fin(x,null,o);return[f.priority,f.hold,f.notes];};
  s.eq('no mark: the priority of the PO',J([await pr({priority:'high'}),await pr()]),J([['high',false,''],['normal',false,'']]));
  s.eq('a priority set after the PO was made is the one that prints; the more urgent one counts',J([await pr({},{mark:{priority:'urgent'}}),await pr({priority:'normal'},{mark:{priority:'high'}}),await pr({priority:'urgent'},{mark:{priority:'high'}})].map(x=>x[0])),J(['urgent','high','urgent']));
  s.eq('a hold is on the sheet with its reason, before the notes',J(await pr({notes:'Wide label.'},{mark:{hold:{reason:'waiting for trims'}}})),J(['normal',true,'On hold: waiting for trims\nWide label.']));
  s.eq('the marks did not load: what the page read before',J(await pr({},{failMarks:true,seen:{priority:'urgent'}})),J(['urgent',false,'']));
  s.ok('and when nothing was read, the sheet says so',/^The marks of the managers did not load/.test((await pr({},{failMarks:true}))[2]));
  s.eq('an old-style PO has no final sheet',(await capture(PO366({flow:undefined}),BUNDLES366)).data.final,undefined);

  s.section('drawn');
  const g=loadApp({files:['js/gp-extras.js'],currentPage:'x'});g.run(read('assets/vendor/jsbarcode-3.11.6.all.min.js'));g.run('globalThis.JsBarcode=globalThis.JsBarcode||window.JsBarcode');
  const bars=JSON.parse(g.run("JSON.stringify(gpxBarcodeBars('PO-366'))"));
  const d=await printPO(e,{id:'PO-366',final:Object.assign({},F,{barcode:bars})}),t=d.log.text.map(x=>x.t);
  s.ok('the old page is gone: no station forms, no pen dates',!t.some(x=>/START DATE|Signature|STITCHING|WASHING|Pattern/i.test(x)));
  s.ok('planned and cut stand under their size',(r=>r&&['30','34'].every(v=>d.log.text.some(x=>x.t===v&&Math.abs(x.x-r.x)<1&&x.y>r.y)))(d.log.text.find(x=>x.t==='S')));
  s.ok('nothing is filled but the barcode, and no line is too thin for a weak printer',d.log.rect.every(r=>!r.st.includes('F')||r.h===38)&&d.log.rect.concat(d.log.line).every(x=>x.st==='F'||x.lw>=0.85&&x.draw==='0,0,0'));
  s.ok('no word without a value, and who printed it once',!t.some(x=>/undefined|null|NaN/.test(x))&&t.filter(x=>/printed /i.test(x)).length===1,J(t));
  s.eq('a bundle is printed once',t.filter(x=>x==='329').length,1);
  const code=d.log.rect.filter(r=>r.h===38&&r.st==='F');
  s.eq('every bar is drawn once, on page 1',J([code.length,code.every(r=>r.page===1)]),J([bars.join('').split(/0+/).filter(Boolean).length,true]));
  s.eq('the barcode is the same call as the draft sheet',[/bars:_bscBars\(po\.id\)/.test(read('js/po-new.js')),/bars: _bscBars\(po\.id\)/.test(read('js/po-print.js'))].join(),'true,true');

  s.section('the tickets: size and number by measuring');
  const fit=(groups,h,x)=>{e.ctx.__q=Object.assign({groups,num:2.2,sub:3,subAll:4.2,w:523,h},x);return e.run('_poTicketFit(__q)');},sum=a=>a.reduce((x,y)=>x+y,0);
  s.ok('few: three in a row, the largest number, each with its size',(f=>f.cols===3&&f.size===30&&!f.grouped&&f.rows===2)(fit([2,1,1],330)),J(fit([2,1,1],330)));
  s.ok('more: more in a row and a smaller number',(f=>f.cols>3&&f.size<30&&f.size>=16&&!f.grouped)(fit([3,5,7,6,3,1],250)),J(fit([3,5,7,6,3,1],250)));
  s.ok('tight: the size once for a group, and the number stays larger so',(f=>f.grouped==='side'&&f.size>=12)(fit([9,9,9,9,9,9],240)),J(fit([9,9,9,9,9,9],240)));
  s.ok('very tight: no half empty rows, the size takes the place of a ticket',(f=>f.grouped==='flow'&&f.rows*f.cols<=sum([7,13,20,20,13,7])+6+f.cols+5)(fit([7,13,20,20,13,7],250)),J(fit([7,13,20,20,13,7],250)));
  s.eq('and it never stands alone at the end of a row',J(e.run('_poFlowCells([3,2,4],5)')),J({rows:3,at:[[0,1],[5,6],[8,9]]}));
  s.eq('no room for a number that can be read: no tickets',fit([7,13,20,20,13,7],120),null);
  s.eq('no bundles: no tickets',fit([],300),null);
  let bad=[],prev=99,last='';
  for(let n=1;n<=200;n++)for(const h of [90,200,330]){const g=[n,Math.ceil(n/2)],f=fit(g,h);if(!f)continue;
    if(f.size<12||f.height>h||f.cols<3||f.cols*(f.tw+4)-4+(f.grouped==='side'?50:0)>523.01||f.tw<2.2*f.size+2*f.pad-0.01||(f.grouped!=='flow'&&f.rows!==(f.grouped?sum(g.map(x=>Math.ceil(x/f.cols))):Math.ceil(sum(g)/f.cols))))bad.push([n,h,f]);
    if(h===330){if(f.grouped===last&&f.size>prev)bad.push(['grows',n]);prev=f.size;last=f.grouped;}}
  s.eq('1 to 300 bundles: always inside the room, never under 12 pt, never larger with more bundles in one layout',J(bad),'[]');
  const rng=(l,any)=>{e.ctx.__l=l.map(b=>({no:b[0],size:b[1],units:b[2]}));return e.run('_poBundleRanges(__l,'+!!any+')').map(x=>[x.no,x.size,x.units,x.n]);};
  s.eq('numbers in a row with one size and count become one',J(rng([[5019,'M',12],[5020,'M',12],[5021,'M',12],[5022,'M',7],[5023,'L',7],[5025,'L',7],[5026,'L',7]])),J([['5019 to 5021','M',12,3],[5022,'M',7,1],[5023,'L',7,1],['5025 to 5026','L',7,2]]));
  const mix=(l)=>{rng(l);return e.run('_poBundleRanges(__l,true)').map(x=>[x.no,x.size,x.n,x.same?x.units:null,x.pcs]);};
  s.eq('all in a row as one: "each" only when they are really equal, else the pieces together',J(mix([[5019,'M',20],[5020,'M',17],[5021,'M',11],[5022,'L',15],[5023,'L',15],[5025,'L',9]])),J([['5019 to 5021','M',3,null,48],['5022 to 5023','L',2,15,30],[5025,'L',1,9,9]]));
  s.eq('and no sum when the pieces of one are not recorded',J(mix([[1,'M',20],[2,'M',null]])),J([['1 to 2','M',2,null,null]]));
  s.eq('bundles without a number stay apart',rng([['No number','M',12],['No number','M',12]]).length,2);

  s.section('the real jsPDF with the real fonts: one page, margins, nothing on top of anything');
  const A0=x=>Buffer.from(x,'base64').toString('binary'),B0=x=>Buffer.from(x,'binary').toString('base64');
  const r=loadApp({files:['js/print-engine.js'],currentPage:'dashboard',globals:{console:{log(){},info(){},error(){},warn(){}},URL:{createObjectURL(){throw new TypeError('x');},revokeObjectURL(){}},atob:A0,btoa:B0,Blob,fetch:async u=>{const b=fs.readFileSync(path.join(ROOT,u));return{ok:true,status:200,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.length)};}}});
  r.ctx.window.atob=A0;r.ctx.window.btoa=B0;r.ctx.window.Blob=Blob;
  r.run(read('assets/vendor/jspdf-2.5.1.umd.min.js'));
  r.run("window.jspdf=window.jspdf||{jsPDF:(window.jsPDF||(typeof jspdf!=='undefined'&&jspdf.jsPDF))};");
  r.run(`(function(){const Real=window.jspdf.jsPDF;window.__rd=[];__rd=window.__rd;window.jspdf={jsPDF:function(o){const d=new Real(o);d.__t=[];const t=d.text.bind(d);d.text=function(s,x,y,op){(Array.isArray(s)?s:[s]).forEach(v=>d.__t.push({t:String(v),x,y:y+(Array.isArray(s)?s.indexOf(v)*d.getFontSize()*1.15:0),w:d.getTextWidth(String(v)),size:d.getFontSize(),align:op&&op.align||'left'}));return t(s,x,y,op);};d.__k=[];const rr=d.roundedRect.bind(d);d.roundedRect=function(x,y,w,h){d.__k.push({x,y,w,h});return rr.apply(null,arguments);};window.__rd.push(d);return d;}};
    window.open=u=>{if(u)return null;return {closed:false,location:null,document:{open(){},write(){},close(){}},close(){}};};})();`);
  const out=process.env.PO_F2_OUT||'',PHOTO=process.env.PO_F2_PHOTO?'data:image/jpeg;base64,'+fs.readFileSync(process.env.PO_F2_PHOTO).toString('base64'):'';
  const Z=['XS','S','M','L','XL','2XL'],SHARE=[1,2,3,3,2,1],two=[{kind:'printing',vendor:'Asghar Printing'},{kind:'embroidery',vendor:'Nisa Embroidery'}];
  /* n bundles over the six sizes, each with the pieces somebody counted: 9 to 20, never by a rule. even: one count for all */
  const HAND=[20,17,15,19,11,20,14,18,9,16,13,20,18,10,17,15,12,19];
  const spread=(n,sizes,even)=>{const z=sizes||Z,sh=z.map((_,i)=>z.length===6?SHARE[i]:1),tot=sum(sh),c=sh.map(x=>Math.floor(n*x/tot));for(let i=0,j=n-sum(c);j>0;j--,i++)c[(i+2)%c.length]++;let no=5019;return z.flatMap((k,i)=>Array.from({length:c[i]},()=>({bundleNumber:no++,size:k,units:even||HAND[no*7%HAND.length]})));};
  const rolls=n=>Array.from({length:n},(_,i)=>({rollCode:'DBFLC240-01-R'+String(i+1).padStart(2,'0'),useWeight:Math.round((18+i*37%9*1.3)*10)/10,unit:'kg'}));
  const page=async(n,x,o)=>{
    o=o||{};const b=spread(n,o.sizes,o.even),q={};b.forEach(v=>{q[v.size]=(q[v.size]||0)+v.units;});const t=sum(Object.values(q)),R=rolls(o.rolls||6),dye=!!(x&&x.work&&x.work.dye);
    const p=[FAB({fabricColor:x&&x.colour||'Deep Blue'}),gp('GP-411','Printing','Asghar Printing',t,{returnedQty:t}),gp('GP-412','Embroidery','Nisa Embroidery',t,{returnedQty:Math.floor(t/2)})].concat(dye?[gp('GP-413','Garment dye','Febknit',t)]:[]);
    return fin(Object.assign({jobs:two,fabric:'Fleece 240gsm',colour:'Deep Blue',sizes:q,qty:t,cutQty:q,avgPerUnit:'420g',totalWeight:Math.round(sum(R.map(y=>y.useWeight))*10)/10,fabricConsumed:null,notes:'Use the wide neck label.',cutEntry:Object.assign(PO366().cutEntry,{rolls:R})},x||{}),b,{passes:o.passes||p});};
  const draw=async(final,name)=>{
    const n=r.run('__rd.length'),data={id:'PO-366',documentNumber:'PO-366',final:Object.assign({},final,{barcode:bars})};if(PHOTO)data.__productImg={dataUrl:PHOTO,fmt:'JPEG',w:Number(process.env.PO_F2_W)||1535,h:Number(process.env.PO_F2_H)||2048};
    await r.run('window.printDocument('+J({type:'po',filename:name+'.pdf',deliver:'blob',data})+')');
    const p=r.run('__rd['+n+']');if(out&&name)fs.writeFileSync(path.join(out,'final-po-'+name+'.pdf'),Buffer.from(p.output('arraybuffer')));
    return{pages:p.getNumberOfPages(),t:p.__t.filter(x=>x.t.trim()),k:p.__k,ranges:p.__t.some(x=>/^\d+ to \d+$/.test(x.t))};};
  const box=x=>{const x0=x.align==='right'?x.x-x.w:x.align==='center'?x.x-x.w/2:x.x;return{x0,x1:x0+x.w,y0:x.y-x.size*0.7,y1:x.y+x.size*0.05,t:x.t};};
  const check=(name,p,final)=>{
    const b=p.t.map(box),hit=[];
    b.forEach((a,i)=>b.slice(i+1).forEach(c=>{if(a.x0<c.x1-0.5&&c.x0<a.x1-0.5&&a.y0<c.y1-0.3&&c.y0<a.y1-0.3)hit.push(a.t+' | '+c.t);}));
    p.k.forEach((a,i)=>{p.k.slice(i+1).forEach(c=>{if(a.x<c.x+c.w&&c.x<a.x+a.w&&a.y<c.y+c.h&&c.y<a.y+a.h)hit.push('ticket on ticket');});
      b.forEach(c=>{const over=c.x0<a.x+a.w&&a.x<c.x1&&c.y0<a.y+a.h&&a.y<c.y1,inside=c.x0>=a.x+1&&c.x1<=a.x+a.w-1&&c.y0>=a.y+1&&c.y1<=a.y+a.h-1;if(over&&!inside)hit.push('ticket edge: '+c.t);});});
    s.eq(name+': one page',p.pages,1);
    s.eq(name+': every word inside the margins',J(b.filter(x=>x.x0<35.5||x.x1>560||x.y1>830).map(x=>x.t)),'[]');
    s.eq(name+': nothing on top of anything',J(hit.slice(0,5)),'[]');
    const all=p.t.map(x=>x.t);
    s.eq(name+': no bundle is lost',(final.bundles||[]).filter(z=>!all.includes(String(z.no))&&!all.some(x=>{const m=/^(\d+) to (\d+)$/.exec(x);return m&&z.no>=+m[1]&&z.no<=+m[2];})).length,0);
    s.ok(name+': no ticket number under 12 pt',p.t.filter(x=>x.align==='center'&&final.bundles.some(z=>String(z.no)===x.t)).every(x=>x.size>=12));
  };
  const long='Keep the neck rib one size smaller than the marker and check the first ten pieces. '.repeat(9);
  /* the largest number of bundles that still gets a ticket each */
  const limit=async(x,o)=>{let lo=20,hi=260;while(hi-lo>1){const m=(lo+hi)>>1;if((await draw(await page(m,x,o),'')).ranges)hi=m;else lo=m;}return lo;};
  const USUAL=await limit(),ROLLS20=await limit(null,{rolls:20}),WORST=await limit(Object.assign({},DYE,{jobs:two,notes:long,fabric2:{type:'Rib 1x1 240gsm',colour:'Navy'}}),{rolls:20});
  if(out)console.log('LIMITS',{USUAL,ROLLS20,WORST});
  s.eq('how many bundles get a ticket each: usual page, 20 rolls, 20 rolls with garment dye and a long note',J([USUAL,ROLLS20,WORST]),J([134,92,92]));
  const cases=[['few-4',await page(4,{},{rolls:2,sizes:['S','M','L']})],['normal-25',await page(25)],['40-largest-order',await page(40)],['very-many-80',await page(80)],['limit-'+USUAL,await page(USUAL)],['past-limit-'+(USUAL+1),await page(USUAL+1),1],['past-limit-even',await page(USUAL+1,null,{even:14}),1],
    ['on-hold-urgent-sample',Object.assign(await page(25,{poType:'sample',priority:'urgent'}),{hold:true,notes:'On hold: waiting for trims'})],['pieces-not-recorded',await fin({colour:'Deep Blue'},BUNDLES366.map(b=>({poId:b.poId,bundleNumber:b.bundleNumber,size:b.size})),{passes:[FAB()]})],['300-bundles',await page(300),1],
    ['20-rolls-60',await page(60,null,{rolls:20})],['garment-dye-2-jobs',await page(25,Object.assign({},DYE,{jobs:two}))],['long-note-60',await page(60,{notes:long})],['one-size-130',await page(130,null,{sizes:['M'],rolls:3})],['one-size-20',await page(20,null,{sizes:['M'],rolls:3})],
    ['wrong-fabric-size-not-cut',await fin(Object.assign({},DYE,{priority:'urgent',poType:'sample',sizes:{S:30,M:20,L:45},qty:95,cutQty:{S:34,M:15}}),BUNDLES366.slice(0,3),{passes:[FAB({fabricType:'French Terry',fabricGsm:320})]})],
    ['no-outside-work',await fin({colour:'Deep Blue'},null,{passes:[FAB()]})],
    ['worst-'+WORST,await page(WORST,Object.assign({},DYE,{jobs:two,notes:long,priority:'urgent',fabric2:{type:'Rib 1x1 240gsm',colour:'Navy'},name:'OVERSIZED ACID WASH HEAVYWEIGHT GRAPHIC TEE | VINTAGE FADED BLACK | LIMITED WINTER DROP'}),{rolls:20})]];
  /* what a range says is counted again from the bundles in it */
  const truth=(p,final)=>p.t.map((x,i)=>{const m=/^(\d+) to (\d+)$/.exec(x.t);if(!m)return'';
    const l=final.bundles.filter(b=>b.no>=+m[1]&&b.no<=+m[2]),even=l.every(b=>b.units===l[0].units),want=l.length+' bundles, '+(even?l[0].units+' each':sum(l.map(b=>b.units))+' pieces');
    return new Set(l.map(b=>b.size)).size===1&&p.t.slice(i+1,i+4).some(y=>y.t.endsWith(want))?'':x.t+' is not '+want;}).filter(Boolean);
  for(const [name,final,ranges] of cases){const p=await draw(final,name);check(name,p,final);if(ranges)s.eq(name+': every range says how many bundles and pieces are really in it',J(truth(p,final)),'[]');s.eq(name+(ranges?': bundles in a row are written as one':': a ticket for each bundle'),J([p.ranges,!!ranges||p.k.length===final.bundles.length]),J([!!ranges,true]));if(out)console.log(name,[...new Set(p.t.filter(x=>x.align==='center'&&final.bundles.some(z=>String(z.no)===x.t)).map(x=>x.size))].join(),p.k.length);}
  const said=async n=>(await draw(cases.find(c=>c[0]===n)[1],'')).t.map(x=>x.t);
  const EV=await said('past-limit-even'),UN=await said('past-limit-'+(USUAL+1)),HO=await said('on-hold-urgent-sample'),NR=await said('pieces-not-recorded');
  s.ok('equal bundles in a row: "14 each"; uneven ones: their pieces together, never "each"',EV.some(x=>/bundles, 14 each$/.test(x))&&!UN.some(x=>/each$/.test(x))&&UN.some(x=>/\d+ bundles, \d+ pieces$/.test(x)),J(UN.slice(-40)));
  s.ok('the band says the hold, the notes why',HO.includes('URGENT SAMPLE, ON HOLD')&&HO.some(x=>/On hold: waiting for trims/.test(x)),J(HO.slice(0,4)));
  s.ok('pieces that are not recorded: the numbers alone',NR.includes('329')&&!NR.some(x=>/\bpcs\b|null|NaN/.test(x)),J(NR));
  // 200 bundles that can not be joined: still one page, and what is left out is counted
  const odd=await page(200,null,{rolls:30});odd.bundles.forEach(b=>{b.no=b.no*2-5000;});const op=await draw(odd,'nothing-to-join');
  const rest=op.t.map(x=>/^and (\d+) more bundles are in the app$/.exec(x.t)).find(Boolean);
  s.ok('200 bundles that can not be joined: one page, the rest is counted',op.pages===1&&rest&&op.k.length+Number(rest[1])===200,J([op.pages,op.k.length,rest&&rest[0]]));
  s.eq('thirty rolls: the ones left out are counted too',op.t.filter(x=>/^and \d+ more in the app$/.test(x.t)).length,1);
  // "Print all in one PDF" (window.printPapers) draws the same page: twice the same PO is two pages, word for word and ticket for ticket
  const n0=r.run('__rd.length');
  r.ctx.__pp={type:'po',data:{id:'PO-366',documentNumber:'PO-366',final:Object.assign({},cases[1][1],{barcode:bars})}};
  r.run("URL.createObjectURL=()=>'blob:x';document.createElement=()=>({click(){},remove(){}});document.body=document.body||{};document.body.appendChild=()=>{};");
  const made=await r.run("window.printPapers({filename:'x.pdf',items:async()=>[__pp,{type:'po',data:Object.assign({},__pp.data)}]})"),pp=r.run('__rd['+n0+']'),alone=await draw(cases[1][1],''),half=pp.__k.length/2;
  s.eq('Print all in one PDF: one page for each PO',J([made,pp.internal.getNumberOfPages()]),J([true,2]));
  s.eq('Print all in one PDF: the same tickets as its own print',J([pp.__k.slice(0,half),pp.__k.slice(half)]),J([alone.k,alone.k]));
  return s;
};
