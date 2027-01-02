/* Groovy Operations — hrm-shifts.js (Shift timings, Phases 1 and 2)
   Shift templates by department and THE one place that decides a person's shift on a day.
   Plain classic script, NO import/export. Everything is prefixed `hshift` / `HSHIFT_` (top-level names are shared by every
   classic script), except `resolveShift`, the name the plan fixes. A guarded `module.exports` at the foot lets plain node
   tests require the pure half; in the browser it does nothing.

   Loaded right AFTER js/hrm.js. js/hrm.js calls into this file at CALL time only, behind `typeof`, and keeps a small legacy
   fallback inside `_attLateCutoffFor` so the app behaves exactly as before when this file is missing.

   What it does
     hshiftPolicy(policies)              normalise hrm_policies/main with a per-key fallback to the decided defaults (nothing has
                                         to be written for the defaults to apply)
     hshiftMatchDept(text,pol)           which department a free-text value is (trimmed, case-insensitive): a stored default from the Departments page (pol.deptShifts), else the fixed table, or null
     hshiftResolve(emp,dateStr,policies,requests) {start,end,graceLate,graceEarly,workDay,isHoliday,source,template}   (requests: optional approved shift requests; source 'request' when one decides the day)
     resolveShift(emp,dateStr)            the same, reading the loaded policies
     hshiftLateCutoff(emp,dateStr,pol)    'HH:MM' (start + late grace) or null when nobody can be late
     hshiftLateCount(policies,dateStr)    how many lates make one absent day
     hshiftUnassigned(employees,pol)      active people who fall back to the company default

   The toggle. `shiftTemplatesActive` (default false) with `shiftTemplatesFrom` (a day, blank = from the start of time). Off,
   or on a day before the from date, a shift is EXACTLY what it was before this file existed: the employee's own shiftStart,
   else defaultShiftStart; grace = lateGraceMinutes; lateCountBeforeAbsent is NOT read (3 lates = 1 day, as always). On, the
   resolution order is the employee's own shift, then the department's template, then the company default.
   Times are 24-hour 'HH:MM' strings in data and 12-hour ("9:00 am") on screen. Days are 'YYYY-MM-DD'. */

const HSHIFT_TIME_RE=/^([01]\d|2[0-3]):[0-5]\d$/;
const HSHIFT_LEGACY_LATES_PER_DAY=3;          // what 3 lates = 1 day has always been
const HSHIFT_COMPANY_START='09:00';           // = HRM_DEFAULT_POLICIES.defaultShiftStart (held equal by a test)
const HSHIFT_COMPANY_END='17:00';             // = HRM_DEFAULT_POLICIES.defaultShiftEnd
const HSHIFT_COMPANY_GRACE=30;                // = HRM_DEFAULT_POLICIES.lateGraceMinutes

// The fixed department list. Customer Support and E-Commerce share the Office template.
const HSHIFT_DEPARTMENTS=[
  {key:'cutting',label:'Cutting',template:'cutting'},
  {key:'stitching',label:'Stitching',template:'stitching'},
  {key:'quality_check',label:'Quality Check',template:'quality_check'},
  {key:'fulfilment',label:'Fulfilment',template:'fulfilment'},
  {key:'store_room',label:'Store Room',template:'store_room'},
  {key:'cleaning',label:'Cleaning',template:'cleaning'},
  {key:'customer_support',label:'Customer Support',template:'office'},
  {key:'e_commerce',label:'E-Commerce',template:'office'}
];
const HSHIFT_TEMPLATE_ORDER=['cutting','stitching','quality_check','fulfilment','store_room','cleaning','office'];
const HSHIFT_TEMPLATE_LABELS={cutting:'Cutting',stitching:'Stitching',quality_check:'Quality Check',fulfilment:'Fulfilment',store_room:'Store Room',cleaning:'Cleaning',office:'Office'};

function _hshiftTpl(label,start,end){
  return{label,start,end,lunchStart:'13:00',lunchMinutes:60,
    chai:[{at:'11:00',minutes:20},{at:'15:00',minutes:20}],
    workDays:[1,2,3,4,5,6],graceLate:30,graceEarly:0};
}
// The decided table (Ammar, 16 Dec 2026). Lunch 1:00 pm for an hour, chai 11:00 am and 3:00 pm for 20 minutes, Monday to
// Saturday, 30 minutes of late grace, none for leaving early. Breaks are paid and not tracked.
const HSHIFT_DEFAULT_TEMPLATES={
  cutting:_hshiftTpl('Cutting','09:00','19:00'),
  stitching:_hshiftTpl('Stitching','09:00','19:00'),
  quality_check:_hshiftTpl('Quality Check','10:00','19:00'),
  fulfilment:_hshiftTpl('Fulfilment','10:00','19:00'),
  store_room:_hshiftTpl('Store Room','10:00','19:00'),
  cleaning:_hshiftTpl('Cleaning','09:00','18:00'),
  office:_hshiftTpl('Office','09:00','17:00')
};

function _hshiftClone(x){return JSON.parse(JSON.stringify(x));}
function _hshiftIsDay(s){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const d=new Date(s+'T00:00:00Z');
  return !isNaN(d.getTime())&&d.toISOString().slice(0,10)===s;
}
function _hshiftDow(s){return _hshiftIsDay(s)?new Date(s+'T00:00:00Z').getUTCDay():-1;}   // 0=Sunday; -1 = not a day
function _hshiftTimeOk(t){return typeof t==='string'&&HSHIFT_TIME_RE.test(t);}
function _hshiftIntIn(n,lo,hi){return typeof n==='number'&&isFinite(n)&&Math.floor(n)===n&&n>=lo&&n<=hi;}
function _hshiftMin(t){const p=t.split(':');return Number(p[0])*60+Number(p[1]);}

// "13:05" -> "1:05 pm". Anything that is not an HH:MM time comes back unchanged.
function hshiftTime12(t){
  if(!_hshiftTimeOk(t))return t==null?'':String(t);
  const h=Number(t.slice(0,2)),m=t.slice(3);
  const h12=h%12===0?12:h%12;
  return h12+':'+m+' '+(h>=12?'pm':'am');
}

// One template, field by field: a field that is missing or not valid falls back to its decided default.
function _hshiftNormTpl(raw,def,invalid,key){
  const r=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{};
  const out=_hshiftClone(def);
  const bad=f=>{if(r[f]!==undefined&&invalid)invalid.push(key+'.'+f);};
  ['start','end','lunchStart'].forEach(f=>{if(r[f]!==undefined){if(_hshiftTimeOk(r[f]))out[f]=r[f];else bad(f);}});
  if(r.lunchMinutes!==undefined){if(_hshiftIntIn(r.lunchMinutes,0,240))out.lunchMinutes=r.lunchMinutes;else bad('lunchMinutes');}
  ['graceLate','graceEarly'].forEach(f=>{if(r[f]!==undefined){if(_hshiftIntIn(r[f],0,240))out[f]=r[f];else bad(f);}});
  if(r.workDays!==undefined){
    const w=Array.isArray(r.workDays)?r.workDays:null;
    if(w&&w.length&&w.every(d=>_hshiftIntIn(d,0,6))&&new Set(w).size===w.length)out.workDays=w.slice().sort((a,b)=>a-b);else bad('workDays');
  }
  if(r.chai!==undefined){
    const c=Array.isArray(r.chai)?r.chai:null;
    if(c&&c.length<=2&&c.every(x=>x&&_hshiftTimeOk(x.at)&&_hshiftIntIn(x.minutes,0,120)))out.chai=c.map(x=>({at:x.at,minutes:x.minutes}));else bad('chai');
  }
  // a template whose end is not after its start would be a shift that never ends: back to the decided times
  if(_hshiftMin(out.end)<=_hshiftMin(out.start)){
    if(invalid)invalid.push(key+'.end');
    out.start=def.start;out.end=def.end;
  }
  return out;
}

/* ───────────── Phase 3: overtime policy (normalised with a per-key fallback, like everything else here) ─────────────
   overtimeActive (default false) with overtimeFrom (a day; BLANK = overtime is not in force: nothing is switched on without a date),
   otThresholdMinutes 30 (the last punch-out must be MORE than this after the shift end), otRoundMinutes 15 (counted minutes are rounded
   DOWN to this block), otDailyCapMinutes 180 (ENFORCED since 18 Dec 2026: a weekday never counts, and an approval never pays, more than the cap), otOffDayCapMinutes 360 (the same cap for a Sunday or public holiday, since 20 Dec 2026; since 16 Dec 2026 NO overtime counts without approval), otMultiplier 1 (a setting, never a
   constant: the legal rate is not verified), otMinGrade 'P4' (no overtime at or above this grade), otCountFrom 'afterThreshold' (built-in default) | 'shiftEnd',
   lunchMinutes 60 (unpaid-for-the-rate lunch used when the person has no department template), managerialExemptFromDeductions false. */
const HSHIFT_OT_DEFAULTS={active:false,from:'',thresholdMinutes:30,roundMinutes:15,dailyCapMinutes:180,offDayCapMinutes:360,multiplier:1,minGrade:'P4',countFrom:'afterThreshold',lunchMinutes:60,managerialExempt:false};
// The daily cap for a day of this kind: weekday = dailyCapMinutes, sunday and holiday = offDayCapMinutes.
function hshiftOtCapFor(o,kind){return kind==='weekday'?o.dailyCapMinutes:o.offDayCapMinutes;}
const HSHIFT_OT_COUNT_FROM=['shiftEnd','afterThreshold'];
function _hshiftOtPolicy(p,invalid){
  const D=HSHIFT_OT_DEFAULTS;
  const num=(raw,name,lo,hi,def)=>{
    if(raw===undefined||raw===null||raw==='')return def;
    const n=Number(raw);
    if(typeof raw!=='boolean'&&isFinite(n)&&Math.floor(n)===n&&n>=lo&&n<=hi)return n;
    invalid.push(name);return def;
  };
  let mult=D.multiplier;
  if(p.otMultiplier!==undefined&&p.otMultiplier!==null&&p.otMultiplier!==''){
    const m=Number(p.otMultiplier);
    if(typeof p.otMultiplier!=='boolean'&&isFinite(m)&&m>0&&m<=5)mult=Math.round(m*100)/100;else invalid.push('otMultiplier');
  }
  let minGrade=D.minGrade;
  if(p.otMinGrade!==undefined&&p.otMinGrade!==null&&p.otMinGrade!==''){
    if(/^P[1-9]$/.test(String(p.otMinGrade)))minGrade=String(p.otMinGrade);else invalid.push('otMinGrade');
  }
  let countFrom=D.countFrom;
  if(p.otCountFrom!==undefined&&p.otCountFrom!==null&&p.otCountFrom!==''){
    if(HSHIFT_OT_COUNT_FROM.indexOf(p.otCountFrom)>=0)countFrom=p.otCountFrom;else invalid.push('otCountFrom');
  }
  return{
    active:p.overtimeActive===true,
    from:_hshiftIsDay(p.overtimeFrom)?p.overtimeFrom:'',
    thresholdMinutes:num(p.otThresholdMinutes,'otThresholdMinutes',0,240,D.thresholdMinutes),
    roundMinutes:num(p.otRoundMinutes,'otRoundMinutes',1,60,D.roundMinutes),
    dailyCapMinutes:num(p.otDailyCapMinutes,'otDailyCapMinutes',0,720,D.dailyCapMinutes),
    offDayCapMinutes:num(p.otOffDayCapMinutes,'otOffDayCapMinutes',0,720,D.offDayCapMinutes),
    multiplier:mult,minGrade,countFrom,
    lunchMinutes:num(p.lunchMinutes,'lunchMinutes',0,240,D.lunchMinutes),
    managerialExempt:p.managerialExemptFromDeductions===true
  };
}

/* ───────────── Phase 4: public holidays ─────────────
   hrm_policies/main.holidays = an array of maps {date:'YYYY-MM-DD', name}. Read with a per-key fallback like everything else here: a stored value that is
   not a list is ignored (named in `invalid`), and a bad ENTRY (not a map, not a real day, no name or a name over 60 characters, a repeated day, past the
   60th entry) is dropped and named, so one bad row never hides the good ones. The default is an EMPTY list: no real date is seeded, because Pakistan's
   calendar includes moon-sighted dates that change every year. A holiday only counts while department shift templates are in force on that day
   (the same switch as everything else in this file); off, or a day before shiftTemplatesFrom, the list is never read. */
const HSHIFT_HOLIDAY_MAX=60;
const HSHIFT_HOLIDAY_NAME_MAX=60;
function _hshiftHolName(n){return typeof n==='string'?n.trim().replace(/\s+/g,' '):'';}
/* A holiday that follows the moon carries a mark (30 Dec 2026): status 'expected' (saved before the moon was sighted) or 'confirmed'. A row without
   one counts as confirmed. One row per day, so a holiday of several days is that many rows with one name; code that does not know the mark still
   reads every day as a holiday. Two holidays can share a day only when one of them follows the moon (a moon date can land on a fixed one). */
const HSHIFT_HOL_STATUS=['expected','confirmed'];
function _hshiftHolRow(date,name,status){const r={date,name};if(HSHIFT_HOL_STATUS.indexOf(status)>=0)r.status=status;return r;}
function _hshiftHolClash(list,row){
  return list.some(h=>h.date===row.date&&(h.name.toLowerCase()===row.name.toLowerCase()||(!h.status&&!row.status)));
}
const _hshiftHolSort=(a,b)=>a.date<b.date?-1:(a.date>b.date?1:0);
// -> {list:[{date,name,status?}] sorted by day, bad:[text]} from whatever is stored
function _hshiftHolidayList(raw,bad){
  const out=[];
  if(raw===undefined||raw===null)return out;
  if(!Array.isArray(raw)){bad.push('holidays');return out;}
  raw.forEach((x,i)=>{
    const ok=x&&typeof x==='object'&&!Array.isArray(x)&&_hshiftIsDay(x.date);
    const name=ok?_hshiftHolName(x.name):'';
    const row=ok?_hshiftHolRow(x.date,name,x.status):null;
    if(!ok||!name||name.length>HSHIFT_HOLIDAY_NAME_MAX||_hshiftHolClash(out,row)||out.length>=HSHIFT_HOLIDAY_MAX){bad.push('holidays['+i+']');return;}
    out.push(row);
  });
  out.sort(_hshiftHolSort);
  return out;
}
/* The holidays as people know them: days in a row with one name are one holiday. -> [{name,date (first day),days,status}] by first day.
   status: 'expected' while any of its days is, 'confirmed' when it was marked so, '' for a fixed date. */
