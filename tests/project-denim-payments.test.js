/* Project Denim - stage 4 (Dec 2026): the Payments tab (per-parcel CPR numbers and payment state) in js/project-denim.js, over the Stage 2 harness
   (tests/project-denim-parcels.test.js exports its env and fixture) and an in-memory Firestore that counts reads and writes.
   Held: the payment facts read off the PostEx document (whole-rupee net, the return charge, receipt numbers and dates), the payment state of every parcel kind
   (remitted, on a CPR but not settled, not remitted + overdue boundary, returned, no COD, no amount, not delivered, no courier record), the flags (two receipts, parts,
   conflict, missing date, settled without a CPR), CPR groups (one group per number, a shared parcel never split or double counted, a returned parcel is negative, a group's rows add up to its
   net, date disagreement), parity of the expected net with js/ma-core.js maCprSplit over 3,000 generated parcels (ma-core is only REQUIRED here, never edited or loaded by the page),
   the tab adds NO read and NO write, a failed courier read shows no tiles and no zero, filters, hostile strings stay text, audience, source rules.
   NOT proved: the real PostEx vocabulary beyond what was read on 9 Dec 2026, that the expected net equals a real CPR PDF, real Firestore, a real screen. */
'use strict';
const fs=require('fs'),path=require('path');
const harness=require('./harness');
const {suite,ROOT}=harness;
const P=require('./project-denim-parcels.test.js');
const maCore=require('../js/ma-core.js');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC=read('js/project-denim.js');
const J=JSON.stringify;
const HOSTILE='<img src=x onerror=alert(1)>';

