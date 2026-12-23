/* ─────────────────────────────────────────────────────────────────────────
   Payroll Phase E (Dec 2026) — piece rate for cutting masters: THE RATE CARD and THE EMPLOYEE PROFILE side. Task E4 of the plan
   (phaseE-plan.md sections 2.1, 2.2, 5.2, 5.3 and 4.1/4.3 for the rules these writers must fit). The pure counting and earning maths is
   js/piece-core.js (ppiece*, task E1); this file is screens and writes. Names: `ppiece*` public functions, `_prate*` private ones,
   `PRATE_*` constants, `window.prate*` handlers (no handler shares a name with a top-level function), `.prate-*` classes.

   1. THE RATE CARD  `pay_rates/{auto id}` — created by an owner, never edited, never deleted; a change is a NEW document with a later
      `effectiveFrom`; the only update is a void. The rate is stored in integer PAISA (Rs 2.50 = 250): no float money here.
        ppieceRatesSectionHTML()        the "Piece rates" card inside Payroll > Policy Engine (js/policy-engine-c.js calls it behind typeof)
        ppieceRatesAfterRender()        reads the card from the SERVER and repaints only that card; never throws
        ppieceRatesLoad()               the server read (an offline-copy answer or a failure is `unread`, never an empty list)
        ppieceRateParseRupees(text)     "2.5" -> 250 paisa; more than 2 decimals, 0, exponent, sign, text: refused
        ppieceRateClean(input)          the document fields of one new rate, validated exactly as the rules will check them
        ppieceRateAdd(input)            owners only: server read -> duplicate check -> one create (code `duplicate` refuses the same
                                        operation + article + effective day twice)
        ppieceRateVoid(id,reason)       owners only: ONE transaction, active -> void with a reason
        ppieceRatePaidWeeks(day)        which PAID piece weeks a rate effective from `day` does not change (a warning, never a block)
        ppieceRatesView(rates,today)    the screen's model (pure): groups, state per row (in force / scheduled / earlier / void), ties
   2. THE PROFILE  `employees/{id}`: `cutMasterAlias` and the reference-income fields are OWNER-ONLY (rules 4.3), so a manager's save
      never carries them.
        ppieceAliasClean / ppieceAliasCheck / ppieceAliasViewHTML   the cutting master name and its live matching (conflict with another person, passes
                                                  in the last 8 weeks); advisory: a shared name pays nobody until fixed (E7)
        ppieceProfilePayload(id)                  what the employee form adds to its payload (the hook js/hrm.js calls)
        ppieceProfileSync / ppieceProfileFormHTML / ppieceReferenceViewHTML / ppieceReferenceLineText   the form and profile pieces
        ppieceReferenceStatus(emp,slips)          pure: stored vs derived, out of date, needs an owner value (for the Due list too)
        ppieceReferencePreview / ppieceReferenceApply
                                                  the owner's "Update reference income": preview (server reads; the Phase C grade effects),
                                                  then ONE transaction that re-reads the person, the policy and every slip used
   Decisions relied on (plan section 7): E1 pay basis is shown, not chosen here; E3 reference income is stored ONLY by an owner's Update, never
   automatically; E4 earnings = weekly gross; E7 alias and reference are owner-only; E8 rates in paisa; E9 duplicate refused.
   Everything in the tests is fake ('Employee A', 'Master B'). Never run against live data by its author.
   ───────────────────────────────────────────────────────────────────────── */

const PRATE_OPERATION='cutting';
const PRATE_UNITS=['piece','dozen'];
const PRATE_MIN_PAISA=1;
const PRATE_MAX_PAISA=10000000;
const PRATE_CREATE_KEYS=['operation','articleCode','unit','ratePaisa','effectiveFrom','createdAt','createdBy','createdByName','note','status'];
const PRATE_VOID_KEYS=['status','voidReason','voidedBy','voidedAt'];
const PRATE_NOTE_MAX=200;
const PRATE_REASON_MAX=300;
const PRATE_ALIAS_MAX=40;
const PRATE_NAME_MAX=60;
const PRATE_REF_MAX=10000000;      // my sanity bound on a typed monthly reference income (the plan names none)
const PRATE_READ_MS=60000;
const PRATE_OWNER_KEYS=['cutMasterAlias','referenceIncome','referenceIncomeBasis','referenceIncomeWeeks','referenceIncomeFromSlips',
  'referenceIncomeSetAt','referenceIncomeSetBy','referenceIncomeNote'];

let _prateBusy=false;        // one rate write at a time
let _prateRefBusy=false;     // one reference-income update at a time
let _prateRows=null;         // the rate documents last read from the server (null = not read)
let _prateState='idle';      // idle | loading | ok | error
let _prateErr='';
let _prateLoadedAt=0;
let _prateModal=null;        // {kind:'add'|'void'|'ref', ...}
let _pratePrevCycle='';      // the pay cycle the form held before it was forced to weekly

