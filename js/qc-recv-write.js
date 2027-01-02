/* QC flow v1: the DATABASE WRITER for Fulfilment's receiving count against a booked STN (Jan 2027). Names qcrw / _qcrw / QCRW_. Classic script, loaded after js/qc-flow-recv.js (the pure logic)
   and after js/qc-v1-write.js. No screen calls it yet. Everything here is behind the switch (qcv1On(login)); with the switch off every function answers "not switched on" and writes nothing.

   WHAT IS WRITTEN, with ZERO new rules bytes (it uses only what the v2 candidate rules already allow):
     count   warehouse_receipts/{QCR-<stn>-<ms>-<rand>}   the EXISTING receive-stock shape (js/receive-core.js whrDoc): {uid, byName, at: server time, countedBy, lines, total, note, poRef, edits: []}
             lines   = "article|size|0|typed" (one text per size with at least 1 piece; the rule's regex wants 1 to 9999 pieces per line, so a size counted 0 has NO line: it is absent = 0)
             poRef   = the STN id     note = the reason (the person's tag "[emp ...]" at the end when a PIN stamp was given)     countedBy = 'Umair' or 'Fawad' (the rule's list)
     close   stock_transfers/{stn}.recvClose.<count id> = {of, by, byName, role, reason, cause, at}     (a map keyed by count id: several counts each keep their own close; never an array)
     void    stock_transfers/{stn}.recvVoid.<count id>  = {of, by, byName, role, reason, at}
     stock_transfers.status stays 'booked' for ever; the state (awaiting / received / received_short / received_over / closed / void) is DERIVED by qcrwStateOf -> qcfrStateInfo (js/qc-flow-recv.js).

   WHAT THE RULES DO NOT ENFORCE (the weaknesses; the code checks them on the client only):
     - warehouse_receipts create: login umair (isFulfil) or an owner; the rule checks the SHAPE (lines regex, total, countedBy in the two names, note < 300, at == server time, uid, poRef <= 60 chars), NOT that poRef is a real
       booked STN, NOT that the sizes or the article are on that STN, NOT that this STN was counted before, and NOT who the countedBy name really is (an owner may name Umair). A second count of the same STN is not refused by the rules.
     - stock_transfers write (`isQcOps()`-like: the five QC logins, Shahmeer, owners, Mustafa and Arfat): ANY field of ANY transfer, no field list. Any QC-floor login, a checker or the packing login, can write or overwrite
       recvClose / recvVoid, or the booked items themselves. "Only the QC manager / Operations Manager / owner closes" is checked here by the login's role or the PIN stamp's role; the rules only see the login,
       and a stamp's signature is not checked in the browser (see the KNOWN GAP in js/qc-v1-write.js).
     - Umair's login cannot write stock_transfers, so it cannot close or void; the counts are READ by QA, owners, fulfilment (live rules); the combined-final candidate adds `|| isQcManager()` (+20 B) and the Operations Manager needs `|| isProdOpsManager()` (+19 B,
       /mnt/project-files/qc-rules/combined-final/edits-ops-manager-counts-read.json). A login the rules do not let read answers code 'permission' in plain words (qcrwRead / qcrwClose / qcrwVoid). The CODE lets the QC manager, the
       Operations Manager and owners read, close and void (qcrwRead has no role gate; qcrwClose / qcrwVoid use qcfrCanClose / the stamp role); nothing in the code is owner-only.
     - recvClose / recvVoid are plain fields: nothing stops a later overwrite of the same key; this code refuses to overwrite one and answers "already", the rules do not.
     - warehouse_receipts are immutable for everyone but an owner's edit (whrEditOk); a count can therefore only be made void, never removed.
   Every writer: one id per press (opts.opId, else made once per call), an existing document with that id answers {ok:true, already:true} and writes nothing; time = the server-synced clock (qcv1Now); a PIN stamp
   (opts.pin) is checked in shape, person, login and window (qcv1Who); refusals are plain sentences with a code. */
const QCRW_COUNTS='warehouse_receipts';
const QCRW_STNS='stock_transfers';
const QCRW_ID_RE=/^[A-Za-z0-9_-]{3,90}$/;
const QCRW_MAX_QTY=9999;

