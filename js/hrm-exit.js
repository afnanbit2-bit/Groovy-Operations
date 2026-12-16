/* Groovy Operations — hrm-exit.js (Employee exit, Dec 2026)
   The plan: /mnt/project-files/hrm/hrm-build-plans-1.md section B (owner sign-off: Ammar, 16 Dec 2026: "Create it", then "do not stop, get everything sorted one after the other").
   Design references only (GPL, never copied): frappe/hrms employee_separation and full_and_final_statement (a clearance activity list; payable and receivable rows with a net).
   Plain classic script, NO import/export. Every top-level name is `hexit` / `HEXIT_` / `_hexit`. Node-requireable (the tests load it directly).
   Loaded right AFTER js/hrm-leave.js. js/hrm.js, js/payroll-individual.js and js/shared.js call everything here behind `typeof`, so without this file nothing changes.

   THE WHOLE FEATURE IS BEHIND A POLICY SWITCH: hrm_policies/main.exitActive (default OFF). While it is OFF no exit can be started or changed, nothing is read from
   `employee_exits`, no payroll path asks about exits, and payroll, payslips and attendance are byte-identical to before.

   NO NUMBER IN THIS FILE IS A LEGAL ENTITLEMENT. The notice period is a policy key (exitNoticeDays, whole days, 0 = "not set"). Leave encashment on exit is OFF unless the
   policy key leaveEncashOnExit is true. Gratuity is paid ONLY from the policy table gratuityRule (empty = no gratuity); the app asserts no statutory figure and says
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
   The employee's own `status` is NOT changed by starting or progressing an exit: the person stays `active` (so every existing filter and payroll path behaves as before)
   until a deliberate "Close exit" action (phase 3), which is never automatic.
   Who: afnan, ammar, mustafa (HEXIT_USERS = HLEAVE_USERS = firestore.rules isHrmExcuser(), by EMAIL; held equal by tests/hrm-exit.test.js). */

const HEXIT_USERS=['afnan','ammar','mustafa'];
const HEXIT_TYPES=['resignation','termination','end_of_contract','other'];
const HEXIT_TYPE_LABEL={resignation:'Resignation',termination:'Termination',end_of_contract:'End of contract',other:'Other'};
const HEXIT_STATUSES=['draft','notice','clearance','settled','closed','void'];
const HEXIT_STATUS_LABEL={draft:'Draft',notice:'Notice period',clearance:'Clearance',settled:'Settled',closed:'Closed',void:'Void'};
/* the moves: the SAME table is in firestore.rules (hexitMoveOk). Phase 2 adds clearance -> settled, phase 3 adds settled -> closed and closed -> void. */
const HEXIT_NEXT={draft:['notice','void'],notice:['clearance','void'],clearance:['void'],settled:[],closed:[],void:['draft']};
const HEXIT_CHECK=[
  {key:'loans',label:'Loans cleared'},
  {key:'advances',label:'Advances cleared'},
  {key:'store',label:'Store items returned'},
  {key:'idcard',label:'ID card returned'},
  {key:'keys',label:'Keys / locker returned'},
  {key:'other',label:'Other (write what in the note)'}
];
const HEXIT_REASON_MIN=5,HEXIT_REASON_MAX=300,HEXIT_NOTE_MIN=10,HEXIT_NOTE_MAX=300,HEXIT_ITEM_NOTE_MAX=200,HEXIT_AUDIT_MAX=80;
const HEXIT_POLICY_KEYS=['exitActive','exitNoticeDays'];

