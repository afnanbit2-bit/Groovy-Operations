/* Groovy Operations — payroll-core.js (Phase B, B1)
   The decisions of individual payroll, as PURE functions: who is payable, which periods are due and when they are paid,
   how far someone is paid through, which days attendance counts for, and what one payslip says. Plain classic script,
   NO import/export, no DOM, no database, no clock and no session: every input is an argument (the callers pass `today`).
   Everything here is prefixed `pcore` (top-level names are shared by every classic script).

   Loaded right AFTER js/hrm.js. It calls these hrm.js helpers at CALL time only (never while loading):
   _payPeriodOf, _payDayNum, _payAddDays, _payDocPeriod, _paySamePeriod, _payOverlap, _payProrate, _payCycleOf,
   _payRunId, _paySlipId, _computeOneRow.

   Days are 'YYYY-MM-DD' strings (compared as text), money is whole rupees, "today" is the Pakistan day the caller computed.
   Two periods that TOUCH (one ends on the 15th, the next starts on the 16th) never overlap: hrm.js's _payOverlap needs
   shared days, and the coverage code here merges touching ranges instead of treating them as a clash.

   Public API (the names and argument orders are fixed; other files code against them):
     pcorePolicy(policies)                         the six Phase B policy keys (+ workingDaysPerMonth), out-of-range -> default
     pcoreStartDay(emp,pol)                        first due period start for a person, or null
     pcorePayDay(period,pol)                       the day a period is paid
     pcoreAttendanceWindow(period,today,pol)       which days attendance counts for (treatment counted|ignored|partly)
     pcoreDueState(period,today,pol,paidSlips,empId)   paid|covered|blocked|due|upcoming (+ payDay, overdue)
     pcorePaidThrough(slips,startDay)              contiguous paid coverage from the start day
     pcorePersonPlan(emp,slips,today,pol)          every period of one person with its state
     pcoreStripCounts(emps,slipsByEmp,refDay,pol)  {n,m,refDay,paidIds,unpaidIds}: "N of M paid through <refDay>"
     pcorePrevMonthEnd(today)                      last day of the previous calendar month
     pcoreDueCount(emps,slipsByEmp,today,pol)      how many people have a due period
     pcorePayable(emp[,ctx])                       {ok,reason}  (Phase E: ctx.aliasConflicts = the cutting master names two people share)
     pcoreGradeFor(amount,paygrades)               the grade key whose band holds the amount, or ''
     pcoreComputeSlip(emp,att,pol,period,input,ctx)  the payslip document fields (see the function)
     pcoreValidatePaid(input,slip,today)           checks "paid on" and "handed over by"
     pcoreSeenOf(doc)                              the money figures an approval is judged on (PCORE_SEEN_KEYS; Phase C adds loanShort /
                                                   purchasesShort, Phase D purchaseItems / purchaseCredits / purchaseRefund, each only when the
                                                   document holds them: PCORE_SEEN_EXTRA, PCORE_SEEN_PUR)
     PCORE_LOAN_CALC_FIELDS, pcoreLoanIsLegacy(loan)
*/

// A loan is LEGACY unless it carries calculated-installment fields. Phase C will write these three; Phase B never does, so
// every loan that exists today is legacy. One list, so the day Phase C lands it is one edit. (Owner answer 5.)
const PCORE_LOAN_CALC_FIELDS=['calcInstallment','calcMonths','gradeAtApproval'];

/* Exact reading: a loan is legacy when NONE of PCORE_LOAN_CALC_FIELDS holds a value (null, undefined and '' count as
   "no value"). A loan with at least one calculated field is NOT legacy, even if the others are missing. The other half of the
   owner's rule ("created before Phase C went live") cannot be judged here (there is no go-live date in Phase B), and every loan
   written before Phase C has none of the fields anyway, so the field test alone is the rule. No loan at all: legacy. */
function pcoreLoanIsLegacy(loan){
  if(!loan||typeof loan!=='object')return true;
  return !PCORE_LOAN_CALC_FIELDS.some(f=>loan[f]!==undefined&&loan[f]!==null&&loan[f]!=='');
}

// ── small day helpers (own, so this file's date maths does not depend on any other helper's rounding) ─────────────────────
function _pcoreOk(k){return typeof k==='string'&&!isNaN(_payDayNum(k));}
function _pcorePad(n){return(n<10?'0':'')+n;}
function _pcoreKey(y,m,d){return y+'-'+_pcorePad(m)+'-'+_pcorePad(d);}
function _pcoreParts(k){return[Number(k.slice(0,4)),Number(k.slice(5,7)),Number(k.slice(8,10))];}
function _pcoreMonthLast(y,m){return new Date(Date.UTC(y,m,0)).getUTCDate();} // m is 1-12
function _pcoreDow(k){return new Date(_payDayNum(k)*86400000).getUTCDay();}   // 0 = Sunday
function _pcoreMax(a,b){return a>b?a:b;}

// A whole number in [min,max]; a number or a numeric string. Anything else (null, text, a fraction, out of range) = def.
function _pcoreIntIn(v,min,max,def){
  let n=v;
  if(typeof v==='string'&&/^\s*\d+\s*$/.test(v))n=Number(v);
  if(typeof n!=='number'||!isFinite(n)||Math.floor(n)!==n||n<min||n>max)return def;
  return n;
}

// ── policy ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const PCORE_POLICY_DEFAULTS={
  payrollStartDate:'2026-11-01',
  attendanceCountsFrom:'',
  payDayMonthly:5,
  payDayFortnightlyFirst:15,
  payDayFortnightlySecond:5,
  payDayWeeklyWeekday:2,
  workingDaysPerMonth:26
};
/* The Phase B keys of hrm_policies/main, each checked on its own; a missing, wrong-typed or out-of-range value becomes the
   default (payrollStartDate '2026-11-01'; attendanceCountsFrom '' = never; pay day of the NEXT month 1-28 for monthly and for
   the 16-end half; day 15-28 of the SAME month for the 1-15 half; weekday 0=Sun..6=Sat for weekly). workingDaysPerMonth rides
   along (a positive number, else 26 — what _computeOneRow already falls back to). Idempotent: pcorePolicy(pcorePolicy(x)) equals
   pcorePolicy(x), so a function may normalise whatever it is handed. */
function pcorePolicy(policies){
  const p=(policies&&typeof policies==='object')?policies:{};
  const D=PCORE_POLICY_DEFAULTS;
  const wd=typeof p.workingDaysPerMonth==='number'&&isFinite(p.workingDaysPerMonth)&&p.workingDaysPerMonth>0?p.workingDaysPerMonth:D.workingDaysPerMonth;
  return{
    payrollStartDate:_pcoreOk(p.payrollStartDate)?p.payrollStartDate:D.payrollStartDate,
    attendanceCountsFrom:_pcoreOk(p.attendanceCountsFrom)?p.attendanceCountsFrom:'',
    payDayMonthly:_pcoreIntIn(p.payDayMonthly,1,28,D.payDayMonthly),
    payDayFortnightlyFirst:_pcoreIntIn(p.payDayFortnightlyFirst,15,28,D.payDayFortnightlyFirst),
    payDayFortnightlySecond:_pcoreIntIn(p.payDayFortnightlySecond,1,28,D.payDayFortnightlySecond),
    payDayWeeklyWeekday:_pcoreIntIn(p.payDayWeeklyWeekday,0,6,D.payDayWeeklyWeekday),
    workingDaysPerMonth:wd
  };
}

// ── who can be paid ─────────────────────────────────────────────────────────────────────────────────────────────────────
/* {ok,reason}. Reasons, in the order they are judged: 'inactive' (status 'inactive'), 'off-payroll' (onPayroll false), then
   · a FIXED person: 'no-basic' (a fixed salary of 0 or less);
   · a PIECE person (Phase E, plan 3.1): 'piece-not-weekly' (piece pay is weekly, Monday to Sunday, only), 'no-alias' (no cutting master name on
     the profile: nothing can be matched to them), 'alias-conflict' (another person has the same cutting master name: nobody is paid for it until it
     is fixed; only judged when the caller hands over `ctx.aliasConflicts`, the conflict keys of ppieceAliasMap — an array, a Set or an object keyed by
     the name). A piece person needs no basic salary and no reference income to be paid (loans refuse 'no-basic' on their own).
   A stored document with no payType is 'fixed' and with no onPayroll is on payroll (nothing was migrated). */
function _pcorePieceKey(name){
  if(typeof ppieceKey==='function')return ppieceKey(name);
  return String(name==null?'':name).replace(/\s+/g,' ').trim().slice(0,40).trim().toLowerCase();
}
function _pcoreKeyIn(list,key){
  if(!list||!key)return false;
  if(Array.isArray(list))return list.indexOf(key)>=0;
  if(typeof Set!=='undefined'&&list instanceof Set)return list.has(key);
  return typeof list==='object'&&Object.prototype.hasOwnProperty.call(list,key);
}
function pcorePayable(emp,ctx){
  if(!emp||typeof emp!=='object')return{ok:false,reason:'inactive'};
  if(emp.status==='inactive')return{ok:false,reason:'inactive'};
  if(emp.onPayroll===false)return{ok:false,reason:'off-payroll'};
  if(emp.payType==='piece'){
    if(_payCycleOf(emp)!=='weekly')return{ok:false,reason:'piece-not-weekly'};
    const key=_pcorePieceKey(emp.cutMasterAlias);
    if(!key)return{ok:false,reason:'no-alias'};
    if(ctx&&_pcoreKeyIn(ctx.aliasConflicts,key))return{ok:false,reason:'alias-conflict'};
    return{ok:true,reason:''};
  }
  // Simple piece pay (pieces cut x price, typed at payslip time): any cycle, no basic salary, no cutting master name, no reference income
  if(emp.payType==='piecesimple')return{ok:true,reason:''};
  if(!(Number(emp.basicSalary)>0))return{ok:false,reason:'no-basic'};
  return{ok:true,reason:''};
}

/* The grade key whose salaryMin..salaryMax band holds the amount (rounded to a whole rupee first); '' for 0, a negative,
   a non-number, no paygrades, or an amount that falls between bands. Bands are tried lowest salaryMin first. The bands'
   own `active` flag is ignored (the shipped defaults carry active:false on all of them; it means "auto-increment on"). */
function pcoreGradeFor(amount,paygrades){
  const a=Math.round(Number(amount));
  if(!isFinite(a)||a<=0||!paygrades||typeof paygrades!=='object')return'';
  const keys=Object.keys(paygrades).filter(k=>{const g=paygrades[k];return g&&typeof g==='object'&&isFinite(Number(g.salaryMin))&&isFinite(Number(g.salaryMax));});
  keys.sort((x,y)=>Number(paygrades[x].salaryMin)-Number(paygrades[y].salaryMin));
  for(let i=0;i<keys.length;i++){
    const g=paygrades[keys[i]];
    if(a>=Number(g.salaryMin)&&a<=Number(g.salaryMax))return keys[i];
  }
  return'';
}

// ── start day and pay day ───────────────────────────────────────────────────────────────────────────────────────────────
/* The start of the first period a person is paid for. `from` = the later of their join date and payrollStartDate (a join date
   that is not a real day, or that the caller marked provisional (`emp.provisional === true`: hrm.js's _isProvisionalJoinDate said
   it is a seeded placeholder), counts for nothing).
     · a join date AFTER payrollStartDate: the period (of their cycle) that CONTAINS the join date (decision 8: the full first period);
     · otherwise (payrollStartDate decides): monthly and 15-day people start at the period that contains it (as before: the shipped
       date is the 1st, a period boundary); a WEEKLY person starts at the first week that BEGINS on or after it. A week that
       straddles payrollStartDate (Sun 2026-11-01 sits in the week Mon 26 Oct - Sun 1 Nov) belongs to the days before the app
       took over: asking for it would pay October twice (owner decision C1: the first weekly period starts on 2 Nov 2026).
   null for no employee. */
