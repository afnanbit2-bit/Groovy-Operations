/* ─────────────────────────────────────────────────────────────────────────
   tests/po-render-digest.test.js — the PO traveler (_renderPO) is drawn exactly as before.

   The PO flow redesign hoists the station column titles and the info-grid labels of
   js/print-engine.js `_renderPO` into named constants (the future on-screen paper reads the
   same constants). That must change NOTHING on paper, so this suite renders `po` through the
   real engine against a jsPDF that logs EVERY call with its arguments, in order (fonts, colours,
   rects, lines, text), and compares a hash per fixture with tests/fixtures/po-render-golden.json.
   The golden file was captured from the engine as it stood BEFORE the hoist.

   REGENERATE only against code you trust, never to make a red run green:
       PO_RENDER_WRITE_GOLDEN=1 node tests/run.js po-render-digest
   Fixtures are objects shaped like what generatePOPdf hands the engine (read from
   tests/po-print*.test.js), NOT live POs. Not seen on a printer.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const crypto=require('crypto');
const harness=require('./harness');
const {suite,ROOT}=harness;
const J=v=>JSON.stringify(v);
const GOLD=path.join(ROOT,'tests/fixtures/po-render-golden.json');

const FAKE=`__docs=[];
FakePDF=function(opts){
  let W=595.28,H=841.89;
  if(opts&&Array.isArray(opts.format)){W=opts.format[0];H=opts.format[1];}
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
  o.p=p;__docs.push(o);return p;
};
window.jspdf={jsPDF:FakePDF};
window.open=u=>{if(u)return null;return {closed:false,location:null,document:{open(){},write(){},close(){}},close(){this.closed=true;}};};`;

const BASE={documentType:'Production Order',documentNumber:'PO-0142',id:'PO-0142',poNumber:'PO-0142',startDate:'02/10/2026',
  pattern:'PTN-0007 · Hook 3 / Slot 2 · Boxy tee block',articleName:'EFFORTLESS TEE | DEEP BLUE',articleCode:'GST073',sizes:'S-M-L-XL',
  fabricName:'240 GSM Cotton Jersey',fabricCode:'FAB-JRS-240',totalQty:'600',ratio:'1:2:2:1',issuedBy:'Afnan',issuedDate:'02/10/2026',
  totalWeight:'312 kg',avgPerUnit:'0.52 kg',notes:'Front chest print placement 3 in below collar.',
  __productImg:{dataUrl:'data:image/png;base64,AAAA',fmt:'PNG',w:600,h:800}};
const bundles=n=>Array.from({length:n},(_,i)=>({no:i+1,size:['S','M','L','XL'][i%4],units:20+i%7}));
const CUT={sizes:{S:90,M:190,L:180,XL:90},bundles:bundles(12),by:'Uzaib',fabricUsed:'118.5 (4 rolls)'};
const FIXTURES={
  ordered:BASE,
  ordered_flagged:Object.assign({},BASE,{qtyBasis:'ordered'}),
  long_article_name:Object.assign({},BASE,{
    articleName:'OVERSIZED ACID WASH HEAVYWEIGHT GRAPHIC TEE | VINTAGE FADED BLACK | LIMITED WINTER DROP 2027',
    sizes:'XXS-XS-S-M-L-XL-2XL-3XL',fabricName:'320 GSM Heavyweight Cotton Terry Brushed Interlock',ratio:'1:2:3:4:4:3:2:1',totalQty:'12000'}),
  after_cut:Object.assign({},BASE,{cut:CUT}),
  after_cut_many_bundles:Object.assign({},BASE,{cut:Object.assign({},CUT,{bundles:bundles(200)})}),
  after_cut_bundles_unavailable:Object.assign({},BASE,{cut:{sizes:CUT.sizes,bundles:null,bundlesUnavailable:true,by:'Uzaib'}}),
  no_image_no_pattern:Object.assign({},BASE,{__productImg:undefined,pattern:'',totalWeight:'',avgPerUnit:''}),
  eight_sizes_cut:Object.assign({},BASE,{cut:{sizes:{XXS:10,XS:20,S:30,M:40,L:50,XL:60,'2XL':70,'3XL':80},bundles:bundles(40),by:'Uzaib'}})
};

async function digests(){
  const e=harness.loadApp({files:['js/print-engine.js'],currentPage:'dashboard',globals:{console:{log(){},info(){},error(){},warn(){}},URL:{createObjectURL(){throw new TypeError('x');},revokeObjectURL(){}}}});
  e.run(FAKE);
  e.run("(function(){const R=Date;class D extends R{constructor(...a){if(a.length)super(...a);else super(1791000000000);}static now(){return 1791000000000;}}window.Date=D;try{Date=D;}catch(x){}})()");
  const out={};
  for(const k of Object.keys(FIXTURES)){
    const n=e.run('__docs.length');let err='';
    try{await e.run('window.printDocument('+J({type:'po',filename:'t.pdf',deliver:'blob',data:FIXTURES[k]})+')');}catch(x){err=String(x&&x.message||x);}
    const calls=e.run('__docs.length>'+n+'?__docs['+n+'].calls:null');
    out[k]=crypto.createHash('sha1').update(J({calls,err})).digest('hex')+':'+(calls?calls.length:0);
  }
  return out;
}
module.exports=async function(){
  const s=suite('po-render-digest');
  const now=await digests();
  if(process.env.PO_RENDER_WRITE_GOLDEN){fs.writeFileSync(GOLD,J(now,null,1)+'\n');s.ok('golden written (not a test)',true);return s;}
  const gold=JSON.parse(fs.readFileSync(GOLD,'utf8'));
  s.section('every jsPDF call of the PO traveler, per fixture, equals the engine before the constants were hoisted');
  Object.keys(gold).forEach(k=>s.eq(k+' draws exactly as before',now[k],gold[k]));
  s.eq('every fixture has a golden entry',Object.keys(now).sort().join(),Object.keys(gold).sort().join());
  s.ok('every fixture drew something (not an empty digest)',Object.keys(now).every(k=>+now[k].split(':')[1]>100),J(now).slice(0,80));
  return s;
};