function hexitCan(u){return HEXIT_USERS.indexOf(String(u==null?'':u))>=0;}
function hexitCanManage(){return typeof session!=='undefined'&&!!session&&hexitCan(session.u);}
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
  return{active:p.exitActive===true,noticeDays,invalid};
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
  if((HEXIT_NEXT[prev.status]||[]).indexOf(to)<0)return{error:'An exit that is '+hexitStatusLabel(prev.status)+' cannot move to '+hexitStatusLabel(to)+'.'};
  const n=_hexitClean(note);
  if(n.length>HEXIT_NOTE_MAX)return{error:'The note can be at most '+HEXIT_NOTE_MAX+' characters.'};
  if(to==='void'&&n.length<HEXIT_NOTE_MIN)return{error:'Write why this exit is void (at least '+HEXIT_NOTE_MIN+' characters): it is kept as the record.'};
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
  return/permission|insufficient/i.test(m)?_hexitNo('refused','Not saved: the rules do not allow it yet (firestore.rules needs publishing in the Firebase Console).'):_hexitNo('failed','Not saved: '+(m||'try again'));
}
function _hexitApprovers(except){return HEXIT_USERS.filter(u=>u!==except);}
async function _hexitAfter(logTitle,words,notifyTitle,notifyMsg,relatedId,priority){
  try{if(typeof logActivity==='function')await logActivity(logTitle,words);}catch(e){}
  try{if(typeof _hrmNotify==='function'&&typeof session!=='undefined'&&session)for(const u of _hexitApprovers(session.u))await _hrmNotify({type:'exit',title:notifyTitle,message:notifyMsg,forUser:u,relatedTo:'exit:'+relatedId,priority:priority||'normal',actionRequired:false,actionUrl:'hrm-exits'});}catch(e){}
}