function pcoreStartDay(emp,pol){
  if(!emp||typeof emp!=='object')return null;
  pol=pcorePolicy(pol);
  const cycle=_payCycleOf(emp);
  const join=(emp.provisional!==true&&_pcoreOk(emp.joinDate))?emp.joinDate:'';
  const from=_pcoreMax(join,pol.payrollStartDate);
  const p=_payPeriodOf(cycle,from);
  if(!p)return null;
  if(cycle==='weekly'&&!(join&&join>pol.payrollStartDate)&&p.periodStart<pol.payrollStartDate){
    const nx=_payPeriodOf(cycle,_payAddDays(p.periodEnd,1));
    return nx?nx.periodStart:null;
  }
  return p.periodStart;
}
// The first DAY a person can be paid for: the later of their (real, non-provisional) join date and payrollStartDate. '' for none.
function _pcoreFromDay(emp,pol){
  if(!emp||typeof emp!=='object')return'';
  pol=pcorePolicy(pol);
  const join=(emp.provisional!==true&&_pcoreOk(emp.joinDate))?emp.joinDate:'';
  return _pcoreMax(join,pol.payrollStartDate);
}

/* The day a period is paid. Monthly: payDayMonthly of the month after the period. 15 days: the 1-15 half on
   payDayFortnightlyFirst of the same month (clamped to the month's last day), the 16-end half on payDayFortnightlySecond of
   the next month. Weekly: the first payDayWeeklyWeekday strictly after the period's last day (a Sunday: Tuesday = +2, Sunday
   = +7). '' for a period with no real days. */
function pcorePayDay(period,pol){
  if(!period||!_pcoreOk(period.periodStart)||!_pcoreOk(period.periodEnd))return'';
  pol=pcorePolicy(pol);
  const cycle=_payCycleOf(period.cycle);
  const[ey,em]=_pcoreParts(period.periodEnd);
  const nextMonth=(y,m,d)=>m===12?_pcoreKey(y+1,1,d):_pcoreKey(y,m+1,d);
  if(cycle==='weekly'){
    const gap=((pol.payDayWeeklyWeekday-_pcoreDow(period.periodEnd)+7)%7)||7;
    return _payAddDays(period.periodEnd,gap);
  }
  if(cycle==='fortnightly'){
    if(_pcoreParts(period.periodStart)[2]<=15)return _pcoreKey(ey,em,Math.min(pol.payDayFortnightlyFirst,_pcoreMonthLast(ey,em)));
    return nextMonth(ey,em,pol.payDayFortnightlySecond);
  }
  return nextMonth(ey,em,pol.payDayMonthly);
}

// ── attendance window ───────────────────────────────────────────────────────────────────────────────────────────────────
/* Which days of a period attendance counts for. `to` is the last day that can be judged: the period's end, or YESTERDAY while
   `today` is still inside the period (the 15th rule: a 1-15 slip made on the 15th never counts the 15th as an absence;
   a bad `today` is read as "after the period"). treatment:
     'ignored' — attendanceCountsFrom blank, later than `to`, or nothing to judge yet: counted range empty, uncounted = the
                 period up to `to`;
     'counted' — attendanceCountsFrom on/before the period's start: counted = periodStart..to;
     'partly'  — attendanceCountsFrom inside the period: counted = from..to, uncounted = periodStart..the day before.
   Ranges are '' when empty. uncountedWorkdays = the non-Sunday days in the uncounted range (the cap for unpaid days typed
   by hand). */
function pcoreAttendanceWindow(period,today,pol){
  pol=pcorePolicy(pol);
  const out={treatment:'ignored',countsFrom:pol.attendanceCountsFrom,to:'',countedFrom:'',countedTo:'',uncountedFrom:'',uncountedTo:'',uncountedWorkdays:0};
  if(!period||!_pcoreOk(period.periodStart)||!_pcoreOk(period.periodEnd))return out;
  const ps=period.periodStart,pe=period.periodEnd;
  const to=(_pcoreOk(today)&&today<=pe)?_payAddDays(today,-1):pe;
  out.to=to;
  if(to<ps)return out;                                   // nothing of the period can be judged yet
  const cf=pol.attendanceCountsFrom;
  if(!cf||cf>to){out.uncountedFrom=ps;out.uncountedTo=to;}
  else if(cf<=ps){out.treatment='counted';out.countedFrom=ps;out.countedTo=to;}
  else{out.treatment='partly';out.countedFrom=cf;out.countedTo=to;out.uncountedFrom=ps;out.uncountedTo=_payAddDays(cf,-1);}
  if(out.uncountedFrom){
    let n=0;
    for(let d=out.uncountedFrom,i=0;d<=out.uncountedTo&&i<400;d=_payAddDays(d,1),i++)if(_pcoreDow(d)!==0)n++;
    out.uncountedWorkdays=n;
  }
  return out;
}

// ── paid coverage ───────────────────────────────────────────────────────────────────────────────────────────────────────
// The period of a PAID payslip of any shape (a slip from before pay cycles is a whole month), or null.
function _pcorePaidPeriod(s){
  if(!s||s.status!=='paid')return null;
  const p=_payDocPeriod(s);
  return(p&&_pcoreOk(p.periodStart)&&_pcoreOk(p.periodEnd))?p:null;
}
// Sorted, merged day ranges. Ranges that touch (end 15th, next starts 16th) merge: they cover consecutive days.
function _pcoreMerge(ranges){
  const r=ranges.slice().sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:(a[1]<b[1]?-1:a[1]>b[1]?1:0));
  const out=[];
  r.forEach(x=>{
    const last=out[out.length-1];
    if(last&&x[0]<=_payAddDays(last[1],1)){if(x[1]>last[1])last[1]=x[1];}
    else out.push([x[0],x[1]]);
  });
  return out;
}
function _pcoreSlipsOf(slips,empId){
  return(Array.isArray(slips)?slips:[]).filter(s=>s&&typeof s==='object'&&(!empId||s.employeeId===undefined||s.employeeId===null||s.employeeId===empId));
}

/* How far one person is paid, from their start day, judged by DAYS covered by PAID payslips (status 'paid': outside payments,
   legacy monthly slips and any cycle included; drafts and approved slips never count). Only coverage that is contiguous from
   startDay counts, so a missed period shows as a gap instead of being hidden by a later payment. Touching periods are
   contiguous (1-15 then 16-30). Returns:
     paidThrough    last day paid for without a gap since startDay, or null when startDay itself is unpaid
     latestPaidEnd  the latest end among the paid periods that reach startDay or later (null when none)
     gaps           [{from,to}] unpaid day ranges between startDay and latestPaidEnd
     count          how many paid slips were used (those ending on/after startDay)
   A period ending before startDay is ignored; one that straddles it counts. */
function pcorePaidThrough(slips,startDay){
  const none={paidThrough:null,latestPaidEnd:null,gaps:[],count:0};
  if(!_pcoreOk(startDay))return none;
  const ps=[];
  (Array.isArray(slips)?slips:[]).forEach(s=>{
    const p=_pcorePaidPeriod(s);
    if(p&&p.periodEnd>=startDay)ps.push(p);
  });
  if(!ps.length)return none;
  ps.sort((a,b)=>a.periodStart<b.periodStart?-1:a.periodStart>b.periodStart?1:(a.periodEnd<b.periodEnd?-1:a.periodEnd>b.periodEnd?1:0));
  let cursor=startDay,latest=ps[0].periodEnd;
  ps.forEach(p=>{if(p.periodEnd>latest)latest=p.periodEnd;});
  for(let i=0;i<ps.length;i++){
    const p=ps[i];
    if(p.periodEnd<cursor)continue;                       // already inside what is covered
    if(p.periodStart>cursor)break;                        // a gap: the walk stops here
    cursor=_payAddDays(p.periodEnd,1);
  }
  const merged=_pcoreMerge(ps.map(p=>[p.periodStart<startDay?startDay:p.periodStart,p.periodEnd]));
  const gaps=[];
  let at=startDay;
  merged.forEach(m=>{
    if(m[0]>at)gaps.push({from:at,to:_payAddDays(m[0],-1)});
    at=_payAddDays(m[1],1);
  });
  return{paidThrough:cursor===startDay?null:_payAddDays(cursor,-1),latestPaidEnd:latest,gaps,count:ps.length};
}

// ── due state ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/* The state of one period for one person:
     paid      a paid slip of exactly this period (outside payments included)
     covered   no paid slip of this period, but its days lie fully inside other paid slips (a cycle change, or one outside
               payment that covered two periods)
     blocked   a paid slip of another period overlaps part of it (it cannot be paid without paying days twice)
     due       none of the above, and the period has ended or its pay day has arrived
     upcoming  none of the above, and neither
   Also {payDay, overdue} (overdue = today after the pay day; false for paid and covered), and `blockedBy` (labels of the
   overlapping periods) on a blocked one. `paidSlips` may hold the person's slips of any status: only paid ones are read.
   Periods that merely touch do not overlap. A period with no real days answers state 'invalid'. */
function pcoreDueState(period,today,pol,paidSlips,empId){
  if(!period||!_pcoreOk(period.periodStart)||!_pcoreOk(period.periodEnd))return{state:'invalid',payDay:'',overdue:false};
  pol=pcorePolicy(pol);
  const payDay=pcorePayDay(period,pol);
  const mk=(state,extra)=>Object.assign({state,payDay,overdue:state!=='paid'&&state!=='covered'&&_pcoreOk(today)&&_pcoreOk(payDay)&&today>payDay},extra||{});
  const paid=[];
  _pcoreSlipsOf(paidSlips,empId).forEach(s=>{const p=_pcorePaidPeriod(s);if(p)paid.push(p);});
  if(paid.some(p=>_paySamePeriod(p,period)))return mk('paid');
  const overlapping=paid.filter(p=>_payOverlap(p,period));
  if(overlapping.length){
    const merged=_pcoreMerge(overlapping.map(p=>[p.periodStart,p.periodEnd]));
    if(merged.some(m=>m[0]<=period.periodStart&&m[1]>=period.periodEnd))return mk('covered');
    return mk('blocked',{blockedBy:overlapping.map(p=>p.label||(p.periodStart+'..'+p.periodEnd))});
  }
  const due=_pcoreOk(today)&&(today>period.periodEnd||(_pcoreOk(payDay)&&today>=payDay));
  return mk(due?'due':'upcoming');
}

// The draft/approved slip of a period (the most advanced one: approved over draft), or null; the paid one separately.
function _pcoreSlipOfPeriod(slips,period,paid){
  let best=null;
  (Array.isArray(slips)?slips:[]).forEach(s=>{
    if(!s||(s.status==='paid')!==!!paid)return;
    const p=_payDocPeriod(s);
    if(!p||!_paySamePeriod(p,period))return;
    if(!best||(s.status==='approved'&&best.status!=='approved'))best=s;
  });
  return best;
}

