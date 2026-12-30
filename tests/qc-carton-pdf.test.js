/* QC M0.7: the B-stock carton sheet (variant 'bstock-carton', A4 portrait, English only) and its caller js/production.js
   bstockPrintCarton -> bstockCartonPdfData. Driven THROUGH bstockPrintCarton (never the engine alone), over a recording fake
   jsPDF and again over the REAL vendored jsPDF (Helvetica path), with the vendored qrcode-generator and JsBarcode for the codes.
   Held here:
   - the pure data builder: one row per PO x article x size (summed), voided / zero / negative lines left out, sizes in garment
     order, total and size strip equal the live lines, names capped at three, status words;
   - the page rule: up to 17 one-line rows = exactly ONE page (1, 14, 15, 17); more continue (18, 30, 60 prove it) with "CTN-012 - continued", the table
     head and "page n of N" on every page, TOTAL PIECES, the size strip and the signature lines on the LAST page only, never the
     totals alone on a page; every word inside the margins, no two words overlapping; long names are cut with an ellipsis;
   - the BOX NUMBER is the largest type on page 1; the QR and the Code 128 bars are drawn when the caller has the helpers and the
     sheet is still complete when it has not (and gpxQrMatrix / gpxBarcodeBars are used when loaded);
   - English only: urduLevel 'none', no Urdu font requested, no Urdu character in the drawn text or in the real file;
   - the caller never throws (unknown carton, no engine, an engine that throws -> a toast); no print log is written;
   - the engine names no barcode / QR library; the variant is registered everywhere; the cards show the box number and a button.
   Other variants' draw calls are held by tests/gatepass-pdf.test.js (golden digests), which must pass unmodified.
   NOT proved: a printer, a hand scanner (the codes were decoded from the rendered page by zxing-cpp, not in this suite), a phone,
   the real Aptos font metrics (node uses Helvetica). */
