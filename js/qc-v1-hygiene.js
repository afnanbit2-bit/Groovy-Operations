/* QC flow v1, the room hygiene check (js/qc-v1-hygiene.js). The QC room must stay clean; the QC manager checks it every working day.

   Part 1 is PURE (no DOM, no Firestore; node tests/qc-v1-hygiene.test.js runs it): the checklist policy and its validation, who may submit or edit, when a day is
   due, done, late or missed, the week rows, and the report that is saved. Part 2 reads and writes the two kinds of document. Part 3 is the screens.

   Storage: collection `qc_hygiene` (needs its rules block, see the notes file). ALL Firestore access of this module goes through QCHYG_STORE and the functions
   _qchygRef / _qchygGet / qchygSubmit / qchygSavePolicy. Fall back to `qc_reports` (which has a rule today) by changing the ONE line QCHYG_STORE to
   {coll:'qc_reports',prefix:'hyg-',policy:'hyg-policy'} AND putting back the printing-list filter in js/embellishments.js (it reads the whole qc_reports collection).
     <YYYY-MM-DD>  {kind:'hygiene', day, items:[{id,label,ok,note,photo}], by, byRole, at, late, createdAt}     one per working day, day of Karachi time (phDay)
     policy        {kind:'hygiene-policy', items:[{id,label,ur}], dueTime:'HH:MM', on, startDay:'YYYY-MM-DD' (optional), updatedBy, updatedAt}
   Nothing is due and nothing is missed until the policy has a startDay and the day is on or after it (an owner or the Operations Manager sets it).
   Public holidays are read (never written) from hrm_public/holidays {holidays:[{date,name}]}, which every signed-in login may read; they are off days like Sundays.

   Who: the QC manager role submits (qcfHasRole(u,'qc_manager')); the Operations Manager and the owners only view, and they alone edit the policy. Roles, never names.
   Sundays are off (QCF_CAL). With the QC switch off (qcv1On) nothing here reads, writes or draws: the Needs you home never calls qchygHome. Globals are prefixed qchyg. */

/* ── Part 1: the rules ─────────────────────────────────────────────────────── */
const QCHYG_STORE=Object.freeze({coll:'qc_hygiene',prefix:'',policy:'policy'});   // the switch-point: the one line to change to fall back to qc_reports
const QCHYG_HOLIDAYS=Object.freeze({coll:'hrm_public',id:'holidays'});
const QCHYG_DEFAULT_DUE='10:00';
const QCHYG_ITEMS_MAX=20,QCHYG_LABEL_MIN=3,QCHYG_LABEL_MAX=80,QCHYG_NOTE_MAX=300,QCHYG_PHOTO_MAX=500,QCHYG_DAYS=7;
const QCHYG_PHOTO_RE=/^https:\/\/res\.cloudinary\.com\//;
const QCHYG_ITEMS_DEFAULT=Object.freeze([
  {id:'floor',label:'Floor swept and mopped',ur:'فرش صاف'},
  {id:'tables',label:'Tables wiped and clear',ur:'میزیں صاف'},
  {id:'iron',label:'Iron area clean, no lint',ur:'استری کی جگہ صاف'},
  {id:'dust',label:'Dust covers on stored stock',ur:'گرد سے بچاؤ کے غلاف'},
  {id:'bins',label:'Waste bins emptied',ur:'کچرا خالی'},
  {id:'light',label:'Lighting works',ur:'روشنی ٹھیک'},
  {id:'air',label:'Ventilation and windows',ur:'ہوا کا انتظام'}
].map(Object.freeze));