function hshiftHolidayGroups(list){
  const out=[];
  (list||[]).forEach(h=>{
    const g=out.find(x=>x.name.toLowerCase()===h.name.toLowerCase()&&_hshiftHolAdd(x.date,x.days)===h.date);
    if(g){g.days++;if(h.status==='expected'||!g.status)g.status=h.status||g.status;}
    else out.push({name:h.name,date:h.date,days:1,status:h.status||''});
  });
  return out;
}
function _hshiftHolAdd(d,n){const t=new Date(d+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10);}
function hshiftHolidaySpan(g){return hshiftDayWords(g.date)+(g.days>1?' to '+hshiftDayWords(_hshiftHolAdd(g.date,g.days-1)):'');}
/* The holidays still expected with a day between two days, inclusive. `raw` is what hrm_policies/main.holidays holds. */
function hshiftExpectedIn(raw,from,to){
  return hshiftHolidayGroups(_hshiftHolidayList(raw,[])).filter(g=>g.status==='expected'&&g.date<=to&&_hshiftHolAdd(g.date,g.days-1)>=from);
}
/* Why a pay period cannot be approved yet, or ''. */
function hshiftPayHoldText(raw,from,to){
  const e=hshiftExpectedIn(raw,from,to);
  if(!e.length)return'';
  return"This period can't be approved yet: "+e.map(g=>g.name+' ('+hshiftHolidaySpan(g)+')').join(' and ')+(e.length===1?' is':' are')+' still expected. Confirm '+(e.length===1?'it':'them')+' in Holidays first.';
}
/* The expected holidays to confirm now: from 5 days before the first day until somebody confirms, also after the day has passed. */
function hshiftHolidaysDue(raw,today){
  return hshiftHolidayGroups(_hshiftHolidayList(raw,[])).filter(g=>g.status==='expected'&&_hshiftHolAdd(g.date,-5)<=today);
}
/* What everyone is told after a save. null: nothing that follows the moon changed, so the plain summary goes out as before. '': only expected dates were
   added, nobody is told yet. Otherwise what was confirmed, moved, removed or added for certain. */
function hshiftHolidayNotice(oldList,newList){
  const key=g=>g.name.toLowerCase()+'|'+g.date.slice(0,4),same=(a,b)=>a.date===b.date&&a.days===b.days&&a.status===b.status&&a.name===b.name;
  const o=hshiftHolidayGroups(oldList),n=hshiftHolidayGroups(newList);
  const gone=o.filter(a=>!n.some(b=>same(a,b))),came=n.filter(b=>!o.some(a=>same(a,b)));
  if(!gone.concat(came).some(g=>g.status))return null;
  const bits=[];
  came.forEach(b=>{
    const i=gone.findIndex(a=>key(a)===key(b)),a=i>=0?gone.splice(i,1)[0]:null,span=hshiftHolidaySpan(b),st=b.status==='expected'?', still expected':(b.status?', confirmed':'');
    if(!a){if(b.status!=='expected')bits.push(b.name+' added, '+span);return;}
    if(a.date!==b.date)bits.push(b.name+' moved to '+span+st);
    else if(a.status==='expected'&&b.status!=='expected')bits.push(b.name+' confirmed, '+span);
    else if(b.status==='expected'&&a.status!=='expected')bits.push(b.name+' is expected again, '+span);
    else bits.push(b.name+' is now '+span+st);
  });
  gone.forEach(a=>bits.push(a.name+' removed, was '+hshiftHolidaySpan(a)));
  return bits.join('. ');
}

/* ───────────── Department defaults from the Departments page (settings/hrm_departments {names, shifts?, custom?}) ─────────────
   shifts: {dept name: template key | 'custom'}, custom: {dept name: {start,end,lunchMinutes}}. Mirrors the portal's storedDepts/matchDept (held equal by a parity test).
   Fail safe: a missing or malformed doc, or a broken entry, is dropped and the built-in table (HSHIFT_DEPARTMENTS) applies. Nothing here throws. */
let _hshiftDeptDoc=null;
function hshiftSetDeptDoc(doc){_hshiftDeptDoc=doc&&typeof doc==='object'&&!Array.isArray(doc)?doc:null;}
async function hshiftLoadDepartments(){
  try{
    if(typeof getDoc!=='function'||typeof doc!=='function'||typeof db==='undefined')return false;
    const snap=await getDoc(doc(db,'settings','hrm_departments'));
    hshiftSetDeptDoc(snap&&snap.exists()?snap.data():null);
    return true;
  }catch(e){return false;}   // unreadable = built-in table only
}
function _hshiftStoredDepts(raw){
  const out=Object.create(null);
  const r=raw&&typeof raw==='object'?raw:{};
  const shifts=r.shifts&&typeof r.shifts==='object'&&!Array.isArray(r.shifts)?r.shifts:{};
  const custom=r.custom&&typeof r.custom==='object'?r.custom:{};
  Object.keys(shifts).forEach(label=>{
    const v=shifts[label];
    const k=_hshiftNormText(label);
    if(!k)return;
    if(typeof v==='string'&&HSHIFT_TEMPLATE_ORDER.indexOf(v)>=0)out[k]={label:label,template:v};
    else if(v==='custom'){
      const c=custom[label]&&typeof custom[label]==='object'?custom[label]:{};
      if(_hshiftTimeOk(c.start)&&_hshiftTimeOk(c.end)&&_hshiftIntIn(c.lunchMinutes,0,240))out[k]={label:label,template:'custom',custom:{start:c.start,end:c.end,lunchMinutes:c.lunchMinutes}};
    }
  });
  return out;
}

function hshiftPolicy(policies){
  const p=policies&&typeof policies==='object'?policies:{};
  const invalid=[];
  const holidays=_hshiftHolidayList(p.holidays,invalid);
  const holidayMap=Object.create(null);
  holidays.forEach(h=>{const w=h.name+(h.status==='expected'?' (expected)':'');holidayMap[h.date]=holidayMap[h.date]?holidayMap[h.date]+' and '+w:w;});
  const rawT=p.shiftTemplates&&typeof p.shiftTemplates==='object'&&!Array.isArray(p.shiftTemplates)?p.shiftTemplates:{};
  const templates={};
  HSHIFT_TEMPLATE_ORDER.forEach(k=>{templates[k]=_hshiftNormTpl(rawT[k],HSHIFT_DEFAULT_TEMPLATES[k],invalid,k);});
  const from=p.shiftTemplatesFrom;
  let lates=Number(p.lateCountBeforeAbsent);
  if(!(isFinite(lates)&&Math.floor(lates)===lates&&lates>=1&&lates<=31)){
    if(p.lateCountBeforeAbsent!==undefined&&p.lateCountBeforeAbsent!=='')invalid.push('lateCountBeforeAbsent');
    lates=HSHIFT_LEGACY_LATES_PER_DAY;
  }
  const cnt=(raw,name)=>{
    const n=Number(raw);
    if(isFinite(n)&&Math.floor(n)===n&&n>=1&&n<=31&&raw!==''&&raw!==null)return n;
    if(raw!==undefined&&raw!==''&&raw!==null)invalid.push(name);
    return HSHIFT_LEGACY_LATES_PER_DAY;
  };
  const earlyCount=cnt(p.earlyLeaveCountBeforeAbsent,'earlyLeaveCountBeforeAbsent');
  const missingOutCount=cnt(p.missingOutCountBeforeAbsent,'missingOutCountBeforeAbsent');
  return{
    holidays,holidayMap,
    ot:_hshiftOtPolicy(p,invalid),
    workingDays:(typeof p.workingDaysPerMonth==='number'&&isFinite(p.workingDaysPerMonth)&&p.workingDaysPerMonth>0)?p.workingDaysPerMonth:26,
    active:p.shiftTemplatesActive===true,
    from:_hshiftIsDay(from)?from:'',
    templates,
    lateCountBeforeAbsent:lates,
    earlyLeaveCountBeforeAbsent:earlyCount,
    missingOutCountBeforeAbsent:missingOutCount,
    earlyLeaveDeductFrom:_hshiftIsDay(p.earlyLeaveDeductFrom)?p.earlyLeaveDeductFrom:'',
    invalid,
    // the pre-templates values, read EXACTLY as the old code read them (a bad format means nobody is ever late)
    rawDefaultStart:p.defaultShiftStart||HSHIFT_COMPANY_START,
    rawDefaultEnd:p.defaultShiftEnd||HSHIFT_COMPANY_END,
    graceLate:Math.max(0,Number(p.lateGraceMinutes!=null?p.lateGraceMinutes:HSHIFT_COMPANY_GRACE)||0),
    lateCutoffActive:p.lateCutoffActive!==false,
    // the Departments page's stored default shifts (settings/hrm_departments): the policy's own copy wins, else the one the page loaded. Empty = the built-in table only.
    deptShifts:_hshiftStoredDepts(p.deptShifts!==undefined?p.deptShifts:_hshiftDeptDoc)
  };
}

// Are templates in force on this day? Off, or a day before the from date, or a from date with no day to compare = no.
function hshiftActiveOn(pol,dateStr){
  if(!pol||!pol.active)return false;
  if(!pol.from)return true;
  return _hshiftIsDay(dateStr)&&dateStr>=pol.from;
}

/* The holiday name on `dateStr`, or '' when it is not one (or templates are not in force that day). `pol` is a NORMALISED policy. */
function hshiftHolidayOf(pol,dateStr){
  if(!pol||!pol.holidayMap||!hshiftActiveOn(pol,dateStr)||!_hshiftIsDay(dateStr))return'';
  return Object.prototype.hasOwnProperty.call(pol.holidayMap,dateStr)?pol.holidayMap[dateStr]:'';
}

function _hshiftNormText(s){return String(s==null?'':s).trim().replace(/\s+/g,' ').toLowerCase();}
function hshiftMatchDept(text,pol){
  const t=_hshiftNormText(text);
  if(!t)return null;
  const st=pol&&pol.deptShifts?pol.deptShifts[t]:undefined;   // a stored default for the name wins, then the built-in table
  if(st)return{key:t,label:st.label,template:st.template,custom:st.custom};
  for(let i=0;i<HSHIFT_DEPARTMENTS.length;i++)if(_hshiftNormText(HSHIFT_DEPARTMENTS[i].label)===t)return HSHIFT_DEPARTMENTS[i];
  return null;
}

/* ───────────── Shift requests (approved ones change a person's shift for the days they cover) ─────────────
   Firestore shift_requests/{auto id}: {employeeId,shift,fromDate,toDate,reason,status,requestedBy,createdAt,decidedBy,decidedAt,decisionNote} plus, since PR B,
   scope ('person' default | 'department', then employeeId 'dept:<name>' and department), customStart/customEnd/customLunch. A request (department or person) with no dates is
   standing: from the Karachi day it was decided, open-ended. Mirrored by the HRM portal's shifts logic (held equal by a parity test).
   `shift` is a template KEY (HSHIFT_TEMPLATE_ORDER) or 'custom'. fromDate/toDate are inclusive Asia/Karachi days. Only status 'approved' ever counts.
   Everything here is pure: the approved list is an optional input and undefined or empty changes nothing anywhere. */
