/* Groovy Operations — hrm-corrections.js (Manual attendance correction, Dec 2026)
   The plan: /mnt/project-files/hrm/attendance-correction-plan.md (owner sign-off: Ammar, 16 Dec 2026, "build whatever is more lengthy").
   Plain classic script, NO import/export. Every top-level name is `hcorr` / `HCORR_` / `_hcorr`. Node-requireable (the tests load it directly).
   Loaded right AFTER js/hrm-overtime.js; js/hrm.js calls every function here behind `typeof`, so without this file attendance is exactly as before.

   WHAT IT IS. The K40 punches in RTDB `attendance/{day}/{k40 id}` are never altered (the rules keep that write-less for the app and attendance-sync/ is
   not touched). A correction is an OVERLAY: one Firestore document `attendance_corrections/{employeeId}_{YYYY-MM-DD}` per person per day, merged over the
   RTDB punches by the ONE pure function hcorrMerge. Every reader (daily view, monthly view, payroll, payslip, worker widget, owner dashboard) calls the
   merge right after its RTDB read, so they cannot disagree.

   Document: {employeeId, employeeName, date, type, ops, dayStatus, reason, status:'active'|'void', by, byName, at, edits}.
     type       add_punch (a missing in/out) | fix_time (a wrong time) | day_present (machine down: the whole day counts present) | day_unpaid (the day is an unpaid day)
     ops        [{action:'add'|'replace', from:'HH:MM' or '', time:'HH:MM', punchType:'in'|'out'}], at most 2. 'replace' hides the ORIGINAL punch at `from`
                (it stays in RTDB and is listed on the screen) and adds the corrected one.
     dayStatus  'none' | 'present' | 'unpaid'   (fixed by the type)
     reason     mandatory, 10 to 300 characters
     edits      append-only history: every change pushes the OLD state here. A correction is never deleted by the app; it is VOIDED (status 'void' + a new reason).
   Who: afnan, ammar, mustafa (HCORR_USERS = HSHIFT_EXCUSE_USERS = firestore.rules isHrmExcuser(), by EMAIL; held equal by tests/hrm-corrections.test.js).

   WHAT A CORRECTION NEVER DOES: it never pays overtime (overtime computed from corrected punches goes through the same overtime_approvals as any other, and
   nothing is paid until approved), it never voids an excuse (attendance_excuses stay separate), and it never counts a day twice (an added punch at the same
   type and minute as a real one is dropped). */

const HCORR_USERS=['afnan','ammar','mustafa'];
const HCORR_TYPES=['add_punch','fix_time','day_present','day_unpaid'];
const HCORR_TYPE_LABELS={add_punch:'Add a missing punch',fix_time:'Fix a wrong time',day_present:'Whole day present (machine down)',day_unpaid:'Unpaid day'};
const HCORR_DAY_STATUS_OF={add_punch:'none',fix_time:'none',day_present:'present',day_unpaid:'unpaid'};
const HCORR_REASON_MIN=10,HCORR_REASON_MAX=300,HCORR_OPS_MAX=2,HCORR_EDITS_MAX=19;

function hcorrCan(u){return HCORR_USERS.indexOf(String(u==null?'':u))>=0;}
function hcorrCanCorrect(){return typeof session!=='undefined'&&!!session&&hcorrCan(session.u);}
// the people whose own punches the employee widgets read: owners and managers may read the collection (firestore.rules), a worker may not
function hcorrCanRead(){return typeof session!=='undefined'&&!!session&&(session.role==='owner'||session.role==='manager');}
function hcorrId(empId,date){return String(empId)+'_'+String(date);}

function _hcorrIsDay(s){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const d=new Date(Date.UTC(+s.slice(0,4),+s.slice(5,7)-1,+s.slice(8,10)));
  return d.getUTCFullYear()===+s.slice(0,4)&&d.getUTCMonth()===+s.slice(5,7)-1&&d.getUTCDate()===+s.slice(8,10);
}
function _hcorrTimeOk(t){return typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t);}
function _hcorrMin(t){return +t.slice(0,2)*60+ +t.slice(3,5);}
function _hcorrClock(p){const t=p&&typeof p.time==='string'?p.time.trim():'';const m=/^([01]\d|2[0-3]):([0-5]\d)/.exec(t);return m?m[1]+':'+m[2]:'';}
function _hcorrType(p){return String((p&&p.type)||'in').toLowerCase()==='out'?'out':'in';}
function _hcorrEsc(s){return typeof _hrmEsc==='function'?_hrmEsc(s):String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function _hcorrJs(v){return typeof _hrmJsArg==='function'?_hrmJsArg(v):"'"+_hcorrEsc(String(v==null?'':v).replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/\r?\n/g,'\\n'))+"'";}