function qchygPolicyDefault(){return{items:QCHYG_ITEMS_DEFAULT.map(function(x){return{id:x.id,label:x.label,ur:x.ur};}),dueTime:QCHYG_DEFAULT_DUE,on:true,startDay:''};}
// -> {ok:true,value:{items,dueTime,on}} | {ok:false,error}. An item without an id gets one; an item without Urdu keeps none.
function qchygPolicyValidate(p){
  const no=function(e){return{ok:false,error:e};};
  if(!p||typeof p!=='object'||Array.isArray(p))return no('The checklist is missing.');
  if(!Array.isArray(p.items)||p.items.length<1)return no('The checklist needs at least one item.');
  if(p.items.length>QCHYG_ITEMS_MAX)return no('The checklist can have '+QCHYG_ITEMS_MAX+' items at most.');
  const out=[],ids={},labels={};
  for(let i=0;i<p.items.length;i++){
    const x=p.items[i];
    if(!x||typeof x!=='object')return no('Item '+(i+1)+' is not readable.');
    const label=typeof x.label==='string'?x.label.trim().replace(/\s+/g,' '):'';
    if(label.length<QCHYG_LABEL_MIN||label.length>QCHYG_LABEL_MAX)return no('Item '+(i+1)+' needs '+QCHYG_LABEL_MIN+' to '+QCHYG_LABEL_MAX+' characters.');
    let id=typeof x.id==='string'?x.id.trim():'';
    if(id&&!/^[A-Za-z0-9_-]{1,24}$/.test(id))return no('Item '+(i+1)+' has an id that cannot be stored.');
    if(!id){let n=i+1;while(ids['i'+n]||p.items.some(function(y){return y&&y.id==='i'+n;}))n++;id='i'+n;}
    if(ids[id])return no('Two items share one id.');
    if(labels[label.toLowerCase()])return no('"'+label+'" is in the list twice.');
    const ur=typeof x.ur==='string'?x.ur.trim():'';
    if(ur.length>QCHYG_LABEL_MAX)return no('The Urdu words of item '+(i+1)+' are too long.');
    ids[id]=1;labels[label.toLowerCase()]=1;out.push({id:id,label:label,ur:ur});
  }
  const due=p.dueTime===undefined?QCHYG_DEFAULT_DUE:p.dueTime;
  if(typeof due!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(due))return no('The due time must be like 10:00.');
  if(p.on!==undefined&&typeof p.on!=='boolean')return no('On or off must be chosen.');
  const sd=p.startDay===undefined||p.startDay===null?'':p.startDay;
  if(sd!==''&&(typeof sd!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(sd)||!phIsDay(sd)))return no('The start day must be a date like 2027-01-06.');
  return{ok:true,value:{items:out,dueTime:due,on:p.on!==false,startDay:sd}};
}

// off days: Sundays (QCF_CAL) and the public holidays of hrm_public/holidays (a list of 'YYYY-MM-DD')
function qchygHolidayDays(d){
  const out=[];
  (d&&Array.isArray(d.holidays)?d.holidays:[]).slice(0,400).forEach(function(h){const x=h&&typeof h==='object'?h.date:null;if(typeof x==='string'&&phIsDay(x)&&out.indexOf(x)<0)out.push(x);});
  return out.sort();
}
function qchygCal(hol){return{offWeekdays:QCF_CAL.offWeekdays,skipDays:Array.isArray(hol)?hol:[]};}

// who
function qchygCanSubmit(u){return typeof qcfHasRole==='function'&&qcfHasRole(u,'qc_manager');}
function qchygCanEditPolicy(u){return typeof qcfHasRole==='function'&&(qcfHasRole(u,'owner')||qcfHasRole(u,'ops_manager'));}
function qchygCanView(u){return qchygCanSubmit(u)||qchygCanEditPolicy(u);}

// time (Karachi, fixed UTC+5: PH_TZ_OFFSET_MIN)
function qchygDueMs(day,due){
  const d=phDay(day),m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(due));
  if(!d||!m)return null;
  return Date.UTC(+d.slice(0,4),+d.slice(5,7)-1,+d.slice(8,10),+m[1],+m[2])-PH_TZ_OFFSET_MIN*60000;
}
function qchygClock(ms){
  if(typeof ms!=='number'||!isFinite(ms))return'';
  const t=new Date(ms+PH_TZ_OFFSET_MIN*60000),p=function(n){return(n<10?'0':'')+n;};
  return p(t.getUTCHours())+':'+p(t.getUTCMinutes());
}
function qchygDayText(day){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day||''));if(!m)return'';
  const w=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date(Date.UTC(+m[1],+m[2]-1,+m[3])).getUTCDay()];
  return w+' '+(+m[3])+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+m[2]-1];
}

/* The state of one day. rec = the saved report of that day (or null); now in ms.
   done / late: a report exists (late: it was saved after the due time). off: the policy is off and nothing is expected. rest: a Sunday. before: earlier than policy.startDay. notstarted: the policy has no startDay yet (nothing is due, nothing is missed).
   future: a day that has not come. due: today, before the due time. missed: a past working day with no report, or today after the due time with none (it can still be submitted, and then reads late). */