// ── small helpers ───────────────────────────────────────────────────────────────────────────────────────────────────────
function _prateEsc(s){
  if(typeof _hrmEsc==='function')return _hrmEsc(s);
  return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function _prateU(){return(typeof session!=='undefined'&&session&&session.u)?String(session.u):'';}
function _prateName(){return(typeof session!=='undefined'&&session&&session.name)?String(session.name):_prateU();}
function _prateIsOwner(){return typeof _canEditPolicy==='function'&&!!_canEditPolicy();}
function _prateCanView(){return _prateIsOwner()||(typeof _canViewPayroll==='function'&&!!_canViewPayroll());}
function _prateOffline(){return typeof navigator!=='undefined'&&!!navigator&&navigator.onLine===false;}
function _prateToast(t,bad){if(typeof showToast==='function')showToast(t,!!bad);}
function _prateClean(s){return String(s==null?'':s).replace(/\s+/g,' ').trim();}
function _prateFail(code,error){return{ok:false,code,error};}
function _prateErrText(e){const m=String((e&&e.message)||e||'failed');return m.length>200?m.slice(0,197)+'…':m;}
function _prateThrow(code,text){const e=new Error(text);e.prateCode=code;throw e;}
function _prateMap(e){
  if(e&&e.prateCode)return _prateFail(e.prateCode,_prateErrText(e));
  if(e&&(e.code==='permission-denied'||/insufficient permissions/i.test(String(e.message||''))))return _prateFail('permission','Refused by the database rules. Only an owner may change this.');
  return _prateFail('failed',_prateErrText(e));
}
function _prateTimed(p,ms,what){
  let t;
  const timer=new Promise((_,rej)=>{t=setTimeout(()=>rej(Object.assign(new Error(what+' took too long — nothing was changed.'),{prateCode:'unread'})),ms);});
  return Promise.race([Promise.resolve(p),timer]).finally(()=>clearTimeout(t));
}
function _prateToday(){return new Date(Date.now()+5*3600000).toISOString().slice(0,10);}   // the Pakistan day
function _prateDayOfMs(ms){const n=Number(ms);return isFinite(n)&&n>0?new Date(n+5*3600000).toISOString().slice(0,10):'';}
function _prateRealDay(s){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const y=+s.slice(0,4),m=+s.slice(5,7),d=+s.slice(8,10),t=new Date(Date.UTC(y,m-1,d));
  return t.getUTCFullYear()===y&&t.getUTCMonth()===m-1&&t.getUTCDate()===d;
}
function _prateInt(n){return typeof n==='number'&&isFinite(n)&&Math.floor(n)===n;}
function _prateGroup(n){return String(n).replace(/\B(?=(\d{3})+(?!\d))/g,',');}
function _prateMoney(n){return _prateInt(n)?'PKR '+_prateGroup(n):'—';}
// a server answer is only an answer when the SERVER gave it
function _prateFresh(snap){return!!snap&&!!snap.metadata&&snap.metadata.fromCache===false;}
async function _prateServerRows(ref,what){
  let snap;
  try{snap=await _prateTimed(getDocs(ref),PRATE_READ_MS,'Reading '+what);}
  catch(e){if(e&&e.prateCode)throw e;_prateThrow('unread','Could not read '+what+' from the server ('+_prateErrText(e)+'). Nothing was changed.');}
  if(!_prateFresh(snap))_prateThrow('unread','Could not read '+what+' from the server (no connection, or only this device\'s copy answered). Nothing was changed.');
  return snap.docs.map(d=>Object.assign({},d.data(),{id:d.id,_id:d.id}));
}
async function _prateServerDoc(ref,what){
  let snap;
  try{snap=await _prateTimed(getDoc(ref),PRATE_READ_MS,'Reading '+what);}
  catch(e){if(e&&e.prateCode)throw e;_prateThrow('unread','Could not read '+what+' from the server ('+_prateErrText(e)+'). Nothing was changed.');}
  if(!_prateFresh(snap))_prateThrow('unread','Could not read '+what+' from the server (no connection, or only this device\'s copy answered). Nothing was changed.');
  return snap.exists()?Object.assign({},snap.data(),{id:snap.id,_id:snap.id}):null;
}
function _prateKey(s){return typeof ppieceKey==='function'?ppieceKey(s):_prateClean(s).slice(0,PRATE_ALIAS_MAX).toLowerCase();}
function _prateLogActivity(a,d){try{if(typeof logActivity==='function')return Promise.resolve(logActivity(a,d)).catch(()=>{});}catch(_e){/* the write stands */}return Promise.resolve();}

// ── 1. the rate card: pure ──────────────────────────────────────────────────────────────────────────────────────────────
/* Rupees as typed -> integer paisa. Only digits and one optional decimal point with 1-2 decimals: 3 decimals, an exponent, a sign, a
   comma, text, 0 and anything above Rs 100,000 are refused. No float arithmetic: the digits are split as text. */
function ppieceRateParseRupees(text){
  const bad=m=>({ok:false,code:'bad-rate',error:m});
  if(typeof text==='number'){if(!isFinite(text))return bad('Type the rate in rupees, for example 2.50.');text=String(text);}
  if(typeof text!=='string')return bad('Type the rate in rupees, for example 2.50.');
  const t=text.trim();
  if(!t)return bad('Type the rate in rupees, for example 2.50.');
  const m=/^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(t);
  if(!m){
    if(/^\d+\.\d{3,}$/.test(t))return bad('A rate has at most 2 decimals (paisa), for example 2.50.');
    return bad('The rate must be a plain number of rupees, for example 2.50 (no sign, comma or text).');
  }
  const paisa=parseInt(m[1],10)*100+(m[2]?parseInt((m[2]+'0').slice(0,2),10):0);
  if(paisa<PRATE_MIN_PAISA)return bad('The rate must be at least Rs 0.01.');
  if(paisa>PRATE_MAX_PAISA)return bad('The rate cannot be more than Rs '+_prateGroup(PRATE_MAX_PAISA/100)+'.');
  return{ok:true,paisa};
}
// 250 -> "Rs 2.50"; the rupee part gets thousands commas. Integer arithmetic only. Anything that is not a whole number reads "—".
function ppieceRatePaisaText(paisa,unit){
  if(!_prateInt(paisa)||paisa<0)return'—';
  const r=Math.floor(paisa/100),p=paisa%100;
  return'Rs '+_prateGroup(r)+'.'+(p<10?'0':'')+p+(unit==='dozen'?' per dozen':unit==='piece'?' per piece':'');
}
/* input: {articleCode,unit,rate (rupees as typed) | ratePaisa (an integer),effectiveFrom,note}. Returns {ok,data} where data is exactly
   the ten create keys the rules allow, or {ok:false,code,error}. Codes: bad-rate, bad-article, bad-unit, bad-day, bad-note. */
function ppieceRateClean(input,ctx){
  const i=(input&&typeof input==='object')?input:{},c=(ctx&&typeof ctx==='object')?ctx:{};
  const article=String(i.articleCode==null?'':i.articleCode).trim().toUpperCase();
  if(article!==''&&!/^[A-Z0-9-]{2,20}$/.test(article))return{ok:false,code:'bad-article',error:'The article code must be 2-20 letters, digits or dashes (or blank for all articles).'};
  const unit=i.unit;
  if(PRATE_UNITS.indexOf(unit)<0)return{ok:false,code:'bad-unit',error:'Choose per piece or per dozen.'};
  let paisa;
  if(i.ratePaisa!==undefined&&i.ratePaisa!==null&&i.rate===undefined){
    if(!_prateInt(i.ratePaisa)||i.ratePaisa<PRATE_MIN_PAISA||i.ratePaisa>PRATE_MAX_PAISA)return{ok:false,code:'bad-rate',error:'The rate must be a whole number of paisa from 1 to '+_prateGroup(PRATE_MAX_PAISA)+'.'};
    paisa=i.ratePaisa;
  }else{
    const r=ppieceRateParseRupees(i.rate);
    if(!r.ok)return r;
    paisa=r.paisa;
  }
  if(!_prateRealDay(i.effectiveFrom))return{ok:false,code:'bad-day',error:'Choose a real day for "effective from".'};
  const note=_prateClean(i.note);
  if(note.length>PRATE_NOTE_MAX)return{ok:false,code:'bad-note',error:'The note must be '+PRATE_NOTE_MAX+' characters or fewer.'};
  const now=typeof c.now==='number'?c.now:Date.now();
  return{ok:true,data:{operation:PRATE_OPERATION,articleCode:article,unit,ratePaisa:paisa,effectiveFrom:i.effectiveFrom,createdAt:now,
    createdBy:typeof c.by==='string'?c.by:_prateU(),createdByName:(typeof c.byName==='string'?c.byName:_prateName()).slice(0,PRATE_NAME_MAX),note,status:'active'}};
}
// an ACTIVE document with the same operation, article and effective day (the app refuses a second one)
function ppieceRatesDuplicate(rates,data){
  const rows=Array.isArray(rates)?rates:[];
  for(let k=0;k<rows.length;k++){
    const r=rows[k];
    if(r&&typeof r==='object'&&r.status==='active'&&r.operation===data.operation&&String(r.articleCode||'')===data.articleCode&&r.effectiveFrom===data.effectiveFrom)return r;
  }
  return null;
}
/* The screen's model. Groups: all articles first, then each article A-Z. Rows newest first. state: 'void' | 'inforce' (the rate
   ppieceRateFor picks for this article today) | 'scheduled' (active, starts after today) | 'earlier' (active, replaced by a later one).
   `tie` marks two ACTIVE documents with one operation + article + day (a raw write; the later created wins and the screen says so).
   Without js/piece-core.js nothing is marked in force and `lookup` is false. */
function ppieceRatesView(rates,today){
  const rows=(Array.isArray(rates)?rates:[]).filter(r=>r&&typeof r==='object'&&r.operation===PRATE_OPERATION);
  const have=typeof ppieceRateFor==='function';
  const byArt={};
  rows.forEach(r=>{const a=typeof r.articleCode==='string'?r.articleCode:'';(byArt[a]=byArt[a]||[]).push(r);});
  const arts=Object.keys(byArt).sort((a,b)=>a===''?-1:b===''?1:a<b?-1:a>b?1:0);
  const groups=arts.map(a=>{
    const docs=byArt[a].slice().sort((x,y)=>{
      const e=String(y.effectiveFrom||'').localeCompare(String(x.effectiveFrom||''));if(e)return e;
      const c=(Number(y.createdAt)||0)-(Number(x.createdAt)||0);if(c)return c;
      return String(y.id||y._id||'')<String(x.id||x._id||'')?-1:1;
    });
    let inForceId=null;
    if(have){
      let r=null;
      try{r=ppieceRateFor(rows,PRATE_OPERATION,a,today);}catch(_e){r=null;}
      if(r&&r.rate&&r.scope===(a===''?'generic':'article'))inForceId=r.rate.id||r.rate._id||null;
    }
    const seen={};
    docs.forEach(d=>{if(d.status==='active')seen[d.effectiveFrom]=(seen[d.effectiveFrom]||0)+1;});
    const items=docs.map(d=>{
      const id=d.id||d._id||'';
      let state='earlier';
      if(d.status==='void')state='void';
      else if(inForceId&&id===inForceId)state='inforce';
      else if(typeof d.effectiveFrom==='string'&&d.effectiveFrom>today)state='scheduled';
      return{id,articleCode:a,unit:d.unit,ratePaisa:d.ratePaisa,effectiveFrom:d.effectiveFrom,createdAt:d.createdAt,createdByName:d.createdByName||d.createdBy||'',
        note:typeof d.note==='string'?d.note:'',status:d.status,voidReason:typeof d.voidReason==='string'?d.voidReason:'',voidedBy:d.voidedBy||'',
        state,tie:d.status==='active'&&seen[d.effectiveFrom]>1,bad:!_prateInt(d.ratePaisa)};
    });
    return{articleCode:a,label:a===''?'All articles':a,items};
  });
  return{groups,lookup:have,total:rows.length};
}

// ── 1. the rate card: reads and writes ──────────────────────────────────────────────────────────────────────────────────
/* Reads the whole rate card from the SERVER. Never rejects. {ok,rows} or {ok:false,code,error} (forbidden | unread | failed). */
async function ppieceRatesLoad(){
  if(!_prateCanView())return _prateFail('forbidden','Only owners and the payroll manager can see the rate card.');
  _prateState='loading';
  try{
    const rows=await _prateServerRows(collection(db,'pay_rates'),'the rate card');
    _prateRows=rows;_prateState='ok';_prateErr='';_prateLoadedAt=Date.now();
    return{ok:true,rows:rows.slice()};
  }catch(e){
    const r=_prateMap(e);
    _prateRows=null;_prateState='error';_prateErr=r.error;
    return r;
  }
}
/* Which PAID piece weeks a rate effective from `day` does not change: paid payslips whose period ends on or after `day`. Advisory.
   {ok,weeks:[{periodStart,periodEnd}]} or {ok:false,code,error}. */
async function ppieceRatePaidWeeks(day){
  try{
    if(!_prateRealDay(day))return _prateFail('bad-day','Choose a real day.');
    const rows=await _prateServerRows(query(collection(db,'payslips'),where('payType','==','piece')),'the paid piece payslips');
    const seen={},weeks=[];
    rows.forEach(s=>{
      if(s.status!=='paid'||typeof s.periodEnd!=='string'||s.periodEnd<day)return;
      const k=String(s.periodStart||'')+'|'+s.periodEnd;
      if(seen[k])return;seen[k]=true;weeks.push({periodStart:s.periodStart||'',periodEnd:s.periodEnd});
    });
    weeks.sort((a,b)=>a.periodEnd<b.periodEnd?-1:a.periodEnd>b.periodEnd?1:0);
    return{ok:true,weeks};
  }catch(e){return _prateMap(e);}
}
/* The one writer for a NEW rate. Owners only; refuses out loud when offline; never throws; never edits or deletes. Codes: forbidden,
   bad-rate, bad-article, bad-unit, bad-day, bad-note, offline, busy, unread, duplicate, permission, failed. */
async function ppieceRateAdd(input){
  try{
    if(!_prateIsOwner())return _prateFail('forbidden','Only an owner can add a rate.');
    const c=ppieceRateClean(input);
    if(!c.ok)return c;
    if(_prateOffline())return _prateFail('offline','You are offline. Nothing was saved — try again when you are connected.');
    if(_prateBusy)return _prateFail('busy','A save is already in progress.');
    _prateBusy=true;
    try{
      const rows=await _prateServerRows(collection(db,'pay_rates'),'the rate card');
      const dup=ppieceRatesDuplicate(rows,c.data);
      if(dup)return _prateFail('duplicate','There is already a rate for '+(c.data.articleCode||'all articles')+' from '+c.data.effectiveFrom+'. To change it, add a new rate with a later date, or void the old one first.');
      const data=Object.assign({},c.data,{createdAt:Date.now()});
      const ref=doc(collection(db,'pay_rates'));
      await setDoc(ref,data);
      const row=Object.assign({},data,{id:ref.id,_id:ref.id});
      rows.push(row);_prateRows=rows;_prateState='ok';_prateLoadedAt=Date.now();
      // the activity row names the article, unit and day; the rate itself is on the card, not in the log
      await _prateLogActivity('Piece rate added',(data.articleCode||'all articles')+' · per '+data.unit+' · from '+data.effectiveFrom);
      return{ok:true,id:ref.id,rate:row};
    }finally{_prateBusy=false;}
  }catch(e){return _prateMap(e);}
}
/* Void one active rate with a reason. ONE transaction: re-reads the document, refuses a missing or already-void one. Codes: forbidden,
   reason, offline, busy, missing, already-void, permission, failed. */
async function ppieceRateVoid(id,reason){
  try{
    if(!_prateIsOwner())return _prateFail('forbidden','Only an owner can void a rate.');
    if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(id))return _prateFail('missing','That rate was not found.');
    const why=_prateClean(reason);
    if(!why)return _prateFail('reason','A reason is required.');
    if(why.length>PRATE_REASON_MAX)return _prateFail('reason','The reason must be '+PRATE_REASON_MAX+' characters or fewer.');
    if(_prateOffline())return _prateFail('offline','You are offline. Nothing was saved — try again when you are connected.');
    if(_prateBusy)return _prateFail('busy','A save is already in progress.');
    _prateBusy=true;
    try{
      const ref=doc(db,'pay_rates',id),now=Date.now(),patch={status:'void',voidReason:why,voidedBy:_prateU(),voidedAt:now};
      let was=null;
      await runTransaction(hdb,async tx=>{
        const s=await tx.get(ref);
        if(!s.exists())_prateThrow('missing','That rate was not found.');
        const d=s.data()||{};
        if(d.status!=='active')_prateThrow('already-void','That rate is already void.');
        was=d;
        tx.update(ref,patch);
      });
      if(Array.isArray(_prateRows)){const r=_prateRows.find(x=>x&&x.id===id);if(r)Object.assign(r,patch);}
      await _prateLogActivity('Piece rate voided',(was&&was.articleCode||'all articles')+' · from '+(was&&was.effectiveFrom||'?'));
      return{ok:true};
    }finally{_prateBusy=false;}
  }catch(e){return _prateMap(e);}
}

