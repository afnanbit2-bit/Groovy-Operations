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

function hcorrCan(u){return HCORR_USERS.indexOf(String(u==null?'':u))>=0||typeof gvUserHasRole==='function'&&gvUserHasRole(u,'own','opm','hra');}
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

/* ───────────── saving: the payslip guards, the write, the log (phase 3) ───────────── */

// The span a payslip covers: its own period when it has one, else its month.
function _hcorrSlipSpan(sl){
  if(!sl)return null;
  if(_hcorrIsDay(sl.periodStart)&&_hcorrIsDay(sl.periodEnd)&&sl.periodEnd>=sl.periodStart)return{start:sl.periodStart,end:sl.periodEnd};
  if(/^\d{4}-\d{2}$/.test(String(sl.month||''))){
    const y=+sl.month.slice(0,4),m=+sl.month.slice(5,7);
    return{start:sl.month+'-01',end:sl.month+'-'+String(new Date(Date.UTC(y,m,0)).getUTCDate()).padStart(2,'0')};
  }
  return null;
}
/* Is this person's day inside a payslip? 'paid' (final: a correction is BLOCKED), 'approved' (not paid yet: a warning and an explicit confirm), or 'none'
   (a draft does not count: it is recalculated anyway). `slips` = the person's payslips as the SERVER has them. Returns {state, slip, span}. */
function hcorrSlipState(empId,date,slips){
  const out={state:'none',slip:null,span:null};
  (Array.isArray(slips)?slips:[]).forEach(sl=>{
    if(!sl||sl.employeeId!==empId)return;
    const sp=_hcorrSlipSpan(sl);
    if(!sp||date<sp.start||date>sp.end)return;
    if(sl.status==='paid'){out.state='paid';out.slip=sl;out.span=sp;}
    else if(sl.status==='approved'&&out.state!=='paid'){out.state='approved';out.slip=sl;out.span=sp;}
  });
  return out;
}
// The person's payslips from the SERVER. A failed read, or an answer from the device copy, is `unread`: nothing is judged on a list that could be missing a paid payslip.
async function hcorrFetchSlips(empId){
  try{
    if(typeof getDocs!=='function'||typeof collection!=='function'||typeof query!=='function'||typeof where!=='function')return{unread:true,slips:[]};
    const snap=await getDocs(query(collection(db,'payslips'),where('employeeId','==',empId)));
    if(snap.metadata&&snap.metadata.fromCache)return{unread:true,slips:[]};
    return{unread:false,slips:snap.docs.map(d=>Object.assign({_id:d.id},d.data()))};
  }catch(e){return{unread:true,slips:[]};}
}
function _hcorrSpanWords(sp){return sp?sp.start+' to '+sp.end:'';}
function hcorrSlipText(g){
  if(!g||g.state==='none')return'';
  const w=_hcorrSpanWords(g.span);
  return g.state==='paid'
    ?'This day is inside a PAID payslip ('+w+'). A paid payslip is final, so the day cannot be corrected.'
    :'This day is inside an APPROVED payslip ('+w+') that is not paid yet. A correction does not change that payslip: it keeps its old figures until it is recalculated and approved again.';
}

// Sorted punch list of a punch map, for the overtime check.
function _hcorrSortedPunches(m){return Object.keys(m||{}).map(k=>m[k]).filter(Boolean).sort((a,b)=>String(a.timestamp||'').localeCompare(String(b.timestamp||'')));}
/* What a correction does to the day's overtime: {before, after} minutes the DAY computes (null when overtime is not in force or does not apply). Display only:
   a correction pays nothing, overtime is paid only through overtime_approvals. */
function hcorrOtImpact(emp,date,rawPunches,value){
  if(typeof hshiftOtFor!=='function')return null;
  try{
    const today=typeof _payTodayPkt==='function'?_payTodayPkt():'';
    const ended=!today||date<today;
    const doc0={employeeId:emp._id||emp.id,date,type:value.type,ops:value.ops,dayStatus:value.dayStatus,status:'active'};
    const m=hcorrMerge(emp,date,rawPunches,doc0);
    const before=hshiftOtFor(emp,date,_hcorrSortedPunches(rawPunches),ended);
    if(!before||!before.on||!before.eligible)return null;
    const noOt=m.flags&&(m.flags.unpaid||m.flags.noJudge);
    const after=noOt?{minutes:0}:hshiftOtFor(emp,date,_hcorrSortedPunches(m.punches),ended);
    return{before:before.minutes||0,after:after?after.minutes||0:0};
  }catch(e){return null;}
}