function qchygDayState(day,rec,policy,nowMs,hol){
  const d=phDay(day),today=phDay(nowMs);
  if(!d||!today||!policy)return{st:'unknown'};
  if(rec&&rec.kind==='hygiene')return{st:rec.late===true?'late':'done',at:rec.at};
  if(policy.on===false)return{st:'off'};
  if(!phIsWorkday(d,qchygCal(hol)))return{st:'rest'};
  if(!policy.startDay)return{st:'notstarted'};
  if(d<policy.startDay)return{st:'before'};
  if(d>today)return{st:'future'};
  if(d<today)return{st:'missed'};
  return nowMs>qchygDueMs(d,policy.dueTime)?{st:'missed'}:{st:'due'};
}
// the days a week row or a missed count looks at: the 7 days that end today, oldest first
function qchygWeekDays(today){
  const t=phDay(today);if(!t)return[];
  const out=[];for(let i=QCHYG_DAYS-1;i>=0;i--)out.push(phDayAdd(t,-i));
  return out;
}
// recs: {day: report}. -> [{day,text,st,time,notOk:[label]}], working days only; with the policy off only the days that have a report.
function qchygWeekRows(today,recs,policy,nowMs,hol){
  const rows=[];
  qchygWeekDays(today).forEach(function(day){
    const rec=recs&&recs[day]||null,s=qchygDayState(day,rec,policy,nowMs,hol);
    if(['rest','before','future','off','unknown','notstarted'].indexOf(s.st)>-1)return;
    rows.push({day:day,text:qchygDayText(day),st:s.st,time:rec?qchygClock(rec.at):'',notOk:rec&&Array.isArray(rec.items)?rec.items.filter(function(i){return i&&i.ok===false;}).map(function(i){return i.label;}):[]});
  });
  return rows;
}
function qchygMissedDays(today,recs,policy,nowMs,hol){
  return qchygWeekDays(today).filter(function(day){return qchygDayState(day,recs&&recs[day]||null,policy,nowMs,hol).st==='missed';});
}

// answers: {itemId: {ok:true|false|null, note, photo}}. -> {ok:true,items:[{id,label,ok,note,photo}]} | {ok:false,error}
function qchygAnswersCheck(items,ans){
  const out=[];
  for(let i=0;i<items.length;i++){
    const it=items[i],a=ans&&ans[it.id];
    if(!a||(a.ok!==true&&a.ok!==false))return{ok:false,error:'Answer every item. "'+it.label+'" is not answered.'};
    if(a.ok===true){out.push({id:it.id,label:it.label,ok:true,note:'',photo:''});continue;}
    const note=typeof a.note==='string'?a.note.trim():'';
    if(!note)return{ok:false,error:'"'+it.label+'" is not ok: write a note.'};
    if(note.length>QCHYG_NOTE_MAX)return{ok:false,error:'The note of "'+it.label+'" is longer than '+QCHYG_NOTE_MAX+' characters.'};
    const photo=typeof a.photo==='string'?a.photo.trim():'';
    if(photo&&(photo.length>QCHYG_PHOTO_MAX||!QCHYG_PHOTO_RE.test(photo)))return{ok:false,error:'The photo of "'+it.label+'" is not a picture uploaded here. Remove it or add it again.'};
    out.push({id:it.id,label:it.label,ok:false,note:note,photo:photo});
  }
  return{ok:true,items:out};
}
// The report of TODAY. -> {ok:true,id,doc} | {ok:false,code,error}. by = the name to show. Nothing is saved here.
function qchygBuildReport(policy,ans,u,nowMs,by,hol){
  if(!qchygCanSubmit(u))return{ok:false,code:'forbidden',error:'Only the QC manager submits the hygiene check. Nothing was saved.'};
  if(!policy||policy.on===false)return{ok:false,code:'refused',error:'The hygiene check is switched off. Nothing was saved.'};
  const day=phDay(nowMs);
  if(!day)return{ok:false,code:'failed',error:'The time is not known. Nothing was saved.'};
  if(!policy.startDay||day<policy.startDay)return{ok:false,code:'refused',error:'The hygiene check has not started yet. Nothing is due and nothing was saved.'};
  if(!phIsWorkday(day,qchygCal(hol)))return{ok:false,code:'refused',error:'Today is a rest day. Nothing is due and nothing was saved.'};
  const c=qchygAnswersCheck(policy.items,ans);
  if(!c.ok)return{ok:false,code:'refused',error:c.error};
  return{ok:true,id:qchygDocId(day),doc:{kind:'hygiene',day:day,items:c.items,by:String(by||'').slice(0,60),byRole:'qc_manager',at:nowMs,late:nowMs>qchygDueMs(day,policy.dueTime),createdAt:nowMs}};
}
function qchygPolicyDoc(policy,u,nowMs){
  if(!qchygCanEditPolicy(u))return{ok:false,code:'forbidden',error:'Only the Operations Manager or an owner changes the checklist. Nothing was saved.'};
  const v=qchygPolicyValidate(policy);
  if(!v.ok)return{ok:false,code:'refused',error:v.error};
  return{ok:true,id:QCHYG_STORE.policy,doc:Object.assign({kind:'hygiene-policy',items:v.value.items,dueTime:v.value.dueTime,on:v.value.on},v.value.startDay?{startDay:v.value.startDay}:{},{updatedBy:String(u||'').slice(0,60),updatedAt:nowMs})};
}
function qchygDocId(day){return QCHYG_STORE.prefix+day;}
function qchygNextId(items){let n=items.length+1;while(items.some(function(x){return x.id==='i'+n;}))n++;return'i'+n;}

