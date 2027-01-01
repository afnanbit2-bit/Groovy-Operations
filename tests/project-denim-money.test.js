/* Project Denim v2 phase 4 (Dec 2026): the Money tabs and PRINT BY DATE, js/pdv2-money.js (+ the print engine's `denim-report` variant), over the statement test's fixture
   (December 2026 and November 2026 sales, two-receipt and undated CPRs, prepaid and COD). Held: the print ranges (Day / Week / Month / Custom, month and year ends, leap February, bad
   custom), the statement over a whole month equals pdStmtBuild's totals, a range is the sum of its rows, a day/week range keeps only those CPR days, the Payments rows follow the CPR
   dates and the screen's own filter, the per-audience column sets (the 'babar' model never carries Groovy's 60%, the Net Pool or the costs), the KPI strip equals pdPayStats, the print
   model equals the screen (CPR count and net in view), the print sheet opens and prints through printDocument with exactly the preview's rows, the engine variant draws the table and its
   totals (jsPDF stub), edge months (empty month, 1 Jan, 31 Dec), no read and no write, source rules.
   NOT proved: how it looks (Playwright) and a real PDF on a phone or printer. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite,ROOT}=harness;
const St=require('./project-denim-statement.test.js');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC=read('js/pdv2-money.js');
const J=JSON.stringify;
const settle=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setTimeout(r,0));};

async function checks(){
  const s=suite('project-denim-money');const eq=(l,a,b)=>s.ok(l,J(a)===J(b),'got '+J(a)+' expected '+J(b));
  const E=await St._env();const R=x=>E.R(x);
  const PR=(k,t,o)=>JSON.parse(J(R('pdv2mnPrintRange('+J(k)+','+J(t)+','+J(o||{})+')')));

  s.section('print ranges (pure; Pakistan calendar days)');
  eq('day: the chosen day',[PR('day','2026-12-18',{day:'2026-12-05'}).from,PR('day','2026-12-18',{day:'2026-12-05'}).to],['2026-12-05','2026-12-05']);
  eq('day: no choice is today',PR('day','2026-12-18').from,'2026-12-18');
  eq('week: the 7 days ending on the chosen day',[PR('week','2026-12-18').from,PR('week','2026-12-18').to],['2026-12-12','2026-12-18']);
  eq('week crosses a year end',PR('week','2027-01-03',{end:'2027-01-03'}).from,'2026-12-28');
  eq('month: the whole calendar month',[PR('month','2026-12-18',{month:'2026-11'}).from,PR('month','2026-12-18',{month:'2026-11'}).to],['2026-11-01','2026-11-30']);
  eq('month: a 31-day month ends on the 31st',PR('month','2026-12-18',{month:'2026-12'}).to,'2026-12-31');
  eq('month: a leap February ends on the 29th, a normal one on the 28th',[PR('month','2028-03-01',{month:'2028-02'}).to,PR('month','2026-03-01',{month:'2026-02'}).to],['2028-02-29','2026-02-28']);
  eq('month: December ends on the 31st (year end)',PR('month','2027-01-05',{month:'2026-12'}).to,'2026-12-31');
  eq('month: a bad month falls back to this month',PR('month','2026-12-18',{month:'2026-13'}).from,'2026-12-01');
  s.ok('custom: good pair applies, reversed and missing are errors',PR('custom','2026-12-18',{from:'2026-11-05',to:'2026-11-20'}).error===''&&PR('custom','2026-12-18',{from:'2026-11-20',to:'2026-11-05'}).error!==''&&PR('custom','2026-12-18',{from:'',to:'2026-11-05'}).error!=='');
  eq('an unknown kind is a month',PR('zzz','2026-12-18').kind,'month');
  eq('months in a range, across a year end',R('pdv2mnMonthsIn("2026-11-15","2027-01-02")'),['2026-11','2026-12','2027-01']);
  eq('months in a reversed or bad range: none',[R('pdv2mnMonthsIn("2026-12-02","2026-11-02")'),R('pdv2mnMonthsIn("","2026-11-02")')],[[],[]]);

  s.section('statement over a range = the statement of the month');
  const parcels='_pdPar.data.parcels';
  const stm=m=>R('pdStmtBuild({parcels:'+parcels+',month:'+J(m)+',raw:null})');
  const rg=(a,b)=>R('pdv2mnStmtRange('+parcels+',{from:'+J(a)+',to:'+J(b)+'},null)');
  for(const m of ['2026-12','2026-11']){
    const a=stm(m),b=rg(m+'-01',R('pdv2mnLastDay('+J(m)+')'));
    eq('whole month '+m+': totals equal pdStmtBuild\'s',b.totals,a.totals);
    eq('whole month '+m+': rows equal pdStmtBuild\'s',b.rows.map(r=>r.orderNumber+r.product+r.size),a.rows.map(r=>r.orderNumber+r.product+r.size));
    eq('whole month '+m+': per-article equals pdStmtBuild\'s',b.perArticle,a.perArticle);
  }
  const dec=stm('2026-12'),days=Array.from(new Set(dec.rows.map(r=>r.cprDay))).sort();
  s.ok('the fixture has several CPR days in December',days.length>=3);
  const part=rg(days[0],days[1]);
  s.ok('a day range keeps only those CPR days, and its totals are the sum of its rows',part.rows.every(r=>r.cprDay>=days[0]&&r.cprDay<=days[1])&&part.totals.qty===part.rows.reduce((n,r)=>n+r.qty,0)&&part.totals.receives===part.rows.reduce((n,r)=>n+r.receives,0)&&part.rows.length<dec.rows.length);
  const a1=rg('2026-12-01',days[0]),a2=rg(R('pdv2pcAddDays('+J(days[0])+',1)'),'2026-12-31');
  eq('two adjacent ranges add up to the month (no row lost or counted twice)',[a1.totals.qty+a2.totals.qty,a1.totals.receives+a2.totals.receives],[dec.totals.qty,dec.totals.receives]);
  eq('a range over Nov + Dec equals both months added',rg('2026-11-01','2026-12-31').totals.receives,stm('2026-11').totals.receives+dec.totals.receives);
  eq('a month with no sales is empty, not an error',[rg('2026-10-01','2026-10-31').rows.length,rg('2026-10-01','2026-10-31').totals.qty],[0,0]);
  eq('1 Jan and 31 Dec (year ends) work',[rg('2027-01-01','2027-01-31').rows.length,rg('2026-12-31','2026-12-31').rows.every(r=>r.cprDay==='2026-12-31')],[0,true]);

  s.section('statement report: print table = statement totals; audiences');
  const SR=(range,aud)=>JSON.parse(J(R('pdv2mnStmtReport('+parcels+','+J(range)+','+J(aud)+',null)')));
  const mrange=R('pdv2mnPrintRange("month","2026-12-18",{month:"2026-12"})');
  const own=SR(mrange,'owner'),bab=SR(mrange,'babar');
  const col=(m,h)=>m.cols.findIndex(c=>c.h===h);
  eq('owner total row: units / realised / pool / groovy / babar / receives equal the screen totals',[own.total[col(own,'Units')],own.total[col(own,'Realised')],own.total[col(own,'Net Pool')],own.total[col(own,'Groovy 60%')],own.total[col(own,'Babar 40%')],own.total[col(own,'Babar receives')]],[dec.totals.qty,dec.totals.realised,dec.totals.pool,dec.totals.groovy,dec.totals.babar,dec.totals.receives]);
  eq('babar total row: units / realised / recovery / share / receives equal the screen totals',[bab.total[col(bab,'Units')],bab.total[col(bab,'Realised')],bab.total[col(bab,'Cost recovery')],bab.total[col(bab,'40% share')],bab.total[col(bab,'Babar receives')]],[dec.totals.qty,dec.totals.realised,dec.totals.recovery,dec.totals.babar,dec.totals.receives]);
  s.ok('the printed article rows add up to the total row (every money column)',['Units','Realised','Costs','Net Pool','Groovy 60%','Babar 40%','Cost recovery','Babar receives'].every(h=>{const i=col(own,h);return own.rows.reduce((n,r)=>n+r[i],0)===own.total[i];}));
  eq('one printed row per article of the statement',own.rows.map(r=>r[0]),dec.perArticle.map(a=>a.product));
  s.ok('the babar model has no Groovy, Net Pool or Costs column, figure, note or line',!/groovy|net pool|costs|60 ?%/i.test(J({c:bab.cols,f:bab.figures,n:bab.notes,l:bab.lines,t:bab.title})));
  s.ok('the babar rows carry no Groovy figure: only its own columns',bab.cols.length===6&&bab.rows.every(r=>r.length===6));
  s.ok('the owner model does carry the share, as the screen does',own.cols.some(c=>c.h==='Groovy 60%'));
  s.ok('an unknown audience has no report',R('pdv2mnStmtReport('+parcels+','+J(mrange)+',"partner",null)')===null&&R('pdv2mnPayReport('+parcels+',"2026-12-18",'+J(mrange)+',"partner",{})')===null);
  const emp=SR(R('pdv2mnPrintRange("month","2026-12-18",{month:"2026-10"})'),'owner');
  s.ok('an empty month: no rows, no total row, an empty-state sentence',emp.rows.length===0&&emp.total===null&&/No unit/.test(emp.empty));
  s.ok('print data is plain (no function) and keeps the model\'s rows',(d=>d.rows.length===own.rows.length&&typeof d.cols[0].get==='undefined'&&d.printedBy==='X'&&d.printedOn==='2026-12-18')(JSON.parse(J(R('pdv2mnPrintData(pdv2mnStmtReport('+parcels+','+J(mrange)+',"owner",null),"2026-12-18","X")')))));

  s.section('payments: the screen and the print agree');
  const today='2026-12-18',wide={from:'2026-01-01',to:'2026-12-31'};
  const PV=(f)=>JSON.parse(J(R('(()=>{const v=pdv2mnPayFiltered('+parcels+','+J(f)+','+J(today)+');return{g:v.groups.map(g=>g.number+"|"+g.day+"|"+g.net),p:v.parcels.length,u:v.undated};})()')));
  const open=PV({});const ranged=PV(wide);
  s.ok('no range: every group; a year range keeps only the dated ones and says how many have no date',open.g.length>=ranged.g.length&&ranged.u===open.g.filter(x=>x.split('|')[1]==='').length);
  const only=R('pdCprGroups('+parcels+',"2026-12-18")').filter(g=>g.day);
  const day=only[0].day;
  const dayView=PV({from:day,to:day});
  s.ok('a one-day range keeps exactly the groups dated that day',dayView.g.length===only.filter(g=>g.day===day).length&&dayView.g.every(x=>x.split('|')[1]===day));
  const PRT=(range,aud,f)=>JSON.parse(J(R('pdv2mnPayReport('+parcels+','+J(today)+','+J(range)+','+J(aud)+','+J(f||{})+')')));
  const decR=R('pdv2mnPrintRange("month","2026-12-18",{month:"2026-12"})');
  const pr=PRT(decR,'owner'),scr=PV({from:decR.from,to:decR.to});
  eq('print rows = the screen\'s CPR groups for the same range (same numbers, same order)',pr.rows.map(r=>r[0]),scr.g.map(x=>x.split('|')[0]));
  eq('print total net = the screen\'s "net in view" (sum of the groups\' net)',pr.total[pr.cols.findIndex(c=>c.h==='Net (Rs)')],scr.g.reduce((n,x)=>n+Number(x.split('|')[2]),0));
  s.ok('settled + pending = CPR numbers in the figures',pr.figures[1][1]+pr.figures[2][1]===pr.figures[0][1]&&pr.figures[0][1]===pr.rows.length);
  const babP=PRT(decR,'babar');
  s.ok('the babar payments model has no money column and no Groovy / net / COD word',babP.cols.every(c=>c.t!=='rs')&&!/groovy|net|cod|60 ?%/i.test(J({c:babP.cols,f:babP.figures,l:babP.lines,n:babP.notes.filter(n=>!/net per whole parcel/.test(n))})));
  s.ok('a filter on the screen is on the print (state / search) and named in its lines',(m=>m.lines.some(l=>/Payment state/.test(l)))(PRT(decR,'owner',{status:'remitted'})));
  const k=JSON.parse(J(R('pdv2mnKpis('+parcels+','+J(today)+')'))),ps=R('pdPayStats('+parcels+','+J(today)+')');
  eq('KPI strip equals pdPayStats (received, pending, overdue)',[k.received.net,k.received.n,k.pending.n,k.overdue.n],[ps.by.remitted.net,ps.by.remitted.n,ps.by.partial.n+ps.by.notremitted.n,ps.overdue]);
  eq('KPI pending net = on a CPR not settled + not remitted',k.pending.net,ps.by.partial.net+ps.by.notremitted.net);

  s.section('the Payments and Statement tabs, and the print sheet (DOM)');
  const dom=E.dom;
  // The fixture parcels are from Dec 2026 and the print sheet starts on "this month": pin the app's day to one in that month,
  // or from 1 Jan 2027 the sheet is empty and the test finds no rows to print.
  R('pdPktDay=function(){return "2026-12-18";}');
  R('pdSetView("payments")');await settle();
  s.ok('Payments: KPI strip, state chips, CPR chips, range button, print button',dom.byClass(dom.main,'pdv2-mn-kpi').length===3&&dom.byClass(dom.main,'pd-fchip').length>3&&!!dom.find('pd-pay-range')&&!!dom.find('pd-pay-print')&&dom.byClass(dom.main,'pdv2-mn-cs').length>0);
  dom.click(dom.find('pd-pay-range'));await settle();
  dom.click(dom.byClass(dom.body,'pdv2-pc-pre').filter(n=>/Last month|This month/.test(n.textContent))[0]);await settle();
  s.ok('picking a range on Payments filters the CPR list and keeps it in memory only',R('_pdPay.rng')!=='all'&&/CPR number/.test(dom.main.textContent));
  R('pdv2mnPaySetRange("all")');await settle();
  s.ok('back to all time',R('_pdPay.rng')==='all');
  const writes0=J(E.log.writes||[]);
  dom.click(dom.find('pd-pay-print'));await settle();
  s.ok('the print sheet opens with Day / Week / Month / Custom and a preview',!!dom.find('pdv2-mn-go')&&dom.byClass(dom.body,'pdv2-mn-seg-b').length>=4);
  const calls=[];E.a.ctx.window=E.a.ctx.window||{};E.a.ctx.window.printDocument=async o=>{calls.push(JSON.parse(J(o)));};
  dom.click(dom.find('pdv2-mn-go'));await settle();
  s.ok('Print calls printDocument(denim-report) with the preview\'s model and a filename',calls.length===1&&calls[0].type==='denim-report'&&/^Denim-payments-.*owner\.pdf$/.test(calls[0].filename)&&calls[0].data.rows.length>0);
  R('pdSetView("statement")');await settle();
  s.ok('Statement: month stepper, article table with a total row, sticky totals, Excel and Print buttons',!!dom.find('pd-st-month')&&dom.byClass(dom.main,'pdv2-mn-tbl').length===1&&dom.byClass(dom.main,'tot').length===1&&dom.byClass(dom.main,'pdv2-mn-sticky').length===1&&!!dom.find('pd-st-print'));
  s.ok('Statement: the sticky bar and the Babar receives tile say the same figure',(()=>{const f=dec.totals.receives.toLocaleString('en-US');return new RegExp('Babar receives Rs '+f).test(dom.byClass(dom.main,'pdv2-mn-sticky')[0].textContent);})());
  calls.length=0;dom.click(dom.find('pd-st-print'));await settle();dom.click(dom.find('pdv2-mn-go'));await settle();
  s.ok('Statement print defaults to the month on screen: its total row is the screen total',calls.length===1&&calls[0].type==='denim-report'&&calls[0].data.total[calls[0].data.cols.findIndex(c=>c.h==='Babar receives')]===dec.totals.receives);
  s.ok('no write happened (no setDoc / batch)',J(E.log.writes||[])===writes0);

  s.section('print engine: the denim-report variant draws the table and totals');
  {
    const a=harness.loadApp({files:['js/print-engine.js'],currentPage:'dashboard',globals:{console:{log(){},info(){},error(){},warn(){}}}});
    const calls2=[];const doc={__groovyFonts:{},__groovyPage:undefined,__groovyY:40,setFont(){},setFontSize(){},setTextColor(){},setDrawColor(){},setFillColor(){},setLineWidth(){},line(){},rect(){},roundedRect(){},addPage(){calls2.push('page');},getTextWidth(t){return String(t).length*4;},splitTextToSize(t){return [String(t)];},text(t){calls2.push(Array.isArray(t)?t.join(' '):String(t));},addFileToVFS(){},addFont(){},getNumberOfPages(){return 1;},setPage(){},getFontList(){return{};},internal:{pageSize:{getWidth:()=>842,getHeight:()=>595}}};
    let ok=true,err='';
    try{a.ctx.__d=doc;a.ctx.__m=JSON.parse(J(R('pdv2mnPrintData(pdv2mnStmtReport('+parcels+','+J(mrange)+',"owner",null),"2026-12-18","X")')));a.run('_renderDenimReport(__d,__m)');}catch(e){ok=false;err=String(e&&e.stack||e);}
    s.ok('_renderDenimReport runs over the model ('+err.slice(0,160)+')',ok);
    const txt=calls2.join('|');
    s.ok('it draws the title, a row per article and the total row',/Statement of Babar/.test(txt)&&dec.perArticle.every(x=>txt.indexOf(x.product.slice(0,20))>=0)&&/Total/.test(txt));
    s.ok('it is registered: label, landscape, English only, known type',/'denim-report': 'Project Denim'/.test(read('js/print-engine.js'))&&/'denim-report': 'landscape'/.test(read('js/print-engine.js'))&&/'denim-report': 'none'/.test(read('js/print-engine.js'))&&/'denim-report': _renderDenimReport/.test(read('js/print-engine.js')));
  }

  s.section('source rules (js/pdv2-money.js)');
  const nc=SRC.replace(/\/\*[\s\S]*?\*\//g,'');
  s.ok('no Firestore call, no write verb, no storage',!/\b(getDocs?|setDoc|addDoc|updateDoc|deleteDoc|writeBatch|runTransaction|onSnapshot|collection\(|doc\()\s*\(/.test(nc)&&!/localStorage|sessionStorage|indexedDB/.test(nc));
  s.ok('no innerHTML / document.write / browser dialogs / debug output',!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\b(alert|confirm|prompt)\(|console\./.test(nc));
  s.ok('every top-level name is prefixed pdv2mn / _pdv2mn / PDV2MN',(nc.match(/^(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)||[]).every(l=>/\s(_?pdv2mn|PDV2MN)/.test(l)));
  const idx=read('index.html'),sw=read('sw.js'),PD=read('js/project-denim.js');
  s.ok('script tag after pdv2-parcels.js and before project-denim.js, and precached',/pdv2-parcels\.js[^>]*><\/script>\s*<script src="\/js\/pdv2-money\.js[^>]*><\/script>(?:\s*<script src="\/js\/pdv2-[a-z]+\.js[^>]*><\/script>)*\s*<script src="\/js\/project-denim\.js/.test(idx)&&/'\/js\/pdv2-money\.js'/.test(sw));
  s.ok('the replaced markup is gone: payment tiles, select filter, article cards, month select',!/_pdPayTilesInto|_pdPayFilterBar|_pdStArticleNode|pd-st-month'\);\s*const w/.test(PD));
  s.ok('the babar column sets name no Groovy / pool / costs column',!/babar:\[[^\]]*(Groovy|Net Pool|Costs)/.test(SRC.replace(/\n/g,' ')));
  return s;
}
module.exports=async function(){return checks();};