/* ───────────── the document: validate and build ───────────── */

/* `input` = {type, ops:[{action,from,time,punchType}], reason}. Strict where the read is forgiving: every field must be valid or the whole thing is refused
   with the reasons. Returns {ok,errors,value:{type,dayStatus,ops,reason}}. */
function hcorrValidate(input){
  const errors=[];
  const o=input&&typeof input==='object'?input:{};
  const type=o.type;
  if(HCORR_TYPES.indexOf(type)<0)errors.push('Pick what to correct.');
  const reason=typeof o.reason==='string'?o.reason.replace(/\s+/g,' ').trim():'';
  if(reason.length<HCORR_REASON_MIN)errors.push('Write the reason (at least '+HCORR_REASON_MIN+' characters): it is kept as the record of why the day was changed.');
  else if(reason.length>HCORR_REASON_MAX)errors.push('The reason can be at most '+HCORR_REASON_MAX+' characters.');
  const raw=Array.isArray(o.ops)?o.ops:[];
  const ops=[];
  if(type&&HCORR_TYPES.indexOf(type)>=0){
    const want=type==='fix_time'?'replace':'add';
    const range=type==='day_unpaid'?[0,0]:(type==='day_present'?[0,HCORR_OPS_MAX]:[1,HCORR_OPS_MAX]);
    if(raw.length>range[1])errors.push(type==='day_unpaid'?'An unpaid day takes no punch times.':'At most '+HCORR_OPS_MAX+' punches can be given.');
    else if(raw.length<range[0])errors.push(type==='fix_time'?'Pick the punch to fix and give its right time.':'Give the time of the missing punch.');
    raw.slice(0,HCORR_OPS_MAX).forEach((x,i)=>{
      const who='Punch '+(i+1)+': ';
      if(!x||typeof x!=='object'){errors.push(who+'not valid.');return;}
      const time=typeof x.time==='string'?x.time.trim():'';
      const pt=x.punchType;
      if(pt!=='in'&&pt!=='out'){errors.push(who+'choose IN or OUT.');return;}
      if(!_hcorrTimeOk(time)){errors.push(who+'give the time as HH:MM (24-hour).');return;}
      let from='';
      if(want==='replace'){
        from=typeof x.from==='string'?x.from.trim():'';
        if(!_hcorrTimeOk(from)){errors.push(who+'pick which punch is wrong.');return;}
        if(from===time){errors.push(who+'the right time is the same as the recorded one.');return;}
      }
      ops.push({action:want,from,time,punchType:pt});
    });
    if(ops.length===2&&!errors.length){
      if(ops[0].punchType===ops[1].punchType)errors.push('Give one IN and one OUT, not two of the same kind.');
      else if(type!=='fix_time'){
        const i=ops[0].punchType==='in'?ops[0]:ops[1],u=ops[0].punchType==='in'?ops[1]:ops[0];
        if(_hcorrMin(u.time)<=_hcorrMin(i.time))errors.push('The OUT time must be after the IN time.');
      }
    }
  }
  if(errors.length)return{ok:false,errors};
  return{ok:true,errors:[],value:{type,dayStatus:HCORR_DAY_STATUS_OF[type],ops,reason}};
}

// the old state a change pushes onto `edits`
function _hcorrEditOf(d){return{type:d.type,ops:d.ops,dayStatus:d.dayStatus,reason:d.reason,status:d.status,by:d.by,byName:String(d.byName||'').slice(0,60),at:d.at};}

/* The document for creating or changing a correction. `prev` = the stored row (or null); `opts.today` (a Karachi day) refuses a day that has not happened.
   Returns {id,data,mode:'create'|'update'} or {error}. A change appends the OLD state to `edits`; a voided one is re-activated by the same call. */