function _hshiftReqId(r){const v=r?(r.employeeId!=null?r.employeeId:r.empId):null;return v==null?'':String(v);}
function _hshiftReqIsDept(r){return r.scope==='department';}
// The department a department request is for, in the form people's departments are compared in (hshiftMatchDept's _hshiftNormText).
function _hshiftReqDept(r){return _hshiftNormText(r.department);}
// The subject a request is about: one person or one department. Requests overlap only inside one subject.
function _hshiftReqSubject(r){return _hshiftReqIsDept(r)?'d:'+_hshiftReqDept(r):'p:'+_hshiftReqId(r);}
// Karachi has no daylight saving: a fixed +5 hours.
function _hshiftKarachiDay(ms){return new Date(ms+5*3600000).toISOString().slice(0,10);}
// The inclusive days a request covers, or null when it has none that can be used. A request (department or person) with no dates is standing:
// from the Karachi day it was decided on, no end (same as the HRM portal's reqSpan).
function _hshiftReqSpan(r){
  if(_hshiftReqIsDept(r)){
    if(_hshiftReqDept(r)==='')return null;
    const hasFrom=_hshiftIsDay(r.fromDate),hasTo=_hshiftIsDay(r.toDate);
    if(r.fromDate&&!hasFrom)return null;
    if(r.toDate&&!hasTo)return null;
    let from=hasFrom?r.fromDate:'';
    if(!from){
      if(typeof r.decidedAt!=='number'||!isFinite(r.decidedAt)||r.decidedAt<=0)return null;
      from=_hshiftKarachiDay(r.decidedAt);
    }
    const to=hasTo?r.toDate:'9999-12-31';
    return to>=from?{from,to}:null;
  }
  if(_hshiftReqId(r)==='')return null;
  if(!r.fromDate&&!r.toDate){
    // a person request with no dates is standing too: from the Karachi day it was decided on, no end
    if(typeof r.decidedAt!=='number'||!isFinite(r.decidedAt)||r.decidedAt<=0)return null;
    return {from:_hshiftKarachiDay(r.decidedAt),to:'9999-12-31'};
  }
  return _hshiftIsDay(r.fromDate)&&_hshiftIsDay(r.toDate)&&r.toDate>=r.fromDate?{from:r.fromDate,to:r.toDate}:null;
}
// Is this an approved request with a usable subject and range? (the shift key is checked separately so an unknown one can be flagged)
function _hshiftReqUsable(r){
  return !!r&&typeof r==='object'&&r.status==='approved'&&_hshiftReqSpan(r)!==null;
}
// A request's shift is known: a template key, or custom times that are valid (HH:MM, end after start, lunch 0 to 240 minutes).
function _hshiftReqKnown(r){
  if(r.shift==='custom')return _hshiftTimeOk(r.customStart)&&_hshiftTimeOk(r.customEnd)&&_hshiftMin(r.customEnd)>_hshiftMin(r.customStart)&&_hshiftIntIn(r.customLunch,0,240);
  return typeof r.shift==='string'&&HSHIFT_TEMPLATE_ORDER.indexOf(r.shift)>=0;
}
// True when a is decided later than b (decidedAt, then createdAt, then id), so overlapping requests have ONE winner.
function _hshiftReqLater(a,b){
  const n=x=>(typeof x==='number'&&isFinite(x)?x:0);
  if(n(a.decidedAt)!==n(b.decidedAt))return n(a.decidedAt)>n(b.decidedAt);
  if(n(a.createdAt)!==n(b.createdAt))return n(a.createdAt)>n(b.createdAt);
  return String(a._id||'')>String(b._id||'');
}
// The requests of ONE person (or one department), found without scanning the whole list for every person and day (a payroll window asks for every person and every day).
// Cached per list; rebuilt when the list's length changes.
const _hshiftReqIdx=typeof WeakMap==='function'?new WeakMap():null;
function _hshiftReqBySubject(requests){
  const hit=_hshiftReqIdx&&_hshiftReqIdx.get(requests);
  if(hit&&hit.n===requests.length)return hit.m;
  const m=Object.create(null);
  for(let i=0;i<requests.length;i++){
    const r=requests[i];
    if(!r||typeof r!=='object')continue;
    const k=_hshiftReqIsDept(r)?(_hshiftReqDept(r)===''?'':_hshiftReqSubject(r)):(_hshiftReqId(r)===''?'':_hshiftReqSubject(r));
    if(k!=='')(m[k]||(m[k]=[])).push(r);
  }
  if(_hshiftReqIdx)_hshiftReqIdx.set(requests,{n:requests.length,m});
  return m;
}
// The approved request that decides `empId`'s shift on `dateStr`, or null (the person's own request beats the department's; within one scope the one decided latest wins an overlap). `dept` is the person's department text:
// a department request matches the person when it names the same department (hshiftMatchDept compares the same way). A request with an unknown shift key is ignored here (see hshiftRequestIssues).
function hshiftRequestFor(requests,empId,dateStr,dept){
  if(!Array.isArray(requests)||!requests.length||!_hshiftIsDay(dateStr))return null;
  const idx=_hshiftReqBySubject(requests);
  const mine=empId==null?undefined:idx['p:'+String(empId)];
  const dk=_hshiftNormText(dept);
  const ours=dk===''?undefined:idx['d:'+dk];
  if(!mine&&!ours)return null;
  // owner rule (20 Dec): the person's OWN approved request beats the department's whatever the decision order; within one scope the one decided latest wins
  const lists=[mine,ours];
  for(let k=0;k<2;k++){
    const list=lists[k];
    if(!list)continue;
    let best=null;
    for(let i=0;i<list.length;i++){
      const r=list[i];
      if(r.status!=='approved')continue;
      if(!_hshiftReqIsDept(r)&&r.fromDate&&(dateStr<r.fromDate||dateStr>r.toDate))continue;   // cheap checks first: this runs for every person and day of a payroll window
      if(!_hshiftReqUsable(r)||!_hshiftReqKnown(r))continue;
      const sp=_hshiftReqSpan(r);
      if(dateStr<sp.from||dateStr>sp.to)continue;
      if(!best||_hshiftReqLater(r,best))best=r;
    }
    if(best)return best;
  }
  return null;
}
// Whether an approved request can matter for [start,end] (the reader's cheap filter; an unusable one is dropped here and flagged by hshiftRequestIssues).
function hshiftRequestTouches(r,start,end){
  const sp=_hshiftReqSpan(r);
  return !!sp&&sp.from<=end&&sp.to>=start;
}
// What is wrong with the approved requests: [{id,employeeId,kind:'unknown_shift'|'bad_dates'|'overlap',other?}] (the engine ignores the first two and lets the later decision win on an overlap).
function hshiftRequestIssues(requests){
  const out=[],ok=[];
  (Array.isArray(requests)?requests:[]).forEach(r=>{
    if(!r||typeof r!=='object'||r.status!=='approved')return;
    if(!_hshiftReqUsable(r)){out.push({id:String(r._id||''),employeeId:_hshiftReqId(r),kind:'bad_dates'});return;}
    if(!_hshiftReqKnown(r)){out.push({id:String(r._id||''),employeeId:_hshiftReqId(r),kind:'unknown_shift'});return;}
    ok.push(r);
  });
  for(let i=0;i<ok.length;i++)for(let j=i+1;j<ok.length;j++){
    const a=ok[i],b=ok[j],sa=_hshiftReqSpan(a),sb=_hshiftReqSpan(b);
    if(_hshiftReqSubject(a)===_hshiftReqSubject(b)&&sa.from<=sb.to&&sb.from<=sa.to){
      const w=_hshiftReqLater(a,b)?a:b,l=w===a?b:a;
      out.push({id:String(l._id||''),employeeId:_hshiftReqId(l),kind:'overlap',other:String(w._id||'')});
    }
  }
  return out;
}
// Session copy of the approved requests read by hshiftLoadShiftRequests: the DEFAULT for the on-screen helpers (daily view, late cutoff on a punch,
// correction preview) when no list is passed. The money paths (_computeAttendanceRange) always pass their own list.
let _hshiftSrList=[];
const _hshiftSrStore={};
function hshiftSetLoadedRequests(rows){_hshiftSrList=Array.isArray(rows)?rows.slice():[];}
// Read the APPROVED requests of a range. Never throws: {rows,unread,denied}. rows = approved requests whose days touch the range.
//   denied: the server refused the read (permission-denied), meaning the rules are not published yet, so no request can exist: rows [] and NOT unread.
//   unread: any other failure, or an answer from the device copy (it may be old): rows [] and the caller must not trust the result.
async function hshiftLoadShiftRequests(startDay,endDay){
  try{
    if(typeof getDocs!=='function'||typeof collection!=='function'||typeof query!=='function'||typeof where!=='function')return{rows:[],unread:true,denied:false};
    const snap=await getDocs(query(collection(db,'shift_requests'),where('status','==','approved')));
    if(snap.metadata&&snap.metadata.fromCache)return{rows:[],unread:true,denied:false};
    // a request without dates (a standing department request) is kept: hshiftRequestTouches works out its days
    const rows=snap.docs.map(d=>Object.assign({_id:d.id},d.data())).filter(r=>hshiftRequestTouches(r,startDay,endDay));
    Object.keys(_hshiftSrStore).forEach(k=>{if(hshiftRequestTouches(_hshiftSrStore[k],startDay,endDay))delete _hshiftSrStore[k];});   // a request no longer approved leaves the session copy
    rows.forEach(r=>{_hshiftSrStore[r._id]=r;});
    hshiftSetLoadedRequests(Object.keys(_hshiftSrStore).map(k=>_hshiftSrStore[k]));
    return{rows,unread:false,denied:false};
  }catch(e){
    if(e&&e.code==='permission-denied')return{rows:[],unread:false,denied:true};
    return{rows:[],unread:true,denied:false};
  }
}

/* The shift of `emp` on `dateStr`. `policies` may be raw hrm_policies/main or an already normalised policy.
   Returns {start,end,graceLate,graceEarly,workDay,isHoliday,source,template}. start/end are 'HH:MM' (off, the old rule: whatever
   was stored, trimmed, and an invalid format later means no cutoff). source: 'employee' when the person's own start or end is used,
   else 'department' when a template supplied a value, else 'default'. */
function hshiftResolve(emp,dateStr,policies,requests){
  const pol=policies&&policies.templates&&policies.rawDefaultStart!==undefined?policies:hshiftPolicy(policies);
  const e=emp||{};
  const dow=_hshiftDow(dateStr);
  if(!hshiftActiveOn(pol,dateStr)){
    const ownStart=String(e.shiftStart||'').trim(),ownEnd=String(e.shiftEnd||'').trim();
    return{
      start:String(e.shiftStart||pol.rawDefaultStart).trim(),
      end:String(e.shiftEnd||pol.rawDefaultEnd).trim(),
      graceLate:pol.graceLate,graceEarly:0,
      workDay:dow!==0,isHoliday:false,
      source:(ownStart||ownEnd)?'employee':'default',
      template:null
    };
  }
  // Shift requests: an APPROVED request covering this day for this person beats everything below, for that day only (highest priority).
  const rq=hshiftRequestFor(requests===undefined?_hshiftSrList:requests,e._id||e.id,dateStr,e.department);
  if(rq&&rq.shift==='custom'){
    // custom times written on the request win over every template: the policy's grace, Monday to Saturday, and the request's own lunch
    return{
      start:rq.customStart,end:rq.customEnd,
      graceLate:pol.graceLate,graceEarly:0,
      workDay:dow>=0?HSHIFT_DEFAULT_TEMPLATES.office.workDays.indexOf(dow)>=0:true,
      isHoliday:!!hshiftHolidayOf(pol,dateStr),
      source:'request',
      template:null,
      requestId:String(rq._id||''),
      lunchMinutes:rq.customLunch
    };
  }
  if(rq){
    const rt=pol.templates[rq.shift];
    const holR=hshiftHolidayOf(pol,dateStr);
    return{
      start:rt.start,end:rt.end,
      graceLate:rt.graceLate,graceEarly:rt.graceEarly,
      workDay:dow>=0?rt.workDays.indexOf(dow)>=0:true,
      isHoliday:!!holR,
      source:'request',
      template:rq.shift,
      requestId:String(rq._id||'')
    };
  }
  const dept=hshiftMatchDept(e.department,pol);
  const cust=dept&&dept.template==='custom'?dept.custom:null;   // a custom default from the Departments page: its own times and lunch, office days, the policy's grace
  const tpl=cust?Object.assign({},HSHIFT_DEFAULT_TEMPLATES.office,{label:dept.label,start:cust.start,end:cust.end,lunchMinutes:cust.lunchMinutes,graceLate:pol.graceLate}):(dept?pol.templates[dept.template]:null);
  const ownStart=String(e.shiftStart||'').trim(),ownEnd=String(e.shiftEnd||'').trim();
  const useOwnStart=_hshiftTimeOk(ownStart),useOwnEnd=_hshiftTimeOk(ownEnd);
  let start,end,from='default';
  if(useOwnStart){start=ownStart;from='employee';}
  else if(tpl){start=tpl.start;from='department';}
  else start=String(pol.rawDefaultStart).trim();
  let endFrom='default';
  if(useOwnEnd){end=ownEnd;endFrom='employee';}
  else if(tpl){end=tpl.end;endFrom='department';}
  else end=String(pol.rawDefaultEnd).trim();
  const source=(from==='employee'||endFrom==='employee')?'employee':((from==='department'||endFrom==='department')?'department':'default');
  const workDays=tpl?tpl.workDays:[1,2,3,4,5,6];
  const holName=hshiftHolidayOf(pol,dateStr);
  return{
    start,end,
    graceLate:tpl?tpl.graceLate:pol.graceLate,
    graceEarly:tpl?tpl.graceEarly:0,
    workDay:dow>=0?workDays.indexOf(dow)>=0:true,
    isHoliday:!!holName,                   // Phase 4: a day on the holiday list (workDay still says what the weekday says; the name is hshiftHolidayOf)
    source,
    template:dept&&!cust?dept.template:null,
    ...(cust&&source==='department'?{lunchMinutes:cust.lunchMinutes}:{})
  };
}

function _hshiftLoadedPolicies(){
  return typeof hrmPolicies!=='undefined'&&hrmPolicies?hrmPolicies:(typeof HRM_DEFAULT_POLICIES!=='undefined'?HRM_DEFAULT_POLICIES:null);
}
function resolveShift(emp,dateStr){return hshiftResolve(emp,dateStr,_hshiftLoadedPolicies());}

/* 'HH:MM' after which a first IN is late, or null when nobody can be late (the lateCutoffActive switch is off, or the start is not
   an HH:MM time). Same arithmetic as the old _attLateCutoffFor, including its wrap past midnight. */
function hshiftLateCutoff(emp,dateStr,policies,requests){
  const pol=policies&&policies.templates&&policies.rawDefaultStart!==undefined?policies:hshiftPolicy(policies);
  if(!pol.lateCutoffActive)return null;
  const sh=hshiftResolve(emp,dateStr,pol,requests);
  if(sh.isHoliday||!sh.workDay)return null;   // a public holiday or a day off (Sunday): nobody is late (18 Dec 2026, Ammar)
  const start=sh.start;
  if(!/^\d{2}:\d{2}$/.test(start))return null;
  const grace=sh.graceLate;
  if(!grace)return start;
  const parts=start.split(':').map(Number);
  const total=parts[0]*60+parts[1]+grace;
  return String(Math.floor(total/60)%24).padStart(2,'0')+':'+String(total%60).padStart(2,'0');
}

// How many lates make one absent day. The policy value is read only once templates are in force; before that it is 3, as always.
function hshiftLateCount(policies,dateStr){
  const pol=policies&&policies.templates&&policies.rawDefaultStart!==undefined?policies:hshiftPolicy(policies);
  return hshiftActiveOn(pol,dateStr)?pol.lateCountBeforeAbsent:HSHIFT_LEGACY_LATES_PER_DAY;
}

/* Phase 4 helpers. `policies` may be raw or normalised (the payroll policy is filled from the loaded one, like the other shift keys). */
function hshiftHolidayOn(policies,dateStr){
  const pol=policies&&policies.templates&&policies.rawDefaultStart!==undefined?policies:hshiftPolicy(hshiftPoliciesFor(policies));
  return hshiftHolidayOf(pol,dateStr);
}
// The holiday name on a day by the LOADED policies ('' when none, or templates are not in force that day).
function hshiftHolidayName(dateStr){return hshiftHolidayOn(_hshiftLoadedPolicies(),dateStr);}
// Holidays in force between two days, inclusive: [{date,name}] in day order.
function hshiftHolidaysIn(policies,fromDay,toDay){
  const pol=policies&&policies.templates&&policies.rawDefaultStart!==undefined?policies:hshiftPolicy(hshiftPoliciesFor(policies));
  return pol.holidays.filter(h=>h.date>=fromDay&&h.date<=toDay&&hshiftActiveOn(pol,h.date));
}

/* Active people who fall back to the company default: no shift of their own and a department that is empty or not on the list.
   Returns [{id,name,department,reason}] sorted by name. A person with their own shift is assigned. */
function hshiftUnassigned(employees,policies){
  const out=[];
  const pol=policies&&policies.templates&&policies.rawDefaultStart!==undefined?policies:hshiftPolicy(policies);
  (employees||[]).forEach(e=>{
    if(!e||e.status==='inactive')return;
    if(String(e.shiftStart||'').trim()||String(e.shiftEnd||'').trim())return;
    if(hshiftMatchDept(e.department,pol))return;
    const dep=String(e.department==null?'':e.department).trim();
    out.push({id:e._id||e.id||'',name:e.name||'',department:dep,reason:dep?'Department "'+dep+'" is not on the list':'No department'});
  });
  out.sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  return out;
}

