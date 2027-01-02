/* Groovy Operations — hrm-exit.js (Employee exit, Dec 2026)
   The plan: /mnt/project-files/hrm/hrm-build-plans-1.md section B (owner sign-off: Ammar, 16 Dec 2026: "Create it", then "do not stop, get everything sorted one after the other").
   Design references only (GPL, never copied): frappe/hrms employee_separation and full_and_final_statement (a clearance activity list; payable and receivable rows with a net).
   Plain classic script, NO import/export. Every top-level name is `hexit` / `HEXIT_` / `_hexit`. Node-requireable (the tests load it directly).
   Loaded right AFTER js/hrm-leave.js. js/hrm.js, js/payroll-individual.js and js/shared.js call everything here behind `typeof`, so without this file nothing changes.

   THE WHOLE FEATURE IS BEHIND A POLICY SWITCH: hrm_policies/main.exitActive (default OFF). While it is OFF no exit can be started or changed, nothing is read from
   `employee_exits`, no payroll path asks about exits, and payroll, payslips and attendance are byte-identical to before.

   NO NUMBER IN THIS FILE IS A LEGAL ENTITLEMENT. The notice period is a policy key (exitNoticeDays, whole days, 0 = "not set"). There is NO leave encashment on exit (owner, 20 Dec: unused leave is never paid out). Gratuity is paid ONLY from the policy table gratuityRule (empty = no gratuity); the app asserts no statutory figure and says
   "confirm with the accountant" wherever it shows one.

   DATA. employee_exits/{employeeId}: ONE document per person (the id IS the employee id, so there can never be two open exits for one person).
     employeeId, employeeName, employeeUsername
     type              resignation | termination | end_of_contract | other
     noticeGivenDate   the Karachi day notice was given (YYYY-MM-DD)
     lastWorkingDay    the Karachi day the person works until (>= noticeGivenDate)
     reason            why (5 to 300 characters, mandatory)
     noticeNote        why the notice is shorter than the policy's notice days (10 to 300 characters; required only when exitNoticeDays > 0 and the notice is shorter)
     status            draft -> notice -> clearance -> settled -> closed ; void from any of them (with a reason, never a delete) ; void -> draft (reopen)
     checklist         six items, always in this order: loans, advances, store, idcard, keys, other. Each {key,label,done,by,byName,at,note}: ticked by a NAMED user with a timestamp.
     settlement        {} until the final settlement is prepared (phase 2)
     voidReason        10 to 300 characters when status is void, else ''
     createdBy, createdByName, createdAt, updatedAt, rev
     audit             append-only [{at,by,byName,action,note}], at most 80 rows: every change pushes one row and none is ever rewritten or removed.
   PHASE 2: settlement is the final settlement SNAPSHOT (the lines are copied in and never recomputed): state prepared -> approved. clearance -> settled needs an approved
     settlement and all six checklist items ticked. See hexitSettle and the "final settlement" section below.
   The employee's own `status` is NOT changed by starting or progressing an exit: the person stays `active` (so every existing filter and payroll path behaves as before)
   until a deliberate "Close exit" action (phase 3), which is never automatic.
   Who: afnan, ammar, mustafa (HEXIT_USERS = HLEAVE_USERS = firestore.rules isHrmExcuser(), by EMAIL; held equal by tests/hrm-exit.test.js). */

const HEXIT_USERS=['afnan','ammar','mustafa'];
const HEXIT_TYPES=['resignation','termination','end_of_contract','other'];
const HEXIT_TYPE_LABEL={resignation:'Resignation',termination:'Termination',end_of_contract:'End of contract',other:'Other'};
const HEXIT_STATUSES=['draft','notice','clearance','settled','closed','void'];
const HEXIT_STATUS_LABEL={draft:'Draft',notice:'Notice period',clearance:'Clearance',settled:'Settled',closed:'Closed',void:'Void'};
/* the moves: the SAME table is in firestore.rules (hexitMoveOk). Phase 3 adds settled -> closed and closed -> void. */
const HEXIT_NEXT={draft:['notice','void'],notice:['clearance','void'],clearance:['settled','void'],settled:['closed','void'],closed:['void'],void:['draft']};
const HEXIT_CHECK=[
  {key:'loans',label:'Loans cleared'},
  {key:'advances',label:'Advances cleared'},
  {key:'store',label:'Store items returned'},
  {key:'idcard',label:'ID card returned'},
  {key:'keys',label:'Keys / locker returned'},
  {key:'other',label:'Other (write what in the note)'}
];
const HEXIT_PIECE_MAX=10000000,HEXIT_REASON_MIN=5,HEXIT_REASON_MAX=300,HEXIT_NOTE_MIN=10,HEXIT_NOTE_MAX=300,HEXIT_ITEM_NOTE_MAX=200,HEXIT_AUDIT_MAX=80;
const HEXIT_POLICY_KEYS=['exitActive','exitNoticeDays','gratuityRule'];

function hexitCan(u){return HEXIT_USERS.indexOf(String(u==null?'':u))>=0||typeof gvUserHasRole==='function'&&gvUserHasRole(u,'own','opm','hra');}
function hexitCanManage(){return typeof session!=='undefined'&&!!session&&(hexitCan(session.u)||(typeof isQaSession==='function'&&isQaSession()));}   // QA harness: view only, its writes are refused (17 Dec 2026)
function hexitTypeLabel(t){return HEXIT_TYPE_LABEL[t]||String(t||'');}
function hexitStatusLabel(s){return HEXIT_STATUS_LABEL[s]||String(s||'');}

