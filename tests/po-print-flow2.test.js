/* ─────────────────────────────────────────────────────────────────────────
   The final sheet of a LIVE new-style (flow:2) PO: js/po-print.js poPrintFinal builds the words, js/print-engine.js _renderPoFinal draws them.
   Held, through the real print path (generatePOPdf -> poPrintRun): every ordered or cut size with both numbers, also a size cut 0; the bundles once; every gate
   pass of every outside job; the dye line; the fabric that is not the PO's; the PO barcode; one page, a second only for very many bundles, everything inside the margins.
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
  ['setFillColor','addFileToVFS','addFont','roundedRect'].forEach(k=>{d[k]=function(){return d;};});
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
  s.eq('each size once: ordered, cut, its bundles',J(F.sizes).replace(/\u00a0/g,' '),J([{k:'S',ordered:30,cut:34,bundles:'329: 15,  330: 19'},{k:'M',ordered:20,cut:15,bundles:'331: 15'},{k:'L',ordered:20,cut:19,bundles:'332: 19'}]));
  s.eq('totals, and how far the cut is from the order',J([F.ordered,F.cut,F.bundleNote]),J([70,68,'4 bundles. 2 pieces less than ordered']));
  s.eq('every gate pass of every job; a removed one is not there',J(F.jobs),J([['Printing','Asghar Printing','GP-411','68 pieces, 16/12/2026','All 68 back'],
    ['Embroidery','Nisa Embroidery','GP-412','50 pieces, 16/12/2026','Closed short, 49 of 50 (1 damaged)'],['','Nisa Embroidery','GP-413','18 pieces, 16/12/2026','5 of 18 back, due 23/12'],['Sublimation','Aqib Sublimation','Not made yet','','']]));
  s.eq('the fabric used: weight, rolls, for one piece, its gate pass',F.fabricLines[0],'Fabric used: 61.7 kg from 2 rolls, 907g for one piece. Gate pass: GP-410. Fleece 240gsm Deep Blue.');
  s.eq('the rolls',F.fabricLines[1].replace(/\u00a0/g,' '),'Rolls: DBFLC240-01-R03 (31.2), DBFLC240-01-R04 (30.5)');
  s.eq('colour, who cut, when',J(F.facts.slice(2)),J([['Fabric colour','Deep Blue'],['Cut by','Hassan'],['Cut on','16/12/2026']]));
  s.eq('the same fabric is no warning',F.odd,'');
  s.ok('no dye row without garment dye, no cut days when it was one',!J(F.jobs).includes('dye')&&F.days==='');
  s.eq('a cut of two days: one short line',(await fin({cutEntry:{rolls:[],days:[{at:Date.UTC(2026,11,15,7),by:'uzaib',sizes:{S:20,M:15}},{at:Date.UTC(2026,11,16,7),by:'uzaib',sizes:{S:14,L:19}}]}})).days,'Cut on 15/12: 35, 16/12: 33');
  s.eq('an ordered size that was not cut stays, with 0',J((await fin({sizes:{S:30,M:20,L:45}, cutQty:{S:34,M:15}},BUNDLES366.slice(0,3))).sizes[2]),J({k:'L',ordered:45,cut:0,bundles:'No bundles recorded'}));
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
  s.eq('bundles that could not be read: said, the cut stays',J([N.data.final.sizes[0],N.data.final.bundleNote]),J([{k:'S',ordered:30,cut:34,bundles:'Bundles unavailable'},'Bundles unavailable. 2 pieces less than ordered']));
  const M=await fin({cutMaster:'',cutDate:'',cutAt:'not a date',cutEntry:{rolls:[]},fabricConsumed:null,totalWeight:'',avgPerUnit:''});
  s.eq('missing values are said, never invented',J([M.fabricLines,M.facts.slice(3)]),J([['Fabric used: not recorded. Gate pass: none.'],[['Cut by',null],['Cut on','']]]));
  s.eq('an old-style PO has no final sheet',(await capture(PO366({flow:undefined}),BUNDLES366)).data.final,undefined);

  s.section('drawn');
  const g=loadApp({files:['js/gp-extras.js'],currentPage:'x'});g.run(read('assets/vendor/jsbarcode-3.11.6.all.min.js'));g.run('globalThis.JsBarcode=globalThis.JsBarcode||window.JsBarcode');
  const bars=JSON.parse(g.run("JSON.stringify(gpxBarcodeBars('PO-366'))"));
  const d=await printPO(e,{id:'PO-366',final:Object.assign({},F,{barcode:bars})}),t=d.log.text.map(x=>x.t);
  s.ok('the old page is gone: no station forms, no pen dates',!t.some(x=>/START DATE|Signature|STITCHING|WASHING|Pattern/i.test(x)));
  s.ok('size, ordered, cut and bundles stand in one row',(r=>r&&['30','34','329:\u00a015,  330:\u00a019'].every(v=>d.log.text.some(x=>x.t===v&&Math.abs(x.y-r.y)<2)))(d.log.text.find(x=>x.t==='S')));
  s.ok('no word without a value, and who printed it once',!t.some(x=>/undefined|null|NaN/.test(x))&&t.filter(x=>/printed /i.test(x)).length===1,J(t));
  s.eq('a bundle is printed once',t.filter(x=>/329:\u00a015/.test(x)).length,1);
  const code=d.log.rect.filter(r=>r.h===38&&r.st==='F');
  s.eq('every bar is drawn once, on page 1',J([code.length,code.every(r=>r.page===1)]),J([bars.join('').split(/0+/).filter(Boolean).length,true]));
  s.eq('the barcode is the same call as the draft sheet',[/bars:_bscBars\(po\.id\)/.test(read('js/po-new.js')),/bars: _bscBars\(po\.id\)/.test(read('js/po-print.js'))].join(),'true,true');

  s.section('the real jsPDF with the real fonts: pages and margins');
  const A0=x=>Buffer.from(x,'base64').toString('binary'),B0=x=>Buffer.from(x,'binary').toString('base64');
  const r=loadApp({files:['js/print-engine.js'],currentPage:'dashboard',globals:{console:{log(){},info(){},error(){},warn(){}},URL:{createObjectURL(){throw new TypeError('x');},revokeObjectURL(){}},atob:A0,btoa:B0,Blob,fetch:async u=>{const b=fs.readFileSync(path.join(ROOT,u));return{ok:true,status:200,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.length)};}}});
  r.ctx.window.atob=A0;r.ctx.window.btoa=B0;r.ctx.window.Blob=Blob;
  r.run(read('assets/vendor/jspdf-2.5.1.umd.min.js'));
  r.run("window.jspdf=window.jspdf||{jsPDF:(window.jsPDF||(typeof jspdf!=='undefined'&&jspdf.jsPDF))};");
  r.run(`(function(){const Real=window.jspdf.jsPDF;window.__rd=[];__rd=window.__rd;window.jspdf={jsPDF:function(o){const d=new Real(o);d.__t=[];const t=d.text.bind(d);d.text=function(s,x,y,op){(Array.isArray(s)?s:[s]).forEach(v=>d.__t.push({t:String(v),x,y,w:d.getTextWidth(String(v)),align:op&&op.align||'left'}));return t(s,x,y,op);};window.__rd.push(d);return d;}};
    window.open=u=>{if(u)return null;return {closed:false,location:null,document:{open(){},write(){},close(){}},close(){}};};})();`);
  const out=process.env.PO_F2_OUT||'',PHOTO=process.env.PO_F2_PHOTO?'data:image/jpeg;base64,'+fs.readFileSync(process.env.PO_F2_PHOTO).toString('base64'):'';
  const six={XS:25,S:20,M:21,L:22,XL:23,'2XL':24},many=n=>Object.keys(six).flatMap((k,z)=>Array.from({length:n},(_,i)=>({bundleNumber:3000+z*n+i,size:k,units:10})));
  const three=[FAB(),gp('GP-411','Printing','Asghar Printing',135,{returnedQty:135,expectReturn:false}),gp('GP-412','Embroidery','Nisa Embroidery',134,{returnedQty:99}),gp('GP-413','Sublimation','A long vendor name that does not fit',30,{})];
  const rolls=Array.from({length:14},(_,i)=>({rollCode:'DBFLC240-01-R'+String(i+1).padStart(2,'0'),useWeight:10,unit:'kg'})),long='Keep the neck rib one size smaller than the marker and check the first ten pieces. '.repeat(9);
  const cases=[['normal',F,1],['zero-cut-size',await fin({jobs:[J3[2]],colour:'Deep Blue',sizes:{S:30,M:20,L:45},qty:95,cutQty:{S:34,M:15},notes:'Use the wide neck label.'},BUNDLES366.slice(0,3),{passes:[FAB(),gp('GP-1286','Sublimation','Aqib Sublimation',49)]}),1],
    ['garment-dye-other-fabric',D,1],['worst-usual',await fin(Object.assign({},DYE,{jobs:J3,priority:'urgent',poType:'sample',sizes:six,qty:135,cutQty:six,notes:long,fabric2:{type:'Rib 1x1 240gsm',colour:'Navy'},cutEntry:Object.assign(PO366().cutEntry,{rolls}),name:'OVERSIZED ACID WASH HEAVYWEIGHT GRAPHIC TEE | VINTAGE FADED BLACK | LIMITED WINTER DROP'}),many(3),{passes:three}),1],
    ['no-outside-work',await fin({colour:'Deep Blue'},null,{passes:[FAB()]}),1],['many-bundles',await fin({jobs:J3,sizes:six,qty:3600,cutQty:Object.fromEntries(Object.keys(six).map(k=>[k,600]))},many(60),{passes:three}),2]];
  for(const [name,final,pages] of cases){
    const n=r.run('__rd.length'),data={id:'PO-366',documentNumber:'PO-366',final:Object.assign({},final,{barcode:bars})};if(PHOTO)data.__productImg={dataUrl:PHOTO,fmt:'JPEG',w:1535,h:2048};
    await r.run('window.printDocument('+J({type:'po',filename:name+'.pdf',deliver:'blob',data})+')');
    const p=r.run('__rd['+n+']'),bad=p.__t.filter(x=>{const x0=x.align==='right'?x.x-x.w:x.align==='center'?x.x-x.w/2:x.x;return x0<35.5||x0+x.w>560||x.y>830;}).map(x=>x.t);
    if(out)fs.writeFileSync(path.join(out,'final-po-'+name+'.pdf'),Buffer.from(p.output('arraybuffer')));
    s.eq(name+': '+pages+(pages===1?' page':' pages'),p.getNumberOfPages(),pages);
    s.eq(name+': every word inside the margins',J(bad),'[]');
    const all=p.__t.map(x=>x.t).join(' ');s.ok(name+': no bundle is lost',final.sizes.every(z=>!z.cut||z.bundles.split(',  ').every(b=>all.includes(b))));
  }
  return s;
};