const _hcorrBusy={};
function _hcorrErr(code,message){const e=new Error(message);e.hcorrCode=code;return e;}
/* Save a correction (mode 'save', the default) or void one (opts.mode 'void' + opts.voidReason). Returns {ok,code,message,...}; never throws.
     opts.confirmApproved   the person ticked "I understand" for a day inside an APPROVED payslip (without it that case answers code 'approved-slip', needsConfirm)
     opts.expectedEdits     how many history entries the screen saw (-1 = no document yet): a document changed by someone else since is 'stale'
   The checks, in order: who may; the person's payslips are read from the SERVER (unread = nothing is written); a PAID payslip blocks; an APPROVED one needs the confirm;
   then ONE transaction re-reads the document and writes the build (create, change with the old state appended to edits, or void). Logged, owners notified. */
async function hcorrSave(empId,date,input,opts){
  opts=opts||{};
  const no=(code,message,extra)=>Object.assign({ok:false,code,message},extra||{});
  try{await hrmEnsureServerClock();
    if(!hcorrCanCorrect())return no('forbidden','Only Afnan, Ammar and Mustafa can correct attendance.');
    const emp=(typeof allEmployees!=='undefined'?allEmployees:[]).find(e=>e&&(e._id===empId||e.id===empId));
    if(!emp)return no('missing','Pick a person.');
    if(!_hcorrIsDay(date))return no('invalid','That is not a day.');
    const id=hcorrId(empId,date);
    const voiding=opts.mode==='void';
    // refuse a bad input BEFORE reading anything (the same builders run again inside the transaction)
    const today=typeof _payTodayPkt==='function'?_payTodayPkt():'';
    if(!voiding){const pre=hcorrBuild(emp,date,input,session.u,session.name,hrmServerNow(),null,{today});if(pre.error)return no('invalid',pre.error,{errors:pre.errors});}
    else{const r=typeof opts.voidReason==='string'?opts.voidReason.replace(/\s+/g,' ').trim():'';if(r.length<HCORR_REASON_MIN)return no('invalid','Write why it is voided (at least '+HCORR_REASON_MIN+' characters).');}
    if(_hcorrBusy[id])return no('busy','This day is already being saved.');
    _hcorrBusy[id]=true;   // taken BEFORE the first await: a second click while the payslips are being read must not start a second save
    try{
    const sl=await hcorrFetchSlips(empId);
    if(sl.unread)return no('unread-slips',"Could not read this person's payslips, so it cannot be checked that this day is not already paid. Nothing was changed. Try again when the connection is back.");
    const g=hcorrSlipState(empId,date,sl.slips);
    if(g.state==='paid')return no('paid-slip',hcorrSlipText(g)+' Nothing was changed.',{slipState:g.state});
    if(g.state==='approved'&&!opts.confirmApproved)return no('approved-slip',hcorrSlipText(g),{needsConfirm:true,slipState:g.state});
    {
      let built=null;
      await runTransaction(hdb,async tx=>{
        const ref=doc(db,'attendance_corrections',id);
        const sn=await tx.get(ref);
        const prev=sn.exists()?Object.assign({},sn.data()):null;
        if(opts.expectedEdits!==undefined&&opts.expectedEdits!==null){
          const have=prev?(Array.isArray(prev.edits)?prev.edits.length:0):-1;
          if(have!==opts.expectedEdits)throw _hcorrErr('stale','This day was changed by someone else while you were editing it. Reopen it and try again.');
        }
        const now=hrmServerNow();
        const b=voiding?hcorrVoidBuild(prev,opts.voidReason,session.u,session.name,now):hcorrBuild(emp,date,input,session.u,session.name,now,prev,{today});
        if(b.error)throw _hcorrErr('invalid',b.error);
        tx.set(ref,b.data);
        built=b;
      });
      _hcorrStore[empId+'|'+date]=Object.assign({_id:id},built.data);
      const label=voiding?'voided':HCORR_TYPE_LABELS[built.data.type];
      try{if(typeof logActivity==='function')await logActivity(voiding?'Attendance correction voided':(built.mode==='create'?'Attendance corrected':'Attendance correction changed'),`${emp.name}: ${label} on ${date} (${String(built.data.reason).slice(0,120)})`);}catch(e){}
      try{if(typeof _hrmNotify==='function')_hrmNotify({type:'info',title:'Attendance corrected',message:`${session.name} ${voiding?'voided the correction of':'corrected'} ${emp.name}'s attendance on ${date}: ${label}.`,forRole:'owner',relatedTo:'attendance-correction:'+id,priority:'normal'});}catch(e){}
      try{await hcorrRefreshViews(date);}catch(e){}
      return{ok:true,code:'ok',message:voiding?'Correction voided.':(built.mode==='create'?'Day corrected.':'Correction changed.'),id,mode:voiding?'void':built.mode,data:built.data,slipState:g.state};
    }
    }finally{delete _hcorrBusy[id];}
  }catch(e){
    if(e&&e.hcorrCode)return no(e.hcorrCode,e.message);
    const m=String((e&&e.message)||e||'');
    return no(/permission|insufficient/i.test(m)?'refused':'failed',/permission|insufficient/i.test(m)?"Could not save. You do not have permission for this change. Tell Ammar or Afnan. (If it keeps happening, check that this device's date and time are correct: the server refuses a save stamped more than 5 minutes off.)":'Not saved: '+(m||'try again'));
  }
}