/* Start an exit for a person. Returns {ok, code, message, id, data}; never throws. Reads this person's exit from the server first, writes ONE document, tells the others. */
async function hexitStart(empId,input){
  try{
    if(!hexitCanManage())return _hexitNo('forbidden','Only Afnan, Ammar and Mustafa can start an exit.');
    const emp=_hexitEmpById(empId);
    if(!emp)return _hexitNo('missing','Pick a person.');
    if(_hexitBusy['new|'+empId])return _hexitNo('busy','An exit for this person is already being saved.');
    _hexitBusy['new|'+empId]=true;
    try{
      const cur=await hexitLoadOne(empId);
      if(cur.unread)return _hexitNo('unread',"Could not read this person's exit from the server, so it cannot be checked that there is none yet. Nothing was saved. Try again when the connection is back.");
      if(cur.row&&cur.row.status==='void')return _hexitNo('void-exists','This person has a void exit. Open it and use "Reopen" instead of starting another.');
      const b=hexitBuild(emp,input,session.u,session.name,Date.now(),{policy:_hexitPolicyNow(),today:_hexitToday(),existing:cur.row});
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
  try{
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
      const pre=build(prev,ctx);
      if(pre.error)return _hexitNo('invalid',pre.error);
      if(typeof opts.before==='function'){const g=await opts.before(prev,pre,ctx);if(g&&g.ok===false)return g;}
      let built=null;
      await runTransaction(db,async tx=>{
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
  return _hexitMutate(id,(p,c)=>hexitEditBuild(p,input,session.u,session.name,Date.now(),c),
    {title:'Exit edited',words:(p,d)=>p.employeeName+', last working day '+d.lastWorkingDay,done:'Details saved.'},opts);
}
function hexitMove(id,to,note,opts){
  return _hexitMutate(id,(p,c)=>hexitStatusBuild(p,to,note,session.u,session.name,Date.now(),c),
    {title:'Exit '+to,words:(p)=>p.employeeName+' moved to '+hexitStatusLabel(to),notifyTitle:'Exit '+hexitStatusLabel(to).toLowerCase(),priority:to==='void'?'high':'normal',done:'Exit moved to '+hexitStatusLabel(to)+'.'},opts);
}
function hexitTick(id,key,done,note,opts){
  return _hexitMutate(id,(p,c)=>hexitTickBuild(p,key,done,note,session.u,session.name,Date.now(),c),
    {title:'Exit checklist',words:(p)=>p.employeeName+': '+key+(done?' cleared':' un-ticked'),done:done?'Ticked.':'Un-ticked.'},opts);
}

/* ───────────── the page ─────────────
   Built with createElement + textContent only: no staff-controlled text is ever put in a page as markup. */
const _hexitUi={tab:'open',rows:null,unread:false,loading:false,busy:false,msg:'',msgErr:false,open:'',seq:0,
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
  [['open','In progress'+(nOpen?' ('+nOpen+')':'')],['done','Closed'],['void','Void'],['new','Start an exit']].forEach(t=>{
    const b=_hexitN('button',u.tab===t[0]?'btn-primary':'btn-outline',t[1]);
    b.addEventListener('click',()=>{u.tab=t[0];u.msg='';u.open='';_hexitPaint();});tabs.appendChild(b);
  });
  root.appendChild(tabs);
  if(u.msg){const m=_hexitN('div',null,u.msg);m.style.cssText='margin-bottom:10px;font-weight:600;color:'+(u.msgErr?'var(--accent-danger)':'var(--accent-success)');root.appendChild(m);}
  if(u.tab==='new'){_hexitPaintNew(root,pol);return;}
  if(u.loading&&!u.rows){root.appendChild(_hexitN('div','empty','Loading…'));return;}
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
    const label=to==='void'?'Void this exit':(r.status==='void'?'Reopen as a draft':(to==='notice'?'Move to notice period':to==='clearance'?'Start clearance':'Move to '+hexitStatusLabel(to)));
    const b=_hexitN('button',to==='void'?'btn-outline btn-sm':'btn-primary btn-sm',label);
    b.addEventListener('click',()=>{u.box={id:r._id,action:to,note:''};u.msg='';_hexitPaint();});
    row.appendChild(b);
  });
  if(r.status==='draft'||r.status==='notice'){
    const b=_hexitN('button','btn-outline btn-sm','Edit details');
    b.addEventListener('click',()=>{u.edit={id:r._id,type:r.type,noticeGivenDate:r.noticeGivenDate,lastWorkingDay:r.lastWorkingDay,reason:r.reason,noticeNote:r.noticeNote||''};_hexitPaint();});
    row.appendChild(b);
  }
  if(row.childNodes.length)c.appendChild(row);
}
function _hexitMoveBox(r){
  const u=_hexitUi,b=u.box;
  const box=_hexitN('div');box.style.cssText='margin-top:10px;padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--surface-2)';
  const need=b.action==='void';
  box.appendChild(_hexitN('div',null,need?'Void this exit. Write why (at least '+HEXIT_NOTE_MIN+' characters): it is kept as the record. Nothing is deleted.':'Move this exit to '+hexitStatusLabel(b.action)+'. A note is optional.')).style.cssText='font-size:13px;font-weight:600;margin-bottom:6px';
  box.appendChild(_hexitTextarea(b.note,need?'Reason (required)':'Note (optional)',v=>{b.note=v;}));
  const foot=_hexitN('div');foot.style.cssText='display:flex;gap:8px;margin-top:8px';
  const go=_hexitN('button','btn-primary btn-sm',u.busy?'Saving…':'Confirm');go.disabled=u.busy;
  go.addEventListener('click',async()=>{u.busy=true;_hexitPaint();const x=await hexitMove(r._id,b.action,b.note);u.busy=false;u.msg=x.message;u.msgErr=!x.ok;if(x.ok)u.box={id:'',action:'',note:''};await hexitReload();});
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

/* ── @@PHASE2@@ (final settlement) ── */
/* ── @@PHASE3@@ (close exit, printed statement, rehire guard) ── */

if(typeof module!=='undefined'&&module.exports){
  module.exports={
    HEXIT_USERS,HEXIT_TYPES,HEXIT_TYPE_LABEL,HEXIT_STATUSES,HEXIT_NEXT,HEXIT_CHECK,HEXIT_POLICY_KEYS,HEXIT_AUDIT_MAX,HEXIT_NOTE_MIN,HEXIT_REASON_MIN,
    hexitCan,hexitCanManage,hexitTypeLabel,hexitStatusLabel,hexitPolicy,hexitActiveNow,hexitChecklistNew,hexitValidate,hexitBuild,hexitEditBuild,hexitStatusBuild,hexitTickBuild,hexitChecklistDone,
    hexitLoadAll,hexitLoadOne,hexitRows,hexitRowOf,hexitStart,hexitEdit,hexitMove,hexitTick,renderExitsPage,hexitAfterRender,hexitReload
  };
}
