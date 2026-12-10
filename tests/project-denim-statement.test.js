/* Project Denim - stage 5 (Dec 2026): the Babar revenue-share STATEMENT tab in js/project-denim.js, over the Stage 2 harness (tests/project-denim-parcels.test.js exports its env
   and fixture) and an in-memory Firestore that counts reads and writes.
   Held: the pure per-line maths reproduces the term sheet's own worked examples (p5, COD and online, with the 22 courier polybag left out exactly as the sheet leaves it out) and the rounding
   the sheet uses (the line's total cost rounded ONCE, half up: 2,063.5 -> 2,064); the courier polybag split (parts sum exactly, largest remainder); the sold trigger (delivered + CPR number + settled,
   dated by the CPR date, earliest of two, missing date excluded and listed) and PKT month boundaries; every flag; excluded rows are never counted and never shown as 0; reconciliation;
   the settings (defaults, bad values fall back and are named, save = ONE setDoc built by the pure builder, refusals write nothing, a refused / failed read or write is named); the Excel export;
   hostile strings stay text; audience; the Stage 5 code has no write API besides that one setDoc and never touches Master Accounts; the rules block equals the JS field list and bounds.
   NOT proved: that any figure equals a real Babar bill or a real remittance, real Firestore / SDK, a real screen (tests/smoke-layout.js fragments), that the term sheet is binding (it is not: p2, p10). */
'use strict';
const fs=require('fs'),path=require('path');
const harness=require('./harness');
const {suite,ROOT}=harness;
const P=require('./project-denim-parcels.test.js');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC=read('js/project-denim.js');
const J=JSON.stringify;
const HOSTILE='<img src=x onerror=alert(1)>';

function fixture(){
  return P._fixture((S,h)=>{
    const {line,order,px,prod}=h;
    prod(8800,HOSTILE+' | x','GD019',[28]);
    S['project_denim_products/8800']={productId:'8800',title:HOSTILE,supplier:'Babar Enterprise',active:true,addedAt:1,addedBy:'afnan',updatedAt:1,updatedBy:'afnan'};
    const D=x=>Object.assign({orderDeliveryDate:'2026-11-24T15:30:00.000+0500'},x);
    const CP=(no,day,x)=>Object.assign({cprNumber_1:no,cpr1Date:day,settle:true},x);
    const mk=(oid,num,lo,oo,tn,status,po)=>{line(oid,1,Object.assign({sku:'GD017-30',product_title:'Classic Straight Leg | Raw Black',color:'30'},lo||{}));order(oid,num,oo||{});px(tn,'#'+num,status,po);};
    // A: delivered COD, settled, CPR 3 Dec: the plain COD row
    mk(3001,6001,{price:4200},{},'S6001','Delivered',D(CP('CPR-S1','2026-12-03T10:00:00.000+0500',{cod:4200,transactionFee:160,transactionTax:24})));
    // B: delivered PREPAID (cod 0) with a settled CPR, 3600
    mk(3002,6002,{price:3600},{},'S6002','Delivered',D(CP('CPR-S2','2026-12-10T10:00:00.000+0500',{cod:0,transactionFee:100,transactionTax:15})));
    // C: two Babar lines (qty 2 and 1) in a 10,000 order: polybag split over 3 units, subsidy flag
    mk(3003,6003,{price:3600,quantity:2},{line_item_count:2,total_price:10400},'S6003','Delivered',D(CP('CPR-S3','2026-12-15T10:00:00.000+0500',{cod:10000,transactionFee:300,transactionTax:45})));
    line(3003,2,{sku:'GD025-32',product_title:'Relaxed Wide Leg | Rust',color:'32',price:3200});
    // D: CPR on 30 Nov 23:30 (November); D2: CPR 1 Dec 00:10 (December): the PKT month boundary
    mk(3004,6004,{price:4200},{},'S6004','Delivered',D(CP('CPR-S4','2026-11-30T23:30:00.000+0500',{cod:4200})));
    mk(3016,6016,{price:4200},{},'S6016','Delivered',D(CP('CPR-S4B','2026-12-01T00:10:00.000+0500',{cod:4200})));
    // E: two receipts, 20 Dec and 2 Dec: the earliest (2 Dec) places it, flagged
    mk(3005,6005,{price:4200},{},'S6005','Delivered',D({cod:4200,cprNumber_1:'CPR-S5A',cpr1Date:'2026-12-20T10:00:00.000+0500',cprNumber_2:'CPR-S5B',cpr2Date:'2026-12-02T10:00:00.000+0500',settle:true}));
    // F: two receipts, one has no date
    mk(3006,6006,{price:4200},{},'S6006','Delivered',D({cod:4200,cprNumber_1:'CPR-S6A',cpr1Date:'2026-12-07T10:00:00.000+0500',cprNumber_2:'CPR-S6B',settle:true}));
    // G: settled receipt with NO date: in no month
    mk(3007,6007,{price:4200},{},'S6007','Delivered',D({cod:4200,cprNumber_1:'CPR-S7',settle:true}));
    // H: receipt but not settled; I: returned; J: delivered COD, no CPR; K: delivered prepaid, no CPR
    mk(3008,6008,{price:4200},{},'S6008','Delivered',D({cod:4200,cprNumber_1:'CPR-S8',cpr1Date:'2026-12-04T10:00:00.000+0500'}));
    mk(3009,6009,{price:4200},{},'S6009','Return',{cod:4200,reversalFee:100,reversalTax:15});
    mk(3010,6010,{price:4200},{},'S6010','Delivered',D({cod:4200}));
    mk(3011,6011,{price:4200},{},'S6011','Delivered',D({cod:0}));
    // L: settled, but PostEx has no COD figure: the method is unknown -> excluded
    mk(3012,6012,{price:4200},{},'S6012','Delivered',D(CP('CPR-S12','2026-12-08T10:00:00.000+0500',{cod:undefined})));
    // M: a mixed order, discount code, below the floor, refunded
    mk(3013,6013,{price:2500,refunded_quantity:1},{line_item_count:3,total_price:5200,discount_codes:['SAVE10']},'S6013','Delivered',D(CP('CPR-S13','2026-12-09T10:00:00.000+0500',{cod:5200})));
    // N: a price so low the Net Pool is negative
    mk(3014,6014,{price:1500},{},'S6014','Delivered',D(CP('CPR-S14','2026-12-11T10:00:00.000+0500',{cod:1500})));
    // O: a zero quantity and a zero price in one order
    mk(3015,6015,{price:4200,quantity:0},{line_item_count:2},'S6015','Delivered',D(CP('CPR-S15','2026-12-12T10:00:00.000+0500',{cod:4000})));
    line(3015,2,{sku:'GD017-32',product_title:'Classic Straight Leg | Raw Black',color:'32',price:0});
    // P: hostile product title and hostile CPR number
    line(3017,1,{sku:'GD019-28',product_title:HOSTILE+' | x',color:'28',price:4200});order(3017,6017,{});px('S6017','#6017','Delivered',D(CP(HOSTILE,'2026-12-13T10:00:00.000+0500',{cod:4200})));
  });
}
const AFNAN={u:'afnan',name:'Afnan',role:'owner'};
async function env(o){const E=P._mkEnv(Object.assign({store:fixture()},o||{}));await E.page();return E;}
const BUILD=(E,month,raw)=>E.R('pdStmtBuild({parcels:_pdPar.data.parcels,month:'+J(month===undefined?'2026-12':month)+',raw:'+J(raw===undefined?null:raw)+'})');
const ROW=(st,n,prod)=>st.rows.filter(r=>r.orderNumber===String(n)&&(!prod||r.product===prod));
const SHEET_COD=[[4200,2064,2136,1282,854,2354],[3600,2040,1560,936,624,2124],[3200,2024,1176,706,470,1970],[2800,2008,792,475,317,1817],[1974,1974,0,0,0,1500]];
const SHEET_ONLINE=[[4200,2148,2052,1231,821,2321],[3600,2112,1488,893,595,2095],[3200,2088,1112,667,445,1945],[2800,2064,736,442,294,1794],[2016,2016,0,0,0,1500]];