// After a save: the day's corrections are read again and every view that shows attendance is repainted (the monthly cache is dropped).
async function hcorrRefreshViews(date){
  hcorrDayForget(date);
  try{if(typeof monthlyAttendanceCache!=='undefined')Object.keys(monthlyAttendanceCache).forEach(k=>{delete monthlyAttendanceCache[k];});}catch(e){}
  const r=await hcorrLoad(date,date);
  _hcorrDayStore[date]={map:r.map,unread:!!r.unread,busy:false};
  if(typeof _attDayCorrectionsArrived==='function')_attDayCorrectionsArrived(date);
  try{if(typeof document!=='undefined'&&document.getElementById('att-month-wrap')&&typeof _renderAttendanceMonthly==='function')_renderAttendanceMonthly();}catch(e){}
}

/* ───────────── the screen: HRM > Attendance > Corrections (phase 3) ─────────────
   Built with createElement + textContent only: no staff-controlled text is ever put in a page as markup. */

function hcorrHeadButtonHTML(){
  return hcorrCanCorrect()?'<button class="btn-outline" id="hcorr-open-btn" onclick="window.hcorrOpen()" title="Correct a day: add a missing punch, fix a wrong time, mark a day present (machine down) or unpaid">Corrections</button>':'';
}
function _hcorrN(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=String(text);return n;}
function _hcorrFmtAt(ms){
  if(!ms)return'';
  const d=new Date(Number(ms)+5*3600000);   // Karachi clock, never the device's
  const p=n=>String(n).padStart(2,'0');
  return d.getUTCFullYear()+'-'+p(d.getUTCMonth()+1)+'-'+p(d.getUTCDate())+' '+p(d.getUTCHours())+':'+p(d.getUTCMinutes());
}
function _hcorrOpsWords(ops){
  return(Array.isArray(ops)?ops:[]).map(o=>o.action==='replace'?('the '+o.from+' punch becomes '+o.time+' '+String(o.punchType).toUpperCase()):('add '+o.time+' '+String(o.punchType).toUpperCase())).join('; ');
}
function hcorrStateWords(d){
  if(!d)return'';
  const base=HCORR_TYPE_LABELS[d.type]||String(d.type||'');
  const ops=_hcorrOpsWords(d.ops);
  return base+(ops?': '+ops:'');
}

const _hcorrUi={open:false,empId:'',date:'',raw:null,rawErr:'',row:null,rowUnread:false,slips:null,slipUnread:false,type:'add_punch',inTime:'',outTime:'',fix:[{from:'',time:'',punchType:'in'},{from:'',time:'',punchType:'out'}],reason:'',voidReason:'',confirm:false,busy:false,msg:'',msgErr:false,seq:0};

