/* QC flow v1 WRITERS (Jan 2027). Names qcv1 / _qcv1 / QCV1_. Classic script, loaded after js/qc-flow.js, js/ph-qc-write.js, js/production.js, js/qc-write.js.
   Every hook in another file is `typeof qcv1X==='function'` guarded and returns null / does nothing when the switch is OFF, so with the switch off every
   writer saves exactly what it saved before (goldens: tests/qc-m0-golden, tests/po-legacy-golden, tests/qc-v1-writers).

   THE SWITCH (qcFlowV1), default OFF, no rules change, no database read:
     QCV1_ALL (below)      true = on for everybody. Flip = commit this line (owners' sessions) and deploy.
     QCV1_USERS (below)    sign-in names it is on for, same idea as KIT_PILOT_SCREENS in js/kit-mount.js.
     device key            localStorage 'grvy_qcv1_on' = '1': on for an OWNER (afnan, ammar) on THIS device only, for testing. Ignored for everyone else.
   The rules that the bell and the rework entries need (candidate qc-v1, Afnan's rules session) must be published BEFORE the switch goes on: the live rules
   refuse the po_qc_close bell from the QC logins and the 'rework' / 'rework_undo' entry types.

   WHEN ON, for a new-style (flow:2) PO only:
     close    qcv1CloseOn / qcv1CloseDecide: the verdict of qcfCloseAuthority decides (a checker only ASKS; the QC manager closes any count; short or over
              needs a reason of 5+ characters and a cause); qcv1BellRows: the po_qc_close bell in the SAME transaction as the recon close, in the shape the
              drafted rules (qcBellOk) accept. qcv1TolFor: a NEW recon gets tolPct 0 (the 2 % allowance is gone); a recon that is already open keeps its own
              tolPct and closes the old way.
     rework   qcv1Rework / qcv1ReworkDoc (window.qcResolveRework writes ONE 'rework' entry per save; failed needs a fault type) and window.qcUndoRework
              (one 'rework_undo' entry, the rework pieces taken back with negative rows, once per original).
     who      qcv1PinCheck: a checker's action (rework, undo, ask) needs a PIN stamp {personId, stamp} from netlify/functions/qc-pin.js; the personId is kept
              in the entry's note ("[by haris]"): the rules allow no other field for it (`by` is the signed-in account, bound to the caller).
   KNOWN GAP: a stamp is signed on the server; nothing in the browser can check the signature. qcv1PinCheck checks its shape, its person and its 5-minute
   window only, so a hand-made stamp passes here. The server-side check (rules or a function that writes the entry) is not built. */

const QCV1_ALL=false;
const QCV1_USERS=Object.freeze([]);
const QCV1_DEVICE_KEY='grvy_qcv1_on';
// the bell goes to the QC manager and the owners (qcfCloseAuthority notify); the drafted rules' forUser list (qcBellOk) is exactly those three people
const _qcv1BellUsers=function(){return Object.keys(QCF_PEOPLE).filter(function(k){return qcfHasRole(k,'qc_manager')||qcfHasRole(k,'owner');});};
const QCV1_ESC_MAX=300;

function qcv1On(u){
  const w=typeof qcfUserKey==='function'?qcfUserKey(u):'';
  if(!w||typeof qcfCloseAuthority!=='function')return false;
  if(QCV1_ALL===true||QCV1_USERS.indexOf(w)>-1)return true;
  try{return typeof localStorage!=='undefined'&&localStorage.getItem(QCV1_DEVICE_KEY)==='1'&&qcfHasRole(w,'owner');}catch(e){return false;}
}
const _qcv1Flow2=function(po){return!!po&&typeof po==='object'&&po.flow===2;};

/* ── the recon's tolerance: a NEW recon of a flow:2 PO gets 0 % when the switch is on ─────────────────────────── */
function qcv1TolFor(po,u){return _qcv1Flow2(po)&&qcv1On(u)?{tolPct:0,tolBasis:'total'}:null;}

