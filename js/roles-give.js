/* Groovy Operations — roles-give.js (Roles, not names: step 4)
   The rules for giving, covering and ending a role: one copy, asked by the screens before they send and by the server
   before it saves (netlify/lib/roles-server-core.js). Plain classic script: NO import/export, no DOM, no database, no
   session, no clock (`now` is handed in, epoch ms). Everything is prefixed `rog` / `ROG`. Loaded after js/roles-core.js.
   The HR portal's copy is GENERATED: run the generator after any change here (which and how: docs/claude/roles.md).
   No person is named here: a caller that wants a name in an answer hands in `nameOf`. Details: docs/claude/roles.md.

   An ASSIGNMENT is a row of the server's `board` answer {id,role,employeeId,from,to,cover:null|{forEmployeeId},state} or a stored
   record {role,code,employeeId,uid,from,to,cover,closing,endedAt}. Both work everywhere below.

   Public API:
     rogCheck({codes,bootstrapOwner,self,role,target:{employeeId,login,uid?},assignments,extra,cover,from,to,now,nameOf})
         -> {ok,reason,why,has,useCover,from,to}   may this role be given? Everything after `role` may be left out but target,
         assignments and now. role: id. extra: ids ticked beside it. cover: null|{forEmployeeId,days,reason}. from/to: null = now /
         no end. why: a short key of the refusal, '' when ok. from and to in the answer are what would be stored.
     rogSeats(assignments,now)       a row for each one-holder seat: {role,holders:[employeeId],covers:[{employeeId,forEmployeeId,to}],
                                     next:[{employeeId,forEmployeeId,from,state}],state:'held'|'vacant'}. next = given, not working yet.
     rogCover({days,isOwner,reason,now})   -> {ok,end,over,reason}   now: the moment the cover starts
     rogState(assignment,now)        'active'|'scheduled'|'pending'|'ending'|'expired'. Anything unreadable is 'expired'.
     rogReason(text)                 the reason as it is stored, or null when it is too short or too long
     rogDayEnd(ms) / rogDays(a,b)    the last moment of that Pakistan day / whole Pakistan days from a to b
     rogSuggest(jobTitle,department) role ids to point at. Never ticked for anybody.
     rogLeaverSteps                  the four steps of the owner's task when somebody has left */

const _ROG_R=typeof rolByCode==='function'?{ROL_TABLE,rolByCode,rolById,rolHas,rolCanGrant,rolConflict}:require('./roles-core.js');
const ROG_DAY_MS=24*60*60*1000;
const ROG_COVER_DAYS=14;             // longer: an Owner, with a written reason
const ROG_REASON_MIN=3,ROG_REASON_MAX=300;
const _ROG_PKT=5*60*60*1000;         // Pakistan is UTC+5, no summer time
const rogLeaverSteps=Object.freeze([
  'Open work is handed over',
  'Firebase console, Authentication, Users: find the login',
  'Choose Disable account (never Delete)',
  'Test: a sign-in with that username is refused'
]);

function rogReason(v){
  const s=typeof v==='string'?v.replace(/\s+/g,' ').trim():'';
  return s.length>=ROG_REASON_MIN&&s.length<=ROG_REASON_MAX?s:null;
}
function _rogDay(ms){return Math.floor((ms+_ROG_PKT)/ROG_DAY_MS);}
function rogDayEnd(ms){return (_rogDay(ms)+1)*ROG_DAY_MS-_ROG_PKT-1;}
function rogDays(a,b){return _rogDay(b)-_rogDay(a);}
function _rogRow(a){return a?(_ROG_R.rolByCode(a.code)||_ROG_R.rolById(a.role)):null;}

// A role with no login behind it waits as pending. A label needs no login: it is active on the employee alone.
function rogState(a,now){
  const row=_rogRow(a),to=a&&(a.to===undefined?null:a.to);
  if(!row||a.endedAt||typeof a.from!=='number'||(to!==null&&typeof to!=='number'))return 'expired';
  if(a.closing||a.state==='ending')return 'ending';
  if(to!==null&&to<=now)return 'expired';
  if(a.state==='pending'||(a.uid===null&&row.kind!=='label'))return 'pending';
  return a.from>now?'scheduled':'active';
}
// Given and not over: it blocks a seat and counts for a forbidden pair, though it may not work yet.
function _rogCounts(a,now){const s=rogState(a,now);return s==='active'||s==='scheduled'||s==='pending';}

