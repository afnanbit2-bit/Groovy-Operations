/* Groovy Operations — hrm-leave.js (Leave management, Dec 2026)
   The plan: /mnt/project-files/hrm/hrm-build-plans-1.md section A. Owner sign-off: Ammar, 16 Dec 2026 ("Create it", then "do not stop, get everything sorted
   one after the other"). Plain classic script, NO import/export. Every top-level name is `hleave` / `HLEAVE_` / `_hleave`. Node-requireable (the tests load it directly).
   Loaded right AFTER js/hrm-corrections.js. js/hrm.js and js/shared.js call everything here behind `typeof`, so without this file nothing changes.

   THE WHOLE FEATURE IS BEHIND A POLICY SWITCH: hrm_policies/main.leaveActive (default OFF) with leaveFrom (a day, blank = from the start once on), the same shape as
   the shift-timings switches. While it is OFF, no request can be made, nothing is read from `leave_requests`, and attendance and payroll are byte-identical to before.

   NO NUMBER IN THIS FILE IS A LEGAL ENTITLEMENT. The yearly days per type (leaveDaysAnnual, leaveDaysCasual, leaveDaysSick) are policy keys that ship as 0 = "not set";
   the owner must confirm them with the accountant before switching leave on. A paid type whose allowance is not set cannot be requested or approved.

   DATA. leave_requests/{auto id}: one document per request.
     employeeId, employeeName, employeeUsername   who the leave is for (the username lets a worker read their OWN requests, firestore.rules)
     type        annual | casual | sick (all PAID: GRVY has NO unpaid leave since 20 Dec 2026; an old document that says 'unpaid' is ignored: it covers nothing)
     from, to    Karachi days (YYYY-MM-DD), from <= to, at most 60 days apart
     halfDay     true = half a day (only when from == to)
     dates       the days that count: every day from..to that is NOT a Sunday and NOT a public holiday (holidays only while shift templates are in force that day, the
                 same guard js/hrm-shifts.js hshiftHolidayOf applies), frozen when the request is made
     days        the number of days it uses = dates.length, or 0.5 for a half day (the rules check it)
     reason      why (5 to 300 characters)
     status      pending -> approved | rejected | cancelled ; approved -> cancelled. Rejected and cancelled are final.
     requestedBy, requestedByName, onBehalf, createdAt   who entered it (a staff member on behalf of the person; onBehalf is false only when they enter their own)
     decidedBy, decidedByName, decidedAt, note   the last decision; the note is mandatory (10 to 300 characters) for reject and cancel
     rev, edits  rev counts changes (starts at 1); `edits` is the append-only history: every change pushes the OLD decision state (status, decidedBy, decidedByName,
                 decidedAt, note, rev). Nothing is ever edited in place or deleted by the app; only an owner can delete a document.
   BALANCE = the policy allowance for the calendar year (Karachi time) minus the days of APPROVED requests of that type in that year. There is no stored balance to drift;
   a pending request reserves its days (so two pending requests cannot both overspend), an approved request uses them. No carry-forward (phase 1 to 3).
   Who: afnan, ammar, mustafa (HLEAVE_USERS = HSHIFT_EXCUSE_USERS = firestore.rules isHrmExcuser(), by EMAIL; held equal by tests/hrm-leave.test.js). One approver is
   enough. Nobody can approve their own request (the app AND the rules check it). */

const HLEAVE_USERS=['afnan','ammar','mustafa'];
const HLEAVE_TYPES=['annual','casual','sick'];
const HLEAVE_TYPE_INFO={
  annual:{label:'Annual leave',key:'leaveDaysAnnual'},
  casual:{label:'Casual leave',key:'leaveDaysCasual'},
  sick:{label:'Sick leave',key:'leaveDaysSick'}
};
/* Leave rules v2 (20 Dec 2026, Ammar): an absence with no request comes off Annual, then Casual (HLEAVE_AUTO_ORDER, fixed; Sick only by request). A request takes its own
   type first and, if that runs short, the next type in HLEAVE_SPILL. Half-days: leaveHalfDayValue (0.5 or 1) against the type, at most leaveHalfDayMonthlyCap a month. */
const HLEAVE_AUTO_ORDER=['annual','casual'];
const HLEAVE_SPILL={annual:['annual','casual'],casual:['casual'],sick:['sick']};
const HLEAVE_APPROVERS_DEFAULT=['owners','mustafa'];
const HLEAVE_OWNER_LOGINS=['afnan','ammar'];
const HLEAVE_APPROVERS_MAX=20,HLEAVE_HALF_CAP_MAX=31;
// Annual leave starts after this many months of continuous service from the join date (leaveAnnualAfterMonths: whole number 0 to 36, 0 = from day one, missing or bad = 12)
const HLEAVE_ANNUAL_AFTER_DEFAULT=12,HLEAVE_ANNUAL_AFTER_MAX=36;
const HLEAVE_NOT_LISTED='You are not on the list of people who approve leave. An owner can add you in Policy, Leave.';
const HLEAVE_STATUSES=['pending','approved','rejected','cancelled'];
const HLEAVE_REASON_MIN=5,HLEAVE_REASON_MAX=300,HLEAVE_NOTE_MIN=10,HLEAVE_NOTE_MAX=300,HLEAVE_SPAN_MAX=60,HLEAVE_EDITS_MAX=5;
const HLEAVE_POLICY_KEYS=['leaveActive','leaveFrom','leaveYearStart','leaveDaysAnnual','leaveDaysCasual','leaveDaysSick','leaveHalfDayValue','leaveHalfDayMonthlyCap','leaveAutoDeduct','leaveAnnualAfterMonths','leaveApprovers'];
// Saving one of these rebuilds the worker copy: the leave keys (not the approvers, workers do not read them) and what decides which days are holidays
const HLEAVE_MIRROR_TRIGGERS=HLEAVE_POLICY_KEYS.filter(k=>k!=='leaveApprovers').concat(['holidays','shiftTemplatesActive','shiftTemplatesFrom']);
const HLEAVE_YEAR_START_DEFAULT='01-01';

function hleaveCan(u){return HLEAVE_USERS.indexOf(String(u==null?'':u))>=0||typeof gvUserHasRole==='function'&&gvUserHasRole(u,'own','opm','hra');}
function hleaveCanManage(){return typeof session!=='undefined'&&!!session&&(hleaveCan(session.u)||(typeof isQaSession==='function'&&isQaSession()));}   // QA harness: view only, its writes are refused (17 Dec 2026)
function hleaveTypeLabel(t){return HLEAVE_TYPE_INFO[t]?HLEAVE_TYPE_INFO[t].label:String(t||'');}
function hleaveTypeOk(t){return HLEAVE_TYPES.indexOf(t)>=0;}   // an old 'unpaid' document is not a type GRVY has

