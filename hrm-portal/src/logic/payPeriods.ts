// @ts-nocheck
// Pay periods, ids, overlap, the allocation helpers and `_computeOneRow`: a mechanical copy of the named top-level declarations of js/hrm.js (Dec 2026 pay cycles,
// shift timings Phase 3). Two changes only: `export` on each declaration, and the three cross-file helpers of hrm-shifts.js (`hshiftExemptFromDeductions`,
// `hshiftEarlyMissingEq`, `_attLatesPerDay`) are the small shims below, which call src/logic/shifts.ts and fill any shift key a normalised payroll policy
// lacks from the policies the page has loaded (hshiftPoliciesFor reads the global `hrmPolicies`; here that global is `setLoadedPolicies`).
// Type checking is off so the file stays comparable with the original; tests/payroll.parity.test.ts loads the ORIGINAL functions in a vm and compares.
import * as sh from './shifts'
import { memoBy } from './dayMemo'

let _loadedPolicies = null
/** The page's loaded hrm_policies/main (hrm.js `hrmPolicies`). Call it once the policy document is read; null falls back to the shipped defaults. */
export function setLoadedPolicies(p) { _loadedPolicies = p && typeof p === 'object' ? p : null }
export function getLoadedPolicies() { return _loadedPolicies }
const HSHIFT_POLICY_KEYS = ['shiftTemplatesActive', 'shiftTemplatesFrom', 'shiftTemplates', 'lateCountBeforeAbsent', 'earlyLeaveCountBeforeAbsent', 'missingOutCountBeforeAbsent', 'earlyLeaveDeductFrom', 'earlyLeaveMaxMinutes', 'defaultShiftStart', 'defaultShiftEnd', 'lateGraceMinutes', 'lateCutoffActive',
  'holidays', 'overtimeActive', 'overtimeFrom', 'otThresholdMinutes', 'otRoundMinutes', 'otDailyCapMinutes', 'otOffDayCapMinutes', 'otMultiplier', 'otMinGrade', 'otCountFrom', 'lunchMinutes', 'managerialExemptFromDeductions', 'workingDaysPerMonth']
