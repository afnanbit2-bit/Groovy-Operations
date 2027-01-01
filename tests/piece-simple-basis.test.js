/* Groovy Operations — SIMPLE PIECE PAY: the grade and loan basis (js/payroll-policy.js ppolSimplePieceBasis, ppolWithSimplePiece,
   ppolGradeBasis 'average', ppolRegradePlan opts.slips, ppolLoanLimits / ppolLoanPlan for a 'piecesimple' person) and its wiring in
   js/loans-policy.js, js/hrm.js, js/policy-engine-c.js.
   Rule (Ammar): the basis is the AVERAGE monthly figure of the person's last 3 to 6 PAID 'piecesimple' payslips, at least 3; fewer than 3 ->
   the stored grade is kept and there is no policy loan. Monthly slip x1, fifteen-day x2, weekly x52/12 (the _payProrate convention);
   one rounding at the end, half up. Every expected figure is worked by hand in the label. Dummy numbers only. */
'use strict';
const fs=require('fs');
const path=require('path');
const P=require('../js/payroll-policy.js');
const vm=require('vm');
const {suite,loadApp}=require('./harness');
const {makeDb,makeRtdb,fixedDate,hrmAllow}=require('./hrm-fake-db');
const J=JSON.stringify;
const ROOT=path.join(__dirname,'..');

const SL=(id,end,gross,o)=>Object.assign({id,employeeId:'e1',status:'paid',payType:'piecesimple',cycle:'monthly',periodStart:end.slice(0,8)+'01',periodEnd:end,grossSalary:gross},o||{});
const EMP=x=>Object.assign({_id:'e1',name:'Employee A',paygrade:'P3',basicSalary:0,status:'active',payCycle:'monthly',payType:'piecesimple',advanceBalance:0,loanBalance:0,joinDate:'2024-01-01'},x||{});
const THREE=[SL('a','2026-09-30',30000),SL('b','2026-10-31',36000),SL('c','2026-11-30',33000)];   // (30000+36000+33000)/3 = 33000