function _hcorrDrop(n){if(!n)return;if(n.remove)n.remove();else if(n.parentNode&&n.parentNode.removeChild)n.parentNode.removeChild(n);}
function hcorrOpen(empId,date){
  if(!hcorrCanCorrect()){if(typeof showToast==='function')showToast('Only Afnan, Ammar and Mustafa can correct attendance.',true);return;}
  const u=_hcorrUi;
  u.open=true;u.empId=empId||'';
  u.date=_hcorrIsDay(date)?date:(typeof attendanceDate!=='undefined'&&_hcorrIsDay(attendanceDate)?attendanceDate:(typeof _payTodayPkt==='function'?_payTodayPkt():''));
  u.msg='';u.reason='';u.voidReason='';u.confirm=false;
  _hcorrDrop(document.getElementById('hcorr-modal-back'));
  const back=_hcorrN('div','hrm-modal-back');back.id='hcorr-modal-back';
  back.addEventListener('click',ev=>{if(ev.target===back)hcorrClose();});
  document.body.appendChild(back);
  _hcorrLoadSelection().then(_hcorrPaint);
  _hcorrPaint();
}
function hcorrClose(){
  _hcorrUi.open=false;_hcorrUi.seq++;
  _hcorrDrop(document.getElementById('hcorr-modal-back'));
}
function _hcorrEmp(){return(typeof allEmployees!=='undefined'?allEmployees:[]).find(e=>e&&e._id===_hcorrUi.empId)||null;}

// Read, for the picked person and day: the machine's punches (RTDB, read-only here), the stored correction and the person's payslips (the server's).
async function _hcorrLoadSelection(){
  const u=_hcorrUi,seq=++u.seq;
  u.raw=null;u.rawErr='';u.row=null;u.rowUnread=false;u.slips=null;u.slipUnread=false;u.msg='';u.confirm=false;
  const emp=_hcorrEmp();
  if(!emp||!_hcorrIsDay(u.date))return;
  const k40=String(emp.k40UserId==null?'':emp.k40UserId).trim();
  if(!k40){u.rawErr=(emp.name||'This person')+' is not tracked by the clock (no K40 id): there is no attendance to correct.';return;}
  try{
    const snap=await rtdbGet(rtdbRef(rtdb,'attendance/'+u.date+'/'+k40));
    if(seq!==u.seq)return;
    u.raw=snap.exists()?(snap.val()||{}):{};
  }catch(e){if(seq!==u.seq)return;u.rawErr='The recorded punches could not be read ('+((e&&e.message)||'read failed')+'). Try again.';}
  const r=await hcorrLoad(u.date,u.date);
  if(seq!==u.seq)return;
  if(r.unread)u.rowUnread=true;else u.row=r.map[emp._id+'|'+u.date]||null;
  const sl=await hcorrFetchSlips(emp._id);
  if(seq!==u.seq)return;
  u.slipUnread=sl.unread;u.slips=sl.slips;
  // an existing correction pre-fills the form (its reason is NOT: every change needs its own)
  if(u.row&&u.row.status==='active'){
    u.type=u.row.type;
    const ops=u.row.ops||[];
    if(u.row.type==='fix_time')u.fix=[0,1].map(i=>ops[i]?{from:ops[i].from,time:ops[i].time,punchType:ops[i].punchType}:{from:'',time:'',punchType:i?'out':'in'});
    else{u.inTime=(ops.find(o=>o.punchType==='in')||{}).time||'';u.outTime=(ops.find(o=>o.punchType==='out')||{}).time||'';}
  }
}

// The form as the builders want it: {type, ops, reason}
function hcorrFormInput(u){
  u=u||_hcorrUi;
  const ops=[];
  if(u.type==='fix_time')u.fix.forEach(f=>{if(f.from||f.time)ops.push({action:'replace',from:f.from,time:f.time,punchType:f.punchType});});
  else if(u.type==='add_punch'||u.type==='day_present'){
    if(u.inTime)ops.push({action:'add',from:'',time:u.inTime,punchType:'in'});
    if(u.outTime)ops.push({action:'add',from:'',time:u.outTime,punchType:'out'});
  }
  return{type:u.type,ops,reason:u.reason};
}