function hcorrBuild(emp,date,input,by,byName,at,prev,opts){
  opts=opts||{};
  const eid=emp&&(emp._id||emp.id);
  if(!eid)return{error:'Pick a person.'};
  if(!String(emp.k40UserId==null?'':emp.k40UserId).trim())return{error:(emp.name||'This person')+' is not tracked by the clock (no K40 id), so there is no attendance to correct.'};
  if(!_hcorrIsDay(date))return{error:'That is not a day.'};
  if(opts.today&&date>opts.today)return{error:'That day has not happened yet.'};
  if(!hcorrCan(by))return{error:'Only Afnan, Ammar and Mustafa can correct attendance.'};
  const v=hcorrValidate(input);
  if(!v.ok)return{error:v.errors[0],errors:v.errors};
  const data={employeeId:eid,employeeName:String(emp.name||'').slice(0,80),date,type:v.value.type,ops:v.value.ops,dayStatus:v.value.dayStatus,reason:v.value.reason,
    status:'active',by:String(by||''),byName:String(byName||'').slice(0,60),at:Number(at)||0,edits:[]};
  if(prev){
    const old=Array.isArray(prev.edits)?prev.edits:[];
    if(old.length>=HCORR_EDITS_MAX)return{error:'This day has been changed too many times. Ask an owner.'};
    if(prev.employeeId!==eid||prev.date!==date)return{error:'That correction belongs to another person or day.'};
    data.edits=old.concat([_hcorrEditOf(prev)]);
  }
  return{id:hcorrId(eid,date),data,mode:prev?'update':'create'};
}

/* Void a correction: status 'void' plus a NEW reason (the old state, with its reason, is appended to `edits`). The person, day, type and punches stay on the
   document. Returns {id,data,mode:'update'} or {error}. */
function hcorrVoidBuild(prev,reason,by,byName,at){
  if(!prev||!prev.employeeId||!_hcorrIsDay(prev.date))return{error:'There is nothing to void.'};
  if(!hcorrCan(by))return{error:'Only Afnan, Ammar and Mustafa can void a correction.'};
  if(prev.status==='void')return{error:'That correction is already void.'};
  const r=typeof reason==='string'?reason.replace(/\s+/g,' ').trim():'';
  if(r.length<HCORR_REASON_MIN)return{error:'Write why it is voided (at least '+HCORR_REASON_MIN+' characters).'};
  if(r.length>HCORR_REASON_MAX)return{error:'The reason can be at most '+HCORR_REASON_MAX+' characters.'};
  const old=Array.isArray(prev.edits)?prev.edits:[];
  if(old.length>=HCORR_EDITS_MAX)return{error:'This day has been changed too many times. Ask an owner.'};
  const data=Object.assign({},prev,{status:'void',reason:r,by:String(by||''),byName:String(byName||'').slice(0,60),at:Number(at)||0,edits:old.concat([_hcorrEditOf(prev)])});
  delete data._id;
  return{id:hcorrId(prev.employeeId,prev.date),data,mode:'update'};
}

/* ───────────── the merge ───────────── */

/* hcorrMerge(emp, date, rtdbPunches, correctionDoc): one person's day.
   `rtdbPunches` is what attendance/{date}/{k40} holds: a map pushId -> {time,type,timestamp,...} (an array is accepted and answered as an array).
   Returns {punches, flags, corrected, added, hidden, skipped}:
     punches   the punch map to use. With no ACTIVE correction for this person and day it is the INPUT ITSELF (same object): nothing is copied or changed,
               which is what makes "no corrections stored = byte-identical" true. Added punches carry {corrected:true, corrId} (and `was` when they replace one).
     flags     null, or {present,unpaid,noJudge,type,corrId}: the day-level part. `present`: the day counts present. `unpaid`: it counts as an unpaid day
               (absent), whatever punches exist. `noJudge`: present with no times given, so no late, early-leave or overtime is judged from the machine's punches.
     added / hidden / skipped   what happened to each op (skipped: {i,why:'duplicate'|'bad-time'}, a replace whose original was not found is added anyway).
   An added punch at the same type and minute as a live one is dropped, so a correction never double counts. */