function _qcrwFail(code,error){return{ok:false,code:code,error:error};}
function _qcrwActor(o){
  const a=o&&o.actor;
  if(a&&typeof a.u==='string'&&a.u)return{u:a.u,name:typeof a.name==='string'&&a.name?a.name:a.u,uid:typeof a.uid==='string'?a.uid:''};
  const s=typeof session!=='undefined'&&session?session:{};
  return{u:typeof s.u==='string'?s.u:'',name:typeof s.name==='string'&&s.name?s.name:(typeof s.u==='string'?s.u:''),uid:(typeof auth!=='undefined'&&auth&&auth.currentUser&&auth.currentUser.uid)||(typeof s.uid==='string'?s.uid:'')};
}
// The switch for THIS writer: qcv1On(login), and the fulfilment login umair (who is not on the QC list qcv1On reads) when the same switch flags (QCV1_ALL / QCV1_USERS) name it.
function _qcrwOn(u){
  if(typeof qcv1On==='function'&&qcv1On(u))return true;
  const k=typeof u==='string'?u.trim().toLowerCase().replace(/@groovy\.op$/,''):'';
  return k===QCFR_RECEIVER&&typeof QCV1_ALL!=='undefined'&&(QCV1_ALL===true||(typeof QCV1_USERS!=='undefined'&&QCV1_USERS.indexOf(k)>-1));
}
// The time of a save: opts.now, else the QC server-synced clock (js/qc-v1-write.js qcv1SyncedNow: the Date header of a same-origin HEAD that is given up after 5 s; HRM's offset, then the PC clock, as the fallback). Whole milliseconds.
function _qcrwNow(u,o){
  if(o&&typeof o.now==='number'&&isFinite(o.now))return Math.floor(o.now);
  if(typeof qcv1SyncedNow==='function')return qcv1SyncedNow();
  return Math.floor(typeof hrmServerNow==='function'?hrmServerNow():Date.now());
}
function _qcrwMs(v){
  if(typeof v==='number'&&isFinite(v))return v;
  if(v&&typeof v.toMillis==='function'){try{return v.toMillis();}catch(e){}}
  if(v&&typeof v.seconds==='number')return v.seconds*1000+Math.floor((v.nanoseconds||0)/1e6);
  if(v&&typeof v.ms==='number')return v.ms;
  return NaN;
}
function _qcrwRand(){const c='abcdefghijklmnopqrstuvwxyz0123456789';let s='';for(let i=0;i<4;i++)s+=c[Math.floor(Math.random()*c.length)];return s;}
function _qcrwPerm(e){return!!e&&(e.code==='permission-denied'||/insufficient permissions/i.test(String(e.message||'')));}
function _qcrwFromError(e){
  if(_qcrwPerm(e))return _qcrwFail('permission','The database refused this login. Counting is for Fulfilment (and owners); closing and voiding are for the QC manager, the Operations Manager and owners. Nothing was saved.');
  const c=e&&e.code,m=String(e&&e.message||e);
  if(c==='unavailable'||/offline|network/i.test(m))return _qcrwFail('offline','No connection. Nothing was saved.');
  return _qcrwFail('failed','Could not save ('+m+').');
}
// The gate every writer shares: switch, offline, the ids. -> a failure, or {a, now, w}.
async function _qcrwGate(stnId,o){
  const a=_qcrwActor(o);
  if(!_qcrwOn(a.u))return _qcrwFail('forbidden','The new QC flow is not switched on for this login, so the receiving count cannot be saved here.');
  if(typeof stnId!=='string'||!/^STN-[0-9]{1,9}$/.test(stnId))return _qcrwFail('invalid','Not a transfer number: '+String(stnId).slice(0,40));
  if(typeof navigator!=='undefined'&&navigator&&navigator.onLine===false)return _qcrwFail('offline','No connection. Nothing was saved.');
  if(typeof qcv1ClockEnsure==='function'){try{const c=qcv1ClockEnsure();if(c)await c;}catch(e){}}   // bounded: never held by a HEAD that does not answer
  else if(typeof hrmEnsureServerClock==='function'){try{await hrmEnsureServerClock();}catch(e){}}
  return{a:a,now:_qcrwNow(a.u,o)};
}
// The STN and its counts, read fresh. -> {ok, stn, receipts:[{id,...}]} | a failure. `counts:false` reads only the STN (the login may not read the counts).
async function _qcrwReadAll(stnId,withCounts){
  let stn;
  try{
    const s=await getDoc(doc(db,QCRW_STNS,stnId));
    if(!s||!s.exists())return _qcrwFail('missing','Transfer '+stnId+' does not exist.');
    stn=Object.assign({},s.data(),{id:stnId});
  }catch(e){return _qcrwFromError(e);}
  if(!withCounts)return{ok:true,stn:stn,receipts:[]};
  try{
    const snap=await getDocs(query(collection(db,QCRW_COUNTS),where('poRef','==',stnId),limit(60)));
    const receipts=((snap&&snap.docs)||[]).map(function(d){return Object.assign({},d.data(),{id:d.id});}).filter(function(r){return r&&r.poRef===stnId;});
    return{ok:true,stn:stn,receipts:receipts};
  }catch(e){
    if(_qcrwPerm(e))return _qcrwFail('permission','This login cannot read the receiving counts (the database rules do not let it yet), so it cannot check the count. Ask an owner.');
    return _qcrwFromError(e);
  }
}
// One stored count document -> the pure record of js/qc-flow-recv.js, plus its id: {stn, lines:[{a,z,booked,counted}], reason, by, at, id, countedBy, byName}. `by` is the document id, so qcfrKey = id@ms.
function _qcrwRecord(stn,r){
  const counts={};
  const parse=typeof whrParse==='function'?whrParse:function(t){return(Array.isArray(t)?t:[]).map(function(x){const m=/^([^|\n]{1,60})\|([^|\n]{1,20})\|(\d{1,4})\|(\d{1,4})$/.exec(String(x));return m?{a:m[1],z:m[2],s:+m[3],t:+m[4]}:null;}).filter(Boolean);};
  const art=String(stn.productCode||'');
  parse(r.lines).forEach(function(l){if(art&&String(l.a).trim().toLowerCase()!==art.trim().toLowerCase())return;counts[l.z]=(counts[l.z]||0)+l.s+l.t;});
  const c=qcfrCount(stn,counts);
  return{stn:stn.id,lines:c.lines.map(function(l){return{a:art,z:l.size,booked:l.booked,counted:l.counted};}),reason:typeof r.note==='string'?r.note:'',after:(/\[after ([A-Za-z0-9_-]{3,90})\]/.exec(typeof r.note==='string'?r.note:'')||[])[1]||'',by:r.id,at:_qcrwMs(r.at),id:r.id,countedBy:r.countedBy,byName:r.byName};
}
// The state of one STN from what the database holds: stn = the transfer document (with recvClose / recvVoid), receipts = its warehouse_receipts. -> qcfrStateInfo's answer + {records}.
function qcrwStateOf(stn,receipts){
  const recs=(Array.isArray(receipts)?receipts:[]).filter(function(r){return r&&r.poRef===stn.id;}).map(function(r){return _qcrwRecord(stn,r);});
  const keyOf={};recs.forEach(function(r){keyOf[r.id]=qcfrKey(r);});
  const mapOf=function(m){return(m&&typeof m==='object'&&!Array.isArray(m)?Object.keys(m):[]).map(function(id){const of=m[id]&&m[id].of,k=keyOf[of]||(of===QCFR_NONE?QCFR_NONE:'');return Object.assign({stn:stn.id,of:k},m[id],{of:k});});};
  const info=qcfrStateInfo(stn,recs,mapOf(stn.recvClose),mapOf(stn.recvVoid));
  return Object.assign({},info,{records:recs});
}
// Read one STN and its state (for a screen). -> {ok, stn, state, count, conflict, counts, records} | a failure ('permission' for a login that cannot read the counts).
async function qcrwRead(stnId,opts){
  const g=await _qcrwGate(stnId,opts||{});if(g.ok===false)return g;
  const r=await _qcrwReadAll(stnId,true);if(r.ok===false)return r;
  return Object.assign({ok:true,stn:r.stn},qcrwStateOf(r.stn,r.receipts));
}

