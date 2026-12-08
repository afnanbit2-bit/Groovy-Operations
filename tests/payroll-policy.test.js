/* ───────────────────────────────────────────────────────────
   Payroll policy core (Dec 2026, Phase C, C1): js/payroll-policy.js — the PURE decisions of the policy engine: policy
   normalisation and its fall-backs, the grade bands and who is in which grade, the regrade plan, the loan limits / installment /
   eligibility, the suggested installment of a legacy loan, the deduction order with its carry-over, and the discount ladder.
   Every expected figure below is computed by hand (the working is in the label or in a comment), never read off the code.
   The file is driven twice: STANDALONE (required as a module: its own fallbacks for the hrm.js helpers) and inside the REAL
   hrm.js + payroll-core.js context (the helpers it prefers), and the two must agree.
   Held: defaults = the decided table; each policy key falls back on its own; bands (edges 35,000/35,001 ..., open top, fractions);
   basis (fixed / piece / owner); limits per grade incl. float-noise; installment ceil, minimum months, over-cap, over-max-months;
   interest 0 / 2.5% / half-up; per-cycle prorate and take-home; service at the exact month edge and month-end joiners;
   existing-loan (active / paused / pending / a balance with no record); cool-off day 29/30/31, PKT midnight, unknown finish date;
   the legacy suggestion (over-cap too); allocation for all six orders under a short pay; carry-in (adjacent periods, none, legacy);
   discount rounding; regrade plan (owners kept, inactive skipped, piece kept, signature moves with any input); purity.
   Fake people only (Employee A/B). Guards were reverted one at a time and a named assertion watched failing (see the report).
   Not proven: real Firestore, a real screen, live data. ─────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const {loadApp,suite}=require('./harness');
const J=JSON.stringify;

const SRC=process.env.PPOL_SRC||path.join(__dirname,'..','js','payroll-policy.js');   // a scratch copy can be tested (the revert checks)
const CORE=path.join(__dirname,'..','js','payroll-core.js');
const P=require(SRC);

const TODAY='2026-12-07';
const MS=(y,m,d,h,mi)=>Date.UTC(y,m-1,d,h||0,mi||0);          // a UTC instant (m is 1-12)
const EMP=(x)=>Object.assign({_id:'e1',name:'Employee A',paygrade:'P1',basicSalary:30000,status:'active',payCycle:'monthly',
  advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,joinDate:'2024-01-01'},x||{});
const LOAN=(x)=>Object.assign({_id:'l1',employeeId:'e1',status:'active',totalAmount:60000,remainingBalance:60000},x||{});
const bandsOf=(pol)=>P.ppolPolicy(pol).bands.map(b=>b.grade+':'+b.min+'-'+(b.max===Infinity?'inf':b.max)).join(' ');
const codes=(a)=>a.map(x=>x.code).join();
const DEF_TABLE={P1:{maxMultiple:1,maxMonths:6,maxInstallmentPct:20,minServiceMonths:6},P2:{maxMultiple:1.5,maxMonths:9,maxInstallmentPct:20,minServiceMonths:6},
  P3:{maxMultiple:2,maxMonths:12,maxInstallmentPct:20,minServiceMonths:6},P4:{maxMultiple:3,maxMonths:12,maxInstallmentPct:25,minServiceMonths:12},
  P5:{maxMultiple:3,maxMonths:12,maxInstallmentPct:25,minServiceMonths:0}};
const TABLE=(edit)=>{const t=JSON.parse(J(DEF_TABLE));edit(t);return{loanTable:t};};

module.exports=async function(){
  const s=suite('payroll-policy');

  // ═════════════════════════ 1. THE DEFAULTS ═════════════════════════
  s.section('PPOL_DEFAULTS and ppolPolicy({}): the decided policy');
  try{
    const D=P.PPOL_DEFAULTS;
    s.eq('loan table P1..P5 = 1.0x/6/20%/6m · 1.5x/9/20%/6m · 2.0x/12/20%/6m · 3.0x/12/25%/12m · 3.0x/12/25%/none',J(D.loanTable),J(DEF_TABLE));
    s.eq('loan rules: one active loan, 30-day wait, zero interest',J(D.loanRules),'{"oneActive":true,"coolOffDays":30,"interestPct":0}');
    s.eq('deduction order: advance, loan, purchases',D.deductionOrder.join(),'advance,loan,purchases');
    s.eq('discount ladder P1 10 · P2 15 · P3 20 · P4 25 · P5 25',J(D.discountLadder),'{"P1":10,"P2":15,"P3":20,"P4":25,"P5":25}');
    s.eq('grade bands: 0-35,000 · 35,001-50,000 · 50,001-70,000 · 70,001-100,000 · 100,001 and above',bandsOf({}),'P1:0-35000 P2:35001-50000 P3:50001-70000 P4:70001-100000 P5:100001-inf');
    s.ok('the defaults are deep frozen (nobody can change the decided policy at run time)',Object.isFrozen(D)&&Object.isFrozen(D.loanTable.P2)&&Object.isFrozen(D.deductionOrder)&&Object.isFrozen(D.paygrades.P5));
    const q=P.ppolPolicy({});
    s.eq('no policy document -> the table, the rules, the order and the ladder are the defaults',J([q.loanTable,q.loanRules,q.deductionOrder,q.discountLadder]),J([DEF_TABLE,D.loanRules,D.deductionOrder,D.discountLadder]));
    s.ok('nothing is invalid and the bands are not flagged when nothing is stored',q.invalidKeys.length===0&&q.bandsInvalid===false);
    q.loanTable.P1.maxMonths=99;q.deductionOrder.reverse();q.discountLadder.P1=0;
    s.eq('a caller changing a returned policy cannot change the defaults',J([D.loanTable.P1.maxMonths,D.deductionOrder.join(),D.discountLadder.P1]),'[6,"advance,loan,purchases",10]');
    for(const bad of [null,undefined,'x',5,[],true])s.eq('ppolPolicy('+J(bad)+') -> the defaults',bandsOf(bad),'P1:0-35000 P2:35001-50000 P3:50001-70000 P4:70001-100000 P5:100001-inf');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 2. POLICY: EACH KEY ON ITS OWN ═════════════════════════
  s.section('ppolPolicy: a valid value is kept, an invalid one falls back alone and is named');
  try{
    const mine={loanTable:Object.assign({},DEF_TABLE,{P3:{maxMultiple:2.5,maxMonths:10,maxInstallmentPct:15,minServiceMonths:3}}),
      loanRules:{oneActive:false,coolOffDays:45,interestPct:2.5},deductionOrder:['purchases','loan','advance'],discountLadder:{P1:5,P2:5,P3:5,P4:5,P5:50}};
    const k=P.ppolPolicy(mine);
    s.eq('valid loan table kept (P3 changed)',J(k.loanTable.P3),'{"maxMultiple":2.5,"maxMonths":10,"maxInstallmentPct":15,"minServiceMonths":3}');
    s.eq('valid loan rules kept',J(k.loanRules),'{"oneActive":false,"coolOffDays":45,"interestPct":2.5}');
    s.eq('valid order kept',k.deductionOrder.join(),'purchases,loan,advance');
    s.eq('valid ladder kept',J(k.discountLadder),'{"P1":5,"P2":5,"P3":5,"P4":5,"P5":50}');
    s.eq('nothing named invalid',k.invalidKeys.length,0);
    s.ok('the policy that was handed in is untouched and reachable as `raw`',k.raw===mine&&mine.loanTable.P3.maxMultiple===2.5);
    s.eq('numbers typed as text are read ("9" months, "20" percent, "1.5" multiple)',J(P.ppolPolicy({loanTable:TABLE(t=>{t.P2.maxMonths='9';t.P2.maxInstallmentPct='20';t.P2.maxMultiple='1.5';}).loanTable}).loanTable.P2),'{"maxMultiple":1.5,"maxMonths":9,"maxInstallmentPct":20,"minServiceMonths":6}');
    // loanTable: one bad cell anywhere -> the whole table is the default (and named); the other keys are untouched
    const cells=[
      ['maxMultiple',[-0.1,10.1,1.25,'x',null,NaN,true]],
      ['maxMonths',[0,61,6.5,'x',-1,null]],
      ['maxInstallmentPct',[0,101,20.5,'x',null]],
      ['minServiceMonths',[-1,121,2.5,'x',null]]
    ];
    cells.forEach(([f,vals])=>vals.forEach(v=>{
      const q=P.ppolPolicy(Object.assign(TABLE(t=>{t.P4[f]=v;}),{discountLadder:{P1:1,P2:2,P3:3,P4:4,P5:5}}));
      s.ok('loanTable P4.'+f+'='+J(v)+' -> default table, "loanTable" named, ladder still read',J(q.loanTable)===J(DEF_TABLE)&&q.invalidKeys.join()==='loanTable'&&q.discountLadder.P4===4);
    }));
    s.eq('the limits are valid: multiple 0 and 10, months 1 and 60, pct 1 and 100, service 0 and 120',
      J(P.ppolPolicy(TABLE(t=>{t.P1={maxMultiple:0,maxMonths:1,maxInstallmentPct:1,minServiceMonths:0};t.P2={maxMultiple:10,maxMonths:60,maxInstallmentPct:100,minServiceMonths:120};})).invalidKeys),'[]');
    s.eq('a missing grade row -> default table',J(P.ppolPolicy({loanTable:{P1:DEF_TABLE.P1}}).loanTable),J(DEF_TABLE));
    s.eq('a table that is a list -> default table',J(P.ppolPolicy({loanTable:[]}).loanTable),J(DEF_TABLE));
    // loanRules
    const rules=[
      [{oneActive:'yes',coolOffDays:30,interestPct:0},'oneActive as text'],[{oneActive:1,coolOffDays:30,interestPct:0},'oneActive as 1'],
      [{oneActive:true,coolOffDays:366,interestPct:0},'cool-off 366'],[{oneActive:true,coolOffDays:-1,interestPct:0},'cool-off -1'],
      [{oneActive:true,coolOffDays:7.5,interestPct:0},'cool-off 7.5'],[{oneActive:true,coolOffDays:30,interestPct:100.1},'interest 100.1'],
      [{oneActive:true,coolOffDays:30,interestPct:0.25},'interest 0.25'],[{oneActive:true,coolOffDays:30,interestPct:-1},'interest -1'],
      [{oneActive:true,interestPct:0},'no cool-off'],[{},'empty'],[[],'a list']
    ];
    rules.forEach(([r,why])=>{const q=P.ppolPolicy({loanRules:r});s.ok('loanRules with '+why+' -> default rules, named',J(q.loanRules)==='{"oneActive":true,"coolOffDays":30,"interestPct":0}'&&q.invalidKeys.join()==='loanRules');});
    s.eq('edge rules are valid: cool-off 0 and 365, interest 0.1 and 100',J(P.ppolPolicy({loanRules:{oneActive:true,coolOffDays:365,interestPct:100}}).loanRules)+J(P.ppolPolicy({loanRules:{oneActive:false,coolOffDays:0,interestPct:0.1}}).loanRules),'{"oneActive":true,"coolOffDays":365,"interestPct":100}{"oneActive":false,"coolOffDays":0,"interestPct":0.1}');
    // deductionOrder
    [[['loan','advance'],'two items'],[['advance','loan','loan'],'a repeat'],[['advance','loan','other'],'a stranger'],[['advance','loan','purchases','x'],'four items'],['advance,loan,purchases','text'],[{0:'advance'},'an object'],[[1,2,3],'numbers']]
      .forEach(([o,why])=>{const q=P.ppolPolicy({deductionOrder:o});s.ok('deductionOrder with '+why+' -> advance, loan, purchases, named',q.deductionOrder.join()==='advance,loan,purchases'&&q.invalidKeys.join()==='deductionOrder');});
    // discountLadder
    [[{P1:101,P2:15,P3:20,P4:25,P5:25},'101'],[{P1:-1,P2:15,P3:20,P4:25,P5:25},'-1'],[{P1:12.5,P2:15,P3:20,P4:25,P5:25},'12.5'],[{P1:10,P2:15,P3:20,P4:25},'a missing P5'],[{P1:'ten',P2:15,P3:20,P4:25,P5:25},'text'],[null,'null']]
      .forEach(([l,why])=>{const q=P.ppolPolicy({discountLadder:l});s.ok('discountLadder with '+why+' -> the default ladder'+(l===null?'':', named'),J(q.discountLadder)==='{"P1":10,"P2":15,"P3":20,"P4":25,"P5":25}'&&(l===null?q.invalidKeys.length===0:q.invalidKeys.join()==='discountLadder'));});
    s.eq('the ladder edges 0 and 100 are valid',J(P.ppolPolicy({discountLadder:{P1:0,P2:0,P3:0,P4:0,P5:100}}).discountLadder),'{"P1":0,"P2":0,"P3":0,"P4":0,"P5":100}');
    // idempotent
    const a=P.ppolPolicy(mine),b=P.ppolPolicy(a);
    s.ok('ppolPolicy(ppolPolicy(x)) is the same policy (a function may normalise whatever it is handed)',a===b&&J(P.ppolPolicy(b))===J(a));
    const frozenIn=JSON.parse(J(mine));Object.freeze(frozenIn.loanRules);
    let threw='';try{P.ppolPolicy(frozenIn);}catch(e){threw=String(e);}
    s.eq('a frozen policy document is read without being written to',threw,'');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('ppolPolicy: the grade bands (mins are derived, a broken set falls back whole and says so)');
  try{
    const PG=(m1,m2,m3,m4,extra)=>({P1:{label:'P1',salaryMin:0,salaryMax:m1,incrementPercent:8,active:false},P2:{label:'P2',salaryMin:m1+1,salaryMax:m2,incrementPercent:10,active:false},
      P3:{label:'P3',salaryMin:m2+1,salaryMax:m3,incrementPercent:12,active:false},P4:{label:'P4',salaryMin:m3+1,salaryMax:m4,incrementPercent:15,active:false},
      P5:Object.assign({label:'P5',salaryMin:m4+1,salaryMax:999999,incrementPercent:20,active:false},extra||{})});
    s.eq('custom maxes 30,000 / 45,000 / 60,000 / 90,000 -> bands from them, P5 open',bandsOf({paygrades:PG(30000,45000,60000,90000)}),'P1:0-30000 P2:30001-45000 P3:45001-60000 P4:60001-90000 P5:90001-inf');
    const lying=PG(30000,45000,60000,90000);lying.P3.salaryMin=1;lying.P4.salaryMin=9;
    s.eq('a stored salaryMin that disagrees is ignored: mins are the previous max + 1',bandsOf({paygrades:lying}),'P1:0-30000 P2:30001-45000 P3:45001-60000 P4:60001-90000 P5:90001-inf');
    s.eq('P5 salaryMax (999,999 stored) is ignored: the top stays open',bandsOf({paygrades:PG(30000,45000,60000,90000,{salaryMax:50})}),'P1:0-30000 P2:30001-45000 P3:45001-60000 P4:60001-90000 P5:90001-inf');
    const bad=[[PG(50000,50000,70000,100000),'equal maxes'],[PG(60000,50000,70000,100000),'decreasing'],[PG(0,50000,70000,100000),'a zero max'],[PG(-5,50000,70000,100000),'a negative max'],
      [PG(35000.5,50000,70000,100000),'a fractional max'],[PG('abc',50000,70000,100000),'a text max'],[PG(35000,50000,70000,2000000000),'an absurd max']];
    bad.forEach(([pg,why])=>{const q=P.ppolPolicy({paygrades:pg});s.ok('bands with '+why+' -> the WHOLE set is the defaults, bandsInvalid, "paygrades" named',bandsOf({paygrades:pg})==='P1:0-35000 P2:35001-50000 P3:50001-70000 P4:70001-100000 P5:100001-inf'&&q.bandsInvalid===true&&q.invalidKeys.join()==='paygrades');});
    const miss=PG(35000,50000,70000,100000);delete miss.P3;
    s.ok('a missing P3 band -> defaults and bandsInvalid',P.ppolPolicy({paygrades:miss}).bandsInvalid===true);
    s.ok('no paygrades key at all is NOT "invalid" (the default policy is in force)',P.ppolPolicy({loanRules:{oneActive:true,coolOffDays:30,interestPct:0}}).bandsInvalid===false);
    s.eq('a bare paygrades map is read as {paygrades:map}',bandsOf(PG(30000,45000,60000,90000)),'P1:0-30000 P2:30001-45000 P3:45001-60000 P4:60001-90000 P5:90001-inf');
    s.eq('maxes typed as text ("30000") are read',bandsOf({paygrades:PG('30000',45000,60000,90000)}),'P1:0-30000 P2:30001-45000 P3:45001-60000 P4:60001-90000 P5:90001-inf');
    s.eq('a band of one rupee is valid (P1 up to 1 -> P2 from 2)',bandsOf({paygrades:PG(1,2,3,4)}),'P1:0-1 P2:2-2 P3:3-3 P4:4-4 P5:5-inf');
    s.eq('ppolBandsHash of the defaults',P.ppolBandsHash(P.ppolPolicy({}).bands),'P1:35000|P2:50000|P3:70000|P4:100000|P5:inf');
    s.eq('ppolBandsHash accepts a policy too and moves when a max moves',P.ppolBandsHash({paygrades:PG(30000,45000,60000,90000)}),'P1:30000|P2:45000|P3:60000|P4:90000|P5:inf');
    s.eq('ppolBandsHash of junk is empty',P.ppolBandsHash(null)+'|'+P.ppolBandsHash('x'),'|'+P.ppolBandsHash('x'));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 3. ppolValidate AND ppolBandsFromMaxes ═════════════════════════
  s.section('ppolValidate: the save path refuses what the read path would only fall back on');
  try{
    const v=(k,x)=>P.ppolValidate(k,x);
    s.eq('a good loan table is cleaned and ok',J(v('loanTable',DEF_TABLE)),J({ok:true,value:DEF_TABLE,error:''}));
    s.eq('text numbers become numbers on save',J(v('loanTable',TABLE(t=>{t.P1.maxMonths='7';}).loanTable).value.P1.maxMonths),'7');
    const e1=v('loanTable',TABLE(t=>{t.P3.maxMonths=61;}).loanTable);
    s.ok('P3 maxMonths 61 is refused, naming P3 and the field and the range',!e1.ok&&e1.value===null&&/P3/.test(e1.error)&&/maximum months/.test(e1.error)&&/1 to 60/.test(e1.error),e1.error);
    s.ok('multiple 1.25 refused (steps of 0.1), naming P4',(r=>!r.ok&&/P4/.test(r.error)&&/0\.1/.test(r.error))(v('loanTable',TABLE(t=>{t.P4.maxMultiple=1.25;}).loanTable)));
    s.ok('a loan table missing P5 is refused naming P5',(r=>!r.ok&&/P5/.test(r.error))(v('loanTable',{P1:DEF_TABLE.P1,P2:DEF_TABLE.P2,P3:DEF_TABLE.P3,P4:DEF_TABLE.P4})));
    s.eq('extra keys in a grade row are dropped',J(v('loanTable',TABLE(t=>{t.P1.hack=1;}).loanTable).value.P1),'{"maxMultiple":1,"maxMonths":6,"maxInstallmentPct":20,"minServiceMonths":6}');
    s.eq('good loan rules',J(v('loanRules',{oneActive:false,coolOffDays:'14',interestPct:'1.5'}).value),'{"oneActive":false,"coolOffDays":14,"interestPct":1.5}');
    s.ok('loan rules: cool-off 366 refused',!v('loanRules',{oneActive:true,coolOffDays:366,interestPct:0}).ok);
    s.ok('loan rules: interest 0.15 refused',!v('loanRules',{oneActive:true,coolOffDays:30,interestPct:0.15}).ok);
    s.ok('loan rules: oneActive must be a real on/off',!v('loanRules',{oneActive:'true',coolOffDays:30,interestPct:0}).ok);
    s.eq('good order',v('deductionOrder',['loan','purchases','advance']).value.join(),'loan,purchases,advance');
    s.ok('an order with a repeat is refused',!v('deductionOrder',['loan','loan','advance']).ok);
    s.eq('good ladder',J(v('discountLadder',{P1:0,P2:1,P3:2,P4:3,P5:100}).value),'{"P1":0,"P2":1,"P3":2,"P4":3,"P5":100}');
    s.ok('ladder 101 refused naming P5',(r=>!r.ok&&/P5/.test(r.error))(v('discountLadder',{P1:0,P2:1,P3:2,P4:3,P5:101})));
    const pg=v('paygrades',{P1:{salaryMax:30000},P2:{salaryMax:45000},P3:{salaryMax:60000},P4:{salaryMax:90000},P5:{}});
    s.ok('paygrades: ok, mins derived, labels and increments filled from the defaults',pg.ok&&pg.value.P3.salaryMin===45001&&pg.value.P1.salaryMin===0&&pg.value.P5.salaryMin===90001&&pg.value.P2.incrementPercent===10&&pg.value.P4.label==='P4');
    const pg2=v('paygrades',{P1:{salaryMax:30000},P2:{salaryMax:30000},P3:{salaryMax:60000},P4:{salaryMax:90000}});
    s.ok('paygrades: P2 = P1 refused, naming P2 and what it must exceed',!pg2.ok&&/P2/.test(pg2.error)&&/more than P1/.test(pg2.error),pg2.error);
    s.ok('paygrades: a missing band refused',!v('paygrades',{P1:{salaryMax:30000}}).ok);
    s.ok('an unknown key is refused',!v('payDayMonthly',5).ok&&/not a policy/.test(v('nope',1).error));
    s.ok('null / undefined are refused ("a value is required")',!v('loanTable',null).ok&&!v('loanTable',undefined).ok);
    s.ok('a prototype-ish key name cannot reach a validator',!v('constructor',{}).ok&&!v('__proto__',{}).ok&&!v('toString',{}).ok);
    s.ok('the same ranges: whatever the read path accepts the save path accepts, and vice versa (table of 30 cells)',(()=>{
      let bad=0;
      [-1,0,1,5,6,60,61,'6',6.5,null,'x'].forEach(x=>{
        const t=TABLE(tt=>{tt.P1.maxMonths=x;}).loanTable;
        const save=v('loanTable',t).ok,read=P.ppolPolicy({loanTable:t}).invalidKeys.length===0;
        if(save!==read)bad++;
      });
      [0,0.1,1.5,10,10.1,1.25,'2.5',-1].forEach(x=>{
        const t=TABLE(tt=>{tt.P2.maxMultiple=x;}).loanTable;
        if(v('loanTable',t).ok!==(P.ppolPolicy({loanTable:t}).invalidKeys.length===0))bad++;
      });
      return bad===0;
    })());

    s.section('ppolBandsFromMaxes: the four editable maxes -> new paygrades');
    const old={P1:{label:'Junior',salaryMin:0,salaryMax:35000,incrementPercent:9,active:true},P2:{label:'P2',salaryMin:35001,salaryMax:50000,incrementPercent:10,active:false},
      P3:{label:'P3',salaryMin:50001,salaryMax:70000,incrementPercent:12,active:false},P4:{label:'P4',salaryMin:70001,salaryMax:100000,incrementPercent:15,active:false},
      P5:{label:'P5',salaryMin:100001,salaryMax:777777,incrementPercent:21,active:true}};
    const r=P.ppolBandsFromMaxes({P1:30000,P2:45000,P3:60000,P4:90000},old);
    s.ok('ok, and the result reads back as the same bands',r.ok&&bandsOf({paygrades:r.paygrades})==='P1:0-30000 P2:30001-45000 P3:45001-60000 P4:60001-90000 P5:90001-inf');
    s.eq('mins derived (P2 from 30,001 ... P5 from 90,001)',[r.paygrades.P1.salaryMin,r.paygrades.P2.salaryMin,r.paygrades.P3.salaryMin,r.paygrades.P4.salaryMin,r.paygrades.P5.salaryMin].join(),'0,30001,45001,60001,90001');
    s.eq('label, increment percent and active are kept from the old paygrades',J([r.paygrades.P1.label,r.paygrades.P1.incrementPercent,r.paygrades.P1.active,r.paygrades.P5.incrementPercent,r.paygrades.P5.active]),'["Junior",9,true,21,true]');
    s.eq('P5 salaryMax is kept as stored',r.paygrades.P5.salaryMax,777777);
    s.ok('the old paygrades object is not changed',old.P1.salaryMax===35000&&old.P2.salaryMin===35001);
    s.ok('works with no old paygrades (defaults used)',P.ppolBandsFromMaxes({P1:1,P2:2,P3:3,P4:4},null).ok);
    ['abc',35000.5,0,-1,null,undefined].forEach(x=>{const q=P.ppolBandsFromMaxes({P1:x,P2:45000,P3:60000,P4:90000},old);s.ok('P1 '+J(x)+' refused with a reason, no paygrades',!q.ok&&q.paygrades===null&&q.error.length>0);});
    const q2=P.ppolBandsFromMaxes({P1:30000,P2:45000,P3:45000,P4:90000},old);
    s.ok('P3 = P2 refused (not strictly increasing)',!q2.ok&&/P3/.test(q2.error));
    s.ok('P4 below P3 refused',!P.ppolBandsFromMaxes({P1:30000,P2:45000,P3:60000,P4:59999},old).ok);
    s.ok('a missing max refused',!P.ppolBandsFromMaxes({P1:30000,P2:45000,P3:60000},old).ok&&!P.ppolBandsFromMaxes(null,old).ok);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 4. GRADE ═════════════════════════
  s.section('ppolGradeFor: every band edge, the open top, rounding once');
  try{
    const g=(a,pol)=>P.ppolGradeFor(a,pol||{});
    [[1,'P1'],[34999,'P1'],[35000,'P1'],[35001,'P2'],[50000,'P2'],[50001,'P3'],[70000,'P3'],[70001,'P4'],[100000,'P4'],[100001,'P5'],[999999,'P5'],[1000000,'P5'],[5000000,'P5']]
      .forEach(([a,w])=>s.eq(a+' -> '+w,g(a),w));
    ['0',0,-1,-35000,NaN,null,undefined,'abc','',[],{}].forEach(a=>s.eq(J(a)+' -> no grade',g(a),''));
    s.eq('35000.4 rounds to 35000 -> P1',g(35000.4),'P1');
    s.eq('35000.5 rounds to 35001 -> P2',g(35000.5),'P2');
    s.eq('0.4 rounds to 0 -> no grade',g(0.4),'');
    s.eq('0.5 rounds to 1 -> P1',g(0.5),'P1');
    s.eq('an amount typed as text is read',g('50001'),'P3');
    const custom={paygrades:{P1:{salaryMax:30000},P2:{salaryMax:45000},P3:{salaryMax:60000},P4:{salaryMax:90000}}};
    [[30000,'P1'],[30001,'P2'],[45000,'P2'],[45001,'P3'],[60000,'P3'],[60001,'P4'],[90000,'P4'],[90001,'P5']].forEach(([a,w])=>s.eq('custom bands: '+a+' -> '+w,g(a,custom),w));
    s.eq('a normalised policy and a raw one grade the same',g(60001,P.ppolPolicy(custom)),g(60001,custom));
    s.eq('broken stored bands -> the default bands decide (35,001 is P2)',g(35001,{paygrades:{P1:{salaryMax:5},P2:{salaryMax:4},P3:{salaryMax:3},P4:{salaryMax:2}}}),'P2');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('ppolGradeBasis / ppolTargetGrade: salary, reference income, stored');
  try{
    const b=(e)=>J(P.ppolGradeBasis(e));
    s.eq('fixed pay with a basic -> salary',b({basicSalary:40000}),'{"kind":"salary","amount":40000}');
    s.eq('a basic of 40,000.5 rounds once -> 40,001',b({basicSalary:40000.5}),'{"kind":"salary","amount":40001}');
    s.eq('a basic typed as text is read',b({basicSalary:'40000'}),'{"kind":"salary","amount":40000}');
    s.eq('an owner with no basic (0) -> stored',b({basicSalary:0}),'{"kind":"stored","amount":0}');
    s.eq('no basic field at all -> stored',b({}),'{"kind":"stored","amount":0}');
    s.eq('a negative basic -> stored',b({basicSalary:-5}),'{"kind":"stored","amount":0}');
    s.eq('a basic that rounds to 0 (0.4) -> stored',b({basicSalary:0.4}),'{"kind":"stored","amount":0}');
    s.eq('piece rate with a reference income -> reference (not the basic)',b({payType:'piece',basicSalary:20000,referenceIncome:55000}),'{"kind":"reference","amount":55000}');
    s.eq('piece rate with no reference income -> stored, even if a basic is on the record',b({payType:'piece',basicSalary:20000}),'{"kind":"stored","amount":0}');
    s.eq('piece rate with a reference income of 0 -> stored',b({payType:'piece',referenceIncome:0}),'{"kind":"stored","amount":0}');
    s.eq('payType fixed ignores a reference income',b({payType:'fixed',basicSalary:30000,referenceIncome:99999}),'{"kind":"salary","amount":30000}');
    s.eq('null / junk -> stored',b(null)+b('x'),'{"kind":"stored","amount":0}{"kind":"stored","amount":0}');
    const t=(e)=>J(P.ppolTargetGrade(e,{}));
    s.eq('basic 40,001 stored P1 -> P2, changes',t({basicSalary:40001,paygrade:'P1'}),'{"grade":"P2","basis":"salary","changes":true}');
    s.eq('basic 40,001 stored P2 -> P2, no change',t({basicSalary:40001,paygrade:'P2'}),'{"grade":"P2","basis":"salary","changes":false}');
    s.eq('basic 40,001 with no stored grade -> P2, changes',t({basicSalary:40001}),'{"grade":"P2","basis":"salary","changes":true}');
    s.eq('piece with reference 120,000 stored P2 -> P5, reference',t({payType:'piece',referenceIncome:120000,paygrade:'P2'}),'{"grade":"P5","basis":"reference","changes":true}');
    s.eq('an owner with no basic keeps the stored grade P5, never changes',t({basicSalary:0,paygrade:'P5'}),'{"grade":"P5","basis":"stored","changes":false}');
    s.eq('an owner with no basic and no stored grade -> "", never changes',t({basicSalary:0}),'{"grade":"","basis":"stored","changes":false}');
    s.eq('piece with no reference keeps its stored grade',t({payType:'piece',paygrade:'P3'}),'{"grade":"P3","basis":"stored","changes":false}');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 5. LOAN LIMITS ═════════════════════════
  s.section('ppolLoanLimits: the limit, the months and the installment cap per grade (whole rupees, floored)');
  try{
    const L=(e,pol)=>P.ppolLoanLimits(EMP(e),pol||{});
    const row=(l)=>[l.grade,l.maxAmount,l.maxMonths,l.cap,l.minServiceMonths,l.ok].join();
    // hand: P1 30,000: 1.0x = 30,000; 20% = 6,000
    s.eq('P1 basic 30,000 -> grade P1, limit 30,000, 6 months, cap 6,000, 6 months of service',row(L({basicSalary:30000})),'P1,30000,6,6000,6,true');
    // P1 top edge 35,000: limit 35,000, cap 7,000
    s.eq('P1 basic 35,000 (band edge) -> 35,000 / cap 7,000',row(L({basicSalary:35000})),'P1,35000,6,7000,6,true');
    // P2 35,001: 1.5 x 35,001 = 52,501.5 -> 52,501 ; 20% = 7,000.2 -> 7,000
    s.eq('P2 basic 35,001 -> 1.5x floors 52,501.5 to 52,501, cap floors 7,000.2 to 7,000, 9 months',row(L({basicSalary:35001})),'P2,52501,9,7000,6,true');
    s.eq('P2 basic 40,001 -> limit 60,001 (60,001.5), cap 8,000 (8,000.2)',row(L({basicSalary:40001})),'P2,60001,9,8000,6,true');
    // P3 60,000: 2.0 x = 120,000 ; 20% = 12,000 ; 12 months
    s.eq('P3 basic 60,000 -> 120,000 / 12 months / cap 12,000',row(L({basicSalary:60000})),'P3,120000,12,12000,6,true');
    // P4 90,000: 3.0 x = 270,000 ; 25% = 22,500 ; 12 months, 12 months of service
    s.eq('P4 basic 90,000 -> 270,000 / 12 months / cap 22,500 / 12 months of service',row(L({basicSalary:90000})),'P4,270000,12,22500,12,true');
    // P5 150,001: 3.0x = 450,003 ; 25% = 37,500.25 -> 37,500 ; service none
    s.eq('P5 basic 150,001 -> 450,003 / cap floors 37,500.25 to 37,500 / no service wait',row(L({basicSalary:150001})),'P5,450003,12,37500,0,true');
    // float noise: multiple 1.4 on 20,490 = 28,686 exactly (naive 1.4*20490 = 28685.999999999996)
    s.eq('float noise: 1.4x on 20,490 is 28,686, not 28,685',L({basicSalary:20490},TABLE(t=>{t.P1.maxMultiple=1.4;})).maxAmount,28686);
    s.eq('float noise: 1.4x on 1,300 is 1,820, not 1,819',L({basicSalary:1300},TABLE(t=>{t.P1.maxMultiple=1.4;})).maxAmount,1820);
    s.eq('multiple 0 -> a limit of 0 (no loans for the grade)',L({basicSalary:30000},TABLE(t=>{t.P1.maxMultiple=0;})).maxAmount,0);
    s.eq('an edited table is used (P1 2.0x, 8 months, 30%, 3 months of service)',row(L({basicSalary:30000},TABLE(t=>{t.P1={maxMultiple:2,maxMonths:8,maxInstallmentPct:30,minServiceMonths:3};}))),'P1,60000,8,9000,3,true');
    // the grade is COMPUTED, not the stored one
    const d=L({basicSalary:40000,paygrade:'P3'});
    s.ok('the COMPUTED grade (P2 from 40,000) is used, not the stored P3; storedGradeDiffers says so',d.grade==='P2'&&d.storedGradeDiffers===true&&d.maxAmount===60000);
    s.eq('same stored and computed grade: storedGradeDiffers false',L({basicSalary:40000,paygrade:'P2'}).storedGradeDiffers,false);
    s.eq('no stored grade: storedGradeDiffers false (nothing to disagree with)',L({basicSalary:40000,paygrade:''}).storedGradeDiffers,false);
    // no basis
    const o=L({basicSalary:0,paygrade:'P5'});
    s.ok('an owner with no basic -> not ok, why "no-basis", zero limits, basis stored',!o.ok&&o.why==='no-basis'&&o.maxAmount===0&&o.cap===0&&o.basis==='stored'&&o.grade==='P5');
    s.ok('piece rate with no reference income -> no-basis',L({payType:'piece',basicSalary:50000}).why==='no-basis');
    const pc=L({payType:'piece',referenceIncome:45000,basicSalary:0});
    s.ok('piece rate with reference income 45,000 -> P2 on the reference (67,500)',pc.ok&&pc.grade==='P2'&&pc.basis==='reference'&&pc.basisAmount===45000&&pc.maxAmount===67500);
    s.ok('basis fields: kind and amount reported',L({basicSalary:40000}).basis==='salary'&&L({basicSalary:40000}).basisAmount===40000);
    s.ok('null / junk employee -> no-basis, no throw',P.ppolLoanLimits(null,{}).why==='no-basis'&&P.ppolLoanLimits('x',{}).why==='no-basis');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 6. THE LOAN PLAN ═════════════════════════
  s.section('ppolLoanPlan: installment = ceil(total / months), the cap, the maximum months');
  try{
    const plan=(e,amt,m,pol,ctx)=>P.ppolLoanPlan(EMP(e),amt,m,pol||{},Object.assign({today:TODAY,loans:[]},ctx||{}));
    // Employee A, P2, basic 40,001: limit 60,001, cap 8,000, 9 months
    const a=plan({basicSalary:40001,paygrade:'P2'},60001,null);
    s.ok('P2 60,001 over the suggested months: total 60,001, cap 8,000, minMonths ceil(7.5001)=8, months 8, installment ceil(7,500.125)=7,501',
      a.principal===60001&&a.total===60001&&a.limits.cap===8000&&a.minMonths===8&&a.suggestedMonths===8&&a.months===8&&a.installment===7501,J([a.principal,a.total,a.minMonths,a.months,a.installment]));
    s.ok('no problems, no reasons: ok, eligible and approvable',a.problems.length===0&&a.reasons.length===0&&a.ok&&a.eligible&&a.approvable);
    s.eq('the grade and the basis are reported',a.grade+' '+a.basisKind+' '+a.basisAmount,'P2 salary 40001');
    s.eq('per period (hand): monthly 7,501 · 15 days round(3,750.5)=3,751 · weekly round(7,501x12/52 = 1,731.0)=1,731',J(a.perPeriod),'{"monthly":7501,"fortnightly":3751,"weekly":1731}');
    s.eq('a monthly person: cycle installment 7,501, period base 40,001, after 32,500',J([a.cycle,a.cycleInstallment,a.takeHome.periodBase,a.takeHome.afterInstallment]),'["monthly",7501,40001,32500]');
    s.eq('limit exactly: 60,002 is over by one rupee -> over-limit, not approvable, not "eligible=false"',codes(plan({basicSalary:40001},60002,null).problems),'over-limit');
    const over=plan({basicSalary:40001},60002,null);
    s.ok('over-limit names the maximum (60,001) and the grade',/60,001/.test(over.problems[0].text)&&/P2/.test(over.problems[0].text)&&!over.approvable&&over.eligible);
    // explicit months
    const m9=plan({basicSalary:40001},60001,9);
    s.eq('9 months: ceil(60,001/9 = 6,666.78) = 6,667 (within the cap)',m9.installment+' '+m9.problems.length,'6667 0');
    s.eq('10 months on P2 (max 9): over-max-months',codes(plan({basicSalary:40001},60001,10).problems),'over-max-months');
    s.ok('over-max-months names the 9 months and the grade',/9 months/.test(plan({basicSalary:40001},60001,10).problems[0].text));
    ['0',0,-3,1.5,'x',NaN].forEach(m=>s.eq('months '+J(m)+' -> months-invalid, no installment',codes(plan({basicSalary:40001},60001,m).problems)+' '+plan({basicSalary:40001},60001,m).installment,'months-invalid null'));
    const m1=plan({basicSalary:40001},60001,1);
    s.ok('1 month: installment 60,001 is over the 8,000 cap -> over-cap, and the text names the 8 months it needs',codes(m1.problems)==='over-cap'&&/at least 8 months/.test(m1.problems[0].text)&&/8,000/.test(m1.problems[0].text),m1.problems[0]&&m1.problems[0].text);
    s.eq('months given as text "9" are read',plan({basicSalary:40001},60001,'9').months,9);
    // the cap edge: P1 basic 30,000, cap 6,000
    s.eq('cap edge: 18,000 over 3 months = 6,000 = the cap -> fine',codes(plan({basicSalary:30000},18000,3).problems),'');
    s.eq('cap edge: 18,001 over 3 months = ceil(6,000.33) = 6,001 > 6,000 -> over-cap',codes(plan({basicSalary:30000},18001,3).problems),'over-cap');
    s.eq('...and the minimum months for 18,001 is ceil(3.0002) = 4',plan({basicSalary:30000},18001,3).minMonths,4);
    s.eq('the full limit on P1: 30,000 over the suggested months: ceil(30,000/6,000)=5 months, 6,000 each',(r=>[r.minMonths,r.months,r.installment].join())(plan({basicSalary:30000},30000,null)),'5,5,6000');
    s.eq('30,000 over 6 months = 5,000 a month, still fine',plan({basicSalary:30000},30000,6).installment,5000);
    // even the longest term does not fit: P1 cap lowered to 10% = 3,000
    const tight=plan({basicSalary:30000},30000,null,TABLE(t=>{t.P1.maxInstallmentPct=10;}));
    s.ok('cap 3,000 on 30,000: minMonths 10 > max 6 -> no suggested months; months default to the maximum (6) and it is over-cap, saying the term cannot fit',
      tight.minMonths===10&&tight.suggestedMonths===null&&tight.months===6&&tight.installment===5000&&codes(tight.problems)==='over-cap'&&/longest term/.test(tight.problems[0].text),J([tight.minMonths,tight.suggestedMonths,tight.months,tight.installment,tight.problems]));
    // the amount
    [0,-5,1000.5,'1000.5','abc',null,undefined,NaN,'',[]].forEach(x=>{const r=plan({basicSalary:30000},x,null);s.ok('amount '+J(x)+' -> amount-invalid, nothing worked out',codes(r.problems)==='amount-invalid'&&r.installment===null&&r.principal===0&&r.perPeriod===null&&r.takeHome===null&&r.approvable===false);});
    s.eq('amount typed as text "1000" is read',plan({basicSalary:30000},'1000',null).principal,1000);
    s.eq('an amount of 1 rupee works (months 1, installment 1)',(r=>[r.principal,r.months,r.installment,codes(r.problems)].join())(plan({basicSalary:30000},1,null)),'1,1,1,');
    // no basis
    const nb=plan({basicSalary:0,paygrade:'P5'},10000,null);
    s.ok('an owner: no-basis problem, not approvable, no limits to compare to',codes(nb.problems)==='no-basis'&&!nb.approvable&&nb.limits.why==='no-basis');
    // interest
    const i25=plan({basicSalary:40001},40000,null,{loanRules:{oneActive:true,coolOffDays:30,interestPct:2.5}});
    s.ok('interest 2.5% on 40,000 = 1,000 flat; total 41,000; minMonths ceil(5.125)=6; installment ceil(6,833.33)=6,834',i25.interestAmount===1000&&i25.total===41000&&i25.minMonths===6&&i25.months===6&&i25.installment===6834,J([i25.interestAmount,i25.total,i25.minMonths,i25.installment]));
    s.eq('the limit is on the principal, not the total: 60,001 + 2.5% (1,500) is allowed on P2',codes(plan({basicSalary:40001},60001,9,{loanRules:{oneActive:true,coolOffDays:30,interestPct:2.5}}).problems),'');
    s.eq('with interest the cap is judged on the TOTAL: 18,000 + 10% = 19,800 over 3 months = 6,600 > 6,000',codes(plan({basicSalary:30000},18000,3,{loanRules:{oneActive:true,coolOffDays:30,interestPct:10}}).problems),'over-cap');
    s.eq('interest rounds half up once: 5 x 10% = 0.5 -> 1, total 6',(r=>r.interestAmount+','+r.total)(plan({basicSalary:30000},5,null,{loanRules:{oneActive:true,coolOffDays:30,interestPct:10}})),'1,6');
    s.eq('interest 0.1%: 12,345 x 0.1% = 12.345 -> 12',plan({basicSalary:30000},12345,null,{loanRules:{oneActive:true,coolOffDays:30,interestPct:0.1}}).interestAmount,12);
    s.eq('zero interest (the default): interestAmount 0, total = principal',(r=>r.interestAmount+','+r.total)(plan({basicSalary:30000},12345,null)),'0,12345');
    // cycles and take-home
    const wk=plan({basicSalary:40001,payCycle:'weekly',advanceBalance:2500},60001,null);
    s.eq('a weekly person: installment 7,501 -> 1,731 a week; the week pays round(40,001x12/52 = 9,231.0)=9,231; after 7,500; advance first 2,500',J([wk.cycle,wk.cycleInstallment,wk.takeHome.periodBase,wk.takeHome.afterInstallment,wk.takeHome.advanceFirst]),'["weekly",1731,9231,7500,2500]');
    const fn=plan({basicSalary:40001,payCycle:'fortnightly'},60001,null);
    s.eq('a 15-day person: installment 3,751; the half pays round(20,000.5)=20,001; after 16,250',J([fn.cycleInstallment,fn.takeHome.periodBase,fn.takeHome.afterInstallment]),'[3751,20001,16250]');
    s.eq('an unknown pay cycle is monthly',plan({basicSalary:40001,payCycle:'daily'},60001,null).cycle,'monthly');
    s.eq('a negative advance balance is not shown as an advance',plan({basicSalary:40001,advanceBalance:-5},1000,null).takeHome.advanceFirst,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('ppolLoanPlan: eligibility — service');
  try{
    const plan=(e,ctx,pol)=>P.ppolLoanPlan(EMP(e),10000,null,pol||{},Object.assign({today:TODAY,loans:[]},ctx||{}));
    const svc=(join,today)=>plan({basicSalary:30000,joinDate:join},{today});
    s.eq('exactly 6 months (joined 2026-06-07, today 2026-12-07): eligible',codes(svc('2026-06-07',TODAY).reasons),'');
    s.eq('one day short (joined 2026-06-08): service',codes(svc('2026-06-08',TODAY).reasons),'service');
    const sh=svc('2026-06-08',TODAY).reasons[0].text;
    s.ok('the text names the 6 months, the join date and the first eligible day 2026-12-08',/6 months/.test(sh)&&/2026-06-08/.test(sh)&&/2026-12-08/.test(sh),sh);
    s.eq('month-end joiner: joined 2026-08-31, today 2027-02-28 -> the 6th month is complete on the last day of February',codes(svc('2026-08-31','2027-02-28').reasons),'');
    s.eq('...but not the day before (2027-02-27)',codes(svc('2026-08-31','2027-02-27').reasons),'service');
    s.eq('...and the text says eligible from 2027-02-28',/2027-02-28/.test(svc('2026-08-31','2027-02-27').reasons[0].text),true);
    s.eq('leap year: joined 2028-08-31 -> 6 months complete on 2029-02-28 (no 29th)',codes(svc('2028-08-31','2029-02-28').reasons),'');
    s.eq('joined 2026-12-31 (today 2026-12-07, in the future): service, 0 months',codes(svc('2026-12-31',TODAY).reasons),'service');
    s.eq('a provisional join date (ctx flag): service-unknown, never a guess',codes(plan({basicSalary:30000,joinDate:'2020-01-01'},{joinDateProvisional:true}).reasons),'service-unknown');
    s.eq('a provisional join date (employee flag): service-unknown',codes(plan({basicSalary:30000,joinDate:'2020-01-01',provisional:true}).reasons),'service-unknown');
    s.eq('no join date: service-unknown',codes(plan({basicSalary:30000,joinDate:''}).reasons),'service-unknown');
    s.eq('a join date that is not a real day: service-unknown',codes(plan({basicSalary:30000,joinDate:'2026-02-30'}).reasons),'service-unknown');
    s.eq('no usable "today": service-unknown (it cannot be judged)',codes(plan({basicSalary:30000,joinDate:'2020-01-01'},{today:''}).reasons),'service-unknown');
    // P4 needs 12 months
    const p4=(join)=>P.ppolLoanPlan(EMP({basicSalary:90000,joinDate:join}),10000,null,{},{today:TODAY,loans:[]});
    s.eq('P4 needs 12 months: joined 2025-12-07 is exactly 12 -> eligible',codes(p4('2025-12-07').reasons),'');
    s.eq('P4: joined 2025-12-08 -> service',codes(p4('2025-12-08').reasons),'service');
    // P5 has no wait
    const p5=P.ppolLoanPlan(EMP({basicSalary:150001,joinDate:'',provisional:true}),10000,null,{},{today:TODAY,loans:[],joinDateProvisional:true});
    s.eq('P5 has no service rule: an unknown join date is not a reason',codes(p5.reasons),'');
    s.eq('the service rule can be edited: P1 at 0 months means no rule',codes(plan({basicSalary:30000,joinDate:'2026-12-01'},{},TABLE(t=>{t.P1.minServiceMonths=0;})).reasons),'');
    // ppolServiceMonths / ppolAddMonths directly
    s.eq('ppolServiceMonths same day -> 0',P.ppolServiceMonths('2026-12-07','2026-12-07'),0);
    s.eq('ppolServiceMonths 2026-01-31 -> 2026-02-28 = 1 (clamped)',P.ppolServiceMonths('2026-01-31','2026-02-28'),1);
    s.eq('ppolServiceMonths 2026-01-31 -> 2026-02-27 = 0',P.ppolServiceMonths('2026-01-31','2026-02-27'),0);
    s.eq('ppolServiceMonths 2026-01-31 -> 2026-03-30 = 1 (the 2nd month completes on the 31st)',P.ppolServiceMonths('2026-01-31','2026-03-30'),1);
    s.eq('ppolServiceMonths 2026-01-31 -> 2026-03-31 = 2',P.ppolServiceMonths('2026-01-31','2026-03-31'),2);
    s.eq('ppolServiceMonths across a year: 2025-11-15 -> 2026-01-15 = 2',P.ppolServiceMonths('2025-11-15','2026-01-15'),2);
    s.eq('ppolServiceMonths a future join date -> 0',P.ppolServiceMonths('2027-01-01','2026-12-07'),0);
    s.eq('ppolServiceMonths bad input -> null',J([P.ppolServiceMonths('x','2026-12-07'),P.ppolServiceMonths('2026-12-07',''),P.ppolServiceMonths(null,null)]),'[null,null,null]');
    s.eq('ppolAddMonths 2026-01-31 + 1 = 2026-02-28',P.ppolAddMonths('2026-01-31',1),'2026-02-28');
    s.eq('ppolAddMonths 2028-01-31 + 1 = 2028-02-29 (leap)',P.ppolAddMonths('2028-01-31',1),'2028-02-29');
    s.eq('ppolAddMonths 2024-02-29 + 12 = 2025-02-28',P.ppolAddMonths('2024-02-29',12),'2025-02-28');
    s.eq('ppolAddMonths 2026-11-30 + 3 = 2027-02-28',P.ppolAddMonths('2026-11-30',3),'2027-02-28');
    s.eq('ppolAddMonths 2026-12-15 + 1 = 2027-01-15 (year turns)',P.ppolAddMonths('2026-12-15',1),'2027-01-15');
    s.eq('ppolAddMonths 2026-01-15 - 2 = 2025-11-15',P.ppolAddMonths('2026-01-15',-2),'2025-11-15');
    s.eq('ppolAddMonths bad input -> ""',P.ppolAddMonths('nope',1)+P.ppolAddMonths('2026-01-01',1.5)+P.ppolAddMonths('2026-01-01','1'),'');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('ppolLoanPlan: eligibility — one active loan, and the wait after one finishes');
  try{
    const plan=(loans,e,pol)=>P.ppolLoanPlan(EMP(e||{basicSalary:30000}),10000,null,pol||{},{today:TODAY,loans});
    ['active','paused','pending'].forEach(st=>s.eq('a '+st+' loan -> existing-loan',codes(plan([LOAN({status:st})]).reasons),'existing-loan'));
    s.ok('the text says which kind (active)',/active/.test(plan([LOAN({status:'active'})]).reasons[0].text));
    ['removed','rejected','completed'].forEach(st=>s.eq('a '+st+' loan alone does not count as existing',codes(plan([LOAN({status:st,completedAt:MS(2025,1,1,7)})]).reasons.filter(r=>r.code==='existing-loan')),''));
    s.eq('a balance with no loan record (a legacy balance) -> existing-loan',codes(plan([],{basicSalary:30000,loanBalance:20000}).reasons),'existing-loan');
    s.ok('...and the text says there is no record',/no record/.test(plan([],{basicSalary:30000,loanBalance:20000}).reasons[0].text));
    s.eq('a balance next to a COMPLETED record only -> still existing-loan (the record is not a blocking one)',codes(plan([LOAN({status:'completed',completedAt:MS(2025,1,1,7)})],{basicSalary:30000,loanBalance:500}).reasons),'existing-loan');
    s.eq('a zero balance with no loans -> nothing',codes(plan([]).reasons),'');
    s.eq('with the rule off (oneActive false) an active loan is not a reason',codes(plan([LOAN({status:'active'})],null,{loanRules:{oneActive:false,coolOffDays:30,interestPct:0}}).reasons),'');
    s.eq('...and neither is a balance with no record',codes(plan([],{basicSalary:30000,loanBalance:900},{loanRules:{oneActive:false,coolOffDays:30,interestPct:0}}).reasons),'');
    s.eq("another person's loan does not count",codes(plan([LOAN({employeeId:'e2',status:'active'})]).reasons),'');
    s.eq('a record with no employeeId is taken as this person\'s (the caller passes theirs)',codes(plan([LOAN({employeeId:undefined,status:'active'})]).reasons),'existing-loan');
    s.eq('a non-list of loans is read as none',codes(P.ppolLoanPlan(EMP({basicSalary:30000}),10000,null,{},{today:TODAY,loans:'x'}).reasons),'');
    s.eq('no ctx at all -> no throw, and the unjudgeable service rule says so',codes(P.ppolLoanPlan(EMP({basicSalary:30000}),10000,null,{}).reasons),'service-unknown');
    // cool-off: today 2026-12-07 PKT. completed on day D: wait ends D+30.
    const done=(ms)=>plan([LOAN({status:'completed',completedAt:ms})]);
    s.eq('finished 2026-11-06 (31 days ago): no wait left',codes(done(MS(2026,11,6,7)).reasons),'');
    s.eq('finished 2026-11-07 (30 days ago): the 30 days are done',codes(done(MS(2026,11,7,7)).reasons),'');
    s.eq('finished 2026-11-08 (29 days ago): cool-off',codes(done(MS(2026,11,8,7)).reasons),'cool-off');
    s.ok('the text names the finish day and the day the wait ends (2026-12-08)',/2026-11-08/.test(done(MS(2026,11,8,7)).reasons[0].text)&&/2026-12-08/.test(done(MS(2026,11,8,7)).reasons[0].text),done(MS(2026,11,8,7)).reasons[0].text);
    // PKT midnight: 2026-11-07 19:30 UTC is 00:30 on the 8th in Pakistan -> finished on the 8th -> 29 days
    s.eq('finished at 19:30 UTC on 7 Nov = 00:30 PKT on 8 Nov: counted as the 8th (29 days) -> cool-off',codes(done(MS(2026,11,7,19,30)).reasons),'cool-off');
    s.eq('finished at 18:59 UTC on 7 Nov = 23:59 PKT on the 7th (30 days) -> clear',codes(done(MS(2026,11,7,18,59)).reasons),'');
    s.eq('finished today -> cool-off',codes(done(MS(2026,12,7,5)).reasons),'cool-off');
    s.eq('a finish date given as an ISO text is read (2026-11-08T07:00:00Z -> 29 days)',codes(done('2026-11-08T07:00:00Z').reasons),'cool-off');
    s.eq('a finish date given as a Firestore-like {seconds}',codes(done({seconds:MS(2026,11,8,7)/1000}).reasons),'cool-off');
    s.eq('a finish date given as an object with toMillis()',codes(done({toMillis:()=>MS(2026,11,8,7)}).reasons),'cool-off');
    s.eq('a completed loan with NO completedAt -> finish-unknown (overridable), not a guess',codes(done(undefined).reasons),'finish-unknown');
    s.eq('...also for null, 0 and junk text',[null,0,'soon'].map(x=>codes(done(x).reasons)).join(),'finish-unknown,finish-unknown,finish-unknown');
    s.eq('two finished loans: the LATEST decides (old clear, recent 10 days ago -> cool-off)',codes(plan([LOAN({_id:'a',status:'completed',completedAt:MS(2025,1,1,7)}),LOAN({_id:'b',status:'completed',completedAt:MS(2026,11,27,7)})]).reasons),'cool-off');
    s.eq('an old finished loan with a date and one with none -> only finish-unknown (the dated one is long ago)',codes(plan([LOAN({_id:'a',status:'completed',completedAt:MS(2025,1,1,7)}),LOAN({_id:'b',status:'completed'})]).reasons),'finish-unknown');
    s.eq('a removed loan never starts a wait',codes(plan([LOAN({status:'removed',completedAt:MS(2026,12,1,7)})]).reasons),'');
    s.eq('a rejected loan never starts a wait',codes(plan([LOAN({status:'rejected',completedAt:MS(2026,12,1,7)})]).reasons),'');
    s.eq('a wait of 0 days switches the rule off (even an unknown finish date)',codes(plan([LOAN({status:'completed'})],null,{loanRules:{oneActive:true,coolOffDays:0,interestPct:0}}).reasons),'');
    s.eq('a longer wait (45 days): 29 days after is still waiting; 45 days after is clear',codes(done(MS(2026,11,8,7)).reasons)+'|'+codes(plan([LOAN({status:'completed',completedAt:MS(2026,10,23,7)})],null,{loanRules:{oneActive:true,coolOffDays:45,interestPct:0}}).reasons),'cool-off|');
    s.eq('an active loan AND a recent finish give both reasons, in order',codes(plan([LOAN({_id:'a',status:'completed',completedAt:MS(2026,12,1,7)}),LOAN({_id:'b',status:'active'})]).reasons),'existing-loan,cool-off');
    s.ok('eligible is false and approvable stays true when only a reason is present',(r=>!r.eligible&&r.approvable&&!r.ok)(plan([LOAN({status:'active'})])));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 7. LEGACY ═════════════════════════
  s.section('ppolIsLegacy and ppolLoanSuggestLegacy');
  try{
    s.ok('a loan with none of the three calculated fields is legacy',P.ppolIsLegacy({_id:'l',totalAmount:1})===true);
    s.ok('any one calculated field makes it not legacy',['calcInstallment','calcMonths','gradeAtApproval'].every(f=>P.ppolIsLegacy({[f]:f==='gradeAtApproval'?'P2':5})===false));
    s.ok('null / undefined / empty-text calculated fields count as none',P.ppolIsLegacy({calcInstallment:null,calcMonths:undefined,gradeAtApproval:''})===true);
    s.ok('no loan at all is legacy',P.ppolIsLegacy(null)===true&&P.ppolIsLegacy(undefined)===true);
    // Employee A P2, basic 40,001: cap 8,000, max months 9
    const sug=(rem,e)=>P.ppolLoanSuggestLegacy({remainingBalance:rem},EMP(e||{basicSalary:40001}),{});
    s.eq('remaining 54,000: ceil(54,000/9)=6,000 <= cap 8,000 -> 6,000 a month for 9 months, not over the cap',J(sug(54000)),'{"installment":6000,"months":9,"cap":8000,"overCap":false,"why":""}');
    s.eq('remaining 90,000: need 10,000 > cap 8,000 -> 8,000 a month, ceil(11.25)=12 months, overCap',J(sug(90000)),'{"installment":8000,"months":12,"cap":8000,"overCap":true,"why":""}');
    s.eq('remaining 72,000: need exactly 8,000 = cap -> 8,000, 9 months, NOT over the cap',J(sug(72000)),'{"installment":8000,"months":9,"cap":8000,"overCap":false,"why":""}');
    s.eq('remaining 72,001: need ceil(8,000.11)=8,001 > cap -> 8,000 a month, 10 months, overCap',J(sug(72001)),'{"installment":8000,"months":10,"cap":8000,"overCap":true,"why":""}');
    s.eq('remaining 10: ceil(10/9)=2 -> 2 a month, 5 months',J(sug(10)),'{"installment":2,"months":5,"cap":8000,"overCap":false,"why":""}');
    s.eq('remaining 1: at least 1 a month, 1 month',J(sug(1)),'{"installment":1,"months":1,"cap":8000,"overCap":false,"why":""}');
    s.eq('remaining 100.4 rounds once to 100: ceil(100/9)=12 a month, ceil(8.33)=9 months',J(sug(100.4)),'{"installment":12,"months":9,"cap":8000,"overCap":false,"why":""}');
    s.eq('nothing left (0 / negative / missing) -> 0 a month, why nothing-left',[sug(0),sug(-50),sug(undefined)].map(x=>x.installment+x.why).join(),'0nothing-left,0nothing-left,0nothing-left');
    s.eq('an owner with no basic -> no installment, why no-basis',J(sug(54000,{basicSalary:0})),'{"installment":null,"months":null,"cap":null,"overCap":false,"why":"no-basis"}');
    s.eq('a P1 person (basic 30,000, 6 months, cap 6,000): remaining 24,000 -> ceil(4,000)=4,000 for 6 months',J(sug(24000,{basicSalary:30000})),'{"installment":4000,"months":6,"cap":6000,"overCap":false,"why":""}');
    s.eq('...remaining 60,000 -> need 10,000 > cap 6,000: 6,000 a month for 10 months, overCap',J(sug(60000,{basicSalary:30000})),'{"installment":6000,"months":10,"cap":6000,"overCap":true,"why":""}');
    s.eq('a cap that is not even 1 rupee -> null, why cap-zero',sug(500,{basicSalary:4,paygrade:'P1'},{}).why,'cap-zero');
    s.eq('the suggestion uses the COMPUTED grade: stored P5 but basic 30,000 -> the P1 row (6 months)',sug(60000,{basicSalary:30000,paygrade:'P5'}).months,10);
    s.eq('the suggestion uses the table that is in force (P1 18 months)',J(P.ppolLoanSuggestLegacy({remainingBalance:54000},EMP({basicSalary:30000}),TABLE(t=>{t.P1.maxMonths=18;t.P1.maxInstallmentPct=30;}))),'{"installment":3000,"months":18,"cap":9000,"overCap":false,"why":""}');
    s.ok('a null loan is read as nothing left, no throw',P.ppolLoanSuggestLegacy(null,EMP({basicSalary:40001}),{}).why==='nothing-left');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 8. ALLOCATION AND CARRY-IN ═════════════════════════
  s.section('ppolAllocate: the decided order when pay is short (advance, then loan, then purchases)');
  try{
    const items={advance:{due:5000},loan:{due:3000},purchases:{due:2000}};
    const al=(avail,ord,it)=>{const r=P.ppolAllocate(avail,it||items,ord);return[r.advance,r.loan,r.purchases].map(x=>x.taken+'/'+x.short).join(' ')+' left '+r.left;};
    s.eq('plenty of pay (12,000 for 10,000 of dues): everything taken, 2,000 left',al(12000),'5000/0 3000/0 2000/0 left 2000');
    s.eq('exactly the dues (10,000): all taken, nothing left',al(10000),'5000/0 3000/0 2000/0 left 0');
    s.eq('the decided order with 7,000: advance 5,000 in full, loan 2,000 (1,000 short), purchases nothing (2,000 short)',al(7000,['advance','loan','purchases']),'5000/0 2000/1000 0/2000 left 0');
    s.eq('with 4,000 the advance alone eats it: 4,000 taken, 1,000 of it short, loan and purchases wholly short',al(4000),'4000/1000 0/3000 0/2000 left 0');
    s.eq('with no order given -> the decided order',al(7000,undefined),al(7000,['advance','loan','purchases']));
    // all six permutations, available 4,000 (hand worked above)
    const perms={'advance,loan,purchases':'4000/1000 0/3000 0/2000','advance,purchases,loan':'4000/1000 0/3000 0/2000','loan,advance,purchases':'1000/4000 3000/0 0/2000',
      'loan,purchases,advance':'0/5000 3000/0 1000/1000','purchases,advance,loan':'2000/3000 0/3000 2000/0','purchases,loan,advance':'0/5000 2000/1000 2000/0'};
    Object.keys(perms).forEach(k=>s.eq('4,000 available, order '+k,al(4000,k.split(',')).replace(/ left 0$/,''),perms[k]));
    // conservation over a grid of orders x availables x dues
    const orders=Object.keys(perms).map(k=>k.split(','));
    let badSum=0,badOver=0,badShort=0,n=0;
    [0,1,999,1000,2500,5000,7999,8000,10000,10001,99999].forEach(av=>orders.forEach(o=>[[5000,3000,2000],[0,0,0],[100,0,7],[1,1,1],[9000,0,0],[0,4000,6000]].forEach(d=>{
      const r=P.ppolAllocate(av,{advance:{due:d[0]},loan:{due:d[1]},purchases:{due:d[2]}},o);n++;
      const tk=r.advance.taken+r.loan.taken+r.purchases.taken;
      if(tk+r.left!==av)badSum++;
      if(tk>av||r.advance.taken>r.advance.due||r.loan.taken>r.loan.due||r.purchases.taken>r.purchases.due)badOver++;
      if(r.advance.short!==r.advance.due-r.advance.taken||r.loan.short!==r.loan.due-r.loan.taken||r.purchases.short!==r.purchases.due-r.purchases.taken)badShort++;
    })));
    s.ok('over '+n+' cases: taken + left = available, nothing taken above its due or above the pay, short = due - taken',badSum===0&&badOver===0&&badShort===0,J([badSum,badOver,badShort]));
    // junk
    s.eq('a negative or missing pay takes nothing: -5 and undefined',al(-5)+'|'+al(undefined),'0/5000 0/3000 0/2000 left 0|0/5000 0/3000 0/2000 left 0');
    s.eq('a fractional pay is cut DOWN (7,000.9 -> 7,000), never up',al(7000.9),al(7000));
    s.eq('a fractional due is cut down (loan 2,999.9 -> 2,999)',P.ppolAllocate(10000,{advance:{due:0},loan:{due:2999.9},purchases:{due:0}}).loan.due,2999);
    s.eq('a negative due counts as 0',P.ppolAllocate(10000,{advance:{due:-4},loan:{due:'x'},purchases:{due:null}}).advance.due,0);
    s.eq('missing items are 0 dues, not a throw',(r=>r.left)(P.ppolAllocate(500,{},undefined)),500);
    s.eq('null items -> every due is 0, nothing taken',(r=>r.advance.taken+r.loan.taken+r.purchases.taken+' left '+r.left)(P.ppolAllocate(7000,null,['advance','loan','purchases'])),'0 left 7000');
    ['loan,advance',['loan','advance'],['advance','advance','loan'],'x',null,{}].forEach(o=>s.eq('an order that is not a permutation ('+J(o)+') -> the decided order',al(7000,o),al(7000,['advance','loan','purchases'])));
    s.eq('a policy object is accepted for the order',al(4000,{deductionOrder:['loan','advance','purchases']}),al(4000,['loan','advance','purchases']));
    s.eq('the order used is returned',P.ppolAllocate(100,items,['purchases','loan','advance']).order.join(),'purchases,loan,advance');
    const frozen=Object.freeze({advance:Object.freeze({due:5}),loan:Object.freeze({due:3}),purchases:Object.freeze({due:2})});
    let th='';try{P.ppolAllocate(6,frozen,Object.freeze(['advance','loan','purchases']));}catch(e){th=String(e);}
    s.eq('frozen inputs are read without being written to',th,'');

    s.section('ppolCarryIn: what an earlier PAID payslip left short');
    const SLIP=(id,s0,e0,loanShort,purShort,x)=>Object.assign({_id:id,employeeId:'e1',status:'paid',cycle:'fortnightly',periodStart:s0,periodEnd:e0,deductionDetail:{loan:{short:loanShort},purchases:{short:purShort}}},x||{});
    const per=(start)=>({periodStart:start,periodEnd:P.ppolAddMonths?undefined:undefined});
    const ci=(slips,start,extra)=>J(P.ppolCarryIn(slips,Object.assign({periodStart:start},extra||{})));
    s.eq('the adjacent earlier 15-day slip (ends the 15th, new period starts the 16th) is read',ci([SLIP('s1','2026-11-01','2026-11-15',500,200)],'2026-11-16'),'{"loan":500,"purchases":200,"fromSlipId":"s1"}');
    s.eq('a slip that ENDS on the day the period starts is not "before" it',ci([SLIP('s1','2026-11-16','2026-11-30',500,200)],'2026-11-30'),'{"loan":0,"purchases":0,"fromSlipId":""}');
    s.eq('...a slip ending the day before is',ci([SLIP('s1','2026-11-16','2026-11-30',500,200)],'2026-12-01'),'{"loan":500,"purchases":200,"fromSlipId":"s1"}');
    s.eq('no earlier slip -> nothing carried',ci([],'2026-11-16'),'{"loan":0,"purchases":0,"fromSlipId":""}');
    s.eq('not a list / null -> nothing, no throw',ci(null,'2026-11-16')+ci('x','2026-11-16'),'{"loan":0,"purchases":0,"fromSlipId":""}{"loan":0,"purchases":0,"fromSlipId":""}');
    s.eq('a period with no start day -> nothing',J(P.ppolCarryIn([SLIP('s1','2026-11-01','2026-11-15',500,0)],{})),'{"loan":0,"purchases":0,"fromSlipId":""}');
    s.eq('a period of null -> nothing',J(P.ppolCarryIn([SLIP('s1','2026-11-01','2026-11-15',500,0)],null)),'{"loan":0,"purchases":0,"fromSlipId":""}');
    s.eq('the slip with the LATEST end before the period is the one read (not an older, bigger one)',ci([SLIP('old','2026-10-01','2026-10-15',9000,9000),SLIP('new','2026-11-01','2026-11-15',700,0)],'2026-11-16'),'{"loan":700,"purchases":0,"fromSlipId":"new"}');
    s.eq('...in any order of the list',ci([SLIP('new','2026-11-01','2026-11-15',700,0),SLIP('old','2026-10-01','2026-10-15',9000,9000)],'2026-11-16'),'{"loan":700,"purchases":0,"fromSlipId":"new"}');
    s.eq('a later slip (starts at or after the period) is ignored',ci([SLIP('late','2026-12-01','2026-12-15',1,1),SLIP('s1','2026-11-01','2026-11-15',700,0)],'2026-11-16'),'{"loan":700,"purchases":0,"fromSlipId":"s1"}');
    ['draft','approved','removed',undefined].forEach(st=>s.eq('a '+st+' slip is not read (only PAID counts): the older paid one is',ci([SLIP('d','2026-11-01','2026-11-15',999,999,{status:st}),SLIP('p','2026-10-16','2026-10-31',300,0)],'2026-11-16'),'{"loan":300,"purchases":0,"fromSlipId":"p"}'));
    s.eq('a slip from before Phase C (no deductionDetail) carries 0 and still counts as the latest — an older slip is NOT reached past it',
      ci([{_id:'legacy',employeeId:'e1',status:'paid',cycle:'fortnightly',periodStart:'2026-11-01',periodEnd:'2026-11-15'},SLIP('older','2026-10-16','2026-10-31',800,0)],'2026-11-16'),'{"loan":0,"purchases":0,"fromSlipId":"legacy"}');
    s.eq('a slip with a detail but no `short` carries 0',ci([SLIP('s1','2026-11-01','2026-11-15',undefined,undefined)],'2026-11-16'),'{"loan":0,"purchases":0,"fromSlipId":"s1"}');
    s.eq('a negative / junk short is 0',ci([SLIP('s1','2026-11-01','2026-11-15',-50,'x')],'2026-11-16'),'{"loan":0,"purchases":0,"fromSlipId":"s1"}');
    s.eq('a fractional short is rounded once (250.4 -> 250)',ci([SLIP('s1','2026-11-01','2026-11-15',250.4,0)],'2026-11-16'),'{"loan":250,"purchases":0,"fromSlipId":"s1"}');
    s.eq('the loan and the purchases shortfalls are read separately',ci([SLIP('s1','2026-11-01','2026-11-15',0,1234)],'2026-11-16'),'{"loan":0,"purchases":1234,"fromSlipId":"s1"}');
    s.eq("another person's slip is ignored when the period names its employee",ci([SLIP('x','2026-11-01','2026-11-15',500,0,{employeeId:'e2'})],'2026-11-16',{employeeId:'e1'}),'{"loan":0,"purchases":0,"fromSlipId":""}');
    s.eq('a monthly slip (ends the 30th) is before a 15-day period starting the 1st of the next month',ci([SLIP('m','2026-11-01','2026-11-30',400,0,{cycle:'monthly'})],'2026-12-01'),'{"loan":400,"purchases":0,"fromSlipId":"m"}');
    s.eq('two slips ending the same day: the later start wins, then the larger id',ci([SLIP('a','2026-11-09','2026-11-15',1,0,{cycle:'weekly'}),SLIP('b','2026-11-01','2026-11-15',2,0)],'2026-11-16'),'{"loan":1,"purchases":0,"fromSlipId":"a"}');
    s.eq('a slip with no end day and no helper to place it is ignored (standalone)',ci([{_id:'x',status:'paid',month:'2026-10',deductionDetail:{loan:{short:5}}}],'2026-11-16'),'{"loan":0,"purchases":0,"fromSlipId":""}');
    s.eq('a slip with the id on `id` is reported by it',ci([SLIP(undefined,'2026-11-01','2026-11-15',5,0,{id:'zz'})],'2026-11-16'),'{"loan":5,"purchases":0,"fromSlipId":"zz"}');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 9. DISCOUNT ═════════════════════════
  s.section('ppolDiscountFor / ppolDiscountPrice');
  try{
    s.eq('the ladder: P1 10 · P2 15 · P3 20 · P4 25 · P5 25',['P1','P2','P3','P4','P5'].map(g=>P.ppolDiscountFor(g,{})).join(),'10,15,20,25,25');
    s.eq('an unknown / empty / odd grade -> null',[P.ppolDiscountFor('P6',{}),P.ppolDiscountFor('',{}),P.ppolDiscountFor(null,{}),P.ppolDiscountFor('p1',{}),P.ppolDiscountFor('constructor',{})].map(String).join(),'null,null,null,null,null');
    s.eq('an edited ladder is used',P.ppolDiscountFor('P3',{discountLadder:{P1:1,P2:2,P3:33,P4:4,P5:5}}),33);
    s.eq('a broken ladder is the default',P.ppolDiscountFor('P3',{discountLadder:{P1:1,P2:2,P3:133,P4:4,P5:5}}),20);
    const dp=(p,pct)=>J(P.ppolDiscountPrice(p,pct));
    s.eq('4,995 at 15%: 749.25 -> 749 off, 4,246 to pay',dp(4995,15),'{"discount":749,"final":4246}');
    s.eq('4,999 at 25%: 1,249.75 -> 1,250 off, 3,749 to pay',dp(4999,25),'{"discount":1250,"final":3749}');
    s.eq('5 at 10%: 0.5 rounds half up -> 1 off, 4 to pay',dp(5,10),'{"discount":1,"final":4}');
    s.eq('1,000 at 10%: exactly 100',dp(1000,10),'{"discount":100,"final":900}');
    s.eq('0% takes nothing',dp(1999,0),'{"discount":0,"final":1999}');
    s.eq('100% takes everything',dp(1999,100),'{"discount":1999,"final":0}');
    s.eq('a price of 0',dp(0,25),'{"discount":0,"final":0}');
    s.eq('the discount is the only rounded figure: 1,001 at 20% = 200.2 -> 200, final 801',dp(1001,20),'{"discount":200,"final":801}');
    s.eq('a price typed as text is read',dp('2000',25),'{"discount":500,"final":1500}');
    [-1,NaN,null,'',undefined,true,'abc'].forEach(p=>s.eq('price '+String(p)+' -> null',dp(p,10),'null'));
    [1.5,-1,101,'10',null,NaN,undefined].forEach(x=>s.eq('percent '+String(x)+' -> null',dp(1000,x),'null'));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 10. THE REGRADE PLAN ═════════════════════════
  s.section('ppolGradeEffects and ppolRegradePlan');
  try{
    const NAMES={A:'Employee A',B:'Employee B'};
    const B=EMP({_id:'b',name:NAMES.B,basicSalary:40001,paygrade:'P1'});
    // B: P1 -> P2 on 40,001. before: 1.0x = 40,001, cap floor(8,000.2) = 8,000. after: 1.5x = 60,001, cap 8,000. discount 10 -> 15.
    const fx=P.ppolGradeEffects(B,'P1','P2',{},{},[]);
    s.eq('effects of B P1 -> P2 on 40,001',J(fx),'{"loanLimitBefore":40001,"loanLimitAfter":60001,"capBefore":8000,"capAfter":8000,"discountBefore":10,"discountAfter":15,"activeLoanOverCap":false,"pendingLoan":false}');
    const over=P.ppolGradeEffects(B,'P1','P2',{},{},[{employeeId:'b',status:'active',calcInstallment:9000},{employeeId:'b',status:'pending'}]);
    s.ok('an ACTIVE calculated loan with an installment (9,000) above the new cap (8,000) is flagged; a pending loan is noted',over.activeLoanOverCap===true&&over.pendingLoan===true);
    s.eq('an installment equal to the cap (8,000) is not over it',P.ppolGradeEffects(B,'P1','P2',{},{},[{employeeId:'b',status:'active',calcInstallment:8000}]).activeLoanOverCap,false);
    s.eq('a legacy loan (no calcInstallment) is never "over the cap" — it keeps its terms',P.ppolGradeEffects(B,'P1','P2',{},{},[{employeeId:'b',status:'active',monthlyDeduction:99999}]).activeLoanOverCap,false);
    s.eq('a paused or completed loan is not flagged',P.ppolGradeEffects(B,'P1','P2',{},{},[{employeeId:'b',status:'paused',calcInstallment:9999},{employeeId:'b',status:'completed',calcInstallment:9999}]).activeLoanOverCap,false);
    s.eq("someone else's loan is not flagged",P.ppolGradeEffects(B,'P1','P2',{},{},[{employeeId:'zz',status:'active',calcInstallment:9999}]).activeLoanOverCap,false);
    const dn=P.ppolGradeEffects(EMP({_id:'c',basicSalary:70001,paygrade:'P4'}),'P4','P3',{},{},[]);
    s.eq('a move DOWN: P4 -> P3 on 70,001: limit 210,003 -> 140,002, cap 17,500 (25% = 17,500.25) -> 14,000 (20% = 14,000.2), discount 25 -> 20',J([dn.loanLimitBefore,dn.loanLimitAfter,dn.capBefore,dn.capAfter,dn.discountBefore,dn.discountAfter]),'[210003,140002,17500,14000,25,20]');
    const nog=P.ppolGradeEffects(EMP({_id:'d',basicSalary:40001,paygrade:''}),'','P2',{},{},[]);
    s.ok('no previous grade: "before" figures are null, "after" are worked out',nog.loanLimitBefore===null&&nog.capBefore===null&&nog.discountBefore===null&&nog.loanLimitAfter===60001);
    const stored=P.ppolGradeEffects(EMP({_id:'e',basicSalary:0,paygrade:'P5'}),'P5','P5',{},{},[]);
    s.ok('no basis: limits null (nothing to base them on), the discount still reads from the grade',stored.loanLimitAfter===null&&stored.capAfter===null&&stored.discountAfter===25);
    // the policy before and after can differ (a table edit)
    const polNew=TABLE(t=>{t.P2.maxMultiple=2;});
    s.eq('before uses the OLD policy, after the NEW one (P2 table 1.5 -> 2.0 on 40,001)',(r=>r.loanLimitAfter+','+r.loanLimitBefore)(P.ppolGradeEffects(B,'P2','P2',{},polNew,[])),'80002,60001');

    // the plan
    const emps=[
      EMP({_id:'a',name:'Employee A',basicSalary:34000,paygrade:'P1'}),                 // stays P1
      EMP({_id:'b',name:'Employee B',basicSalary:40001,paygrade:'P1'}),                 // P1 -> P2
      EMP({_id:'c',name:'Employee C',basicSalary:90000,paygrade:'P1',status:'inactive'}),// skipped: inactive
      EMP({_id:'d',name:'Owner D',basicSalary:0,paygrade:'P5'}),                         // stored: kept
      EMP({_id:'e',name:'Employee E',payType:'piece',basicSalary:0,paygrade:'P2'}),      // piece, no reference: kept
      EMP({_id:'f',name:'Employee F',payType:'piece',referenceIncome:120000,basicSalary:0,paygrade:'P2'}), // piece reference -> P5
      EMP({_id:'g',name:'employee G',basicSalary:100000,paygrade:''}),                  // none -> P4 (edge 100,000)
      EMP({_id:'h',name:'Employee H',basicSalary:100001,paygrade:'P4'})                  // P4 -> P5 (edge)
    ];
    const plan=P.ppolRegradePlan(emps,{},{});
    s.eq('movers: B P1>P2, F P2>P5, G ""→P4, H P4>P5 (ordered by name, case-blind: Employee B, Employee F, employee G, Employee H)',plan.rows.map(r=>r.name.replace(/^e/,'E')+' '+r.from+'>'+r.to+' '+r.basis+' '+r.amount).join(' | '),'Employee B P1>P2 salary 40001 | Employee F P2>P5 reference 120000 | Employee G "">P4 salary 100000 | Employee H P4>P5 salary 100001'.replace('""','' ));
    s.eq('Employee A (34,000, already P1) is unchanged: counted once',plan.unchanged,1);
    s.eq('skipped: C inactive, D owner (stored basis), E piece with no reference (stored basis)',plan.skipped.map(x=>x.id+':'+x.why).join(),'c:inactive,d:stored-basis,e:stored-basis');
    s.ok('every row carries an effects object',plan.rows.every(r=>r.effects&&typeof r.effects==='object'&&'loanLimitAfter' in r.effects));
    s.eq('B\'s row effects: the same as ppolGradeEffects',J(plan.rows[0].effects),J(fx));
    s.ok('the signature is a stable text, the same twice',typeof plan.signature==='string'&&plan.signature.length>4&&plan.signature===P.ppolRegradePlan(emps,{},{}).signature);
    s.ok('the signature does not depend on the order of the list',P.ppolRegradePlan(emps.slice().reverse(),{},{}).signature===plan.signature);
    s.ok('an inactive person moving would change nothing (still skipped)',P.ppolRegradePlan(emps.filter(e=>e._id!=='c'),{},{}).signature===plan.signature);
    // signature moves with any input of a row, or the bands
    const sig=(list,pol)=>P.ppolRegradePlan(list,pol||{},{}).signature;
    const mod=(id,patch)=>emps.map(e=>e._id===id?Object.assign({},e,patch):e);
    s.ok('a mover\'s salary changes (still the same band): the signature changes',sig(mod('b',{basicSalary:40002}))!==plan.signature);
    s.ok('a mover\'s stored grade changes: the signature changes',sig(mod('b',{paygrade:'P3'}))!==plan.signature);
    s.ok('an unchanged person starts to move (A raised to 40,000): the signature changes',sig(mod('a',{basicSalary:40000}))!==plan.signature);
    s.ok('a mover stops moving (B already P2): the signature changes',sig(mod('b',{paygrade:'P2'}))!==plan.signature);
    s.ok('a new mover appears: the signature changes',sig(emps.concat([EMP({_id:'z',name:'Employee Z',basicSalary:60000,paygrade:'P2'})]))!==plan.signature);
    s.ok('the bands change: the signature changes (P1 up to 30,000)',sig(emps,{paygrades:{P1:{salaryMax:30000},P2:{salaryMax:50000},P3:{salaryMax:70000},P4:{salaryMax:100000}}})!==plan.signature);
    s.ok('the bands change but nobody who matters moves differently (P3 up to 71,000, nobody near): the plan has the same rows but the signature changes — an apply under other bands must be refused',
      sig(emps,{paygrades:{P1:{salaryMax:35000},P2:{salaryMax:50000},P3:{salaryMax:71000},P4:{salaryMax:100000}}})!==plan.signature
      &&J(P.ppolRegradePlan(emps,{paygrades:{P1:{salaryMax:35000},P2:{salaryMax:50000},P3:{salaryMax:71000},P4:{salaryMax:100000}}},{}).rows.map(r=>r.employeeId))===J(plan.rows.map(r=>r.employeeId)));
    s.ok('a person who does not move changes salary inside their band: the signature is the same (the plan is the same)',sig(mod('a',{basicSalary:34001}))===plan.signature);
    // a changed policy: P1 up to 30,000, P2 up to 45,000 (so 40,001 is still P2; 34,000 is P2 now)
    const polNew2={paygrades:{P1:{salaryMax:30000},P2:{salaryMax:45000},P3:{salaryMax:70000},P4:{salaryMax:100000}}};
    const p2=P.ppolRegradePlan(emps,polNew2,{polOld:{}});
    s.eq('with P1 up to 30,000: A (34,000) now moves P1>P2 and B stays a mover P1>P2; H (100,001) and F still P5',p2.rows.map(r=>r.employeeId+':'+r.from+'>'+r.to).join(),'a:P1>P2,b:P1>P2,f:P2>P5,g:>P4,h:P4>P5');
    s.eq('the first-run case: pol and polOld the same',P.ppolRegradePlan(emps,{},{polOld:{}}).signature,plan.signature);
    // effects use opts.loans
    const withLoan=P.ppolRegradePlan(emps,{},{loans:[{employeeId:'h',status:'active',calcInstallment:99999},{employeeId:'b',status:'pending'}]});
    s.ok('opts.loans feed the effects: H has an active calc loan over its cap, B a pending loan',withLoan.rows.find(r=>r.employeeId==='h').effects.activeLoanOverCap===true&&withLoan.rows.find(r=>r.employeeId==='b').effects.pendingLoan===true);
    // odd lists
    s.eq('no employees -> an empty plan',J(P.ppolRegradePlan([],{},{}).rows)+P.ppolRegradePlan(null,{},{}).unchanged,'[]0');
    s.eq('a record with no id is skipped, named',P.ppolRegradePlan([{name:'No id',basicSalary:40001}],{},{}).skipped[0].why,'no-id');
    s.eq('junk entries in the list are ignored',P.ppolRegradePlan([null,'x',7,EMP({_id:'a',basicSalary:34000,paygrade:'P1'})],{},{}).unchanged,1);
    s.eq('the id may be on `id` instead of `_id`',P.ppolRegradePlan([{id:'q',name:'Employee Q',basicSalary:40001,paygrade:'P1'}],{},{}).rows[0].employeeId,'q');
    const fr=Object.freeze(emps.map(e=>Object.freeze(Object.assign({},e))));
    let th='';try{P.ppolRegradePlan(fr,{},{loans:Object.freeze([])});}catch(e){th=String(e);}
    s.eq('frozen employees are read without being written to',th,'');
    s.eq('the plan never moves a person who is already right on the same bands: apply twice -> 0 movers',(()=>{
      const after=emps.map(e=>{const r=plan.rows.find(x=>x.employeeId===e._id);return r?Object.assign({},e,{paygrade:r.to}):e;});
      return P.ppolRegradePlan(after,{},{}).rows.length;
    })(),0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 11. IN THE REAL hrm.js CONTEXT ═════════════════════════
  s.section('driven inside the real hrm.js + payroll-core.js: the same answers, and the real helpers are the ones used');
  try{
    const app=loadApp({files:['js/hrm.js'],session:{uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'},currentPage:'dashboard',
      globals:{hrmPolicies:{},allEmployees:[],allPayslips:[],allPayrollRuns:[],allLoans:[],allAdvances:[],_icon:()=>''}});
    require('vm').runInContext(fs.readFileSync(CORE,'utf8'),app.ctx,{filename:'payroll-core.js'});
    require('vm').runInContext(fs.readFileSync(SRC,'utf8'),app.ctx,{filename:'payroll-policy.js'});
    const F=app.ctx;
    const pub=['ppolPolicy','ppolValidate','ppolBandsHash','ppolBandsFromMaxes','ppolGradeBasis','ppolGradeFor','ppolTargetGrade','ppolGradeEffects','ppolRegradePlan','ppolLoanLimits','ppolLoanPlan','ppolLoanSuggestLegacy','ppolIsLegacy','ppolAllocate','ppolCarryIn','ppolDiscountFor','ppolDiscountPrice','ppolServiceMonths','ppolAddMonths'];
    s.ok('every public function is defined in the page scope, and PPOL_DEFAULTS',pub.every(n=>typeof F[n]==='function')&&require('vm').runInContext('typeof PPOL_DEFAULTS',F)==='object',pub.filter(n=>typeof F[n]!=='function').join());
    // the same answers as standalone over a grid of people, amounts, months and cycles
    let diff=0,cases=0;
    [{basicSalary:20000},{basicSalary:40001},{basicSalary:60000},{basicSalary:90000},{basicSalary:150001},{basicSalary:35000.5},{basicSalary:0,paygrade:'P5'},{payType:'piece',referenceIncome:55000}].forEach(e0=>
      ['monthly','fortnightly','weekly','daily'].forEach(cy=>[1000,5001,60001,123456,'x'].forEach(am=>[null,1,3,9,13].forEach(mo=>{
        const e=EMP(Object.assign({payCycle:cy,advanceBalance:100},e0)),ctx={today:TODAY,loans:[]};
        cases++;
        if(J(F.ppolLoanPlan(e,am,mo,{},ctx))!==J(P.ppolLoanPlan(e,am,mo,{},ctx)))diff++;
      }))));
    s.eq('ppolLoanPlan: the real _payProrate / _payCycleOf and the private fallbacks agree over '+cases+' cases',diff,0);
    s.eq('...prorate on its own: 12/52 of 7,501 and half of 7,501 through the real helper',J([F._payProrate(7501,'weekly'),F._payProrate(7501,'fortnightly')]),'[1731,3751]');
    s.eq('ppolIsLegacy in the page scope is pcoreLoanIsLegacy for every loan shape',[{},{calcInstallment:1},{calcMonths:3},{gradeAtApproval:'P1'},{calcInstallment:null},null,{status:'active'}].map(l=>F.ppolIsLegacy(l)===F.pcoreLoanIsLegacy(l)).every(Boolean),true);
    s.eq('...and it follows pcoreLoanIsLegacy when that changes (it is the one definition)',(()=>{const keep=F.pcoreLoanIsLegacy;F.pcoreLoanIsLegacy=()=>'sentinel';const r=F.ppolIsLegacy({});F.pcoreLoanIsLegacy=keep;return r;})(),'sentinel');
    s.eq('the real _payProrate is the one used: swapping it changes the plan',(()=>{const keep=F._payProrate;F._payProrate=()=>777;const r=F.ppolLoanPlan(EMP({basicSalary:40001}),1000,null,{},{today:TODAY,loans:[]}).cycleInstallment;F._payProrate=keep;return r;})(),777);
    s.eq('a legacy-period slip (no periodEnd, a month) is placed by the real _payDocPeriod for carry-in',J(F.ppolCarryIn([{_id:'old',status:'paid',month:'2026-10',deductionDetail:{loan:{short:5},purchases:{short:7}}}],{periodStart:'2026-11-01'})),'{"loan":5,"purchases":7,"fromSlipId":"old"}');
    s.eq('a monthly legacy slip for the SAME month as the period is not before it',J(F.ppolCarryIn([{_id:'old',status:'paid',month:'2026-11',deductionDetail:{loan:{short:5}}}],{periodStart:'2026-11-01'})),'{"loan":0,"purchases":0,"fromSlipId":""}');
    s.eq('ppolPolicy of the real default policy (hrm.js DEFAULT_POLICIES paygrades) = the decided bands',(()=>{const dp=F.DEFAULT_POLICIES||F.HRM_DEFAULT_POLICIES;return dp&&dp.paygrades?J(F.ppolPolicy({paygrades:dp.paygrades}).bands.map(b=>b.max===Infinity?'inf':b.max)):'n/a';})(),(()=>{const dp=F.DEFAULT_POLICIES||F.HRM_DEFAULT_POLICIES;return dp&&dp.paygrades?'[35000,50000,70000,100000,"inf"]':'n/a';})());
    s.ok('the bands of the default policy that hrm.js seeds are the bands used here',(()=>{const dp=F.DEFAULT_POLICIES||F.HRM_DEFAULT_POLICIES;if(!dp||!dp.paygrades)return true;return J(F.ppolPolicy({paygrades:dp.paygrades}).bands.map(b=>b.min))===J(F.ppolPolicy({}).bands.map(b=>b.min))&&F.ppolPolicy({paygrades:dp.paygrades}).bandsInvalid===false;})());
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 12. THE FILE IS PURE ═════════════════════════
  s.section('the file is pure: no DOM, database, session or clock; prefixed names; loads on its own');
  try{
    const src=fs.readFileSync(SRC,'utf8');
    const code=src.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'');
    s.ok('no Date.now / new Date() / Math.random (the callers pass today)',!/Date\.now|new\s+Date\s*\(\s*\)|Math\.random|performance\.now/.test(code));
    s.ok('no DOM, window, document or storage',!/\bdocument\b|\bwindow\b|\blocalStorage\b|sessionStorage|innerHTML|getElementById|navigator\./.test(code));
    s.ok('no Firestore / network / session',!/\bgetDoc\b|\bgetDocs\b|setDoc|updateDoc|runTransaction|writeBatch|\bfetch\s*\(|\bsession\b|\bdb\b\s*[,)]/.test(code));
    s.ok('no prompt / confirm / alert and no logging',!/\bprompt\s*\(|\bconfirm\s*\(|\balert\s*\(|console\./.test(code));
    const tops=[...src.matchAll(/^(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)].map(m=>m[1]);
    s.ok('every top-level name is prefixed ppol / PPOL / _ppol / _PPOL ('+tops.length+' names)',tops.every(n=>/^_?(ppol|PPOL)/.test(n)),tops.filter(n=>!/^_?(ppol|PPOL)/.test(n)).join());
    s.ok('nothing runs at load time: no top-level call',!/^(?!if\b)[A-Za-z_]\w*\(/m.test(src));
    s.ok('no import / export statements (classic script)',!/^\s*(import|export)\s/m.test(src));
    s.ok('the policy is never written: no assignment to an input (Object.freeze-d runs above already read clean)',!/\b(policies|emp|loan|pol)\.[A-Za-z]+\s*=[^=]/.test(code));
    let threw='';
    try{require('vm').runInNewContext(src,{});}catch(e){threw=String(e);}
    s.eq('the script loads in an empty context (every helper from other files is used at call time only)',threw,'');
    const ctx={};require('vm').createContext(ctx);require('vm').runInContext(src,ctx);
    s.ok('and then works on its own, with no hrm.js or payroll-core.js at all',require('vm').runInContext('ppolLoanPlan({basicSalary:40001,joinDate:"2024-01-01"},60001,null,{},{today:"2026-12-07",loans:[]}).installment',ctx)===7501&&require('vm').runInContext('ppolIsLegacy({calcMonths:3})',ctx)===false);
    s.ok('the guarded module.exports exposes every public name',['PPOL_DEFAULTS','ppolPolicy','ppolValidate','ppolBandsHash','ppolBandsFromMaxes','ppolGradeBasis','ppolGradeFor','ppolTargetGrade','ppolGradeEffects','ppolRegradePlan','ppolLoanLimits','ppolLoanPlan','ppolLoanSuggestLegacy','ppolIsLegacy','ppolAllocate','ppolCarryIn','ppolDiscountFor','ppolDiscountPrice','ppolServiceMonths','ppolAddMonths'].every(n=>n in P));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s;
};
