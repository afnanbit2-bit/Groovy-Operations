/* The picture of a PO on paper: how it is asked for (small, past a copy without the right to be read, again after a failure), the product's own picture instead, and what an empty box says.
   The real print engine and _plibImg; the network, the image decoder and the clock (100 times faster) are small stand-ins. */
'use strict';
const fs=require('fs'),path=require('path'),harness=require('./harness');
const ROOT=path.join(__dirname,'..'),J=JSON.stringify,CLD='https://res.cloudinary.com/x/image/upload/',SHOP='https://cdn.shopify.com/s/files/1/a.jpg?v=1';
const A=x=>Buffer.from(x,'base64').toString('binary'),B=x=>Buffer.from(x,'binary').toString('base64');
const JPG=fs.readFileSync(path.join(__dirname,'..','assets/icons/icon-192.png')).toString('base64');
/* net(url,cache): {type,w} is a picture, {status}, 'refused' (a copy that may not be read, or no connection), 'stall' */
function engine(net,docs){
  const asked=[],reads=[],blobs={};let n=0;
  const canvas=()=>{const c={width:0,height:0,getContext:()=>({drawImage(i){c.i=i;}}),toDataURL:()=>'data:image/png;base64,'+JPG+'#'+encodeURIComponent(c.i.src0)};return c;};
  class Img{set src(u){const b=blobs[u]||{type:'image/jpeg',w:10,url:u};setTimeout(()=>{if(/heic/.test(b.type))return this.onerror(new Error('type'));this.naturalWidth=b.w;this.naturalHeight=b.w;this.src0=b.url;this.onload();},0);}}
  const r=harness.loadApp({files:['js/print-engine.js','js/product-library.js'],currentPage:'x',globals:{console:{log(){},info(){},error(){},warn(){}},atob:A,btoa:B,Blob,AbortController,Image:Img,setTimeout:(f,ms,...a)=>setTimeout(f,(ms||0)/100,...a),
    URL:{createObjectURL:b=>{const k='blob:'+ ++n;blobs[k]=b;return k;},revokeObjectURL(){}},
    fetch:(u,o)=>{u=String(u);if(!/^https:/.test(u)){const f=path.join(ROOT,u.split('?')[0]);const b=fs.existsSync(f)&&fs.readFileSync(f);return Promise.resolve(b?{ok:true,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.length)}:{ok:false});}
      asked.push([u,o.cache,o.mode]);const a=net(u,o.cache,asked.length);
      if(a==='stall')return new Promise((_,no)=>o.signal.addEventListener('abort',()=>no(new Error('aborted'))));
      return a==='refused'?Promise.reject(new TypeError('Failed to fetch')):Promise.resolve(a.status?{ok:false,status:a.status}:{ok:true,blob:async()=>Object.assign({url:u},a)});}}});
  const made=r.ctx.document.createElement.bind(r.ctx.document);r.ctx.document.createElement=t=>t==='canvas'?canvas():made(t);
  Object.assign(r.ctx.window,{atob:A,btoa:B,Blob});r.ctx.window.__docs=docs||{};r.ctx.window.__reads=reads;
  r.run("_plibDoc=async(c,id)=>{window.__reads.push(c+'/'+id);const d=window.__docs[c+'/'+id];if(d==='no')throw new Error('no connection');return d||null;}");
  r.run(fs.readFileSync(path.join(ROOT,'assets/vendor/jspdf-2.5.1.umd.min.js'),'utf8'));
  r.run("window.jspdf=window.jspdf||{jsPDF:jspdf.jsPDF};(function(){const R=window.jspdf.jsPDF;window.__t=[];window.__i=[];window.jspdf={jsPDF:function(o){const d=new R(o),t=d.text;d.text=function(s){window.__t.push([].concat(s).join(' '));return t.apply(d,arguments);};d.addImage=function(u){window.__i.push(decodeURIComponent(String(u).split('#')[1]||''));return d;};return d;}};})();");
  const load=u=>{r.ctx.window.__u=u;return r.run('_loadImgDataURL(window.__u)').then(x=>x&&decodeURIComponent(x.dataUrl.split('#')[1]));};
  /* → {pics, text} */
  const print=async(type,data)=>{asked.length=reads.length=0;r.run('window.__t.length=window.__i.length=0');r.ctx.window.__o={type,deliver:'blob',data};await r.run('window.printDocument(window.__o)');return{pics:JSON.parse(r.run('JSON.stringify(window.__i)')),text:JSON.parse(r.run('JSON.stringify(window.__t)')).join('\n')};};
  return{r,asked,reads,load,print};
}
const FINAL=()=>({id:'PO-376',documentNumber:'PO-376',articleCode:'GST079',productImage:CLD+'v1/a.jpg',final:{id:'PO-376',barcode:null,priority:'',state:'FINAL',name:'Trouser',code:'GST079',facts:[['Code','GST079']],sizes:[{k:'S',ordered:10,cut:10}],ordered:10,total:10,rolls:[],bundles:[],jobs:[],notes:'',odd:'',by:'Afnan',printed:'30/12/2026'}});
const DRAFT=()=>({id:'PO-501',documentNumber:'PO-501',barcode:null,priority:'',state:'DRAFT',name:'Tee',code:'GP001',fabric:'Jersey',colour:'Black',colourName:'Colour',finished:'',second:'',roll:'',work:[],due:'',sizes:[['S',10]],ratio:null,layers:0,total:10,chart:[],chartImg:'',notes:'',version:1,changed:'',printed:'27/12/2026',by:'Afnan',productImage:CLD+'v1/f.jpg',backImage:''});
const PIC={type:'image/jpeg',w:900},LOST=/could not be loaded/,NONE=/This PO has no picture\./;
module.exports=async function(){
  const s=harness.suite('po-print-picture');let e,p;
  const flat=x=>x.text.replace(/\s+/g,' ');
  s.section('asking for one picture');
  e=engine(()=>PIC);
  s.eq('a Cloudinary original is asked for small, with the right to read it',J([await e.load(CLD+'v1/a.jpg'),e.asked]),J([CLD+'c_limit,w_900,f_auto,q_auto/v1/a.jpg',[[CLD+'c_limit,w_900,f_auto,q_auto/v1/a.jpg','default','cors']]]));
  s.eq('a Shopify picture too',await e.load(SHOP),SHOP+'&width=900');
  s.eq('a picture inside the PO itself needs no network',J([(await e.load('data:image/png;base64,AA')).slice(0,5),e.asked.length]),J(['data:',2]));
  e=engine((u,c)=>c==='default'?'refused':PIC);
  s.eq('a kept copy that may not be read, or one failed answer: asked again past every kept copy',J([!!await e.load(CLD+'v1/a.jpg'),e.asked.map(x=>x[1])]),J([true,['default','reload']]));
  e=engine(u=>/w_900/.test(u)?{status:400}:PIC);s.eq('no small version to be had: the original',await e.load(CLD+'v1/a.jpg'),CLD+'v1/a.jpg');
  e=engine(u=>/w_900/.test(u)?PIC:{type:'image/heic',w:4000});s.ok('an original the browser cannot open (HEIC) comes as an ordinary small one',!!await e.load(CLD+'v1/a.heic'));
  e=engine(()=>({status:404}));s.eq('gone: null, after three tries',J([await e.load(CLD+'v1/a.jpg'),e.asked.length]),J([null,3]));
  s.section('the final PO');
  const docs={'articles/GST079':{images:[CLD+'v1/lib.jpg']},'shopify_articles/GST079':{product_ids:[1],image_url:SHOP}};
  e=engine(()=>PIC,docs);p=await e.print('po',FINAL());
  s.eq('its own picture; the product is not even read',J([p.pics.map(x=>/a\.jpg$/.test(x)),e.reads.length]),J([[true],0]));
  const own404=u=>/v1\/a\.jpg/.test(u)?{status:404}:PIC;
  e=engine(own404,docs);p=await e.print('po',FINAL());s.ok('not to be had: the picture of the Product Library',p.pics.length===1&&/lib\.jpg/.test(p.pics[0])&&!LOST.test(flat(p)),J(p.pics));
  s.eq('of exactly this code',J(e.reads),J(['articles/GST079','shopify_articles/GST079']));
  e=engine(own404,{'shopify_articles/GST079':docs['shopify_articles/GST079']});p=await e.print('po',FINAL());s.ok('or of the Shopify copy',p.pics.length===1&&/cdn\.shopify/.test(p.pics[0]));
  e=engine(own404,{'articles/GST079':docs['articles/GST079'],'shopify_articles/GST079':{product_ids:[1,2],image_url:SHOP}});p=await e.print('po',FINAL());
  s.ok('a code that two products share: none, it could be the other colour',!p.pics.length&&LOST.test(flat(p)));
  e=engine(()=>'refused',{'articles/GST079':'no','shopify_articles/GST079':'no'});p=await e.print('po',FINAL());
  s.ok('nothing to be had: the box says it could not be loaded',!p.pics.length&&/The picture could not be loaded\. Print again\./.test(flat(p))&&!NONE.test(flat(p))&&!/See the app\./.test(flat(p)),flat(p).slice(0,300));
  e=engine(()=>PIC,{});p=await e.print('po',Object.assign(FINAL(),{productImage:''}));s.ok('a PO without a picture says that',!p.pics.length&&NONE.test(flat(p))&&!LOST.test(flat(p)));
  e=engine(()=>PIC,docs);p=await e.print('po',Object.assign(FINAL(),{productImage:''}));s.ok('unless its product has one',p.pics.length===1&&/lib\.jpg/.test(p.pics[0]));
  e=engine(u=>/v1\/a\.jpg/.test(u)?'stall':PIC,docs);
  {const D=e.r.ctx.window.__d=FINAL(),t=Date.now();await e.r.run("_prPhotos('po',window.__d)");const ms=(Date.now()-t)*100;s.ok('a slow host: the product\'s picture, before the 8 seconds are over',/lib\.jpg/.test(decodeURIComponent(D.__productImg&&D.__productImg.dataUrl||''))&&ms<7500,ms);}
  s.section('the draft sheet, and Print all');
  e=engine(u=>/f\.jpg/.test(u)?{status:404}:PIC,{'articles/GP001':{images:[CLD+'v1/lib.jpg']}});p=await e.print('po-draft',Object.assign(DRAFT(),{backImage:CLD+'v1/b.jpg'}));
  s.ok('the draft: the product\'s front, its own back',p.pics.length===2&&/lib\.jpg/.test(p.pics[0])&&/b\.jpg/.test(p.pics[1]),J(p.pics));
  e=engine(()=>'refused');p=await e.print('po-draft',DRAFT());s.ok('and the reason in its box',LOST.test(flat(p)));
  p=await e.print('po-draft',Object.assign(DRAFT(),{productImage:''}));s.ok('or that there is none',NONE.test(flat(p)));
  e=engine(own404,docs);{const W=e.r.ctx.window;W.open=()=>null;W.showToast=()=>{};const D=FINAL();W.__o={filename:'x.pdf',items:async()=>[{type:'po',data:D}]};await e.r.run('window.printPapers(window.__o)');
    s.ok('Print all: the same picture',/lib\.jpg/.test(e.r.run('window.__i[0]')||''),e.r.run('JSON.stringify(window.__i)'));}
  e=engine(()=>({status:404}),docs);await e.print('payslip',{employeeName:'x',productImage:CLD+'v1/a.jpg'}).catch(()=>{});s.eq('a paper that is not a PO reads no product',e.reads.length,0);
  return s;
};
