/* ───────────────────────────────────────────────────────────
   Payroll core (Dec 2026, Phase B, B1): js/payroll-core.js — the PURE decisions of individual payroll — driven over the REAL js/hrm.js
   (its period, overlap and _computeOneRow helpers are what the core calls). The clock never matters: every function takes `today`.
   Held here, each case table-driven:
     · policy keys and their fall-backs (out-of-range / wrong type -> default), idempotent
     · payable (inactive, off payroll, piece, no basic) and the grade bands
     · pay day (monthly incl. Dec->Jan and a leap Feb, 15 days, weekly, out-of-range stored values) and start day
     · due state (due on the 15th, not the 14th; paid; covered; blocked; overdue) with TOUCHING periods never overlapping
     · paid-through: contiguous coverage, gaps, drafts ignored, legacy monthly, outside slips, adjacent 15-day slips
     · the attendance window (blank / before / inside / after, the 15th rule, a leap day)
     · the person plan, the strip counts (the owner's M rule), the due count
     · the payslip: money equal to _computeOneRow with nothing typed (30+ generated cases over all three cycles), unpaid days,
       the combined cap, rounding, separate purchasing / other, the snapshot maps, loans (legacy / variable / months left)
     · paid-on / handed-over checks; the file is pure (no DOM, clock, database)
   Fake people only (Employee A/B). Guards were reverted one at a time and a named assertion watched failing (see the report).
   Not proven: real Firestore, a real screen, live data. ─────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const {loadApp,suite}=require('./harness');
const J=JSON.stringify;

const SRC=process.env.PCORE_SRC||path.join(__dirname,'..','js','payroll-core.js');   // a scratch copy can be tested (the revert checks)

function mkApp(){
  const app=loadApp({files:['js/hrm.js'],session:{uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'},currentPage:'dashboard',
    globals:{hrmPolicies:{},allEmployees:[],allPayslips:[],allPayrollRuns:[],allLoans:[],allAdvances:[],_icon:()=>''}});
  require('vm').runInContext(fs.readFileSync(SRC,'utf8'),app.ctx,{filename:'payroll-core.js'});
  return app;
}

const EMP=(x)=>Object.assign({_id:'e1',name:'Employee A',designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,status:'active',k40UserId:'11',
  payCycle:'monthly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,joinDate:'2025-01-01'},x||{});
// a payslip of any period (cycle fields given) or a legacy one (no cycle: pass {month})
const SL=(x)=>Object.assign({employeeId:'e1',status:'paid',cycle:'monthly',periodStart:'2026-11-01',periodEnd:'2026-11-30',month:'2026-11'},x||{});
const FN=(s,e,x)=>SL(Object.assign({cycle:'fortnightly',periodStart:s,periodEnd:e,month:s.slice(0,7)},x||{}));
const POL={payrollStartDate:'2026-11-01',attendanceCountsFrom:'',workingDaysPerMonth:26};
const POLC=Object.assign({},POL,{attendanceCountsFrom:'2026-01-01'});   // attendance counted for the whole period

module.exports=async function(){
  const s=suite('payroll-core');
  const app=mkApp();const F=app.ctx;
  const P=(c,d)=>F._payPeriodOf(c,d);

  // ═════════════════════════ 1. POLICY ═════════════════════════
  s.section('pcorePolicy: the shipped defaults, valid values kept, out-of-range -> default');
  try{
    const D='{"payrollStartDate":"2026-11-01","attendanceCountsFrom":"","payDayMonthly":5,"payDayFortnightlyFirst":15,"payDayFortnightlySecond":5,"payDayWeeklyWeekday":2,"workingDaysPerMonth":30}';
    s.eq('null -> the defaults (start 2026-11-01, counts-from blank, pay days 5/15/5/Tue, 30 working days)',J(F.pcorePolicy(null)),D);
    s.eq('undefined -> the defaults',J(F.pcorePolicy(undefined)),D);
    s.eq('{} -> the defaults',J(F.pcorePolicy({})),D);
    s.eq('a string is not a policy',J(F.pcorePolicy('x')),D);
    const v=F.pcorePolicy({payrollStartDate:'2027-01-10',attendanceCountsFrom:'2026-12-16',payDayMonthly:10,payDayFortnightlyFirst:20,payDayFortnightlySecond:7,payDayWeeklyWeekday:5,workingDaysPerMonth:26});
    s.eq('valid values are kept',J(v),'{"payrollStartDate":"2027-01-10","attendanceCountsFrom":"2026-12-16","payDayMonthly":10,"payDayFortnightlyFirst":20,"payDayFortnightlySecond":7,"payDayWeeklyWeekday":5,"workingDaysPerMonth":26}');
    s.eq('the edges are valid: monthly 1 and 28',[F.pcorePolicy({payDayMonthly:1}).payDayMonthly,F.pcorePolicy({payDayMonthly:28}).payDayMonthly].join(),'1,28');
    // each key on its own with values outside its range, of the wrong type, or a fraction
    const bad=[
      ['payDayMonthly',[0,29,-1,1.5,'x',null,true,NaN],5],
      ['payDayFortnightlyFirst',[14,29,0,15.5,'abc',null],15],
      ['payDayFortnightlySecond',[0,29,-3,2.2,'q',null],5],
      ['payDayWeeklyWeekday',[7,-1,1.5,'tue',null,99],2]
    ];
    bad.forEach(([k,vals,def])=>{
      const out=vals.map(x=>{const o={};o[k]=x;return F.pcorePolicy(o)[k];});
      s.ok(k+': out-of-range / wrong-type stored values fall back to '+def,out.every(x=>x===def),J(out));
    });
    s.eq('a numeric string is read (the policy form may store text)',F.pcorePolicy({payDayMonthly:'12'}).payDayMonthly,12);
    s.eq('weekday 0 (Sunday) is valid',F.pcorePolicy({payDayWeeklyWeekday:0}).payDayWeeklyWeekday,0);
    s.eq('payrollStartDate: a non-day -> the default',[F.pcorePolicy({payrollStartDate:'2026-02-30'}).payrollStartDate,F.pcorePolicy({payrollStartDate:'soon'}).payrollStartDate,F.pcorePolicy({payrollStartDate:''}).payrollStartDate,F.pcorePolicy({payrollStartDate:20261101}).payrollStartDate].join(),'2026-11-01,2026-11-01,2026-11-01,2026-11-01');
    s.eq('attendanceCountsFrom: a non-day -> blank (never)',[F.pcorePolicy({attendanceCountsFrom:'2026-13-01'}).attendanceCountsFrom,F.pcorePolicy({attendanceCountsFrom:null}).attendanceCountsFrom,F.pcorePolicy({attendanceCountsFrom:5}).attendanceCountsFrom].join('|'),'||');
    s.eq('workingDaysPerMonth: 0, negative, text -> 30',[F.pcorePolicy({workingDaysPerMonth:0}).workingDaysPerMonth,F.pcorePolicy({workingDaysPerMonth:-4}).workingDaysPerMonth,F.pcorePolicy({workingDaysPerMonth:'26'}).workingDaysPerMonth].join(),'30,30,30');
    s.eq('idempotent: normalising twice changes nothing',J(F.pcorePolicy(F.pcorePolicy(v))),J(v));
    s.eq('the defaults are idempotent too',J(F.pcorePolicy(F.pcorePolicy(null))),D);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 2. PAYABLE and GRADE ═════════════════════════
  s.section('pcorePayable: inactive, off payroll, piece pay, no basic');
  try{
    const r=x=>{const o=F.pcorePayable(x);return o.ok+':'+o.reason;};
    s.eq('an active fixed person with a basic is payable',r(EMP()),'true:');
    s.eq('inactive',r(EMP({status:'inactive'})),'false:inactive');
    s.eq('off payroll (onPayroll false)',r(EMP({onPayroll:false})),'false:off-payroll');
    s.eq('onPayroll true is payable',r(EMP({onPayroll:true})),'true:');
    s.eq('a stored document with no onPayroll is on payroll (nothing was migrated)',r(EMP({onPayroll:undefined})),'true:');
    s.eq('piece pay on a monthly person is not payable (Phase E: piece pay is weekly only; was piece-later)',r(EMP({payType:'piece'})),'false:piece-not-weekly');
    s.eq('piece pay with a zero basic is still judged as a piece person (the type decides first; Phase E: piece-not-weekly, was piece-later)',r(EMP({payType:'piece',basicSalary:0})),'false:piece-not-weekly');
    s.eq('payType fixed is payable',r(EMP({payType:'fixed'})),'true:');
    s.eq('a fixed salary of 0',r(EMP({basicSalary:0})),'false:no-basic');
    s.eq('a negative basic',r(EMP({basicSalary:-5})),'false:no-basic');
    s.eq('no basic field',r(EMP({basicSalary:undefined})),'false:no-basic');
    s.eq('inactive wins over off payroll',r(EMP({status:'inactive',onPayroll:false})),'false:inactive');
    s.eq('null employee',r(null),'false:inactive');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('pcoreGradeFor: the band that holds the amount');
  try{
    const bands=app.run('HRM_DEFAULT_POLICIES.paygrades');
    const g=a=>F.pcoreGradeFor(a,bands);
    s.eq('1 -> P1',g(1),'P1');s.eq('35000 -> P1 (top of the band)',g(35000),'P1');s.eq('35001 -> P2',g(35001),'P2');
    s.eq('50000 -> P2',g(50000),'P2');s.eq('50001 -> P3',g(50001),'P3');s.eq('70001 -> P4',g(70001),'P4');
    s.eq('100000 -> P4',g(100000),'P4');s.eq('100001 -> P5',g(100001),'P5');s.eq('999999 -> P5',g(999999),'P5');
    s.eq('above every band -> blank',g(1000000),'');
    s.eq('0 -> blank',g(0),'');s.eq('negative -> blank',g(-100),'');s.eq('text -> blank',g('abc'),'');s.eq('null -> blank',g(null),'');s.eq('NaN -> blank',g(NaN),'');
    s.eq('a numeric string is read',g('40000'),'P2');
    s.eq('a fraction is rounded to a whole rupee first (35000.4 -> P1)',g(35000.4),'P1');
    s.eq('no paygrades -> blank',[F.pcoreGradeFor(40000,null),F.pcoreGradeFor(40000,undefined),F.pcoreGradeFor(40000,'x'),F.pcoreGradeFor(40000,{})].join('|'),'|||');
    s.eq('a band with no numbers is skipped',F.pcoreGradeFor(10,{X:{label:'X'},P1:{salaryMin:0,salaryMax:20}}),'P1');
    s.eq('bands are tried lowest first when they overlap',F.pcoreGradeFor(30,{B:{salaryMin:20,salaryMax:50},A:{salaryMin:0,salaryMax:40}}),'A');
    s.eq('the bands\' own active:false does not hide a grade',g(40000),'P2');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 3. PAY DAY and START DAY ═════════════════════════
  s.section('pcorePayDay: monthly, 15 days, weekly');
  try{
    const pd=(c,d,pol)=>F.pcorePayDay(P(c,d),pol||{});
    s.eq('monthly Nov -> 5 Dec',pd('monthly','2026-11-10'),'2026-12-05');
    s.eq('monthly Dec -> 5 Jan next year (Dec to Jan)',pd('monthly','2026-12-10'),'2027-01-05');
    s.eq('monthly Jan (31 days) -> 5 Feb',pd('monthly','2027-01-31'),'2027-02-05');
    s.eq('monthly Feb in a leap year (2028) -> 5 Mar',pd('monthly','2028-02-29'),'2028-03-05');
    s.eq('monthly Feb in a normal year -> 5 Mar',pd('monthly','2027-02-10'),'2027-03-05');
    s.eq('monthly with the policy at 10 -> 10th',pd('monthly','2026-11-10',{payDayMonthly:10}),'2026-12-10');
    s.eq('15 days, first half -> the 15th of the same month',pd('fortnightly','2026-12-03'),'2026-12-15');
    s.eq('15 days, first half, policy 20 -> the 20th',pd('fortnightly','2026-12-03',{payDayFortnightlyFirst:20}),'2026-12-20');
    s.eq('15 days, first half in Feb with the policy at its maximum 28 -> 28 Feb (never past the month)',pd('fortnightly','2027-02-03',{payDayFortnightlyFirst:28}),'2027-02-28');
    s.eq('15 days, first half in a leap Feb, 28 -> 28 Feb',pd('fortnightly','2028-02-03',{payDayFortnightlyFirst:28}),'2028-02-28');
    s.eq('15 days, second half Nov -> 5 Dec',pd('fortnightly','2026-11-20'),'2026-12-05');
    s.eq('15 days, second half Dec -> 5 Jan (Dec to Jan)',pd('fortnightly','2026-12-20'),'2027-01-05');
    s.eq('15 days, second half, policy 8 -> the 8th',pd('fortnightly','2026-12-20',{payDayFortnightlySecond:8}),'2027-01-08');
    s.eq('weekly: the week ending Sun 2026-12-06 -> Tue 2026-12-08',pd('weekly','2026-12-02'),'2026-12-08');
    s.eq('weekly, weekday 0 (Sunday) -> the NEXT Sunday, +7',pd('weekly','2026-12-02',{payDayWeeklyWeekday:0}),'2026-12-13');
    s.eq('weekly, weekday 1 (Monday) -> the day after the Sunday',pd('weekly','2026-12-02',{payDayWeeklyWeekday:1}),'2026-12-07');
    s.eq('weekly, weekday 6 (Saturday) -> +6',pd('weekly','2026-12-02',{payDayWeeklyWeekday:6}),'2026-12-12');
    s.eq('weekly across a month end (week ending Sun 2026-11-01) -> Tue 2026-11-03',pd('weekly','2026-10-28'),'2026-11-03');
    s.eq('weekly across a year end (week ending Sun 2027-01-03) -> Tue 2027-01-05',pd('weekly','2026-12-30'),'2027-01-05');
    s.eq('out-of-range stored policy -> the default pay day',pd('monthly','2026-11-10',{payDayMonthly:40}),'2026-12-05');
    s.eq('out-of-range weekly weekday -> Tuesday',pd('weekly','2026-12-02',{payDayWeeklyWeekday:9}),'2026-12-08');
    s.eq('a null policy uses the defaults',F.pcorePayDay(P('monthly','2026-12-10'),null),'2027-01-05');
    s.eq('a period with no days -> blank',[F.pcorePayDay(null,{}),F.pcorePayDay({cycle:'monthly',periodStart:'x',periodEnd:'y'},{})].join('|'),'|');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('pcoreStartDay: the start of the first period a person is paid for');
  try{
    const sd=(x,pol)=>F.pcoreStartDay(EMP(x),pol||{});
    s.eq('joined long before: the policy date\'s period (monthly -> 2026-11-01)',sd({joinDate:'2025-03-10'}),'2026-11-01');
    s.eq('joined after the policy date: the month containing the join (mid-month, monthly)',sd({joinDate:'2026-12-10'}),'2026-12-01');
    s.eq('15 days, joined on the 10th -> the first half',sd({joinDate:'2026-12-10',payCycle:'fortnightly'}),'2026-12-01');
    s.eq('15 days, joined on the 16th -> the second half',sd({joinDate:'2026-12-16',payCycle:'fortnightly'}),'2026-12-16');
    s.eq('15 days, joined before the policy date -> the half that holds it (1-15 Nov)',sd({payCycle:'fortnightly'}),'2026-11-01');
    s.eq('weekly, joined on a Wednesday -> that week\'s Monday',sd({joinDate:'2026-12-09',payCycle:'weekly'}),'2026-12-07');
    s.eq('weekly, policy date on a Sunday (2026-11-01) -> the FIRST week that begins on/after it (Mon 2 Nov), October is not asked for again (review A1)',sd({payCycle:'weekly'}),'2026-11-02');
    s.eq('weekly, policy date on a Monday starts that very week',sd({payCycle:'weekly'},{payrollStartDate:'2026-11-02'}),'2026-11-02');
    s.eq('weekly, policy date on a Wednesday -> the next Monday',sd({payCycle:'weekly'},{payrollStartDate:'2026-11-04'}),'2026-11-09');
    s.eq('weekly, joined AFTER the policy date mid-week -> that week (the full first period, decision 8)',sd({joinDate:'2026-11-04',payCycle:'weekly'}),'2026-11-02');
    s.eq('monthly and 15 days are unchanged by the weekly rule (policy 2026-11-01 -> November / 1-15 Nov)',sd({})+'|'+sd({payCycle:'fortnightly'}),'2026-11-01|2026-11-01');
    s.eq('a provisional join date counts for nothing',sd({joinDate:'2026-12-10',provisional:true}),'2026-11-01');
    s.eq('provisional false is read as a real date',sd({joinDate:'2026-12-10',provisional:false}),'2026-12-01');
    s.eq('a blank join date -> the policy date',sd({joinDate:''}),'2026-11-01');
    s.eq('no join date field -> the policy date',sd({joinDate:undefined}),'2026-11-01');
    s.eq('a join date that is not a real day -> the policy date',sd({joinDate:'2026-02-30'}),'2026-11-01');
    s.eq('another policy start date (Jan 20 2027, monthly) -> 2027-01-01',sd({},{payrollStartDate:'2027-01-20'}),'2027-01-01');
    s.eq('a join exactly on the policy date',sd({joinDate:'2026-11-01'}),'2026-11-01');
    s.eq('no cycle on the employee is monthly',sd({payCycle:undefined}),'2026-11-01');
    s.eq('null employee -> null',F.pcoreStartDay(null,{})===null,true);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 4. ATTENDANCE WINDOW ═════════════════════════
  s.section('pcoreAttendanceWindow: counted / partly / ignored, and the 15th rule');
  try{
    const w=(pol,today,period)=>{const r=F.pcoreAttendanceWindow(period||P('fortnightly','2026-12-03'),today,pol);return[r.treatment,r.countedFrom,r.countedTo,r.uncountedFrom,r.uncountedTo].join('|');};
    s.eq('blank countsFrom -> ignored, uncounted = the whole period (today after it)',w({},'2026-12-20'),'ignored|||2026-12-01|2026-12-15');
    s.eq('countsFrom before the start -> counted',w({attendanceCountsFrom:'2026-11-01'},'2026-12-20'),'counted|2026-12-01|2026-12-15||');
    s.eq('countsFrom ON the start -> counted',w({attendanceCountsFrom:'2026-12-01'},'2026-12-20'),'counted|2026-12-01|2026-12-15||');
    s.eq('countsFrom inside -> partly, exact ranges',w({attendanceCountsFrom:'2026-12-08'},'2026-12-20'),'partly|2026-12-08|2026-12-15|2026-12-01|2026-12-07');
    s.eq('countsFrom on the last day -> partly, one counted day',w({attendanceCountsFrom:'2026-12-15'},'2026-12-20'),'partly|2026-12-15|2026-12-15|2026-12-01|2026-12-14');
    s.eq('countsFrom after the period (so after `to`) -> ignored',w({attendanceCountsFrom:'2026-12-16'},'2026-12-20'),'ignored|||2026-12-01|2026-12-15');
    s.eq('today = the 15th of a 1-15 period: counted stops at the 14th (the 15th is never an absence)',w({attendanceCountsFrom:'2026-11-01'},'2026-12-15'),'counted|2026-12-01|2026-12-14||');
    s.eq('today = the 15th, ignored: uncounted stops at the 14th too',w({},'2026-12-15'),'ignored|||2026-12-01|2026-12-14');
    s.eq('today = the 15th, partly with countsFrom the 15th -> the counted part is empty, so ignored',w({attendanceCountsFrom:'2026-12-15'},'2026-12-15'),'ignored|||2026-12-01|2026-12-14');
    s.eq('today inside the period (the 10th): counted to the 9th',w({attendanceCountsFrom:'2026-11-01'},'2026-12-10'),'counted|2026-12-01|2026-12-09||');
    s.eq('today = the 16th (after the period): counted to the 15th',w({attendanceCountsFrom:'2026-11-01'},'2026-12-16'),'counted|2026-12-01|2026-12-15||');
    s.eq('today = the first day of the period: nothing to judge -> ignored, empty',w({attendanceCountsFrom:'2026-11-01'},'2026-12-01'),'ignored||||');
    s.eq('today before the period: nothing to judge',w({attendanceCountsFrom:'2026-11-01'},'2026-11-20'),'ignored||||');
    s.eq('a bad today is read as "after the period"',w({attendanceCountsFrom:'2026-11-01'},'nonsense'),'counted|2026-12-01|2026-12-15||');
    s.eq('leap day: a Feb 2028 monthly period, today Mar 5 -> counted to the 29th',w({attendanceCountsFrom:'2028-01-01'},'2028-03-05',P('monthly','2028-02-10')),'counted|2028-02-01|2028-02-29||');
    s.eq('leap day: the 29th as today -> counted to the 28th',w({attendanceCountsFrom:'2028-01-01'},'2028-02-29',P('monthly','2028-02-10')),'counted|2028-02-01|2028-02-28||');
    s.eq('month change: today the 1st of next month -> the previous month, whole',w({attendanceCountsFrom:'2026-01-01'},'2027-01-01',P('monthly','2026-12-10')),'counted|2026-12-01|2026-12-31||');
    s.eq('a bad period -> ignored, empty',[F.pcoreAttendanceWindow(null,'2026-12-20',{}).treatment,F.pcoreAttendanceWindow({periodStart:'x',periodEnd:'y'},'2026-12-20',{}).uncountedFrom].join('|'),'ignored|');
    const r=F.pcoreAttendanceWindow(P('fortnightly','2026-12-03'),'2026-12-20',{attendanceCountsFrom:'2026-12-08'});
    s.eq('the window carries the policy value and the last judged day',[r.countsFrom,r.to].join('|'),'2026-12-08|2026-12-15');
    s.eq('uncounted workdays: Dec 1-7 2026 has 7 days, one Sunday -> 6',r.uncountedWorkdays,6);
    s.eq('uncounted workdays of a whole 1-15 Dec (14 non-Sundays after Sundays 6 and 13) = 13',F.pcoreAttendanceWindow(P('fortnightly','2026-12-03'),'2026-12-20',{}).uncountedWorkdays,13);
    s.eq('uncounted workdays: nothing uncounted -> 0',F.pcoreAttendanceWindow(P('fortnightly','2026-12-03'),'2026-12-20',{attendanceCountsFrom:'2026-11-01'}).uncountedWorkdays,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 5. PAID THROUGH ═════════════════════════
  s.section('pcorePaidThrough: contiguous paid coverage from the start day');
  try{
    const pt=(slips,start)=>{const r=F.pcorePaidThrough(slips,start);return[r.paidThrough,r.latestPaidEnd,J(r.gaps),r.count].join('|');};
    s.eq('nothing paid -> null',pt([],'2026-11-01'),'||[]|0');
    s.eq('one paid month from the start',pt([SL()],'2026-11-01'),'2026-11-30|2026-11-30|[]|1');
    s.eq('two months, contiguous',pt([SL(),SL({periodStart:'2026-12-01',periodEnd:'2026-12-31',month:'2026-12'})],'2026-11-01'),'2026-12-31|2026-12-31|[]|2');
    s.eq('a gap in the middle (Nov and Jan paid, Dec missed): paid through Nov 30, gap is December',
      pt([SL(),SL({periodStart:'2027-01-01',periodEnd:'2027-01-31',month:'2027-01'})],'2026-11-01'),'2026-11-30|2027-01-31|[{"from":"2026-12-01","to":"2026-12-31"}]|2');
    s.eq('the start month unpaid but a later month paid: null, the gap is the start month',
      pt([SL({periodStart:'2026-12-01',periodEnd:'2026-12-31',month:'2026-12'})],'2026-11-01'),'|2026-12-31|[{"from":"2026-11-01","to":"2026-11-30"}]|1');
    s.eq('drafts and approved slips are ignored',pt([SL({status:'draft'}),SL({status:'approved'}),SL({status:undefined})],'2026-11-01'),'||[]|0');
    s.eq('a draft beside a paid slip does not extend it',pt([SL(),SL({periodStart:'2026-12-01',periodEnd:'2026-12-31',month:'2026-12',status:'draft'})],'2026-11-01'),'2026-11-30|2026-11-30|[]|1');
    s.eq('a paid period that ends BEFORE the start day is ignored',pt([SL({periodStart:'2026-10-01',periodEnd:'2026-10-31',month:'2026-10'})],'2026-11-01'),'||[]|0');
    s.eq('a paid period that STRADDLES the start day counts (start 2026-11-16, paid the whole month)',pt([SL()],'2026-11-16'),'2026-11-30|2026-11-30|[]|1');
    s.eq('a legacy monthly slip (no cycle fields, only month) counts',pt([{employeeId:'e1',status:'paid',month:'2026-11'}],'2026-11-01'),'2026-11-30|2026-11-30|[]|1');
    s.eq('a legacy slip with a bad month is ignored',pt([{employeeId:'e1',status:'paid',month:'nope'},{status:'paid'}],'2026-11-01'),'||[]|0');
    s.eq('an outside payment (paidExternally) is a paid slip like any other',pt([FN('2026-11-01','2026-11-15',{paidExternally:true,paidVia:'outside'})],'2026-11-01'),'2026-11-15|2026-11-15|[]|1');
    // adjacency: one outside payment covering two consecutive 15-day periods, entered as two slips that TOUCH
    s.eq('ADJACENT: 1-15 and 16-30 Nov (touching) are contiguous: paid through Nov 30',pt([FN('2026-11-01','2026-11-15'),FN('2026-11-16','2026-11-30')],'2026-11-01'),'2026-11-30|2026-11-30|[]|2');
    s.eq('ADJACENT in the other order in the array gives the same answer',pt([FN('2026-11-16','2026-11-30'),FN('2026-11-01','2026-11-15')],'2026-11-01'),'2026-11-30|2026-11-30|[]|2');
    s.eq('ADJACENT across a year end (16-31 Dec then 1-15 Jan)',pt([FN('2026-12-16','2026-12-31'),FN('2027-01-01','2027-01-15')],'2026-12-16'),'2027-01-15|2027-01-15|[]|2');
    s.eq('three touching 15-day slips walk through',pt([FN('2026-11-01','2026-11-15'),FN('2026-11-16','2026-11-30'),FN('2026-12-01','2026-12-15')],'2026-11-01'),'2026-12-15|2026-12-15|[]|3');
    s.eq('a one-day hole between two 15-day slips is a gap of that day',pt([FN('2026-11-01','2026-11-14'),FN('2026-11-16','2026-11-30')],'2026-11-01'),'2026-11-14|2026-11-30|[{"from":"2026-11-15","to":"2026-11-15"}]|2');
    s.eq('mixed cycles: a paid 1-15 then a paid weekly 16-22 touching it',pt([FN('2026-11-01','2026-11-15'),SL({cycle:'weekly',periodStart:'2026-11-16',periodEnd:'2026-11-22',month:'2026-11'})],'2026-11-01'),'2026-11-22|2026-11-22|[]|2');
    s.eq('overlapping paid slips (a legacy month and a 15-day half of it): no double count in the walk',pt([SL(),FN('2026-11-16','2026-11-30')],'2026-11-01'),'2026-11-30|2026-11-30|[]|2');
    s.eq('duplicates of one period',pt([SL(),SL()],'2026-11-01'),'2026-11-30|2026-11-30|[]|2');
    s.eq('a paid slip covering several periods paid after a later one is fine (sorted internally)',pt([SL({periodStart:'2026-12-01',periodEnd:'2026-12-31',month:'2026-12'}),SL()],'2026-11-01'),'2026-12-31|2026-12-31|[]|2');
    s.eq('a bad start day -> null',pt([SL()],'nope'),'||[]|0');
    s.eq('null start day -> null',[F.pcorePaidThrough([SL()],null).paidThrough,F.pcorePaidThrough([SL()],undefined).count].join('|'),'|0');
    s.eq('slips not an array -> nothing',F.pcorePaidThrough(null,'2026-11-01').paidThrough,null);
    s.eq('null entries in the list do not throw',F.pcorePaidThrough([null,undefined,SL()],'2026-11-01').paidThrough,'2026-11-30');
    // the leading gap AND a later gap
    const two=F.pcorePaidThrough([FN('2026-11-16','2026-11-30'),FN('2026-12-16','2026-12-31')],'2026-11-01');
    s.eq('two gaps are both listed (before the first and between)',J(two.gaps),'[{"from":"2026-11-01","to":"2026-11-15"},{"from":"2026-12-01","to":"2026-12-15"}]');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 6. DUE STATE ═════════════════════════
  s.section('pcoreDueState: paid / covered / blocked / due / upcoming, and overdue');
  try{
    const ds=(period,today,slips,pol,id)=>F.pcoreDueState(period,today,pol||{},slips||[],id===undefined?'e1':id);
    const line=r=>[r.state,r.payDay,r.overdue].join('|');
    const H1=P('fortnightly','2026-12-03'),H2=P('fortnightly','2026-12-20'),NOV=P('monthly','2026-11-10'),DEC=P('monthly','2026-12-10'),WK=P('weekly','2026-12-02');
    s.eq('1-15 on the 14th is upcoming',line(ds(H1,'2026-12-14')),'upcoming|2026-12-15|false');
    s.eq('1-15 on the 15th (its pay day) is due',line(ds(H1,'2026-12-15')),'due|2026-12-15|false');
    s.eq('1-15 on the 16th is due and overdue',line(ds(H1,'2026-12-16')),'due|2026-12-15|true');
    s.eq('monthly: on its last day it is still upcoming',line(ds(NOV,'2026-11-30')),'upcoming|2026-12-05|false');
    s.eq('monthly: due from the 1st after the month ends (before the pay day)',line(ds(NOV,'2026-12-01')),'due|2026-12-05|false');
    s.eq('monthly: overdue the day after the pay day',line(ds(NOV,'2026-12-06')),'due|2026-12-05|true');
    s.eq('monthly: not overdue ON the pay day',line(ds(NOV,'2026-12-05')),'due|2026-12-05|false');
    s.eq('16-end half: still upcoming on its last day',line(ds(H2,'2026-12-31')),'upcoming|2027-01-05|false');
    s.eq('16-end half: due on Jan 1',line(ds(H2,'2027-01-01')),'due|2027-01-05|false');
    s.eq('weekly: the Sunday is upcoming, the Monday after it is due',[ds(WK,'2026-12-06').state,ds(WK,'2026-12-07').state].join(),'upcoming,due');
    s.eq('weekly: overdue after the Tuesday',[ds(WK,'2026-12-08').overdue,ds(WK,'2026-12-09').overdue].join(),'false,true');
    s.eq('a period that has not started is upcoming',line(ds(DEC,'2026-11-20')),'upcoming|2027-01-05|false');
    // paid and external
    s.eq('a paid slip of exactly this period -> paid (never overdue)',line(ds(NOV,'2027-02-01',[SL()])),'paid|2026-12-05|false');
    s.eq('an outside-paid slip of this period -> paid',line(ds(H1,'2026-12-20',[FN('2026-12-01','2026-12-15',{paidExternally:true})])),'paid|2026-12-15|false');
    s.eq('a legacy monthly slip (no cycle) of this month -> paid',line(ds(NOV,'2026-12-20',[{employeeId:'e1',status:'paid',month:'2026-11'}])),'paid|2026-12-05|false');
    s.eq('a DRAFT of this period does not make it paid',ds(NOV,'2026-12-20',[SL({status:'draft'})]).state,'due');
    s.eq('an approved slip of this period does not make it paid',ds(NOV,'2026-12-20',[SL({status:'approved'})]).state,'due');
    // covered
    s.eq('a legacy monthly slip makes a 15-day half of that month COVERED',ds(P('fortnightly','2026-11-03'),'2026-12-20',[{employeeId:'e1',status:'paid',month:'2026-11'}]).state,'covered');
    s.eq('covered is never overdue',ds(P('fortnightly','2026-11-03'),'2026-12-20',[{employeeId:'e1',status:'paid',month:'2026-11'}]).overdue,false);
    s.eq('TOUCHING paid 15-day slips cover the monthly period (one outside payment for two periods)',ds(NOV,'2026-12-20',[FN('2026-11-01','2026-11-15'),FN('2026-11-16','2026-11-30')]).state,'covered');
    s.eq('...in either array order',ds(NOV,'2026-12-20',[FN('2026-11-16','2026-11-30'),FN('2026-11-01','2026-11-15')]).state,'covered');
    // blocked
    s.eq('a paid 1-15 makes the monthly period BLOCKED (cannot be paid whole)',ds(NOV,'2026-12-20',[FN('2026-11-01','2026-11-15')]).state,'blocked');
    s.eq('...and names the overlapping period',J(ds(NOV,'2026-12-20',[FN('2026-11-01','2026-11-15')]).blockedBy),'["1–15 Nov 2026"]');
    s.eq('blocked still carries the pay day and the overdue flag',line(ds(NOV,'2026-12-20',[FN('2026-11-01','2026-11-15')])),'blocked|2026-12-05|true');
    s.eq('a paid week half-inside the month (30 Nov - 6 Dec) blocks December',ds(DEC,'2026-12-20',[SL({cycle:'weekly',periodStart:'2026-11-30',periodEnd:'2026-12-06',month:'2026-11'})]).state,'blocked');
    // adjacency must never block
    s.eq('ADJACENT: a paid 16-30 Nov does NOT block 1-15 Dec (they touch, they share no day)',ds(H1,'2026-12-20',[FN('2026-11-16','2026-11-30')]).state,'due');
    s.eq('ADJACENT: a paid 1-15 Dec does NOT block 16-31 Dec',ds(H2,'2027-01-02',[FN('2026-12-01','2026-12-15')]).state,'due');
    s.eq('ADJACENT: a paid monthly Nov does not block monthly Dec',ds(DEC,'2027-01-02',[SL()]).state,'due');
    s.eq('ADJACENT: a paid week ending Sun 29 Nov does not block the week starting Mon 30 Nov',ds(WK,'2026-12-20',[SL({cycle:'weekly',periodStart:'2026-11-23',periodEnd:'2026-11-29',month:'2026-11'})]).state,'due');
    // other people and shapes
    s.eq('another employee\'s paid slip is ignored (empId given)',ds(NOV,'2026-12-20',[SL({employeeId:'e2'})]).state,'due');
    s.eq('a slip with no employeeId is read as this person\'s',ds(NOV,'2026-12-20',[SL({employeeId:undefined})]).state,'paid');
    s.eq('a bad period -> invalid',ds({periodStart:'x',periodEnd:'y'},'2026-12-20').state,'invalid');
    s.eq('a null period -> invalid',ds(null,'2026-12-20').state,'invalid');
    s.eq('policy pay day 20 for the 1-15 half: due on the 16th (ended), overdue only after the 20th',[ds(H1,'2026-12-16',[],{payDayFortnightlyFirst:20}).overdue,ds(H1,'2026-12-21',[],{payDayFortnightlyFirst:20}).overdue].join(),'false,true');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 7. PERSON PLAN, STRIP, DUE COUNT ═════════════════════════
  s.section('pcorePersonPlan: every period of one person');
  try{
    const plan=(emp,slips,today,pol)=>F.pcorePersonPlan(emp,slips,today,pol||{});
    const states=pl=>pl.periods.map(r=>r.period.periodStart+':'+r.state).join(' ');
    let pl=plan(EMP(),[],'2026-12-10');
    s.eq('monthly person, Dec 10: November is due, December upcoming',states(pl),'2026-11-01:due 2026-12-01:upcoming');
    s.eq('payable, start day, cycle, one due, no paid-through',[pl.payable,pl.startDay,pl.cycle,pl.dueCount,pl.paidThrough].join('|'),'true|2026-11-01|monthly|1|');
    s.eq('nextUnpaid is November',pl.nextUnpaid&&pl.nextUnpaid.period.periodStart,'2026-11-01');
    s.eq('the row carries the pay day and the overdue flag (Nov pay day 5 Dec, today Dec 10 -> overdue)',[pl.periods[0].payDay,pl.periods[0].overdue].join('|'),'2026-12-05|true');
    pl=plan(EMP(),[SL()],'2026-12-10');
    s.eq('November paid: it is paid, December is the next',states(pl),'2026-11-01:paid 2026-12-01:upcoming');
    s.eq('dueCount 0, paid through Nov 30, nextUnpaid December',[pl.dueCount,pl.paidThrough,pl.nextUnpaid.period.periodStart].join('|'),'0|2026-11-30|2026-12-01');
    s.eq('the paid row carries the paid slip, not a draft',[String(pl.periods[0].slip),pl.periods[0].paidSlip.status].join('|'),'null|paid');
    const draft=SL({status:'draft'}),appr=SL({status:'approved'});
    pl=plan(EMP(),[draft],'2026-12-10');
    s.eq('a draft is attached to its period',pl.periods[0].slip.status,'draft');
    pl=plan(EMP(),[draft,appr],'2026-12-10');
    s.eq('an approved slip wins over a draft of the same period',pl.periods[0].slip.status,'approved');
    pl=plan(EMP(),[SL({employeeId:'e2'})],'2026-12-10');
    s.eq('another employee\'s slip is ignored',pl.periods[0].state,'due');
    pl=plan(EMP({payCycle:'fortnightly'}),[],'2026-12-16');
    s.eq('15 days, Dec 16: five halves from 1 Nov',states(pl),'2026-11-01:due 2026-11-16:due 2026-12-01:due 2026-12-16:upcoming');
    s.eq('three halves are due (1-15 Nov, 16-30 Nov, 1-15 Dec); the 16-31 Dec half is upcoming',pl.dueCount,3);
    pl=plan(EMP({payCycle:'fortnightly'}),[FN('2026-11-01','2026-11-15'),FN('2026-11-16','2026-11-30')],'2026-12-16');
    s.eq('two touching outside slips: both paid, no clash, paid through Nov 30',[states(pl),pl.paidThrough].join(' / '),'2026-11-01:paid 2026-11-16:paid 2026-12-01:due 2026-12-16:upcoming / 2026-11-30');
    pl=plan(EMP({payCycle:'fortnightly'}),[SL()],'2026-12-16');
    s.eq('a legacy monthly paid slip: both November halves are covered, December due',states(pl),'2026-11-01:covered 2026-11-16:covered 2026-12-01:due 2026-12-16:upcoming');
    pl=plan(EMP({payCycle:'fortnightly'}),[FN('2026-11-01','2026-11-15')],'2026-12-16');
    s.eq('a paid first half only: the second half is due, nothing blocked',states(pl).split(' ').slice(0,2).join(' '),'2026-11-01:paid 2026-11-16:due');
    pl=plan(EMP({payCycle:'weekly'}),[],'2026-11-10');
    s.eq('weekly: from the first Monday on/after the policy date (the week 26 Oct - 1 Nov is October\'s, review A1)',pl.periods.map(r=>r.period.periodStart).join(','),'2026-11-02,2026-11-09');
    s.eq('weekly: no period that begins before payrollStartDate is ever due or payable',pl.periods.every(r=>r.period.periodStart>='2026-11-01'),true);
    pl=plan(EMP({payCycle:'fortnightly',joinDate:'2026-12-10'}),[],'2026-12-14');
    s.eq('joined 10 Dec on 15 days: the 1-15 Dec half only, still upcoming on the 14th',states(pl),'2026-12-01:upcoming');
    pl=plan(EMP({joinDate:'2027-03-01'}),[],'2026-12-10');
    s.eq('a person whose start is in the future has no periods yet',[pl.periods.length,String(pl.nextUnpaid),pl.dueCount].join('|'),'0|null|0');
    pl=plan(EMP({status:'inactive'}),[],'2026-12-10');
    s.eq('inactive: not payable, no periods, the reason is given',[pl.payable,pl.reason,pl.periods.length,pl.dueCount,String(pl.nextUnpaid)].join('|'),'false|inactive|0|0|null');
    pl=plan(EMP({payType:'piece'}),[],'2026-12-10');
    s.eq('piece on a monthly cycle: not payable (Phase E reason piece-not-weekly; was piece-later)',[pl.payable,pl.reason,pl.periods.length].join('|'),'false|piece-not-weekly|0');
    pl=plan(EMP({basicSalary:0}),[],'2026-12-10');
    s.eq('no basic: not payable',[pl.payable,pl.reason].join('|'),'false|no-basic');
    pl=plan(EMP({payCycle:'weekly',joinDate:'2020-01-01'}),[],'2026-12-10',{payrollStartDate:'2020-01-01'});
    s.eq('a very old start with NOTHING paid is capped at 120 periods (the oldest, which must be paid next) and says so',[pl.periods.length,pl.truncated,pl.periodsTotal>120].join('|'),'120|true|true');
    pl=plan(EMP(),[],'2026-12-10');
    s.eq('a normal plan is not truncated',pl.truncated,false);
    pl=plan(EMP({payCycle:'fortnightly'}),[FN('2026-11-16','2026-11-30')],'2026-12-16');
    s.eq('a gap before a later payment is reported (Nov 1-15 unpaid)',J(pl.gaps),'[{"from":"2026-11-01","to":"2026-11-15"}]');
    s.eq('no today -> no periods, no throw',plan(EMP(),[],'').periods.length,0);
    s.eq('a null employee -> not payable',plan(null,[],'2026-12-10').payable,false);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('pcorePrevMonthEnd, pcoreStripCounts (the owner\'s M rule), pcoreDueCount');
  try{
    s.eq('Dec 10 2026 -> Nov 30',F.pcorePrevMonthEnd('2026-12-10'),'2026-11-30');
    s.eq('the 1st of a month -> the day before',F.pcorePrevMonthEnd('2026-12-01'),'2026-11-30');
    s.eq('Jan 5 2027 -> Dec 31 (year change)',F.pcorePrevMonthEnd('2027-01-05'),'2026-12-31');
    s.eq('Mar 1 2028 -> Feb 29 (leap)',F.pcorePrevMonthEnd('2028-03-01'),'2028-02-29');
    s.eq('Mar 1 2027 -> Feb 28',F.pcorePrevMonthEnd('2027-03-01'),'2027-02-28');
    s.eq('a bad day -> blank',[F.pcorePrevMonthEnd('x'),F.pcorePrevMonthEnd(null)].join('|'),'|');
    const E=(id,x)=>EMP(Object.assign({_id:id,name:'Employee '+id.toUpperCase()},x||{}));
    const emps=[
      E('a'),E('b'),E('c'),                                                    // 3 payable monthly people
      E('d',{status:'inactive'}),                                              // out: inactive
      E('e',{basicSalary:0}),                                                  // out: zero basic, not piece
      E('f',{onPayroll:false}),                                                // out: off payroll
      E('g',{joinDate:'2026-12-08'}),                                          // out: starts in December, after Nov 30
      E('h',{payType:'piece',basicSalary:0}),                                  // out: piece (not payable in B)
      E('i',{payCycle:'fortnightly',joinDate:'2026-11-20'})                     // in: second half of Nov
    ];
    const by={a:[SL({employeeId:'a'})],b:[SL({employeeId:'b',status:'draft'})],c:[],d:[SL({employeeId:'d'})],g:[],
      i:[FN('2026-11-16','2026-11-30',{employeeId:'i'})]};
    const r=F.pcoreStripCounts(emps,by,'2026-11-30',{});
    s.eq('M counts exactly the people payable on Nov 30 (a, b, c, i)',r.m,4);
    s.eq('N = a (Nov paid) and i (second half paid): 2',r.n,2);
    s.eq('the ids are returned',[J(r.paidIds),J(r.unpaidIds),r.refDay].join('|'),'["a","i"]|["b","c"]|2026-11-30');
    s.eq('a person whose start is after the date is not in M (g starts 2026-12-01)',r.paidIds.concat(r.unpaidIds).indexOf('g')<0,true);
    s.eq('...but is in M once the date reaches their start (Dec 31)',F.pcoreStripCounts(emps,by,'2026-12-31',{}).m,5);
    s.eq('a date before everyone\'s start (Oct 31) -> 0 of 0',[F.pcoreStripCounts(emps,by,'2026-10-31',{}).n,F.pcoreStripCounts(emps,by,'2026-10-31',{}).m].join('|'),'0|0');
    s.eq('a slip paid through a LATER date still counts as paid through the earlier one',F.pcoreStripCounts([E('a')],{a:[SL({employeeId:'a'}),SL({employeeId:'a',periodStart:'2026-12-01',periodEnd:'2026-12-31',month:'2026-12'})]},'2026-11-30',{}).n,1);
    s.eq('a gap before the date means not paid through it (Dec paid, Nov not)',F.pcoreStripCounts([E('a')],{a:[SL({employeeId:'a',periodStart:'2026-12-01',periodEnd:'2026-12-31',month:'2026-12'})]},'2026-12-31',{}).n,0);
    s.eq('a bad reference day -> 0 of 0',[F.pcoreStripCounts(emps,by,'',{}).m,F.pcoreStripCounts(emps,by,'nope',{}).n].join('|'),'0|0');
    s.eq('no employees / no map do not throw',[F.pcoreStripCounts([],null,'2026-11-30',{}).m,F.pcoreStripCounts(null,{}, '2026-11-30',{}).m].join('|'),'0|0');
    // due count at Dec 10: a (Nov paid; Dec upcoming) 0, b (draft only: Nov due) 1, c 1, i (Nov second half paid; Dec 1-15 upcoming) 0, g (Dec upcoming) 0 -> 2
    s.eq('due count: b and c have a due period, nobody else',F.pcoreDueCount(emps,by,'2026-12-10',{}),2);
    s.eq('due count is zero when everything payable is paid up',F.pcoreDueCount([E('a')],{a:[SL({employeeId:'a'})]},'2026-12-10',{}),0);
    s.eq('due count on bad input',[F.pcoreDueCount(null,{},'2026-12-10',{}),F.pcoreDueCount(emps,null,'2026-12-10',{})].join('|'),'0|4');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 8. THE PAYSLIP ═════════════════════════
  const MONEY=['basicSalary','monthlyBasic','workingDays','presentDays','lateDays','lateAbsentEquivalent','effectiveAbsentDays','actualAbsentDays','dailyRate','absentDeduction',
    'grossSalary','advanceDeduction','loanDeduction','loanVariable','purchasingDeduction','otherDeductions','totalDeductions','netPayable','employeeId','employeeName','designation','department','paygrade'];
  s.section('pcoreComputeSlip: with nothing typed, every money field equals _computeOneRow (30+ generated cases, all three cycles)');
  try{
    let seed=20261207;const rnd=n=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed%n;};
    const basics=[26000,25001,31777,100000,12345,13,0,26001,45500,60000];
    const periods={monthly:P('monthly','2026-12-10'),fortnightly:P('fortnightly','2026-12-03'),weekly:P('weekly','2026-12-02')};
    let cases=0,bad=[];
    for(let i=0;i<48;i++){
      const cycle=['monthly','fortnightly','weekly'][i%3];
      const emp=EMP({payCycle:cycle,basicSalary:basics[rnd(basics.length)],advanceBalance:[0,500,5000,40000][rnd(4)],loanBalance:[0,800,8000,500000][rnd(4)],
        loanMonthlyDeduction:[0,1000,3000][rnd(3)],purchasingDeduction:[0,2600,7777,30000][rnd(4)]});
      const att=rnd(5)===0?null:{present:rnd(20),late:rnd(9),absent:rnd(12)};
      const wd=[26,30,28][rnd(3)];
      const raw={workingDaysPerMonth:wd,attendanceCountsFrom:'2026-01-01'};
      const slip=F.pcoreComputeSlip(emp,att,raw,periods[cycle],{},{today:'2027-01-20',now:1});
      const row=F._computeOneRow(emp,att,{workingDaysPerMonth:wd},periods[cycle]);
      const diff=MONEY.filter(k=>slip[k]!==row[k]);
      cases++;
      if(diff.length)bad.push(i+':'+cycle+':'+diff.map(k=>k+' '+slip[k]+'!='+row[k]).join(','));
    }
    s.ok(cases+' generated cases: every money field equals _computeOneRow',bad.length===0&&cases>=20,bad.slice(0,3).join(' ; '));
    // the same with the policy left at its default working days and a null att
    const e2=EMP({payCycle:'fortnightly',basicSalary:25001,advanceBalance:700,loanBalance:3000,loanMonthlyDeduction:1001,purchasingDeduction:999});
    const a=F.pcoreComputeSlip(e2,{present:9,late:7,absent:2},{attendanceCountsFrom:'2026-01-01'},periods.fortnightly,{},{today:'2027-01-20'});
    const b=F._computeOneRow(e2,{present:9,late:7,absent:2},{},periods.fortnightly);
    s.ok('the shipped working days (30) match too, including a late->absent conversion and half rupees',MONEY.every(k=>a[k]===b[k]),MONEY.filter(k=>a[k]!==b[k]).join());
    s.eq('...absent = 2 + floor(7/3)=2 -> 4 days x (25001/30) = 3333',a.absentDeduction,3333);
    // ignored attendance: the same slip, but attendance not counted -> no absences deducted even when att is handed over
    const ig=F.pcoreComputeSlip(EMP({payCycle:'monthly'}),{present:3,late:0,absent:9},POL,periods.monthly,{},{today:'2027-01-20'});
    s.eq('attendance NOT counted (blank countsFrom): the device absences are ignored even if handed over',[ig.absentDeduction,ig.presentDays,ig.actualAbsentDays,ig.grossSalary].join(),'0,0,0,26000');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('pcoreComputeSlip: unpaid days typed by hand, the combined cap, rounding');
  try{
    const CTX={today:'2026-12-20',now:1700000000000,user:{u:'afnan',name:'Owner One'},rev:1};
    const E1=EMP({payCycle:'fortnightly',basicSalary:26000});
    const H1=P('fortnightly','2026-12-03');
    let r=F.pcoreComputeSlip(E1,null,POL,H1,{manualDays:2,manualNote:'away'},CTX);
    s.eq('2 unpaid days x 1000 = 2000 off 13000 -> gross 11000',[r.absentDeduction,r.attendance.manualDeduction,r.grossSalary,r.netPayable].join(),'0,2000,11000,11000');
    s.eq('the attendance snapshot: ignored, uncounted = the whole half, manual stored',[r.attendance.treatment,r.attendance.uncountedFrom,r.attendance.uncountedTo,r.attendance.manualDays,r.attendance.manualNote].join('|'),'ignored|2026-12-01|2026-12-15|2|away');
    s.eq('no problems',r.problems.length,0);
    // partly: counted 8-15, uncounted 1-7 (6 workdays); absent 10 -> 10000; manual 5 -> 5000 would pass the base: reduced to 3000
    const POLP=Object.assign({},POL,{attendanceCountsFrom:'2026-12-08'});
    r=F.pcoreComputeSlip(E1,{present:0,late:0,absent:10},POLP,H1,{manualDays:5,manualNote:'n'},CTX);
    s.eq('partly: absent 10000 + manual 5000 > base 13000 -> manual is reduced to 3000',[r.absentDeduction,r.attendance.manualDeduction,r.grossSalary].join(),'10000,3000,0');
    s.eq('...the snapshot says so: treatment partly, counted 8-15, uncounted 1-7',[r.attendance.treatment,r.attendance.countedFrom,r.attendance.countedTo,r.attendance.uncountedFrom,r.attendance.uncountedTo].join('|'),'partly|2026-12-08|2026-12-15|2026-12-01|2026-12-07');
    s.eq('the typed days are kept as typed (5), only the deduction is capped',r.attendance.manualDays,5);
    s.eq('absent + manual never exceed the base',r.absentDeduction+r.attendance.manualDeduction<=13000,true);
    r=F.pcoreComputeSlip(E1,{present:8,late:0,absent:0},POLP,H1,{manualDays:1.5,manualNote:'n'},CTX);
    s.eq('half days: 1.5 x 1000 = 1500',r.attendance.manualDeduction,1500);
    // the cap on typed days = workdays in the uncounted range
    r=F.pcoreComputeSlip(E1,null,POLP,H1,{manualDays:7,manualNote:'n'},CTX);
    s.eq('more days than the uncounted working days (6) -> clamped to 6 and a problem is named',[r.attendance.manualDays,r.attendance.manualDeduction,r.problems.map(p=>p.code).join()].join('|'),'6|6000|manual-days-over-cap');
    r=F.pcoreComputeSlip(E1,{present:14,late:0,absent:0},POLC,H1,{manualDays:1,manualNote:'n'},CTX);
    s.eq('attendance fully counted: nothing uncounted, so typed days are over the cap (0) and not deducted',[r.attendance.manualDays,r.attendance.manualDeduction,r.problems.map(p=>p.code).join()].join('|'),'0|0|manual-days-over-cap');
    r=F.pcoreComputeSlip(E1,null,POL,H1,{manualDays:1.3,manualNote:'n'},CTX);
    s.eq('a step other than a half: rounded to the nearest half (1.5) and named',[r.attendance.manualDays,r.problems.map(p=>p.code).join()].join('|'),'1.5|manual-days-step');
    r=F.pcoreComputeSlip(E1,null,POL,H1,{manualDays:-1,manualNote:'n'},CTX);
    s.eq('negative days -> 0 and named',[r.attendance.manualDays,r.attendance.manualDeduction,r.problems.map(p=>p.code).join()].join('|'),'0|0|manual-days-invalid');
    r=F.pcoreComputeSlip(E1,null,POL,H1,{manualDays:'abc',manualNote:'n'},CTX);
    s.eq('text days -> 0 and named',[r.attendance.manualDays,r.problems.map(p=>p.code).join()].join('|'),'0|manual-days-invalid');
    r=F.pcoreComputeSlip(E1,null,POL,H1,{manualDays:2},CTX);
    s.eq('days without a note -> a problem (the note is required when days > 0)',r.problems.map(p=>p.code).join(),'manual-note-required');
    r=F.pcoreComputeSlip(E1,null,POL,H1,{manualDays:0,manualNote:'stale note'},CTX);
    s.eq('no days: the note is not stored, nothing named',[r.attendance.manualNote,r.problems.length].join('|'),'|0');
    r=F.pcoreComputeSlip(E1,null,POL,H1,{},{today:'2026-12-20',manualDays:1,manualNote:'via ctx'});
    s.eq('ctx carries the same keys as a fallback when input has none',[r.attendance.manualDays,r.attendance.manualNote].join('|'),'1|via ctx');
    // rounding: once per line, half rupees go up
    const E13=EMP({basicSalary:13});
    r=F.pcoreComputeSlip(E13,null,POL,P('monthly','2026-12-10'),{manualDays:1,manualNote:'n'},CTX);
    s.eq('13 / 26 = 0.5 per day -> 1 day rounds up to 1 rupee',[r.attendance.manualDeduction,r.grossSalary].join(),'1,12');
    r=F.pcoreComputeSlip(EMP({basicSalary:25001,payCycle:'fortnightly'}),null,POL,H1,{manualDays:0.5,manualNote:'n'},CTX);
    s.eq('25001 on 15 days: base 12501 (12500.5 up); 0.5 day x 961.5 = 480.75 -> 481; gross 12020',[r.basicSalary,r.attendance.manualDeduction,r.grossSalary,r.dailyRate].join(),'12501,481,12020,962');
    r=F.pcoreComputeSlip(EMP({basicSalary:26000,payCycle:'weekly'}),null,POL,P('weekly','2026-12-02'),{manualDays:1,manualNote:'n'},CTX);
    s.eq('weekly: base 6000 (26000 x 12/52), a day is still 1000 (a day costs the same on every cycle)',[r.basicSalary,r.attendance.manualDeduction,r.grossSalary].join(),'6000,1000,5000');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('pcoreComputeSlip: deductions, the other line, purchasing, the snapshot');
  try{
    const CTX={today:'2026-12-20',now:1700000000000,user:{u:'afnan',name:'Owner One'},rev:3};
    const E1=EMP({payCycle:'fortnightly',basicSalary:26000,advanceBalance:5000,loanBalance:8000,loanMonthlyDeduction:1000,purchasingDeduction:2600});
    const H1=P('fortnightly','2026-12-03');
    let r=F.pcoreComputeSlip(E1,null,POL,H1,{manualDays:2,manualNote:'away',other:300,otherNote:'Uniform'},CTX);
    // base 13000, manual 2000 -> gross 11000; purchasing 1300; other 300 -> available 9400; advance 5000; loan min(500,8000,4400)=500
    s.eq('gross 11000, purchasing 1300 (flat, prorated), other 300 kept SEPARATE',[r.grossSalary,r.purchasingDeduction,r.otherDeductions].join(),'11000,1300,300');
    s.eq('advance 5000 first, then the loan 500',[r.advanceDeduction,r.loanDeduction].join(),'5000,500');
    s.eq('total 7100, net 3900',[r.totalDeductions,r.netPayable].join(),'7100,3900');
    s.eq('deductionDetail.advance: before 5000, deducted 5000, after 0, carried 0',J(r.deductionDetail.advance),'{"balanceBefore":5000,"deducted":5000,"balanceAfter":0,"carried":0}');
    s.eq('deductionDetail.loan: installment 500 (half of 1000), before 8000, after 7500, 8 months left, legacy null (no loan records given), not variable',J(r.deductionDetail.loan),'{"installment":500,"balanceBefore":8000,"balanceAfter":7500,"monthsLeft":8,"legacy":null,"variable":false}');
    s.eq('deductionDetail.purchases: the flat figure, no items',J(r.deductionDetail.purchases),'{"flat":1300,"items":[]}');
    s.eq('deductionDetail.other: amount and note',J(r.deductionDetail.other),'{"amount":300,"note":"Uniform"}');
    s.eq('otherNote on the slip',r.otherNote,'Uniform');
    s.eq('purchasingDeduction and otherDeductions are never merged',[r.purchasingDeduction!==r.otherDeductions,('items' in r.deductionDetail.purchases),('purchasing' in r.deductionDetail)].join(),'true,true,false');
    // the advance cannot be taken beyond what the pay can carry: carried flows to the next slip
    const Ebig=EMP({payCycle:'monthly',basicSalary:10000,advanceBalance:30000,purchasingDeduction:2000});
    r=F.pcoreComputeSlip(Ebig,null,POL,P('monthly','2026-12-10'),{},CTX);
    s.eq('advance larger than the pay: only what is left after purchasing (8000) is taken, 22000 is carried',J(r.deductionDetail.advance),'{"balanceBefore":30000,"deducted":8000,"balanceAfter":22000,"carried":22000}');
    s.eq('net is 0 and never negative',[r.netPayable,r.totalDeductions].join(),'0,10000');
    r=F.pcoreComputeSlip(EMP({basicSalary:10000,loanBalance:900,loanMonthlyDeduction:2000}),null,POL,P('monthly','2026-12-10'),{},CTX);
    s.eq('a loan installment above the balance is capped at the balance; months left 0',[r.loanDeduction,r.deductionDetail.loan.balanceAfter,r.deductionDetail.loan.monthsLeft].join(),'900,0,0');
    r=F.pcoreComputeSlip(EMP({basicSalary:26000,loanBalance:10000,loanMonthlyDeduction:3000}),null,POL,P('monthly','2026-12-10'),{},CTX);
    s.eq('months left = ceil(7000 / 3000) = 3',r.deductionDetail.loan.monthsLeft,3);
    r=F.pcoreComputeSlip(EMP({basicSalary:10000,advanceBalance:8000,loanBalance:20000,loanMonthlyDeduction:5000}),null,POL,P('monthly','2026-12-10'),{},CTX);
    s.eq('the loan is capped by what is left AFTER the advance (10000 - 8000 = 2000, not the 5000 installment)',[r.advanceDeduction,r.loanDeduction,r.totalDeductions,r.netPayable].join(),'8000,2000,10000,0');
    // the other line sits BEFORE advance and loan (where _computeOneRow already puts otherDeductions)
    r=F.pcoreComputeSlip(EMP({basicSalary:10000,advanceBalance:9000}),null,POL,P('monthly','2026-12-10'),{other:4000,otherNote:'n'},CTX);
    s.eq('other 4000 is taken first: the advance gets only the 6000 that is left',[r.otherDeductions,r.advanceDeduction,r.netPayable].join(),'4000,6000,0');
    r=F.pcoreComputeSlip(EMP(),null,POL,P('monthly','2026-12-10'),{other:100},CTX);
    s.eq('other without a note is named',r.problems.map(p=>p.code).join(),'other-note-required');
    r=F.pcoreComputeSlip(EMP(),null,POL,P('monthly','2026-12-10'),{other:-5,otherNote:'x'},CTX);
    s.eq('a negative other amount -> 0 and named',[r.otherDeductions,r.problems.map(p=>p.code).join()].join('|'),'0|other-invalid');
    r=F.pcoreComputeSlip(EMP(),null,POL,P('monthly','2026-12-10'),{other:100.4,otherNote:'x'},CTX);
    s.eq('the other amount is a whole rupee figure (100.4 -> 100)',r.otherDeductions,100);
    r=F.pcoreComputeSlip(EMP(),null,POL,P('monthly','2026-12-10'),{other:0,otherNote:'stale'},CTX);
    s.eq('no other amount: no note is stored',[r.otherNote,r.deductionDetail.other.note].join('|'),'|');
    // variable loan
    const EV=EMP({basicSalary:26000,loanBalance:8000,loanMonthlyDeduction:0});
    r=F.pcoreComputeSlip(EV,null,POL,P('monthly','2026-12-10'),{},CTX);
    s.eq('a loan with no installment is variable: nothing taken until one is typed',[r.loanVariable,r.loanDeduction,r.deductionDetail.loan.variable,r.deductionDetail.loan.monthsLeft].join(),'true,0,true,');
    r=F.pcoreComputeSlip(EV,null,POL,P('monthly','2026-12-10'),{loanDeduction:3000},CTX);
    s.eq('typing 3000: taken, balance after 5000, months left unknown (null)',[r.loanDeduction,r.deductionDetail.loan.balanceAfter,r.deductionDetail.loan.installment,r.deductionDetail.loan.monthsLeft].join(),'3000,5000,3000,');
    r=F.pcoreComputeSlip(EV,null,POL,P('monthly','2026-12-10'),{loanDeduction:99999},CTX);
    s.eq('typed above the balance -> capped at the balance',r.loanDeduction,8000);
    r=F.pcoreComputeSlip(EV,null,POL,P('monthly','2026-12-10'),{loanDeduction:-1},CTX);
    s.eq('a negative typed installment -> 0 and named',[r.loanDeduction,r.problems.map(p=>p.code).join()].join('|'),'0|loan-typed-invalid');
    r=F.pcoreComputeSlip(EMP({basicSalary:26000,loanBalance:8000,loanMonthlyDeduction:1000}),null,POL,P('monthly','2026-12-10'),{loanDeduction:5000},CTX);
    s.eq('a typed installment is ignored when the loan is NOT variable',r.loanDeduction,1000);
    // legacy flag
    const loans=(x)=>[Object.assign({status:'active',employeeId:'e1'},x||{})];
    s.eq('an active loan with no calculated fields is legacy',F.pcoreComputeSlip(E1,null,POL,H1,{},Object.assign({loans:loans()},CTX)).deductionDetail.loan.legacy,true);
    s.eq('an active loan WITH calcInstallment is not legacy',F.pcoreComputeSlip(E1,null,POL,H1,{},Object.assign({loans:loans({calcInstallment:500})},CTX)).deductionDetail.loan.legacy,false);
    s.eq('a completed loan is not an active loan -> null',F.pcoreComputeSlip(E1,null,POL,H1,{},Object.assign({loans:loans({status:'completed'})},CTX)).deductionDetail.loan.legacy,null);
    s.eq('another employee\'s loan is not read',F.pcoreComputeSlip(E1,null,POL,H1,{},Object.assign({loans:loans({employeeId:'e2'})},CTX)).deductionDetail.loan.legacy,null);
    s.eq('one legacy and one calculated active loan -> not legacy',F.pcoreComputeSlip(E1,null,POL,H1,{},Object.assign({loans:loans().concat(loans({calcMonths:6}))},CTX)).deductionDetail.loan.legacy,false);
    // the document
    r=F.pcoreComputeSlip(E1,null,POL,H1,{},CTX);
    s.eq('deterministic id <cycle>_<periodStart>_<employeeId> and run id',[r.id,r.payrollRunId].join('|'),'fortnightly_2026-12-01_e1|fortnightly_2026-12-01');
    s.eq('period fields',[r.month,r.cycle,r.periodStart,r.periodEnd,r.periodLabel].join('|'),'2026-12|fortnightly|2026-12-01|2026-12-15|1–15 Dec 2026');
    s.eq('Phase B additions: rev, via, creator, times, pay day, type',[r.rev,r.createdVia,r.createdBy,r.createdAt,r.updatedBy,r.updatedAt,r.payDay,r.payType].join('|'),'3|individual|afnan|1700000000000|afnan|1700000000000|2026-12-15|fixed');
    s.eq('a draft: no approval, nothing paid',[r.status,r.approvedBy,r.approvedByName,r.approvedAt,r.paidOn,r.paidBy,r.paidVia].join('|'),'draft||||||');
    s.eq('snapshot flags: tracked by the clock (k40 id) and failed days empty',[r.attendance.tracked,J(r.attendance.failedDays)].join('|'),'true|[]');
    s.eq('not tracked without a k40 id',F.pcoreComputeSlip(EMP({k40UserId:''}),null,POL,H1,{},CTX).attendance.tracked,false);
    s.eq('countsFrom is the policy value at creation',F.pcoreComputeSlip(E1,null,POLC,H1,{},CTX).attendance.countsFrom,'2026-01-01');
    s.eq('the doc has no enumerable `problems` (spreading or saving it never writes them)',Object.keys(r).indexOf('problems')<0&&Array.isArray(r.problems),true);
    s.eq('JSON of the document has no problems key',J(r).indexOf('"problems"')<0,true);
    // a re-save carries the creation and the adjustments, and reuses the id
    const ex={_id:'legacy-random-id',createdBy:'ammar',createdAt:111,manualAdjustments:[{by:'x',at:2,reason:'r',changes:{}}]};
    r=F.pcoreComputeSlip(E1,null,POL,H1,{},Object.assign({existing:ex},CTX));
    s.eq('re-saving an existing slip: its id, createdBy, createdAt and adjustments are carried over',[r.id,r.createdBy,r.createdAt,r.manualAdjustments.length,r.updatedBy].join('|'),'legacy-random-id|ammar|111|1|afnan');
    s.eq('the carried adjustments are a copy',(()=>{r.manualAdjustments.push('z');return ex.manualAdjustments.length;})(),1);
    s.eq('an explicit slipId wins',F.pcoreComputeSlip(E1,null,POL,H1,{},Object.assign({slipId:'forced'},CTX)).id,'forced');
    s.eq('rev defaults to 1 and a junk rev is read as 1',[F.pcoreComputeSlip(E1,null,POL,H1,{},{today:'2026-12-20'}).rev,F.pcoreComputeSlip(E1,null,POL,H1,{},{today:'2026-12-20',rev:'x'}).rev].join(),'1,1');
    // failed days: only those inside the counted range are kept, sorted, once
    r=F.pcoreComputeSlip(E1,{present:5,late:0,absent:0},POLP2(),H1,{},{today:'2026-12-20',failedDays:['2026-12-10','2026-12-03','2026-12-10','2026-12-12','bad']});
    s.eq('failed days in the counted range (8-15): kept, sorted, de-duplicated; 3 Dec (uncounted) and junk dropped',J(r.attendance.failedDays),'["2026-12-10","2026-12-12"]');
    r=F.pcoreComputeSlip(E1,{present:5,late:0,absent:0,failedDays:['2026-12-09']},POLP2(),H1,{},{today:'2026-12-20'});
    s.eq('failed days may also ride on att',J(r.attendance.failedDays),'["2026-12-09"]');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}
  function POLP2(){return Object.assign({},POL,{attendanceCountsFrom:'2026-12-08'});}

  // ═════════════════════════ 9. PAID-ON CHECKS, LOANS, PURITY ═════════════════════════
  s.section('pcoreValidatePaid: paid on and handed over by');
  try{
    const slip=SL({status:'approved',cycle:'fortnightly',periodStart:'2026-12-01',periodEnd:'2026-12-15',month:'2026-12'});
    const v=(i,sl,t)=>{const r=F.pcoreValidatePaid(i,sl===undefined?slip:sl,t||'2026-12-20');return r.ok?'ok':r.code;};
    s.eq('a correct input',v({paidOn:'2026-12-18',handedOverBy:'Employee A'}),'ok');
    s.eq('the clean values come back (trimmed)',J(F.pcoreValidatePaid({paidOn:' 2026-12-18 ',handedOverBy:'  Employee A  '},slip,'2026-12-20')),'{"ok":true,"paidOn":"2026-12-18","handedOverBy":"Employee A"}');
    s.eq('paid today is fine',v({paidOn:'2026-12-20',handedOverBy:'x'}),'ok');
    s.eq('paid on the first day of the period is fine',v({paidOn:'2026-12-01',handedOverBy:'x'}),'ok');
    s.eq('blank paidOn',v({paidOn:'',handedOverBy:'x'}),'bad-paid-on');
    s.eq('missing paidOn',v({handedOverBy:'x'}),'bad-paid-on');
    s.eq('not a day (2026-02-30)',v({paidOn:'2026-02-30',handedOverBy:'x'}),'bad-paid-on');
    s.eq('text',v({paidOn:'tomorrow',handedOverBy:'x'}),'bad-paid-on');
    s.eq('a number',v({paidOn:20261218,handedOverBy:'x'}),'bad-paid-on');
    s.eq('a day after today',v({paidOn:'2026-12-21',handedOverBy:'x'}),'paid-in-future');
    s.eq('a day before the period starts',v({paidOn:'2026-11-30',handedOverBy:'x'}),'paid-before-period');
    s.eq('a bad date is reported before a missing handover',v({paidOn:'x'}),'bad-paid-on');
    s.eq('no handover',v({paidOn:'2026-12-18'}),'no-handover');
    s.eq('a blank handover',v({paidOn:'2026-12-18',handedOverBy:''}),'no-handover');
    s.eq('a spaces-only handover is empty after trimming',v({paidOn:'2026-12-18',handedOverBy:'    '}),'no-handover');
    s.eq('a number is not a name',v({paidOn:'2026-12-18',handedOverBy:42}),'no-handover');
    s.eq('60 characters are allowed',v({paidOn:'2026-12-18',handedOverBy:'x'.repeat(60)}),'ok');
    s.eq('61 characters are too long',v({paidOn:'2026-12-18',handedOverBy:'x'.repeat(61)}),'handover-too-long');
    s.eq('60 characters plus spaces around them are allowed (trimmed first)',v({paidOn:'2026-12-18',handedOverBy:'  '+'x'.repeat(60)+'  '}),'ok');
    s.eq('a legacy monthly slip: paid before its month is refused',v({paidOn:'2026-10-31',handedOverBy:'x'},{status:'approved',month:'2026-11'},'2026-12-20'),'paid-before-period');
    s.eq('a slip whose period cannot be read skips only the before-period check',v({paidOn:'2026-01-01',handedOverBy:'x'},{status:'approved'}),'ok');
    s.eq('no slip at all skips it too',v({paidOn:'2026-01-01',handedOverBy:'x'},null),'ok');
    s.eq('an unreadable today is refused (a caller mistake)',v({paidOn:'2026-12-18',handedOverBy:'x'},slip,'now'),'bad-today');
    s.eq('a null input',F.pcoreValidatePaid(null,slip,'2026-12-20').code,'bad-paid-on');
    s.ok('a refusal has a message',F.pcoreValidatePaid({paidOn:'x'},slip,'2026-12-20').message.length>3);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('PCORE_LOAN_CALC_FIELDS and pcoreLoanIsLegacy');
  try{
    s.eq('the one list of calculated-installment fields',app.run('JSON.stringify(PCORE_LOAN_CALC_FIELDS)'),'["calcInstallment","calcMonths","gradeAtApproval"]');
    const L=x=>F.pcoreLoanIsLegacy(x);
    s.eq('a loan with none of the fields is legacy (every loan today)',L({status:'active',totalAmount:10000}),true);
    s.eq('...also one that came from a salary sheet',L({status:'active',source:'salary_sheet'}),true);
    s.eq('calcInstallment present -> not legacy',L({calcInstallment:500}),false);
    s.eq('calcMonths present -> not legacy',L({calcMonths:12}),false);
    s.eq('gradeAtApproval present -> not legacy',L({gradeAtApproval:'P2'}),false);
    s.eq('a calculated field that is 0 still counts as present',L({calcInstallment:0}),false);
    s.eq('null / undefined / blank fields are "no value" -> legacy',L({calcInstallment:null,calcMonths:undefined,gradeAtApproval:''}),true);
    s.eq('no loan -> legacy',[L(null),L(undefined),L('x')].join(),'true,true,true');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ REVIEW FIXES (Phase B review, 7 Dec 2026) ═════════════════════════
  s.section('review A1: a weekly person is never asked for a week that begins before payrollStartDate');
  try{
    const plan=(emp,slips,today,pol)=>F.pcorePersonPlan(emp,slips,today,pol||{});
    // 2026-11-01 is a Sunday: the week 26 Oct - 1 Nov belongs to October
    let pl=plan(EMP({payCycle:'weekly',basicSalary:26000}),[],'2026-12-07');
    s.eq('A1 (s3.js): the first weekly period is Mon 2 Nov, not the week that holds 1 Nov',pl.startDay+'|'+pl.periods[0].period.periodStart,'2026-11-02|2026-11-02');
    s.eq('A1: nothing that begins before payrollStartDate is due, however many periods are listed',pl.periods.filter(r=>r.period.periodStart<'2026-11-01').length,0);
    s.eq('A1: the strip reads the same start (a weekly person paid through Sun 8 Nov is paid through that day)',F.pcoreStripCounts([EMP({payCycle:'weekly',_id:'w'})],{w:[SL({employeeId:'w',cycle:'weekly',periodStart:'2026-11-02',periodEnd:'2026-11-08',month:'2026-11'})]},'2026-11-08',{}).n,1);
    s.eq('A1: fortnightly and monthly are unchanged for 2026-11-01',[plan(EMP({payCycle:'fortnightly'}),[],'2026-12-07').periods[0].period.periodStart,plan(EMP(),[],'2026-12-07').periods[0].period.periodStart].join(),'2026-11-01,2026-11-01');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('review A4: a long history never hides the CURRENT periods');
  try{
    const wkSlips=(n,id)=>{const out=[];let p=F._payPeriodOf('weekly','2026-11-02');for(let i=0;i<n;i++){out.push(SL({employeeId:id,cycle:'weekly',periodStart:p.periodStart,periodEnd:p.periodEnd,month:p.periodStart.slice(0,7)}));p=F._payPeriodOf('weekly',F._payAddDays(p.periodEnd,1));}return out;};
    const W=EMP({_id:'w1',payCycle:'weekly'});
    // today Thu 2028-12-28: weeks 1..112 (2 Nov 2026 - 24 Dec 2028) have ended; the week of 25 Dec is still running
    let pl=F.pcorePersonPlan(W,wkSlips(60,'w1'),'2028-12-28',{});
    s.eq('A4 (s4.js): 60 weeks paid, 52 weeks due, the first one right after the paid ones, nothing truncated',[pl.dueCount,pl.truncated,pl.nextUnpaid&&pl.nextUnpaid.period.periodStart,pl.paidThrough].join('|'),'52|false|2027-12-27|2027-12-26');
    s.eq('A4: the newest ended week (18-24 Dec 2028) is listed and due',pl.periods.filter(r=>r.period.periodStart==='2028-12-18'&&r.state==='due').length,1);
    s.eq('A4: pcoreDueCount counts the person',F.pcoreDueCount([W],{w1:wkSlips(60,'w1')},'2028-12-28',{}),1);
    s.eq('A4: all 112 weeks paid: nobody is due, and the running week is simply upcoming',(()=>{const q=F.pcorePersonPlan(W,wkSlips(112,'w1'),'2028-12-28',{});return[q.dueCount,q.nextUnpaid&&q.nextUnpaid.period.periodStart,q.nextUnpaid&&q.nextUnpaid.state].join('|');})(),'0|2028-12-25|upcoming');
    // long span: Wed 2030-06-26, 100 weeks paid
    const weeks=((Date.UTC(2030,5,23)-Date.UTC(2026,10,2))/86400000+1)/7;
    pl=F.pcorePersonPlan(W,wkSlips(100,'w1'),'2030-06-26',{});
    s.eq('A4: a span over the cap (weeks '+weeks+') starts the list at the first unpaid week, due count exact, nothing truncated',[pl.periodsTotal>120,pl.dueCount===weeks-100,pl.truncated,pl.periods[0].period.periodStart===pl.walkFrom].join('|'),'true|true|false|true');
    s.eq('A4: ...and the newest ended week is in the list',pl.periods.some(r=>r.period.periodStart==='2030-06-17'&&r.state==='due'),true);
    s.eq('A4: ...with the paid history before walkFrom left out, paidThrough still exact',[pl.walkFrom,pl.paidThrough].join('|'),'2028-10-02|2028-10-01');
    pl=F.pcorePersonPlan(W,[],'2030-06-26',{});
    // second review B1: with NOTHING paid the list keeps the oldest unpaid weeks (what is paid next) AND the newest (what is due today)
    s.eq('A4/B1: with NOTHING paid 120 weeks are listed: the oldest 20 and the newest 100; truncated says so; the first listed is the first week',[pl.periods.length,pl.truncated,pl.periods[0].period.periodStart,pl.nextUnpaid.period.periodStart].join('|'),'120|true|2026-11-02|2026-11-02');
    s.eq('A4/B1: ...and the newest ended week (17-23 Jun 2030) is in it, due',pl.periods.some(r=>r.period.periodStart==='2030-06-17'&&r.state==='due'),true);
    s.eq('A4/B1: ...the list is in date order with no repeats',pl.periods.every((r,i)=>i===0||r.period.periodStart>pl.periods[i-1].period.periodStart),true);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('second review B1: one early unpaid period never hides the current periods');
  try{
    // weekly from Mon 2 Nov 2026; the week of 16 Nov (index 2) was never paid, every other ended week IS paid; today Tue 2029-03-20
    const W=EMP({_id:'w1',payCycle:'weekly'});
    const today='2029-03-20';
    const slips=[];let q=F._payPeriodOf('weekly','2026-11-02'),i=0;
    while(q.periodEnd<today){if(i!==2&&F._payAddDays(q.periodEnd,14)<today)slips.push(SL({employeeId:'w1',cycle:'weekly',periodStart:q.periodStart,periodEnd:q.periodEnd,month:q.periodStart.slice(0,7)}));q=F._payPeriodOf('weekly',F._payAddDays(q.periodEnd,1));i++;}
    const pl=F.pcorePersonPlan(W,slips,today,{});
    const due=pl.periods.filter(r=>r.state==='due').map(r=>r.period.periodStart);
    s.eq('B1 (r1.js): the hole is due and the two newest ended weeks (2 and 9 Mar 2029) are due and LISTED',due.join(),'2026-11-16,2029-03-05,2029-03-12');
    s.eq('B1: more than 120 periods in the span, the list is cut to at most 120',[pl.periodsTotal>120,pl.periods.length<=120].join(),'true,true');
    s.eq('B1: nothing unpaid was left out, so truncated is false and the due count is exact (3)',[pl.truncated,pl.dueCount].join(),'false,3');
    s.eq('B1: nextUnpaid is still the true earliest unpaid period (the hole)',pl.nextUnpaid.period.periodStart,'2026-11-16');
    s.eq('B1: paidThrough still stops at the hole',pl.paidThrough,'2026-11-15');
    // a payable-looking check: the newest due week can be found by the person plan the writer uses
    s.eq('B1: the newest ended week is listed as due',pl.periods.some(r=>r.period.periodStart==='2029-03-12'&&r.state==='due'),true);
    // too many unpaid periods: only three weeks paid, 120+ unpaid weeks after: honest truncation, oldest and newest kept
    const none=F.pcorePersonPlan(W,slips.slice(0,3),today,{});
    s.eq('B1: when more unpaid periods exist than fit, truncated is true and BOTH the first unpaid and the newest are listed',[none.truncated,none.periods.length,none.periods.some(r=>r.period.periodStart==='2029-03-12'),none.nextUnpaid.period.periodStart].join(),'true,120,true,2026-11-16');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('review B3: the strip does not count a weekly person who joined after the reference day');
  try{
    const wk=EMP({_id:'w',payCycle:'weekly',joinDate:'2026-12-02'});     // joined Wed 2 Dec: the first week starts Mon 30 Nov
    const r=F.pcoreStripCounts([wk],{},'2026-11-30',{});
    s.eq('B3 (s3.js): not in M at Mon 30 Nov (their start day is that Monday, but they joined on 2 Dec)',r.m+'|'+r.n,'0|0');
    s.eq('B3: in M from the day they joined',F.pcoreStripCounts([wk],{},'2026-12-02',{}).m,1);
    s.eq('B3: a weekly person who joined before is still counted',F.pcoreStripCounts([EMP({_id:'v',payCycle:'weekly'})],{},'2026-11-30',{}).m,1);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('review B2: the manual Other deduction cannot be more than the pay that is left');
  try{
    const CTX={today:'2026-12-20',now:1700000000000,user:{u:'afnan',name:'Owner One'},rev:1};
    const H1=P('fortnightly','2026-12-03');
    const E=EMP({payCycle:'fortnightly',basicSalary:26000,purchasingDeduction:2600});      // pay 13000, purchasing 1300
    let r=F.pcoreComputeSlip(E,null,POL,H1,{other:11700,otherNote:'x'},CTX);
    s.eq('B2: exactly the pay that is left (13000 - 1300 = 11700) is allowed, net 0',[r.problems.length,r.otherDeductions,r.netPayable].join('|'),'0|11700|0');
    r=F.pcoreComputeSlip(E,null,POL,H1,{other:11701,otherNote:'x'},CTX);
    s.eq('B2: one rupee more is a problem named other-over-pay',r.problems.map(p=>p.code).join(),'other-over-pay');
    s.eq('B2: ...in plain words, with both figures',/more than the pay that is left/.test(r.problems[0].message)&&/11701/.test(r.problems[0].message)&&/11700/.test(r.problems[0].message),true);
    r=F.pcoreComputeSlip(EMP({basicSalary:26000,payCycle:'fortnightly',purchasingDeduction:40000}),null,POL,H1,{other:20000,otherNote:'x'},CTX);
    s.eq('B2 (s6.js): purchasing 20000 + other 20000 on 13000 pay: the problem is raised and the recorded deductions are clamped (other 0)',[r.problems.map(p=>p.code).join(),r.otherDeductions].join('|'),'other-over-pay|0');
    r=F.pcoreComputeSlip(E,null,POL,H1,{manualDays:5,manualNote:'n',other:9000,otherNote:'x'},Object.assign({},CTX,{today:'2026-12-20'}));
    s.eq('B2: unpaid days (5 x 1000) come off the pay before the cap is judged: 13000 - 5000 - 1300 = 6700 is what is left',r.problems.map(p=>p.code).join()+'|'+/6700/.test(r.problems[0].message),'other-over-pay|true');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('review A3: loanVariable is set only while NO installment was entered for this payslip');
  try{
    const CTX={today:'2026-12-20',now:1700000000000,user:{u:'afnan',name:'Owner One'},rev:1};
    const H1=P('fortnightly','2026-12-03');
    const E=EMP({payCycle:'fortnightly',loanBalance:5000,loanMonthlyDeduction:0});
    let r=F.pcoreComputeSlip(E,null,POL,H1,{},CTX);
    s.eq('A3: nothing typed: flagged, nothing taken',[r.loanVariable,r.loanDeduction,r.deductionDetail.loan.variable,r.deductionDetail.loan.entered].join(),'true,0,true,false');
    r=F.pcoreComputeSlip(E,null,POL,H1,{loanDeduction:''},CTX);
    s.eq('A3: a blank box is "not entered"',[r.loanVariable,r.deductionDetail.loan.entered].join(),'true,false');
    r=F.pcoreComputeSlip(E,null,POL,H1,{loanDeduction:2000},CTX);
    s.eq('A3 (s1.js): 2000 typed: NOT flagged, 2000 taken, the loan still reads variable for display',[r.loanVariable,r.loanDeduction,r.deductionDetail.loan.variable,r.deductionDetail.loan.entered].join(),'false,2000,true,true');
    r=F.pcoreComputeSlip(E,null,POL,H1,{loanDeduction:0},CTX);
    s.eq('A3: a deliberate 0 (none this period, the Phase A rule) is an installment entered: not flagged, nothing taken',[r.loanVariable,r.loanDeduction,r.deductionDetail.loan.entered].join(),'false,0,true');
    r=F.pcoreComputeSlip(EMP({payCycle:'fortnightly',loanBalance:5000,loanMonthlyDeduction:1000}),null,POL,H1,{},CTX);
    s.eq('A3: a fixed-installment loan carries no "entered" key (other payslips keep their shape)',[r.loanVariable,'entered' in r.deductionDetail.loan].join(),'false,false');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('review A2: pcoreSeenOf is the set of figures an approval is judged on');
  try{
    const CTX={today:'2026-12-20',now:1700000000000,user:{u:'afnan',name:'Owner One'},rev:1};
    const r=F.pcoreComputeSlip(EMP({payCycle:'fortnightly',advanceBalance:500}),null,POL,P('fortnightly','2026-12-03'),{},CTX);
    s.eq('A2: nine whole-rupee figures including net and the unpaid-days deduction',J(F.pcoreSeenOf(r)),'{"grossSalary":13000,"absentDeduction":0,"manualDeduction":0,"advanceDeduction":500,"loanDeduction":0,"purchasingDeduction":0,"otherDeductions":0,"totalDeductions":500,"netPayable":12500}');
    s.eq('A2: a null document is all zeros, never a throw',J(F.pcoreSeenOf(null)).indexOf('"netPayable":0')>0,true);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the file is pure: no DOM, clock, session or database');
  try{
    const src=fs.readFileSync(SRC,'utf8');
    const code=src.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'').replace(/\/\/ .*$/gm,'');
    s.ok('classic script: no import/export',!/^\s*(import|export)\b/m.test(src)&&src.indexOf('module.exports')<0);
    s.ok('no `document.`',!/\bdocument\./.test(src));
    s.ok('no `window.`',!/\bwindow\./.test(src));
    s.ok('no Date.now()',!/Date\.now\s*\(/.test(src));
    s.ok('no new Date() without an argument',!/new\s+Date\s*\(\s*\)/.test(src));
    s.ok('no Date.parse / performance.now',!/Date\.parse|performance\.now/.test(src));
    s.ok('no database or SDK names',!/firebase|getDocs?\b|setDoc|updateDoc|deleteDoc|runTransaction|writeBatch|rtdb|onSnapshot/i.test(src));
    s.ok('no session / storage / network',!/\bsession\b|localStorage|sessionStorage|\bfetch\s*\(|XMLHttpRequest/.test(code));
    s.ok('no delete / write call on a payslip',!/\.delete\s*\(|tx\.set|\.set\s*\(/.test(code));
    const tops=[...src.matchAll(/^(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)].map(m=>m[1]);
    s.ok('every top-level name is prefixed pcore / PCORE / _pcore / _PCORE ('+tops.length+' names)',tops.every(n=>/^_?[pP][cC][oO][rR][eE]/.test(n)),tops.filter(n=>!/^_?[pP][cC][oO][rR][eE]/.test(n)).join());
    s.ok('nothing runs at load time: no top-level call into hrm.js',!/^[A-Za-z_]\w*\(/m.test(src));
    // the loaded globals really appear and nothing leaks a window property named like a function
    const pub=['pcorePolicy','pcoreStartDay','pcorePayDay','pcoreAttendanceWindow','pcoreDueState','pcorePaidThrough','pcorePersonPlan','pcoreStripCounts','pcorePrevMonthEnd','pcoreDueCount','pcorePayable','pcoreGradeFor','pcoreComputeSlip','pcoreValidatePaid','pcoreLoanIsLegacy'];
    s.ok('every public function is defined',pub.every(n=>typeof F[n]==='function'),pub.filter(n=>typeof F[n]!=='function').join());
    // loading the script alone, with NO hrm.js, must not throw (nothing is called at load)
    let threw='';
    try{require('vm').runInNewContext(src,{});}catch(e){threw=String(e);}
    s.eq('the script loads with nothing else present (hrm.js helpers are used at call time only)',threw,'');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s;
};