// ── 1. the rate card: screen ────────────────────────────────────────────────────────────────────────────────────────────
const _PRATE_STATE_TEXT={inforce:'In force today',scheduled:'Starts later',earlier:'Replaced',void:'Void'};
function _prateRowHTML(it,can){
  const cls='prate-row prate-s-'+it.state+(it.tie?' prate-tie':'');
  const rate=it.bad?'<span class="prate-bad">not a valid rate</span>':_prateEsc(ppieceRatePaisaText(it.ratePaisa,it.unit));
  const who=it.createdByName?_prateEsc(it.createdByName):'—';
  const extra=[];
  if(it.note)extra.push(_prateEsc(it.note));
  if(it.state==='void')extra.push('Voided: '+_prateEsc(it.voidReason||'(no reason)')+(it.voidedBy?' by '+_prateEsc(it.voidedBy):''));
  if(it.tie)extra.push('<span class="prate-warn">Another rate has the same article and day. The later one entered is used.</span>');
  const act=can&&it.status==='active'?`<button class="btn-outline ppe-mini prate-void-btn" onclick="window.prateVoidOpen('${_prateEsc(it.id)}')" aria-label="Void this rate">Void</button>`:'';
  return`<tr class="${cls}"><td class="prate-rate">${rate}</td><td class="prate-from">${_prateEsc(it.effectiveFrom||'—')}</td>
    <td><span class="prate-chip prate-chip-${it.state}">${_prateEsc(_PRATE_STATE_TEXT[it.state]||it.state)}</span></td>
    <td class="prate-who">${who}${extra.length?`<div class="prate-note">${extra.join('<br>')}</div>`:''}</td><td class="ppe-c">${act}</td></tr>`;
}
function _prateInnerHTML(){
  const can=_prateIsOwner();
  const head=`<div class="ppe-head"><div class="ppe-h">Piece rates · پیس ریٹ</div>${can&&_prateState==='ok'?`<button class="btn-outline ppe-btn" onclick="window.prateAddOpen()">New rate</button>`:''}</div>
    <div class="ppe-sub">What a cutting master is paid for each piece (or dozen) cut. A rate is never edited: add a new one with a later "effective from" day. A payslip uses the rate in force on the day the work was done; an article's own rate beats the all-articles rate.</div>`;
  if(_prateState==='error'){
    return head+`<div class="ppe-warn" role="alert" id="prate-err">${_prateEsc(_prateErr||'The rate card could not be read.')} <button class="btn-outline ppe-btn" onclick="window.prateRetry()">Retry</button></div>`;
  }
  if(_prateState!=='ok'||!Array.isArray(_prateRows)){
    return head+`<div class="ppe-sub" id="prate-loading">Reading the rate card…</div>`;
  }
  const v=ppieceRatesView(_prateRows,_prateToday());
  const note=can?'':`<div class="ppe-sub">Only an owner can change rates. You can read them because payslips use them.</div>`;
  const lookup=v.lookup?'':`<div class="ppe-warn" role="alert">The rate lookup is not loaded, so the rate in force cannot be marked. Reload the page.</div>`;
  if(!v.groups.length)return head+note+lookup+`<div class="empty prate-empty" id="prate-empty">No rates yet. Cutting masters cannot be paid by piece until an owner adds one.</div>`;
  const body=v.groups.map(g=>`<div class="prate-group"><div class="prate-group-h">${_prateEsc(g.label)}${g.articleCode===''?' <span class="ppe-dim">(used when an article has no rate of its own)</span>':''}</div>
    <div class="ppe-scroll"><table class="ppe-table prate-table"><thead><tr><th>Rate</th><th>From</th><th>Status</th><th>Entered by</th><th></th></tr></thead><tbody>${g.items.map(it=>_prateRowHTML(it,can)).join('')}</tbody></table></div></div>`).join('');
  return head+note+lookup+body;
}
function ppieceRatesSectionHTML(){
  if(!_prateCanView())return'';
  return`<div class="card ppe-sec prate-sec" id="prate-sec">${_prateInnerHTML()}</div>`;
}
function _prateRepaint(){
  try{const el=document.getElementById('prate-sec');if(el)el.innerHTML=_prateInnerHTML();}catch(e){try{console.error('prate repaint failed',e);}catch(_e){}}
}
async function ppieceRatesAfterRender(){
  try{
    if(typeof currentPage==='undefined'||currentPage!=='hrm-policy'||!_prateCanView())return;
    if(_prateState==='loading')return;
    await ppieceRatesLoad();
    _prateRepaint();
  }catch(e){try{console.error('ppieceRatesAfterRender failed',e);}catch(_e){}}
}
function _prateOpenModal(inner){
  const old=document.getElementById('hrm-modal-back');if(old&&old.remove)old.remove();
  const back=document.createElement('div');back.className='hrm-modal-back';back.id='hrm-modal-back';
  back.onclick=ev=>{if(ev.target===back)window.prateCancel();};
  back.innerHTML=`<div class="hrm-modal ppe-modal prate-modal" onclick="event.stopPropagation()">${inner}</div>`;
  document.body.appendChild(back);
}
window.prateCancel=function(){
  _prateModal=null;
  if(typeof window.hrmCloseModal==='function')window.hrmCloseModal();else{const b=document.getElementById('hrm-modal-back');if(b&&b.remove)b.remove();}
};
window.prateRetry=async function(){await ppieceRatesAfterRender();};
window.prateAddOpen=function(){
  if(!_prateIsOwner())return _prateToast('Owners only.',true);
  _prateModal={kind:'add',ack:''};
  _prateOpenModal(`<h3>New piece rate</h3>
    <div class="sub">Cutting. The rate is saved as it is and never edited; to change it later add a new rate.</div>
    <div class="field"><label for="prate-f-article">Article code <span class="ppe-dim">(blank = all articles)</span></label><input id="prate-f-article" class="ppe-in" maxlength="20" autocomplete="off"></div>
    <div class="field"><label for="prate-f-unit">Paid per</label><select id="prate-f-unit" class="ppe-in"><option value="piece" selected>piece</option><option value="dozen">dozen (12 pieces)</option></select></div>
    <div class="field"><label for="prate-f-rate">Rate in rupees <span class="ppe-dim">(up to 2 decimals, e.g. 2.50)</span></label><input id="prate-f-rate" class="ppe-in" inputmode="decimal" autocomplete="off"></div>
    <div class="field"><label for="prate-f-from">Effective from</label><input id="prate-f-from" type="date" class="ppe-in" value="${_prateEsc(_prateToday())}"></div>
    <div class="field"><label for="prate-f-note">Note <span class="ppe-dim">(optional)</span></label><input id="prate-f-note" class="ppe-in" maxlength="${PRATE_NOTE_MAX}"></div>
    <div id="prate-f-warn" class="ppe-sub" role="status"></div>
    <div class="ppe-actions-end"><button class="btn-outline" onclick="window.prateCancel()">Cancel</button>
      <button class="btn-primary ppe-btn" id="prate-go" onclick="window.prateAddGo()">Add rate</button></div>`);
};
function _prateReadAddForm(){
  const get=id=>{const el=document.getElementById(id);return el?String(el.value==null?'':el.value).trim():'';};
  return{articleCode:get('prate-f-article'),unit:get('prate-f-unit'),rate:get('prate-f-rate'),effectiveFrom:get('prate-f-from'),note:get('prate-f-note')};
}
window.prateAddGo=async function(){
  const m=_prateModal;
  if(!m||m.kind!=='add')return;
  const input=_prateReadAddForm(),c=ppieceRateClean(input);
  if(!c.ok)return _prateToast(c.error,true);
  const btn=document.getElementById('prate-go'),warn=document.getElementById('prate-f-warn');
  if(btn)btn.disabled=true;
  // a rate dated before a paid week does not change that week: say which, and ask once more
  const ackKey=c.data.articleCode+'|'+c.data.effectiveFrom;
  if(m.ack!==ackKey){
    const pw=await ppieceRatePaidWeeks(c.data.effectiveFrom);
    m.ack=ackKey;
    let text='';
    if(!pw.ok)text='The paid weeks could not be checked ('+pw.error+'). A rate never changes a payslip that is already paid. Press the button again to add it anyway.';
    else if(pw.weeks.length)text='These paid weeks are NOT changed by this rate: '+pw.weeks.slice(0,6).map(w=>w.periodStart+' to '+w.periodEnd).join('; ')+(pw.weeks.length>6?'; and '+(pw.weeks.length-6)+' more':'')+'. Press the button again to add the rate.';
    if(text){
      if(warn)warn.textContent=text;
      if(btn){btn.disabled=false;btn.textContent='Add rate anyway';}
      return;
    }
  }
  const res=await ppieceRateAdd(input);
  if(res.ok){_prateToast('Rate added ✓');window.prateCancel();_prateRepaint();return;}
  _prateToast('Not added. '+res.error,true);
  if(btn)btn.disabled=false;
  if(res.code==='duplicate'||res.code==='unread'){try{await ppieceRatesLoad();}catch(_e){}_prateRepaint();}
};
window.prateVoidOpen=function(id){
  if(!_prateIsOwner())return _prateToast('Owners only.',true);
  const r=(_prateRows||[]).find(x=>x&&x.id===id);
  if(!r||r.status!=='active')return _prateToast('That rate was not found.',true);
  _prateModal={kind:'void',id};
  _prateOpenModal(`<h3>Void this rate</h3>
    <div class="sub">${_prateEsc(r.articleCode||'All articles')} · ${_prateEsc(ppieceRatePaisaText(r.ratePaisa,r.unit))} · from ${_prateEsc(r.effectiveFrom||'—')}</div>
    <div class="ppe-sub">A voided rate stays on the card, struck through. Payslips already saved keep the rate they were made with.</div>
    <div class="field"><label for="prate-v-reason">Reason *</label><textarea id="prate-v-reason" class="ppe-text" rows="2" maxlength="${PRATE_REASON_MAX}"></textarea></div>
    <div class="ppe-actions-end"><button class="btn-outline" onclick="window.prateCancel()">Cancel</button>
      <button class="btn-primary ppe-btn" id="prate-vgo" onclick="window.prateVoidGo()">Void rate</button></div>`);
};
window.prateVoidGo=async function(){
  const m=_prateModal;
  if(!m||m.kind!=='void')return;
  const el=document.getElementById('prate-v-reason'),reason=_prateClean(el?el.value:'');
  if(!reason)return _prateToast('A reason is required.',true);
  const btn=document.getElementById('prate-vgo');if(btn)btn.disabled=true;
  const res=await ppieceRateVoid(m.id,reason);
  if(res.ok){_prateToast('Rate voided ✓');window.prateCancel();_prateRepaint();return;}
  _prateToast('Not voided. '+res.error,true);
  if(res.code==='missing'||res.code==='already-void'||res.code==='forbidden'){window.prateCancel();try{await ppieceRatesLoad();}catch(_e){}_prateRepaint();}
  else if(btn)btn.disabled=false;
};

