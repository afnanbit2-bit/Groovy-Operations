/* QC flow v1, paper first: the tally pad (js/qc-v1-tally.js) and the printed sheets (js/qc-v1-sheets.js, drawn by js/print-engine.js types 'qc-clear' (A4 landscape) and 'qc-day').
   Holds: the pad's maths (whole numbers, never below 0, +1 / -1 for each size, totals); that a tap only FILLS the Size list and the count box and lets the screen hear an
   'input' event (nothing is saved, no writer is called); that switching size keeps every size's count; the clearance sheet data built from a PO (working: sizes, bundle lines, spare lines; record: lines by day and size, totals, the check, the cleared block) and the daily reports
   (a day, PKT, summed by PO and size); that every Urdu word sits in ONE table, each flagged unchecked, and the English foot line follows the flags; that the sheets draw on A4 (landscape for the clearance sheet) with the
   boxes and words the brief names, and never hand Urdu to doc.text. Made-up POs only. Not seen on a printer. */
'use strict';
const fs=require('fs'),path=require('path');
const harness=require('./harness'),domkit=require('./ph-dom.js');
const {suite,ROOT}=harness;
const J=v=>JSON.stringify(v);
const ARABIC=/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');

const FAKE=`__docs=[];
FakePDF=function(opts){
  let W=595.28,H=841.89;if(opts&&opts.orientation==='landscape'){W=841.89;H=595.28;}
  const d=this;let page=1,pages=1,size=16,style='normal',ink='0,0,0';
  d.log={text:[],rect:[],line:[],images:[],pages:1};
  d.internal={pageSize:{getWidth:()=>W,getHeight:()=>H}};
  d.addPage=()=>{pages++;page=pages;d.log.pages=pages;return d;};
  d.setPage=p=>{page=p;return d;};
  d.getNumberOfPages=()=>pages;
  d.setFont=(f,s)=>{style=s||'normal';return d;};
  d.setFontSize=s=>{size=s;return d;};
  d.setTextColor=(r,g,b)=>{ink=[r,g,b].join(',');return d;};
  ['setDrawColor','setLineWidth','setFillColor','addFileToVFS','addFont','roundedRect'].forEach(k=>{d[k]=function(){return d;};});
  d.getTextWidth=t=>String(t).length*size*0.5;
  d.splitTextToSize=(t,w)=>[String(t)];
  d.text=(t,x,y,o)=>{(Array.isArray(t)?t:[t]).forEach(s=>{d.log.text.push({t:String(s),x,y,page,size,style,ink,align:o&&o.align||'left'});});return d;};
  d.rect=(x,y,w,h,st)=>{d.log.rect.push({x,y,w,h,st:st||'',page});return d;};
  d.line=(x1,y1,x2,y2)=>{d.log.line.push({x1,y1,x2,y2,page});return d;};
  d.addImage=(url,fmt,x,y,w,h)=>{d.log.images.push({url,x,y,w,h,page});return d;};
  d.output=()=>({size:4096,fake:true});
  d.save=()=>{};
  __docs.push(d);
};
window.jspdf={jsPDF:FakePDF};
window.open=u=>{if(u)return null;return {closed:false,location:null,document:{open(){},write(){},close(){}},close(){this.closed=true;}};};`;

const PO={id:'PO-9001',name:'Example crew tee black',code:'EX001',cutQty:{S:24,M:36,L:24,XL:12}};
const TICKETS=[{id:'B-01',size:'S',exp:12},{id:'B-02',size:'S',exp:12},{id:'3',size:'M',exp:12},{id:'4',size:'M',exp:12},{id:'5',size:'M',exp:12},{id:'6',size:'L',exp:12},{id:'7',size:'L',exp:12},{id:'8',size:'XL',exp:12}];
const PIC={dataUrl:'data:image/png;base64,iVBORw0KGgo=',w:160,h:90,fontPx:72};

function engine(){
  const e=harness.loadApp({files:['js/print-engine.js','js/qc-v1-sheets.js','js/qc-v1-tally.js'],currentPage:'dashboard',globals:{console:{log(){},info(){},error(){},warn(){}},URL:{createObjectURL(){throw new TypeError('x');},revokeObjectURL(){}}}});
  e.run(FAKE);
  return e;
}
async function draw(e,type,data){
  const n=e.run('__docs.length');
  await e.run('window.printDocument('+J({type:type,filename:'s.pdf',deliver:'blob',data:data})+')');
  return e.run('__docs['+n+']');
}
const pure=(e,code)=>JSON.parse(e.run('JSON.stringify('+code+')'));