const PCORE_MAX_PERIODS=120;      // periods listed in one plan
const PCORE_KEEP_OLDEST=20;        // when a long list is cut: how many of the oldest NOT-paid periods always stay in it
const PCORE_WALK_LIMIT=2000;      // a hard stop on counting periods between a start day and today (a weekly person: ~38 years)
/* Everything about one person's pay periods. periods run from their start day to the period containing `today`, each
   {period,state,payDay,overdue,blockedBy?,slip,paidSlip}: `slip` is the draft/approved payslip of that period (or null),
   `paidSlip` its paid one. nextUnpaid = the first period whose state is due, upcoming or blocked. dueCount = periods in state
   'due'. Someone not payable has no periods.
   LONG HISTORIES. While the span from the start day to today holds at most PCORE_MAX_PERIODS periods, all of them are listed. A
   longer span (a weekly person two years in) would otherwise hide the CURRENT periods behind the oldest ones, so the list then
   begins at the first period that is not fully paid (the day after paidThrough) and the paid history before it is left out:
   `walkFrom` says where the list begins (the start day when nothing was skipped). If even that is more than the cap, the list
   keeps every period that is not paid, oldest PCORE_KEEP_OLDEST first and then the newest, so the current periods are never hidden
   behind an old hole, and fills the rest with the newest paid periods; `truncated` is true only when a NOT-paid period had to be
   left out, with `periodsTotal` saying how many periods the span holds: dueCount is then "at least". nextUnpaid is always the true
   earliest unpaid period. */
function pcorePersonPlan(emp,slips,today,pol){
  pol=pcorePolicy(pol);
  const pay=pcorePayable(emp);
  const empId=emp&&(emp._id||emp.id);
  const cycle=_payCycleOf(emp);
  const mine=_pcoreSlipsOf(slips,empId);
  const startDay=pay.ok?pcoreStartDay(emp,pol):null;
  const plan={payable:pay.ok,reason:pay.reason,startDay,cycle,periods:[],nextUnpaid:null,dueCount:0,truncated:false,paidThrough:null,latestPaidEnd:null,gaps:[],walkFrom:startDay,periodsTotal:0};
  if(!pay.ok||!startDay||!_pcoreOk(today))return plan;
  const pt=pcorePaidThrough(mine,startDay);
  plan.paidThrough=pt.paidThrough;plan.latestPaidEnd=pt.latestPaidEnd;plan.gaps=pt.gaps;
  const all=[];
  let p=_payPeriodOf(cycle,startDay);
  while(p&&p.periodStart<=today&&all.length<PCORE_WALK_LIMIT){all.push(p);p=_payPeriodOf(cycle,_payAddDays(p.periodEnd,1));}
  if(p&&p.periodStart<=today)plan.truncated=true;                       // the hard limit was hit
  plan.periodsTotal=all.length;
  let from=0;
  if(all.length>PCORE_MAX_PERIODS&&pt.paidThrough){
    const i=all.findIndex(q=>q.periodEnd>pt.paidThrough);
    if(i>0)from=i;
  }
  const tail=all.slice(from);
  const stateOf={};
  let list=tail;
  if(tail.length>PCORE_MAX_PERIODS){
    // Too many to list. What must stay visible: the OLDEST periods that are not paid (the hole, what is paid next) and the NEWEST
    // periods (what is due today). Everything not paid is kept while the cap allows (oldest PCORE_KEEP_OLDEST first, then the
    // newest unpaid ones), then the newest paid periods fill the rest as context (second review, B1: one early unpaid week used to
    // push the current periods out of the list).
    tail.forEach(q=>{stateOf[q.periodStart]=pcoreDueState(q,today,pol,mine,empId);});
    const unpaid=[];
    tail.forEach((q,i)=>{if(stateOf[q.periodStart].state!=='paid')unpaid.push(i);});
    const chosen=new Set();
    unpaid.slice(0,PCORE_KEEP_OLDEST).forEach(i=>chosen.add(i));
    for(let k=unpaid.length-1;k>=0&&chosen.size<PCORE_MAX_PERIODS;k--)chosen.add(unpaid[k]);
    for(let i=tail.length-1;i>=0&&chosen.size<PCORE_MAX_PERIODS;i--)chosen.add(i);
    if(unpaid.some(i=>!chosen.has(i)))plan.truncated=true;        // an unpaid period is NOT listed: dueCount is "at least"
    list=tail.filter((q,i)=>chosen.has(i));
  }
  if(list.length)plan.walkFrom=list[0].periodStart;
  list.forEach(q=>{
    const st=stateOf[q.periodStart]||pcoreDueState(q,today,pol,mine,empId);
    const row={period:q,state:st.state,payDay:st.payDay,overdue:st.overdue,slip:null,paidSlip:null};
    if(st.blockedBy)row.blockedBy=st.blockedBy;
    if(st.state==='paid')row.paidSlip=_pcoreSlipOfPeriod(mine,q,true);
    else row.slip=_pcoreSlipOfPeriod(mine,q,false);
    plan.periods.push(row);
  });
  plan.dueCount=plan.periods.filter(r=>r.state==='due').length;
  plan.nextUnpaid=plan.periods.find(r=>r.state==='due'||r.state==='upcoming'||r.state==='blocked')||null;
  return plan;
}

/* The strip "N of M paid through <refDay>". M = people who can be paid on refDay: not inactive, payable (pcorePayable: a zero
   basic, off payroll and piece pay are out) and whose start day is not after refDay. N = those paid through refDay or later
   (pcorePaidThrough over their paid slips). slipsByEmp maps employee id -> that person's slips. Returns
   {n,m,refDay,paidIds,unpaidIds}. A refDay that is not a real day gives 0 of 0. */
function pcoreStripCounts(emps,slipsByEmp,refDay,pol){
  const out={n:0,m:0,refDay:refDay,paidIds:[],unpaidIds:[]};
  if(!_pcoreOk(refDay)||!Array.isArray(emps))return out;
  pol=pcorePolicy(pol);
  const map=slipsByEmp||{};
  emps.forEach(e=>{
    if(!pcorePayable(e).ok)return;
    const startDay=pcoreStartDay(e,pol);
    if(!startDay||startDay>refDay)return;
    const from=_pcoreFromDay(e,pol);                       // joined (or the books started) after the date: not owed anything yet
    if(!from||from>refDay)return;
    const id=e._id||e.id;
    out.m++;
    const pt=pcorePaidThrough(_pcoreSlipsOf(map[id],id),startDay).paidThrough;
    if(pt&&pt>=refDay){out.n++;out.paidIds.push(id);}else out.unpaidIds.push(id);
  });
  return out;
}

// Last day of the previous calendar month for a 'YYYY-MM-DD' today ('' for a bad day). The strip's default reference day.
function pcorePrevMonthEnd(today){
  if(!_pcoreOk(today))return'';
  const[y,m]=_pcoreParts(today);
  return _payAddDays(_pcoreKey(y,m,1),-1);
}

// How many people have at least one DUE period (the Due tab, the dashboard banner).
function pcoreDueCount(emps,slipsByEmp,today,pol){
  if(!Array.isArray(emps))return 0;
  const map=slipsByEmp||{};
  let n=0;
  emps.forEach(e=>{
    const id=e&&(e._id||e.id);
    if(pcorePersonPlan(e,map[id],today,pol).dueCount>=1)n++;
  });
  return n;
}

// ── paying: the two details typed when a slip is marked paid ────────────────────────────────────────────────────────────
/* input {paidOn,handedOverBy}. Refusals, in this order, as {ok:false,code,message}:
     bad-paid-on         paidOn is not a real YYYY-MM-DD day
     paid-in-future      paidOn is after `today`
     paid-before-period  paidOn is before the slip's period starts (only judged when the slip's period can be read)
     no-handover         handedOverBy is empty after trimming
     handover-too-long   handedOverBy is over 60 characters after trimming
   (bad-today when `today` itself is not a day: a caller mistake, refused rather than guessed.)
   ok:true carries the cleaned values {paidOn,handedOverBy}. */
function pcoreValidatePaid(input,slip,today){
  input=input||{};
  const bad=(code,message)=>({ok:false,code,message});
  if(!_pcoreOk(today))return bad('bad-today','Today could not be read.');
  const paidOn=typeof input.paidOn==='string'?input.paidOn.trim():'';
  if(!_pcoreOk(paidOn))return bad('bad-paid-on','Paid on must be a real date.');
  if(paidOn>today)return bad('paid-in-future','Paid on cannot be a day that has not come yet.');
  const p=slip?_payDocPeriod(slip):null;
  if(p&&_pcoreOk(p.periodStart)&&paidOn<p.periodStart)return bad('paid-before-period','Paid on cannot be before the period starts ('+p.periodStart+').');
  const by=typeof input.handedOverBy==='string'?input.handedOverBy.trim():'';
  if(!by)return bad('no-handover','Say who handed the money over.');
  if(by.length>60)return bad('handover-too-long','Handed over by is too long (60 characters at most).');
  return{ok:true,paidOn,handedOverBy:by};
}

// ── approve what you saw ────────────────────────────────────────────────────────────────────────────────────────────────
/* The figures that decide the money of a payslip, in whole rupees: what an approver looked at. The screen sends pcoreSeenOf(what it
   shows) with an approval; the writer compares it with pcoreSeenOf(what it works out now) and refuses when they differ. */
const PCORE_SEEN_KEYS=['grossSalary','absentDeduction','manualDeduction','advanceDeduction','loanDeduction','purchasingDeduction','otherDeductions','totalDeductions','netPayable'];
/* Phase C: the part of a loan installment / purchases the pay could not cover is carried to the NEXT payslip, so it decides the
   money of that payslip even though it is not deducted from this one. A payslip made with the deduction policy records it
   (deductionDetail.loan.short / .purchases.short); an approver is judged on it too. A payslip from before Phase C carries
   neither, so for it pcoreSeenOf returns exactly the nine keys above. */
const PCORE_SEEN_EXTRA=[['loanShort','loan'],['purchasesShort','purchases']];
/* Phase D: a payslip made with the itemised purchases (ctx.purchases) is also judged on what it itemised: the total of the purchases
   on it, the total of the credits for voided purchases on it, and the refund it pays out. Present on the seen figures ONLY when the
   document holds them (a payslip made without ctx.purchases has exactly the keys it had before). */
const PCORE_SEEN_PUR=['purchaseItems','purchaseCredits','purchaseRefund'];
/* Phase E: a PIECE payslip is also judged on what the pieces earned and on the owner's adjustment (the signed amount). Present on the seen
   figures ONLY when the document holds pieceGross (a payslip made without ctx.piece has exactly the keys it had before). */
const PCORE_SEEN_PIECE=['pieceGross','pieceAdjustment'];
/* Shift timings Phase 3: a payslip made with overtime in force is also judged on the overtime it pays (whole rupees and the paid minutes). Present on the
   seen figures ONLY when the document holds overtimePay (a payslip with no overtime key has exactly the keys it had before). */
const PCORE_SEEN_OT=['overtimePay','overtimeMinutes'];
function pcoreSeenOf(doc){
  const o={};
  PCORE_SEEN_KEYS.forEach(k=>{
    const v=k==='manualDeduction'?(doc&&doc.attendance&&doc.attendance.manualDeduction):(doc&&doc[k]);
    o[k]=Math.round(Number(v)||0);
  });
  const dd=doc&&doc.deductionDetail&&typeof doc.deductionDetail==='object'?doc.deductionDetail:null;
  PCORE_SEEN_EXTRA.forEach(pair=>{
    const part=dd&&dd[pair[1]]&&typeof dd[pair[1]]==='object'?dd[pair[1]]:null;
    if(part&&part.short!==undefined)o[pair[0]]=Math.round(Number(part.short)||0);
  });
  const pp=dd&&dd.purchases&&typeof dd.purchases==='object'?dd.purchases:null;
  if(pp&&pp.itemsTotal!==undefined)o.purchaseItems=Math.round(Number(pp.itemsTotal)||0);
  if(pp&&pp.creditsTotal!==undefined)o.purchaseCredits=Math.round(Number(pp.creditsTotal)||0);
  if(doc&&doc.purchaseRefund!==undefined)o.purchaseRefund=Math.round(Number(doc.purchaseRefund)||0);
  if(doc&&doc.overtimePay!==undefined){
    o.overtimePay=Math.round(Number(doc.overtimePay)||0);
    o.overtimeMinutes=Math.round(Number(doc.overtimeMinutes)||0);
  }
  if(doc&&doc.pieceGross!==undefined){
    o.pieceGross=Math.round(Number(doc.pieceGross)||0);
    o.pieceAdjustment=Math.round(Number(doc.pieceAdjustment&&doc.pieceAdjustment.amount)||0);
  }
  return o;
}