/* ── Part 2: read and write ────────────────────────────────────────────────── */
const QCHYG_READ_MS=60000,QCHYG_LIMIT_MS=15000;
let _qchyg={login:'',state:'',at:0,today:'',policy:null,recs:{},hol:[],holRead:true,error:'',turn:0,busy:false};
function _qchygNow(){return typeof _qcsNow==='function'?_qcsNow():Date.now();}
function _qchygRef(id){return doc(db,QCHYG_STORE.coll,id);}
function _qchygRaw(ref){return Promise.race([getDoc(ref),new Promise(function(_,no){setTimeout(function(){no(new Error('The server does not answer.'));},QCHYG_LIMIT_MS);})]);}
function _qchygGet(id){return _qchygRaw(_qchygRef(id));}
// The policy and the last 7 days, read one document at a time (no list, so no index and no list permission). Kept for a minute; force after a save.
// A policy that is saved but not valid is an error, never a guess: the standard list is used only when no policy was ever saved.
function qchygRead(force){
  const u=_qcsUser();
  if(_qchyg.login!==u)_qchyg={login:u,state:'',at:0,today:'',policy:null,recs:{},hol:[],holRead:true,error:'',turn:0,busy:false};
  const P=_qchyg,now=_qchygNow(),today=phDay(now);
  if(typeof qcv1On!=='function'||!qcv1On(u)){P.state='error';P.error='The QC switch is off.';return P;}
  if(typeof db==='undefined'||typeof getDoc!=='function'||typeof doc!=='function'){P.state='error';P.error='The hygiene record cannot be read here.';return P;}
  if(!force&&(P.busy||(P.state&&P.today===today&&Date.now()-P.at<QCHYG_READ_MS)))return P;
  const turn=++P.turn,days=qchygWeekDays(today);
  P.busy=true;if(!P.state||P.state==='error')P.state='loading';
  Promise.all([_qchygGet(QCHYG_STORE.policy)].concat(days.map(function(d){return _qchygGet(qchygDocId(d));}),[_qchygRaw(doc(db,QCHYG_HOLIDAYS.coll,QCHYG_HOLIDAYS.id)).catch(function(){return null;})])).then(function(a){
    if(turn!==P.turn)return;
    let pol=qchygPolicyDefault();
    if(a[0].exists()){
      const d=a[0].data(),v=d&&d.kind==='hygiene-policy'?qchygPolicyValidate(d):{ok:false,error:'The saved checklist is not a hygiene checklist.'};
      if(!v.ok){P.state='error';P.error='The saved checklist is not valid ('+v.error+').';return;}
      pol=v.value;
    }
    const recs={};
    days.forEach(function(day,i){const s=a[i+1];if(s.exists()){const d=s.data();if(d&&d.kind==='hygiene'&&d.day===day)recs[day]=d;}});
    const hs=a[a.length-1];   // null = not read (a failed read): holidays are then not counted as off days, and the screen says so
    P.hol=hs&&hs.exists()?qchygHolidayDays(hs.data()):[];P.holRead=!!hs;
    P.policy=pol;P.recs=recs;P.today=today;P.state='ok';P.error='';
  },function(e){if(turn===P.turn){P.state='error';P.error='The hygiene check could not be read'+(e&&e.message?' ('+e.message+')':'')+'.';}}).then(function(){
    if(turn!==P.turn)return;
    P.busy=false;P.at=Date.now();P.today=today;   // an error is kept for a minute too: a repaint must not read again at once
    if(P===_qchyg&&typeof qcsHere==='function'&&(qcsHere('mg-home')||qcsHere('mg-hyg')||qcsHere('mg-policy-hyg')))qcsRepaint();
  });
  return P;
}
// Submit today's check. -> {ok,late} | {ok:false,code,error}. One report a day: a second one is refused, never written over.
async function qchygSubmit(ans){
  const u=_qcsUser();
  if(typeof qcv1On!=='function'||!qcv1On(u))return{ok:false,code:'forbidden',error:'The QC switch is off. Nothing was saved.'};
  const P=_qchyg;
  if(P.state!=='ok'||!P.policy)return{ok:false,code:'failed',error:'The checklist has not been read yet. Nothing was saved. Try again.'};
  const t=typeof qcv1Now==='function'?qcv1Now(u):null,now=t===null||t===undefined?Date.now():t;
  const b=qchygBuildReport(P.policy,ans,u,now,session&&session.name||u,P.hol);
  if(!b.ok)return b;
  try{
    const r=await runTransaction(db,async function(tx){
      const ref=_qchygRef(b.id);
      if((await tx.get(ref)).exists())return{already:true};
      tx.set(ref,b.doc);return{already:false};
    });
    if(r.already){P.at=0;return{ok:false,code:'refused',error:'Today\'s check was already submitted. Nothing was changed.'};}
  }catch(e){return{ok:false,code:'failed',error:'The check could not be saved: '+String(e&&e.message||e)};}
  P.at=0;
  return{ok:true,late:b.doc.late,id:b.id};
}
async function qchygSavePolicy(policy){
  const u=_qcsUser();
  if(typeof qcv1On!=='function'||!qcv1On(u))return{ok:false,code:'forbidden',error:'The QC switch is off. Nothing was saved.'};
  const t=typeof qcv1Now==='function'?qcv1Now(u):null,b=qchygPolicyDoc(policy,u,t===null||t===undefined?Date.now():t);
  if(!b.ok)return b;
  try{await setDoc(_qchygRef(b.id),b.doc);}catch(e){return{ok:false,code:'failed',error:'The checklist could not be saved: '+String(e&&e.message||e)};}
  _qchyg.at=0;
  return{ok:true};
}

