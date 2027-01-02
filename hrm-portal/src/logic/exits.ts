// @ts-nocheck
/* Port of the pure parts of js/hrm-exit.js (policy, validation, builders, checklist, gratuity rule, close builder).
   Kept line-for-line so it can be diffed against the original; tests/exits.parity.test.ts compares both over many inputs.
   Phase 7 adds the settlement figures, prepare/approve builders, slip-conflict check and the pure payroll block. Not ported: the printed statement. */
import { rolHas } from '@/auth/rolesTable'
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
export const HEXIT_PIECE_MAX=10000000,HEXIT_REASON_MIN=5,HEXIT_REASON_MAX=300,HEXIT_NOTE_MIN=10,HEXIT_NOTE_MAX=300,HEXIT_ITEM_NOTE_MAX=200,HEXIT_AUDIT_MAX=80;
export const HEXIT_POLICY_KEYS=['exitActive','exitNoticeDays','gratuityRule'];

/* `codes` = the actor's roles (ctx.codes in the builds): the main app reads them from its session instead. */
export function hexitCan(u,codes:readonly string[]=[]){return HEXIT_USERS.indexOf(String(u==null?'':u))>=0||rolHas(codes,'own','opm','hra');}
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
  return{active:p.exitActive===true,noticeDays,invalid,gratuity:g.rows};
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
  if(!hexitCan(by,ctx&&ctx.codes))return{error:'Only Afnan, Ammar and Mustafa can start an exit.'};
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
  if(!hexitCan(by,ctx&&ctx.codes))return{error:'Only Afnan, Ammar and Mustafa can change an exit.'};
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
  if(!hexitCan(by,ctx&&ctx.codes))return{error:'Only Afnan, Ammar and Mustafa can change an exit.'};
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
  if(!hexitCan(by,ctx&&ctx.codes))return{error:'Only Afnan, Ammar and Mustafa can clear an exit.'};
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
  if(!hexitCan(by,ctx&&ctx.codes))return{error:'Only Afnan, Ammar and Mustafa can close an exit.'};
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


/* ───────────── Phase 7: the final settlement (ported line-for-line from js/hrm-exit.js hexitCountPayDays .. hexitApproveBuild; PURE) ───────────── */
function _hexitMonthLast(y,m){return new Date(Date.UTC(y,m,0)).getUTCDate();}
/* WORKING days payFrom..to inclusive (owner rule, 20 Dec): Monday to Saturday, never a Sunday, never a public holiday in `holidays` (array of YYYY-MM-DD); each calendar month
   counting at most `wd` (the cap applies to the number of paid days). */
export function hexitCountPayDays(from,to,wd,holidays?){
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
export function hexitYearsOfService(join,lwd){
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
   SIMPLE PIECE PAY (inp.pieceSimple === true, a person paid 'piecesimple'): no basic and no daily rate, so the pay for the unpaid days is TYPED: inp.piecePay (whole rupees, 0 to
   HEXIT_PIECE_MAX) with inp.pieceNote (what it covers, at least HEXIT_REASON_MIN characters when the amount is above 0). The days only decide which payslips conflict; unpaid days and
   gratuity do not apply. Same as js/hrm-exit.js; every other person goes through exactly the code it always did. */
export function hexitSettle(inp){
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
export function hexitSettlementLines(f){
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
export function hexitSlipConflicts(slips,payFrom,lwd){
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
export function hexitDefaultPayFrom(slips,joinDate,lwd){
  let latest='';
  (Array.isArray(slips)?slips:[]).forEach(sl=>{if(sl&&sl.status==='paid'&&_hexitIsDay(sl.periodEnd)&&sl.periodEnd>latest)latest=sl.periodEnd;});
  if(latest)return _hexitAdd(latest,1);
  if(_hexitIsDay(lwd))return lwd.slice(0,8)+'01';
  return'';
}

/* The REHIRE / PAYROLL guard. While the switch is ON, a payslip or payroll for an exited person is refused when (a) the pay period starts AFTER the last working day, or (b) a settlement is
   prepared or approved and the period reaches the days it pays (period end on or after payFrom): payroll would pay them twice. Lifted by voiding the exit (a person who stays). Pure. */
export function hexitPayrollBlock(exitRow,period,pol){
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

/* Prepare (or re-prepare, until it is approved) the final settlement. input = {payFrom, unpaidDays, unpaidNote, otherDeduction, otherNote}.
   ctx = {policy, emp, workingDays, holidays, slips}. The employee's basic salary, balances and join date are READ from the record, never typed. Returns {data, settlement} or {error}. */
export function hexitPrepareBuild(prev,input,by,byName,at,ctx){
  ctx=ctx||{};
  if(!prev||typeof prev!=='object'||HEXIT_STATUSES.indexOf(prev.status)<0)return{error:'There is nothing to settle.'};
  if(!hexitCan(by,ctx&&ctx.codes))return{error:'Only Afnan, Ammar and Mustafa can prepare a settlement.'};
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
export function hexitApproveBuild(prev,note,by,byName,at,ctx){
  ctx=ctx||{};
  if(!prev||typeof prev!=='object'||HEXIT_STATUSES.indexOf(prev.status)<0)return{error:'There is nothing to approve.'};
  if(!hexitCan(by,ctx&&ctx.codes))return{error:'Only Afnan, Ammar and Mustafa can approve a settlement.'};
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
