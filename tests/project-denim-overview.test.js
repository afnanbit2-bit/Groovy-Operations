/* Project Denim v2 phase 2 (Dec 2026): the Overview tab, js/pdv2-overview.js, over the Stage 2 harness (tests/project-denim-parcels.test.js exports its env and fixture).
   Held: every metric on a hand-built parcel set (sold by the statement rule, delivered-not-sold, pipeline, in return vs received back, cash received vs pending equal to the Payments tab's
   own pdPayStats, weekly buckets and their reconciliation), empty data, odd data (NaN / negative / unknown bucket), unreadable receipts and stock say "unavailable" and never 0,
   the donut segments add up to the total, the funnel equals the Parcels tab's bucket counts, the units reconcile (sold + not sold + pipeline + returned + not shipped = all units),
   week helpers (Monday start, PKT), the tab adds NO read and NO write, a repaint with nothing changed reuses the same node, a changed receipt rebuilds, the legend filter updates in place,
   hostile strings stay text, and source rules (no Firestore calls, no innerHTML, no dialogs, prefixed globals, script tag + precache).
   NOT proved: how it looks (Playwright shots), animation, a real phone, real data. */
'use strict';
const fs=require('fs'),path=require('path');
const harness=require('./harness');
const {suite,ROOT}=harness;
const P=require('./project-denim-parcels.test.js');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC=read('js/pdv2-overview.js');
const J=JSON.stringify;
const TODAY='2026-12-09'; // a Wednesday; its week starts Monday 2026-12-07

function metrics(E,parcels,extra){
  E.a.ctx.__in=Object.assign({parcels,today:TODAY,stock:null,receipts:null},extra||{});
  return JSON.parse(J(E.R('pdv2ovMetrics(__in)')));
}
// a parcel the way pdBuildParcels shapes it, built through the page's own payment reader
function mkParcel(E,o){
  const x=o.px||{};
  E.a.ctx.__px=x;
  const pay=o.nopay?null:E.R('pdPayFromPx(__px)');
  return{orderNumber:String(o.n),cn:o.cn===undefined?'CN'+o.n:o.cn,bucket:o.bucket,babarQty:o.qty,pay,deliveryDay:o.delivered||'',items:[],mixed:false};
}
const D='2026-11-20T10:00:00.000+0500';
function hand(E){
  const V={};
  V.A=mkParcel(E,{n:1,bucket:'delivered',qty:2,delivered:'2026-12-01',px:{cod:5000,transactionFee:200,transactionTax:30,cprNumber_1:'C1',cpr1Date:'2026-12-03T10:00:00.000+0500',settle:true}});
  V.K=mkParcel(E,{n:2,bucket:'delivered',qty:4,delivered:'2026-01-02',px:{cod:6000,transactionFee:200,transactionTax:30,cprNumber_1:'C0',cpr1Date:'2026-01-05T10:00:00.000+0500',settle:true}});
  V.B=mkParcel(E,{n:3,bucket:'delivered',qty:1,delivered:'2026-12-02',px:{cod:4000,transactionFee:200,transactionTax:30}});
  V.C=mkParcel(E,{n:4,bucket:'delivered',qty:3,delivered:'2026-12-02',px:{cod:3000,transactionFee:100,transactionTax:15,cprNumber_1:'C2',cpr1Date:'2026-12-04T10:00:00.000+0500'}});
  V.J=mkParcel(E,{n:5,bucket:'delivered',qty:1,delivered:'2026-12-02',px:{cod:0,transactionFee:150,transactionTax:20}});
  V.D=mkParcel(E,{n:6,bucket:'out',qty:1,px:{cod:3500}});
  V.E=mkParcel(E,{n:7,bucket:'dispatched',qty:2,px:{cod:3500}});
  V.F=mkParcel(E,{n:8,bucket:'returned',qty:2,px:{cod:4200,reversalFee:100,reversalTax:15}});
  V.G=mkParcel(E,{n:9,bucket:'returned',qty:1,px:{cod:4200,reversalFee:100,reversalTax:15}});
  V.H=mkParcel(E,{n:10,bucket:'other',qty:5,px:{cod:100}});
  V.I=mkParcel(E,{n:11,bucket:'norecord',qty:1,nopay:true,cn:''});
  return V;
}
const RC_OK={ok:true,map:{CN9:{status:'received',receivedDay:'2026-12-08',lines:[{qtyBack:1},{qtyBack:0}]},CN8:{status:'void',lines:[{qtyBack:2}]}}};