// ── 2. the profile: the cutting master name ─────────────────────────────────────────────────────────────────────────────
/* The text as typed -> {ok,alias,key}. whitespace collapsed and trimmed; '' = no alias; more than 40 characters is REFUSED (never cut
   silently, so what the owner sees is what is stored). key = ppieceKey (lower-case, the same key the weekly counting uses). */
function ppieceAliasClean(text){
  const a=_prateClean(text);
  if(a.length>PRATE_ALIAS_MAX)return{ok:false,code:'bad-alias',error:'The cutting master name must be '+PRATE_ALIAS_MAX+' characters or fewer.'};
  return{ok:true,alias:a,key:a?_prateKey(a):''};
}
/* Live matching for the form. `emps` = the people as the page holds them (advisory; payroll re-reads from the server). The person being
   edited is treated as an ACTIVE piece person, which is the case the alias matters for. Returns {ok,alias,key,conflicts:[{id,name}]|null,
   passes:n|null}: `conflicts` null when the lookup is not loaded; `passes` = fabric passes of the last 8 weeks (Monday weeks, this one
   included) from `passes` (the page's allPasses) using that name, null when the passes or the date helpers are not available. */
function ppieceAliasCheck(aliasText,selfId,emps,passes,today){
  const c=ppieceAliasClean(aliasText);
  if(!c.ok)return c;
  let conflicts=null;
  if(c.key&&typeof ppieceAliasMap==='function'){
    const list=Array.isArray(emps)?emps:[];
    const self=list.find(x=>x&&(x._id===selfId||x.id===selfId))||{};
    const cand=Object.assign({},self,{_id:selfId||'(new)',id:selfId||'(new)',cutMasterAlias:c.alias,payType:'piece',status:'active'});
    // the alias map takes the people who can be paid by piece (active, payType piece); the caller filters, the map does not
    const elig=typeof ppieceAliasEligible==='function'?ppieceAliasEligible:(x=>!!x&&x.status!=='inactive'&&x.payType==='piece');
    const others=list.filter(x=>x&&x._id!==selfId&&x.id!==selfId&&elig(x));
    let m=null;
    try{m=ppieceAliasMap(others.concat([cand]));}catch(_e){m=null;}
    if(m&&m.conflicts){
      const ids=m.conflicts[c.key]||[];
      conflicts=ids.filter(i=>i!==(selfId||'(new)')).map(i=>{const o=list.find(x=>x&&(x._id===i||x.id===i));return{id:i,name:o&&typeof o.name==='string'?o.name:''};});
    }else if(m)conflicts=[];
  }else if(!c.key)conflicts=[];
  let n=null;
  if(c.key&&Array.isArray(passes)&&typeof ppieceDayOf==='function'&&typeof ppieceWeekStart==='function'){
    const t=today||_prateToday(),from=_prateAddDays(ppieceWeekStart(t),-49);
    n=0;
    passes.forEach(g=>{
      if(!g||g.gpType!=='fabric'||_prateKey(g.cutMaster)!==c.key)return;
      const d=ppieceDayOf(g);
      if(d&&d>=from&&d<=t)n++;
    });
  }
  return{ok:true,alias:c.alias,key:c.key,conflicts,passes:n};
}
function _prateAddDays(day,n){
  const t=new Date(Date.UTC(+day.slice(0,4),+day.slice(5,7)-1,+day.slice(8,10)+n));
  return t.toISOString().slice(0,10);
}
function _prateAliasStatusText(r){
  if(!r.ok)return r.error;
  if(!r.alias)return'No cutting master name: this person is not matched to any fabric issue, so nothing is paid by piece.';
  const bits=[];
  if(r.conflicts===null)bits.push('Matching to other people could not be checked.');
  else if(r.conflicts.length)bits.push('Another active piece person already has this name ('+r.conflicts.map(x=>x.name||x.id).join(', ')+'). A shared name pays nobody until one is changed.');
  else bits.push('No other active piece person has this name.');
  if(r.passes===null)bits.push('Recent fabric issues were not checked.');
  else bits.push(r.passes+' fabric '+(r.passes===1?'issue uses':'issues use')+' this name in the last 8 weeks.');
  return bits.join(' ');
}
window.prateAliasInput=function(){
  try{
    const inp=document.getElementById('ef-cutalias'),box=document.getElementById('ef-cutalias-status');
    if(!inp||!box)return;
    const id=(typeof _hrmFormEmpId!=='undefined'&&_hrmFormEmpId)?_hrmFormEmpId:'';
    const r=ppieceAliasCheck(inp.value,id,typeof allEmployees!=='undefined'?allEmployees:[],typeof allPasses!=='undefined'?allPasses:null);
    box.textContent=_prateAliasStatusText(r);
  }catch(e){/* cosmetic */}
};
function _prateStoredAlias(id){
  const list=(typeof allEmployees!=='undefined'&&Array.isArray(allEmployees))?allEmployees:[];
  const e=id?list.find(x=>x&&x._id===id):null;
  return e&&typeof e.cutMasterAlias==='string'?_prateClean(e.cutMasterAlias):'';
}
/* The hook js/hrm.js calls from hrmSaveEmployee: {data:{...}} to merge into the payload, or {error}. A piece person is ALWAYS weekly
   (the pay-structure form forces it). Only an OWNER's save carries cutMasterAlias (the rules refuse a manager's), and only when it
   changed (or a new person has one), so a manager's save and an unchanged owner save carry no owner key at all. */
