/* Helper (not a suite): renders every print variant OTHER than the gate pass
   through the real engine against a Proxy jsPDF that logs EVERY call with its
   arguments in order, and returns a hash per variant. The golden values in
   tests/fixtures/print-variants-golden.json were captured from origin/main
   BEFORE the gate-pass change; tests/gatepass-pdf.test.js compares them, so
   "other documents render exactly as before" is a byte-for-byte statement
   about the draw calls. Regenerate ONLY against code you trust:
   GP_WRITE_GOLDEN=1 node tests/run.js gatepass-pdf */
'use strict';
const crypto=require('crypto');
const harness=require('./harness');
const J=v=>JSON.stringify(v);
const FAKE=`__docs=[];
FakePDF=function(opts){
  let W=595.28,H=841.89;
  if(opts&&Array.isArray(opts.format)){W=opts.format[0];H=opts.format[1];}
  if(opts&&opts.orientation==='landscape'&&W<H){const t=W;W=H;H=t;}
  const calls=[];let pages=1,size=16;
  const o={calls,internal:{pageSize:{getWidth:()=>W,getHeight:()=>H}}};
  const impl={
    addPage(){pages++;return o.p;},setPage(){return o.p;},getNumberOfPages(){return pages;},
    setFontSize(s){size=s;return o.p;},
    getTextWidth(t){return String(t).length*size*0.5;},
    splitTextToSize(t,w){const out=[];String(t).split('\\n').forEach(par=>{let cur='';par.split(' ').forEach(wd=>{const nx=cur?cur+' '+wd:wd;if(cur&&nx.length*size*0.5>w){out.push(cur);cur=wd;}else cur=nx;});out.push(cur);});return out;},
    output(){return {size:4096,fake:true};},save(){}
  };
  const p=new Proxy(o,{get(t,k){
    if(k in t)return t[k];
    if(typeof k!=='string')return undefined;
    return function(...a){calls.push([k,a]);return impl[k]?impl[k](...a):p;};
  }});
  o.p=p;
  __docs.push(o);
  return p;
};
window.jspdf={jsPDF:FakePDF};
window.open=u=>{if(u)return null;return {closed:false,location:null,document:{open(){},write(){},close(){}},close(){this.closed=true;}};};`;

const VARIANTS={
  'generic':{title:'A title',subtitle:'sub',bodyHtml:'<p>Hello</p><p>'+'Long line of body text. '.repeat(300)+'</p>',documentNumber:'X-1',issuedDate:'01/10/2026',issuedBy:'Afnan'},
  'qc-report':{title:'QC',bodyHtml:'<p>body</p>',documentNumber:'Q-1',issuedDate:'01/10/2026',issuedBy:'A'},
  'stock-transfer':{id:'ST-1',documentNumber:'ST-1',poId:'PO-1',poName:'Tee',productCode:'GST001',items:[{size:'S',qty:10},{size:'M',qty:20}],total:30,fromLabel:'Packing',toLabel:'Warehouse',issuedBy:'Afnan',issuedDate:'01/10/2026'},
  'consumable-log':{vendorName:'Amin Gas',monthLabel:'October 2026',unit:'kg',weighed:true,rate:250,rows:Array.from({length:31},(_,i)=>({day:i+1,weekday:'Mon',qty:i%3?12:null,residual:2,net:10,amount:2500,byName:'Raees',note:''})),totalQty:200,totalAmount:50000,daysLogged:20},
  'daily-performance':{documentType:'Daily Performance',id:'2026-10-01',date:'2026-10-01',dateLabel:'1 Oct 2026',issuedDate:'1 Oct 2026',issuedBy:'Umair',dispatched:[{courier:'PostEx',shipments:10,amount:25000}],returns:[{courier:'PostEx',shipments:1,amount:2500}],dispatchedTotal:{shipments:10,amount:25000},returnsTotal:{shipments:1,amount:2500}},
  'payslip':{employeeName:'Ali',employeeId:'E1',department:'Stitching',designation:'Tailor',paygrade:'B',monthLabel:'October 2026',basicSalary:30000,grossSalary:32000,netPayable:31000,presentDays:26,lateDays:1,lateAbsentEquivalent:0,actualAbsentDays:0,earnings:[['Basic',30000],['OT',2000]],deductions:[['Advance',1000]]},
  'po':{documentType:'Production Order',documentNumber:'PO-1',id:'PO-1',poNumber:'PO-1',startDate:'2026-10-01',pattern:'PTN-0001',articleName:'Tee',articleCode:'GST001',sizes:'S-M-L',fabricName:'Jersey',fabricCode:'F1',totalQty:'100',ratio:'1:2:1',issuedBy:'Afnan',issuedDate:'2026-10-01',notes:'Rush'},
  'mood-board':{boardTitle:'Winter',visibility:'team',ownerName:'Afnan',cardCount:3,imageDataUrl:'data:image/jpeg;base64,AAAA',imageW:1600,imageH:900,index:[{kind:'Note',text:'hello'}],indexTruncated:false},
  'pattern-label':{page:{w:360,h:432},labels:[{code:'PTN-0001',name:'Tee block',category:'Tops',fit:'Regular',size:'M',sizes:['S','M','L'],hook:3,slot:2,articles:['GST001'],measurements:[{label:'Chest',value:'20'}],qr:[[true,false],[false,true]],url:'https://x',printedOn:'1 Oct',gridUpdated:'1 Oct',tol:0.5}]},
  'embroidery-job':{documentType:'Embroidery Job',documentNumber:'PO-0142',poNumber:'PO-0142',articleName:'EFFORTLESS TEE | DEEP BLUE',articleCode:'GST073'},
  'printing-job':{documentType:'Printing Job',documentNumber:'PO-0142',poNumber:'PO-0142',articleName:'EFFORTLESS TEE | DEEP BLUE',articleCode:'GST073'},
  'washing-job':{documentType:'Washing Job',documentNumber:'PO-0142',poNumber:'PO-0142',articleName:'EFFORTLESS TEE | DEEP BLUE',articleCode:'GST073'}
};

async function digestAll(){
  const e=harness.loadApp({files:['js/print-engine.js'],currentPage:'dashboard',globals:{console:{log(){},info(){},error(){},warn(){}},URL:{createObjectURL(){throw new TypeError('x');},revokeObjectURL(){}}}});
  e.run(FAKE);
  // Freeze the clock so a variant that writes "today" is repeatable.
  e.run("(function(){const R=Date;class D extends R{constructor(...a){if(a.length)super(...a);else super(1791000000000);}static now(){return 1791000000000;}}window.Date=D;try{Date=D;}catch(x){}})()");
  const out={};
  for(const t of Object.keys(VARIANTS)){
    const n=e.run('__docs.length');
    let err='';
    try{await e.run('window.printDocument('+J({type:t,filename:'x.pdf',deliver:'blob',data:VARIANTS[t]})+')');}catch(x){err=String(x&&x.message||x);}
    const calls=e.run('__docs.length>'+n+'?__docs['+n+'].calls:null');
    out[t]=crypto.createHash('sha1').update(J({calls,err})).digest('hex').slice(0,16)+':'+(calls?calls.length:0);
  }
  return out;
}
module.exports={digestAll,VARIANTS};