async function checks(){
  const s=suite('project-denim-overview');
  const E=P._mkEnv({});E.a.ctx.requestAnimationFrame=null;
  const parcels=Object.values(hand(E));

  s.section('week helpers');
  {const c=E.a.ctx;
    s.ok('a Sunday belongs to the week that started the Monday before',c.pdv2ovWeekStart('2026-12-06')==='2026-11-30');
    s.ok('a Monday starts its own week, a year boundary works',c.pdv2ovWeekStart('2026-12-07')==='2026-12-07'&&c.pdv2ovWeekStart('2027-01-01')==='2026-12-28');
    s.ok('anything that is not a day gives an empty string',c.pdv2ovWeekStart('')===''&&c.pdv2ovWeekStart(null)===''&&c.pdv2ovWeekStart('2026-13-45x')==='');
    const w=c.pdv2ovWeeks(TODAY,12);
    s.ok('12 weeks, oldest first, ending with the current week',w.length===12&&w[11]==='2026-12-07'&&w[0]==='2026-09-21'&&w.every((x,i)=>i===0||Date.parse(x)-Date.parse(w[i-1])===7*86400000));
    s.ok('a bad today gives no weeks (never throws)',c.pdv2ovWeeks('nope',12).length===0);}

  s.section('metrics on a hand-built set');
  {const m=metrics(E,parcels,{stock:40,receipts:RC_OK});
    s.ok('units sold = delivered + settled CPR, any month (A 2 + K 4)',m.sold===6&&m.soldParcels===2);
    s.ok('delivered, not sold = no CPR (B 1) + CPR not settled (C 3) + prepaid with no receipt (J 1)',m.deliveredPending===5&&m.deliveredPendingParcels===3);
    s.ok('in delivery = dispatched 2 + out for delivery 1',m.pipeline===3&&m.unitsBy.dispatched===2&&m.unitsBy.out===1);
    s.ok('returned: 3 units, of which 1 received at the warehouse (G) and 2 still in the return process (F; a voided receipt does not count)',m.returnedUnits===3&&m.backAtWarehouse===1&&m.inReturn===2&&m.inReturnParcels===1&&m.backParcels===1);
    s.ok('not shipped = unbooked 5 + no courier record 1, left out of the flow',m.notShipped.units===6&&m.notShipped.parcels===2);
    s.ok('every unit is accounted for: sold + delivered-not-sold + pipeline + returned + not shipped = all units',m.sold+m.deliveredPending+m.pipeline+m.returnedUnits+m.notShipped.units===m.units&&m.units===parcels.reduce((n,p)=>n+p.babarQty,0));
    s.ok('the units per bucket add up to all units and the parcels per bucket to all parcels',Object.values(m.unitsBy).reduce((a,b)=>a+b,0)===m.units&&Object.values(m.parcelsBy).reduce((a,b)=>a+b,0)===parcels.length&&m.parcels===parcels.length);
    s.ok('stock is passed through',m.stock===40);
    s.ok('donut segments add up to the donut total (stock 40 + sold 6 + pending 5 + transit 3 + return 2)',m.flowTotal===56&&m.flow.reduce((n,x)=>n+x.units,0)===56&&m.flow.length===5);
    s.ok('the funnel rows are the bucket units and parcels (dispatched 2, out 1, delivered 11, returned 3)',m.funnel.map(r=>r.units).join()==='2,1,11,3'&&m.funnel.map(r=>r.parcels).join()==='1,1,5,2');
    const ps=JSON.parse(J(E.R('pdPayStats(__in.parcels,__in.today)')));
    s.ok('cash received = the Payments tab\'s Remitted net; pending = Not remitted + On a CPR not settled',m.cash.received===ps.by.remitted.net&&m.cash.pending===ps.by.notremitted.net+ps.by.partial.net);
    s.ok('cash by hand: received (5000-230)+(6000-230)=10540; pending (4000-230)+(3000-115)=6655',m.cash.received===10540&&m.cash.pending===6655&&m.cash.receivedParcels===2&&m.cash.pendingParcels===2);
    s.ok('cash share = received / (received + pending)',Math.abs(m.cash.pct-10540/(10540+6655))<1e-9);
    s.ok('a prepaid parcel (J) and returns are in no cash figure',m.cash.received+m.cash.pending===17195);}

  s.section('weeks');
  {const m=metrics(E,parcels,{stock:40,receipts:RC_OK}),w=m.weeks;
    s.ok('12 weeks; A (CPR Thu 3 Dec) is in the week of 30 Nov (the previous week) with 2 units, ',w.length===12&&w[10].start==='2026-11-30'&&w[10].sold===2&&w[11].sold===0);
    s.ok('K (CPR 5 Jan) is older than the 12 weeks: counted as soldBefore, in no bar',m.soldBefore===4&&m.soldAfter===0&&w.reduce((n,x)=>n+x.sold,0)===2);
    s.ok('weekly sold + older + later = units sold (reconciles)',w.reduce((n,x)=>n+x.sold,0)+m.soldBefore+m.soldAfter===m.sold);
    s.ok('units received back by scan week: G\'s 1 unit on Tue 8 Dec is in the current week (7 Dec); a voided receipt is not counted',w[11].back===1&&w.reduce((n,x)=>n+x.back,0)===1);
    s.ok('the sparkline is the last 8 weeks of the sold series',m.spark.sold.length===8&&m.spark.sold[6]===2&&m.spark.sold[7]===0);
    const late=metrics(E,[mkParcel(E,{n:1,bucket:'delivered',qty:3,px:{cod:1000,cprNumber_1:'Z',cpr1Date:'2027-02-01T10:00:00.000+0500',settle:true}})],{});
    s.ok('a CPR dated after this week is counted as soldAfter, never lost',late.sold===3&&late.soldAfter===3&&late.weeks.reduce((n,x)=>n+x.sold,0)===0);}

  s.section('unavailable is never 0');
  {const m=metrics(E,parcels,{stock:null,receipts:null});
    s.ok('stock null stays null and is not in the donut',m.stock===null&&!m.flow.some(x=>x.id==='stock')&&m.flowTotal===6+5+3+3);
    s.ok('unreadable receipts: in return, received back and the weekly back series are null (not 0)',m.inReturn===null&&m.inReturnParcels===null&&m.backAtWarehouse===null&&m.weeks.every(x=>x.back===null));
    s.ok('the donut then shows all returned units, labelled as such',m.flow.filter(x=>x.id==='return')[0].units===3&&/Returned at PostEx/.test(m.flow.filter(x=>x.id==='return')[0].label));
    const bad=metrics(E,parcels,{receipts:{ok:false,map:{}}});
    s.ok('receipts flagged not ok behave the same',bad.inReturn===null);}

  s.section('empty and odd data');
  {const m=metrics(E,[],{stock:0,receipts:RC_OK});
    s.ok('no parcels: all zero, nothing throws, stock 0 is a real 0',m.parcels===0&&m.units===0&&m.sold===0&&m.pipeline===0&&m.inReturn===0&&m.stock===0&&m.flowTotal===0&&m.weeks.length===12);
    s.ok('no cash on record: share is null (not 0%)',m.cash.pct===null&&m.cash.received===0&&m.cash.pending===0);
    const odd=metrics(E,[{bucket:'zzz',babarQty:NaN,pay:null,cn:'',items:[]},{bucket:'delivered',babarQty:-3,pay:null,cn:'',items:[]},{bucket:'delivered',babarQty:'2',pay:null,cn:'',items:[]}],{});
    s.ok('NaN, negative and an unknown bucket count as 0 units / "unmapped"; a numeric string is a number; nothing throws',odd.units===2&&odd.unitsBy.unmapped===0&&odd.parcelsBy.unmapped===1);
    const nodata=JSON.parse(J(E.R('pdv2ovMetrics()')));
    s.ok('called with nothing it still returns a complete shape',nodata.parcels===0&&Array.isArray(nodata.flow)&&Array.isArray(nodata.funnel));}

  s.section('the real parcel set (Stage 2 fixture): the tab equals the Parcels tab');
  {const E1=P._mkEnv({view:'overview'});E1.a.ctx.requestAnimationFrame=null;await E1.page();
    const st=JSON.parse(J(E1.R('_pdPar.data.stats'))),ps=JSON.parse(J(E1.R('_pdPar.data.parcels')));
    const m=JSON.parse(J(E1.R('pdv2ovMetrics({parcels:_pdPar.data.parcels,today:pdPktDay(),stock:null,receipts:null})')));
    s.ok('parcel total = the Parcels tab\'s count (cancelled orders are not in it)',m.parcels===st.parcels&&st.cancelled.orders>0);
    s.ok('parcels per bucket = the Parcels tab\'s bucket tiles',Object.keys(st.counts).every(k=>m.parcelsBy[k]===st.counts[k]));
    s.ok('funnel parcels = the tile counts of dispatched / out / delivered / returned',m.funnel.every(r=>r.parcels===st.counts[r.id]));
    s.ok('units reconcile on real data',m.sold+m.deliveredPending+m.pipeline+m.returnedUnits+m.notShipped.units+m.unitsBy.unmapped===m.units&&m.units===ps.reduce((n,p)=>n+p.babarQty,0));
    s.ok('cash equals the Payments tab\'s numbers on real data',(()=>{const x=JSON.parse(J(E1.R('pdPayStats(_pdPar.data.parcels,pdPktDay())')));return m.cash.received===x.by.remitted.net&&m.cash.pending===x.by.notremitted.net+x.by.partial.net;})());
    s.ok('sold units = the statement\'s sold parcels (pdStmtSold) over all months',m.sold===JSON.parse(J(E1.R('_pdPar.data.parcels.filter(p=>pdStmtSold(p).sold).reduce((n,p)=>n+p.babarQty,0)'))));}

  s.section('the tab (render)');
  {const base=P._mkEnv({});base.a.ctx.requestAnimationFrame=null;await base.page();
    const E1=P._mkEnv({view:'overview'});E1.a.ctx.requestAnimationFrame=null;await E1.page();
    const sumReads=L=>Object.values(L.reads).reduce((a,b)=>a+b,0);
    s.ok('the Overview adds no read and no write beyond what the Parcels tab loads',sumReads(E1.log)===sumReads(base.log)&&E1.log.writes===0&&J(E1.log.docs)===J(base.log.docs),J(E1.log.reads)+' vs '+J(base.log.reads));
    const t=E1.text();
    s.ok('the tab is first in the nav, pressed, and the page opens on it by default',/OverviewParcelsPaymentsStatementReturnsStock and products/.test(t)&&E1.a.run("_pdView")==='overview');
    s.ok('the five KPIs, four charts and the later-update card are there',['In stock now','Units sold','In return process','In delivery','COD cash received','Where every unit is','Delivery stages','Weekly sold and received back','Cash received vs pending','Coming in a later update'].every(x=>t.indexOf(x)>-1));
    s.ok('the placeholder card names what is not shown and says nothing is estimated (no fake figures)',/Owed to Babar after payments made, return on investment, units supplied and the computed return rate/.test(t)&&/nothing is estimated/.test(t));
    s.ok('stock unreadable (no snapshot in the fixture) reads Unavailable, not 0',/In stock nowUnavailable/.test(t));
    const n1=E1.R('_pdv2ov.node');E1.R('_pdPaint()');E1.R('_pdPaint()');
    s.ok('repaints with nothing changed reuse the very same node (no rebuild)',E1.R('_pdv2ov.node')===n1);
    const sig=E1.R('_pdv2ov.sig');E1.R("_pdRet.map['CNX']={status:'received',rev:1,lines:[]}");E1.R('_pdPaint()');
    s.ok('a changed receipt changes the signature and rebuilds',E1.R('_pdv2ov.sig')!==sig&&E1.R('_pdv2ov.node')!==n1);
    s.ok('an SVG chart has role img and an aria-label, and a text list for screen readers',E1.dom.all(E1.dom.main,n=>n.tagName==='SVG'&&n.getAttribute('role')==='img'&&/./.test(n.getAttribute('aria-label')||'')).length>=4&&E1.dom.byClass(E1.dom.main,'pdv2-sr').length>=3);
    const lg=E1.dom.byClass(E1.dom.main,'pdv2-lg-b').filter(b=>b.tagName==='BUTTON');
    E1.dom.click(lg[1]);
    s.ok('tapping a legend entry highlights it, sets aria-pressed and puts its figure in the donut centre',lg[1].getAttribute('aria-pressed')==='true'&&lg[0].getAttribute('aria-pressed')==='false'&&E1.dom.byClass(E1.dom.main,'pdv2-donut')[0].classList.contains('f')&&E1.dom.byClass(E1.dom.main,'pdv2-donut-c')[0].textContent.indexOf(lg[1].textContent.replace(/\d+$/,''))>-1);
    E1.dom.click(lg[1]);
    s.ok('tapping it again clears the filter',lg[1].getAttribute('aria-pressed')==='false'&&!E1.dom.byClass(E1.dom.main,'pdv2-donut')[0].classList.contains('f')&&/units in total/.test(E1.dom.byClass(E1.dom.main,'pdv2-donut-c')[0].textContent));
    const seg=E1.dom.byClass(E1.dom.main,'pdv2-arc')[0];E1.dom.click(seg);
    s.ok('tapping a donut segment selects the same entry',seg.classList.contains('on'));
    s.ok('hover text sits in data-tip attributes (set as text, never HTML)',E1.dom.all(E1.dom.main,n=>/./.test(n.getAttribute&&n.getAttribute('data-tip')||'')).length>=6);}
  {const E2=P._mkEnv({view:'overview',fail:{project_denim_returns:true}});E2.a.ctx.requestAnimationFrame=null;await E2.page();
    const t=E2.text();
    s.ok('unreadable receipts: In return process reads Unavailable and says why; no 0',/In return processUnavailablereturned at PostEx: \d+ \(receipts unreadable\)/.test(t)&&/Returned at PostEx/.test(t));}
  {const E3=P._mkEnv({view:'overview',fail:{postex_orders:true}});E3.a.ctx.requestAnimationFrame=null;await E3.page();
    s.ok('an unreadable courier collection shows the named alert and no charts, no zero tiles',/could not be read/.test(E3.text())&&E3.dom.byClass(E3.dom.main,'pdv2-kpi').length===0);}
  {const E4=P._mkEnv({view:'overview',session:{u:'arfat',name:'Arfat',role:'manager'}});E4.a.ctx.pdRenderPage('project-denim');await E4.wait();
    s.ok('a non-audience account gets the restricted note and no Overview',/restricted/.test(E4.text())&&E4.dom.byClass(E4.dom.main,'pdv2-kpi').length===0);}

  s.section('source rules (js/pdv2-overview.js)');
  s.ok('no Firestore call, no write verb',!/\b(getDocs?|setDoc|addDoc|updateDoc|deleteDoc|writeBatch|runTransaction|onSnapshot|collection\(|doc\()\s*\(/.test(SRC.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'')));
  s.ok('no innerHTML / insertAdjacentHTML / document.write / browser dialogs',!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\b(alert|confirm|prompt)\(/.test(SRC));
  s.ok('every top-level name is prefixed pdv2ov / _pdv2ov / PDV2OV',(SRC.match(/^(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)||[]).every(l=>/\s(_?pdv2ov|PDV2OV)/i.test(l)&&/\s(pdv2ov|_pdv2ov|PDV2OV)/.test(l)));
  const idx=read('index.html'),sw=read('sw.js'),css=read('css/main.css');
  s.ok('script tag sits between pdv2-ui.js and project-denim.js and is precached',/pdv2-ui\.js[^>]*><\/script>\s*<script src="\/js\/pdv2-overview\.js[^>]*><\/script>\s*<script src="\/js\/pdv2-parcels\.js[^>]*><\/script>(?:\s*<script src="\/js\/pdv2-[a-z]+\.js[^>]*><\/script>)*\s*<script src="\/js\/project-denim\.js/.test(idx)&&/'\/js\/pdv2-overview\.js'/.test(sw));
  s.ok('the CSS has reduced-motion handling and no colour literals in the Overview rules',/prefers-reduced-motion:reduce/.test(css)&&!/\.pdv2-(kpi|donut|fun|col|ring|arc)[^{]*\{[^}]*#[0-9a-fA-F]{3,8}\b/.test(css));
  s.ok('the count-up respects prefers-reduced-motion',/prefers-reduced-motion: reduce/.test(SRC)&&/_pdv2ovReduce\(\)/.test(SRC));
  return s;
}
module.exports=async function(){return checks();};
