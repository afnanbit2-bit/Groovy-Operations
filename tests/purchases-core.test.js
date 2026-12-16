/* ───────────────────────────────────────────────────────────
   Employee purchases core (Dec 2026, Phase D, D1): js/purchases-core.js — the PURE decisions of employee purchases: the money of a
   purchase line (staff discount, one half-up rounding, whole rupees), the stock warning from the inventory snapshot, the article
   search, the Record form's refusals, the document a purchase is stored as, and the payslip side (which recorded purchases a
   payslip itemises, which credits it applies, what is due and refunded) plus the ERP worklists.
   Every expected figure below is computed by hand (the working is in the label or in a comment), never read off the code.
   The file is driven in a vm context that loads js/payroll-policy.js first (as the browser does: the cross-checks are live) and
   again on its own (no ppol functions at all: its own integer arithmetic stands, and it must give the same answers).
   Held: line money table + refusals + equality with Phase C's ppolDiscountPrice over every percent and 1..200,000 rupees (and a
   BigInt reference up to 10^12); the ladder (complete or refused); disagreement with ppol = refusal; stock warnings and their
   precedence; PKT day edges; search ranking and a total order; slip items (status, employee, period end inclusive, bad money,
   duplicate, already billed, bad period / employee, too many); credits; due / credit offset / refund; ERP lists; the form's
   refusal codes; the stored record (exactly PBUY_CREATE_FIELDS) against an independent mirror of the rules; fuzz/property runs
   (5,000+ cases each, seeded); purity (no clock, DOM, database, session; prefixed names; loads on its own; no input mutated).
   Fake people only (Employee A/B). Guards were reverted one at a time and a named assertion watched failing (see the report).
   Not proven: real Firestore, the rules in the emulator, a real screen, live data. ─────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const {suite}=require('./harness');
const J=JSON.stringify;

const SRC=process.env.PBUY_SRC||path.join(__dirname,'..','js','purchases-core.js');   // a scratch copy can be tested (the revert checks)
const PPOL=path.join(__dirname,'..','js','payroll-policy.js');

// A vm context like the browser's: payroll-policy.js first (when asked), then the core. Returns {X: exports, ctx}.
function load(opts){
  const o=opts||{};
  const ctx={};vm.createContext(ctx);
  if(o.ppol!==false){ctx.module={exports:{}};vm.runInContext(fs.readFileSync(PPOL,'utf8'),ctx,{filename:'payroll-policy.js'});}
  ctx.module={exports:{}};
  vm.runInContext(fs.readFileSync(SRC,'utf8'),ctx,{filename:'purchases-core.js'});
  const X=ctx.module.exports;
  return{X,ctx};
}

const NOW=Date.UTC(2026,11,7,6,0);          // 2026-12-07 11:00 in Pakistan
const H=3600*1000;
const LADDER={P1:10,P2:15,P3:20,P4:25,P5:25};
const EMPL={name:'Employee A',active:true,grade:'P2',department:'Ops',designation:'Tester'};
const PROD={sku:'GD016-30',product_title:'Baggy Denim',color:'Black',size:'30',price:2990,status:'active',inventory_item_id:'111'};
const INPUT=(x)=>Object.assign({employeeId:'e1',employee:EMPL,ladder:LADDER,variantId:'12345',product:PROD,qty:1,date:'2026-12-07',note:''},x||{});
const codes=(a)=>a.map(x=>x.code).join();

// a stored purchase document made by hand (the figures are given, never derived by the code under test)
const PUR=(id,x)=>Object.assign({_id:id,employeeId:'e1',status:'recorded',date:'2026-11-20',articleName:'Baggy Denim · Black · 30',sku:'GD016-30',
  qty:1,unitPrice:2990,listTotal:2990,discountPct:15,discount:449,finalPrice:2541,billedOnPayslip:'',createdAt:NOW-H,erpStockDone:false},x||{});

// small seeded PRNG (mulberry32) so a failure reproduces
function rng(seed){let a=seed>>>0;return function(){a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};}
const RI=(r,a,b)=>a+Math.floor(r()*(b-a+1));

// An independent mirror of the rules' pbuyCreateOk (plan 4.1), written from the plan, NOT from the core. Returns the failed clauses.
function mirrorCreate(d,w){
  const bad=[];const chk=(n,c)=>{if(!c)bad.push(n);};
  const F=J(Object.keys(d).sort())===J(w.fields.slice().sort());chk('keys hasOnly+hasAll',F);
  if(!F)return bad;
  chk('status',d.status==='recorded'&&d.billedOnPayslip===''&&d.billedAt===null&&d.erpStockDone===false);
  chk('employee',typeof d.employeeId==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(d.employeeId)&&w.sd.active===true&&d.employeeName===w.sd.name&&d.grade===w.sd.grade);
  chk('grade+pct',['P1','P2','P3','P4','P5'].indexOf(d.grade)>=0&&d.discountPct===w.ld[d.grade]);
  chk('variant',typeof d.variantId==='string'&&/^[0-9]{1,24}$/.test(d.variantId));
  chk('product copy',d.sku===w.pr.sku&&d.productTitle===w.pr.product_title&&d.color===w.pr.color&&d.size===w.pr.size);
  chk('price',typeof w.pr.price==='number'&&w.pr.price>0&&Math.floor(w.pr.price)===w.pr.price&&d.unitPrice===Math.floor(w.pr.price));
  chk('qty',Number.isInteger(d.qty)&&d.qty>=1&&d.qty<=50);
  chk('listTotal',d.listTotal===d.unitPrice*d.qty);
  chk('discount',BigInt(d.discount)===(BigInt(d.listTotal)*BigInt(d.discountPct)+50n)/100n);
  chk('final',d.finalPrice===d.listTotal-d.discount);
  chk('date',/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d.date)&&d.date<=w.today&&d.date>=w.floor8);
  chk('createdAt',Number.isInteger(d.createdAt)&&Math.abs(d.createdAt-w.now)<=300000);
  chk('enteredBy',d.enteredBy===w.user&&typeof d.enteredByName==='string'&&d.enteredByName.length<=60);
  chk('texts',typeof d.articleName==='string'&&d.articleName.length<=200&&typeof d.note==='string'&&d.note.length<=200);
  chk('stock',(d.stockAtEntry===null||Number.isInteger(d.stockAtEntry))&&typeof d.snapshotDay==='string'&&d.snapshotDay.length<=10&&
    ['','zero','negative','stale','missing','unread'].indexOf(d.stockWarn)>=0);
  return bad;
}

module.exports=async function(){
  const s=suite('purchases-core');
  const {X:P,ctx:CX}=load();
  const {X:Q}=load({ppol:false});

  // ═════════════════════════ 1. CONSTANTS AND FIELD LIST ═════════════════════════
  s.section('constants and the create field list');
  try{
    s.eq('quantity cap 50',P.PBUY_QTY_MAX,50);
    s.eq('back-dating window 7 days',P.PBUY_BACKDATE_DAYS,7);
    s.eq('snapshot stale after 26 hours',P.PBUY_SNAP_STALE_H,26);
    s.eq('ERP overdue after 48 hours in ms',P.PBUY_ERP_OVERDUE_MS,172800000);
    s.eq('items per slip: 18 (a conservative hypothesis, below the documented 20-access commit limit)',P.PBUY_MAX_ITEMS_PER_SLIP,18);
    s.eq('grades P1..P5',P.PBUY_GRADES.join(),'P1,P2,P3,P4,P5');
    s.eq('stock warn list = the rules list',P.PBUY_STOCK_WARNS.join('|'),'|zero|negative|stale|missing|unread');
    s.eq('27 create fields',P.PBUY_CREATE_FIELDS.length,27);
    s.eq('create fields are distinct',new Set(P.PBUY_CREATE_FIELDS).size,27);
    s.eq('create field list is exactly the plan 2.1 set',J(P.PBUY_CREATE_FIELDS.slice().sort()),J(['employeeId','employeeName','grade','discountPct','variantId','sku','productTitle','color','size','articleName','qty','unitPrice','listTotal','discount','finalPrice','date','createdAt','enteredBy','enteredByName','status','billedOnPayslip','billedAt','erpStockDone','stockAtEntry','snapshotDay','stockWarn','note'].sort()));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 2. THE MONEY OF A LINE ═════════════════════════
  s.section('pbuyLine: hand-worked figures (one half-up rounding)');
  try{
    const L=(u,q,p)=>J(P.pbuyLine(u,q,p));
    s.eq('2,990 x 1 at 15%: 44,850+50 = 44,900 -> 449 (448.5 rounds UP), pay 2,541',L(2990,1,15),'{"listTotal":2990,"discount":449,"finalPrice":2541}');
    s.eq('1,000 x 2 at 10%: 20,000 -> 200, pay 1,800',L(1000,2,10),'{"listTotal":2000,"discount":200,"finalPrice":1800}');
    s.eq('999 x 1 at 10%: 99.9 -> 100 (9,990+50=10,040), pay 899',L(999,1,10),'{"listTotal":999,"discount":100,"finalPrice":899}');
    s.eq('995 x 1 at 10%: 99.5 -> 100 (half up), pay 895',L(995,1,10),'{"listTotal":995,"discount":100,"finalPrice":895}');
    s.eq('994 x 1 at 10%: 99.4 -> 99, pay 895',L(994,1,10),'{"listTotal":994,"discount":99,"finalPrice":895}');
    s.eq('1 x 1 at 50%: 0.5 -> 1 (half up), pay 0',L(1,1,50),'{"listTotal":1,"discount":1,"finalPrice":0}');
    s.eq('1 x 1 at 49%: 0.49 -> 0, pay 1',L(1,1,49),'{"listTotal":1,"discount":0,"finalPrice":1}');
    s.eq('3,499 x 1 at 20%: 699.8 -> 700, pay 2,799',L(3499,1,20),'{"listTotal":3499,"discount":700,"finalPrice":2799}');
    s.eq('100 x 50 at 25%: 5,000 x 25 = 125,000 +50 -> 1,250 (1,250.5 floors to 1,250), pay 3,750',L(100,50,25),'{"listTotal":5000,"discount":1250,"finalPrice":3750}');
    s.eq('3 x 1 at 25%: 0.75 -> 1',L(3,1,25),'{"listTotal":3,"discount":1,"finalPrice":2}');
    s.eq('2 x 1 at 25%: 0.5 -> 1',L(2,1,25),'{"listTotal":2,"discount":1,"finalPrice":1}');
    s.eq('0% takes nothing',L(2990,3,0),'{"listTotal":8970,"discount":0,"finalPrice":8970}');
    s.eq('100% takes everything',L(2990,3,100),'{"listTotal":8970,"discount":8970,"finalPrice":0}');
    s.eq('qty 3 of 2,990 at 15%: 134,550+50 = 134,600 -> 1,346, pay 7,624',L(2990,3,15),'{"listTotal":8970,"discount":1346,"finalPrice":7624}');
    s.eq('qty 50 is allowed',P.pbuyLine(10,50,10)!==null,true);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('pbuyLine: refusals (null, never a rounded guess)');
  try{
    const bad=[['price 0',0,1,10],['price negative',-5,1,10],['price fraction',2990.5,1,10],['price string','2990',1,10],['price NaN',NaN,1,10],['price Infinity',Infinity,1,10],
      ['price null',null,1,10],['price undefined',undefined,1,10],['price boolean',true,1,10],['price array',[2990],1,10],['price max safe',Number.MAX_SAFE_INTEGER,1,10],
      ['qty 0',2990,0,10],['qty 51',2990,51,10],['qty 1.5',2990,1.5,10],['qty string',2990,'2',10],['qty negative',2990,-1,10],['qty NaN',2990,NaN,10],
      ['pct 101',2990,1,101],['pct -1',2990,1,-1],['pct 10.5',2990,1,10.5],['pct string',2990,1,'10'],['pct NaN',2990,1,NaN],['pct null',2990,1,null],['pct undefined',2990,1,undefined]];
    bad.forEach(b=>s.eq('refused: '+b[0],P.pbuyLine(b[1],b[2],b[3]),null));
    s.ok('a price whose list total would leave the safe range is refused',P.pbuyLine(Math.floor(Number.MAX_SAFE_INTEGER/60),50,10)===null);
    s.eq('no arguments',P.pbuyLine(),null);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('pbuyLine = Phase C ppolDiscountPrice, for every percent and every list total 1..200,000');
  try{
    let diffs=0,first='',n=0;
    for(let pct=0;pct<=100;pct++){
      for(let t=1;t<=20000;t++){
        const a=P.pbuyLine(t,1,pct),b=CX.ppolDiscountPrice(t,pct);n++;
        if(!a||!b||a.discount!==b.discount||a.finalPrice!==b.final){diffs++;if(!first)first=t+'@'+pct;}
      }
      const r=rng(pct+1);
      for(let k=0;k<300;k++){
        const t=RI(r,20001,200000),a=P.pbuyLine(t,1,pct),b=CX.ppolDiscountPrice(t,pct);n++;
        if(!a||!b||a.discount!==b.discount||a.finalPrice!==b.final){diffs++;if(!first)first=t+'@'+pct;}
      }
    }
    s.eq('no difference over '+n+' (list total, percent) pairs',diffs,0);
    s.eq('first difference',first,'');
    // a BigInt reference far above anything real
    let bd=0;const r2=rng(77);
    for(let k=0;k<20000;k++){
      const u=RI(r2,1,2000000000),q=RI(r2,1,50),p=RI(r2,0,100),a=P.pbuyLine(u,q,p);
      if(!a){bd++;continue;}
      const exp=(BigInt(u*q)*BigInt(p)+50n)/100n;
      if(BigInt(a.discount)!==exp||a.finalPrice!==u*q-a.discount||a.listTotal!==u*q)bd++;
    }
    s.eq('BigInt reference agrees on 20,000 large lines (up to 10^11 rupees)',bd,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 3. THE LADDER ═════════════════════════
  s.section('pbuyDiscountPct / pbuyPricing: the ladder, complete or refused');
  try{
    s.eq('P1 10',P.pbuyDiscountPct('P1',LADDER),10);
    s.eq('P3 20',P.pbuyDiscountPct('P3',LADDER),20);
    s.eq('P5 25',P.pbuyDiscountPct('P5',LADDER),25);
    s.eq('a custom ladder (0 and 100) is used as given',P.pbuyDiscountPct('P4',{P1:0,P2:5,P3:50,P4:100,P5:7}),100);
    s.eq('a ladder missing P5 is refused even for P1 (no default is invented)',P.pbuyDiscountPct('P1',{P1:10,P2:15,P3:20,P4:25}),null);
    s.eq('a string percent anywhere refuses the ladder',P.pbuyDiscountPct('P1',{P1:10,P2:'15',P3:20,P4:25,P5:25}),null);
    s.eq('a fractional percent refuses the ladder',P.pbuyDiscountPct('P1',{P1:10,P2:15.5,P3:20,P4:25,P5:25}),null);
    s.eq('a percent above 100 refuses the ladder',P.pbuyDiscountPct('P1',{P1:10,P2:15,P3:20,P4:25,P5:101}),null);
    s.eq('a negative percent refuses the ladder',P.pbuyDiscountPct('P1',{P1:-1,P2:15,P3:20,P4:25,P5:25}),null);
    s.eq('grade p1 (lower case) refused',P.pbuyDiscountPct('p1',LADDER),null);
    s.eq('grade P6 refused',P.pbuyDiscountPct('P6',LADDER),null);
    s.eq('empty grade refused',P.pbuyDiscountPct('',LADDER),null);
    s.eq('grade undefined refused',P.pbuyDiscountPct(undefined,LADDER),null);
    s.eq('ladder null refused',P.pbuyDiscountPct('P1',null),null);
    s.eq('ladder array refused',P.pbuyDiscountPct('P1',[10,15,20,25,25]),null);
    s.eq('ladder string refused',P.pbuyDiscountPct('P1','10'),null);
    s.eq('an inherited key is not a ladder entry (grade "toString")',P.pbuyDiscountPct('toString',LADDER),null);
    s.eq('pricing 2,990 x 1, P2 (15%): {15, 2990, 449, 2541}',J(P.pbuyPricing(2990,1,'P2',LADDER)),'{"discountPct":15,"listTotal":2990,"discount":449,"finalPrice":2541}');
    s.eq('pricing 1,000 x 2, P1 (10%)',J(P.pbuyPricing(1000,2,'P1',LADDER)),'{"discountPct":10,"listTotal":2000,"discount":200,"finalPrice":1800}');
    s.eq('pricing refuses a bad ladder',P.pbuyPricing(2990,1,'P2',{P1:10}),null);
    s.eq('pricing refuses a fractional price',P.pbuyPricing(2990.5,1,'P2',LADDER),null);
    s.eq('pricing refuses qty 51',P.pbuyPricing(2990,51,'P2',LADDER),null);
    s.eq('the same answers with no ppol functions loaded (standalone)',J(Q.pbuyPricing(2990,1,'P2',LADDER)),J(P.pbuyPricing(2990,1,'P2',LADDER)));
    // disagreement with Phase C is a refusal
    const a=load();
    a.ctx.ppolDiscountPrice=()=>({discount:1,final:1});
    s.eq('ppolDiscountPrice disagrees -> null (fails closed)',a.X.pbuyPricing(2990,1,'P2',LADDER),null);
    const b=load();
    b.ctx.ppolDiscountFor=()=>16;
    s.eq('ppolDiscountFor disagrees -> null',b.X.pbuyPricing(2990,1,'P2',LADDER),null);
    const c=load();
    c.ctx.ppolDiscountPrice=()=>{throw new Error('x');};
    s.eq('ppolDiscountPrice throws -> null',c.X.pbuyPricing(2990,1,'P2',LADDER),null);
    const d=load();
    d.ctx.ppolDiscountFor=()=>{throw new Error('x');};
    s.eq('ppolDiscountFor throws -> null',d.X.pbuyPricing(2990,1,'P2',LADDER),null);
    const e=load();
    e.ctx.ppolDiscountPrice=(l,p)=>({discount:Math.round(l*p/100),final:l-Math.round(l*p/100)});
    s.eq('an agreeing ppolDiscountPrice passes',e.X.pbuyPricing(2990,1,'P2',LADDER)!==null,true);
    s.eq('the real ppol functions are the ones in the context (cross-check is live)',typeof CX.ppolDiscountPrice==='function'&&typeof CX.ppolDiscountFor==='function',true);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 4. NAMES AND DAYS ═════════════════════════
  s.section('pbuyArticleName and the day helpers');
  try{
    s.eq('title · color · size',P.pbuyArticleName({product_title:'Baggy Denim',color:'Black',size:'30'}),'Baggy Denim · Black · 30');
    s.eq('empty parts are dropped',P.pbuyArticleName({product_title:'Cap',color:'',size:''}),'Cap');
    s.eq('size only part dropped in the middle',P.pbuyArticleName({product_title:'Tee',color:'',size:'M'}),'Tee · M');
    s.eq('spaces are trimmed',P.pbuyArticleName({product_title:'  Tee ',color:' Red ',size:' L '}),'Tee · Red · L');
    s.eq('non-string parts are dropped (never "undefined")',P.pbuyArticleName({product_title:'Tee',color:null,size:30}),'Tee');
    s.eq('a product with no title uses the title alias',P.pbuyArticleName({title:'Alias',color:'Red'}),'Alias · Red');
    s.eq('nothing -> empty',P.pbuyArticleName(null),'');
    s.eq('at most 200 characters',P.pbuyArticleName({product_title:'x'.repeat(500)}).length,200);
    s.ok('real days are accepted, impossible ones refused',P.pbuyDayOk('2026-12-07')&&P.pbuyDayOk('2028-02-29')&&!P.pbuyDayOk('2026-02-29')&&!P.pbuyDayOk('2026-02-30')&&!P.pbuyDayOk('2026-13-01')&&!P.pbuyDayOk('2026-12-00')&&!P.pbuyDayOk('2026-1-5')&&!P.pbuyDayOk('')&&!P.pbuyDayOk(null)&&!P.pbuyDayOk(20261207)&&!P.pbuyDayOk('2026-12-07T00:00'));
    s.eq('2026-12-31 + 1 = 2027-01-01',P.pbuyAddDays('2026-12-31',1),'2027-01-01');
    s.eq('2028-02-28 + 1 = 2028-02-29 (leap)',P.pbuyAddDays('2028-02-28',1),'2028-02-29');
    s.eq('2028-03-01 - 1 = 2028-02-29',P.pbuyAddDays('2028-03-01',-1),'2028-02-29');
    s.eq('2026-12-07 - 7 = 2026-11-30',P.pbuyAddDays('2026-12-07',-7),'2026-11-30');
    s.eq('a bad day gives empty',P.pbuyAddDays('2026-02-30',1),'');
    s.eq('a fractional offset gives empty',P.pbuyAddDays('2026-12-07',1.5),'');
    s.eq('a string offset gives empty',P.pbuyAddDays('2026-12-07','1'),'');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('pbuySnapDay: the Pakistan day (UTC+5, no DST)');
  try{
    const D=(y,m,d,h,mi,sec,ms)=>Date.UTC(y,m-1,d,h||0,mi||0,sec||0,ms||0);
    s.eq('18:59:59.999 UTC = 23:59:59.999 PKT, still 07 Dec',J(P.pbuySnapDay(D(2026,12,7,18,59,59,999))),'{"today":"2026-12-07","yesterday":"2026-12-06"}');
    s.eq('19:00:00 UTC = 00:00 PKT, 08 Dec',J(P.pbuySnapDay(D(2026,12,7,19,0))),'{"today":"2026-12-08","yesterday":"2026-12-07"}');
    s.eq('00:00 UTC = 05:00 PKT, same day',J(P.pbuySnapDay(D(2026,12,7,0,0))),'{"today":"2026-12-07","yesterday":"2026-12-06"}');
    s.eq('31 Dec 19:00 UTC rolls the year',J(P.pbuySnapDay(D(2026,12,31,19,0))),'{"today":"2027-01-01","yesterday":"2026-12-31"}');
    s.eq('leap day: 28 Feb 19:00 UTC = 29 Feb PKT',J(P.pbuySnapDay(D(2028,2,28,19,0))),'{"today":"2028-02-29","yesterday":"2028-02-28"}');
    s.eq('leap day: 29 Feb 19:00 UTC = 1 Mar PKT',J(P.pbuySnapDay(D(2028,2,29,19,0))),'{"today":"2028-03-01","yesterday":"2028-02-29"}');
    s.eq('NaN',P.pbuySnapDay(NaN),null);
    s.eq('string time',P.pbuySnapDay('2026-12-07'),null);
    s.eq('null',P.pbuySnapDay(null),null);
    s.eq('negative',P.pbuySnapDay(-1),null);
    s.eq('Infinity',P.pbuySnapDay(Infinity),null);
    s.eq('year 2200 (out of range)',P.pbuySnapDay(Date.UTC(2200,0,1)),null);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 5. STOCK ═════════════════════════
  s.section('pbuyStock: units and the warning (warn, never block)');
  try{
    const TS=(ms)=>({toMillis:()=>ms});
    const SNAP=(x)=>Object.assign({date:'2026-12-07',snapshot_at:TS(NOW-3*H),items:{'111':{available:12},'222':{available:0},'333':{available:-2},'444':{available:'7'},'555':{available:3.5},'666':{}}},x||{});
    const S=(snap,id,now)=>J(P.pbuyStock(snap,id,now===undefined?NOW:now));
    s.eq('12 units, fresh (3 h old): no warning',S(SNAP(),'111'),'{"available":12,"warn":"","day":"2026-12-07","ageH":3}');
    s.eq('0 units: zero',S(SNAP(),'222'),'{"available":0,"warn":"zero","day":"2026-12-07","ageH":3}');
    s.eq('-2 units: shown as -2, negative',S(SNAP(),'333'),'{"available":-2,"warn":"negative","day":"2026-12-07","ageH":3}');
    s.eq('a string count is not a count: missing, never 0',S(SNAP(),'444'),'{"available":null,"warn":"missing","day":"2026-12-07","ageH":3}');
    s.eq('a fractional count is missing',S(SNAP(),'555'),'{"available":null,"warn":"missing","day":"2026-12-07","ageH":3}');
    s.eq('a record with no available is missing',S(SNAP(),'666'),'{"available":null,"warn":"missing","day":"2026-12-07","ageH":3}');
    s.eq('an item not in the snapshot is missing (available null, not 0)',S(SNAP(),'999'),'{"available":null,"warn":"missing","day":"2026-12-07","ageH":3}');
    s.eq('a numeric item id is read as text',S(SNAP(),111),'{"available":12,"warn":"","day":"2026-12-07","ageH":3}');
    s.eq('no item id: missing',S(SNAP(),null),'{"available":null,"warn":"missing","day":"2026-12-07","ageH":3}');
    s.eq('empty item id: missing',S(SNAP(),''),'{"available":null,"warn":"missing","day":"2026-12-07","ageH":3}');
    s.eq('an inherited key is not an item (toString)',S(SNAP(),'toString'),'{"available":null,"warn":"missing","day":"2026-12-07","ageH":3}');
    s.eq('snapshot with no items map: missing',S({date:'2026-12-07',snapshot_at:TS(NOW-H)},'111'),'{"available":null,"warn":"missing","day":"2026-12-07","ageH":1}');
    s.eq('null snapshot = the read failed: unread',S(null,'111'),'{"available":null,"warn":"unread","day":"","ageH":null}');
    s.eq('undefined snapshot: unread',S(undefined,'111'),'{"available":null,"warn":"unread","day":"","ageH":null}');
    s.eq('an array is not a snapshot: unread',S([],'111'),'{"available":null,"warn":"unread","day":"","ageH":null}');
    s.eq('a string is not a snapshot: unread',S('x','111'),'{"available":null,"warn":"unread","day":"","ageH":null}');
    // age: 26 hours exactly is not older than 26 hours
    s.eq('exactly 26 h old: not stale',P.pbuyStock(SNAP({snapshot_at:TS(NOW-26*H)}),'111',NOW).warn,'');
    s.eq('26 h and 1 minute: stale (the rounded 26.0 must not hide it)',P.pbuyStock(SNAP({snapshot_at:TS(NOW-26*H-60000)}),'111',NOW).warn,'stale');
    s.eq('25 h 59 min: not stale',P.pbuyStock(SNAP({snapshot_at:TS(NOW-26*H+60000)}),'111',NOW).warn,'');
    s.eq('30 h old with units: stale',P.pbuyStock(SNAP({snapshot_at:TS(NOW-30*H)}),'111',NOW).warn,'stale');
    s.eq('30 h old and zero: zero is the stronger',P.pbuyStock(SNAP({snapshot_at:TS(NOW-30*H)}),'222',NOW).warn,'zero');
    s.eq('30 h old and negative: negative is the stronger',P.pbuyStock(SNAP({snapshot_at:TS(NOW-30*H)}),'333',NOW).warn,'negative');
    s.eq('a snapshot from the future (clock skew) is not stale',P.pbuyStock(SNAP({snapshot_at:TS(NOW+2*H)}),'111',NOW).warn,'');
    // time shapes
    s.eq('snapshot_at as {seconds}: read',P.pbuyStock(SNAP({snapshot_at:{seconds:Math.floor((NOW-3*H)/1000),nanoseconds:0}}),'111',NOW).ageH,3);
    s.eq('snapshot_at as {_seconds}: read',P.pbuyStock(SNAP({snapshot_at:{_seconds:Math.floor((NOW-3*H)/1000)}}),'111',NOW).ageH,3);
    s.eq('snapshot_at as a number of ms: read',P.pbuyStock(SNAP({snapshot_at:NOW-3*H}),'111',NOW).ageH,3);
    s.eq('snapshot_at as an ISO string: read',P.pbuyStock(SNAP({snapshot_at:new Date(NOW-3*H).toISOString()}),'111',NOW).ageH,3);
    s.eq('an unreadable snapshot time cannot be shown fresh: stale, age unknown',J(P.pbuyStock(SNAP({snapshot_at:'garbage'}),'111',NOW)),'{"available":12,"warn":"stale","day":"2026-12-07","ageH":null}');
    s.eq('a missing snapshot time: stale',P.pbuyStock(SNAP({snapshot_at:undefined}),'111',NOW).warn,'stale');
    s.eq('a throwing toMillis: stale, no throw',P.pbuyStock(SNAP({snapshot_at:{toMillis:()=>{throw new Error('x');}}}),'111',NOW).warn,'stale');
    s.eq('no usable now: stale (cannot prove it fresh)',P.pbuyStock(SNAP(),'111',NaN).warn,'stale');
    s.eq('the day comes from the date field',P.pbuyStock(SNAP({date:'2026-12-06'}),'111',NOW).day,'2026-12-06');
    s.eq('or from the document id',P.pbuyStock({_id:'2026-12-06',snapshot_at:TS(NOW-H),items:{'111':{available:1}}},'111',NOW).day,'2026-12-06');
    s.eq('a bad day text gives an empty day',P.pbuyStock(SNAP({date:'yesterday'}),'111',NOW).day,'');
    s.eq('standalone gives the same',J(Q.pbuyStock(SNAP(),'222',NOW)),J(P.pbuyStock(SNAP(),'222',NOW)));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 6. SEARCH ═════════════════════════
  s.section('pbuySearch: ranking, filters, a total order');
  try{
    const mk=(id,sku,title,color,size,x)=>Object.assign({_id:id,sku,product_title:title,color,size,price:5990,status:'active'},x||{});
    const A=mk('a','GD016-30','Baggy Denim','Black','30'),B=mk('b','GD016-32','Baggy Denim','Black','32'),C=mk('c','GD0160-30','Other','Blue','30'),
      Dd=mk('d','GD016-34','Baggy Denim','Black','34',{status:'archived'}),E=mk('e','GD016-36','Baggy Denim','Black','36',{status:'draft'}),
      F=mk('f','GD016-38','Baggy Denim','Black','38',{price:0}),G=mk('g','GD016-40','Baggy Denim','Black','40',{price:'5990'}),Hh=mk('h','','Black Tee','','');
    const ALL=[Dd,B,E,F,G,A,Hh,C];
    const ids=(r)=>r.map(x=>x._id).join();
    s.eq('exact SKU first and alone (no other hay contains "gd016-30")',ids(P.pbuySearch(ALL,'gd016-30')),'a');
    s.eq('exact SKU is case-insensitive and trimmed',ids(P.pbuySearch(ALL,'  GD016-30 ')),'a');
    s.eq('a SKU prefix: a, b, c by name (archived, draft, free, bad-price all out)',ids(P.pbuySearch(ALL,'gd016')),'a,b,c');
    s.eq('words: "black 30" -> a only (b has 32, c is blue, h has no 30)',ids(P.pbuySearch(ALL,'black 30')),'a');
    s.eq('one word in the name: a, b, then "Black Tee"',ids(P.pbuySearch(ALL,'black')),'a,b,h');
    s.eq('an exact SKU outranks a word match: sku "tee" beats title word',ids(P.pbuySearch([mk('x','','Tee Long','',''),mk('y','TEE','Short','','')],'tee')),'y,x');
    s.eq('limit 2',ids(P.pbuySearch(ALL,'black',{limit:2})),'a,b');
    s.eq('limit 0 clamps to 1',ids(P.pbuySearch(ALL,'black',{limit:0})),'a');
    s.eq('limit "x" falls back to 8',ids(P.pbuySearch(ALL,'black',{limit:'x'})),'a,b,h');
    s.eq('limit above 50 clamps to 50 (60 matching variants -> 50)',P.pbuySearch(Array.from({length:60},(_,i)=>mk('v'+i,'S'+i,'Tee','Red','M')),'tee',{limit:500}).length,50);
    s.eq('empty query',ids(P.pbuySearch(ALL,'')),'');
    s.eq('whitespace query',ids(P.pbuySearch(ALL,'   ')),'');
    s.eq('null query',ids(P.pbuySearch(ALL,null)),'');
    s.eq('products not an array',J(P.pbuySearch(null,'black')),'[]');
    s.eq('junk rows are ignored',ids(P.pbuySearch([null,5,'x',undefined,A],'black')),'a');
    s.eq('no match',ids(P.pbuySearch(ALL,'zzz')),'');
    s.ok('results are the original objects (not copies)',P.pbuySearch(ALL,'gd016-30')[0]===A);
    // total order: every permutation of a small set gives the same ids
    const small=[A,B,C,Hh];
    const perms=(a)=>a.length<=1?[a]:a.flatMap((x,i)=>perms(a.slice(0,i).concat(a.slice(i+1))).map(p=>[x].concat(p)));
    const want=ids(P.pbuySearch(small,'black'));
    s.ok('the same answer for all 24 input orders',perms(small).every(p=>ids(P.pbuySearch(p,'black'))===want));
    // the same title/color/size/SKU twice: broken by id
    const t1=mk('z2','S1','Tee','Red','M'),t2=mk('z1','S1','Tee','Red','M');
    s.eq('identical rows are ordered by id',ids(P.pbuySearch([t1,t2],'tee')),'z1,z2');
    s.eq('standalone gives the same',ids(Q.pbuySearch(ALL,'black')),'a,b,h');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 7. PAYSLIP ITEMS ═════════════════════════
  s.section('pbuySlipItems: what a payslip itemises');
  try{
    const p1=PUR('p1',{date:'2026-11-20'});                                                       // 2,541
    const p2=PUR('p2',{date:'2026-11-30',qty:2,unitPrice:1000,listTotal:2000,discountPct:10,discount:200,finalPrice:1800});
    const p3=PUR('p3',{date:'2026-12-01'});                                                       // after the period
    const p4=PUR('p4',{employeeId:'e2'});                                                         // someone else
    const p5=PUR('p5',{status:'billed',billedOnPayslip:'s0'});
    const p6=PUR('p6',{status:'void'});
    const p7=PUR('p7',{date:'2026-11-30',unitPrice:995,listTotal:995,discountPct:10,discount:100,finalPrice:895});   // on the last day
    const p8=PUR('p8',{finalPrice:2540});                                                         // one rupee off
    const p9=PUR('p9',{billedOnPayslip:'s1'});                                                    // recorded but already on a slip
    const R=P.pbuySlipItems([p9,p8,p7,p6,p5,p4,p3,p2,p1],'e1','2026-11-30');
    s.eq('ids: by date then id (p1 20 Nov, then p2, p7 on 30 Nov)',R.ids.join(),'p1,p2,p7');
    s.eq('total 2,541 + 1,800 + 895 = 5,236',R.itemsTotal,5236);
    s.eq('skipped: p8 bad-money, p9 already-billed',R.skipped.map(x=>x.id+':'+x.why).sort().join(),'p8:bad-money,p9:already-billed');
    s.eq('no problem, not too many',R.problem+'|'+R.tooMany,'|false');
    s.eq('item shape (no grade, no status)',J(R.items[0]),'{"id":"p1","date":"2026-11-20","articleName":"Baggy Denim · Black · 30","sku":"GD016-30","qty":1,"unitPrice":2990,"listTotal":2990,"discountPct":15,"discount":449,"finalPrice":2541}');
    s.ok('an item never carries the grade or the status',R.items.every(it=>!('grade' in it)&&!('status' in it)&&!('employeeId' in it)));
    s.eq('the last day is included (p7 dated 30 Nov, period ends 30 Nov)',P.pbuySlipItems([p7],'e1','2026-11-30').ids.join(),'p7');
    s.eq('a purchase the day after the period end is not',P.pbuySlipItems([p3],'e1','2026-11-30').ids.join(),'');
    s.eq('...but is on the next period',P.pbuySlipItems([p3],'e1','2026-12-15').ids.join(),'p3');
    s.eq('id from `id` when there is no `_id`',P.pbuySlipItems([Object.assign({},p1,{_id:undefined,id:'q1'})],'e1','2026-11-30').ids.join(),'q1');
    s.eq('a document with no id is skipped, never itemised',J(P.pbuySlipItems([Object.assign({},p1,{_id:undefined})],'e1','2026-11-30').skipped),'[{"id":"","why":"no-id"}]');
    const dup=P.pbuySlipItems([p1,Object.assign({},p1)],'e1','2026-11-30');
    const why1=(arr,emp,per)=>{const r=P.pbuySlipItems(arr,emp,per).skipped;return r&&r[0]?r[0].why:'(NOT skipped)';};   // fails by name when a bad row is not skipped (it used to throw)
    s.eq('the same id twice: counted once, the second named',dup.ids.join()+'|'+dup.itemsTotal+'|'+dup.skipped.map(x=>x.why).join(),'p1|2541|duplicate');
    s.eq('a bad date is skipped (named), not guessed',why1([PUR('p1',{date:'2026-02-30'})],'e1','2026-11-30'),'bad-date');
    s.eq('a fractional price is bad money',why1([PUR('p1',{unitPrice:2990.5})],'e1','2026-11-30'),'bad-money');
    s.eq('a string final price is bad money',why1([PUR('p1',{finalPrice:'2541'})],'e1','2026-11-30'),'bad-money');
    s.eq('a wrong discount percent against the stored figures is bad money',why1([PUR('p1',{discountPct:20})],'e1','2026-11-30'),'bad-money');
    s.eq('listTotal that is not price x qty is bad money',why1([PUR('p1',{listTotal:2991,finalPrice:2542})],'e1','2026-11-30'),'bad-money');
    s.eq('qty 51 on a stored document is bad money',why1([PUR('p1',{qty:51,listTotal:152490,discount:22874,finalPrice:129616})],'e1','2026-11-30'),'bad-money');
    s.eq('bad period end -> problem, no items',J(P.pbuySlipItems([p1],'e1','2026-13-01')),'{"items":[],"itemsTotal":0,"ids":[],"skipped":[],"tooMany":false,"problem":"bad-period"}');
    s.eq('missing period end -> problem',P.pbuySlipItems([p1],'e1',undefined).problem,'bad-period');
    s.eq('empty employee -> problem',P.pbuySlipItems([p1],'','2026-11-30').problem,'bad-employee');
    s.eq('employee not a string -> problem',P.pbuySlipItems([p1],5,'2026-11-30').problem,'bad-employee');
    s.eq('purchases not an array: nothing (no throw)',P.pbuySlipItems(null,'e1','2026-11-30').itemsTotal,0);
    s.eq('junk rows are ignored',P.pbuySlipItems([null,3,'x',p1],'e1','2026-11-30').ids.join(),'p1');
    const many=n=>Array.from({length:n},(_,i)=>PUR('m'+String(i).padStart(3,'0')));
    s.eq('exactly 18 items: not too many',P.pbuySlipItems(many(18),'e1','2026-11-30').tooMany,false);
    s.eq('19 items: too many (all 19 still listed; the caller refuses)',P.pbuySlipItems(many(19),'e1','2026-11-30').tooMany+'|'+P.pbuySlipItems(many(19),'e1','2026-11-30').items.length,'true|19');
    s.eq('standalone gives the same',J(Q.pbuySlipItems([p1,p2,p7],'e1','2026-11-30')),J(P.pbuySlipItems([p1,p2,p7],'e1','2026-11-30')));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('pbuySlipCredits and pbuyTooMany');
  try{
    const c1=PUR('c1',{status:'void',creditOpen:true,creditAmount:2541,voidedAt:1000});
    const c2=PUR('c2',{status:'void',creditOpen:false,creditAmount:2541,voidedAt:900});
    const c3=PUR('c3',{status:'void',creditOpen:true,creditAmount:0,finalPrice:0,voidedAt:800});
    const c4=PUR('c4',{status:'void',creditOpen:true,creditAmount:2541,employeeId:'e2'});
    const c5=PUR('c5',{status:'void',creditOpen:true,creditAmount:100,finalPrice:99});
    const c6=PUR('c6',{status:'billed',creditOpen:true,creditAmount:2541});
    const c7=PUR('c7',{status:'void',creditOpen:true,creditAmount:300,finalPrice:300,voidedAt:500});
    const R=P.pbuySlipCredits([c1,c2,c3,c4,c5,c6,c7],'e1');
    s.eq('credits: c7 (voided first) then c1',R.ids.join(),'c7,c1');
    s.eq('total 300 + 2,541 = 2,841',R.total,2841);
    s.eq('skipped: only c5 (credit differs from the price) bad-money; c3 is a FREE purchase\'s zero credit (finalPrice 0): inert, neither listed nor skipped',R.skipped.map(x=>x.id+':'+x.why).sort().join(),'c5:bad-money');
    s.eq('c3 (the free purchase\'s zero credit) is not listed either',R.ids.indexOf('c3'),-1);
    s.eq('but a credit of 0 on a purchase that DID cost something is still bad-money (never guessed)',P.pbuySlipCredits([PUR('c9',{status:'void',creditOpen:true,creditAmount:0,finalPrice:2541})],'e1').skipped.map(x=>x.why).join(),'bad-money');
    s.eq('shape',J(R.credits[1]),'{"id":"c1","amount":2541,"articleName":"Baggy Denim · Black · 30"}');
    s.eq('a credit already applied (creditOpen false) is not offered',R.ids.indexOf('c2'),-1);
    s.eq('another person\'s credit is not offered',R.ids.indexOf('c4'),-1);
    s.eq('a non-void purchase is never a credit',R.ids.indexOf('c6'),-1);
    s.eq('creditOpen "true" (a string) is not open',P.pbuySlipCredits([PUR('c1',{status:'void',creditOpen:'true',creditAmount:5})],'e1').ids.length,0);
    s.eq('a fractional credit is skipped',P.pbuySlipCredits([PUR('c1',{status:'void',creditOpen:true,creditAmount:5.5,finalPrice:undefined})],'e1').skipped[0].why,'bad-money');
    s.eq('no employee -> problem',P.pbuySlipCredits([c1],'').problem,'bad-employee');
    s.eq('not an array -> nothing',P.pbuySlipCredits(undefined,'e1').total,0);
    s.eq('duplicate id counted once',P.pbuySlipCredits([c1,Object.assign({},c1)],'e1').total,2541);
    s.eq('a credit with no finalPrice on the document is accepted on creditAmount alone',P.pbuySlipCredits([Object.assign({},c1,{finalPrice:undefined})],'e1').total,2541);
    s.eq('tooMany: 18 + 0 is fine',P.pbuyTooMany(new Array(18),[]),false);
    s.eq('tooMany: 9 + 10 is over (they share the transaction budget)',P.pbuyTooMany(new Array(9),new Array(10)),true);
    s.eq('tooMany: 9 + 9 is exactly the cap, fine',P.pbuyTooMany(new Array(9),new Array(9)),false);
    s.eq('tooMany: 19 + 0',P.pbuyTooMany(new Array(19),[]),true);
    s.eq('tooMany: bad input is zero',P.pbuyTooMany(null,undefined),false);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('F2: pbuyCapLines picks the OLDEST lines for one payslip (credits first); the rest wait; nothing is lost or billed twice');
  try{
    const mk=(n,pre,d0)=>Array.from({length:n},(_,i)=>({id:pre+String(i).padStart(3,'0'),date:d0,finalPrice:100+i}));
    const cr=n=>Array.from({length:n},(_,i)=>({id:'c'+String(i).padStart(3,'0'),amount:50+i}));
    const A=P.pbuyCapLines(mk(18,'p','2026-11-01'),[]);
    s.eq('18 items: all taken, none wait',[A.items.length,A.waitingItems,A.waiting].join(),'18,0,0');
    const B=P.pbuyCapLines(mk(19,'p','2026-11-01'),[]);
    s.eq('19 items: the oldest 18 are taken, 1 waits',[B.items.length,B.waitingItems,B.ids[0],B.ids[17]].join(),'18,1,p000,p017');
    s.eq('the one that waits is the NEWEST (p018), so it is on a later payslip',B.ids.indexOf('p018'),-1);
    s.eq('its total is the sum of the 18 taken (100..117: 18 x 108.5 = 1,953)',B.itemsTotal,1953);
    const C40=P.pbuyCapLines(mk(40,'p','2026-11-01'),[]);
    s.eq('40 items: 18 taken, 22 wait',[C40.items.length,C40.waitingItems].join(),'18,22');
    const D=P.pbuyCapLines(mk(15,'p','2026-11-01'),cr(10));
    s.eq('10 credits + 15 items: all 10 credits first, then 8 items, 7 items wait',[D.credits.length,D.items.length,D.waitingItems,D.waitingCredits].join(),'10,8,7,0');
    s.eq('and the total never exceeds the cap',D.items.length+D.credits.length,18);
    const E=P.pbuyCapLines(mk(5,'p','2026-11-01'),cr(20));
    s.eq('20 credits + 5 items: 18 credits, no items; 2 credits and 5 items wait',[E.credits.length,E.items.length,E.waitingCredits,E.waitingItems].join(),'18,0,2,5');
    s.eq('the credits taken are the oldest (c000..c017), the two that wait are c018 and c019',E.creditIds.join(',')+'|'+cr(20).slice(18).map(x=>x.id).join(','),'c000,c001,c002,c003,c004,c005,c006,c007,c008,c009,c010,c011,c012,c013,c014,c015,c016,c017|c018,c019');
    s.eq('credit total = 50..67: 18 x 58.5 = 1,053',E.creditsTotal,1053);
    // nothing lost, nothing twice: taken + waiting = all, and the taken ids are unique
    const all=mk(40,'p','2026-11-01'),allc=cr(7);
    const F=P.pbuyCapLines(all,allc);
    s.eq('taken + waiting = every line (47)',F.items.length+F.credits.length+F.waiting,47);
    s.eq('no id twice in what is taken',new Set(F.ids.concat(F.creditIds)).size,F.ids.length+F.creditIds.length);
    s.eq('a max argument is honoured (5)',J(P.pbuyCapLines(mk(8,'p','2026-11-01'),cr(2),5).waiting),'5');
    s.eq('a bad max falls back to the module cap (18)',P.pbuyCapLines(mk(19,'p','2026-11-01'),[],0).items.length+','+P.pbuyCapLines(mk(19,'p','2026-11-01'),[],'x').items.length,'18,18');
    s.eq('not arrays: nothing, no throw',J(P.pbuyCapLines(null,undefined)),J({items:[],credits:[],itemsTotal:0,creditsTotal:0,ids:[],creditIds:[],waitingItems:0,waitingCredits:0,waiting:0}));
    const fz=mk(19,'p','2026-11-01');fz.forEach(Object.freeze);Object.freeze(fz);const fc=cr(2);fc.forEach(Object.freeze);Object.freeze(fc);
    s.eq('frozen inputs: nothing is modified (a write would throw in strict mode)',P.pbuyCapLines(fz,fc).waiting,3);   // 19 items + 2 credits = 21 lines, cap 18: 3 wait
    // the sentence
    s.eq('words: nothing waits -> empty',P.pbuyWaitingText(0,0),'');
    s.eq('words: 1 purchase',P.pbuyWaitingText(1,0),'1 more purchase waits for the next payslip (one payslip bills at most 18 lines).');
    s.eq('words: 22 purchases and 1 credit',P.pbuyWaitingText(22,1),'22 more purchases wait and 1 more credit waits for the next payslip (one payslip bills at most 18 lines).');
    s.eq('words: junk is nothing',P.pbuyWaitingText('x',undefined),'');
    // open lines (the Record form's warning)
    const op=[PUR('o1'),PUR('o2',{status:'billed'}),PUR('o3',{status:'void',creditOpen:true,creditAmount:5,finalPrice:5}),PUR('o4',{status:'void',creditOpen:false}),
      PUR('o5',{employeeId:'e2'}),PUR('o6',{status:'void',creditOpen:true,creditAmount:0,finalPrice:0})];
    s.eq('open lines of e1: o1 (recorded) + o3 (an open credit); not billed, applied, another person\'s, nor a free purchase\'s zero credit',P.pbuyOpenLines(op,'e1'),2);
    s.eq('open lines: bad input is 0',P.pbuyOpenLines(null,'e1')+','+P.pbuyOpenLines(op,'')+','+P.pbuyOpenLines(op,5),'0,0,0');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('F1: a FREE purchase (a 100 % grade, finalPrice 0) can be itemised');
  try{
    const free=PUR('f1',{unitPrice:1000,qty:2,listTotal:2000,discountPct:100,discount:2000,finalPrice:0});
    const R=P.pbuySlipItems([free],'e1','2026-11-30');
    s.eq('itemised, 0 rupees, nothing skipped',[R.items.length,R.itemsTotal,R.skipped.length,R.ids.join()].join(),'1,0,0,f1');
    s.eq('pbuyLine(1000,2,100) = list 2,000, discount 2,000, pays 0',J(P.pbuyLine(1000,2,100)),J({listTotal:2000,discount:2000,finalPrice:0}));
    s.eq('due with a free item and nothing else is 0',J(P.pbuyPurchasesDue(0,0,0,0)),'{"due":0,"creditsOffset":0,"refund":0,"ok":true}');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('pbuyPurchasesDue: credits first reduce the due; the rest is refunded');
  try{
    const D=(a,b,c,d)=>J(P.pbuyPurchasesDue(a,b,c,d));
    s.eq('items 5,236 only',D(5236,0,0,0),'{"due":5236,"creditsOffset":0,"refund":0,"ok":true}');
    s.eq('items 5,236 + carried 400',D(5236,400,0,0),'{"due":5636,"creditsOffset":0,"refund":0,"ok":true}');
    s.eq('items 5,236 + flat 300',D(5236,0,0,300),'{"due":5536,"creditsOffset":0,"refund":0,"ok":true}');
    s.eq('items 1,000, credits 2,841: due 0, offset 1,000, refund 1,841',D(1000,0,2841,0),'{"due":0,"creditsOffset":1000,"refund":1841,"ok":true}');
    s.eq('no purchases, credit 500: all refunded',D(0,0,500,0),'{"due":0,"creditsOffset":0,"refund":500,"ok":true}');
    s.eq('carry 200 only, credit 500: offset 200, refund 300',D(0,200,500,0),'{"due":0,"creditsOffset":200,"refund":300,"ok":true}');
    s.eq('credit exactly equals the gross',D(1000,0,1000,0),'{"due":0,"creditsOffset":1000,"refund":0,"ok":true}');
    s.eq('credit below the gross: all offset, nothing refunded',D(3000,500,1200,300),'{"due":2600,"creditsOffset":1200,"refund":0,"ok":true}');
    s.eq('everything zero',D(0,0,0,0),'{"due":0,"creditsOffset":0,"refund":0,"ok":true}');
    s.eq('a fraction is cut down and flagged (10.5 -> 10, ok false)',D(10.5,0,0,0),'{"due":10,"creditsOffset":0,"refund":0,"ok":false}');
    s.eq('a negative figure counts as 0 and is flagged',D(-5,0,0,0),'{"due":0,"creditsOffset":0,"refund":0,"ok":false}');
    s.eq('a string counts as 0 and is flagged',D('1000',0,0,0),'{"due":0,"creditsOffset":0,"refund":0,"ok":false}');
    s.eq('NaN counts as 0 and is flagged',D(NaN,0,0,0),'{"due":0,"creditsOffset":0,"refund":0,"ok":false}');
    s.eq('missing arguments: all 0, flagged',D(),'{"due":0,"creditsOffset":0,"refund":0,"ok":false}');
    s.eq('undefined flat is flagged (the caller passes 0)',D(100,0,0,undefined),'{"due":100,"creditsOffset":0,"refund":0,"ok":false}');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 8. ERP LISTS ═════════════════════════
  s.section('pbuyErpLists: to do, overdue (> 48 h), and stock to put back');
  try{
    const e1=PUR('e1',{createdAt:NOW-1*H,erpStockDone:false});
    const e2=PUR('e2',{createdAt:NOW-49*H,erpStockDone:false});
    const e3=PUR('e3',{status:'billed',createdAt:NOW-48*H,erpStockDone:false});
    const e4=PUR('e4',{createdAt:NOW-60*H,erpStockDone:true});
    const e5=PUR('e5',{status:'void',createdAt:NOW-60*H,erpStockDone:false});
    const e6=PUR('e6',{status:'void',createdAt:NOW-60*H,erpStockDone:true});
    const e7=PUR('e7',{status:'void',createdAt:NOW-60*H,erpStockDone:true,erpReturnDone:true});
    const e8=PUR('e8',{createdAt:undefined,erpStockDone:false});
    const e9=PUR('e9',{createdAt:NOW-2*H,erpStockDone:undefined});
    const R=P.pbuyErpLists([e1,e2,e3,e4,e5,e6,e7,e8,e9],NOW);
    const ids=a=>a.map(x=>x._id).join();
    s.eq('todo oldest first (no time first): e8, e2, e3, e9, e1',ids(R.todo),'e8,e2,e3,e9,e1');
    s.eq('overdue: e8 (no entry time), e2 (49 h); e3 at exactly 48 h is not',ids(R.overdue),'e8,e2');
    s.eq('returns: only the voided one whose stock was deducted and not put back: e6',ids(R.returns),'e6');
    s.eq('confirmed e4 is not to do',ids(R.todo).indexOf('e4'),-1);
    s.eq('a voided purchase never in todo (e5)',ids(R.todo).indexOf('e5'),-1);
    s.eq('no problem',R.problem,'');
    s.eq('a billed purchase still needs the ERP deduction (e3 in todo)',ids(R.todo).indexOf('e3')>=0,true);
    const bad=P.pbuyErpLists([e1,e2],NaN);
    s.eq('no usable now: todo kept, overdue empty, problem named',ids(bad.todo)+'|'+bad.overdue.length+'|'+bad.problem,'e2,e1|0|bad-now');
    s.eq('not an array: all empty',J(P.pbuyErpLists(null,NOW)),'{"todo":[],"overdue":[],"returns":[],"problem":""}');
    s.eq('a Firestore-style createdAt object is read',ids(P.pbuyErpLists([PUR('t1',{createdAt:{toMillis:()=>NOW-50*H}})],NOW).overdue),'t1');
    s.eq('junk rows ignored',P.pbuyErpLists([null,4,'x',e1],NOW).todo.length,1);
    s.eq('standalone gives the same',J(Q.pbuyErpLists([e1,e2,e3],NOW)),J(P.pbuyErpLists([e1,e2,e3],NOW)));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 9. THE RECORD FORM ═════════════════════════
  s.section('pbuyRecordProblems: the refusal codes');
  try{
    const RP=(x,ctx)=>codes(P.pbuyRecordProblems(INPUT(x),ctx===undefined?{nowMs:NOW}:ctx));
    s.eq('a good input has no problem',RP(),'');
    s.eq('employee unread (undefined)',RP({employee:undefined}),'unread');
    s.eq('employee unread names what',J(P.pbuyRecordProblems(INPUT({employee:undefined}),{nowMs:NOW})[0].what),'"employee"');
    s.eq('employee read but not there (null)',RP({employee:null}),'no-employee');
    s.eq('employee id empty',RP({employeeId:''}),'no-employee');
    s.eq('employee id with a slash',RP({employeeId:'a/b'}),'no-employee');
    s.eq('employee id not a string',RP({employeeId:7}),'no-employee');
    s.eq('employee an array',RP({employee:[]}),'no-employee');
    s.eq('inactive',RP({employee:Object.assign({},EMPL,{active:false})}),'inactive');
    s.eq('active as the string "true" is not active',RP({employee:Object.assign({},EMPL,{active:'true'})}),'inactive');
    s.eq('active missing is not active',RP({employee:{name:'Employee A',grade:'P2'}}),'inactive');
    s.eq('no grade (empty)',RP({employee:Object.assign({},EMPL,{grade:''})}),'no-grade');
    s.eq('grade P6',RP({employee:Object.assign({},EMPL,{grade:'P6'})}),'no-grade');
    s.eq('grade missing',RP({employee:{name:'Employee A',active:true}}),'no-grade');
    s.eq('ladder unread (undefined)',RP({ladder:undefined}),'unread');
    s.eq('ladder unread names what',P.pbuyRecordProblems(INPUT({ladder:undefined}),{nowMs:NOW})[0].what,'ladder');
    s.eq('ladder read but not there (null)',RP({ladder:null}),'no-discount');
    s.eq('ladder missing P5',RP({ladder:{P1:10,P2:15,P3:20,P4:25}}),'no-discount');
    s.eq('ladder with a string percent',RP({ladder:{P1:10,P2:'15',P3:20,P4:25,P5:25}}),'no-discount');
    s.eq('product unread (undefined)',RP({product:undefined}),'unread');
    s.eq('product unread names what',P.pbuyRecordProblems(INPUT({product:undefined}),{nowMs:NOW})[0].what,'product');
    s.eq('product read but not there (null)',RP({product:null}),'no-product');
    s.eq('variant id with letters',RP({variantId:'12x'}),'no-product');
    s.eq('variant id a number',RP({variantId:12345}),'no-product');
    s.eq('variant id empty',RP({variantId:''}),'no-product');
    s.eq('variant id 25 digits',RP({variantId:'1'.repeat(25)}),'no-product');
    s.eq('variant id 24 digits is fine',RP({variantId:'1'.repeat(24)}),'');
    s.eq('price 0 (no selling price)',RP({product:Object.assign({},PROD,{price:0})}),'no-product');
    s.eq('price a string',RP({product:Object.assign({},PROD,{price:'2990'})}),'no-product');
    s.eq('price missing',RP({product:{sku:'x'}}),'no-product');
    s.eq('price NaN',RP({product:Object.assign({},PROD,{price:NaN})}),'no-product');
    s.eq('price 2990.5 (not whole)',RP({product:Object.assign({},PROD,{price:2990.5})}),'price-not-whole');
    s.eq('price 2999.0 is a whole price',RP({product:Object.assign({},PROD,{price:2999.0})}),'');
    s.eq('qty 0',RP({qty:0}),'bad-qty');
    s.eq('qty 51',RP({qty:51}),'bad-qty');
    s.eq('qty 50 fine',RP({qty:50}),'');
    s.eq('qty 1.5',RP({qty:1.5}),'bad-qty');
    s.eq('qty "2"',RP({qty:'2'}),'bad-qty');
    s.eq('qty missing',RP({qty:undefined}),'bad-qty');
    s.eq('date tomorrow',RP({date:'2026-12-08'}),'bad-date');
    s.eq('date 7 days back is fine (30 Nov)',RP({date:'2026-11-30'}),'');
    s.eq('date 8 days back (29 Nov)',RP({date:'2026-11-29'}),'bad-date');
    s.eq('date today fine',RP({date:'2026-12-07'}),'');
    s.eq('date impossible (30 Feb)',RP({date:'2026-02-30'}),'bad-date');
    s.eq('date empty',RP({date:''}),'bad-date');
    s.eq('date missing',RP({date:undefined}),'bad-date');
    s.eq('date a number',RP({date:20261207}),'bad-date');
    s.eq('no ctx: the date cannot be judged -> refused',RP({},null),'bad-date');
    s.eq('ctx without a time -> refused',RP({},{}),'bad-date');
    s.eq('ctx with a NaN time -> refused',RP({},{nowMs:NaN}),'bad-date');
    // PKT midnight edge: at 19:00 UTC the Pakistan day has turned
    const T2=Date.UTC(2026,11,7,19,0);
    s.eq('after Pakistan midnight (19:00 UTC) tomorrow-in-UTC is today: 8 Dec is fine',RP({date:'2026-12-08'},{nowMs:T2}),'');
    s.eq('...and 1 Dec (7 days back) fine',RP({date:'2026-12-01'},{nowMs:T2}),'');
    s.eq('...and 30 Nov is now 8 days back',RP({date:'2026-11-30'},{nowMs:T2}),'bad-date');
    s.eq('note 200 chars fine',RP({note:'x'.repeat(200)}),'');
    s.eq('note 201 chars',RP({note:'x'.repeat(201)}),'bad-note');
    s.eq('note a number',RP({note:5}),'bad-note');
    s.eq('note null / undefined is fine',RP({note:null})+RP({note:undefined}),'');
    s.eq('several problems at once, in order',RP({employee:Object.assign({},EMPL,{active:false}),product:null,qty:0,date:'2030-01-01'}),'inactive,no-product,bad-qty,bad-date');
    s.eq('everything unread: three unread entries',RP({employee:undefined,ladder:undefined,product:undefined}),'unread,unread,unread');
    s.eq('a grade problem does not also claim no-discount',RP({employee:Object.assign({},EMPL,{grade:''}),ladder:null}),'no-grade');
    s.eq('no input at all: three unread, no quantity, no date',codes(P.pbuyRecordProblems(undefined,{nowMs:NOW})),'unread,unread,unread,bad-qty,bad-date');
    s.ok('no input at all is refused, never accepted',P.pbuyRecordProblems(undefined,{nowMs:NOW}).length>0&&P.pbuyRecordProblems(null,{nowMs:NOW}).length>0&&P.pbuyRecordProblems({},{nowMs:NOW}).length>0);
    s.ok('every problem has a code and readable text',P.pbuyRecordProblems(INPUT({qty:0,date:'x',employee:null,product:null}),{nowMs:NOW}).every(p=>typeof p.code==='string'&&p.code&&typeof p.text==='string'&&p.text.length>8));
    s.eq('standalone gives the same refusals',codes(Q.pbuyRecordProblems(INPUT({qty:0,date:'x'}),{nowMs:NOW})),codes(P.pbuyRecordProblems(INPUT({qty:0,date:'x'}),{nowMs:NOW})));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('pbuyBuildRecord: the stored document');
  try{
    const stockOk={available:12,warn:'',day:'2026-12-07',ageH:3};
    const IN=(x)=>INPUT(Object.assign({enteredBy:'umair',enteredByName:'Umair',stock:stockOk},x||{}));
    const doc=P.pbuyBuildRecord(IN(),{nowMs:NOW});
    s.eq('exactly the create fields',J(Object.keys(doc).sort()),J(P.PBUY_CREATE_FIELDS.slice().sort()));
    s.eq('the document, figure by figure (2,990 x 1 at 15%: 449 off, pay 2,541)',J({a:doc.listTotal,b:doc.discount,c:doc.finalPrice,d:doc.discountPct,e:doc.unitPrice}),'{"a":2990,"b":449,"c":2541,"d":15,"e":2990}');
    s.eq('copies of the directory and product',[doc.employeeId,doc.employeeName,doc.grade,doc.variantId,doc.sku,doc.productTitle,doc.color,doc.size,doc.articleName].join('|'),'e1|Employee A|P2|12345|GD016-30|Baggy Denim|Black|30|Baggy Denim · Black · 30');
    s.eq('lifecycle fields at birth',J([doc.status,doc.billedOnPayslip,doc.billedAt,doc.erpStockDone]),'["recorded","",null,false]');
    s.eq('who, when, which day',[doc.enteredBy,doc.enteredByName,doc.createdAt===NOW,doc.date,doc.qty].join('|'),'umair|Umair|true|2026-12-07|1');
    s.eq('the stock the recorder saw',[doc.stockAtEntry,doc.snapshotDay,doc.stockWarn,doc.note].join('|'),'12|2026-12-07||');
    const d3=P.pbuyBuildRecord(IN({qty:3}),{nowMs:NOW});
    s.eq('qty 3: list 8,970, discount 1,346, pay 7,624',J([d3.listTotal,d3.discount,d3.finalPrice]),'[8970,1346,7624]');
    const dn=P.pbuyBuildRecord(IN({stock:{available:-2,warn:'negative',day:'2026-12-07'}}),{nowMs:NOW});
    s.eq('a negative stock is stored as seen',[dn.stockAtEntry,dn.stockWarn].join('|'),'-2|negative');
    const du=P.pbuyBuildRecord(IN({stock:undefined}),{nowMs:NOW});
    s.eq('no stock result: unknown (null), warn unread, no day — never 0',[du.stockAtEntry,du.snapshotDay,du.stockWarn].join('|'),'|' + '|unread');
    s.eq('stock unknown is null (not 0)',du.stockAtEntry,null);
    s.eq('a stock warn outside the list is stored as unread',P.pbuyBuildRecord(IN({stock:{available:5,warn:'weird',day:''}}),{nowMs:NOW}).stockWarn,'unread');
    s.eq('a bad snapshot day is stored empty',P.pbuyBuildRecord(IN({stock:{available:5,warn:'',day:'tomorrow'}}),{nowMs:NOW}).snapshotDay,'');
    s.eq('the name is cut to 60',P.pbuyBuildRecord(IN({enteredByName:'x'.repeat(90)}),{nowMs:NOW}).enteredByName.length,60);
    s.eq('a note is kept',P.pbuyBuildRecord(IN({note:'for a gift'}),{nowMs:NOW}).note,'for a gift');
    s.eq('a problem -> null (qty 0)',P.pbuyBuildRecord(IN({qty:0}),{nowMs:NOW}),null);
    s.eq('inactive -> null',P.pbuyBuildRecord(IN({employee:Object.assign({},EMPL,{active:false})}),{nowMs:NOW}),null);
    s.eq('no ctx -> null',P.pbuyBuildRecord(IN(),undefined),null);
    s.eq('a fractional price -> null',P.pbuyBuildRecord(IN({product:Object.assign({},PROD,{price:2990.5})}),{nowMs:NOW}),null);
    s.eq('enteredBy missing -> null',P.pbuyBuildRecord(IN({enteredBy:undefined}),{nowMs:NOW}),null);
    s.eq('enteredBy with an @ -> null (a username, never an email)',P.pbuyBuildRecord(IN({enteredBy:'umair@groovy.op'}),{nowMs:NOW}),null);
    s.ok('the record the code builds passes the independent mirror of the rules',mirrorCreate(doc,{fields:P.PBUY_CREATE_FIELDS,sd:EMPL,pr:PROD,ld:LADDER,today:'2026-12-07',floor8:'2026-11-29',now:NOW,user:'umair'}).length===0);
    // the mirror is sensitive: each mutated record is refused by it (so the mirror really judges the core's output)
    const MUT=[['discount +1',d=>{d.discount+=1;}],['discount -1',d=>{d.discount-=1;}],['final +1',d=>{d.finalPrice+=1;}],['list +1',d=>{d.listTotal+=1;}],['unitPrice +1',d=>{d.unitPrice+=1;}],
      ['qty 0',d=>{d.qty=0;}],['qty 51',d=>{d.qty=51;}],['pct for another grade',d=>{d.discountPct=20;}],['grade differs',d=>{d.grade='P3';}],['name differs',d=>{d.employeeName='X';}],
      ['sku differs',d=>{d.sku='Z';}],['date tomorrow',d=>{d.date='2026-12-08';}],['date 9 days back',d=>{d.date='2026-11-28';}],['createdAt skew 10 min',d=>{d.createdAt-=600000;}],
      ['someone else enteredBy',d=>{d.enteredBy='afnan';}],['status billed',d=>{d.status='billed';}],['erp done at birth',d=>{d.erpStockDone=true;}],['billedAt set',d=>{d.billedAt=5;}],
      ['extra key',d=>{d.extra=1;}],['missing key',d=>{delete d.note;}],['stockWarn junk',d=>{d.stockWarn='x';}],['stockAtEntry string',d=>{d.stockAtEntry='12';}]];
    MUT.forEach(m=>{const d=JSON.parse(J(doc));m[1](d);s.ok('mirror refuses a mutated record: '+m[0],mirrorCreate(d,{fields:P.PBUY_CREATE_FIELDS,sd:EMPL,pr:PROD,ld:LADDER,today:'2026-12-07',floor8:'2026-11-29',now:NOW,user:'umair'}).length>0);});
    s.eq('standalone builds the same record',J(Q.pbuyBuildRecord(IN(),{nowMs:NOW})),J(doc));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 10. FUZZ / PROPERTY RUNS ═════════════════════════
  s.section('fuzz: the money of 20,000 random lines');
  try{
    const r=rng(2026);let bad=0,first='';
    const note=(m)=>{bad++;if(!first)first=m;};
    for(let k=0;k<20000;k++){
      const u=RI(r,1,r()<0.7?20000:3000000),q=RI(r,1,50),p=RI(r,0,100);
      const a=P.pbuyLine(u,q,p),b=CX.ppolDiscountPrice(u*q,p);
      if(!a){note('null '+[u,q,p]);continue;}
      if(a.listTotal!==u*q)note('list '+[u,q,p]);
      if(a.finalPrice!==a.listTotal-a.discount)note('final '+[u,q,p]);
      if(a.discount<0||a.discount>a.listTotal)note('range '+[u,q,p]);
      if(!Number.isInteger(a.discount)||!Number.isInteger(a.finalPrice))note('int '+[u,q,p]);
      if(!b||b.discount!==a.discount||b.final!==a.finalPrice)note('ppol '+[u,q,p]);
      if(p<100){const a2=P.pbuyLine(u,q,p+1);if(a2.discount<a.discount)note('monotone pct '+[u,q,p]);}
      if(q<50){const a3=P.pbuyLine(u,q+1,p);if(a3.discount<a.discount||a3.finalPrice<a.finalPrice)note('monotone qty '+[u,q,p]);}
      if(p===0&&a.discount!==0)note('0%');
      if(p===100&&a.finalPrice!==0)note('100%');
      // the discount is within half a rupee of the exact figure (the one rounding)
      if(Math.abs(a.discount-a.listTotal*p/100)>0.5+1e-9)note('half rupee '+[u,q,p]);
    }
    s.eq('no property broken in 20,000 lines',bad,0);
    s.eq('first broken case',first,'');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('fuzz: record -> the rules mirror, 5,000 random valid records (and 5,000 mutated ones refused)');
  try{
    const r=rng(515);let okBad=0,mutBad=0,nullBuilds=0,first='';
    const grades=['P1','P2','P3','P4','P5'];
    for(let k=0;k<5000;k++){
      const lad={};grades.forEach(g=>{lad[g]=RI(r,0,100);});
      const grade=grades[RI(r,0,4)];
      const emp={name:'Employee '+RI(r,1,99),active:true,grade};
      const prod={sku:'S'+RI(r,1,9999),product_title:'T'+RI(r,1,99),color:r()<0.2?'':'C'+RI(r,1,9),size:r()<0.2?'':String(RI(r,26,40)),price:RI(r,1,r()<0.5?5000:400000),status:'active'};
      const now=Date.UTC(2026,RI(r,0,11),RI(r,1,28),RI(r,0,23),RI(r,0,59));
      const sd=P.pbuySnapDay(now);
      const date=P.pbuyAddDays(sd.today,-RI(r,0,7));
      const input={employeeId:'e'+RI(r,1,500),employee:emp,ladder:lad,variantId:String(RI(r,1,1e9)),product:prod,qty:RI(r,1,50),date,note:r()<0.3?'n'+k:'',
        enteredBy:'umair',enteredByName:'Umair',stock:{available:RI(r,-3,40),warn:'',day:sd.today}};
      const doc=P.pbuyBuildRecord(input,{nowMs:now});
      if(!doc){nullBuilds++;if(!first)first='null build '+J(input);continue;}
      const w={fields:P.PBUY_CREATE_FIELDS,sd:emp,pr:prod,ld:lad,today:sd.today,floor8:P.pbuyAddDays(sd.today,-8),now,user:'umair'};
      const f=mirrorCreate(doc,w);
      if(f.length){okBad++;if(!first)first=f.join()+' '+J(doc);}
      // one random mutation of a money / identity field must be refused
      const fieldsToBump=['discount','finalPrice','listTotal','unitPrice','discountPct','qty'];
      const m=JSON.parse(J(doc));const fld=fieldsToBump[RI(r,0,5)];m[fld]+=(r()<0.5?1:-1);
      if(mirrorCreate(m,w).length===0){mutBad++;if(!first)first='mutation accepted '+fld+' '+J(doc);}
    }
    s.eq('every valid input built a record',nullBuilds,0);
    s.eq('every built record passed the mirror of the rules',okBad,0);
    s.eq('every one-rupee mutation was refused by the mirror',mutBad,0);
    s.eq('first failure',first,'');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('fuzz: slips — billing walks over random purchase worlds (no double billing, nothing lost)');
  try{
    const r=rng(9001);let bad=0,first='';
    const note=(m)=>{bad++;if(!first)first=m;};
    for(let w=0;w<5000;w++){
      const emps=['e1','e2','e3'];
      const n=RI(r,0,25);
      const docs=[];
      for(let i=0;i<n;i++){
        const u=RI(r,1,9000),q=RI(r,1,6),pct=RI(r,0,100),line=P.pbuyLine(u,q,pct);
        const day=P.pbuyAddDays('2026-10-01',RI(r,0,75));
        const st=r()<0.75?'recorded':(r()<0.5?'billed':'void');
        const d={_id:'p'+String(i).padStart(3,'0'),employeeId:emps[RI(r,0,2)],status:st,date:day,articleName:'A'+i,sku:'S'+i,qty:q,unitPrice:u,listTotal:line.listTotal,
          discountPct:pct,discount:line.discount,finalPrice:line.finalPrice,billedOnPayslip:st==='billed'?'old':''};
        if(st==='void'&&r()<0.5&&line.finalPrice>0){d.creditOpen=true;d.creditAmount=line.finalPrice;}
        docs.push(d);
      }
      // three period ends in order; bill each slip's items before the next period is judged (as mark paid does)
      const ends=[P.pbuyAddDays('2026-10-15',RI(r,0,15)),P.pbuyAddDays('2026-11-15',RI(r,0,10)),P.pbuyAddDays('2026-12-01',RI(r,0,20))];
      const live=docs.map(d=>Object.assign({},d));
      const billedBefore=new Set(live.filter(d=>d.status==='billed').map(d=>d._id));
      const seenIds=new Set();
      let paid=0;
      ends.forEach((end,pi)=>{
        const sh=live.slice().sort(()=>r()-0.5);                                  // list order never matters
        const R=P.pbuySlipItems(sh,'e1',end);
        if(R.problem)note('problem '+R.problem);
        const sum=R.items.reduce((a,x)=>a+x.finalPrice,0);
        if(sum!==R.itemsTotal)note('total '+pi);
        if(R.ids.length!==new Set(R.ids).size)note('dup ids '+pi);
        R.items.forEach(it=>{
          if(it.date>end)note('after end '+it.id);
          if(seenIds.has(it.id))note('billed twice '+it.id);
          seenIds.add(it.id);
          const src=live.find(d=>d._id===it.id);
          if(!src||src.status!=='recorded'||src.employeeId!=='e1')note('wrong doc '+it.id);
          if(billedBefore.has(it.id))note('was billed before '+it.id);
        });
        const ordered=R.items.every((it,i)=>i===0||R.items[i-1].date<it.date||(R.items[i-1].date===it.date&&R.items[i-1].id<it.id));
        if(!ordered)note('order '+pi);
        if(J(P.pbuySlipItems(live,'e1',end).ids)!==J(R.ids))note('order-dependent '+pi);
        paid+=R.itemsTotal;
        R.ids.forEach(id=>{const d=live.find(x=>x._id===id);d.status='billed';d.billedOnPayslip='slip'+pi;});   // mark paid
        // after billing, the same period gives nothing more
        if(P.pbuySlipItems(live,'e1',end).ids.length!==0)note('still itemised after billing '+pi);
      });
      // nothing lost: every originally-recorded e1 purchase dated <= the last end was itemised exactly once
      const expect=docs.filter(d=>d.employeeId==='e1'&&d.status==='recorded'&&d.date<=ends[2]).map(d=>d._id).sort().join();
      if(expect!==[...seenIds].sort().join())note('lost or extra: '+expect+' vs '+[...seenIds].sort().join());
      const expTotal=docs.filter(d=>d.employeeId==='e1'&&d.status==='recorded'&&d.date<=ends[2]).reduce((a,d)=>a+d.finalPrice,0);
      if(expTotal!==paid)note('total mismatch');
      // credits: only e1's open ones; applying them removes them
      const C=P.pbuySlipCredits(docs,'e1');
      const wantC=docs.filter(d=>d.employeeId==='e1'&&d.status==='void'&&d.creditOpen===true);
      if(C.ids.length!==wantC.length||C.total!==wantC.reduce((a,d)=>a+d.creditAmount,0))note('credits');
      const applied=docs.map(d=>Object.assign({},d,d.creditOpen===true?{creditOpen:false}:{}));
      if(P.pbuySlipCredits(applied,'e1').ids.length!==0)note('credit twice');
    }
    s.eq('no invariant broken in 5,000 worlds',bad,0);
    s.eq('first broken case',first,'');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('fuzz: pbuyPurchasesDue (20,000 random figures)');
  try{
    const r=rng(31337);let bad=0,first='';
    const note=(m)=>{bad++;if(!first)first=m;};
    for(let k=0;k<20000;k++){
      const big=r()<0.2?1e7:5000;
      const a=RI(r,0,big),b=RI(r,0,r()<0.5?0:big),c=RI(r,0,r()<0.4?0:big),d=RI(r,0,r()<0.5?0:big);
      const R=P.pbuyPurchasesDue(a,b,c,d);
      const gross=a+b+d;
      if(!R.ok)note('ok '+[a,b,c,d]);
      if(R.due+R.creditsOffset!==gross)note('gross '+[a,b,c,d]);
      if(R.refund+R.creditsOffset!==c)note('credits '+[a,b,c,d]);
      if(R.creditsOffset>c||R.creditsOffset>gross)note('offset '+[a,b,c,d]);
      if(R.due<0||R.refund<0||R.creditsOffset<0)note('negative '+[a,b,c,d]);
      if(R.due>0&&R.refund>0)note('both due and refund '+[a,b,c,d]);
      if(R.due===0&&gross>0&&c<gross)note('zero due with credit below gross '+[a,b,c,d]);
      const more=P.pbuyPurchasesDue(a+1,b,c,d);if(more.due<R.due)note('monotone '+[a,b,c,d]);
      const moreC=P.pbuyPurchasesDue(a,b,c+1,d);if(moreC.due>R.due)note('credit raises due '+[a,b,c,d]);
    }
    s.eq('no property broken',bad,0);
    s.eq('first broken case',first,'');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('fuzz: stock warnings, search and ERP lists');
  try{
    const r=rng(424242);let bad=0,first='';
    const note=(m)=>{bad++;if(!first)first=m;};
    for(let k=0;k<10000;k++){
      const av=r()<0.15?0:RI(r,-5,60),age=r()*60*H,sn={date:'2026-12-07',snapshot_at:{toMillis:()=>NOW-age},items:{'1':{available:av}}};
      const R=P.pbuyStock(sn,'1',NOW);
      if(R.available!==av)note('available '+av);
      const exp=av<0?'negative':av===0?'zero':age>26*H?'stale':'';
      if(R.warn!==exp)note('warn '+[av,age/H,R.warn,exp]);
      if(R.available===null&&R.warn==='')note('unknown shown clean');
      if(P.pbuyStock(sn,'2',NOW).available!==null)note('absent item has units');
    }
    s.eq('stock warnings follow the rule in 10,000 snapshots',bad,0);
    // search: results are a subset, active, priced, and order is permutation-proof
    let sb=0;const r2=rng(55);
    for(let k=0;k<2000;k++){
      const prods=Array.from({length:RI(r2,0,12)},(_,i)=>({_id:'v'+i,sku:r2()<0.8?'GD'+RI(r2,10,19)+'-'+RI(r2,28,36):'',product_title:['Baggy Denim','Cargo Pant','Tee'][RI(r2,0,2)],
        color:['Black','Blue',''][RI(r2,0,2)],size:String(RI(r2,28,36)),price:r2()<0.8?RI(r2,1,9999):0,status:r2()<0.8?'active':'archived'}));
      const q=['gd1','black','denim 30','tee','gd12-30',''][RI(r2,0,5)];
      const res=P.pbuySearch(prods,q,{limit:50});
      if(res.some(v=>v.status!=='active'||!(v.price>0)))sb++;
      if(res.some(v=>prods.indexOf(v)<0))sb++;
      const shuf=prods.slice().sort(()=>r2()-0.5);
      if(J(P.pbuySearch(shuf,q,{limit:50}).map(v=>v._id))!==J(res.map(v=>v._id)))sb++;
      if(new Set(res.map(v=>v._id)).size!==res.length)sb++;
    }
    s.eq('search: only active priced variants, a subset, input-order proof, no repeats (2,000 catalogs)',sb,0);
    // ERP lists: partition properties
    let eb=0;const r3=rng(8080);
    for(let k=0;k<5000;k++){
      const ps=Array.from({length:RI(r3,0,15)},(_,i)=>({_id:'x'+i,status:['recorded','billed','void'][RI(r3,0,2)],erpStockDone:[true,false,undefined][RI(r3,0,2)],
        erpReturnDone:[true,false,undefined][RI(r3,0,2)],createdAt:r3()<0.1?undefined:NOW-RI(r3,0,100)*H}));
      const R=P.pbuyErpLists(ps,NOW);
      const todoIds=new Set(R.todo.map(x=>x._id)),retIds=new Set(R.returns.map(x=>x._id));
      if(R.todo.some(x=>x.status==='void'||x.erpStockDone===true))eb++;
      if(R.returns.some(x=>x.status!=='void'||x.erpStockDone!==true||x.erpReturnDone===true))eb++;
      if([...todoIds].some(i=>retIds.has(i)))eb++;
      if(R.overdue.some(x=>!todoIds.has(x._id)))eb++;
      if(R.todo.length!==ps.filter(x=>x.status!=='void'&&x.erpStockDone!==true).length)eb++;
      if(R.returns.length!==ps.filter(x=>x.status==='void'&&x.erpStockDone===true&&x.erpReturnDone!==true).length)eb++;
      const od=R.todo.filter(x=>x.createdAt===undefined||NOW-x.createdAt>48*H).length;if(od!==R.overdue.length)eb++;
    }
    s.eq('ERP lists partition correctly in 5,000 random books',eb,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 11. PURITY ═════════════════════════
  s.section('the file is pure: no clock, DOM, database or session; prefixed names; loads on its own; inputs never changed');
  try{
    const src=fs.readFileSync(SRC,'utf8');
    const code=src.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'');
    s.ok('no Date.now / new Date() / Math.random (callers pass nowMs)',!/Date\.now|new\s+Date\s*\(\s*\)|Math\.random|performance\.now/.test(code));
    s.ok('no DOM, window, document or storage',!/\bdocument\b|\bwindow\b|\blocalStorage\b|sessionStorage|innerHTML|getElementById|navigator\./.test(code));
    s.ok('no Firestore / network / session',!/\bgetDoc\b|\bgetDocs\b|setDoc|updateDoc|runTransaction|writeBatch|\bfetch\s*\(|\bsession\b|\bdb\b\s*[,)]/.test(code));
    s.ok('no prompt / confirm / alert and no logging',!/\bprompt\s*\(|\bconfirm\s*\(|\balert\s*\(|console\./.test(code));
    const tops=[...src.matchAll(/^(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)].map(m=>m[1]);
    s.ok('every top-level name is prefixed pbuy / PBUY / _pbuyc ('+tops.length+' names)',tops.every(n=>/^(pbuy|PBUY|_pbuyc)/.test(n)),tops.filter(n=>!/^(pbuy|PBUY|_pbuyc)/.test(n)).join());
    s.ok('nothing runs at load time: no top-level call',!/^(?!if\b)[A-Za-z_]\w*\(/m.test(src));
    s.ok('no import / export statements (classic script)',!/^\s*(import|export)\s/m.test(src));
    // top-level names do not collide with the Phase C files that load before it
    const others=['payroll-core.js','payroll-policy.js','payroll-individual.js','loans-policy.js','hrm.js','shared.js','fulfillment.js','shopify.js','warehouse-sales.js'];
    const mine=new Set(tops);let clash='';
    others.forEach(f=>{try{[...fs.readFileSync(path.join(__dirname,'..','js',f),'utf8').matchAll(/^(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)].forEach(m=>{if(mine.has(m[1]))clash+=f+':'+m[1]+' ';});}catch(e){}});
    s.eq('no top-level name is declared in any other file',clash,'');
    let threw='';
    try{vm.runInNewContext(src,{});}catch(e){threw=String(e);}
    s.eq('the script loads in an empty context (ppol functions are used at call time only)',threw,'');
    const c2={};vm.createContext(c2);vm.runInContext(src,c2);
    s.ok('and then works on its own, with no payroll-policy.js at all',vm.runInContext('pbuyLine(2990,1,15).finalPrice',c2)===2541&&vm.runInContext('pbuyPricing(2990,1,"P2",{P1:10,P2:15,P3:20,P4:25,P5:25}).finalPrice',c2)===2541);
    const API=['PBUY_QTY_MAX','PBUY_BACKDATE_DAYS','PBUY_SNAP_STALE_H','PBUY_ERP_OVERDUE_MS','PBUY_MAX_ITEMS_PER_SLIP','PBUY_NOTE_MAX','PBUY_NAME_MAX','PBUY_GRADES','PBUY_STOCK_WARNS','PBUY_CREATE_FIELDS',
      'pbuyLine','pbuyDiscountPct','pbuyPricing','pbuyArticleName','pbuyDayOk','pbuyAddDays','pbuySnapDay','pbuyStock','pbuySearch','pbuySlipItems','pbuySlipCredits','pbuyTooMany','pbuyCapLines','pbuyOpenLines','pbuyWaitingText','pbuyPurchasesDue','pbuyErpLists','pbuyRecordProblems','pbuyBuildRecord','pbuyBillData'];
    s.ok('the guarded module.exports exposes every public name ('+API.length+')',API.every(n=>n in P),API.filter(n=>!(n in P)).join());
    s.eq('and nothing else is exported',Object.keys(P).length,API.length);
    s.ok('every documented function is also reachable as a global in the browser shape (function declarations)',['pbuyLine','pbuyStock','pbuySearch','pbuySlipItems','pbuyPurchasesDue'].every(n=>typeof CX[n]==='function'));
    // inputs are never changed: deep-frozen inputs run through everything without a throw (strict mode)
    const fz=(o)=>{if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.freeze(o);Object.keys(o).forEach(k=>fz(o[k]));}return o;};
    let mutated='';
    try{
      const pur=fz([PUR('a'),PUR('b',{status:'void',creditOpen:true,creditAmount:2541}),PUR('c',{status:'void',erpStockDone:true})]);
      const inp=fz(INPUT({enteredBy:'umair',enteredByName:'Umair',stock:{available:3,warn:'',day:'2026-12-07'}}));
      P.pbuySlipItems(pur,'e1','2026-12-31');P.pbuySlipCredits(pur,'e1');P.pbuyErpLists(pur,NOW);
      P.pbuyRecordProblems(inp,{nowMs:NOW});P.pbuyBuildRecord(inp,{nowMs:NOW});
      P.pbuySearch(fz([{_id:'a',sku:'X',product_title:'T',price:5,status:'active'}]),'t');
      P.pbuyStock(fz({date:'2026-12-07',snapshot_at:NOW,items:{'1':{available:1}}}),'1',NOW);
    }catch(e){mutated=String(e);}
    s.eq('frozen inputs: nothing is modified (a write would throw in strict mode)',mutated,'');
    s.eq('deterministic: the same call twice gives the same answer',J(P.pbuySlipItems([PUR('a'),PUR('b',{date:'2026-11-21'})],'e1','2026-12-31')),J(P.pbuySlipItems([PUR('a'),PUR('b',{date:'2026-11-21'})],'e1','2026-12-31')));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s;
};
