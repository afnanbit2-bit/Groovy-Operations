/* The sheet of a PO on the screen and the printed one are the same drawing: the real print engine and the real jsPDF, once as a PDF and once as SVG. */
'use strict';
const fs=require('fs'),path=require('path'),harness=require('./harness');
const ROOT=path.join(__dirname,'..'),J=JSON.stringify,PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const un=t=>t.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&amp;/g,'&');
const DATA=()=>({id:'PO-501',documentNumber:'PO-501',barcode:[[0,2],[3,1]],priority:'urgent',sample:false,state:'DRAFT',name:'Boxy Tee <A&B>',code:'GP001',fabric:'Single Jersey 220gsm',colour:'Black',colourName:'Colour',finished:'',second:'Rib, Black',roll:'',
  work:[['Extra work','Sublimation: Naveed'],['Then','Printing: Asghar'],['After stitching','Garment dye']],due:'05/01/2027',sizes:[['S',10],['M',20],['L',10]],ratio:['1','2','1'],layers:10,total:40,chart:[['Chest',['19','20','21']]],chartImg:'',
  notes:'Cut slowly.\nAdded 27/12 by Ammar: soft fabric',version:3,changed:'quantity 20 to 40',printed:'27/12/2026',by:'Afnan',productImage:'https://x/a.jpg',backImage:''});
const A=x=>Buffer.from(x,'base64').toString('binary'),B=x=>Buffer.from(x,'binary').toString('base64');
function engine(){
  const r=harness.loadApp({files:['js/print-engine.js'],currentPage:'dashboard',globals:{console:{log(){},info(){},error(){},warn(){}},atob:A,btoa:B,Blob,
    fetch:async u=>{const f=path.join(ROOT,String(u).split('?')[0].replace(/^\//,''));if(!fs.existsSync(f))return{ok:false,status:404};const b=fs.readFileSync(f);return{ok:true,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.length)};}}});
  Object.assign(r.ctx.window,{atob:A,btoa:B,Blob});
  r.run(fs.readFileSync(path.join(ROOT,'assets/vendor/jspdf-2.5.1.umd.min.js'),'utf8'));
  r.run("window.jspdf=window.jspdf||{jsPDF:jspdf.jsPDF};(function(){const R=window.jspdf.jsPDF;window.__calls=[];window.jspdf={jsPDF:function(o){const d=new R(o);['text','rect','line','addImage'].forEach(k=>{const f=d[k];d[k]=function(){window.__calls.push([k,JSON.parse(JSON.stringify([].slice.call(arguments)))]);return f.apply(d,arguments);};});return d;}};})();_loadImgDataURL=async()=>({dataUrl:'"+PNG+"',w:1,h:1});");
  return async(deliver,more)=>{r.run('window.__calls.length=0');r.ctx.window.__o=Object.assign({type:'po-draft',deliver,data:DATA()},more);const out=await r.run('window.printDocument(window.__o)');return{out,calls:JSON.parse(r.run('JSON.stringify(window.__calls)'))};};
}
module.exports=async function(){
  const s=harness.suite('po-sheet-svg');
  const draw=engine(),texts=c=>[].concat(...c.filter(x=>x[0]==='text').map(x=>[].concat(x[1][0]).map(String)));
  s.section('one drawing, two outputs');
  const pdf=await draw('blob'),svg=await draw('svg'),mk=svg.out.svg;
  s.ok('the PDF was made with real text',texts(pdf.calls).length>25&&texts(pdf.calls).includes('PO-501'));
  s.eq('the screen and the PDF ask for the same drawing, call by call',J(svg.calls),J(pdf.calls));
  s.eq('every text of the PDF is in the SVG, in the same order',J([...mk.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map(m=>un(m[1]))),J(texts(pdf.calls)));
  s.eq('every line, box and picture too',J(['line','rect','image'].map(t=>(mk.match(new RegExp('<'+t+' ','g'))||[]).length)),J(['line','rect','addImage'].map((k,i)=>pdf.calls.filter(c=>c[0]===k).length+(i===1?1:0))));
  s.ok('an A4 page with the letters of the PDF',/viewBox="0 0 595\.28 841\.89"/.test(mk)&&/font-family="Aptos"/.test(mk)&&/font-family="'Aptos Display'"/.test(mk)&&!/Helvetica/.test(mk));
  s.ok('stored text is never markup',!/<A&B>/.test(mk)&&/&lt;A&amp;B&gt;/.test(mk));
  s.section('before the pictures are here');
  const first=(await draw('svg',{photos:false})).out.svg;
  s.ok('the sheet is there without them and says so',/The picture is loading\./.test(first)&&!/<image /.test(first)&&/PO-501/.test(first));
  return s;
};