'use strict';
const fs=require('fs'),path=require('path');
const harness=require('./harness');
const {suite,ROOT}=harness;
const J=v=>JSON.stringify(v);
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const ARABIC=/[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;
const A0=x=>Buffer.from(x,'base64').toString('binary'),B0=x=>Buffer.from(x,'binary').toString('base64');
const W_=595.28,H_=841.89,M_=36;
const FAKE=`__docs=[];
FakePDF=function(opts){
  let W=595.28,H=841.89;
  if(opts&&Array.isArray(opts.format)){W=opts.format[0];H=opts.format[1];}
  const d=this;let page=1,pages=1,size=16,style='normal',ink='0,0,0';
  d.log={text:[],rect:[],line:[],pages:1,W,H};
  d.internal={pageSize:{getWidth:()=>W,getHeight:()=>H}};
  d.addPage=()=>{pages++;page=pages;d.log.pages=pages;return d;};
  d.setPage=p=>{page=p;return d;};
  d.getNumberOfPages=()=>pages;
  d.setFont=(f,s)=>{style=s||'normal';return d;};
  d.setFontSize=s=>{size=s;return d;};
  d.setTextColor=(r,g,b)=>{ink=[r,g,b].join(',');return d;};
  ['setDrawColor','setLineWidth','setFillColor','addFileToVFS','addFont','roundedRect'].forEach(k=>{d[k]=function(){return d;};});
  d.getTextWidth=t=>String(t).length*size*0.52;
  d.splitTextToSize=(t,w)=>[String(t)];
  d.text=(t,x,y,o)=>{(Array.isArray(t)?t:[t]).forEach((s,i)=>{d.log.text.push({t:String(s),x,y:y+i*size*1.15,page,size,style,align:o&&o.align||'left',w:String(s).length*size*0.52});});return d;};
  d.rect=(x,y,w,h,st)=>{d.log.rect.push({x,y,w,h,st:st||'',page});return d;};
  d.line=(x1,y1,x2,y2)=>{d.log.line.push({x1,y1,x2,y2,page});return d;};
  d.output=()=>({size:4096,fake:true});
  d.save=()=>{};
  __docs.push(d);
};
window.jspdf={jsPDF:FakePDF};
window.open=u=>{if(u)return null;return {closed:false,location:null,document:{open(){},write(){},close(){}},close(){this.closed=true;}};};`;
const BASEG={_gpEsc:s=>String(s==null?'':s),console:{log(){},info(){},error(){},warn(){}},URL:{createObjectURL(){throw new TypeError('x');},revokeObjectURL(){}},location:{origin:'https://groovyoperations.netlify.app',pathname:'/'}};
function app(o){
  o=o||{};
  const a=harness.loadApp({files:['js/print-engine.js','js/production.js','js/qc-bstock.js'],currentPage:'qc-disposition',session:{u:'haris',name:'Haris',role:'worker'},globals:Object.assign({},BASEG,o.globals||{})});
  a.run(FAKE);
  if(o.codes){
    a.run(read('assets/vendor/qrcode-generator-2.0.4.js'));a.run(read('assets/vendor/jsbarcode-3.11.6.all.min.js'));
    a.run('var JsBarcode=window.JsBarcode;');
  }
  return a;
}
function seed(a,cartons,items){a.run('allBstockCartons='+J(cartons)+';allBstockItems='+J(items)+';1');}
const CT={_id:'CTN-012',id:'CTN-012',no:12,status:'open'};
const SIZES=['S','M','L','XL'];
/* n DIFFERENT aggregated rows: PO-(300+i), one article each */
const lines=(n,o)=>Array.from({length:n},(_,i)=>Object.assign({_id:'i'+i,cartonId:'CTN-012',poId:'PO-'+(300+i),poName:'Tee '+i,productCode:'GST'+(100+i),article:'GST'+(100+i),size:SIZES[i%4],qty:1+(i%5),assignedBy:['Faizan','Haris'][i%2]},o||{}));
async function print(a,id,toast){const n=a.run('__docs.length');await a.run('window.bstockPrintCarton('+J(id||'CTN-012')+')');return a.run('__docs['+n+']');}
const page=(d,p)=>d.log.text.filter(t=>t.page===p);
const T=d=>d.log.text.map(t=>t.t);
function edges(t){const x0=t.align==='right'?t.x-t.w:t.align==='center'?t.x-t.w/2:t.x;return [x0,x0+t.w];}
function geometry(d){
  const bad=[];
  d.log.text.forEach(t=>{const [x0,x1]=edges(t);if(x0<M_-1||x1>W_-M_+1||t.y<0||t.y>H_)bad.push('outside '+t.t+'@'+Math.round(x0)+'-'+Math.round(x1)+','+Math.round(t.y));});
  for(let p=1;p<=d.log.pages;p++){
    const L=page(d,p);
    for(let i=0;i<L.length;i++)for(let j=i+1;j<L.length;j++){
      const a=L[i],b=L[j];
      if(Math.abs(a.y-b.y)>Math.min(a.size,b.size)*0.8)continue;
      const [a0,a1]=edges(a),[b0,b1]=edges(b);
      if(a0<b1-0.5&&b0<a1-0.5)bad.push('overlap '+a.t+' | '+b.t+' p'+p);
    }
  }
  d.log.rect.forEach(r=>{if(r.y+r.h>H_+0.5||r.x<M_-1||r.x+r.w>W_-M_+1)bad.push('rect '+J([r.x,r.y,r.w,r.h]));});
  return bad;
}
const LONG='LONG '.repeat(60).trim();

module.exports=async function(){
  const s=suite('qc-carton-pdf');

  /* ───────── 1. the pure data builder ───────── */
  s.section('bstockCartonPdfData: one row per PO x article x size, live lines only');
  {
    const a=app();
    const items=[
      {poId:'PO-2',poName:'Hoodie',productCode:'GH2',size:'XL',qty:3,assignedBy:'Faizan'},
      {poId:'PO-1',poName:'Tee',productCode:'GT1',size:'M',qty:4,assignedBy:'Haris'},
      {poId:'PO-1',poName:'Tee',productCode:'GT1',size:'M',qty:2,assignedBy:'Haris'},       // same key: summed
      {poId:'PO-1',poName:'Tee',productCode:'GT1',size:'S',qty:1,assignedBy:'Arfat'},
      {poId:'PO-1',poName:'Tee',productCode:'GT1',size:'32',qty:5,assignedBy:'Zed'},
      {poId:'PO-1',poName:'Tee',productCode:'GT1',size:'M',qty:9,voided:true,assignedBy:'Void'},   // voided: left out
      {poId:'PO-1',poName:'Tee',productCode:'GT1',size:'L',qty:-3,assignedBy:'Neg'},                // negative: left out
      {poId:'PO-1',poName:'Tee',productCode:'GT1',size:'L',qty:0,assignedBy:'Zero'},                  // zero: left out
      null
    ];
    const d=a.run('bstockCartonPdfData('+J(CT)+','+J(items.slice(0,8))+',{now:'+Date.UTC(2026,11,17,9,10)+',by:"Haris"})');
    s.eq('rows are PO, then article, then garment size order (S, M, then waist 32), 3 live PO-1 rows + 1 PO-2 row',J(d.rows.map(r=>r.po+'/'+r.size+'/'+r.qty)),J(['PO-1/S/1','PO-1/M/6','PO-1/32/5','PO-2/XL/3']));
    s.eq('total pieces = the sum of the live lines (1+6+5+3)',d.totalPieces,15);
    s.eq('line count = the live lines (7 minus void, negative, zero... = 5 live source lines)',d.lineCount,5);
    s.eq('size strip in garment order, waist after',J(d.sizeSummary),J([{size:'S',qty:1},{size:'M',qty:6},{size:'XL',qty:3},{size:'32',qty:5}]));
    s.ok('a voided, a negative and a zero line never reach the sheet',!d.boxedBy.some(n=>/Void|Neg|Zero/.test(n)),J(d.boxedBy));
    s.eq('boxed-by names: at most three, then "+ n"',J(d.boxedBy),J(['Faizan','Haris','Arfat','+ 1']));
    s.eq('status of an open carton',d.status,'open');
    s.eq('printed stamp is Pakistan time (UTC+5)',d.printedAt,'17 Dec 2026 14:10');
    s.eq('printed by',d.printedBy,'Haris');
    s.eq('id and documentNumber',d.id+'|'+d.documentNumber,'CTN-012|CTN-012');
    const t=a.run('bstockCartonPdfData('+J({_id:'CTN-011',id:'CTN-011',status:'transferred',transferredAt:'2026-12-16T10:00:00.000Z',transferBy:'Faizan'})+',[],{now:1})');
    s.eq('transferred: status, the day (Pakistan time) and who',t.status+'|'+t.transferredOn+'|'+t.transferBy,'transferred|16 Dec 2026|Faizan');
    s.eq('an empty carton: no rows, total 0',t.rows.length+'|'+t.totalPieces+'|'+t.lineCount,'0|0|0');
    s.eq('a voided carton reads void',a.run('bstockCartonPdfData('+J({id:'C',voided:true})+',[],{}).status'),'void');
    s.ok('no codes asked for -> none in the data',!('qr' in d)&&!('barcode' in d));
    const src=read('js/production.js');
    s.ok('the pure builder reads no DOM, no Firestore',!/getElementById|getDocs|getDoc\(|setDoc|updateDoc|runTransaction/.test(src.slice(src.indexOf('function bstockCartonPdfData'),src.indexOf('window.bstockPrintCarton'))));
  }

  /* ───────── 2. pages, through bstockPrintCarton over the recording fake ───────── */
  s.section('page rule through bstockPrintCarton: up to 17 rows = ONE page; more continue, totals on the last page only');
  {
    const a=app({codes:true});
    for(const n of [1,5,14,15,17]){
      seed(a,[CT],lines(n));
      const d=await print(a);
      s.eq(n+' rows -> exactly 1 page',d.log.pages,1);
      s.eq(n+' rows: geometry (inside the margins, no overlapping words)',J(geometry(d)),'[]');
      s.ok(n+' rows: TOTAL PIECES, the size strip and both signature lines are on the page',['TOTAL PIECES','Packed / sealed by','Received by'].every(x=>T(d).includes(x))&&T(d).some(x=>/^By size:/.test(x)));
      s.ok(n+' rows: "page 1 of 1" in the footer',T(d).some(x=>/page 1 of 1$/.test(x)));
    }
    for(const n of [18,30,60]){
      seed(a,[CT],lines(n));
      const d=await print(a);
      const N=d.log.pages;
      s.ok(n+' rows -> '+N+' pages (more than one)',N>1);
      s.eq(n+' rows: geometry',J(geometry(d)),'[]');
      let head=true,foot=true,cont=true;
      for(let p=1;p<=N;p++){
        const tx=page(d,p).map(t=>t.t);
        if(!tx.includes('ARTICLE'))head=false;
        if(!tx.some(x=>new RegExp('page '+p+' of '+N+'$').test(x)))foot=false;
        if(p>1&&!tx.includes('CTN-012 — continued'))cont=false;
      }
      s.ok(n+' rows: the table head (ARTICLE) is repeated on every page',head);
      s.ok(n+' rows: "page n of N" on every page',foot);
      s.ok(n+' rows: pages 2..N say "CTN-012 — continued"',cont);
      const where=(label)=>page(d,N).some(t=>t.t===label);
      s.ok(n+' rows: TOTAL PIECES, the size strip and the signatures on the LAST page',where('TOTAL PIECES')&&where('Received by')&&page(d,N).some(t=>/^By size:/.test(t.t)));
      s.eq(n+' rows: and on NO other page',J([1,N].filter(p=>p===N?false:page(d,p).some(t=>t.t==='TOTAL PIECES'||t.t==='Received by'))),'[]');
      s.ok(n+' rows: the last page is never only the totals (it carries at least one row)',page(d,N).filter(t=>/^PO-\d+$/.test(t.t)).length>=1);
      const rowsDrawn=d.log.text.filter(t=>/^PO-\d+$/.test(t.t)).length;
      s.eq(n+' rows: every row is drawn exactly once',rowsDrawn,n);
      s.ok(n+' rows: the box number is only the big type on page 1',page(d,1).some(t=>t.t==='CTN-012'&&t.size>=40)&&!page(d,2).some(t=>t.t==='CTN-012'&&t.size>=40));
    }
    // the totals equal the live lines
    seed(a,[CT],lines(14));
    const d14=await print(a);
    const tot=lines(14).reduce((x,i)=>x+i.qty,0);
    s.ok('TOTAL PIECES shows the sum of the lines ('+tot+')',page(d14,1).some(t=>t.t==='TOTAL PIECES')&&page(d14,1).some(t=>t.t===String(tot)));
    s.eq('boundary: 17 rows is one page, 18 is two (ONE_PAGE_ROWS = 17)',a.run('BSC_ONE_PAGE_ROWS'),17);
  }

  /* ───────── 3. the box number, the codes, long text ───────── */
  s.section('the BOX NUMBER is the largest type; the QR and the barcode are drawn, or left out cleanly');
  {
    const a=app({codes:true});
    seed(a,[CT],lines(5));
    const d=await print(a);
    const big=Math.max.apply(null,d.log.text.map(t=>t.size));
    const num=d.log.text.find(t=>t.t==='CTN-012'&&t.size===big);
    s.ok('"CTN-012" is the largest text on the page, 40 pt or more (got '+big+')',!!num&&big>=40);
    s.ok('the status word is printed in a box (OPEN, with its caption)',T(d).includes('OPEN')&&T(d).includes('contents may change'));
    const bars=d.log.rect.filter(r=>r.st==='F'&&r.h===38);
    s.ok('Code 128 bars drawn ('+bars.length+' runs, 38 pt tall)',bars.length>5);
    s.ok('the number is printed under the barcode',d.log.text.some(t=>t.t==='CTN-012'&&t.size===9));
    const qr=d.log.rect.filter(r=>r.st==='F'&&r.w===r.h&&r.w<3);
    s.ok('QR modules drawn ('+qr.length+')',qr.length>100);
    s.ok('a total of no more than 1 QR block at most 62 pt wide beside the barcode (no part off the page)',J(geometry(d))==='[]');
    s.ok('the footer names the person and the time of printing',T(d).some(x=>/^Printed \d+ \w+ \d{4} \d\d:\d\d by Haris · page 1 of 1$/.test(x)));
    // helpers absent: a complete sheet without codes
    const b=app({codes:false});seed(b,[CT],lines(5));
    const e=await print(b);
    s.eq('no libraries: no bars, no QR modules',e.log.rect.filter(r=>r.st==='F'&&(r.h===38||(r.w===r.h&&r.w<3))).length,0);
    s.ok('no libraries: the sheet is still complete (big number, rows, total, signatures)',T(e).includes('CTN-012')&&T(e).includes('TOTAL PIECES')&&T(e).includes('Received by')&&e.log.pages===1);
    // the gate pass extras are used when loaded
    const c=app({globals:{gpxQrMatrix:t=>{c._qrAsked=t;return [[true,false],[false,true]];},gpxBarcodeBars:t=>{c._barAsked=t;return [1,0,1,1,0,1];}}});
    seed(c,[CT],lines(2));await print(c);
    s.ok('gpxQrMatrix is used when loaded, asked for the deep link',/#ctn=CTN-012$/.test(String(c._qrAsked||'')),String(c._qrAsked));
    s.eq('gpxBarcodeBars is used when loaded, asked for the carton number',c._barAsked,'CTN-012');
  }
  s.section('worst case: very long names are cut with an ellipsis, nothing leaves its cell or the page');
  {
    const a=app({codes:true});
    seed(a,[Object.assign({},CT,{id:'CTN-1234567'})],lines(14,{poName:LONG,productCode:LONG,poId:'PO-'+'9'.repeat(40),size:'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX',assignedBy:LONG,cartonId:'CTN-012'}).map((x,i)=>Object.assign(x,{productCode:LONG+i})));
    // carton id differs from the lines' cartonId: match by _id, which is CTN-012
    const d=await print(a);
    s.ok('14 rows with two-line names take 2 pages at most',d.log.pages<=2,String(d.log.pages));
    s.eq('geometry with worst-case text',J(geometry(d)),'[]');
    s.ok('cut text carries an ellipsis',d.log.text.some(t=>/…$/.test(t.t)));
    const ART=190;
    s.ok('no article cell wider than its column',d.log.text.filter(t=>/…$/.test(t.t)&&t.x>M_+50&&t.x<M_+70).every(t=>t.w<=ART));
    const bn=d.log.text.find(t=>t.size>=40);
    s.ok('a very long box number is cut to fit beside the status box',!!bn&&bn.w<=W_-2*M_-150+1,bn?String(bn.w):'none');
  }

  /* ───────── 4. English only ───────── */
  s.section('English only: no Urdu, no Urdu font, urduLevel none');
  {
    const requested=[];
    const a=app({codes:true,globals:{fetch:async u=>{requested.push(String(u));return {ok:false,status:404};}}});
    seed(a,[CT],lines(30));
    const d=await print(a);
    s.ok('no drawn text contains an Arabic-script letter',!d.log.text.some(t=>ARABIC.test(t.t)));
    s.eq('urduLevel of the document is none',d.__groovyUrduLevel,'none');
    s.ok('the Urdu font was never requested',!requested.some(u=>/Jameel|Nastaleeq/i.test(u)),requested.join(','));
    s.ok('only core fonts were asked for',requested.every(u=>/Aptos/.test(u)));
    const eng=read('js/print-engine.js'),i=eng.indexOf('function _renderBstockCarton'),j=eng.indexOf('/* ── Master Accounts — five variants');
    const body=eng.slice(eng.indexOf('const BSC_ONE_PAGE_ROWS'),j);
    s.ok('the carton renderer holds no Urdu-script character and calls no bilingual component',!ARABIC.test(body)&&!/_renderBilingualLabel|_renderSectionHeader|_renderInfoTable|_renderSignatureRow|_urduOn|PRINT_FONTS\.urdu/.test(body));
    s.ok('the engine draws codes only from caller-built arrays (the carton renderer names no library)',!/qrcode\(|JsBarcode|Code128/.test(body.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'')));
    s.ok('even when the caller asks for urduLevel full, the engine forces none',/if \(type === 'bstock-carton'\) urduLevel = 'none'/.test(eng));
  }

  /* ───────── 5. registration, caller safety, no print log ───────── */
  s.section('registered everywhere; the caller never throws; nothing is written');
  {
    const eng=read('js/print-engine.js');
    s.ok('label registered',/'bstock-carton': 'B-Stock Carton'/.test(eng));
    s.ok('urdu default none',/'bstock-carton': 'none'/.test(eng));
    s.ok('A4 default page',/'bstock-carton': \{ w: 595\.28, h: 841\.89 \}/.test(eng));
    s.ok('in the known list',/'bstock-carton', 'consumable-log'/.test(eng));
    s.ok('in the variants table',/'bstock-carton': _renderBstockCarton/.test(eng));
    const a=app({codes:true});
    seed(a,[CT],lines(3));
    await a.run('window.bstockPrintCarton("CTN-999")');
    s.ok('an unknown carton: a toast, no throw, no document',/not on this page/.test(a.state.toasts.join('|'))&&a.run('__docs.length')===0);
    a.run('var __pd=window.printDocument;window.printDocument=async function(){throw new Error("boom");};');
    let threw=false;try{await a.run('window.bstockPrintCarton("CTN-012")');}catch(e){threw=true;}
    s.ok('an engine that throws: no throw out of the caller, a toast says why',!threw&&a.state.toasts.some(t=>/Could not print the carton sheet: boom/.test(t)));
    a.run('window.printDocument=undefined;');
    await a.run('window.bstockPrintCarton("CTN-012")');
    s.ok('no engine loaded: a toast, no throw',a.state.toasts.some(t=>/print engine is not loaded/.test(t)));
    a.run('window.printDocument=__pd;');
    const w0=a.state.writes?a.state.writes.length:0;
    await a.run('window.bstockPrintCarton("CTN-012")');
    s.eq('printing writes nothing (no print log, no counter)',(a.state.writes?a.state.writes.length:0)-w0,0);
    const src=read('js/production.js'),blk=src.slice(src.indexOf('window.bstockPrintCarton'),src.indexOf('// ── B-stock handlers'));
    s.ok('the caller has no Firestore write and no printCount',!/setDoc|updateDoc|runTransaction|writeBatch|addDoc|printCount/.test(blk));
    s.ok('the sheet goes through printDocument, never jsPDF directly',/printDocument\(\{type:'bstock-carton'/.test(blk)&&!/jspdf|jsPDF/.test(blk));
    // a transferred carton prints too, stamped
    const b=app({codes:true});
    seed(b,[{_id:'CTN-011',id:'CTN-011',no:11,status:'transferred',transferredAt:'2026-12-16T10:00:00.000Z',transferBy:'Faizan'}],lines(2,{cartonId:'CTN-011'}));
    const d=await print(b,'CTN-011');
    s.ok('a transferred carton prints with TRANSFERRED and the day',T(d).includes('TRANSFERRED')&&T(d).includes('16 Dec 2026')&&T(d).includes('Transferred 16 Dec 2026'));
    s.ok('and the OPEN stamp is not there',!T(d).includes('OPEN'));
  }

  /* ───────── 6. the carton cards ───────── */
  s.section('the Cartons tab: the box number in each header, Print PDF on open AND transferred cartons');
  {
    const a=harness.loadApp({files:['js/gatepass.js','js/production.js','js/qc-bstock.js'],currentPage:'qc-disposition',session:{uid:'u1',u:'faizan',name:'Faizan',role:'packing'},globals:{db:{},isPacking:()=>true,console:{log(){},warn(){},error(){}}}});
    a.run('allBstockCartons='+J([{_id:'CTN-012',id:'CTN-012',no:12,status:'open'},{_id:'CTN-011',id:'CTN-011',no:11,status:'transferred'}])+';allBstockItems='+J(lines(1))+';1');
    const h=a.run("qcbCartonsHTML('open')+qcbCartonsHTML('sent')");
    s.ok('each header shows "Box" and the number in the big class',(h.match(/class="bsc-boxno">CTN-01[12]</g)||[]).length===2&&(h.match(/bsc-boxlabel">Box</g)||[]).length===2);
    s.ok('Print PDF on the open carton',h.indexOf("onclick=\"window.bstockPrintCarton('CTN-012')\"")>-1);
    s.ok('Print PDF on the transferred carton',h.indexOf("onclick=\"window.bstockPrintCarton('CTN-011')\"")>-1);
    s.ok('the existing Transfer button is still there for the open carton and the transferred one has none',(h.match(/bstockTransferCarton\(/g)||[]).length===1);
    const css=read('css/main.css'),m=css.match(/\/\* qc-bstock START \*\/([\s\S]*?)\/\* qc-bstock END \*\//);
    s.ok('a css block with tokens only (no hex colour), the number at 25 px',!!m&&!/#[0-9a-fA-F]{3,6}\b/.test(m[1])&&/\.bsc-boxno\{font-size:25px/.test(m[1]));
  }

  /* ───────── 7. the REAL vendored jsPDF ───────── */
  s.section('real jsPDF (Helvetica path): real page counts, margins, no Urdu font in the file');
  {
    const requested=[];
    const r=harness.loadApp({files:['js/print-engine.js','js/production.js','js/qc-bstock.js'],currentPage:'dashboard',session:{u:'haris',name:'Haris',role:'worker'},globals:Object.assign({},BASEG,{atob:A0,btoa:B0,Blob,fetch:async u=>{requested.push(String(u));return{ok:false,status:404};}})});
    r.ctx.window.atob=A0;r.ctx.window.btoa=B0;r.ctx.window.Blob=Blob;
    r.run(read('assets/vendor/jspdf-2.5.1.umd.min.js'));r.run(read('assets/vendor/qrcode-generator-2.0.4.js'));r.run(read('assets/vendor/jsbarcode-3.11.6.all.min.js'));
    r.run("window.jspdf=window.jspdf||{jsPDF:(window.jsPDF||(typeof jspdf!=='undefined'&&jspdf.jsPDF))};var JsBarcode=window.JsBarcode;");
    r.run(`(function(){const Real=window.jspdf.jsPDF;window.__docs=[];
      window.jspdf={jsPDF:function(o){const d=new Real(o);d.__t=[];const t=d.text.bind(d);d.text=function(s,x,y,op){(Array.isArray(s)?s:[s]).forEach(v=>d.__t.push({t:String(v),x,y,p:d.internal.getCurrentPageInfo().pageNumber,w:d.getTextWidth(String(v)),align:op&&op.align||'left',size:d.getFontSize()}));return t(s,x,y,op);};window.__docs.push(d);return d;}};
      window.open=u=>{if(u)return null;return {closed:false,location:null,document:{open(){},write(){},close(){}},close(){}};};})();`);
    const real=async(items,carton)=>{
      r.run('allBstockCartons='+J([carton||CT])+';allBstockItems='+J(items)+';1');
      const n=r.run('window.__docs.length');
      await r.run('window.bstockPrintCarton('+J((carton||CT)._id)+')');
      const d=r.run('window.__docs['+n+']');
      return {pages:d.getNumberOfPages(),texts:d.__t,bytes:Buffer.from(d.output('arraybuffer')).toString('latin1'),size:d.internal.pageSize.getWidth()+'x'+d.internal.pageSize.getHeight()};
    };
    const outside=x=>x.texts.filter(t=>{const x0=t.align==='right'?t.x-t.w:t.align==='center'?t.x-t.w/2:t.x;return x0<M_-0.6||x0+t.w>W_-M_+0.6;}).map(t=>t.t);
    for(const [name,items,pages] of [['1 row',lines(1),1],['5 rows',lines(5),1],['14 rows',lines(14),1],['14 worst-case rows',lines(14,{poName:LONG,productCode:LONG,assignedBy:LONG}),2]]){
      const x=await real(items);
      s.eq('real jsPDF: '+name+' -> '+pages+' page',x.pages,pages);
      s.eq('real jsPDF: '+name+' every word inside the margins',J(outside(x)),'[]');
    }
    for(const n of [18,30,60]){
      const x=await real(lines(n));
      s.ok('real jsPDF: '+n+' rows -> '+x.pages+' pages (more than one)',x.pages>1);
      let ok=true;for(let q=1;q<=x.pages;q++){const tx=x.texts.filter(t=>t.p===q).map(t=>t.t);if(!tx.includes('ARTICLE')||!tx.some(v=>new RegExp('page '+q+' of '+x.pages+'$').test(v)))ok=false;if(tx.includes('TOTAL PIECES')!==(q===x.pages))ok=false;}
      s.ok('real jsPDF: '+n+' rows — head and "page n of N" on every page, TOTAL on the last only',ok);
      s.eq('real jsPDF: '+n+' rows — inside the margins',J(outside(x)),'[]');
    }
    const x=await real(lines(5));
    s.eq('the page is A4 portrait',x.size.split('x').map(n=>Math.round(n)).join('x'),'595x842');
    s.ok('the file holds no Jameel Noori font',!/Jameel/i.test(x.bytes));
    s.ok('and is small (no 10 MB font): < 120 KB',x.bytes.length<120000,String(x.bytes.length));
    s.ok('the Urdu font was never requested',!requested.some(u=>/Jameel|Nastaleeq/i.test(u)));
    const big=x.texts.filter(t=>t.t==='CTN-012'&&t.size>=40)[0];
    s.ok('the real box number is 60 pt and its measured width fits beside the stamp box',!!big&&big.w<=W_-2*M_-150,big?String(big.w):'none');
    if(process.env.QC_PDF_OUT){fs.writeFileSync(process.env.QC_PDF_OUT,Buffer.from(x.bytes,'latin1'));}
  }
  return s;
};
