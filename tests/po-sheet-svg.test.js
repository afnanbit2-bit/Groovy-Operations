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
  return Object.assign(async(deliver,more)=>{r.run('window.__calls.length=0');r.ctx.window.__o=Object.assign({type:'po-draft',deliver,data:DATA()},more);const out=await r.run('window.printDocument(window.__o)');return{out,calls:JSON.parse(r.run('JSON.stringify(window.__calls)'))};},{r});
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
  s.section('several papers in one PDF');
  {
    const {r}=draw,W=r.ctx.window;W.open=()=>null;W.showToast=()=>{};r.ctx.Blob=Blob;r.ctx.URL=W.URL={createObjectURL:()=>'blob:x',revokeObjectURL(){}};
    r.run('window.__calls.length=0');
    const gp=n=>({type:'gate-pass',data:{documentType:'Gate Pass',documentNumber:n,gpType:'garments',name:'A',person:'A',destination:'Ali',items:[{size:'S',units:5}],totalUnits:5}});
    W.__o={filename:'x.pdf',items:async()=>[{type:'po',data:{documentType:'Production Order',documentNumber:'PO-7',id:'PO-7',poNumber:'PO-7',articleName:'Tee',sizes:'S',totalQty:'5'}},gp('GP-1'),gp('GP-2')]};
    const ok=await r.run('window.printPapers(window.__o)'),all=texts(JSON.parse(r.run('JSON.stringify(window.__calls)')));
    s.ok('one file: the PO, then each pass',ok===true&&['PO-7','GP-1','GP-2'].map(x=>all.findIndex(t=>t.includes(x))).every((x,i,l)=>x>=0&&(!i||x>l[i-1])),J(all));
    s.ok('each paper counts its own pages',J(all.filter(t=>/^Page /.test(t)))===J(['Page 1 of 2','Page 2 of 2','Page 1 of 1','Page 1 of 1']),J(all.filter(t=>/^Page /.test(t))));
  }
  s.section('the sheet on the screen follows the marks');
  {
    const b=harness.loadApp({files:['js/po-print.js','js/po-sheet.js'],currentPage:'x'});b.run("poeStageOf=()=>'draft';__m=null;phMarkOf=()=>__m&&{marks:__m};phMarksState=()=>({ok:true});");
    const key=m=>{b.run('__m='+J(m));return b.run("_povKey({id:'PO-7',priority:'high'})");},k=key(null);
    s.ok('a mark or a hold set later draws it again, the same marks do not',key({})===k&&key({priority:'high'})===k&&key({priority:'urgent'})!==k&&key({hold:{reason:'x'}})!==k,k);
    s.eq('it gives the marks to the sheet',J(b.run("(__m={priority:'urgent'},_povMark({id:'PO-7'}))")),J({mark:{priority:'urgent'},markOk:true}));
  }
  s.section('"Print all" gives the one-page final PO');
  {
    const src=fs.readFileSync(path.join(ROOT,'js/po-sheet.js'),'utf8'),b=harness.loadApp({files:['js/po-sheet.js'],currentPage:'x'}),got=[];
    b.ctx.window.printPapers=async o=>{got.push(...await o.items());return true;};
    b.run("poPrintReadBundles=async()=>({ok:true,list:[]});_poPdfData=()=>({documentNumber:'PO-7'});poPrintFinalNow=(po,rb)=>({id:po.id,from:rb});gpxPdfExtras=()=>({barcodeText:'PO-7'});_gpPdfType=()=>'garments';poPrintRecord=async()=>'';showToast=()=>{};");
    await b.run("povPrintAll({id:'PO-7',cutQty:{S:5}},[{pass:{id:'GP-1'}},{job:{kind:'printing'},pass:{id:'GP-2'}},{job:{kind:'embroidery'}}])");
    s.eq('the final sheet, then the vendor pass, then the fabric pass',J(got.map(x=>[x.type,x.data.final&&x.data.final.id||'',x.data.id||'',x.data.barcodeText||''])),J([['po','PO-7','',''],['gate-pass','','GP-2','PO-7'],['gate-pass','','GP-1','PO-7']]));
    s.ok('nothing of the old print is asked for',!/poPrintOutside|poPrintFlow2Extras/.test(src));
  }
  return s;
};