function _hcorrPaint(){
  const u=_hcorrUi;
  const back=document.getElementById('hcorr-modal-back');
  if(!back||!u.open)return;
  back.textContent='';
  const box=_hcorrN('div','hrm-modal');box.setAttribute('style','max-width:640px;max-height:92vh;overflow-y:auto');box.setAttribute('role','dialog');box.setAttribute('aria-label','Correct a day');
  box.addEventListener('click',ev=>{if(ev.stopPropagation)ev.stopPropagation();});
  back.appendChild(box);
  box.appendChild(_hcorrN('h3',null,'Correct a day'));
  box.appendChild(_hcorrN('div','sub','The machine\'s punches are never changed. A correction is laid over them, kept with its reason and history, and shown with a "corrected" mark everywhere. It never pays overtime by itself.'));

  // who and when
  const pick=_hcorrN('div');pick.setAttribute('style','display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px');
  const f1=_hcorrN('div');f1.appendChild(_hcorrN('label',null,'Employee')).setAttribute('for','hcorr-emp');
  const sel=_hcorrN('select');sel.id='hcorr-emp';
  const o0=_hcorrN('option',null,'Pick a person');o0.value='';sel.appendChild(o0);
  (typeof allEmployees!=='undefined'?allEmployees:[]).filter(e=>e&&e.status!=='inactive'&&String(e.k40UserId==null?'':e.k40UserId).trim()).slice().sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''))).forEach(e=>{
    const o=_hcorrN('option',null,e.name||e._id);o.value=e._id;if(e._id===u.empId)o.setAttribute('selected','selected');sel.appendChild(o);});
  sel.value=u.empId;
  sel.addEventListener('change',()=>{u.empId=sel.value;_hcorrLoadSelection().then(_hcorrPaint);_hcorrPaint();});
  f1.appendChild(sel);pick.appendChild(f1);
  const f2=_hcorrN('div');f2.appendChild(_hcorrN('label',null,'Day')).setAttribute('for','hcorr-date');
  const dt=_hcorrN('input');dt.id='hcorr-date';dt.setAttribute('type','date');dt.value=u.date;
  if(typeof _payTodayPkt==='function')dt.setAttribute('max',_payTodayPkt());
  dt.addEventListener('change',()=>{u.date=dt.value;_hcorrLoadSelection().then(_hcorrPaint);_hcorrPaint();});
  f2.appendChild(dt);pick.appendChild(f2);
  box.appendChild(pick);

  const emp=_hcorrEmp();
  if(!emp||!_hcorrIsDay(u.date)){box.appendChild(_hcorrN('div','sub','Pick a person and a day.'));_hcorrFoot(box,null);return;}
  if(u.rawErr){const w=_hcorrN('div',null,u.rawErr);w.id='hcorr-raw-err';w.setAttribute('style','color:var(--accent-urgent);margin:8px 0');box.appendChild(w);_hcorrFoot(box,null);return;}
  if(u.raw===null||u.slips===null){box.appendChild(gvLoaderNode('Loading'));_hcorrFoot(box,null);return;}

  // the original punches, read-only
  const orig=_hcorrN('div');orig.id='hcorr-orig';orig.setAttribute('style','margin:10px 0;padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--surface-2)');
  orig.appendChild(_hcorrN('div',null,'Recorded by the machine (read-only)')).setAttribute('style','font-weight:600;margin-bottom:4px');
  const list=_hcorrSortedPunches(u.raw);
  if(!list.length)orig.appendChild(_hcorrN('div','sub','No punches on this day.'));
  list.forEach(p=>{const hidden=u.row&&u.row.status==='active'&&(u.row.ops||[]).some(o=>o.action==='replace'&&o.from===_hcorrClock(p));
    orig.appendChild(_hcorrN('div',null,_hcorrClock(p)+'  '+_hcorrType(p).toUpperCase()+(hidden?'  (hidden by the correction)':'')));});
  box.appendChild(orig);

  // the correction on this day (if any) and its history
  if(u.rowUnread){const w=_hcorrN('div',null,'The corrections of this day could not be read, so nothing can be saved now. Close this and try again.');w.id='hcorr-row-unread';w.setAttribute('style','color:var(--accent-urgent);margin:8px 0');box.appendChild(w);_hcorrFoot(box,null);return;}
  if(u.slipUnread){const w=_hcorrN('div',null,"This person's payslips could not be read, so it cannot be checked that the day is not already paid. Nothing can be saved now. Close this and try again.");w.id='hcorr-slip-unread';w.setAttribute('style','color:var(--accent-urgent);margin:8px 0');box.appendChild(w);_hcorrFoot(box,null);return;}
  const row=u.row;
  if(row){
    const cur=_hcorrN('div');cur.id='hcorr-current';cur.setAttribute('style','margin:10px 0;padding:10px;border:1px solid var(--accent-warning);border-radius:8px');
    cur.appendChild(_hcorrN('div',null,(row.status==='active'?'Correction on this day':'Voided correction on this day'))).setAttribute('style','font-weight:600');
    cur.appendChild(_hcorrN('div',null,hcorrStateWords(row)));
    cur.appendChild(_hcorrN('div','sub','Reason: '+String(row.reason||'')));
    cur.appendChild(_hcorrN('div','sub','By '+String(row.byName||row.by||'')+' on '+_hcorrFmtAt(row.at)+' (Karachi time)'));
    (Array.isArray(row.edits)?row.edits:[]).slice().reverse().forEach(e=>{
      const h=_hcorrN('div','sub','Before: '+hcorrStateWords(e)+' ('+String(e.status)+'), reason: '+String(e.reason||'')+', by '+String(e.byName||e.by||'')+' on '+_hcorrFmtAt(e.at));
      h.setAttribute('style','margin-top:4px;opacity:.85');cur.appendChild(h);});
    box.appendChild(cur);
  }

  // the payslip guard
  const g=hcorrSlipState(emp._id,u.date,u.slips);
  if(g.state!=='none'){
    const w=_hcorrN('div',null,hcorrSlipText(g));w.id='hcorr-slip-note';
    w.setAttribute('style','margin:10px 0;padding:10px;border-radius:8px;border:1px solid '+(g.state==='paid'?'var(--accent-urgent)':'var(--accent-warning)')+';font-weight:600');
    box.appendChild(w);
  }
  if(g.state==='paid'){_hcorrFoot(box,g);return;}

  // the form
  const form=_hcorrN('div');form.id='hcorr-form';
  form.appendChild(_hcorrN('div',null,row&&row.status==='active'?'Change it':'Correct it')).setAttribute('style','font-weight:600;margin:10px 0 4px');
  const ts=_hcorrN('select');ts.id='hcorr-type';
  HCORR_TYPES.forEach(t=>{const o=_hcorrN('option',null,HCORR_TYPE_LABELS[t]);o.value=t;if(t===u.type)o.setAttribute('selected','selected');ts.appendChild(o);});
  ts.value=u.type;
  ts.addEventListener('change',()=>{u.type=ts.value;u.msg='';_hcorrPaint();});
  const tl=_hcorrN('label',null,'What');tl.setAttribute('for','hcorr-type');form.appendChild(tl);form.appendChild(ts);
  const timeIn=(id,label,get,set)=>{const w=_hcorrN('div');w.setAttribute('style','margin-top:8px');const l=_hcorrN('label',null,label);l.setAttribute('for',id);w.appendChild(l);
    const i=_hcorrN('input');i.id=id;i.setAttribute('type','time');i.value=get();i.addEventListener('change',()=>{set(i.value);_hcorrPaintOt();});w.appendChild(i);return w;};
  if(u.type==='add_punch'||u.type==='day_present'){
    form.appendChild(_hcorrN('div','sub',u.type==='day_present'?'Machine down: the whole day counts present. Give the times only if you know them; with no times the day is not judged late, early or overtime.':'Give the time of each punch that is missing (24-hour).'));
    form.appendChild(timeIn('hcorr-in','IN at',()=>u.inTime,v=>{u.inTime=v;}));
    form.appendChild(timeIn('hcorr-out','OUT at',()=>u.outTime,v=>{u.outTime=v;}));
  }else if(u.type==='fix_time'){
    form.appendChild(_hcorrN('div','sub','Pick the punch that is wrong and give its right time. The recorded punch stays in the machine\'s data and is hidden here.'));
    u.fix.forEach((f,i)=>{
      const w=_hcorrN('div');w.setAttribute('style','display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;margin-top:8px');
      const a=_hcorrN('div');const al=_hcorrN('label',null,'Recorded punch');al.setAttribute('for','hcorr-fix-from-'+i);a.appendChild(al);
      const fs=_hcorrN('select');fs.id='hcorr-fix-from-'+i;const n0=_hcorrN('option',null,'(none)');n0.value='';fs.appendChild(n0);
      list.forEach(p=>{const c=_hcorrClock(p);if(!c)return;const o=_hcorrN('option',null,c+' '+_hcorrType(p).toUpperCase());o.value=c;if(c===f.from)o.setAttribute('selected','selected');fs.appendChild(o);});
      fs.value=f.from;fs.addEventListener('change',()=>{f.from=fs.value;_hcorrPaintOt();});a.appendChild(fs);w.appendChild(a);
      const b=_hcorrN('div');const bl=_hcorrN('label',null,'Right time');bl.setAttribute('for','hcorr-fix-time-'+i);b.appendChild(bl);
      const ti=_hcorrN('input');ti.id='hcorr-fix-time-'+i;ti.setAttribute('type','time');ti.value=f.time;ti.addEventListener('change',()=>{f.time=ti.value;_hcorrPaintOt();});b.appendChild(ti);w.appendChild(b);
      const c=_hcorrN('div');const cl=_hcorrN('label',null,'Is it');cl.setAttribute('for','hcorr-fix-type-'+i);c.appendChild(cl);
      const ps=_hcorrN('select');ps.id='hcorr-fix-type-'+i;['in','out'].forEach(t=>{const o=_hcorrN('option',null,t.toUpperCase());o.value=t;if(t===f.punchType)o.setAttribute('selected','selected');ps.appendChild(o);});
      ps.value=f.punchType;ps.addEventListener('change',()=>{f.punchType=ps.value;_hcorrPaintOt();});c.appendChild(ps);w.appendChild(c);
      form.appendChild(w);
    });
  }else form.appendChild(_hcorrN('div','sub','The day is an unpaid day: one absence is deducted on a working day, whatever the machine recorded. On a Sunday or a public holiday it changes nothing.'));
  const rl=_hcorrN('label',null,'Reason (required, at least '+HCORR_REASON_MIN+' characters). It is kept with the correction.');rl.setAttribute('for','hcorr-reason');rl.setAttribute('style','display:block;margin-top:10px');form.appendChild(rl);
  const ta=_hcorrN('textarea');ta.id='hcorr-reason';ta.setAttribute('rows','3');ta.setAttribute('maxlength',String(HCORR_REASON_MAX));ta.setAttribute('style','width:100%');ta.value=u.reason;
  ta.addEventListener('input',()=>{u.reason=ta.value;});form.appendChild(ta);
  const ot=_hcorrN('div');ot.id='hcorr-ot';ot.setAttribute('style','margin-top:8px;font-size:13px');form.appendChild(ot);
  if(g.state==='approved'){
    const cw=_hcorrN('label');cw.setAttribute('style','display:flex;gap:8px;align-items:flex-start;margin-top:10px');
    const cb=_hcorrN('input');cb.id='hcorr-confirm';cb.setAttribute('type','checkbox');cb.checked=!!u.confirm;cb.addEventListener('change',()=>{u.confirm=!!cb.checked;});
    cw.appendChild(cb);cw.appendChild(_hcorrN('span',null,'I understand: this day is inside an approved payslip, which keeps its old figures until it is recalculated and approved again.'));
    form.appendChild(cw);
  }
  box.appendChild(form);
  _hcorrPaintOt();

  // void
  if(row&&row.status==='active'){
    const v=_hcorrN('div');v.id='hcorr-void';v.setAttribute('style','margin-top:14px;padding-top:10px;border-top:1px solid var(--border)');
    const vl=_hcorrN('label',null,'Void this correction: the day goes back to what the machine recorded. Why? (at least '+HCORR_REASON_MIN+' characters)');vl.setAttribute('for','hcorr-void-reason');v.appendChild(vl);
    const vt=_hcorrN('textarea');vt.id='hcorr-void-reason';vt.setAttribute('rows','2');vt.setAttribute('maxlength',String(HCORR_REASON_MAX));vt.setAttribute('style','width:100%');vt.value=u.voidReason;
    vt.addEventListener('input',()=>{u.voidReason=vt.value;});v.appendChild(vt);
    const vb=_hcorrN('button','btn-outline','Void correction');vb.id='hcorr-void-btn';vb.setAttribute('type','button');
    vb.addEventListener('click',()=>{_hcorrDo('void');});v.appendChild(vb);
    box.appendChild(v);
  }
  _hcorrFoot(box,g);
}