/* ── Part 3: the screens ───────────────────────────────────────────────────── */
function _qchygBack(to){return qcsAct(qcsBtn('Back',{kind:'outline',on:to?function(){qcsGo(to);}:qcsBack}));}
function _qchygBadge(s){
  return s.st==='notstarted'||s.st==='before'?qcsBadge('mute','Not started'):s.st==='done'?qcsBadge('ok','Done '+qchygClock(s.at)):s.st==='late'?qcsBadge('warn','Done '+qchygClock(s.at)+' late'):s.st==='missed'?qcsBadge('bad','Missed'):s.st==='due'?qcsBadge('warn','Due'):
    s.st==='off'?qcsBadge('mute','Switched off'):qcsBadge('mute','Rest day');
}
function _qchygReadOnlyList(rec){
  return qcsEl('div','qcs-hyg-list',rec.items.map(function(i){
    return qcsEl('div','qcs-hyg-item'+(i.ok?'':' qcs-hyg-no'),[
      qcsEl('div','qcs-hyg-row',[qcsEl('b','',i.label),qcsBadge(i.ok?'ok':'bad',i.ok?'Ok':'Not ok')]),
      i.ok?null:qcsEl('p','qcs-hyg-note',i.note),
      i.ok||!i.photo||!QCHYG_PHOTO_RE.test(i.photo)?null:qcsEl('a','qcs-hyg-photo','Open the photo')]);
  }));
}
function _qchygFixLinks(root){   // a photo link is set as an attribute, only after the address was checked
  Array.prototype.forEach.call(root.querySelectorAll?root.querySelectorAll('a.qcs-hyg-photo'):[],function(a){a.target='_blank';a.rel='noopener noreferrer';});
}
function _qchygForm(host,P,key){
  const d=qcsDraft(key,{a:{}}),err=qcsEl('div','qcs-err');
  err.setAttribute('role','alert');err.hidden=true;
  const say=function(t){err.textContent=t;err.hidden=!t;};
  let uploading=0;
  const list=qcsEl('div','qcs-hyg-list');
  P.policy.items.forEach(function(it){
    const a=d.a[it.id]||(d.a[it.id]={ok:null,note:'',photo:''});
    const detail=qcsEl('div','qcs-hyg-detail'),photoState=qcsEl('div','qcs-hyg-photostate');
    const paintPhoto=function(){
      _qcsClear(photoState);
      if(a.photo){photoState.appendChild(qcsEl('span','',[qcsBadge('ok','Photo added'),' ']));photoState.appendChild(qcsBtn('Remove photo',{kind:'outline',label:'Remove the photo of '+it.label,on:function(){a.photo='';paintPhoto();}}));}
    };
    const file=qcsEl('input','qcs-hyg-file');file.type='file';file.accept='image/*';file.setAttribute('aria-label','Add a photo of '+it.label);
    file.addEventListener('change',function(){
      const f=file.files&&file.files[0];if(!f)return;
      if(typeof uploadToCloudinary!=='function'){say('Photos cannot be added here.');return;}
      uploading++;say('');photoState.textContent='Uploading the photo…';
      uploadToCloudinary(f).then(function(url){a.photo=String(url);},function(e){say('The photo was not added: '+String(e&&e.message||e));}).then(function(){uploading--;paintPhoto();file.value='';});
    });
    detail.appendChild(qcsField('Note (required)',qcsInput({area:true,value:a.note,max:QCHYG_NOTE_MAX,label:'Note for '+it.label,placeholder:'What is wrong, and where',on:function(v){a.note=v;say('');}}),{req:false}));
    detail.appendChild(qcsField('Photo (optional)',file));detail.appendChild(photoState);paintPhoto();
    detail.hidden=a.ok!==false;
    const seg=qcsSeg({label:it.label,value:a.ok===true?'ok':a.ok===false?'no':'',options:[{v:'ok',label:'Ok',kind:'pass'},{v:'no',label:'Not ok',kind:'bst'}],on:function(v){a.ok=v==='ok';detail.hidden=a.ok;say('');}});
    list.appendChild(qcsEl('div','qcs-hyg-item',[qcsEl('div','qcs-hyg-row',[qcsEl('b','',[it.label,it.ur?' ':null,it.ur?qcsUr(it.ur):null]),seg]),detail]));
  });
  const sv=qcsBtn('Submit today\'s check',{big:true,ur:'جمع کریں',on:function(){
    if(uploading){say('Wait for the photo to finish uploading.');return;}
    const c=qchygAnswersCheck(P.policy.items,d.a);
    if(!c.ok){say(c.error);return;}
    say('');
    return qcsSave({btn:sv,key:key,label:'To submit today\'s hygiene check',run:function(){return qchygSubmit(JSON.parse(JSON.stringify(d.a)));},
      toast:function(r){return r.late?'Hygiene check saved. It is marked late.':'Hygiene check saved.';},saved:function(){qcsDraftClear(key);}});
  }});
  host.appendChild(list);host.appendChild(err);host.appendChild(qcsSaveRow(sv,key));
}
function _qchygScreen(host){
  host.appendChild(qcsHead('Hygiene check','صفائی کا معائنہ','The room must stay clean and free of dust. The manager checks it every working day.'));
  const P=qchygRead(),u=_qcsUser();
  if(P.state==='error'){host.appendChild(qcsAlert('bad','Not read',P.error+' Nothing here is shown as done or missed.'));host.appendChild(qcsAct(qcsBtn('Try again',{big:true,on:function(){qchygRead(true);qcsRepaint(true);}})));host.appendChild(_qchygBack('mg-home'));return;}
  if(P.state!=='ok'){qcsDataGate(host,{state:'loading'});return;}
  const pol=P.policy,now=_qchygNow(),today=phDay(now),rec=P.recs[today]||null,s=qchygDayState(today,rec,pol,now,P.hol);
  if(pol.on!==false&&!pol.startDay)host.appendChild(qcsAlert('','The hygiene check has not started yet','Nothing is due and nothing is missed. An owner or the Operations Manager sets the day it starts.'));
  else if(pol.on!==false&&today<pol.startDay)host.appendChild(qcsAlert('','The hygiene check starts on '+qchygDayText(pol.startDay),'Nothing is due and nothing is missed before then.'));
  if(pol.on===false)host.appendChild(qcsAlert('warn','The hygiene check is switched off','An owner or the Operations Manager switched it off. Nothing is due and nothing is missed.'));
  const card=qcsEl('div','qcs-card');
  card.appendChild(qcsEl('div','qcs-card-h',[qcsEl('div','qcs-card-t',['Today, '+pol.dueTime+' ',qcsUr('آج کا معائنہ'),' ',_qchygBadge(s)]),
    qcsEl('div','qcs-card-d','Tick each item you checked with your own eyes. An item that is not ok needs a note. A photo is a good idea for anything not ok.')]));
  if(rec){
    card.appendChild(_qchygReadOnlyList(rec));
    card.appendChild(qcsEl('p','qcs-ro','Submitted at '+qchygClock(rec.at)+' by '+(rec.by||'the QC manager')+'. It cannot be changed.'));
  }else if(pol.on===false)card.appendChild(qcsEl('p','qcs-ro','Nothing is due while the check is switched off.'));
  else if(s.st==='notstarted'||s.st==='before')card.appendChild(qcsEl('p','qcs-ro','Nothing is due yet.'));
  else if(s.st==='rest')card.appendChild(qcsEl('p','qcs-ro','Today is a rest day (Sunday or a public holiday). Nothing is due.'));
  else if(!qchygCanSubmit(u)||!qcsCanSave()){
    card.appendChild(qcsEl('p','qcs-ro',qchygCanSubmit(u)?'This login looks only. Nothing can be saved.':'Only the QC manager submits this check. It is not submitted yet today.'));
    pol.items.forEach(function(i){card.appendChild(qcsEl('p','qcs-hyg-plain',[i.label,i.ur?' ':null,i.ur?qcsUr(i.ur):null]));});
  }else{
    if(s.st==='missed')card.appendChild(qcsAlert('warn','The due time has passed','You can still submit it. It will be marked late.'));
    _qchygForm(card,P,'hyg:'+today);
  }
  host.appendChild(card);
  const rows=qchygWeekRows(today,P.recs,pol,now,P.hol);
  host.appendChild(qcsCard({title:'This week',desc:'A missed day is the red one. A day that is missed stays missed.',body:qcsTable([{k:'day',label:'Day'},{k:'res',label:'Result'},{k:'no',label:'Items not ok'}],rows.map(function(r){
    return{day:r.text,res:r.st==='missed'?qcsBadge('bad','Missed'):r.st==='due'?qcsBadge('warn','Due'):qcsBadge(r.st==='late'?'warn':'ok','Done '+r.time+(r.st==='late'?' late':'')),no:r.st==='missed'?'not checked':r.st==='due'?'not yet':r.notOk.length?r.notOk.join(', '):'none',_bad:r.st==='missed'};
  }),{empty:'Nothing to show for the last 7 days yet.'})}));
  const act=[];
  if(qchygCanEditPolicy(u))act.push(qcsBtn('Change the checklist',{big:true,kind:'outline',on:function(){qcsGo('mg-policy-hyg');}}));
  act.push(qcsBtn('Back to Needs you',{kind:'outline',on:function(){qcsGo('mg-home');}}));
  host.appendChild(qcsAct.apply(null,act));
  if(!P.holRead)host.appendChild(qcsEl('p','qcs-ro','The public holiday list could not be read, so holidays are not counted as rest days.'));
  host.appendChild(qcsEl('p','qcs-ro','A missed day shows in Needs you. The items, the due time and on or off are set by the Operations Manager or an owner.'));
  _qchygFixLinks(host);
}