// ── one payslip ─────────────────────────────────────────────────────────────────────────────────────────────────────────
function _pcoreWhole(v){const n=Math.round(Number(v));return isFinite(n)&&n>0?n:0;}
// The legacy flag of a slip: null when the employee has no active loan record (or none was given), else true only when
// every active loan is legacy (pcoreLoanIsLegacy).
function _pcoreLoansLegacy(loans,empId){
  const active=(Array.isArray(loans)?loans:[]).filter(l=>l&&l.status==='active'&&(l.employeeId===undefined||l.employeeId===empId));
  return active.length?active.every(pcoreLoanIsLegacy):null;
}

// ── Phase C: the deduction policy branch of pcoreComputeSlip ─────────────────────────────────────────────────────────────
/* The deduction policy the caller handed in (ctx.deductionPolicy = js/payroll-policy.js's ppolPolicy output), or null when the
   branch is not taken: no policy given, or js/payroll-policy.js is not loaded (ppolAllocate missing) — then the payslip is made
   exactly the way Phase B makes it. Every cross-file call is typeof-guarded. */
function _pcoreDedPolicy(ctx){
  const dp=ctx&&ctx.deductionPolicy;
  if(!dp||typeof dp!=='object'||typeof ppolAllocate!=='function')return null;
  return dp;
}
// A whole number >= 0 from anything (negative, text, NaN = 0).
/* Advance repayment plan (owner decision, 20 Dec 2026). A request carries monthDeductionPlan (1 = all next period, 2/3/4/6 = split, set by an
   owner or manager). `ctx.advances` = the person's advance_requests; none, or all plan 1 / no plan = no change at all. Each ACTIVE request (the same
   targets markPaid repays: approved or paid, money left, after the last clear) is due ceil(amount / plan) per period (prorated for a non-monthly cycle),
   or what it has left if that is less (the last period takes the remainder). What the plan puts off is `deferred`; the employee's advance is due
   advanceBalance - deferred, never below 0. Balance that no request backs (older advances) stays fully due. */
function _pcoreAdvanceDeferred(emp,advances,empId,cycle){
  if(!Array.isArray(advances)||!advances.length)return 0;
  let out=0;
  _payAdvanceTargets(advances,empId,_payClearedAt(emp)).forEach(a=>{
    const plan=Math.floor(Number(a.monthDeductionPlan)||1);
    if(plan<=1)return;
    const left=Math.round(Number(a.remainingBalance)||0),per=_payProrate(Math.ceil((Number(a.amount)||0)/plan),cycle);
    if(per>0&&left>per)out+=left-per;
  });
  return out;
}
function _pcoreInt0(v){const n=Math.round(Number(v));return isFinite(n)&&n>0?n:0;}
/* Phase D: the itemised purchases a caller hands over (ctx.purchases = {items,credits[,itemsTotal,creditsTotal]}), checked and cut down
   to the fields a payslip stores. Returns null when ctx.purchases is not an object (the branch is then not taken at all) or
   {items,credits,itemsTotal,creditsTotal,bad:[message]}: `bad` lists everything that was wrong, and the caller makes each one a problem
   so a writer refuses (nothing is ever guessed or silently dropped):
     item    {id,date,articleName,sku,qty,unitPrice,listTotal,discountPct,discount,finalPrice}  ints >= 0 (finalPrice 0 = a FREE purchase, a 100 % grade, is
             valid), qty >= 1, finalPrice =
             listTotal - discount, id a non-empty string, no id twice (the person's grade is NOT stored on the payslip)
     credit  {id,articleName,amount}  amount an int > 0, no id twice
   Optional waitingItems / waitingCredits (whole counts >= 0): the lines left for the next payslip (the per-payslip cap), stored as
   deductionDetail.purchases.waiting; never money.
   The totals are worked out here from the lists; a total the caller also passed must equal it. */
function _pcorePurIn(v){
  if(!v||typeof v!=='object')return null;
  const bad=[];
  const str=(x,n)=>String(x==null?'':x).slice(0,n);
  const whole=x=>typeof x==='number'&&isFinite(x)&&Math.floor(x)===x;
  const items=[],credits=[];
  const seenIds=new Set();
  const listOf=(x,what)=>{if(x===undefined)return[];if(Array.isArray(x))return x;bad.push('the '+what+' list is not a list');return[];};
  listOf(v.items,'purchases').forEach(it=>{
    if(!it||typeof it!=='object'||typeof it.id!=='string'||!it.id){bad.push('a purchase has no id');return;}
    if(seenIds.has('p:'+it.id)){bad.push('purchase '+it.id+' is listed twice');return;}
    seenIds.add('p:'+it.id);
    const n=['qty','unitPrice','listTotal','discountPct','discount','finalPrice'];
    if(n.some(k=>!whole(it[k])||it[k]<0)||it.qty<1||it.discountPct>100||it.finalPrice!==it.listTotal-it.discount||it.listTotal!==it.unitPrice*it.qty){bad.push('purchase '+it.id+' has figures that do not add up');return;}
    items.push({id:it.id,date:str(it.date,10),articleName:str(it.articleName,200),sku:str(it.sku,80),qty:it.qty,unitPrice:it.unitPrice,listTotal:it.listTotal,
      discountPct:it.discountPct,discount:it.discount,finalPrice:it.finalPrice});
  });
  listOf(v.credits,'credits').forEach(c=>{
    if(!c||typeof c!=='object'||typeof c.id!=='string'||!c.id){bad.push('a credit has no id');return;}
    if(seenIds.has('c:'+c.id)){bad.push('credit '+c.id+' is listed twice');return;}
    seenIds.add('c:'+c.id);
    if(!whole(c.amount)||c.amount<1){bad.push('credit '+c.id+' has no whole-rupee amount');return;}
    credits.push({id:c.id,articleName:str(c.articleName,200),amount:c.amount});
  });
  const itemsTotal=items.reduce((a,x)=>a+x.finalPrice,0),creditsTotal=credits.reduce((a,x)=>a+x.amount,0);
  // F2: lines left for the next payslip (the cap): only counts, never money; whole numbers >= 0
  const waitIn=(k)=>{if(v[k]===undefined)return 0;if(!whole(v[k])||v[k]<0){bad.push('the number of '+(k==='waitingItems'?'purchases':'credits')+' left for the next payslip is not a whole number');return 0;}return v[k];};
  const waitingItems=waitIn('waitingItems'),waitingCredits=waitIn('waitingCredits');
  if(v.itemsTotal!==undefined&&v.itemsTotal!==itemsTotal)bad.push('the purchases total ('+v.itemsTotal+') is not the sum of the purchases ('+itemsTotal+')');
  if(v.creditsTotal!==undefined&&v.creditsTotal!==creditsTotal)bad.push('the credits total ('+v.creditsTotal+') is not the sum of the credits ('+creditsTotal+')');
  return{items,credits,itemsTotal,creditsTotal,waitingItems,waitingCredits,bad};
}
/* What the loan side of one person looks like, from their loan records (ctx.loans = this person's records; anything that is
   not an array = "the loans were not loaded").
     monthly   the scheduled MONTHLY installment: a person with an active calculated (non-legacy) loan is taken from that loan's
               calcInstallment (plus the monthlyDeduction of any active legacy loan beside it); everyone else from the employee's
               own loanMonthlyDeduction, which is exactly where a legacy loan's installment has always come from
     calc      at least one active calculated loan
     source    'profile' | 'calc' | 'mixed'
     pausedOnly  loan records are loaded, none is active and at least one is paused (pausing writes loanMonthlyDeduction 0): such a
               person is NOT "variable" and nothing is taken from them */
function _pcoreLoanSide(emp,loans,empId){
  const profile=Math.max(0,Math.round(Number(emp.loanMonthlyDeduction)||0));
  const out={monthly:profile,calc:false,source:'profile',pausedOnly:false};
  if(!Array.isArray(loans))return out;
  const mine=loans.filter(l=>l&&typeof l==='object'&&(l.employeeId===undefined||l.employeeId===empId));
  const active=mine.filter(l=>l.status==='active');
  const calcs=active.filter(l=>!pcoreLoanIsLegacy(l));
  if(calcs.length){
    const legacy=active.filter(l=>pcoreLoanIsLegacy(l));
    out.calc=true;
    out.source=legacy.length?'mixed':'calc';
    out.calcMonthly=calcs.reduce((a,l)=>a+_pcoreInt0(l.calcInstallment),0);
    out.monthly=out.calcMonthly+legacy.reduce((a,l)=>a+_pcoreInt0(l.monthlyDeduction),0);
    // what these loans can still take: a record with no remainingBalance owes its total (the rule mark-paid uses). The payslip never
    // withholds more than this, so the money always has a loan record to land on (the employee balance can stand above the records:
    // a removed loan leaves its balance behind).
    const left=l=>_pcoreInt0(l.remainingBalance===undefined||l.remainingBalance===null?l.totalAmount:l.remainingBalance);
    out.calcRemaining=calcs.reduce((a,l)=>a+left(l),0);
    out.legacyRemaining=legacy.reduce((a,l)=>a+left(l),0);
  }
  out.pausedOnly=active.length===0&&mine.some(l=>l.status==='paused');
  return out;
}

// ── Phase E: the piece branch of pcoreComputeSlip ───────────────────────────────────────────────────────────────────────
/* A PIECE payslip (plan 3.1) is made only for a person with payType 'piece' AND a ctx.piece; for everyone else _pcorePieceIn answers null and
   every figure below is exactly Phase D's (tests/fixtures/payroll-core-phased.js is the merged Phase D function; golden).
     ctx.piece = {lines, adjustment, passIds, unrated, attention, aliasKey, aliasMap}
       lines       js/piece-core.js ppieceEarnings' lines ([{articleCode,rateId,ratePaisa,unit,effectiveFrom,rateScope,qty,amount,passes:[...]}])
       adjustment  null, or {amount (a signed whole rupee number), reason, by, byName, at}: the owner's line (rejects / rework)
       passIds     the gate passes this payslip pays (also the ones in the lines); unrated: passes with no rate in force (not paid, listed)
       attention   passes left out (no date, bad quantity, cancelled PO, already paid): listed, never paid
       aliasKey    the cutting master name key the passes were matched on; aliasMap: ppieceAliasMap's {byKey,conflicts} (without it the alias
                   cannot be checked and the payslip is refused 'unread')
   The pay is the pieces' earnings plus the adjustment (never below 0); no working-day maths, no absence, no unpaid days. Everything the pay
   decides afterwards (other, advance, loan, purchases, the carry) is the SAME Phase C / D code. The refusal codes are ppieceSlipProblems'; a
   missing js/piece-core.js is the problem 'piece-core-missing', never a guess. */