/* qcrwCount(stnId, counts, reason, opts{pin, counter, opId, now, actor}) -> {ok:true, id, stn, total, lines, result, state} | {ok:true, already:true, id} | {ok:false, code, error}
   counts = {size: whole number}; a booked size left out counts as 0. reason: 5+ characters when the count differs from what was booked. counter: 'Umair' or 'Fawad' (the rule's two names; the
   login umair is 'Umair' when omitted). Refused when the STN is already received exactly or closed. codes: forbidden, invalid, pin, refused, permission, offline, missing, failed. */
async function qcrwCount(stnId,counts,reason,opts){
  const o=opts!==null&&typeof opts==='object'?opts:{};
  const g=await _qcrwGate(stnId,o);if(g.ok===false)return g;
  const a=g.a;
  if(typeof qcfrCanCount!=='function'||!qcfrCanCount(a.u))return _qcrwFail('forbidden','Only Fulfilment and the owners count received transfers.');
  const counter=typeof o.counter==='string'&&o.counter?o.counter:(String(a.u).toLowerCase()===QCFR_RECEIVER?(typeof WHR_COUNTERS!=='undefined'?WHR_COUNTERS[0]:''):'');
  if(typeof WHR_COUNTERS!=='undefined'&&WHR_COUNTERS.indexOf(counter)<0)return _qcrwFail('invalid','Say who counted: '+(typeof WHR_COUNTERS!=='undefined'?WHR_COUNTERS.join(' or '):'Umair or Fawad')+'.');
  const w=typeof qcv1Who==='function'?qcv1Who(a.u,o.pin,g.now):{employeeId:'',byName:'',tag:'',role:''};
  if(w.error)return _qcrwFail('pin',w.error);
  const rd=await _qcrwReadAll(stnId,true);if(rd.ok===false)return rd;
  const b=qcfrBuildCount(rd.stn,counts,reason,a.u,g.now);
  if(!b.ok)return _qcrwFail('invalid',b.error);
  const st=qcrwStateOf(rd.stn,rd.receipts);
  // The page that counts says which counts it saw (opts.seen = their ids). A count it did not see is on file: a count made now would hide it or be hidden by it. Nothing is saved; the page reads again. (Review 8, B2.)
  if(Array.isArray(o.seen)){
    const mine=typeof o.opId==='string'?o.opId:'',seen=o.seen.map(String),other=st.records.filter(function(r){return r.id!==mine&&seen.indexOf(r.id)<0;}).sort(function(x,y){return(x.at||0)-(y.at||0);});
    if(other.length){
      const c=other[other.length-1],diff=c.lines.reduce(function(a,l){return a+(l.counted-l.booked);},0);
      return _qcrwFail('refused','Transfer '+stnId+' was counted on another page after you opened this one ('+(c.byName||c.countedBy||'someone')+', '+c.lines.reduce(function(a,l){return a+l.counted;},0)+' of '+c.lines.reduce(function(a,l){return a+l.booked;},0)+' pieces'+(diff?', '+(diff<0?'short':'over'):', matched')+'). Nothing was saved. Read the list again and look at that count first.');
    }
  }
  if(st.state==='received')return _qcrwFail('refused','Transfer '+stnId+' was already counted and matched what was booked. Nothing to count again.');
  if(st.state==='closed')return _qcrwFail('refused','Transfer '+stnId+' is already closed. It cannot be counted again.');
  const art=String(rd.stn.productCode||'').trim();
  if(!art||art.length>60||/[|\n]/.test(art))return _qcrwFail('refused','The article of '+stnId+' cannot be written as a count line ("'+art.slice(0,40)+'").');
  const lines=[];let total=0;
  b.result.lines.forEach(function(l){
    if(l.counted<1)return;   // a size counted 0 has no line (the rule wants 1 or more pieces per line): it stays absent = 0
    lines.push(art+'|'+l.size+'|0|'+l.counted);total+=l.counted;
  });
  const bad=b.result.lines.find(function(l){return l.counted>QCRW_MAX_QTY||String(l.size).length>20||/[|\n]/.test(l.size);});
  if(bad)return _qcrwFail('invalid','Size '+bad.size+': a count line holds 1 to '+QCRW_MAX_QTY+' pieces.');
  if(lines.length<1||total<1)return _qcrwFail('invalid','Nothing was counted. Enter at least 1 piece; if nothing arrived, tell the QC manager.');
  lines.sort();
  // the newest count this page had seen is written into the note, so a later read can tell a count made on purpose over it from one made without seeing it
  let after='';
  if(Array.isArray(o.seen)){const sn=st.records.filter(function(r){return o.seen.map(String).indexOf(r.id)>-1;}).sort(function(x,y){return(x.at||0)-(y.at||0);}).pop();if(sn)after='[after '+sn.id+']';}
  const tag=[after,w.tag||''].filter(Boolean).join(' ');
  const note=((b.record.reason||'')+(b.record.reason&&tag?' ':'')+tag).slice(0,299);
  const id=typeof o.opId==='string'&&o.opId?o.opId:'QCR-'+stnId+'-'+g.now+'-'+_qcrwRand();
  if(!QCRW_ID_RE.test(id))return _qcrwFail('invalid','The count id is not usable.');
  const uid=a.uid;
  if(!uid)return _qcrwFail('forbidden','You are not signed in.');
  try{
    const ref=doc(db,QCRW_COUNTS,id);
    let already=false;
    await runTransaction(db,async function(tx){
      already=false;
      const ex=await tx.get(ref);
      if(ex&&ex.exists()){already=true;return;}
      // The transfer is read INSIDE the transaction: a manager's close that committed after the read above makes this count refuse (and a close that commits meanwhile makes it run again). (Review 8, B6.)
      const sn=await tx.get(doc(db,QCRW_STNS,stnId)),sd=sn&&sn.exists()?sn.data()||{}:null;
      if(!sd)throw _qcrwErr('missing','Transfer '+stnId+' does not exist.');
      const vd=sd.recvVoid&&typeof sd.recvVoid==='object'?sd.recvVoid:{};
      if(sd.recvClose&&typeof sd.recvClose==='object'&&Object.keys(sd.recvClose).some(function(k){return!vd[k];}))throw _qcrwErr('refused','Transfer '+stnId+' was closed by the QC manager while you were counting. It cannot be counted again. Nothing was saved.');
      tx.set(ref,{uid:uid,byName:String(w.byName||a.name||a.u).slice(0,60),at:serverTimestamp(),countedBy:counter,lines:lines,total:total,note:note,poRef:stnId,edits:[]});
    });
    if(already)return{ok:true,already:true,id:id,stn:stnId};
    return{ok:true,id:id,stn:stnId,total:total,lines:lines,result:b.result,state:b.result.exact?'received':(b.result.over&&!b.result.short?'received_over':'received_short')};
  }catch(e){return e&&e.qcrwRefusal?_qcrwFail(e.qcrwRefusal.code,e.qcrwRefusal.error):_qcrwFromError(e);}
}

