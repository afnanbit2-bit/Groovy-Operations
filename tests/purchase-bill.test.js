/* Employee purchase bill (js/print-engine.js, variant 'employee-purchase-bill'; data from js/purchases-core.js pbuyBillData).
   Driven against the recording fake jsPDF of job-print.test.js. Holds: A4 portrait, English only (no Urdu letter drawn, no Urdu font
   fetch), every stored field present (name, code, article, sku, qty, price, discount % and amount, net, date, bill id, recorded by),
   totals = sums of the STORED lines (never recomputed), several lines listed, VOID stamp only when void, two signature blocks with
   name + date lines, no em dash in any drawn text, bad stored money refused. Proves what is DRAWN, not how a printer renders it. */
'use strict';
const harness=require('./harness');
const {suite}=harness;
const core=require('../js/purchases-core.js');
const J=v=>JSON.stringify(v);
const ARABIC=/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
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
  d.text=(t,x,y,o)=>{(Array.isArray(t)?t:[t]).forEach((s,i)=>{d.log.text.push({t:String(s),x,y:y+i*size*1.15,page,size,style,ink,align:o&&o.align||'left',mode:o&&o.renderingMode||'',draw,lw});});return d;};
  d.rect=(x,y,w,h,st)=>{d.log.rect.push({x,y,w,h,st:st||'',page,draw,lw});return d;};
  d.line=(x1,y1,x2,y2)=>{d.log.line.push({x1,y1,x2,y2,page,draw,lw});return d;};
  d.log.images=[];d.addImage=(...a)=>{d.log.images.push(a);return d;};
  d.output=()=>({size:4096,fake:true});
  d.save=()=>{};
  __docs.push(d);
};
window.jspdf={jsPDF:FakePDF};
window.open=u=>{if(u)return null;return {closed:false,location:null,document:{open(){},write(){},close(){}},close(){this.closed=true;}};};`;

function engine(){
  const globals={console:{log(){},info(){},error(){},warn(){}},URL:{createObjectURL(){throw new TypeError('x');},revokeObjectURL(){}}};
  const e=harness.loadApp({files:['js/print-engine.js'],currentPage:'dashboard',globals});
  e.run(FAKE);
  return e;
}
async function bill(e,data){
  const n=e.run('__docs.length');
  await e.run('window.printDocument('+J({type:'employee-purchase-bill',filename:'b.pdf',deliver:'blob',data})+')');
  return e.run('__docs['+n+']');
}
// a stored purchase exactly as pbuyBuildRecord writes it (the money comes from the core's own pbuyLine)
function rec(id,over){
  const l=core.pbuyLine(2490,2,30);
  return Object.assign({_id:id,employeeId:'EMP-017',employeeName:'Bilal Ahmed',grade:'P3',discountPct:30,variantId:'123',sku:'GST073-BLU-M',
    productTitle:'Effortless Tee',color:'Deep Blue',size:'M',articleName:'Effortless Tee · Deep Blue · M',qty:2,unitPrice:2490,listTotal:l.listTotal,
    discount:l.discount,finalPrice:l.finalPrice,date:'2026-12-16',createdAt:1,enteredBy:'umair',enteredByName:'Umair Khan',status:'recorded',note:''},over||{});
}
const ID1='EP-20261216-AB12CD34',ID2='EP-20261216-EF56GH78';

module.exports=async function(){
  const s=suite('purchase-bill');
  const e=engine();

  s.section('the data comes only from stored values');
  const r1=rec(ID1);
  const d1=core.pbuyBillData(r1);
  s.ok('a consistent record gives bill data',!!d1);
  s.eq('bill number is the purchase id',d1.billNumber,ID1);
  s.eq('employee code is the stored employeeId',d1.employeeCode,'EMP-017');
  s.eq('totals are the stored line figures',J(d1.totals),J({listTotal:r1.listTotal,discount:r1.discount,finalPrice:r1.finalPrice}));
  s.eq('discount is the core one (4980 x 30% = 1494)',d1.totals.discount,1494);
  s.ok('a stored discount that disagrees with pbuyLine refuses the bill',core.pbuyBillData(rec(ID1,{discount:1000}))===null);
  s.ok('a record without an id refuses',core.pbuyBillData(rec('',{}))===null);
  s.ok('two employees on one bill refuse',core.pbuyBillData([r1,rec(ID2,{employeeId:'EMP-018'})])===null);
  s.ok('void mixed with live refuses',core.pbuyBillData([r1,rec(ID2,{status:'void'})])===null);
  s.ok('the same id twice refuses',core.pbuyBillData([r1,r1])===null);
  s.ok('the input record is not changed',r1.discount===1494&&r1.status==='recorded');

  s.section('one A4 portrait page, English only');
  const d=await bill(e,d1);
  const T=d.log.text,all=T.map(t=>t.t).join('\n');
  s.eq('a single page',d.log.pages,1);
  s.ok('no Urdu letter is drawn',!T.some(t=>ARABIC.test(t.t)));
  s.ok('the Urdu font is never fetched',!e.state.fetches.some(f=>/Jameel|Nastaleeq/i.test(f.url)));
  s.ok('the footer is English only and names the document',T.some(t=>/^GROOVY · Employee Purchase Bill · /.test(t.t)));
  s.ok('no em dash in any drawn text',!/\u2014/.test(all));
  s.ok('GROOVY wordmark from the shared header',T.some(t=>t.t==='GROOVY'));
  const dForced=await (async()=>{const n=e.run('__docs.length');await e.run('window.printDocument('+J({type:'employee-purchase-bill',deliver:'blob',data:Object.assign({},d1,{urduLevel:'full'})})+')');return e.run('__docs['+n+']');})();
  s.ok('urduLevel full is ignored (forced English)',!e.state.fetches.some(f=>/Jameel|Nastaleeq/i.test(f.url))&&!dForced.log.text.some(t=>ARABIC.test(t.t)));

  s.section('every stored field is on the sheet');
  const has=x=>T.some(t=>t.t.indexOf(x)>=0);
  s.ok('title',has('EMPLOYEE PURCHASE BILL'));
  s.ok('employee name',has('Bilal Ahmed'));
  s.ok('employee code',has('EMP-017'));
  s.ok('bill / purchase id',T.filter(t=>t.t===ID1).length>=2);
  s.ok('article name',has('Effortless Tee · Deep Blue · M'));
  s.ok('sku',has('GST073-BLU-M'));
  s.ok('quantity 2',T.some(t=>t.t==='2'&&t.align==='right'));
  s.ok('unit price',has('Rs 2,490'));
  s.ok('list total',has('Rs 4,980'));
  s.ok('discount percent',has('30%'));
  s.ok('discount amount received',has('Rs 1,494'));
  s.ok('net per line and net payable',T.filter(t=>t.t==='Rs 3,486').length>=2);
  s.ok('Discount received label',has('Discount received'));
  s.ok('NET PAYABLE label',has('NET PAYABLE BY EMPLOYEE'));
  s.ok('date',has('16 Dec 2026'));
  s.ok('recorded by',has('Umair Khan'));
  s.ok('grade',has('P3'));

  s.section('signatures');
  s.ok('fulfilment team member block',has('FULFILMENT TEAM MEMBER'));
  s.ok('employee / customer block',has('EMPLOYEE / CUSTOMER'));
  s.eq('a Signature, Name and Date caption for each',['Signature','Name','Date'].map(w=>T.filter(t=>t.t===w).length).join(','),'2,2,2');
  s.ok('six ruled lines (3 per block)',d.log.line.filter(l=>l.y1===l.y2&&Math.abs(l.x2-l.x1)>150&&l.lw>=0.5&&l.y1>300).length>=6);
  s.ok('the two blocks sit side by side',(()=>{const a=T.find(t=>t.t==='FULFILMENT TEAM MEMBER'),b=T.find(t=>t.t==='EMPLOYEE / CUSTOMER');return a&&b&&a.y===b.y&&b.x>a.x+200;})());

  s.section('no VOID stamp on a live bill');
  s.ok('no VOID text',!T.some(t=>t.t==='VOID'));

  s.section('a voided purchase prints VOID');
  const dv=core.pbuyBillData(rec(ID1,{status:'void',voidedBy:'afnan',voidedByName:'Afnan',voidedAt:Date.UTC(2026,11,17,7,0,0),voidReason:'Wrong size given'}));
  s.ok('void data carries who, when, why',dv.void&&dv.void.by==='Afnan'&&dv.void.reason==='Wrong size given'&&dv.void.at>0);
  const v=await bill(e,dv),VT=v.log.text;
  s.ok('VOID is drawn big and red',VT.some(t=>t.t==='VOID'&&t.size>=24&&t.ink==='220,38,38'));
  s.ok('reason and voider are shown',VT.some(t=>/Voided on 17 Dec 2026 by Afnan/.test(t.t))&&VT.some(t=>/Reason: Wrong size given/.test(t.t)));
  s.ok('the figures are still printed',VT.some(t=>t.t==='Rs 3,486'));
  s.ok('still no Urdu, no em dash',!VT.some(t=>ARABIC.test(t.t)||/\u2014/.test(t.t)));
  s.eq('still one page',v.log.pages,1);

  s.section('several lines are all listed');
  const recs=[r1,rec(ID2,{articleName:'Cargo Pant · Black · 32',sku:'CP-BLK-32',qty:1,unitPrice:4500,discountPct:20,
    ...(()=>{const l=core.pbuyLine(4500,1,20);return{listTotal:l.listTotal,discount:l.discount,finalPrice:l.finalPrice};})()})];
  const dm=core.pbuyBillData(recs);
  s.eq('totals are the sums of the stored lines',J(dm.totals),J({listTotal:4980+4500,discount:1494+900,finalPrice:3486+3600}));
  const m=await bill(e,dm),MT=m.log.text;
  s.ok('both articles are printed',MT.some(t=>t.t==='Effortless Tee · Deep Blue · M')&&MT.some(t=>t.t==='Cargo Pant · Black · 32'));
  s.ok('both skus are printed',MT.some(t=>t.t==='SKU GST073-BLU-M')&&MT.some(t=>t.t==='SKU CP-BLK-32'));
  s.ok('grand discount and net payable',MT.some(t=>t.t==='Rs 2,394')&&MT.some(t=>t.t==='Rs 7,086'));
  s.ok('both purchase ids are listed',MT.some(t=>t.t.indexOf(ID1)>=0&&t.t.indexOf(ID2)>=0));

  s.section('many lines paginate and keep the signatures together');
  const many=[];for(let i=0;i<30;i++)many.push(rec('EP-20261216-'+('ABCDEFGH'.slice(0,6))+String(10+i),{}));
  const dn=core.pbuyBillData(many);
  const n2=await bill(e,dn),NT=n2.log.text;
  s.ok('more than one page',n2.log.pages>1);
  s.ok('the table head is repeated on the next page',NT.filter(t=>t.t==='ARTICLE').length===n2.log.pages);
  const sig=NT.find(t=>t.t==='FULFILMENT TEAM MEMBER'),tot=NT.find(t=>t.t==='NET PAYABLE BY EMPLOYEE');
  s.ok('totals and signatures are on the same page',!!sig&&!!tot&&sig.page===tot.page);
  s.ok('footer says Page n of N on every page',NT.filter(t=>/^Page \d+ of \d+$/.test(t.t)).length===n2.log.pages);
  s.ok('nothing runs below the margin',NT.filter(t=>!/^(Page |GROOVY · )/.test(t.t)).every(t=>t.y<842-36));

  s.section('an empty employee name or odd text does not break it');
  const de=core.pbuyBillData(rec(ID1,{employeeName:'',note:'Collected by his brother'}));
  const q=await bill(e,de);
  s.ok('renders one page with the note',q.log.pages===1&&q.log.text.some(t=>/Note: Collected by his brother/.test(t.t)));
  s.section('wiring in js/purchases.js (source checks; the signed-in UI was not driven)');
  const fs=require('fs'),path=require('path');
  const src=fs.readFileSync(path.join(__dirname,'..','js','purchases.js'),'utf8');
  s.ok('every purchase row gets a Bill button',/window\.pbuyPrintBill\(\\''\+_pbuyEsc\(id\)\+'\\'\)">Bill<\/button>/.test(src));
  s.ok('the bill opens after pbuyRecord succeeds, not for an "already saved" repeat',/if\(!r\.already\)window\.pbuyPrintBill\(/.test(src));
  s.ok('the bill data comes from the core, and the type is the new variant',/pbuyBillData\(rec\)/.test(src)&&/type:'employee-purchase-bill'/.test(src));
  s.ok('purchases.js never calls jsPDF itself',!/jsPDF|new jspdf/.test(src));
  return s;
};
