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
              Only the QC checker side records or undoes a rework outcome (qcfCanReworkOutcome: checker, QC Team station, QC manager, Ops Manager, owner); the Packing Team
              login, or a stamp of a person whose roster role is packing, is refused with a clear message. Client side only in v1 (the rules have one QC-floor list).
     who      qcv1Who: EVERY save by a station login (qcteam, packing) or a personal checker needs the stamp {employeeId, stamp} that netlify/functions/qc-pin.js
              signs for the person who typed their PIN; a manager's own login (QC manager, Operations Manager, owner) need not bring one. The save is refused when
              the stamp is missing, older than 5 minutes, for a person who does not work under this login, or made on another login. The person is recorded as
              byName "Haris (QC Team)" (60 characters, the rules allow that) and the employee id at the end of the entry note "[emp EMP-...]" (200 characters); history
              rows keep {employeeId, person} in `data`. Saves: lot count (phQcAddLot), sort (window.qcRecord), rework, undo, ask, close, missing-bundle decision.
     lots     qcv1LotProblem: a NEW lot of a flow:2 PO needs its bundle numbers (qcfLotBundlesOk); the receive entry carries them as `bundles`.
     bundles  window.qcRecordBundleDecision: the QC manager (or ops manager / owner) records what to do about bundles that were ticketed and never received.
     bells    qcv1BellRows: one bell per recipient by ROLE (qcfBellRecipients: QC manager, Operations Manager, owners), all in the close transaction.
   KNOWN GAP: a stamp is signed on the server; nothing in the browser can check the signature. qcv1Who checks its shape, its person, its login and its 5-minute
   window only, so a hand-made stamp passes here: the person is RECORDED, NOT PROVEN by the rules in v1. The server-verified proof (a stamp document the rules
   read, or a function that writes the entry) is a later step.

   CLOSE BLOCKER HOOK (inert; nothing is registered in this file). Other QC checks that must stop a close (e.g. the garment-dye check "uncounted after the
   dye", qcfUndone / qcfUncounted on Afnan's branch, to be landed under a NEW prefix) register ONE function and need no edit of the close chain:
     qcv1RegisterCloseBlocker(fn)        fn(po, recon, ctx) -> null | '' (no objection) | string (the refusal shown to the person; the close is refused, code 'refused')
                                         po = the PO doc, recon = the phQcReconcile result `rc`, ctx = {u: the closing login, opts: the caller's opts, lostWhy}.
                                         A function that throws is a refusal too (its message), never a silent pass. Registering the same function twice keeps one.
     Called by qcv1CloseDecide, BEFORE qcfCloseAuthority decides, for a flow:2 PO, and only on the v1 close path, i.e. with the switch ON (qcv1CloseOn). With the
     switch OFF the chain never reaches qcv1CloseDecide, so no blocker is ever called. The registry starts empty: no blocker, no change in behaviour.
     Example (dye): qcv1RegisterCloseBlocker(function(po,rc){return dyeUncounted(po)>0?'Garments sent to the dye are not counted back yet.':null;});
     Stage note: qcv1BellRows(...,ctx,stage) appends " Stage: <stage>" to the bell message when `stage` is a non-empty string (the caller passes po.qcStage); blank when absent. */

const QCV1_ALL=false;
const QCV1_USERS=Object.freeze([]);
// The day the new flow goes live (a PKT day, YYYY-MM-DD; '' = no cut). Set it with the switch. A booked stock transfer made BEFORE this day is not listed as "Waiting" for Fulfilment on day one (up to 200 old notes would be):
// it is one tap away under "Older transfers" and is found by its number. A short or over count, and a note taken back for a new count, show at once whatever their date.
const QCV1_GOLIVE_DAY='2027-01-06';
function qcv1GoLiveMs(){return/^\d{4}-\d{2}-\d{2}$/.test(QCV1_GOLIVE_DAY)?Date.parse(QCV1_GOLIVE_DAY+'T00:00:00+05:00'):0;}
function qcv1BookedBeforeGoLive(ts){const g=qcv1GoLiveMs(),x=typeof ts==='number'?ts:Date.parse(ts);return g>0&&isFinite(x)&&x<g;}
const QCV1_DEVICE_KEY='grvy_qcv1_on';
// the bell goes to the QC manager, the Operations Manager and the owners, by ROLE (qcfBellRecipients); the v2 rules' forUser list (qcBellOk) is exactly those four logins
const _qcv1BellUsers=function(){return qcfBellRecipients('');};
const QCV1_ESC_MAX=300;

function qcv1On(u){
  const w=typeof qcfUserKey==='function'?qcfUserKey(u):'';
  if(!w||typeof qcfCloseAuthority!=='function')return false;
  if(QCV1_ALL===true||QCV1_USERS.indexOf(w)>-1)return true;
  try{return typeof localStorage!=='undefined'&&localStorage.getItem(QCV1_DEVICE_KEY)==='1'&&qcfHasRole(w,'owner');}catch(e){return false;}
}
const _qcv1Flow2=function(po){return!!po&&typeof po==='object'&&po.flow===2;};

/* ── the clock of a save (review lead 4) ──────────────────────────────────────────────────────────────────────
   With the switch ON every time a QC save carries is the SERVER-synced time taken AT THE WRITE: the entry's `at` (the v2 rules hold it within 5 minutes of the server
   clock: qcEntryAtOk), its day and month, the bell's createdAt and the 5-minute window of the PIN stamp (the stamp's iat / exp are the SERVER's clock: netlify/functions/qc-pin.js).
   The synced clock is the QC code's own copy of the HRM idea (below: the Date header of a same-origin HEAD, less half the round trip; HRM's offset is only the fallback), so a PC that is
   10 minutes fast or slow still writes server time. The writers call qcv1ClockReady(u) (awaited; null = nothing to wait for) once at the top, then qcv1Now(u) for the time
   of each attempt. Both answer null with the switch off: the writers then use what they used before (opts.now, else Date.now()). A screen that fixes `now` at its
   first press (js/qc-dept.js:988) keeps it as the lot's ID only: the time of the write is not that press. */
function qcv1ClockReady(u){
  if(!qcv1On(u))return null;
  return qcv1ClockEnsure();
}
// opts.now (a caller that names the time) wins; else the synced time; else Date.now(). Call qcv1ClockReady(u) first (awaited) in an async writer.
function _qcv1NowOf(u,o){return o&&typeof o.now==='number'&&isFinite(o.now)?Math.floor(o.now):(qcv1Now(u)===null?Date.now():qcv1Now(u));}
function qcv1Now(u){
  if(!qcv1On(u))return null;
  return qcv1SyncedNow();
}
/* The QC code's OWN server clock (review 7, C1 and C5). It does the same as the HRM clock (a same-origin HEAD, the Date header, less half the round trip) but
   (a) the request is given up after QCV1_CLOCK_MS (5 s), so a request that never answers cannot hold a save, and (b) the LAST good answer always replaces the
   offset, and an answer older than 2 minutes of the PC clock (or from its future: a clock set back) is stale, so a PC clock that was corrected is followed at the next save.
   When no answer has ever come, the HRM offset (read, never changed) and then the PC clock are used, as before. */
const QCV1_CLOCK_MS=5000,QCV1_CLOCK_KEEP_MS=120000;
let _qcv1Clk={off:null,at:0,busy:null};
// An answer is kept for 2 minutes of the PC clock; a PC clock that moved by more than that since (corrected, in either direction) makes it stale at once.
function _qcv1ClockFresh(){return _qcv1Clk.off!==null&&Math.abs(Date.now()-_qcv1Clk.at)<=QCV1_CLOCK_KEEP_MS;}
function qcv1SyncedNow(){
  const t=_qcv1Clk.off!==null&&_qcv1ClockFresh()?Date.now()+_qcv1Clk.off:(typeof hrmServerNow==='function'?hrmServerNow():Date.now());
  return Math.floor(t);   // the synced offset has half-milliseconds (half the round trip); every time in a save is a WHOLE number (the rules and qcfStampCheck want one)
}
// null = nothing to wait for; else a promise that always settles (never rejects) within QCV1_CLOCK_MS.
function qcv1ClockEnsure(){
  if(_qcv1ClockFresh())return null;
  if(_qcv1Clk.busy)return _qcv1Clk.busy;
  _qcv1Clk.busy=(async function(){
    let timer=0;
    try{
      if(typeof fetch!=='function')return;
      const ac=typeof AbortController==='function'?new AbortController():null,sent=Date.now();
      const req=Promise.resolve().then(function(){return fetch('/version.json',{method:'HEAD',cache:'no-store',credentials:'same-origin',signal:ac?ac.signal:undefined});}).then(function(r){return{r:r};},function(){return null;});
      const lim=new Promise(function(res){timer=setTimeout(function(){res(null);try{if(ac)ac.abort();}catch(e){}},QCV1_CLOCK_MS);});
      const got=await Promise.race([req,lim]),recv=Date.now();
      if(!got||!got.r||recv<sent)return;
      const t=Date.parse(got.r.headers&&got.r.headers.get?got.r.headers.get('Date')||'':'');
      if(!isFinite(t))return;
      _qcv1Clk={off:t+(recv-sent)/2-recv,at:recv,busy:null};
    }catch(e){/* silent: the offset stays as it was */}
    finally{clearTimeout(timer);_qcv1Clk.busy=null;}
  })();
  return _qcv1Clk.busy;
}

/* ── the recon's tolerance: a NEW recon of a flow:2 PO gets 0 % when the switch is on ─────────────────────────── */
function qcv1TolFor(po,u){return _qcv1Flow2(po)&&qcv1On(u)?{tolPct:0,tolBasis:'total'}:null;}

/* ── close ──────────────────────────────────────────────────────────────────────────────────────────────────── */
// This close goes the new way: switch on, a flow:2 PO, and a recon created with tolPct 0 (an older open recon keeps 2 % and closes the old way).
function qcv1CloseOn(po,recon,u){
  return _qcv1Flow2(po)&&!!recon&&recon.tolBasis==='total'&&recon.tolPct===0&&qcv1On(u);
}
const _qcv1CloseBlockers=[];
function qcv1RegisterCloseBlocker(fn){if(typeof fn==='function'&&_qcv1CloseBlockers.indexOf(fn)<0)_qcv1CloseBlockers.push(fn);return _qcv1CloseBlockers.length;}
// -> null | refusal text. Flow 2 only; an empty registry answers null.
function _qcv1CloseBlocked(po,rc,u,o,lostWhy){
  if(!_qcv1Flow2(po))return null;
  for(let i=0;i<_qcv1CloseBlockers.length;i++){
    let m;
    try{m=_qcv1CloseBlockers[i](po,rc,{u:u,opts:o||{},lostWhy:lostWhy});}catch(e){m='A check that must pass before closing failed to run: '+(e&&e.message||e);}
    if(typeof m==='string'&&m.trim())return m;
  }
  return null;
}
// -> {action:'close'|'close_short', kind} | {error, code}. rc = the phQcReconcile result, o = the caller's opts (reason, cause).
function qcv1CloseDecide(po,rc,u,o,lostWhy){
  const blocked=_qcv1CloseBlocked(po,rc,u,o,lostWhy);
  if(blocked)return{error:blocked,code:'refused'};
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
// The bell rows of a v1 close: the QC manager, the Operations Manager and the owners except the login that closed. id qcclose-PO-nnn-<user>-<13 digit ms>, source 'qc',
// link qc-dept:<PO>, readBy empty (exactly qcBellOk in the drafted rules). -> [{id,data}]
function qcv1BellRows(poId,snap,action,cause,reason,ctx,stage){
  const now=_phNowOf(ctx),t=snap.total,kind=t.recv===t.cut?'exact':(t.recv<t.cut?'short by '+(t.cut-t.recv):'over by '+(t.recv-t.cut));
  const title=_qcv1Fit(poId+': closed at QC ('+kind+')',120);
  const message=_qcv1Fit((ctx.name||ctx.u)+' closed '+poId+' at QC with '+t.recv+' of '+t.cut+' received ('+kind+')'+(action==='close_short'?', '+cause+'. Reason: '+reason:'.')+(typeof stage==='string'&&stage.trim()?' Stage: '+stage.trim():''),300);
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
// pin = {employeeId?, stamp} | undefined. u = the login that is saving. -> {employeeId, byName, tag} ('' = no stamp, allowed for a manager's own login) | {error}.
// SHAPE, PERSON, LOGIN and 5-MINUTE WINDOW only: the signature cannot be checked in the browser (see KNOWN GAP above). Call it only when qcv1On(u).
function qcv1Who(u,pin,now){
  const none={employeeId:'',byName:'',tag:'',role:''};
  const required=qcfStampRequired(u);
  if(pin===undefined||pin===null){
    const r=qcfStampCheck(undefined,{station:u,now:now,required:required});
    return r.ok?none:{error:r.error};
  }
  const gone='Your PIN check is missing or has run out (it lasts 5 minutes). Enter your PIN again.';
  if(typeof pin!=='object'||typeof pin.stamp!=='string'||pin.stamp.length>1024)return{error:gone};
  const i=pin.stamp.indexOf('.');if(i<1)return{error:gone};
  const p=_qcv1B64urlJson(pin.stamp.slice(0,i));
  if(!p||typeof p!=='object'||(pin.employeeId!==undefined&&p.employeeId!==pin.employeeId))return{error:gone};
  const r=qcfStampCheck(p,{station:u,now:now,required:required});
  return r.ok?{employeeId:r.person.employeeId,byName:r.byName,tag:r.tag,role:r.person.role}:{error:r.error};
}
// the entry note with the person's tag at the end, inside the rules' 200 characters
function _qcv1Note(note,tag){
  const t=typeof tag==='string'?tag:'';
  const n=typeof note==='string'?note.trim():'';
  return((n?n.slice(0,200-(t?t.length+1:0)):'')+(n&&t?' ':'')+t).slice(0,200);
}
// The fields a save by a stamped person adds to the ROWS kept on the PO (qcDispositions: no rules on them): the employee id and, for rework, the fault.
function qcv1RowExtra(v1){
  const x={};
  if(v1&&v1.employeeId)x.emp=v1.employeeId;
  const fn=v1&&v1.fault?qcfFaultNormalize(v1.fault):null;
  if(fn&&fn.ok){x.fault=fn.type;if(fn.text)x.faultText=fn.text;}
  return x;
}
// The one check every writer calls when the switch may be on: null = nothing to do (switch off or an older PO), else {employeeId, byName, tag} or {error}.
function qcv1StampFor(po,u,pin,now){
  if(!_qcv1Flow2(po)||!qcv1On(u))return null;
  return qcv1Who(u,pin,now);
}

/* ── lots: the bundle numbers ─────────────────────────────────────────────────────────────────────────────── */
// A NEW lot of a flow:2 PO needs its bundle numbers when the switch is on. null = fine or not applicable, else the sentence. bundles = the cleaned list ([{id,size,qty}]).
// lots = the PO's po_qc_lots rows, tickets = its `bundles` documents (or null when not read): a bundle number already counted on a live lot, a bundle over its ticket,
// and bundle pieces that do not add up to the lot's sizes are refused (review leads 1 and 2; qcfLotBundlesAgainst, qcfLotBundlesOk in js/qc-flow.js).
// Review 2: finding 3 - a PO that already has live BY-SIZE lots (counted the old way, before the switch) is finished the old way: a bundle lot on it is refused and a by-size lot is
// accepted (null). Finding 2 - who = the stamp of this save ({role}); bundles without a ticket (nt:1) are for the QC manager's chain only (qcfLotBundlesAgainst).
function qcv1LotProblem(po,u,bundles,sizes,lots,tickets,who,anyTicket){
  if(!_qcv1Flow2(po)||!qcv1On(u))return null;
  const old=qcfOldStyleLots(lots);
  if(old.length)return Array.isArray(bundles)&&bundles.length?'This PO was already counted by size, without bundle numbers (lot '+old[0]+'), the old way. Finish this PO the old way: count the rest by size, with no bundle numbers. To count by bundle instead, the QC manager must first void the by-size lot from the PO page.':null;
  const r=qcfLotBundlesOk(po.flow,bundles,sizes);
  if(!r.ok)return r.error;
  const role=who&&typeof who.role==='string'?who.role:'';
  return qcfLotBundlesAgainst(bundles,lots,tickets,{canNoTicket:QCF_CLOSE_CHAIN.indexOf(role)>-1||qcfCanCloseFull(u),hasTickets:anyTicket===true})||null;   // anyTicket: the PO has tickets although only the counted ones were read (item 9)
}
// phQcAddLot, INSIDE the transaction: the lot's cleaned bundles plus, for a bundle the caller marked `noTicket:true` (its ticket was lost), nt:1 and nr (the reason, 120 characters at most).
// phQcCleanBundles keeps only id, size and qty; the two extra keys live inside the bundle item (no new rule: the rules only ask for a list of at most 60). Switch off / older PO: unchanged.
function qcv1NoTicketKeep(po,u,raw,clean){
  if(!_qcv1Flow2(po)||!qcv1On(u)||!Array.isArray(raw)||!Array.isArray(clean)||raw.length!==clean.length)return clean;
  return clean.map(function(b,i){
    const x=raw[i];
    if(!x||typeof x!=='object')return b;
    const add={};
    if(x.noTicket===true){add.nt=1;add.nr=typeof x.noTicketReason==='string'?x.noTicketReason.trim().slice(0,120):'';}
    if(x.extra===true){add.xs=1;add.xr=typeof x.extraReason==='string'?x.extraReason.trim().slice(0,120):'';}   // review 3 item 4: more pieces than the ticket, recorded with a reason (QC manager's chain only: qcfLotBundlesAgainst)
    return Object.keys(add).length?Object.assign({},b,add):b;
  });
}
// phQcAddLot, BEFORE the transaction: the PO's bundle tickets, read once, only when the switch is on for this login. null = nothing to read; else {ok, rows} | {ok:false, error}.
async function qcv1LotTickets(u,poId,read,bundles){
  if(!qcv1On(u))return null;
  const r=await read(poId,bundles);   // item 9: only the tickets of the bundles being counted (+ whether the PO has any), never the whole PO
  return r&&r.ok?{ok:true,rows:r.rows,any:r.any}:{ok:false,error:'The bundle tickets of '+poId+' could not be read'+(r&&r.error?' ('+r.error+')':'')+'. Nothing was saved.'};
}

/* ── void ONE bundle, then count it again in full (review 3 item 4; Ammar: "void and recount a partly counted bundle") ────────────────────────────────────────────
   A lot document can never be edited (the rules let a live lot change only status / voidedAt / voidedBy / voidReason), so ONE bundle line cannot be taken out of a lot. What the QC
   manager voids is the LOT that holds the bundle; qcv1VoidBundle finds it by the bundle number and hands back the OTHER bundles of that lot, so the screen can count them again
   together with the corrected bundle (a bundle counted alone sits in a lot of its own and has no others). Who: the QC manager's chain (QC manager, Operations Manager, owner): by login
   (qcfCanCloseFull) or by the stamp of a person of that role on a shared login. Rules: the lot / sort void is allowed to the QC manager's login by the v2 rules plus two edits of
   isProdOpsManager() -> (isProdOpsManager() || isQcManager()) in phqcLotVoidOk and qcEntryVoidOk (+40 B compiled); without them only owners, Mustafa and the login that counted the lot
   (within 24 h) can void, and the rules refuse anyone else's lot with permission-denied. */
function qcv1VoidAnyOk(u,pin,now){
  if(!qcv1On(u))return false;
  if(qcfCanCloseFull(u))return true;
  const w=qcv1Who(u,pin,now);
  return!w.error&&QCF_CLOSE_CHAIN.indexOf(w.role)>-1;
}
function _qcv1RowMs(e){
  if(!e||typeof e!=='object')return NaN;
  const v=e.ts!==undefined?e.ts:e.at;
  return typeof v==='number'?v:typeof v==='string'?Date.parse(v):NaN;
}
// Inside phQcVoidLot's transaction: pieces of the bundle's size counted SINCE this lot (a sort, a rework, B-stock, a booking of that size, net of what was voided) may hold pieces
// of this bundle (a sort is per size, not per bundle), so the bundle is not voided until they are undone: nothing may end up sorted or booked twice. null = nothing in the way.
function qcv1VoidBundleGuard(po,L,bundleNo){
  if(!_qcv1Flow2(po)||!L||typeof L!=='object')return null;
  const key=qcfBundleKey(bundleNo);
  const b=(Array.isArray(L.bundles)?L.bundles:[]).find(function(x){return x&&typeof x==='object'&&qcfBundleKey(x.id)===key;});
  if(!b)return'Bundle '+String(bundleNo).slice(0,40)+' is not on lot '+String(L.id||'')+'.';
  const INIT=['passed','rafu','washing','alteration','bstock'],since=typeof L.at==='number'?L.at:0;
  const mine=function(e){return e&&e.size===b.size;};
  const late=function(e){const ms=_qcv1RowMs(e);return!isFinite(ms)||ms>=since;};
  let sorted=0,moved=0;
  (Array.isArray(po.qcDispositions)?po.qcDispositions:[]).forEach(function(e){if(mine(e)&&INIT.indexOf(e.kind)>-1&&late(e))sorted+=Number(e.qty)||0;});
  (Array.isArray(po.stockTransfers)?po.stockTransfers:[]).forEach(function(e){if(mine(e)&&late(e))moved+=Number(e.qty)||0;});
  if(sorted>0)return'Bundle '+String(b.id)+' (size '+b.size+') was counted, and '+sorted+' pcs of size '+b.size+' have been sorted since. Those pieces may be this bundle\'s. Undo those sorts first (open the sort and void it, or undo the rework), then void the bundle.';
  if(moved>0)return'Bundle '+String(b.id)+' (size '+b.size+') was counted, and '+moved+' pcs of size '+b.size+' have been booked on a stock transfer since. A transfer cannot be cancelled in the app yet. The QC manager can void the whole lot from the PO page (that is allowed while enough pieces stay counted to cover the transfer), then the bundles are counted again.';
  return null;
}
// qcv1VoidBundle(poId, bundleNo, reason, opts{pin, expectedRev, now, actor, rand}) -> {ok:true, lotId, bundle:{id,size,qty,...}, others:[bundle items of the same lot to count again], rev, lot, recon, historyId}
// | {ok:false, code, error}. codes: invalid, forbidden, pin, refused (nothing counted / sorted since), offline, stale, unread, missing, failed.
async function qcv1VoidBundle(poId,bundleNo,reason,opts){
  const o=opts!==null&&typeof opts==='object'?opts:{},fail=function(code,error){return{ok:false,code:code,error:error};};
  const a=typeof _phActor==='function'?_phActor(o):{u:(typeof session!=='undefined'&&session&&session.u)||'',name:''};
  if(!qcv1On(a.u))return fail('forbidden','The new QC flow is not switched on for this login, so a single bundle cannot be voided here.');
  if(typeof phQcVoidLot!=='function'||typeof _phQcwLotsFresh!=='function')return fail('missing','The lot void writer did not load.');
  if(typeof poId!=='string'||!/^PO-[0-9]{3,}$/.test(poId))return fail('invalid','Not a PO id: '+String(poId).slice(0,40));
  const key=qcfBundleKey(bundleNo);
  if(!key)return fail('invalid','Enter the bundle number.');
  const why=typeof reason==='string'?reason.trim().slice(0,500):'';
  if(why.length<QCF_REASON_MIN)return fail('invalid','A reason of at least '+QCF_REASON_MIN+' characters is needed to void a bundle.');
  {const cr=qcv1ClockReady(a.u);if(cr)await cr;}
  const w=qcv1Who(a.u,o.pin,_qcv1NowOf(a.u,o));
  if(w.error)return fail('pin',w.error);
  if(!(qcfCanCloseFull(a.u)||QCF_CLOSE_CHAIN.indexOf(w.role)>-1))return fail('forbidden','Only the QC manager (or the Operations Manager or an owner) can void a bundle. Ask them.');
  const lr=await _phQcwLotsFresh(poId);
  if(!lr.ok)return fail('unread',lr.error);
  const at=qcfBundlesCounted(lr.rows)[key];
  const L=at?lr.rows.find(function(r){return r.id===at;}):null;
  const b=L?L.bundles.find(function(x){return x&&qcfBundleKey(x.id)===key;}):null;
  if(!L||!b)return fail('refused','Bundle '+String(bundleNo).trim().slice(0,40)+' is not counted on a live lot of '+poId+' (it was not counted, or it is already voided).');
  const res=await phQcVoidLot(L.id,why,Object.assign({},o,{qcvBundle:key}));
  if(!res||res.ok!==true)return res||fail('failed','The void did not answer.');
  return Object.assign({},res,{bundle:b,others:L.bundles.filter(function(x){return x!==b;})});
}

/* ── the missing-bundle decision ──────────────────────────────────────────────────────────────────────────── */
const QCV1_BUNDLE_DECISIONS=QCF_BUNDLE_DECISIONS;   // hold, ask_production, close_short, found, remake (one list, js/qc-flow.js)
// po = the PO (its id is po.id or po.fbKey), missing = the bundle numbers that were ticketed and never received (qcv1MissingFor gives them), decision,
// note (5+ characters), stamp = {employeeId, stamp} like every save. Writes ONE pos history row type qc_bundle_decision, data {decision, bundles, note}:
// exactly what the v2 rules accept (isQcFloor + isQcManager, or the PO managers' own history rule). Only the QC manager, the Operations Manager or an owner.
// opts {now, rand, tickets, received} (tickets + received: the list is checked against qcfMissingBundles). -> {ok, id, ...} | {ok:false, code, error}
// found: opts.found = [{id, size}] (the bundle numbers that turned up, each one of `missing`; the writer counts nothing, the pieces are counted as a lot like any other);
// data.found keeps them. remake: production makes the bundle again; data.expected 'later' marks it as expected, again nothing is counted here.
window.qcRecordBundleDecision=async function(po,missing,decision,note,stamp,opts){
  const o=opts||{},fail=function(code,error){return{ok:false,code:code,error:error};};
  const u=typeof session!=='undefined'&&session?session.u:'';
  if(!qcv1On(u))return fail('off','QC flow v1 is not switched on for this account.');
  if(!qcfCanCloseFull(u))return fail('forbidden','Only the QC manager, or the Operations Manager or an owner, decides on a missing bundle.');
  const poId=po&&typeof po==='object'?String(po.id||po.fbKey||''):'';
  if(!/^PO-\d{3,}$/.test(poId)||!_qcv1Flow2(po))return fail('invalid','A new-style PO is needed.');
  if(QCV1_BUNDLE_DECISIONS.indexOf(decision)<0)return fail('invalid','Choose what to do: '+QCV1_BUNDLE_DECISIONS.join(', ')+'.');
  const why=typeof note==='string'?note.trim():'';
  if(why.length<QCF_REASON_MIN)return fail('invalid','A note of at least '+QCF_REASON_MIN+' characters is needed.');
  if(why.length>500)return fail('invalid','The note is too long (500 characters at most).');
  const list=Array.isArray(missing)?missing.slice():[];
  if(!list.length||list.length>60)return fail('invalid','Name the missing bundles (1 to 60).');
  if(Array.isArray(o.tickets)&&Array.isArray(o.received)&&_qcv1J(qcfMissingBundles(o.tickets,o.received))!==_qcv1J(qcfMissingBundles(list,[])))return fail('stale','The missing bundles changed. Look at the list again.');
  {const cr=qcv1ClockReady(u);if(cr)await cr;}
  const now=_qcv1NowOf(u,o),who=qcv1Who(u,stamp,now);if(who.error)return fail('pin',who.error);
  if(typeof navigator!=='undefined'&&navigator&&navigator.onLine===false)return fail('offline','No connection. Nothing was saved.');
  const ctx={u:u,name:who.byName||session.name,now:now,rand:o.rand};
  const data={decision:decision,bundles:list.map(function(b){return typeof b==='number'?b:String(b).slice(0,40);}),note:why};
  if(decision==='found'){
    const fl=Array.isArray(o.found)?o.found:[],named={};list.forEach(function(b){named[String(b)]=true;});
    if(!fl.length)return fail('invalid','Name the bundles that turned up: their number and size.');
    for(let i=0;i<fl.length;i++){
      const f=fl[i],id=f&&(typeof f.id==='string'||typeof f.id==='number')?String(f.id):'',sz=f&&typeof f.size==='string'?f.size.trim():'';
      if(!id||named[id]!==true)return fail('invalid','Bundle '+(id||(i+1))+' is not one of the missing bundles.');
      if(!sz||sz.length>10)return fail('invalid','Bundle '+id+' needs its size.');
    }
    data.found=fl.map(function(f){return{id:String(f.id).slice(0,40),size:String(f.size).trim()};});
  }
  if(decision==='remake')data.expected='later';
  if(who.employeeId){data.employeeId=who.employeeId;}
  const h=phBuildHistoryRow({type:'qc_bundle_decision',from:'',to:decision,reason:why,data:data},ctx);
  if(h.error)return fail('invalid',h.error);
  try{
    const pref=doc(db,'pos',poId);let already=false;
    await _qcTx(async tx=>{
      already=false;
      const ps=await tx.get(pref);
      if(!ps||!ps.exists())throw _qcRefusal('PO '+poId+' does not exist.');
      if(!_qcv1Flow2(ps.data()))throw _qcRefusal(poId+' is not a new-style PO any more. Reload the page.');
      // a history row can only be created, never written over (the database rule): a second run of the same press finds its own row and writes nothing (review 8, B5)
      const hr=doc(db,'pos',poId,'history',h.id),hs=await tx.get(hr);
      if(hs&&typeof hs.exists==='function'&&hs.exists()){already=true;return;}
      tx.set(hr,h.data);
    });
    if(typeof phHistoryForget==='function')phHistoryForget(poId);
    if(typeof logActivity==='function'){try{Promise.resolve(logActivity('QC bundle decision',poId+' '+decision+' ('+list.length+' bundles) by '+ctx.name+' - '+why)).catch(function(){});}catch(e){}}
    return already?{ok:true,already:true,id:h.id,decision:decision,bundles:data.bundles}:{ok:true,id:h.id,decision:decision,bundles:data.bundles};
  }catch(e){
    if(e&&e.qcRefuse)return fail('refused',e.message);
    if(e&&e.code==='permission-denied')return fail('permission','Refused by the database rules. Nothing was saved.');
    return fail('failed','Could not save ('+String(e&&e.message||e)+').');
  }
};
function _qcv1J(v){return JSON.stringify(v);}
// The bundle numbers that were ticketed and not received (qcfMissingBundles, so the screen and the writer use one rule).
function qcv1MissingFor(tickets,received){return qcfMissingBundles(tickets,received);}

/* ── rework ─────────────────────────────────────────────────────────────────────────────────────────────────── */
// Before the transaction (window.qcResolveRework). null = not the new way. in {fixed, failed, fault, pin, note, opId}.
// -> {outcome, fault, employeeId, byName, note} | {error}
function qcv1Rework(po,u,o){
  if(!_qcv1Flow2(po)||!qcv1On(u)||typeof qcwLogs!=='function'||!qcwLogs(po,u))return null;
  if(o.fixed>0&&o.failed>0)return{error:'Save the fixed pieces and the failed pieces one after the other: each is its own entry.'};
  const outcome=o.failed>0?'failed':'fixed';
  const fn=outcome==='failed'?qcfFaultNormalize(o.fault):null;
  if(fn&&!fn.ok)return{error:'A piece that failed rework needs a fault type. '+fn.message+' Nothing was saved.'};
  if(o.opId&&!/^RWR-\d{13}-[A-Za-z0-9]{4}$/.test(String(o.opId)))return{error:'The entry id must look like RWR-<13 digits>-<4 letters or digits>.'};
  if(!qcfCanReworkOutcome(u))return{error:'Recording a rework outcome (and undoing one) is for the QC checker and the QC manager; the Packing Team cannot. Nothing was saved.'};
  const pin=qcv1Who(u,o.pin,_qcv1NowOf(u,o));if(pin.error)return{error:pin.error};
  if(!qcfCanReworkOutcome(u,pin.role))return{error:'Recording a rework outcome (and undoing one) is for the QC checker and the QC manager; the Packing Team cannot. Nothing was saved.'};
  return{outcome:outcome,fault:outcome==='failed'?fn.value:'',employeeId:pin.employeeId,byName:pin.byName,note:_qcv1Note(qcfFaultComposeNote(outcome==='failed'?fn.value:undefined,o.note),pin.tag)};
}
// RWR-<ms>-<rand> -> PO-nnn-W-<ms>-<rand>, the id the rules want (the same ms and rand keep the entry and the PO rows findable from each other)
function qcv1WorkId(poId,dispId){const m=/^RWR-(\d{13})-([A-Za-z0-9]{4})$/.exec(String(dispId));return m?poId+'-W-'+m[1]+'-'+m[2]:'';}
function qcv1DispId(entryId){const m=/^(PO-\d{3,})-[WU]-(\d{13})-([A-Za-z0-9]{4})$/.exec(String(entryId));return m?'RWR-'+m[2]+'-'+m[3]:'';}
// Inside the transaction. -> {id, data} | {error}
function qcv1ReworkDoc(poId,live,dispId,v1,now,size,qty){
  if(!_qcv1Flow2(live))return{error:poId+' is not a new-style PO any more. Reload the page.'};
  const id=qcv1WorkId(poId,dispId);
  if(!id)return{error:'An entry id could not be made from '+dispId+'.'};
  const r=qcfReworkEntry({poId:poId,size:size,total:qty,outcome:v1.outcome,fault:v1.fault||undefined,note:v1.note,rand:id.slice(-4),by:session.u,byName:v1.byName||session.name,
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
  if(!qcfCanReworkOutcome(u))return fail('forbidden','Recording a rework outcome (and undoing one) is for the QC checker and the QC manager; the Packing Team cannot. Nothing was saved.');
  const disp=qcv1DispId(entryId),poId=String(entryId).replace(/-W-\d{13}-[A-Za-z0-9]{4}$/,'');
  if(!disp||!/-W-/.test(String(entryId)))return fail('invalid','Not a rework entry id: '+entryId);
  {const cr=qcv1ClockReady(u);if(cr)await cr;}
  const now=_qcv1NowOf(u,o),pin=qcv1Who(u,o.pin,now);if(pin.error)return fail('pin',pin.error);
  if(!qcfCanReworkOutcome(u,pin.role))return fail('forbidden','Recording a rework outcome (and undoing one) is for the QC checker and the QC manager; the Packing Team cannot. Nothing was saved.');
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
      const who=typeof qcwVoidWho==='function'?qcwVoidWho(orig,u,now,false):'';if(who)throw _qcRefusal(who.replace('void','undo'));
      const r=qcfReworkUndo([orig],{target:entryId,reason:reason,by:u,byName:pin.byName||session.name,byUid:uid,at:now,dev:_qcwDev(),
        po:{code:live.code,name:live.name,cutMaster:live.cutMaster||(live.cutEntry&&live.cutEntry.master)||'',qcStartedAt:live.qcStartedAt}});
      if(!r.ok)throw _qcRefusal(r.error);
      if(pin.tag)r.entry.note=_qcv1Note('',pin.tag);
      const stamp=_qcRowStamp(live,now),ts=new Date(now).toISOString();
      const rows=[];
      (Array.isArray(live.qcDispositions)?live.qcDispositions:[]).forEach(e=>{
        if(!e||e.dispId!==disp||e.voidOf||!(Number(e.qty)>0))return;
        const x=Object.assign({id:'QCV-'+e.id,dispId:disp,voidOf:disp,size:e.size,kind:e.kind,qty:-Number(e.qty),ts:ts,by:pin.byName||session.name},stamp,qcv1RowExtra(pin));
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
function qcv1AskPin(u,pin,now){return qcv1On(u)?(qcv1Who(u,pin,now).error||null):null;}
// who asked, for po.qcAsk: {byName, employeeId} when a person stamped it, else null (the ask keeps its old fields).
function qcv1AskWho(u,pin,now){if(!qcv1On(u))return null;const w=qcv1Who(u,pin,now);return w.error||!w.employeeId?null:{byName:w.byName,employeeId:w.employeeId};}

/* ── bundle checks on a lot (item: the eight checks + the measurement) ─────────────────────────────────────────── */
// Called by phQcAddLot (js/ph-qc-write.js) with opts.checks. null = not the new way, or no checks given. checks = [{bundle, checks:{<id>:{ok,note?,measures?}}, fault?, doubt?}] (one per
// bundle of the lot). bundles = the cleaned list [{id,size,qty}]. Every bundle of the lot needs its answers (all eight); a failed or doubtful bundle needs a fault type.
// -> {bundles:[{id,size,qty,k,m,...}], failed:[ids]} | {error}. The extra keys live inside the bundle item: no new rule (see qcfBundleCheckEncode).
function qcv1LotBundles(po,u,bundles,checks,tolInches){
  if(!_qcv1Flow2(po)||!qcv1On(u)||checks===undefined||checks===null)return null;
  if(!Array.isArray(checks))return{error:'The bundle checks must be a list, one answer sheet per bundle.'};
  if(!Array.isArray(bundles)||!bundles.length)return{error:'Checks need the bundle numbers of the lot.'};
  const by={};
  for(let i=0;i<checks.length;i++){
    const c=checks[i],id=c&&(typeof c.bundle==='string'||typeof c.bundle==='number')?String(c.bundle):'';
    if(!id)return{error:'Answer sheet '+(i+1)+' has no bundle number.'};
    if(Object.prototype.hasOwnProperty.call(by,id))return{error:'Bundle '+id+' has two answer sheets.'};
    by[id]=c;
  }
  const out=[],failed=[],names={};
  for(let i=0;i<bundles.length;i++){
    const b=bundles[i];names[String(b.id)]=true;
    const c=by[String(b.id)];
    if(!c)return{error:'Bundle '+b.id+' has no checks. Answer all eight for every bundle of the lot.'};
    const e=qcfBundleCheckEncode(c,tolInches);
    if(!e.ok)return{error:'Bundle '+b.id+': '+e.errors[0]};
    if(!e.passed)failed.push(String(b.id));
    out.push(Object.assign({},b,e.value));
  }
  const extra=Object.keys(by).filter(function(k){return names[k]!==true;});
  if(extra.length)return{error:'Checks were given for bundle '+extra[0]+', which is not in this lot.'};
  return{bundles:out,failed:failed};
}

/* ── the sort: a fault type on every bucket that is not plain QC Passed ──────────────────────────────────── */
// Called by window.qcRecord (js/production.js) BEFORE the transaction. entries = [{kind, qty}] (the buckets with pieces), fault = a fault type (applies to every bucket that is not
// passed) or a map {bucket: fault type}. null = not the new way. -> {faults:{<bucket>:type}, summary, single} | {error}
// The rows kept on the PO carry `fault` per row; the entry document carries `fault` (the one type, or 'mixed') and the list in its note. No new rule: fault and note are allowed keys.
function qcv1SortFault(po,u,entries,fault){
  if(!_qcv1Flow2(po)||!qcv1On(u))return null;
  const faults={},texts={},kinds=[];
  // one fault for every bucket: a type string, or {type:'other',text}; a map {bucket: fault} gives one per bucket (a map has no `type` key: no bucket is called that)
  const perBucket=fault!==null&&typeof fault==='object'&&!Array.isArray(fault)&&!Object.prototype.hasOwnProperty.call(fault,'type');
  for(let i=0;i<entries.length;i++){
    const k=entries[i].kind;if(k==='passed')continue;
    const n=qcfFaultNormalize(perBucket?fault[k]:fault);
    if(!n.ok)return{error:'Pieces that are not plain QC Passed need a fault type ('+k+'). '+n.message+' Nothing was saved.'};
    faults[k]=n.type;if(n.text)texts[k]=n.text;kinds.push(k);
  }
  const types=kinds.map(function(k){return faults[k];}).filter(function(t,i,a){return a.indexOf(t)===i;});
  const summary=kinds.map(function(k){return k+':'+faults[k]+(texts[k]?' "'+texts[k]+'"':'');}).join(' ');
  if(summary.length>160)return{error:'The fault texts are too long to keep together ('+summary.length+' of 160 characters). Shorten them or save the buckets one after the other. Nothing was saved.'};
  const out={faults:faults,summary:summary,single:types.length===1?types[0]:(types.length>1?'mixed':'')};
  if(kinds.some(function(k){return texts[k];}))out.texts=texts;
  return out;
}

/* ── the packing side: the stamp on the STN booking and the Older POs receipt ────────────────────────────── */
// where 'stn' = window.bookTransfer (a new-style PO only); 'older' = window.packRecord (an older PO: the writer refuses a new-style PO itself). null = nothing to do (switch off,
// or the other kind of PO), else {employeeId, byName, tag, role} or {error}. The Packing Team login needs a stamp; a manager's own login need not bring one.
function qcv1PackWho(po,u,pin,now,where){
  if(!po||typeof po!=='object'||!qcv1On(u))return null;
  if(where==='stn'&&!_qcv1Flow2(po))return null;
  if(where==='older'&&_qcv1Flow2(po))return null;
  return qcv1Who(u,pin,now);
}

/* ── due date, for a screen to read ───────────────────────────────────────────────────────────────────────── */
// po, recon (po_qc_recon doc or null), lots (the PO's po_qc_lots docs, a lot may come as {data}), policy (or undefined), today (ms or day). The QC clock starts at the FIRST LOT day
// (earliest live lot: its `day`, else its `at`; ph-write.js phQcBuildLot) + the delay target in working days. Amber at >=3 working days after the first lot; red at the policy's
// stuck-after days, counted from the first lot too. No lot yet = NO due date and nothing can be late (no cut-lock or cut-date fallback).
// -> {due:'YYYY-MM-DD'|null, status:'not_started'|'ok'|'amber'|'red'|'closed'|null, daysLeft:number|null (negative = late), from:'first_lot'|'', label?}
function qcv1DueInfo(po,recon,lots,policy,today){
  const none={due:null,status:null,daysLeft:null,from:''};
  if(!po||typeof po!=='object'||typeof phDay!=='function')return none;
  let first=null;
  (Array.isArray(lots)?lots:[]).forEach(function(l){
    const x=l&&l.data&&typeof l.data==='object'?l.data:l;
    if(!x||typeof x!=='object'||x.status==='void')return;
    const d=phDay(x.day!==undefined?x.day:x.at);
    if(d&&(first===null||d<first))first=d;
  });
  const t=phDay(today);
  if(!t)return none;
  const st=qcfDueStatus(first,t,policy);
  if(!first)return{due:st.due,status:st.status,daysLeft:null,from:'',label:st.label};
  if(!st||!st.due)return none;
  const left=phDaysBetween(t,st.due);
  if(recon&&recon.status==='closed')return{due:st.due,status:'closed',daysLeft:null,from:'first_lot'};
  return{due:st.due,status:st.status,daysLeft:left,from:'first_lot'};
}