function ppieceProfilePayload(id){
  const out={data:{}};
  const ptEl=document.getElementById('ef-paytype');
  if(ptEl&&ptEl.value==='piece')out.data.payCycle='weekly';
  if(!_prateIsOwner())return out;
  const el=document.getElementById('ef-cutalias');
  if(!el)return out;
  const c=ppieceAliasClean(el.value);
  if(!c.ok)return{error:c.error};
  if(c.alias===_prateStoredAlias(id))return out;
  if(!id&&!c.alias)return out;
  out.data.cutMasterAlias=c.alias;
  return out;
}
function ppiecePayCycle(payType,cycle){return payType==='piece'?'weekly':cycle;}

// ── 2. the profile: reference income (pure) ─────────────────────────────────────────────────────────────────────────────
const _PRATE_BASIS_TEXT={auto8:'the average of the last 8 paid weeks',auto:'the average of the paid weeks so far',owner:'typed by an owner'};
function ppieceReferenceStored(emp){
  const e=(emp&&typeof emp==='object')?emp:{};
  const amount=_prateInt(e.referenceIncome)&&e.referenceIncome>0?e.referenceIncome:null;
  return{amount,basis:typeof e.referenceIncomeBasis==='string'?e.referenceIncomeBasis:'',weeks:_prateInt(e.referenceIncomeWeeks)?e.referenceIncomeWeeks:0,
    setAt:Number(e.referenceIncomeSetAt)||0,setBy:typeof e.referenceIncomeSetBy==='string'?e.referenceIncomeSetBy:'',note:typeof e.referenceIncomeNote==='string'?e.referenceIncomeNote:''};
}
/* `slips` = the person's payslips as read (any status; the core picks the paid weekly piece ones). {stored,derived,outOfDate,needsOwner}:
   derived is ppieceReferenceIncome's answer ({amount|null,weeks,basis,slipIds}); outOfDate = a derived amount exists and differs from
   the stored one (the Due list reads this); needsOwner = fewer than 4 paid weeks, so an owner must type a value. */