// the policy: one card, the items, the due time, on or off
function _qchygPolicyScreen(host){
  host.appendChild(qcsHead('Hygiene checklist','صفائی کی فہرست','What the QC manager ticks every working day, when it is due, and whether it is on.'));
  const P=qchygRead(),u=_qcsUser();
  if(P.state==='error'){host.appendChild(qcsAlert('bad','Not read',P.error));host.appendChild(qcsAct(qcsBtn('Try again',{big:true,on:function(){qchygRead(true);qcsRepaint(true);}})));host.appendChild(_qchygBack('mg-hyg'));return;}
  if(P.state!=='ok'){qcsDataGate(host,{state:'loading'});return;}
  const can=qchygCanEditPolicy(u)&&qcsCanSave();
  if(!can){
    host.appendChild(qcsCard({title:'Hygiene checklist',desc:'Due '+P.policy.dueTime+', '+(P.policy.on?'on':'switched off')+'.',body:P.policy.items.map(function(i){return qcsEl('p','qcs-hyg-plain',[i.label,i.ur?' ':null,i.ur?qcsUr(i.ur):null]);})}));
    host.appendChild(qcsEl('p','qcs-ro','The Operations Manager or an owner changes this.'));host.appendChild(_qchygBack('mg-hyg'));return;
  }
  const key='hygpol',d=qcsDraft(key,{items:P.policy.items.map(function(x){return{id:x.id,label:x.label,ur:x.ur};}),dueTime:P.policy.dueTime,on:P.policy.on,startDay:P.policy.startDay||''}),err=qcsEl('div','qcs-err');
  err.setAttribute('role','alert');err.hidden=true;
  const say=function(t){err.textContent=t;err.hidden=!t;},list=qcsEl('div','qcs-hyg-list');
  const paint=function(){
    _qcsClear(list);
    d.items.forEach(function(it,i){
      list.appendChild(qcsEl('div','qcs-hyg-edit',[
        qcsEl('div','qcs-hyg-editf',[qcsInput({value:it.label,max:QCHYG_LABEL_MAX,label:'Hygiene item '+(i+1),on:function(v){it.label=v;say('');}}),it.ur?qcsUr(it.ur):null]),
        qcsBtn('Remove',{kind:'outline',icon:'x',label:'Remove item '+(i+1),on:function(){d.items.splice(i,1);say('');paint();}})]));
    });
  };
  paint();
  const due=[];for(let h=7;h<=14;h++)due.push((h<10?'0':'')+h+':00');
  if(due.indexOf(d.dueTime)<0)due.push(d.dueTime);due.sort();
  const add=qcsBtn('Add an item',{kind:'outline',icon:'plus',on:function(){if(d.items.length>=QCHYG_ITEMS_MAX){say('The checklist can have '+QCHYG_ITEMS_MAX+' items at most.');return;}d.items.push({id:qchygNextId(d.items),label:'',ur:''});paint();}});
  const startIn=qcsInput({value:d.startDay,max:10,label:'Start checking from',placeholder:'YYYY-MM-DD',on:function(v){d.startDay=v;say('');}});
  startIn.type='date';
  const sv=qcsBtn('Save',{big:true,on:function(){
    const sd=(d.startDay||'').trim()||(d.on?phDay(_qchygNow()):'');   // first save with the check on and no start day: it starts today (Karachi)
    const v=qchygPolicyValidate({items:d.items,dueTime:d.dueTime,on:d.on,startDay:sd});
    if(!v.ok){say(v.error);return;}
    say('');
    return qcsSave({btn:sv,key:key,label:'To save the hygiene checklist',run:function(){return qchygSavePolicy(v.value);},toast:'Hygiene checklist saved.',saved:function(){qcsDraftClear(key);}});
  }});
  host.appendChild(qcsCard({title:'Hygiene checklist',desc:'Edit the words, add or remove an item. 1 to '+QCHYG_ITEMS_MAX+' items, '+QCHYG_LABEL_MIN+' to '+QCHYG_LABEL_MAX+' characters each.',body:[list,qcsAct(add),
    qcsField('Due time',qcsSelect({value:d.dueTime,label:'Hygiene due time',options:due.map(function(x){return{v:x,label:x};}),on:function(v){d.dueTime=v;say('');}}),{hint:'If nothing is submitted by this time on a working day, it counts as missed.'}),
    qcsField('Start checking from',startIn,{hint:'The first day the check is due. Before it nothing is due and nothing is missed. Leave it empty and it starts on the day you save with the check on.'}),
    qcsField('Hygiene check',qcsSelect({value:d.on?'on':'off',label:'Hygiene check on or off',options:[{v:'on',label:'On'},{v:'off',label:'Off'}],on:function(v){d.on=v==='on';say('');}}),{hint:'Off means nothing is due and nothing is missed.'}),
    err,qcsSaveRow(sv,key)]}));
  host.appendChild(_qchygBack('mg-hyg'));
}