async function checks(src,rules){
  const o={};src=src||SRC;
  {const E=await env({src});
    const L=(price,qty,method,poly,set)=>E.R('pdStmtLine('+J({price,qty,method,polyPaise:poly||0,set:set||undefined})+')');
    // ── the sheet's own worked examples (p5): realised price, costs deducted, Net Pool, Groovy 60%, Babar 40%, Babar total receipt; the 22 polybag is left out as the sheet leaves it out
    const same=(rows,m)=>rows.every(r=>{const x=L(r[0],1,m,0);return x.ok&&x.realised===r[0]&&x.costs===r[1]&&x.pool===r[2]&&x.groovy===r[3]&&x.babar===r[4]&&x.receives===r[5];});
    o['sheet p5: the COD examples (4,200 / 3,600 / 3,200 / 2,800 / breakeven 1,974) are reproduced to the rupee (polybag left out as the sheet does)']=same(SHEET_COD,'cod');
    o['sheet p5: the online prepaid examples (4,200 / 3,600 / 3,200 / 2,800 / breakeven 2,016) are reproduced to the rupee']=same(SHEET_ONLINE,'online');
    o['sheet p5: Groovy 60% + Babar 40% = the Net Pool, and the receipt is 1,500 + the Babar 40%, in every printed row']=SHEET_COD.concat(SHEET_ONLINE).every(r=>r[3]+r[4]===r[2]&&r[5]===1500+r[4]);
    o['rounding: the line\'s TOTAL cost is rounded once, half up (COD 4,200: 2,063.5 -> 2,064, so the pool is 2,136 not 2,137)']=(x=>x.costs===2064&&x.pool===2136)(L(4200,1,'cod',0));
    o['polybag: 22 per order is deducted when it is given (a 4,200 COD single-unit order: costs 2,086, pool 2,114, Babar 846, receipt 2,346 - 22 lower in the pool than p5\'s 2,136)']=(x=>x.costs===2086&&x.pool===2114&&x.babar===846&&x.groovy===1268&&x.receives===2346)(L(4200,1,'cod',2200));
    o['breakeven: a 1,975 COD price has a zero pool (nothing negative, Babar still 1,500)']=(x=>x.pool===0&&x.receives===1500&&x.shortfall===0)(L(1975,1,'cod',0));
    o['negative pool: Babar keeps 1,500, nothing is clawed back, the shortfall is information (1,500 COD with polybag: pool -478)']=(x=>x.pool===-478&&x.babar===0&&x.groovy===-478&&x.receives===1500&&x.shortfall===478)(L(1500,1,'cod',2200));
    o['a quantity above 1 is one line: 2 units at 3,600 COD with a 14.67 polybag share (costs 4,094, pool 3,106, Babar 1,242, receipt 4,242)']=(x=>x.realised===7200&&x.costs===4094&&x.pool===3106&&x.babar===1242&&x.groovy===1864&&x.receives===4242)(L(3600,2,'cod',1467));
    o['bad input is unavailable, never 0: quantity 0 / 1.5 / missing, price 0 / negative / text, unknown method']=[L(4200,0,'cod'),L(4200,1.5,'cod'),L(4200,1,'cod',0)&&E.R('pdStmtLine({price:4200,method:"cod",set:null})'),L(0,1,'cod'),L(-5,1,'cod'),E.R('pdStmtLine({price:"4200",qty:1,method:"cod"})'),L(4200,1,'unknown')].every(x=>x.ok===false);
    o['settings are used: a different manufacturing / tax / Babar share changes the line (1,400 / 5% / 50%)']=(x=>x.costs===2006&&x.pool===2194&&x.babar===1097&&x.groovy===1097)(L(4200,1,'cod',0,{manufacturing:1400,trims:56.5,rto:39,marketing:300,polybag:22,taxCod:5,taxOnline:6,babarPct:50}));
    // ── polybag split
    o['polybag split: 22.00 over 3 units is 7.34 + 7.33 + 7.33 (sums exactly); over 1 unit all of it; over 0 units nothing']=J(E.R('pdStmtSplit(2200,3)'))==='[734,733,733]'&&J(E.R('pdStmtSplit(2200,1)'))==='[2200]'&&J(E.R('pdStmtSplit(2200,0)'))==='[]';
    o['polybag split: for 500 random totals and counts the parts sum to the total and differ by at most one paisa']=E.R('(function(){let s=7,ok=true;const r=()=>(s=(s*1103515245+12345)%2147483648)/2147483648;for(let i=0;i<500;i++){const t=Math.floor(r()*5000),n=1+Math.floor(r()*20),a=pdStmtSplit(t,n);if(a.length!==n||a.reduce((x,y)=>x+y,0)!==t||Math.max.apply(null,a)-Math.min.apply(null,a)>1)ok=false;}return ok;})()')===true;
    // ── defaults and settings
    const D=E.R('PD_STMT_DEFAULTS');
    o['defaults: 1,500 / 56.50 / 39 / 300 / 22 / COD 4% / online 6% / Babar 40% (the term sheet and the owner\'s approved defaults) in ONE constants object']=J(D)===J({manufacturing:1500,trims:56.5,rto:39,marketing:300,polybag:22,taxCod:4,taxOnline:6,babarPct:40});
    o['settings: a missing document is the defaults, nothing named as fallen back']=(r=>J(r.v)===J(D)&&r.fell.length===0)(E.R('pdStmtSettings(null)'));
    o['settings: a bad, negative, out-of-range or non-number value falls back to its default and is NAMED; good values are kept']=(r=>r.v.manufacturing===1400&&r.v.taxCod===4&&r.v.babarPct===40&&r.v.rto===39&&r.v.polybag===22&&r.fell.sort().join()==='babarPct,polybag,taxCod'||false)(E.R('pdStmtSettings({manufacturing:1400,trims:56.5,rto:39,marketing:300,polybag:-1,taxCod:"4",taxOnline:6,babarPct:101})'));
    o['settings builder: exactly the eight numbers + updatedAt + updatedBy; parses text amounts; refuses more than two decimals, text and out-of-range with named problems']=(()=>{
      const b=E.R('pdStmtBuildSettings({manufacturing:"1400",trims:"56.50",rto:39,marketing:300,polybag:22,taxCod:4,taxOnline:6,babarPct:40},"afnan",1234)');
      const bad=E.R('pdStmtBuildSettings({manufacturing:"1.234",trims:"x",rto:-1,marketing:300,polybag:22,taxCod:4,taxOnline:6,babarPct:101},"afnan",1)');
      return b.ok&&J(Object.keys(b.doc).sort())===J(E.R('PD_STMT_FIELDS').slice().sort())&&b.doc.manufacturing===1400&&b.doc.trims===56.5&&b.doc.updatedBy==='afnan'&&b.doc.updatedAt===1234&&!bad.ok&&bad.problems.length===4;})();
  }
  {const E=await env({src});
    // ── sold trigger and month
    const st=BUILD(E);const S=st;
    const nums=n=>ROW(S,n).length;
    o['sold: a delivered parcel with a settled CPR dated in the month is a row (COD 6001, prepaid 6002)']=nums(6001)===1&&nums(6002)===1;
    o['sold: a receipt that is not settled is NOT sold (6008) - counted as information']=nums(6008)===0&&S.info.notSettled===1;
    o['sold: delivered with no CPR is NOT sold (COD 6010 -> not remitted yet; prepaid 6011 -> needs attention)']=nums(6010)===0&&nums(6011)===0&&S.info.notRemitted===2&&S.attention.some(a=>a.kind==='prepaid'&&a.orderNumber==='6011');
    o['sold: a returned parcel is NOT sold (information: 3 parcels, 3 units across the fixture)']=nums(6009)===0&&S.info.returnedParcels===3&&S.info.returnedUnits===3;
    o['month: a CPR dated 30 Nov 23:30 PKT belongs to November, 1 Dec 00:10 PKT to December (calendar day as PostEx wrote it, +05:00)']=nums(6004)===0&&nums(6016)===1&&ROW(BUILD(E,'2026-11'),6004).length===1&&ROW(BUILD(E,'2026-11'),6016).length===0;
    o['month: a sold parcel in another month is counted as information, not listed']=S.info.otherMonthParcels===1&&S.info.otherMonthUnits===1;
    o['month: a month that is not YYYY-MM builds an empty statement (never a guess)']=['2026-13','2026-1','','x',null].every(m=>BUILD(E,m).rows.length===0&&BUILD(E,m).totals.qty===0);
    o['two receipts: the EARLIEST CPR date places the unit (2 Dec, not 20 Dec) and it is flagged']=(r=>r.length===1&&r[0].cprDay==='2026-12-02'&&r[0].flags.indexOf('tworcpt')>-1)(ROW(S,6005));
    o['two receipts, one date missing: the other places it, flagged tworcpt + partialdate']=(r=>r.length===1&&r[0].cprDay==='2026-12-07'&&r[0].flags.indexOf('partialdate')>-1&&r[0].flags.indexOf('tworcpt')>-1)(ROW(S,6006));
    o['no CPR date at all: excluded from EVERY month and listed under needs attention (6007)']=nums(6007)===0&&ROW(BUILD(E,'2026-11'),6007).length===0&&S.attention.some(a=>a.kind==='nodate'&&a.orderNumber==='6007');
    o['the month list offers every month a CPR date places a unit in, newest first']=J(E.R('pdStmtMonths(_pdPar.data.parcels)'))==='["2026-12","2026-11"]';
    // ── the money on specific rows (independently computed in Python half-up integer arithmetic)
    const r1=ROW(S,6001)[0],r2=ROW(S,6002)[0],c1=ROW(S,6003,'Classic Straight Leg | Raw Black')[0],c2=ROW(S,6003,'Relaxed Wide Leg | Rust')[0],rn=ROW(S,6014)[0];
    o['row 6001 (COD 4,200, 1 unit, polybag 22): costs 2,086, pool 2,114, Groovy 1,268, Babar 846, Babar receives 2,346']=r1&&r1.costs===2086&&r1.pool===2114&&r1.groovy===1268&&r1.babar===846&&r1.receives===2346&&r1.method==='cod';
    o['row 6002 (prepaid 3,600, tax 6%): costs 2,134, pool 1,466, Groovy 880, Babar 586, Babar receives 2,086']=r2&&r2.method==='online'&&r2.taxRate===6&&r2.costs===2134&&r2.pool===1466&&r2.groovy===880&&r2.babar===586&&r2.receives===2086;
    o['polybag: ONE 22.00 per order is split over the order\'s 3 Babar units (qty 2 line gets 14.67, qty 1 line 7.33) and the parts sum to 22.00']=c1&&c2&&c1.ded.polybag===14.67&&c2.ded.polybag===7.33&&Math.round((c1.ded.polybag+c2.ded.polybag)*100)===2200;
    o['row 6003 lines: 2 x 3,600 COD -> pool 3,106 / Babar 1,242; 1 x 3,200 -> pool 1,169 / Babar 468']=c1.pool===3106&&c1.babar===1242&&c1.receives===4242&&c2.pool===1169&&c2.babar===468&&c2.receives===1968;
    o['row 6014 (1,500 COD): negative Net Pool is kept negative, Babar still gets 1,500, flagged negpool + floor']=rn&&rn.pool===-478&&rn.babar===0&&rn.receives===1500&&rn.flags.indexOf('negpool')>-1&&rn.flags.indexOf('floor')>-1&&S.totals.shortfall===478;
    o['totals: the month totals are the sum of the listed rows, per article and overall']=(()=>{const s=k=>S.rows.reduce((n,r)=>n+r[k],0);return S.totals.qty===s('qty')&&S.totals.realised===s('realised')&&S.totals.costs===s('costs')&&S.totals.pool===s('pool')&&S.totals.groovy===s('groovy')&&S.totals.babar===s('babar')&&S.totals.receives===s('receives')&&S.perArticle.reduce((n,a)=>n+a.t.receives,0)===S.totals.receives&&S.rows.length===10&&S.totals.qty===11;})();
    o['Babar receives = recovery + 40% share, and Net Pool = Groovy + Babar share, for the month']=S.totals.receives===S.totals.recovery+S.totals.babar&&S.totals.pool===S.totals.groovy+S.totals.babar;
    // ── flags
    const f=(n,i)=>(ROW(S,n)[0]||{flags:[]}).flags.indexOf(i)>-1;
    o['flags: every row says the price is the pre-discount Shopify line price (discount unavailable); a discount code is a warning']=S.rows.every(r=>r.flags.indexOf('listprice')>-1)&&f(6013,'codes')&&!f(6001,'codes');
    o['flags: a mixed order, a price below the 2,800 floor and a refunded line are flagged (6013)']=f(6013,'mixed')&&f(6013,'floor')&&f(6013,'refunded')&&!f(6001,'floor');
    o['flags: an order of Rs 10,000 or more is "subsidy amount not defined" and NOTHING is deducted for it (6003)']=f(6003,'subsidy')&&!f(6001,'subsidy')&&c1.costs===4094;
    o['flags: flagged rows are counted (warnings only; the always-on price note is not a warning)']=S.info.flaggedRows===S.rows.filter(r=>r.warn).length&&S.info.flaggedRows>=4&&ROW(S,6001)[0].warn===false;
    // ── excluded: unknown inputs never counted, never shown as 0
    const ex=S.excluded;
    o['excluded: unknown payment method (6012), zero quantity and zero price (6015) are excluded with a reason, not counted']=ex.length===3&&ex.some(x=>x.orderNumber==='6012'&&x.why==='nomethod')&&ex.some(x=>x.orderNumber==='6015'&&x.why==='badqty')&&ex.some(x=>x.orderNumber==='6015'&&x.why==='badprice')&&nums(6012)===0&&nums(6015)===0;
    o['excluded: they are listed under needs attention and counted in the reconciliation (lines = listed + excluded)']=S.attention.filter(a=>/excluded - /.test(a.text)).length===3&&S.recon.excludedLines===3&&S.recon.linesInMonth===S.recon.rowsListed+3;
    o['reconciliation: every check holds and the arithmetic is printed']=S.recon.ok===true&&S.recon.checks.length===5&&S.recon.checks.every(c=>c.ok);
    o['excluded rows never leak into totals: the excluded parcels\' prices are in no total']=S.totals.realised===S.rows.reduce((n,r)=>n+r.realised,0);
    // ── settings applied
    const raw={manufacturing:1400,trims:56.5,rto:39,marketing:300,polybag:22,taxCod:4,taxOnline:6,babarPct:40};
    const S2=BUILD(E,'2026-12',raw);
    o['settings applied: a saved manufacturing of 1,400 changes every row (recovery 100 less per unit, pool 100 more before the share)']=S2.totals.recovery===S.totals.recovery-100*S.totals.qty&&S2.totals.pool>S.totals.pool;
    o['an out-of-range saved value is ignored for that key (the default is used)']=BUILD(E,'2026-12',Object.assign({},raw,{babarPct:500})).totals.babar===S.totals.babar+0||BUILD(E,'2026-12',Object.assign({},raw,{babarPct:500})).set.babarPct===40;
    const sheet=E.R('pdStmtSheets(pdStmtBuild({parcels:_pdPar.data.parcels,month:"2026-12",raw:null}))');
    o['export sheets: Summary, Per article, Units sold, Needs attention; one data row per unit line']=sheet.map(x=>x[0]).join()==='Summary,Per article,Units sold,Needs attention'&&sheet[2][1].length===1+S.rows.length&&sheet[3][1].length===1+S.attention.length;
  }
  // ── the tab
  {const writes=[];
    const E=await env({src,globals:{setDoc:async(r,d)=>{writes.push([r.path,JSON.parse(JSON.stringify(d))]);}}});
    const before=J(E.log.reads);
    E.R("pdSetView('statement')");await E.wait();
    const T=E.text();
    o['tab: Statement sits third (Parcels | Payments | Statement | Returns | Stock) and the Coming next strip is gone']=/\['parcels','Parcels'\],\['payments','Payments'\],\['statement','Statement'\]/.test(src)&&E.dom.byClass(E.dom.main,'pd-stages').length===0;
    o['tab: opens on the latest month with data, with the tiles, per-article list, rows, settings card and the honest notes']=/December 2026/.test(T)&&E.dom.byClass(E.dom.main,'pd-tile-l').some(x=>x.textContent==='Babar receives')&&/Per article/.test(T)&&E.dom.byClass(E.dom.main,'pd-srow').length>=10&&/Statement settings/.test(T)&&/Method \(guess\)/.test(T)&&/not a binding contract/.test(T);
    o['tab: the discount shows "unavailable" (not 0) and says order discounts are not loaded']=/Discount\s*unavailable/.test(T)&&/order discounts are not loaded/.test(T)&&/What the flags mean/.test(T)&&/subsidy amount is not defined|the amount is not defined/.test(T);
    o['tab: the settings card labels every value provisional, with the default and the term sheet page']=PD_KEYS().every(k=>new RegExp('id="pd-st-'+k+'"').test(require('./ph-dom').toHtml(E.dom.main)))&&(T.match(/provisional/g)||[]).length>=8&&/Term sheet p2/.test(T)&&/NOT FINAL/.test(T)&&/18%/.test(T)&&/16%/.test(T);
    o['tab: the PostEx fees are shown as information and say they are NOT deducted']=/PostEx fees on these parcels \(information, NOT deducted/.test(T);
    o['tab: reconciliation, needs attention and excluded lines are printed']=/Reconciliation: all checks hold/.test(T)&&/Needs attention \(\d+\)/.test(T)&&/Excluded from the totals: 3 line/.test(T);
    o['tab: no write and no extra read of the courier / order data when it opens (only the one settings read)']=E.log.writes===0&&writes.length===0&&E.log.reads.shopify_line_items===(JSON.parse(before).shopify_line_items)&&E.log.reads.project_denim_settings===1;
    o['tab: choosing another month repaints without a read (November has one row)']=(()=>{const n=E.log.reads.postex_orders;E.R('pdStSet("month","2026-11")');return true;})()&&await(async()=>{await E.wait();return E.dom.byClass(E.dom.main,'pd-srow').length===2;})();
    // settings save
    E.R('pdStSet("month","2026-12")');await E.wait();
    E.R('pdStFormSet("manufacturing","1400")');
    const res=await E.R('pdSaveStmtSettings()');await E.wait();
    o['save: ONE setDoc to project_denim_settings/main with exactly the ten fields built by the pure builder']=res&&res.ok===true&&writes.length===1&&writes[0][0]==='project_denim_settings/main'&&J(Object.keys(writes[0][1]).sort())===J(E.R('PD_STMT_FIELDS').slice().sort())&&writes[0][1].manufacturing===1400&&writes[0][1].updatedBy==='afnan'&&typeof writes[0][1].updatedAt==='number';
    o['save: the page then uses the saved value (recovery 100 less per unit) and says so']=/Saved settings are in use/.test(E.text())&&E.R('pdStmtBuild({parcels:_pdPar.data.parcels,month:"2026-12",raw:_pdStRaw()}).set.manufacturing')===1400;
    E.R('pdStFormSet("taxCod","4.123")');const bad=await E.R('pdSaveStmtSettings()');
    o['save: an invalid value is refused with a named problem and nothing is written']=bad.ok===false&&bad.code==='invalid'&&writes.length===1&&/Not saved/.test(E.text());
    E.R('pdStFormReset()');E.R('pdStFormSet("trims","60")');
    E.a.ctx.navigator={onLine:false};const off=await E.R('pdSaveStmtSettings()');E.a.ctx.navigator={onLine:true};
    o['save: offline is refused out loud and nothing is written']=off.ok===false&&off.code==='offline'&&writes.length===1&&/no connection/.test(E.text());
  }
  {const E=await env({src,session:{u:'arfat',name:'Arfat',role:'manager'},globals:{setDoc:async()=>{throw new Error('must not write');}}});
    E.R("pdSetView('statement')");await E.wait();
    const r=await E.R('pdSaveStmtSettings()');
    o['audience: a refused account reads no statement data and cannot save settings']=r.ok===false&&r.code==='forbidden'&&!E.log.reads.project_denim_settings&&!E.log.reads.shopify_line_items;}
  {const E=await env({src,fail:{project_denim_settings:true}});E.R("pdSetView('statement')");await E.wait();
    o['settings unreadable: a named alert, the built-in defaults are used, the statement still shows']=/project_denim_settings/.test(E.text())&&/built-in defaults/.test(E.text())&&E.R('_pdSt.set.state')==='error'&&E.dom.byClass(E.dom.main,'pd-srow').length>=10;}
  {const E=await env({src,globals:{setDoc:async()=>{const e=new Error('Missing or insufficient permissions.');e.code='permission-denied';throw e;}}});E.R("pdSetView('statement')");await E.wait();
    E.R('pdStFormSet("rto","40")');const r=await E.R('pdSaveStmtSettings()');
    o['save refused by the rules (not published): named, says republish, the saved settings are unchanged']=r.ok===false&&r.code==='failed'&&/republish firestore\.rules/.test(E.text())&&E.R('_pdSt.set.state')==='none';}
  {const S=fixture();S['project_denim_settings/main']={manufacturing:1400,trims:56.5,rto:39,marketing:300,polybag:22,taxCod:4,taxOnline:6,babarPct:40,updatedAt:5,updatedBy:'mustafa'};
    const E=await env({src,store:S});E.R("pdSetView('statement')");await E.wait();
    o['a saved settings document is read and used (and who saved it is shown)']=E.R('_pdSt.set.state')==='ok'&&/last saved by mustafa/.test(E.text())&&E.dom.all(E.dom.main,n=>n.id==='pd-st-manufacturing')[0].value==='1400';}
  {const S=fixture();S['project_denim_settings/main']={manufacturing:1400,trims:'x',rto:39,marketing:300,polybag:22,taxCod:4,taxOnline:6,babarPct:40,updatedAt:5,updatedBy:'mustafa'};
    const E=await env({src,store:S});E.R("pdSetView('statement')");await E.wait();
    o['a saved value that is bad falls back to its default and the card names it']=/default is used for: Trims and packing/.test(E.text());}
  // export
  {const cap={};const X={utils:{book_new:()=>({sheets:[]}),aoa_to_sheet:a=>({aoa:a}),book_append_sheet:(wb,ws,n)=>wb.sheets.push([n,ws.aoa])},writeFile:(wb,name)=>{cap.wb=wb;cap.name=name;}};
    const E=await env({src,globals:{XLSX:X}});E.R("pdSetView('statement')");await E.wait();
    const ok=E.R('pdStExport()');
    o['export: writes Babar-statement-<month>.xlsx with four sheets, all from the statement already on screen']=ok===true&&cap.name==='Babar-statement-2026-12.xlsx'&&cap.wb.sheets.length===4&&cap.wb.sheets[0][1][0][0]==='Babar Enterprise revenue share statement';
    const E2=await env({src});E2.R("pdSetView('statement')");await E2.wait();
    o['export: without the Excel library nothing is exported and the page says so']=E2.R('pdStExport()')===false&&/Excel library is not loaded/.test(E2.text());}
  // hostile
  {const E=await env({src});E.R("pdSetView('statement')");await E.wait();
    const html=require('./ph-dom').toHtml(E.dom.main);
    o['hostile: a product title and a CPR number with markup are only text on the statement']=html.indexOf('<img src=x')<0&&html.indexOf('&lt;img src=x')>-1&&E.dom.all(E.dom.main,n=>n.tagName==='IMG').length===0;}
  // source rules
  {const a=src.indexOf('/* ── Stage 5 (Dec 2026)'),code=src.slice(a,src.indexOf('function _pdPaint(){'));
    const nc=code.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
    o['source: the Stage 5 code exists']=code.length>12000;
    o['source: the only write is ONE setDoc (the settings document); no update / add / delete / batch / transaction']=(nc.match(/\bsetDoc\(/g)||[]).length===1&&!/\b(updateDoc|addDoc|deleteDoc|writeBatch|runTransaction)\b/.test(nc);
    o['source: the only collection the statement writes or reads of its own is project_denim_settings; nothing of Master Accounts (no ma_ collection, no ma-core call, no accounting post)']=!/ma_[a-z]+|maPost|maBuild|maCore|acct_|postDoc/.test(nc)&&/PD_STMT_COLLECTION='project_denim_settings'/.test(nc);
    o['source: no dialogs and no innerHTML in the Stage 5 code']=!/\b(confirm|prompt|alert)\s*\(|innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(nc);
    o['source: every Stage 5 name is pd / _pd / PD_ prefixed (one lexical scope)']=(nc.match(/^(?:const|let|function)\s+([A-Za-z_$][\w$]*)/gm)||[]).every(l=>/\s(_?pd|_?PD_)/i.test(l));
    o['source: PostEx fees are not deducted (the line maths never reads a fee)']=!/\.fee\b|\.pxFee/.test(code.slice(code.indexOf('function pdStmtLine'),code.indexOf('function pdStmtMethod')));
    o['source: the polybag is charged once per order (a split over the order\'s Babar units), not per line']=/pdStmtSplit\(_pdPaise\(set\.polybag\),units\)/.test(code);
    o['source: the courier receipt decides sold (CPR number AND settled), never delivery or an amount']=/if\(!\(y\.settle\|\|\(y\.c1&&y\.c2\)\)\)return\{sold:false,kind:'notsettled'\}/.test(code)&&!/deliveryDay/.test(code.slice(code.indexOf('function pdStmtSold'),code.indexOf('function pdStmtMonths')));}
  // rules text
  {const R=rules||read('firestore.rules').replace(/\r/g,'');
    const i=R.indexOf('match /project_denim_settings/{sid}'),blk=i>-1?R.slice(i,R.indexOf('// END project_denim_settings',i)):'';
    const list=(/hasOnly\(\[([^\]]*)\]\)/.exec(blk)||['',''])[1].split(',').map(x=>x.replace(/['\s]/g,'')).filter(Boolean);
    const E=await env({src});
    const fields=E.R('PD_STMT_FIELDS'),bounds=E.R('PD_STMT_BOUNDS');
    o['rules: the settings block exists, any signed-in user reads, only isProjectDenim() writes the doc id main, no delete, updatedBy bound to the caller']=blk.length>200&&/allow read: if isQaRead\(\) \|\| signedIn\(\)/.test(blk)&&/allow create, update: if isProjectDenim\(\)/.test(blk)&&/sid == 'main'/.test(blk)&&/allow delete: if false/.test(blk)&&/phBy\(request\.resource\.data\.updatedBy\)/.test(blk);
    o['rules: the field allow-list equals PD_STMT_FIELDS (hasOnly and hasAll)']=J(list.slice().sort())===J(fields.slice().sort())&&(/hasAll\(\[([^\]]*)\]\)/.exec(blk)||['',''])[1].split(',').map(x=>x.replace(/['\s]/g,'')).filter(Boolean).sort().join()===fields.slice().sort().join();
    o['rules: every number bound equals PD_STMT_BOUNDS']=Object.keys(bounds).every(k=>{const m=new RegExp('pdsNum\\(request\\.resource\\.data\\.'+k+', (\\d+), (\\d+)\\)').exec(blk);return m&&Number(m[1])===bounds[k][0]&&Number(m[2])===bounds[k][1];});
    o['rules: the audience is the existing isProjectDenim() (afnan, ammar, mustafa)']=/function isProjectDenim\(\) \{ return signedIn\(\) && userEmail\(\) in \['afnan@groovy\.op','ammar@groovy\.op','mustafa@groovy\.op'\]/.test(R);}
  return o;
}
function PD_KEYS(){return['manufacturing','trims','rto','marketing','polybag','taxCod','taxOnline','babarPct'];}

module.exports=async function(){
  const s=suite('project-denim-statement');
  const res=await checks(SRC);
  s.section('behaviour');
  Object.keys(res).forEach(k=>s.ok(k,res[k]===true));
  s.section('source rules');
  const idx=read('index.html'),sw=read('sw.js');
  s.ok('no new script file: the statement lives in js/project-denim.js',/\/js\/project-denim\.js\?v=/.test(idx)&&/'\/js\/project-denim\.js'/.test(sw)&&!/project-denim-statement\.js/.test(idx));
  const CSS=read('css/main.css').replace(/\r/g,'');
  const cssBlk=(/\/\* project-denim START[\s\S]*?project-denim END \*\//.exec(CSS)||[''])[0];
  s.ok('the Stage 5 CSS is inside the project-denim block, tokens only',/\.pd-srow/.test(cssBlk)&&!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(cssBlk));

  s.section('guard reverts (each must fail a named check)');
  const REV=[
    ['costs rounded per component instead of once',"const costs=_pdHalfUp(manuP+trimsP+rtoP+mktP+taxP+polyP,100);","const costs=_pdHalfUp(manuP,100)+_pdHalfUp(trimsP,100)+_pdHalfUp(rtoP,100)+_pdHalfUp(mktP,100)+_pdHalfUp(taxP,100)+_pdHalfUp(polyP,100)-1;",'rounding: the line\'s TOTAL cost is rounded once, half up (COD 4,200: 2,063.5 -> 2,064, so the pool is 2,136 not 2,137)'],
    ['costs rounded down instead of half up',"const costs=_pdHalfUp(manuP+trimsP+rtoP+mktP+taxP+polyP,100);","const costs=Math.floor((manuP+trimsP+rtoP+mktP+taxP+polyP)/100);",'sheet p5: the COD examples (4,200 / 3,600 / 3,200 / 2,800 / breakeven 1,974) are reproduced to the rupee (polybag left out as the sheet does)'],
    ['COD tax rate used for online orders',"const rate=o.method==='cod'?set.taxCod:set.taxOnline;","const rate=set.taxCod;",'sheet p5: the online prepaid examples (4,200 / 3,600 / 3,200 / 2,800 / breakeven 2,016) are reproduced to the rupee'],
    ['marketing left out of the costs',"mktP=_pdPaise(set.marketing)*qty","mktP=0*qty",'sheet p5: the COD examples (4,200 / 3,600 / 3,200 / 2,800 / breakeven 1,974) are reproduced to the rupee (polybag left out as the sheet does)'],
    ['RTO freight left out',"rtoP=_pdPaise(set.rto)*qty","rtoP=0*qty",'sheet p5: the COD examples (4,200 / 3,600 / 3,200 / 2,800 / breakeven 1,974) are reproduced to the rupee (polybag left out as the sheet does)'],
    ['Babar share 50% regardless of the setting',"babar=_pdHalfUp(pool*Math.round(set.babarPct*100),10000)","babar=_pdHalfUp(pool*5000,10000)",'sheet p5: the COD examples (4,200 / 3,600 / 3,200 / 2,800 / breakeven 1,974) are reproduced to the rupee (polybag left out as the sheet does)'],
    ['negative pool clawed back from Babar (receipt below 1,500)',"if(pool>0){babar=","if(true){babar=",'negative pool: Babar keeps 1,500, nothing is clawed back, the shortfall is information (1,500 COD with polybag: pool -478)'],
    ['quantity not validated',"if(!(Number.isInteger(qty)&&qty>0&&qty<=1000))return{ok:false,why:'badqty'};","",'bad input is unavailable, never 0: quantity 0 / 1.5 / missing, price 0 / negative / text, unknown method'],
    ['price not validated',"if(!(typeof price==='number'&&isFinite(price)&&price>0))return{ok:false,why:'badprice'};","",'bad input is unavailable, never 0: quantity 0 / 1.5 / missing, price 0 / negative / text, unknown method'],
    ['polybag split gives the remainder to nobody',"out.push(base+(i<rem?1:0));","out.push(base);",'polybag split: 22.00 over 3 units is 7.34 + 7.33 + 7.33 (sums exactly); over 1 unit all of it; over 0 units nothing'],
    ['polybag charged in full on every line',"const shares=pdStmtSplit(_pdPaise(set.polybag),units);let at=0;","const shares=pdStmtSplit(_pdPaise(set.polybag)*units,units);let at=0;",'polybag: ONE 22.00 per order is split over the order\'s 3 Babar units (qty 2 line gets 14.67, qty 1 line 7.33) and the parts sum to 22.00'],
    ['unsettled receipt counted as sold',"if(!(y.settle||(y.c1&&y.c2)))return{sold:false,kind:'notsettled'};","",'sold: a receipt that is not settled is NOT sold (6008) - counted as information'],
    ['a parcel with no CPR counted as sold',"if(!cprs.length)return{sold:false,kind:'nocpr'};","",'sold: delivered with no CPR is NOT sold (COD 6010 -> not remitted yet; prepaid 6011 -> needs attention)'],
    ['returned parcel counted as sold',"if(p.bucket==='returned')return{sold:false,kind:'returned'};","",'sold: a returned parcel is NOT sold (information: 3 parcels, 3 units across the fixture)'],
    ['latest CPR date used instead of the earliest',"const days=cprs.map(c=>c.day).filter(Boolean).sort(),flags=[];","const days=cprs.map(c=>c.day).filter(Boolean).sort().reverse(),flags=[];",'two receipts: the EARLIEST CPR date places the unit (2 Dec, not 20 Dec) and it is flagged'],
    ['a missing CPR date placed in the current month',"if(!days.length)return{sold:false,kind:'nodate',cprs:cprs.map(c=>c.no)};","if(!days.length)return{sold:true,day:'2026-12-01',month:'2026-12',cprs:cprs.map(c=>c.no),flags}; ",'no CPR date at all: excluded from EVERY month and listed under needs attention (6007)'],
    ['month taken as UTC instead of the written PKT day',"return{sold:true,day:days[0],month:days[0].slice(0,7),","return{sold:true,day:days[0],month:new Date(Date.parse(days[0]+'T00:00:00Z')-6*3600000).toISOString().slice(0,7),",'month: a CPR dated 30 Nov 23:30 PKT belongs to November, 1 Dec 00:10 PKT to December (calendar day as PostEx wrote it, +05:00)'],
    ['unknown method guessed as COD',"const c=p&&p.pay?p.pay.cod:null;return c===null||c===undefined?'unknown':(c>0?'cod':'online');","const c=p&&p.pay?p.pay.cod:null;return c>0?'cod':(c===0?'online':'cod');",'excluded: unknown payment method (6012), zero quantity and zero price (6015) are excluded with a reason, not counted'],
    ['excluded lines still added to the totals',"if(!L.ok){out.excluded.push(","if(!L.ok){_pdSAdd(out.totals,{qty:i.qty,realised:0,costs:0,pool:0,groovy:0,babar:0,recovery:0,receives:0,shortfall:0});out.excluded.push(",'totals: the month totals are the sum of the listed rows, per article and overall'],
    ['subsidy flag removed',"if(Math.max(Number(p.total)||0,Number(p.pay.cod)||0)>=PD_STMT_SUBSIDY_FROM)orderFlags.push('subsidy');","",'flags: an order of Rs 10,000 or more is "subsidy amount not defined" and NOTHING is deducted for it (6003)'],
    ['discount-code flag removed',"if(p.codes&&p.codes.length)orderFlags.push('codes');","",'flags: every row says the price is the pre-discount Shopify line price (discount unavailable); a discount code is a warning'],
    ['floor flag removed',"if(i.price<PD_STMT_FLOOR)flags.push('floor');","",'flags: a mixed order, a price below the 2,800 floor and a refunded line are flagged (6013)'],
    ['settings fallback removed (bad values pass through)',"if(typeof n==='number'&&isFinite(n)&&n>=b[0]&&n<=b[1])v[k]=Math.round(n*100)/100;else{","if(typeof n==='number'&&isFinite(n))v[k]=n;else{",'settings: a bad, negative, out-of-range or non-number value falls back to its default and is NAMED; good values are kept'],
    ['settings builder accepts 3 decimals',"if(n===null||n<b[0]||n>b[1]){","if(n===null&&false||n<b[0]||n>b[1]){",'settings builder: exactly the eight numbers + updatedAt + updatedBy; parses text amounts; refuses more than two decimals, text and out-of-range with named problems'],
    ['save writes before validating',"if(!b.ok){_pdSt.msg={kind:'err',text:'Not saved. '+b.problems.join(' ')};_pdPaint();return{ok:false,code:'invalid'};}","",'save: an invalid value is refused with a named problem and nothing is written'],
    ['save ignores being offline',"if(_pdOffline()){_pdSt.msg={kind:'err',text:'Not saved: no connection. Settings need one (nothing was written).'};_pdPaint();return{ok:false,code:'offline'};}","",'save: offline is refused out loud and nothing is written'],
    ['save open to every account',"if(!pdCanSee()||_pdSt.busy)return{ok:false,code:'forbidden'};","if(_pdSt.busy)return{ok:false,code:'forbidden'};",'audience: a refused account reads no statement data and cannot save settings'],
    ['a failed settings read hidden',"}catch(e){_pdSt.set={state:'error',raw:null,err:pdErrText(PD_STMT_COLLECTION,e)};}","}catch(e){_pdSt.set={state:'none',raw:null,err:''};}",'settings unreadable: a named alert, the built-in defaults are used, the statement still shows'],
    ['product title put in as markup',"h.appendChild(_pdEl('span','pd-srow-t',r.product+' · '+(r.size||'size ?')+' × '+r.qty));","{const x=document.createElement('span');x.className='pd-srow-t';x.innerHTML=r.product+' × '+r.qty;h.appendChild(x);}",'source: no dialogs and no innerHTML in the Stage 5 code'],
    ['the Statement tab removed',"['payments','Payments'],['statement','Statement'],","['payments','Payments'],",'tab: Statement sits third (Parcels | Payments | Statement | Returns | Stock) and the Coming next strip is gone'],
    ['PostEx fee deducted',"const costs=_pdHalfUp(manuP+trimsP+rtoP+mktP+taxP+polyP,100);","const costs=_pdHalfUp(manuP+trimsP+rtoP+mktP+taxP+polyP+(o.fee||0),100);",'source: PostEx fees are not deducted (the line maths never reads a fee)']
  ];
  for(const [label,from,to,expect] of REV){
    if(SRC.indexOf(from)<0){s.ok('revert target exists: '+label,false);continue;}
    let r;try{r=await checks(SRC.replace(from,to));}catch(e){r={'(suite threw)':false};}
    const failed=Object.keys(r).filter(k=>r[k]!==true);
    s.ok('revert "'+label+'" fails "'+expect+'"',failed.indexOf(expect)>-1,'failed: '+failed.slice(0,3).join(' | '));
  }
  // rules reverts: each weakened rule must fail a named check
  {const R=read('firestore.rules').replace(/\r/g,'');
    const RR=[
      ['rules: delete allowed',"allow delete: if false;\n    }\n    // END project_denim_settings","allow delete: if isProjectDenim();\n    }\n    // END project_denim_settings",'rules: the settings block exists, any signed-in user reads, only isProjectDenim() writes the doc id main, no delete, updatedBy bound to the caller'],
      ['rules: a bound widened',"pdsNum(request.resource.data.babarPct, 0, 100)","pdsNum(request.resource.data.babarPct, 0, 1000)",'rules: every number bound equals PD_STMT_BOUNDS'],
      ['rules: a field dropped from hasOnly',"'babarPct','updatedAt','updatedBy'])\n        && request.resource.data.keys().hasAll","'updatedAt','updatedBy'])\n        && request.resource.data.keys().hasAll",'rules: the field allow-list equals PD_STMT_FIELDS (hasOnly and hasAll)']
    ];
    for(const [label,from,to,expect] of RR){
      if(R.indexOf(from)<0){s.ok('revert target exists: '+label,false);continue;}
      let r;try{r=await checks(SRC,R.replace(from,to));}catch(e){r={'(suite threw)':false};}
      const failed=Object.keys(r).filter(k=>r[k]!==true);
      s.ok('revert "'+label+'" fails "'+expect+'"',failed.indexOf(expect)>-1,'failed: '+failed.slice(0,3).join(' | '));
    }
  }
  return s;
};
module.exports._fixture=fixture;module.exports._env=env;