function ppieceReferenceStatus(emp,slips){
  const stored=ppieceReferenceStored(emp);
  if(typeof ppieceReferenceIncome!=='function')return{ok:false,stored,derived:null,outOfDate:false,needsOwner:false};
  let derived;
  try{derived=ppieceReferenceIncome(Array.isArray(slips)?slips:[]);}catch(_e){return{ok:false,stored,derived:null,outOfDate:false,needsOwner:false};}
  const has=!!derived&&derived.amount!==null&&derived.amount!==undefined;
  return{ok:true,stored,derived,outOfDate:has&&derived.amount!==stored.amount,needsOwner:!has};
}
function ppieceReferenceLineText(e){
  const s=ppieceReferenceStored(e);
  if(s.amount===null)return'Not set yet. It is worked out from paid weekly piece payslips (at least 4 weeks), or typed by an owner.';
  const how=_PRATE_BASIS_TEXT[s.basis]||'set earlier';
  return _prateMoney(s.amount)+' a month — '+how+(s.basis==='owner'&&s.note?' ('+s.note+')':'')+(s.setAt?', set '+_prateDayOfMs(s.setAt):'');
}
// the profile view: the stored line, and for an owner the Update button
function ppieceReferenceViewHTML(e){
  const can=_prateIsOwner()&&e&&e._id;
  return`<span id="emp-refincome-text">${_prateEsc(ppieceReferenceLineText(e))}</span>${can?` <button class="btn-outline ppe-mini prate-ref-btn" onclick="window.prateRefOpen('${_prateEsc(e._id)}')">Update reference income</button>`:''}`;
}
// the profile view: the cutting master name as one more row of the Pay structure grid (everyone who can open the profile sees it)
function ppieceAliasViewHTML(e){
  const a=e&&typeof e.cutMasterAlias==='string'?_prateClean(e.cutMasterAlias):'';
  return`<div class="hrm-kv"><span class="k">Cutting master name</span><span class="v">${a?_prateEsc(a):'—'}</span></div>`;
}
// the pieces added to the employee form
function ppieceProfileFormHTML(e){
  const pt=e&&e.payType==='piece';
  const alias=e&&typeof e.cutMasterAlias==='string'?e.cutMasterAlias:'';
  const owner=_prateIsOwner();
  const field=owner
    ?`<input id="ef-cutalias" class="prate-in" maxlength="${PRATE_ALIAS_MAX}" value="${_prateEsc(alias)}" autocomplete="off" oninput="window.prateAliasInput()" aria-describedby="ef-cutalias-status">`
    :`<div id="ef-cutalias-ro" class="prate-ro">${alias?_prateEsc(alias):'—'}</div><div class="prate-sub">Only an owner can change this.</div>`;
  return`<div class="field prate-alias" id="ef-cutalias-wrap" style="${pt?'':'display:none'}"><label for="ef-cutalias">Cutting master name</label>${field}
    <div id="ef-cutalias-status" class="prate-sub" role="status"></div>
    <div class="prate-sub">The name written in "Cutting master" on the fabric issue. Case does not matter. Piece-rate staff are paid weekly.</div></div>`;
}
// called by the form when it opens and when the pay type changes (piece -> weekly cycle forced, the name field and reference line shown)
function ppieceProfileSync(piece,empId){
  try{
    const wrap=document.getElementById('ef-cutalias-wrap');
    if(wrap&&wrap.style)wrap.style.display=piece?'':'none';
    const cyc=document.getElementById('ef-paycycle');
    if(cyc){
      if(piece){
        if(cyc.value!=='weekly'){_pratePrevCycle=cyc.value;cyc.value='weekly';}
        cyc.disabled=true;
      }else{
        cyc.disabled=false;
        if(_pratePrevCycle&&cyc.value==='weekly'){cyc.value=_pratePrevCycle;}
        _pratePrevCycle='';
      }
    }
    const line=document.getElementById('ef-refincome');
    if(line&&piece){
      const list=(typeof allEmployees!=='undefined'&&Array.isArray(allEmployees))?allEmployees:[];
      const e=empId?list.find(x=>x&&x._id===empId):null;
      line.textContent=ppieceReferenceLineText(e);
    }
    if(piece&&document.getElementById('ef-cutalias'))window.prateAliasInput();
  }catch(e){/* cosmetic */}
}

// ── 2. the profile: update reference income (reads, preview, apply) ─────────────────────────────────────────────────────
function _prateRefHave(){return typeof ppieceReferenceIncome==='function'&&typeof ppolGradeFor==='function'&&typeof ppolPolicy==='function'&&typeof ppolGradeEffects==='function';}
function _prateEmpFp(e){
  e=e||{};
  const f=k=>e[k]===undefined?null:e[k];
  return JSON.stringify([f('referenceIncome'),f('referenceIncomeSetAt'),f('paygrade'),f('payType'),f('status'),f('basicSalary')]);
}
function _prateSlipFp(s){s=s||{};const f=k=>s[k]===undefined?null:s[k];return JSON.stringify([f('status'),f('cycle'),f('payType'),f('periodEnd'),f('grossSalary')]);}
/* The decision, from already-read data (pure): {ok,amount,basis,weeks,slipIds,from,to,gradeChanges,derived} or {ok:false,code,error}.
   mode 'auto': needs a derived amount (4 or more paid weeks). mode 'owner': only when there is none, a whole-rupee amount. */
function _prateRefPlan(emp,slips,polDoc,mode,amountIn){
  if(!emp||emp.payType!=='piece')return{ok:false,code:'not-piece',error:'This person is not paid by piece.'};
  const d=ppieceReferenceIncome(Array.isArray(slips)?slips:[]);
  const have=!!d&&d.amount!==null&&d.amount!==undefined;
  let amount,basis,weeks,slipIds;
  if(mode==='auto'){
    if(!have)return{ok:false,code:'need-owner',error:'Fewer than 4 paid weeks are on file, so there is nothing to average. An owner types a value instead.'};
    if(!_prateInt(d.amount)||d.amount<0)return{ok:false,code:'failed',error:'The average could not be worked out.'};
    if(d.basis!=='auto8'&&d.basis!=='auto')return{ok:false,code:'failed',error:'The average could not be worked out.'};
    amount=d.amount;basis=d.basis;weeks=_prateInt(d.weeks)?d.weeks:0;slipIds=Array.isArray(d.slipIds)?d.slipIds.slice(0,8):[];
  }else if(mode==='owner'){
    if(have)return{ok:false,code:'use-auto',error:'There are enough paid weeks ('+d.weeks+') to work it out, so the average is used.'};
    const n=typeof amountIn==='number'?amountIn:(typeof amountIn==='string'&&/^\d{1,9}$/.test(amountIn.trim())?parseInt(amountIn.trim(),10):NaN);
    if(!_prateInt(n)||n<1||n>PRATE_REF_MAX)return{ok:false,code:'bad-amount',error:'Type the monthly income as a whole number of rupees from 1 to '+_prateGroup(PRATE_REF_MAX)+'.'};
    amount=n;basis='owner';weeks=0;slipIds=[];
  }else return{ok:false,code:'invalid',error:'Unknown update type.'};
  const from=typeof emp.paygrade==='string'?emp.paygrade:'';
  let to=from;
  if(emp.status!=='inactive'){const g=ppolGradeFor(amount,polDoc);if(g)to=g;}
  return{ok:true,amount,basis,weeks,slipIds,from,to,gradeChanges:to!==from,derived:d};
}
function _prateRefSignature(emp,slips,plan,polDoc){
  const used=(plan.slipIds||[]).map(id=>{const s=(slips||[]).find(x=>x&&(x.id===id||x._id===id));return[id,_prateSlipFp(s)];});
  return'rf1:'+JSON.stringify([emp._id||emp.id,_prateEmpFp(emp),plan.amount,plan.basis,plan.weeks,used,plan.from,plan.to,typeof ppolBandsHash==='function'?ppolBandsHash(ppolPolicy(polDoc).bands):'']);
}
/* Server reads for one person: the employee, their payslips, the policy; and (soft) their loans for the preview warnings. A refused or
   offline-copy read of the first three is `unread`. */