// The shared part of close and void: the STN, the count and its state; the close / void is refused when it does not fit. -> {ok, stn, rec, st} | a failure.
async function _qcrwTarget(stnId,countRef,what){
  if(typeof countRef!=='string'||!QCRW_ID_RE.test(countRef))return _qcrwFail('invalid','Not a count id: '+String(countRef).slice(0,60));
  const rd=await _qcrwReadAll(stnId,true);if(rd.ok===false)return rd;
  const rec=rd.receipts.find(function(r){return r.id===countRef;});
  if(!rec)return _qcrwFail('refused','Count '+countRef+' is not a count of '+stnId+'.');
  return{ok:true,stn:rd.stn,receipts:rd.receipts,rec:_qcrwRecord(rd.stn,rec),st:qcrwStateOf(rd.stn,rd.receipts)};
}
function _qcrwCloser(a,w){
  const role=(w&&w.role)||(typeof qcfRoleOf==='function'?qcfRoleOf(a.u):'')||'';
  const login=typeof qcfrCanClose==='function'&&qcfrCanClose(a.u);
  const stamped=typeof qcfNextCloser==='function'&&role&&qcfNextCloser([role])===role;
  return login||stamped?{ok:true,role:stamped?role:(qcfRoleOf(a.u)||'')}:{ok:false};
}
/* qcrwClose(stnId, countRef, reason, cause?, opts{pin, now, actor}) -> {ok:true, of, state:'closed'} | {ok:true, already:true} | {ok:false, code, error}
   A short or over count (it differs from the booking) is closed by the QC manager, the Operations Manager or an owner (qcfNextCloser), reason 5+ characters. cause: a short word (60 characters) or omitted. */