/* ───────────── Phase 2: early leave and missing punch-out ─────────────
   ONE helper decides both, so the daily view, the monthly view and payroll cannot disagree.

   What the punch data is. RTDB attendance/{day}/{k40 id}/{pushId} = {time:'HH:MM', type:'in'|'out', timestamp}. The type is NOT
   reliable: netlify/functions/iclock.js says "many K40s in simple mode always send 0 (treated as in)", so a real day can hold an
   exit punch stored as 'in'. A day therefore has a punch-OUT when
     (a) any punch is typed 'out', or
     (b) there are at least two punches and the last is HSHIFT_MIN_STAY_MIN or more minutes after the first (the last punch is the
         exit; the old workday-hours code already treats the last punch that way).
   A day with punches and neither is a MISSING PUNCH-OUT (an IN with no OUT), and it is never also an early leave. An early leave is
   a day that has a punch-out whose last punch is before (shift end - early grace). Nothing is judged on a day with no punch, on a
   day the shift does not work (Sunday by default; Phase 4 adds holidays), before templates are in force, or on a day the shift has
   not ended yet (the caller passes `ended`).

   The deduction. Counters are per pay period and independent: days = floor(lates / lateCount) + floor(earlyLeaves / earlyCount)
   + floor(missingOuts / missingOutCount). Early leaves and missing punch-outs are only DEDUCTED on days on or after
   earlyLeaveDeductFrom (blank = never: report only); every day is still counted and listed. An excused day (an owner or Mustafa,
   machine fault or genuine mistake) is not counted in either number. */
const HSHIFT_MIN_STAY_MIN=30;
const HSHIFT_EXCUSE_KINDS=['early','missingOut'];
const HSHIFT_EXCUSE_REASONS=[{key:'machine_fault',label:'Machine fault'},{key:'genuine_mistake',label:'Genuine mistake'}];
const HSHIFT_EXCUSE_USERS=['afnan','ammar','mustafa'];   // = _canViewHRMOps in js/hrm.js; firestore.rules attendance_excuses create (held equal by a test)
const HSHIFT_EXCUSE_UNDO_USERS=['afnan','ammar'];        // = _canEditPolicy; rules: delete isOwner()

function _hshiftClock(p){
  const t=p&&typeof p.time==='string'?p.time.trim():'';
  const m=/^([01]\d|2[0-3]):([0-5]\d)/.exec(t);
  return m?m[1]+':'+m[2]:'';
}
function _hshiftExcused(excused,kind){return !!(excused&&excused[kind]);}

/* {n,first,last,hasOut}: the shape of one person's punches on one day. `punches` is the sorted list _attPunchesByUser builds. */
function hshiftPunchShape(punches){
  const list=(Array.isArray(punches)?punches:[]).map(p=>({time:_hshiftClock(p),type:String((p&&p.type)||'in').toLowerCase()})).filter(p=>p.time);
  if(!list.length)return{n:0,first:'',last:'',hasOut:false};
  const first=list[0].time,last=list[list.length-1].time;
  const typedOut=list.some(p=>p.type==='out');
  const stayed=list.length>=2&&_hshiftMin(last)-_hshiftMin(first)>=HSHIFT_MIN_STAY_MIN;
  return{n:list.length,first,last,hasOut:typedOut||stayed};
}

/* The facts of one person's day. `excused` = {early:bool,missingOut:bool}. `ended` (default true) = the shift on this day is over;
   a day that is not over cannot be a missing punch-out or an early leave. Returns {judged,workDay,hasOut,last,earlyMinutes,early,
   earlyExcused,missingOut,missingOutExcused,end}; `early`/`missingOut` are the COUNTED ones (an excused day is false there). */
function hshiftDayFacts(emp,dateStr,punches,policies,excused,ended,requests){
  const pol=policies&&policies.templates&&policies.rawDefaultStart!==undefined?policies:hshiftPolicy(hshiftPoliciesFor(policies));
  const none={judged:false,workDay:true,hasOut:false,last:'',end:'',earlyMinutes:0,early:false,earlyExcused:false,missingOut:false,missingOutExcused:false};
  if(!hshiftActiveOn(pol,dateStr))return none;
  const sh=hshiftResolve(emp,dateStr,pol,requests);
  if(!sh.workDay||sh.isHoliday)return Object.assign({},none,{workDay:false});
  const shape=hshiftPunchShape(punches);
  if(!shape.n||ended===false||!_hshiftTimeOk(sh.end))return Object.assign({},none,{hasOut:shape.hasOut,last:shape.last,end:sh.end});
  const out=Object.assign({},none,{judged:true,hasOut:shape.hasOut,last:shape.last,end:sh.end});
  if(!shape.hasOut){
    out.missingOutExcused=_hshiftExcused(excused,'missingOut');
    out.missingOut=!out.missingOutExcused;
    return out;
  }
  const limit=_hshiftMin(sh.end)-(Number(sh.graceEarly)||0);
  const lastMin=_hshiftMin(shape.last);
  if(lastMin<limit){
    out.earlyMinutes=_hshiftMin(sh.end)-lastMin;
    out.earlyExcused=_hshiftExcused(excused,'early');
    out.early=!out.earlyExcused;
  }
  return out;
}

// Do early leaves and missing punch-outs reduce pay on this day? Templates in force AND earlyLeaveDeductFrom set AND the day is on or after it.
function hshiftDeductsOn(policies,dateStr){
  const pol=policies&&policies.templates&&policies.rawDefaultStart!==undefined?policies:hshiftPolicy(hshiftPoliciesFor(policies));
  return hshiftActiveOn(pol,dateStr)&&!!pol.earlyLeaveDeductFrom&&_hshiftIsDay(dateStr)&&dateStr>=pol.earlyLeaveDeductFrom;
}

// A fresh tally for one person over a range (only created when templates are in force somewhere in it).
function hshiftTallyNew(){
  return{early:0,missingOut:0,earlyExcused:0,missingOutExcused:0,earlyDed:0,missingOutDed:0,earlyDays:[],missingOutDays:[]};
}
// Add one day's facts to a tally (mutates and returns it).
function hshiftTallyDay(t,facts,dateStr,policies){
  if(!t||!facts||!facts.judged)return t;
  const ded=hshiftDeductsOn(policies,dateStr);
  if(facts.early||facts.earlyExcused){
    t.earlyDays.push({d:dateStr,m:facts.earlyMinutes,last:facts.last,ex:!!facts.earlyExcused});
    if(facts.early){t.early++;if(ded)t.earlyDed++;}else t.earlyExcused++;
  }
  if(facts.missingOut||facts.missingOutExcused){
    t.missingOutDays.push({d:dateStr,ex:!!facts.missingOutExcused});
    if(facts.missingOut){t.missingOut++;if(ded)t.missingOutDed++;}else t.missingOutExcused++;
  }
  return t;
}

// The policy handed to the helpers may be the normalised payroll policy (pcorePolicy drops every key it does not own, including the shift
// keys). Any shift key missing from it is taken from the policies the page has loaded, so a payslip is judged by the same switch the
// attendance views are. A policy that carries the key itself wins.
const HSHIFT_POLICY_KEYS=['shiftTemplatesActive','shiftTemplatesFrom','shiftTemplates','lateCountBeforeAbsent','earlyLeaveCountBeforeAbsent','missingOutCountBeforeAbsent','earlyLeaveDeductFrom','defaultShiftStart','defaultShiftEnd','lateGraceMinutes','lateCutoffActive',
  'holidays','overtimeActive','overtimeFrom','otThresholdMinutes','otRoundMinutes','otDailyCapMinutes','otOffDayCapMinutes','otMultiplier','otMinGrade','otCountFrom','lunchMinutes','managerialExemptFromDeductions','workingDaysPerMonth'];
function hshiftPoliciesFor(policies){
  const p=policies&&typeof policies==='object'?policies:{};
  if(p.templates&&p.rawDefaultStart!==undefined)return p;
  const loaded=_hshiftLoadedPolicies()||{};
  let missing=false;
  HSHIFT_POLICY_KEYS.forEach(k=>{if(p[k]===undefined&&loaded[k]!==undefined)missing=true;});
  if(!missing)return p;
  const out=Object.assign({},p);
  HSHIFT_POLICY_KEYS.forEach(k=>{if(out[k]===undefined&&loaded[k]!==undefined)out[k]=loaded[k];});
  return out;
}

/* Whole absent days that early leaves and missing punch-outs cost in a period: {earlyEq,missingOutEq,has,unread}.
   `att` is one person's attendance (the tally fields above ride on it); `dayForCount` = the day that decides whether templates are in
   force (the period end). Nothing comes out of an attendance that carries no tally (templates off), or one whose excuses could not be
   read (`excusesUnread`: a day that might be excused is never charged), and days before earlyLeaveDeductFrom are only in the report
   numbers (att.early / att.missingOut), never in earlyDed / missingOutDed. */
function hshiftEarlyMissingEq(att,policies,dayForCount){
  const zero={earlyEq:0,missingOutEq:0,has:false,unread:false};
  if(!att||att.earlyDed===undefined)return zero;
  const pol=hshiftPolicy(hshiftPoliciesFor(policies));
  if(!hshiftActiveOn(pol,dayForCount))return zero;     // templates off on that day: no tally is read, no key is added to the row
  if(att.excusesUnread)return Object.assign({},zero,{has:true,unread:true});
  return{
    earlyEq:Math.floor((att.earlyDed||0)/pol.earlyLeaveCountBeforeAbsent),
    missingOutEq:Math.floor((att.missingOutDed||0)/pol.missingOutCountBeforeAbsent),
    has:true,unread:false
  };
}

/* ───────────── Phase 3: overtime ─────────────
   ONE helper (hshiftComputeOt; hshiftOtFor reads the loaded policies: the plan's computeOt(emp, day)) decides what a day is worth; the monthly view, the approval screen and
   the payslip all read it. Nothing here runs unless overtimeActive is on AND department shift templates are in force AND the day is on or after
   overtimeFrom. Off, no key is added to any attendance tally and no payslip carries an overtime key.

   The day. A weekday has overtime only when the person's LAST punch-out is MORE than otThresholdMinutes after the shift end (7:30 pm is nothing,
   7:31 pm is overtime, Cutting). The minutes are counted only from the time after the threshold (otCountFrom 'afterThreshold', the default: a 7:45 pm exit is 15 minutes) or from the
   shift end ('shiftEnd', selectable: 45 minutes), never from before the person's first punch (someone who arrives after the shift ended is paid
   from their arrival), then rounded DOWN to otRoundMinutes. 16 Dec 2026 (Ammar): NO overtime is paid without approval. Every counted minute, on any day, waits ("pending") until an
   approver says how much to pay (nothing counts by itself; since 18 Dec 2026 a day never counts more than its cap: otDailyCapMinutes on a weekday, otOffDayCapMinutes on a Sunday or holiday). A day that is not a work day of the shift (Sunday; a holiday from Phase 4) counts the whole time between the first
   and the last punch and always waits for approval. The punch-out is read with hshiftPunchShape, the SAME interpretation early leave uses: a day with
   no punch-out (even an excused one) is never paid, and a day that is not over yet (today) is never judged.

   Who. Not piece-rate staff, not a grade at or above otMinGrade, and a person with NO grade is not eligible until a grade is set (they are listed).
   The rate. hourly = (basicSalary / working days) / paid hours; paid hours = the shift length minus the lunch (the department template's lunch,
   else the lunchMinutes setting). Pay = paid minutes / 60 x hourly x otMultiplier, rounded to whole rupees ONCE per payslip. */
function hshiftGradeRank(g){
  const m=/^\s*P\s*([1-9])\s*$/i.exec(String(g==null?'':g));
  return m?Number(m[1]):0;
}
function _hshiftNormPol(policies){
  return policies&&policies.templates&&policies.rawDefaultStart!==undefined?policies:hshiftPolicy(hshiftPoliciesFor(policies));
}
// Is overtime in force on this day? (templates in force, the switch on, and a start day set that has come)
function hshiftOtActiveOn(pol,dateStr){
  if(!pol||!pol.ot||!pol.ot.active||!pol.ot.from)return false;
  return hshiftActiveOn(pol,dateStr)&&_hshiftIsDay(dateStr)&&dateStr>=pol.ot.from;
}
// {eligible,reason}: reason is '' | 'piece' | 'no_grade' | 'grade'
function hshiftOtEligible(emp,policies){
  const pol=_hshiftNormPol(policies);
  const e=emp||{};
  if(e.payType==='piece'||e.payType==='piecesimple')return{eligible:false,reason:'piece'};
  const r=hshiftGradeRank(e.paygrade);
  if(!r)return{eligible:false,reason:'no_grade'};
  if(r>=hshiftGradeRank(pol.ot.minGrade))return{eligible:false,reason:'grade'};
  return{eligible:true,reason:''};
}
// Is this person exempt from late / early-leave / missing-punch-out deductions? (the managerialExemptFromDeductions setting, a grade at or above otMinGrade, templates in force)
function hshiftExemptFromDeductions(emp,policies,dateStr){
  const pol=_hshiftNormPol(policies);
  if(!pol.ot.managerialExempt||!hshiftActiveOn(pol,dateStr))return false;
  const r=hshiftGradeRank(emp&&emp.paygrade);
  return r>0&&r>=hshiftGradeRank(pol.ot.minGrade);
}
// Active people who are not on piece pay and have no recognised grade: they cannot earn overtime until one is set. [{id,name,department,grade}]
function hshiftOtNoGrade(employees){
  const out=[];
  (employees||[]).forEach(e=>{
    if(!e||e.status==='inactive'||e.payType==='piece'||e.payType==='piecesimple')return;
    if(hshiftGradeRank(e.paygrade))return;
    out.push({id:e._id||e.id||'',name:e.name||'',department:String(e.department==null?'':e.department).trim(),grade:String(e.paygrade==null?'':e.paygrade).trim()});
  });
  out.sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  return out;
}
// The paid minutes of a shift (its length minus the lunch): the divisor of the hourly rate.
function hshiftPaidMinutes(sh,pol){
  if(!_hshiftTimeOk(sh.start)||!_hshiftTimeOk(sh.end))return 0;
  const tpl=sh.template&&pol.templates[sh.template];
  const lunch=tpl?tpl.lunchMinutes:(sh.lunchMinutes!=null?sh.lunchMinutes:pol.ot.lunchMinutes);   // a custom request carries its own lunch
  return Math.max(0,_hshiftMin(sh.end)-_hshiftMin(sh.start)-lunch);
}
/* One person's day. `punches` = the sorted list _attPunchesByUser builds; `ended` (default true) = the day is over. Returns
   {on,eligible,reason,kind,minutes,autoMinutes,pendingMinutes,needsApproval,first,last,end,paidMin}.
   minutes = the rounded minutes, held at its day cap (otDailyCapMinutes weekday, otOffDayCapMinutes Sunday/holiday); autoMinutes = what counts without approval (always 0 since 16 Dec 2026); pendingMinutes = minutes - autoMinutes.
   reason says why nothing is counted: off | piece | no_grade | grade | no_punch | not_over | no_punch_out | no_shift_end | within_threshold | none. */