function hcorrMerge(emp,date,punches,corr){
  const res={punches,flags:null,corrected:false,added:[],hidden:[],skipped:[]};
  if(!corr||typeof corr!=='object'||corr.status!=='active')return res;
  const id=emp&&(emp._id||emp.id);
  if(!id||corr.employeeId!==id||corr.date!==date||HCORR_TYPES.indexOf(corr.type)<0)return res;
  const isArr=Array.isArray(punches);
  const live=[];
  if(isArr)punches.forEach((p,i)=>live.push({k:i,p,hide:false}));
  else if(punches&&typeof punches==='object')Object.keys(punches).forEach(k=>live.push({k,p:punches[k],hide:false}));
  const ops=Array.isArray(corr.ops)?corr.ops:[];
  const corrId=hcorrId(id,date);
  const added=[];
  ops.slice(0,HCORR_OPS_MAX).forEach((op,i)=>{
    if(!op||typeof op!=='object'||!_hcorrTimeOk(op.time)){res.skipped.push({i,why:'bad-time'});return;}
    const pt=op.punchType==='out'?'out':'in';
    let was='';
    if(op.action==='replace'){
      const hit=live.find(x=>!x.hide&&_hcorrClock(x.p)===op.from);
      if(hit){hit.hide=true;was=op.from;res.hidden.push({i,time:op.from,type:_hcorrType(hit.p)});}
    }
    if(live.some(x=>!x.hide&&_hcorrClock(x.p)===op.time&&_hcorrType(x.p)===pt)||added.some(a=>a.time===op.time&&a.type===pt)){res.skipped.push({i,why:'duplicate'});return;}
    const p={time:op.time,type:pt,date,timestamp:date+' '+op.time+':00',synced:false,corrected:true,corrId};
    if(was)p.was=was;
    added.push(p);res.added.push({i,time:op.time,type:pt});
  });
  const changed=added.length>0||live.some(x=>x.hide);
  if(changed){
    const kept=live.filter(x=>!x.hide);
    if(isArr)res.punches=kept.map(x=>x.p).concat(added);
    else{
      const m={};
      kept.forEach(x=>{m[x.k]=x.p;});
      added.forEach((p,i)=>{m['corr_'+corrId+'_'+i]=p;});
      res.punches=m;
    }
    res.corrected=true;
  }
  const ds=corr.dayStatus==='present'||corr.dayStatus==='unpaid'?corr.dayStatus:'none';
  if(ds!=='none'){
    res.flags={present:ds==='present',unpaid:ds==='unpaid',noJudge:ds==='present'&&ops.length===0,type:corr.type,corrId};
    res.corrected=true;
  }
  return res;
}

/* The whole day for every reader: `dayData` is attendance/{date} as RTDB returns it ({k40: {pushId: punch}} or null). Returns {data, flags}:
   `data` is `dayData` ITSELF when nothing was corrected that day (same object), else a shallow copy with the corrected people's punch maps swapped in;
   `flags` is {k40: day flags} for the days with a day-level correction. `corrMap` = hcorrMap/hcorrLoad's map ('<empId>|<date>' -> row); `emps` = the employees. */
function hcorrApplyDay(dayData,date,corrMap,emps){
  const out={data:dayData,flags:{}};
  if(!corrMap||!emps)return out;
  for(let i=0;i<emps.length;i++){
    const e=emps[i];
    if(!e)continue;
    const c=corrMap[(e._id||e.id)+'|'+date];
    if(!c||c.status!=='active')continue;
    const k40=String(e.k40UserId==null?'':e.k40UserId).trim();
    if(!k40)continue;
    const raw=dayData&&dayData[k40];
    const m=hcorrMerge(e,date,raw,c);
    if(m.punches!==raw){
      if(out.data===dayData)out.data=Object.assign({},dayData||{});
      out.data[k40]=m.punches;
    }
    if(m.flags)out.flags[k40]=m.flags;
  }
  return out;
}

// rows -> {'<empId>|<date>': row}
function hcorrMap(rows){
  const m={};
  (rows||[]).forEach(r=>{
    if(r&&r.employeeId&&_hcorrIsDay(r.date)&&HCORR_TYPES.indexOf(r.type)>=0)m[r.employeeId+'|'+r.date]=r;
  });
  return m;
}
const _hcorrStore={};                                       // every correction read this session: '<empId>|<date>' -> row
function hcorrRow(empId,date){return _hcorrStore[empId+'|'+date]||null;}

/* Read the corrections of a range with ONE range query on `date` (the shape of hshiftLoadExcuses). Never throws: {map,rows,unread}. A failed read, or an
   answer from the device copy, is `unread`: the caller must then fail closed (no payslip is approved on a range whose corrections could not be read). */
async function hcorrLoad(startDay,endDay){
  try{
    if(typeof getDocs!=='function'||typeof collection!=='function'||typeof query!=='function'||typeof where!=='function')return{map:{},rows:[],unread:true};
    const snap=await getDocs(query(collection(db,'attendance_corrections'),where('date','>=',startDay),where('date','<=',endDay)));
    if(snap.metadata&&snap.metadata.fromCache)return{map:{},rows:[],unread:true};
    const rows=snap.docs.map(d=>Object.assign({_id:d.id},d.data())).filter(r=>r.date>=startDay&&r.date<=endDay);
    const map=hcorrMap(rows);
    Object.assign(_hcorrStore,map);
    return{map,rows,unread:false};
  }catch(e){return{map:{},rows:[],unread:true};}
}

/* ───────────── the readers (phase 2): what js/hrm.js calls right after its RTDB read ───────────── */