async function qcrwClose(stnId,countRef,reason,cause,opts){
  if(cause!==null&&typeof cause==='object'&&opts===undefined){opts=cause;cause=undefined;}
  const o=opts!==null&&typeof opts==='object'?opts:{};
  const g=await _qcrwGate(stnId,o);if(g.ok===false)return g;
  const a=g.a;
  const w=typeof qcv1Who==='function'?qcv1Who(a.u,o.pin,g.now):{role:''};
  if(w.error)return _qcrwFail('pin',w.error);
  const cl=_qcrwCloser(a,w);
  if(!cl.ok)return _qcrwFail('forbidden','Only the QC manager, the Operations Manager or an owner can close a short or over count. Ask them.');
  const t=await _qcrwTarget(stnId,countRef);if(t.ok===false)return t;
  if(t.stn.recvClose&&t.stn.recvClose[countRef])return{ok:true,already:true,of:countRef,stn:stnId};
  if(t.st.state==='void')return _qcrwFail('refused','This count was voided.');
  if(t.st.count&&t.st.count.id!==countRef)return _qcrwFail('refused','A newer count of '+stnId+' exists. Close the newest count.');
  const by=qcfrBuildClose(t.rec,a.u,cl.role,reason,g.now);
  if(!by.ok)return _qcrwFail('invalid',by.error);
  const why=by.close.reason.slice(0,300),cz=typeof cause==='string'?cause.trim().slice(0,60):'';
  try{
    const ref=doc(db,QCRW_STNS,stnId);
    let already=false;
    await runTransaction(db,async function(tx){
      already=false;
      const s=await tx.get(ref);
      if(!s||!s.exists())throw _qcrwErr('missing','Transfer '+stnId+' does not exist.');
      const d=s.data()||{};
      if(d.status!=='booked')throw _qcrwErr('refused','Transfer '+stnId+' is not booked.');
      if(d.recvVoid&&d.recvVoid[countRef])throw _qcrwErr('refused','This count was voided.');
      if(d.recvClose&&d.recvClose[countRef]){already=true;return;}
      const row={of:countRef,by:a.u,byName:String(w.byName||a.name||a.u).slice(0,60),role:cl.role,reason:why,at:g.now};
      if(cz)row.cause=cz;
      if(w.employeeId)row.emp=w.employeeId;
      tx.update(ref,{['recvClose.'+countRef]:row});
    });
    return already?{ok:true,already:true,of:countRef,stn:stnId}:{ok:true,of:countRef,stn:stnId,state:'closed',role:cl.role};
  }catch(e){return e&&e.qcrwRefusal?_qcrwFail(e.qcrwRefusal.code,e.qcrwRefusal.error):_qcrwFromError(e);}
}
/* qcrwCloseNone(stnId, reason, opts{pin, now, actor}) -> {ok:true, state:'closed', role} | {ok:true, already:true} | {ok:false, code, error}
   A booked transfer nothing arrived for: the QC manager, the Operations Manager or an owner closes it with a reason (5+ characters), without a count. It is written as recvClose.none on the transfer;
   after it the note cannot be counted (the count's own transaction reads it). A note that has a count is closed through that count (qcrwClose), not here. (Review 8, B3.) */