function fixture(){
  return P._fixture((S,h)=>{
    const {line,order,px}=h;
    const mk=(oid,num,o,po,lo)=>{line(oid,1,Object.assign({sku:'GD017-30',product_title:'Classic Straight Leg | Raw Black',color:'30'},lo||{}));order(oid,num,o||{});if(po)px(po.tn,'#'+num,po.status,po.o);};
    const D=(extra)=>Object.assign({orderDeliveryDate:'2026-11-24T15:30:00.000+0500'},extra);
    // A: delivered, the live pattern (one receipt number in cprNumber_1, upfront 0, reserve = the COD, settled)
    mk(2001,6001,{},{tn:'T6001',status:'Delivered',o:D({cod:5000,transactionFee:191.8,transactionTax:28.77,cprNumber_1:'CPR-A1',cpr1Date:'2026-12-03T10:00:00.000+0500',settle:true,settlementDate:'2026-12-03T18:00:00.000+0500',upfrontPayment:0,reservePayment:5000})});
    // B: delivered long ago, no CPR (overdue); B2: delivered in the far future (never overdue)
    mk(2002,6002,{},{tn:'T6002',status:'Delivered',o:D({cod:4000,transactionFee:200,transactionTax:30,orderDeliveryDate:'2026-01-10T10:00:00.000+0500'})});
    mk(2012,6012,{},{tn:'T6012',status:'Delivered',o:D({cod:4000,transactionFee:200,transactionTax:30,orderDeliveryDate:'2099-01-10T10:00:00.000+0500'})});
    // C: delivered on receipt 2 only, upfront + reserve halves, same CPR number as A on a different day (date disagreement)
    mk(2003,6003,{},{tn:'T6003',status:'Delivered',o:D({cod:2740,transactionFee:205.5,transactionTax:30.83,cprNumber_2:'CPR-A1',cpr2Date:'2026-12-05T10:00:00.000+0500',settle:true,upfrontPayment:1370,reservePayment:1370})});
    // D: a receipt number, not settled, no receipt date
    mk(2004,6004,{},{tn:'T6004',status:'Delivered',o:D({cod:3000,transactionFee:100,transactionTax:15,cprNumber_1:'CPR-D1'})});
    // E: both receipts (the amount is not split), not settled
    mk(2005,6005,{},{tn:'T6005',status:'Delivered',o:D({cod:3000,transactionFee:100,transactionTax:15,cprNumber_1:'CPR-E1',cpr1Date:'2026-12-01T10:00:00.000+0500',cprNumber_2:'CPR-E2',cpr2Date:'2026-12-02T10:00:00.000+0500'})});
    // F: returned with a return charge on a receipt
    mk(2006,6006,{},{tn:'T6006',status:'Return',o:{cod:4200,reversalFee:100,reversalTax:15,cprNumber_1:'CPR-R1',cpr1Date:'2026-12-04T10:00:00.000+0500',settle:true}});
    // G: delivered, no COD (prepaid); H: delivered, COD not on record
    mk(2007,6007,{},{tn:'T6007',status:'Delivered',o:D({cod:0,transactionFee:150,transactionTax:20})});
    mk(2008,6008,{},{tn:'T6008',status:'Delivered',o:D({cod:undefined})});
    // I: out for delivery with a COD
    mk(2009,6009,{},{tn:'T6009',status:'Delivery En-Route',o:{cod:3500}});
    // K: a stored receipt conflict; M: a mixed parcel on a receipt
    mk(2011,6011,{},{tn:'T6011',status:'Delivered',o:D({cod:1000,transactionFee:50,transactionTax:8,cprNumber_1:'CPR-K1',cpr1Date:'2026-12-03T10:00:00.000+0500',settle:true,cprConflict:{field:'cprNumber_1',stored:'CPR-K1',received:'CPR-K9',at:1}})});
    mk(2013,6013,{line_item_count:3,total_price:9000},{tn:'T6013',status:'Delivered',o:D({cod:9000,transactionFee:300,transactionTax:45,cprNumber_1:'CPR-A1',cpr1Date:'2026-12-03T10:00:00.000+0500',settle:true})});
    // N: the same number on both receipts; O: settled but with no receipt number; Q: hostile receipt number
    mk(2014,6014,{},{tn:'T6014',status:'Delivered',o:D({cod:2000,transactionFee:100,transactionTax:15,cprNumber_1:'CPR-N1',cpr1Date:'2026-12-03T10:00:00.000+0500',cprNumber_2:'CPR-N1',cpr2Date:'2026-12-03T10:00:00.000+0500',settle:true})});
    mk(2015,6015,{},{tn:'T6015',status:'Delivered',o:D({cod:2000,transactionFee:100,transactionTax:15,settle:true})});
    mk(2016,6016,{},{tn:'T6016',status:'Delivered',o:D({cod:1500,transactionFee:100,transactionTax:15,cprNumber_1:HOSTILE,cpr1Date:'2026-12-03T10:00:00.000+0500',settle:true})});
    // J: no courier record
    mk(2010,6010,{created_at:'2026-12-06T10:00:00+05:00'},null);
  });
}
const AFNAN={u:'afnan',name:'Afnan',role:'owner'};
async function env(o){const E=P._mkEnv(Object.assign({store:fixture()},o||{}));await E.page();return E;}
const PS=(E,n)=>E.R('pdPayState(_pdPar.data.parcels.filter(p=>p.orderNumber==="'+n+'")[0],"2026-12-09")');
const PAR=(E,n)=>E.R('_pdPar.data.parcels.filter(p=>p.orderNumber==="'+n+'")[0]');
const GRP=(E,n)=>E.R('pdCprGroups(_pdPar.data.parcels,"2026-12-09").filter(g=>g.number==='+J(n)+')[0]');