// hshiftPoliciesFor
export function hshiftPoliciesFor(policies) {
  const p = policies && typeof policies === 'object' ? policies : {}
  if (p.templates && p.rawDefaultStart !== undefined) return p
  const loaded = _loadedPolicies || HRM_DEFAULT_POLICIES || {}
  let missing = false
  HSHIFT_POLICY_KEYS.forEach((k) => { if (p[k] === undefined && loaded[k] !== undefined) missing = true })
  if (!missing) return p
  const out = Object.assign({}, p)
  HSHIFT_POLICY_KEYS.forEach((k) => { if (out[k] === undefined && loaded[k] !== undefined) out[k] = loaded[k] })
  return out
}
const hshiftExemptFromDeductions = (emp, policies, dateStr) => sh.exemptFromDeductions(emp, hshiftPoliciesFor(policies), dateStr)
const hshiftEarlyMissingEq = (att, policies, dayForCount) => sh.earlyMissingEq(att, hshiftPoliciesFor(policies), dayForCount)
// _attLatesPerDay
export function _attLatesPerDay(policies, dateStr) {
  const pol = policies || _loadedPolicies || HRM_DEFAULT_POLICIES
  return sh.lateCount(hshiftPoliciesFor(pol), dateStr)
}
export const HRM_DEFAULT_POLICIES={
  workingDaysPerMonth:26,
  defaultShiftStart:"09:00",
  defaultShiftEnd:"17:00",
  lateGraceMinutes:30,
  lateCountBeforeAbsent:3,
  absentDeductionFormula:"salary_div_workingdays",
  paygrades:{
    P1:{label:"P1",salaryMin:0,     salaryMax:35000,  incrementPercent:8, active:false},
    P2:{label:"P2",salaryMin:35001, salaryMax:50000,  incrementPercent:10,active:false},
    P3:{label:"P3",salaryMin:50001, salaryMax:70000,  incrementPercent:12,active:false},
    P4:{label:"P4",salaryMin:70001, salaryMax:100000, incrementPercent:15,active:false},
    P5:{label:"P5",salaryMin:100001,salaryMax:999999, incrementPercent:20,active:false}
  },
  autoIncrementActive:false,
  // Phase B (individual payroll). payrollStartDate: nobody is asked for pay before it. attendanceCountsFrom: blank =
  // attendance is never counted (no absence is deducted; unpaid days are typed on the payslip). Pay days: monthly = day of
  // the NEXT month; fortnightly first half = day of the SAME month; fortnightly second half = day of the NEXT month;
  // weekly = weekday (0=Sun..6=Sat) after the period's Sunday.
  payrollStartDate:'2026-11-01',
  attendanceCountsFrom:'',
  payDayMonthly:5,
  payDayFortnightlyFirst:15,
  payDayFortnightlySecond:5,
  payDayWeeklyWeekday:2
};
export const HRM_PAY_CYCLES={
  monthly:{key:'monthly',label:'Monthly',noun:'Month',adj:'monthly',num:1,den:1,listLen:12},
  fortnightly:{key:'fortnightly',label:'15 days',noun:'Period',adj:'15-day',num:1,den:2,listLen:24},
  weekly:{key:'weekly',label:'Weekly',noun:'Week',adj:'weekly',num:12,den:52,listLen:26}
};
export const _PAY_MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export const _PAY_DAY_RE=/^\d{4}-\d{2}-\d{2}$/;
// toLocaleDateString builds a whole Intl formatter on every call (about a tenth of a millisecond or more), and a payroll plan asks for the same few month labels thousands of times
const _payMonthLabelCalc=monthKey=>{
  const[y,m]=monthKey.split('-').map(Number);
  return new Date(y,m-1,1).toLocaleDateString('en-GB',{month:'long',year:'numeric'});
};
const _payMonthLabelOf=memoBy(_payMonthLabelCalc);
export function _payrollMonthLabel(monthKey){
  if(!monthKey)return'—';
  return typeof monthKey==='string'?_payMonthLabelOf(monthKey):_payMonthLabelCalc(monthKey);
}
export function _payCycleOf(x){
  const raw=(x&&typeof x==='object')?x.payCycle:x;
  const k=String(raw==null?'':raw).trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(HRM_PAY_CYCLES,k)?k:'monthly';
}
const _payDayNumOf=memoBy(k=>{
  if(!_PAY_DAY_RE.test(k))return NaN;
  const[y,m,d]=k.split('-').map(Number);
  const t=Date.UTC(y,m-1,d),c=new Date(t);
  if(c.getUTCFullYear()!==y||c.getUTCMonth()!==m-1||c.getUTCDate()!==d)return NaN;
  return Math.round(t/86400000);
});
export function _payDayNum(k){ // days since 1970-01-01, NaN for anything that is not a real calendar day
  if(typeof k!=='string')return NaN;
  return _payDayNumOf(k);
}
const _payDayKeyOf=memoBy(n=>new Date(n*86400000).toISOString().slice(0,10));
export function _payDayKey(n){return typeof n==='number'&&isFinite(n)?_payDayKeyOf(n):new Date(n*86400000).toISOString().slice(0,10);}
export function _payAddDays(k,n){const v=_payDayNum(k);return isNaN(v)?'':_payDayKey(v+n);}
const _payDowOf=memoBy(v=>new Date(v*86400000).getUTCDay());
export function _payDow(k){const v=_payDayNum(k);return isNaN(v)?-1:_payDowOf(v);} // 0=Sun
export function _payMonthLastDay(y,m){return new Date(Date.UTC(y,m,0)).getUTCDate();} // m is 1-12
export function _payTodayPkt(at){const t=at==null?Date.now():+at;return _payDayKey(Math.floor((t+5*3600000)/86400000));}
export function _payMakePeriod(cycle,start,end){
  const p={cycle,periodStart:start,periodEnd:end,month:start.slice(0,7)};
  p.label=_payPeriodLabel(p);
  return p;
}
export function _payPeriodOf(cycle,dayKey){
  const c=_payCycleOf(cycle),n=_payDayNum(dayKey);
  if(isNaN(n))return null;
  const k=_payDayKey(n),y=k.slice(0,4),m=k.slice(5,7),d=Number(k.slice(8,10));
  const last=String(_payMonthLastDay(Number(y),Number(m))).padStart(2,'0');
  if(c==='weekly'){
    const back=(new Date(n*86400000).getUTCDay()+6)%7; // Monday = 0
    return _payMakePeriod(c,_payDayKey(n-back),_payDayKey(n-back+6));
  }
  if(c==='fortnightly')return d<=15?_payMakePeriod(c,`${y}-${m}-01`,`${y}-${m}-15`):_payMakePeriod(c,`${y}-${m}-16`,`${y}-${m}-${last}`);
  return _payMakePeriod(c,`${y}-${m}-01`,`${y}-${m}-${last}`);
}
export function _payPeriodList(cycle,todayKey){
  const c=_payCycleOf(cycle);
  let p=_payPeriodOf(c,todayKey||_payTodayPkt());
  const out=[];
  for(let i=0;p&&i<HRM_PAY_CYCLES[c].listLen;i++){out.push(p);p=_payPeriodOf(c,_payAddDays(p.periodStart,-1));}
  return out;
}
export function _payPeriodLabel(p){
  if(!p||_payBadDay(p.periodStart)||_payBadDay(p.periodEnd))return'—';
  if(_payCycleOf(p.cycle)==='monthly')return _payrollMonthLabel(p.periodStart.slice(0,7));
  const[y1,m1,d1]=p.periodStart.split('-').map(Number),[y2,m2,d2]=p.periodEnd.split('-').map(Number);
  if(y1===y2&&m1===m2)return`${d1}–${d2} ${_PAY_MON[m1-1]} ${y1}`;
  if(y1===y2)return`${d1} ${_PAY_MON[m1-1]} – ${d2} ${_PAY_MON[m2-1]} ${y1}`;
  return`${d1} ${_PAY_MON[m1-1]} ${y1} – ${d2} ${_PAY_MON[m2-1]} ${y2}`;
}
export function _payBadDay(k){return isNaN(_payDayNum(k));}
export function _payProrate(amount,cycle){
  const c=HRM_PAY_CYCLES[_payCycleOf(cycle)];
  return Math.round((Number(amount)||0)*c.num/c.den);
}
export function _payBase(basic,cycle){return _payProrate(basic,cycle);} // what one period of this cycle pays
export function _payOverlap(a,b){
  return !!(a&&b&&a.periodStart<=b.periodEnd&&b.periodStart<=a.periodEnd);
}
export function _payDocPeriod(doc){
  if(!doc)return null;
  if(doc.cycle&&!_payBadDay(doc.periodStart)&&!_payBadDay(doc.periodEnd))return _payMakePeriod(_payCycleOf(doc.cycle),doc.periodStart,doc.periodEnd);
  if(/^\d{4}-\d{2}$/.test(String(doc.month||'')))return _payPeriodOf('monthly',doc.month+'-01');
  return null;
}
export function _paySamePeriod(a,b){return !!(a&&b&&a.cycle===b.cycle&&a.periodStart===b.periodStart);}
export function _payRunId(period){return`${period.cycle}_${period.periodStart}`;}
export function _paySlipId(runId,employeeId){return`${runId}_${String(employeeId).replace(/\//g,'_')}`;}
export function _payFileKey(period){return _payCycleOf(period&&period.cycle)==='monthly'?period.month:`${period.cycle}-${period.periodStart}`;}
export function _payBasicNote(cycle){
  const c=_payCycleOf(cycle);
  if(c==='fortnightly')return'half of the monthly basic';
  if(c==='weekly')return'12/52 of the monthly basic';
  return'';
}
export function _payIsOutside(s){return!!s&&s.paidExternally===true;}
export function _paySamePeriodPaid(employeeId,period,slips){
  return(slips||[]).filter(s=>{
    if(!s||s.employeeId!==employeeId||s.status!=='paid')return false;
    const sp=_payDocPeriod(s);
    return !!sp&&_paySamePeriod(sp,period);
  });
}
export function _payPaidOverlaps(employeeId,period,slips){
  return(slips||[]).filter(s=>{
    if(!s||s.employeeId!==employeeId||s.status!=='paid')return false;
    const sp=_payDocPeriod(s);
    return !!sp&&!_paySamePeriod(sp,period)&&_payOverlap(sp,period);
  });
}
export function _computeOneRow(emp,att,policies,period){
  const cycle=period?_payCycleOf(period.cycle):'monthly';
  const wd=(policies&&policies.workingDaysPerMonth)||26;
  const present=att?(att.present||0):0;
  const late=att?(att.late||0):0;
  const actualAbsent=att?(att.absent||0):0;
  const periodEndDay=(period&&period.periodEnd)||_payTodayPkt();
  // Shift timings Phase 3: a grade at or above otMinGrade is exempt from the three attendance deductions when managerialExemptFromDeductions is on
  // (and templates are in force); off, this is false and nothing below changes
  const exempt=typeof hshiftExemptFromDeductions==='function'&&hshiftExemptFromDeductions(emp,policies,periodEndDay);
  const lateAbsentEquivalent=exempt?0:Math.floor(late/_attLatesPerDay(policies,periodEndDay));
  // Shift timings Phase 2: whole absent days from early leaves and missing punch-outs (zero, and no extra keys, unless templates are in force)
  const em=typeof hshiftEarlyMissingEq==='function'?hshiftEarlyMissingEq(att,policies,periodEndDay):null;
  const earlyAbsentEquivalent=em&&!exempt?em.earlyEq:0,missingOutAbsentEquivalent=em&&!exempt?em.missingOutEq:0;
  const effectiveAbsentDays=actualAbsent+lateAbsentEquivalent+earlyAbsentEquivalent+missingOutAbsentEquivalent;
  // What the period pays. The daily rate is always the MONTHLY figure over the
  // policy's working days, so a day costs the same on every cycle.
  const basePay=_payBase(emp.basicSalary||0,cycle);
  const dailyRate=(emp.basicSalary||0)/wd;
  const absentDeduction=Math.min(Math.round(effectiveAbsentDays*dailyRate),basePay);
  const grossSalary=Math.max(0,Math.round(basePay-absentDeduction));
  // Purchasing is a monthly figure: charged in proportion on a shorter cycle.
  const purchasingDeduction=Math.max(0,_payProrate(emp.purchasingDeduction||0,cycle));
  const otherDeductions=0;
  // What the pay can still carry once purchasing/other are taken: the advance
  // goes first, then the loan. Neither is taken beyond its balance or the pay,
  // and what is taken is exactly what the balances drop by when it is paid.
  const available=Math.max(0,grossSalary-purchasingDeduction-otherDeductions);
  const advanceBalance=Math.max(0,Math.round(emp.advanceBalance||0));
  const advanceDeduction=Math.min(advanceBalance,available);
  const loanBalance=Math.max(0,Math.round(emp.loanBalance||0));
  const loanMonthly=Math.max(0,Math.round(emp.loanMonthlyDeduction||0));
  const installment=loanMonthly>0?_payProrate(loanMonthly,cycle):0;
  const loanDeduction=Math.max(0,Math.min(installment,loanBalance,available-advanceDeduction));
  // A loan with no fixed installment is "variable": the owner types the amount on the payslip.
  const loanVariable=loanBalance>0&&loanMonthly<=0;
  const totalDeductions=advanceDeduction+loanDeduction+purchasingDeduction+otherDeductions;
  const netPayable=Math.max(0,Math.round(grossSalary-totalDeductions));
  const row={
    employeeId:emp._id,
    employeeName:emp.name,
    designation:emp.designation||'',
    department:emp.department||'',
    paygrade:emp.paygrade||'',
    basicSalary:cycle==='monthly'?(emp.basicSalary||0):basePay,
    workingDays:wd,
    presentDays:present,
    lateDays:late,
    lateAbsentEquivalent,
    effectiveAbsentDays,
    actualAbsentDays:actualAbsent,
    dailyRate:Math.round(dailyRate),
    absentDeduction,
    grossSalary,
    advanceDeduction,
    loanDeduction,
    purchasingDeduction,
    otherDeductions,
    totalDeductions,
    netPayable,
    k40UserId:emp.k40UserId||'',
    monthlyBasic:emp.basicSalary||0,
    cycle,
    loanVariable
  };
  if(em&&em.has){
    row.earlyLeaves=att.early||0;
    row.missingOuts=att.missingOut||0;
    row.earlyAbsentEquivalent=earlyAbsentEquivalent;
    row.missingOutAbsentEquivalent=missingOutAbsentEquivalent;
    if(em.unread)row.excusesUnread=true;
  }
  // Manual attendance correction: the days of this period that were corrected by hand (the key exists only when there are some)
  if(att&&Array.isArray(att.corrDays)&&att.corrDays.length)row.correctedDays=att.corrDays.map(x=>x.d);
  // Leave management: the days of this period on approved leave (the key exists only when there are some; paid leave is already out of `actualAbsentDays`)
  if(att&&Array.isArray(att.leaveDays)&&att.leaveDays.length)row.leaveDays=att.leaveDays.map(x=>({d:x.d,t:x.t,paid:!!x.paid,half:!!x.half,worked:!!x.worked,...(x.auto?{auto:true}:{})}));
  return row;
}
export function _payPlain(x){const n=Number(x);return isFinite(n)&&n>0?n:0;}
export function _payR2(n){return Math.round(n*100)/100;}
export function _payAppliedOf(s){
  const a=s&&s.applied;
  return{advance:a&&typeof a.advance==='number'?a.advance:_payPlain(s&&s.advanceDeduction),
         loan:a&&typeof a.loan==='number'?a.loan:_payPlain(s&&s.loanDeduction)};
}
export function _payRunTotals(slips){
  const list=slips||[];
  const sum=f=>list.reduce((a,x)=>a+(x[f]||0),0);
  const paid=list.filter(x=>x.status==='paid');
  return{
    totalEmployees:list.length,
    totalGrossSalary:sum('grossSalary'),
    totalDeductions:sum('totalDeductions'),
    totalNetPayable:sum('netPayable'),
    totalAdvanceCleared:paid.reduce((a,x)=>a+_payAppliedOf(x).advance,0),
    totalLoanCleared:paid.reduce((a,x)=>a+_payAppliedOf(x).loan,0)
  };
}
export function _payOldestFirst(list){
  return list.slice().sort((a,b)=>((a.approvedAt||0)-(b.approvedAt||0))||String(a._id).localeCompare(String(b._id)));
}
export function _payLeft(d,fullField){
  if(!d)return 0;
  const r=d.remainingBalance;
  return _payPlain(r===undefined||r===null?d[fullField]:r);
}
export function _payLoanTargets(docs,employeeId){
  return _payOldestFirst((docs||[]).filter(l=>l&&l.employeeId===employeeId&&l.status==='active'&&_payLeft(l,'totalAmount')>0)
    .map(l=>Object.assign({},l,{remainingBalance:_payLeft(l,'totalAmount')})));
}
export function _payAdvanceTargets(docs,employeeId,clearedAt){
  return _payOldestFirst((docs||[]).filter(a=>a&&a.employeeId===employeeId&&(a.status==='approved'||a.status==='paid')&&_payLeft(a,'amount')>0&&(!clearedAt||(a.approvedAt||0)>clearedAt))
    .map(a=>Object.assign({},a,{remainingBalance:_payLeft(a,'amount')})));
}
export function _payClearedAt(emp){
  return Math.max(0,...(Array.isArray(emp&&emp.advanceClears)?emp.advanceClears:[]).map(c=>Number(c&&c.at)||0));
}
export function _payAllocate(targets,amount){
  let left=Math.max(0,Math.round(Number(amount)||0));
  const parts=[];
  for(const t of targets){
    if(left<=0)break;
    const rem=_payPlain(t.remainingBalance),take=Math.min(rem,left);
    if(take<=0)continue;
    parts.push({doc:t,amount:take,remainingAfter:_payR2(rem-take)});
    left-=take;
  }
  return{parts,rest:left};
}
export function _payOverlapSlipIds(employeeId,period){
  const out=[];
  Object.keys(HRM_PAY_CYCLES).forEach(c=>{
    let p=_payPeriodOf(c,period.periodStart),guard=0;
    while(p&&p.periodStart<=period.periodEnd&&guard++<60){
      if(_payOverlap(p,period)&&!_paySamePeriod(p,period))out.push(_paySlipId(_payRunId(p),employeeId));
      p=_payPeriodOf(c,_payAddDays(p.periodEnd,1));
    }
  });
  return out;
}
