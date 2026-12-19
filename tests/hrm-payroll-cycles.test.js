/* ───────────────────────────────────────────────────────────
   HRM pay cycles, step 1 (Dec 2026): js/hrm.js — an employee is paid MONTHLY (default), every 15 DAYS or WEEKLY.
   What this drives: the REAL js/hrm.js (no stubbed engine) over an in-memory Firestore (tests/hrm-fake-db.js) whose
   batches and transactions apply all-or-nothing and whose "rules" refuse payroll_runs to anyone but the owners, and over a
   fake attendance tree. The clock is fixed: Thursday 2026-12-10, 13:00 in Pakistan.
   All people, ids and amounts are FAKE (this repo is public). A figure is chosen so the arithmetic is easy to check by hand:
   monthly basic 26000, policy 26 working days -> a day costs 1000, 15 days pays 13000, a week pays round(26000*12/52) = 6000.

   Held here (guards were reverted one at a time and a named assertion watched failing; an independent review (step 5) found 13 of 118 mutants of js/hrm.js still
   passing and the real gaps are closed in the sections marked "review" — see CLAUDE.md, "Payroll pay cycles"):
     · pay per period by cycle (also an odd basic), proration, period boundaries (30/31/28/29-day months, a week over a month and
       a year end), labels, the 12/24/26-period lists, ids, legacy documents read as monthly, overlap
     · the monthly attendance and the monthly payroll row are UNCHANGED: the pre-cycles functions (tests/fixtures/hrm-pre-cycles.js,
       a verbatim copy of js/hrm.js at e00b0ed) are run beside the new ones on the same fake attendance tree
     · attendance for a range stays inside the period, never reads a future day, today counts as the monthly view counts it,
       Sundays are never absent, no clock id = no deduction, working days nobody punched are listed
     · caps: absent deduction <= period pay, advance <= pay, loan <= balance and <= what is left; variable installment flag
     · processPayroll: one transaction, a paid slip is never deleted or overwritten, overlap skip names the person, only the
       cycle's active employees, owner only, warnings in the confirm, nothing written when it fails or is refused
     · the page: cycle + period selectors, selection survives a re-render, buttons follow the DERIVED status
     · the employee form/profile carry payCycle
   Not proven: real Firestore/SDK behaviour, a real screen, the live data. ─────────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),cp=require('child_process');
const harness=require('./harness');
const {loadApp,suite}=harness;
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const ROOT=path.join(__dirname,'..');
const J=JSON.stringify;
const SRC_PATH=path.join(ROOT,'js/hrm.js');

const NOW=Date.UTC(2026,11,10,8,0,0);   // Thu 2026-12-10 08:00 UTC = 13:00 PKT
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const OWNER2={uid:'u2',name:'Owner Two',u:'ammar',role:'owner',email:'ammar@groovy.op'};
const MANAGER={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const WORKER={uid:'u4',name:'Worker One',u:'zed',role:'worker',email:'zed@groovy.op'};
const POLICY={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3};

const EMP=(id,name,extra)=>Object.assign({_id:id,id,name,username:id,designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,
  status:'active',k40UserId:'',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0},extra||{});
const EMPS=()=>[
  EMP('e1','Employee A',{k40UserId:'101'}),                                   // no payCycle field at all = monthly
  EMP('e2','Employee B',{k40UserId:'102',payCycle:'fortnightly'}),
  EMP('e3','Employee C',{k40UserId:'103',payCycle:'weekly'}),
  EMP('e4','Employee D',{payCycle:'fortnightly'}),                            // not tracked by the clock
  EMP('e5','Employee E',{k40UserId:'105',payCycle:'fortnightly',status:'inactive'}),
  EMP('e6','Employee F',{payCycle:'bogus'})                                   // an unknown value = monthly
];

// attendance: who punched on which day. 2 Dec, 3 Dec and today (10 Dec) have no punches at all; 6 Dec is a Sunday.
const punch=(t,i)=>({['p'+i]:{time:t,type:'in',timestamp:'2026-12-01T'+t+':00'}});
const dayOf=spec=>{const o={};Object.keys(spec).forEach((k,i)=>{o[k]=punch(spec[k],i);});return o;};
const DAYS={
  '2026-12-01':dayOf({101:'08:50',102:'08:55',103:'08:40'}),
  '2026-12-04':dayOf({101:'08:50',103:'08:40'}),                // 102 absent
  '2026-12-05':dayOf({101:'08:50',102:'10:00',103:'08:40'}),    // 102 late (cut-off 09:30)
  '2026-12-07':dayOf({101:'10:05',102:'08:55',103:'08:40'}),    // 101 late
  '2026-12-08':dayOf({101:'10:05',102:'08:55',103:'08:40'}),
  '2026-12-09':dayOf({101:'10:05',102:'08:55',103:'08:40'})
};

const slip=(runId,e,over)=>Object.assign({id:runId+'_'+e,payrollRunId:runId,month:'2026-12',cycle:'fortnightly',periodStart:'2026-12-01',periodEnd:'2026-12-15',
  periodLabel:'1–15 Dec 2026',employeeId:e,employeeName:'Employee '+e.toUpperCase(),designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:13000,
  monthlyBasic:26000,workingDays:26,presentDays:5,lateDays:1,lateAbsentEquivalent:0,effectiveAbsentDays:4,actualAbsentDays:4,dailyRate:1000,absentDeduction:4000,
  grossSalary:9000,advanceDeduction:0,loanDeduction:0,purchasingDeduction:0,otherDeductions:0,totalDeductions:0,netPayable:9000,status:'draft',paidVia:'',paidOn:'',paidBy:'',
  notes:'',manualAdjustments:[]},over||{});
const run=(id,over)=>Object.assign({id,month:'2026-12',year:2026,monthName:'December',cycle:'fortnightly',periodStart:'2026-12-01',periodEnd:'2026-12-15',periodLabel:'1–15 Dec 2026',
  status:'processed',processedBy:'Owner One',processedAt:1000,totalEmployees:1,totalGrossSalary:9000,totalDeductions:0,totalNetPayable:9000,totalAdvanceCleared:0,totalLoanCleared:0,notes:''},over||{});

/* A fresh app: the real js/hrm.js over a fresh fake Firestore + fake attendance. o.runs / o.slips seed BOTH the database and the page's memory. */
function mkApp(o){
  o=o||{};
  const seed={};
  const emps=clone(o.employees||EMPS());
  emps.forEach(e=>{seed['employees/'+e._id]=e;});
  (o.runs||[]).forEach(r=>{seed['payroll_runs/'+(r._id||r.id)]=r;});
  (o.slips||[]).forEach(x=>{seed['payslips/'+(x._id||x.id)]=x;});
  const db=makeDb(seed,{allow:hrmAllow(()=>app.ctx.session.u)});
  const rt=makeRtdb(o.days||DAYS,{failDays:o.failDays});
  const logs=[];
  const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{
    Date:fixedDate(o.now||NOW),
    console:{log:(...a)=>logs.push(a),warn(){},error(){},info(){}},
    hrmPolicies:o.policies===undefined?POLICY:o.policies,
    allEmployees:emps,
    allPayrollRuns:clone(o.runs||[]).map(r=>Object.assign({_id:r._id||r.id},r)),
    allPayslips:clone(o.slips||[]).map(x=>Object.assign({_id:x._id||x.id},x)),
    allLoans:[],allAdvances:[],allIncrementLogs:[],
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,_payrollMonth:'2026-12',
    _icon:()=>'',auth:{currentUser:null}
  });
  const app=loadApp({files:['js/hrm.js'],session:o.session||OWNER,currentPage:o.page||'hrm-payroll',globals});
  app.run("_payrollView='sheet'"); // Phase B: these tests drive the old run view, which is the Period sheet now (the page opens on Due)
  return{app,db,rt,logs,F:app.ctx,run:c=>app.run(c),w:n=>app.ctx.window[n]};
}
const rowOf=(calc,id)=>calc.rows.find(r=>r.employeeId===id);