function hshiftComputeOt(emp,dateStr,punches,policies,ended,requests){
  const pol=_hshiftNormPol(policies);
  const r={on:false,eligible:false,reason:'off',kind:'weekday',minutes:0,autoMinutes:0,pendingMinutes:0,needsApproval:false,first:'',last:'',end:'',paidMin:0};
  if(!hshiftOtActiveOn(pol,dateStr))return r;
  r.on=true;
  const el=hshiftOtEligible(emp,pol);
  if(!el.eligible){r.reason=el.reason;return r;}
  r.eligible=true;
  const sh=hshiftResolve(emp,dateStr,pol,requests);
  const shape=hshiftPunchShape(punches);
  r.kind=sh.isHoliday?'holiday':(sh.workDay?'weekday':'sunday');
  r.first=shape.first;r.last=shape.last;r.end=sh.end;r.paidMin=hshiftPaidMinutes(sh,pol);
  if(!shape.n){r.reason='no_punch';return r;}
  if(ended===false){r.reason='not_over';return r;}
  if(!shape.hasOut){r.reason='no_punch_out';return r;}
  const o=pol.ot,lastMin=_hshiftMin(shape.last),firstMin=_hshiftMin(shape.first);
  let counted;
  if(r.kind==='weekday'){
    if(!_hshiftTimeOk(sh.end)){r.reason='no_shift_end';return r;}
    const endMin=_hshiftMin(sh.end);
    if(lastMin-endMin<=o.thresholdMinutes){r.reason='within_threshold';return r;}
    counted=lastMin-Math.max(o.countFrom==='afterThreshold'?endMin+o.thresholdMinutes:endMin,firstMin);
  }else counted=lastMin-firstMin;
  // the daily cap is enforced: weekday otDailyCapMinutes (18 Dec 2026), Sunday and holiday otOffDayCapMinutes (20 Dec 2026, Ammar)
  const minutes=Math.max(0,Math.min(Math.floor(counted/o.roundMinutes)*o.roundMinutes,hshiftOtCapFor(o,r.kind)));
  if(!minutes){r.reason='none';return r;}
  r.reason='';
  r.minutes=minutes;
  r.autoMinutes=0;                      // 16 Dec 2026 (Ammar): no overtime counts without approval, on any kind of day
  r.pendingMinutes=minutes-r.autoMinutes;
  r.needsApproval=r.pendingMinutes>0;
  return r;
}
// hshiftOtFor: the loaded policies decide (the plan's computeOt(emp, day)).
function hshiftOtFor(emp,dateStr,punches,ended){return hshiftComputeOt(emp,dateStr,punches,_hshiftLoadedPolicies(),ended);}

// Add one day to a person's tally (t.otDays exists only when overtime is in force somewhere in the range). Mutates and returns t.
function hshiftOtTallyDay(t,ot,dateStr){
  if(!t||!Array.isArray(t.otDays)||!ot||!ot.on||!ot.eligible||!(ot.minutes>0))return t;
  t.otDays.push({d:dateStr,m:ot.minutes,a:ot.autoMinutes,k:ot.kind,p:ot.paidMin,first:ot.first,last:ot.last,end:ot.end});
  return t;
}

// approvals rows -> {'<empId>|<date>': row}
function hshiftOtApprovalMap(rows){
  const m={};
  (rows||[]).forEach(r=>{
    if(r&&r.employeeId&&_hshiftIsDay(r.date)&&(r.status==='approved'||r.status==='rejected'))m[r.employeeId+'|'+r.date]=r;
  });
  return m;
}
/* What a payslip pays for one person's overtime days. `otDays` = the tally's list, `approvals` = hshiftOtApprovalMap, `opts` = {unread,workingDays}.
   Fail closed: when the approvals could not be read (`opts.unread`) NOTHING is paid and the result says so. Per day:
     rejected approval       pays 0
     approved approval       pays the approved minutes (never more than the day computes now)
     no approval, any day    pays 0 (pending) until an approver decides (16 Dec 2026: nothing counts by itself)
   Returns {eligible,reason,unread,minutes,pay,hourlyRate,multiplier,countFrom,pendingMinutes,pendingDays,days:[{d,computed,paid,status,kind,rate}]}. `pay` is a whole
   rupee figure, rounded once from the sum of the days. */
function hshiftOtSummary(emp,otDays,approvals,policies,opts){
  opts=opts||{};
  const pol=_hshiftNormPol(policies);
  const o=pol.ot;
  const out={eligible:false,reason:'',unread:!!opts.unread,minutes:0,pay:0,hourlyRate:0,multiplier:o.multiplier,countFrom:o.countFrom,pendingMinutes:0,pendingDays:0,days:[]};
  const el=hshiftOtEligible(emp,pol);
  if(!el.eligible){out.reason=el.reason;return out;}
  out.eligible=true;
  const wd=Number(opts.workingDays)>0?Number(opts.workingDays):pol.workingDays;
  const basic=Number(emp&&emp.basicSalary)||0;
  let total=0,rate0=null;
  (Array.isArray(otDays)?otDays:[]).forEach(x=>{
    if(!x||!_hshiftIsDay(x.d)||!(x.m>0))return;
    const cm=Math.min(x.m,hshiftOtCapFor(o,x.k));              // a day never pays above its cap (weekday or Sunday/holiday), whatever was stored or approved
    if(!(cm>0))return;
    const rate=x.p>0&&wd>0?basic*60/(wd*x.p):0;
    const ap=approvals&&approvals[(emp&&(emp._id||emp.id))+'|'+x.d];
    let paid=0,status;
    if(ap&&ap.status==='rejected'){status='rejected';}
    else if(ap&&ap.status==='approved'){paid=Math.max(0,Math.min(Math.floor(Number(ap.approvedMinutes)||0),cm));status='approved';}
    else{status='pending';}
    if(status==='pending'){out.pendingMinutes+=cm-paid;out.pendingDays++;}
    if(opts.unread)paid=0;
    if(paid>0){out.minutes+=paid;total+=paid/60*rate*o.multiplier;if(rate0===null)rate0=rate;}
    out.days.push({d:x.d,computed:cm,paid,status,kind:x.k,rate:Math.round(rate*100)/100});
  });
  out.pay=Math.round(total);
  out.hourlyRate=rate0===null?0:Math.round(rate0*100)/100;
  return out;
}
// A compact text of a summary for a comparison (two summaries with the same text pay the same).
function hshiftOtSig(sum){
  if(!sum)return'';
  return JSON.stringify([sum.unread?1:0,sum.minutes,sum.pay,sum.pendingMinutes,(sum.days||[]).map(x=>[x.d,x.computed,x.paid,x.status])]);
}
/* "3 h 15 min", "45 min", "2 h": minutes for a person to read. */
function hshiftOtHM(m){
  m=Math.max(0,Math.round(Number(m)||0));
  const h=Math.floor(m/60),r=m%60;
  return h&&r?h+' h '+r+' min':(h?h+' h':r+' min');
}

// ── overtime approvals: Firestore overtime_approvals/{employeeId}_{YYYY-MM-DD} ──
// {employeeId,employeeName,date,kind,status,computedMinutes,approvedMinutes,by,byName,at,edits}. An approver (afnan, ammar, mustafa) approves up to
// what the day computed, or rejects it; changing it later appends the OLD state to `edits` (the history). Owners can remove one.
const HSHIFT_OT_USERS=['afnan','ammar','mustafa'];        // = HSHIFT_EXCUSE_USERS = _canViewHRMOps; firestore.rules isHrmExcuser() (held equal by a test)
const HSHIFT_OT_KINDS=['weekday','sunday','holiday'];
function hshiftOtApprovalId(empId,date){return String(empId)+'_'+String(date);}
/* Build the document for a decision. `prev` = the stored row (or null). Returns {id,data} or {error}. status 'approved' needs minutes 0..computed
   (a whole number); 'rejected' stores 0. An approver can only reduce, never raise above what the day computed. */
function hshiftOtApprovalBuild(emp,date,kind,computedMinutes,status,approvedMinutes,by,byName,at,prev){
  const id=emp&&(emp._id||emp.id);
  if(!id)return{error:'Pick a person.'};
  if(!_hshiftIsDay(date))return{error:'That is not a day.'};
  if(HSHIFT_OT_KINDS.indexOf(kind)<0)return{error:'That kind of day is not known.'};
  const c=Number(computedMinutes);
  if(!(isFinite(c)&&Math.floor(c)===c&&c>=1&&c<=1440))return{error:'There is no overtime to approve on that day.'};
  if(status!=='approved'&&status!=='rejected')return{error:'Pick approve or reject.'};
  let m=0;
  if(status==='approved'){
    m=Number(approvedMinutes);
    if(!(isFinite(m)&&Math.floor(m)===m&&m>=0))return{error:'Minutes must be a whole number.'};
    if(m>c)return{error:'Minutes cannot be more than the '+c+' the day computed. They can only be reduced.'};
  }
  const data={employeeId:id,employeeName:String(emp.name||'').slice(0,80),date,kind,status,computedMinutes:c,approvedMinutes:m,by:String(by||''),byName:String(byName||'').slice(0,60),at:Number(at)||0,edits:[]};
  if(prev){
    const oldEdits=Array.isArray(prev.edits)?prev.edits:[];
    if(oldEdits.length>=20)return{error:'This day has been changed too many times. Ask an owner.'};
    data.edits=oldEdits.concat([{status:prev.status,approvedMinutes:prev.approvedMinutes,by:prev.by,byName:String(prev.byName||'').slice(0,60),at:prev.at}]);
    data.computedMinutes=prev.computedMinutes;     // what the day computed when it was first decided stays; a reduction is judged against it
    if(m>prev.computedMinutes)return{error:'Minutes cannot be more than the '+prev.computedMinutes+' first approved against.'};
  }
  return{id:hshiftOtApprovalId(id,date),data};
}
const _hshiftOtStore={};                                    // every approval read this session: '<empId>|<date>' -> row
function hshiftOtApprovalRow(empId,date){return _hshiftOtStore[empId+'|'+date]||null;}
// Read the approvals of a range with one range query on `date`. Never throws: {map,rows,unread}. An answer from the device copy is unread.
async function hshiftLoadOtApprovals(startDay,endDay){
  try{
    if(typeof getDocs!=='function'||typeof collection!=='function'||typeof query!=='function'||typeof where!=='function')return{map:{},rows:[],unread:true};
    const snap=await getDocs(query(collection(db,'overtime_approvals'),where('date','>=',startDay),where('date','<=',endDay)));
    if(snap.metadata&&snap.metadata.fromCache)return{map:{},rows:[],unread:true};
    const rows=snap.docs.map(d=>Object.assign({_id:d.id},d.data())).filter(r=>r.date>=startDay&&r.date<=endDay);
    const map=hshiftOtApprovalMap(rows);
    Object.assign(_hshiftOtStore,map);
    return{map,rows,unread:false};
  }catch(e){return{map:{},rows:[],unread:true};}
}

/* ───────────── excuses: Firestore attendance_excuses/{employeeId}_{date}_{kind} ─────────────
   {employeeId,employeeName,date,kind,reason,by,byName,at}. Create-only (the rules refuse an update), written by afnan, ammar and
   mustafa; an owner can remove one (and that is logged). Read for a range with one range query on `date`. */
function hshiftExcuseId(empId,date,kind){return String(empId)+'_'+String(date)+'_'+String(kind);}
function hshiftExcuseBuild(emp,date,kind,reasonKey,by,byName,at){
  const id=emp&&(emp._id||emp.id);
  if(!id)return{error:'Pick a person.'};
  if(!_hshiftIsDay(date))return{error:'That is not a day.'};
  if(HSHIFT_EXCUSE_KINDS.indexOf(kind)<0)return{error:'Pick what is being excused.'};
  if(!HSHIFT_EXCUSE_REASONS.some(r=>r.key===reasonKey))return{error:'Pick a reason: machine fault or genuine mistake.'};
  return{id:hshiftExcuseId(id,date,kind),data:{employeeId:id,employeeName:String(emp.name||'').slice(0,80),date,kind,reason:reasonKey,by:String(by||''),byName:String(byName||'').slice(0,60),at:Number(at)||0}};
}
// rows -> {'<empId>|<date>|<kind>': row}
function hshiftExcuseMap(rows){
  const m={};
  (rows||[]).forEach(r=>{
    if(r&&r.employeeId&&_hshiftIsDay(r.date)&&HSHIFT_EXCUSE_KINDS.indexOf(r.kind)>=0)m[r.employeeId+'|'+r.date+'|'+r.kind]=r;
  });
  return m;
}
function hshiftExcusedOf(map,empId,date){
  return{early:!!(map&&map[empId+'|'+date+'|early']),missingOut:!!(map&&map[empId+'|'+date+'|missingOut'])};
}
const _hshiftExcuseStore={};                                // every excuse read this session: '<empId>|<date>|<kind>' -> row
function hshiftExcuseRow(empId,date,kind){return _hshiftExcuseStore[empId+'|'+date+'|'+kind]||null;}
// Read the excuses of a range. Never throws: {map,rows,unread}. An answer from the device copy is unread (it may be old).
async function hshiftLoadExcuses(startDay,endDay){
  try{
    if(typeof getDocs!=='function'||typeof collection!=='function'||typeof query!=='function'||typeof where!=='function')return{map:{},rows:[],unread:true};
    const snap=await getDocs(query(collection(db,'attendance_excuses'),where('date','>=',startDay),where('date','<=',endDay)));
    if(snap.metadata&&snap.metadata.fromCache)return{map:{},rows:[],unread:true};
    const rows=snap.docs.map(d=>Object.assign({_id:d.id},d.data())).filter(r=>r.date>=startDay&&r.date<=endDay);
    const map=hshiftExcuseMap(rows);
    Object.assign(_hshiftExcuseStore,map);               // the lists show who excused a day and why
    return{map,rows,unread:false};
  }catch(e){return{map:{},rows:[],unread:true};}
}

/* A save is strict where the read is forgiving: every field must be valid or the whole save is refused with the reason.
   `input` is {templateKey:{start,end,lunchStart,lunchMinutes,chai,workDays,graceLate,graceEarly}}. Returns {ok,value,errors}. */