// The visible "corrected" mark. Text, not colour alone. `why` is staff-controlled text and is escaped.
function hcorrChipHTML(why){
  return'<span class="hcorr-chip" title="'+_hcorrEsc(why||'Corrected by hand')+'" style="display:inline-block;margin-left:6px;padding:1px 7px;border:1px solid var(--accent-warning);border-radius:10px;font-size:11px;font-weight:600;color:var(--accent-warning);background:var(--accent-warning-soft);vertical-align:middle">corrected</span>';
}

// One day for the daily view and the owner dashboard: read once per day per session, then re-applied whenever the RTDB listener fires.
const _hcorrDayStore={};                                    // 'YYYY-MM-DD' -> {map, unread}
function hcorrDayLoaded(date){return !!_hcorrDayStore[date];}
function hcorrDayRowCount(date){const d=_hcorrDayStore[date];return d&&d.map?Object.keys(d.map).length:0;}
/* The day as the views should show it: `rawDay` = attendance/{date} as RTDB returned it. Until the day's corrections are read, or when they could not be,
   the raw day comes back untouched (the daily view only DISPLAYS; payroll never goes through here). Returns {data, flags}. */
function hcorrDayView(date,rawDay){
  const st=_hcorrDayStore[date];
  if(!st||st.unread||!st.map||!Object.keys(st.map).length)return{data:rawDay,flags:{}};
  return hcorrApplyDay(rawDay,date,st.map,typeof allEmployees!=='undefined'?allEmployees:[]);
}
/* Read the day's corrections once (a failed read is tried again on the next call) and call `done()` ONLY when there is something to show, so a day with no
   corrections is never repainted. */
function hcorrEnsureDay(date,done){
  if(!hcorrCanRead()||!_hcorrIsDay(date))return;
  const st=_hcorrDayStore[date];
  if(st&&!st.unread)return;
  if(st&&st.busy)return;
  _hcorrDayStore[date]={map:{},unread:true,busy:true};
  hcorrLoad(date,date).then(r=>{
    _hcorrDayStore[date]={map:r.map,unread:!!r.unread,busy:false};
    if(!r.unread&&Object.keys(r.map).length&&typeof done==='function')done();
  });
}
function hcorrDayForget(date){if(date)delete _hcorrDayStore[date];else Object.keys(_hcorrDayStore).forEach(k=>{delete _hcorrDayStore[k];});}

/* One person's day for the worker widgets (getMyAttendanceToday). Only people who may read the collection (owners, managers) are asked; a worker's widget
   shows the machine's punches (the rules do not let a worker read corrections: a follow-up). Returns {punches, flags}. */
async function hcorrEmpDay(k40,date,rawPunches){
  const out={punches:rawPunches,flags:null};
  if(!hcorrCanRead())return out;
  const emp=(typeof allEmployees!=='undefined'?allEmployees:[]).find(e=>String(e.k40UserId==null?'':e.k40UserId).trim()===String(k40==null?'':k40).trim());
  if(!emp)return out;
  const r=await hcorrLoad(date,date);
  if(r.unread)return out;
  const m=hcorrMerge(emp,date,rawPunches,r.map[(emp._id||emp.id)+'|'+date]);
  return{punches:m.punches,flags:m.flags};
}
/* A person's corrections for a stretch of days, for getMyMonthSummary: returns {map} keyed by day for that person, or null when there is nothing to apply (a worker,
   an unknown person, a failed read, no corrections): the caller then counts the machine's punches exactly as before. */
async function hcorrEmpRange(emp,startDay,endDay){
  if(!hcorrCanRead()||!emp)return null;
  const r=await hcorrLoad(startDay,endDay);
  if(r.unread)return null;
  const mine={};
  Object.keys(r.map).forEach(k=>{const row=r.map[k];if(row.employeeId===(emp._id||emp.id))mine[row.date]=row;});
  return Object.keys(mine).length?mine:null;
}

if(typeof module!=='undefined'&&module.exports){
  module.exports={HCORR_USERS,HCORR_TYPES,HCORR_TYPE_LABELS,HCORR_DAY_STATUS_OF,HCORR_REASON_MIN,HCORR_REASON_MAX,HCORR_OPS_MAX,HCORR_EDITS_MAX,
    hcorrCan,hcorrId,hcorrValidate,hcorrBuild,hcorrVoidBuild,hcorrMerge,hcorrApplyDay,hcorrMap,hcorrRow,hcorrLoad,hcorrChipHTML,hcorrDayView,hcorrEnsureDay,hcorrDayForget,hcorrDayLoaded,hcorrEmpDay,hcorrEmpRange};
}