const PCORE_PIECE_TEXT={
  'not-piece':'This person is not paid by piece.',
  'piece-not-weekly':'Piece pay is weekly (Monday to Sunday) only.',
  'no-alias':'This person has no cutting master name on their profile, so no work can be matched to them.',
  'alias-conflict':'Another person has the same cutting master name. Nobody is paid for it until an owner fixes that.',
  'alias-unlinked':'The cutting master name on this profile is not linked to this person.',
  'alias-changed':'The cutting master name changed since these pieces were counted. Recalculate the payslip.',
  'unread':'The cutting master names could not be checked. Nothing was saved.',
  'period-mismatch':'The payslip does not cover the week it says.',
  'lines-invalid':'The piece lines do not add up.',
  'pass-out-of-period':'A gate pass on this payslip is dated outside the week.',
  'passes-mismatch':'The gate passes listed do not match the piece lines.',
  'gross-mismatch':'The pay does not match the piece lines and the adjustment.',
  'adjustment-amount':'The adjustment must be a whole number of rupees.',
  'adjustment-reason':'Say why the adjustment is made (at least 3 characters).',
  'adjustment-too-large':'The adjustment would take the pay below 0.'
};
function _pcorePieceIn(emp,ctx){
  if(!emp||typeof emp!=='object'||emp.payType!=='piece'||!ctx||!ctx.piece||typeof ctx.piece!=='object'||Array.isArray(ctx.piece))return null;
  const p=ctx.piece,cl=x=>JSON.parse(JSON.stringify(x));
  const lines=Array.isArray(p.lines)?cl(p.lines):p.lines;           // a garbage value is kept so the check below names it
  let sum=0;
  if(Array.isArray(lines))lines.forEach(l=>{if(l&&typeof l==='object'&&Number.isSafeInteger(l.amount)&&l.amount>=0)sum+=l.amount;});
  let adj=null;
  const a=p.adjustment;
  if(a&&typeof a==='object'&&!Array.isArray(a))adj={amount:a.amount,reason:String(a.reason==null?'':a.reason).trim().slice(0,200),by:String(a.by==null?'':a.by),byName:String(a.byName==null?'':a.byName),at:Number(a.at)||0};
  else if(a!==null&&a!==undefined)adj=a;                              // not an object: kept so the check below says 'adjustment-amount'
  const adjAmt=adj&&typeof adj==='object'&&Number.isSafeInteger(adj.amount)?adj.amount:0;
  return{lines,sum,adj,gross:Math.max(0,sum+adjAmt),
    passIds:Array.isArray(p.passIds)?p.passIds.map(String).sort():p.passIds,
    unrated:Array.isArray(p.unrated)?cl(p.unrated):[],attention:Array.isArray(p.attention)?cl(p.attention).slice(0,50):[],
    aliasKey:typeof p.aliasKey==='string'?p.aliasKey:'',aliasMap:p.aliasMap&&typeof p.aliasMap==='object'?p.aliasMap:null,
    ref:Math.max(0,Math.round(Number(emp.referenceIncome))||0)};
}

// ── Simple piece pay ('piecesimple'): variant lines of pieces cut x price ────────────────────────────────────
/* A person with payType 'piecesimple' is paid for what the preparer types on the payslip: one or more lines, each a variant label, the pieces cut
   (a whole number) and the price of one piece in rupees (up to 2 decimals). Line amount = pieces x price, rounded ONCE to a whole rupee (half up,
   in integer paisa: floor((qty x pricePaisa + 50) / 100)); gross = the sum of the lines. Nothing about time (no attendance, late, unpaid days or
   overtime), no gate passes, no rate card: the old piece engine (payType 'piece', js/piece-core.js) is a separate path and is not touched.
   pcoreSimplePieceLines(raw) -> {ok, lines:[{variant,qty,pricePaisa,amount}], gross, problems:[{code,field,message}]}. `raw` is the typed list
   [{variant,qty,price}] (price = rupees, a number or text); a STORED line ({variant,qty,pricePaisa}) is read back the same way, so a stored draft can be
   checked against its own figures. A row with nothing typed is skipped. Bad input is a problem, never a guess; a line's figures are then left out. */
const PCORE_SIMPLE_MAX_LINES=30,PCORE_SIMPLE_MAX_QTY=1000000,PCORE_SIMPLE_MAX_PAISA=100000000,PCORE_SIMPLE_MAX_LABEL=60;
/* A price is kept in 1/10000 of a rupee so that a per-dozen rate can be typed as a per-piece price with 4 decimals (100 per dozen = 8.3333: 1,200 pieces pay 10,000,
   not 9,996 as 8.33 would). A price typed with at most 2 decimals is stored exactly as before ({pricePaisa}); only a price with 3 or 4 decimals also carries `price4`
   (its whole value in 1/10000 rupee; pricePaisa is then only the rounded figure to show in old places). The line amount is still ONE rounding, half up, whole rupees:
   floor((qty x price4 + 5000) / 10000), done in BigInt because 1,000,000 x 10^10 is past the safe integer range. Two SOFT warnings (they never block a save): the same
   variant name twice (case and spaces ignored) and an unusually large line (PCORE_SIMPLE_WARN_QTY pieces, or PCORE_SIMPLE_WARN_AMOUNT rupees, on one line). */
const PCORE_SIMPLE_WARN_QTY=100000,PCORE_SIMPLE_WARN_AMOUNT=1000000,PCORE_SIMPLE_MAX_REASON=200,PCORE_SIMPLE_MIN_REASON=5;
function _pcoreSimpleBlank(v){return v===undefined||v===null||(typeof v==='string'&&v.trim()==='');}
function _pcoreSimpleQty(v){
  if(typeof v==='number')return Number.isSafeInteger(v)&&v>=0&&v<=PCORE_SIMPLE_MAX_QTY?v:null;
  const t=String(v).trim();
  if(!/^[0-9]{1,7}$/.test(t))return null;
  const n=Number(t);
  return n<=PCORE_SIMPLE_MAX_QTY?n:null;
}
function _pcoreSimplePrice4(v){                                   // rupees (number or text) to integer 1/10000 rupee by text arithmetic; null when not a price
  let t;
  if(typeof v==='number'){if(!isFinite(v)||v<0)return null;t=String(Math.round(v*1e6)/1e6);if(/e/i.test(t))return null;}
  else t=String(v).trim();
  const m=/^([0-9]{1,9})(?:\.([0-9]{1,4}))?$/.exec(t);
  if(!m)return null;
  const p=Number(m[1])*10000+Number((m[2]||'').padEnd(4,'0')||0);
  return p<=PCORE_SIMPLE_MAX_PAISA*100?p:null;
}
function _pcoreSimpleAmount(qty,p4){return Number((BigInt(qty)*BigInt(p4)+5000n)/10000n);}
/* The price of a stored or parsed line as rupees text ('12.34', '8.3333'): at least 2 decimals, at most 4, from price4 when the line has one, else from pricePaisa. '' when it has neither. */
function pcoreSimplePriceText(l){
  if(!l||typeof l!=='object')return'';
  let p4=null;
  if(Number.isSafeInteger(l.price4)&&l.price4>=0)p4=l.price4;
  else if(Number.isSafeInteger(l.pricePaisa)&&l.pricePaisa>=0)p4=l.pricePaisa*100;
  if(p4===null)return'';
  const w=Math.floor(p4/10000);
  let frac=String(p4%10000).padStart(4,'0');
  if(frac.slice(2)==='00')frac=frac.slice(0,2);else if(frac.slice(3)==='0')frac=frac.slice(0,3);
  return w+'.'+frac;
}
function pcoreSimplePieceLines(raw){
  const out={ok:true,lines:[],rows:[],gross:0,problems:[]};      // rows[k] = the typed row (0-based) that line k came from: a fully blank row makes no line
  const bad=(code,field,message)=>{out.ok=false;out.problems.push({code,field,message});};
  if(!Array.isArray(raw)){bad('piecesimple-no-lines','pieceSimpleLines','Add at least one variant with the pieces cut and the price.');return out;}
  if(raw.length>PCORE_SIMPLE_MAX_LINES){bad('piecesimple-too-many','pieceSimpleLines','A payslip can have at most '+PCORE_SIMPLE_MAX_LINES+' variants.');return out;}
  let gross=0;
  raw.forEach((l,i)=>{
    const n=i+1,f='pieceSimpleLines.'+i;
    if(!l||typeof l!=='object'||Array.isArray(l)){bad('piecesimple-line','pieceSimpleLines','Variant '+n+' is not a line.');return;}
    const label=String(l.variant==null?'':l.variant).replace(/\s+/g,' ').trim();
    const priceIn=l.price;
    const hasPaisa=l.pricePaisa!==undefined&&l.pricePaisa!==null&&l.price===undefined;
    if(label===''&&_pcoreSimpleBlank(l.qty)&&(hasPaisa?false:_pcoreSimpleBlank(priceIn)))return;        // nothing typed on this row
    if(label.length>PCORE_SIMPLE_MAX_LABEL){bad('piecesimple-label','pieceSimpleLines','Variant '+n+': the name is longer than '+PCORE_SIMPLE_MAX_LABEL+' characters.');return;}
    const qty=_pcoreSimpleBlank(l.qty)?null:_pcoreSimpleQty(l.qty);
    if(qty===null){bad('piecesimple-qty',f,'Variant '+n+': pieces cut must be a whole number, 0 or more.');return;}
    let p4=null;
    if(hasPaisa){
      const okP=typeof l.pricePaisa==='number'&&Number.isSafeInteger(l.pricePaisa)&&l.pricePaisa>=0&&l.pricePaisa<=PCORE_SIMPLE_MAX_PAISA;
      if(okP&&l.price4===undefined)p4=l.pricePaisa*100;
      else if(okP&&Number.isSafeInteger(l.price4)&&l.price4>=0&&l.price4<=PCORE_SIMPLE_MAX_PAISA*100&&Math.round(l.price4/100)===l.pricePaisa&&l.price4%100!==0)p4=l.price4;
    }else p4=_pcoreSimpleBlank(priceIn)?null:_pcoreSimplePrice4(priceIn);
    if(p4===null){bad('piecesimple-price',f,'Variant '+n+': the price must be an amount of 0 or more, with at most 4 decimals.');return;}
    const amount=_pcoreSimpleAmount(qty,p4);
    if(amount>0&&label===''){bad('piecesimple-label',f,'Variant '+n+': name the variant (a line with an amount needs a name).');return;}
    const line={variant:label,qty,pricePaisa:p4%100===0?p4/100:Math.round(p4/100),amount};
    if(p4%100!==0)line.price4=p4;                                   // only a price with 3 or 4 decimals carries it: every other stored line is exactly what it was
    out.lines.push(line);out.rows.push(i);
    gross+=amount;
  });
  if(!out.lines.length&&out.ok)bad('piecesimple-no-lines','pieceSimpleLines','Add at least one variant with the pieces cut and the price.');
  out.gross=out.ok?gross:0;
  return out;
}
/* true when this payslip document (made or stored) is a simple piece payslip of PKR 0 with no reason typed: it must not be approved (a paid slip locks the period). */
function pcoreSimpleNeedsZeroReason(d){
  return !!d&&typeof d==='object'&&d.payType==='piecesimple'&&Math.round(Number(d.grossSalary)||0)===0&&String(d.zeroPayReason==null?'':d.zeroPayReason).trim().length<PCORE_SIMPLE_MIN_REASON;
}
/* Approve-time consistency check (pure). true when what a STORED payslip was prepared from no longer matches the person: the pay type (fixed / piece / piecesimple;
   anything else reads as fixed), the monthly basic of a fixed slip (the slip's own copy `monthlyBasic`, or `basicSalary` of a monthly slip), or the pay cycle.
   A slip that carries no copy of a value is not judged on it. Reads only; `emp` is the employee as it is NOW (read inside the approving transaction). */