// The end is the end of that Pakistan day.
function rogCover(o){
  const days=o&&o.days,over=Number.isInteger(days)&&days>ROG_COVER_DAYS;
  if(!Number.isInteger(days)||days<1)return{ok:false,end:null,over:false,reason:'Choose how many days the cover lasts'};
  const end=rogDayEnd(o.now+days*ROG_DAY_MS);
  if(over&&!o.isOwner)return{ok:false,end,over,reason:'Cover is up to '+ROG_COVER_DAYS+' days. Only an owner can extend it, with a written reason'};
  if(over&&!rogReason(o.reason))return{ok:false,end,over,reason:'Cover is up to '+ROG_COVER_DAYS+' days. Write the reason for the longer cover'};
  return{ok:true,end,over,reason:''};
}

function rogCheck(o){
  const row=_ROG_R.rolById(o.role),now=o.now,cover=o.cover||null,target=o.target||{};
  const no=(why,reason,more)=>Object.assign({ok:false,reason,why,has:false,useCover:false,from:null,to:null},more);
  if(!row)return no('unknown','Unknown role');
  if(!row.grantable)return no('closed','This role cannot be given yet');
  const codes=(Array.isArray(o.codes)?o.codes:[]).concat(o.bootstrapOwner?['own']:[]),isOwner=_ROG_R.rolHas(codes,'own');
  const all=(o.assignments||[]).filter(a=>_rogCounts(a,now));
  // By person: a second login of the same person gets around nothing.
  const theirs=a=>(!!target.employeeId&&a.employeeId===target.employeeId)||(!!target.uid&&a.uid===target.uid);
  const same=all.filter(a=>_rogRow(a)===row),held=same.filter(a=>!a.cover);
  const name=a=>(typeof o.nameOf==='function'&&o.nameOf(a.employeeId))||'another person';
  if(!cover&&held.some(theirs))return no('has','Already holds this role',{has:true});
  if(!_ROG_R.rolCanGrant(codes,row.code,{self:false}))return no('right',row.grantedBy.length===1?'Only an owner can give this role':'You may not give this role');
  if(!_ROG_R.rolCanGrant(codes,row.code,{self:!!o.self}))return no('self','You cannot give a role to yourself');
  // Recording somebody else first would end the built-in standing of the one doing it.
  if(o.bootstrapOwner&&row.code==='own'&&!o.self)return no('first','Record your own Owner role first');
  const person=all.filter(theirs).map(a=>_rogRow(a).code).concat((o.extra||[]).map(id=>(_ROG_R.rolById(id)||{}).code));
  const clash=_ROG_R.rolConflict(person.concat(row.code));
  if(clash&&clash.includes(row.code))return no('conflict','One person cannot be both '+clash.map(c=>_ROG_R.rolByCode(c).label).join(' and '));
  if(!cover&&row.one&&held.length){
    const h=held.find(a=>rogState(a,now)==='active');
    return h?no('held','Held by '+name(h)+'. One holder at a time: remove it first, or use Cover',{useCover:true})
      :no('held','Already given to '+name(held[0])+', not started yet. One holder at a time: remove it first');
  }
  // Dates. A start picked as today's date is now.
  const from=o.from===undefined||o.from===null||(typeof o.from==='number'&&o.from<=now&&rogDays(o.from,now)===0)?now:o.from;
  if(typeof from!=='number'||!Number.isFinite(from)||from<now)return no('date','The start date cannot be in the past');
  let to=o.to===undefined?null:o.to;
  if(cover){
    if(!row.one)return no('cover','Only a one-holder seat can be covered');
    const holder=held.find(a=>a.employeeId===cover.forEmployeeId&&rogState(a,now)==='active');
    if(!holder)return no('cover',held.length?'The person to be covered does not hold this seat':'Nobody holds this seat. Give the role instead of a cover');
    if(held.some(theirs))return no('cover','The holder cannot cover their own seat');
    const running=same.find(a=>a.cover);
    if(running)return no('cover',(name(running)==='another person'?'Another person':name(running))+' already covers this seat');
    const c=rogCover({days:cover.days,isOwner,reason:cover.reason,now:from});
    if(!c.ok)return no(c.over&&!isOwner?'right':'date',c.reason);
    to=c.end;
  }else if(to!==null){
    if(typeof to!=='number'||!Number.isFinite(to)||to<=from)return no('date','The end date must be in the future, after the start');
    // The last Owner must not run out by the clock.
    if(row.code==='own')return no('date','An Owner role has no end date');
    if(to>rogDayEnd(from+ROG_COVER_DAYS*ROG_DAY_MS)&&!isOwner)return no('right','An end date is at most '+ROG_COVER_DAYS+' days after the start. Only an owner can set a later one');
  }
  return{ok:true,reason:'',why:'',has:false,useCover:false,from,to};
}