/* ───────────── days (Karachi calendar days as plain YYYY-MM-DD text; no device clock, no time zone maths) ───────────── */
function _hexitIsDay(s){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const d=new Date(Date.UTC(+s.slice(0,4),+s.slice(5,7)-1,+s.slice(8,10)));
  return d.getUTCFullYear()===+s.slice(0,4)&&d.getUTCMonth()===+s.slice(5,7)-1&&d.getUTCDate()===+s.slice(8,10);
}
function _hexitNum(s){return Date.UTC(+s.slice(0,4),+s.slice(5,7)-1,+s.slice(8,10))/86400000;}
function _hexitKey(n){return new Date(n*86400000).toISOString().slice(0,10);}
function _hexitAdd(s,n){return _hexitKey(_hexitNum(s)+n);}
function _hexitToday(){return typeof _payTodayPkt==='function'?_payTodayPkt():_hexitKey(Math.floor((Date.now()+5*3600000)/86400000));}
function _hexitEsc(s){return typeof _hrmEsc==='function'?_hrmEsc(s):String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function _hexitClean(s){return typeof s==='string'?s.replace(/\s+/g,' ').trim():'';}

/* ───────────── the policy ─────────────
   hexitPolicy(hrm_policies/main) -> {active, noticeDays, invalid}. noticeDays is a whole number 0..365; blank, 0 or a bad value is 0 = "not set" (a bad one is named in `invalid`). */
function hexitPolicy(p){
  p=p&&typeof p==='object'?p:{};
  const invalid=[];
  let noticeDays=0;
  const raw=p.exitNoticeDays;
  if(raw!==undefined&&raw!==null&&raw!==''){
    const n=Number(raw);
    if(isFinite(n)&&Math.floor(n)===n&&n>=0&&n<=365)noticeDays=n;else invalid.push('exitNoticeDays');
  }
  const g=hexitGratuityRule(p.gratuityRule);
  if(g.invalid)invalid.push('gratuityRule');
  return{active:p.exitActive===true,noticeDays,invalid,gratuity:g.rows};
}
/* The gratuity policy TABLE: an array of {minYears, daysPerYear}. Empty or missing = NO gratuity (the default). A row says: a person with at least minYears COMPLETED years of
   service gets daysPerYear days of pay for each completed year. The row with the highest minYears the person reaches applies. No figure is built in: the owner and the
   accountant fill the table. A table with ANY bad row is not used at all (rows [], invalid true) so a typo can never pay a wrong figure. */
function hexitGratuityRule(v){
  if(v===undefined||v===null||v==='')return{rows:[],invalid:false};
  if(!Array.isArray(v)||v.length>10)return{rows:[],invalid:true};
  const rows=[],seen={};
  for(let i=0;i<v.length;i++){
    const r=v[i];
    if(!r||typeof r!=='object')return{rows:[],invalid:true};
    const my=Number(r.minYears),dp=Number(r.daysPerYear);
    if(typeof r.minYears==='boolean'||typeof r.daysPerYear==='boolean'||r.minYears===''||r.daysPerYear===''||r.minYears===null||r.daysPerYear===null)return{rows:[],invalid:true};
    if(!isFinite(my)||Math.floor(my)!==my||my<0||my>60||!isFinite(dp)||dp<=0||dp>365||seen[my])return{rows:[],invalid:true};
    seen[my]=true;rows.push({minYears:my,daysPerYear:dp});
  }
  rows.sort((a,b)=>a.minYears-b.minYears);
  return{rows,invalid:false};
}
// "5,30" per line <-> rows (the editor on the Exits page)
function hexitGratuityText(rows){return(Array.isArray(rows)?rows:[]).map(r=>r.minYears+','+r.daysPerYear).join('\n');}
function hexitGratuityParse(text){
  const lines=String(text==null?'':text).split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const rows=[];
  for(const ln of lines){
    const m=/^(\d+)\s*[,;\s]\s*(\d+(?:\.\d+)?)$/.exec(ln);
    if(!m)return{ok:false,error:'Line "'+ln.slice(0,40)+'" is not "years,days" (for example 5,30).'};
    rows.push({minYears:Number(m[1]),daysPerYear:Number(m[2])});
  }
  const g=hexitGratuityRule(rows);
  if(g.invalid)return{ok:false,error:'The table is not valid: whole years 0 to 60, days above 0 and at most 365, no repeated years, at most 10 rows.'};
  return{ok:true,rows:g.rows};
}
function _hexitPolicyNow(){return hexitPolicy(typeof hrmPolicies!=='undefined'?hrmPolicies:null);}
function hexitActiveNow(){return _hexitPolicyNow().active;}

/* ───────────── the document: validate and build ───────────── */
function hexitChecklistNew(){return HEXIT_CHECK.map(c=>({key:c.key,label:c.label,done:false,by:'',byName:'',at:0,note:''}));}
function _hexitLive(r){return!!r&&r.status!=='void';}

/* hexitValidate(input, ctx): input = {type, noticeGivenDate, lastWorkingDay, reason, noticeNote}; ctx = {emp, policy (hexitPolicy), today, existing (the person's exit doc or null)}.
   Strict: every problem is listed. Returns {ok, errors, value}. */
function hexitValidate(input,ctx){
  const errors=[];
  const o=input&&typeof input==='object'?input:{};
  ctx=ctx||{};
  const pol=ctx.policy||hexitPolicy({});
  const emp=ctx.emp;
  if(!emp||!(emp._id||emp.id))errors.push('Pick a person.');
  if(!pol.active)errors.push('Employee exit is switched off. An owner turns it on in Policy Engine (Employee Exit Active).');
  if(emp&&emp.status==='inactive')errors.push((emp.name||'This person')+' is already inactive.');
  if(ctx.existing&&_hexitLive(ctx.existing))errors.push((emp&&emp.name||'This person')+' already has an exit ('+hexitStatusLabel(ctx.existing.status)+'). Open it instead of starting another.');
  if(HEXIT_TYPES.indexOf(o.type)<0)errors.push('Pick the type of exit.');
  const reason=_hexitClean(o.reason);
  if(reason.length<HEXIT_REASON_MIN)errors.push('Write the reason (at least '+HEXIT_REASON_MIN+' characters).');
  else if(reason.length>HEXIT_REASON_MAX)errors.push('The reason can be at most '+HEXIT_REASON_MAX+' characters.');
  const today=ctx.today||_hexitToday();
  let noticeShort=false;
  if(!_hexitIsDay(o.noticeGivenDate))errors.push('Pick the day notice was given.');
  else if(o.noticeGivenDate>today)errors.push('The notice day cannot be in the future (today is '+today+').');
  if(!_hexitIsDay(o.lastWorkingDay))errors.push('Pick the last working day.');
  else if(_hexitIsDay(o.noticeGivenDate)&&o.lastWorkingDay<o.noticeGivenDate)errors.push('The last working day cannot be before the day notice was given.');
  else if(o.lastWorkingDay>_hexitAdd(today,366))errors.push('The last working day is more than a year ahead.');
  if(emp&&_hexitIsDay(emp.joinDate)&&_hexitIsDay(o.lastWorkingDay)&&o.lastWorkingDay<emp.joinDate)errors.push('The last working day is before the join date ('+emp.joinDate+').');
  const noticeNote=_hexitClean(o.noticeNote);
  if(_hexitIsDay(o.noticeGivenDate)&&_hexitIsDay(o.lastWorkingDay)&&pol.noticeDays>0){
    const given=_hexitNum(o.lastWorkingDay)-_hexitNum(o.noticeGivenDate);
    if(given<pol.noticeDays){
      noticeShort=true;
      if(noticeNote.length<HEXIT_NOTE_MIN)errors.push('Notice is '+given+' day(s) but the policy is '+pol.noticeDays+'. Say why it is shorter and who agreed (at least '+HEXIT_NOTE_MIN+' characters).');
    }
  }
  if(noticeNote.length>HEXIT_NOTE_MAX)errors.push('The notice note can be at most '+HEXIT_NOTE_MAX+' characters.');
  return{ok:errors.length===0,errors,value:{type:o.type,noticeGivenDate:o.noticeGivenDate,lastWorkingDay:o.lastWorkingDay,reason,noticeNote,noticeShort}};
}

function _hexitAuditRow(action,note,by,byName,at){
  return{at:Number(at)||0,by:String(by),byName:String(byName||'').slice(0,60),action:String(action).slice(0,40),note:String(note||'').slice(0,HEXIT_NOTE_MAX)};
}
function _hexitPushAudit(prev,row){
  const old=Array.isArray(prev.audit)?prev.audit:[];
  if(old.length>=HEXIT_AUDIT_MAX)return null;
  return old.concat([row]);
}

/* The document for a NEW exit. Returns {data} or {error,errors}. `by` = the signed-in username. */
function hexitBuild(emp,input,by,byName,at,ctx){
  ctx=Object.assign({},ctx||{},{emp});
  if(!hexitCan(by))return{error:'Only Afnan, Ammar and Mustafa can start an exit.'};
  const v=hexitValidate(input,ctx);
  if(!v.ok)return{error:v.errors[0],errors:v.errors};
  const x=v.value,t=Number(at)||0;
  const data={employeeId:emp._id||emp.id,employeeName:String(emp.name||'').slice(0,80),employeeUsername:String(emp.username||'').slice(0,64),
    type:x.type,noticeGivenDate:x.noticeGivenDate,lastWorkingDay:x.lastWorkingDay,reason:x.reason,noticeNote:x.noticeNote,
    status:'draft',checklist:hexitChecklistNew(),settlement:{},voidReason:'',
    createdBy:String(by),createdByName:String(byName||'').slice(0,60),createdAt:t,updatedAt:t,rev:1,
    audit:[_hexitAuditRow('created',x.reason,by,byName,t)]};
  return{data};
}

function _hexitStamp(prev,patch,row,t){
  const audit=_hexitPushAudit(prev,row);
  if(!audit)return null;
  const data=Object.assign({},prev,patch,{updatedAt:Number(t)||0,rev:(Number(prev.rev)||1)+1,audit});
  delete data._id;
  return data;
}

/* Change the details (type, days, reason, notice note). Only while the exit is a draft or in its notice period. */
function hexitEditBuild(prev,input,by,byName,at,ctx){
  ctx=ctx||{};
  if(!prev||typeof prev!=='object'||HEXIT_STATUSES.indexOf(prev.status)<0)return{error:'There is nothing to edit.'};
  if(!hexitCan(by))return{error:'Only Afnan, Ammar and Mustafa can change an exit.'};
  if(prev.status!=='draft'&&prev.status!=='notice')return{error:'The details can only be changed while the exit is a draft or in its notice period (this one is '+hexitStatusLabel(prev.status)+').'};
  const v=hexitValidate(input,Object.assign({},ctx,{existing:null,emp:Object.assign({},ctx.emp||{},{status:'active',_id:prev.employeeId,name:prev.employeeName})}));
  if(!v.ok)return{error:v.errors[0],errors:v.errors};
  const x=v.value;
  const data=_hexitStamp(prev,{type:x.type,noticeGivenDate:x.noticeGivenDate,lastWorkingDay:x.lastWorkingDay,reason:x.reason,noticeNote:x.noticeNote},
    _hexitAuditRow('edited','Last working day '+x.lastWorkingDay+'; '+hexitTypeLabel(x.type),by,byName,at),at);
  if(!data)return{error:'This exit has been changed too many times ('+HEXIT_AUDIT_MAX+' history rows). Ask an owner.'};
  return{data};
}

/* A move between statuses. note: required (10+ characters) for a void; optional otherwise. */
function hexitStatusBuild(prev,to,note,by,byName,at,ctx){
  ctx=ctx||{};
  if(!prev||typeof prev!=='object'||HEXIT_STATUSES.indexOf(prev.status)<0)return{error:'There is nothing to move.'};
  if(!hexitCan(by))return{error:'Only Afnan, Ammar and Mustafa can change an exit.'};
  if(HEXIT_STATUSES.indexOf(to)<0)return{error:'Unknown status.'};
  const pol=ctx.policy||hexitPolicy({});
  if(!pol.active)return{error:'Employee exit is switched off. An owner turns it on in Policy Engine (Employee Exit Active).'};
  if(to==='closed')return{error:'An exit is closed with the Close exit action (it also makes the person inactive).'};
  if((HEXIT_NEXT[prev.status]||[]).indexOf(to)<0)return{error:'An exit that is '+hexitStatusLabel(prev.status)+' cannot move to '+hexitStatusLabel(to)+'.'};
  const n=_hexitClean(note);
  if(n.length>HEXIT_NOTE_MAX)return{error:'The note can be at most '+HEXIT_NOTE_MAX+' characters.'};
  if(to==='void'&&n.length<HEXIT_NOTE_MIN)return{error:'Write why this exit is void (at least '+HEXIT_NOTE_MIN+' characters): it is kept as the record.'};
  if(to==='settled'){
    if(!prev.settlement||prev.settlement.state!=='approved')return{error:'The final settlement must be prepared and approved before the exit is settled.'};
    if(!hexitChecklistDone(prev))return{error:'Every checklist item must be ticked before the exit is settled.'};
    if(n.length<HEXIT_REASON_MIN)return{error:'Write how and when the settlement was paid or recovered (at least '+HEXIT_REASON_MIN+' characters).'};
  }
  const patch={status:to};
  if(to==='void')patch.voidReason=n;
  if(prev.status==='void'&&to==='draft'){
    // a reopen starts clean: a new checklist, no settlement; the history stays
    if(ctx.emp&&ctx.emp.status==='inactive')return{error:(ctx.emp.name||'This person')+' is inactive. Make them active again first, then reopen the exit.'};
    patch.voidReason='';patch.checklist=hexitChecklistNew();patch.settlement={};
  }
  const data=_hexitStamp(prev,patch,_hexitAuditRow('status:'+to,n,by,byName,at),at);
  if(!data)return{error:'This exit has been changed too many times ('+HEXIT_AUDIT_MAX+' history rows). Ask an owner.'};
  return{data};
}

/* Tick or untick one checklist item. Ticking records WHO and WHEN (the signed-in person, never typed). While the person still owes a loan or an advance (read from the
   employee record), that item needs a note saying how it is cleared (for example "recovered from the final settlement"). */
function hexitTickBuild(prev,key,done,note,by,byName,at,ctx){
  ctx=ctx||{};
  if(!prev||typeof prev!=='object'||HEXIT_STATUSES.indexOf(prev.status)<0)return{error:'There is nothing to tick.'};
  if(!hexitCan(by))return{error:'Only Afnan, Ammar and Mustafa can clear an exit.'};
  const pol=ctx.policy||hexitPolicy({});
  if(!pol.active)return{error:'Employee exit is switched off. An owner turns it on in Policy Engine (Employee Exit Active).'};
  if(prev.status!=='notice'&&prev.status!=='clearance')return{error:'The checklist can be changed while the exit is in its notice period or clearance (this one is '+hexitStatusLabel(prev.status)+').'};
  const list=Array.isArray(prev.checklist)?prev.checklist:[];
  const i=list.findIndex(x=>x&&x.key===key);
  if(i<0)return{error:'Unknown checklist item.'};
  const n=_hexitClean(note);
  if(n.length>HEXIT_ITEM_NOTE_MAX)return{error:'The note can be at most '+HEXIT_ITEM_NOTE_MAX+' characters.'};
  if(done===true){
    const owes=key==='loans'?Math.round(Number(ctx.emp&&ctx.emp.loanBalance)||0):key==='advances'?Math.round(Number(ctx.emp&&ctx.emp.advanceBalance)||0):0;
    if(owes>0&&n.length<HEXIT_REASON_MIN)return{error:(key==='loans'?'A loan balance of ':'An advance balance of ')+owes+' is still on the employee record. Write in the note how it is cleared (at least '+HEXIT_REASON_MIN+' characters).'};
    if(key==='other'&&n.length<HEXIT_REASON_MIN)return{error:'Write what "Other" was in the note (at least '+HEXIT_REASON_MIN+' characters).'};
  }
  const item=done===true
    ?{key:list[i].key,label:list[i].label,done:true,by:String(by),byName:String(byName||'').slice(0,60),at:Number(at)||0,note:n}
    :{key:list[i].key,label:list[i].label,done:false,by:'',byName:'',at:0,note:''};
  const nl=list.slice();nl[i]=item;
  const data=_hexitStamp(prev,{checklist:nl},_hexitAuditRow((done===true?'tick:':'untick:')+key,n,by,byName,at),at);
  if(!data)return{error:'This exit has been changed too many times ('+HEXIT_AUDIT_MAX+' history rows). Ask an owner.'};
  return{data};
}
function hexitChecklistDone(prev){
  const l=prev&&Array.isArray(prev.checklist)?prev.checklist:[];
  return l.length===HEXIT_CHECK.length&&l.every(x=>x&&x.done===true);
}

/* ───────────── reading and saving (Firestore) ───────────── */
const _hexitStore={};                                         // every exit read this session: id -> row
function hexitRows(){return Object.keys(_hexitStore).map(k=>_hexitStore[k]);}
function hexitRowOf(empId){return _hexitStore[empId]||null;}

/* ALL exits (there are few), from the server. Never throws: {rows, unread}. A failed read, or an answer from the device copy, is `unread`. */
async function hexitLoadAll(){
  try{
    if(typeof getDocs!=='function'||typeof collection!=='function')return{rows:[],unread:true};
    const snap=await getDocs(collection(db,'employee_exits'));
    if(snap.metadata&&snap.metadata.fromCache)return{rows:[],unread:true};
    Object.keys(_hexitStore).forEach(k=>{delete _hexitStore[k];});
    const rows=snap.docs.map(d=>Object.assign({_id:d.id},d.data()));
    rows.forEach(r=>{_hexitStore[r._id]=r;});
    return{rows,unread:false};
  }catch(e){return{rows:[],unread:true};}
}
// One person's exit (or null), from the SERVER. {row, unread}
async function hexitLoadOne(empId){
  try{
    if(typeof getDoc!=='function'||typeof doc!=='function')return{row:null,unread:true};
    const s=await getDoc(doc(db,'employee_exits',empId));
    if(s.metadata&&s.metadata.fromCache)return{row:null,unread:true};
    if(!s.exists()){delete _hexitStore[empId];return{row:null,unread:false};}
    const row=Object.assign({_id:empId},s.data());
    _hexitStore[empId]=row;
    return{row,unread:false};
  }catch(e){return{row:null,unread:true};}
}

function _hexitEmpById(id){return(typeof allEmployees!=='undefined'?allEmployees:[]).find(e=>e&&(e._id===id||e.id===id))||null;}
const _hexitBusy={};
function _hexitNo(code,message,extra){return Object.assign({ok:false,code,message},extra||{});}
function _hexitRefused(e){
  const m=String((e&&e.message)||e||'');
  return/permission|insufficient/i.test(m)?_hexitNo('refused','Could not save. You do not have permission for this change. Tell Ammar or Afnan.'):_hexitNo('failed','Not saved: '+(m||'try again'));
}
function _hexitApprovers(except){return HEXIT_USERS.filter(u=>u!==except);}
async function _hexitAfter(logTitle,words,notifyTitle,notifyMsg,relatedId,priority){
  try{if(typeof logActivity==='function')await logActivity(logTitle,words);}catch(e){}
  try{if(typeof _hrmNotify==='function'&&typeof session!=='undefined'&&session)for(const u of _hexitApprovers(session.u))await _hrmNotify({type:'exit',title:notifyTitle,message:notifyMsg,forUser:u,relatedTo:'exit:'+relatedId,priority:priority||'normal',actionRequired:false,actionUrl:'hrm-exits'});}catch(e){}
}

/* Start an exit for a person. Returns {ok, code, message, id, data}; never throws. Reads this person's exit from the server first, writes ONE document, tells the others. */
async function hexitStart(empId,input){
  try{await hrmEnsureServerClock();
    if(!hexitCanManage())return _hexitNo('forbidden','Only Afnan, Ammar and Mustafa can start an exit.');
    const emp=_hexitEmpById(empId);
    if(!emp)return _hexitNo('missing','Pick a person.');
    if(_hexitBusy['new|'+empId])return _hexitNo('busy','An exit for this person is already being saved.');
    _hexitBusy['new|'+empId]=true;
    try{
      const cur=await hexitLoadOne(empId);
      if(cur.unread)return _hexitNo('unread',"Could not read this person's exit from the server, so it cannot be checked that there is none yet. Nothing was saved. Try again when the connection is back.");
      if(cur.row&&cur.row.status==='void')return _hexitNo('void-exists','This person has a void exit. Open it and use "Reopen" instead of starting another.');
      const b=hexitBuild(emp,input,session.u,session.name,hrmServerNow(),{policy:_hexitPolicyNow(),today:_hexitToday(),existing:cur.row});
      if(b.error)return _hexitNo('invalid',b.error,{errors:b.errors});
      await setDoc(doc(db,'employee_exits',empId),b.data);
      _hexitStore[empId]=Object.assign({_id:empId},b.data);
      const words=emp.name+' ('+hexitTypeLabel(b.data.type)+', last working day '+b.data.lastWorkingDay+')';
      await _hexitAfter('Exit started',words+' ('+b.data.reason.slice(0,100)+')','Employee exit started',session.name+' started an exit for '+words+'.',empId,'normal');
      return{ok:true,code:'ok',message:'Exit saved as a draft.',id:empId,data:b.data};
    }finally{delete _hexitBusy['new|'+empId];}
  }catch(e){return _hexitRefused(e);}
}

/* Change one exit with a builder: build(prev,ctx) -> {data}|{error}. The exit is read from the SERVER; ONE transaction re-reads it and refuses if someone changed it
   meanwhile (rev). `what` = {title, words(prev,data)} for the activity row and the notification. Returns {ok, code, message}; never throws. */
async function _hexitMutate(id,build,what,opts){
  opts=opts||{};
  try{await hrmEnsureServerClock();
    if(!hexitCanManage())return _hexitNo('forbidden','Only Afnan, Ammar and Mustafa can change an exit.');
    if(_hexitBusy[id])return _hexitNo('busy','This exit is already being saved.');
    _hexitBusy[id]=true;
    try{
      const cur=await hexitLoadOne(id);
      if(cur.unread)return _hexitNo('unread','Could not read the exit from the server. Nothing was changed. Try again when the connection is back.');
      const prev=cur.row;
      if(!prev)return _hexitNo('missing','That exit no longer exists.');
      if(opts.expectedRev!==undefined&&opts.expectedRev!==null&&prev.rev!==opts.expectedRev)return _hexitNo('stale','This exit was changed by someone else. The list has been refreshed: look again.');
      const emp=_hexitEmpById(prev.employeeId);
      const ctx={emp,policy:_hexitPolicyNow(),today:_hexitToday(),store:hexitRows()};
      if(typeof opts.enrich==='function'){const g=await opts.enrich(prev,ctx);if(g&&g.ok===false)return g;}
      const pre=build(prev,ctx);
      if(pre.error)return _hexitNo('invalid',pre.error);
      if(typeof opts.before==='function'){const g=await opts.before(prev,pre,ctx);if(g&&g.ok===false)return g;}
      let built=null;
      await runTransaction(hdb,async tx=>{
        const ref=doc(db,'employee_exits',id);
        const sn=await tx.get(ref);
        if(!sn.exists())throw Object.assign(new Error('That exit no longer exists.'),{hexitCode:'missing'});
        const p=Object.assign({_id:id},sn.data());
        if(p.rev!==prev.rev||p.status!==prev.status)throw Object.assign(new Error('This exit was changed by someone else while you were saving. Look again.'),{hexitCode:'stale'});
        const b=build(p,ctx);
        if(b.error)throw Object.assign(new Error(b.error),{hexitCode:'invalid'});
        tx.set(ref,b.data);
        if(typeof opts.alsoInTx==='function')await opts.alsoInTx(tx,p,b,ctx);
        built=b;
      });
      _hexitStore[id]=Object.assign({_id:id},built.data);
      const w=what.words(prev,built.data);
      await _hexitAfter(what.title,w,what.notifyTitle||what.title,session.name+': '+w+'.',id,what.priority);
      return{ok:true,code:'ok',message:what.done||'Saved.',id,data:built.data};
    }finally{delete _hexitBusy[id];}
  }catch(e){
    if(e&&e.hexitCode)return _hexitNo(e.hexitCode,e.message);
    return _hexitRefused(e);
  }
}
function hexitEdit(id,input,opts){
  return _hexitMutate(id,(p,c)=>hexitEditBuild(p,input,session.u,session.name,hrmServerNow(),c),
    {title:'Exit edited',words:(p,d)=>p.employeeName+', last working day '+d.lastWorkingDay,done:'Details saved.'},opts);
}
function hexitMove(id,to,note,opts){
  return _hexitMutate(id,(p,c)=>hexitStatusBuild(p,to,note,session.u,session.name,hrmServerNow(),c),
    {title:'Exit '+to,words:(p)=>p.employeeName+' moved to '+hexitStatusLabel(to),notifyTitle:'Exit '+hexitStatusLabel(to).toLowerCase(),priority:to==='void'?'high':'normal',done:'Exit moved to '+hexitStatusLabel(to)+'.'},opts);
}
function hexitTick(id,key,done,note,opts){
  return _hexitMutate(id,(p,c)=>hexitTickBuild(p,key,done,note,session.u,session.name,hrmServerNow(),c),
    {title:'Exit checklist',words:(p)=>p.employeeName+': '+key+(done?' cleared':' un-ticked'),done:done?'Ticked.':'Un-ticked.'},opts);
}

/* ───────────── the page ─────────────
   Built with createElement + textContent only: no staff-controlled text is ever put in a page as markup. */
const _hexitUi={tab:'open',rows:null,unread:false,loading:false,busy:false,msg:'',msgErr:false,open:'',seq:0,leaver:'',
  form:{empId:'',type:'resignation',noticeGivenDate:'',lastWorkingDay:'',reason:'',noticeNote:''},
  edit:{id:'',type:'resignation',noticeGivenDate:'',lastWorkingDay:'',reason:'',noticeNote:''},
  box:{id:'',action:'',note:''},tick:{id:'',key:'',note:''}};

function _hexitN(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=String(text);return n;}
function _hexitFmtAt(ms){
  if(!ms)return'';
  const d=new Date(Number(ms)+5*3600000);   // Karachi clock, never the device's
  const p=n=>String(n).padStart(2,'0');
  return d.getUTCFullYear()+'-'+p(d.getUTCMonth()+1)+'-'+p(d.getUTCDate())+' '+p(d.getUTCHours())+':'+p(d.getUTCMinutes());
}
function _hexitMoney(v){return typeof _hrmFmtPKR==='function'?_hrmFmtPKR(v):'PKR '+(Number(v)||0).toLocaleString('en-PK');}

function renderExitsPage(){
  if(!hexitCanManage())return'<div class="empty">Employee exit is restricted to Afnan, Ammar and Mustafa.</div>';
  return'<div id="hexit-root"></div>';
}
async function hexitAfterRender(){
  if(!hexitCanManage())return;
  const u=_hexitUi;
  if(!u.form.noticeGivenDate){u.form.noticeGivenDate=_hexitToday();u.form.lastWorkingDay=_hexitToday();}
  _hexitPaint();
  await hexitReload();
}
async function hexitReload(){
  const u=_hexitUi,seq=++u.seq;
  if(!hexitActiveNow()){u.rows=[];u.unread=false;u.loading=false;_hexitPaint();return;}
  u.loading=true;_hexitPaint();
  const r=await hexitLoadAll();
  if(seq!==u.seq)return;
  u.loading=false;u.unread=r.unread;u.rows=r.unread?null:r.rows;
  _hexitPaint();
}

function _hexitBanner(text,color){
  const b=_hexitN('div','card',text);
  b.style.cssText='padding:12px;margin-bottom:12px;border-left:3px solid var('+(color||'--accent-warning')+')';
  return b;
}
function _hexitField(label,input){
  const w=_hexitN('label');w.style.cssText='display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--muted);min-width:150px;flex:1';
  w.appendChild(_hexitN('span',null,label));w.appendChild(input);return w;
}
function _hexitInput(type,value,onInput,attrs){
  const i=_hexitN('input');i.type=type;i.value=value||'';
  i.style.cssText='padding:6px;border:1px solid var(--border);border-radius:6px;font-size:14px;color:var(--text)';
  Object.keys(attrs||{}).forEach(k=>i.setAttribute(k,attrs[k]));
  i.addEventListener('input',()=>onInput(i.value));i.addEventListener('change',()=>onInput(i.value));
  return i;
}
function _hexitSelect(options,value,onChange){
  const s=_hexitN('select');s.style.cssText='padding:6px;border:1px solid var(--border);border-radius:6px;font-size:14px;color:var(--text)';
  options.forEach(o=>{const op=_hexitN('option',null,o[1]);op.value=o[0];if(o[0]===value)op.selected=true;s.appendChild(op);});
  s.addEventListener('change',()=>onChange(s.value));return s;
}
function _hexitTextarea(value,ph,onInput,max){
  const t=_hexitN('textarea');t.rows=2;t.maxLength=max||HEXIT_NOTE_MAX;t.value=value||'';t.placeholder=ph||'';
  t.style.cssText='width:100%;padding:6px;border:1px solid var(--border);border-radius:6px;font-size:14px;color:var(--text)';
  t.addEventListener('input',()=>onInput(t.value));return t;
}

function _hexitPaint(){
  const root=typeof document!=='undefined'?document.getElementById('hexit-root'):null;
  if(!root)return;
  const u=_hexitUi,pol=_hexitPolicyNow();
  while(root.firstChild)root.removeChild(root.firstChild);
  const head=_hexitN('div','page-head');
  const hl=_hexitN('div');hl.appendChild(_hexitN('div','page-title','Employee exits'));
  hl.appendChild(_hexitN('div','page-sub','Resignation, termination and end of contract: clearance checklist and audit trail. Karachi dates.'));
  head.appendChild(hl);root.appendChild(head);
  if(!pol.active){
    root.appendChild(_hexitBanner('Employee exit is OFF. Nothing here changes payroll, payslips or attendance, and no exit can be started, until an owner turns on "Employee Exit Active" in Policy Engine.'));
    return;
  }
  if(!pol.noticeDays)root.appendChild(_hexitBanner('Notice period is not set (Policy Engine, Notice Days On Exit = 0). No notice rule is applied. Confirm the notice period with the accountant before relying on it.'));
  if(u.unread)root.appendChild(_hexitBanner('The exit records could not be read from the server. Nothing is shown rather than a partial list. Try again when the connection is back.','--accent-danger'));
  const tabs=_hexitN('div');tabs.style.cssText='display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap';
  const rows=u.rows||[];
  const nOpen=rows.filter(r=>['draft','notice','clearance','settled'].indexOf(r.status)>=0).length;
  [['open','In progress'+(nOpen?' ('+nOpen+')':'')],['done','Closed'],['void','Void'],['new','Start an exit'],['policy','Settlement policy']].forEach(t=>{
    const b=_hexitN('button',u.tab===t[0]?'btn-primary':'btn-outline',t[1]);
    b.addEventListener('click',()=>{u.tab=t[0];u.msg='';u.open='';_hexitPaint();});tabs.appendChild(b);
  });
  root.appendChild(tabs);
  if(u.msg){const m=_hexitN('div',null,u.msg);m.style.cssText='margin-bottom:10px;font-weight:600;color:'+(u.msgErr?'var(--accent-danger)':'var(--accent-success)');
    if(u.leaver&&rpgTabs().some(t=>t.id==='leaver')){const b=_hexitN('button','btn-outline btn-sm','Open the login task');b.style.marginLeft='8px';b.addEventListener('click',()=>rjlOpen(u.leaver));m.appendChild(b);}
    root.appendChild(m);}else u.leaver='';
  if(u.tab==='new'){_hexitPaintNew(root,pol);return;}
  if(u.tab==='policy'){_hexitPaintPolicyCard(root,pol);return;}
  if(u.loading&&!u.rows){root.appendChild(gvLoaderNode('Loading'));return;}
  if(!u.rows)return;
  const want={open:['draft','notice','clearance','settled'],done:['closed'],void:['void']}[u.tab]||[];
  const list=u.rows.filter(r=>want.indexOf(r.status)>=0).sort((a,b)=>String(a.lastWorkingDay).localeCompare(String(b.lastWorkingDay)));
  if(!list.length){root.appendChild(_hexitN('div','empty','Nothing here.'));return;}
  list.forEach(r=>root.appendChild(_hexitCaseCard(r,pol)));
}

function _hexitPaintNew(root,pol){
  const u=_hexitUi,f=u.form;
  const open=new Set((u.rows||[]).filter(r=>r.status!=='void').map(r=>r._id));
  const emps=(typeof allEmployees!=='undefined'?allEmployees:[]).filter(e=>e&&e.status!=='inactive'&&!open.has(e._id)).sort((a,b)=>String(a.name||'').localeCompare(String(b.name||'')));
  const box=_hexitN('div','card');box.style.cssText='padding:14px;margin-bottom:10px';
  box.appendChild(_hexitN('div',null,'Start an exit')).style.cssText='font-weight:700;margin-bottom:8px';
  const r1=_hexitN('div');r1.style.cssText='display:flex;gap:10px;flex-wrap:wrap;margin-bottom:8px';
  r1.appendChild(_hexitField('Person',_hexitSelect([['','Pick a person']].concat(emps.map(e=>[e._id,e.name||e._id])),f.empId,v=>{f.empId=v;})));
  r1.appendChild(_hexitField('Type',_hexitSelect(HEXIT_TYPES.map(t=>[t,hexitTypeLabel(t)]),f.type,v=>{f.type=v;})));
  r1.appendChild(_hexitField('Notice given on',_hexitInput('date',f.noticeGivenDate,v=>{f.noticeGivenDate=v;})));
  r1.appendChild(_hexitField('Last working day',_hexitInput('date',f.lastWorkingDay,v=>{f.lastWorkingDay=v;})));
  box.appendChild(r1);
  box.appendChild(_hexitField('Reason (required)',_hexitTextarea(f.reason,'Why is this person leaving?',v=>{f.reason=v;},HEXIT_REASON_MAX)));
  if(pol.noticeDays>0)box.appendChild(_hexitField('Notice note (needed if shorter than '+pol.noticeDays+' days)',_hexitTextarea(f.noticeNote,'Why shorter, and who agreed',v=>{f.noticeNote=v;})));
  const go=_hexitN('button','btn-primary',u.busy?'Saving…':'Save as draft');go.disabled=u.busy;go.style.marginTop='10px';
  go.addEventListener('click',async()=>{
    if(!f.empId){u.msg='Pick a person.';u.msgErr=true;_hexitPaint();return;}
    u.busy=true;_hexitPaint();
    const r=await hexitStart(f.empId,{type:f.type,noticeGivenDate:f.noticeGivenDate,lastWorkingDay:f.lastWorkingDay,reason:f.reason,noticeNote:f.noticeNote});
    u.busy=false;u.msg=r.message;u.msgErr=!r.ok;
    if(r.ok){f.empId='';f.reason='';f.noticeNote='';u.tab='open';u.open=r.id;await hexitReload();}else _hexitPaint();
  });
  box.appendChild(go);root.appendChild(box);
}

function _hexitCaseCard(r,pol){
  const u=_hexitUi;
  const c=_hexitN('div','card');c.style.cssText='padding:14px;margin-bottom:10px';
  const top=_hexitN('div');top.style.cssText='display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;cursor:pointer';
  const l=_hexitN('div');
  l.appendChild(_hexitN('div',null,r.employeeName||'(unnamed)')).style.cssText='font-weight:700;font-size:15px';
  l.appendChild(_hexitN('div',null,hexitTypeLabel(r.type)+' · notice '+r.noticeGivenDate+' · last working day '+r.lastWorkingDay)).style.cssText='font-size:13px;margin-top:2px';
  top.appendChild(l);
  const st=_hexitN('span',null,hexitStatusLabel(r.status).toUpperCase());
  st.style.cssText='font-size:12px;font-weight:700;padding:2px 8px;border-radius:10px;border:1px solid var(--border);height:fit-content;color:'+({closed:'var(--accent-success)',settled:'var(--accent-success)',clearance:'var(--accent-info)',notice:'var(--accent-warning)',draft:'var(--muted)',void:'var(--accent-danger)'}[r.status]||'var(--muted)');
  top.appendChild(st);
  top.addEventListener('click',()=>{u.open=u.open===r._id?'':r._id;u.box.id='';u.tick.id='';u.edit.id='';_hexitPaint();});
  c.appendChild(top);
  if(u.open!==r._id)return c;
  const why=_hexitN('div',null,'Reason: '+r.reason);why.style.cssText='margin-top:6px;font-size:13px';c.appendChild(why);
  if(r.noticeNote){const n=_hexitN('div',null,'Notice note: '+r.noticeNote);n.style.cssText='margin-top:4px;font-size:13px';c.appendChild(n);}
  if(r.status==='void'&&r.voidReason){const n=_hexitN('div',null,'Void reason: '+r.voidReason);n.style.cssText='margin-top:4px;font-size:13px;color:var(--accent-danger)';c.appendChild(n);}
  const emp=_hexitEmpById(r.employeeId);
  const bal=_hexitN('div',null,'On the employee record (read-only): loan balance '+_hexitMoney(emp&&emp.loanBalance)+' · advance balance '+_hexitMoney(emp&&emp.advanceBalance)+(emp&&emp.status==='inactive'?' · employee is INACTIVE':' · employee is active'));
  bal.style.cssText='margin-top:6px;font-size:12px;color:var(--muted)';c.appendChild(bal);
  _hexitPaintChecklist(c,r,pol,emp);
  if(typeof _hexitPaintExtra==='function')_hexitPaintExtra(c,r,pol,emp);
  _hexitPaintActions(c,r,pol);
  if(u.edit.id===r._id)c.appendChild(_hexitEditBox(r,pol));
  if(u.box.id===r._id)c.appendChild(_hexitMoveBox(r));
  const aud=Array.isArray(r.audit)?r.audit:[];
  if(aud.length){
    const d=_hexitN('details');d.style.cssText='margin-top:10px;font-size:12px;color:var(--muted)';
    d.appendChild(_hexitN('summary',null,'History ('+aud.length+')'));
    aud.slice().reverse().forEach(a=>d.appendChild(_hexitN('div',null,_hexitFmtAt(a.at)+' · '+(a.byName||a.by)+' · '+a.action+(a.note?' · '+a.note:''))));
    c.appendChild(d);
  }
  return c;
}

function _hexitPaintChecklist(c,r,pol,emp){
  const u=_hexitUi;
  const can=r.status==='notice'||r.status==='clearance';
  c.appendChild(_hexitN('div',null,'Clearance checklist')).style.cssText='font-weight:700;margin-top:10px';
  (r.checklist||[]).forEach(it=>{
    const row=_hexitN('div');row.style.cssText='display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px;font-size:13px';
    row.appendChild(_hexitN('span',null,it.done?'[x]':'[ ]')).style.cssText='font-family:monospace';
    row.appendChild(_hexitN('span',null,it.label)).style.cssText='min-width:180px;font-weight:600';
    if(it.done)row.appendChild(_hexitN('span',null,'ticked by '+(it.byName||it.by)+' · '+_hexitFmtAt(it.at)+(it.note?' · '+it.note:''))).style.cssText='color:var(--muted)';
    if(can){
      const b=_hexitN('button','btn-outline btn-sm',it.done?'Un-tick':'Tick');
      b.addEventListener('click',async()=>{
        if(it.done){u.busy=true;const x=await hexitTick(r._id,it.key,false,'');u.busy=false;u.msg=x.message;u.msgErr=!x.ok;await hexitReload();return;}
        u.tick={id:r._id,key:it.key,note:''};_hexitPaint();
      });
      row.appendChild(b);
    }
    c.appendChild(row);
    if(u.tick.id===r._id&&u.tick.key===it.key&&!it.done){
      const box=_hexitN('div');box.style.cssText='margin-top:6px;padding:8px;border:1px solid var(--border);border-radius:8px;background:var(--surface-2)';
      const owes=it.key==='loans'?Number(emp&&emp.loanBalance)||0:it.key==='advances'?Number(emp&&emp.advanceBalance)||0:0;
      box.appendChild(_hexitN('div',null,owes>0?'A balance of '+_hexitMoney(owes)+' is on the employee record. Write how it is cleared.':(it.key==='other'?'Write what this was.':'Note (optional)'))).style.cssText='font-size:12px;margin-bottom:4px';
      box.appendChild(_hexitTextarea(u.tick.note,'Note',v=>{u.tick.note=v;},HEXIT_ITEM_NOTE_MAX));
      const go=_hexitN('button','btn-primary btn-sm',u.busy?'Saving…':'Confirm tick');go.disabled=u.busy;go.style.marginTop='6px';
      go.addEventListener('click',async()=>{u.busy=true;_hexitPaint();const x=await hexitTick(r._id,it.key,true,u.tick.note);u.busy=false;u.msg=x.message;u.msgErr=!x.ok;if(x.ok)u.tick={id:'',key:'',note:''};await hexitReload();});
      box.appendChild(go);c.appendChild(box);
    }
  });
}

function _hexitPaintActions(c,r,pol){
  const u=_hexitUi;
  const row=_hexitN('div');row.style.cssText='display:flex;gap:8px;margin-top:12px;flex-wrap:wrap';
  const opts=(HEXIT_NEXT[r.status]||[]).slice();
  opts.forEach(to=>{
    const label=to==='void'?'Void this exit':to==='closed'?'Close exit (make inactive)':(r.status==='void'?'Reopen as a draft':(to==='notice'?'Move to notice period':to==='clearance'?'Start clearance':'Move to '+hexitStatusLabel(to)));
    const b=_hexitN('button',to==='void'?'btn-outline btn-sm':'btn-primary btn-sm',label);
    b.addEventListener('click',()=>{u.box={id:r._id,action:to,note:''};u.msg='';_hexitPaint();});
    row.appendChild(b);
  });
  if(r.status==='draft'||r.status==='notice'){
    const b=_hexitN('button','btn-outline btn-sm','Edit details');
    b.addEventListener('click',()=>{u.edit={id:r._id,type:r.type,noticeGivenDate:r.noticeGivenDate,lastWorkingDay:r.lastWorkingDay,reason:r.reason,noticeNote:r.noticeNote||''};_hexitPaint();});
    row.appendChild(b);
  }
  if(r.settlement&&r.settlement.figures&&r.status!=='void'){
    const pb=_hexitN('button','btn-outline btn-sm','Print settlement statement');
    pb.addEventListener('click',async()=>{const x=await hexitPrintStatement(r._id);u.msg=x.message;u.msgErr=!x.ok;_hexitPaint();});
    row.appendChild(pb);
  }
  if(row.childNodes.length)c.appendChild(row);
}
function _hexitMoveBox(r){
  const u=_hexitUi,b=u.box;
  const box=_hexitN('div');box.style.cssText='margin-top:10px;padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--surface-2)';
  const need=b.action==='void';
  const closing=b.action==='closed';
  box.appendChild(_hexitN('div',null,closing?'Close this exit. The person becomes INACTIVE at the same time. If a loan or advance is still outstanding, write what happens to it. Their login and balances are not changed here.':need?'Void this exit. Write why (at least '+HEXIT_NOTE_MIN+' characters): it is kept as the record. Nothing is deleted.':'Move this exit to '+hexitStatusLabel(b.action)+'. A note is optional.')).style.cssText='font-size:13px;font-weight:600;margin-bottom:6px';
  box.appendChild(_hexitTextarea(b.note,need?'Reason (required)':'Note (optional)',v=>{b.note=v;}));
  const foot=_hexitN('div');foot.style.cssText='display:flex;gap:8px;margin-top:8px';
  const go=_hexitN('button','btn-primary btn-sm',u.busy?'Saving…':'Confirm');go.disabled=u.busy;
  go.addEventListener('click',async()=>{u.busy=true;_hexitPaint();const x=b.action==='closed'?await hexitClose(r._id,b.note):await hexitMove(r._id,b.action,b.note);u.busy=false;u.msg=x.message;u.msgErr=!x.ok;if(x.ok)u.box={id:'',action:'',note:''};
    if(x.roles)x.roles.then(t=>{if(t&&u.msg===x.message){u.msg=x.message+' '+t.text;u.leaver=r.employeeId;_hexitPaint();}});
    await hexitReload();});
  const no=_hexitN('button','btn-outline btn-sm','Cancel');no.addEventListener('click',()=>{u.box={id:'',action:'',note:''};_hexitPaint();});
  foot.appendChild(go);foot.appendChild(no);box.appendChild(foot);return box;
}
function _hexitEditBox(r,pol){
  const u=_hexitUi,e=u.edit;
  const box=_hexitN('div');box.style.cssText='margin-top:10px;padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--surface-2)';
  const r1=_hexitN('div');r1.style.cssText='display:flex;gap:10px;flex-wrap:wrap;margin-bottom:8px';
  r1.appendChild(_hexitField('Type',_hexitSelect(HEXIT_TYPES.map(t=>[t,hexitTypeLabel(t)]),e.type,v=>{e.type=v;})));
  r1.appendChild(_hexitField('Notice given on',_hexitInput('date',e.noticeGivenDate,v=>{e.noticeGivenDate=v;})));
  r1.appendChild(_hexitField('Last working day',_hexitInput('date',e.lastWorkingDay,v=>{e.lastWorkingDay=v;})));
  box.appendChild(r1);
  box.appendChild(_hexitField('Reason',_hexitTextarea(e.reason,'',v=>{e.reason=v;},HEXIT_REASON_MAX)));
  if(pol.noticeDays>0)box.appendChild(_hexitField('Notice note',_hexitTextarea(e.noticeNote,'',v=>{e.noticeNote=v;})));
  const foot=_hexitN('div');foot.style.cssText='display:flex;gap:8px;margin-top:8px';
  const go=_hexitN('button','btn-primary btn-sm',u.busy?'Saving…':'Save details');go.disabled=u.busy;
  go.addEventListener('click',async()=>{u.busy=true;_hexitPaint();const x=await hexitEdit(r._id,{type:e.type,noticeGivenDate:e.noticeGivenDate,lastWorkingDay:e.lastWorkingDay,reason:e.reason,noticeNote:e.noticeNote});u.busy=false;u.msg=x.message;u.msgErr=!x.ok;if(x.ok)u.edit.id='';await hexitReload();});
  const no=_hexitN('button','btn-outline btn-sm','Cancel');no.addEventListener('click',()=>{u.edit.id='';_hexitPaint();});
  foot.appendChild(go);foot.appendChild(no);box.appendChild(foot);return box;
}

if(typeof window!=='undefined'){window.hexitReload=hexitReload;}

/* ───────────── phase 2: the final settlement ─────────────
   WHAT PAYROLL CAN AND CANNOT DO (verified from js/payroll-core.js and js/hrm.js `_payPeriodOf`): a payslip is for a FIXED pay period (a calendar month, half month or Monday-to-Sunday
   week); `pcoreComputeSlip` takes no custom end day, so a PAYSLIP CANNOT END ON A LAST WORKING DAY. The settlement therefore works the part period out here, with the SAME
   daily-rate rule payroll already uses for an absence (js/hrm.js `_computeOneRow`: dailyRate = monthly basic / workingDaysPerMonth, never rounded before it is multiplied), and it is
   delivered as a PRINTED STATEMENT through the print engine (phase 3), not as a payslip.
   The lines:  pending salary (working days (Mon-Sat, no public holidays) from payFrom to the last working day, each calendar month capped at workingDaysPerMonth so a whole month is exactly the basic,
   less any unpaid days typed with a reason)
   + gratuity ONLY from the policy table gratuityRule (empty = none)  - advance balance  - loan balance  - one manual deduction with a reason.
   Advances and loans are recovered from the settlement, never past it: what the settlement cannot cover stays OUTSTANDING and is shown, so net is never below 0.
   Everything is copied into the settlement snapshot (policy values included) and never recomputed. */
function _hexitMonthLast(y,m){return new Date(Date.UTC(y,m,0)).getUTCDate();}
/* WORKING days payFrom..to inclusive (owner rule, 20 Dec): Monday to Saturday, never a Sunday, never a public holiday in `holidays` (array of YYYY-MM-DD); each calendar month
   counting at most `wd` (the cap applies to the number of paid days). */
function hexitCountPayDays(from,to,wd,holidays){
  if(!_hexitIsDay(from)||!_hexitIsDay(to)||to<from)return 0;
  const cap=Math.max(1,Math.floor(Number(wd))||26);
  const hol={};(Array.isArray(holidays)?holidays:[]).forEach(h=>{if(typeof h==='string')hol[h]=true;});
  let total=0,cur=from;
  for(let guard=0;cur<=to&&guard<1200;guard++){
    const y=+cur.slice(0,4),m=+cur.slice(5,7);
    const monthEnd=y+'-'+String(m).padStart(2,'0')+'-'+String(_hexitMonthLast(y,m)).padStart(2,'0');
    const segEnd=monthEnd<to?monthEnd:to;
    let n=0;
    for(let d=_hexitNum(cur),e=_hexitNum(segEnd);d<=e;d++){if(new Date(d*86400000).getUTCDay()!==0&&!hol[_hexitKey(d)])n++;}
    total+=Math.min(cap,n);
    cur=_hexitAdd(segEnd,1);
  }
  return total;
}
// completed years of service from the join day to the last working day (an anniversary not yet reached does not count)
function hexitYearsOfService(join,lwd){
  if(!_hexitIsDay(join)||!_hexitIsDay(lwd)||lwd<join)return 0;
  let y=+lwd.slice(0,4)-+join.slice(0,4);
  if(lwd.slice(5)<join.slice(5))y--;
  return Math.max(0,y);
}
function _hexitRupees(v){const n=Math.round(Number(v));return isFinite(n)?n:0;}
function _hexitHalf(v){const n=Number(v);return isFinite(n)?Math.round(n*2)/2:NaN;}

/* hexitSettle(inp) -> {ok, errors, warnings, figures}. PURE: no clock, no Firestore, no DOM. inp = {basic, workingDays, payFrom, lastWorkingDay, unpaidDays, unpaidNote,
   advanceBalance, loanBalance, otherDeduction, otherNote, joinDate, holidays:[YYYY-MM-DD], gratuity:[{minYears,daysPerYear}]}. `holidays` the public-holiday days (never counted as paid days).
   `gratuity` is the policy table (empty = none).
   SIMPLE PIECE PAY (inp.pieceSimple === true, a person paid 'piecesimple'): there is no basic and no daily rate, so the pay for the unpaid days is TYPED: inp.piecePay (whole rupees, 0 to
   HEXIT_PIECE_MAX) with inp.pieceNote (what it covers: pieces cut and the price, at least HEXIT_REASON_MIN characters when the amount is above 0). The days still decide which payslips
   conflict (payFrom to the last working day), but they do not price anything; unpaid days and gratuity do not apply. Every other person goes through exactly the code it always did. */
function hexitSettle(inp){
  const o=inp&&typeof inp==='object'?inp:{};
  const errors=[],warnings=[];
  const simple=o.pieceSimple===true;
  const basic=simple?0:Number(o.basic),wd=Math.max(1,Math.floor(Number(o.workingDays))||26);
  if(!simple&&(!isFinite(basic)||basic<=0))errors.push('There is no basic salary on the employee record, so the pending salary cannot be worked out.');
  if(!_hexitIsDay(o.lastWorkingDay))errors.push('The last working day is not a real day.');
  if(!_hexitIsDay(o.payFrom))errors.push('Pick the first day that is not yet paid.');
  else if(_hexitIsDay(o.lastWorkingDay)&&o.payFrom>_hexitAdd(o.lastWorkingDay,1))errors.push('The first unpaid day is after the last working day.');
  const noPending=_hexitIsDay(o.payFrom)&&_hexitIsDay(o.lastWorkingDay)&&o.payFrom>o.lastWorkingDay;
  const rate=isFinite(basic)&&basic>0?basic/wd:0;                        // never rounded before it is multiplied (the payroll rule)
  const payable=simple?0:(noPending?0:(errors.length?0:hexitCountPayDays(o.payFrom,o.lastWorkingDay,wd,o.holidays)));
  let unpaid=0;
  const rawU=o.unpaidDays;
  if(simple){
    if(rawU!==undefined&&rawU!==null&&rawU!==''&&Number(rawU)!==0)errors.push('Unpaid days do not apply to piece pay: type the pay for the pieces instead.');
  }else if(rawU!==undefined&&rawU!==null&&rawU!==''){
    unpaid=_hexitHalf(rawU);
    if(!isFinite(unpaid)||unpaid<0)errors.push('Unpaid days must be 0 or more.');
    else if(unpaid!==Number(rawU))errors.push('Unpaid days go in halves (0.5).');
    else if(unpaid>payable)errors.push('Unpaid days ('+unpaid+') are more than the '+payable+' day(s) being paid.');
  }
  const unpaidNote=_hexitClean(o.unpaidNote);
  if(unpaid>0&&unpaidNote.length<HEXIT_REASON_MIN)errors.push('Say why these days are unpaid (at least '+HEXIT_REASON_MIN+' characters).');
  const paidDays=Math.max(0,payable-(isFinite(unpaid)?unpaid:0));
  let pendingSalary=simple?0:_hexitRupees(rate*paidDays);
  let pieceNote='';
  if(simple){
    const rawP=o.piecePay,tp=typeof rawP==='string'?rawP.trim():rawP;
    if(tp===undefined||tp===null||tp==='')errors.push('Type the pay for the pieces cut in the unpaid days (whole rupees, 0 if there is none).');
    else{
      const v=typeof tp==='number'?tp:(/^[0-9]{1,9}$/.test(String(tp))?Number(tp):NaN);
      if(!Number.isSafeInteger(v)||v<0||v>HEXIT_PIECE_MAX)errors.push('The pay for the pieces must be a whole number of rupees from 0 to '+HEXIT_PIECE_MAX+'.');
      else if(noPending&&v>0)errors.push('The first unpaid day is after the last working day, so there is nothing to pay: type 0.');
      else pendingSalary=v;
    }
    pieceNote=_hexitClean(o.pieceNote);
    if(pendingSalary>0&&pieceNote.length<HEXIT_REASON_MIN)errors.push('Say what the piece pay is for: the pieces cut and the price (at least '+HEXIT_REASON_MIN+' characters).');
  }
  // gratuity: only from the policy table
  const rows=Array.isArray(o.gratuity)?o.gratuity:[];
  const years=hexitYearsOfService(o.joinDate,o.lastWorkingDay);
  const grat={enabled:rows.length>0,years,minYears:0,daysPerYear:0,amount:0,note:''};
  if(simple&&grat.enabled)grat.note='Paid by piece: there is no daily rate, so no gratuity is worked out here. Decide it separately.';
  else if(!grat.enabled)grat.note='No gratuity rule is set in the policy, so none is paid.';
  else if(!_hexitIsDay(o.joinDate))grat.note='There is no join date on the employee record, so gratuity cannot be worked out.';
  else{
    let hit=null;
    rows.forEach(r=>{if(r.minYears<=years&&(!hit||r.minYears>hit.minYears))hit=r;});
    if(!hit)grat.note='Completed years of service ('+years+') are below the first row of the gratuity table, so none is paid.';
    else{grat.minYears=hit.minYears;grat.daysPerYear=hit.daysPerYear;grat.amount=_hexitRupees(rate*hit.daysPerYear*years);grat.note=years+' completed year(s) x '+hit.daysPerYear+' day(s) of pay (table row from '+hit.minYears+' years). Confirm with the accountant.';}
  }
  const gross=pendingSalary+grat.amount;
  let left=gross;
  const adv0=Math.max(0,_hexitRupees(o.advanceBalance)),loan0=Math.max(0,_hexitRupees(o.loanBalance));
  const advRec=Math.min(adv0,left);left-=advRec;
  const loanRec=Math.min(loan0,left);left-=loanRec;
  let other=0;
  const rawO=o.otherDeduction;
  if(rawO!==undefined&&rawO!==null&&rawO!==''){
    const n=Number(rawO);
    if(!isFinite(n)||n<0)errors.push('The other deduction must be 0 or more.');else other=Math.round(n);
  }
  const otherNote=_hexitClean(o.otherNote);
  if(other>0&&otherNote.length<HEXIT_REASON_MIN)errors.push('Say what the other deduction is for (at least '+HEXIT_REASON_MIN+' characters).');
  if(other>left){errors.push('The other deduction ('+other+') is more than what is left of the settlement ('+left+').');other=left;}
  left-=other;
  const net=Math.max(0,left);
  if(adv0>advRec)warnings.push('Advance balance '+(adv0-advRec)+' is more than the settlement can recover and stays OUTSTANDING.');
  if(loan0>loanRec)warnings.push('Loan balance '+(loan0-loanRec)+' is more than the settlement can recover and stays OUTSTANDING.');
  if(grat.amount>0||grat.enabled)warnings.push('Gratuity follows the policy table only. Confirm with the accountant before paying.');
  if(simple&&pendingSalary>0)warnings.push('The piece pay is typed by hand: check it against the piece count and the price before approving.');
  const figures={payFrom:String(o.payFrom||''),payTo:String(o.lastWorkingDay||''),basic:isFinite(basic)?basic:0,workingDays:wd,dailyRate:Math.round(rate*100)/100,
    calendarDays:noPending||errors.length&&!_hexitIsDay(o.payFrom)?0:(_hexitIsDay(o.payFrom)&&_hexitIsDay(o.lastWorkingDay)&&o.payFrom<=o.lastWorkingDay?_hexitNum(o.lastWorkingDay)-_hexitNum(o.payFrom)+1:0),
    payableDays:payable,unpaidDays:isFinite(unpaid)?unpaid:0,unpaidNote:unpaid>0?unpaidNote:'',pendingSalary,
    gratuity:grat,gross,
    advance:{balance:adv0,recovered:advRec,outstanding:adv0-advRec},loan:{balance:loan0,recovered:loanRec,outstanding:loan0-loanRec},
    other:{amount:other,note:other>0?otherNote:''},deductions:advRec+loanRec+other,net};
  if(simple)figures.pieceSimple={pay:pendingSalary,note:pendingSalary>0?pieceNote:''};          // only a simple-piece settlement carries this key
  return{ok:errors.length===0,errors,warnings,figures};
}

/* the printable lines of a settlement snapshot (the print engine variant draws exactly these; nothing is recomputed there) */
function hexitSettlementLines(f){
  f=f||{};
  const L=[];
  if(f.pieceSimple)L.push({label:'Piece pay',detail:'Pieces cut up to '+f.payTo+(f.pieceSimple.note?': '+f.pieceSimple.note:''),amount:f.pendingSalary,kind:'earn'});
  else L.push({label:'Pending salary',detail:f.payableDays+' day(s) from '+f.payFrom+' to '+f.payTo+(f.unpaidDays>0?' ('+f.unpaidDays+' unpaid)':'')+' at '+f.dailyRate+' per day',amount:f.pendingSalary,kind:'earn'});
  if(f.gratuity&&f.gratuity.amount>0)L.push({label:'Gratuity',detail:f.gratuity.note,amount:f.gratuity.amount,kind:'earn'});
  L.push({label:'Gross settlement',detail:'',amount:f.gross,kind:'sub'});
  if(f.advance&&f.advance.balance>0)L.push({label:'Less: advance recovered',detail:'balance '+f.advance.balance+(f.advance.outstanding>0?', still outstanding '+f.advance.outstanding:''),amount:-f.advance.recovered,kind:'deduct'});
  if(f.loan&&f.loan.balance>0)L.push({label:'Less: loan recovered',detail:'balance '+f.loan.balance+(f.loan.outstanding>0?', still outstanding '+f.loan.outstanding:''),amount:-f.loan.recovered,kind:'deduct'});
  if(f.other&&f.other.amount>0)L.push({label:'Less: other deduction',detail:f.other.note,amount:-f.other.amount,kind:'deduct'});
  L.push({label:'NET PAYABLE TO THE EMPLOYEE',detail:'',amount:f.net,kind:'total'});
  return L;
}

/* A payslip that overlaps the days the settlement pays would pay them twice. Returns [{id,status,start,end}] for every payslip (any status except a void one) of the person whose
   period overlaps payFrom..lwd. Pure: `slips` is the person's payslips. */
function hexitSlipConflicts(slips,payFrom,lwd){
  const out=[];
  (Array.isArray(slips)?slips:[]).forEach(sl=>{
    if(!sl||sl.status==='void'||sl.status==='cancelled')return;
    const a=sl.periodStart,b=sl.periodEnd;
    if(!_hexitIsDay(a)||!_hexitIsDay(b))return;
    if(a<=lwd&&b>=payFrom)out.push({id:sl._id||sl.id||'',status:String(sl.status||''),start:a,end:b});
  });
  return out;
}
// the first day not yet covered by a PAID payslip: the day after the latest paid period end ('' when there is none)
function hexitDefaultPayFrom(slips,joinDate,lwd){
  let latest='';
  (Array.isArray(slips)?slips:[]).forEach(sl=>{if(sl&&sl.status==='paid'&&_hexitIsDay(sl.periodEnd)&&sl.periodEnd>latest)latest=sl.periodEnd;});
  if(latest)return _hexitAdd(latest,1);
  if(_hexitIsDay(lwd))return lwd.slice(0,8)+'01';
  return'';
}

/* Prepare (or re-prepare, until it is approved) the final settlement. input = {payFrom, unpaidDays, unpaidNote, otherDeduction, otherNote}.
   ctx = {policy, emp, workingDays, holidays, slips}. The employee's basic salary, balances and join date are READ from the record, never typed. Returns {data, settlement} or {error}. */
function hexitPrepareBuild(prev,input,by,byName,at,ctx){
  ctx=ctx||{};
  if(!prev||typeof prev!=='object'||HEXIT_STATUSES.indexOf(prev.status)<0)return{error:'There is nothing to settle.'};
  if(!hexitCan(by))return{error:'Only Afnan, Ammar and Mustafa can prepare a settlement.'};
  const pol=ctx.policy||hexitPolicy({});
  if(!pol.active)return{error:'Employee exit is switched off. An owner turns it on in Policy Engine (Employee Exit Active).'};
  if(prev.status!=='clearance')return{error:'The settlement is prepared while the exit is in clearance (this one is '+hexitStatusLabel(prev.status)+').'};
  if(prev.settlement&&prev.settlement.state==='approved')return{error:'The settlement is already approved and is final. To change it, void this exit (with a reason) and reopen it.'};
  const emp=ctx.emp;
  if(!emp)return{error:'The employee record was not found.'};
  const o=input&&typeof input==='object'?input:{};
  const conflicts=hexitSlipConflicts(ctx.slips,o.payFrom,prev.lastWorkingDay);
  if(conflicts.length){const c=conflicts[0];return{error:'A '+c.status+' payslip ('+c.start+' to '+c.end+') already covers days the settlement would pay, so they would be paid twice. Start the settlement the day after it, or deal with that payslip first.'};}
  const simple=emp.payType==='piecesimple';                       // simple piece pay: the pay is typed (piecePay, pieceNote), the basic on the record is not used
  const r=hexitSettle({basic:emp.basicSalary,workingDays:ctx.workingDays,payFrom:o.payFrom,lastWorkingDay:prev.lastWorkingDay,unpaidDays:o.unpaidDays,unpaidNote:o.unpaidNote,
    advanceBalance:emp.advanceBalance,loanBalance:emp.loanBalance,otherDeduction:o.otherDeduction,otherNote:o.otherNote,joinDate:emp.joinDate,
    holidays:ctx.holidays,gratuity:pol.gratuity,pieceSimple:simple,piecePay:o.piecePay,pieceNote:o.pieceNote});
  if(!r.ok)return{error:r.errors[0],errors:r.errors};
  const settlement={state:'prepared',net:r.figures.net,figures:r.figures,warnings:r.warnings,
    input:Object.assign({payFrom:String(o.payFrom),unpaidDays:r.figures.unpaidDays,unpaidNote:r.figures.unpaidNote,otherDeduction:r.figures.other.amount,otherNote:r.figures.other.note},
      simple?{piecePay:r.figures.pieceSimple.pay,pieceNote:r.figures.pieceSimple.note}:{}),
    policy:{workingDays:r.figures.workingDays,gratuity:pol.gratuity},
    preparedBy:String(by),preparedByName:String(byName||'').slice(0,60),preparedAt:Number(at)||0,approvedBy:'',approvedByName:'',approvedAt:0};
  const data=_hexitStamp(prev,{settlement},_hexitAuditRow('settlement:prepare','Net '+r.figures.net,by,byName,at),at);
  if(!data)return{error:'This exit has been changed too many times ('+HEXIT_AUDIT_MAX+' history rows). Ask an owner.'};
  return{data,settlement,warnings:r.warnings};
}

/* Approve the prepared settlement. When it pays or recovers anything (net above 0) a SECOND person must approve: not the one who prepared it. Afnan, Ammar and Mustafa
   are the approvers. A settlement with a net of 0 can be approved by its preparer (there is nothing to pay). */
function hexitApproveBuild(prev,note,by,byName,at,ctx){
  ctx=ctx||{};
  if(!prev||typeof prev!=='object'||HEXIT_STATUSES.indexOf(prev.status)<0)return{error:'There is nothing to approve.'};
  if(!hexitCan(by))return{error:'Only Afnan, Ammar and Mustafa can approve a settlement.'};
  const pol=ctx.policy||hexitPolicy({});
  if(!pol.active)return{error:'Employee exit is switched off. An owner turns it on in Policy Engine (Employee Exit Active).'};
  if(prev.status!=='clearance')return{error:'A settlement is approved while the exit is in clearance (this one is '+hexitStatusLabel(prev.status)+').'};
  const st=prev.settlement;
  if(!st||st.state!=='prepared')return{error:st&&st.state==='approved'?'The settlement is already approved.':'Prepare the settlement first.'};
  if(Number(st.net)>0&&String(st.preparedBy)===String(by))return{error:'A second person must approve this settlement: you prepared it. Ask another approver (Afnan, Ammar or Mustafa).'};
  const n=_hexitClean(note);
  if(n.length>HEXIT_NOTE_MAX)return{error:'The note can be at most '+HEXIT_NOTE_MAX+' characters.'};
  const settlement=Object.assign({},st,{state:'approved',approvedBy:String(by),approvedByName:String(byName||'').slice(0,60),approvedAt:Number(at)||0});
  const data=_hexitStamp(prev,{settlement},_hexitAuditRow('settlement:approve','Net '+st.net+(n?'; '+n:''),by,byName,at),at);
  if(!data)return{error:'This exit has been changed too many times ('+HEXIT_AUDIT_MAX+' history rows). Ask an owner.'};
  return{data,settlement};
}

// the public-holiday days (YYYY-MM-DD) the settlement never pays for: the same list and rule the shift/attendance engine uses (js/hrm-shifts.js)
function _hexitHolidays(){
  const p=typeof hrmPolicies!=='undefined'&&hrmPolicies?hrmPolicies:null;
  if(typeof hshiftPolicy!=='function'||typeof hshiftHolidayOf!=='function')return[];
  const pol=hshiftPolicy(p);
  return pol.holidays.map(h=>h.date).filter(d=>hshiftHolidayOf(pol,d));
}
function _hexitWorkingDays(){
  const p=typeof hrmPolicies!=='undefined'&&hrmPolicies?hrmPolicies:null;
  if(typeof pcorePolicy==='function')return pcorePolicy(p).workingDaysPerMonth;
  return p&&typeof p.workingDaysPerMonth==='number'&&p.workingDaysPerMonth>0?p.workingDaysPerMonth:26;
}
async function _hexitSlipsOf(empId){
  if(typeof hcorrFetchSlips!=='function')return{unread:true,slips:[]};
  return hcorrFetchSlips(empId);
}
// the context a settlement is built with: the person's payslips (read from the SERVER) and the public holidays. {ok:false,...} when the payslips cannot be read (fail closed).
// The employee record as it is on the server now: this page's copy may be hours old and the settlement is worked out from its salary and balances.
async function _hexitFreshEmp(prev,ctx){
  let s=null;
  try{s=await getDoc(doc(db,'employees',prev.employeeId));}catch(e){}
  if(!s||(s.metadata&&s.metadata.fromCache)||!s.exists())return _hexitNo('unread','Could not read the employee record from the server. Nothing was changed. Try again when the connection is back.');
  ctx.emp=Object.assign({},ctx.emp||{},s.data(),{_id:prev.employeeId});
  return null;
}
// Approving: the salary and the balances must still be the ones the settlement was worked out from (a payslip is approved under the same rule).
async function _hexitApproveEnrich(prev,ctx){
  const f=prev.settlement&&prev.settlement.state==='prepared'?prev.settlement.figures:null;
  if(!f)return null;
  const g=await _hexitFreshEmp(prev,ctx);
  if(g)return g;
  const n=v=>Math.max(0,Math.round(Number(v)||0)),e=ctx.emp;
  if(!!f.pieceSimple!==(e.payType==='piecesimple'))
    return _hexitNo('changed','The pay type of this person changed since the settlement was prepared. Nothing was approved. Press "Re-prepare the settlement" first.');
  if((!f.pieceSimple&&n(e.basicSalary)!==n(f.basic))||n(e.advanceBalance)!==n(f.advance&&f.advance.balance)||n(e.loanBalance)!==n(f.loan&&f.loan.balance))
    return _hexitNo('changed','The salary, loan or advance of this person changed since the settlement was prepared. Nothing was approved. Press "Re-prepare the settlement" first.');
  return null;
}
async function _hexitSettleEnrich(prev,ctx){
  const g=await _hexitFreshEmp(prev,ctx);
  if(g)return g;
  const sl=await _hexitSlipsOf(prev.employeeId);
  if(sl.unread)return _hexitNo('unread',"Could not read this person's payslips, so it cannot be checked that no day is paid twice. Nothing was changed. Try again when the connection is back.");
  ctx.slips=sl.slips;
  ctx.workingDays=_hexitWorkingDays();
  ctx.holidays=_hexitHolidays();
  return null;
}
// The first unpaid day to suggest: the day after the latest PAID payslip. {ok, payFrom}
async function hexitSuggestPayFrom(id){
  const cur=await hexitLoadOne(id);
  const row=cur.row;
  if(cur.unread||!row)return{ok:false};
  const sl=await _hexitSlipsOf(row.employeeId);
  if(sl.unread)return{ok:false};
  return{ok:true,payFrom:hexitDefaultPayFrom(sl.slips,'',row.lastWorkingDay)};
}
// A preview with the same checks and the same reads as a save, and NO write. {ok, settlement, warnings} or {ok:false, message}
async function hexitPreview(id,input){
  try{await hrmEnsureServerClock();
    if(!hexitCanManage())return _hexitNo('forbidden','Only Afnan, Ammar and Mustafa can prepare a settlement.');
    const cur=await hexitLoadOne(id);
    if(cur.unread||!cur.row)return _hexitNo('unread','Could not read the exit from the server.');
    const ctx={emp:_hexitEmpById(cur.row.employeeId),policy:_hexitPolicyNow(),today:_hexitToday()};
    const g=await _hexitSettleEnrich(cur.row,ctx);
    if(g)return g;
    const b=hexitPrepareBuild(cur.row,input,session.u,session.name,hrmServerNow(),ctx);
    if(b.error)return _hexitNo('invalid',b.error,{errors:b.errors});
    return{ok:true,code:'ok',settlement:b.settlement,warnings:b.warnings};
  }catch(e){return _hexitRefused(e);}
}
function hexitPrepare(id,input,opts){
  return _hexitMutate(id,(p,c)=>hexitPrepareBuild(p,input,session.u,session.name,hrmServerNow(),c),
    {title:'Exit settlement prepared',words:(p,d)=>p.employeeName+', net '+d.settlement.net,notifyTitle:'Settlement needs approval',priority:'high',done:'Settlement saved. A second person must approve it.'},
    Object.assign({enrich:_hexitSettleEnrich},opts||{}));
}
function hexitApprove(id,note,opts){
  return _hexitMutate(id,(p,c)=>hexitApproveBuild(p,note,session.u,session.name,hrmServerNow(),c),
    {title:'Exit settlement approved',words:(p,d)=>p.employeeName+', net '+d.settlement.net,priority:'normal',done:'Settlement approved.'},Object.assign({enrich:_hexitApproveEnrich},opts||{}));
}

/* the settlement panel on a case card, and the policy card (gratuity table) */
Object.assign(_hexitUi,{settle:{id:'',payFrom:'',unpaidDays:'',unpaidNote:'',piecePay:'',pieceNote:'',otherDeduction:'',otherNote:'',preview:null,previewMsg:'',busy:false},apNote:{id:'',note:''},polEdit:{text:null}});
function _hexitFigLine(box,label,value,bold,detail){
  const row=_hexitN('div');row.style.cssText='display:flex;justify-content:space-between;gap:10px;font-size:13px;padding:2px 0;'+(bold?'font-weight:700;border-top:1px solid var(--border);margin-top:3px;padding-top:4px':'');
  const l=_hexitN('span',null,label);row.appendChild(l);row.appendChild(_hexitN('span',null,value));box.appendChild(row);
  if(detail){const d=_hexitN('div',null,detail);d.style.cssText='font-size:11px;color:var(--muted);margin-bottom:2px';box.appendChild(d);}
}
function _hexitPaintFigures(host,st){
  const f=st.figures||{};
  hexitSettlementLines(f).forEach(l=>_hexitFigLine(host,l.label,(l.amount<0?'- ':'')+_hexitMoney(Math.abs(l.amount)),l.kind==='total'||l.kind==='sub',l.detail));
  (st.warnings||[]).forEach(w=>{const n=_hexitN('div',null,w);n.style.cssText='font-size:12px;margin-top:4px;color:var(--accent-warning)';host.appendChild(n);});
}
function _hexitPaintExtra(c,r,pol,emp){
  const u=_hexitUi;
  if(['clearance','settled','closed'].indexOf(r.status)<0&&!(r.settlement&&r.settlement.state))return;
  const st=r.settlement&&r.settlement.state?r.settlement:null;
  const box=_hexitN('div');box.style.cssText='margin-top:12px;padding:10px;border:1px solid var(--border);border-radius:8px';
  box.appendChild(_hexitN('div',null,'Final settlement')).style.cssText='font-weight:700;margin-bottom:6px';
  if(st){
    _hexitPaintFigures(box,st);
    const who=_hexitN('div',null,'Prepared by '+(st.preparedByName||st.preparedBy)+' · '+_hexitFmtAt(st.preparedAt)+(st.state==='approved'?' · Approved by '+(st.approvedByName||st.approvedBy)+' · '+_hexitFmtAt(st.approvedAt):' · NOT approved yet'));
    who.style.cssText='font-size:12px;color:var(--muted);margin-top:6px';box.appendChild(who);
    if(st.state==='prepared'&&r.status==='clearance'){
      const same=Number(st.net)>0&&String(st.preparedBy)===String(session.u);
      if(same)box.appendChild(_hexitN('div',null,'You prepared this settlement, so a second person (Afnan, Ammar or Mustafa) must approve it.')).style.cssText='font-size:12px;margin-top:6px;color:var(--accent-warning)';
      else{
        const row=_hexitN('div');row.style.cssText='margin-top:8px;display:flex;gap:8px;flex-wrap:wrap';
        const b=_hexitN('button','btn-primary btn-sm',u.busy?'Saving…':'Approve settlement');b.disabled=u.busy;
        b.addEventListener('click',async()=>{u.busy=true;_hexitPaint();const x=await hexitApprove(r._id,'');u.busy=false;u.msg=x.message;u.msgErr=!x.ok;await hexitReload();});
        row.appendChild(b);box.appendChild(row);
      }
    }
  }
  if(r.status==='clearance'&&(!st||st.state==='prepared')){
    const s=u.settle;
    if(s.id!==r._id){
      const b=_hexitN('button','btn-outline btn-sm',st?'Re-prepare the settlement':'Prepare the settlement');b.style.marginTop='8px';
      b.addEventListener('click',async()=>{
        Object.assign(u.settle,{id:r._id,payFrom:'',unpaidDays:'',unpaidNote:'',piecePay:'',pieceNote:'',otherDeduction:'',otherNote:'',preview:null,previewMsg:''});
        if(st&&st.input)Object.assign(u.settle,{payFrom:st.input.payFrom||'',unpaidDays:st.input.unpaidDays||'',unpaidNote:st.input.unpaidNote||'',piecePay:st.input.piecePay===undefined?'':String(st.input.piecePay),pieceNote:st.input.pieceNote||'',otherDeduction:st.input.otherDeduction||'',otherNote:st.input.otherNote||''});
        else{const g=await hexitSuggestPayFrom(r._id);if(g.ok)u.settle.payFrom=g.payFrom;else u.settle.previewMsg='Could not read the payslips to suggest the first unpaid day. Enter it by hand.';}
        _hexitPaint();
      });
      box.appendChild(b);
    }else box.appendChild(_hexitSettleForm(r,pol,emp));
  }
  if(r.status==='clearance'&&st&&st.state==='approved'){
    const note=_hexitN('div',null,hexitChecklistDone(r)?'Settlement approved and every checklist item is ticked: move the exit to Settled (write how and when it was paid).':'Settlement approved. Tick every checklist item, then move the exit to Settled.');
    note.style.cssText='font-size:12px;margin-top:6px;color:var(--muted)';box.appendChild(note);
  }
  c.appendChild(box);
}
function _hexitSettleForm(r,pol,emp){
  const u=_hexitUi,s=u.settle;
  const f=_hexitN('div');f.style.cssText='margin-top:8px';
  const r1=_hexitN('div');r1.style.cssText='display:flex;gap:10px;flex-wrap:wrap;margin-bottom:8px';
  r1.appendChild(_hexitField('First unpaid day (the day after the last PAID payslip)',_hexitInput('date',s.payFrom,v=>{s.payFrom=v;s.preview=null;})));
  const byPiece=!!emp&&emp.payType==='piecesimple';      // simple piece pay: no basic, no day rate: the pay for the pieces is typed
  if(byPiece)r1.appendChild(_hexitField('Piece pay for the unpaid days (PKR, 0 if none)',_hexitInput('number',s.piecePay,v=>{s.piecePay=v;s.preview=null;},{min:0,step:1})));
  else r1.appendChild(_hexitField('Unpaid days in that part (halves)',_hexitInput('number',s.unpaidDays,v=>{s.unpaidDays=v;s.preview=null;},{min:0,step:0.5})));
  r1.appendChild(_hexitField('Other deduction (PKR)',_hexitInput('number',s.otherDeduction,v=>{s.otherDeduction=v;s.preview=null;},{min:0,step:1})));
  f.appendChild(r1);
  if(byPiece)f.appendChild(_hexitField('What the piece pay is for (pieces cut and the price)',_hexitTextarea(s.pieceNote,'',v=>{s.pieceNote=v;s.preview=null;})));
  else f.appendChild(_hexitField('Why the days are unpaid (if any)',_hexitTextarea(s.unpaidNote,'',v=>{s.unpaidNote=v;s.preview=null;})));
  f.appendChild(_hexitField('What the other deduction is for (if any)',_hexitTextarea(s.otherNote,'',v=>{s.otherNote=v;s.preview=null;})));
  const hint=_hexitN('div',null,byPiece?'This person is paid by piece: there is no basic salary, so the pay for the unpaid days is the amount typed here (pieces x price, worked out on paper). The days only decide which payslips overlap. Advance and loan balances ('+_hexitMoney(emp&&emp.advanceBalance)+' / '+_hexitMoney(emp&&emp.loanBalance)+') are taken from the record.':'Salary is worked out from the basic on the employee record ('+_hexitMoney(emp&&emp.basicSalary)+') at basic / '+_hexitWorkingDays()+' per day. A payslip cannot end on a last working day, so this is a printed statement. Advance and loan balances ('+_hexitMoney(emp&&emp.advanceBalance)+' / '+_hexitMoney(emp&&emp.loanBalance)+') are recovered from the settlement only as far as it reaches.');
  hint.style.cssText='font-size:12px;color:var(--muted);margin-top:6px';f.appendChild(hint);
  if(s.previewMsg){const m=_hexitN('div',null,s.previewMsg);m.style.cssText='font-size:13px;margin-top:6px;color:var(--accent-danger)';f.appendChild(m);}
  const input=()=>Object.assign({payFrom:s.payFrom,unpaidDays:s.unpaidDays,unpaidNote:s.unpaidNote,otherDeduction:s.otherDeduction,otherNote:s.otherNote},byPiece?{piecePay:s.piecePay,pieceNote:s.pieceNote}:{});
  const row=_hexitN('div');row.style.cssText='display:flex;gap:8px;margin-top:8px;flex-wrap:wrap';
  const calc=_hexitN('button','btn-outline btn-sm',s.busy?'Working…':'Calculate');calc.disabled=s.busy;
  calc.addEventListener('click',async()=>{s.busy=true;s.previewMsg='';_hexitPaint();const x=await hexitPreview(r._id,input());s.busy=false;if(x.ok)s.preview=x.settlement;else{s.preview=null;s.previewMsg=x.message;}_hexitPaint();});
  const save=_hexitN('button','btn-primary btn-sm',u.busy?'Saving…':'Save settlement');save.disabled=u.busy||!s.preview;
  save.addEventListener('click',async()=>{u.busy=true;_hexitPaint();const x=await hexitPrepare(r._id,input());u.busy=false;u.msg=x.message;u.msgErr=!x.ok;if(x.ok)s.id='';else s.previewMsg=x.message;await hexitReload();});
  const no=_hexitN('button','btn-outline btn-sm','Cancel');no.addEventListener('click',()=>{s.id='';_hexitPaint();});
  row.appendChild(calc);row.appendChild(save);row.appendChild(no);f.appendChild(row);
  if(s.preview){const pv=_hexitN('div');pv.style.cssText='margin-top:8px;padding:8px;background:var(--surface-2);border-radius:6px';pv.appendChild(_hexitN('div',null,'Preview (not saved until you press Save settlement)')).style.cssText='font-size:12px;font-weight:600;margin-bottom:4px';_hexitPaintFigures(pv,s.preview);f.appendChild(pv);}
  return f;
}

/* the policy card: the gratuity table (owners edit it here) */
function _hexitPaintPolicyCard(root,pol){
  const u=_hexitUi;
  const box=_hexitN('div','card');box.style.cssText='padding:14px;margin-bottom:10px';
  box.appendChild(_hexitN('div',null,'Settlement policy')).style.cssText='font-weight:700;margin-bottom:6px';
  const canEdit=typeof _canEditPolicy==='function'&&_canEditPolicy();
  box.appendChild(_hexitN('div',null,'Gratuity table (empty = NO gratuity). One row per line: completed years, days of pay per year (for example 5,30 means: from 5 completed years, 30 days of pay for each). The app contains no statutory figure. Confirm with the accountant before filling it.')).style.cssText='font-size:12px;color:var(--muted);margin-bottom:6px';
  const cur=hexitGratuityText(pol.gratuity);
  if(u.polEdit.text===null)u.polEdit.text=cur;
  const ta=_hexitTextarea(u.polEdit.text,'(empty: no gratuity)',v=>{u.polEdit.text=v;},400);ta.rows=4;ta.disabled=!canEdit;box.appendChild(ta);
  if(canEdit){
    const b=_hexitN('button','btn-outline btn-sm','Save gratuity table');b.style.marginTop='6px';
    b.addEventListener('click',async()=>{
      const pr=hexitGratuityParse(u.polEdit.text);
      if(!pr.ok){u.msg=pr.error;u.msgErr=true;_hexitPaint();return;}
      if(J_(pr.rows)===J_(pol.gratuity)){u.msg='No change.';u.msgErr=false;_hexitPaint();return;}
      const reason=typeof prompt==='function'?prompt('Change the gratuity table?\n'+J_(pol.gratuity)+' -> '+J_(pr.rows)+'\n\nThis notifies all employees. Reason:',''):'';
      if(!reason||!reason.trim()){u.msg='Reason needed. Nothing was saved.';u.msgErr=true;_hexitPaint();return;}
      try{await _persistPolicyChange('gratuityRule',pol.gratuity,pr.rows,reason.trim(),{summary:pr.rows.length?pr.rows.length+' gratuity row(s)':'no gratuity'});u.msg='Gratuity table saved.';u.msgErr=false;u.polEdit.text=null;}
      catch(e){u.msg='Save failed: '+((e&&e.message)||e);u.msgErr=true;}
      _hexitPaint();
    });
    box.appendChild(b);
  }else box.appendChild(_hexitN('div',null,'Only Afnan and Ammar can change the policy.')).style.cssText='font-size:12px;margin-top:6px;color:var(--muted)';
  if(pol.invalid.indexOf('gratuityRule')>=0)box.appendChild(_hexitN('div',null,'The stored gratuity table has a bad row, so NO gratuity is paid until it is fixed.')).style.cssText='font-size:12px;margin-top:6px;color:var(--accent-danger)';
  root.appendChild(box);
}
function J_(v){return JSON.stringify(v);}

/* ── phase 3: close the exit, the printed statement, and the rehire guard ── */

/* Close exit: settled -> closed, and the person becomes INACTIVE in the SAME transaction (never one without the other). Only when the settlement is approved, every checklist item is ticked, the
   last working day has PASSED (today is after it), and, while a loan or an advance is still outstanding after the settlement, a note of 10+ characters says what happens to the balance.
   It does not zero the loan or advance balance on the employee record and it does not disable the person's login: both are decisions for the owner (named in the PR). */
function hexitCloseBuild(prev,note,by,byName,at,ctx){
  ctx=ctx||{};
  if(!prev||typeof prev!=='object'||HEXIT_STATUSES.indexOf(prev.status)<0)return{error:'There is nothing to close.'};
  if(!hexitCan(by))return{error:'Only Afnan, Ammar and Mustafa can close an exit.'};
  const pol=ctx.policy||hexitPolicy({});
  if(!pol.active)return{error:'Employee exit is switched off. An owner turns it on in Policy Engine (Employee Exit Active).'};
  if(prev.status!=='settled')return{error:'Only a settled exit can be closed (this one is '+hexitStatusLabel(prev.status)+').'};
  const st=prev.settlement;
  if(!st||st.state!=='approved')return{error:'The final settlement must be approved before the exit is closed.'};
  if(!hexitChecklistDone(prev))return{error:'Every checklist item must be ticked before the exit is closed.'};
  if(!ctx.emp)return{error:'The employee record could not be found, so the person cannot be made inactive. Reload the page.'};
  if(!_hexitIsDay(ctx.today))return{error:'Today\'s date could not be read.'};
  if(ctx.today<=prev.lastWorkingDay)return{error:'The last working day is '+prev.lastWorkingDay+'. The exit can be closed after it has passed.'};
  const n=_hexitClean(note);
  if(n.length>HEXIT_NOTE_MAX)return{error:'The note can be at most '+HEXIT_NOTE_MAX+' characters.'};
  const fig=st.figures||{};
  const left=Math.round(Number(fig.loan&&fig.loan.outstanding)||0)+Math.round(Number(fig.advance&&fig.advance.outstanding)||0);
  if(left>0&&n.length<HEXIT_NOTE_MIN)return{error:'A balance of '+left+' is still outstanding after the settlement. Write what happens to it (at least '+HEXIT_NOTE_MIN+' characters).'};
  const data=_hexitStamp(prev,{status:'closed'},_hexitAuditRow('status:closed',n,by,byName,at),at);
  if(!data)return{error:'This exit has been changed too many times ('+HEXIT_AUDIT_MAX+' history rows). Ask an owner.'};
  const empPatch={status:'inactive',deactivatedReason:'exit: '+prev.type,deactivatedAt:Number(at)||0,exitDate:prev.lastWorkingDay,updatedAt:Number(at)||0};
  return{data,empPatch};
}
function hexitClose(id,note,opts){
  opts=Object.assign({},opts||{});
  opts.alsoInTx=async(tx,p,b)=>{tx.update(doc(db,'employees',p.employeeId),b.empPatch);};
  const saved=_hexitMutate(id,(p,c)=>hexitCloseBuild(p,note,session.u,session.name,hrmServerNow(),c),
    {title:'Exit closed',words:(p)=>p.employeeName+' closed and made inactive (last working day '+p.lastWorkingDay+')',notifyTitle:'Exit closed',priority:'high',done:'Exit closed. The person is now inactive.'},opts);
  if(typeof rjlOn!=='function'||!rjlOn())return saved;
  return saved.then(r=>r.ok?Object.assign(r,{roles:rjlAfterClose(r.data.employeeId)}):r);   // js/roles-join-leave.js: asked only after the close is saved, not waited for
}

/* The REHIRE / PAYROLL guard. While the switch is ON, a payslip or payroll for an exited person is refused when (a) the pay period starts AFTER the last working day, or (b) a settlement is
   prepared or approved and the period reaches the days it pays (period end on or after payFrom): payroll would pay them twice. Lifted by voiding the exit (a person who stays). Pure. */
function hexitPayrollBlock(exitRow,period,pol){
  if(!pol||!pol.active)return null;
  if(!exitRow||typeof exitRow!=='object'||exitRow.status==='void'||HEXIT_STATUSES.indexOf(exitRow.status)<0)return null;
  if(!period||!_hexitIsDay(period.periodStart)||!_hexitIsDay(period.periodEnd))return null;
  const who=exitRow.employeeName||'This person';
  if(_hexitIsDay(exitRow.lastWorkingDay)&&period.periodStart>exitRow.lastWorkingDay)
    return{code:'exit-after-lwd',message:who+' has an exit with the last working day '+exitRow.lastWorkingDay+'. A pay period that starts after it ('+period.periodStart+') cannot be paid. To keep paying this person, void the exit first.'};
  const st=exitRow.settlement;
  const pf=st&&(st.state==='prepared'||st.state==='approved')&&st.figures?st.figures.payFrom:'';
  if(_hexitIsDay(pf)&&period.periodEnd>=pf)
    return{code:'exit-settlement',message:who+' has a final settlement that already pays from '+pf+'. A payslip for a period reaching '+pf+' or later would pay those days twice. Void the exit to pay normally.'};
  return null;
}
// null when the person may be paid for the period; {code,message} when not. The switch OFF = null (nothing is read). The exit unread = refused (fail closed).
async function hexitPayrollGuard(empId,period){
  try{
    if(!hexitActiveNow())return null;
    const cur=await hexitLoadOne(empId);
    if(cur.unread)return{code:'exit-unread',message:'The employee exit record could not be read from the server, so this payslip was not saved. Try again when the connection is back.'};
    return hexitPayrollBlock(cur.row,period,_hexitPolicyNow());
  }catch(e){return{code:'exit-unread',message:'The employee exit record could not be read, so this payslip was not saved.'};}
}
// payroll for a whole period: the ids of people it must leave out ({ids:Set, blocks:[{employeeId,employeeName,message}]}). Throws when the exits cannot be read while the switch is ON.
async function hexitBlockedSet(period){
  const out={ids:new Set(),blocks:[]};
  if(!hexitActiveNow())return out;
  const all=await hexitLoadAll();
  if(all.unread)throw new Error('The employee exit records could not be read from the server, so payroll was not calculated. Try again when the connection is back.');
  const pol=_hexitPolicyNow();
  all.rows.forEach(r=>{const b=hexitPayrollBlock(r,period,pol);if(b){out.ids.add(r._id);out.blocks.push({employeeId:r._id,employeeName:r.employeeName||'',message:b.message});}});
  return out;
}

/* The printed statement: every figure is the stored settlement snapshot; nothing is recomputed. */
function _hexitPk(n){const v=Math.round(Number(n)||0);return(v<0?'- ':'')+'PKR '+Math.abs(v).toLocaleString('en-US');}
function hexitStatementData(row,emp,issuedBy,issuedDate){
  const st=row&&row.settlement&&row.settlement.figures?row.settlement:null;
  if(!st)return null;
  const f=st.figures;
  const lines=hexitSettlementLines(f).map(l=>({label:l.label,detail:l.detail,kind:l.kind,amount:l.amount,amountText:_hexitPk(l.amount)}));
  const out=[];
  if(f.advance&&f.advance.outstanding>0)out.push('Advance still outstanding after the settlement: '+_hexitPk(f.advance.outstanding)+'.');
  if(f.loan&&f.loan.outstanding>0)out.push('Loan still outstanding after the settlement: '+_hexitPk(f.loan.outstanding)+'.');
  out.push('Unused leave is not paid out.');
  if(f.gratuity&&f.gratuity.note&&!(f.gratuity.amount>0))out.push('Gratuity: '+f.gratuity.note);
  const cl=(Array.isArray(row.checklist)?row.checklist:[]).map(c=>({label:c.label,done:c.done===true,who:c.byName||c.by||'',when:_hexitFmtAt(c.at),note:c.note||''}));
  return{
    documentNumber:'EXIT-'+(row._id||row.employeeId||''),employeeName:row.employeeName||'',employeeCode:(emp&&(emp.empCode||emp.code||emp.employeeId))||'',designation:(emp&&(emp.designation||emp.role||emp.jobTitle))||'',
    joinDate:(emp&&emp.joinDate)||'',typeLabel:hexitTypeLabel(row.type),noticeGivenDate:row.noticeGivenDate,lastWorkingDay:row.lastWorkingDay,reason:row.reason,statusLabel:hexitStatusLabel(row.status),
    approved:st.state==='approved',lines,net:st.net,netText:_hexitPk(st.net),outstanding:out,warnings:Array.isArray(st.warnings)?st.warnings.map(String):[],
    accountantNote:'Confirm every figure, and any gratuity or notice-pay entitlement, with the accountant before paying. This statement shows only what the company policy settings and the employee record say.',
    checklist:cl,preparedBy:st.preparedByName||'',approvedBy:st.approvedByName||'',issuedBy:issuedBy||'',issuedDate:issuedDate||''
  };
}
async function hexitPrintStatement(id){
  try{
    if(!hexitCanManage())return _hexitNo('forbidden','Only Afnan, Ammar and Mustafa can print a settlement.');
    const cur=await hexitLoadOne(id);
    if(cur.unread)return _hexitNo('unread','Could not read the exit from the server.');
    if(!cur.row)return _hexitNo('missing','That exit no longer exists.');
    const data=hexitStatementData(cur.row,_hexitEmpById(cur.row.employeeId),session.name,new Date(Date.now()+5*3600000).toISOString().slice(0,10));
    if(!data)return _hexitNo('invalid','There is no settlement to print yet. Prepare it first.');
    if(typeof window==='undefined'||typeof window.printDocument!=='function')return _hexitNo('failed','The print engine is not loaded.');
    if(await window.printDocument({type:'exit-settlement',filename:'exit-settlement-'+String(cur.row.employeeName||id).replace(/[^A-Za-z0-9]+/g,'-').slice(0,40)+'.pdf',data})===false)return _hexitNo('failed','Could not print: the PDF was not made.');
    return{ok:true,code:'ok',message:'Settlement statement opened.'};
  }catch(e){return _hexitNo('failed','Could not print: '+String((e&&e.message)||e));}
}


if(typeof module!=='undefined'&&module.exports){
  module.exports={
    HEXIT_USERS,HEXIT_TYPES,HEXIT_TYPE_LABEL,HEXIT_STATUSES,HEXIT_NEXT,HEXIT_CHECK,HEXIT_POLICY_KEYS,HEXIT_AUDIT_MAX,HEXIT_NOTE_MIN,HEXIT_REASON_MIN,
    hexitCan,hexitCanManage,hexitTypeLabel,hexitStatusLabel,hexitPolicy,hexitActiveNow,hexitChecklistNew,hexitValidate,hexitBuild,hexitEditBuild,hexitStatusBuild,hexitTickBuild,hexitChecklistDone,
    hexitLoadAll,hexitLoadOne,hexitRows,hexitRowOf,hexitStart,hexitEdit,hexitMove,hexitTick,renderExitsPage,hexitAfterRender,hexitReload,
    hexitGratuityRule,hexitGratuityText,hexitGratuityParse,hexitCountPayDays,hexitYearsOfService,hexitSettle,hexitSettlementLines,hexitSlipConflicts,hexitDefaultPayFrom,hexitPrepareBuild,hexitApproveBuild,
    hexitPrepare,hexitApprove,hexitPreview,hexitSuggestPayFrom,
    hexitCloseBuild,hexitClose,hexitPayrollBlock,hexitPayrollGuard,hexitBlockedSet,hexitStatementData,hexitPrintStatement
  };
}