function _pcoreSlipKind(v){return v==='piece'||v==='piecesimple'?v:'fixed';}
function pcorePayBasisChanged(slip,emp){
  if(!slip||typeof slip!=='object'||!emp||typeof emp!=='object')return false;
  const kind=_pcoreSlipKind(slip.payType);
  if(kind!==_pcoreSlipKind(emp.payType))return true;
  if(typeof slip.cycle==='string'&&slip.cycle&&_payCycleOf(slip.cycle)!==_payCycleOf(emp))return true;
  if(kind==='fixed'){
    const m=Number(slip.monthlyBasic),b=Number(slip.basicSalary);
    const was=Number.isFinite(m)&&m>0?m:(slip.cycle==='monthly'&&Number.isFinite(b)&&b>0?b:NaN);
    if(Number.isFinite(was)&&Math.round(was)!==Math.round(Number(emp.basicSalary)||0))return true;
  }
  return false;
}
/* Soft warnings about typed lines (never a block): [{code:'dup'|'large'|'zero-price', line:<1-based>, message}]. A price of 0 with pieces cut pays nothing on that line. (0 pieces with a price is NOT warned: a 0-piece line is how a zero payslip is made, see A6, and it would ask twice on every one.) `lines` = the parsed lines (pcoreSimplePieceLines(...).lines, or a stored
   payslip's pieceSimpleLines). A name is the same when it matches with case and all spaces ignored. */
function pcoreSimpleWarnings(lines){
  const out=[];
  if(!Array.isArray(lines))return out;
  const seen={};
  lines.forEach((l,i)=>{
    if(!l||typeof l!=='object')return;
    const n=Number.isSafeInteger(l.row)&&l.row>=0?l.row+1:i+1,name=String(l.variant==null?'':l.variant).replace(/\s+/g,'').toLowerCase();   // n = the row number the preparer sees (l.row, 0-based, when the caller knows it)
    if(name!==''){
      if(seen[name]!==undefined)out.push({code:'dup',line:n,message:'Variant '+n+' ('+String(l.variant).trim()+') has the same name as variant '+seen[name]+'. Both lines are paid. Is that right?'});
      else seen[name]=n;
    }
    const nm=String(l.variant==null?'':l.variant).trim(),tag='Variant '+n+(nm?' ('+nm+')':'');
    if(Number(l.qty)>0&&Number(l.pricePaisa)===0&&!(Number(l.price4)>0))out.push({code:'zero-price',line:n,message:tag+': price is 0 for this variant, so this line pays nothing. Is that right?'});
    const big=Number(l.qty)>PCORE_SIMPLE_WARN_QTY||Number(l.amount)>PCORE_SIMPLE_WARN_AMOUNT;
    if(big)out.push({code:'large',line:n,message:'Variant '+n+' is unusually large ('+Number(l.qty).toLocaleString('en-US')+' pieces, PKR '+Number(l.amount).toLocaleString('en-US')+'). Check the pieces and the price for a typing slip.'});
  });
  return out;
}

/* Soft warning for a simple piece payslip (never a block, never changes a figure): a typo catcher for the preparer. The repeated-name and very-large-line warnings are
   elsewhere (pcoreSimpleWarnings, PR 354); this one is only the jump against the person's own last paid piece payslip.
   pcoreSimpleJumpWarning(lines, prevGross) -> [{code:'piecesimple-big',message}] or []. `lines` = the computed lines [{variant,qty,pricePaisa,amount}];
   `prevGross` = whole-rupee gross of the person's previous PAID simple piece payslip, or null/0 when there is none (then no check). Reads only. */
const PCORE_SIMPLE_BIG_FACTOR=5;
function pcoreSimpleJumpWarning(lines,prevGross){
  const out=[];
  if(!Array.isArray(lines))return out;
  const prev=Math.round(Number(prevGross));
  if(!(Number.isFinite(prev)&&prev>0))return out;
  const gross=lines.reduce((a,l)=>a+(l&&typeof l==='object'&&Number.isFinite(Number(l.amount))?Math.round(Number(l.amount)):0),0);
  if(gross>prev*PCORE_SIMPLE_BIG_FACTOR)out.push({code:'piecesimple-big',message:'This pay is more than '+PCORE_SIMPLE_BIG_FACTOR+' times the last paid piece payslip. Check the pieces and the prices against the paper tally.'});
  return out;
}

/* The payslip document fields for one person and one period. `att` = {present,late,absent[,failedDays]} counted over the
   COUNTED window only (null = none); it is ignored when the window says 'ignored'. `pol` = hrm_policies (normalised here).
   `period` = {cycle,periodStart,periodEnd[,month,label]}.
   input (typed on the screen; ctx holds the same keys as a fallback):
     manualDays   unpaid days typed for the part attendance does not count (halves; 0 up to uncountedWorkdays of the attendance window)
     manualNote   required when manualDays > 0
     other        the one manual "other" deduction, a whole rupee amount >= 0
     otherNote    required when other > 0
     loanDeduction  the installment typed for a VARIABLE loan (only read when the loan is variable)
   ctx: {today (required), loans (this person's loan records), user:{u,name}, now (ms), rev (the rev to write; default 1),
         existing (the slip being re-saved: its id, createdBy/createdAt and manualAdjustments are carried over),
         slipId, failedDays,
         Phase C (all optional; without `deductionPolicy` every figure below is exactly Phase B's):
         deductionPolicy (js/payroll-policy.js ppolPolicy output: switches on the order "other" first, then the policy's order of
           advance / loan / purchases, short pay carried to the next payslip, calculated-loan installments, the flat purchasing
           figure retired), carryIn (ppolCarryIn's {loan,purchases,fromSlipId}), purchasesDue (itemised purchases, whole rupees),
         flatPurchasing (true keeps the profile's flat purchasing figure as part of the purchases due),
         capDeductions (true, WITH deductionPolicy: advance + loan + purchases together take at most the policy's deductionCapPct (default 50) of
           grossSalary; the rest is `short`. deductionDetail.cap = {limit,applied,cutAmount}; input.capOverride {on:true,reason} skips it and is
           recorded as deductionDetail.capOverride. Without it every figure is exactly what it was),
         Phase D (only read WITH deductionPolicy; without `purchases` every figure is exactly Phase C's):
         purchases {items,credits}: the person's itemised staff purchases to bill on this payslip (js/purchases-core.js pbuySlipItems) and the
           credits for purchases voided after they were billed (pbuySlipCredits). They replace purchasesDue: the purchases due is the items
           plus what the last payslip left unpaid, less the credits (pbuyPurchasesDue); credits beyond what is due are paid out as
           `purchaseRefund`, which is added to the net and is not available to the advance, the loan or the purchases. The payslip then
           carries purchaseIds, creditIds and, when above 0, purchaseRefund, and deductionDetail.purchases the itemised lines and totals.
           Anything wrong in the lists is a problem (purchases-invalid, purchases-core-missing, purchases-core-mismatch), never a guess.}.
   Money, in order, each line rounded once: base = pay of the period; absent = round(absent days x daily rate), capped at base;
   manual = round(days x daily rate), capped so absent + manual <= base (manual is reduced first); gross = base - absent -
   manual; available = gross - purchasing - other; advance = min(balance, available); loan = min(installment, balance,
   available - advance); net = max(0, gross - advance - loan - purchasing - other). With manual = 0 and other = 0 every money
   field equals _computeOneRow's for the same inputs (tested). The daily rate (monthly basic / working days) is never rounded.
   Purchasing (flat, from the profile) and other stay SEPARATE fields.
   The result is a plain object of document fields. It also carries a NON-ENUMERABLE `problems` array of
   {code,field,message} (so spreading or saving the result never writes it): manual-days-invalid, manual-days-step,
   manual-days-over-cap, manual-note-required, other-invalid, other-note-required, other-over-pay, loan-typed-invalid. The values are already
   clamped to something safe; a caller that must refuse bad input checks `problems`. */
/* Shift timings Phase 3: the overtime a payslip pays, from ctx.overtime (hshiftOtSummary's answer, worked out by the writer or the screen from the days'
   punches and the approvals). null (no key, no money) unless the person is eligible. `pay` is a whole rupee figure already; `unread` (approvals or a day
   could not be read) means nothing is paid and the payslip says so. Garbage in a number field is treated as 0, never as money. */