async function qcrwCloseNone(stnId,reason,opts){
  const o=opts!==null&&typeof opts==='object'?opts:{};
  const g=await _qcrwGate(stnId,o);if(g.ok===false)return g;
  const a=g.a;
  const w=typeof qcv1Who==='function'?qcv1Who(a.u,o.pin,g.now):{role:''};
  if(w.error)return _qcrwFail('pin',w.error);
  const cl=_qcrwCloser(a,w);
  if(!cl.ok)return _qcrwFail('forbidden','Only the QC manager, the Operations Manager or an owner can close a transfer nothing arrived for. Ask them.');
  const rd=await _qcrwReadAll(stnId,true);if(rd.ok===false)return rd;
  if(rd.stn.recvClose&&rd.stn.recvClose[QCFR_NONE])return{ok:true,already:true,of:QCFR_NONE,stn:stnId};
  const st=qcrwStateOf(rd.stn,rd.receipts);
  if(st.count)return _qcrwFail('refused','Transfer '+stnId+' has a count ('+st.state.replace(/_/g,' ')+'). Close that count, or take it back, instead of closing the transfer as nothing arrived.');
  const by=qcfrBuildCloseNone(stnId,a.u,cl.role,reason,g.now);
  if(!by.ok)return _qcrwFail('invalid',by.error);
  try{
    const ref=doc(db,QCRW_STNS,stnId);
    let already=false;
    await runTransaction(db,async function(tx){
      already=false;
      const s=await tx.get(ref);
      if(!s||!s.exists())throw _qcrwErr('missing','Transfer '+stnId+' does not exist.');
      const d=s.data()||{};
      if(d.status!=='booked')throw _qcrwErr('refused','Transfer '+stnId+' is not booked.');
      if(d.recvClose&&d.recvClose[QCFR_NONE]){already=true;return;}
      const row={of:QCFR_NONE,by:a.u,byName:String(w.byName||a.name||a.u).slice(0,60),role:cl.role,reason:by.close.reason.slice(0,300),at:g.now};
      if(w.employeeId)row.emp=w.employeeId;
      tx.update(ref,{['recvClose.'+QCFR_NONE]:row});
    });
    return already?{ok:true,already:true,of:QCFR_NONE,stn:stnId}:{ok:true,of:QCFR_NONE,stn:stnId,state:'closed',role:cl.role};
  }catch(e){return e&&e.qcrwRefusal?_qcrwFail(e.qcrwRefusal.code,e.qcrwRefusal.error):_qcrwFromError(e);}
}
function _qcrwErr(code,error){const e=new Error(error);e.qcrwRefusal={code:code,error:error};return e;}
/* qcrwVoid(stnId, countRef, reason, opts{pin, now, actor}) -> {ok:true, of, state} | {ok:true, already:true} | {ok:false, code, error}
   Takes a count back (a wrong count, counted on the wrong transfer): the count stays on record, struck through; the transfer is awaiting again (or shows the earlier count). Same people as close.
   A closed count cannot be voided. */