// The overtime note under the form: only what the DAY computes, and that approval is what pays it.
function _hcorrPaintOt(){
  const u=_hcorrUi;
  const host=document.getElementById('hcorr-ot');
  if(!host)return;
  host.textContent='';
  const emp=_hcorrEmp();
  if(!emp||u.raw===null)return;
  const v=hcorrValidate(Object.assign(hcorrFormInput(u),{reason:'a placeholder reason'}));
  if(!v.ok)return;
  const x=hcorrOtImpact(emp,u.date,u.raw,v.value);
  if(x&&x.after>x.before){host.textContent='This correction makes the day compute '+(x.after-x.before)+' more minutes of overtime ('+x.after+' in all). Nothing is paid for it: overtime is paid only after an approver approves it (Policy Engine, "Overtime to approve").';}
  else if(x&&x.after<x.before)host.textContent='This correction makes the day compute '+(x.before-x.after)+' fewer minutes of overtime.';
}

function _hcorrFoot(box,g){
  const u=_hcorrUi;
  const foot=_hcorrN('div');foot.setAttribute('style','display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:14px');
  const msg=_hcorrN('div',null,u.msg||'');msg.id='hcorr-msg';msg.setAttribute('role','status');msg.setAttribute('style','flex:1;min-width:120px;font-size:13px;color:'+(u.msgErr?'var(--accent-urgent)':'var(--accent-success)'));
  foot.appendChild(msg);
  const close=_hcorrN('button','btn-outline','Close');close.id='hcorr-close-btn';close.setAttribute('type','button');close.addEventListener('click',hcorrClose);foot.appendChild(close);
  if(g&&g.state!=='paid'&&_hcorrEmp()&&u.raw!==null){
    const save=_hcorrN('button','btn-primary',u.row&&u.row.status==='active'?'Save change':'Save correction');save.id='hcorr-save-btn';save.setAttribute('type','button');save.setAttribute('style','width:auto;margin-top:0;padding:10px 18px');
    if(u.busy)save.setAttribute('disabled','disabled');
    save.addEventListener('click',()=>{_hcorrDo('save');});foot.appendChild(save);
  }
  box.appendChild(foot);
}