/* ── close ──────────────────────────────────────────────────────────────────────────────────────────────────── */
// This close goes the new way: switch on, a flow:2 PO, and a recon created with tolPct 0 (an older open recon keeps 2 % and closes the old way).
function qcv1CloseOn(po,recon,u){
  return _qcv1Flow2(po)&&!!recon&&recon.tolBasis==='total'&&recon.tolPct===0&&qcv1On(u);
}
// -> {action:'close'|'close_short', kind} | {error, code}. rc = the phQcReconcile result, o = the caller's opts (reason, cause).
function qcv1CloseDecide(po,rc,u,o,lostWhy){
  const t=rc&&rc.verdict&&rc.verdict.total;
  if(!t)return{error:'The numbers of this PO could not be read, so it cannot be closed.',code:'refused'};
  const reason=(typeof o.reason==='string'?o.reason.trim():'')||(rc.lossClose?String(lostWhy||''):'');
  const cause=o.cause||(rc.lossClose?'other':'');
  const d=qcfCloseAuthority({flow:po.flow,user:u,total:t.cut,received:t.recv,reason:reason,cause:cause});
  if(!d.allowed)return{error:d.reason,code:d.action==='ask'?'forbidden':'invalid'};
  return{action:d.kind==='exact'?'close':'close_short',kind:d.kind};
}
// The cut keeps the text inside `max` after the escape (the bell prints title / message raw, the rules count the escaped text).
function _qcv1Fit(text,max){
  let s=String(text==null?'':text);
  while(s&&_phQcwEsc(s).length>max)s=s.slice(0,Math.max(0,s.length-Math.max(1,Math.ceil((_phQcwEsc(s).length-max)/5))));
  return _phQcwEsc(s);
}
// The bell rows of a v1 close: the QC manager and the owners except the person who closed. id qcclose-PO-nnn-<user>-<13 digit ms>, source 'qc',
// link qc-dept:<PO>, readBy empty (exactly qcBellOk in the drafted rules). -> [{id,data}]
function qcv1BellRows(poId,snap,action,cause,reason,ctx){
  const now=_phNowOf(ctx),t=snap.total,kind=t.recv===t.cut?'exact':(t.recv<t.cut?'short by '+(t.cut-t.recv):'over by '+(t.recv-t.cut));
  const title=_qcv1Fit(poId+': closed at QC ('+kind+')',120);
  const message=_qcv1Fit((ctx.name||ctx.u)+' closed '+poId+' at QC with '+t.recv+' of '+t.cut+' received ('+kind+')'+(action==='close_short'?', '+cause+'. Reason: '+reason:'.'),300);
  return _qcv1BellUsers().filter(function(u){return u!==ctx.u;}).map(function(u){
    const id='qcclose-'+poId+'-'+u+'-'+now;
    return{id:id,data:{id:id,type:'po_qc_close',source:'qc',title:title,message:message,forUser:u,forRole:'',relatedTo:poId,createdAt:now,readBy:[],
      priority:'high',actionRequired:false,actionUrl:'qc-dept:'+poId}};
  });
}

/* ── who did it: the PIN stamp ─────────────────────────────────────────────────────────────────────────────── */
function _qcv1B64urlJson(part){
  const A='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const bytes=[];let buf=0,bits=0;
  for(let i=0;i<part.length;i++){
    const v=A.indexOf(part.charAt(i));if(v<0)return null;
    buf=(buf<<6)|v;bits+=6;
    if(bits>=8){bits-=8;bytes.push((buf>>bits)&255);buf&=(1<<bits)-1;}
  }
  try{return JSON.parse(decodeURIComponent(bytes.map(function(b){return'%'+('0'+b.toString(16)).slice(-2);}).join('')));}catch(e){return null;}
}
// A checker (qc_checker only) must bring a stamp; a manager need not, but a stamp that is given is still kept. pin = {personId, stamp} | undefined.
// SHAPE, PERSON and 5-MINUTE WINDOW only: the signature cannot be checked in the browser (see KNOWN GAP above). -> {personId} ('' = none) | {error}
function qcv1PinCheck(u,pin,now){
  const w=qcfUserKey(u),needs=qcfRoleOf(w)==='qc_checker';
  if(pin===undefined||pin===null){
    return needs?{error:'Enter your PIN first: this check is recorded under the name of the person who does it.'}:{personId:''};
  }
  const bad={error:'Your PIN check is missing or has run out (it lasts 5 minutes). Enter your PIN again.'};
  if(typeof pin!=='object'||typeof pin.stamp!=='string'||typeof pin.personId!=='string'||pin.stamp.length>1024)return bad;
  const i=pin.stamp.indexOf('.');if(i<1)return bad;
  const p=_qcv1B64urlJson(pin.stamp.slice(0,i));
  if(!p||typeof p!=='object'||p.personId!==pin.personId||!qcfCanRecord(p.personId)||qcfUserKey(p.personId)!==p.personId)return bad;
  if(!(Number.isInteger(p.iat)&&Number.isInteger(p.exp))||!(p.exp>now)||p.iat>now+60000)return bad;
  return{personId:p.personId};
}
// the entry note with the person at the end, inside the rules' 200 characters
function _qcv1Note(note,personId){
  const tag=personId?'[by '+personId+']':'';
  const n=typeof note==='string'?note.trim():'';
  return((n?n.slice(0,200-(tag?tag.length+1:0)):'')+(n&&tag?' ':'')+tag).slice(0,200);
}