function rogSeats(assignments,now){
  return _ROG_R.ROL_TABLE.filter(r=>r.one).map(r=>{
    const all=(assignments||[]).filter(a=>_rogRow(a)===r&&_rogCounts(a,now)),on=all.filter(a=>rogState(a,now)==='active');
    const holders=on.filter(a=>!a.cover).map(a=>a.employeeId),forId=a=>(a.cover?a.cover.forEmployeeId:null);
    return{role:r.id,holders,covers:on.filter(a=>a.cover).map(a=>({employeeId:a.employeeId,forEmployeeId:forId(a),to:a.to})),
      next:all.filter(a=>!on.includes(a)).map(a=>({employeeId:a.employeeId,forEmployeeId:forId(a),from:a.from,state:rogState(a,now)})),
      state:holders.length?'held':'vacant'};
  });
}

// Words in a job title or department -> a role to point at. The first line that fits a word decides for that kind of work.
const _ROG_WORDS=[
  [/\b(qc|quality)\b.*\b(head|manager|incharge|in-charge|lead)\b/,'qc_manager'],[/\b(qc|quality)\b/,'qc_checker'],
  [/\boperations? (manager|head)\b/,'operations_manager'],
  [/\bcutting\b.*\b(incharge|in-charge|lead|head|manager|master)\b/,'cutting_lead'],[/\bstitching\b.*\b(incharge|in-charge|lead|head|manager)\b/,'stitching_lead'],
  [/\bstore\b.*\b(incharge|in-charge|manager|keeper|head)\b/,'store_manager'],[/\bbundling\b/,'bundling_worker'],
  [/\bpack(ing|er)\b/,'packing'],[/\b(fulfil?lment|dispatch)\b.*\b(lead|manager|head|incharge|in-charge)\b/,'fulfilment_lead'],[/\b(fulfil?lment|dispatch)\b/,'fulfilment_operator'],
  [/\b(support|csr)\b.*\b(lead|manager|head)\b/,'support_lead'],[/\b(customer support|support agent|csr)\b/,'support_agent'],
  [/\baccounts?\b.*\b(lead|manager|head)\b/,'accounts_lead'],[/\b(accountant|accounts)\b/,'accountant'],
  [/\bdesigner\b/,'designer'],[/\bcontent\b/,'content_ops_lead'],[/\b(chef|cook|guard|office boy|mechanic|cleaner|cleaning|facilities)\b/,'facilities_staff']
];
function rogSuggest(jobTitle,department){
  const words=v=>String(v===undefined||v===null?'':v).toLowerCase().replace(/[_/]+/g,' ');
  const of=t=>{const hit=_ROG_WORDS.find(w=>w[0].test(t));return hit?[hit[1]]:[];};
  const title=of(words(jobTitle));
  return title.length?title:of(words(department));        // the title says more than the department
}

if(typeof module!=='undefined'&&module.exports){
  module.exports={ROG_DAY_MS,ROG_COVER_DAYS,rogLeaverSteps,rogReason,rogDayEnd,rogDays,rogState,rogCover,rogCheck,rogSeats,rogSuggest};
}