function _pcoreOtIn(o){
  if(!o||typeof o!=='object'||o.eligible!==true)return null;
  const w=v=>{const n=Math.round(Number(v));return isFinite(n)&&n>0?n:0;};
  const unread=o.unread===true;
  const days=(Array.isArray(o.days)?o.days:[]).filter(x=>x&&typeof x==='object'&&typeof x.d==='string').slice(0,62)
    .map(x=>({d:x.d,computed:w(x.computed),paid:w(x.paid),status:String(x.status||''),kind:String(x.kind||'')}));
  return{
    pay:unread?0:w(o.pay),minutes:unread?0:w(o.minutes),pendingMinutes:w(o.pendingMinutes),pendingDays:w(o.pendingDays),unread,days,
    hourlyRate:Math.round((Number(o.hourlyRate)||0)*100)/100,multiplier:Number(o.multiplier)>0?Number(o.multiplier):1,countFrom:String(o.countFrom||'')
  };
}
function pcoreComputeSlip(emp,att,pol,period,input,ctx){
  emp=(emp&&typeof emp==='object')?emp:{};
  input=input||{};ctx=ctx||{};
  pol=pcorePolicy(pol);
  const pick=k=>input[k]!==undefined?input[k]:ctx[k];
  const P=(period&&period.label&&period.month)?period:(_payPeriodOf(period&&period.cycle,period&&period.periodStart)||period||{});
  const cycle=_payCycleOf(P.cycle);
  const win=pcoreAttendanceWindow(P,ctx.today,pol);
  const pcIn=_pcorePieceIn(emp,ctx);                       // Phase E: null for everyone but a piece person made with ctx.piece (then nothing below differs)
  const spIn=emp.payType==='piecesimple'?pcoreSimplePieceLines(pick('pieceSimpleLines')):null;   // simple piece pay: null for everyone else (then nothing below differs)
  const row=_computeOneRow((pcIn||spIn)?Object.assign({},emp,{basicSalary:0}):emp,pcIn||spIn||win.treatment==='ignored'?null:(att||null),pol,P);
  const problems=[];
  const bad=(code,field,message)=>problems.push({code,field,message});
  const empId=emp._id||emp.id||'';

  const basic=Number(emp.basicSalary)||0;
  const wd=row.workingDays;
  const rate=basic/wd;                                     // never rounded (D3)
  const basePay=_payProrate(basic,cycle);
  const absentDeduction=row.absentDeduction;

  // unpaid days typed by hand, for the days attendance does not count
  let manualDays=0;
  const rawDays=pick('manualDays');
  if(pcIn||spIn){
    // Phase E: a piece payslip is not paid for time, so there are no unpaid days to type (a typed value is refused, never dropped silently)
    if(rawDays!==undefined&&rawDays!==null&&rawDays!==''&&Number(rawDays)!==0)bad('piece-no-time','manualDays','Unpaid days do not apply to piece pay.');
  }else
  if(rawDays!==undefined&&rawDays!==null&&rawDays!==''){
    const n=Number(rawDays);
    if(!isFinite(n)||n<0)bad('manual-days-invalid','manualDays','Unpaid days must be 0 or more.');
    else{
      manualDays=Math.round(n*2)/2;
      if(manualDays!==n)bad('manual-days-step','manualDays','Unpaid days go in halves (0.5).');
      if(manualDays>win.uncountedWorkdays){manualDays=win.uncountedWorkdays;bad('manual-days-over-cap','manualDays','Unpaid days cannot be more than the '+win.uncountedWorkdays+' working day(s) attendance does not count.');}
    }
  }
  const manualNote=String(pick('manualNote')==null?'':pick('manualNote')).trim();
  if(manualDays>0&&!manualNote)bad('manual-note-required','manualNote','Say why these days are unpaid.');
  const manualDeduction=Math.min(Math.round(manualDays*rate),Math.max(0,basePay-absentDeduction));

  const otIn=(pcIn||spIn||emp.payType==='piece')?null:_pcoreOtIn(ctx.overtime);            // Shift timings Phase 3: null for everyone but an eligible person made with ctx.overtime (then nothing below differs)
  const otPay=otIn?otIn.pay:0;
  const grossSalary=(pcIn?pcIn.gross:spIn?spIn.gross:Math.max(0,Math.round(basePay-absentDeduction-manualDeduction)))+otPay;
  const dpol=_pcoreDedPolicy(ctx);                         // Phase C: null = the Phase B arithmetic below, untouched
  let purchasingDeduction=row.purchasingDeduction;

  // the one manual "other" line
  let otherDeductions=0;
  const rawOther=pick('other');
  if(rawOther!==undefined&&rawOther!==null&&rawOther!==''){
    const n=Number(rawOther);
    if(!isFinite(n)||n<0)bad('other-invalid','other','Other deduction must be 0 or more.');
    else otherDeductions=Math.round(n);
  }
  const otherNote=String(pick('otherNote')==null?'':pick('otherNote')).trim();
  if(otherDeductions>0&&!otherNote)bad('other-note-required','otherNote','Say what the other deduction is for.');
  // The manual "other" line cannot take more than the pay that is left after absences, unpaid days and the flat purchasing
  // deduction (review B2: purchasing 20,000 + other 20,000 on a 13,000 pay used to record 40,000 of deductions at net 0). It is
  // clamped here so the figures stay sane, and the problem makes a caller refuse to save or approve it.
  // (With the deduction policy, "other" is taken FIRST, so only the unpaid days come off before it.)
  const payAfterPurchasing=dpol?grossSalary:Math.max(0,grossSalary-purchasingDeduction);
  if(otherDeductions>payAfterPurchasing){
    bad('other-over-pay','other','The other deduction ('+otherDeductions+') is more than the pay that is left ('+payAfterPurchasing+') after unpaid days'+(dpol?'':' and purchases')+'. Lower it.');
    otherDeductions=payAfterPurchasing;
  }

  // the installment typed for a VARIABLE loan: {amount,entered} (entered = typed on this payslip; a deliberate 0 counts)
  const readTyped=()=>{
    const typed=pick('loanDeduction');
    if(typed!==undefined&&typed!==null&&typed!==''){
      const n=Number(typed);
      if(!isFinite(n)||n<0){bad('loan-typed-invalid','loanDeduction','The installment must be 0 or more.');return{amount:0,entered:false};}
      return{amount:Math.round(n),entered:true};
    }
    return{amount:0,entered:false};
  };

  let advanceDeduction,loanDeduction,loanVariable,loanEntered=false,loanScheduled,installment,loanMonthly,loanBefore,advanceBefore,ded=null;
  if(!dpol){
    const available=Math.max(0,grossSalary-purchasingDeduction-otherDeductions);
    advanceBefore=Math.max(0,Math.round(emp.advanceBalance||0));
    advanceDeduction=Math.min(Math.max(0,advanceBefore-_pcoreAdvanceDeferred(emp,ctx.advances,empId,cycle)),available);
    loanBefore=Math.max(0,Math.round(emp.loanBalance||0));
    loanMonthly=Math.max(0,Math.round(emp.loanMonthlyDeduction||0));
    loanVariable=loanBefore>0&&loanMonthly<=0;
    installment=loanMonthly>0?_payProrate(loanMonthly,cycle):0;
    loanScheduled=installment;
    if(loanVariable){
      loanScheduled=0;
      const t=readTyped();
      if(t.entered){loanScheduled=t.amount;loanEntered=true;}
    }
    loanDeduction=Math.max(0,Math.min(loanScheduled,loanBefore,available-advanceDeduction));
  }else{
    /* Phase C. The order: "other" first (the owner typed it for this payslip), then the policy's order of advance, loan and
       purchases (ppolAllocate), each taking what it is due or what is left. The loan is due its scheduled installment plus the
       shortfall the last PAID payslip carried (ctx.carryIn = ppolCarryIn's answer), never more than the balance. Purchases are due
       the carried shortfall plus ctx.purchasesDue (the itemised purchases of Phase D, 0 until then) plus, only when
       ctx.flatPurchasing is true, the profile's flat figure (retired by default: the box is gone from the form). A short pay is
       never an error: what could not be taken is `short`, recorded for the next payslip. */
    const carry=ctx.carryIn&&typeof ctx.carryIn==='object'?ctx.carryIn:{};
    const carryLoan=_pcoreInt0(carry.loan),carryPur=_pcoreInt0(carry.purchases);
    const available=Math.max(0,grossSalary-otherDeductions);
    advanceBefore=Math.max(0,Math.round(emp.advanceBalance||0));
    const advDeferred=_pcoreAdvanceDeferred(emp,ctx.advances,empId,cycle);
    loanBefore=Math.max(0,Math.round(emp.loanBalance||0));
    const side=_pcoreLoanSide(emp,ctx.loans,empId);
    loanMonthly=side.monthly;
    loanVariable=loanBefore>0&&loanMonthly<=0&&!side.pausedOnly;   // a PAUSED loan is not "variable": it takes nothing (decision D12)
    installment=loanMonthly>0?_payProrate(loanMonthly,cycle):0;
    // Calculated loans: the part of the installment above what those loans still owe is not asked for (the last installment of a loan
    // is its remainder). It is NOT moved to another loan, and what the employee balance holds above the loan records stays unasked.
    if(side.calc){
      const excess=Math.max(0,_payProrate(side.calcMonthly,cycle)-side.calcRemaining);
      if(excess>0)installment=Math.max(0,installment-excess);
    }
    loanScheduled=installment;
    if(loanVariable){
      loanScheduled=0;
      const t=readTyped();
      if(t.entered){loanScheduled=t.amount;loanEntered=true;}
    }
    // with active loan records the due amount (the installment plus what an earlier payslip left) can never exceed what they can take
    const recCap=side.calc?side.calcRemaining+side.legacyRemaining:Infinity;
    const loanDue=side.pausedOnly?0:Math.min(loanBefore,loanScheduled+carryLoan,recCap);
    const flatKept=ctx.flatPurchasing===true;
    const flatDue=flatKept?row.purchasingDeduction:0;
    let purDue=_pcoreInt0(ctx.purchasesDue)+carryPur+flatDue,purOut=null;
    // Phase D: the itemised purchases and credits (pbuyPurchasesDue is THE definition of what they make due, js/purchases-core.js).
    const purIn=_pcorePurIn(ctx.purchases);
    if(purIn){
      purIn.bad.forEach(m=>bad('purchases-invalid','purchases',m));
      const r=typeof pbuyPurchasesDue==='function'?pbuyPurchasesDue(purIn.itemsTotal,carryPur,purIn.creditsTotal,flatDue):null;
      const ok0=x=>typeof x==='number'&&isFinite(x)&&Math.floor(x)===x&&x>=0;
      const grossDue=purIn.itemsTotal+carryPur+flatDue;
      if(!r)bad('purchases-core-missing','purchases','The purchases could not be worked out (js/purchases-core.js is not loaded). Reload the page.');
      else if(!(r.ok!==false&&ok0(r.due)&&ok0(r.creditsOffset)&&ok0(r.refund)&&r.creditsOffset===Math.min(purIn.creditsTotal,grossDue)&&r.due===grossDue-r.creditsOffset&&r.creditsOffset+r.refund===purIn.creditsTotal))
        bad('purchases-core-mismatch','purchases','The purchases figures do not add up (due '+r.due+', credits offset '+r.creditsOffset+', refund '+r.refund+'). Nothing was saved.');
      else if(!purIn.bad.length){
        purDue=r.due;
        purOut={items:purIn.items,itemsTotal:purIn.itemsTotal,credits:purIn.credits,creditsTotal:purIn.creditsTotal,creditsOffset:r.creditsOffset,refund:r.refund,
          waitingItems:purIn.waitingItems,waitingCredits:purIn.waitingCredits};
      }
    }
    // The deduction cap: advance + loan + purchases together never take more than the policy's percent of THIS payslip's gross (grossSalary:
    // pay after unpaid days and lates plus overtime, or the piece gross). "Other" and the absence deductions are outside it. What the cap
    // cuts is cut in the policy's order (the last line first) and lands in each line's `short`, so nothing is lost. An owner's override
    // (input.capOverride = {on:true,reason}) skips it and is recorded. Opt-in: only a caller that passes ctx.capDeductions===true gets the cap
    // (the frozen golden fixtures never do, so their slips stay byte for byte; the screens and the writer always do).
    const dueItems={advance:{due:Math.max(0,advanceBefore-advDeferred)},loan:{due:loanDue},purchases:{due:purDue}};
    let alloc=ppolAllocate(available,dueItems,dpol);
    const capRaw=pick('capOverride');
    const capReason=capRaw&&typeof capRaw==='object'&&capRaw.on===true&&typeof capRaw.reason==='string'?capRaw.reason.trim():'';
    const capIn=ctx.capDeductions===true&&typeof ppolCapLimit==='function'?ppolCapLimit(grossSalary,dpol):{on:false,limit:0};
    let capOut=null;
    if(capIn.on){
      const sum0=alloc.advance.taken+alloc.loan.taken+alloc.purchases.taken;
      if(capReason)capOut={limit:capIn.limit,pct:capIn.pct,applied:false,cutAmount:0,override:{reason:capReason}};
      else{
        if(sum0>capIn.limit)alloc=ppolAllocate(Math.min(available,capIn.limit),dueItems,dpol);
        const cut=sum0-(alloc.advance.taken+alloc.loan.taken+alloc.purchases.taken);
        capOut={limit:capIn.limit,pct:capIn.pct,applied:cut>0,cutAmount:cut};
      }
    }
    advanceDeduction=alloc.advance.taken;
    loanDeduction=alloc.loan.taken;
    purchasingDeduction=alloc.purchases.taken;
    // a paused loan asks for nothing now, but what an earlier payslip left unpaid is not forgiven: it waits for the resume
    const loanShort=side.pausedOnly?Math.min(carryLoan,loanBefore):alloc.loan.short;
    ded={order:alloc.order,cap:capOut,advDeferred,side,flatKept,flatDue,carryLoan,carryPur,carryFrom:String(carry.fromSlipId||''),loanDue,purDue,
      advance:alloc.advance,loan:Object.assign({},alloc.loan,{short:loanShort}),purchases:alloc.purchases,pur:purOut};
  }
  const totalDeductions=advanceDeduction+loanDeduction+purchasingDeduction+otherDeductions;
  // Phase D: a refund (credits above everything due) is paid out ON TOP of the net: it was never available to the three deductions.
  const purRefund=ded&&ded.pur?ded.pur.refund:0;
  const netPayable=Math.max(0,Math.round(grossSalary-totalDeductions))+purRefund;

  // attendance snapshot
  const failed=[];
  (Array.isArray(ctx.failedDays)?ctx.failedDays:(att&&Array.isArray(att.failedDays)?att.failedDays:[])).forEach(d=>{
    if(_pcoreOk(d)&&win.countedFrom&&d>=win.countedFrom&&d<=win.countedTo&&failed.indexOf(d)<0)failed.push(d);
  });
  failed.sort();
  const attendance=(pcIn||spIn)?{      // Phase E: a piece payslip is not paid for time; the same keys, nothing counted
    treatment:'piece',countsFrom:'',countedFrom:'',countedTo:'',uncountedFrom:'',uncountedTo:'',tracked:false,
    manualDays:0,manualNote:'',manualDeduction:0,failedDays:[]
  }:{
    treatment:win.treatment,countsFrom:win.countsFrom,
    countedFrom:win.countedFrom,countedTo:win.countedTo,uncountedFrom:win.uncountedFrom,uncountedTo:win.uncountedTo,
    tracked:String(emp.k40UserId==null?'':emp.k40UserId).trim()!=='',
    manualDays,manualNote:manualDays>0?manualNote:'',manualDeduction,failedDays:failed
  };
  // Manual attendance correction: the days of this payslip's period that were corrected by hand (the key exists only when there are some)
  if(!pcIn&&!spIn&&att&&Array.isArray(att.corrDays)&&att.corrDays.length)attendance.correctedDays=att.corrDays.map(x=>x.d).filter(d=>_pcoreOk(d)&&win.countedFrom&&d>=win.countedFrom&&d<=win.countedTo);
  // Leave management: the days of this payslip's period on approved leave (the key exists only when there are some). Leave (requested, or taken automatically for an absence with no request: auto) is already out of att.absent, so it is
  // not deducted. Stored so the payslip can say why the absent count is lower.
  if(!pcIn&&!spIn&&att&&Array.isArray(att.leaveDays)&&att.leaveDays.length){
    const ld=att.leaveDays.filter(x=>x&&_pcoreOk(x.d)&&win.countedFrom&&x.d>=win.countedFrom&&x.d<=win.countedTo).map(x=>({d:x.d,t:String(x.t||''),paid:!!x.paid,half:!!x.half,worked:!!x.worked,...(x.auto?{auto:true}:{})}));
    if(ld.length)attendance.leaveDays=ld;
  }
  const loanAfter=loanBefore-loanDeduction;
  const deductionDetail={
    advance:{balanceBefore:advanceBefore,deducted:advanceDeduction,balanceAfter:advanceBefore-advanceDeduction,carried:advanceBefore-advanceDeduction},
    loan:{
      installment:loanVariable?loanScheduled:installment,balanceBefore:loanBefore,balanceAfter:loanAfter,
      monthsLeft:(loanVariable||loanMonthly<=0)?null:(loanAfter<=0?0:Math.ceil(loanAfter/loanMonthly)),
      legacy:_pcoreLoansLegacy(ctx.loans,empId),variable:loanVariable
    },
    purchases:{flat:purchasingDeduction,items:[]},
    other:{amount:otherDeductions,note:otherDeductions>0?otherNote:''}
  };

  if(loanVariable)deductionDetail.loan.entered=loanEntered;     // only a variable loan carries it (the shape of every other slip is unchanged)
  if(ded){
    // Phase C snapshot: the order used, and per line what was scheduled, carried in, due, taken and left unpaid (`short`, which the
    // next payslip picks up through ppolCarryIn). `flags` names every line that is short, so a screen can say it in words.
    deductionDetail.order=ded.order.slice();
    deductionDetail.advance.due=ded.advance.due;deductionDetail.advance.short=ded.advance.short;if(ded.advDeferred>0)deductionDetail.advance.deferred=ded.advDeferred;
    Object.assign(deductionDetail.loan,{scheduled:loanScheduled,carriedIn:ded.carryLoan,due:ded.loanDue,short:ded.loan.short,
      calc:ded.side.calc,source:ded.side.source});
    if(ded.side.pausedOnly)deductionDetail.loan.paused=true;
    deductionDetail.purchases={flat:ded.flatDue,flatRetired:!ded.flatKept,items:ded.pur?ded.pur.items:[],carriedIn:ded.carryPur,due:ded.purDue,short:ded.purchases.short};
    if(ded.pur)Object.assign(deductionDetail.purchases,{itemsTotal:ded.pur.itemsTotal,credits:ded.pur.credits,creditsTotal:ded.pur.creditsTotal,
      creditsOffset:ded.pur.creditsOffset,refund:ded.pur.refund});
    // F2: purchases/credits that did not fit this payslip's cap and wait for the next one (only present when there are some)
    if(ded.pur&&(ded.pur.waitingItems>0||ded.pur.waitingCredits>0))deductionDetail.purchases.waiting={items:ded.pur.waitingItems,credits:ded.pur.waitingCredits};
    deductionDetail.carryIn={loan:ded.carryLoan,purchases:ded.carryPur,fromSlipId:ded.carryFrom};
    const flags=[];
    if(ded.advance.short>0)flags.push('advance-carried');
    if(ded.loan.short>0)flags.push('loan-short');
    if(ded.purchases.short>0)flags.push('purchases-short');
    if(ded.cap){
      deductionDetail.cap={limit:ded.cap.limit,pct:ded.cap.pct,applied:ded.cap.applied,cutAmount:ded.cap.cutAmount};
      if(ded.cap.override)deductionDetail.capOverride={reason:ded.cap.override.reason};
      if(ded.cap.applied)flags.push('cap-applied');
    }
    deductionDetail.flags=flags;
  }
  const runId=_payRunId(P);
  const ex=ctx.existing&&typeof ctx.existing==='object'?ctx.existing:null;
  const user=ctx.user||{};
  const doc={
    id:ctx.slipId||(ex&&(ex._id||ex.id))||_paySlipId(runId,empId),
    payrollRunId:runId,
    month:P.month,cycle:P.cycle,periodStart:P.periodStart,periodEnd:P.periodEnd,periodLabel:P.label,
    employeeId:empId,employeeName:row.employeeName||'',designation:row.designation,department:row.department,paygrade:row.paygrade,
    basicSalary:row.basicSalary,monthlyBasic:pcIn?pcIn.ref:row.monthlyBasic,
    workingDays:wd,presentDays:row.presentDays,lateDays:row.lateDays,lateAbsentEquivalent:row.lateAbsentEquivalent,
    effectiveAbsentDays:row.effectiveAbsentDays,actualAbsentDays:row.actualAbsentDays,dailyRate:row.dailyRate,
    absentDeduction,grossSalary,advanceDeduction,loanDeduction,
    // the "installment not entered" flag of the old flow (Phase A, M4): set while a variable loan has NO installment typed for this
    // payslip, cleared once one is (a deliberate 0 included) so "Pay selected" does not skip a payslip the owner has dealt with.
    // deductionDetail.loan.variable stays true for display.
    loanVariable:loanVariable&&!loanEntered,purchasingDeduction,otherDeductions,
    totalDeductions,netPayable,
    status:'draft',paidVia:'',paidOn:'',paidBy:'',notes:'',
    manualAdjustments:ex&&Array.isArray(ex.manualAdjustments)?ex.manualAdjustments.slice():[],
    // Phase B additions
    rev:_pcoreIntIn(ctx.rev,1,1e9,1),
    createdVia:'individual',
    createdBy:(ex&&ex.createdBy)||user.u||'',createdAt:(ex&&ex.createdAt)||ctx.now||0,
    updatedBy:user.u||'',updatedAt:ctx.now||0,
    payDay:pcorePayDay(P,pol),payType:pcIn?'piece':spIn?'piecesimple':'fixed',
    approvedBy:null,approvedByName:null,approvedAt:null,
    otherNote:otherDeductions>0?otherNote:'',
    attendance,deductionDetail
  };
  // Shift timings Phase 2: the early-leave and missing-punch-out counts and the whole days they cost (keys exist only when templates were in force)
  if(row.earlyLeaves!==undefined){
    doc.earlyLeaves=row.earlyLeaves;doc.missingOuts=row.missingOuts;
    doc.earlyAbsentEquivalent=row.earlyAbsentEquivalent;doc.missingOutAbsentEquivalent=row.missingOutAbsentEquivalent;
    if(row.excusesUnread)doc.excusesUnread=true;
  }
  // Shift timings Phase 3: the overtime line. Keys exist only when overtime paid something, is waiting for approval, or could not be read, so a payslip
  // of anyone else is exactly what it was. grossSalary above already includes overtimePay.
  if(otIn&&(otIn.pay>0||otIn.pendingMinutes>0||otIn.unread)){
    doc.overtimePay=otIn.pay;doc.overtimeMinutes=otIn.minutes;
    doc.overtime={hourlyRate:otIn.hourlyRate,multiplier:otIn.multiplier,countFrom:otIn.countFrom,pendingMinutes:otIn.pendingMinutes,pendingDays:otIn.pendingDays,days:otIn.days};
    if(otIn.unread)doc.overtimeUnread=true;
  }
  // Phase D: which purchases and credits this payslip itemised (mark paid bills exactly these), and the refund it pays out.
  if(ded&&ded.pur){
    doc.purchaseIds=ded.pur.items.map(x=>x.id);
    doc.creditIds=ded.pur.credits.map(x=>x.id);
    if(ded.pur.refund>0)doc.purchaseRefund=ded.pur.refund;
  }
  // Phase E: what a piece payslip adds (only when it was made with ctx.piece), and its refusals (ppieceSlipProblems is THE list)
  if(pcIn){
    doc.pieceLines=pcIn.lines;doc.pieceGross=pcIn.sum;doc.pieceAdjustment=pcIn.adj;doc.piecePassIds=pcIn.passIds;
    doc.pieceUnrated=pcIn.unrated;doc.pieceAttention=pcIn.attention;doc.pieceBasis='issue';doc.pieceAliasKey=pcIn.aliasKey;
    const pr=typeof ppieceSlipProblems==='function'
      ?ppieceSlipProblems(doc,Object.assign({},emp,{_id:empId}),{periodStart:P.periodStart,periodEnd:P.periodEnd},{aliasMap:pcIn.aliasMap}):null;
    if(!pr)bad('piece-core-missing','piece','The piece pay could not be worked out (js/piece-core.js is not loaded). Reload the page.');
    else{
      pr.refuse.forEach(c=>bad(c,'piece',PCORE_PIECE_TEXT[c]||('Piece pay: '+c)));
      doc.pieceFlags=pr.warn.slice();
    }
  }
  // Simple piece pay: the typed lines and their sum (only a piecesimple payslip carries these keys); a bad line is a problem, so nothing is saved
  if(spIn){
    doc.pieceSimpleLines=spIn.lines;doc.pieceSimpleGross=spIn.gross;
    spIn.problems.forEach(q=>bad(q.code,q.field,q.message));
    // A payslip of Rs 0 can only be approved with a typed reason (pcoreSimpleNeedsZeroReason): the reason is kept on the slip, only while the gross is 0
    const zr=String(pick('zeroPayReason')==null?'':pick('zeroPayReason')).replace(/\s+/g,' ').trim();
    if(spIn.ok&&spIn.gross===0&&zr){
      if(zr.length<PCORE_SIMPLE_MIN_REASON)bad('piecesimple-zero-reason','zeroPayReason','The reason for a payslip of PKR 0 must be at least '+PCORE_SIMPLE_MIN_REASON+' characters.');
      else if(zr.length>PCORE_SIMPLE_MAX_REASON)bad('piecesimple-zero-reason','zeroPayReason','The reason for a payslip of PKR 0 is longer than '+PCORE_SIMPLE_MAX_REASON+' characters.');
      else doc.zeroPayReason=zr;
    }
  }
  Object.defineProperty(doc,'problems',{value:problems,enumerable:false,writable:true,configurable:true});
  return doc;
}