/* ── rework ─────────────────────────────────────────────────────────────────────────────────────────────────── */
// Before the transaction (window.qcResolveRework). null = not the new way. in {fixed, failed, fault, pin, note, opId}.
// -> {outcome, fault, personId, note} | {error}
function qcv1Rework(po,u,o){
  if(!_qcv1Flow2(po)||!qcv1On(u)||typeof qcwLogs!=='function'||!qcwLogs(po,u))return null;
  if(o.fixed>0&&o.failed>0)return{error:'Save the fixed pieces and the failed pieces one after the other: each is its own entry.'};
  const outcome=o.failed>0?'failed':'fixed';
  if(outcome==='failed'&&QCF_FAULT_TYPES.indexOf(o.fault)<0)return{error:'A piece that failed rework needs a fault type: '+QCF_FAULT_TYPES.join(', ')+'.'};
  if(o.opId&&!/^RWR-\d{13}-[A-Za-z0-9]{4}$/.test(String(o.opId)))return{error:'The entry id must look like RWR-<13 digits>-<4 letters or digits>.'};
  const pin=qcv1PinCheck(u,o.pin,Date.now());if(pin.error)return{error:pin.error};
  return{outcome:outcome,fault:outcome==='failed'?o.fault:'',personId:pin.personId,note:_qcv1Note(o.note,pin.personId)};
}
// RWR-<ms>-<rand> -> PO-nnn-W-<ms>-<rand>, the id the rules want (the same ms and rand keep the entry and the PO rows findable from each other)
function qcv1WorkId(poId,dispId){const m=/^RWR-(\d{13})-([A-Za-z0-9]{4})$/.exec(String(dispId));return m?poId+'-W-'+m[1]+'-'+m[2]:'';}
function qcv1DispId(entryId){const m=/^(PO-\d{3,})-[WU]-(\d{13})-([A-Za-z0-9]{4})$/.exec(String(entryId));return m?'RWR-'+m[2]+'-'+m[3]:'';}
// Inside the transaction. -> {id, data} | {error}
function qcv1ReworkDoc(poId,live,dispId,v1,now,size,qty){
  if(!_qcv1Flow2(live))return{error:poId+' is not a new-style PO any more. Reload the page.'};
  const id=qcv1WorkId(poId,dispId);
  if(!id)return{error:'An entry id could not be made from '+dispId+'.'};
  const r=qcfReworkEntry({poId:poId,size:size,total:qty,outcome:v1.outcome,fault:v1.fault||undefined,note:v1.note,rand:id.slice(-4),by:session.u,byName:session.name,
    byUid:_qcwUid(),at:now,dev:_qcwDev(),po:{code:live.code,name:live.name,cutMaster:live.cutMaster||(live.cutEntry&&live.cutEntry.master)||'',qcStartedAt:live.qcStartedAt}});
  if(!r.ok)return{error:r.error};
  return{id:id,data:r.entry};
}

