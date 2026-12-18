/* Project Denim v2 phase 3 (Dec 2026): the Parcels tab's date range, Excel export and detail sheet, js/pdv2-parcels.js, over the Stage 2 harness (tests/project-denim-parcels.test.js exports its env and fixture).
   Held: the range presets on hand-picked days (month and year boundaries, a leap February, Pakistan midnight through pdPktDay, custom reversed or bad), the filter on the order day (both ends
   inclusive), tiles / chips / count follow the range and every other filter, the empty state with Clear filters, the choice is kept in memory only, the export rows equal the filtered rows
   (count, order, whole list not just the first page), no Groovy-share column anywhere, the formula-injection guard, the real vendored SheetJS reads the produced workbook back, the preview sheet
   (rows, columns, filters, first 5 rows), the detail sheet (timeline only from fields the record carries, money lines, CN copy), no read and no write, source rules.
   NOT proved: how it looks (Playwright), a real download on a phone or an installed PWA, real data. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite,ROOT}=harness;
const P=require('./project-denim-parcels.test.js');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC=read('js/pdv2-parcels.js');
const J=JSON.stringify;
const settle=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setTimeout(r,0));};

// the pure half alone, in its own context (it must need nothing else)
function pure(){const c=vm.createContext({});vm.runInContext(SRC.replace(/\/\* ── render[\s\S]*$/,''),c);return c;}

async function checks(){
  const realNow=Date.now; // the app context shares the host's Date: restore it, or every later suite sees a frozen clock
  try{return await body();}finally{Date.now=realNow;}
}
async function body(){
  const s=suite('project-denim-parcels-v2');const eq=(l,a,b)=>s.ok(l,J(a)===J(b),'got '+J(a)+' expected '+J(b));
  const C=pure(),R=(id,t,cu)=>JSON.parse(J(vm.runInContext('pdv2pcRange('+J(id)+','+J(t)+','+J(cu||null)+')',C)));

  s.section('range presets (pure; days are Pakistan calendar days, YYYY-MM-DD)');
  eq('today',[R('today','2026-12-18').from,R('today','2026-12-18').to],['2026-12-18','2026-12-18']);
  eq('last 7 days is today and the six before',[R('7','2026-12-18').from,R('7','2026-12-18').to],['2026-12-12','2026-12-18']);
  eq('last 7 crosses a month end',R('7','2026-03-03').from,'2026-02-25');
  eq('last 30 days is 30 days inclusive',[R('30','2026-12-18').from,R('30','2026-12-18').to],['2026-11-19','2026-12-18']);
  eq('last 30 crosses a year end',R('30','2027-01-10').from,'2026-12-12');
  eq('this month runs from the 1st to today',[R('month','2026-12-18').from,R('month','2026-12-18').to],['2026-12-01','2026-12-18']);
  eq('this month on the 1st is one day',[R('month','2026-12-01').from,R('month','2026-12-01').to],['2026-12-01','2026-12-01']);
  eq('last month is the whole previous month',[R('last','2026-12-18').from,R('last','2026-12-18').to],['2026-11-01','2026-11-30']);
  eq('last month from the 31st of a long month',[R('last','2026-03-31').from,R('last','2026-03-31').to],['2026-02-01','2026-02-28']);
  eq('last month in a leap year has 29 days',R('last','2028-03-01').to,'2028-02-29');
  eq('last month across a year end',[R('last','2027-01-05').from,R('last','2027-01-05').to],['2026-12-01','2026-12-31']);
  eq('all time is open at both ends',[R('all','2026-12-18').from,R('all','2026-12-18').to],['','']);
  eq('an unknown id is all time',R('bogus','2026-12-18').id,'all');
  eq('no valid today gives an open range',[R('7','').from,R('7','nope').to],['','']);
  eq('custom keeps both dates',[R('custom','2026-12-18',{from:'2026-11-05',to:'2026-11-20'}).from,R('custom','2026-12-18',{from:'2026-11-05',to:'2026-11-20'}).to],['2026-11-05','2026-11-20']);
  eq('custom reversed is swapped',[R('custom','2026-12-18',{from:'2026-11-20',to:'2026-11-05'}).from,R('custom','2026-12-18',{from:'2026-11-20',to:'2026-11-05'}).to],['2026-11-05','2026-11-20']);
  eq('custom drops an impossible date (31 Feb)',[R('custom','2026-12-18',{from:'2026-02-31',to:'2026-03-02'}).from,R('custom','2026-12-18',{from:'2026-02-31',to:'2026-03-02'}).to],['','2026-03-02']);
  const chk=(a,b)=>vm.runInContext('pdv2pcCustomCheck('+J(a)+','+J(b)+')',C);
  s.ok('custom check: both required, in order',chk('','2026-01-01')!==''&&chk('2026-02-01','2026-01-01')!==''&&chk('2026-01-01','2026-01-01')===''&&chk('2026-01-01','2026-01-31')==='');
  eq('range words: one day',vm.runInContext('pdv2pcRangeDates({from:"2026-12-18",to:"2026-12-18"})',C),'18 Dec 2026');
  eq('range words: same year drops the first year',vm.runInContext('pdv2pcRangeDates({from:"2026-12-12",to:"2026-12-18"})',C),'12 Dec - 18 Dec 2026');

  s.section('tally and the formula guard (pure)');
  const T=JSON.parse(J(vm.runInContext('pdv2pcTally([{bucket:"delivered",cod:100},{bucket:"delivered",cod:null},{bucket:"returned",cod:50},{bucket:"norecord",sub:"before",cod:null},{bucket:"zzz",cod:9}],["delivered","returned","norecord"])',C)));
  eq('tally counts per bucket, an unknown bucket is ignored',[T.n,T.counts.delivered,T.counts.returned,T.counts.norecord],[5,2,1,1]);
  eq('tally sums COD, a missing COD adds nothing',[T.cod.delivered,T.cod.returned],[100,50]);
  eq('tally splits the no-record parcels',T.noRecord,{none:0,before:1});
  const sf=v=>vm.runInContext('pdv2pcSafe('+J(v)+')',C);
  s.ok('formula guard prefixes = + - @ and a leading tab, leaves text and numbers alone',sf('=SUM(A1)')==="'=SUM(A1)"&&sf('+1')==="'+1"&&sf('-2')==="'-2"&&sf('@x')==="'@x"&&sf('\tx')==="'\tx"&&sf('Rs 5')==='Rs 5'&&sf(-5)===-5&&sf('')==='');
  s.ok('no export column names Groovy or a share',!Object.keys(vm.runInContext('PDV2PC_EXPORT',C)).some(a=>vm.runInContext('PDV2PC_EXPORT['+J(a)+']',C).some(c=>/groovy|60 ?%|share|40 ?%/i.test(c.h))));
  s.ok('the export table is keyed by audience (owner and babar), an unknown audience gives null',J(Object.keys(vm.runInContext('PDV2PC_EXPORT',C)))==='["owner","babar"]'&&vm.runInContext('pdv2pcExport([],"nobody",{})',C)===null);

  s.section('timeline (pure): only fields the record carries');
  const tl=p=>JSON.parse(J(vm.runInContext('pdv2pcTimeline('+J(p)+',{kind:"none"})',C)));
  const base={day:'2026-11-20',pxDay:'2026-11-21',raw:'Delivered',sub:''};
  const t1=tl(Object.assign({bucket:'delivered',deliveryDay:'2026-11-24',cod:100,pay:{cod:100,c1:'C9',d1:'2026-12-02',c2:'',d2:'',settle:true,settleDay:'2026-12-03'}},base));
  eq('delivered and settled: ordered, booked, delivered, CPR, settled',t1.map(x=>x.label),['Ordered on Shopify','Booked with PostEx','Delivered','On CPR C9','Settled by PostEx']);
  s.ok('every step carries a date from the record',t1.map(x=>x.sub).join('|')==='20 Nov 2026|21 Nov 2026|24 Nov 2026|2 Dec 2026|3 Dec 2026'&&t1[4].state==='cur');
  const t2=tl(Object.assign({bucket:'delivered',deliveryDay:'',cod:100,pay:{cod:100,c1:'',d1:'',c2:'',d2:'',settle:false}},base));
  s.ok('no delivery date says so, no CPR is a pending step and invents no date',t2[2].sub==='date not on record'&&t2[3].state==='pending'&&t2[3].sub==='no CPR number yet');
  const t3=tl(Object.assign({},base,{bucket:'out',raw:'Delivery En-Route',deliveryDay:'',pay:null}));
  s.ok('in flight: current step is the courier status, Delivered is pending with no date',t3[2].state==='cur'&&/En-Route/.test(t3[2].sub)&&t3[3].label==='Delivered'&&t3[3].state==='pending'&&t3[3].sub==='not yet');
  const t4=tl({day:'2026-04-02',bucket:'norecord',sub:'before',raw:'',pxDay:'',pay:null});
  s.ok('no courier record: two steps, no booked date invented',t4.length===2&&t4[1].state==='cur'&&/older than PostEx/.test(t4[1].sub));
  const t5=JSON.parse(J(vm.runInContext('pdv2pcTimeline('+J(Object.assign({bucket:'returned',raw:'Returned',pay:null},base))+',{kind:"received",doc:{receivedDay:"2026-12-05",receivedByName:"Umair"}})',C)));
  s.ok('returned and received: the warehouse step carries the scan day and who',t5[3].label==='Received at the warehouse'&&/5 Dec 2026 by Umair/.test(t5[3].sub)&&t5[3].state==='cur');
  const t6=JSON.parse(J(vm.runInContext('pdv2pcTimeline('+J(Object.assign({bucket:'returned',raw:'Returned',pay:null},base))+',{kind:"unavailable"})',C)));
  s.ok('returned, receipts unreadable: pending and says why (never "not received")',t6[3].state==='pending'&&/could not be read/.test(t6[3].sub));

  s.section('the Parcels tab over the fixture (17 parcels)');
  const mk=async(o)=>{const E=P._mkEnv(Object.assign({store:P._fixture()},o||{}));await E.page();return E;};
  const E=await mk();
  E.R('Date.now=function(){return Date.parse("2026-12-08T10:00:00+05:00")}');
  const total=E.R('_pdPar.data.parcels.length');
  eq('loaded: all parcels listed',E.rows().length,Math.min(100,total));
  const all=E.R('_pdPar.data.parcels.map(p=>p.day)');
  const cnt=(a,b)=>all.filter(d=>d&&(!a||d>=a)&&(!b||d<=b)).length;
  const txt=()=>E.text();
  const rng=async(id,cu)=>{E.R('pdSetRange('+J(id)+','+J(cu||null)+')');await settle();};
  s.ok('the native date inputs are gone, the range button is there',!E.dom.find('pd-f-from')&&!E.dom.find('pd-f-to')&&!!E.dom.find('pd-f-range'));
  await rng('7');eq('last 7 days (1-8 Dec): list = parcels dated in it, both ends inclusive',E.rows().length,cnt('2026-12-02','2026-12-08'));
  s.ok('the count line follows the range',new RegExp('of '+cnt('2026-12-02','2026-12-08')+' parcels').test(txt()));
  await rng('today');eq('today (8 Dec)',E.rows().length,cnt('2026-12-08','2026-12-08'));
  await rng('month');eq('this month',E.rows().length,cnt('2026-12-01','2026-12-08'));
  await rng('last');eq('last month (November)',E.rows().length,cnt('2026-11-01','2026-11-30'));
  await rng('custom',{from:'2026-11-25',to:'2026-12-01'});eq('custom 25 Nov - 1 Dec',E.rows().length,cnt('2026-11-25','2026-12-01'));
  s.ok('custom is kept as dates in memory only (no storage call)',E.R('_pdPf.rng')==='custom'&&E.R('_pdPf.cf')==='2026-11-25'&&!/localStorage|sessionStorage|indexedDB/.test(SRC));
  const inRange=E.R('_pdPcView().tally.n');
  eq('tiles and chips tally the same range: All chip = rows in the range',inRange,cnt('2026-11-25','2026-12-01'));
  eq('per-status counts add up to the range',E.R('Object.values(_pdPcView().tally.counts).reduce((a,b)=>a+b,0)'),inRange);
  E.R('pdSetFilter("status","delivered")');await settle();
  eq('status chip combines with the range',E.rows().length,E.R('_pdPcView().tally.counts.delivered'));
  E.R('pdSetFilter("q","zzzz")');await settle();
  s.ok('nothing matches: empty state with Clear filters inside it',/No parcels match these filters/.test(txt())&&E.dom.byClass(E.dom.main,'empty').some(e=>E.dom.all(e,n=>n.tagName==='BUTTON'&&n.textContent==='Clear filters').length===1));
  E.R('pdClearFilters()');await settle();
  s.ok('Clear filters resets the range, status and search',E.R('_pdPf.rng')==='all'&&E.R('_pdPf.status')===''&&E.R('_pdPf.q')==='');
  eq('and every parcel is back',E.R('_pdPcView().list.length'),total);

  s.section('Pakistan midnight (pdPktDay is what "today" means)');
  const day=ms=>{E.R('Date.now=function(){return '+ms+'}');return E.R('pdPktDay()');};
  eq('18:59 UTC on the 17th is still the 17th in Pakistan',day(Date.parse('2026-12-17T18:59:00Z')),'2026-12-17');
  eq('19:01 UTC on the 17th is already the 18th',day(Date.parse('2026-12-17T19:01:00Z')),'2026-12-18');
  E.R('Date.now=function(){return Date.parse("2026-12-17T19:01:00Z")}');
  E.R('pdSetRange("today")');await settle();
  eq('"Today" follows that day',E.R('_pdPcView().range.from'),'2026-12-18');
  E.R('Date.now=function(){return Date.parse("2026-12-08T10:00:00+05:00")}');E.R('pdClearFilters()');await settle();

  s.section('export: exactly the rows on screen');
  const cases=[['all',null,''],['7',null,''],['custom',{from:'2026-11-25',to:'2026-12-01'},''],['all',null,'delivered'],['month',null,'returned']];
  for(const c of cases){
    E.R('pdClearFilters()');E.R('pdSetRange('+J(c[0])+','+J(c[1])+')');if(c[2])E.R('pdSetFilter("status",'+J(c[2])+')');await settle();
    const shown=E.R('_pdPcView().list.map(p=>p.orderNumber)'),ex=E.R('pdv2pcExport(_pdPcView().list,"owner",pdv2pcExportCtx())');
    eq('range '+c[0]+(c[2]?' + '+c[2]:'')+': export row count = list count, same order',[ex.rows.length,ex.rows.map(r=>r[0].slice(1))],[shown.length,shown]);
  }
  E.R('pdClearFilters()');await settle();
  eq('the export is the whole filtered list, not the first page (limit does not cut it)',E.R('(_pdPf.limit=2,pdv2pcExport(_pdPcView().list,"owner",pdv2pcExportCtx()).rows.length)'),total);
  E.R('_pdPf.limit=PD_PX_PAGE');
  const ex=E.R('pdv2pcExport(_pdPcView().list,"owner",pdv2pcExportCtx())');
  eq('columns',ex.head,['Order #','Order date','CN','Status','PostEx status','Products','Babar units','Mixed parcel','COD, whole parcel (Rs)','Courier fee + tax (Rs)','Expected net (Rs)','Payment','CPR no.','CPR date']);
  s.ok('every row has one cell per column',ex.rows.every(r=>r.length===ex.head.length));
  s.ok('no cell or heading mentions Groovy or a share',!/groovy|share/i.test(J(ex)));
  const dv=ex.rows.filter(r=>r[3]==='Delivered')[0];
  s.ok('a delivered row: COD, fee+tax and expected net are numbers, net = COD - fee - tax',typeof dv[8]==='number'&&typeof dv[9]==='number'&&dv[10]===dv[8]-dv[9]);

  s.section('the preview sheet and the download');
  E.R('pdSetRange("7")');await settle();
  const sheet=()=>E.dom.byClass(E.dom.body,'pdv2-sheet')[0];
  const X=vm.createContext({module:{exports:{}},self:{},window:{}});X.exports=X.module.exports;
  vm.runInContext(read('assets/vendor/xlsx-0.18.5.full.min.js'),X);
  const XL=X.module.exports;
  let wrote=null;
  E.a.ctx.XLSX={utils:XL.utils,writeFile:(wb,name)=>{wrote={name,buf:XL.write(wb,{type:'buffer',bookType:'xlsx'})};}};
  const want=E.R('_pdPcView().list.length');
  E.dom.click(E.dom.find('pd-f-export'));await settle();
  const sh=sheet();
  s.ok('the preview sheet opens as a dialog with the row and column counts',!!sh&&sh.getAttribute('role')==='dialog'&&new RegExp('Rows'+want+'Columns14').test(sh.textContent));
  s.ok('it names the active filter',/Order date: Last 7 days/.test(sh.textContent));
  const trs=E.dom.all(sh,n=>n.tagName==='TR');
  eq('it shows the header plus the first 5 rows',trs.length,1+Math.min(5,want));
  const dl=E.dom.all(sh,n=>n.tagName==='BUTTON'&&n.textContent==='Download .xlsx')[0];
  E.dom.click(dl);await settle();
  s.ok('Download writes ONE workbook named by the day, closes the sheet and toasts',!!wrote&&/^Denim-parcels-2026-12-08\.xlsx$/.test(wrote.name)&&!sheet()&&/Downloaded/.test(E.dom.find('pdv2-toast').textContent));
  const wb=XL.read(wrote.buf,{type:'buffer'});
  const rows=XL.utils.sheet_to_json(wb.Sheets.Parcels,{header:1});
  s.ok('the vendored SheetJS reads it back: header + as many rows as the list',J(wb.SheetNames)==='["Parcels","Export info"]'&&rows.length===1+want&&rows[0].length===14);
  s.ok('the first data row equals the export mapping',J(rows[1].map(x=>x===undefined?'':x))===J(E.R('pdv2pcExport(_pdPcView().list,"owner",pdv2pcExportCtx())').rows[0]));
  s.ok('the info sheet lists the filter and the row count',/Last 7 days/.test(J(XL.utils.sheet_to_json(wb.Sheets['Export info'],{header:1})))&&XL.utils.sheet_to_json(wb.Sheets['Export info'],{header:1})[1][1]===want);
  // empty export
  E.R('pdSetFilter("q","zzzz")');await settle();E.dom.click(E.dom.find('pd-f-export'));await settle();
  const dl0=E.dom.all(sheet(),n=>n.tagName==='BUTTON'&&n.textContent==='Download .xlsx')[0];
  s.ok('no rows: the sheet says so and Download is disabled',/No rows to export/.test(sheet().textContent)&&dl0.disabled===true);
  E.R('pdv2SheetClose()');
  // a missing library is told, nothing thrown
  E.a.ctx.XLSX=undefined;E.R('pdClearFilters()');await settle();E.dom.click(E.dom.find('pd-f-export'));await settle();
  E.dom.click(E.dom.all(sheet(),n=>n.tagName==='BUTTON'&&n.textContent==='Download .xlsx')[0]);await settle();
  s.ok('library missing: a toast says nothing was exported',/not loaded/.test(E.dom.find('pdv2-toast').textContent));
  E.R('pdv2SheetClose()');

  s.section('the hostile export (formula injection)');
  {const S=P._fixture((S,h)=>{h.prod(8800,'=HYPERLINK("x") | x','GD019',[28]);S['project_denim_products/8800']={productId:'8800',title:'x',supplier:'Babar Enterprise',active:true,addedAt:1,addedBy:'afnan',updatedAt:1,updatedBy:'afnan'};
      h.line(2001,1,{sku:'GD019-28',product_title:'=HYPERLINK("x") | x'});h.order(2001,5100,{});h.px('PXH','#5100','-cmd|calc',{cod:1});});
    const F=await mk({store:S});const r=F.R('pdv2pcExport(_pdPcView().list,"owner",pdv2pcExportCtx())');
    const row=r.rows.filter(x=>/HYPERLINK/.test(x[5]))[0];
    s.ok('a product title that starts with = is prefixed, a status that starts with - too',!!row&&/^'=/.test(row[5].split(' · ')[0])||/^'/.test(row[5]));
    s.ok('no exported text cell starts with a formula character',r.rows.every(x=>x.every(c=>typeof c!=='string'||!/^[=+\-@\t\r]/.test(c)))); }

  s.section('the detail sheet');
  const F2=await mk();
  const first=F2.dom.all(F2.dom.main,n=>n.tagName==='BUTTON'&&n.className==='pd-prow-btn'&&/5001/.test(n.textContent))[0];
  F2.dom.click(first);await settle();
  const ds=F2.dom.byClass(F2.dom.body,'pdv2-sheet')[0];
  s.ok('a tap on a row opens the sheet (no inline expansion)',!!ds&&F2.dom.byClass(F2.dom.main,'pd-pdetail').length===0);
  const dt=ds.textContent;
  s.ok('it shows CN, money lines, units, timeline',/CN PX1/.test(dt)&&/Money \(whole parcel\)/.test(dt)&&/Rs 7,200/.test(dt)&&/Babar units/.test(dt)&&/Delivery timeline/.test(dt)&&/24 Nov 2026/.test(dt));
  s.ok('the timeline is built from the record, in order',F2.dom.byClass(ds,'pdv2-pc-step').length>=3);
  s.ok('a mixed parcel says so',/Mixed parcel/.test(dt));
  let copied=null;F2.a.ctx.navigator={clipboard:{writeText:t=>{copied=t;return Promise.resolve();}}};
  F2.dom.click(F2.dom.all(ds,n=>n.tagName==='BUTTON'&&n.textContent==='Copy CN')[0]);await settle();
  eq('Copy CN puts the CN on the clipboard and says so',[copied,/CN copied/.test(F2.dom.find('pdv2-toast').textContent)],['PX1',true]);
  F2.R('pdv2SheetClose()');
  s.ok('closing removes the sheet and the scrim',F2.dom.byClass(F2.dom.body,'pdv2-sheet').length===0&&F2.dom.byClass(F2.dom.body,'pdv2-scrim').length===0);

  s.section('range sheet');
  const G=await mk();
  G.dom.click(G.dom.find('pd-f-range'));await settle();
  const rs=G.dom.byClass(G.dom.body,'pdv2-sheet')[0];
  s.ok('opens with the seven choices',!!rs&&G.dom.byClass(rs,'pdv2-pc-pre').map(n=>n.textContent).join('|').replace(/\d[^|]*?(?=\|)/g,'').length>0&&G.dom.byClass(rs,'pdv2-pc-pre').length===7);
  s.ok('All time is the one pressed',G.dom.byClass(rs,'pdv2-pc-pre').filter(n=>n.getAttribute('aria-pressed')==='true').length===1&&/All time/.test(G.dom.byClass(rs,'pdv2-pc-pre').filter(n=>n.getAttribute('aria-pressed')==='true')[0].textContent));
  G.dom.click(G.dom.byClass(rs,'pdv2-pc-pre').filter(n=>/Last 30 days/.test(n.textContent))[0]);await settle();
  s.ok('a preset applies at once, closes the sheet and the button shows it',G.R('_pdPf.rng')==='30'&&G.dom.byClass(G.dom.body,'pdv2-sheet').length===0&&/Last 30 days/.test(G.dom.find('pd-f-range').textContent));
  G.dom.click(G.dom.find('pd-f-range'));await settle();
  const rs2=G.dom.byClass(G.dom.body,'pdv2-sheet')[0];
  G.dom.click(G.dom.byClass(rs2,'pdv2-pc-pre').filter(n=>/Custom/.test(n.textContent))[0]);await settle();
  G.dom.find('pdv2-pc-from').value='2026-12-05';G.dom.find('pdv2-pc-to').value='2026-12-01';
  G.dom.click(G.dom.byClass(rs2,'pdv2-pc-apply')[0]);await settle();
  s.ok('a reversed custom pair is refused with a message and the sheet stays',/must be on or before/.test(rs2.textContent)&&G.R('_pdPf.rng')==='30');
  G.dom.find('pdv2-pc-to').value='2026-12-06';G.dom.click(G.dom.byClass(rs2,'pdv2-pc-apply')[0]);await settle();
  s.ok('a good custom pair applies and shows its dates on the button',G.R('_pdPf.rng')==='custom'&&/5 Dec - 6 Dec 2026/.test(G.dom.find('pd-f-range').textContent));

  s.section('performance (pure filtering at 752 parcels)');
  {const big=[];for(let i=0;i<752;i++)big.push({orderNumber:String(5000+i),day:'2026-'+String(1+i%12).padStart(2,'0')+'-'+String(1+i%28).padStart(2,'0'),bucket:['delivered','returned','out'][i%3],cn:'CN'+i,raw:'x',mixed:i%5===0,createdMs:i,cod:i,items:[{title:'Classic Straight Leg | Raw Black',size:'30',sku:'GD017-30'}]});
    E.a.ctx.__big=big;const t0=process.hrtime.bigint();E.R('(()=>{const r=pdv2pcRange("30","2026-12-18");const b=pdFilterParcels(__big,{from:r.from,to:r.to,q:"black",sort:"cod",status:""});return pdv2pcTally(b,["delivered","returned","out"]).n})()');
    const took=Number(process.hrtime.bigint()-t0)/1e6;
    s.ok('range + search + sort + tally over 752 parcels in under 100 ms (node: '+took.toFixed(1)+' ms)',took<100); }

  s.section('source rules (js/pdv2-parcels.js)');
  const nc=SRC.replace(/\/\*[\s\S]*?\*\//g,'');
  s.ok('no Firestore call, no write verb, no storage',!/\b(getDocs?|setDoc|addDoc|updateDoc|deleteDoc|writeBatch|runTransaction|onSnapshot|collection\(|doc\()\s*\(/.test(nc)&&!/localStorage|sessionStorage|indexedDB|fetch\(/.test(nc));
  s.ok('no innerHTML / document.write / browser dialogs',!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\b(alert|confirm|prompt)\(/.test(nc));
  s.ok('every top-level name is prefixed pdv2pc / _pdv2pc / PDV2PC',(nc.match(/^(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)||[]).every(l=>/\s(_?pdv2pc|PDV2PC)/.test(l)));
  const idx=read('index.html'),sw=read('sw.js'),css=read('css/main.css'),PD=read('js/project-denim.js');
  s.ok('script tag after pdv2-overview.js and before project-denim.js, and precached',/pdv2-overview\.js[^>]*><\/script>\s*<script src="\/js\/pdv2-parcels\.js[^>]*><\/script>(?:\s*<script src="\/js\/pdv2-[a-z]+\.js[^>]*><\/script>)*\s*<script src="\/js\/project-denim\.js/.test(idx)&&/'\/js\/pdv2-parcels\.js'/.test(sw));
  s.ok('the replaced code is gone: native date inputs, inline row expansion',!/pd-f-'\+k|dt\('from'|_pdOpenParcel|pdToggleParcel/.test(PD)&&!/\.pd-range/.test(css));
  s.ok('the page keeps no Groovy share in the parcel code it exports',!/groovy/i.test(nc.replace(/^.*\/\/.*$/gm,'').replace(/never[^;]*groovy[^;]*/gi,'')));
  return s;
}
module.exports=async function(){return checks();};