module.exports=async function(){
  const s=suite('qc-v1-tally');
  const e=engine();

  s.section('pad maths');
  s.eq('a whole number stays',pure(e,'qcvtClamp(7)'),7);
  s.eq('below 0 is 0',pure(e,'qcvtClamp(-3)'),0);
  s.eq('a fraction is cut down',pure(e,'qcvtClamp(4.9)'),4);
  s.eq('text that is not a number is 0',pure(e,'qcvtClamp("abc")'),0);
  s.eq('nothing is 0',pure(e,'qcvtClamp(undefined)'),0);
  s.eq('five digits at most',pure(e,'qcvtClamp(1e9)'),99999);
  s.eq('+1',pure(e,'qcvtTap(4,1)'),5);
  s.eq('-1',pure(e,'qcvtTap(4,-1)'),3);
  s.eq('-1 at 0 stays 0',pure(e,'qcvtTap(0,-1)'),0);
  s.eq('+1 on a broken count starts from 0',pure(e,'qcvtTap("x",1)'),1);
  s.eq('+1 at the top stays at the top',pure(e,'qcvtTap(99999,1)'),99999);
  s.eq('the total adds every size',pure(e,'qcvtTotal({S:5,M:7,L:0})'),12);
  s.eq('an empty store totals 0',pure(e,'qcvtTotal({})'),0);
  s.eq('the running line names the sizes that have a count',pure(e,'qcvtLine({S:5,M:7,L:0},["S","M","L"])'),'Running count 12 (S 5, M 7).');
  s.eq('the running line when nothing is counted',pure(e,'qcvtLine({},["S"])'),'Nothing tallied yet.');
  s.eq('a whole count box text',pure(e,'qcvtWhole(" 12 ")'),12);
  s.eq('an empty count box is not a number',pure(e,'qcvtWhole("")'),null);
  s.eq('a count box with letters is not a number',pure(e,'qcvtWhole("1a")'),null);

  s.section('choosing another size');
  let r=pure(e,'qcvtSwitch({M:12},"M","L","12")');
  s.eq('the count box shows the new size, empty when it has none',r.text,'');
  s.eq('the old size keeps its count',r.store.M,12);
  r=pure(e,'qcvtSwitch({M:12,L:5},"M","L","12")');
  s.eq('a size with a count shows it',r.text,'5');
  r=pure(e,'qcvtSwitch({},"","L","9")');
  s.eq('a number typed before a size was chosen moves to that size',r.store.L,9);
  s.eq('... and stays in the box',r.text,'9');
  r=pure(e,'qcvtSwitch({M:12},"M","M","12")');
  s.eq('the same size again changes nothing',r.text,'12');
  r=pure(e,'qcvtSwitch({M:3},"M","","3")');
  s.eq('"Choose" again leaves the box alone',r.text,'3');

  s.section('the pad on a screen: it fills the boxes and saves nothing');
  {
    const app=harness.loadApp({files:['js/qc-v1-ui.js','js/qc-v1-tally.js'],currentPage:'qc-dept',globals:{console:{log(){},info(){},error(){},warn(){}}}});
    const ctx=app.ctx,dom=domkit.install(ctx),mk=ctx.document.createElement;
    ctx.document.createElement=t=>{const n=mk(t);n.dispatchEvent=ev=>{dom.dispatch(n,ev.type,ev);return true;};return n;};
    const writes=[];['phQcAddLot','phQcVoidLot','qcRecord'].forEach(k=>{ctx[k]=function(){writes.push(k);};});
    const heard=[];
    const sel=ctx.qcsSelect({options:[{v:'',label:'Choose'},{v:'S',label:'S'},{v:'M',label:'M'},{v:'L',label:'L'}],value:'',on:v=>heard.push('size:'+v)});
    const inp=ctx.qcsInput({value:'',mode:'numeric',max:5,on:v=>heard.push('n:'+v)});
    const store={};
    const pad=ctx.qcvtPad({sizes:['S','M','L'],store,select:sel,input:inp});
    s.ok('a pad card is made',!!pad);
    const all=n=>[n].concat((n.children||[]).reduce((a,c)=>a.concat(all(c)),[]));
    const btn=(z,t)=>all(pad).filter(x=>x.tagName==='BUTTON').find(b=>b.getAttribute('aria-label')===(t+' size '+z));
    s.eq('a -1 and a +1 for each size',all(pad).filter(x=>x.tagName==='BUTTON').length,6);
    const click=b=>dom.click(b);
    click(btn('M','plus one'));click(btn('M','plus one'));click(btn('M','plus one'));
    s.eq('three taps on M: the count box says 3',inp.value,'3');
    s.eq('... the size list says M',sel.value,'M');
    s.eq('... the screen heard the size change and the numbers',heard.join(' '),'size:M n:1 n:2 n:3');
    click(btn('M','minus one'));
    s.eq('-1 takes one off',inp.value,'2');
    click(btn('L','plus one'));
    s.eq('a tap on another size switches the list and the box',sel.value+':'+inp.value,'L:1');
    s.eq('M keeps its count',store.M,2);
    click(btn('L','minus one'));click(btn('L','minus one'));
    s.eq('-1 at 0 stays 0, the box is empty',inp.value,'');
    s.eq('the store holds no negative',store.L,0);
    // typing into the box
    sel.value='S';dom.dispatch(sel,'change');
    s.eq('choosing S shows its (empty) count',inp.value,'');
    inp.value='14';dom.dispatch(inp,'input');
    s.eq('a typed number is kept for the size chosen',store.S,14);
    sel.value='M';dom.dispatch(sel,'change');
    s.eq('back on M: its tally is in the box',inp.value,'2');
    s.eq('S kept the typed number',store.S,14);
    s.eq('the running line adds every size',pad.textContent.indexOf('Running count 16 (S 14, M 2).')>-1,true);
    s.eq('no writer was called by any of it',writes.length,0);
    s.eq('the pad makes no card without its parts',ctx.qcvtPad({sizes:['S'],store:{},select:null,input:inp}),null);
  }

  s.section('the count is kept on this device until the lot is saved');
  {
    const mem={},ls={getItem:k=>(k in mem?mem[k]:null),setItem:(k,v)=>{mem[k]=String(v);},removeItem:k=>{delete mem[k];}};
    const app=harness.loadApp({files:['js/qc-v1-ui.js','js/qc-v1-tally.js'],currentPage:'qc-dept',globals:{localStorage:ls,console:{log(){},info(){},error(){},warn(){}}}});
    const ctx=app.ctx,dom=domkit.install(ctx),mk=ctx.document.createElement;
    ctx.document.createElement=t=>{const n=mk(t);n.dispatchEvent=ev=>{dom.dispatch(n,ev.type,ev);return true;};return n;};
    const make=store=>{const sel=ctx.qcsSelect({options:[{v:'',label:'Choose'},{v:'S',label:'S'},{v:'M',label:'M'}],value:'',on:()=>{}}),inp=ctx.qcsInput({value:'',mode:'numeric',max:5,on:()=>{}});return{sel,inp,store,pad:ctx.qcvtPad({sizes:['S','M'],store,select:sel,input:inp,key:'size:PO-1'})};};
    const all=n=>[n].concat((n.children||[]).reduce((a,c)=>a.concat(all(c)),[]));
    let a=make({});
    const plus=(x,z)=>dom.click(all(x.pad).filter(b=>b.tagName==='BUTTON').find(b=>b.getAttribute('aria-label')==='plus one size '+z));
    plus(a,'M');plus(a,'M');plus(a,'S');
    s.eq('taps are written to the device',JSON.stringify(JSON.parse(mem['grvy_qcvt:size:PO-1']).s),'{"M":2,"S":1}');
    const b=make({});   // the tab was refreshed: a new screen, an empty draft
    s.eq('the count comes back after a refresh',b.store.M+':'+b.store.S,'2:1');
    s.eq('the pad shows it',b.pad.textContent.indexOf('Running count 3 (S 1, M 2).')>-1,true);
    ctx.qcvtForget('size:PO-1');
    s.eq('saving the lot clears it',mem['grvy_qcvt:size:PO-1'],undefined);
    s.eq('a fresh screen is empty after that',JSON.stringify(make({}).store),'{}');
    mem['grvy_qcvt:old']=JSON.stringify({t:Date.now()-3*24*3600*1000,s:{S:5}});
    s.eq('a count older than 2 days is ignored',JSON.stringify(ctx.qcvtLoad('old')),'{}');
    mem['grvy_qcvt:bad']='{not json';
    s.eq('a damaged entry is ignored',JSON.stringify(ctx.qcvtLoad('bad')),'{}');
    mem['grvy_qcvt:odd']=JSON.stringify({t:Date.now(),s:{S:-4,M:'x',L:7}});
    s.eq('only whole numbers above 0 come back',JSON.stringify(ctx.qcvtLoad('odd')),'{"L":7}');
  }

  const ts=(d,h)=>'2027-01-'+d+'T'+String(h).padStart(2,'0')+':00:00.000Z';
  const R=(size,qty,t,by)=>({size,qty,ts:t,by});
  const D=(id,size,kind,qty,t,by,x)=>Object.assign({id,size,kind,qty,ts:t,by},x||{});
  const FILLED=Object.assign({},PO,{
    packingReceipts:[R('S',24,ts('04',5),'Checker A'),R('M',20,ts('04',6),'Checker A'),R('M',16,ts('05',5),'Checker B'),R('L',24,ts('05',7),'Checker B'),R('XL',12,ts('05',8),'Checker B')],
    qcDispositions:[D('1','S','passed',18,ts('04',9),'Checker A'),D('2','S','alteration',2,ts('04',9),'Checker A',{fault:'Loose thread'}),D('3','S','washing',1,ts('04',9),'Checker A'),D('4','S','rafu',1,ts('04',9),'Checker A'),D('5','S','bstock',2,ts('04',9),'Checker A',{fault:'Stain'}),
      D('6','M','passed',28,ts('05',6),'Checker B'),D('7','M','alteration',3,ts('05',6),'Checker B'),D('8','M','rafu',2,ts('05',6),'Checker B'),D('9','M','bstock',1,ts('05',6),'Checker B'),
      D('10','L','passed',20,ts('05',10),'Checker B'),D('11','L','washing',2,ts('05',10),'Checker B'),D('12','L','rafu',1,ts('05',10),'Checker B'),D('13','L','bstock',1,ts('05',10),'Checker B'),
      D('14','XL','passed',10,ts('05',11),'Checker B'),D('15','XL','alteration',1,ts('05',11),'Checker B'),D('16','XL','bstock',1,ts('05',11),'Checker B'),
      D('r1','S','rework_to_barcode',1,ts('05',9),'Checker A',{from:'alteration'}),D('r2','S','rework_to_barcode',1,ts('05',9),'Checker A',{from:'washing'}),D('r3','S','rework_to_bstock',1,ts('05',9),'Checker A',{from:'alteration'}),
      D('r4','M','rework_to_barcode',2,ts('05',9),'Checker B',{from:'rafu'}),D('r5','L','rework_to_barcode',1,ts('05',12),'Checker B')]
  });

  s.section('clearance sheet data: the working sheet');
  let d=pure(e,'qcvsClearData('+J(PO)+','+J(TICKETS)+',{now:Date.UTC(2027,0,2,9),by:"Example checker"})');
  s.eq('PO number',d.poNo,'PO-9001');
  s.eq('article',d.article,'Example crew tee black');
  s.eq('only the sizes this PO has, in order',d.sizes.join(','),'S,M,L,XL');
  s.eq('cut total',d.cutTotal,96);
  s.ok('working, by bundle',d.filled===false&&d.byBundle===true);
  s.eq('one line for each ticket, plus 3 spare',d.lines.length,TICKETS.length+3);
  s.eq('a bare number is printed as B-3',d.lines[2].bundle,'B-3');
  s.eq('a B- number stays as it is',d.lines[0].bundle,'B-01');
  s.eq('expected on a line',d.lines[7].exp,12);
  s.ok('spare lines have no bundle and no expected',d.lines.slice(-3).every(l=>l.spare===true&&l.bundle===''&&l.exp===null));
  s.eq('one page of lines for 11 lines',J(d.pages),'[11]');
  s.eq('the date it was made',d.printedOn,'2 Jan 2027');
  s.ok('no count is filled in',d.bySize.every(r=>r.t===null&&r.check==='')&&d.totalCheck==='');
  s.ok('the cleared block has its three kinds and no count',d.clear.map(c=>c.en).join('|')==='Alteration|Washing|Rafu'&&d.clear.every(c=>c.sent===0&&c.fixedTotal===0&&c.failedTotal===0));
  d=pure(e,'qcvsClearData('+J(PO)+',[])');
  s.ok('no tickets: by size, one line for each size, plus 3 spare',d.byBundle===false&&d.lines.length===4+3&&d.lines[1].size+':'+d.lines[1].exp==='M:36');
  d=pure(e,'qcvsClearData({id:"PO-9002",cutBySize:{"3XL":5,XS:2,S:0}},[{id:9,size:"4XL",exp:3}])');
  s.eq('cutBySize is read; other sizes come after the known ones; a ticket size with no cut is listed',d.sizes.join(','),'XS,3XL,4XL');
  d=pure(e,'qcvsClearData(null,null)');
  s.eq('no PO: an empty sheet, not an error',d.lines.length,3);
  d=pure(e,'qcvsClearData({id:"PO-1\\n<b>",name:"'+'x'.repeat(200)+'"},[])');
  s.ok('text is cleaned and cut',d.article.length===80&&d.poNo.indexOf('\n')<0);

  s.section('clearance sheet data: the filled-in record');
  d=pure(e,'qcvsClearData('+J(FILLED)+',[],{filled:true})');
  s.ok('filled, no bundle lines',d.filled===true&&d.lines.length===5);
  s.eq('a line for each day and size, oldest first',d.lines.map(l=>l.date+' '+l.size).join('|'),'4 Jan 2027 S|4 Jan 2027 M|5 Jan 2027 M|5 Jan 2027 L|5 Jan 2027 XL');
  s.eq('Received comes from packingReceipts, by day',d.lines[1].rec+','+d.lines[2].rec,'20,16');
  s.eq('a line: passed / alteration / washing / rafu / rejection',[0,1,2,3,4].map(i=>d.lines[0]['passed,alteration,washing,rafu,rejection'.split(',')[i]]).join(','),'18,2,1,1,2');
  s.eq('who saved it',d.lines[0].checker+'/'+d.lines[3].checker,'Checker A/Checker B');
  s.eq('faults go to the remarks',d.lines[0].remarks,'Loose thread, Stain');
  s.ok('the check by size: S is OK, M has 2 not yet sorted',d.bySize[0].check==='OK'&&d.bySize[1].check==='2 to sort'&&d.bySize[2].check==='OK'&&d.bySize[3].check==='OK');
  s.eq('the totals by size add every day',J(d.bySize[1].t),J({rec:36,passed:28,alteration:3,washing:0,rafu:2,rejection:1}));
  s.eq('total received, and the total check',d.total.rec+' '+d.totalCheck,'96 2 to sort');
  s.eq('the checks add up: Received - sorted = to sort',d.total.rec-(d.total.passed+d.total.alteration+d.total.washing+d.total.rafu+d.total.rejection),2);
  const clr=Object.fromEntries(d.clear.map(c=>[c.kind||'none',c]));
  s.eq('the cleared block: the three kinds, and a row for resolutions with no kind',d.clear.map(c=>c.en).join('|'),'Alteration|Washing|Rafu|Kind not marked');
  s.eq('Alteration: sent 6 (S 2, M 3, XL 1), fixed S 1, failed S 1, still open 4',clr.alteration.sent+' '+clr.alteration.fixedTotal+' '+clr.alteration.failedTotal+' '+clr.alteration.open,'6 1 1 4');
  s.eq('Rafu: sent 4, fixed M 2, none failed, open 2',clr.rafu.sent+' '+J(clr.rafu.fixed)+' '+clr.rafu.failedTotal+' '+clr.rafu.open,'4 [0,2,0,0] 0 2');
  s.eq('Washing: sent 3 (S 1, L 2), fixed 1 (S), open 2',clr.washing.sent+' '+clr.washing.fixedTotal+' '+clr.washing.open,'3 1 2');
  s.eq('a resolution with no `from` lands in the unmarked row, which has no open count',clr.none.fixedTotal+' '+clr.none.open,'1 null');
  const VOID=Object.assign({},FILLED,{qcDispositions:FILLED.qcDispositions.concat([D('v','S','passed',-18,ts('05',9),'Checker A',{src:'1'})])});
  s.eq('a void row (negative) is summed',pure(e,'qcvsClearData('+J(VOID)+',[],{filled:true})').bySize[0].t.passed,0);
  d=pure(e,'qcvsClearData({id:"PO-2",cutQty:{S:5}},[],{filled:true})');
  s.ok('a PO with nothing saved: no lines, one page, zero totals',d.lines.length===0&&J(d.pages)==='[0]'&&d.total.rec===0&&d.totalCheck==='OK');
  s.eq('the check line maths: 10 = 6+1+1+1+1',pure(e,'qcvsCheck({rec:10,passed:6,alteration:1,washing:1,rafu:1,rejection:1})'),'OK');
  s.eq('... counted and not sorted',pure(e,'qcvsCheck({rec:10,passed:6,alteration:0,washing:0,rafu:0,rejection:0})'),'4 to sort');
  s.eq('... sorted more than counted',pure(e,'qcvsCheck({rec:4,passed:6,alteration:0,washing:0,rafu:0,rejection:0})'),'2 over');

  s.section('daily report data');
  const POS=[
    {id:'PO-9010',name:'Example polo',code:'EX2',packingReceipts:[R('S',10,'2027-01-05T19:30:00.000Z','A'),R('M',5,'2027-01-05T05:00:00.000Z','B')],stockTransfers:[R('M',7,'2027-01-05T08:00:00.000Z','Packer')]},
    {id:'PO-9002',name:'Example tee',code:'EX1',packingReceipts:[R('XL',3,'2027-01-05T05:00:00.000Z','A'),R('2XL',2,'2027-01-05T06:00:00.000Z','A'),R('3XL',1,'2027-01-05T06:00:00.000Z','A'),R('S',-3,'2027-01-05T07:00:00.000Z','A')]},
    {id:'PO-9003',name:'No save that day',packingReceipts:[R('S',9,'2027-01-04T05:00:00.000Z','A')]},null
  ];
  d=pure(e,'qcvsDayData("receiving",'+J(POS)+',"2027-01-05",{now:Date.UTC(2027,0,6,9)})');
  s.eq('the PKT day: 19:30 UTC on the 5th is the 6th in Pakistan, so it is NOT on the 5th',d.rows.map(r=>r.poNo).join(','),'PO-9002,PO-9010');
  s.eq('PO-9010 on the 5th: only the M 5',J(d.rows[1].cells)+' '+d.rows[1].total,'[0,0,5,0,0,0,0] 5');
  s.eq('the columns: XS..2XL, plus an extra size that was saved',d.sizes.join(','),'XS,S,M,L,XL,2XL,3XL');
  s.eq('a negative (voided) row is summed',d.rows[0].cells[1],-3);
  s.eq('the grand totals by size and overall',J(d.grand)+' '+d.grandTotal,'[0,-3,5,0,3,2,1] 8');
  s.eq('the day text and the title',d.dayText+' | '+d.def.title,'5 Jan 2027 | DAILY STITCHING RECEIVING REPORT');
  s.eq('who saved it',d.rows[0].by,'A');
  d=pure(e,'qcvsDayData("booked",'+J(POS)+',"2027-01-05")');
  s.eq('packing reads stockTransfers',d.rows.length+' '+d.rows[0].poNo+' '+d.grandTotal+' '+d.def.title,'1 PO-9010 7 DAILY FINAL PACKING REPORT');
  d=pure(e,'qcvsDayData("receiving",'+J(POS)+',"2027-02-01")');
  s.ok('a day with no save: no rows, one page (the total line)',d.rows.length===0&&J(d.pages)==='[1]'&&d.grandTotal===0);
  s.eq('PKT day of a moment',pure(e,'qcvsPktDay("2027-01-05T19:30:00.000Z")+" "+qcvsPktDay(Date.UTC(2027,0,5,18,59))+" "+qcvsPktDay("x")'),'2027-01-06 2027-01-05 ');
  s.eq('day text',pure(e,'qcvsDayText("2027-01-05")+"|"+qcvsDayText("nope")'),'5 Jan 2027|');

  s.section('pages');
  s.eq('0 lines: one page',J(pure(e,'qcvsPages(0)')),'[0]');
  s.eq('12 lines fit one page',J(pure(e,'qcvsPages(12)')),'[12]');
  s.eq('13 lines',J(pure(e,'qcvsPages(13)')),'[12,1]');
  s.eq('40 lines',J(pure(e,'qcvsPages(40)')),'[12,12,12,4]');
  s.eq('a daily report keeps a line for the total: 27 rows + total = 28',J(pure(e,'qcvsPages(28,QCVS_DAY_CAP)')),'[27,1]');
  s.ok('no line is lost, no page is over its room',[1,5,12,13,27,28,40,99,250].every(n=>{const p=pure(e,'qcvsPages('+n+')');return p.reduce((a,b)=>a+b,0)===n&&p.every(x=>x<=12);}));

  s.section('Urdu words: one table, all flagged, and the foot line');
  const T=pure(e,'QCVS_UR');
  const need={received:'موصول',passed:'پاس',alteration:'آلٹر',washing:'واشنگ',rafu:'رفو',rejection:'ریجیکٹ',remarks:'ریمارکس',fixed:'ٹھیک',failed:'فیل',total:'کل',date:'تاریخ',name:'نام',size:'سائز',bundle:'بنڈل',signature:'دستخط',article:'آرٹیکل'};
  s.ok('every word is there, as listed',Object.keys(need).every(k=>T[k]&&T[k].t===need[k])&&Object.keys(T).length===Object.keys(need).length);
  s.ok('every word is flagged unchecked',Object.keys(T).every(k=>T[k].unchecked===true));
  s.ok('every word is Arabic script and short',Object.keys(T).every(k=>/^[\u0600-\u06FF ]{2,12}$/.test(T[k].t)));
  s.eq('any flagged word in use: the English foot line',pure(e,'qcvsUrduFooter(["received"])'),'Urdu text not yet checked by a native reader');
  s.eq('no word in use: no line',pure(e,'qcvsUrduFooter([])'),'');
  s.eq('a key that is not in the table is ignored',pure(e,'qcvsUrduFooter(["nope"])'),'');
  s.eq('every word checked: the line goes by itself',pure(e,'qcvsUrduFooter(["a","b"],{a:{t:"x",unchecked:false},b:{t:"y"}})'),'');
  s.eq('one word still flagged: the line stays',pure(e,'qcvsUrduFooter(["a","b"],{a:{t:"x",unchecked:false},b:{t:"y",unchecked:true}})'),'Urdu text not yet checked by a native reader');
  s.ok('the foot line is English',!ARABIC.test('Urdu text not yet checked by a native reader'));
  s.ok('every word the sheets ask for is in the table',pure(e,'qcvsClearData('+J(PO)+',[]).urduKeys.concat(qcvsDayData("receiving",[],"2027-01-05").urduKeys)').every(k=>T[k]));
  const src=read('js/qc-v1-sheets.js');
  s.ok('Urdu letters are written in the table only',src.split('\n').filter(l=>ARABIC.test(l)).every(l=>/^\s*\w+:Object\.freeze\(\{t:'/.test(l)));

  s.section('the working sheet on paper (A4 landscape)');
  const wdata=pure(e,'qcvsClearData('+J(PO)+','+J(TICKETS)+',{now:Date.UTC(2027,0,2,9),by:"Example checker",checker:"Example checker"})');
  const work=await draw(e,'qc-clear',wdata);
  const T1=work.log.text;
  s.eq('two pages: the lines, then the totals',work.log.pages,2);
  s.ok('the page is landscape',work.log.rect.some(r=>r.w>700)&&work.log.rect.every(r=>r.x+r.w<=842-30));
  s.ok('the GROOVY mark and the PO number',T1.some(t=>t.t==='GROOVY')&&T1.some(t=>t.t==='PO-9001'&&t.size>=22));
  s.ok('the title',T1.some(t=>t.t==='QC PO CLEARANCE SHEET'));
  s.ok('the article, and the cut by size',T1.some(t=>t.t==='Example crew tee black')&&T1.some(t=>/Cut: S 24\s+M 36\s+L 24\s+XL 12\s+\(total 96\)/.test(t.t)));
  s.ok('the columns, English, with the right spelling',['Bundle','Size','Exp.','Date','Checker','Received','Passed','Alteration','Washing','Rafu','Rejection','Check','Remarks'].every(w=>T1.some(t=>t.t===w)));
  s.ok('no old spelling',!T1.some(t=>/Recieved|Rejction|Cleard|Alter\b|Wash\b|Rework|Fault type/.test(t.t)));
  s.ok('the check line is printed',T1.some(t=>/Check: Received = Passed \+ Alteration \+ Washing \+ Rafu \+ Rejection/.test(t.t)));
  s.ok('every bundle number is printed',['B-01','B-02','B-3','B-4','B-5','B-6','B-7','B-8'].every(w=>T1.some(t=>t.t===w)));
  s.ok('the checker name is filled in from the login',T1.some(t=>t.t==='Example checker'));
  s.ok('page 2: the blocks A and B, the totals, remarks, total pcs, signature',['A. TOTALS BY SIZE','B. CLEARED PIECES FROM ALTERATION, WASHING AND RAFU','TOTAL','REMARKS','TOTAL PCS','SIGNATURE','Kind','Sent','Still open'].every(w=>T1.some(t=>t.t===w&&t.page===2)));
  s.ok('page 2: the three rework kinds, as the app names them',['Alteration','Washing','Rafu'].every(w=>T1.some(t=>t.t===w&&t.page===2&&t.x<80)));
  s.ok('page 2: only the sizes of this PO, each with Fixed and Failed',['S','M','L','XL'].every(z=>T1.some(t=>t.t===z&&t.page===2))&&!T1.some(t=>t.t==='XS'&&t.page===2)&&T1.filter(t=>t.t==='Fixed'&&t.page===2).length===4+1);
  s.ok('no count is printed on the blank sheet (the cut by size is the only number)',!T1.some(t=>/^\d+$/.test(t.t)&&t.page===2&&!['24','36','12','96'].includes(t.t)));
  s.ok('no Urdu without pictures, and so no foot line',!T1.some(t=>ARABIC.test(t.t))&&!T1.some(t=>/Urdu text not yet/.test(t.t)));
  s.eq('no pictures: nothing embedded',work.log.images.length,0);
  s.ok('the engine foot',T1.some(t=>/^GROOVY · QC PO Clearance/.test(t.t)));
  const pics={};wdata.urduKeys.forEach(k=>{pics[k]=PIC;});
  const withUr=await draw(e,'qc-clear',Object.assign({},wdata,{urduImages:pics}));
  s.ok('the Urdu is pictures only: none of it goes to doc.text',!withUr.log.text.some(t=>ARABIC.test(t.t)));
  s.ok('a picture for each Urdu heading on both pages',withUr.log.images.filter(i=>i.page===1).length>=12&&withUr.log.images.filter(i=>i.page===2).length>=9);
  s.ok('the pictures stay inside the page',withUr.log.images.every(i=>i.x>=30&&i.x+i.w<=812&&i.y>0&&i.y+i.h<565));
  s.ok('pictures drawn: the English foot line about unchecked Urdu, on each page',[1,2].every(p=>withUr.log.text.some(t=>t.t==='Urdu text not yet checked by a native reader'&&t.page===p&&t.y>520)));
  const big=pure(e,'qcvsClearData('+J(PO)+','+J(Array.from({length:30},(_,i)=>({id:i+1,size:'M',exp:12})))+')');
  const many=await draw(e,'qc-clear',big);
  s.eq('33 lines: three pages of lines and the summary',many.log.pages,4);
  s.ok('the PO number is on every page',[1,2,3,4].every(p=>many.log.text.some(t=>t.t==='PO-9001'&&t.page===p)));
  s.ok('the signature is on the last page only',many.log.text.filter(t=>t.t==='SIGNATURE').length===1&&many.log.text.some(t=>t.t==='SIGNATURE'&&t.page===4));
  s.ok('every box is inside the page',many.log.rect.every(r=>r.y+r.h<=595-40));
  s.ok('a bundle is printed once',many.log.text.filter(t=>t.t==='B-21').length===1);

  s.section('the filled-in record on paper');
  const fdata=pure(e,'qcvsClearData('+J(FILLED)+',[],{filled:true,now:Date.UTC(2027,0,6,9),by:"Example checker"})');
  const rec=await draw(e,'qc-clear',fdata);
  const T4=rec.log.text;
  s.eq('two pages',rec.log.pages,2);
  s.ok('the title says record',T4.some(t=>t.t==='QC PO CLEARANCE RECORD'));
  s.ok('a line: the date, the checker, the size and the counts',T4.some(t=>t.t==='4 Jan 2027'&&t.page===1)&&T4.some(t=>t.t==='Checker A'&&t.page===1)&&T4.some(t=>t.t==='Loose thread, Stain'));
  s.ok('no per-line Check column on the record (the check is on the totals)',!T4.some(t=>t.t==='Check'&&t.page===1));
  s.ok('the totals page: the check by size and in total',T4.filter(t=>t.t==='OK'&&t.page===2).length===3&&T4.some(t=>t.t==='2 to sort'&&t.page===2)&&T4.filter(t=>t.t==='2 to sort'&&t.page===2).length===2);
  s.ok('the cleared block: the row with an older save and the Checkers box',T4.some(t=>t.t==='Kind not marked')&&T4.some(t=>t.t==='CHECKERS'));
  s.ok('Total pcs is the received total',T4.some(t=>t.t==='96'&&t.page===2&&t.size>=11));
  const empty=await draw(e,'qc-clear',pure(e,'qcvsClearData({id:"PO-2",cutQty:{S:5}},[],{filled:true})'));
  s.ok('a PO with nothing saved says so',empty.log.text.some(t=>t.t==='Nothing has been saved on this PO yet.'));

  s.section('the GRVY wordmark on the QC sheets only');
  const LOGO={dataUrl:'data:image/png;base64,iVBORw0KGgo=',fmt:'PNG',w:744,h:90};
  const lw=await draw(e,'qc-clear',Object.assign({},wdata,{logo:LOGO}));
  const lpics=lw.log.images.filter(i=>i.url===LOGO.dataUrl);
  s.ok('the clearance sheet: the wordmark picture on both pages',J(lpics.map(i=>i.page).sort())==='[1,2]');
  s.ok('about 160 pt wide, not stretched, left where the word sat',lpics.every(i=>Math.abs(i.w-160)<1e-6&&Math.abs(i.h-160*90/744)<1e-6&&i.x===work.log.rect.reduce((m,r)=>Math.min(m,r.x),1e9)));
  s.ok('the text word is gone, the rest of the header stays',!lw.log.text.some(t=>t.t==='GROOVY')&&lw.log.text.some(t=>t.t==='PO-9001'&&t.size>=22)&&lw.log.text.some(t=>t.t==='QC Clearance Sheet'));
  s.ok('nothing else moves: same page count and same text places',J([lw.log.pages,lw.log.text.filter(t=>t.t!=='GROOVY').map(t=>[t.t,t.x,t.y,t.page])])===J([work.log.pages,work.log.text.filter(t=>t.t!=='GROOVY').map(t=>[t.t,t.x,t.y,t.page])]));
  s.ok('no picture: the text word as before',work.log.text.some(t=>t.t==='GROOVY')&&!work.log.images.some(i=>i.url===LOGO.dataUrl));
  const bad=await draw(e,'qc-clear',Object.assign({},wdata,{logo:{dataUrl:'x',w:0,h:0}}));
  s.ok('a picture that is not usable: the text word, silently',bad.log.text.some(t=>t.t==='GROOVY')&&bad.log.images.length===work.log.images.length);
  const ld=await draw(e,'qc-day',Object.assign({},pure(e,'qcvsDayData("receiving",'+J(POS)+',"2027-01-05",{now:Date.UTC(2027,0,6,9)})'),{logo:LOGO}));
  s.ok('the daily report: the wordmark, no text word',ld.log.images.some(i=>i.url===LOGO.dataUrl&&i.page===1)&&!ld.log.text.some(t=>t.t==='GROOVY'));
  s.eq('the picture cannot be loaded (offline, no fetch): null, so the word stays',await e.run('_qcvsLogo()'),null);
  e.run('__hd=new FakePDF();_renderHeader(__hd,{documentType:"Vendor Invoice",documentNumber:"VI-1",issuedDate:"2 Jan 2027",issuedBy:"x"});');
  const other=e.run('__hd');
  s.ok('another print type (no logo asked for) keeps the text word and draws no picture',other.log.text.some(t=>t.t==='GROOVY')&&other.log.images.length===0);
  s.ok('another print type keeps the text word and no logo',other.log.text.some(t=>t.t==='GROOVY')&&!other.log.images.some(i=>/^data:image\/png/.test(i.url)&&i.w===160));
  s.ok('only the QC sheet code passes a logo to the header',(read('js/print-engine.js').match(/logo:/g)||[]).length===0&&read('js/qc-v1-sheets.js').split('\n').filter(l=>/_renderHeader\(/.test(l)&&/logo:data\.logo/.test(l)).length===1);
  s.ok('the wordmark file is precached and exists',/'\/assets\/groovy-operations-wordmark\.png\.png'/.test(read('sw.js'))&&fs.existsSync(path.join(ROOT,'assets/groovy-operations-wordmark.png.png')));

  s.section('the daily reports on paper');
  const rd=pure(e,'qcvsDayData("receiving",'+J(POS)+',"2027-01-05",{now:Date.UTC(2027,0,6,9)})');
  const rp=await draw(e,'qc-day',rd);
  const T3=rp.log.text;
  s.eq('one A4 portrait page',rp.log.pages,1);
  s.ok('the title and the date',T3.some(t=>t.t==='DAILY STITCHING RECEIVING REPORT')&&T3.some(t=>t.t==='5 Jan 2027'));
  s.ok('the columns',['PO no.','Article','Code','XS','S','M','L','XL','2XL','3XL','Total','Saved by'].every(w=>T3.some(t=>t.t===w)));
  s.ok('the rows and the total line',T3.some(t=>t.t==='PO-9002')&&T3.some(t=>t.t==='PO-9010')&&T3.some(t=>t.t==='TOTAL')&&T3.some(t=>t.t==='8'));
  s.ok('nothing sticks out of the page',rp.log.rect.every(r=>r.x>=35&&r.x+r.w<=560&&r.y+r.h<=842-40));
  const pk=await draw(e,'qc-day',pure(e,'qcvsDayData("booked",'+J(POS)+',"2027-01-05")'));
  s.ok('the packing title',pk.log.text.some(t=>t.t==='DAILY FINAL PACKING REPORT'));
  const nil=await draw(e,'qc-day',pure(e,'qcvsDayData("receiving",[],"2027-01-05")'));
  s.ok('a day with no save says so',nil.log.text.some(t=>t.t==='Nothing was saved on this date.'));
  const manyRows=Array.from({length:70},(_,i)=>({id:'PO-'+(1000+i),name:'Example '+i,packingReceipts:[R('M',1,'2027-01-05T05:00:00.000Z','A')]}));
  const long=await draw(e,'qc-day',pure(e,'qcvsDayData("receiving",'+J(manyRows)+',"2027-01-05")'));
  s.eq('70 POs: three pages, the total only on the last',long.log.pages+' '+long.log.text.filter(t=>t.t==='TOTAL').length+' '+long.log.text.some(t=>t.t==='TOTAL'&&t.page===3),'3 1 true');
  s.ok('every PO is printed once',manyRows.every(p=>long.log.text.filter(t=>t.t===p.id).length===1));
  const dur=await draw(e,'qc-day',Object.assign({},rd,{urduImages:{date:PIC,article:PIC,total:PIC}}));
  s.ok('Urdu pictures: the foot line appears and none of it is in doc.text',dur.log.text.some(t=>t.t==='Urdu text not yet checked by a native reader')&&!dur.log.text.some(t=>ARABIC.test(t.t)));
  s.ok('no staff pay or personal data on any of the sheets (names come from the saves only)',!T3.some(t=>/salary|CNIC|phone/i.test(t.t)));

  s.section('the hooks');
  const eng=read('js/print-engine.js'),idx=read('index.html'),sw=read('sw.js'),ck=read('js/qc-v1-checker.js'),pk2=read('js/qc-v1-packing.js');
  s.ok('both types are known to the engine, and the old ones are gone',/'qc-clear', 'qc-day', 'bstock-carton', 'consumable-log', 'generic'\]/.test(eng)&&/'qc-clear': function/.test(eng)&&/'qc-day': function/.test(eng)&&/'qc-clear': 'QC PO Clearance'/.test(eng)&&!/qc-tally|qc-daily/.test(eng));
  s.ok('the clearance sheet is landscape by default and the engine lets it be',/_PRINT_ORIENTATION_DEFAULTS = \{[^}]*'qc-clear': 'landscape'/.test(eng)&&/_PRINT_LANDSCAPE_READY = \{[^}]*'qc-clear': 1/.test(eng));
  s.ok('the engine fetches no Urdu font for them',/'qc-clear': 'minimal'/.test(eng)&&/'qc-day': 'minimal'/.test(eng));
  s.ok('both files are loaded by index.html, after the shared base and before the screens',idx.indexOf('qc-v1-ui.js')<idx.indexOf('qc-v1-tally.js')&&idx.indexOf('qc-v1-tally.js')<idx.indexOf('qc-v1-sheets.js')&&idx.indexOf('qc-v1-sheets.js')<idx.indexOf('qc-v1-checker.js'));
  s.ok('both files are precached',sw.indexOf("'/js/qc-v1-tally.js'")>-1&&sw.indexOf("'/js/qc-v1-sheets.js'")>-1);
  s.ok('the screens ask for the pad and the buttons only when the files are there',/typeof qcvtPad==='function'/.test(ck)&&/typeof qcvsClearButton==='function'/.test(ck)&&/typeof qcvsDayControl==='function'/.test(ck)&&/typeof qcvsDayControl==='function'/.test(pk2));
  s.ok('no reference to the removed tally / daily sheet is left',!/qcvs(Tally|Daily)|qc-tally|qc-daily/.test(ck+pk2+read('js/qc-v1-sheets.js')+eng));
  s.ok('the tally and sheet files call no writer and touch no database',!/\b(phQc\w+|qcRecord\w*|qcw\w+|fsAdd|\.set\(|\.update\(|setDoc|addDoc|firebase)\b/.test(read('js/qc-v1-tally.js')+read('js/qc-v1-sheets.js').replace(/\/\*[\s\S]*?\*\//,'')));
  const sh2=read('js/qc-v1-sheets.js');
  s.ok('the day picker keeps its value attribute equal to the value (qc-dept _qcdDirty must not read it as typing): set at start and on input and change',/setAttribute\('value',day0\)/.test(sh2)&&/setAttribute\('value',inp\.value\)/.test(sh2)&&/addEventListener\('input',keep\)/.test(sh2)&&/addEventListener\('change',keep\)/.test(sh2)&&/_QCVS_PICKED\[kind\]=inp\.value/.test(sh2)&&/_QCVS_PICKED\[kind\]\|\|qcvsPktDay/.test(sh2));
  return s;
};