async function _hcorrDo(mode){
  const u=_hcorrUi;
  if(u.busy)return;
  u.busy=true;u.msg='Saving…';u.msgErr=false;_hcorrPaint();
  const r=await hcorrSave(u.empId,u.date,hcorrFormInput(u),{mode,voidReason:u.voidReason,confirmApproved:u.confirm,expectedEdits:u.row?(Array.isArray(u.row.edits)?u.row.edits.length:0):-1});
  u.busy=false;
  if(r.ok){
    if(typeof showToast==='function')showToast(r.message);
    u.reason='';u.voidReason='';u.confirm=false;
    await _hcorrLoadSelection();
    u.msg=r.message;u.msgErr=false;
  }else{
    u.msg=r.message||'Not saved.';u.msgErr=true;
    if(r.needsConfirm&&typeof showToast==='function')showToast('Tick the box to confirm, then save again.',true);
  }
  _hcorrPaint();
}

if(typeof window!=='undefined'){window.hcorrOpen=hcorrOpen;window.hcorrClose=hcorrClose;}

if(typeof module!=='undefined'&&module.exports){
  module.exports={HCORR_USERS,HCORR_TYPES,HCORR_TYPE_LABELS,HCORR_DAY_STATUS_OF,HCORR_REASON_MIN,HCORR_REASON_MAX,HCORR_OPS_MAX,HCORR_EDITS_MAX,
    hcorrCan,hcorrId,hcorrValidate,hcorrBuild,hcorrVoidBuild,hcorrMerge,hcorrApplyDay,hcorrMap,hcorrRow,hcorrLoad,hcorrChipHTML,hcorrDayView,hcorrEnsureDay,hcorrDayForget,hcorrDayLoaded,hcorrEmpDay,hcorrEmpRange,
    hcorrSlipState,hcorrSlipText,hcorrFetchSlips,hcorrOtImpact,hcorrSave,hcorrRefreshViews,hcorrHeadButtonHTML,hcorrStateWords,hcorrFormInput,hcorrOpen,hcorrClose};
}
