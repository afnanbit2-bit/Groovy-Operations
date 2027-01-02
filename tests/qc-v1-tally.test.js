/* QC flow v1, paper first: the tally pad (js/qc-v1-tally.js) and the printed sheets (js/qc-v1-sheets.js, drawn by js/print-engine.js types 'qc-tally' and 'qc-daily').
   Holds: the pad's maths (whole numbers, never below 0, +1 / -1 for each size, totals); that a tap only FILLS the Size list and the count box and lets the screen hear an
   'input' event (nothing is saved, no writer is called); that switching size keeps every size's count; the sheet data built from a PO (sizes, bundle lines, totals, spare
   lines, pages); that every Urdu word sits in ONE table, each flagged unchecked, and the English foot line follows the flags; that the two sheets draw on A4 with the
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
  let W=595.28,H=841.89;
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

  s.section('tally sheet data');
  let d=pure(e,'qcvsTallyData('+J(PO)+','+J(TICKETS)+',{now:Date.UTC(2027,0,2,9),by:"Example checker"})');
  s.eq('PO number',d.poNo,'PO-9001');
  s.eq('article',d.article,'Example crew tee black');
  s.eq('sizes in order',d.sizes.join(','),'S,M,L,XL');
  s.eq('cut total',d.cutTotal,96);
  s.ok('by bundle',d.byBundle===true);
  s.eq('one line for each ticket, plus 3 spare',d.lines.length,TICKETS.length+3);
  s.eq('a bare number is printed as B-3',d.lines[2].bundle,'B-3');
  s.eq('a B- number stays as it is',d.lines[0].bundle,'B-01');
  s.eq('expected on a line',d.lines[7].exp,12);
  s.eq('expected total of the tickets',d.expTotal,96);
  s.ok('spare lines have no bundle and no expected',d.lines.slice(-3).every(l=>l.spare===true&&l.bundle===''&&l.exp===null));
  s.eq('one page for 11 lines',J(d.pages),'[11]');
  s.eq('the date it was made',d.printedOn,'2 Jan 2027');
  d=pure(e,'qcvsTallyData('+J(PO)+',[])');
  s.ok('no tickets: by size',d.byBundle===false);
  s.eq('... one line for each size, plus 3 spare',d.lines.length,4+3);
  s.eq('... the size line carries the cut',d.lines[1].size+':'+d.lines[1].exp,'M:36');
  d=pure(e,'qcvsTallyData({id:"PO-9002",sizes:{"3XL":5,XS:2,S:0}},[{id:9,size:"4XL",exp:3}])');
  s.eq('other sizes come after the known ones, a ticket size with no cut is listed',d.sizes.join(','),'XS,3XL,4XL');
  d=pure(e,'qcvsTallyData(null,null)');
  s.eq('no PO: an empty sheet, not an error',d.lines.length,3);
  d=pure(e,'qcvsTallyData({id:"PO-1\\n<b>",name:"'+'x'.repeat(200)+'"},[])');
  s.ok('text is cleaned and cut',d.article.length===80&&d.poNo.indexOf('\n')<0);

  s.section('pages');
  s.eq('0 lines: one page',J(pure(e,'qcvsPages(0)')),'[0]');
  s.eq('18 lines fit one page with the total and the signature',J(pure(e,'qcvsPages(18)')),'[18]');
  s.eq('19 lines: the closing block goes to a second page',J(pure(e,'qcvsPages(19)')),'[19,0]');
  s.eq('23 lines',J(pure(e,'qcvsPages(23)')),'[22,1]');
  s.eq('63 lines',J(pure(e,'qcvsPages(63)')),'[22,23,18]');
  s.ok('no line is lost, no page is over its room',[1,5,18,19,22,23,40,41,63,99,250].every(n=>{const p=pure(e,'qcvsPages('+n+')');return p.reduce((a,b)=>a+b,0)===n&&p.every((x,i)=>x<=(i?23:22));}));

  s.section('Urdu words: one table, all flagged, and the foot line');
  const T=pure(e,'QCVS_UR');
  const need={received:'موصول',passed:'پاس',rework:'ری ورک',failed:'فیل',fault:'نقص',date:'تاریخ',name:'نام',size:'سائز',bundle:'بنڈل',signature:'دستخط',article:'آرٹیکل'};
  s.ok('every word the brief names is there, as briefed',Object.keys(need).every(k=>T[k]&&T[k].t===need[k]));
  s.ok('every word is flagged unchecked',Object.keys(T).every(k=>T[k].unchecked===true));
  s.ok('every word is Arabic script and short',Object.keys(T).every(k=>/^[\u0600-\u06FF ]{2,12}$/.test(T[k].t)));
  s.eq('any flagged word in use: the English foot line',pure(e,'qcvsUrduFooter(["received"])'),'Urdu text not yet checked by a native reader');
  s.eq('no word in use: no line',pure(e,'qcvsUrduFooter([])'),'');
  s.eq('a key that is not in the table is ignored',pure(e,'qcvsUrduFooter(["nope"])'),'');
  s.eq('every word checked: the line goes by itself',pure(e,'qcvsUrduFooter(["a","b"],{a:{t:"x",unchecked:false},b:{t:"y"}})'),'');
  s.eq('one word still flagged: the line stays',pure(e,'qcvsUrduFooter(["a","b"],{a:{t:"x",unchecked:false},b:{t:"y",unchecked:true}})'),'Urdu text not yet checked by a native reader');
  s.ok('the foot line is English',!ARABIC.test('Urdu text not yet checked by a native reader'));
  s.ok('every word the sheets ask for is in the table',pure(e,'qcvsTallyData('+J(PO)+',[]).urduKeys.concat(qcvsDailyData({}).urduKeys)').every(k=>T[k]));
  const src=read('js/qc-v1-sheets.js');
  s.ok('Urdu letters are written in the table only',src.split('\n').filter(l=>ARABIC.test(l)).every(l=>/^\s*\w+:Object\.freeze\(\{t:'/.test(l)));

  s.section('the tally sheet on paper');
  const data=pure(e,'qcvsTallyData('+J(PO)+','+J(TICKETS)+',{now:Date.UTC(2027,0,2,9),by:"Example checker"})');
  const none=await draw(e,'qc-tally',data);
  const T1=none.log.text;
  s.eq('one A4 page',none.log.pages,1);
  s.ok('the GROOVY mark and the PO number',T1.some(t=>t.t==='GROOVY')&&T1.some(t=>t.t==='PO-9001'&&t.size>=22));
  s.ok('the title',T1.some(t=>t.t==='TALLY SHEET'));
  s.ok('the article is printed',T1.some(t=>t.t==='Example crew tee black'));
  s.ok('the cut by size is printed',T1.some(t=>/Cut: S 24\s+M 36\s+L 24\s+XL 12\s+\(total 96\)/.test(t.t)));
  s.ok('the columns, English',['Bundle','Size','Exp.','Received','Passed','Rework','Failed','Fault type'].every(w=>T1.some(t=>t.t===w)));
  s.ok('checker name, date and signature boxes',['CHECKER NAME','DATE','SIGNATURE'].every(w=>T1.some(t=>t.t===w)));
  s.ok('every bundle number is printed',['B-01','B-02','B-3','B-4','B-5','B-6','B-7','B-8'].every(w=>T1.some(t=>t.t===w)));
  s.ok('the total',T1.some(t=>t.t==='TOTAL')&&T1.some(t=>t.t==='96'));
  s.ok('no Urdu without pictures, and so no foot line',!T1.some(t=>ARABIC.test(t.t))&&!T1.some(t=>/Urdu text not yet/.test(t.t)));
  s.eq('no pictures: nothing embedded',none.log.images.length,0);
  s.ok('the engine foot',T1.some(t=>/^GROOVY · QC Tally Sheet/.test(t.t)));
  const pics={};data.urduKeys.forEach(k=>{pics[k]=PIC;});
  const withUr=await draw(e,'qc-tally',Object.assign({},data,{urduImages:pics}));
  const T2=withUr.log.text;
  s.ok('the Urdu is pictures only: none of it goes to doc.text',!T2.some(t=>ARABIC.test(t.t)));
  s.ok('a picture for each Urdu word (7 columns + article + name + date + signature)',withUr.log.images.length>=11);
  s.ok('the pictures stay inside the page',withUr.log.images.every(i=>i.x>=30&&i.x+i.w<=566&&i.y>0&&i.y+i.h<842));
  s.ok('pictures drawn: the English foot line about unchecked Urdu',T2.some(t=>t.t==='Urdu text not yet checked by a native reader'&&t.y>780));
  const big=pure(e,'qcvsTallyData('+J(PO)+','+J(Array.from({length:60},(_,i)=>({id:i+1,size:'M',exp:12})))+')');
  const many=await draw(e,'qc-tally',big);
  s.eq('63 lines: three pages',many.log.pages,3);
  s.eq('the signature is on the last page only',many.log.text.filter(t=>t.t==='SIGNATURE'&&t.page===3).length+'/'+many.log.text.filter(t=>t.t==='SIGNATURE').length,'1/1');
  s.ok('the PO number is on every page',[1,2,3].every(p=>many.log.text.some(t=>t.t==='PO-9001'&&t.page===p)));
  s.ok('every line is inside the page',many.log.rect.every(r=>r.y+r.h<=842-40));
  s.ok('a bundle is printed once',many.log.text.filter(t=>t.t==='B-41').length===1);

  s.section('the daily sheet on paper');
  const dd=pure(e,'qcvsDailyData({now:Date.UTC(2027,0,2,9),checker:"Example checker"})');
  s.eq('24 lines',dd.lines,24);
  s.eq('the date is filled in',dd.date,'2 Jan 2027');
  const day=await draw(e,'qc-daily',dd);
  const T3=day.log.text;
  s.eq('one A4 page',day.log.pages,1);
  s.ok('the title',T3.some(t=>t.t==='DAILY SHEET'));
  s.ok('the columns',['PO no.','Article','Size / bundle','Received','Passed','Rework','Failed','Fault type','Time'].every(w=>T3.some(t=>t.t===w)));
  s.ok('checker name, date, signature',['CHECKER NAME','DATE','SIGNATURE'].every(w=>T3.some(t=>t.t===w)));
  s.ok('the date and the name are printed',T3.some(t=>t.t==='2 Jan 2027')&&T3.some(t=>t.t==='Example checker'));
  s.eq('24 lines of boxes, each 9 wide',day.log.rect.filter(r=>r.st==='S'&&r.h<=24&&r.h>=15).length,24*9);
  s.ok('nothing sticks out of the page',day.log.rect.every(r=>r.x>=35&&r.x+r.w<=560&&r.y+r.h<=842-40));
  s.ok('no PO, pay or personal data on it',!T3.some(t=>/PO-\d/.test(t.t)));
  const day2=await draw(e,'qc-daily',Object.assign({},dd,{urduImages:{received:PIC,passed:PIC,time:PIC}}));
  s.ok('Urdu pictures: the foot line appears',day2.log.text.some(t=>t.t==='Urdu text not yet checked by a native reader'));
  s.ok('Urdu pictures: none of it in doc.text',!day2.log.text.some(t=>ARABIC.test(t.t)));

  s.section('the hooks');
  const eng=read('js/print-engine.js'),idx=read('index.html'),sw=read('sw.js'),ck=read('js/qc-v1-checker.js');
  s.ok('both types are known to the engine',/'qc-tally', 'qc-daily', 'generic'\]/.test(eng)&&/'qc-tally': function/.test(eng)&&/'qc-daily': function/.test(eng)&&/'qc-tally': 'QC Tally Sheet'/.test(eng));
  s.ok('the engine fetches no Urdu font for them',/'qc-tally': 'minimal'/.test(eng)&&/'qc-daily': 'minimal'/.test(eng));
  s.ok('both files are loaded by index.html, after the shared base and before the screens',idx.indexOf('qc-v1-ui.js')<idx.indexOf('qc-v1-tally.js')&&idx.indexOf('qc-v1-tally.js')<idx.indexOf('qc-v1-sheets.js')&&idx.indexOf('qc-v1-sheets.js')<idx.indexOf('qc-v1-checker.js'));
  s.ok('both files are precached',sw.indexOf("'/js/qc-v1-tally.js'")>-1&&sw.indexOf("'/js/qc-v1-sheets.js'")>-1);
  s.ok('the screens ask for the pad and the buttons only when the files are there',/typeof qcvtPad==='function'/.test(ck)&&/typeof qcvsTallyButton==='function'/.test(ck)&&/typeof qcvsDailyButton==='function'/.test(ck));
  s.ok('the tally and sheet files call no writer and touch no database',!/\b(phQc\w+|qcRecord\w*|qcw\w+|fsAdd|\.set\(|\.update\(|setDoc|addDoc|firebase)\b/.test(read('js/qc-v1-tally.js')+read('js/qc-v1-sheets.js').replace(/\/\*[\s\S]*?\*\//,'')));
  return s;
};