/* ───────────── days (Karachi calendar days as plain YYYY-MM-DD text; no device clock, no time zone maths) ───────────── */
function _hleaveIsDay(s){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const d=new Date(Date.UTC(+s.slice(0,4),+s.slice(5,7)-1,+s.slice(8,10)));
  return d.getUTCFullYear()===+s.slice(0,4)&&d.getUTCMonth()===+s.slice(5,7)-1&&d.getUTCDate()===+s.slice(8,10);
}
function _hleaveNum(s){return Date.UTC(+s.slice(0,4),+s.slice(5,7)-1,+s.slice(8,10))/86400000;}
function _hleaveKey(n){return new Date(n*86400000).toISOString().slice(0,10);}
function _hleaveAdd(s,n){return _hleaveKey(_hleaveNum(s)+n);}
function _hleaveDow(s){return new Date(_hleaveNum(s)*86400000).getUTCDay();}   // 0 = Sunday
function _hleaveToday(){return typeof _payTodayPkt==='function'?_payTodayPkt():_hleaveKey(Math.floor((Date.now()+5*3600000)/86400000));}
function _hleaveEsc(s){return typeof _hrmEsc==='function'?_hrmEsc(s):String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function _hleaveClean(s){return typeof s==='string'?s.replace(/\s+/g,' ').trim():'';}

/* ───────────── the policy ─────────────
   hleavePolicy(hrm_policies/main) -> {active, from, yearStart, allowance:{annual,casual,sick}, halfDayValue, halfDayMonthlyCap, autoDeduct, approvers, annualAfter, invalid}. An allowance is null
   ("not set") when the key is missing, blank, 0 or not a whole number from 0 to 366 (a bad one is also named in `invalid`). */
function hleavePolicy(p){
  p=p&&typeof p==='object'?p:{};
  const invalid=[],allowance={};
  HLEAVE_TYPES.forEach(t=>{
    allowance[t]=null;
    const k=HLEAVE_TYPE_INFO[t].key;
    const raw=p[k];
    if(raw===undefined||raw===null||raw==='')return;
    const n=Number(raw);
    if(isFinite(n)&&Math.floor(n)===n&&n>=0&&n<=366)allowance[t]=n>0?n:null;else invalid.push(k);
  });
  let cap=1;
  if(p.leaveHalfDayMonthlyCap!==undefined&&p.leaveHalfDayMonthlyCap!==null&&p.leaveHalfDayMonthlyCap!==''){
    const n=Number(p.leaveHalfDayMonthlyCap);
    if(isFinite(n)&&Math.floor(n)===n&&n>=0&&n<=HLEAVE_HALF_CAP_MAX)cap=n;else invalid.push('leaveHalfDayMonthlyCap');
  }
  let annualAfter=HLEAVE_ANNUAL_AFTER_DEFAULT;
  if(p.leaveAnnualAfterMonths!==undefined&&p.leaveAnnualAfterMonths!==null&&p.leaveAnnualAfterMonths!==''){
    const n=Number(p.leaveAnnualAfterMonths);
    if(isFinite(n)&&Math.floor(n)===n&&n>=0&&n<=HLEAVE_ANNUAL_AFTER_MAX)annualAfter=n;else invalid.push('leaveAnnualAfterMonths');
  }
  return{active:p.leaveActive===true,from:_hleaveIsDay(p.leaveFrom)?p.leaveFrom:'',yearStart:hleaveYearStartOf(p.leaveYearStart),allowance,
    halfDayValue:Number(p.leaveHalfDayValue)===1?1:0.5,halfDayMonthlyCap:cap,autoDeduct:p.leaveAutoDeduct!==false,approvers:hleaveApproversOf(p.leaveApprovers),annualAfter,invalid};
}
/* The approvers list as stored: a comma-separated string, or a list (max 20, no repeats, 'owners' or a login name); anything else = the default. */
function hleaveApproversOf(v){
  const list=typeof v==='string'?v.split(','):v;
  if(!Array.isArray(list))return HLEAVE_APPROVERS_DEFAULT.slice();
  const out=[];
  list.forEach(x=>{const t=typeof x==='string'?x.trim().toLowerCase():'';if(t&&t.length<=64&&out.indexOf(t)<0&&out.length<HLEAVE_APPROVERS_MAX)out.push(t);});
  return out.length?out:HLEAVE_APPROVERS_DEFAULT.slice();
}
// Is this login on the approvers list? ('owners' covers afnan and ammar.) The Firestore rules still only let afnan, ammar and mustafa SAVE a decision (hleaveCan).
function hleaveApproverListed(pol,u){
  const name=String(u==null?'':u).toLowerCase();
  const list=pol&&Array.isArray(pol.approvers)?pol.approvers:HLEAVE_APPROVERS_DEFAULT;
  return list.indexOf(name)>=0||(list.indexOf('owners')>=0&&(HLEAVE_OWNER_LOGINS.indexOf(name)>=0||typeof gvUserHasRole==='function'&&gvUserHasRole(name,'own')));
}
function hleaveApprover(pol,u){return hleaveCan(u)&&hleaveApproverListed(pol,u);}
/* ───────────── the worker-readable copy ─────────────
   hrm_policies is owners/managers only, so a worker cannot read their own allowance. hrm_policy_public/leave holds ONLY the ten leave keys + updatedAt (firestore.rules
   hppOk: exactly these keys and types, written by an owner). js/hrm.js writes it after a save of any of them or of the holiday list (best effort: the real save never waits on it).
   hleaveMirror(policy, now) -> the document: a missing or bad value becomes what hleavePolicy already reads it as (off, no start day, 01-01, 0 days = not set, half-day 0.5, 1 a month, auto-deduct on).
   The new HRM portal builds the same document; its own test pins both. */
function hleaveMirror(p,now){
  p=p&&typeof p==='object'?p:{};
  const days=v=>{const n=Number(v);return v!==''&&v!=null&&isFinite(n)&&Math.floor(n)===n&&n>=0&&n<=366?n:0;};
  const cap=v=>{const n=Number(v);return v!==''&&v!=null&&isFinite(n)&&Math.floor(n)===n&&n>=0&&n<=HLEAVE_HALF_CAP_MAX?n:1;};
  const after=v=>{const n=Number(v);return v!==''&&v!=null&&isFinite(n)&&Math.floor(n)===n&&n>=0&&n<=HLEAVE_ANNUAL_AFTER_MAX?n:HLEAVE_ANNUAL_AFTER_DEFAULT;};
  return{leaveActive:p.leaveActive===true,leaveFrom:_hleaveIsDay(p.leaveFrom)?p.leaveFrom:'',leaveYearStart:hleaveYearStartOf(p.leaveYearStart),leaveDaysAnnual:days(p.leaveDaysAnnual),leaveDaysCasual:days(p.leaveDaysCasual),leaveDaysSick:days(p.leaveDaysSick),
    leaveHalfDayValue:Number(p.leaveHalfDayValue)===1?1:0.5,leaveHalfDayMonthlyCap:cap(p.leaveHalfDayMonthlyCap),leaveAutoDeduct:p.leaveAutoDeduct!==false,leaveAnnualAfterMonths:after(p.leaveAnnualAfterMonths),leaveHolidays:hleaveHolidayDates(p).slice(0,60),updatedAt:now};
}
/* The public-holiday dates in force right now (templates in force, from their start day), sorted: the worker copy carries them so a worker's own list of automatic days never counts a holiday. */
function hleaveHolidayDates(p){
  if(typeof hshiftPolicy!=='function'||typeof hshiftHolidayOf!=='function')return[];
  try{const sp=hshiftPolicy(p||{});return(sp.holidays||[]).map(h=>h.date).filter((d,i,a)=>a.indexOf(d)===i&&hshiftHolidayOf(sp,d)).sort();}catch(e){return[];}
}
/* ───────────── the leave year ─────────────
   leaveYearStart is "MM-DD" (default "01-01" = the calendar year, exactly as before; a missing or bad value is "01-01"). A leave year runs from the most recent
   occurrence of MM-DD on or before a day, to the day before the next one. It is named by the calendar year it STARTS in ("2026" with a 04-01 start = 1 Apr 2026 to
   31 Mar 2027). 02-29 is allowed: in a year that is not a leap year it falls on 28 Feb. */
function _hleaveLeap(y){return(y%4===0&&y%100!==0)||y%400===0;}
function _hleaveYsOk(s){
  if(typeof s!=='string'||!/^\d{2}-\d{2}$/.test(s))return false;
  const m=+s.slice(0,2),d=+s.slice(3,5);
  return m>=1&&m<=12&&d>=1&&d<=new Date(Date.UTC(2024,m,0)).getUTCDate();
}
function hleaveYearStartOf(v){return _hleaveYsOk(v)?v:HLEAVE_YEAR_START_DEFAULT;}
// the day the leave year named `year` starts (year = the calendar year it starts in)
function hleaveYearFrom(year,ys){
  const y=+year,s=hleaveYearStartOf(ys);
  const md=s==='02-29'&&!_hleaveLeap(y)?'02-28':s;
  return String(y).padStart(4,'0')+'-'+md;
}
// {from,to} of the leave year named `year`
function hleaveYearRange(year,ys){return{from:hleaveYearFrom(year,ys),to:_hleaveAdd(hleaveYearFrom(+year+1,ys),-1)};}
// the leave year (its name, a string) that a day falls in
function hleaveYearOf(day,ys){
  if(!_hleaveIsDay(day))return'';
  const y=+day.slice(0,4);
  return String(day>=hleaveYearFrom(y,ys)?y:y-1);
}
// Is leave in force on this day? Off, or a day before leaveFrom = no.
function hleaveActiveOn(pol,day){
  if(!pol||!pol.active)return false;
  if(!pol.from)return true;
  return _hleaveIsDay(day)&&day>=pol.from;
}
/* Annual leave starts after N months of continuous service (hleavePolicy().annualAfter). `join` = the person's USABLE join date (a real day that is not the batch-seed
   placeholder, see hleaveJoinOf); '' = unknown, which counts as ELIGIBLE so nobody loses Annual to a data gap. Judged on the leave date, never on the request date. */
function hleaveAddMonths(day,n){
  const y=+day.slice(0,4),m0=+day.slice(5,7)-1+n,ty=y+Math.floor(m0/12),tm=((m0%12)+12)%12;
  const last=new Date(Date.UTC(ty,tm+1,0)).getUTCDate();
  return String(ty).padStart(4,'0')+'-'+String(tm+1).padStart(2,'0')+'-'+String(Math.min(+day.slice(8,10),last)).padStart(2,'0');
}
// The day Annual leave starts for one person; '' = no wait (0 months, leave off, or no usable join date).
function hleaveAnnualStart(pol,join){
  if(!pol||!pol.active||!pol.annualAfter||!_hleaveIsDay(join))return'';
  return hleaveAddMonths(join,pol.annualAfter);
}
function hleaveAnnualOpenOn(pol,join,day){const s=hleaveAnnualStart(pol,join);return!s||day>=s;}
const _HLEAVE_MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function _hleaveDayText(d){return(+d.slice(8,10))+' '+_HLEAVE_MON[+d.slice(5,7)-1]+' '+d.slice(0,4);}
function hleaveAnnualLine(pol,start){const n=pol?pol.annualAfter:HLEAVE_ANNUAL_AFTER_DEFAULT;return'Annual leave starts on '+_hleaveDayText(start)+', after '+n+(n===1?' month':' months')+' of service.';}
// A person's usable join date: a real day that is not the batch-seed placeholder ('' otherwise).
function hleaveJoinOf(emp){
  if(!emp||!_hleaveIsDay(emp.joinDate))return'';
  return typeof _isProvisionalJoinDate==='function'&&_isProvisionalJoinDate(emp)?'':emp.joinDate;
}
/* The public-holiday guard for counting days: the SAME one the attendance views use (js/hrm-shifts.js hshiftHolidayOf: a holiday only counts while department shift
   templates are in force that day). Returns a function day -> holiday name or ''. Without js/hrm-shifts.js no day is a holiday (Sundays still are not counted). */
function hleaveHolidayFn(policies){
  if(typeof hshiftPolicy!=='function'||typeof hshiftHolidayOf!=='function')return()=>'';
  let sp=null;
  try{sp=hshiftPolicy(policies||{});}catch(e){sp=null;}
  return d=>{try{return sp?hshiftHolidayOf(sp,d):'';}catch(e){return'';}};
}

/* ───────────── counting ─────────────
   hleaveCountDays(from,to,half,holidayOf) -> {days, dates, skipped:[{d,why}], error}. Sundays (a Mon-Sat week) and public holidays inside the range do not use any leave. */
function hleaveCountDays(from,to,half,holidayOf){
  const out={days:0,dates:[],skipped:[],error:''};
  if(!_hleaveIsDay(from)||!_hleaveIsDay(to)||to<from){out.error='Pick a real From day and a To day that is not before it.';return out;}
  if(_hleaveNum(to)-_hleaveNum(from)+1>HLEAVE_SPAN_MAX){out.error='A request can cover at most '+HLEAVE_SPAN_MAX+' days. Split it into two.';return out;}
  if(half&&from!==to){out.error='A half day is one day: set From and To to the same day.';return out;}
  for(let d=from;d<=to;d=_hleaveAdd(d,1)){
    if(_hleaveDow(d)===0){out.skipped.push({d,why:'Sunday'});continue;}
    const hn=typeof holidayOf==='function'?holidayOf(d):'';
    if(hn){out.skipped.push({d,why:'Holiday: '+hn});continue;}
    out.dates.push(d);
  }
  if(!out.dates.length){out.error=half?'That day is a Sunday or a public holiday, so no leave is needed.':'Every day in that range is a Sunday or a public holiday, so no leave is needed.';return out;}
  out.days=half?0.5:out.dates.length;
  return out;
}

/* ───────────── balances (derived, never stored) ───────────── */
function _hleaveDayShare(r,hv){return r&&r.halfDay===true?(hv||0.5):1;}
// days of one request that fall in `year` (a request over New Year is split by its counted days). A half-day counts `hv` (0.5 or 1).
function hleaveDaysInYear(r,year,ys,hv){
  if(!r||!Array.isArray(r.dates))return 0;
  const y=String(year);
  if(hleaveYearStartOf(ys)===HLEAVE_YEAR_START_DEFAULT)return r.dates.filter(d=>typeof d==='string'&&d.slice(0,4)===y).length*_hleaveDayShare(r,hv);
  const w=hleaveYearRange(y,ys);
  return r.dates.filter(d=>typeof d==='string'&&_hleaveIsDay(d)&&d>=w.from&&d<=w.to).length*_hleaveDayShare(r,hv);
}
/* hleaveUsed(requests, empId, type, year, statuses) -> the raw days of requests of one type (no spill-over). `requests` is any list of leave_requests rows. */
function hleaveUsed(requests,empId,type,year,statuses,ys,hv){
  let n=0;
  (Array.isArray(requests)?requests:[]).forEach(r=>{
    if(!r||r.employeeId!==empId||r.type!==type||statuses.indexOf(r.status)<0)return;
    n+=hleaveDaysInYear(r,year,ys,hv);
  });
  return n;
}
/* hleaveAllocate(pol, requests, empId, year, absences, adjustments) -> {lines:{type:{allowance,used,pending,auto,remaining}}, events, short}
   The ONE function that decides what comes off what, for one person and one leave year (the TypeScript twin is `allocate` in the portal logic leave module; a parity test pins both).
   1. Requests first: approved, then pending. A request takes its own type first and, if that runs short, the next type in HLEAVE_SPILL. Single-type chains go first so the
      order of requests cannot change the total.
   2. Then absences with no request, in date order (autoDeduct on): the first type in HLEAVE_AUTO_ORDER with days left (Annual is skipped on a day before the person's Annual start, see hleaveAnnualStart); a half-day absence takes 0.5; what nothing covers is `cut`.
   3. A day an approver reversed takes nothing and is not an absence either (it was approved). Sick leave is never taken automatically.
   `absences` = [{d, n}] (n = 1, or 0.5); `adjustments` = leave_adjustments rows. Nothing is stored: the same inputs always give the same answer. */
function hleaveAllocate(pol,requests,empId,year,absences,adjustments,join){
  absences=Array.isArray(absences)?absences:[];adjustments=Array.isArray(adjustments)?adjustments:[];
  const ys=pol&&pol.yearStart,hv=pol&&pol.halfDayValue?pol.halfDayValue:0.5;
  const rem={},usedBy={},pendBy={},autoBy={};
  HLEAVE_TYPES.forEach(t=>{rem[t]=pol&&pol.allowance&&pol.allowance[t]!=null?pol.allowance[t]:0;usedBy[t]=0;pendBy[t]=0;autoBy[t]=0;});
  let short=0;
  const mine=(Array.isArray(requests)?requests:[]).filter(r=>r&&r.employeeId===empId&&hleaveTypeOk(r.type))
    .sort((a,b)=>HLEAVE_SPILL[a.type].length-HLEAVE_SPILL[b.type].length||String(a.from||'').localeCompare(String(b.from||''))||(Number(a.createdAt)||0)-(Number(b.createdAt)||0)||String(a._id||'').localeCompare(String(b._id||'')));
  ['approved','pending'].forEach(status=>{
    const bucket=status==='approved'?usedBy:pendBy;
    mine.forEach(r=>{
      if(r.status!==status)return;
      let amt=hleaveDaysInYear(r,year,ys,hv);
      HLEAVE_SPILL[r.type].forEach(t=>{const take=Math.min(Math.max(rem[t],0),amt);rem[t]-=take;bucket[t]+=take;amt-=take;});
      if(amt>0){short+=amt;rem[r.type]-=amt;bucket[r.type]+=amt;}
    });
  });
  const events=[];
  if(pol&&pol.autoDeduct&&absences.length){
    const w=hleaveYearRange(year,ys);
    const rev={};
    adjustments.forEach(a=>{if(a&&a.employeeId===empId&&typeof a.date==='string')rev[a.date]=a;});
    absences.filter(a=>a&&_hleaveIsDay(a.d)&&a.d>=w.from&&a.d<=w.to&&(!pol.from||a.d>=pol.from)).sort((a,b)=>a.d.localeCompare(b.d)).forEach(a=>{
      const adj=rev[a.d];
      const order=HLEAVE_AUTO_ORDER.filter(t=>t!=='annual'||hleaveAnnualOpenOn(pol,join,a.d));
      if(adj){
        const back=hleaveTypeOk(adj.type)?adj.type:(order.find(t=>rem[t]>=a.n)||'');
        events.push({d:a.d,n:a.n,taken:[],cut:0,reversed:true,reversedBy:String(adj.byName||adj.by||''),reason:String(adj.reason||''),backOn:back});
        return;
      }
      let left=a.n;const taken=[];
      order.forEach(t=>{
        if(left<=0)return;
        const take=Math.min(Math.max(rem[t],0),left);
        if(take>0){rem[t]-=take;autoBy[t]+=take;left-=take;taken.push({type:t,days:take});}
      });
      events.push({d:a.d,n:a.n,taken,cut:left,reversed:false});
    });
  }
  const lines={};
  HLEAVE_TYPES.forEach(t=>{
    const allow=pol&&pol.allowance?pol.allowance[t]:null;
    lines[t]={allowance:allow,used:usedBy[t],pending:pendBy[t],auto:autoBy[t],remaining:allow==null?null:allow-usedBy[t]-pendBy[t]-autoBy[t]};
  });
  return{lines,events,short};
}
/* hleaveBalance(pol, requests, empId, year, auto) -> {annual:{allowance,used,pending,auto,remaining}, ...}. allowance/remaining are null when not set.
   remaining = allowance - used - pending - taken automatically. `auto` = {absences, adjustments} when auto-deduction is wanted in the figures. */
function hleaveBalance(pol,requests,empId,year,auto,join){
  return hleaveAllocate(pol,requests,empId,year,auto&&auto.absences,auto&&auto.adjustments,join).lines;
}
/* What auto-deduction does to a list of absences, over every leave year they touch: the events (taken / cut / reversed) in date order. [] unless leave is on and autoDeduct is on. */
function hleaveDeriveAuto(pol,requests,empId,absences,adjustments,join){
  if(!pol||!pol.active||!pol.autoDeduct||!Array.isArray(absences)||!absences.length)return[];
  const years={};
  absences.forEach(a=>{years[hleaveYearOf(a.d,pol.yearStart)]=true;});
  let out=[];
  Object.keys(years).sort().forEach(y=>{if(y)out=out.concat(hleaveAllocate(pol,requests,empId,y,absences,adjustments,join).events);});
  return out.sort((a,b)=>a.d.localeCompare(b.d));
}
// The first day an absence can be taken from leave: the later of leaveFrom and the start of the leave year that holds `startDay`.
function hleaveAutoFromDay(pol,startDay){
  const y=hleaveYearOf(startDay,pol&&pol.yearStart);
  const ys=y?hleaveYearFrom(y,pol&&pol.yearStart):startDay;
  return pol&&pol.from&&pol.from>ys?pol.from:ys;
}
// Is auto-deduction in force on this day? (leave on, from leaveFrom, and the switch on.) Before that nothing changes anywhere.
function hleaveAutoOn(pol,day){return!!pol&&pol.autoDeduct&&hleaveActiveOn(pol,day);}

/* Does the request's own days fit what is left? `statuses` = which other requests count against it ('approved' and 'pending' when making one, 'approved' when approving).
   `except` = the request's own id (never counted against itself). `auto` = {absences, adjustments} (days already taken automatically are not available).
   Returns '' or the reason it does not fit. */
function _hleaveFits(pol,requests,row,statuses,except,auto,join){
  if(!hleaveTypeOk(row.type))return'';
  const aStart=row.type==='annual'?hleaveAnnualStart(pol,join):'';
  if(aStart&&(row.dates||[]).some(d=>d<aStart))return hleaveAnnualLine(pol,aStart)+' Pick Casual or Sick leave, or a day from that date.';
  const allow=pol&&pol.allowance?pol.allowance[row.type]:null;
  const lab=hleaveTypeLabel(row.type);
  if(allow==null)return lab+' has no yearly allowance set yet. The owners must confirm it with the accountant and enter it in Policy Engine before it can be used.';
  const others=(Array.isArray(requests)?requests:[]).filter(r=>r&&r._id!==except&&statuses.indexOf(r.status)>=0);
  const years={},pys=pol&&pol.yearStart,hv=pol&&pol.halfDayValue?pol.halfDayValue:0.5;
  (row.dates||[]).forEach(d=>{years[hleaveYearOf(d,pys)]=true;});
  const ys=Object.keys(years);
  for(let i=0;i<ys.length;i++){
    const y=ys[i];
    const before=hleaveAllocate(pol,others,row.employeeId,y,auto&&auto.absences,auto&&auto.adjustments,join);
    const after=hleaveAllocate(pol,others.concat([Object.assign({},row,{_id:'__new__',status:'pending',createdAt:Number.MAX_SAFE_INTEGER})]),row.employeeId,y,auto&&auto.absences,auto&&auto.adjustments,join);
    if(after.short>before.short+1e-9){
      const mine=hleaveDaysInYear(row,y,pys,hv),chain=HLEAVE_SPILL[row.type];
      const left=chain.reduce((n,t)=>n+Math.max(0,before.lines[t].remaining==null?0:before.lines[t].remaining),0);
      if(chain.length>1)return lab+' for '+y+': '+left+' day(s) left in '+chain.map(t=>HLEAVE_TYPE_INFO[t].label.replace(' leave','')).join(' and ')+' together, and this request needs '+mine+'.';
      return lab+' for '+y+': '+left+' day(s) left of '+allow+', and this request needs '+mine+'.';
    }
  }
  return'';
}

/* Two requests of one person overlap when they share a counted day (a Sunday between two requests is not an overlap). Only pending and approved ones count. */
function _hleaveOverlap(requests,empId,dates,except){
  const mine={};
  (dates||[]).forEach(d=>{mine[d]=true;});
  const hit=(Array.isArray(requests)?requests:[]).find(r=>r&&r._id!==except&&r.employeeId===empId&&(r.status==='pending'||r.status==='approved')&&Array.isArray(r.dates)&&r.dates.some(d=>mine[d]));
  return hit||null;
}

/* ───────────── the document: validate and build ───────────── */

const _HLEAVE_MONTH_NAMES=['January','February','March','April','May','June','July','August','September','October','November','December'];
/* The half-day limit: one person may have at most `halfDayMonthlyCap` half-day requests (pending or approved) in a calendar month. '' = fine, else the plain refusal. */
function hleaveHalfDayCapError(pol,requests,empId,day,name){
  const cap=pol?pol.halfDayMonthlyCap:1;
  if(cap<=0)return'Half-days are not available. Ask for a full day.';
  const ym=String(day).slice(0,7);
  const have=(Array.isArray(requests)?requests:[]).filter(r=>r&&r.employeeId===empId&&r.halfDay===true&&(r.status==='pending'||r.status==='approved')&&String(r.from||'').slice(0,7)===ym);
  if(have.length<cap)return'';
  return'Only '+cap+(cap===1?' half-day':' half-days')+' a month. '+name+' already has '+have.length+' in '+(_HLEAVE_MONTH_NAMES[+ym.slice(5,7)-1]||ym)+' ('+have.map(r=>r.from).join(', ')+'). Pick a day in another month, or ask for a full day.';
}
/* hleaveValidate(input, ctx): input = {type, from, to, halfDay, reason}; ctx = {emp, policy (hleavePolicy), holidayOf, today, requests (this person's, any status), absences, adjustments (this person's, for auto-deduction), join (the usable join date, default hleaveJoinOf(emp))}.
   Strict: every problem is listed. Returns {ok, errors, value:{type,from,to,halfDay,days,dates,reason,skipped}}. */
function hleaveValidate(input,ctx){
  const errors=[];
  const o=input&&typeof input==='object'?input:{};
  ctx=ctx||{};
  const pol=ctx.policy||hleavePolicy({});
  if(!ctx.emp||!(ctx.emp._id||ctx.emp.id))errors.push('Pick a person.');
  if(!pol.active)errors.push('Leave is switched off. An owner turns it on in Policy Engine (Leave Active).');
  if(!hleaveTypeOk(o.type))errors.push('Pick the type of leave.');
  const reason=_hleaveClean(o.reason);
  if(reason.length<HLEAVE_REASON_MIN)errors.push('Write the reason (at least '+HLEAVE_REASON_MIN+' characters).');
  else if(reason.length>HLEAVE_REASON_MAX)errors.push('The reason can be at most '+HLEAVE_REASON_MAX+' characters.');
  const half=o.halfDay===true;
  const c=hleaveCountDays(o.from,o.to,half,ctx.holidayOf);
  if(c.error)errors.push(c.error);
  else{
    if(pol.from&&o.from<pol.from)errors.push('Leave counts from '+pol.from+'. An earlier day cannot be entered.');
    const today=ctx.today||_hleaveToday();
    if(o.to>_hleaveAdd(today,366))errors.push('That is more than a year ahead.');
  }
  const eid=ctx.emp&&(ctx.emp._id||ctx.emp.id);
  const value={type:o.type,from:o.from,to:o.to,halfDay:half,days:c.days,dates:c.dates,reason,skipped:c.skipped};
  if(!errors.length){
    const hit=_hleaveOverlap(ctx.requests,eid,c.dates,null);
    if(hit)errors.push((ctx.emp.name||'This person')+' already has '+hit.status+' leave ('+hit.from+(hit.to!==hit.from?' to '+hit.to:'')+') on one of those days.');
    else{
      const cap=half?hleaveHalfDayCapError(pol,ctx.requests,eid,c.dates[0],ctx.emp.name||'This person'):'';
      if(cap)errors.push(cap);
      else{
        const auto=hleaveAutoOn(pol,c.dates[0])?{absences:ctx.absences||[],adjustments:ctx.adjustments||[]}:undefined;
        const fit=_hleaveFits(pol,ctx.requests,{employeeId:eid,type:o.type,halfDay:half,dates:c.dates},['approved','pending'],null,auto,ctx.join!==undefined?ctx.join:hleaveJoinOf(ctx.emp));
        if(fit)errors.push(fit);
      }
    }
  }
  return{ok:errors.length===0,errors,value};
}

/* The document for a NEW request. Returns {data} or {error,errors}. `by` = the signed-in username. */
function hleaveBuild(emp,input,by,byName,at,ctx){
  ctx=Object.assign({},ctx||{},{emp});
  if(!hleaveCan(by))return{error:'Only Afnan, Ammar and Mustafa can enter leave.'};
  if(!hleaveApproverListed(ctx.policy,by))return{error:HLEAVE_NOT_LISTED};
  const v=hleaveValidate(input,ctx);
  if(!v.ok)return{error:v.errors[0],errors:v.errors};
  const x=v.value;
  const data={employeeId:emp._id||emp.id,employeeName:String(emp.name||'').slice(0,80),employeeUsername:String(emp.username||'').slice(0,64),
    type:x.type,from:x.from,to:x.to,halfDay:x.halfDay,days:x.days,dates:x.dates,reason:x.reason,status:'pending',
    requestedBy:String(by),requestedByName:String(byName||'').slice(0,60),onBehalf:String(emp.username||'')!==String(by),createdAt:Number(at)||0,
    decidedBy:'',decidedByName:'',decidedAt:0,note:'',rev:1,edits:[]};
  return{data,skipped:x.skipped};
}

function _hleaveOld(r){return{status:r.status,decidedBy:r.decidedBy,decidedByName:r.decidedByName,decidedAt:r.decidedAt,note:r.note,rev:r.rev};}

/* hleaveDecideBuild(prev, action, note, by, byName, at, ctx): action = 'approve' | 'reject' | 'cancel'. `ctx` = {emp, policy, requests (this person's, any status)}.
   approve: pending only; never your own request; the type must fit the balance (approved days only count against it) and have an allowance set.
   reject: pending only, a note of 10+ characters. cancel: pending or approved, a note of 10+ characters. The OLD decision state is appended to `edits`.
   Returns {data} or {error}. */
function hleaveDecideBuild(prev,action,note,by,byName,at,ctx){
  ctx=ctx||{};
  if(!prev||typeof prev!=='object'||HLEAVE_STATUSES.indexOf(prev.status)<0)return{error:'There is nothing to decide.'};
  if(!hleaveCan(by))return{error:'Only Afnan, Ammar and Mustafa can decide leave.'};
  if(!hleaveApproverListed(ctx.policy,by))return{error:HLEAVE_NOT_LISTED};
  const n=_hleaveClean(note);
  const to={approve:'approved',reject:'rejected',cancel:'cancelled'}[action];
  if(!to)return{error:'Unknown action.'};
  if(to==='approved'){
    if(prev.status!=='pending')return{error:'Only a pending request can be approved (this one is '+prev.status+').'};
    if(String(prev.employeeUsername||'')===String(by)||(ctx.emp&&String(ctx.emp.username||'')===String(by)))return{error:'You cannot approve your own leave request. Another approver must.'};
    const pol=ctx.policy||hleavePolicy({});
    if(!pol.active)return{error:'Leave is switched off. An owner turns it on in Policy Engine (Leave Active).'};
    const auto=hleaveAutoOn(pol,(prev.dates&&prev.dates[0])||prev.from)?{absences:ctx.absences||[],adjustments:ctx.adjustments||[]}:undefined;
    const fit=_hleaveFits(pol,ctx.requests,prev,['approved'],prev._id,auto,ctx.join!==undefined?ctx.join:hleaveJoinOf(ctx.emp));
    if(fit)return{error:fit};
    const hit=_hleaveOverlap((ctx.requests||[]).filter(r=>r&&r.status==='approved'),prev.employeeId,prev.dates,prev._id);
    if(hit)return{error:'Approved leave ('+hit.from+(hit.to!==hit.from?' to '+hit.to:'')+') already covers one of those days.'};
    if(n.length>HLEAVE_NOTE_MAX)return{error:'The note can be at most '+HLEAVE_NOTE_MAX+' characters.'};
  }else{
    if(to==='rejected'&&prev.status!=='pending')return{error:'Only a pending request can be rejected (this one is '+prev.status+').'};
    if(to==='cancelled'&&prev.status!=='pending'&&prev.status!=='approved')return{error:'A '+prev.status+' request cannot be cancelled.'};
    if(n.length<HLEAVE_NOTE_MIN)return{error:'Write why (at least '+HLEAVE_NOTE_MIN+' characters): it is kept as the record.'};
    if(n.length>HLEAVE_NOTE_MAX)return{error:'The note can be at most '+HLEAVE_NOTE_MAX+' characters.'};
  }
  const old=Array.isArray(prev.edits)?prev.edits:[];
  if(old.length>=HLEAVE_EDITS_MAX)return{error:'This request has been changed too many times. Ask an owner.'};
  const data=Object.assign({},prev,{status:to,decidedBy:String(by),decidedByName:String(byName||'').slice(0,60),decidedAt:Number(at)||0,note:n,rev:(Number(prev.rev)||1)+1,edits:old.concat([_hleaveOld(prev)])});
  delete data._id;
  return{data};
}

/* ───────────── reading and saving (Firestore) ───────────── */
const _hleaveStore={};                                        // every request read this session: id -> row
function hleaveRows(){return Object.keys(_hleaveStore).map(k=>_hleaveStore[k]);}

/* ONE query for a year's requests: `from` between (year start - 92 days) and the year end. The 92-day lower bound is why a request is capped at 60 days: nothing that
   reaches into the year can start earlier. Never throws: {rows, unread}. A failed read or an answer from the device copy is `unread`. */
async function hleaveLoadYear(year){
  try{
    const w=hleaveYearRange(year,hleavePolicy(typeof hrmPolicies!=='undefined'?hrmPolicies:null).yearStart);
    if(typeof getDocs!=='function'||typeof collection!=='function'||typeof query!=='function'||typeof where!=='function')return{rows:[],unread:true};
    const lo=_hleaveAdd(w.from,-92),hi=w.to;
    const snap=await getDocs(query(collection(db,'leave_requests'),where('from','>=',lo),where('from','<=',hi)));
    if(snap.metadata&&snap.metadata.fromCache)return{rows:[],unread:true};
    const rows=snap.docs.map(d=>Object.assign({_id:d.id},d.data()));
    rows.forEach(r=>{_hleaveStore[r._id]=r;});
    return{rows,unread:false};
  }catch(e){return{rows:[],unread:true};}
}
// One person's requests (every status, every year), from the SERVER. Used right before a write so overlap and balance are judged on fresh data.
async function hleaveLoadEmp(empId){
  try{
    if(typeof getDocs!=='function'||typeof collection!=='function'||typeof query!=='function'||typeof where!=='function')return{rows:[],unread:true};
    const snap=await getDocs(query(collection(db,'leave_requests'),where('employeeId','==',empId)));
    if(snap.metadata&&snap.metadata.fromCache)return{rows:[],unread:true};
    const rows=snap.docs.map(d=>Object.assign({_id:d.id},d.data()));
    rows.forEach(r=>{_hleaveStore[r._id]=r;});
    return{rows,unread:false};
  }catch(e){return{rows:[],unread:true};}
}

function _hleaveEmpById(id){return(typeof allEmployees!=='undefined'?allEmployees:[]).find(e=>e&&(e._id===id||e.id===id))||null;}
function _hleavePolicyNow(){return hleavePolicy(typeof hrmPolicies!=='undefined'?hrmPolicies:null);}
function _hleaveHolidayNow(){return hleaveHolidayFn(typeof hrmPolicies!=='undefined'?hrmPolicies:null);}

/* Payslip guard, the corrections module's own helpers: a day inside a PAID payslip blocks (the payslip is final and was worked out without this leave); one inside an
   APPROVED payslip needs an explicit confirm. Returns {block:'', needsConfirm:false, text}. `unread` payslips block everything. Fails closed without hrm-corrections.js. */
async function _hleaveSlipGuard(empId,dates){
  if(typeof hcorrFetchSlips!=='function'||typeof hcorrSlipState!=='function')return{block:'The payslip check is not available, so nothing was changed.',needsConfirm:false,text:''};
  const sl=await hcorrFetchSlips(empId);
  if(sl.unread)return{block:"Could not read this person's payslips, so it cannot be checked that these days are not already paid. Nothing was changed. Try again when the connection is back.",needsConfirm:false,text:''};
  let paid=null,approved=null;
  (dates||[]).forEach(d=>{const g=hcorrSlipState(empId,d,sl.slips);if(g.state==='paid'&&!paid)paid={d,g};else if(g.state==='approved'&&!approved)approved={d,g};});
  if(paid)return{block:'The day '+paid.d+' is inside a PAID payslip ('+paid.g.span.start+' to '+paid.g.span.end+'). A paid payslip is final, so leave on it cannot be changed. Nothing was changed.',needsConfirm:false,text:''};
  if(approved)return{block:'',needsConfirm:true,text:'The day '+approved.d+' is inside an APPROVED payslip ('+approved.g.span.start+' to '+approved.g.span.end+') that is not paid yet. Leave does not change that payslip: it keeps its old figures until it is recalculated and approved again.'};
  return{block:'',needsConfirm:false,text:''};
}

const _hleaveBusy={};
function _hleaveNo(code,message,extra){return Object.assign({ok:false,code,message},extra||{});}
function _hleaveRefused(e){
  const m=String((e&&e.message)||e||'');
  return/permission|insufficient/i.test(m)?_hleaveNo('refused','Could not save. You do not have permission for this change. Tell Ammar or Afnan.'):_hleaveNo('failed','Not saved: '+(m||'try again'));
}
function _hleaveApprovers(except){return HLEAVE_USERS.filter(u=>u!==except);}

/* Enter a request for a person. Returns {ok, code, message, id, data}; never throws. Reads this person's requests from the server first (overlap and balance are judged on
   fresh data), writes ONE document, tells the other approvers. */
async function hleaveSubmit(empId,input){
  try{await hrmEnsureServerClock();
    if(!hleaveCanManage())return _hleaveNo('forbidden','Only Afnan, Ammar and Mustafa can enter leave.');
    const emp=_hleaveEmpById(empId);
    if(!emp)return _hleaveNo('missing','Pick a person.');
    if(_hleaveBusy['new|'+empId])return _hleaveNo('busy','A request for this person is already being saved.');
    _hleaveBusy['new|'+empId]=true;
    try{
      const cur=await hleaveLoadEmp(empId);
      if(cur.unread)return _hleaveNo('unread',"Could not read this person's leave from the server, so overlap and balance cannot be checked. Nothing was saved. Try again when the connection is back.");
      const b=hleaveBuild(emp,input,session.u,session.name,hrmServerNow(),{policy:_hleavePolicyNow(),holidayOf:_hleaveHolidayNow(),today:_hleaveToday(),requests:cur.rows});
      if(b.error)return _hleaveNo('invalid',b.error,{errors:b.errors});
      const ref=doc(collection(db,'leave_requests'));
      await setDoc(ref,b.data);
      _hleaveStore[ref.id]=Object.assign({_id:ref.id},b.data);
      const words=hleaveTypeLabel(b.data.type)+' for '+emp.name+', '+b.data.from+(b.data.to!==b.data.from?' to '+b.data.to:'')+' ('+b.data.days+(b.data.days===1?' day':' days')+')';
      try{if(typeof logActivity==='function')await logActivity('Leave requested',words+' ('+b.data.reason.slice(0,100)+')');}catch(e){}
      try{if(typeof _hrmNotify==='function')for(const u of _hleaveApprovers(session.u))await _hrmNotify({type:'leave_requested',title:'Leave request',message:session.name+' entered '+words+'. It needs a decision.',forUser:u,relatedTo:'leave:'+ref.id,priority:'normal',actionRequired:true,actionUrl:'hrm-leave'});}catch(e){}
      return{ok:true,code:'ok',message:'Leave request saved. It is pending until an approver decides.',id:ref.id,data:b.data};
    }finally{delete _hleaveBusy['new|'+empId];}
  }catch(e){return _hleaveRefused(e);}
}

/* Decide a request: action 'approve' | 'reject' | 'cancel'. opts.confirmApproved: the person ticked "I understand" for a day inside an APPROVED payslip.
   The checks, in order: who may; the request and this person's other requests are read from the SERVER; for an approval the payslips are read (paid blocks, approved
   needs the confirm); then ONE transaction re-reads the document and refuses if someone changed it meanwhile. Returns {ok, code, message}; never throws. */
async function hleaveDecide(id,action,note,opts){
  opts=opts||{};
  try{await hrmEnsureServerClock();
    if(!hleaveCanManage())return _hleaveNo('forbidden','Only Afnan, Ammar and Mustafa can decide leave.');
    if(_hleaveBusy[id])return _hleaveNo('busy','This request is already being saved.');
    _hleaveBusy[id]=true;
    try{
      let prevRow=_hleaveStore[id];
      if(!prevRow){   // not seen on this page yet: read just that document, from the server's point of view of the person
        try{const one=await getDoc(doc(db,'leave_requests',id));if(one.exists())prevRow=Object.assign({_id:id},one.data());}catch(e){prevRow=null;}
      }
      if(!prevRow)return _hleaveNo('missing','That request could not be found. Refresh the page.');
      const cur=await hleaveLoadEmp(prevRow.employeeId);
      if(cur.unread)return _hleaveNo('unread','Could not read the leave records from the server. Nothing was changed. Try again when the connection is back.');
      const prev=cur.rows.find(r=>r._id===id);
      if(!prev)return _hleaveNo('missing','That request no longer exists.');
      if(opts.expectedRev!==undefined&&opts.expectedRev!==null&&prev.rev!==opts.expectedRev)return _hleaveNo('stale','This request was changed by someone else. The list has been refreshed: look again.');
      const emp=_hleaveEmpById(prev.employeeId);
      const ctx={emp,policy:_hleavePolicyNow(),requests:cur.rows};
      const pre=hleaveDecideBuild(prev,action,note,session.u,session.name,hrmServerNow(),ctx);
      if(pre.error)return _hleaveNo('invalid',pre.error);
      // approving, or cancelling an approved request, changes the person's days: the payslips are checked
      if(action==='approve'||(action==='cancel'&&prev.status==='approved')){
        const g=await _hleaveSlipGuard(prev.employeeId,prev.dates);
        if(g.block)return _hleaveNo('paid-slip',g.block);
        if(g.needsConfirm&&!opts.confirmApproved)return _hleaveNo('approved-slip',g.text,{needsConfirm:true});
      }
      let built=null;
      await runTransaction(hdb,async tx=>{
        const ref=doc(db,'leave_requests',id);
        const sn=await tx.get(ref);
        if(!sn.exists())throw Object.assign(new Error('That request no longer exists.'),{hleaveCode:'missing'});
        const p=Object.assign({_id:id},sn.data());
        if(p.rev!==prev.rev||p.status!==prev.status)throw Object.assign(new Error('This request was changed by someone else while you were deciding. Look again.'),{hleaveCode:'stale'});
        const b=hleaveDecideBuild(p,action,note,session.u,session.name,hrmServerNow(),ctx);
        if(b.error)throw Object.assign(new Error(b.error),{hleaveCode:'invalid'});
        tx.set(ref,b.data);
        built=b;
      });
      _hleaveStore[id]=Object.assign({_id:id},built.data);
      const verb={approve:'approved',reject:'rejected',cancel:'cancelled'}[action];
      const words=hleaveTypeLabel(prev.type)+' for '+prev.employeeName+', '+prev.from+(prev.to!==prev.from?' to '+prev.to:'');
      try{if(typeof logActivity==='function')await logActivity('Leave '+verb,words+(built.data.note?' ('+built.data.note.slice(0,100)+')':''));}catch(e){}
      try{
        if(typeof _hrmNotify==='function'){
          const msg='Your '+words+' was '+verb+' by '+session.name+'.'+(built.data.note?' '+(action==='approve'?'Note: ':'Reason: ')+built.data.note:'');
          if(emp&&emp.username)await _hrmNotify({type:'leave_'+verb,title:'Leave '+verb,message:msg,forUser:emp.username,relatedTo:'leave:'+id,priority:action==='approve'?'normal':'high'});
          if(prev.requestedBy&&prev.requestedBy!==session.u&&prev.requestedBy!==(emp&&emp.username))await _hrmNotify({type:'leave_'+verb,title:'Leave '+verb,message:words+' was '+verb+' by '+session.name+'.',forUser:prev.requestedBy,relatedTo:'leave:'+id,priority:'normal'});
        }
      }catch(e){}
      try{if(typeof hleaveRefreshViews==='function')await hleaveRefreshViews();}catch(e){}
      return{ok:true,code:'ok',message:'Leave '+verb+'.',id,data:built.data};
    }finally{delete _hleaveBusy[id];}
  }catch(e){
    if(e&&e.hleaveCode)return _hleaveNo(e.hleaveCode,e.message);
    return _hleaveRefused(e);
  }
}

/* ───────────── phase 2: what attendance and payroll read ─────────────
   js/hrm.js calls these behind `typeof`. Only APPROVED requests count; a pending, rejected or cancelled one changes nothing anywhere.
   The meaning on a day, for a person with approved leave on it:
     no punch, leave          not absent (nothing is deducted); a half day leaves 0.5 absent
     no punch, NO request     an absence. With leaveAutoDeduct on (and leave in force) the day is taken from Annual, then Casual (0.5 for the open half of a half day); what
                              nothing covers stays an absence and is docked. A day an approver reversed is neither (leave_adjustments). All derived by hleaveDeriveAuto
     punched                  present as before; nothing is judged late / early / overtime on that day (the person was on leave); listed as "worked on leave"
     a correction marked the day unpaid   the correction wins (it is the more specific, hand-made decision) and the leave is not credited
   Sundays and holidays never reach here (the counted dates exclude them, and attendance already excuses them). Leave is only read while leaveActive is ON and
   from leaveFrom; with it OFF no query is made and every result is byte-identical to before. */

// rows -> {empId: {day: {id,type,paid,half}}}, approved only, optionally limited to a range
function hleaveMap(rows,startDay,endDay){
  const m={};
  (Array.isArray(rows)?rows:[]).forEach(r=>{
    if(!r||r.status!=='approved'||!r.employeeId||!Array.isArray(r.dates)||!hleaveTypeOk(r.type))return;   // an old 'unpaid' row covers nothing
    r.dates.forEach(d=>{
      if(typeof d!=='string'||(startDay&&d<startDay)||(endDay&&d>endDay))return;
      const prev=m[r.employeeId]&&m[r.employeeId][d];
      if(prev&&!prev.half)return;                                  // two approved requests cannot overlap (checked), but a whole day beats a half
      (m[r.employeeId]=m[r.employeeId]||{})[d]={id:r._id||'',type:r.type,paid:true,half:r.halfDay===true};
    });
  });
  return m;
}

/* The approved leave of a range, with ONE range query on `from` (92 days of look-back, which the 60-day cap on a request makes enough). Never throws:
   {map, rows, unread}. A failed read, or an answer from the device copy, is `unread`: the caller must then fail closed. */
async function hleaveLoad(startDay,endDay){
  try{
    if(typeof getDocs!=='function'||typeof collection!=='function'||typeof query!=='function'||typeof where!=='function')return{map:{},rows:[],unread:true};
    const snap=await getDocs(query(collection(db,'leave_requests'),where('from','>=',_hleaveAdd(startDay,-92)),where('from','<=',endDay)));
    if(snap.metadata&&snap.metadata.fromCache)return{map:{},rows:[],unread:true};
    const rows=snap.docs.map(d=>Object.assign({_id:d.id},d.data()));
    rows.forEach(r=>{_hleaveStore[r._id]=r;});
    return{map:hleaveMap(rows,startDay,endDay),rows,unread:false};
  }catch(e){return{map:{},rows:[],unread:true};}
}
/* What auto-deduction needs beyond the approved days of the range: EVERY request (any status, including future ones: they reserve days) that can touch the leave year, and every
   reversal (leave_adjustments) from `from` on. Two queries, never throws: {rows, adjustments, unread}. A failed read, or an answer from the device copy, is `unread`: the caller fails closed. */
async function hleaveLoadAutoCtx(from){
  try{
    if(typeof getDocs!=='function'||typeof collection!=='function'||typeof query!=='function'||typeof where!=='function')return{rows:[],adjustments:[],unread:true};
    const [rq,ad]=await Promise.all([
      getDocs(query(collection(db,'leave_requests'),where('from','>=',_hleaveAdd(from,-92)))),
      getDocs(query(collection(db,'leave_adjustments'),where('date','>=',from)))
    ]);
    if((rq.metadata&&rq.metadata.fromCache)||(ad.metadata&&ad.metadata.fromCache))return{rows:[],adjustments:[],unread:true};
    const rows=rq.docs.map(d=>Object.assign({_id:d.id},d.data()));
    rows.forEach(r=>{_hleaveStore[r._id]=r;});
    return{rows,adjustments:ad.docs.map(d=>Object.assign({_id:d.id},d.data())),unread:false};
  }catch(e){return{rows:[],adjustments:[],unread:true};}
}
// Should the readers ask at all for a range ending on `endDay`? (on, and the start day not after it)
function hleaveReadable(policies,endDay){return hleaveActiveOn(hleavePolicy(policies),endDay);}

/* One person's approved leave for the worker's own widget (getMyMonthSummary): their OWN requests only (a worker may read nothing else), by employeeUsername.
   Returns {day: entry} or null when there is nothing to apply (leave off, no username, a failed read): the caller then counts exactly as before. */
async function hleaveEmpRange(emp,startDay,endDay){
  try{
    if(!emp||!emp.username||!hleaveActiveOn(_hleavePolicyNow(),endDay))return null;
    if(typeof getDocs!=='function'||typeof collection!=='function'||typeof query!=='function'||typeof where!=='function')return null;
    const snap=await getDocs(query(collection(db,'leave_requests'),where('employeeUsername','==',emp.username)));
    if(snap.metadata&&snap.metadata.fromCache)return null;
    const rows=snap.docs.map(d=>Object.assign({_id:d.id},d.data())).filter(r=>r.employeeId===(emp._id||emp.id));
    const mine=(hleaveMap(rows,startDay,endDay)[emp._id||emp.id])||null;
    return mine&&Object.keys(mine).length?mine:null;
  }catch(e){return null;}
}

// The daily view: one day read once per session (a failed read is tried again), then asked for per person.
const _hleaveDayStore={};                                    // 'YYYY-MM-DD' -> {map, unread, busy}
function hleaveDayEntry(empId,date){
  const st=_hleaveDayStore[date];
  if(!st||st.unread||!st.map)return null;
  return(st.map[empId]&&st.map[empId][date])||null;
}
function hleaveEnsureDay(date,done){
  if(!(typeof session!=='undefined'&&session&&(session.role==='owner'||session.role==='manager'))||!_hleaveIsDay(date))return;
  if(!hleaveActiveOn(_hleavePolicyNow(),date))return;
  const st=_hleaveDayStore[date];
  if(st&&!st.unread)return;
  if(st&&st.busy)return;
  _hleaveDayStore[date]={map:{},unread:true,busy:true};
  hleaveLoad(date,date).then(r=>{
    _hleaveDayStore[date]={map:r.map,unread:!!r.unread,busy:false};
    if(!r.unread&&Object.keys(r.map).length&&typeof done==='function')done();
  });
}
function hleaveDayForget(date){if(date)delete _hleaveDayStore[date];else Object.keys(_hleaveDayStore).forEach(k=>{delete _hleaveDayStore[k];});}

// The visible mark. Text, not colour alone. `why` is staff-controlled text and is escaped.
function hleaveChipHTML(why,label){
  return'<span class="hleave-chip" title="'+_hleaveEsc(why||'On leave')+'" style="display:inline-block;margin-left:6px;padding:1px 7px;border:1px solid var(--accent-info,var(--border));border-radius:10px;font-size:11px;font-weight:600;color:var(--accent-info,var(--muted));vertical-align:middle">'+_hleaveEsc(label||'leave')+'</span>';
}
function hleaveEntryWords(en){
  if(!en)return'';
  return hleaveTypeLabel(en.type)+(en.half?' (half day)':'')+(en.paid?'':(en.half?', not paid: half a day deducted':', not paid: deducted like an absence'));
}

/* ───────────── phase 3: the calendar and the worker's own view ─────────────
   hleaveCalendarMonth(rows, 'YYYY-MM') -> {ym, firstDow, days:[{d, dow, off:'Sunday'|'', entries:[{id,name,type,status,half}]}]}. Pending and approved requests only (a rejected or
   cancelled one is not on the calendar); every counted day of a request is one entry on that day; names are sorted. Pure: the screen draws it with textContent. */
function hleaveCalendarMonth(rows,ym){
  const out={ym,firstDow:0,days:[]};
  if(typeof ym!=='string'||!/^\d{4}-\d{2}$/.test(ym)||!_hleaveIsDay(ym+'-01'))return out;
  const first=ym+'-01';
  out.firstDow=_hleaveDow(first);
  const byDay={};
  (Array.isArray(rows)?rows:[]).forEach(r=>{
    if(!r||(r.status!=='pending'&&r.status!=='approved')||!Array.isArray(r.dates))return;
    r.dates.forEach(d=>{
      if(typeof d!=='string'||d.slice(0,7)!==ym)return;
      (byDay[d]=byDay[d]||[]).push({id:r._id||'',name:String(r.employeeName||''),type:r.type,status:r.status,half:r.halfDay===true});
    });
  });
  for(let d=first;d.slice(0,7)===ym;d=_hleaveAdd(d,1)){
    const e=(byDay[d]||[]).slice().sort((a,b)=>a.name.localeCompare(b.name)||a.status.localeCompare(b.status));
    out.days.push({d,dow:_hleaveDow(d),off:_hleaveDow(d)===0?'Sunday':'',entries:e});
  }
  return out;
}

/* The worker's own leave, read-only: {rows (their own requests, newest first), balance, year, active}. Reads only requests whose employeeUsername is the signed-in
   person's (the only thing the rules let a worker read). Never throws: {unread:true} on a failed read. Self-service REQUESTS are a follow-up: today a request is
   entered on a person's behalf by Afnan, Ammar or Mustafa. */
async function hleaveMine(emp){
  try{
    const pol=_hleavePolicyNow();
    if(!emp||!emp.username||!pol.active)return{active:false,rows:[],balance:null,year:'',unread:false};
    if(typeof getDocs!=='function'||typeof collection!=='function'||typeof query!=='function'||typeof where!=='function')return{active:true,rows:[],balance:null,year:'',unread:true};
    const snap=await getDocs(query(collection(db,'leave_requests'),where('employeeUsername','==',emp.username)));
    if(snap.metadata&&snap.metadata.fromCache)return{active:true,rows:[],balance:null,year:'',unread:true};
    const id=emp._id||emp.id;
    const rows=snap.docs.map(d=>Object.assign({_id:d.id},d.data())).filter(r=>r.employeeId===id).sort((a,b)=>String(b.from).localeCompare(String(a.from)));
    const year=hleaveYearOf(_hleaveToday(),pol.yearStart);
    const join=hleaveJoinOf(emp),aFrom=hleaveAnnualStart(pol,join);
    return{active:true,rows,balance:hleaveBalance(pol,rows,id,year,undefined,join),year,unread:false,annualFrom:aFrom&&_hleaveToday()<aFrom?aFrom:''};
  }catch(e){return{active:true,rows:[],balance:null,year:'',unread:true};}
}
// The "My leave" card on the worker's Me page (js/shared.js calls it after the page is drawn). Text only; nothing here writes.
async function hleaveMeAfterRender(){
  const host=typeof document!=='undefined'?document.getElementById('hleave-me'):null;
  if(!host||typeof session==='undefined'||!session)return;
  const emp=session.employee||(typeof allEmployees!=='undefined'?allEmployees:[]).find(e=>e&&e.username===session.u)||null;
  const m=await hleaveMine(emp);
  if(!m.active)return;
  while(host.firstChild)host.removeChild(host.firstChild);
  const card=_hleaveN('div','card');card.style.cssText='padding:14px;margin-top:12px';
  card.appendChild(_hleaveN('div','card-title','My leave'));
  if(m.unread){card.appendChild(_hleaveN('div',null,'Your leave could not be read right now. Try again later.'));host.appendChild(card);return;}
  const pol=_hleavePolicyNow();
  if(m.annualFrom)card.appendChild(_hleaveN('div',null,hleaveAnnualLine(pol,m.annualFrom))).style.cssText='font-size:14px;margin-top:4px';
  HLEAVE_TYPES.forEach(t=>{
    const b=m.balance[t];
    if(t==='annual'&&m.annualFrom)return;
    if(b.allowance==null&&!b.used&&!b.pending&&!b.auto)return;
    const line=hleaveTypeLabel(t)+': '+(b.allowance==null?(b.used+' used'):(b.remaining+' left of '+b.allowance))+(b.pending?' ('+b.pending+' waiting for approval)':'')+(b.auto?' ('+b.auto+' taken automatically for absences)':'')+' in '+_hleaveYearWords(m.year,pol.yearStart);
    card.appendChild(_hleaveN('div',null,line)).style.cssText='font-size:14px;margin-top:4px';
  });
  if(hleaveAutoOn(pol,_hleaveToday()))card.appendChild(_hleaveN('div',null,'An absence with no request is also taken from your leave. Those days are not counted here: your payslip shows them.')).style.cssText='font-size:12px;color:var(--muted);margin-top:4px';
  const recent=m.rows.filter(r=>r.status==='approved'||r.status==='pending').slice(0,5);
  if(recent.length){
    card.appendChild(_hleaveN('div',null,'Your requests')).style.cssText='font-weight:600;margin-top:10px;font-size:13px';
    recent.forEach(r=>card.appendChild(_hleaveN('div',null,_hleaveRangeWords(r)+' · '+hleaveTypeLabel(r.type)+' · '+_hleaveDaysWords(r)+' · '+r.status)).style.cssText='font-size:13px;margin-top:2px');
  }
  card.appendChild(_hleaveN('div',null,'To ask for leave, tell Mustafa, Afnan or Ammar: they enter it for you.')).style.cssText='font-size:12px;color:var(--muted);margin-top:8px';
  host.appendChild(card);
}

/* ───────────── the screen: HRM > Leave ─────────────
   Built with createElement + textContent only: no staff-controlled text is ever put in a page as markup. */
const _hleaveUi={tab:'pending',year:'',month:'',status:'all',rows:null,unread:false,loading:false,busy:false,msg:'',msgErr:false,
  decide:{id:'',action:'',note:'',confirm:false,needsConfirm:false,text:''},
  form:{empId:'',type:'annual',from:'',to:'',half:false,reason:''},seq:0};

function _hleaveN(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=String(text);return n;}
function _hleaveFmtAt(ms){
  if(!ms)return'';
  const d=new Date(Number(ms)+5*3600000);   // Karachi clock, never the device's
  const p=n=>String(n).padStart(2,'0');
  return d.getUTCFullYear()+'-'+p(d.getUTCMonth()+1)+'-'+p(d.getUTCDate())+' '+p(d.getUTCHours())+':'+p(d.getUTCMinutes());
}
function _hleaveRangeWords(r){return r.from===r.to?r.from:(r.from+' to '+r.to);}
function _hleaveDaysWords(r){const d=Number(r.days)||0;return d+(d===1?' day':' days')+(r.halfDay?' (half day)':'');}

// "2026" for a calendar leave year, "1 Apr 2026 to 31 Mar 2027" otherwise
function _hleaveYearWords(year,ys){
  if(hleaveYearStartOf(ys)===HLEAVE_YEAR_START_DEFAULT)return String(year);
  const w=hleaveYearRange(year,ys),M=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const f=d=>(+d.slice(8,10))+' '+M[+d.slice(5,7)-1]+' '+d.slice(0,4);
  return f(w.from)+' to '+f(w.to);
}
function renderLeavePage(){
  if(!hleaveCanManage())return'<div class="empty">Leave is restricted to Afnan, Ammar and Mustafa.</div>';
  return'<div id="hleave-root"></div>';
}
async function hleaveAfterRender(){
  if(!hleaveCanManage())return;
  const u=_hleaveUi;
  if(!u.year)u.year=hleaveYearOf(_hleaveToday(),_hleavePolicyNow().yearStart);
  if(!u.month)u.month=_hleaveToday().slice(0,7);
  if(!u.form.from){u.form.from=_hleaveToday();u.form.to=u.form.from;}
  _hleavePaint();
  await hleaveReload();
}
/* The days that came off leave by themselves for absences with no request, for the balances of one leave year: the SAME absences payroll takes them from
   (_computeAttendanceRange, up to yesterday) and the reversals. Reads one attendance day per day of the leave year, so only a view that shows a balance asks
   for it, and once until the page reloads its rows. u.auto = {year, status:'loading'|'ready'|'unread', byEmp, adjustments}. */
function _hleaveAutoWanted(pol){return!!(pol&&pol.active&&pol.autoDeduct&&typeof _computeAttendanceRange==='function');}
async function _hleaveAutoLoad(year,pol){
  const u=_hleaveUi;
  if(u.auto&&u.auto.year===year)return;
  const mine=u.auto={year,status:'loading',byEmp:{},adjustments:[]};
  await null;                                            // the caller is painting: never repaint inside its paint
  try{
    const w=hleaveYearRange(year,pol.yearStart),from=hleaveAutoFromDay(pol,w.from),yest=_hleaveAdd(_hleaveToday(),-1),to=w.to<yest?w.to:yest;
    if(from<=to){
      const [r,ctx]=await Promise.all([_computeAttendanceRange(from,to,{today:_hleaveToday(),tag:'[Leave balances]',label:from+' to '+to,collectAbsences:true}),hleaveLoadAutoCtx(from)]);
      if(ctx.unread||(r.failedDays||[]).length)throw new Error('some days could not be read');
      Object.keys(r.byEmp).forEach(id=>{mine.byEmp[id]=r.byEmp[id].absentDays||[];});
      mine.adjustments=ctx.adjustments;
    }
    mine.status='ready';
  }catch(e){console.warn('[leave] automatic days not read:',e&&e.message);mine.status='unread';}
  if(u.auto!==mine)return;
  if(u.tab==='new'&&u.paintPreview)u.paintPreview();else _hleavePaint();      // the form keeps its caret: only its balance line changes
}
function _hleaveAutoOf(empId,year){const a=_hleaveUi.auto;return a&&a.year===year&&a.status==='ready'?{absences:a.byEmp[empId]||[],adjustments:a.adjustments}:undefined;}
async function hleaveReload(){
  const u=_hleaveUi,seq=++u.seq;
  u.auto=null;
  u.loading=true;_hleavePaint();
  const r=await hleaveLoadYear(u.year);
  if(seq!==u.seq)return;
  u.loading=false;u.unread=r.unread;u.rows=r.unread?null:r.rows;
  _hleavePaint();
}
async function hleaveRefreshViews(){
  // a decision changes what attendance shows: the day and month caches are dropped and the open views repainted
  try{hleaveDayForget();}catch(e){}
  try{if(typeof monthlyAttendanceCache!=='undefined')Object.keys(monthlyAttendanceCache).forEach(k=>{delete monthlyAttendanceCache[k];});}catch(e){}
  try{if(typeof document!=='undefined'&&document.getElementById('hleave-root'))await hleaveReload();}catch(e){}
}

function _hleaveEmpList(){
  return(typeof allEmployees!=='undefined'?allEmployees:[]).filter(e=>e&&e.status!=='inactive').slice().sort((a,b)=>String(a.name||'').localeCompare(String(b.name||'')));
}

function _hleavePaint(){
  const root=typeof document!=='undefined'?document.getElementById('hleave-root'):null;
  if(!root)return;
  const u=_hleaveUi;
  while(root.firstChild)root.removeChild(root.firstChild);
  const pol=_hleavePolicyNow();
  // header
  const head=_hleaveN('div','page-head');
  const title=_hleaveN('div','page-title','Leave');
  const sub=_hleaveN('div','page-sub','Requests, approvals and yearly balances. Leave year '+_hleaveYearWords(u.year,_hleavePolicyNow().yearStart)+' (Karachi).');
  const hl=_hleaveN('div');hl.appendChild(title);hl.appendChild(sub);head.appendChild(hl);
  const yr=_hleaveN('div');yr.style.cssText='display:flex;gap:6px;align-items:center';
  const prev=_hleaveN('button','btn-outline','◀');prev.title='Previous year';prev.addEventListener('click',()=>{u.year=String(+u.year-1);hleaveReload();});
  const next=_hleaveN('button','btn-outline','▶');next.title='Next year';next.addEventListener('click',()=>{u.year=String(+u.year+1);hleaveReload();});
  yr.appendChild(prev);yr.appendChild(_hleaveN('b',null,u.year));yr.appendChild(next);
  head.appendChild(yr);
  root.appendChild(head);
  // the switch, and what is not set
  if(!pol.active){
    const b=_hleaveN('div','card','Leave is OFF. Nothing here changes attendance or payroll, and no request can be entered, until an owner turns on "Leave Active" in Policy Engine.');
    b.style.cssText='padding:12px;margin-bottom:12px;border-left:3px solid var(--accent-warning);background:var(--accent-warning-soft)';
    root.appendChild(b);
  }else if(pol.from){
    const b=_hleaveN('div','card','Leave counts from '+pol.from+'. Attendance and payroll are unchanged for earlier days.');
    b.style.cssText='padding:10px;margin-bottom:12px';root.appendChild(b);
  }
  const unset=HLEAVE_TYPES.filter(t=>pol.allowance[t]==null).map(hleaveTypeLabel);
  if(unset.length){
    const b=_hleaveN('div','card','Yearly allowance not set (to be confirmed with the accountant, then entered in Policy Engine): '+unset.join(', ')+'. A type with no allowance cannot be requested or approved.');
    b.style.cssText='padding:10px;margin-bottom:12px;border-left:3px solid var(--accent-warning)';root.appendChild(b);
  }
  if(u.unread){
    const b=_hleaveN('div','card','The leave records could not be read from the server. Nothing is shown rather than a partial list. Try again when the connection is back.');
    b.style.cssText='padding:10px;margin-bottom:12px;border-left:3px solid var(--accent-danger)';root.appendChild(b);
  }
  // tabs
  const tabs=_hleaveN('div');tabs.style.cssText='display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap';
  const pend=(u.rows||[]).filter(r=>r.status==='pending').length;
  [['pending','Approvals'+(pend?' ('+pend+')':'')],['all','All requests'],['calendar','Calendar'],['balances','Balances'],['new','New request']].forEach(t=>{
    const b=_hleaveN('button',u.tab===t[0]?'btn-primary':'btn-outline',t[1]);
    b.addEventListener('click',()=>{u.tab=t[0];u.msg='';u.decide.id='';_hleavePaint();});
    tabs.appendChild(b);
  });
  root.appendChild(tabs);
  if(u.msg){const m=_hleaveN('div',null,u.msg);m.style.cssText='margin-bottom:10px;font-weight:600;color:'+(u.msgErr?'var(--accent-danger)':'var(--accent-success)');root.appendChild(m);}
  if(u.loading&&!u.rows){root.appendChild(gvLoaderNode('Loading'));return;}
  if(u.tab==='new'){_hleavePaintForm(root,pol);return;}
  if(!u.rows){return;}
  if(u.tab==='balances'){_hleavePaintBalances(root,pol);return;}
  if(u.tab==='calendar'){_hleavePaintCalendar(root);return;}
  _hleavePaintList(root,pol);
}

function _hleaveCard(r,pol){
  const u=_hleaveUi;
  const c=_hleaveN('div','card');c.style.cssText='padding:14px;margin-bottom:10px';
  const top=_hleaveN('div');top.style.cssText='display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap';
  const l=_hleaveN('div');
  l.appendChild(_hleaveN('div',null,r.employeeName||'(unnamed)')).style.cssText='font-weight:700;font-size:15px';
  l.appendChild(_hleaveN('div',null,hleaveTypeLabel(r.type)+' · '+_hleaveRangeWords(r)+' · '+_hleaveDaysWords(r))).style.cssText='font-size:13px;margin-top:2px';
  top.appendChild(l);
  const st=_hleaveN('span',null,r.status.toUpperCase());
  st.style.cssText='font-size:12px;font-weight:700;padding:2px 8px;border-radius:10px;border:1px solid var(--border);height:fit-content;color:'+({approved:'var(--accent-success)',pending:'var(--accent-warning)',rejected:'var(--accent-danger)',cancelled:'var(--muted)'}[r.status]||'var(--muted)');
  top.appendChild(st);c.appendChild(top);
  const why=_hleaveN('div',null,'Reason: '+r.reason);why.style.cssText='margin-top:6px;font-size:13px';c.appendChild(why);
  const meta=_hleaveN('div',null,'Entered by '+(r.requestedByName||r.requestedBy)+(r.onBehalf?' on behalf':'')+' · '+_hleaveFmtAt(r.createdAt));meta.style.cssText='margin-top:4px;font-size:12px;color:var(--muted)';c.appendChild(meta);
  if(r.status!=='pending'&&r.decidedBy){
    const d=_hleaveN('div',null,'Decided by '+(r.decidedByName||r.decidedBy)+' · '+_hleaveFmtAt(r.decidedAt)+(r.note?' · '+r.note:''));d.style.cssText='margin-top:4px;font-size:12px;color:var(--muted)';c.appendChild(d);
  }
  const hist=Array.isArray(r.edits)?r.edits.filter(e=>e&&e.decidedBy):[];
  if(hist.length){const h=_hleaveN('div',null,'History: '+hist.map(e=>e.status+' by '+(e.decidedByName||e.decidedBy)+(e.note?' ('+e.note+')':'')).join(' → '));h.style.cssText='margin-top:4px;font-size:12px;color:var(--muted)';c.appendChild(h);}
  // the decision controls
  const own=String(r.employeeUsername||'')===String(session.u);
  const can=[];
  if(r.status==='pending'){if(!own)can.push('approve');can.push('reject','cancel');}
  else if(r.status==='approved')can.push('cancel');
  if(can.length){
    const row=_hleaveN('div');row.style.cssText='display:flex;gap:8px;margin-top:10px;flex-wrap:wrap';
    can.forEach(a=>{
      const b=_hleaveN('button',a==='approve'?'btn-primary btn-sm':'btn-outline btn-sm',{approve:'Approve',reject:'Reject',cancel:'Cancel request'}[a]);
      b.addEventListener('click',()=>{u.decide={id:r._id,action:a,note:'',confirm:false,needsConfirm:false,text:''};u.msg='';_hleavePaint();});
      row.appendChild(b);
    });
    if(r.status==='pending'&&own)row.appendChild(_hleaveN('span',null,'This is your own request: another approver must approve it.')).style.cssText='font-size:12px;color:var(--muted);align-self:center';
    c.appendChild(row);
  }
  if(u.decide.id===r._id)c.appendChild(_hleaveDecideBox(r));
  return c;
}

function _hleaveDecideBox(r){
  const u=_hleaveUi,d=u.decide;
  const box=_hleaveN('div');box.style.cssText='margin-top:10px;padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--surface-2)';
  const need=d.action!=='approve';
  box.appendChild(_hleaveN('div',null,{approve:'Approve this leave. A note is optional.',reject:'Reject this leave. Write why (at least '+HLEAVE_NOTE_MIN+' characters).',cancel:'Cancel this request. Write why (at least '+HLEAVE_NOTE_MIN+' characters).'}[d.action])).style.cssText='font-size:13px;font-weight:600;margin-bottom:6px';
  const ta=_hleaveN('textarea');ta.rows=2;ta.maxLength=HLEAVE_NOTE_MAX;ta.value=d.note;ta.placeholder=need?'Reason (required)':'Note (optional)';ta.style.cssText='width:100%;padding:6px;border:1px solid var(--border);border-radius:6px';
  ta.addEventListener('input',()=>{d.note=ta.value;});
  box.appendChild(ta);
  if(d.needsConfirm){
    box.appendChild(_hleaveN('div',null,d.text)).style.cssText='margin-top:6px;font-size:13px;color:var(--accent-warning)';
    const lab=_hleaveN('label');lab.style.cssText='display:flex;gap:6px;align-items:center;margin-top:6px;font-size:13px';
    const cb=_hleaveN('input');cb.type='checkbox';cb.checked=d.confirm;cb.addEventListener('change',()=>{d.confirm=cb.checked;});
    lab.appendChild(cb);lab.appendChild(_hleaveN('span',null,'I understand'));box.appendChild(lab);
  }
  const foot=_hleaveN('div');foot.style.cssText='display:flex;gap:8px;margin-top:8px';
  const go=_hleaveN('button','btn-primary btn-sm',u.busy?'Saving…':'Confirm');go.disabled=u.busy;
  go.addEventListener('click',()=>{_hleaveDo(r);});
  const no=_hleaveN('button','btn-outline btn-sm','Back');no.addEventListener('click',()=>{u.decide={id:'',action:'',note:'',confirm:false,needsConfirm:false,text:''};_hleavePaint();});
  foot.appendChild(go);foot.appendChild(no);box.appendChild(foot);
  return box;
}

async function _hleaveDo(r){
  const u=_hleaveUi,d=u.decide;
  if(u.busy)return;
  u.busy=true;u.msg='Saving…';u.msgErr=false;_hleavePaint();
  const res=await hleaveDecide(r._id,d.action,d.note,{confirmApproved:d.confirm,expectedRev:r.rev});
  u.busy=false;
  if(res.ok){
    u.decide={id:'',action:'',note:'',confirm:false,needsConfirm:false,text:''};
    u.msg=res.message;u.msgErr=false;
    if(typeof showToast==='function')showToast(res.message);
    await hleaveReload();
    return;
  }
  u.msg=res.message||'Not saved.';u.msgErr=true;
  if(res.needsConfirm){d.needsConfirm=true;d.text=res.message;u.msg='Tick the box to confirm, then press Confirm again.';}
  if(res.code==='stale')await hleaveReload();
  _hleavePaint();
}

function _hleavePaintList(root,pol){
  const u=_hleaveUi;
  let rows=u.rows.slice().sort((a,b)=>String(b.from).localeCompare(String(a.from))||String(b.createdAt).localeCompare(String(a.createdAt)));
  if(u.tab==='pending')rows=rows.filter(r=>r.status==='pending').reverse();
  else if(u.status!=='all')rows=rows.filter(r=>r.status===u.status);
  if(u.tab==='all'){
    const f=_hleaveN('div');f.style.cssText='margin-bottom:10px';
    const sel=_hleaveN('select');sel.style.cssText='padding:6px;border:1px solid var(--border);border-radius:6px';
    ['all'].concat(HLEAVE_STATUSES).forEach(s=>{const o=_hleaveN('option',null,s==='all'?'Every status':s);o.value=s;if(s===u.status)o.selected=true;sel.appendChild(o);});
    sel.addEventListener('change',()=>{u.status=sel.value;_hleavePaint();});
    f.appendChild(sel);root.appendChild(f);
  }
  if(!rows.length){root.appendChild(_hleaveN('div','empty',u.tab==='pending'?'No requests are waiting for a decision.':'No leave requests.'));return;}
  rows.forEach(r=>root.appendChild(_hleaveCard(r,pol)));
}

function _hleavePaintBalances(root,pol){
  const u=_hleaveUi;
  if(_hleaveAutoWanted(pol)){
    _hleaveAutoLoad(u.year,pol);
    if(u.auto.status==='loading'){root.appendChild(gvLoaderNode('Loading'));root.appendChild(_hleaveN('div',null,'Reading the attendance of the leave year, to count the days taken automatically for absences.')).style.cssText='font-size:13px;color:var(--muted);text-align:center';return;}
    if(u.auto.status==='unread'){
      const b=_hleaveN('div','card','The attendance could not be read, so the days taken automatically for absences are NOT counted below: people can have less leave left than it says. Open the page again before you use these figures.');
      b.style.cssText='padding:10px;margin-bottom:12px;border-left:3px solid var(--accent-danger)';root.appendChild(b);
    }
  }
  const card=_hleaveN('div','card');card.style.cssText='padding:14px;overflow-x:auto';
  const t=_hleaveN('table');t.style.cssText='width:100%;border-collapse:collapse;font-size:14px';
  const hr=_hleaveN('tr');
  hr.appendChild(_hleaveN('th',null,'Person')).style.cssText='text-align:left;padding:8px';
  HLEAVE_TYPES.forEach(ty=>hr.appendChild(_hleaveN('th',null,hleaveTypeLabel(ty)+(pol.allowance[ty]!=null?' (of '+pol.allowance[ty]+')':''))).style.cssText='text-align:center;padding:8px');
  const th=_hleaveN('thead');th.style.background='var(--surface-2)';th.appendChild(hr);t.appendChild(th);
  const tb=_hleaveN('tbody');
  _hleaveEmpList().forEach(e=>{
    const join=hleaveJoinOf(e),aFrom=hleaveAnnualStart(pol,join),held=!!aFrom&&_hleaveToday()<aFrom;
    const bal=hleaveBalance(pol,u.rows,e._id,u.year,_hleaveAutoOf(e._id,u.year),join);
    const tr=_hleaveN('tr');tr.style.borderBottom='1px solid var(--border)';
    tr.appendChild(_hleaveN('td',null,e.name||'')).style.cssText='padding:8px';
    HLEAVE_TYPES.forEach(ty=>{
      const b=bal[ty];
      if(ty==='annual'&&held){tr.appendChild(_hleaveN('td',null,'Annual from '+_hleaveDayText(aFrom))).style.cssText='padding:8px;text-align:center';return;}
      const txt=(b.allowance==null?(b.used+' used, allowance not set'+(b.pending?', '+b.pending+' pending':'')):(b.remaining+' left ('+b.used+' used'+(b.pending?', '+b.pending+' pending':'')+(b.auto?', '+b.auto+' automatic':'')+')'));
      tr.appendChild(_hleaveN('td',null,txt)).style.cssText='padding:8px;text-align:center';
    });
    tb.appendChild(tr);
  });
  t.appendChild(tb);card.appendChild(t);root.appendChild(card);
  root.appendChild(_hleaveN('div',null,'Left = yearly allowance minus approved days minus pending days'+(_hleaveAutoWanted(pol)?' minus days taken automatically for absences up to yesterday':'')+'. Sundays and public holidays inside a request do not use any leave. No carry-forward.')).style.cssText='font-size:12px;color:var(--muted);margin-top:8px';
}

function _hleavePaintCalendar(root){
  const u=_hleaveUi;
  const cal=hleaveCalendarMonth(u.rows,u.month);
  const bar=_hleaveN('div');bar.style.cssText='display:flex;gap:8px;align-items:center;margin-bottom:10px';
  const shift=n=>{const y=+u.month.slice(0,4),m=+u.month.slice(5,7)-1+n;const d=new Date(Date.UTC(y,m,1));u.month=d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0');if(u.month.slice(0,4)!==u.year){u.year=u.month.slice(0,4);hleaveReload();}else _hleavePaint();};
  const pb=_hleaveN('button','btn-outline','◀');pb.addEventListener('click',()=>shift(-1));
  const nb=_hleaveN('button','btn-outline','▶');nb.addEventListener('click',()=>shift(1));
  bar.appendChild(pb);bar.appendChild(_hleaveN('b',null,u.month));bar.appendChild(nb);
  root.appendChild(bar);
  const grid=_hleaveN('div');grid.style.cssText='display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px';
  ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].forEach(n=>{const h=_hleaveN('div',null,n);h.style.cssText='font-size:12px;font-weight:700;color:var(--muted);text-align:center';grid.appendChild(h);});
  for(let i=0;i<cal.firstDow;i++)grid.appendChild(_hleaveN('div'));
  cal.days.forEach(day=>{
    const c=_hleaveN('div','card');c.style.cssText='padding:6px;min-height:64px;font-size:12px;'+(day.off?'opacity:0.6':'');
    c.appendChild(_hleaveN('div',null,String(+day.d.slice(8))+(day.off?' · Sunday':''))).style.cssText='font-weight:700';
    day.entries.forEach(e=>{
      const t=_hleaveN('div',null,e.name+(e.half?' (half)':'')+(e.status==='pending'?' (pending)':''));
      t.title=hleaveTypeLabel(e.type)+' · '+e.status;
      t.style.cssText='margin-top:2px;overflow-wrap:anywhere;'+(e.status==='pending'?'font-style:italic;color:var(--muted)':'');
      c.appendChild(t);
    });
    grid.appendChild(c);
  });
  root.appendChild(grid);
  root.appendChild(_hleaveN('div',null,'Approved leave in plain text, pending requests in italics with "(pending)". Hover a name for the type. Rejected and cancelled requests are not shown.')).style.cssText='font-size:12px;color:var(--muted);margin-top:8px';
}

function _hleaveField(label,input){
  const w=_hleaveN('label');w.style.cssText='display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:600;min-width:150px';
  w.appendChild(_hleaveN('span',null,label));w.appendChild(input);
  input.style.cssText=(input.style.cssText||'')+';padding:7px;border:1px solid var(--border);border-radius:6px;font-weight:400';
  return w;
}

// The on-behalf entry form: a staff member enters leave for a person.
function _hleavePaintForm(root,pol){
  const u=_hleaveUi,f=u.form;
  const card=_hleaveN('div','card');card.style.cssText='padding:16px';
  card.appendChild(_hleaveN('div',null,'Enter leave for a person')).style.cssText='font-weight:700;margin-bottom:10px';
  const row=_hleaveN('div');row.style.cssText='display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end';
  const emp=_hleaveN('select');
  const o0=_hleaveN('option',null,'Pick a person');o0.value='';emp.appendChild(o0);
  _hleaveEmpList().forEach(e=>{const o=_hleaveN('option',null,e.name||'');o.value=e._id;if(e._id===f.empId)o.selected=true;emp.appendChild(o);});
  emp.addEventListener('change',()=>{f.empId=emp.value;_hleavePaint();});
  row.appendChild(_hleaveField('Person',emp));
  const ty=_hleaveN('select');
  const pickEmp=_hleaveEmpById(f.empId),pickFrom=hleaveAnnualStart(pol,hleaveJoinOf(pickEmp)),pickHeld=!!pickFrom&&_hleaveToday()<pickFrom;
  if(pickHeld&&f.type==='annual')f.type='casual';
  HLEAVE_TYPES.filter(t=>t!=='annual'||!pickHeld).forEach(t=>{const o=_hleaveN('option',null,hleaveTypeLabel(t));o.value=t;if(t===f.type)o.selected=true;ty.appendChild(o);});
  ty.addEventListener('change',()=>{f.type=ty.value;_hleavePaint();});
  row.appendChild(_hleaveField('Type',ty));
  const from=_hleaveN('input');from.type='date';from.value=f.from;from.addEventListener('change',()=>{f.from=from.value;if(f.half||!f.to||f.to<f.from)f.to=f.from;_hleavePaint();});
  row.appendChild(_hleaveField('From',from));
  const to=_hleaveN('input');to.type='date';to.value=f.to;to.disabled=f.half;to.addEventListener('change',()=>{f.to=to.value;_hleavePaint();});
  row.appendChild(_hleaveField('To',to));
  const hl=_hleaveN('label');hl.style.cssText='display:flex;gap:6px;align-items:center;font-size:13px;font-weight:600;padding-bottom:8px';
  const hc=_hleaveN('input');hc.type='checkbox';hc.checked=f.half;hc.addEventListener('change',()=>{f.half=hc.checked;if(f.half)f.to=f.from;_hleavePaint();});
  hl.appendChild(hc);hl.appendChild(_hleaveN('span',null,'Half day'));row.appendChild(hl);
  card.appendChild(row);
  const reason=_hleaveN('textarea');reason.rows=2;reason.maxLength=HLEAVE_REASON_MAX;reason.value=f.reason;reason.placeholder='Why (at least '+HLEAVE_REASON_MIN+' characters)';
  reason.style.cssText='width:100%;margin-top:10px;padding:7px;border:1px solid var(--border);border-radius:6px';
  reason.addEventListener('input',()=>{f.reason=reason.value;});
  card.appendChild(reason);
  // a live preview: the days it would use and the balance, from the same functions the save runs
  const emp1=_hleaveEmpById(f.empId);
  const prev=_hleaveN('div');prev.style.cssText='margin-top:10px;font-size:13px';
  u.paintPreview=()=>{
    const c=hleaveCountDays(f.from,f.to,f.half,_hleaveHolidayNow());
    if(c.error)prev.textContent=c.error;
    else{
      let txt='Uses '+c.days+(c.days===1?' day':' days')+'.';
      if(c.skipped.length)txt+=' Not counted: '+c.skipped.map(s=>s.d+' ('+s.why+')').join(', ')+'.';
      if(emp1&&hleaveTypeOk(f.type)&&u.rows){
        const fy=hleaveYearOf(f.from,pol.yearStart),wait=_hleaveAutoWanted(pol)&&fy===u.year;
        if(wait)_hleaveAutoLoad(fy,pol);
        const b=hleaveBalance(pol,u.rows,emp1._id,fy,_hleaveAutoOf(emp1._id,fy),hleaveJoinOf(emp1))[f.type];
        if(wait&&u.auto.status==='loading')txt+=' Counting the days left…';
        else txt+=b.allowance==null?' Allowance not set.':' '+b.remaining+' of '+b.allowance+' left in '+_hleaveYearWords(fy,pol.yearStart)+(_hleaveAutoWanted(pol)&&!_hleaveAutoOf(emp1._id,fy)?', not counting days taken automatically for absences':'')+'.';
      }
      prev.textContent=txt;
    }
  };
  u.paintPreview();
  card.appendChild(prev);
  const foot=_hleaveN('div');foot.style.marginTop='12px';
  const go=_hleaveN('button','btn-primary',u.busy?'Saving…':'Save request');go.disabled=u.busy||!pol.active;
  go.addEventListener('click',async()=>{
    if(u.busy)return;
    u.busy=true;u.msg='Saving…';u.msgErr=false;_hleavePaint();
    const r=await hleaveSubmit(f.empId,{type:f.type,from:f.from,to:f.half?f.from:f.to,halfDay:f.half,reason:f.reason});
    u.busy=false;
    if(r.ok){f.reason='';u.msg=r.message;u.msgErr=false;if(typeof showToast==='function')showToast(r.message);u.tab='pending';await hleaveReload();return;}
    u.msg=r.message||'Not saved.';u.msgErr=true;_hleavePaint();
  });
  foot.appendChild(go);card.appendChild(foot);
  root.appendChild(card);
}

if(typeof window!=='undefined'){window.hleaveReload=hleaveReload;}

if(typeof module!=='undefined'&&module.exports){
  module.exports={HLEAVE_USERS,HLEAVE_TYPES,HLEAVE_TYPE_INFO,HLEAVE_STATUSES,HLEAVE_POLICY_KEYS,HLEAVE_MIRROR_TRIGGERS,HLEAVE_REASON_MIN,HLEAVE_REASON_MAX,HLEAVE_NOTE_MIN,HLEAVE_NOTE_MAX,HLEAVE_SPAN_MAX,HLEAVE_EDITS_MAX,
    hleaveCan,hleaveCanManage,hleaveTypeLabel,hleaveTypeOk,hleaveApproversOf,hleaveApproverListed,hleaveApprover,hleaveAllocate,hleaveDeriveAuto,hleaveAutoFromDay,hleaveAutoOn,hleaveHalfDayCapError,hleavePolicy,hleaveMirror,hleaveHolidayDates,hleaveActiveOn,hleaveAnnualStart,hleaveAnnualOpenOn,hleaveAddMonths,hleaveJoinOf,hleaveHolidayFn,hleaveCountDays,hleaveYearStartOf,hleaveYearFrom,hleaveYearRange,hleaveYearOf,hleaveDaysInYear,hleaveUsed,hleaveBalance,
    hleaveMap,hleaveLoad,hleaveLoadAutoCtx,hleaveReadable,hleaveEmpRange,hleaveDayEntry,hleaveEnsureDay,hleaveDayForget,hleaveChipHTML,hleaveEntryWords,
    hleaveCalendarMonth,hleaveMine,hleaveMeAfterRender,
    hleaveValidate,hleaveBuild,hleaveDecideBuild,hleaveLoadYear,hleaveLoadEmp,hleaveSubmit,hleaveDecide,hleaveRows,renderLeavePage,hleaveAfterRender,hleaveReload};
}