// Take a rework entry back. opts {pin, now}. -> {ok:true, entryId, undoId} | {ok:false, code, error}. One undo per original; an undo cannot be undone.
window.qcUndoRework=async function(entryId,reason,opts){
  const o=opts||{},fail=function(code,error){return{ok:false,code:code,error:error};};
  const u=typeof session!=='undefined'&&session?session.u:'';
  if(!qcv1On(u))return fail('off','QC flow v1 is not switched on for this account.');
  if(typeof qcfCanRecord!=='function'||!qcfCanRecord(u))return fail('forbidden','View only: your account cannot record QC.');
  const disp=qcv1DispId(entryId),poId=String(entryId).replace(/-W-\d{13}-[A-Za-z0-9]{4}$/,'');
  if(!disp||!/-W-/.test(String(entryId)))return fail('invalid','Not a rework entry id: '+entryId);
  const now=_phNowOf(o),pin=qcv1PinCheck(u,o.pin,now);if(pin.error)return fail('pin',pin.error);
  if(typeof navigator!=='undefined'&&navigator&&navigator.onLine===false)return fail('offline','No connection. Nothing was changed.');
  const uid=_qcwUid();
  try{
    const eref=doc(db,'po_qc_entries',entryId),uref=doc(db,'po_qc_entries',qcfReworkUndoId(entryId)),pref=doc(db,'pos',poId);
    let out=null;
    await _qcTx(async tx=>{
      out=null;
      const es=await tx.get(eref);
      if(!es||!es.exists())throw _qcRefusal('Rework entry '+entryId+' does not exist.');
      const us=await tx.get(uref);
      if(us&&us.exists())throw _qcRefusal('That rework entry was already undone.');
      const ps=await tx.get(pref);
      if(!ps||!ps.exists())throw _qcRefusal('PO '+poId+' does not exist.');
      const live=ps.data()||{},orig=Object.assign({},es.data()||{},{id:entryId});
      if(!_qcv1Flow2(live)||orig.poId!==poId)throw _qcRefusal('That entry does not belong to a new-style '+poId+'.');
      const who=typeof qcwVoidWho==='function'?qcwVoidWho(orig,u,now):'';if(who)throw _qcRefusal(who.replace('void','undo'));
      const r=qcfReworkUndo([orig],{target:entryId,reason:reason,by:u,byName:session.name,byUid:uid,at:now,dev:_qcwDev(),
        po:{code:live.code,name:live.name,cutMaster:live.cutMaster||(live.cutEntry&&live.cutEntry.master)||'',qcStartedAt:live.qcStartedAt}});
      if(!r.ok)throw _qcRefusal(r.error);
      if(pin.personId)r.entry.note=_qcv1Note('',pin.personId);
      const stamp=_qcRowStamp(live,now),ts=new Date(now).toISOString();
      const rows=[];
      (Array.isArray(live.qcDispositions)?live.qcDispositions:[]).forEach(e=>{
        if(!e||e.dispId!==disp||e.voidOf||!(Number(e.qty)>0))return;
        const x=Object.assign({id:'QCV-'+e.id,dispId:disp,voidOf:disp,size:e.size,kind:e.kind,qty:-Number(e.qty),ts:ts,by:session.name},stamp);
        if(e.src!==undefined)x.src=e.src;if(e.from!==undefined)x.from=e.from;
        rows.push(x);
      });
      const pr=typeof qcwDispVoidProblem==='function'?qcwDispVoidProblem(live,rows):'';if(pr)throw _qcRefusal(pr);
      const merged=(Array.isArray(live.qcDispositions)?live.qcDispositions:[]).concat(rows),count=qcwNextCount(live);
      tx.set(uref,r.entry);
      tx.update(pref,{qcDispositions:merged,qcEntryCount:count});
      out={merged:merged,count:count,undoId:r.id,qty:r.entry.total};
    });
    _qcPatchPo(poId,{qcDispositions:out.merged,qcEntryCount:out.count});
    if(typeof logActivity==='function'){try{Promise.resolve(logActivity('QC rework undone',poId+' '+entryId+' ('+out.qty+' pcs) by '+session.name+' - '+String(reason).trim())).catch(function(){});}catch(e){}}
    return{ok:true,entryId:entryId,undoId:out.undoId};
  }catch(e){
    if(e&&e.qcRefuse)return fail('refused',e.message);
    if(e&&e.code==='permission-denied')return fail('permission','Refused by the database rules. Nothing was saved.');
    return fail('failed','Could not save ('+String(e&&e.message||e)+').');
  }
};
// phQcAsk (js/ph-qc-write.js): the question a checker asks needs the PIN stamp too. null = fine (or the switch is off), else the sentence.
function qcv1AskPin(u,pin,now){return qcv1On(u)?(qcv1PinCheck(u,pin,now).error||null):null;}