// One group on the Needs you home (called by js/qc-v1-manager.js _qcsmaHome). group(text) writes the group label.
function qchygHome(host,group){
  const u=_qcsUser();
  if(!qchygCanView(u)&&qcsRole()!=='viewer')return;
  const P=qchygRead(),go=function(){qcsGo('mg-hyg');};
  group('Room');
  if(P.state==='error'){host.appendChild(qcsTiles([{label:'Hygiene checks missed',n:null,go:'mg-hyg'}]));host.appendChild(qcsEl('p','qcs-ro',P.error));return;}
  if(P.state!=='ok'){host.appendChild(qcsTiles([{label:'Hygiene checks missed',n:'…',go:'mg-hyg'}]));return;}
  const now=_qchygNow(),today=phDay(now),pol=P.policy;
  if(pol.on&&(!pol.startDay||today<pol.startDay)){   // not started: no row, only a calm line
    host.appendChild(qcsEl('p','qcs-ro',pol.startDay?'The hygiene check starts on '+qchygDayText(pol.startDay)+'.':'The hygiene check has not started yet.'));
    if(qchygCanEditPolicy(u))host.appendChild(qcsAct(qcsBtn('Hygiene checklist settings',{kind:'outline',on:function(){qcsGo('mg-policy-hyg');}})));
    return;
  }
  const missed=qchygMissedDays(today,P.recs,pol,now,P.hol),st=qchygDayState(today,P.recs[today]||null,pol,now,P.hol);
  host.appendChild(qcsTiles([pol.on?{label:'Hygiene checks missed',n:missed.length,kind:missed.length?'bad':'',go:'mg-hyg'}:{label:'Hygiene check',n:'Switched off',go:'mg-hyg'}]));
  if(missed.length)host.appendChild(qcsEl('p','qcs-ro','Missed: '+missed.map(qchygDayText).join(', ')+'.'));
  if(st.st==='due'&&qchygCanSubmit(u))host.appendChild(qcsEl('p','qcs-ro','Today\'s check is due at '+pol.dueTime+'.'));
  if(qchygCanEditPolicy(u))host.appendChild(qcsAct(qcsBtn('Hygiene checklist settings',{kind:'outline',on:function(){qcsGo('mg-policy-hyg');}})));
}

qcsRegister({id:'mg-hyg',draft:true,render:_qchygScreen});
qcsRegister({id:'mg-policy-hyg',draft:true,render:_qchygPolicyScreen});