async function _prateRefLoad(empId){
  if(typeof empId!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(empId))_prateThrow('missing','That person was not found.');
  const emp=await _prateServerDoc(doc(db,'employees',empId),'the employee');
  if(!emp)_prateThrow('missing','That person was not found.');
  const slips=await _prateServerRows(query(collection(db,'payslips'),where('employeeId','==',empId)),'the payslips');
  const polDoc=await _prateServerDoc(doc(db,'hrm_policies','main'),'the policy');
  if(!polDoc)_prateThrow('missing','The policy document was not found.');
  let loans=[],loansRead=true;
  try{loans=await _prateServerRows(query(collection(db,'loans'),where('employeeId','==',empId)),'the loans');}catch(_e){loans=[];loansRead=false;}
  return{emp,slips,polDoc,loans,loansRead};
}
/* The owner's preview. {ok,...} with the stored values, the derived value, the proposed amount/basis, the grade move and its effects
   (Phase C's ppolGradeEffects: loan limit, installment cap, discount, before and after), and a `signature` the apply must present.
   opts.mode 'auto' | 'owner' (default: auto when there is a derived value, else owner); opts.amount for 'owner'. Codes: forbidden, unread,
   missing, not-piece, need-owner, use-auto, bad-amount, failed. */
async function ppieceReferencePreview(empId,opts){
  try{
    if(!_prateIsOwner())return _prateFail('forbidden','Only an owner can update a reference income.');
    if(!_prateRefHave())return _prateFail('failed','The payroll modules are not loaded. Reload the page.');
    const o=(opts&&typeof opts==='object')?opts:{};
    const L=await _prateRefLoad(empId);
    const st=ppieceReferenceStatus(L.emp,L.slips);
    if(!st.ok)return _prateFail('failed','The reference income could not be worked out.');
    const mode=o.mode||(st.needsOwner?'owner':'auto');
    const base={stored:st.stored,derived:st.derived,needsOwner:st.needsOwner,emp:{id:empId,name:L.emp.name||'',paygrade:L.emp.paygrade||'',status:L.emp.status||''},mode,loansRead:L.loansRead};
    // an owner value with no amount typed yet: the screen asks for it (nothing to preview, nothing to sign)
    if(mode==='owner'&&(o.amount===undefined||o.amount===null||o.amount==='')){
      if(L.emp.payType!=='piece')return Object.assign({ok:false,code:'not-piece',error:'This person is not paid by piece.'},base);
      if(!st.needsOwner)return Object.assign({ok:false,code:'use-auto',error:'There are enough paid weeks ('+st.derived.weeks+') to work it out, so the average is used.'},base);
      return Object.assign({ok:true,needsAmount:true},base);
    }
    const plan=_prateRefPlan(L.emp,L.slips,L.polDoc,mode,o.amount);
    if(!plan.ok)return Object.assign({},plan,base,{ok:false});
    const empOld=L.emp,empNew=Object.assign({},L.emp,{referenceIncome:plan.amount});
    const pol=L.polDoc;
    const effBefore=ppolGradeEffects(empOld,plan.from,plan.from,pol,pol,L.loans);
    const effAfter=ppolGradeEffects(empNew,plan.from,plan.to,pol,pol,L.loans);
    return Object.assign({},base,{ok:true,amount:plan.amount,basis:plan.basis,weeks:plan.weeks,slipIds:plan.slipIds,from:plan.from,to:plan.to,
      gradeChanges:plan.gradeChanges,effectsBefore:effBefore,effectsAfter:effAfter,signature:_prateRefSignature(L.emp,L.slips,plan,L.polDoc)});
  }catch(e){return _prateMap(e);}
}
/* Apply an update. args {employeeId, mode, amount?, reason?, expect}. Owners only, never throws. It RE-READS everything from the server
   (it does not trust the preview), refuses when the signature differs from `expect` (code `stale`), then ONE transaction re-reads the
   person, the policy and every slip used and writes the reference fields (+ the grade fields when the grade changes and the person is
   active). Afterwards, outside the transaction: memory, the staff directory (sdSync) and one activity row (no money). Codes: forbidden,
   invalid, reason, offline, busy, unread, missing, not-piece, need-owner, use-auto, bad-amount, stale, permission, failed. */
async function ppieceReferenceApply(args){
  try{
    const a=(args&&typeof args==='object')?args:{};
    if(!_prateIsOwner())return _prateFail('forbidden','Only an owner can update a reference income.');
    if(!_prateRefHave())return _prateFail('failed','The payroll modules are not loaded. Reload the page.');
    if(a.mode!=='auto'&&a.mode!=='owner')return _prateFail('invalid','Unknown update type.');
    if(typeof a.expect!=='string'||!a.expect)return _prateFail('invalid','There is no preview to apply. Preview again.');
    const why=_prateClean(a.reason);
    if(a.mode==='owner'){
      if(!why)return _prateFail('reason','A reason is required when you type the value.');
      if(why.length>PRATE_REASON_MAX)return _prateFail('reason','The reason must be '+PRATE_REASON_MAX+' characters or fewer.');
    }else if(why.length>PRATE_REASON_MAX)return _prateFail('reason','The reason must be '+PRATE_REASON_MAX+' characters or fewer.');
    if(_prateOffline())return _prateFail('offline','You are offline. Nothing was saved — try again when you are connected.');
    if(_prateRefBusy)return _prateFail('busy','An update is already in progress.');
    _prateRefBusy=true;
    try{return await _prateRefRun(a,why);}
    finally{_prateRefBusy=false;}
  }catch(e){return _prateMap(e);}
}
async function _prateRefRun(a,why){
  const STALE='Something changed since the preview (the person, a payslip or the grade bands) — preview again. Nothing was saved.';
  const empId=a.employeeId,L=await _prateRefLoad(empId);
  const plan=_prateRefPlan(L.emp,L.slips,L.polDoc,a.mode,a.amount);
  if(!plan.ok)return plan;
  if(_prateRefSignature(L.emp,L.slips,plan,L.polDoc)!==a.expect)return _prateFail('stale',STALE);
  const empRef=doc(db,'employees',empId),polRef=doc(db,'hrm_policies','main'),now=Date.now();
  const fp0=_prateEmpFp(L.emp),bands0=ppolBandsHash(ppolPolicy(L.polDoc).bands);
  const slipFps={};plan.slipIds.forEach(id=>{const s=L.slips.find(x=>x&&(x.id===id||x._id===id));slipFps[id]=_prateSlipFp(s);});
  let patch=null;
  await runTransaction(hdb,async tx=>{
    patch=null;
    const es=await tx.get(empRef);
    const ps=await tx.get(polRef);
    const ss=await Promise.all(plan.slipIds.map(id=>tx.get(doc(db,'payslips',id))));
    if(!es.exists())_prateThrow('missing','That person was not found.');
    if(!ps.exists())_prateThrow('missing','The policy document was not found.');
    const live=es.data()||{};
    if(_prateEmpFp(live)!==fp0)_prateThrow('stale',STALE);
    if(ppolBandsHash(ppolPolicy(ps.data()||{}).bands)!==bands0)_prateThrow('stale',STALE);
    ss.forEach((s,i)=>{
      const id=plan.slipIds[i];
      if(!s.exists()||(s.data()||{}).status!=='paid'||_prateSlipFp(s.data())!==slipFps[id])_prateThrow('stale',STALE);
    });
    patch={referenceIncome:plan.amount,referenceIncomeBasis:plan.basis,referenceIncomeWeeks:plan.weeks,referenceIncomeFromSlips:plan.slipIds.slice(),
      referenceIncomeSetAt:now,referenceIncomeSetBy:_prateU(),referenceIncomeNote:a.mode==='owner'?why:'',updatedAt:now};
    if(plan.gradeChanges)Object.assign(patch,{paygrade:plan.to,paygradeBasis:'reference',paygradeFrom:plan.from,paygradeSetAt:now,paygradeSetBy:_prateU()});
    tx.update(empRef,patch);
  });
  // committed. Memory, the staff directory and the activity log follow; none of them can undo the update.
  try{
    const list=(typeof allEmployees!=='undefined'&&Array.isArray(allEmployees))?allEmployees:null;
    const mem=list&&list.find(x=>x&&x._id===empId);
    if(mem)Object.assign(mem,patch);
  }catch(_e){/* memory only */}
  let synced=false;
  if(typeof sdSync==='function'){
    try{const r=await sdSync(empId,Object.assign({},L.emp,patch,{_id:empId}));synced=!!(r&&r.ok);}catch(_e){synced=false;}
  }
  await _prateLogActivity('Reference income updated',(L.emp.name||empId)+' ('+plan.basis+', '+plan.weeks+' weeks)'+(plan.gradeChanges?'; grade '+(plan.from||'—')+' → '+plan.to:''));
  return{ok:true,employeeId:empId,amount:plan.amount,basis:plan.basis,weeks:plan.weeks,gradeChanged:plan.gradeChanges,from:plan.from,to:plan.to,synced,syncFailed:typeof sdSync==='function'&&!synced};
}

