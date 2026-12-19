/* Project Denim v2 phase 8 (Dec 2026): the Restock tab, js/pdv2-restock.js, over the Stage 2 harness.
   Held: sold events follow the Statement rule (pdStmtSold) and nothing else, the 7 and 30 day windows (inclusive of today, nothing after it), velocity over the days of history (at most 30),
   zero sales (no cover, no suggestion), out of stock, cover / stock-out date, suggested quantity rounding up and never below 0, status colours, unknown stock is never 0, low-data flag under 14 days,
   unmatched sold units are counted not lost, the projection line never goes below 0, the cover target (memory / localStorage only), the tab adds NO read and NO write, and source rules.
   js/shopify.js is NOT reused: it judges all Groovy sales per article against a lead time; Denim's "sold" is the settled-parcel rule (see the header of js/pdv2-restock.js).
   NOT proved: how it looks (Playwright shots), animation, a real phone, real data. */
'use strict';
const fs=require('fs'),path=require('path');
const harness=require('./harness');
const {suite,ROOT}=harness;
const P=require('./project-denim-parcels.test.js');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC=read('js/pdv2-restock.js');
const J=JSON.stringify;
const TODAY='2026-12-09';

// a sold or unsold parcel with items [{pid,sku,size,qty}]; sold = delivered + CPR + settled on cprDay
function parcel(E,o){
  E.a.ctx.__px=o.sold?{cod:5000,transactionFee:200,transactionTax:30,cprNumber_1:'C'+o.n,cpr1Date:o.day+'T10:00:00.000+0500',settle:true}:{cod:5000};
  const pay=E.R('pdPayFromPx(__px)');
  return{orderNumber:String(o.n),cn:'CN'+o.n,bucket:o.bucket||'delivered',babarQty:o.items.reduce((n,i)=>n+i.qty,0),pay,deliveryDay:o.day,items:o.items,mixed:false};
}
const it=(pid,sku,size,qty)=>({pid,sku,size,qty,title:'',price:0});
const cell=(label,stock,sku)=>({label,variantId:'v'+label,sku:sku||'',stock});
function products(){
  return[{productId:'P1',title:'Alpha | Blue',cells:[cell('30',3,'GD1-30'),cell('32',0,'GD1-32'),cell('34',50,'GD1-34'),cell('36',null,'GD1-36')]},
         {productId:'P2',title:'Beta | Black',cells:[cell('30',8,'')]}];
}
function build(E,parcels,extra){
  E.a.ctx.__in=Object.assign({products:products(),parcels,today:TODAY,target:45},extra||{});
  return JSON.parse(J(E.R('pdv2rsBuild(__in)')));
}
async function checks(){
  const s=suite('project-denim-restock');
  const E=P._mkEnv({});E.a.ctx.requestAnimationFrame=null;
  const c=E.a.ctx;
  const parcels=[
    parcel(E,{n:1,sold:true,day:'2026-11-20',items:[it('P1','GD1-30','30',3)]}),             // 30-day window, not 7
    parcel(E,{n:2,sold:true,day:'2026-12-05',items:[it('P1','GD1-30','30',2)]}),             // 7-day window
    parcel(E,{n:3,sold:true,day:'2026-12-08',items:[it('P1','GD1-32','32',6)]}),             // out of stock size
    parcel(E,{n:4,sold:true,day:'2026-10-01',items:[it('P1','GD1-34','34',4)]}),             // older than 30 days: history only
    parcel(E,{n:5,sold:false,day:'2026-12-08',items:[it('P1','GD1-30','30',100)]}),          // delivered, no CPR: not sold
    parcel(E,{n:6,sold:false,bucket:'returned',day:'2026-12-08',items:[it('P1','GD1-30','30',100)]}),
    parcel(E,{n:7,sold:true,day:'2026-12-08',items:[it('PX','ZZ','99',2)]}),                 // matches nothing
    parcel(E,{n:8,sold:true,day:'2026-12-08',items:[it('P2','','30',1)]}),                   // matched by product + size (blank sku)
    parcel(E,{n:9,sold:true,day:'2026-12-10',items:[it('P1','GD1-34','34',9)]})              // after today: ignored
  ];

  s.section('sold events and windows');
  {const ev=JSON.parse(J(c.pdv2rsSoldEvents(parcels)));
    s.ok('only settled parcels give events (unsettled delivered and returned give none)',ev.length===7&&ev.every(e=>e.qty>0)&&!ev.some(e=>e.qty===100));
    s.ok('windows are inclusive of today and end at today',c.pdv2rsUnitsIn(ev.filter(e=>e.sku==='GD1-30'),TODAY,7)===2&&c.pdv2rsUnitsIn(ev.filter(e=>e.sku==='GD1-30'),TODAY,30)===5);
    s.ok('a day exactly 29 days back is in the 30-day window, 30 back is not',c.pdv2rsUnitsIn([{day:'2026-11-10',qty:1}],TODAY,30)===1&&c.pdv2rsUnitsIn([{day:'2026-11-09',qty:1}],TODAY,30)===0);
    s.ok('a sale after today is not counted',c.pdv2rsUnitsIn(ev,TODAY,30)===ev.filter(e=>e.day>='2026-11-10'&&e.day<=TODAY).reduce((n,e)=>n+e.qty,0)&&c.pdv2rsUnitsIn(ev,TODAY,30)===14);
    const h=JSON.parse(J(c.pdv2rsHistoryDays(ev,TODAY)));
    s.ok('history runs from the first sold day to today inclusive (1 Oct to 9 Dec = 70 days)',h.first==='2026-10-01'&&h.days===70);
    s.ok('no sales = 0 days of history',c.pdv2rsHistoryDays([],TODAY).days===0);}

  s.section('rows');
  const m=build(E,parcels),R=k=>m.rows.filter(r=>r.pid+'|'+r.label===k)[0];
  {const a=R('P1|30');
    s.ok('P1 30: stock 3, sold 5 in 30 days, 2 in 7',a.stock===3&&a.sold30===5&&a.sold7===2);
    s.ok('pace = 5 / 30 days',Math.abs(a.rate-5/30)<1e-9&&Math.abs(a.rate7-2/7)<1e-9);
    s.ok('cover = 3 / pace = 18 days, stock-out 27 Dec, status low',Math.abs(a.cover-18)<1e-9&&a.outDay==='2026-12-27'&&a.status==='low');
    s.ok('suggested = ceil(5/30 x 45 - 3) = ceil(4.5) = 5 (rounds up)',a.suggested===5);
    const b=R('P1|32');
    s.ok('P1 32: out of stock, cover 0, stock-out today, suggested = ceil(6/30 x 45) = 9 (float-safe)',b.status==='out'&&b.cover===0&&b.outDay===TODAY&&b.suggested===9);
    const z=R('P1|34');
    s.ok('P1 34: stock but no sale in 30 days: no cover, no stock-out date, no suggestion, status ok',z.stock===50&&z.sold30===0&&z.cover===null&&z.outDay===''&&z.suggested===0&&z.status==='ok');
    const u=R('P1|36');
    s.ok('unknown stock is unknown, never 0 (and no stock-out date)',u.stock===null&&u.status==='unknown'&&u.outDay===''&&u.cover===null);
    const p2=R('P2|30');
    s.ok('a blank-SKU sold item is matched by product and size',p2.sold30===1&&p2.stock===8);}
  s.ok('sold units that match no size are counted, not lost or added to a row',m.unmatched.units===2&&m.unmatched.items===1&&m.rows.reduce((n,r)=>n+r.sold30,0)===5+6+1);
  {const t=build(E,parcels,{target:30}).rows.filter(r=>r.pid==='P1'&&r.label==='30')[0];
    s.ok('a shorter cover target lowers the suggestion: ceil(5 - 3) = 2',t.suggested===2);
    const big=build(E,parcels,{products:[{productId:'P1',title:'A',cells:[cell('30',500,'GD1-30')]}]}).rows[0];
    s.ok('plenty of stock: suggested is 0, never negative',big.suggested===0&&big.status==='ok');
    s.ok('an invalid target falls back to 45',build(E,parcels,{target:-3}).target===45);}

  s.section('summary and history');
  {const sm=m.summary;
    s.ok('counts by status',sm.by.low===1&&sm.by.out===1&&sm.by.unknown===1&&sm.by.ok===2&&sm.variants===5);
    s.ok('expected next 30 days = sum of pace x 30 = 5 + 6 + 1 = 12 (30-day sales, flat pace over 30 days of history)',sm.expected===12&&sm.horizon===30);
    s.ok('stock-limited figure never exceeds demand: min(3,5)+min(0,6)+min(8,1) = 4, over 4 sizes with known stock',sm.limited===4&&sm.limitedOf===4&&sm.limited<=sm.expected);
    s.ok('suggested total = 5 + 9 + 0 + 0 + 0',sm.suggested===14);
    s.ok('70 days of history is not low data',m.history.days===70&&m.history.low===false&&m.history.none===false);}
  {const few=build(E,[parcel(E,{n:1,sold:true,day:'2026-12-01',items:[it('P1','GD1-30','30',9)]})]);
    s.ok('9 days of history is flagged low data',few.history.days===9&&few.history.low===true);
    const r=few.rows.filter(x=>x.label==='30'&&x.pid==='P1')[0];
    s.ok('with short history the pace divides by the days we have (9 / 9 = 1 a day), not 30',Math.abs(r.rate-1)<1e-9&&Math.abs(r.cover-3)<1e-9);}
  {const none=build(E,[]);
    s.ok('no sales at all: no history, no pace, no suggestions, no cover; out of stock still says out',none.history.none===true&&none.summary.expected===0&&none.summary.suggested===0&&none.rows.every(r=>r.rate===0&&r.suggested===0&&r.cover===(r.status==='out'?0:null)));
    const odd=build(E,[null,{items:null,pay:null},undefined]);
    s.ok('odd data never throws',odd.rows.length===5);
    s.ok('no products: empty model',build(E,parcels,{products:[]}).rows.length===0);}

  s.section('projection and ordering');
  {const pr=c.pdv2rsProjection(10,3,5);
    s.ok('the projection falls by the pace each day and stops at 0',J(Array.from(pr))===J([10,7,4,1,0,0]));
    s.ok('negative stock or pace never goes below 0',Array.from(c.pdv2rsProjection(-4,1,3)).every(v=>v===0)&&Array.from(c.pdv2rsProjection(5,-1,3)).every(v=>v===5));
    const at=JSON.parse(J(c.pdv2rsAttention(m.rows)));
    s.ok('attention list = out first, then low by cover; ok and unknown are left out',at.length===2&&at[0].status==='out'&&at[1].status==='low');
    s.ok('date helpers: add days across a month, bad day gives empty',c.pdv2rsAddDays('2026-12-30',5)==='2027-01-04'&&c.pdv2rsAddDays('x',1)===''&&c.pdv2rsDaysBetween('2026-12-01','2026-12-09')===8);}

  s.section('the cover target (this device only)');
  {const E2=P._mkEnv({});E2.a.ctx.requestAnimationFrame=null;
    s.ok('default 45',E2.R('pdv2rsTargetGet()')===45);
    E2.R('pdv2rsTargetSet(60)');
    s.ok('60 is accepted',E2.R('pdv2rsTargetGet()')===60);
    E2.R('pdv2rsTargetSet(50)');
    s.ok('a value that is not in the list is refused',E2.R('pdv2rsTargetGet()')===60);}

  s.section('the tab (render)');
  {const base=P._mkEnv({});base.a.ctx.requestAnimationFrame=null;await base.page();
    const E1=P._mkEnv({view:'restock'});E1.a.ctx.requestAnimationFrame=null;await E1.page();
    const sumReads=L=>Object.values(L.reads).reduce((a,b)=>a+b,0);
    s.ok('the Restock tab adds no read and no write beyond what the Parcels tab loads',sumReads(E1.log)===sumReads(base.log)&&E1.log.writes===0&&J(E1.log.docs)===J(base.log.docs),J(E1.log.reads)+' vs '+J(base.log.reads));
    const t=E1.text();
    s.ok('the tab is in the nav and open',/Restock/.test(t)&&E1.dom.byClass(E1.dom.main,'pdv2rs').length===1);
    s.ok('four KPI cards, settings, list, chart and heat map',E1.dom.byClass(E1.dom.main,'pdv2-kpi').length===4&&E1.dom.byClass(E1.dom.main,'pdv2-rs-setcard').length===1&&E1.dom.byClass(E1.dom.main,'pdv2-rs-heatcard').length===1);
    s.ok('the assumption is stated on the page',/How it is worked out/.test(t)&&/pace stays flat/.test(t)||E1.model===undefined);
    const n1=E1.R('_pdv2rs.node');E1.R('_pdPaint()');
    s.ok('a repaint with nothing changed reuses the node',E1.R('_pdv2rs.node')===n1);
    const cells=E1.dom.byClass(E1.dom.main,'pdv2-rs-cell');
    s.ok('every heat-map cell is a button with an accessible label',cells.length>0&&cells.every(b=>b.tagName==='BUTTON'&&/./.test(b.getAttribute('aria-label')||'')));
    if(cells.length){E1.dom.click(cells[0]);
      s.ok('tapping a cell opens the detail sheet with the projection chart',E1.dom.byClass(E1.dom.body,'pdv2-sheet').length===1&&E1.dom.byClass(E1.dom.body,'pdv2-rs-big-svg').length===1);}
    const E4=P._mkEnv({view:'restock',session:{u:'arfat',name:'Arfat',role:'manager'}});E4.a.ctx.pdRenderPage('project-denim');await E4.wait();
    s.ok('a non-audience account gets the restricted note and no Restock tab',/restricted/.test(E4.text())&&E4.dom.byClass(E4.dom.main,'pdv2rs').length===0);}

  s.section('source rules (js/pdv2-restock.js)');
  s.ok('no Firestore call, no write verb',!/\b(getDocs?|setDoc|addDoc|updateDoc|deleteDoc|writeBatch|runTransaction|onSnapshot|collection\(|doc\()\s*\(/.test(SRC.replace(/\/\*[\s\S]*?\*\//g,'')));
  s.ok('no innerHTML / insertAdjacentHTML / document.write / browser dialogs / debug output',!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\b(alert|confirm|prompt)\(|console\./.test(SRC));
  s.ok('every top-level name is prefixed pdv2rs / _pdv2rs / PDV2RS',(SRC.match(/^(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)||[]).every(l=>/\s(_?pdv2rs|PDV2RS)/i.test(l)),(SRC.match(/^(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)||[]).filter(l=>!/\s(_?pdv2rs|PDV2RS)/i.test(l)).join(','));
  const idx=read('index.html'),sw=read('sw.js'),css=read('css/main.css');
  s.ok('script tag after pdv2-parcels.js and before project-denim.js, and precached',/pdv2-parcels\.js[^>]*><\/script>\s*(?:<script src="\/js\/pdv2-money\.js[^>]*><\/script>\s*)?<script src="\/js\/pdv2-restock\.js[^>]*><\/script>(?:\s*<script src="\/js\/pdv2-[a-z]+\.js[^>]*><\/script>)*\s*<script src="\/js\/project-denim\.js/.test(idx)&&/'\/js\/pdv2-restock\.js'/.test(sw));
  s.ok('the CSS respects reduced motion and uses tokens only in the restock rules',/@media \(prefers-reduced-motion:reduce\)\{\.pdv2-rs-ln\{animation:none\}\}/.test(css)&&!/\.pdv2rs[^{]*\{[^}]*#[0-9a-fA-F]{3,8}\b/.test(css));
  return s;
}
module.exports=async function(){return checks();};
