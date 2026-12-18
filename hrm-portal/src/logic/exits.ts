// @ts-nocheck
/* Port of the pure parts of js/hrm-exit.js (policy, validation, builders, checklist, gratuity rule, close builder).
   Kept line-for-line so it can be diffed against the original; tests/exits.parity.test.ts compares both over many inputs.
   Not ported (stay in the main app until Phase 7): settlement figures, prepare/approve, printed statement, payroll guard. */
export const HEXIT_USERS=['afnan','ammar','mustafa'];
export const HEXIT_TYPES=['resignation','termination','end_of_contract','other'];
export const HEXIT_TYPE_LABEL={resignation:'Resignation',termination:'Termination',end_of_contract:'End of contract',other:'Other'};
export const HEXIT_STATUSES=['draft','notice','clearance','settled','closed','void'];
export const HEXIT_STATUS_LABEL={draft:'Draft',notice:'Notice period',clearance:'Clearance',settled:'Settled',closed:'Closed',void:'Void'};
/* the moves: the SAME table is in firestore.rules (hexitMoveOk). Phase 3 adds settled -> closed and closed -> void. */
export const HEXIT_NEXT={draft:['notice','void'],notice:['clearance','void'],clearance:['settled','void'],settled:['closed','void'],closed:['void'],void:['draft']};
export const HEXIT_CHECK=[
  {key:'loans',label:'Loans cleared'},
  {key:'advances',label:'Advances cleared'},
  {key:'store',label:'Store items returned'},
  {key:'idcard',label:'ID card returned'},
  {key:'keys',label:'Keys / locker returned'},
  {key:'other',label:'Other (write what in the note)'}
];
export const HEXIT_REASON_MIN=5,HEXIT_REASON_MAX=300,HEXIT_NOTE_MIN=10,HEXIT_NOTE_MAX=300,HEXIT_ITEM_NOTE_MAX=200,HEXIT_AUDIT_MAX=80;
export const HEXIT_POLICY_KEYS=['exitActive','exitNoticeDays','leaveEncashOnExit','gratuityRule'];

export function hexitCan(u){return HEXIT_USERS.indexOf(String(u==null?'':u))>=0;}
export function hexitTypeLabel(t){return HEXIT_TYPE_LABEL[t]||String(t||'');}
export function hexitStatusLabel(s){return HEXIT_STATUS_LABEL[s]||String(s||'');}

/* ───────────── days (Karachi calendar days as plain YYYY-MM-DD text; no device clock, no time zone maths) ───────────── */
function _hexitIsDay(s){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const d=new Date(Date.UTC(+s.slice(0,4),+s.slice(5,7)-1,+s.slice(8,10)));
  return d.getUTCFullYear()===+s.slice(0,4)&&d.getUTCMonth()===+s.slice(5,7)-1&&d.getUTCDate()===+s.slice(8,10);
}
function _hexitNum(s){return Date.UTC(+s.slice(0,4),+s.slice(5,7)-1,+s.slice(8,10))/86400000;}
function _hexitKey(n){return new Date(n*86400000).toISOString().slice(0,10);}
function _hexitAdd(s,n){return _hexitKey(_hexitNum(s)+n);}
function _hexitToday(){return _hexitKey(Math.floor((Date.now()+5*3600000)/86400000));}
function _hexitClean(s){return typeof s==='string'?s.replace(/\s+/g,' ').trim():'';}

/* ───────────── the policy ─────────────
   hexitPolicy(hrm_policies/main) -> {active, noticeDays, invalid}. noticeDays is a whole number 0..365; blank, 0 or a bad value is 0 = "not set" (a bad one is named in `invalid`). */
export function hexitPolicy(p){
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
  return{active:p.exitActive===true,noticeDays,invalid,leaveEncash:p.leaveEncashOnExit===true,gratuity:g.rows};
}
/* The gratuity policy TABLE: an array of {minYears, daysPerYear}. Empty or missing = NO gratuity (the default). A row says: a person with at least minYears COMPLETED years of
   service gets daysPerYear days of pay for each completed year. The row with the highest minYears the person reaches applies. No figure is built in: the owner and the
   accountant fill the table. A table with ANY bad row is not used at all (rows [], invalid true) so a typo can never pay a wrong figure. */
export function hexitGratuityRule(v){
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
export function hexitGratuityText(rows){return(Array.isArray(rows)?rows:[]).map(r=>r.minYears+','+r.daysPerYear).join('\n');}
export function hexitGratuityParse(text){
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
/* ───────────── the document: validate and build ───────────── */
export function hexitChecklistNew(){return HEXIT_CHECK.map(c=>({key:c.key,label:c.label,done:false,by:'',byName:'',at:0,note:''}));}
function _hexitLive(r){return!!r&&r.status!=='void';}

/* hexitValidate(input, ctx): input = {type, noticeGivenDate, lastWorkingDay, reason, noticeNote}; ctx = {emp, policy (hexitPolicy), today, existing (the person's exit doc or null)}.
   Strict: every problem is listed. Returns {ok, errors, value}. */
export function hexitValidate(input,ctx){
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
export function hexitBuild(emp,input,by,byName,at,ctx){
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
export function hexitEditBuild(prev,input,by,byName,at,ctx){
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
export function hexitStatusBuild(prev,to,note,by,byName,at,ctx){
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
export function hexitTickBuild(prev,key,done,note,by,byName,at,ctx){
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
export function hexitChecklistDone(prev){
  const l=prev&&Array.isArray(prev.checklist)?prev.checklist:[];
  return l.length===HEXIT_CHECK.length&&l.every(x=>x&&x.done===true);
}

/* ───────────── reading and saving (Firestore) ───────────── */

/* Close exit: settled -> closed, and the person becomes INACTIVE in the SAME transaction (never one without the other). Only when the settlement is approved, every checklist item is ticked, the
   last working day has PASSED (today is after it), and, while a loan or an advance is still outstanding after the settlement, a note of 10+ characters says what happens to the balance.
   It does not zero the loan or advance balance on the employee record and it does not disable the person's login: both are decisions for the owner (named in the PR). */
export function hexitCloseBuild(prev,note,by,byName,at,ctx){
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