// ── 2. the profile: the owner's Update screen ───────────────────────────────────────────────────────────────────────────
function _prateEffText(b,a){
  const bits=[];
  const m=n=>(n===null||n===undefined)?'—':_prateMoney(n);
  if(b.loanLimitBefore!==null||a.loanLimitAfter!==null)bits.push('Loan limit '+m(b.loanLimitBefore)+' → '+m(a.loanLimitAfter));
  if(b.capBefore!==null||a.capAfter!==null)bits.push('Installment cap '+m(b.capBefore)+' → '+m(a.capAfter));
  if(b.discountBefore!==null||a.discountAfter!==null)bits.push('Discount '+(b.discountBefore===null?'—':b.discountBefore+'%')+' → '+(a.discountAfter===null?'—':a.discountAfter+'%'));
  return bits.join(' · ');
}
function _prateRefModalHTML(pv){
  const name=_prateEsc(pv.emp.name||'—');
  if(!pv.ok)return`<h3>Reference income</h3><div class="sub">${name}</div><div class="ppe-warn" role="alert">${_prateEsc(pv.error||'Could not be worked out.')}</div>
    <div class="ppe-actions-end"><button class="btn-outline" onclick="window.prateCancel()">Close</button></div>`;
  const st=pv.stored,derived=pv.derived,haveDerived=!!derived&&derived.amount!==null&&derived.amount!==undefined;
  const cur=`<div class="ppe-sub">Now: ${_prateEsc(st.amount===null?'not set':_prateMoney(st.amount)+' a month — '+(_PRATE_BASIS_TEXT[st.basis]||'set earlier'))}.</div>`;
  const calc=haveDerived?`<div class="ppe-sub">Worked out from ${_prateEsc(String(derived.weeks))} paid weeks: <strong>${_prateEsc(_prateMoney(derived.amount))}</strong> a month${derived.amount!==st.amount&&st.amount!==null?' (different from the stored figure)':''}.</div>`
    :`<div class="ppe-sub">Fewer than 4 paid weekly piece payslips are on file${derived&&derived.weeks?' ('+_prateEsc(String(derived.weeks))+')':''}, so there is nothing to average. Type a monthly income and the reason.</div>`;
  const inputs=(amountVal)=>`<div class="field"><label for="prate-r-amount">Monthly income (PKR) *</label><input id="prate-r-amount" class="ppe-in" inputmode="numeric" value="${_prateEsc(amountVal)}"></div>
      <div class="field"><label for="prate-r-reason">Reason *</label><textarea id="prate-r-reason" class="ppe-text" rows="2" maxlength="${PRATE_REASON_MAX}"></textarea></div>`;
  let body='',label='Update reference income';
  if(pv.needsAmount){body=inputs('');label='Preview';}
  else{
    const g=pv.gradeChanges?`<div class="ppe-sub"><strong>Grade ${_prateEsc(pv.from||'—')} → ${_prateEsc(pv.to)}</strong> (the band of ${_prateEsc(_prateMoney(pv.amount))}).</div>`:`<div class="ppe-sub">Grade stays ${_prateEsc(pv.from||'—')}.</div>`;
    const eff=_prateEffText(pv.effectsBefore,pv.effectsAfter);
    const loans=pv.loansRead?'':`<div class="ppe-sub">The loans could not be read, so loan warnings are not shown.</div>`;
    const warn=[];
    if(pv.effectsAfter.activeLoanOverCap)warn.push('Has an active loan whose installment is above the new cap (the loan is not changed).');
    if(pv.effectsAfter.pendingLoan)warn.push('Has a loan waiting for approval — check it again.');
    body=`${g}${eff?`<div class="ppe-sub">${_prateEsc(eff)}</div>`:''}${warn.map(w=>`<div class="ppe-warn-s">${_prateEsc(w)}</div>`).join('')}${loans}${pv.mode==='owner'?inputs(String(pv.amount)):''}`;
    if(pv.mode==='owner')label='Save this value';
  }
  return`<h3>Reference income</h3><div class="sub">${name}</div>${cur}${calc}${body}
    <div class="ppe-sub">This sets the figure loans, the grade and the staff discount use for a piece person. It is never changed automatically.</div>
    <div class="ppe-actions-end"><button class="btn-outline" onclick="window.prateCancel()">Cancel</button>
      <button class="btn-primary ppe-btn" id="prate-r-go" onclick="window.prateRefGo()">${label}</button></div>`;
}
window.prateRefOpen=async function(empId){
  if(!_prateIsOwner())return _prateToast('Owners only.',true);
  _prateModal={kind:'ref',empId,pv:null};
  _prateOpenModal('<h3>Reference income</h3><div class="ppe-sub" id="prate-r-loading">Reading the payslips from the server…</div>');
  const pv=await ppieceReferencePreview(empId);
  if(!_prateModal||_prateModal.kind!=='ref'||_prateModal.empId!==empId)return;
  if(!pv.ok&&!pv.emp){
    _prateOpenModal(`<h3>Reference income</h3><div class="ppe-warn" role="alert">${_prateEsc(pv.error||'Could not be read.')}</div><div class="ppe-actions-end"><button class="btn-outline" onclick="window.prateCancel()">Close</button></div>`);
    return;
  }
  _prateModal.pv=pv;
  _prateOpenModal(_prateRefModalHTML(pv));
};
window.prateRefGo=async function(){
  const m=_prateModal;
  if(!m||m.kind!=='ref'||!m.pv||!m.pv.ok)return;
  const pv=m.pv,btn=document.getElementById('prate-r-go');
  const get=id=>{const el=document.getElementById(id);return el?String(el.value==null?'':el.value).trim():'';};
  if(pv.mode==='auto'){
    if(btn)btn.disabled=true;
    return _prateRefDone(await ppieceReferenceApply({employeeId:m.empId,mode:'auto',expect:pv.signature}),btn);
  }
  // an owner-typed value: the first press previews the grade effects of what was typed, the second saves it
  const amount=get('prate-r-amount'),reason=get('prate-r-reason');
  if(pv.needsAmount||amount!==String(pv.amount)){
    if(btn)btn.disabled=true;
    const p2=await ppieceReferencePreview(m.empId,{mode:'owner',amount});
    if(!p2.ok){_prateToast(p2.error||'Could not preview.',true);if(btn)btn.disabled=false;return;}
    m.pv=p2;_prateOpenModal(_prateRefModalHTML(p2));
    const r2=document.getElementById('prate-r-reason');if(r2)r2.value=reason;
    return;
  }
  if(!reason)return _prateToast('A reason is required.',true);
  if(btn)btn.disabled=true;
  return _prateRefDone(await ppieceReferenceApply({employeeId:m.empId,mode:'owner',amount:pv.amount,reason,expect:pv.signature}),btn);
};
function _prateRefDone(res,btn){
  if(res.ok){
    const parts=['Reference income updated.'+(res.gradeChanged?' Grade '+(res.from||'—')+' → '+res.to+'.':'')];
    if(res.syncFailed)parts.push('The staff directory was not updated — rebuild it from Employees ▸ Rebuild staff directory.');
    _prateToast(parts.join(' '),!!res.syncFailed);
    window.prateCancel();
    try{const t=document.getElementById('emp-refincome-text');if(t){const list=(typeof allEmployees!=='undefined'&&Array.isArray(allEmployees))?allEmployees:[];const e=list.find(x=>x&&x._id===res.employeeId);if(e)t.textContent=ppieceReferenceLineText(e);}}catch(_e){/* cosmetic */}
    return;
  }
  _prateToast('Not saved. '+res.error,true);
  if(res.code==='stale'||res.code==='forbidden'||res.code==='missing'){window.prateCancel();}
  else if(btn)btn.disabled=false;
}

if(typeof module!=='undefined'&&module.exports){
  module.exports={ppieceRateParseRupees,ppieceRatePaisaText,ppieceRateClean,ppieceRatesDuplicate,ppieceRatesView,ppieceAliasClean,ppieceAliasCheck,ppieceReferenceStatus};
}