async function qcrwVoid(stnId,countRef,reason,opts){
  const o=opts!==null&&typeof opts==='object'?opts:{};
  const g=await _qcrwGate(stnId,o);if(g.ok===false)return g;
  const a=g.a;
  const w=typeof qcv1Who==='function'?qcv1Who(a.u,o.pin,g.now):{role:''};
  if(w.error)return _qcrwFail('pin',w.error);
  const cl=_qcrwCloser(a,w);
  if(!cl.ok)return _qcrwFail('forbidden','Only the QC manager, the Operations Manager or an owner can void a count. Ask them.');
  const t=await _qcrwTarget(stnId,countRef);if(t.ok===false)return t;
  if(t.stn.recvVoid&&t.stn.recvVoid[countRef])return{ok:true,already:true,of:countRef,stn:stnId};
  if(t.stn.recvClose&&t.stn.recvClose[countRef])return _qcrwFail('refused','This count is already closed. It cannot be voided.');
  const v=qcfrVoid(t.rec,a.u,reason,g.now);
  if(!v.ok)return _qcrwFail('invalid',v.error);
  try{
    const ref=doc(db,QCRW_STNS,stnId);
    let already=false;
    await runTransaction(db,async function(tx){
      already=false;
      const s=await tx.get(ref);
      if(!s||!s.exists())throw _qcrwErr('missing','Transfer '+stnId+' does not exist.');
      const d=s.data()||{};
      if(d.status!=='booked')throw _qcrwErr('refused','Transfer '+stnId+' is not booked.');
      if(d.recvClose&&d.recvClose[countRef])throw _qcrwErr('refused','This count is already closed. It cannot be voided.');
      if(d.recvVoid&&d.recvVoid[countRef]){already=true;return;}
      const row={of:countRef,by:a.u,byName:String(w.byName||a.name||a.u).slice(0,60),role:cl.role,reason:v.void.reason.slice(0,300),at:g.now};
      if(w.employeeId)row.emp=w.employeeId;
      tx.update(ref,{['recvVoid.'+countRef]:row});
    });
    return already?{ok:true,already:true,of:countRef,stn:stnId}:{ok:true,of:countRef,stn:stnId};
  }catch(e){return e&&e.qcrwRefusal?_qcrwFail(e.qcrwRefusal.code,e.qcrwRefusal.error):_qcrwFromError(e);}
}