function hshiftValidateTemplates(input){
  const errors=[];
  const out={};
  HSHIFT_TEMPLATE_ORDER.forEach(k=>{
    const r=input&&input[k];
    const L=HSHIFT_TEMPLATE_LABELS[k];
    if(!r||typeof r!=='object'){errors.push(L+': missing.');return;}
    const bad0=errors.length;
    ['start','end','lunchStart'].forEach(f=>{if(!_hshiftTimeOk(r[f]))errors.push(L+': '+({start:'start',end:'end',lunchStart:'lunch start'}[f])+' needs a time.');});
    if(!_hshiftIntIn(r.lunchMinutes,0,240))errors.push(L+': lunch minutes must be a whole number from 0 to 240.');
    if(!_hshiftIntIn(r.graceLate,0,240))errors.push(L+': late grace must be a whole number of minutes from 0 to 240.');
    if(!_hshiftIntIn(r.graceEarly,0,240))errors.push(L+': early-leave grace must be a whole number of minutes from 0 to 240.');
    if(!(Array.isArray(r.workDays)&&r.workDays.length&&r.workDays.every(d=>_hshiftIntIn(d,0,6))&&new Set(r.workDays).size===r.workDays.length))errors.push(L+': tick at least one work day.');
    if(!(Array.isArray(r.chai)&&r.chai.length<=2&&r.chai.every(c=>c&&_hshiftTimeOk(c.at)&&_hshiftIntIn(c.minutes,0,120))))errors.push(L+': each chai break needs a time and minutes from 0 to 120.');
    if(errors.length===bad0&&_hshiftMin(r.end)<=_hshiftMin(r.start))errors.push(L+': the shift must end after it starts.');
    if(errors.length===bad0)out[k]={label:L,start:r.start,end:r.end,lunchStart:r.lunchStart,lunchMinutes:r.lunchMinutes,
      chai:r.chai.map(c=>({at:c.at,minutes:c.minutes})),workDays:r.workDays.slice().sort((a,b)=>a-b),graceLate:r.graceLate,graceEarly:r.graceEarly};
  });
  return errors.length?{ok:false,errors}:{ok:true,value:out,errors:[]};
}

/* A holiday save is strict where the read is forgiving: every row must be valid or the whole save is refused with the reason.
   `input` is [{date,name,status?}] (blank rows already left out). Returns {ok,value:[{date,name,status?}] sorted by day,errors}. */
function hshiftValidateHolidays(input){
  const errors=[];
  if(!Array.isArray(input))return{ok:false,errors:['Holidays must be a list.']};
  if(input.length>HSHIFT_HOLIDAY_MAX)errors.push('At most '+HSHIFT_HOLIDAY_MAX+' holidays can be saved.');
  const out=[];
  input.forEach((x,i)=>{
    const row='Holiday '+(i+1)+': ';
    if(!x||typeof x!=='object'||Array.isArray(x)){errors.push(row+'not valid.');return;}
    const date=typeof x.date==='string'?x.date.trim():'';
    const name=_hshiftHolName(x.name);
    let bad=false;
    if(!_hshiftIsDay(date)){errors.push(row+(date?'"'+date+'" is not a real date.':'pick a date.'));bad=true;}
    if(!name){errors.push(row+'give it a name.');bad=true;}
    else if(name.length>HSHIFT_HOLIDAY_NAME_MAX){errors.push(row+'the name can be at most '+HSHIFT_HOLIDAY_NAME_MAX+' characters.');bad=true;}
    if(bad)return;
    const r=_hshiftHolRow(date,name,x.status);
    if(_hshiftHolClash(out,r)){errors.push(row+hshiftDayWords(date)+' is already on the list.');return;}
    out.push(r);
  });
  if(errors.length)return{ok:false,errors};
  out.sort(_hshiftHolSort);
  return{ok:true,value:out,errors:[]};
}

// '2026-08-14' -> '14 Aug 2026' (plain words for staff; anything else comes back unchanged)
function hshiftDayWords(d){
  if(!_hshiftIsDay(d))return String(d==null?'':d);
  const t=new Date(d+'T00:00:00Z');
  return t.getUTCDate()+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][t.getUTCMonth()]+' '+t.getUTCFullYear();
}

/* One short sentence for the notification and the activity row: what was added, removed and renamed, in plain words (no JSON). */
function hshiftHolidaySummary(oldList,newList){
  const o={},n={};
  (oldList||[]).forEach(h=>{o[h.date]=h.name;});
  (newList||[]).forEach(h=>{n[h.date]=h.name;});
  const part=(label,items)=>{
    if(!items.length)return'';
    const shown=items.slice(0,3).join(', ');
    return label+' '+shown+(items.length>3?' and '+(items.length-3)+' more':'');
  };
  const added=Object.keys(n).sort().filter(d=>!Object.prototype.hasOwnProperty.call(o,d)).map(d=>hshiftDayWords(d)+' '+n[d]);
  const removed=Object.keys(o).sort().filter(d=>!Object.prototype.hasOwnProperty.call(n,d)).map(d=>hshiftDayWords(d)+' '+o[d]);
  const renamed=Object.keys(n).sort().filter(d=>Object.prototype.hasOwnProperty.call(o,d)&&o[d]!==n[d]).map(d=>hshiftDayWords(d)+' to '+n[d]);
  const bits=[part('added',added),part('removed',removed),part('renamed',renamed)].filter(Boolean);
  return'Public holidays changed: '+(bits.length?bits.join('; '):'no change');
}