module.exports=async function(){
  const s=suite('piece-simple-basis');

  s.section('ppolSimplePieceBasis: how many slips are needed and used');
  {
    const r3=P.ppolSimplePieceBasis(THREE);
    s.eq('3 monthly slips: (30000+36000+33000)/3 = 33000',J([r3.amount,r3.slips]),J([33000,3]));
    const r2=P.ppolSimplePieceBasis(THREE.slice(0,2));
    s.eq('2 slips: not enough, amount null',J([r2.amount,r2.slips]),J([null,2]));
    s.eq('no slips / not a list: null',J([P.ppolSimplePieceBasis([]).amount,P.ppolSimplePieceBasis(null).amount,P.ppolSimplePieceBasis(undefined).amount]),J([null,null,null]));
    // 7 paid slips: the newest 6 only. Oldest (June) is 999999 and must not count. Other six are 6000 each -> 6000.
    const seven=[SL('s1','2026-06-30',999999),SL('s2','2026-07-31',6000),SL('s3','2026-08-31',6000),SL('s4','2026-09-30',6000),SL('s5','2026-10-31',6000),SL('s6','2026-11-30',6000),SL('s7','2026-12-31',6000)];
    const r7=P.ppolSimplePieceBasis(seven);
    s.eq('7 paid slips: only the newest 6 (the oldest, 999999, is left out) = 6000',J([r7.amount,r7.slips,r7.slipIds]),J([6000,6,['s7','s6','s5','s4','s3','s2']]));
    s.eq('the order of the list given does not matter',P.ppolSimplePieceBasis(seven.slice().reverse()).amount,6000);
    s.eq('5 slips are used as 5: (10000x2+20000x3)/5 = 16000',P.ppolSimplePieceBasis([SL('a','2026-07-31',10000),SL('b','2026-08-31',10000),SL('c','2026-09-30',20000),SL('d','2026-10-31',20000),SL('e','2026-11-30',20000)]).amount,16000);
  }

  s.section('only PAID slips of this type count');
  {
    const base=THREE.slice(0,2);
    const others=[SL('d','2026-11-30',99999,{status:'draft'}),SL('e','2026-11-30',99999,{status:'approved'}),SL('f','2026-11-30',99999,{status:'rejected'}),
      SL('g','2026-11-30',99999,{payType:'fixed'}),SL('h','2026-11-30',99999,{payType:'piece'}),SL('i','2026-11-30',99999,{payType:undefined})];
    s.eq('2 paid + draft/approved/rejected/fixed/old-piece/no-type slips = still only 2 -> null',P.ppolSimplePieceBasis(base.concat(others)).amount,null);
    s.eq('3 paid + those ignored slips = 33000 from the 3 paid ones',P.ppolSimplePieceBasis(THREE.concat(others)).amount,33000);
    s.eq('a slip with a bad gross (fraction, negative, text, missing) is skipped',P.ppolSimplePieceBasis(THREE.slice(0,2).concat([SL('x','2026-11-30',10.5),SL('y','2026-11-30',-5),SL('z','2026-11-30','9000'),SL('w','2026-11-30',undefined)])).amount,null);
    s.eq('the same slip id twice counts once (2 distinct -> null)',P.ppolSimplePieceBasis([THREE[0],THREE[0],THREE[1]]).amount,null);
    s.eq('a paid slip of 0 is a real slip: (0+0+30000)/3 = 10000',P.ppolSimplePieceBasis([SL('a','2026-09-30',0),SL('b','2026-10-31',0),SL('c','2026-11-30',30000)]).amount,10000);
  }

  s.section('monthly scaling by pay cycle');
  {
    const wk=g=>[SL('a','2026-11-08',g,{cycle:'weekly',periodStart:'2026-11-02'}),SL('b','2026-11-15',g,{cycle:'weekly',periodStart:'2026-11-09'}),SL('c','2026-11-22',g,{cycle:'weekly',periodStart:'2026-11-16'})];
    s.eq('3 weekly slips of 6000: 6000 x 52/12 = 26000',P.ppolSimplePieceBasis(wk(6000)).amount,26000);
    s.eq('3 weekly slips of 8000: 8000 x 52/12 = 34666.67 -> 34667',P.ppolSimplePieceBasis(wk(8000)).amount,34667);
    const fn=g=>[SL('a','2026-10-15',g,{cycle:'fortnightly'}),SL('b','2026-10-31',g,{cycle:'fortnightly'}),SL('c','2026-11-15',g,{cycle:'fortnightly'})];
    s.eq('3 fifteen-day slips of 15000: two a month = 30000',P.ppolSimplePieceBasis(fn(15000)).amount,30000);
    s.eq('a slip with no cycle and whole-month dates (30 and 31 days) is a month: 3 x 27000 = 27000',P.ppolSimplePieceBasis([SL('a','2026-09-30',27000,{cycle:undefined}),SL('b','2026-10-31',27000,{cycle:undefined}),SL('c','2026-11-30',27000,{cycle:undefined})]).amount,27000);
    // mixed: month 30000, fifteen-day 15000 x2 = 30000, week 6000 x 52/12 = 26000 -> (30000+30000+26000)/3 = 28666.67 -> 28667
    const mixed=[SL('a','2026-09-30',30000),SL('b','2026-10-15',15000,{cycle:'fortnightly'}),SL('c','2026-11-08',6000,{cycle:'weekly',periodStart:'2026-11-02'})];
    s.eq('mixed cycles: (30000 + 30000 + 26000)/3 = 28666.67 -> 28667',P.ppolSimplePieceBasis(mixed).amount,28667);
    s.eq('one rounding at the end, half up: gross 1,1,0,0 monthly = 0.5 -> 1',P.ppolSimplePieceBasis([SL('a','2026-08-31',1),SL('b','2026-09-30',1),SL('c','2026-10-31',0),SL('d','2026-11-30',0)]).amount,1);
    s.eq('and 1,0,0 = 0.33 -> 0',P.ppolSimplePieceBasis(THREE.map((x,i)=>Object.assign({},x,{grossSalary:i===0?1:0}))).amount,0);
  }

  s.section('the cycle of a slip: stored field, else its own dates, else the slip is left out (never assumed monthly)');
  {
    const NC=(id,start,end,gross,cy)=>Object.assign({id,employeeId:'e1',status:'paid',payType:'piecesimple',periodStart:start,periodEnd:end,grossSalary:gross},cy===undefined?{}:{cycle:cy});
    const wk=[NC('a','2026-11-02','2026-11-08',6000),NC('b','2026-11-09','2026-11-15',6000),NC('c','2026-11-16','2026-11-22',6000)];
    s.eq('no cycle stored, 7-day dates: weekly, 6000 x 52/12 = 26000 (NOT 6000 as a month)',P.ppolSimplePieceBasis(wk).amount,26000);
    s.eq('6-day and 8-day periods are weekly too',P.ppolSimplePieceBasis([NC('a','2026-11-02','2026-11-07',6000),NC('b','2026-11-09','2026-11-16',6000),NC('c','2026-11-16','2026-11-22',6000)]).amount,26000);
    const fn=[NC('a','2026-10-01','2026-10-15',15000),NC('b','2026-10-16','2026-10-31',15000),NC('c','2026-11-01','2026-11-15',15000)];
    s.eq('no cycle stored, 15 and 16-day dates: fortnightly x2 = 30000',P.ppolSimplePieceBasis(fn).amount,30000);
    s.eq('no cycle stored, 28 to 31-day dates: monthly x1',P.ppolSimplePieceBasis([NC('a','2026-02-01','2026-02-28',30000),NC('b','2026-10-01','2026-10-31',30000),NC('c','2026-11-01','2026-11-30',30000)]).amount,30000);
    s.eq('a stored cycle wins over the dates: stored weekly on 30-day dates is weekly',P.ppolSimplePieceBasis([NC('a','2026-09-01','2026-09-30',6000,'weekly'),NC('b','2026-10-01','2026-10-31',6000,'weekly'),NC('c','2026-11-01','2026-11-30',6000,'weekly')]).amount,26000);
    s.eq('an unknown stored cycle word falls back to the dates (weekly dates -> weekly)',P.ppolSimplePieceBasis(wk.map(x=>Object.assign({},x,{cycle:'Weekly!'}))).amount,26000);
    s.eq('no cycle and odd dates (10 days): left out, so 2 left -> no basis',P.ppolSimplePieceBasis(wk.slice(0,2).concat([NC('c','2026-11-16','2026-11-25',6000)])).amount,null);
    s.eq('no cycle and no dates at all: left out',P.ppolSimplePieceBasis(wk.slice(0,2).concat([{id:'c',status:'paid',payType:'piecesimple',grossSalary:6000}])).amount,null);
    s.eq('no cycle and a bad date text: left out',P.ppolSimplePieceBasis(wk.slice(0,2).concat([NC('c','soon','2026-11-22',6000)])).amount,null);
    s.eq('the unreadable slip does not count toward the minimum: 3 readable + 1 unreadable = average of the 3 only',J(P.ppolSimplePieceBasis(wk.concat([NC('z','2026-11-23','2026-12-04',999999)]))),J({amount:26000,slips:3,slipIds:['c','b','a']}));
    s.eq('mixed: stored monthly 30000, no-cycle fortnightly 15000 (x2), no-cycle weekly 6000 (x52/12): (30000+30000+26000)/3 -> 28667',P.ppolSimplePieceBasis([NC('a','2026-09-01','2026-09-30',30000,'monthly'),NC('b','2026-10-01','2026-10-15',15000),NC('c','2026-11-02','2026-11-08',6000)]).amount,28667);
    s.eq('mixed with one unreadable: 2 readable only -> null',P.ppolSimplePieceBasis([NC('a','2026-09-01','2026-09-30',30000,'monthly'),NC('b','2026-10-01','2026-10-15',15000),NC('c','2026-11-02','2026-11-12',6000)]).amount,null);
  }

  s.section('end to end: a slip built, saved, approved and paid THROUGH THE APP\'S OWN PATH stores the field the basis reads (field: cycle)');
  try{
    // real js/hrm.js + payroll-core.js + payroll-individual.js over the in-memory Firestore; the stored document is then handed to ppolSimplePieceBasis
    const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
    const run=async(payCycle,starts,lines)=>{
      const emp=Object.assign(EMP({payCycle,name:'Employee A'}),{id:'e1',designation:'Cutter',department:'Cutting',k40UserId:'',loanMonthlyDeduction:0,purchasingDeduction:0});
      const seed={'employees/e1':Object.assign({},emp)};delete seed['employees/e1']._id;
      const db=makeDb(seed,{allow:hrmAllow(()=>app.ctx.session.u)});
      const rt=makeRtdb({});
      const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{
        Date:fixedDate(Date.UTC(2026,11,17,8,0,0)),console:{log(){},warn(){},error(){},info(){}},
        hrmPolicies:{workingDaysPerMonth:26,payrollStartDate:'2026-07-01'},allEmployees:[emp],allPayrollRuns:[],allPayslips:[],allLoans:[],allAdvances:[],allIncrementLogs:[],
        monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',_icon:()=>'',auth:{currentUser:null}});
      const app=loadApp({files:['js/hrm.js','js/payroll-core.js'],session:OWNER,currentPage:'hrm-payroll',globals});
      vm.runInContext(fs.readFileSync(path.join(ROOT,'js','payroll-individual.js'),'utf8'),app.ctx,{filename:'payroll-individual.js'});
      const F=app.ctx,ids=[];
      for(const st of starts){
        const r=await F.pindSaveSlip('e1',st,{pieceSimpleLines:lines},{approve:true});
        if(!r.ok)throw new Error('save '+st+': '+r.code+' '+r.message);
        const p=await F.pindMarkPaid(r.id,{paidOn:'2026-12-16',handedOverBy:'Cashier One'});
        if(!p.ok)throw new Error('pay '+st+': '+p.code+' '+p.message);
        ids.push(r.id);
      }
      return ids.map(id=>db.get('payslips/'+id)).map((d,i)=>Object.assign({_id:ids[i]},d));
    };
    const lines=[{variant:'Hoodie',qty:100,price:'60'}];   // 6000 a slip
    const wkDocs=await run('weekly',['2026-11-02','2026-11-09','2026-11-16'],lines);
    const d0=wkDocs[0];
    s.eq('the stored weekly document: paid, piecesimple, cycle "weekly", 7-day period, gross 6000',J([d0.status,d0.payType,d0.cycle,d0.periodStart,d0.periodEnd,d0.grossSalary]),J(['paid','piecesimple','weekly','2026-11-02','2026-11-08',6000]));
    s.eq('3 stored weekly slips: basis = 6000 x 52/12 = 26000 (not 6000 as if monthly)',P.ppolSimplePieceBasis(wkDocs).amount,26000);
    s.eq('...and the same when the cycle field is missing (older document): read from the dates',P.ppolSimplePieceBasis(wkDocs.map(d=>{const c=Object.assign({},d);delete c.cycle;return c;})).amount,26000);
    const moDocs=await run('monthly',['2026-08-01','2026-09-01','2026-10-01'],lines);
    s.eq('the stored monthly document: cycle "monthly", month dates, gross 6000',J([moDocs[0].cycle,moDocs[0].periodStart,moDocs[0].periodEnd,moDocs[0].grossSalary]),J(['monthly','2026-08-01','2026-08-31',6000]));
    s.eq('3 stored monthly slips: basis = 6000',P.ppolSimplePieceBasis(moDocs).amount,6000);
    s.eq('a mix of the stored weekly and monthly slips: (3 x 26000 + 3 x 6000)/6 = 16000',P.ppolSimplePieceBasis(wkDocs.concat(moDocs)).amount,16000);
  }catch(e){s.ok('the end-to-end section ran without throwing',false,String(e&&e.stack||e));}

  s.section('ppolGradeBasis / ppolTargetGrade / ppolWithSimplePiece');
  {
    const e=EMP();
    s.eq('without slips attached the basis is stored (grade kept, as before)',J(P.ppolGradeBasis(e)),J({kind:'stored',amount:0}));
    const w=P.ppolWithSimplePiece(e,THREE);
    s.eq('with 3 paid slips the basis is the average',J(P.ppolGradeBasis(w)),J({kind:'average',amount:33000}));
    s.eq('the person given is not changed (a copy)',J([e._simplePieceMonthly,w===e]),J([undefined,false]));
    s.eq('2 slips: still stored',J(P.ppolGradeBasis(P.ppolWithSimplePiece(e,THREE.slice(0,2)))),J({kind:'stored',amount:0}));
    s.eq('33000 is in P1 (up to 35000): the grade moves from P3 to P1',J(P.ppolTargetGrade(w,{})),J({grade:'P1',basis:'average',changes:true}));
    s.eq('ppolTargetGrade(emp,pol,slips) does the same in one call',J(P.ppolTargetGrade(e,{},THREE)),J({grade:'P1',basis:'average',changes:true}));
    s.eq('ppolTargetGrade with an empty list (a failed read) keeps the stored grade',J(P.ppolTargetGrade(e,{},[])),J({grade:'P3',basis:'stored',changes:false}));
    s.eq('no list given to ppolWithSimplePiece: the same object back, nothing attached',J([P.ppolWithSimplePiece(e)===e,P.ppolWithSimplePiece(e,null)===e]),J([true,true]));
    s.eq('2 slips: the stored grade P3 is kept, no change',J(P.ppolTargetGrade(P.ppolWithSimplePiece(e,THREE.slice(0,2)),{})),J({grade:'P3',basis:'stored',changes:false}));
    s.eq('other people\'s slips in a wide list are ignored (e2 has 3, e1 has 2)',J(P.ppolGradeBasis(P.ppolWithSimplePiece(e,THREE.slice(0,2).concat(THREE.map(x=>Object.assign({},x,{id:x.id+'2',employeeId:'e2'})))))),J({kind:'stored',amount:0}));
    const fixed={_id:'e1',payType:'fixed',basicSalary:42000},piece={_id:'e1',payType:'piece',referenceIncome:55000},none={_id:'e1',basicSalary:0};
    s.eq('a fixed / old piece / no-type person comes back as the very same object',J([P.ppolWithSimplePiece(fixed,THREE)===fixed,P.ppolWithSimplePiece(piece,THREE)===piece,P.ppolWithSimplePiece(none,THREE)===none,P.ppolWithSimplePiece(null,THREE)===null]),J([true,true,true,true]));
    s.eq('fixed basis unchanged',J(P.ppolGradeBasis(fixed)),J({kind:'salary',amount:42000}));
    s.eq('old piece basis unchanged',J(P.ppolGradeBasis(piece)),J({kind:'reference',amount:55000}));
    s.eq('a leftover basic salary on a piecesimple person is ignored',J(P.ppolGradeBasis(EMP({basicSalary:80000}))),J({kind:'stored',amount:0}));
    s.eq('a fixed person with a stray _simplePieceMonthly is not judged on it',J(P.ppolGradeBasis({payType:'fixed',basicSalary:0,_simplePieceMonthly:90000})),J({kind:'stored',amount:0}));
  }

  s.section('loan limits and plan for a simple-piece person');
  {
    const w=P.ppolWithSimplePiece(EMP(),THREE);      // average 33000 -> P1: 1.0x = 33000, cap 20% = 6600, 6 months
    const L=P.ppolLoanLimits(w,{});
    s.eq('3 slips: P1, basis average 33000, most 33000, 6 months, cap 6600, ok',J([L.grade,L.basis,L.basisAmount,L.maxAmount,L.maxMonths,L.cap,L.ok]),J(['P1','average',33000,33000,6,6600,true]));
    const L2=P.ppolLoanLimits(P.ppolWithSimplePiece(EMP(),THREE.slice(0,2)),{});
    s.eq('2 slips: no policy loan (ok false, no-basis, zero limits)',J([L2.ok,L2.why,L2.maxAmount,L2.cap]),J([false,'no-basis',0,0]));
    const L0=P.ppolLoanLimits(EMP(),{});
    s.eq('no slips at all: no policy loan, same as before',J([L0.ok,L0.why,L0.basis]),J([false,'no-basis','stored']));
    const plan=P.ppolLoanPlan(w,30000,6,{},{today:'2026-12-17'});
    s.eq('a loan of 30000 over 6 months = 5000 a month, within the cap, approvable',J([plan.installment,plan.approvable,plan.basisKind]),J([5000,true,'average']));
    const over=P.ppolLoanPlan(w,40000,6,{},{today:'2026-12-17'});
    s.ok('40000 is over the limit and the text says average monthly pay',over.problems.some(p=>p.code==='over-limit'&&/x average monthly pay/.test(p.text)));
    const few=P.ppolLoanPlan(P.ppolWithSimplePiece(EMP(),THREE.slice(0,2)),1000,3,{},{today:'2026-12-17'});
    s.ok('with 2 slips the problem says at least 3 paid piece-rate payslips',few.problems.some(p=>p.code==='no-basis'&&/at least 3 paid piece-rate payslips/.test(p.text)));
    const fixedPlan=P.ppolLoanPlan({_id:'f',payType:'fixed',basicSalary:0,paygrade:'P1'},1000,3,{},{today:'2026-12-17'});
    s.ok('a fixed person with no basic still gets the old text',fixedPlan.problems.some(p=>/no basic salary or reference income/.test(p.text)));
    const weekly=P.ppolWithSimplePiece(EMP({payCycle:'weekly'}),[SL('a','2026-11-08',8000,{cycle:'weekly'}),SL('b','2026-11-15',8000,{cycle:'weekly'}),SL('c','2026-11-22',8000,{cycle:'weekly'})]);
    s.eq('a weekly person: basis is the MONTHLY figure 34667, so the cap is 20% = 6933',J([P.ppolLoanLimits(weekly,{}).basisAmount,P.ppolLoanLimits(weekly,{}).cap]),J([34667,6933]));
  }

  s.section('regrade plan uses opts.slips; everyone else is untouched');
  {
    const people=[EMP(),{_id:'f1',name:'Employee F',payType:'fixed',basicSalary:42000,paygrade:'P2',status:'active'}];
    const noSlips=P.ppolRegradePlan(people,{},{});
    s.eq('without slips the simple-piece person is skipped (stored basis)',J(noSlips.skipped.map(x=>x.id+':'+x.why)),J(['e1:stored-basis']));
    const withSlips=P.ppolRegradePlan(people,{},{slips:THREE});
    s.eq('with 3 paid slips they move P3 -> P1 on the average 33000',J(withSlips.rows.filter(r=>r.employeeId==='e1').map(r=>[r.from,r.to,r.basis,r.amount])),J([['P3','P1','average',33000]]));
    s.eq('the fixed person is in the same place either way',J(noSlips.rows.filter(r=>r.employeeId==='f1')),J(withSlips.rows.filter(r=>r.employeeId==='f1')));
    s.ok('the signature moves when the slips move',P.ppolRegradePlan(people,{},{slips:THREE.slice(0,2).concat([SL('c','2026-11-30',70000)])}).signature!==withSlips.signature);
  }

  s.section('wiring: the screens attach the slips; the explanation is on the loan screen');
  {
    const lp=fs.readFileSync(path.join(ROOT,'js','loans-policy.js'),'utf8');
    s.ok('_plnCompute attaches the slips before judging',/ppolLoanPlan\(_plnWithSlips\(a\.emp,a\.slips\)/.test(lp));
    s.ok('the live read fetches a simple-piece person\'s slips and ignores a cached answer',/payType==='piecesimple'/.test(lp)&&/sSnap\.metadata\.fromCache/.test(lp));
    s.ok('request, re-check and approve pass the live slips',/_plnCompute\(\{emp:live\.emp,slips:live\.slips/.test(lp)&&/_plnCompute\(\{emp:cur,slips:live\.slips/.test(lp)&&/_plnJudge\(\{emp,slips:live\.slips/.test(lp));
    s.ok('the panel explains the average basis in plain text',/Based on the average of this person's last 3 to 6 paid piece-rate payslips/.test(lp));
    const hr=fs.readFileSync(path.join(ROOT,'js','hrm.js'),'utf8');
    s.ok('the employee form grade notice passes the page\'s payslips to ppolTargetGrade',/ppolTargetGrade\(emp,ppolPolicy\(hrmPolicies\|\|\{\}\),typeof allPayslips!=='undefined'\?allPayslips:\[\]\)/.test(hr));
    const pe=fs.readFileSync(path.join(ROOT,'js','policy-engine-c.js'),'utf8');
    s.ok('both regrade plans (preview, apply) pass the slips',(pe.match(/slips:_ppeSlips\(\)/g)||[]).length===2);
  }
  return s;
};