async function checks(src){
  const o={};src=src||SRC;
  {const E=await env({src});
    const d=E.R('_pdPar.data');
    o['the Payments tab is second, and the dead PD_STAGES strip is gone']=/payments:'Payments'/.test(src)&&/owner:\['overview','parcels','payments'/.test(read('js/pdv2-roles.js'))&&!/PD_STAGES/.test(src);
    o['board still loads with the new fields']=E.R('_pdPar.state')==='ok'&&!!d&&d.parcels.length===33;
    // facts
    const y=n=>PAR(E,n).pay;
    o['facts: expected net = cod - fee - tax in whole rupees, each figure rounded once (5000 - 192 - 29)']=y('6001').net===4779&&y('6001').cod===5000&&y('6001').fee===192&&y('6001').tax===29;
    o['facts: receipt numbers and dates are read (cpr1Date), settle and settlement day']=y('6001').c1==='CPR-A1'&&y('6001').d1==='2026-12-03'&&y('6001').settle===true&&y('6001').settleDay==='2026-12-03'&&y('6001').c2==='';
    o['facts: a receipt-2 only parcel keeps its date in d2']=y('6003').c1===''&&y('6003').c2==='CPR-A1'&&y('6003').d2==='2026-12-05';
    o['facts: the return charge is the reversal fee + tax']=y('6006').rfee===100&&y('6006').rtax===15&&y('6006').charge===115;
    o['facts: a missing COD is null, never 0, and so is the net']=y('6008').cod===null&&y('6008').net===null;
    o['facts: no courier record = no pay object']=PAR(E,'6010').pay===null;
    o['facts: a stored receipt conflict is carried']=y('6011').conflict===true&&y('6001').conflict===false;
    // states
    o['state: delivered + receipt number + settled = Remitted']=PS(E,'6001').id==='remitted'&&PS(E,'6003').id==='remitted'&&PS(E,'6011').id==='remitted';
    o['state: a receipt number but not settled = On a CPR, not settled']=PS(E,'6004').id==='partial';
    o['state: both receipts present = Remitted, flagged two receipts (not split)']=PS(E,'6005').id==='remitted'&&PS(E,'6005').flags.some(f=>f.id==='two');
    o['state: delivered + COD and no receipt = Not remitted']=PS(E,'6002').id==='notremitted'&&PS(E,'6012').id==='notremitted';
    o['state: overdue when 10 or more days after delivery (2026-01-10 is overdue; the year 2099 is not)']=PS(E,'6002').overdue===true&&PS(E,'6012').overdue===false&&PS(E,'6012').days<0;
    o['state: the overdue boundary is exactly 10 days']=E.R('(function(){const mk=d=>({bucket:"delivered",deliveryDay:d,pay:{cod:100,net:90,c1:"",c2:"",d1:"",d2:"",settle:false,up:0,res:0,conflict:false,charge:0}});return JSON.stringify([pdPayState(mk("2026-11-29"),"2026-12-09").overdue,pdPayState(mk("2026-11-30"),"2026-12-09").overdue,pdPayState(mk("2026-11-28"),"2026-12-09").overdue])})()')==='[true,false,true]'.replace('[true,false,true]','[true,false,true]');
    o['state: returned stays Returned, with the charge and whether it is on a receipt']=PS(E,'6006').id==='returned'&&/115/.test(PS(E,'6006').sub)&&/CPR-R1/.test(PS(E,'6006').sub);
    o['state: delivered with no COD = No COD; delivered with no COD figure = Amount not on record (not 0)']=PS(E,'6007').id==='nocod'&&PS(E,'6008').id==='noamount';
    o['state: out for delivery = Not delivered yet; no PostEx record = No courier record']=PS(E,'6009').id==='notdue'&&PS(E,'6010').id==='unknown';
    o['flags: missing receipt date, conflict, one receipt for two parts, settled without a CPR']=PS(E,'6004').flags.some(f=>f.id==='nodate')&&PS(E,'6011').flags.some(f=>f.id==='conflict')&&PS(E,'6003').flags.some(f=>f.id==='parts')&&PS(E,'6015').flags.some(f=>f.id==='settlenocpr');
    o['flags: a clean live-pattern parcel has none']=PS(E,'6001').flags.length===0;
    // groups
    const gA=GRP(E,'CPR-A1');
    o['group: one group per CPR number; CPR-A1 holds parcels 6001, 6003 and 6013']=!!gA&&gA.rows.length===3&&gA.rows.map(r=>r.p.orderNumber).sort().join()==='6001,6003,6013';
    o['group: the net is the sum of its rows (4779 + 2503 + 8655 expected nets)']=!!gA&&gA.net===4779+2503+8655&&gA.netSum===gA.net&&gA.codSum===5000+2740+9000;
    o['group: dates that differ are flagged, the group day is the earliest']=!!gA&&gA.dateDisagree===true&&gA.day==='2026-12-03'&&gA.dayList.join()==='2026-12-03,2026-12-05';
    o['group: a mixed parcel is counted as mixed and still whole-parcel']=!!gA&&gA.mixed===1;
    const gR=GRP(E,'CPR-R1');
    o['group: a returned parcel is negative (-115) and counted as a return charge, not as COD']=!!gR&&gR.net===-115&&gR.chargeSum===115&&gR.netSum===0&&gR.returned===1&&gR.codSum===0&&gR.rows[0].amount===-115;
    const gE=GRP(E,'CPR-E1');
    o['group: a parcel on two receipts is listed under both, never split and never counted in either total']=!!gE&&gE.net===0&&gE.shared===1&&gE.rows[0].amount===null&&!!GRP(E,'CPR-E2')&&GRP(E,'CPR-E2').net===0;
    o['group: the same number on both receipts is ONE row, counted once']=(g=>!!g&&g.rows.length===1&&g.net===2000-100-15&&g.shared===0)(GRP(E,'CPR-N1'));
    o['group: a missing receipt date is counted and flagged']=(g=>!!g&&g.nodate===1&&g.day==='')(GRP(E,'CPR-D1'));
    o['group: not-settled and conflict counts']=GRP(E,'CPR-D1').notSettled===1&&GRP(E,'CPR-K1').conflicts===1;
    o['group: total of the groups equals the sum of single-receipt parcel nets (no double count)']=(()=>{
      const gs=E.R('pdCprGroups(_pdPar.data.parcels,"2026-12-09")');
      const total=gs.reduce((n,g)=>n+g.net,0);
      const direct=E.R('_pdPar.data.parcels.reduce((n,p)=>{const y=p.pay;if(!y)return n;const k=[y.c1,y.c2].filter((c,i,a)=>c&&a.indexOf(c)===i);if(k.length!==1)return n;return n+(p.bucket==="returned"?-y.charge:(y.net==null?0:y.net));},0)');
      return total===direct;})();
    // stats
    const st=E.R('pdPayStats(_pdPar.data.parcels,"2026-12-09")');
    o['stats: counts add up to the number of parcels, and the distinct CPR numbers are counted']=st.total===33&&Object.keys(st.by).reduce((n,k)=>n+st.by[k].n,0)===33&&st.cprs===8;
    o['stats: not remitted carries 4 parcels (3 of them overdue at 2026-12-09: the base-fixture parcel, 6002 and the settled-without-CPR one)']=st.by.notremitted.n===4&&st.overdue===3;
    o['stats: a parcel with no amount is counted as such, never added as 0']=st.by.noamount.n===1&&st.by.noamount.noNet===1;
    // filters
    const F=f=>E.R('pdPayFilter(_pdPar.data.parcels,'+J(f)+',"2026-12-09").map(p=>p.orderNumber).sort().join()');
    o['filter: by payment state']=F({status:'partial'})==='6004';
    o['filter: search finds a CPR number, a CN and an order number']=F({q:'cpr-a1'})==='6001,6003,6013'&&F({q:'t6004'})==='6004'&&F({q:'#6006'})==='6006';
    o['filter: gaps and checks only keeps not remitted, not settled, no amount and anything with a flag (6001 clean is out)']=(r=>r.indexOf('6001')<0&&r.indexOf('6002')>-1&&r.indexOf('6004')>-1&&r.indexOf('6008')>-1&&r.indexOf('6003')>-1)(F({flagged:true}).split(','));
    // UI
    const before=J(E.log.reads);
    E.R("pdSetView('payments')");await E.wait();
    o['payments tab: opens with no extra read and no write']=J(E.log.reads)===before&&E.log.writes===0&&E.R('_pdView')==='payments';
    o['payments tab: KPI strip (cash received, pending, overdue) and one chip per state with its count']=(()=>{const k=E.dom.byClass(E.dom.main,'pdv2-mn-kpi').map(n=>n.textContent).join('|'),ch=E.dom.byClass(E.dom.main,'pd-fchip').map(n=>n.textContent);return /Cash received/.test(k)&&/expected net/.test(k)&&/Pending/.test(k)&&/Overdue/.test(k)&&ch.some(t=>/^Not remitted\d+$/.test(t))&&ch.some(t=>/^Remitted\d+$/.test(t))&&ch.some(t=>/^Returned\d+$/.test(t));})();
    o['payments tab: the arithmetic line (parcels = sum of states) and the honest note are printed']=/Parcels: 33 = /.test(E.text())&&/not been held against a real CPR PDF/.test(E.text())&&/Babar's share is not worked out here/.test(E.text());
    const groups=E.dom.byClass(E.dom.main,'pd-cprg');
    o['payments tab: by CPR lists one card per number (8)']=groups.length===8;
    const aBtn=groups.filter(g=>/CPR CPR-A1/.test(g.textContent))[0];
    o['payments tab: a group says it is the Babar part only once opened, and lists its parcels']=(()=>{if(!aBtn)return false;E.dom.click(E.dom.byClass(aBtn,'pd-cprg-btn')[0]);const t=E.text();return /not its total/.test(t)&&/#6013/.test(t)&&/#6003/.test(t);})();
    E.R("pdPaySet('mode','parcel')");await E.wait();
    o['payments tab: by parcel shows a row per parcel with its chip and CPR number']=E.rows().length===33&&/Remitted/.test(E.text())&&/CPR CPR-A1/.test(E.text());
    E.R("pdPaySet('status','notremitted')");await E.wait();
    o['payments tab: the state filter narrows the list']=E.rows().length===4;
    // stage 2 board gets the payment chip and detail
    E.R("pdPaySet('status','');pdSetView('parcels')");await E.wait();
    const row=E.rows().filter(r=>/#6001/.test(r.textContent))[0];
    o['parcel board: a delivered row carries the payment chip; the detail has CPR, expected net and the settle line']=!!row&&/Remitted/.test(row.textContent)&&(()=>{E.R('pdv2pcDetailOpen(_pdPar.data.parcels.filter(p=>p.orderId==='+J(PAR(E,'6001').orderId)+')[0])');const t=E.dom.byClass(E.dom.body,'pdv2-sheet')[0].textContent;return /CPR \(receipt 1\)/.test(t)&&/Expected net \(whole parcel\)/.test(t)&&/4,779/.test(t)&&/PostEx settled/.test(t);})();
    o['parcel board: a dispatched row has no payment chip']=!E.rows().some(r=>/#6009/.test(r.textContent)&&/Remitted|Not remitted/.test(r.textContent));
    o['nothing in the payments views wrote anything']=E.log.writes===0;
  }
  // hostile receipt number stays text
  {const E=await env({src});E.R("pdSetView('payments')");await E.wait();
    o['hostile: a CPR number shown as text only (no element built from it)']=E.dom.all(E.dom.main,n=>n.tagName==='IMG').length===0&&/<img src=x onerror=alert\(1\)>/.test(E.text());}
  // failed courier read: no tiles, no zeros
  {const E=P._mkEnv({store:fixture(),src,fail:{postex_orders:true}});await E.page();E.R("pdSetView('payments')");await E.wait();
    o['failed read: the Payments tab shows the alert and no tiles, no list, no zero']=/could not be read/.test(E.text())&&E.dom.byClass(E.dom.main,'pd-paytiles').length===0&&E.dom.byClass(E.dom.main,'pd-paylist').length===0&&!/Not remitted/.test(E.text());}
  // audience
  {const E=P._mkEnv({store:fixture(),src,session:{u:'arfat',name:'Arfat',role:'manager'}});E.a.ctx.pdRenderPage('project-denim');await E.wait();
    o['audience: Arfat (manager) sees the restricted note and nothing is read']=/restricted to the people it was shared with/.test(E.text())&&!E.log.reads.postex_orders&&E.dom.byClass(E.dom.main,'pd-payments').length===0;}
  // parity with ma-core (the page never loads ma-core)
  {const E=P._mkEnv({store:fixture(),src});
    let seed=12345;const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff;};
    const rs=(a,b)=>Math.round((a+rnd()*(b-a))*100)/100;
    const cases=[];for(let i=0;i<1500;i++)cases.push({statusCategory:'delivered',cod:rnd()<0.1?0:Math.round(rs(300,20000)),transactionFee:rs(50,800),transactionTax:rs(5,130)});
    for(let i=0;i<1500;i++)cases.push({statusCategory:'returned',cod:Math.round(rs(300,9000)),reversalFee:rs(0,400),reversalTax:rs(0,70)});
    E.a.ctx.__cases=cases;
    const mine=E.R('__cases.map(c=>{const y=pdPayFromPx(c);return c.statusCategory==="delivered"?y.net:-y.charge;})');
    let bad=0;cases.forEach((c,i)=>{const s=maCore.maCprSplit(c).share;if(s!==mine[i])bad++;});
    o['parity: the expected net / return charge equals js/ma-core.js maCprSplit().share over 3,000 generated parcels']=bad===0&&mine.length===3000;
    o['parity: half rupees and floats round the way ma-core rounds them']=E.R('pdWhole(191.8)')===192&&E.R('pdWhole(28.77)')===29&&E.R('pdWhole(0.5)')===1&&E.R('pdWhole(-0.4)')===0&&Object.is(E.R('pdWhole(-0.4)'),0)&&E.R('pdWhole("12.4")')===12&&E.R('pdWhole("x")')===null&&E.R('pdWhole(null)')===null;
  }
  return o;
}

module.exports=async function(){
  const s=suite('project-denim-payments');
  const res=await checks(SRC);
  s.section('behaviour');
  Object.keys(res).forEach(k=>s.ok(k,res[k]===true));

  s.section('source rules');
  const code=(()=>{const a=SRC.indexOf('/* ── Stage 4: payments'),b=SRC.indexOf('const PD_READ_MS=');const c=SRC.indexOf('/* ── Stage 4 rendering'),d=SRC.indexOf('function _pdBuild(){');return SRC.slice(a,b)+SRC.slice(c,d);})();
  s.ok('the Stage 4 code exists and is non-trivial',code.length>8000);
  s.ok('Stage 4 code never writes: no Firestore write API',!/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction)\b/.test(code));
  s.ok('Stage 4 code reads nothing of its own: no getDoc / getDocs / collection / query',!/\b(getDocs?|collection|query|onSnapshot)\s*\(/.test(code));
  s.ok('no dialogs and no innerHTML in the Stage 4 code',!/\b(confirm|alert|prompt)\s*\(|innerHTML|outerHTML|insertAdjacentHTML/.test(code));
  s.ok('no new Firestore collection: only the Stage 1, 3 and 5 Project Denim names are used (Stage 4 itself adds none)',(SRC.match(/'project_denim_[a-z_]+'/g)||[]).every(x=>/products|returns|settings/.test(x)));
  s.ok('every Stage 4 name is pd / _pd / PD_ prefixed (one lexical scope)',(code.match(/^(?:const|let|function)\s+([A-Za-z_$][\w$]*)/gm)||[]).every(l=>/\s(_?pd|_?PD_)/i.test(l)));
  s.ok('the payment state does not use PostEx upfront / reserve amounts to decide (real data: reserve = the whole COD)',!/y\.up\s*[<>=]|y\.res\s*[<>=]/.test(code.replace(/y\.up>0&&y\.res>0/,'')));
  const CSS=read('css/main.css').replace(/\r/g,'');
  const cssBlk=(/\/\* project-denim START[\s\S]*?project-denim END \*\//.exec(CSS)||[''])[0];
  s.ok('the Stage 4 CSS is inside the project-denim block, tokens only',/\.pd-pay-remitted/.test(cssBlk)&&!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(cssBlk));

  s.section('guard reverts (each must fail a named check)');
  const REV=[
    ['not settled counted as remitted',"out.id=(y.settle||(y.c1&&y.c2))?'remitted':'partial';","out.id='remitted';",'state: a receipt number but not settled = On a CPR, not settled'],
    ['no CPR counted as remitted',"out.id='notremitted';out.sub='no CPR number';","out.id='remitted';out.sub='no CPR number';",'state: delivered + COD and no receipt = Not remitted'],
    ['overdue boundary moved to >',"out.days>=PD_PAY_OVERDUE_DAYS","out.days>PD_PAY_OVERDUE_DAYS",'state: the overdue boundary is exactly 10 days'],
    ['return charge = fee only',"charge:((rfee||0)+(rtax||0))||0","charge:(rfee||0)||0",'facts: the return charge is the reversal fee + tax'],
    ['net ignores tax',"net:cod===null?null:(cod-(fee||0)-(tax||0))||0","net:cod===null?null:(cod-(fee||0))||0",'facts: expected net = cod - fee - tax in whole rupees, each figure rounded once (5000 - 192 - 29)'],
    ['rounding floors instead of rounding',"return(Math.round(Math.round(n*100)/100))||0;","return(Math.floor(n))||0;",'parity: the expected net / return charge equals js/ma-core.js maCprSplit().share over 3,000 generated parcels'],
    ['missing COD read as 0',"if(y.cod===null){out.id='noamount'","if(false){out.id='noamount'",'state: delivered with no COD = No COD; delivered with no COD figure = Amount not on record (not 0)'],
    ['two-receipt parcel gets an amount in both groups',"if(nums.length===1){amount=","if(true){amount=",'group: a parcel on two receipts is listed under both, never split and never counted in either total'],
    ['the same number on both receipts counted twice',"if(a[1]&&!nums.some(n=>n[0]===a[1]))nums.push","if(a[1])nums.push",'group: the same number on both receipts is ONE row, counted once'],
    ['date disagreement not flagged',"g.dateDisagree=ds.length>1;","g.dateDisagree=false;",'group: dates that differ are flagged, the group day is the earliest'],
    ['returned parcel positive in its group',"amount=p.bucket==='returned'?-y.charge:(y.net);","amount=p.bucket==='returned'?y.charge:(y.net);",'group: a returned parcel is negative (-115) and counted as a return charge, not as COD'],
    ['conflict flag removed',"if(y.conflict)flag('conflict'","if(false)flag('conflict'",'flags: missing receipt date, conflict, one receipt for two parts, settled without a CPR'],
    ['missing-date flag removed',"if(y.c1&&!y.d1)flag('nodate'","if(false)flag('nodate'",'flags: missing receipt date, conflict, one receipt for two parts, settled without a CPR'],
    ['search ignores the CPR number',"[p.orderNumber,'#'+p.orderNumber,p.cn,y.c1,y.c2]","[p.orderNumber,'#'+p.orderNumber,p.cn]",'filter: search finds a CPR number, a CN and an order number'],
    ['gaps filter ignores flags',"||st.flags.length))return false;","))return false;",'filter: gaps and checks only keeps not remitted, not settled, no amount and anything with a flag (6001 clean is out)'],
    ['hostile CPR number put in as markup',"a.appendChild(_pdEl('span','pd-pr-no','CPR '+g.number));","{const x=document.createElement('span');x.className='pd-pr-no';x.innerHTML='CPR '+g.number;a.appendChild(x);}",'hostile: a CPR number shown as text only (no element built from it)'],
    ['Stage 2 detail loses the payment lines',"if(p.pay&&(p.bucket==='delivered'||p.bucket==='returned'))_pdPayKv(p,kv);","",'parcel board: a delivered row carries the payment chip; the detail has CPR, expected net and the settle line'],
    ['Stage 2 row loses the payment chip',"if(p.pay&&(p.bucket==='delivered'||p.bucket==='returned'))s.appendChild(_pdPayChip(p));","",'parcel board: a delivered row carries the payment chip; the detail has CPR, expected net and the settle line'],
    ['parcels with no courier record get a pay object',"pxRef:'',pay:null};","pxRef:'',pay:pdPayFromPx({})};",'facts: no courier record = no pay object'],
    ['a parcel with no amount is added as 0 in the stats',"else b.noNet++;","else{b.noNet+=0;}",'stats: a parcel with no amount is counted as such, never added as 0'],
    ['the Payments tab removed from the tab list',"payments:'Payments',","",'the Payments tab is second, and the dead PD_STAGES strip is gone']
  ];
  for(const [label,from,to,expect] of REV){
    if(SRC.indexOf(from)<0){s.ok('revert target exists: '+label,false);continue;}
    let r;try{r=await checks(SRC.replace(from,to));}catch(e){r={'(suite threw)':false};}
    const failed=Object.keys(r).filter(k=>r[k]!==true);
    s.ok('revert "'+label+'" fails "'+expect+'"',failed.indexOf(expect)>-1,'failed: '+failed.slice(0,3).join(' | '));
  }
  return s;
};
module.exports._fixture=fixture;module.exports._env=env;