/* ───────────── Policy Engine section (browser only) ───────────── */
function _hshiftEsc(s){return typeof _hrmEsc==='function'?_hrmEsc(s):String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
const HSHIFT_DAY_LABELS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

/* Where every department sits on the Policy Engine card: the built-in table plus the Departments page's stored names and shifts (settings/hrm_departments, already loaded as _hshiftDeptDoc), under the template each really uses (matchDept: a stored shift wins).
   Custom = own times; useDefault = no shift. Mirrors the portal's shiftGroups (logic/departments.ts). */
function hshiftDeptGroups(pol,docRaw){
  const out={byTemplate:{},custom:[],useDefault:[]};
  HSHIFT_TEMPLATE_ORDER.forEach(k=>{out.byTemplate[k]=[];});
  const seen=Object.create(null),labels=[];
  const add=l=>{const k=_hshiftNormText(l);if(!k||seen[k])return;seen[k]=1;labels.push(String(l).trim().replace(/\s+/g,' '));};
  HSHIFT_DEPARTMENTS.forEach(d=>add(d.label));
  const names=docRaw&&Array.isArray(docRaw.names)?docRaw.names:[];
  names.forEach(n=>{if(typeof n==='string')add(n);});
  const st=pol&&pol.deptShifts?pol.deptShifts:{};
  Object.keys(st).forEach(k=>add(st[k].label));
  labels.sort((a,b)=>a.localeCompare(b));
  labels.forEach(l=>{
    const m=hshiftMatchDept(l,pol);
    if(!m)out.useDefault.push(l);
    else if(m.template==='custom')out.custom.push({name:l,start:m.custom.start,end:m.custom.end,lunchMinutes:m.custom.lunchMinutes});
    else out.byTemplate[m.template].push(l);
  });
  return out;
}

function hshiftSectionHTML(){
  const pol=hshiftPolicy(_hshiftLoadedPolicies());
  const grp=hshiftDeptGroups(pol,_hshiftDeptDoc);
  const canEdit=typeof _canEditPolicy==='function'?_canEditPolicy():false;
  const dis=canEdit?'':'disabled';
  const inp='style="padding:6px;border:1px solid var(--border);border-radius:6px;font-weight:600"';
  const num='style="width:70px;padding:6px;text-align:center;border:1px solid var(--border);border-radius:6px;font-weight:600"';
  const cards=HSHIFT_TEMPLATE_ORDER.map(k=>{
    const t=pol.templates[k];
    const depts=grp.byTemplate[k].join(', ')||'no departments';
    const id=f=>`hs-${k}-${f}`;
    const cut=grp.byTemplate[k].length?hshiftLateCutoff({department:grp.byTemplate[k][0]},'',Object.assign({},pol,{active:true,from:''})):null;
    const days=[1,2,3,4,5,6,0].map(d=>`<label style="display:inline-flex;align-items:center;gap:3px;margin-right:8px;font-size:13px"><input type="checkbox" id="${id('d'+d)}" ${t.workDays.indexOf(d)>=0?'checked':''} ${dis}> ${HSHIFT_DAY_LABELS[d]}</label>`).join('');
    const fld=(label,html)=>`<div style="display:flex;flex-direction:column;gap:3px;font-size:13px"><span style="color:var(--muted)">${label}</span>${html}</div>`;
    return`<div class="card" style="padding:14px;margin-bottom:10px">
      <div style="font-weight:600;font-size:15px">${_hshiftEsc(t.label)} <span style="font-weight:400;color:var(--muted);font-size:13px">&middot; ${_hshiftEsc(depts)}</span></div>
      <div style="display:flex;flex-wrap:wrap;gap:12px;margin-top:10px">
        ${fld('Start',`<input type="time" id="${id('start')}" value="${t.start}" ${dis} ${inp}>`)}
        ${fld('End',`<input type="time" id="${id('end')}" value="${t.end}" ${dis} ${inp}>`)}
        ${fld('Lunch at',`<input type="time" id="${id('lunchStart')}" value="${t.lunchStart}" ${dis} ${inp}>`)}
        ${fld('Lunch minutes',`<input type="number" id="${id('lunchMinutes')}" value="${t.lunchMinutes}" min="0" max="240" ${dis} ${num}>`)}
        ${fld('Chai 1 at',`<input type="time" id="${id('chai0at')}" value="${t.chai[0]?t.chai[0].at:''}" ${dis} ${inp}>`)}
        ${fld('Chai 1 minutes',`<input type="number" id="${id('chai0min')}" value="${t.chai[0]?t.chai[0].minutes:0}" min="0" max="120" ${dis} ${num}>`)}
        ${fld('Chai 2 at',`<input type="time" id="${id('chai1at')}" value="${t.chai[1]?t.chai[1].at:''}" ${dis} ${inp}>`)}
        ${fld('Chai 2 minutes',`<input type="number" id="${id('chai1min')}" value="${t.chai[1]?t.chai[1].minutes:0}" min="0" max="120" ${dis} ${num}>`)}
        ${fld('Late grace (min)',`<input type="number" id="${id('graceLate')}" value="${t.graceLate}" min="0" max="240" ${dis} ${num}>`)}
        ${fld('Early-leave grace (min)',`<input type="number" id="${id('graceEarly')}" value="${t.graceEarly}" min="0" max="240" ${dis} ${num}>`)}
      </div>
      <div style="margin-top:10px;font-size:13px"><span style="color:var(--muted)">Work days:</span> ${days}</div>
      <div style="margin-top:6px;font-size:13px;color:var(--muted)">Currently ${hshiftTime12(t.start)} to ${hshiftTime12(t.end)}.${cut?` Late after ${hshiftTime12(cut)}.`:''}</div>
    </div>`;
  }).join('');
  const cuCard=`<div class="card" style="padding:14px;margin-bottom:10px" id="hs-custom-card">
    <div style="font-weight:600;font-size:15px">Custom (${grp.custom.length})</div>
    ${grp.custom.length?grp.custom.map(c=>`<div style="padding:4px 0;border-bottom:1px solid var(--border);font-size:14px">${_hshiftEsc(c.name)} <span style="color:var(--muted);font-size:13px">&middot; ${_hshiftEsc(hshiftTime12(c.start))} to ${_hshiftEsc(hshiftTime12(c.end))}, ${c.lunchMinutes} minutes lunch</span></div>`).join(''):'<div style="font-size:13px;color:var(--muted);margin-top:4px">No department has its own custom times.</div>'}
  </div>`;
  const dfCard=`<div class="card" style="padding:14px;margin-bottom:10px" id="hs-default-card">
    <div style="font-weight:600;font-size:15px">Uses default (${grp.useDefault.length})</div>
    ${grp.useDefault.length?grp.useDefault.map(n=>`<div style="padding:4px 0;border-bottom:1px solid var(--border);font-size:14px">${_hshiftEsc(n)} <span style="color:var(--muted);font-size:13px">&middot; no shift set, company default</span></div>`).join(''):'<div style="font-size:13px;color:var(--muted);margin-top:4px">Every department has a shift.</div>'}
  </div>`;
  const un=hshiftUnassigned(typeof allEmployees!=='undefined'?allEmployees:[],pol);
  const shown=un.slice(0,60);
  const unCard=`<div class="card" style="padding:14px;margin-bottom:10px">
    <div style="font-weight:600;font-size:15px">No shift assigned (${un.length})</div>
    <div style="font-size:13px;color:var(--muted);margin-top:2px">Active people with no shift of their own and no department from the list. They use the company default of ${_hshiftEsc(hshiftTime12(String(pol.rawDefaultStart).trim()))} to ${_hshiftEsc(hshiftTime12(String(pol.rawDefaultEnd).trim()))}. Pick a department on the employee's page to fix it.</div>
    ${un.length?`<div style="margin-top:8px;font-size:14px">${shown.map(u=>`<div style="padding:4px 0;border-bottom:1px solid var(--border)">${_hshiftEsc(u.name)} <span style="color:var(--muted);font-size:13px">&middot; ${_hshiftEsc(u.reason)}</span></div>`).join('')}${un.length>shown.length?`<div style="padding-top:6px;color:var(--muted);font-size:13px">and ${un.length-shown.length} more</div>`:''}</div>`:'<div style="margin-top:8px;font-size:14px;color:var(--muted)">Everyone has a shift.</div>'}
  </div>`;
  const status=pol.active
    ?`Shift templates are ON${pol.from?` from ${_hshiftEsc(pol.from)}`:''}.`
    :'Shift templates are OFF. Late is judged from the default shift and each person\'s own shift, as before.';
  return`<div style="margin:18px 0 8px;font-weight:700;font-size:16px">Shift timings by department</div>
  <div style="font-size:13px;color:var(--muted);margin-bottom:10px">${status} Switch them on with "Shift Templates Active" above. Breaks are paid and not tracked. Sunday is off.</div>
  ${cards}
  ${canEdit?`<div style="margin-bottom:10px"><button class="btn-outline" style="font-size:13px;padding:6px 12px" onclick="window.hshiftSaveTemplates()">Save shift timings</button></div>`:''}
  ${cuCard}
  ${dfCard}
  ${unCard}
  ${hshiftHolidayCardHTML()}
  ${typeof hshiftOutCardHTML==='function'?hshiftOutCardHTML():''}`;
}

/* The reminder HR and the owners see on the dashboard, the payroll page and the Policy Engine. Only an owner can save the list, so a manager is told who to ask. */
function hshiftHolidayReminderHTML(){
  if(typeof session==='undefined'||!session||(session.role!=='owner'&&session.role!=='manager'))return'';
  const due=hshiftHolidaysDue((_hshiftLoadedPolicies()||{}).holidays,typeof _payTodayPkt==='function'?_payTodayPkt():new Date(Date.now()+18e6).toISOString().slice(0,10));
  if(!due.length)return'';
  const can=typeof _canEditPolicy==='function'&&_canEditPolicy();
  return`<div class="card hs-hol-due" role="status" style="padding:14px;margin-bottom:12px;background:var(--accent-warning-soft);border:1px solid var(--accent-warning);font-size:14px">
    <div style="font-weight:700">Confirm ${due.length===1?'a holiday date':'the holiday dates'}: ${_hshiftEsc(due.map(g=>g.name+', '+hshiftHolidaySpan(g)).join('; '))}</div>
    <div style="margin-top:4px">${due.length===1?'It is':'They are'} still expected, depending on the moon. Payslips for ${due.length===1?'that period':'those periods'} can't be approved until ${due.length===1?'it is':'they are'} confirmed. ${can?'Confirm or move it in Holidays in the HR portal, or on the Policy Engine page.':'Ask Afnan or Ammar to confirm.'}</div>
  </div>`;
}

/* Phase 4: the public holiday list on the Policy Engine page. Rows are numbered (hs-hol-d-N, hs-hol-n-N); Remove empties and hides a row, Add appends
   one, Save reads every numbered row and ignores a row with nothing in it. */
let _hshiftHolRows=0;
function _hshiftHolRowHTML(i,date,name,dis,status){
  const inp='style="padding:6px;border:1px solid var(--border);border-radius:6px;font-weight:600"';
  return`<div id="hs-hol-row-${i}" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:8px">
    <input type="date" id="hs-hol-d-${i}" value="${_hshiftEsc(date)}" aria-label="Holiday date" ${dis} ${inp}>
    <input type="text" id="hs-hol-n-${i}" value="${_hshiftEsc(name)}" maxlength="${HSHIFT_HOLIDAY_NAME_MAX}" placeholder="Name of the holiday" aria-label="Holiday name" ${dis} style="flex:1;min-width:180px;padding:6px;border:1px solid var(--border);border-radius:6px">
    <select id="hs-hol-s-${i}" aria-label="Is the date certain?" ${dis} ${inp}><option value="${status?'confirmed':''}">Confirmed</option><option value="expected" ${status==='expected'?'selected':''}>Expected, depends on moon sighting</option></select>
    ${dis?'':`<button class="btn-outline" style="font-size:13px;padding:6px 12px" onclick="window.hshiftHolidayRemove(${i})">Remove</button>`}
  </div>`;
}
function hshiftHolidayCardHTML(){
  const pol=hshiftPolicy(_hshiftLoadedPolicies());
  const canEdit=typeof _canEditPolicy==='function'?_canEditPolicy():false;
  const dis=canEdit?'':'disabled';
  const rows=pol.holidays.map(h=>({date:h.date,name:h.name,status:h.status}));
  if(canEdit){rows.push({date:'',name:''});rows.push({date:'',name:''});}
  _hshiftHolRows=rows.length;
  const bad=pol.invalid.filter(x=>/^holidays/.test(x));
  const status=!pol.active
    ?'Shift templates are off, so this list is not used yet. When they are switched on, a listed day is a public holiday.'
    :(pol.from?'Used for days from '+_hshiftEsc(hshiftDayWords(pol.from))+'.':'Used for every day.');
  return`${hshiftHolidayReminderHTML()}<div class="card" id="hs-holidays" style="padding:14px;margin-bottom:10px">
    <div style="font-weight:600;font-size:15px">Public holidays (${pol.holidays.length})</div>
    <div style="font-size:13px;color:var(--muted);margin-top:2px">${status} On a holiday nobody is marked absent or late, nothing is deducted, and anyone who works gets overtime that needs approval. No dates are filled in for you. A date that depends on the moon can be saved as Expected: it counts as a holiday, and that pay period can't be approved until it is confirmed.</div>
    ${bad.length?`<div style="margin-top:6px;font-size:13px;color:var(--accent-warning)">${bad.length} saved ${bad.length===1?'row was':'rows were'} not readable and ${bad.length===1?'is':'are'} ignored: ${_hshiftEsc(bad.join(', '))}.</div>`:''}
    <div id="hs-hol-list">${rows.map((r,i)=>_hshiftHolRowHTML(i,r.date,r.name,dis,r.status)).join('')}</div>
    ${canEdit?`<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn-outline" style="font-size:13px;padding:6px 12px" onclick="window.hshiftHolidayAdd()">Add a holiday</button><button class="btn-outline" style="font-size:13px;padding:6px 12px" onclick="window.hshiftSaveHolidays()">Save holidays</button></div>`:''}
  </div>`;
}
function _hshiftReadHolidayForm(){
  const g=id=>{const el=typeof document!=='undefined'?document.getElementById(id):null;const v=el&&el.value;return v==null?'':String(v);};
  const out=[];
  for(let i=0;i<_hshiftHolRows;i++){
    const date=g('hs-hol-d-'+i).trim(),name=g('hs-hol-n-'+i).trim();
    if(!date&&!name)continue;
    out.push(_hshiftHolRow(date,name,g('hs-hol-s-'+i)));
  }
  return out;
}

function _hshiftReadForm(){
  const g=id=>{const el=document.getElementById(id);return el?el.value:'';};
  const out={};
  HSHIFT_TEMPLATE_ORDER.forEach(k=>{
    const id=f=>`hs-${k}-${f}`;
    const n=f=>{const s=String(g(id(f))).trim();return s===''?NaN:Number(s);};
    const days=[];
    for(let d=0;d<=6;d++){const el=document.getElementById(id('d'+d));if(el&&el.checked)days.push(d);}
    const chai=[];
    [0,1].forEach(i=>{const at=g(id('chai'+i+'at'));if(at)chai.push({at,minutes:n('chai'+i+'min')});});
    out[k]={start:g(id('start')),end:g(id('end')),lunchStart:g(id('lunchStart')),lunchMinutes:n('lunchMinutes'),chai,workDays:days,graceLate:n('graceLate'),graceEarly:n('graceEarly')};
  });
  return out;
}

// Worker copy of the shift rules (hrm_public/shifts): a worker cannot read hrm_policies, so their own Attendance reads this. Same key list as the HRM portal's shift mirror (a test holds them equal).
const HSHIFT_MIRROR_KEYS=['shiftTemplates','shiftTemplatesActive','shiftTemplatesFrom','defaultShiftStart','defaultShiftEnd','lateGraceMinutes','lateCountBeforeAbsent','earlyLeaveCountBeforeAbsent','missingOutCountBeforeAbsent','earlyLeaveDeductFrom','earlyLeaveMaxMinutes','lateCutoffActive','attendanceCountsFrom'];
function hshiftMirror(p,now,by){
  p=p&&typeof p==='object'?p:{};
  const o={};
  HSHIFT_MIRROR_KEYS.forEach(k=>{if(p[k]!==undefined)o[k]=p[k];});
  o.updatedAt=now;o.updatedBy=String(by||'').slice(0,60);
  return o;
}

if(typeof window!=='undefined'){
  window.hshiftSaveTemplates=async function(){
    if(typeof _canEditPolicy!=='function'||!_canEditPolicy())return showToast('Owners only.',true);
    const parsed=hshiftValidateTemplates(_hshiftReadForm());
    if(!parsed.ok)return showToast(parsed.errors[0],true);
    const oldV=hshiftPolicy(_hshiftLoadedPolicies()).templates;
    const newV=parsed.value;
    const label=t=>t.label;
    const strip=o=>{const r={};Object.keys(o).forEach(k=>{const t=Object.assign({},o[k]);delete t.label;r[k]=t;});return r;};
    const oldStore=strip(oldV),newStore=strip(newV);
    if(JSON.stringify(oldStore)===JSON.stringify(newStore))return showToast('No change.');
    const changed=HSHIFT_TEMPLATE_ORDER.filter(k=>JSON.stringify(oldStore[k])!==JSON.stringify(newStore[k]));
    const reason=prompt(`Change shift timings for ${changed.map(k=>HSHIFT_TEMPLATE_LABELS[k]).join(', ')}?\n\nThis will notify all employees. Reason:`,'');
    if(!reason||!reason.trim())return;
    try{
      const summary='Shift timings changed: '+changed.map(k=>`${HSHIFT_TEMPLATE_LABELS[k]} ${hshiftTime12(newStore[k].start)} to ${hshiftTime12(newStore[k].end)}`).join('; ');
      await _persistPolicyChange('shiftTemplates',oldStore,newStore,reason.trim(),{summary});
      showToast('Shift timings saved');
      if(typeof currentPage!=='undefined'&&currentPage==='hrm-policy'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderPolicyEnginePage();}
    }catch(e){showToast('Save failed: '+e.message,true);}
  };
  window.hshiftHolidayRemove=function(i){
    if(typeof _canEditPolicy!=='function'||!_canEditPolicy())return;
    ['hs-hol-d-','hs-hol-n-'].forEach(p=>{const el=document.getElementById(p+i);if(el)el.value='';});
    const row=document.getElementById('hs-hol-row-'+i);
    if(row&&row.style)row.style.display='none';
  };
  window.hshiftHolidayAdd=function(){
    if(typeof _canEditPolicy!=='function'||!_canEditPolicy())return;
    if(_hshiftHolRows>=HSHIFT_HOLIDAY_MAX+10)return showToast('That is enough rows. Save first.',true);
    const host=document.getElementById('hs-hol-list');
    const i=_hshiftHolRows++;
    if(host&&typeof host.insertAdjacentHTML==='function')host.insertAdjacentHTML('beforeend',_hshiftHolRowHTML(i,'','',''));
  };
  window.hshiftSaveHolidays=async function(){
    if(typeof _canEditPolicy!=='function'||!_canEditPolicy())return showToast('Owners only.',true);
    const parsed=hshiftValidateHolidays(_hshiftReadHolidayForm());
    if(!parsed.ok)return showToast(parsed.errors[0],true);
    const oldList=hshiftPolicy(_hshiftLoadedPolicies()).holidays.map(h=>_hshiftHolRow(h.date,h.name,h.status));
    const newList=parsed.value;
    if(JSON.stringify(oldList)===JSON.stringify(newList))return showToast('No change.');
    const notice=hshiftHolidayNotice(oldList,newList),summary=notice||hshiftHolidaySummary(oldList,newList);
    const reason=prompt(`${summary}?\n\n${notice===''?'Employees are told once a date is confirmed or moved.':'This will notify all employees.'} Reason:`,'');
    if(!reason||!reason.trim())return;
    try{
      await _persistPolicyChange('holidays',oldList,newList,reason.trim(),{summary,quiet:notice===''});
      showToast('Holidays saved');
      if(typeof currentPage!=='undefined'&&currentPage==='hrm-policy'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderPolicyEnginePage();}
    }catch(e){showToast('Save failed: '+e.message,true);}
  };
}


/* ───────────── Phase 2 screens (browser only) ───────────── */
function hshiftCanExcuse(){return typeof session!=='undefined'&&!!session&&(HSHIFT_EXCUSE_USERS.indexOf(session.u)>=0||typeof gvHasRole==='function'&&gvHasRole('own','opm','hra'));}
function hshiftCanUndoExcuse(){return typeof session!=='undefined'&&!!session&&(HSHIFT_EXCUSE_UNDO_USERS.indexOf(session.u)>=0||typeof gvHasRole==='function'&&gvHasRole('own'));}
const _hshiftBusy={};
function _hshiftDayLabel(d){
  if(!_hshiftIsDay(d))return String(d||'');
  const t=new Date(d+'T00:00:00Z');
  return ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][t.getUTCDay()]+' '+t.getUTCDate()+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][t.getUTCMonth()];
}
function _hshiftRefreshViews(){
  try{if(typeof monthlyAttendanceCache!=='undefined')Object.keys(monthlyAttendanceCache).forEach(k=>{delete monthlyAttendanceCache[k];});}catch(e){}
  try{if(typeof document!=='undefined'){
    if(document.getElementById('att-month-wrap')&&typeof _renderAttendanceMonthly==='function')_renderAttendanceMonthly();
    if(document.getElementById('att-grid-wrap')&&typeof _renderAttendanceDailyContent==='function')_renderAttendanceDailyContent();
    if(document.getElementById('hs-outlist')&&typeof window.hshiftLoadOutList==='function')window.hshiftLoadOutList();
  }}catch(e){}
}

/* Excuse one day. Create-only: a second excuse for the same day and kind is refused here and by the rules. */
async function _hshiftDoExcuse(empId,date,kind,reasonKey){
  if(!hshiftCanExcuse())return typeof showToast==='function'?showToast('Only Afnan, Ammar and Mustafa can excuse a day.',true):null;
  const emp=(typeof allEmployees!=='undefined'?allEmployees:[]).find(e=>e&&e._id===empId);
  await hrmEnsureServerClock();
  const b=hshiftExcuseBuild(emp,date,kind,reasonKey,session.u,session.name,hrmServerNow());
  if(b.error)return showToast(b.error,true);
  if(typeof _payTodayPkt==='function'&&date>_payTodayPkt())return showToast('That day has not happened yet.',true);
  if(hshiftExcuseRow(empId,date,kind))return showToast('That day is already excused.');
  if(_hshiftBusy[b.id])return;
  _hshiftBusy[b.id]=true;
  try{
    await setDoc(doc(db,'attendance_excuses',b.id),b.data);
    _hshiftExcuseStore[empId+'|'+date+'|'+kind]=Object.assign({_id:b.id},b.data);
    const rl=HSHIFT_EXCUSE_REASONS.find(r=>r.key===reasonKey).label;
    try{await logActivity('Attendance day excused',`${emp.name}: ${kind==='early'?'early leave':'no punch-out'} on ${date} excused (${rl})`);}catch(e){}
    showToast('Day excused');
    _hshiftRefreshViews();
  }catch(e){
    showToast(/permission|insufficient/i.test(String(e&&e.message))?'Could not save. You do not have permission for this change. Tell Ammar or Afnan.':'Not saved: '+((e&&e.message)||'try again'),true);
  }finally{delete _hshiftBusy[b.id];}
}
// Owners only: take an excuse back (the day counts again). Logged.
async function _hshiftDoUnexcuse(empId,date,kind){
  if(!hshiftCanUndoExcuse())return showToast('Only Afnan and Ammar can take an excuse back.',true);
  const id=hshiftExcuseId(empId,date,kind);
  if(_hshiftBusy[id])return;
  _hshiftBusy[id]=true;
  try{
    await deleteDoc(doc(db,'attendance_excuses',id));
    delete _hshiftExcuseStore[empId+'|'+date+'|'+kind];
    const emp=(typeof allEmployees!=='undefined'?allEmployees:[]).find(e=>e&&e._id===empId);
    try{await logActivity('Attendance excuse removed',`${emp?emp.name:empId}: ${kind==='early'?'early leave':'no punch-out'} on ${date} counts again`);}catch(e){}
    showToast('Excuse removed');
    _hshiftRefreshViews();
  }catch(e){showToast('Not removed: '+((e&&e.message)||'try again'),true);}
  finally{delete _hshiftBusy[id];}
}

/* The list of days that need a look: missing punch-outs and early leaves in a month's summary, with Excuse buttons for the people who
   may use them. `summary.byEmp[id]` carries the tally (early/missingOut days). Returns an HTML string; every stored value is escaped. */
function hshiftOutListHTML(summary,employees){
  const rows=[];
  (employees||[]).forEach(e=>{
    const t=summary&&summary.byEmp&&summary.byEmp[e._id];
    if(!t||t.missingOutDays===undefined)return;
    t.missingOutDays.forEach(x=>rows.push({e,d:x.d,kind:'missingOut',ex:x.ex}));
    (t.earlyDays||[]).forEach(x=>rows.push({e,d:x.d,kind:'early',ex:x.ex,m:x.m,last:x.last}));
  });
  if(summary&&summary.excusesUnread)return'<div style="font-size:13px;color:var(--accent-warning)">Excuses could not be read, so nothing is charged for early leave or missing punch-outs until they can.</div>';
  if(!rows.length)return'<div style="font-size:14px;color:var(--muted)">No missing punch-outs or early leaves.</div>';
  rows.sort((a,b)=>b.d.localeCompare(a.d)||String(a.e.name).localeCompare(String(b.e.name)));
  const can=hshiftCanExcuse(),undo=hshiftCanUndoExcuse();
  const shown=rows.slice(0,80);
  const btn=(r,key,label)=>`<button class="btn-outline" style="font-size:12px;padding:4px 10px;margin-left:6px" onclick="window.hshiftExcuseDay('${_hshiftEsc(r.e._id)}','${r.d}','${r.kind}','${key}')">${label}</button>`;
  return shown.map(r=>{
    const what=r.kind==='missingOut'?'No punch-out':`Left at ${hshiftTime12(r.last)} (${r.m} min early)`;
    let right='';
    if(r.ex){
      const row=hshiftExcuseRow(r.e._id,r.d,r.kind);
      const rl=row?(HSHIFT_EXCUSE_REASONS.find(x=>x.key===row.reason)||{label:row.reason}).label+' · '+_hshiftEsc(row.byName||row.by):'';
      right=`<span style="color:var(--accent-success);font-size:13px;font-weight:600">Excused${rl?' · '+rl:''}</span>${undo?`<button class="btn-outline" style="font-size:12px;padding:4px 10px;margin-left:6px" onclick="window.hshiftUnexcuseDay('${_hshiftEsc(r.e._id)}','${r.d}','${r.kind}')">Undo</button>`:''}`;
    }else if(can)right=btn(r,'machine_fault','Machine fault')+btn(r,'genuine_mistake','Genuine mistake');
    return`<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 0;border-bottom:1px solid var(--border)">
      <div style="min-width:0"><span style="font-weight:600">${_hshiftEsc(r.e.name)}</span> <span style="color:var(--muted);font-size:13px">&middot; ${_hshiftEsc(_hshiftDayLabel(r.d))} &middot; ${_hshiftEsc(what)}</span></div>
      <div>${right}</div>
    </div>`;
  }).join('')+(rows.length>shown.length?`<div style="padding-top:6px;color:var(--muted);font-size:13px">and ${rows.length-shown.length} more</div>`:'');
}

// Policy Engine card, next to "No shift assigned": loads this month on request and lists the days that need a look.
function hshiftOutCardHTML(){
  return`<div class="card" style="padding:14px;margin-bottom:10px">
    <div style="font-weight:600;font-size:15px">Missing punch-outs and early leaves</div>
    <div style="font-size:13px;color:var(--muted);margin-top:2px">A day with a punch in and no punch out is a missing punch-out, counted on its own. Afnan, Ammar or Mustafa can excuse a day (machine fault or genuine mistake); an excused day is not counted. Until "Early Leave Deductions Start On" is set these only show here.</div>
    <div style="margin-top:8px"><button class="btn-outline" style="font-size:13px;padding:6px 12px" onclick="window.hshiftLoadOutList()">Show this month</button></div>
    <div id="hs-outlist" style="margin-top:8px"></div>
  </div>`;
}
if(typeof window!=='undefined'){
  window.hshiftExcuseDay=_hshiftDoExcuse;
  window.hshiftUnexcuseDay=_hshiftDoUnexcuse;
  window.hshiftLoadOutList=async function(){
    const host=document.getElementById('hs-outlist');
    if(!host)return;
    host.innerHTML=gvLoaderSection('Loading');
    try{
      const key=_payTodayPkt().slice(0,7);
      const summary=await _computeMonthlyAttendance(key);
      host.innerHTML=hshiftOutListHTML(summary,allEmployees.filter(e=>e.status!=='inactive'&&String(e.k40UserId||'').trim()));
    }catch(e){host.innerHTML='<div style="font-size:13px;color:var(--accent-urgent)">Could not load: '+_hshiftEsc((e&&e.message)||'try again')+'</div>';}
  };
}


// Daily view helpers (browser). facts for one person's day from the shift templates, the excuses read this session and the PKT clock:
// null when templates are not in force that day; a day that is not over yet (today) is never judged.
function hshiftDayFactsFor(emp,dateStr,punches){
  const pol=hshiftPolicy(_hshiftLoadedPolicies());
  if(!hshiftActiveOn(pol,dateStr))return null;
  const today=typeof _payTodayPkt==='function'?_payTodayPkt():'';
  return hshiftDayFacts(emp,dateStr,punches,pol,hshiftExcusedOf(_hshiftExcuseStore,emp&&emp._id,dateStr),!today||dateStr<today);
}
const _hshiftDayLoaded={};
// Read the excuses of one day once per session, then repaint the daily view if it is still showing that day.
function hshiftEnsureDayExcuses(dateStr){
  const pol=hshiftPolicy(_hshiftLoadedPolicies());
  if(!hshiftActiveOn(pol,dateStr)||_hshiftDayLoaded[dateStr])return;
  _hshiftDayLoaded[dateStr]=true;
  const repaint=()=>{if(typeof attendanceDate!=='undefined'&&attendanceDate===dateStr&&typeof document!=='undefined'&&document.getElementById('att-grid-wrap')&&typeof _renderAttendanceDailyContent==='function')_renderAttendanceDailyContent();};
  hshiftLoadExcuses(dateStr,dateStr).then(r=>{
    if(r.unread){_hshiftDayLoaded[dateStr]=false;return;}     // try again on the next paint; nothing is charged from this view anyway
    repaint();
  });
  // approved shift requests for the day change what this view judges (the session copy is what hshiftResolve reads here)
  hshiftLoadShiftRequests(dateStr,dateStr).then(r=>{if(!r.unread&&!r.denied)repaint();});
}
// Phase 4: a public holiday is said in words with a glyph (a diamond), never by colour alone. Every name is escaped.
function hshiftHolidayChip(name){
  return`<span style="display:inline-block;background:var(--surface-2);color:var(--text);border:1px solid var(--border);font-size:12px;font-weight:600;padding:2px 8px;border-radius:10px">&#9670; Public holiday: ${_hshiftEsc(name)}</span>`;
}
function hshiftHolidayBannerHTML(name){
  return`<div style="margin-bottom:12px;padding:10px 14px;border:1px solid var(--border);border-radius:8px;background:var(--surface-2);font-size:14px"><span style="font-weight:700">&#9670; Public holiday: ${_hshiftEsc(name)}</span><span style="color:var(--muted)"> &middot; nobody is marked absent or late today, and nothing is deducted. Anyone who worked has overtime to approve.</span></div>`;
}
// Weekly off (Sunday by default): said in words with the same glyph. Nobody is absent or late.
function hshiftWeeklyOffChip(){
  return`<span style="display:inline-block;background:var(--surface-2);color:var(--text);border:1px solid var(--border);font-size:12px;font-weight:600;padding:2px 8px;border-radius:10px">&#9670; Weekly off</span>`;
}
function hshiftWeeklyOffBannerHTML(){
  return`<div style="margin-bottom:12px;padding:10px 14px;border:1px solid var(--border);border-radius:8px;background:var(--surface-2);font-size:14px"><span style="font-weight:700">&#9670; Weekly off</span><span style="color:var(--muted)"> &middot; nobody is marked absent or late today, and nothing is deducted. Anyone who worked has overtime to approve.</span></div>`;
}
// A line above the monthly table naming the month's holidays ('' when there are none in force).
function hshiftHolidayMonthNote(monthKey){
  const m=/^(\d{4})-(\d{2})$/.exec(String(monthKey||''));
  if(!m)return'';
  const last=new Date(Date.UTC(Number(m[1]),Number(m[2]),0)).getUTCDate();
  const list=hshiftHolidaysIn(hshiftPolicy(_hshiftLoadedPolicies()),monthKey+'-01',monthKey+'-'+String(last).padStart(2,'0'));
  if(!list.length)return'';
  return`<div style="font-size:13px;color:var(--muted);margin-bottom:8px">&#9670; Public holidays this month: ${list.map(h=>_hshiftEsc(hshiftDayWords(h.date)+' '+h.name+(h.status==='expected'?' (expected)':''))).join('; ')}. They are not counted as absences, lates or early leaves.</div>`;
}
function hshiftFactChips(f){
  if(!f||!f.judged)return'';
  const chip=(txt,col)=>`<span style="display:inline-block;background:var(--accent-warning-soft);color:${col};font-size:11px;font-weight:600;padding:2px 8px;border-radius:10px;margin:6px 4px 0 0">${_hshiftEsc(txt)}</span>`;
  const out=[];
  if(f.missingOut)out.push(chip('No punch-out','var(--accent-warning)'));
  if(f.missingOutExcused)out.push(chip('No punch-out (excused)','var(--muted)'));
  if(f.early)out.push(chip('Left early '+f.earlyMinutes+' min ('+hshiftTime12(f.last)+')','var(--accent-warning)'));
  if(f.earlyExcused)out.push(chip('Left early (excused)','var(--muted)'));
  return out.join('');
}
function hshiftDayOutBlockHTML(rows){
  const mo=(rows||[]).filter(r=>r.facts&&r.facts.missingOut);
  if(!mo.length)return'';
  return`<div class="card" style="border:1px solid var(--accent-warning);padding:0;margin-top:12px"><div class="card-title" style="color:var(--accent-warning);padding:14px 16px 6px;font-weight:700">No punch-out (${mo.length})</div>${mo.map(r=>`<div style="padding:8px 16px;border-top:1px solid var(--border)"><span style="font-weight:600">${_hshiftEsc(r.emp.name)}</span> <span style="color:var(--muted);font-size:13px">&middot; in at ${_hshiftEsc(hshiftTime12(r.data&&r.data.firstIn&&r.data.firstIn.time))}, no punch out</span></div>`).join('')}</div>`;
}
// One line above the month's list: are these only reported or deducted, and were the excuses readable.
function hshiftReportNote(summary,dayForCount){
  const pol=hshiftPolicy(_hshiftLoadedPolicies());
  let t;
  if(!hshiftActiveOn(pol,dayForCount))t='Department shift timings are off, so these are not counted.';
  else if(!pol.earlyLeaveDeductFrom)t='Report only: no pay is deducted until "Early Leave Deductions Start On" is set.';
  else t='Pay is deducted for days on or after '+pol.earlyLeaveDeductFrom+'. Earlier days are report only.';
  return`<div style="font-size:13px;color:var(--muted);margin-bottom:8px">${_hshiftEsc(t)} ${pol.earlyLeaveCountBeforeAbsent} early leaves or ${pol.missingOutCountBeforeAbsent} missing punch-outs make one absent day, each counted on its own.</div>`;
}

// The department dropdown on the employee form. The stored value is always offered: a value that is not on the list (or matches only
// by case) never gets blanked by saving the form.
function hshiftDeptSelectHTML(stored,id,esc){
  const e=esc||_hshiftEsc;
  const cur=String(stored==null?'':stored).trim();
  const match=hshiftMatchDept(cur);
  const opts=['<option value="">Not set</option>'];
  HSHIFT_DEPARTMENTS.forEach(d=>opts.push(`<option value="${e(d.label)}" ${match&&match.key===d.key?'selected':''}>${e(d.label)}</option>`));
  if(cur&&!match)opts.push(`<option value="${e(cur)}" selected>${e(cur)} (as typed)</option>`);
  return`<select id="${id}">${opts.join('')}</select>`;
}

if(typeof module!=='undefined'&&module.exports){
  module.exports={HSHIFT_DEPARTMENTS,HSHIFT_TEMPLATE_ORDER,HSHIFT_DEFAULT_TEMPLATES,HSHIFT_COMPANY_START,HSHIFT_COMPANY_END,HSHIFT_COMPANY_GRACE,
    hshiftPolicy,hshiftDeptGroups,hshiftSetDeptDoc,hshiftLoadDepartments,hshiftActiveOn,hshiftMatchDept,hshiftResolve,resolveShift,hshiftLateCutoff,hshiftLateCount,hshiftUnassigned,
    hshiftValidateTemplates,hshiftTime12,hshiftSectionHTML,hshiftDeptSelectHTML,HSHIFT_HOLIDAY_MAX,HSHIFT_HOLIDAY_NAME_MAX,hshiftHolidayOf,hshiftHolidayOn,hshiftHolidaysIn,hshiftValidateHolidays,hshiftHolidaySummary,hshiftDayWords,hshiftHolidayGroups,hshiftHolidaySpan,hshiftExpectedIn,hshiftPayHoldText,hshiftHolidayNotice,hshiftHolidaysDue,
    HSHIFT_MIN_STAY_MIN,HSHIFT_EXCUSE_KINDS,HSHIFT_EXCUSE_REASONS,HSHIFT_EXCUSE_USERS,HSHIFT_EXCUSE_UNDO_USERS,HSHIFT_POLICY_KEYS,
    hshiftPunchShape,hshiftDayFacts,hshiftDeductsOn,hshiftTallyNew,hshiftTallyDay,hshiftPoliciesFor,hshiftEarlyMissingEq,
    HSHIFT_OT_DEFAULTS,HSHIFT_OT_USERS,HSHIFT_OT_KINDS,hshiftGradeRank,hshiftOtActiveOn,hshiftOtEligible,hshiftExemptFromDeductions,hshiftOtNoGrade,hshiftPaidMinutes,hshiftComputeOt,hshiftOtFor,hshiftOtTallyDay,hshiftOtApprovalMap,hshiftOtSummary,hshiftOtSig,hshiftOtHM,hshiftOtApprovalId,hshiftOtApprovalBuild,hshiftOtApprovalRow,hshiftLoadOtApprovals,
    hshiftExcuseId,hshiftExcuseBuild,hshiftExcuseMap,hshiftExcusedOf,hshiftLoadExcuses,hshiftExcuseRow,hshiftOutListHTML,hshiftDayFactsFor,hshiftFactChips,hshiftDayOutBlockHTML,hshiftReportNote,hshiftEnsureDayExcuses,
    hshiftRequestFor,hshiftRequestTouches,hshiftRequestIssues,hshiftSetLoadedRequests,hshiftLoadShiftRequests};
}
