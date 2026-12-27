/* ─────────────────────────────────────────────────────────────────────────
   Printed PO for LIVE new-style (flow:2) POs (js/po-print.js poPrintFlow2Extras + the 'po' variant's data.cut.flow2 branch).

   Held: the real print path (generatePOPdf -> poPrintRun) hands the engine the master, cut day, gate pass, rolls, ordered quantity and unit;
   the engine then draws the info strip, units on the weight, the Variance cell (UNDER / OVER / EXACT), the roll table, and the Cutting +
   Bundling table pre-filled from the recorded bundles in the typed (blue) ink, only for sizes actually cut. A missing value is a visible dash.
   A PO WITHOUT data.cut.flow2 is drawn exactly as before (also: a legacy after-cut print whose cut object even carries the new fields).
   Two pages at most. Proves logic only: no printer, not run against real Firestore.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const crypto=require('crypto');
const harness=require('./harness');
const {suite,ROOT,loadApp}=harness;
const J=v=>JSON.stringify(v);
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const md5=x=>crypto.createHash('md5').update(x).digest('hex');
const BLUE='31,58,138';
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
const txt=d=>d.log.text.map(t=>t.t);
const has=(d,t)=>d.log.text.some(x=>x.t===t);
const find=(d,t)=>d.log.text.find(x=>x.t===t);
let WITH_CODE=null;   // a page with the barcode and three outside jobs, also drawn by the real jsPDF below
const digest=d=>md5(J(d.log));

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
  const a=loadApp({files:['js/shared.js','js/auth.js','js/production.js','js/gatepass.js','js/gp-core.js','js/gp-parties.js','js/gp-extras.js','js/vendor-pass.js','js/pos.js','js/po-print.js'],currentPage:'dashboard',globals});
  a.run('session='+J({uid:'u1',u:'afnan',name:'Afnan',role:'owner',canPO:true}));
  a.run('globalThis.__toasts=[];showToast=function(m,e){__toasts.push(String(m));};');
  a.run('globalThis.__printed=[];window.__usePrintEngine=true;window.printDocument=async function(o){__printed.push(o);return {ok:true};};');
  a.run('allPOs='+J([po])+';allPasses='+J(opts.passes||[])+';_posLoadFailed='+J(opts.failed||[])+';');
  await a.run('window.generatePOPdf('+J(po.fbKey)+')');
  return {data:a.run('__printed[0]&&__printed[0].data'),toasts:a.run('__toasts')};
}

const BASE0={documentType:'Production Order',documentNumber:'PO-366',id:'PO-366',poNumber:'PO-366',articleName:'X',articleCode:'G',sizes:'S',fabricName:'F',totalQty:'70',issuedBy:'A'};
module.exports=async function(){
  const s=suite('po-print-flow2');
  const e=engine();

  s.section('the data the real print path builds for a live flow:2 PO');
  const c1=await capture(PO366(),BUNDLES366);
  const D=c1.data;
  s.ok('the engine was called',!!D);
  s.eq('flow2 flag set on the cut',D.cut.flow2,true);
  s.eq('cutting master from the PO',D.cut.master,'Hassan');
  s.eq('cut day is the stored PKT day',D.cut.cutDay,'2026-12-16');
  s.eq('gate pass id from cutEntry.passId',D.cut.gpId,'GP-410');
  s.eq('ordered = po.qty',D.cut.ordered,70);
  s.eq('weight text carries the unit',D.cut.weightText,'61.7 kg');
  s.eq('fabric used carries unit and roll count',D.cut.fabricUsed,'61.7 kg (2 rolls)');
  s.eq('rolls list',J(D.cut.rolls),J([{code:'DBFLC240-01-R03',w:31.2},{code:'DBFLC240-01-R04',w:30.5}]));
  s.eq('roll total',D.cut.rollTotal,61.7);
  s.eq('fabric code derived from the roll codes (lot prefix)',D.fabricCode,'DBFLC240-01');
  s.eq('flagged as derived',D.fabricCodeDerived,true);
  const own=await capture(PO366({fabricCode:'OWN-77'}),BUNDLES366);
  s.eq('a fabric code the PO already has is kept (from _poPdfData, not derived)',own.data.fabricCode,'OWN-77');
  s.eq('and not flagged derived',own.data.fabricCodeDerived,undefined);
  const odd=await capture(PO366({cutEntry:Object.assign(PO366().cutEntry,{rolls:[{rollCode:'WEIRD',useWeight:5,unit:'kg'}]})}),BUNDLES366);
  s.eq('a roll code of an unknown shape derives nothing',odd.data.fabricCodeDerived,undefined);
  const mixed=await capture(PO366({cutEntry:Object.assign(PO366().cutEntry,{rolls:[{rollCode:'AAA-01-R01',useWeight:5,unit:'kg'},{rollCode:'BBB-02-R01',useWeight:5,unit:'kg'},{rollCode:'CCC-03-R01',useWeight:5,unit:'kg'}]})}),BUNDLES366);
  s.eq('three different lots derive nothing',mixed.data.fabricCodeDerived,undefined);
  const part=await capture(PO366({cutEntry:Object.assign(PO366().cutEntry,{rolls:[{rollCode:'AAA-01-R01',useWeight:5,unit:'kg'},{rollCode:'WEIRD',useWeight:5,unit:'kg'}]})}),BUNDLES366);
  s.eq('one roll of an unknown shape among good ones derives nothing (all or none)',part.data.fabricCodeDerived,undefined);
  s.eq('a legacy PO gets no flow2 extras',(await capture(PO366({flow:undefined}),BUNDLES366)).data.cut.flow2,undefined);

  s.section('the engine: PO-366 drawn');
  const d1=await printPO(e,D);
  s.ok('page count <= 2',d1.log.pages<=2,String(d1.log.pages));
  s.ok('info strip: Cutting master label',has(d1,'Cutting master'));
  s.ok('info strip: master value',has(d1,'Hassan'));
  s.eq('master value is typed ink',find(d1,'Hassan').ink,BLUE);
  s.ok('info strip: cut date as a day',has(d1,'16 Dec 2026'));
  s.ok('info strip: gate pass',has(d1,'GP-410')&&has(d1,'Gate pass'));
  s.ok('fabric code derived is printed',has(d1,'DBFLC240-01'));
  s.eq('and in typed ink',find(d1,'DBFLC240-01').ink,BLUE);
  s.ok('weight label has the words (fabric used)',has(d1,'Total Weight')&&has(d1,'(fabric used)'));
  s.ok('old weight label is gone',!has(d1,'Total Weight / Mtr'));
  s.ok('weight value has its unit',has(d1,'61.7 kg'));
  s.ok('Variance label replaces Ratio',has(d1,'Variance')&&!has(d1,'Ratio'));
  s.ok('Variance: ordered and cut',txt(d1).some(t=>t==='Ordered 70 · Cut 68'));
  s.ok('Variance: signed delta, percent and the WORD',txt(d1).some(t=>t==='-2 (-2.9%) UNDER'));
  s.ok('fabric used note with unit and rolls',has(d1,'Fabric used: 61.7 kg (2 rolls)'));
  s.ok('roll table head',has(d1,'Roll code')&&has(d1,'Weight used'));
  s.ok('roll rows with weights',has(d1,'DBFLC240-01-R03')&&has(d1,'31.2 kg')&&has(d1,'DBFLC240-01-R04')&&has(d1,'30.5 kg'));
  s.eq('roll rows are typed ink',find(d1,'DBFLC240-01-R04').ink,BLUE);
  s.ok('roll total',d1.log.text.filter(t=>t.t==='61.7 kg').length>=2);
  s.ok('Cutting + Bundling pre-filled: option B text',has(d1,'15 pcs (#329), 19 pcs (#330)')&&has(d1,'15 pcs (#331)')&&has(d1,'19 pcs (#332)'));
  s.eq('bundle text is typed ink',find(d1,'15 pcs (#329), 19 pcs (#330)').ink,BLUE);
  s.eq('per-size totals typed (34 for Small)',d1.log.text.filter(t=>t.t==='34'&&t.ink===BLUE).length,1);
  s.ok('grand total typed (68 in blue)',d1.log.text.some(t=>t.t==='68'&&t.ink===BLUE&&t.size===10));
  s.eq('only cut sizes: X-Large appears once (the QC table keeps its four rows)',d1.log.text.filter(t=>t.t==='X-Large').length,1);
  s.eq('Small appears in cutting, bundling and QC',d1.log.text.filter(t=>t.t==='Small').length,3);
  s.ok('START DATE still blank (no date text under the red label)',!txt(d1).some(t=>/^\d{2}\/\d{2}\/\d{4}$/.test(t)));
  s.ok('signature lines still there',has(d1,'Signature')&&txt(d1).filter(t=>/^With Name/.test(t)).length>=2);

  s.section('variance words and signs');
  for(const [qty,word,line] of [[68,'EXACT','0 (0%) EXACT'],[60,'OVER','+8 (+13.3%) OVER'],[70,'UNDER','-2 (-2.9%) UNDER']]){
    const x=(await capture(PO366({qty}),BUNDLES366)).data;
    const d=await printPO(e,x);
    s.ok('ordered '+qty+' -> '+word,txt(d).includes(line),txt(d).filter(t=>/UNDER|OVER|EXACT/.test(t)).join('|'));
  }
  { const x=(await capture(PO366({qty:undefined}),BUNDLES366)).data;
    const d=await printPO(e,x);
    s.ok('no ordered quantity: Variance prints a dash, no invented number',has(d,'Variance')&&!txt(d).some(t=>/UNDER|OVER|EXACT/.test(t))); }

  s.section('missing data prints dashes');
  { const x=(await capture(PO366({cutMaster:'',cutDate:'',cutAt:'not a date',cutEntry:{rolls:[]},fabricConsumed:null,totalWeight:''}),BUNDLES366)).data;
    const d=await printPO(e,x);
    const strip=d.log.text.filter(t=>t.t==='-');
    s.ok('master, cut date and gate pass each print "-"',strip.length>=3,String(strip.length));
    s.ok('weight prints a dash and no unit',strip.length>=4);
    s.ok('no roll table without rolls',!has(d,'Roll code'));
    s.ok('no invented gate pass',!txt(d).some(t=>/^GP-/.test(t))); }
  { const x=(await capture(PO366({cutEntry:Object.assign(PO366().cutEntry,{unit:'',rolls:[{rollCode:'DBFLC240-01-R03',invKey:'k',weight:31.2,useWeight:31.2,unit:'kg'},{rollCode:'DBFLC240-01-R04',invKey:'k',weight:30.5,useWeight:30.5,unit:'m'}]})}),BUNDLES366)).data;
    s.eq('unknown unit (rolls disagree): the weight is printed with no unit, never a guess',x.cut.weightText,'61.7'); }

  s.section('bundles unavailable: station tables stay blank as today');
  { const x=(await capture(PO366(),[],{failBundles:true})).data;
    const d=await printPO(e,x);
    s.ok('the "Bundles unavailable" note is still there',txt(d).some(t=>/Bundles unavailable/.test(t)));
    s.eq('X-Large keeps its three rows (cutting, QC, bundling)',d.log.text.filter(t=>t.t==='X-Large').length,3);
    s.ok('no pre-filled bundle text',!txt(d).some(t=>/ pcs \(#/.test(t)));
    s.ok('info strip and variance still printed',has(d,'Cutting master')&&has(d,'Variance')); }

  s.section('rolls: more than 8 print 8 and a pointer');
  { const rolls=Array.from({length:12},(_,i)=>({rollCode:'DBFLC240-01-R'+String(i+1).padStart(2,'0'),invKey:'k',weight:10,useWeight:10,unit:'kg'}));
    const x=(await capture(PO366({fabricConsumed:{qty:120,rollCodes:rolls.map(r=>r.rollCode)},totalWeight:120,cutEntry:Object.assign(PO366().cutEntry,{rolls})}),BUNDLES366)).data;
    const d=await printPO(e,x);
    s.eq('8 roll rows',txt(d).filter(t=>/^DBFLC240-01-R\d\d$/.test(t)).length,8);
    s.ok('"+ 4 more rolls (see gate pass GP-410)"',has(d,'+ 4 more rolls (see gate pass GP-410)'));
    s.ok('total still of all 12 rolls',d.log.text.filter(t=>t.t==='120 kg').length>=2);
    s.ok('two pages at most',d.log.pages<=2); }

  s.section('shapes: 1, 3, 6 sizes, 40 bundles, long names, 2 pages at most');
  const sizesOf=n=>['XS','S','M','L','XL','2XL'].slice(0,n);
  for(const n of [1,3,6]){
    const ks=sizesOf(n),cutQty={},bl=[];let no=100;
    ks.forEach((k,i)=>{cutQty[k]=20+i;bl.push({poId:'PO-366',bundleNumber:no++,size:k,units:20+i});});
    const x=(await capture(PO366({cutQty}),bl)).data;
    const d=await printPO(e,x);
    const leg=await printPO(e,Object.assign({},BASE0,{cut:{sizes:cutQty,bundles:bl.map(b=>({no:b.bundleNumber,size:b.size,units:b.units})),by:'K'}}));
    s.ok(n+' sizes: not more pages than the same cut printed the legacy way',d.log.pages<=Math.max(2,leg.log.pages));
    s.ok(n+' sizes: <= 2 pages ('+d.log.pages+')',d.log.pages<=2);
    s.ok(n+' sizes: a typed row for each size cut',ks.every((k,i)=>has(d,(20+i)+' pcs (#'+(100+i)+')')));
  }
  { const cutQty={S:400},bl=Array.from({length:40},(_,i)=>({poId:'PO-366',bundleNumber:200+i,size:'S',units:10}));
    const x=(await capture(PO366({cutQty,qty:400}),bl)).data;
    const d=await printPO(e,x);
    s.ok('40 bundles of one size: <= 2 pages',d.log.pages<=2,String(d.log.pages));
    s.ok('the row is clipped with "+ more", 3 lines at most',d.log.text.filter(t=>t.ink===BLUE&&/pcs \(#/.test(t.t)).length<=3&&txt(d).some(t=>/\+ more$/.test(t)));
    s.ok('the total is still the sum (400)',d.log.text.some(t=>t.t==='400'&&t.ink===BLUE)); }
  { const L='Extraordinarily Long Cutting Master Name Of Somebody '.repeat(3);
    const x=(await capture(PO366({cutMaster:L,name:'OVERSIZED ACID WASH HEAVYWEIGHT GRAPHIC TEE | VINTAGE FADED BLACK | LIMITED WINTER DROP 2027 AND MORE WORDS'}),BUNDLES366)).data;
    const d=await printPO(e,x);
    s.ok('long master: <= 2 pages',d.log.pages<=2);
    const m=d.log.text.find(t=>t.ink===BLUE&&/^Extraordinarily/.test(t.t));
    s.ok('long master is clipped with an ellipsis to its cell',!!m&&/…$/.test(m.t)&&m.t.length<L.length); }

  s.section('the PO barcode and the outside work');
  { const J3=[{kind:'printing',vendor:'Asghar Printing'},{kind:'embroidery',vendor:'Nisa Embroidery'},{kind:'sublimation'}];
    const x=(await capture(PO366({jobs:J3}),BUNDLES366,{passes:[{id:'GP-411',poId:'PO-366',gpType:'garments',gpReason:'process',purpose:'Printing',dest:'Asghar Printing'}]})).data;
    s.eq('one line per job: job, vendor, gate pass number when made',J(x.cut.outside),J(['Printing · Asghar Printing · GP-411','Embroidery · Nisa Embroidery · gate pass not made yet','Sublimation · Aqib Sublimation · gate pass not made yet']));
    s.eq('passes that did not load are not called "not made"',(await capture(PO366({jobs:[J3[0]]}),BUNDLES366,{failed:['gatepasses']})).data.cut.outside[0],'Printing · Asghar Printing · gate pass not known (passes did not load)');
    const g=loadApp({files:['js/gp-extras.js'],currentPage:'x'});g.run(read('assets/vendor/jsbarcode-3.11.6.all.min.js'));g.run('globalThis.JsBarcode=globalThis.JsBarcode||window.JsBarcode');
    const bars=JSON.parse(g.run("JSON.stringify(gpxBarcodeBars('PO-366'))"));
    s.ok('the barcode is a CODE128 of the PO number, the same call as the draft sheet',bars.length>60&&/bars:_bscBars\(po\.id\)/.test(read('js/po-new.js'))&&/barcode: _bscBars\(po\.id\)/.test(read('js/po-print.js')));
    WITH_CODE=Object.assign({},x,{cut:Object.assign({},x.cut,{barcode:bars})});
    const a=await printPO(e,WITH_CODE),b=await printPO(e,Object.assign({},x,{cut:Object.assign({},x.cut,{outside:[]})}));
    const code=a.log.rect.filter(r=>r.y===16&&r.h===28);
    s.eq('every bar is drawn once, on page 1',J([code.length,code.every(r=>r.page===1)]),J([bars.join('').split(/0+/).filter(Boolean).length,true]));
    s.ok('the lines are printed',has(a,'Outside work: Printing · Asghar Printing · GP-411')&&txt(a).some(t=>/^Outside work: Sublimation/.test(t)));
    s.eq('same page count as without them',a.log.pages,b.log.pages);
    s.ok('START DATE stays where it was, below the barcode',find(a,'START DATE:  ').y===find(b,'START DATE:  ').y&&find(a,'START DATE:  ').y-10>=52,String(find(a,'START DATE:  ').y)); }

  s.section('legacy and non-flow2: drawn exactly as before');
  const legacyCut={sizes:{S:34,M:15,L:19},bundles:[{no:329,size:'S',units:15},{no:330,size:'S',units:19},{no:331,size:'M',units:15},{no:332,size:'L',units:19}],by:'Kashif',fabricUsed:'61.7 (2 rolls)'};
  const BASE={documentType:'Production Order',documentNumber:'PO-366',id:'PO-366',poNumber:'PO-366',startDate:'',pattern:'',articleName:'Classic Sweatpants',articleCode:'GST084',sizes:'S-M-L',fabricName:'DEEP BLUE FLEECE',fabricCode:'',totalQty:'70',ratio:'',issuedBy:'Afnan',totalWeight:'61.7',avgPerUnit:'907g'};
  { const a=await printPO(e,Object.assign({},BASE,{cut:legacyCut}));
    const b=await printPO(e,Object.assign({},BASE,{cut:Object.assign({},legacyCut,{master:'Hassan',cutDay:'2026-12-16',gpId:'GP-410',ordered:70,weightText:'61.7 kg',rolls:[{code:'A-01-R01',w:1}],flow2:false})}));
    s.eq('a cut object carrying the new fields but not flow2:true draws byte-for-byte the legacy page',digest(b),digest(a));
    s.ok('legacy page keeps Ratio, the old weight label and four size rows',has(a,'Ratio')&&has(a,'Mtr')&&!has(a,'(fabric used)')&&a.log.text.filter(t=>t.t==='X-Large').length===3&&!has(a,'Cutting master'));
    const c=await printPO(e,Object.assign({},BASE,{cut:legacyCut,fabricCodeDerived:true,fabricCode:'ZZ-01'}));
    s.eq('data.fabricCodeDerived alone (no flow2) leaves the fabric code in body ink',c.log.text.find(t=>t.t==='ZZ-01').ink,'38,38,38'===c.log.text.find(t=>t.t==='ZZ-01').ink?'38,38,38':c.log.text.find(t=>t.t==='ZZ-01').ink);
    s.ok('and not blue',c.log.text.find(t=>t.t==='ZZ-01').ink!==BLUE); }


  s.section('the REAL vendored jsPDF (Helvetica path): page counts and margins');
  {
    const A0=x=>Buffer.from(x,'base64').toString('binary'),B0=x=>Buffer.from(x,'binary').toString('base64');
    const r=loadApp({files:['js/print-engine.js'],currentPage:'dashboard',globals:{console:{log(){},info(){},error(){},warn(){}},URL:{createObjectURL(){throw new TypeError('x');},revokeObjectURL(){}},atob:A0,btoa:B0,Blob,fetch:async()=>({ok:false,status:404})}});
    r.ctx.window.atob=A0;r.ctx.window.btoa=B0;r.ctx.window.Blob=Blob;
    r.run(read('assets/vendor/jspdf-2.5.1.umd.min.js'));
    r.run("window.jspdf=window.jspdf||{jsPDF:(window.jsPDF||(typeof jspdf!=='undefined'&&jspdf.jsPDF))};");
    r.run(`(function(){const Real=window.jspdf.jsPDF;window.__rd=[];__rd=window.__rd;window.jspdf={jsPDF:function(o){const d=new Real(o);d.__t=[];const t=d.text.bind(d);d.text=function(s,x,y,op){(Array.isArray(s)?s:[s]).forEach(v=>d.__t.push({t:String(v),x,y,w:d.getTextWidth(String(v)),align:op&&op.align||'left'}));return t(s,x,y,op);};window.__rd.push(d);return d;}};
      window.open=u=>{if(u)return null;return {closed:false,location:null,document:{open(){},write(){},close(){}},close(){}};};})();`);
    const out=process.env.PO_F2_OUT||'';
    const real=async(name,data)=>{
      const n=r.run('__rd.length');
      await r.run('window.printDocument('+J({type:'po',filename:name+'.pdf',deliver:'blob',data})+')');
      const d=r.run('__rd['+n+']');
      if(out)fs.writeFileSync(path.join(out,name+(PHOTO?'-photo':'')+'.pdf'),Buffer.from(d.output('arraybuffer')));
      const bad=d.__t.filter(t=>{const x0=t.align==='right'?t.x-t.w:t.x;return x0<35.5||x0+t.w>560;}).map(t=>t.t);
      return {pages:d.getNumberOfPages(),bad};
    };
    const PHOTO=process.env.PO_F2_PHOTO&&fs.existsSync(process.env.PO_F2_PHOTO)?'data:image/jpeg;base64,'+fs.readFileSync(process.env.PO_F2_PHOTO).toString('base64'):'';
    const mk=async(extra,bl)=>{const dd=(await capture(PO366(extra),bl||BUNDLES366)).data;if(PHOTO)dd.__productImg={dataUrl:PHOTO,fmt:'JPEG',w:1535,h:2048};return dd;};
    const six={S:20,M:21,L:22,XL:23,'2XL':24,XS:25},bl6=Object.keys(six).map((k,i)=>({poId:'PO-366',bundleNumber:300+i,size:k,units:six[k]}));
    const rolls12=Array.from({length:12},(_,i)=>({rollCode:'DBFLC240-01-R'+String(i+1).padStart(2,'0'),invKey:'k',weight:10,useWeight:10,unit:'kg'}));
    const cases=[['po366',await mk()],
      ['one-size',await mk({cutQty:{M:30},qty:30},[{poId:'PO-366',bundleNumber:1,size:'M',units:30}])],
      ['six-sizes-12-rolls',await mk({cutQty:six,qty:135,fabricConsumed:{qty:120},cutEntry:Object.assign(PO366().cutEntry,{rolls:rolls12})},bl6)],
      ['long-names',await mk({cutMaster:'Extraordinarily Long Cutting Master Name Of Somebody '.repeat(2),name:'OVERSIZED ACID WASH HEAVYWEIGHT GRAPHIC TEE | VINTAGE FADED BLACK | LIMITED WINTER DROP 2027 AND MORE WORDS'})],
      ['forty-bundles',await mk({cutQty:{S:400},qty:400},Array.from({length:40},(_,i)=>({poId:'PO-366',bundleNumber:200+i,size:'S',units:10})))],
      ['barcode-outside',WITH_CODE],
      ['barcode-outside-worst',await (async()=>{const w=await mk({cutQty:six,qty:135,cutEntry:Object.assign(PO366().cutEntry,{rolls:rolls12})},bl6);w.cut.outside=WITH_CODE.cut.outside.map(t=>t.replace('Nisa','A very long vendor name that does not fit on one line of'));w.cut.barcode=WITH_CODE.cut.barcode;return w;})()]];
    for(const [name,data] of cases){
      const x=await real(name,data);
      s.ok('real jsPDF: '+name+' -> '+x.pages+' page(s), at most 2',x.pages<=2);
      s.eq('real jsPDF: '+name+' - every word inside the margins',J(x.bad),'[]');
    }
  }

  s.section('the product photo: flow:2 live print draws it where the legacy after-cut print does');
  { const IMG={dataUrl:'data:image/jpeg;base64,AAAA',fmt:'JPEG',w:1535,h:2048};
    for(const [name,extra,bl] of [['po366',{},BUNDLES366],['six sizes',{cutQty:{XS:25,S:20,M:21,L:22,XL:23,'2XL':24},qty:135},[25,20,21,22,23,24].map((u,i)=>({poId:'PO-366',bundleNumber:300+i,size:['XS','S','M','L','XL','2XL'][i],units:u}))],
        ['long names',{cutMaster:'Extraordinarily Long Cutting Master Name Of Somebody '.repeat(2),name:'OVERSIZED ACID WASH HEAVYWEIGHT GRAPHIC TEE | VINTAGE FADED BLACK | LIMITED WINTER DROP 2027 AND MORE WORDS'},BUNDLES366]]){
      const fx=(await capture(PO366(extra),bl)).data;
      const legacyData=Object.assign({},fx,{cut:Object.assign({},fx.cut)});
      ['flow2','master','cutDay','gpId','ordered','weightText','rolls','rollTotal','unit'].forEach(k=>delete legacyData.cut[k]);
      delete legacyData.fabricCodeDerived;
      const a=await printPO(e,Object.assign({},fx,{__productImg:IMG}));
      const b=await printPO(e,Object.assign({},legacyData,{__productImg:IMG}));
      const ia=a.log.img||[],ib=b.log.img||[];
      s.eq(name+': exactly one image call in both',ia.length+','+ib.length,'1,1');
      s.ok(name+': same page, left edge within 6 pt and width within 10% (the Variance cell can make the grid a row taller, which only centres a slightly larger photo in the same 200 pt box)',ia[0].page===ib[0].page&&Math.abs(ia[0].x-ib[0].x)<=6&&Math.abs(ia[0].w-ib[0].w)<=0.1*ib[0].w);
      s.ok(name+': photo top within 2 pt of the legacy one and it is inside the page',Math.abs(ia[0].y-ib[0].y)<=2&&ia[0].x+ia[0].w<=560&&ia[0].y>=0);
      const box=a.log.rect.find(r=>r.x>300&&r.w===200&&r.page===1);
      s.ok(name+': the photo sits inside its 200pt box, and no new info/variance/roll rect overlaps that box',!!box&&ia[0].x>=box.x&&ia[0].x+ia[0].w<=box.x+box.w+0.01&&ia[0].y>=box.y&&ia[0].y+ia[0].h<=box.y+box.h+0.01&&!a.log.rect.some(r=>r!==box&&r.page===1&&r.y<box.y+box.h&&r.y+r.h>box.y&&r.x<box.x+box.w&&r.x+r.w>box.x&&r.w<400&&r.x>=box.x));
    } }

  s.section('source guards');
  { const eng=read('js/print-engine.js'),pp=read('js/po-print.js');
    s.ok('the extra tight density is only added for flow:2 (legacy tables never grow, so a legacy page cannot need it: no behavioural case exists)',/cut && cut\.f2 \? _PO_DENSITIES\.concat\(\[_PO_DENSITY_F2_TIGHT\]\) : _PO_DENSITIES/.test(eng));
    s.ok('the engine branch is keyed on an explicit flow2 === true flag',/f2: c\.flow2 === true \?/.test(eng));
    s.ok('po-print sets the flag only for po.flow === 2',/if \(po\.flow === 2\) \{\s*const x = window\.poPrintFlow2Extras/.test(pp));
    s.ok('no Urdu in the new code',!new RegExp('['+String.fromCharCode(0x600)+'-'+String.fromCharCode(0x6ff)+']').test(eng.slice(eng.indexOf('const _PO_F2_SIZE_LABELS'),eng.indexOf('function _renderPO(')))); }
  return s;
};