module.exports=async function(){
  const s=suite('hrm-payroll-cycles');
  const A=mkApp();
  const F=A.F;
  const P=(c,d)=>F._payPeriodOf(c,d);
  const brief=p=>p?[p.cycle,p.periodStart,p.periodEnd,p.month,p.label].join(' | '):String(p);

  // ═════════════════════════ 1. THE PURE HELPERS ═════════════════════════
  s.section('cycle of an employee: missing or unknown = monthly');
  try{
    s.eq('no field -> monthly',F._payCycleOf({name:'x'}),'monthly');
    s.eq('empty -> monthly',F._payCycleOf({payCycle:''}),'monthly');
    s.eq('unknown -> monthly',F._payCycleOf({payCycle:'bogus'}),'monthly');
    s.eq('"constructor" is not a cycle',F._payCycleOf({payCycle:'constructor'}),'monthly');
    s.eq('null employee -> monthly',F._payCycleOf(null),'monthly');
    s.eq('fortnightly stays',F._payCycleOf({payCycle:'fortnightly'}),'fortnightly');
    s.eq('weekly stays',F._payCycleOf({payCycle:'weekly'}),'weekly');
    s.eq('a bare cycle string is read too, case and spaces forgiven',F._payCycleOf(' Weekly '),'weekly');
    const labels=A.run('Object.keys(HRM_PAY_CYCLES).map(k=>HRM_PAY_CYCLES[k].label).join("|")');
    s.eq('the three labels the form offers',labels,'Monthly|15 days|Weekly');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('pay per period: monthly basic, basic/2, basic*12/52');
  try{
    s.eq('26000 monthly',F._payBase(26000,'monthly'),26000);
    s.eq('26000 15 days = 13000',F._payBase(26000,'fortnightly'),13000);
    s.eq('26000 weekly = 6000',F._payBase(26000,'weekly'),6000);
    s.eq('odd 25001 monthly',F._payBase(25001,'monthly'),25001);
    s.eq('odd 25001 15 days rounds 12500.5 up',F._payBase(25001,'fortnightly'),12501);
    s.eq('odd 25001 weekly = 5769.46 -> 5769',F._payBase(25001,'weekly'),5769);
    s.eq('30000 weekly = 6923.08 -> 6923',F._payBase(30000,'weekly'),6923);
    s.eq('zero / missing basic',F._payBase(0,'weekly')+F._payBase(undefined,'fortnightly'),0);
    s.eq('a string figure is read as a number',F._payBase('26000','fortnightly'),13000);
    s.eq('proration of a 5000 installment: monthly',F._payProrate(5000,'monthly'),5000);
    s.eq('proration: 15 days',F._payProrate(5000,'fortnightly'),2500);
    s.eq('proration: weekly 1153.8 -> 1154',F._payProrate(5000,'weekly'),1154);
    s.eq('proration of 3001 weekly = 692.5 -> 693',F._payProrate(3001,'weekly'),693);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('period boundaries and labels');
  try{
    s.eq('monthly Dec 2026',brief(P('monthly','2026-12-10')),'monthly | 2026-12-01 | 2026-12-31 | 2026-12 | December 2026');
    s.eq('monthly Feb 2027 has 28 days',P('monthly','2027-02-10').periodEnd,'2027-02-28');
    s.eq('monthly Feb 2028 has 29 days',P('monthly','2028-02-10').periodEnd,'2028-02-29');
    s.eq('monthly Nov has 30',P('monthly','2026-11-30').periodEnd,'2026-11-30');
    s.eq('15 days, first half',brief(P('fortnightly','2026-12-15')),'fortnightly | 2026-12-01 | 2026-12-15 | 2026-12 | 1–15 Dec 2026');
    s.eq('15 days, the 16th starts the second half of a 31-day month',brief(P('fortnightly','2026-12-16')),'fortnightly | 2026-12-16 | 2026-12-31 | 2026-12 | 16–31 Dec 2026');
    s.eq('15 days, second half of a 30-day month',P('fortnightly','2026-11-20').periodEnd,'2026-11-30');
    s.eq('15 days, second half of Feb 2027 (28)',brief(P('fortnightly','2027-02-28')),'fortnightly | 2027-02-16 | 2027-02-28 | 2027-02 | 16–28 Feb 2027');
    s.eq('15 days, second half of Feb 2028 (29)',P('fortnightly','2028-02-29').periodEnd,'2028-02-29');
    s.eq('the 1st belongs to the first half',P('fortnightly','2026-12-01').periodStart,'2026-12-01');
    s.eq('weekly: a Wednesday sits in Mon 30 Nov – Sun 6 Dec',brief(P('weekly','2026-12-02')),'weekly | 2026-11-30 | 2026-12-06 | 2026-11 | 30 Nov – 6 Dec 2026');
    s.eq('weekly: the Monday itself',P('weekly','2026-11-30').periodStart,'2026-11-30');
    s.eq('weekly: the Sunday still belongs to that week',P('weekly','2026-12-06').periodStart,'2026-11-30');
    s.eq('weekly: the next Monday starts a new week',brief(P('weekly','2026-12-07')),'weekly | 2026-12-07 | 2026-12-13 | 2026-12 | 7–13 Dec 2026');
    s.eq('weekly over a year end',brief(P('weekly','2026-12-30')),'weekly | 2026-12-28 | 2027-01-03 | 2026-12 | 28 Dec 2026 – 3 Jan 2027');
    s.eq('weekly in the new year, the next week',P('weekly','2027-01-04').periodStart,'2027-01-04');
    s.eq('a week in Feb 2028 crossing the leap day',brief(P('weekly','2028-02-29')),'weekly | 2028-02-28 | 2028-03-05 | 2028-02 | 28 Feb – 5 Mar 2028');
    s.eq('an unknown cycle is monthly',P('weekly-ish','2026-12-10').cycle,'monthly');
    s.eq('a bad day gives no period',F._payPeriodOf('monthly','2026-13-40'),null);
    s.eq('a non-day gives no period',F._payPeriodOf('monthly','soon'),null);
    s.eq('Feb 30 is not a day',F._payPeriodOf('monthly','2027-02-30'),null);
    s.eq('en dash (U+2013), not a hyphen, in a range label',P('fortnightly','2026-12-05').label.charCodeAt(1),0x2013);
    s.eq('the monthly label is exactly the one the app already prints',P('monthly','2026-12-10').label,F._payrollMonthLabel('2026-12'));
    s.eq('the label of a period given as a plain object',F._payPeriodLabel({cycle:'weekly',periodStart:'2026-12-07',periodEnd:'2026-12-13'}),'7–13 Dec 2026');
    s.eq('no period, no label',F._payPeriodLabel(null),'—');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the list of periods the page offers');
  try{
    const m=F._payPeriodList('monthly','2026-12-10'),f=F._payPeriodList('fortnightly','2026-12-10'),wk=F._payPeriodList('weekly','2026-12-10');
    s.eq('monthly: 12, current first, last is Jan 2026',[m.length,(m[0]||{}).periodStart,(m[11]||{}).periodStart].join(','),'12,2026-12-01,2026-01-01');
    s.eq('15 days: 24, current first',[f.length,f[0].periodStart,f[1].periodStart,f[2].periodStart].join(','),'24,2026-12-01,2026-11-16,2026-11-01');
    s.eq('weekly: 26, current first',[wk.length,wk[0].periodStart,wk[1].periodStart].join(','),'26,2026-12-07,2026-11-30');
    s.ok('weekly: each period ends the day before the one it follows',wk.every((p,i)=>i===0||F._payAddDays(p.periodEnd,1)===wk[i-1].periodStart));
    s.ok('15 days: periods are contiguous across months',f.every((p,i)=>i===0||F._payAddDays(p.periodEnd,1)===f[i-1].periodStart));
    s.eq('monthly across a year end',F._payPeriodList('monthly','2027-01-05').slice(0,2).map(p=>p.periodStart).join(','),'2027-01-01,2026-12-01');
    s.eq('with no day given it starts from today in Pakistan',F._payPeriodList('weekly')[0].periodStart,'2026-12-07');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('today is the PAKISTAN day, not the UTC day');
  try{
    const late=mkApp({now:Date.UTC(2026,11,31,20,30,0)});   // 31 Dec 20:30 UTC = 1 Jan 01:30 PKT
    s.eq('20:30 UTC on the 31st is already the 1st in Pakistan',late.F._payTodayPkt(),'2027-01-01');
    s.eq('and the page default period follows it',late.F._payCurrentPeriod().periodStart,'2027-01-01');
    s.eq('13:00 PKT on the test day',F._payTodayPkt(),'2026-12-10');
    const early=mkApp({now:Date.UTC(2026,11,10,18,59,59)});   // 23:59:59 PKT on the 10th
    s.eq('23:59:59 PKT is still the 10th',early.F._payTodayPkt(),'2026-12-10');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('ids, documents of both generations, overlap');
  try{
    const p=P('fortnightly','2026-12-20');
    s.eq('run id',F._payRunId(p),'fortnightly_2026-12-16');
    s.eq('monthly run id',F._payRunId(P('monthly','2026-12-20')),'monthly_2026-12-01');
    s.eq('weekly run id uses the Monday',F._payRunId(P('weekly','2026-12-02')),'weekly_2026-11-30');
    s.eq('slip id',F._paySlipId('weekly_2026-11-30','e3'),'weekly_2026-11-30_e3');
    s.ok('a slash in an employee id cannot break the path',!F._paySlipId('r','a/b').includes('/'));
    const legacy=F._payDocPeriod({month:'2026-11',status:'paid'});
    s.eq('a document with no cycle is the whole month, monthly',brief(legacy),'monthly | 2026-11-01 | 2026-11-30 | 2026-11 | November 2026');
    s.eq('a document with the new fields keeps its own period',brief(F._payDocPeriod({cycle:'weekly',periodStart:'2026-12-07',periodEnd:'2026-12-13',month:'2026-12'})),'weekly | 2026-12-07 | 2026-12-13 | 2026-12 | 7–13 Dec 2026');
    s.eq('a document with neither is nothing',F._payDocPeriod({}),null);
    s.eq('no document is nothing',F._payDocPeriod(null),null);
    const ov=(a,b)=>F._payOverlap(a,b);
    const m=P('monthly','2026-12-10'),h1=P('fortnightly','2026-12-01'),h2=P('fortnightly','2026-12-20'),w=P('weekly','2026-12-02');
    s.ok('a month overlaps its own halves',ov(m,h1)&&ov(m,h2));
    s.ok('the two halves do not overlap each other',!ov(h1,h2));
    s.ok('the week 30 Nov – 6 Dec overlaps the first half and not the second',ov(w,h1)&&!ov(w,h2));
    s.ok('the same period overlaps itself',ov(h1,h1));
    s.ok('a week that ends on the day another starts overlaps (both include that day)',ov({periodStart:'2026-12-01',periodEnd:'2026-12-07'},{periodStart:'2026-12-07',periodEnd:'2026-12-13'}));
    s.ok('adjacent days do not overlap',!ov({periodStart:'2026-12-01',periodEnd:'2026-12-06'},{periodStart:'2026-12-07',periodEnd:'2026-12-13'}));
    s.ok('the previous month does not overlap the first half',!ov(P('monthly','2026-11-10'),h1));
    s.ok('a legacy monthly document overlaps a half of that month',ov(legacy,P('fortnightly','2026-11-20'))&&!ov(legacy,h1));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 2. ATTENDANCE ═════════════════════════
  s.section('attendance: the monthly function is unchanged (the pre-cycles code, run beside the new one)');
  try{
    // the reference copy is the real old code
    const fixture=fs.readFileSync(path.join(__dirname,'fixtures/hrm-pre-cycles.js'),'utf8');
    let git=null;
    try{git=cp.execSync('git show e00b0ed:js/hrm.js',{cwd:ROOT,stdio:['ignore','pipe','ignore'],maxBuffer:1<<26}).toString('utf8');}catch(e){git=null;}
    if(git){
      const a=git.indexOf('async function _computeMonthlyAttendance(monthKey){'),b=git.indexOf('// Update owner dashboard KPIs from live data (real-time)');
      const c=git.indexOf('// Calculate a payroll row for a single employee given attendance summary.'),d=git.indexOf('// Compute live preview rows for a month (no DB writes).');
      s.ok('the fixture is exactly the old functions in js/hrm.js at e00b0ed',fixture.indexOf(git.slice(a,b).trimEnd())>0&&fixture.indexOf(git.slice(c,d).trimEnd())>0);
    }else s.ok('(the checkout has no e00b0ed: the fixture is trusted, only its authenticity check is skipped)',true);

    const old=src=>src.replace('async function _computeMonthlyAttendance(','async function _oldMonthlyAttendance(').replace('function _computeOneRow(','function _oldComputeOneRow(');
    const days=Object.assign({},DAYS,{
      '2026-11-02':dayOf({101:'08:50',102:'08:55'}),'2026-11-03':dayOf({101:'09:45'}),'2026-11-29':dayOf({101:'08:50'}),'2026-11-30':dayOf({102:'08:50'}),
      '2026-02-03':dayOf({101:'08:50',103:'08:50'}),'2026-02-28':dayOf({101:'09:59'}),
      '2028-02-29':dayOf({101:'08:50'})
    });
    const same=async(label,monthKey,now)=>{
      const x=mkApp({days,now});
      vm.runInContext(old(fixture),x.app.ctx);
      const o1=await x.app.run(`_oldMonthlyAttendance(${J(monthKey)})`);
      const logsOld=x.logs.splice(0).map(J);
      const readsOld=x.rt.reads.splice(0).length;
      x.app.run('monthlyAttendanceCache={}');
      const n1=await x.app.run(`_computeMonthlyAttendance(${J(monthKey)})`);
      const logsNew=x.logs.splice(0).map(J);
      const readsNew=x.rt.reads.splice(0).length;
      s.eq(label+': the result is the same, key for key',J(n1),J(o1));
      s.eq(label+': the enumerable keys are exactly byEmp and monthKey',Object.keys(n1).join(','),'byEmp,monthKey');
      s.eq(label+': the same days are read from the database',readsNew,readsOld);
      s.eq(label+': the same diagnostic lines are logged',J(logsNew),J(logsOld));
      // caching: past months are cached (a second call reads nothing), the current month is not
      x.app.run('monthlyAttendanceCache={}');
      await x.app.run(`_computeMonthlyAttendance(${J(monthKey)})`);x.rt.reads.splice(0);
      await x.app.run(`_computeMonthlyAttendance(${J(monthKey)})`);const second=x.rt.reads.length;
      x.app.run('monthlyAttendanceCache={}');
      await x.app.run(`_oldMonthlyAttendance(${J(monthKey)})`);x.rt.reads.splice(0);
      await x.app.run(`_oldMonthlyAttendance(${J(monthKey)})`);const secondOld=x.rt.reads.length;
      s.eq(label+': caching behaves the same (reads on the second call)',second,secondOld);
      return{n1,second};
    };
    await same('December 2026 (the current month: today is counted, not cached)','2026-12',NOW);
    const nov=await same('November 2026 (a past month)','2026-11',NOW);
    s.eq('a past month is cached: the second call reads nothing',nov.second,0);
    await same('February 2026 (28 days)','2026-02',NOW);
    await same('February 2028 (29 days, a future month the old code ran in full)','2028-02',NOW);
    await same('a different clock: 28 Dec 2026 in the current month','2026-12',Date.UTC(2026,11,28,8,0,0));
    await same('the first of the month is the whole of the current month','2026-12',Date.UTC(2026,11,1,3,0,0));
    const cur=mkApp();const r1=await cur.app.run('_computeMonthlyAttendance("2026-12")');cur.rt.reads.splice(0);
    await cur.app.run('_computeMonthlyAttendance("2026-12")');
    s.eq('the current month is never cached (10 days read again)',cur.rt.reads.length,10);
    s.eq('a monthly result also carries the warning data (not enumerable): 2 and 3 Dec had no punches',J(r1.noPunchDays),J(['2026-12-02','2026-12-03']));
    s.eq('...and the days that could not be read (none here)',J(r1.failedDays),'[]');

    // a past month with a day that failed to read is NOT cached: the outage must not stay for the whole session
    const fd=['2026-11-02'];
    const fm=mkApp({days,failDays:fd});
    const m1=await fm.app.run('_computeMonthlyAttendance("2026-11")');
    s.eq('a failed day of a past month is on the result (not enumerable)',J(m1.failedDays),J(['2026-11-02']));
    s.eq('...the enumerable keys of a monthly result are still exactly byEmp and monthKey',Object.keys(m1).join(','),'byEmp,monthKey');
    fm.rt.reads.splice(0);
    await fm.app.run('_computeMonthlyAttendance("2026-11")');
    s.eq('...and it was not cached: the second call reads the whole month again (30 days)',fm.rt.reads.length,30);
    fd.length=0;                       // the outage is over
    const m2=await fm.app.run('_computeMonthlyAttendance("2026-11")');
    s.eq('once every day reads, the result has no failed day',J(m2.failedDays),'[]');
    fm.rt.reads.splice(0);
    await fm.app.run('_computeMonthlyAttendance("2026-11")');
    s.eq('...and THAT one is cached (the next call reads nothing)',fm.rt.reads.length,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('attendance for a range: only the period, never a future day');
  try{
    const x=mkApp();
    const r=await x.app.run('_computeAttendanceRange("2026-12-01","2026-12-15",{today:"2026-12-10"})');
    s.eq('days read: 1 Dec to today (10 Dec), not to the 15th',r.days.length+':'+r.days[0]+':'+r.days[r.days.length-1],'10:2026-12-01:2026-12-10');
    s.eq('the database is asked for exactly those days',x.rt.reads.length,10);
    s.ok('no future day is read',x.rt.reads.every(p=>p<='attendance/2026-12-10'));
    s.eq('the range end is reported as what was used',r.endDay,'2026-12-10');
    s.eq('Employee B (102): present 5, late 1, absent 4',J(r.byEmp.e2),J({present:5,late:1,absent:4}));
    s.eq('Employee A (101): present 6, late 3, absent 3 (today counts absent)',J(r.byEmp.e1),J({present:6,late:3,absent:3}));
    s.eq('Employee C (103): present 6, absent 3',J(r.byEmp.e3),J({present:6,late:0,absent:3}));
    s.eq('no clock id (Employee D): zeros, no absence',J(r.byEmp.e4),J({present:0,late:0,absent:0}));
    s.eq('the inactive one is still counted (the old function walked everyone): absent on all 9 working days',r.byEmp.e5.absent,9);
    s.ok('Sunday 6 Dec is never absent',r.byEmp.e1.absent===3&&r.days.includes('2026-12-06'));
    s.eq('days nobody punched, before today: 2 and 3 Dec (not the Sunday, not today)',J(r.noPunchDays),J(['2026-12-02','2026-12-03']));
    s.eq('tracked employees counted',r.trackedCount,4);

    const w=await x.app.run('_computeAttendanceRange("2026-12-07","2026-12-13",{today:"2026-12-10"})');
    s.eq('a week still running: 7 to 10 Dec only',w.days.join(','),'2026-12-07,2026-12-08,2026-12-09,2026-12-10');
    s.eq('week: Employee C present 3, absent 1 (today)',J(w.byEmp.e3),J({present:3,late:0,absent:1}));
    s.eq('week: no no-punch day (the Sunday and today are not counted)',w.noPunchDays.length,0);

    const done=await x.app.run('_computeAttendanceRange("2026-11-30","2026-12-06",{today:"2026-12-10"})');
    s.eq('a finished week reads all seven days',done.days.length,7);
    s.eq('its no-punch days: 30 Nov (no data at all), 2 and 3 Dec; the Sunday is not one',J(done.noPunchDays),J(['2026-11-30','2026-12-02','2026-12-03']));

    const future=await x.app.run('_computeAttendanceRange("2026-12-14","2026-12-20",{today:"2026-12-10"})');
    s.eq('a period entirely in the future reads nothing',future.days.length+':'+x.rt.reads.filter(p=>p>'attendance/2026-12-10').length,'0:0');
    s.eq('and counts nobody absent',J(future.byEmp.e1),J({present:0,late:0,absent:0}));
    const bad=await x.app.run('_computeAttendanceRange("nope","2026-12-20",{today:"2026-12-10"})');
    s.eq('a bad range reads nothing and throws nothing',bad.days.length,0);

    const failed=mkApp({failDays:['2026-12-08']});
    const fr=await failed.app.run('_computeAttendanceRange("2026-12-07","2026-12-09",{today:"2026-12-10"})');
    // CHANGED in the review round (M3): this used to read "...counts as no punches, and is listed as a day nobody punched", which made an
    // outage indistinguishable from a holiday. A failed read is now its own list.
    s.eq('a day that could not be read is listed as FAILED',J(fr.failedDays),J(['2026-12-08']));
    s.eq('...and NOT also as a day nobody punched (an outage is not a holiday)',J(fr.noPunchDays),'[]');
    s.eq('...everybody tracked is still counted absent that day (the old behaviour)',fr.byEmp.e3.absent,1);
    s.eq('an ordinary range has no failed day',J((await mkApp().app.run('_computeAttendanceRange("2026-12-01","2026-12-09",{today:"2026-12-10"})')).failedDays),'[]');
    // today's failed read is listed too (the no-punch list never lists today), and so is a failed Sunday (a late punch on it would have counted)
    const tf=mkApp({failDays:['2026-12-10','2026-12-06','2026-12-04']});
    const tr=await tf.app.run('_computeAttendanceRange("2026-12-01","2026-12-15",{today:"2026-12-10"})');
    s.eq('today, a Sunday and a Friday that failed to read are all listed, in date order',J(tr.failedDays),J(['2026-12-04','2026-12-06','2026-12-10']));
    s.ok('...and none of them is in the no-punch list',tr.noPunchDays.every(d=>tr.failedDays.indexOf(d)<0)&&tr.noPunchDays.indexOf('2026-12-02')>=0);
    // the reads settle in whatever order the network answers: the later days fail FIRST here, and the list is still in date order
    const ord=mkApp({});
    ord.app.ctx.rtdbGet=async ref=>{const d=/\d{4}-\d{2}-\d{2}$/.exec(ref.path)[0];if(d==='2026-12-02'||d==='2026-12-05'||d==='2026-12-08'){await new Promise(r=>setTimeout(r,60-Number(d.slice(8))*5));throw new Error('rtdb down');}return{exists:()=>false,val:()=>null};};
    const or=await ord.app.run('_computeAttendanceRange("2026-12-01","2026-12-09",{today:"2026-12-10"})');
    s.eq('failed days come back in date order even when they failed in another order',J(or.failedDays),J(['2026-12-02','2026-12-05','2026-12-08']));

    const nobody=mkApp({employees:EMPS().map(e=>Object.assign(e,{k40UserId:''}))});
    const nr=await nobody.app.run('_computeAttendanceRange("2026-12-01","2026-12-09",{today:"2026-12-10"})');
    s.eq('with nobody on the clock there is nothing to warn about',nr.noPunchDays.length,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 3. THE ROW ═════════════════════════
  const pol=POLICY;
  const row=(emp,att,period)=>F._computeOneRow(emp,att,pol,period);
  const E=(extra)=>EMP('x','Employee X',extra);
  const per=(c)=>P(c,'2026-12-10');

  s.section('the monthly row is unchanged: old _computeOneRow vs the new one on a grid where the pay covers every deduction');
  try{
    const fixture=fs.readFileSync(path.join(__dirname,'fixtures/hrm-pre-cycles.js'),'utf8');
    const x=mkApp();
    vm.runInContext(fixture.replace('async function _computeMonthlyAttendance(','async function _oldMonthlyAttendance(').replace('function _computeOneRow(','function _oldComputeOneRow('),x.app.ctx);
    let n=0,bad=[],bite=[];
    const oldKeys=Object.keys(x.app.run('_oldComputeOneRow({_id:"a",name:"n",basicSalary:1},{},{})'));
    const money=['absentDeduction','grossSalary','advanceDeduction','loanDeduction','totalDeductions','netPayable'];
    for(const basic of [26000,30000,25001,40000.5,0])for(const abs of [0,2,5])for(const late of [0,3,4])for(const adv of [0,3000])for(const [lm,lb] of [[0,0],[2000,10000],[2000,2000],[2000,500]])for(const pu of [0,500])for(const wd of [26,30]){
      const emp=EMP('g','Employee G',{basicSalary:basic,advanceBalance:adv,loanMonthlyDeduction:lm,loanBalance:lb,purchasingDeduction:pu,k40UserId:'9'});
      const att={present:20,late,absent:abs};
      const policies={workingDaysPerMonth:wd};
      x.app.ctx.__args=[emp,att,policies];
      const o=x.app.run('_oldComputeOneRow(__args[0],__args[1],__args[2])');
      const nw=x.app.run('_computeOneRow(__args[0],__args[1],__args[2])');
      const nw2=x.app.run('_computeOneRow(__args[0],__args[1],__args[2],_payPeriodOf("monthly","2026-12-10"))');
      n++;
      // the new caps can only bite when the old row took more than the pay or the balance allowed
      const covers=o.advanceDeduction+o.loanDeduction+o.purchasingDeduction<=o.grossSalary&&o.loanDeduction<=lb&&o.absentDeduction<=Math.round(basic);
      const equal=oldKeys.every(k=>J(o[k])===J(nw[k]))&&oldKeys.every(k=>J(o[k])===J(nw2[k]));
      if(covers&&!equal)bad.push([basic,abs,late,adv,lm,lb,pu,wd]);
      if(!covers){
        bite.push(1);
        const onlyMoney=oldKeys.every(k=>money.includes(k)||J(o[k])===J(nw[k]));
        const noMore=nw.advanceDeduction<=o.advanceDeduction&&nw.loanDeduction<=o.loanDeduction&&nw.absentDeduction<=o.absentDeduction;
        const fits=nw.advanceDeduction+nw.loanDeduction+nw.purchasingDeduction<=Math.max(nw.grossSalary,nw.purchasingDeduction);
        if(!(onlyMoney&&noMore&&fits))bad.push(['cap case',basic,abs,late,adv,lm,lb,pu,wd]);
      }
    }
    s.ok('where the pay covers every deduction every old key is identical, with and without a period given; where a new cap bites only the money fields move, down, and fit the pay ('+n+' cases, '+bite.length+' where a cap bites)',bad.length===0&&bite.length>0,bad.length?J(bad.slice(0,3)):undefined);
    s.ok('the new row only ADDS keys: monthlyBasic, cycle, loanVariable',Object.keys(row(E({}),{},null)).filter(k=>!oldKeys.includes(k)).join(',')==='monthlyBasic,cycle,loanVariable');
    s.eq('a row with no period is a monthly row',row(E({}),{},null).cycle,'monthly');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('rows by cycle: base pay, the daily rate, absent deduction');
  try{
    const att={present:8,late:0,absent:2};
    const m=row(E({}),att,per('monthly')),f=row(E({}),att,per('fortnightly')),w=row(E({}),att,per('weekly'));
    s.eq('monthly: pay 26000, 2 absent days = 2000, gross 24000',[m.basicSalary,m.absentDeduction,m.grossSalary].join(','),'26000,2000,24000');
    s.eq('15 days: the slip carries the PERIOD pay 13000, a day still costs 1000, gross 11000',[f.basicSalary,f.dailyRate,f.absentDeduction,f.grossSalary].join(','),'13000,1000,2000,11000');
    s.eq('weekly: pay 6000, gross 4000',[w.basicSalary,w.dailyRate,w.absentDeduction,w.grossSalary].join(','),'6000,1000,2000,4000');
    s.eq('the monthly figure rides along on every row',[m.monthlyBasic,f.monthlyBasic,w.monthlyBasic].join(','),'26000,26000,26000');
    s.eq('the cycle is on the row',[m.cycle,f.cycle,w.cycle].join(','),'monthly,fortnightly,weekly');
    const late=row(E({}),{present:5,late:4,absent:1},per('fortnightly'));
    s.eq('4 lates = 1 absent day: effective 2, deduction 2000',[late.lateAbsentEquivalent,late.effectiveAbsentDays,late.absentDeduction].join(','),'1,2,2000');
    const odd=row(E({basicSalary:25001}),{absent:1},per('fortnightly'));
    s.eq('odd basic: daily 961.58 not rounded before use; pay 12501, deduction 962',[odd.basicSalary,odd.absentDeduction,odd.grossSalary].join(','),'12501,962,11539');
    s.eq('the daily rate shown is rounded, the deduction is not built from it',odd.dailyRate,962);
    s.eq('26 working days (the code default, was 30) when the policy has none',F._computeOneRow(E({}),{absent:3},{},per('monthly')).dailyRate,1000);
    s.eq('a zero basic pays nothing and breaks nothing',row(E({basicSalary:0}),{absent:2},per('weekly')).netPayable,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('caps: the absent deduction never exceeds the pay; advance, then loan, never exceed what is left');
  try{
    const f=per('fortnightly');
    const wipe=row(E({}),{absent:40},f);
    s.eq('40 absent days on a 15-day pay of 13000: deduction capped at 13000, gross 0, net 0',[wipe.absentDeduction,wipe.grossSalary,wipe.netPayable].join(','),'13000,0,0');
    const wipeM=row(E({}),{absent:40},per('monthly'));
    s.eq('monthly: capped at the whole month',[wipeM.absentDeduction,wipeM.grossSalary].join(','),'26000,0');
    s.eq('weekly: capped at the week',row(E({}),{absent:40},per('weekly')).absentDeduction,6000);

    const big=row(E({advanceBalance:50000}),{absent:0},f);
    s.eq('an advance of 50000 against a pay of 13000: 13000 is taken, nothing more',[big.advanceDeduction,big.netPayable].join(','),'13000,0');
    s.eq('what is withheld is exactly the balance drop: the advance balance would go 50000 -> 37000',50000-big.advanceDeduction,37000);
    const small=row(E({advanceBalance:4000}),{absent:0},f);
    s.eq('an advance smaller than the pay is taken whole',[small.advanceDeduction,small.netPayable].join(','),'4000,9000');
    const adv2=row(E({advanceBalance:5000,purchasingDeduction:2000}),{absent:0},per('monthly'));
    s.eq('monthly: purchasing is not capped, advance fits in the rest',[adv2.purchasingDeduction,adv2.advanceDeduction,adv2.netPayable].join(','),'2000,5000,19000');
    const after=row(E({advanceBalance:20000,purchasingDeduction:2000}),{absent:11},f);
    s.eq('purchasing 2000 is prorated to 1000 on 15 days; the advance can take only gross 2000 - 1000',[after.purchasingDeduction,after.grossSalary,after.advanceDeduction,after.netPayable].join(','),'1000,2000,1000,0');

    const loanCapPay=row(E({advanceBalance:12000,loanBalance:50000,loanMonthlyDeduction:5000}),{absent:0},f);
    s.eq('advance first (12000 of 13000), then the loan only gets what is left (1000, not its 2500)',[loanCapPay.advanceDeduction,loanCapPay.loanDeduction,loanCapPay.netPayable].join(','),'12000,1000,0');
    const loanCapBal=row(E({loanBalance:800,loanMonthlyDeduction:5000}),{absent:0},f);
    s.eq('a loan with only 800 left is taken for 800, not the 2500 installment',loanCapBal.loanDeduction,800);
    const loanM=row(E({loanBalance:20000,loanMonthlyDeduction:5000}),{absent:0},per('monthly'));
    s.eq('monthly loan installment as typed',loanM.loanDeduction,5000);
    s.eq('15 days: half of it',row(E({loanBalance:20000,loanMonthlyDeduction:5000}),{absent:0},f).loanDeduction,2500);
    s.eq('weekly: round(5000*12/52)',row(E({loanBalance:20000,loanMonthlyDeduction:5000}),{absent:0},per('weekly')).loanDeduction,1154);
    s.eq('the loan fits in the pay it cannot exceed (weekly pay 6000, a 40000 monthly installment is capped by the balance 3000)',row(E({loanBalance:3000,loanMonthlyDeduction:40000}),{absent:0},per('weekly')).loanDeduction,3000);
    s.eq('total deductions = advance + loan + purchasing, and net = gross - total',(()=>{const r=row(E({advanceBalance:3000,loanBalance:9000,loanMonthlyDeduction:2000,purchasingDeduction:600}),{absent:1},f);return[r.totalDeductions,r.netPayable].join(',');})(),'4300,7700');
    s.eq('a negative advance is not an advance',row(E({advanceBalance:-500}),{},f).advanceDeduction,0);
    s.eq('a loan whose balance is 0 deducts nothing even with an installment set',row(E({loanBalance:0,loanMonthlyDeduction:3000}),{},f).loanDeduction,0);
    s.eq('a loan installment on the unlucky odd 3001 prorates and is capped',row(E({loanBalance:100000,loanMonthlyDeduction:3001}),{},f).loanDeduction,1501);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('prorated purchasing deduction and the variable installment flag');
  try{
    s.eq('purchasing 1000: monthly 1000, 15 days 500, weekly 231',[per('monthly'),per('fortnightly'),per('weekly')].map(p=>row(E({purchasingDeduction:1000}),{},p).purchasingDeduction).join(','),'1000,500,231');
    const v=row(E({loanBalance:9000,loanMonthlyDeduction:0}),{},per('fortnightly'));
    s.eq('a balance with no installment is VARIABLE: flagged, nothing taken',[v.loanVariable,v.loanDeduction].join(','),'true,0');
    s.eq('a loan with an installment is not variable',row(E({loanBalance:9000,loanMonthlyDeduction:1000}),{},per('fortnightly')).loanVariable,false);
    s.eq('no balance, no flag',row(E({loanBalance:0,loanMonthlyDeduction:0}),{},per('fortnightly')).loanVariable,false);
    s.eq('a negative installment counts as none: variable',row(E({loanBalance:100,loanMonthlyDeduction:-5}),{},per('weekly')).loanVariable,true);
    // purchasing is not capped by the pay (as before): the net floors at 0 and the total still says what was charged
    const poor=row(E({basicSalary:3000,purchasingDeduction:8000,advanceBalance:500}),{absent:0},per('monthly'));
    s.eq('a purchasing deduction of 8000 against a pay of 3000: gross 3000, total deductions 8000, the net FLOORS at 0 (not -5000)',[poor.grossSalary,poor.purchasingDeduction,poor.totalDeductions,poor.netPayable].join(','),'3000,8000,8000,0');
    s.eq('...and nothing is left for the advance',poor.advanceDeduction,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 4. THE PERIOD'S ROWS ═════════════════════════
  s.section('the period\'s payroll: only the active employees on that cycle; attendance bounded to it');
  try{
    const x=mkApp();
    const fp=P('fortnightly','2026-12-05'),wp=P('weekly','2026-12-08'),mp=P('monthly','2026-12-10');
    const fc=await x.F._computePayrollForPeriod(fp);
    s.eq('15 days: Employee B and Employee D only (E is inactive, A/C/F are on other cycles)',fc.rows.map(r=>r.employeeName).join(','),'Employee B,Employee D');
    s.eq('the monthly run takes Employee A and the "bogus" Employee F (unknown = monthly)',(await x.F._computePayrollForPeriod(mp)).rows.map(r=>r.employeeName).join(','),'Employee A,Employee F');
    s.eq('the weekly run takes Employee C only',(await x.F._computePayrollForPeriod(wp)).rows.map(r=>r.employeeName).join(','),'Employee C');
    const b=rowOf(fc,'e2');
    s.eq('Employee B: present 5, 4 absent days -> 4000 off a 13000 period',[b.presentDays,b.effectiveAbsentDays,b.absentDeduction,b.grossSalary].join(','),'5,4,4000,9000');
    const d=rowOf(fc,'e4');
    s.eq('Employee D has no clock id: no deduction at all',[d.effectiveAbsentDays,d.absentDeduction,d.grossSalary].join(','),'0,0,13000');
    s.eq('the rows carry the period (month, start, end, label)',[b.month,b.periodStart,b.periodEnd,b.periodLabel].join('|'),'2026-12|2026-12-01|2026-12-15|1–15 Dec 2026');
    s.eq('totals: gross 9000 + 13000',fc.totals.gross,22000);
    s.eq('totals.basic is the sum of the PERIOD pay',fc.totals.basic,26000);
    const wc=await x.F._computePayrollForPeriod(wp);
    const c=rowOf(wc,'e3');
    s.eq('weekly attendance is bounded to 7–10 Dec: 3 present, 1 absent (today), pay 6000 -> 5000',[c.presentDays,c.effectiveAbsentDays,c.grossSalary].join(','),'3,1,5000');
    const mc=await x.F._computePayrollForPeriod(mp);
    s.eq('monthly Employee A: 6 present, 3 absent + 1 from 3 lates = 4000 off 26000',[rowOf(mc,'e1').effectiveAbsentDays,rowOf(mc,'e1').grossSalary].join(','),'4,22000');
    s.eq('monthKey and period come back too',[fc.monthKey,fc.cycle,fc.period.periodStart].join(','),'2026-12,fortnightly,2026-12-01');
    s.eq('the 1–15 period is not finished on the 10th',fc.notFinished,true);
    s.eq('the warning data: 2 and 3 Dec had no punches',J(fc.noPunchDays),J(['2026-12-02','2026-12-03']));
    const past=await x.F._computePayrollForPeriod(P('fortnightly','2026-11-20'));
    s.eq('16–30 Nov is finished',past.notFinished,false);
    s.eq('a monthly period reads the monthly attendance function (the stub proves which one ran)',await (async()=>{
      x.app.run('_computeMonthlyAttendance=async()=>({byEmp:{e1:{present:1,late:0,absent:25}}})');
      const r=await x.F._computePayrollForPeriod(mp);return rowOf(r,'e1').effectiveAbsentDays;})(),25);
    s.eq('...and a 15-day period does not',await (async()=>{const r=await x.F._computePayrollForPeriod(fp);return rowOf(r,'e2').effectiveAbsentDays;})(),4);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('_computePayrollForMonth keeps its name, argument and result keys (tests/hrm-remove.test.js depends on them)');
  try{
    const x=mkApp();
    x.app.run('_computeMonthlyAttendance=async()=>({byEmp:{}})');
    const r=await x.app.run('_computePayrollForMonth("2026-12")');
    s.ok('rows, totals and monthKey are there',Array.isArray(r.rows)&&r.totals&&r.monthKey==='2026-12');
    s.eq('totals keys',Object.keys(r.totals).join(','),'basic,gross,advance,loan,other,deductions,net');
    s.eq('only the monthly employees (A and the unknown-cycle F)',r.rows.map(q=>q.employeeId).join(','),'e1,e6');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('overlap with a PAID payslip: the employee is skipped and named');
  try{
    const x=mkApp();
    const mp=P('monthly','2026-12-10'),fp=P('fortnightly','2026-12-05');
    const legacyPaid=slip('L1','e2',{cycle:undefined,periodStart:undefined,periodEnd:undefined,periodLabel:undefined,month:'2026-12',status:'paid',payrollRunId:'L1',id:'s1'});
    delete legacyPaid.cycle;delete legacyPaid.periodStart;delete legacyPaid.periodEnd;delete legacyPaid.periodLabel;
    const paid=[Object.assign({_id:'s1'},legacyPaid)];
    const c=await x.F._computePayrollForPeriod(fp,{paidSlips:paid});
    s.eq('Employee B (paid for December, a legacy monthly slip) is left out of the 15-day run',c.rows.map(r=>r.employeeName).join(','),'Employee D');
    s.eq('and named, with the period that blocks it',J(c.skipped.map(q=>[q.employeeName,q.overlaps.map(o=>o.periodLabel).join()])),J([['Employee B','December 2026']]));
    const other=await x.F._computePayrollForPeriod(P('fortnightly','2026-11-20'),{paidSlips:paid});
    s.eq('a period that does not overlap leaves everybody in',other.rows.length+':'+other.skipped.length,'2:0');
    const draftOnly=[Object.assign({_id:'s2'},slip('R','e2',{status:'draft',month:'2026-12',cycle:'weekly',periodStart:'2026-12-07',periodEnd:'2026-12-13'}))];
    s.eq('an unpaid DRAFT in another cycle does not block',(await x.F._computePayrollForPeriod(fp,{paidSlips:draftOnly.filter(q=>q.status==='paid')})).skipped.length,0);
    s.eq('...and neither does a paid slip of someone else',(await x.F._computePayrollForPeriod(fp,{paidSlips:[Object.assign({_id:'s3'},slip('R','e9',{status:'paid'}))]})).skipped.length,0);
    const sameRun=[Object.assign({_id:'s4'},slip('fortnightly_2026-12-01','e2',{status:'paid'}))];
    s.eq('a paid slip of the SAME run is not an overlap (it is kept by the transaction instead)',(await x.F._computePayrollForPeriod(fp,{paidSlips:sameRun})).skipped.length,0);
    s.eq('weekly 30 Nov–6 Dec overlaps a paid 1–15 Dec slip',(await x.F._computePayrollForPeriod(P('weekly','2026-12-02'),{paidSlips:[Object.assign({_id:'s5'},slip('R','e3',{status:'paid'}))]})).skipped.length,1);
    const pre=await x.F._computePayrollForPeriod(mp);
    s.eq('with no list given nothing is skipped (the check is explicit)',pre.skipped.length,0);
    // a paid NON-monthly slip blocks too — any cycle blocks any other cycle (the review found no assertion limited to the monthly case)
    const paidOf=(emp,cycle,day)=>{const q=P(cycle,day);return[Object.assign({_id:'pz'+emp+cycle},slip('R',emp,{status:'paid',cycle,periodStart:q.periodStart,periodEnd:q.periodEnd,periodLabel:q.label,month:q.month}))];};
    const mOverW=await x.F._computePayrollForPeriod(mp,{paidSlips:paidOf('e1','weekly','2026-12-08')});
    s.eq('a paid WEEKLY slip (7–13 Dec) keeps a MONTHLY employee out of the December run, and names the week',J(mOverW.skipped.map(q=>[q.employeeName,q.overlaps.map(o=>o.periodLabel).join()])),J([['Employee A','7–13 Dec 2026']]));
    const mOverF=await x.F._computePayrollForPeriod(mp,{paidSlips:paidOf('e1','fortnightly','2026-12-20')});
    s.eq('a paid 15-day slip (16–31 Dec) keeps a MONTHLY employee out of the December run, and names the half',J(mOverF.skipped.map(q=>[q.employeeName,q.overlaps.map(o=>o.periodLabel).join()])),J([['Employee A','16–31 Dec 2026']]));
    const wOverF=await x.F._computePayrollForPeriod(P('weekly','2026-12-08'),{paidSlips:paidOf('e3','fortnightly','2026-12-05')});
    s.eq('a paid 15-day slip keeps a WEEKLY employee out of a week inside it',J(wOverF.skipped.map(q=>q.employeeName)),J(['Employee C']));
    const fOverW=await x.F._computePayrollForPeriod(fp,{paidSlips:paidOf('e2','weekly','2026-12-14')});
    s.eq('a paid week 14–20 Dec overlaps 1–15 Dec by two days (the 14th and 15th): blocked',J(fOverW.skipped.map(q=>q.employeeName)),J(['Employee B']));
    const fOverW2=await x.F._computePayrollForPeriod(fp,{paidSlips:paidOf('e2','weekly','2026-12-22')});
    s.eq('...but the week 21–27 Dec starts after the half ends: not blocked',fOverW2.skipped.length,0);
    const mm=await x.F._computePayrollForPeriod(mp,{paidSlips:paidOf('e1','monthly','2026-12-10')});
    s.eq('a paid slip of the SAME month and cycle (in another run document) is the same period, not an overlap',mm.skipped.length,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('warning lines');
  try{
    const f=P('fortnightly','2026-12-05');
    const lines=F._payWarningLines(f,{noPunchDays:['2026-12-02','2026-12-03'],notFinished:true,skipped:[{employeeName:'Employee B',overlaps:[{periodLabel:'December 2026'}]}]});
    s.eq('three lines',lines.length,3);
    s.ok('the days with no attendance are counted and listed',/^2 working days in this period have no attendance for anyone: 2 Dec, 3 Dec\./.test(lines[0]));
    s.ok('the not-finished note says today counts',/isn't over yet — it ends 15 Dec\. Today counts as a working day/.test(lines[1]));
    s.ok('the skip names the person and the period',lines[2]==='Skipped — already paid for an overlapping period: Employee B (December 2026).');
    s.eq('one day: singular',F._payWarningLines(f,{noPunchDays:['2026-12-02']})[0].slice(0,41),'1 working day in this period has no atten');
    // days whose read FAILED are their own line, first, and say it is not a holiday
    const fl=F._payWarningLines(f,{failedDays:['2026-12-03','2026-12-04'],noPunchDays:['2026-12-02'],notFinished:false});
    s.eq('a failed read is a line of its own, ahead of the no-attendance line',fl.length+':'+/^2 days could not be read: 3 Dec, 4 Dec — attendance for those days is missing, so everyone is charged absent for the working days among them\./.test(fl[0])+':'+/^1 working day/.test(fl[1]),'2:true:true');
    s.eq('one failed day: singular',F._payWarningLines(f,{failedDays:['2026-12-03']})[0].slice(0,49),'1 day could not be read: 3 Dec — attendance for t');
    s.eq('no failed day, no such line',F._payWarningLines(f,{failedDays:[],noPunchDays:[]}).length,0);
    s.eq('nothing to warn about: nothing',F._payWarningLines(f,{noPunchDays:[],notFinished:false,skipped:[]}).length,0);
    s.ok('the html escapes a name',F._payWarningsHTML(['Skipped — <b>x</b>']).includes('&lt;b&gt;x&lt;/b&gt;'));
    s.eq('no lines, no block',F._payWarningsHTML([]),'');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 5. LOOKUPS AND STATUS ═════════════════════════
  s.section('finding a run and its slips by cycle + period (legacy documents read as monthly)');
  try{
    const legacyRun={_id:'rand1',id:'rand1',month:'2026-11',status:'processed'};
    const legacySlip={_id:'rs1',id:'rs1',payrollRunId:'rand1',month:'2026-11',employeeId:'e1',employeeName:'Employee A',status:'draft'};
    const wk=run('weekly_2026-11-30',{cycle:'weekly',periodStart:'2026-11-30',periodEnd:'2026-12-06',month:'2026-11'});
    const mon=run('monthly_2026-11-01',{cycle:'monthly',periodStart:'2026-11-01',periodEnd:'2026-11-30',month:'2026-11'});
    const x=mkApp({runs:[legacyRun,wk],slips:[legacySlip,slip('weekly_2026-11-30','e3',{cycle:'weekly',periodStart:'2026-11-30',periodEnd:'2026-12-06',month:'2026-11'})]});
    const nov=P('monthly','2026-11-10');
    s.eq('a legacy run is the monthly run of its month',x.F._payrollRunForPeriod(nov)._id,'rand1');
    s.eq('a weekly run with the same month number is NOT the monthly run',x.F._payrollRunForPeriod(nov)._id!=='weekly_2026-11-30',true);
    s.eq('the weekly run is found by its own period',x.F._payrollRunForPeriod(P('weekly','2026-12-02'))._id,'weekly_2026-11-30');
    s.eq('no run for a period without one',x.F._payrollRunForPeriod(P('fortnightly','2026-11-20')),null);
    s.eq('the legacy slip belongs to the legacy run',x.F._payslipsForRun(x.F._payrollRunForPeriod(nov)).map(q=>q._id).join(),'rs1');
    s.eq('the weekly slip does not leak into the month',x.F._payslipsForRun(nov).length,1);
    s.eq('slips of a weekly run',x.F._payslipsForRun(x.F._payrollRunForPeriod(P('weekly','2026-12-02'))).map(q=>q.employeeId).join(),'e3');
    s.eq('_payrollRunFor(monthKey) still answers (monthly only)',x.F._payrollRunFor('2026-11')._id,'rand1');
    s.eq('_payslipsFor(monthKey) still answers (monthly only)',x.F._payslipsFor('2026-11').length,1);
    const both=mkApp({runs:[legacyRun,mon]});
    s.eq('when both a legacy and a deterministic run exist, the deterministic id wins',both.F._payrollRunForPeriod(nov)._id,'monthly_2026-11-01');
    s.eq('a missing period finds nothing',x.F._payrollRunForPeriod(null),null);
    s.eq('...and no slips',x.F._payslipsForRun(null).length,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the run status is DERIVED from its slips');
  try{
    const r=run('r1');
    const sl=(st)=>Object.assign({},slip('r1','e2'),{status:st});
    s.eq('no run: draft',F._payRunStatus(null,[]),'draft');
    s.eq('a run with unpaid slips: processed',F._payRunStatus(r,[sl('draft'),sl('draft')]),'processed');
    s.eq('some paid: partial',F._payRunStatus(r,[sl('paid'),sl('draft')]),'partial');
    s.eq('all paid: paid, whatever the stored status says',F._payRunStatus(r,[sl('paid'),sl('paid')]),'paid');
    s.eq('a stored paid run with its slips gone is still paid',F._payRunStatus(Object.assign({},r,{status:'paid'}),[]),'paid');
    s.eq('a run with no slips and not paid: processed',F._payRunStatus(r,[]),'processed');
    const x=mkApp({runs:[run('r1')],slips:[slip('r1','e2',{status:'paid'}),slip('r1','e4',{status:'draft'})]});
    s.eq('it reads the slips of the run by itself when none are given',x.F._payRunStatus(x.F._payrollRunForPeriod(P('fortnightly','2026-12-05'))),'partial');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 6. PROCESSING ═════════════════════════
  const sel=(x,cycle,key)=>{x.app.run(`_payrollCycle=${J(cycle)};_payrollPeriodKey=${J(key||'')}`);};
  const go=async(x,cycle,key)=>{sel(x,cycle,key);x.app.state.toasts.length=0;x.app.state.confirms.length=0;x.app.state.activity.length=0;await x.w('processPayroll')();};
  const txWrites=x=>x.db.log.writes;
  const pathsOf=x=>[...x.db.docs.keys()].sort();
  const lastToast=x=>x.app.state.toasts[x.app.state.toasts.length-1]||'';

  s.section('processing a MONTH: one transaction, deterministic ids, the new fields, monthly numbers as before');
  try{
    const x=mkApp();
    await go(x,'monthly','');
    s.eq('exactly ONE transaction committed and no batch or plain write was used',[x.db.log.txCommits,x.db.log.batches,x.db.log.plain.length].join(','),'1,0,0');
    s.eq('the documents: one run and a slip per monthly employee (A and F), nothing else new',pathsOf(x).filter(p=>/^pay/.test(p)).join(','),'payroll_runs/monthly_2026-12-01,payslips/monthly_2026-12-01_e1,payslips/monthly_2026-12-01_e6');
    const r=x.db.get('payroll_runs/monthly_2026-12-01');
    s.eq('the run carries the period beside the old keys',[r.id,r.month,r.year,r.monthName,r.cycle,r.periodStart,r.periodEnd,r.periodLabel].join('|'),'monthly_2026-12-01|2026-12|2026|December|monthly|2026-12-01|2026-12-31|December 2026');
    s.eq('run status and totals',[r.status,r.processedBy,r.totalEmployees,r.totalGrossSalary,r.totalNetPayable,r.totalAdvanceCleared,r.totalLoanCleared].join(','),'processed,Owner One,2,48000,48000,0,0');
    const a=x.db.get('payslips/monthly_2026-12-01_e1');
    s.eq('Employee A\'s slip: the period pay, the monthly figure, gross after 4 absent days, draft',[a.basicSalary,a.monthlyBasic,a.grossSalary,a.netPayable,a.status].join(','),'26000,26000,22000,22000,draft');
    s.eq('...with its identity fields',[a.id,a.payrollRunId,a.month,a.cycle,a.periodStart,a.periodEnd,a.periodLabel,a.employeeId].join('|'),'monthly_2026-12-01_e1|monthly_2026-12-01|2026-12|monthly|2026-12-01|2026-12-31|December 2026|e1');
    s.ok('...and the old fields are all still there',['designation','department','paygrade','workingDays','presentDays','lateDays','lateAbsentEquivalent','effectiveAbsentDays','actualAbsentDays','dailyRate','absentDeduction','advanceDeduction','loanDeduction','purchasingDeduction','otherDeductions','totalDeductions','paidVia','paidOn','paidBy','notes','manualAdjustments','loanVariable'].every(k=>k in a));
    s.eq('memory follows only after the commit: run and slips are in the page state',x.app.run('allPayrollRuns[0]._id+":"+allPayslips.length'),'monthly_2026-12-01:2');
    s.eq('the activity verb is unchanged',x.app.state.activity.map(q=>q.action).join(),'Payroll processed');
    s.ok('the toast says what was done',/Payroll processed for December 2026 · 2 employees/.test(lastToast(x)));
    const msg=x.app.state.confirms[0];
    s.ok('the confirm lists the working days nobody punched',/working days in this period have no attendance for anyone: 2 Dec, 3 Dec/.test(msg));
    s.ok('...and says the month is not over',/December 2026 isn't over yet/.test(msg));
    s.ok('...and that no money moves',/No money is moved until you mark them paid/.test(msg));
    s.eq('Process again: the same two documents are rewritten, not duplicated',await (async()=>{x.app.state.confirms.length=0;await x.w('processPayroll')();return pathsOf(x).filter(p=>/^pay/.test(p)).length;})(),3);
    s.ok('...and the confirm says Re-process',/^Re-process payroll for December 2026\?/.test(x.app.state.confirms[0]));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('processing 15 days and a week: only that cycle, the period on the documents');
  try{
    const x=mkApp();
    await go(x,'fortnightly','');
    s.eq('15 days: Employee B and D (D has no clock id); not E (inactive), not A/C/F',pathsOf(x).filter(p=>/^payslips/.test(p)).join(','),'payslips/fortnightly_2026-12-01_e2,payslips/fortnightly_2026-12-01_e4');
    const b=x.db.get('payslips/fortnightly_2026-12-01_e2'),d=x.db.get('payslips/fortnightly_2026-12-01_e4');
    s.eq('Employee B: period pay 13000, 4 absent days, gross 9000',[b.basicSalary,b.monthlyBasic,b.effectiveAbsentDays,b.absentDeduction,b.grossSalary].join(','),'13000,26000,4,4000,9000');
    s.eq('Employee D: nothing deducted',[d.absentDeduction,d.grossSalary,d.netPayable].join(','),'0,13000,13000');
    s.eq('the period fields',[b.cycle,b.periodStart,b.periodEnd,b.periodLabel,b.month].join('|'),'fortnightly|2026-12-01|2026-12-15|1–15 Dec 2026|2026-12');
    const r=x.db.get('payroll_runs/fortnightly_2026-12-01');
    s.eq('the run: id, label, totals',[r.id,r.periodLabel,r.totalEmployees,r.totalGrossSalary,r.totalNetPayable].join('|'),'fortnightly_2026-12-01|1–15 Dec 2026|2|22000|22000');
    s.ok('the toast names the period',/1–15 Dec 2026/.test(lastToast(x)));

    await go(x,'weekly','');
    s.eq('weekly 7–13 Dec: Employee C only',pathsOf(x).filter(p=>/^payslips\/weekly/.test(p)).join(','),'payslips/weekly_2026-12-07_e3');
    const c=x.db.get('payslips/weekly_2026-12-07_e3');
    s.eq('Employee C: pay 6000, the 3 days read (7–9 Dec) + today absent -> 5000',[c.basicSalary,c.presentDays,c.effectiveAbsentDays,c.grossSalary].join(','),'6000,3,1,5000');
    s.eq('the 15-day run was not touched by it',x.db.get('payroll_runs/fortnightly_2026-12-01').totalEmployees,2);

    await go(x,'weekly','2026-11-30');
    const wk=x.db.get('payroll_runs/weekly_2026-11-30');
    s.eq('a week over a month end: month is the month of its Monday, label crosses the month',[wk.month,wk.periodStart,wk.periodEnd,wk.periodLabel,wk.monthName].join('|'),'2026-11|2026-11-30|2026-12-06|30 Nov – 6 Dec 2026|November');
    s.ok('its confirm names no unfinished-period warning (it ended on the 6th)',!/isn't over yet/.test(x.app.state.confirms[0]));
    s.ok('...but still lists the days nobody punched, 30 Nov and 2–3 Dec',/no attendance for anyone: 30 Nov, 2 Dec, 3 Dec/.test(x.app.state.confirms[0]));
    s.ok('three separate runs now exist (each cycle+period is its own run)',pathsOf(x).filter(p=>/^payroll_runs/.test(p)).length===3);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('re-processing NEVER touches a paid payslip; it stays in the run and its totals');
  try{
    const x=mkApp();
    await go(x,'fortnightly','');
    // Employee B's slip is paid (as mark-paid would leave it: other values, an applied record)
    const id='payslips/fortnightly_2026-12-01_e2';
    const paidDoc=Object.assign(x.db.get(id),{status:'paid',paidOn:'2026-12-08',paidBy:'Owner One',paidAt:5,advanceDeduction:1500,loanDeduction:700,totalDeductions:2200,netPayable:6800,applied:{at:5,by:'Owner One'},appliedLoans:[{loanId:'L1',amount:700}]});
    x.db.put(id,paidDoc);
    x.app.run('allPayslips.find(s=>s._id==="fortnightly_2026-12-01_e2")').status='paid';
    // things change so a recompute would differ: B owes an advance now, D has gone inactive
    x.F.allEmployees.find(e=>e._id==='e2').advanceBalance=9000;
    x.F.allEmployees.find(e=>e._id==='e4').status='inactive';
    const before=x.db.dump();
    const writesBefore=txWrites(x).length;
    await go(x,'fortnightly','');
    s.eq('the paid slip document is byte-for-byte what it was',J(x.db.get(id)),J(paidDoc));
    s.eq('no write was made to it (not even the same values)',txWrites(x).slice(writesBefore).filter(w=>w.path===id).length,0);
    s.eq('Employee D\'s DRAFT (now inactive) was deleted',x.db.get('payslips/fortnightly_2026-12-01_e4'),undefined);
    s.ok('the delete went through the same transaction',txWrites(x).slice(writesBefore).some(w=>w.op==='delete'&&w.path==='payslips/fortnightly_2026-12-01_e4'));
    const r=x.db.get('payroll_runs/fortnightly_2026-12-01');
    s.eq('the run counts the paid slip: 1 employee, its gross 9000 and net 6800',[r.totalEmployees,r.totalGrossSalary,r.totalNetPayable].join(','),'1,9000,6800');
    s.eq('...and what it cleared: advance 1500 and loan 700 from the PAID slip only',[r.totalAdvanceCleared,r.totalLoanCleared].join(','),'1500,700');
    s.eq('the run status stays processed in storage, derived status is paid (every remaining slip is paid)',x.F._payRunStatus(x.F._payrollRunForPeriod(P('fortnightly','2026-12-05'))),'paid');
    s.ok('the confirm said one payslip is kept as it is',/1 payslip already paid will be kept exactly as they are/.test(x.app.state.confirms[0]));
    s.ok('memory holds the paid slip, not a draft of it',x.app.run('allPayslips.find(s=>s._id==="fortnightly_2026-12-01_e2").status')==='paid'&&x.app.run('allPayslips.some(s=>s._id==="fortnightly_2026-12-01_e4")')===false);

    // a paid slip whose employee is no longer eligible (changed cycle) also stays
    const y=mkApp();
    await go(y,'fortnightly','');
    y.db.put(id,Object.assign(y.db.get(id),{status:'paid'}));
    y.F.allEmployees.find(e=>e._id==='e2').payCycle='weekly';
    await go(y,'fortnightly','');
    s.ok('a paid slip of someone who has since moved to another cycle is kept and still counted',(y.db.get(id)||{}).status==='paid'&&y.db.get('payroll_runs/fortnightly_2026-12-01').totalEmployees===2);

    // the only guard is the LIVE read: memory says draft, the server says paid
    const z=mkApp();
    await go(z,'fortnightly','');
    z.db.put(id,Object.assign(z.db.get(id),{status:'paid',netPayable:1234}));       // paid on another device; this tab still thinks draft
    await go(z,'fortnightly','');
    s.eq('a slip paid elsewhere (this tab\'s memory is stale) is still not overwritten',z.db.get(id).netPayable,1234);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('an employee already PAID for overlapping days is skipped, and named');
  try{
    const legacyRun={_id:'LR',id:'LR',month:'2026-12',status:'processed',processedBy:'Owner One',processedAt:1};
    const legacyPaid={_id:'LS2',id:'LS2',payrollRunId:'LR',month:'2026-12',employeeId:'e2',employeeName:'Employee B',status:'paid',paidOn:'2026-12-09',basicSalary:26000,netPayable:20000,grossSalary:20000,totalDeductions:0};
    const x=mkApp({runs:[legacyRun],slips:[legacyPaid]});
    await go(x,'fortnightly','');
    s.eq('Employee B has no slip in the 15-day run; Employee D has',pathsOf(x).filter(p=>/^payslips\/fortnightly/.test(p)).join(','),'payslips/fortnightly_2026-12-01_e4');
    s.ok('the confirm names the employee and the period that blocks them',/Skipped — already paid for an overlapping period: Employee B \(December 2026\)/.test(x.app.state.confirms[0]));
    s.ok('the toast says someone was skipped',/1 skipped \(already paid\)/.test(lastToast(x)));
    s.eq('the legacy paid slip is untouched',x.db.get('payslips/LS2').netPayable,20000);
    s.eq('the run counts one employee',x.db.get('payroll_runs/fortnightly_2026-12-01').totalEmployees,1);

    // paid in the database but this tab has not loaded it
    const y=mkApp({slips:[legacyPaid]});
    y.F.allPayslips.length=0;
    await go(y,'fortnightly','');
    s.ok('a payment this tab never saw still blocks (the server is asked, not the page)',!y.db.get('payslips/fortnightly_2026-12-01_e2')&&!!y.db.get('payslips/fortnightly_2026-12-01_e4'));

    // an unpaid draft in another cycle does not block
    const z=mkApp({runs:[legacyRun],slips:[Object.assign({},legacyPaid,{status:'draft'})]});
    await go(z,'fortnightly','');
    s.ok('an unpaid draft of a month does not block a 15-day run',!!z.db.get('payslips/fortnightly_2026-12-01_e2'));

    // everyone skipped and nobody else on the cycle
    const only=mkApp({employees:[EMP('e2','Employee B',{k40UserId:'102',payCycle:'fortnightly'})],runs:[legacyRun],slips:[legacyPaid]});
    await go(only,'fortnightly','');
    s.ok('nobody left to process: nothing is written and the person is told why',only.db.log.commits===0&&/Nothing to process for 1–15 Dec 2026/.test(lastToast(only))&&/1 skipped/.test(lastToast(only)));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('a run written before pay cycles is re-processed in place (its ids are kept, nothing duplicated)');
  try{
    const legacyRun={_id:'LR',id:'LR',month:'2026-12',status:'processed',processedBy:'Owner One',processedAt:1,totalEmployees:2};
    const draft1={_id:'LS1',id:'LS1',payrollRunId:'LR',month:'2026-12',employeeId:'e1',employeeName:'Employee A',status:'draft',netPayable:1};
    const paid6={_id:'LS6',id:'LS6',payrollRunId:'LR',month:'2026-12',employeeId:'e6',employeeName:'Employee F',status:'paid',netPayable:9999,grossSalary:9999,totalDeductions:0,advanceDeduction:0,loanDeduction:0};
    const stray={_id:'LS9',id:'LS9',payrollRunId:'LR',month:'2026-12',employeeId:'e9',employeeName:'Employee Z',status:'draft'};
    const x=mkApp({runs:[legacyRun],slips:[draft1,paid6,stray]});
    const paid6Before=J(x.db.get('payslips/LS6'));
    await go(x,'monthly','');
    s.eq('no deterministic duplicates: the legacy ids are reused',pathsOf(x).filter(p=>/^pay/.test(p)).join(','),'payroll_runs/LR,payslips/LS1,payslips/LS6');
    const a=x.db.get('payslips/LS1');
    s.eq('the legacy draft was rewritten with the new fields (keeps its old id as the document id)',[a.cycle,a.periodStart,a.payrollRunId,a.grossSalary,a.status].join('|'),'monthly|2026-12-01|LR|22000|draft');
    s.eq('the legacy PAID slip is untouched',J(x.db.get('payslips/LS6')),paid6Before);
    s.eq('the stray draft of someone no longer on the run was deleted',x.db.get('payslips/LS9'),undefined);
    const r=x.db.get('payroll_runs/LR');
    s.eq('the legacy run kept its id and now carries the period; totals include the paid one',[r.id,r.cycle,r.periodStart,r.totalEmployees,r.totalNetPayable].join('|'),'LR|monthly|2026-12-01|2|'+(22000+9999));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('who may process, and what is refused');
  try{
    for(const [who,sess] of [['Mustafa (a manager)',MANAGER],['a worker',WORKER]]){
      const x=mkApp({session:sess});
      await go(x,'fortnightly','');
      s.ok(who+': refused, nothing written, nothing asked',x.db.log.commits===0&&x.app.state.confirms.length===0&&/Only Afnan or Ammar/.test(lastToast(x)));
    }
    const o2=mkApp({session:OWNER2});
    await go(o2,'fortnightly','');
    s.ok('the other owner may',o2.db.log.txCommits===1);

    // everything paid: locked
    const x=mkApp({runs:[run('fortnightly_2026-12-01')],slips:[slip('fortnightly_2026-12-01','e2',{status:'paid'})]});
    await go(x,'fortnightly','');
    s.ok('a period whose payslips are all paid is locked: refused, nothing written',x.db.log.commits===0&&/already paid and locked/.test(lastToast(x)));

    // paid on another device while this page still shows the run as processed: the transaction's own read refuses
    const st=mkApp({runs:[run('fortnightly_2026-12-01')]});
    st.db.put('payroll_runs/fortnightly_2026-12-01',Object.assign(st.db.get('payroll_runs/fortnightly_2026-12-01'),{status:'paid'}));
    const stBefore=st.db.dump();
    await go(st,'fortnightly','');
    s.ok('a run found paid inside the transaction is refused, with nothing written',st.db.dump()===stBefore&&/marked paid while you were looking/.test(lastToast(st)));

    // the paid payslips cannot be read fresh: processing stops rather than guess
    const oc=mkApp();oc.db.fail.fromCache=true;
    await go(oc,'fortnightly','');
    s.ok('an offline (cached) answer for the paid payslips is refused: nothing written, nobody asked to confirm',oc.db.log.commits===0&&oc.app.state.confirms.length===0&&/couldn't read the latest payslips/.test(lastToast(oc)));
    const fr=mkApp();fr.db.fail.getDocs=()=>new Error('unavailable');
    await go(fr,'fortnightly','');
    s.ok('a failed read of the paid payslips stops it the same way',fr.db.log.commits===0&&/Payroll error: unavailable/.test(lastToast(fr))&&fr.app.state.confirms.length===0);

    // cancelled confirm
    const c=mkApp();
    c.app.ctx.confirm=m=>{c.app.state.confirms.push(m);return false;};
    await go(c,'fortnightly','');
    s.ok('answering No in the confirm writes nothing',c.db.log.commits===0&&c.app.state.confirms.length===1);

    // a future period can never be the selection
    const f=mkApp();
    sel(f,'fortnightly','2026-12-20');
    s.eq('a future key falls back to the current period',f.F._payCurrentPeriod().periodStart,'2026-12-01');
    sel(f,'weekly','2027-03-01');
    s.eq('...for every cycle',f.F._payCurrentPeriod().periodStart,'2026-12-07');
    f.app.run('_payCurrentPeriod=()=>_payPeriodOf("fortnightly","2027-01-05")');
    await go(f,'fortnightly','');
    s.ok('and if one still reached the handler it is refused, nothing written',f.db.log.commits===0&&/hasn't started yet/.test(lastToast(f)));

    // nobody on the cycle
    const n=mkApp({employees:EMPS().filter(e=>e._id==='e1')});
    await go(n,'weekly','');
    s.ok('no employee on the cycle: nothing to process, nothing written',n.db.log.commits===0&&/Nothing to process for 7–13 Dec 2026/.test(lastToast(n)));

    // too many for one transaction
    const many=[];for(let i=0;i<460;i++)many.push(EMP('m'+i,'Employee M'+i,{payCycle:'weekly'}));
    const big=mkApp({employees:many});
    await go(big,'weekly','');
    s.ok('460 payslips do not fit one transaction: refused with the limit named, nothing written',big.db.log.commits===0&&/Too many payslips for one run \(460; the limit is 450\)/.test(lastToast(big)));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 6b. REVIEW ROUND: WHAT A RE-PROCESS THROWS AWAY, AN EMPTY EMPLOYEE LIST, A FAILED DAY ═════════════════════════
  s.section('re-processing says what it throws away: edited drafts are RESET, drafts of people who left the run are DELETED (review M1)');
  try{
    const mk=()=>mkApp({employees:EMPS().map(e=>e._id==='e2'?Object.assign(e,{loanBalance:8000}):e)});
    const x=mk();
    await go(x,'fortnightly','');
    s.ok('the FIRST processing has nothing to reset or delete, so says nothing about it',!/RESET|DELETED/.test(x.app.state.confirms[0]));
    const SID='fortnightly_2026-12-01_e2';
    s.eq('Employee B\'s payslip starts as a variable-loan draft',[x.db.get('payslips/'+SID).loanVariable,x.db.get('payslips/'+SID).loanDeduction].join(),'true,0');
    await go(x,'fortnightly','');
    s.ok('a plain re-process of unedited drafts says nothing about edits either',/^Re-process payroll/.test(x.app.state.confirms[0])&&!/RESET|DELETED/.test(x.app.state.confirms[0]),x.app.state.confirms[0]);
    // the owner types the installment on the payslip (an edit with a reason)
    x.w('editPayslip')(SID);
    x.app.el('ps-loan').value='2000';x.app.el('ps-reason').value='installment typed';
    await x.w('savePayslipEdit')(SID);
    s.eq('(setup) the typed installment is on the payslip, with its history',[x.db.get('payslips/'+SID).loanDeduction,x.db.get('payslips/'+SID).loanVariable,x.db.get('payslips/'+SID).manualAdjustments.length].join(),'2000,false,1');
    await go(x,'fortnightly','');
    const c=x.app.state.confirms[0];
    s.ok('the confirm counts the edited payslip and names it, and says what is lost',/1 edited payslip will be RESET to the calculated figures — a typed loan installment, an override and its history are lost: Employee B\./.test(c),c);
    s.eq('...it really is reset (kept as designed: re-processing recalculates): installment gone, flag back, history gone',[x.db.get('payslips/'+SID).loanDeduction,x.db.get('payslips/'+SID).loanVariable,x.db.get('payslips/'+SID).manualAdjustments.length].join(),'0,true,0');
    s.ok('after the reset the next re-process is quiet again',(await go(x,'fortnightly',''),!/RESET/.test(x.app.state.confirms[0])));

    // several edited ones: counted, the names listed (long lists are cut)
    const many=[];for(let i=0;i<10;i++)many.push(EMP('w'+i,'Employee W'+i,{payCycle:'weekly'}));
    const y=mkApp({employees:many});
    await go(y,'weekly','');
    y.F.allPayslips.forEach(sl=>{sl.manualAdjustments=[{by:'Owner One',at:1,reason:'r',changes:{}}];});
    await go(y,'weekly','');
    s.ok('ten edited drafts: counted as 10, eight names then "and 2 more"',/10 edited payslips will be RESET/.test(y.app.state.confirms[0])&&/and 2 more\./.test(y.app.state.confirms[0]),y.app.state.confirms[0]);
    // a note on a draft counts as work too
    const nt=mkApp();await go(nt,'fortnightly','');
    nt.F.allPayslips.find(q=>q.employeeId==='e4').notes='check with the manager';
    await go(nt,'fortnightly','');
    s.ok('a draft with a note counts as edited',/1 edited payslip will be RESET.*Employee D\./.test(nt.app.state.confirms[0]),nt.app.state.confirms[0]);
    // a PAID edited slip is kept, so it is not in the reset list
    const pe=mkApp();await go(pe,'fortnightly','');
    const pSlip=pe.F.allPayslips.find(q=>q.employeeId==='e4');pSlip.status='paid';pSlip.manualAdjustments=[{by:'Owner One',at:1,reason:'r',changes:{}}];
    pe.db.put('payslips/'+pSlip._id,Object.assign(pe.db.get('payslips/'+pSlip._id),{status:'paid',manualAdjustments:pSlip.manualAdjustments}));
    await go(pe,'fortnightly','');
    s.ok('a PAID payslip is kept as it is and is never in the reset list',!/RESET/.test(pe.app.state.confirms[0])&&/1 payslip already paid will be kept/.test(pe.app.state.confirms[0]),pe.app.state.confirms[0]);

    // somebody who is no longer in the run: their DRAFT is deleted, and the confirm says so
    const z=mkApp();await go(z,'fortnightly','');
    z.F.allEmployees.find(e=>e._id==='e4').status='inactive';
    await go(z,'fortnightly','');
    s.ok('an employee gone inactive: their draft will be DELETED, named',/1 draft payslip will be DELETED because the employee is no longer in this run \(inactive, on another cycle, or already paid for these days\): Employee D\./.test(z.app.state.confirms[0]),z.app.state.confirms[0]);
    s.ok('...and it is deleted',!z.db.get('payslips/fortnightly_2026-12-01_e4')&&!!z.db.get('payslips/fortnightly_2026-12-01_e2'));
    // ...but a PAID payslip of an employee who left is kept, so it is not counted as deleted
    const q=mkApp();await go(q,'fortnightly','');
    q.db.put('payslips/fortnightly_2026-12-01_e4',Object.assign(q.db.get('payslips/fortnightly_2026-12-01_e4'),{status:'paid'}));q.F.allPayslips.find(r=>r.employeeId==='e4').status='paid';
    q.F.allEmployees.find(e=>e._id==='e4').status='inactive';
    await go(q,'fortnightly','');
    s.ok('a PAID draft of someone who left is kept and not counted as deleted',!/DELETED/.test(q.app.state.confirms[0])&&!!q.db.get('payslips/fortnightly_2026-12-01_e4'),q.app.state.confirms[0]);
    // the confirm helper is the plan the write uses: what it counts is what the transaction deleted
    const w=mkApp();await go(w,'fortnightly','');
    w.F.allEmployees.find(e=>e._id==='e4').status='inactive';w.F.allEmployees.find(e=>e._id==='e2').payCycle='weekly';
    await go(w,'fortnightly','');
    s.ok('two drafts left the run: the count is 2 and the transaction deleted exactly those',/2 draft payslips will be DELETED/.test(w.app.state.confirms[0])&&pathsOf(w).filter(p=>/^payslips\/fortnightly/.test(p)).length===0,pathsOf(w).join());
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('processing refuses while the employee list has not loaded: nothing is deleted (review M2)');
  try{
    const mk=()=>mkApp({runs:[run('fortnightly_2026-12-01',{totalEmployees:2})],slips:[slip('fortnightly_2026-12-01','e2',{loanDeduction:2000,manualAdjustments:[{by:'Owner One',at:1,reason:'r',changes:{}}]}),slip('fortnightly_2026-12-01','e4')]});
    const a=mk();a.F.allEmployees.length=0;       // the employee read failed: an empty list, and the page rendered anyway
    const before=a.db.dump();
    await go(a,'fortnightly','');
    s.ok('an EMPTY employee list: refused, nothing written, nothing asked, the drafts are still there',a.db.dump()===before&&a.db.log.commits===0&&a.app.state.confirms.length===0&&/The employee list did not load — nothing was changed/.test(lastToast(a)),lastToast(a));
    s.eq('...both payslips and the run are as they were',[!!a.db.get('payslips/fortnightly_2026-12-01_e2'),!!a.db.get('payslips/fortnightly_2026-12-01_e4'),a.db.get('payroll_runs/fortnightly_2026-12-01').totalEmployees].join(),'true,true,2');
    const b=mk();b.app.run('hrmDataLoaded=false');
    const bb=b.db.dump();
    await go(b,'fortnightly','');
    s.ok('the employee load flag still false: refused too',b.db.dump()===bb&&b.db.log.commits===0&&b.app.state.confirms.length===0&&/did not load/.test(lastToast(b)),lastToast(b));
    const c=mk();
    await go(c,'fortnightly','');
    s.ok('with the list loaded the same re-process goes ahead',c.db.log.txCommits===1&&c.app.state.confirms.length===1);
    // an owner with a loaded list but nobody eligible still gets the plain "Nothing to process" or the delete warning, not the new refusal
    const d=mk();d.F.allEmployees.forEach(e=>{e.status='inactive';});
    await go(d,'fortnightly','');
    s.ok('everybody really inactive is NOT the unloaded case: the confirm says the 2 drafts will be deleted',/2 draft payslips will be DELETED/.test(d.app.state.confirms[0])&&!/did not load/.test(lastToast(d)),d.app.state.confirms[0]);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('a day whose attendance could not be read is warned about before processing, never hidden or cached (review M3)');
  try{
    const x=mkApp({failDays:['2026-12-03','2026-12-04']});
    await go(x,'fortnightly','');
    const c=x.app.state.confirms[0];
    s.ok('the process confirm names the days that could not be read, and says everyone is charged absent',/2 days could not be read: 3 Dec, 4 Dec — attendance for those days is missing, so everyone is charged absent for the working days among them\./.test(c),c);
    s.ok('...Dec 3 is not ALSO listed as a day nobody punched (it failed), Dec 2 still is',/1 working day in this period has no attendance for anyone: 2 Dec\./.test(c)&&!/for anyone: 2 Dec, 3 Dec/.test(c),c);
    const calc=await x.F._computePayrollForPeriod(P('fortnightly','2026-12-05'));
    s.eq('the period result carries them',J(calc.failedDays),J(['2026-12-03','2026-12-04']));
    const pg=mkApp({failDays:['2026-12-03','2026-12-04']});   // the page's PREVIEW (a run not yet processed) is where the warnings are
    sel(pg,'fortnightly','');pg.app.ctx.currentPage='hrm-payroll';pg.F.renderPayrollPage();await pg.F._payrollAfterRender();
    s.ok('the page warnings block says it too',/2 days could not be read: 3 Dec, 4 Dec/.test(pg.app.el('payroll-warnings').innerHTML)&&/Check before paying/.test(pg.app.el('payroll-warnings').innerHTML),pg.app.el('payroll-warnings').innerHTML);
    // a monthly run reads through the monthly function and shows the same warning
    const m=mkApp({failDays:['2026-12-03']});
    await go(m,'monthly','');
    s.ok('a MONTHLY run is warned about a failed day too',/1 day could not be read: 3 Dec/.test(m.app.state.confirms[0]),m.app.state.confirms[0]);
    // today's failed read is listed as well
    const t=mkApp({failDays:['2026-12-10']});
    await go(t,'fortnightly','');
    s.ok('a failed read of TODAY is listed',/1 day could not be read: 10 Dec/.test(t.app.state.confirms[0]),t.app.state.confirms[0]);
    // nothing failed: no such line
    const ok=mkApp();await go(ok,'fortnightly','');
    s.ok('no failed day, no such line',!/could not be read/.test(ok.app.state.confirms[0]));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('all or nothing: a failed or refused transaction leaves the store exactly as it was');
  try{
    const x=mkApp();
    const before=x.db.dump();
    x.db.fail.commit=()=>new Error('boom');
    await go(x,'fortnightly','');
    s.eq('a failed commit writes nothing',x.db.dump(),before);
    s.ok('...and says so',/Payroll error: boom/.test(lastToast(x)));
    s.eq('...memory is unchanged',x.app.run('allPayrollRuns.length+":"+allPayslips.length'),'0:0');
    x.db.fail.commit=null;
    await go(x,'fortnightly','');
    s.ok('the busy flag was released: the next press works',x.db.log.txCommits===1);

    // the rules: payroll_runs is owners-only, so a manager's write is refused and the slips go with it
    const y=mkApp({session:MANAGER});
    const p=y.F._payPeriodOf('fortnightly','2026-12-05');
    const calc=await y.F._computePayrollForPeriod(p);
    const b2=y.db.dump();
    let err=null;try{await y.F._payWriteRun(p,calc,null,[]);}catch(e){err=e;}
    s.ok('Mustafa cannot write the run (the rules refuse it)',!!err&&/permissions/.test(err.message));
    s.eq('...and the refusal rolled the slips back with it',y.db.dump(),b2);

    // two presses at once write once
    const d=mkApp();
    sel(d,'fortnightly','');
    await Promise.all([d.w('processPayroll')(),d.w('processPayroll')()]);
    s.eq('a double press processes once',[d.db.log.txCommits,d.app.state.confirms.length].join(','),'1,1');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 7. THE PAGE ═════════════════════════
  const optsOf=(html,id)=>{const m=new RegExp('<select id="'+id+'"[^>]*>([\\s\\S]*?)</select>').exec(html);return m?(m[1].match(/<option [^>]*>[^<]*<\/option>/g)||[]):[];};
  const optVal=o=>/value="([^"]*)"/.exec(o)[1],optTxt=o=>o.replace(/<[^>]+>/g,''),optSel=o=>/ selected/.test(o);
  s.section('the page: cycle and period selectors, the selection survives a re-render');
  try{
    const x=mkApp();
    let h=x.F.renderPayrollPage();
    const cyc=optsOf(h,'payroll-cycle');
    s.eq('cycle choices: Monthly, 15 days, Weekly',cyc.map(optTxt).join('|'),'Monthly|15 days|Weekly');
    s.eq('Monthly is the default',cyc.filter(optSel).map(optTxt).join(),'Monthly');
    let per_=optsOf(h,'payroll-month');
    s.eq('monthly: 12 months, December 2026 first and selected, as before',[per_.length,optTxt(per_[0]),optSel(per_[0])].join('|'),'12|December 2026|true');
    s.eq('...the option values are period starts',per_.slice(0,2).map(optVal).join(),'2026-12-01,2026-11-01');
    s.ok('Phase B: the Period sheet is read-only - no "Process Month" button, the new subtitle "Pay each person for their period"',!h.includes('>Process Month<')&&!h.includes('window.processPayroll')&&h.includes('Pay each person for their period')&&!h.includes('Process and manage'));
    s.ok('both selects are named for assistive tech',h.includes('aria-label="Pay cycle"')&&h.includes('aria-label="Pay period"'));
    s.ok('the warnings block and the table are there',h.includes('id="payroll-warnings"')&&h.includes('id="payroll-tbody"'));

    x.w('payrollSetCycle')('fortnightly');
    h=x.F.renderPayrollPage();
    per_=optsOf(h,'payroll-month');
    s.eq('15 days: 24 periods, 1–15 Dec 2026 selected',[per_.length,optTxt(per_[0]),optSel(per_[0])].join('|'),'24|1–15 Dec 2026|true');
    s.ok('no Process button on a 15-day period either; the subtitle says what "Basic" is',!h.includes('>Process Period<')&&h.includes('Pay each person for their period')&&h.includes('half of the monthly basic'));
    x.w('payrollSetPeriod')('2026-11-16');
    s.eq('picking an earlier half keeps it, and the cycle',x.app.run('_payrollCycle+":"+_payrollPeriodKey'),'fortnightly:2026-11-16');
    h=x.F.renderPayrollPage();
    s.eq('...the page shows it selected after the re-render',optsOf(h,'payroll-month').filter(optSel).map(optTxt).join(),'16–30 Nov 2026');
    s.eq('...and a second render shows the same',optsOf(x.F.renderPayrollPage(),'payroll-month').filter(optSel).map(optTxt).join(),'16–30 Nov 2026');
    x.w('payrollSetCycle')('weekly');
    h=x.F.renderPayrollPage();
    s.eq('switching cycle starts at the current period of the new cycle: 26 weeks, 7–13 Dec 2026',[optsOf(h,'payroll-month').length,optsOf(h,'payroll-month').filter(optSel).map(optTxt).join()].join('|'),'26|7–13 Dec 2026');
    s.ok('weekly: no Process button',!h.includes('>Process Week<')&&h.includes('Pay each person for their period'));
    x.w('payrollSetMonth')('2026-10');
    s.eq('the old month setter still works: monthly, October',x.app.run('_payrollCycle+":"+_payrollPeriodKey'),'monthly:2026-10-01');
    s.eq('an unlisted period (older than the list) is still shown selected',optsOf(x.F.renderPayrollPage(),'payroll-month').filter(optSel).map(optTxt).join(),'October 2026');
    x.app.run('_payrollCycle="fortnightly";_payrollPeriodKey="2024-03-20"');
    const old=optsOf(x.F.renderPayrollPage(),'payroll-month');
    s.eq('a period far outside the list is added to it (25 options) and selected, in order',[old.length,old.filter(optSel).map(optTxt).join(),optTxt(old[old.length-1])].join('|'),'25|16–31 Mar 2024|16–31 Mar 2024');
    const mgr=mkApp({session:MANAGER}).F.renderPayrollPage();
    s.ok('Phase B: nobody sees a Process button; the owner has the Export row, a manager (view only) does not',!x.F.renderPayrollPage().includes('window.processPayroll')&&x.F.renderPayrollPage().includes('window.exportPayrollPDF')&&!mgr.includes('window.processPayroll')&&!mgr.includes('window.exportPayrollPDF')&&mgr.includes('id="payroll-cycle"'));
    s.ok('a worker gets the restricted page',/restricted/.test(mkApp({session:WORKER}).F.renderPayrollPage()));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the page: buttons follow the DERIVED status of the selected run');
  try{
    const st=h=>/text-transform:uppercase;letter-spacing:\.05em">([^<]+)<\/span>/.exec(h)[1];
    const mk=(slips)=>{const x=mkApp({runs:[run('fortnightly_2026-12-01')],slips});sel(x,'fortnightly','');return x;};
    const none=mkApp();sel(none,'fortnightly','');
    let h=none.F.renderPayrollPage();
    s.ok('no run: Draft, no Process button, no Mark-as-paid',st(h)==='Draft'&&!h.includes('>Process Period<')&&!h.includes('window.processPayroll')&&!h.includes('window.markAllPaid'));
    const proc=mk([slip('fortnightly_2026-12-01','e2'),slip('fortnightly_2026-12-01','e4')]);
    h=proc.F.renderPayrollPage();
    s.ok('processed: the status still reads Processed, and there is no Re-process / Mark Period as Paid button any more',st(h)==='Processed'&&!h.includes('>Re-process Period<')&&!h.includes('>Mark Period as Paid<')&&!h.includes('window.markAllPaid'));
    const part=mk([slip('fortnightly_2026-12-01','e2',{status:'paid'}),slip('fortnightly_2026-12-01','e4')]);
    h=part.F.renderPayrollPage();
    s.ok('one slip paid: "Partly paid" (derived; the stored run status says processed), and no Re-process / Mark Period as Paid button',st(h)==='Partly paid'&&!h.includes('>Re-process Period<')&&!h.includes('>Mark Period as Paid<'));
    const all=mk([slip('fortnightly_2026-12-01','e2',{status:'paid',paidAt:1700000000000}),slip('fortnightly_2026-12-01','e4',{status:'paid'})]);
    h=all.F.renderPayrollPage();
    s.ok('every slip paid: Paid, locked, no Process, no Mark-as-paid — although the stored run still says processed',st(h)==='Paid'&&h.includes('Locked')&&!h.includes('window.processPayroll')&&!h.includes('window.markAllPaid'));
    const legacy=mkApp({runs:[{_id:'LR',id:'LR',month:'2026-12',status:'paid',paidAt:1700000000000,processedBy:'Owner One',processedAt:1}]});
    sel(legacy,'monthly','');
    h=legacy.F.renderPayrollPage();
    s.ok('an old run stored as paid (and no slips loaded) is still shown paid and locked',st(h)==='Paid'&&h.includes('Locked')&&!h.includes('window.processPayroll'));
    const mon=mkApp({runs:[{_id:'LR',id:'LR',month:'2026-12',status:'processed',processedBy:'Owner One',processedAt:1}]});
    sel(mon,'monthly','');
    h=mon.F.renderPayrollPage();
    s.ok('a legacy monthly run has no Re-process Month / Mark Month as Paid button either',!h.includes('>Re-process Month<')&&!h.includes('>Mark Month as Paid<'));
    const other=mkApp({runs:[{_id:'LR',id:'LR',month:'2026-12',status:'processed',processedBy:'Owner One',processedAt:1}]});
    sel(other,'weekly','');
    s.ok('...and that month-run is not mistaken for the weekly run (the weekly page is Draft, not Processed)',st(other.F.renderPayrollPage())==='Draft'&&!other.F.renderPayrollPage().includes('>Process Week<'));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the page: preview rows, saved rows and the warnings block');
  try{
    const x=mkApp();
    sel(x,'fortnightly','');
    x.app.ctx.currentPage='hrm-payroll';
    x.F.renderPayrollPage();
    await x.F._payrollAfterRender();
    const body=x.app.el('payroll-tbody').innerHTML,w=x.app.el('payroll-warnings').innerHTML;
    s.ok('preview: the 15-day employees only',/Employee B/.test(body)&&/Employee D/.test(body)&&!/Employee A|Employee C|Employee E|Employee F/.test(body));
    s.ok('the warnings block lists the days nobody punched and the unfinished period',/no attendance for anyone: 2 Dec, 3 Dec/.test(w)&&/isn(?:'|&#39;)t over yet/.test(w)&&/Check before paying/.test(w));
    s.eq('the summary count',x.app.el('pr-sum-count').textContent,2);
    s.eq('the summary gross is the sum of the period pay after absence',x.app.el('pr-sum-gross').textContent,'PKR 22,000');
    s.eq('_payrollComputed keeps the period for the exports',[x.F._payrollComputed.monthKey,x.F._payrollComputed.period.periodStart,x.F._payrollComputed.cycle,x.F._payrollComputed.rows.length].join(','),'2026-12,2026-12-01,fortnightly,2');
    s.ok('the footer shows the totals',/TOTAL/.test(x.app.el('payroll-tfoot').innerHTML));
    s.ok('a preview row has no payslip id',/openPayslip\('',/.test(body));

    await go(x,'fortnightly','');
    x.F.allPayslips.find(q=>q.employeeId==='e4').status='paid';
    x.F.renderPayrollPage();
    await x.F._payrollAfterRender();
    const saved=x.app.el('payroll-tbody').innerHTML;
    s.ok('saved: the rows come from the payslips, with their ids, and the paid one says PAID',/openPayslip\('fortnightly_2026-12-01_e2'/.test(saved)&&/PAID/.test(saved));
    s.ok('saved and unpaid: the unfinished-period note stays, the preview-only no-attendance note does not',/isn(?:'|&#39;)t over yet/.test(x.app.el('payroll-warnings').innerHTML)&&!/no attendance for anyone/.test(x.app.el('payroll-warnings').innerHTML));

    // skipped by an overlap shows up in the preview too
    const y=mkApp({slips:[{_id:'LS2',id:'LS2',month:'2026-12',employeeId:'e2',employeeName:'Employee B',status:'paid'}]});
    sel(y,'fortnightly','');y.app.ctx.currentPage='hrm-payroll';
    y.F.renderPayrollPage();await y.F._payrollAfterRender();
    s.ok('the preview leaves a paid-elsewhere employee out and says who and why',!/Employee B/.test(y.app.el('payroll-tbody').innerHTML.replace(/<[^>]+>/g,'').replace(/Skipped.*/,''))&&/Skipped — already paid for an overlapping period: Employee B \(December 2026\)/.test(y.app.el('payroll-warnings').innerHTML));

    // nobody on the cycle
    const z=mkApp({employees:EMPS().filter(e=>e._id==='e1')});
    sel(z,'weekly','');z.app.ctx.currentPage='hrm-payroll';z.F.renderPayrollPage();await z.F._payrollAfterRender();
    s.ok('an empty cycle says so instead of showing an empty table',/No active employees are on the weekly cycle/.test(z.app.el('payroll-tbody').innerHTML));

    // a run with no payslips is not "no employees"
    const nr=mkApp({runs:[run('fortnightly_2026-12-01')]});
    sel(nr,'fortnightly','');nr.app.ctx.currentPage='hrm-payroll';nr.F.renderPayrollPage();await nr.F._payrollAfterRender();
    s.ok('a saved run with no payslips says so, not that nobody is on the cycle',/This run has no payslips/.test(nr.app.el('payroll-tbody').innerHTML));

    // a late answer for an old selection must not overwrite the new one
    const r=mkApp();r.app.ctx.currentPage='hrm-payroll';
    sel(r,'monthly','');r.F.renderPayrollPage();
    const p1=r.F._payrollAfterRender();
    sel(r,'weekly','');r.F.renderPayrollPage();
    const p2=r.F._payrollAfterRender();
    await p2;await p1;
    s.ok('the page shows the LAST selection (weekly: Employee C), not the slow earlier one',/Employee C/.test(r.app.el('payroll-tbody').innerHTML)&&!/Employee A/.test(r.app.el('payroll-tbody').innerHTML));

    // a variable installment is flagged in the row
    const v=mkApp({employees:EMPS().map(e=>e._id==='e2'?Object.assign(e,{loanBalance:8000,loanMonthlyDeduction:0}):e)});
    sel(v,'fortnightly','');v.app.ctx.currentPage='hrm-payroll';v.F.renderPayrollPage();await v.F._payrollAfterRender();
    s.ok('a loan with no installment shows "variable" in its row',/variable/.test(v.app.el('payroll-tbody').innerHTML));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 8. THE EMPLOYEE FORM ═════════════════════════
  s.section('payCycle on the employee form, the save and the profile');
  try{
    const x=mkApp();
    x.w('hrmEditEmployee')('e2');
    let h=x.app.bodyHtml('hrm-modal-back');
    const sel_=/<select id="ef-paycycle">([\s\S]*?)<\/select>/.exec(h);
    s.ok('the form has a Pay Cycle select with the three labels',!!sel_&&/>Monthly<.*>15 days<.*>Weekly</.test(sel_[1].replace(/\n/g,'')));
    s.ok('Employee B (15 days) opens on 15 days',/<option value="fortnightly" selected>15 days/.test(sel_[1]));
    x.w('hrmEditEmployee')('e1');
    h=x.app.bodyHtml('hrm-modal-back');
    s.ok('an employee with no field at all opens as Monthly',/<option value="monthly" selected>Monthly/.test(/<select id="ef-paycycle">([\s\S]*?)<\/select>/.exec(h)[1]));
    x.w('hrmEditEmployee')('e6');
    s.ok('an unknown value opens as Monthly too',/<option value="monthly" selected>Monthly/.test(/<select id="ef-paycycle">([\s\S]*?)<\/select>/.exec(x.app.bodyHtml('hrm-modal-back'))[1]));
    x.w('hrmAddEmployee')();
    s.ok('a new employee form defaults to Monthly',/<option value="monthly" selected>Monthly/.test(/<select id="ef-paycycle">([\s\S]*?)<\/select>/.exec(x.app.bodyHtml('hrm-modal-back'))[1]));
    s.ok('the salary label says it is the monthly figure',/Basic Salary <span[^>]*>\(monthly\)/.test(x.app.bodyHtml('hrm-modal-back')));

    const fill=(e,cycle)=>{const v={'ef-name':e.name,'ef-username':e.username,'ef-designation':'T','ef-department':'Ops','ef-paygrade':'P1','ef-salary':String(e.basicSalary),'ef-join':'','ef-k40':e.k40UserId||'','ef-shift-start':'','ef-shift-end':'','ef-phone':'','ef-cnic':'','ef-bank':'','ef-status':'active','ef-adv':'0','ef-loan':'0','ef-loanmd':'0','ef-purch':'0','ef-address':'','ef-notes':'','ef-paycycle':cycle};Object.keys(v).forEach(k=>{x.app.el(k).value=v[k];});};
    const e1=x.F.allEmployees.find(e=>e._id==='e1');
    fill(e1,'weekly');
    await x.w('hrmSaveEmployee')('e1');
    s.eq('editing: the new cycle is written to the employee document',x.db.get('employees/e1').payCycle,'weekly');
    s.eq('...and to the page state',x.F.allEmployees.find(e=>e._id==='e1').payCycle,'weekly');
    fill(e1,'fortnightly');
    await x.w('hrmSaveEmployee')('e1');
    s.eq('editing again changes it again',x.db.get('employees/e1').payCycle,'fortnightly');
    fill(e1,'');
    await x.w('hrmSaveEmployee')('e1');
    s.eq('a blank or unknown value is saved as monthly, never as junk',x.db.get('employees/e1').payCycle,'monthly');
    fill(e1,'fortnight');
    await x.w('hrmSaveEmployee')('e1');
    s.eq('...also a near-miss spelling',x.db.get('employees/e1').payCycle,'monthly');
    const created={name:'Employee N',username:'n1',basicSalary:12000,k40UserId:''};
    fill(created,'fortnightly');
    await x.w('hrmSaveEmployee')('');
    const newId=x.db.ids('employees').find(i=>/^auto/.test(i));
    s.eq('a new employee is created with the chosen cycle',x.db.get('employees/'+newId).payCycle,'fortnightly');
    s.ok('...and the payroll then sees them on that cycle',x.F._payCycleOf(x.F.allEmployees.find(e=>e._id===newId))==='fortnightly');
    s.eq('an edit that does not touch the cycle leaves the stored one alone (the other employees are unchanged)',x.db.get('employees/e2').payCycle,'fortnightly');

    x.w('hrmViewEmployee')('e2');
    s.ok('the profile shows the cycle',/Pay Cycle<\/span><span class="v">15 days</.test(x.app.bodyHtml('hrm-modal-back')));
    x.w('hrmViewEmployee')('e3');
    s.ok('weekly',/Pay Cycle<\/span><span class="v">Weekly</.test(x.app.bodyHtml('hrm-modal-back')));
    x.w('hrmViewEmployee')('e6');
    s.ok('an unknown value reads Monthly',/Pay Cycle<\/span><span class="v">Monthly</.test(x.app.bodyHtml('hrm-modal-back')));

    // a form that has no cycle select (an older cached page): an edit leaves the stored cycle alone, a new employee is monthly
    const nd=mkApp();
    const realGet=nd.app.ctx.document.getElementById.bind(nd.app.ctx.document);
    nd.app.ctx.document.getElementById=id=>id==='ef-paycycle'?null:realGet(id);
    const setN=(name,un)=>{[['ef-name',name],['ef-username',un],['ef-salary','1000'],['ef-paygrade','P1'],['ef-status','active']].forEach(([k,v])=>{realGet(k).value=v;});};
    setN('Employee B','e2');
    await nd.w('hrmSaveEmployee')('e2');
    s.eq('an edit whose form has no cycle field does not touch the stored cycle',nd.db.get('employees/e2').payCycle,'fortnightly');
    setN('Employee Q','q1');
    await nd.w('hrmSaveEmployee')('');
    s.eq('a new employee saved without the field is stored as monthly',nd.db.get('employees/'+nd.db.ids('employees').find(i=>/^auto/.test(i))).payCycle,'monthly');

    // a worker cannot save
    const wk=mkApp({session:WORKER});
    wk.app.el('ef-name').value='X';wk.app.el('ef-username').value='x';wk.app.el('ef-paycycle').value='weekly';
    await wk.w('hrmSaveEmployee')('e1');
    s.ok('a worker\'s save is refused and writes nothing',wk.db.log.plain.length===0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 9. THE OLD HANDLERS, ADAPTED ═════════════════════════
  s.section('the payslip pages and mark-paid work on the new documents (the mark-paid logic itself is in tests/hrm-payroll-pay.test.js)');
  try{
    const x=mkApp();
    await go(x,'fortnightly','');
    x.app.ctx.currentPage='hrm-payroll';
    x.F.allEmployees.find(e=>e._id==='e2').advanceBalance=5000;
    // a saved slip opens with its own period label
    x.w('openPayslip')('fortnightly_2026-12-01_e2','e2');
    s.ok('a saved 15-day payslip shows "1–15 Dec 2026"',/>1–15 Dec 2026</.test(x.app.bodyHtml('hrm-modal-back')));
    // the preview of a week opens with its own label
    sel(x,'weekly','');
    x.F.renderPayrollPage();await x.F._payrollAfterRender();
    x.w('openPayslip')('','e3');
    s.ok('the preview of a week shows "7–13 Dec 2026"',/>7–13 Dec 2026</.test(x.app.bodyHtml('hrm-modal-back'))&&/PREVIEW/.test(x.app.bodyHtml('hrm-modal-back')));
    // a legacy slip shows its month
    const lx=mkApp({runs:[{_id:'LR',id:'LR',month:'2026-11',status:'processed'}],slips:[{_id:'LS1',id:'LS1',payrollRunId:'LR',month:'2026-11',employeeId:'e1',employeeName:'Employee A',designation:'T',paygrade:'P1',basicSalary:26000,workingDays:26,status:'draft',netPayable:26000}]});
    lx.w('openPayslip')('LS1','e1');
    s.ok('a slip written before pay cycles shows its month, as before',/>November 2026</.test(lx.app.bodyHtml('hrm-modal-back')));

    // an edit recalculates from the MONTHLY figure for the day rate: a day is 1000 on every cycle
    sel(x,'fortnightly','');
    const sid='fortnightly_2026-12-01_e2';
    x.w('editPayslip')(sid);
    s.ok('the edit form names the period',/1–15 Dec 2026 · Manual override/.test(x.app.bodyHtml('hrm-modal-back')));
    const set=(k,v)=>{x.app.el(k).value=String(v);};
    set('ps-present',5);set('ps-late',1);set('ps-absent',2);set('ps-adv',0);set('ps-loan',0);set('ps-other',0);set('ps-bonus',0);set('ps-reason','test');
    await x.w('savePayslipEdit')(sid);
    const e=x.db.get('payslips/'+sid);
    s.eq('2 absent days = 2000 (1000 a day) off the 13000 period pay -> gross 11000',[e.absentDeduction,e.grossSalary,e.netPayable].join(','),'2000,11000,11000');
    const r=x.db.get('payroll_runs/fortnightly_2026-12-01');
    s.eq('the run totals were recomputed from THIS run\'s slips',r.totalGrossSalary,11000+13000);
    // a legacy monthly slip behaves exactly as before
    lx.app.ctx.currentPage='hrm-payroll';
    lx.w('editPayslip')('LS1');
    const lset=(k,v)=>{lx.app.el(k).value=String(v);};
    lset('ps-present',20);lset('ps-late',0);lset('ps-absent',3);lset('ps-adv',0);lset('ps-loan',0);lset('ps-other',0);lset('ps-bonus',0);lset('ps-reason','legacy');
    await lx.w('savePayslipEdit')('LS1');
    s.eq('a legacy slip (no monthlyBasic): 3 days x 1000 off 26000',lx.db.get('payslips/LS1').grossSalary,23000);

    // mark all: only the unpaid slips are applied, and for the SELECTED period
    const y=mkApp();
    await go(y,'fortnightly','');
    const sl=y.F.allPayslips;
    y.F.allEmployees.find(e=>e._id==='e2').advanceBalance=5000;
    // (step 2: paying now reads the employee from the DATABASE inside the transaction, so the balance has to be there too)
    y.db.put('employees/e2',Object.assign(y.db.get('employees/e2'),{advanceBalance:5000}));
    const b2=sl.find(q=>q.employeeId==='e2');b2.advanceDeduction=3000;b2.totalDeductions=3000;b2.netPayable=6000;
    y.db.put('payslips/'+b2._id,Object.assign(y.db.get('payslips/'+b2._id),{advanceDeduction:3000,totalDeductions:3000,netPayable:6000}));
    // Employee D was already paid on its own earlier (its balance moved then)
    const d4=sl.find(q=>q.employeeId==='e4');d4.status='paid';d4.advanceDeduction=700;
    y.db.put('payslips/'+d4._id,Object.assign(y.db.get('payslips/'+d4._id),{status:'paid',advanceDeduction:700}));
    y.F.allEmployees.find(e=>e._id==='e4').advanceBalance=1000;
    y.db.put('employees/e4',Object.assign(y.db.get('employees/e4'),{advanceBalance:1000}));
    y.app.state.confirms.length=0;
    await y.w('markAllPaid')();
    s.ok('the confirm names the period and counts only the unpaid slip',/Mark all 1 employees paid for 1–15 Dec 2026\?/.test(y.app.state.confirms[0]));
    s.eq('Employee B\'s balance dropped by the 3000 that was withheld',y.db.get('employees/e2')&&y.F.allEmployees.find(e=>e._id==='e2').advanceBalance,2000);
    s.eq('Employee D\'s balance was NOT reduced again by the slip that was already paid',y.F.allEmployees.find(e=>e._id==='e4').advanceBalance,1000);
    s.eq('...and in the database too',y.db.get('employees/e4').advanceBalance,1000);
    s.eq('the run is now paid (every payslip of it is paid, so the owner path writes it)',y.db.get('payroll_runs/fortnightly_2026-12-01').status,'paid');
    s.eq('a week with no run is refused by the same function (the word follows the cycle; changed in step 3 from "month")',await (async()=>{const q=mkApp();sel(q,'weekly','');await q.w('markAllPaid')();return lastToast(q);})(),'Nothing to export for 7–13 Dec 2026.');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s;
};
