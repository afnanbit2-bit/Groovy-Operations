/* ─────────────────────────────────────────────────────────────────────────
   js/ph-qc-write.js — Production Ops (`ph`), QC RECONCILIATION writers that touch the pos document (QC4, 15 Oct 2026)

   The owner's rule (Afnan): once the cut per size is recorded it is FINAL; QC must receive the same units per size from
   stitching, within 2 % (the decision is js/ph-core.js phQc*). Faizan (QC Ops) records each hand-over as a LOT; a PO closes
   when what QC received matches its locked cut.

   Why a second writer file (the js/ph-issue.js precedent): js/ph-write.js keeps its rule that no writer there touches the
   pos document. Every writer HERE writes, in ONE transaction with the reconciliation and a pos/{id}/history row:
     phQcAddLot     a lot -> po_qc_lots + po_qc_recon (created and the cut LOCKED on the first lot) + the SAME units appended to
                    pos.packingReceipts (one entry per size, src:'qc'), so Haris's QC Disposition, Ready to Barcode, B-stock and
                    poFullyReceived keep working unchanged
     phQcVoidLot    a lot -> void (never deleted) + a counter entry per size appended to pos.packingReceipts (qty negative,
                    src:'qc', voidOf), so the classic readers' sums stay true; an adopted (legacy) lot appends nothing
     phQcClose      the reconciliation -> closed + qcReconClosedAt/By on the pos document; the fields the classic completeQC
                    writes (currentStage 'completed', stages.qc.done/doneAt/doneBy/notes) ONLY when the PO is at stage qc and
                    every bundle is dispositioned (R1, 16 Oct 2026 - see phQcClassicDecision; the result's `classic` says which
                    and why); a PO the classic flow had already completed gets only the two additive keys
     phQcStartReceiving  (QC Department Phase 1) stamps pos.qcStartedAt/By once on a new-style (flow:2) PO; the first lot does the same
   phQcRelock     an OWNER replaces the cut snapshot from the PO's (hand-corrected) cut - only when the two differ
     phQcReopen     an OWNER reopens a closed reconciliation (the pos document is not touched)
   CHANGE FROM THE PLAN (owner decision, 15 Oct 2026): a MANAGER (afnan, ammar, mustafa) may close a PO in ANY phase that is not
   'ready' - still receiving, short, or over beyond the allowance - with a reason of at least 5 characters and a cause, an
   overrides row (kind close_short), a history row qc_closed_short and bell rows to the other managers. The floor (Faizan) closes
   only a 'ready' PO (exact, within 2 %, or over inside the allowance). Nobody closes a PO that has received nothing.

   How every writer behaves (js/ph-write.js's conventions, reused): async, NEVER throws - {ok:true,...} or {ok:false,code,error};
   offline is refused out loud (a transaction cannot be queued); `expectedRev` is compared with the stored revision ('stale');
   the PO's lots are read FRESH before the transaction and must be exactly what the reconciliation counts (else 'stale'); every
   stored "who" is the signed-in person; the client checks are a convenience and firestore.rules is the boundary.

   Writes: pos/{id} (packingReceipts, and the close fields only), po_qc_recon, po_qc_lots, po_qc_entries (QC M3: the audit entry of a flow:2 lot, and its void), pos/{id}/history, hrm_notifications.
   Reads, never writes: bundles (the close's classic check, PHQC_READ_ROOTS). Never a delete. After each commit one activity row
   (logActivity through _phLog, ids and numbers only, no typed reason). Loaded after js/ph-issue.js. Globals are phQc / _phQcw prefixed (one lexical scope with every classic script).
   ───────────────────────────────────────────────────────────────────────── */

// Every collection this file may write (tests/ph-qc-write.test.js and tests/ph-integration.test.js hold the source to it).
const PHQC_WRITE_ROOTS=Object.freeze(['pos','po_qc_recon','po_qc_lots','po_qc_entries','hrm_notifications']);
// The pos fields the close writes (the classic completeQC fields, then the two additive ones).
const PHQC_CLOSE_POS_FIELDS=Object.freeze(['currentStage','stages.qc.done','stages.qc.doneAt','stages.qc.doneBy','stages.qc.notes','qcReconClosedAt','qcReconClosedBy']);
const PHQC_BELL_MANAGERS=Object.freeze(['afnan','ammar','mustafa']);
// Who the QC question "please close this short/over PO" rings: the same three plus the QC manager, who is the one that closes it. Nothing is written for this bell (it is drawn from po.qcAsk), so no database rule is involved.
function _phQcwAskBelled(){   // the three above plus the QC manager(s) of the QC flow roster (js/qc-flow.js QCF_PEOPLE, role qc_manager): nobody is named here
  const out=PHQC_BELL_MANAGERS.slice();
  // With the QC switch off for that login the list is exactly the three above (the QC manager's login cannot act on the bell then).
  if(typeof QCF_PEOPLE!=='undefined'&&QCF_PEOPLE&&typeof qcv1On==='function')Object.keys(QCF_PEOPLE).forEach(function(u){const r=QCF_PEOPLE[u]&&QCF_PEOPLE[u].roles;if(Array.isArray(r)&&r.indexOf('qc_manager')>=0&&out.indexOf(u)<0&&qcv1On(u)===true)out.push(u);});
  return out;
}

function _phQcwEsc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
// The bell rows that go with a manager's decision, to every OTHER manager (the owners among them), in the hand-built shape of
// js/pos.js poCutOverride (escaped once, after the length cut, because the bell prints title/message raw). -> [{id,data}]
function phQcBellRows(kind,poId,title,message,ctx){
  const now=_phNowOf(ctx);
  return PHQC_BELL_MANAGERS.filter(function(u){return u!==ctx.u;}).map(function(u){
    const id='po_qc'+kind+'_'+poId+'_'+now+'_'+u;
    return{id:id,data:{id:id,type:'po_qc_'+kind,source:'production_ops',title:_phQcwEsc(String(title).slice(0,80)),message:_phQcwEsc(String(message).slice(0,300)),
      forUser:u,forRole:'',relatedTo:poId,createdAt:now,readBy:[],priority:'high',actionRequired:false,actionUrl:'prod-ops'}};
  });
}
// The verdict as stored on the close (a map of maps, never an array of arrays).
function phQcVerdictSnap(rc){
  const v=rc&&rc.verdict;
  const sizes={};
  if(v&&Array.isArray(v.order))v.order.forEach(function(k){const s=v.sizes[k];sizes[k]={cut:s.cut,recv:s.recv,diff:s.diff,allow:s.allow,state:s.state};});
  const t=v&&v.total?{cut:v.total.cut,recv:v.total.recv,diff:v.total.diff,allow:v.total.allow,state:v.total.state}:null;
  if(t&&v.total.lost)Object.assign(t,{lost:v.total.lost,expected:v.total.expected});
  // short only because of the loss: for the rules that is a close outside the tolerance
  const snap=rc&&rc.lossClose?{state:'short',phase:'short',total:t,sizes:sizes}:{state:v?v.state:null,phase:rc?rc.phase:null,total:t,sizes:sizes};
  if(v&&v.tolBasis==='total'){snap.tolBasis='total';snap.tolPct=typeof v.tolPct==='number'?v.tolPct:PHQC_TOL_PCT;}   // QC Department Phase 1: the rules want it on a total-basis close
  return snap;
}
// The close verdict, checked ONCE MORE against the committed lots before it is written (24 Dec 2026; the client side of the server check drafted for
// phqcCloseStepOk, which can only test that the numbers it is given agree with each other and with the cut lock). Independent of phQcReconcile's
// phase: it re-adds the live lots, then refuses (returns the reason; '' = fine) when the snapshot's numbers do not match the lots, do not add up,
// or say a PLAIN close ('ready') is not inside the tolerance. A new-style (total basis) verdict is judged exactly as the rules will: tolerance =
// phQcTolerance(cut, tolPct) (2 % of the total, half up, none under 40), a plain close needs |recv - cut| <= tolerance; a close-short needs the
// opposite. An older per-size verdict keeps its own states: a plain close still needs phase 'ready' and a state of exact / within / over.
function phQcCloseVerdictProblem(rc,snap,action,lots){
  if(!snap||!snap.total||typeof snap.total!=='object')return'The close verdict could not be built from the received lots. Nothing was saved.';
  const t=snap.total,rows=Array.isArray(lots)?lots:null;
  if(rows===null)return'The received lots could not be read for the close verdict. Nothing was saved.';
  const rv=phQcReceived(rows);
  if(!rv||!rv.ok)return'The received lots could not be added up for the close verdict. Nothing was saved.';
  if(t.recv!==rv.total)return'The close verdict says '+t.recv+' received but the committed lots add up to '+rv.total+'. Nothing was saved; reload and try again.';
  if(!(Number.isInteger(t.cut)&&Number.isInteger(t.recv)&&t.diff===t.recv-t.cut))return'The close verdict does not add up (received '+t.recv+', cut '+t.cut+', difference '+t.diff+'). Nothing was saved.';
  if(action==='close'&&(snap.phase!=='ready'||['exact','within','over'].indexOf(snap.state)<0))return'The numbers do not allow a plain close (phase '+snap.phase+', state '+snap.state+'). Nothing was saved.';
  if(snap.tolBasis==='total'){
    const tol=phQcTolerance(t.cut,snap.tolPct).pieces;
    if(t.allow!==tol)return'The close verdict tolerance ('+t.allow+') is not the tolerance of '+t.cut+' pieces ('+tol+'). Nothing was saved.';
    const inside=Math.abs(t.diff)<=tol;
    if(action==='close'&&!inside)return'Received '+t.recv+' of '+t.cut+' is outside the tolerance of '+tol+' piece'+(tol===1?'':'s')+', so this PO cannot be closed as Ready. Nothing was saved.';
    if(action==='close_short'&&inside)return'Received '+t.recv+' of '+t.cut+' is inside the tolerance of '+tol+', so this is a plain close, not a short close. Nothing was saved.';
  }
  return'';
}
// R1 (16 Oct 2026, owner decision): the reconciliation ALWAYS closes when the close is allowed, but the classic Final QC fields are
// written ONLY when the PO is AT stage qc and EVERY bundle has been dispositioned at Final QC (Haris) - exactly the classic rule:
// js/pos.js renderQCWork `pending=bundles.filter(b=>!b.qcStatus).length; canComplete=pending===0&&bundles.length>0` (the enabled
// state of the Complete QC button) and window.completeQC `if(po.currentStage!=='qc')` (refused). The bundles are the ones the
// classic screen reads: `bundles where poId == po.id` (js/pos.js loadBundles). Otherwise the pos document gets only the two additive
// keys and the result says why (classic.written false + classic.why), so the screen can tell Faizan; Haris's own button, which
// refuses only while a reconciliation is OPEN, then finishes the PO the classic way.
const PHQC_READ_ROOTS=Object.freeze(['bundles']);     // read, never written, by this file (the close's classic check)
const PHQC_BUNDLES_READ_MAX=401;                      // one read; at the cap the set is not known whole -> classic not written
const PHQC_BUNDLES_RECHECK_MAX=400;                   // bundles re-read inside the close's transaction
// The classic Final QC tally of a PO's bundles (pure; held equal to js/pos.js renderQCWork's two lines by tests/ph-qc-write.test.js).
function phQcBundleTally(bundles){
  const b=Array.isArray(bundles)?bundles:[];
  const pending=b.filter(function(x){return!(x&&x.qcStatus);}).length;
  return{count:b.length,pending:pending,passed:b.filter(function(x){return!!x&&x.qcStatus==='pass';}).length,
    failed:b.filter(function(x){return!!x&&x.qcStatus==='fail';}).length,done:pending===0&&b.length>0};
}
// May the close write the classic Final QC fields? -> {write, why, failed}. `br` is the bundles read made before the transaction.
function phQcClassicDecision(po,br){
  const st=phStageOf(po);
  if(st==='completed')return{write:false,why:'PO had already completed Final QC in the classic flow',failed:0};
  if(st!=='qc')return{write:false,why:'PO is still at '+st,failed:0};
  // QC Department Phase 1: a NEW-STYLE PO is completed by this close and nothing else: no bundle pass/fail is asked of it.
  if(po&&po.flow===2)return{write:true,flow2:true,why:'new-style PO: completed by the QC close (no bundle pass/fail needed)',failed:0};
  if(!br||!br.ok)return{write:false,why:'bundles could not be read',failed:0};
  const t=phQcBundleTally(br.rows);
  if(t.count===0)return{write:false,why:'no bundles on record for this PO',failed:0};
  if(t.pending>0)return{write:false,why:t.pending+' bundle'+(t.pending===1?'':'s')+' not yet dispositioned by QC',failed:t.failed};
  return{write:true,why:'PO was at Final QC and every bundle was dispositioned',failed:t.failed};
}
async function _phQcwBundlesFresh(poId){
  try{
    const snap=await _phWithTimeout(getDocs(query(collection(db,'bundles'),where('poId','==',poId),limit(PHQC_BUNDLES_READ_MAX))),PH_READ_TIMEOUT_MS);
    if(_phFromCache(snap))throw _phCacheError();
    const rows=((snap&&snap.docs)||[]).map(function(d){return Object.assign({},d.data(),{_id:d.id});}).filter(function(r){return r&&r.poId===poId;});
    if(rows.length>PHQC_BUNDLES_RECHECK_MAX)return{ok:false,error:'more than '+PHQC_BUNDLES_RECHECK_MAX+' bundles'};
    return{ok:true,rows:rows};
  }catch(e){const i=typeof phErrInfo==='function'?phErrInfo(e):{};return{ok:false,error:(i&&(i.message||i.code))||'read failed'};}
}
// QC flow v1 (switch on), review 3 item 9: the tickets of the bundles being counted, and whether the PO has ANY ticket. A PO of more than 400 bundles cannot be read whole (_phQcwBundlesFresh stops at
// 400), and a new lot never needs more than its own (at most 60) numbers: one `in` query per 30 numbers on the ticket's bundleNumber, plus one read of one ticket for "has tickets at all".
// -> {ok, rows, any} | {ok:false, error}. A number that is not digits (or not on a ticket) returns no row; qcfLotBundlesAgainst then refuses it when `any` is true.
async function _phQcwBundlesFor(poId,list){
  try{
    const nums=[];
    (Array.isArray(list)?list:[]).forEach(function(b){
      const k=typeof qcfBundleKey==='function'&&b&&typeof b==='object'?qcfBundleKey(b.id):'';
      if(/^[0-9]{1,9}$/.test(k)&&nums.indexOf(Number(k))<0)nums.push(Number(k));
    });
    const rows=[],seen={};
    const one=async function(q){
      const snap=await _phWithTimeout(getDocs(q),PH_READ_TIMEOUT_MS);
      if(_phFromCache(snap))throw _phCacheError();
      return((snap&&snap.docs)||[]).map(function(d){return Object.assign({},d.data(),{_id:d.id});}).filter(function(r){return r&&r.poId===poId;});
    };
    const col=collection(db,'bundles'),jobs=[one(query(col,where('poId','==',poId),limit(1)))];
    for(let i=0;i<nums.length;i+=30)jobs.push(one(query(col,where('poId','==',poId),where('bundleNumber','in',nums.slice(i,i+30)))));
    const out=await Promise.all(jobs);
    let any=out[0].length>0;
    for(let j=1;j<out.length;j++)out[j].forEach(function(r){if(!seen[r._id]){seen[r._id]=1;rows.push(r);any=true;}});
    return{ok:true,rows:rows,any:any};
  }catch(e){const i=typeof phErrInfo==='function'?phErrInfo(e):{};return{ok:false,error:(i&&(i.message||i.code))||'read failed'};}
}
// The pos patch of a close: the classic completeQC fields (only when `cls.write`) + the two additive keys.
function phQcClosePosPatch(po,rc,ctx,cls){
  const now=_phNowOf(ctx);
  const add={qcReconClosedAt:now,qcReconClosedBy:ctx.u};
  if(phStageOf(po)==='completed'||!cls||cls.write!==true)return add;
  const t=rc.verdict.total;
  const note='QC received '+t.recv+' of '+t.cut+' ('+(t.lost?t.lost+' lost at a vendor, ':'')+(rc.lossClose?'closed by a manager':rc.phase==='ready'?(rc.verdict.state==='exact'?'exact':rc.verdict.state==='over'?'over inside the allowance':(rc.tolBasis==='total'?'within the total tolerance of '+(rc.verdict.total.allow)+' pcs':'within '+PHQC_TOL_PCT+' %')):'closed by a manager: '+rc.phase)+')'
    +(cls.failed>0?'; '+cls.failed+' bundle'+(cls.failed===1?'':'s')+' failed QC':'');
  const p={currentStage:'completed'};
  p['stages.qc.done']=true;p['stages.qc.doneAt']=new Date(now).toISOString();p['stages.qc.doneBy']=ctx.name||ctx.u;p['stages.qc.notes']=note;
  return Object.assign(p,add);
}
function _phQcwMirror(lotId,sizes,sign,ctx,extra){
  const ts=new Date(_phNowOf(ctx)).toISOString(),pre=sign<0?'QV-':'QL-';
  return Object.keys(sizes).filter(function(k){return sizes[k]>0;}).map(function(k){
    const e={id:pre+lotId+'-'+k,receiptId:sign<0?'QV-'+lotId:lotId,size:k,qty:sign*sizes[k],ts:ts,by:_phStr(ctx.name||ctx.u,60),src:'qc'};
    if(sign<0)e.voidOf=lotId;
    return Object.assign(e,extra||{});
  });
}
function _phQcwPatchPo(poId,patch){
  try{if(typeof allPOs!=='undefined'&&Array.isArray(allPOs)){const p=allPOs.find(function(x){return x&&(x.fbKey===poId||x.id===poId);});if(p)Object.assign(p,patch);}}catch(e){}
}
function _phQcwMemPo(poId){
  try{if(typeof allPOs!=='undefined'&&Array.isArray(allPOs))return allPOs.find(function(x){return x&&(x.fbKey===poId||x.id===poId);})||null;}catch(e){}
  return null;
}
function _phQcwStageOk(po){
  const st=phStageOf(po);
  return st==='completed'||PH_REAL_STAGE_ORDER.indexOf(st)>=PH_REAL_STAGE_ORDER.indexOf('stitching');
}

// The time of a QC save: an explicit opts.now wins (tests, callers that name it); else, with the switch on, the server-synced time (js/qc-v1-write.js qcv1Now); else Date.now() as before.
function _phQcwNowOf(o,u){const w=typeof qcv1Now==='function'&&!(o&&typeof o.now==='number')?qcv1Now(u):null;return w===null||w===undefined?_phNowOf(o):w;}
/* Receive a lot. input {sizes:{S:10,...}, day:'YYYY-MM-DD' (PKT, default today; never in the future, never before the cut day),
   note}. opts {expectedRev (0 = no reconciliation yet; required), now, actor, rand}. The lot is checked against the locked cut
   (js/ph-core.js phQcLotProblem: a size not cut, a fraction, nothing entered, or beyond cut + allowance per size and in total are
   refused) BEFORE any read when this device holds the PO, its reconciliation and its lots, and again inside the transaction. */
/* QC M0 (17 Dec 2026): receiving AUTO-MERGES. The lot id is fixed ONCE per call (opts.now + opts.rand; the QC Department keeps them
   fixed per form open), the transaction answers "already saved" when a lot with that id exists (a double press or a retry never counts
   twice), and when the only conflict is that the PO's reconciliation moved meanwhile (another person's lot, a void) the writer retries
   itself with the live revision, up to 3 times, re-checking the lot against the live numbers each time. opts.autoMerge===false keeps the
   old one-shot behaviour (a stale revision is refused). Closed / reopened-by-someone-else / over-the-allowance refusals are never retried. */
async function _phQcwLiveRev(poId){
  try{
    const s=await getDoc(doc(db,'po_qc_recon',poId));
    if(s&&s.metadata&&s.metadata.fromCache===true)return null;
    const r=_phQcwRecon(s);return r&&typeof r.rev==='number'?r.rev:0;
  }catch(e){return null;}
}
async function phQcAddLot(poId,input,opts){
  const o0=opts||{};
  const fixed=Object.assign({},o0,{now:_phNowOf(o0),rand:o0.rand||_phRand(4,'0123456789abcdefghijklmnopqrstuvwxyz')});
  let res=await _phQcwAddLotOnce(poId,input,fixed);
  // QC flow v1 (switch on): a save the rules refused (code 'permission') because another PC's commit moved qcEntryCount a moment before is tried again, up to 6 times, on the live revision (see _qcAgain, js/production.js);
  // switch off: only the 'stale' merge below, exactly as before.
  const sw=typeof qcv1On==='function'&&qcv1On(_phActor(o0).u);
  for(let n=0,m=0;!res.ok;){
    if(res.code==='stale'&&n<3&&o0.autoMerge!==false){n++;const rev=await _phQcwLiveRev(poId);if(rev===null)break;fixed.expectedRev=rev;}
    else if(res.code==='permission'&&sw&&m<6){m++;await new Promise(function(r){setTimeout(r,Math.floor(Math.random()*40));});const rev=await _phQcwLiveRev(poId);if(rev!==null)fixed.expectedRev=rev;}
    else break;
    res=await _phQcwAddLotOnce(poId,input,fixed);
  }
  return res;
}
async function _phQcwAddLotOnce(poId,input,opts){
  const o=opts||{},a=_phActor(o),inp=_phIsObj(input)?input:{};
  const no=_phQcwNeedOps(a.u);if(no)return no;
  {const cr=typeof qcv1ClockReady==='function'?qcv1ClockReady(a.u):null;if(cr)await cr;}   // QC flow v1 (switch on): the server-synced clock is read before the time of this attempt is taken
  if(!PH_PO_ID_RE.test(String(poId)))return _phFail('invalid','Not a PO id: '+poId);
  const er=_phQcwRev(o.expectedRev);
  if(er===null)return _phFail('invalid','The reconciliation revision you are looking at is needed (0 when the PO has none yet). Reload and retry.');
  if(!_phIsObj(inp.sizes))return _phFail('invalid','Enter the units received for each size.');
  if(Object.keys(inp.sizes).length>PHQC_MAX_LOT_SIZES)return _phFail('invalid','A lot names at most '+PHQC_MAX_LOT_SIZES+' sizes.');
  if(inp.note!==undefined&&inp.note!==null&&typeof inp.note!=='string')return _phFail('invalid','The note must be text.');
  const bc=phQcCleanBundles(inp.bundles);if(bc.error)return _phFail('invalid',bc.error);
  // QC flow v1 (switch on): o.now is only the ID ms of the lot (fixed once per open form so a retry finds the same lot); the TIME of this attempt (at, day, the stamp's window) is the
  // server-synced time taken now, not the moment of the first press. Switch off: wn is null and both are o.now, as before.
  const idNow=_phNowOf(o),wn=typeof qcv1Now==='function'?qcv1Now(a.u):null,now=wn===null?idNow:wn,today=phDay(now);
  const day=inp.day===undefined||inp.day===null||inp.day===''?today:inp.day;
  if(!phIsDay(day))return _phFail('invalid','The day the lot was counted must be a day, YYYY-MM-DD.');
  if(day>today)return _phFail('invalid','The day the lot was counted cannot be in the future ('+day+').');
  // the same check as the transaction, BEFORE any round trip, when this device holds what it needs
  const mPo=_phQcwMemPo(poId),st=typeof phQcState==='function'?phQcState():null;
  if(mPo&&st&&st.ok){
    const mR=phQcReconOf(poId),mL=phQcLotsOf(poId),model=_phQcwModel(mPo);
    let cut=null;
    if(mR&&mR.cutLock&&_phIsObj(mR.cutLock.sizes))cut=mR.cutLock.sizes;
    else if(!mR){const lk=phQcBuildLock(mPo,{u:a.u,now:now},'first_lot');if(lk.error)return _phFail('refused',lk.error);cut=lk.lock.sizes;}
    if(cut&&Array.isArray(mL)){
      const rv=phQcReceived(mL,{model:model});
      const tb=mR?(mR.tolBasis==='total'?'total':'size'):(mPo.flow===2?'total':'size');
      if(rv&&rv.ok){const pr=phQcLotProblem(cut,rv.sizes,inp.sizes,tb==='total'?{model:model,tolBasis:'total',tolPct:mR&&typeof mR.tolPct==='number'?mR.tolPct:undefined}:{model:model});if(pr)return _phFail('refused',pr);}
    }
  }
  if(_phOffline())return _phFail('offline','No connection. A QC lot is saved with a transaction, which cannot be queued - nothing was saved.');
  try{
    return await _phSilent(true,async function(){
      const ctx={u:a.u,name:a.name,now:now,rand:o.rand};
      const lr=await _phQcwLotsFresh(poId);
      if(!lr.ok)return _phFail('unread',lr.error);
      // QC flow v1 (null with the switch off: no read is made): the PO's bundle tickets, for the bundle checks inside the transaction
      const tkt=bc.bundles&&typeof qcv1LotTickets==='function'?await qcv1LotTickets(a.u,poId,_phQcwBundlesFor,bc.bundles):null;
      if(tkt&&!tkt.ok)return _phFail('unread',tkt.error);
      const pref=doc(db,'pos',poId),rref=doc(db,'po_qc_recon',poId);
      let out=null;
      await runTransaction(db,async function(tx){
        out=null;
        const ps=await tx.get(pref);
        if(!ps||!ps.exists())throw _phRefuse('missing','PO '+poId+' does not exist.');
        const po=ps.data()||{};
        const bnd=typeof qcv1NoTicketKeep==='function'?qcv1NoTicketKeep(po,a.u,inp.bundles,bc.bundles):bc.bundles;   // QC flow v1: a bundle whose ticket was lost keeps nt + nr (else = bc.bundles)
        const r=_phQcwRecon(await tx.get(rref));
        // QC M0: a lot with THIS id already exists (a double press, or a retry of a save that did commit): answer "already saved", write nothing
        const fixedId=phQcLotId(poId,idNow,o.rand);
        if(fixedId){const ex=await tx.get(doc(db,'po_qc_lots',fixedId));if(ex&&typeof ex.exists==='function'&&ex.exists()){out={already:true,lotId:fixedId,lot:ex.data()||{},rev:r&&typeof r.rev==='number'?r.rev:0,recon:r};return;}}
        // QC flow v1 (switch off or an older PO = null, nothing changes): the count is stamped with the person who did it
        const sg=typeof qcv1StampFor==='function'?qcv1StampFor(po,a.u,o.pin,now):null;
        if(sg){if(sg.error)throw _phRefuse('pin',sg.error);if(sg.byName)ctx.name=sg.byName;}
        if(r){
          if(r.status==='closed')throw _phRefuse('refused','The QC reconciliation of '+poId+' is closed. An owner can reopen it.');
          if(!_phQcwOpenStatus(r))throw _phRefuse('refused','The QC reconciliation of '+poId+' is '+r.status+'.');
          if(r.rev!==er)throw _phRefuse('stale','The QC reconciliation of '+poId+' was changed by someone else (revision '+r.rev+'). Reload it.',{rev:r.rev});
        }else if(er!==0)throw _phRefuse('stale','The QC reconciliation of '+poId+' is not what this screen shows. Reload it.');
        const mv=phQcMoveProblem(r?r.status:'',r?r.status:'locked',r?'lot':'lock',a.u);if(mv)throw _phRefuse('forbidden',mv);
        const lc=_phQcwLotsCheck(lr.rows,r);if(lc)throw _phRefuse('stale',lc);
        const stg=phStageOf(po);
        if(stg==='cancelled'||stg==='reserved'||stg==='unknown')throw _phRefuse('refused','PO '+poId+' is '+stg+', so QC cannot receive it.');
        let lock;
        if(r)lock=r.cutLock;else{const lk=phQcBuildLock(po,ctx,'first_lot');if(lk.error)throw _phRefuse('refused',lk.error);lock=lk.lock;}
        if(typeof po.cutDate==='string'&&phIsDay(po.cutDate)&&day<po.cutDate)throw _phRefuse('refused','The lot is dated '+day+', before the PO was cut ('+po.cutDate+').');
        const model=_phQcwModel(po);
        const recv=phQcReceived(lr.rows,{model:model});
        if(!recv||!recv.ok)throw _phRefuse('refused','The QC lots already on '+poId+' cannot be read: '+((recv&&recv.issues[0])||'unknown')+'.');
        const tb=r?(r.tolBasis==='total'?'total':'size'):(po.flow===2?'total':'size');   // QC Department Phase 1: a flow:2 PO is judged on its total
        const pr=phQcLotProblem(lock.sizes,recv.sizes,inp.sizes,tb==='total'?{model:model,tolBasis:'total',tolPct:r&&typeof r.tolPct==='number'?r.tolPct:undefined}:{model:model});
        if(pr)throw _phRefuse('refused',pr);
        const ls=phQcLotSizes(inp.sizes,model);if(ls.error)throw _phRefuse('refused',ls.error);
        {const bp=typeof qcv1LotProblem==='function'?qcv1LotProblem(po,a.u,bnd,ls.sizes,lr.rows,tkt?tkt.rows:null,sg,tkt?tkt.any:undefined):null;if(bp)throw _phRefuse('invalid',bp);}   // QC flow v1: a new lot names its bundles
        if(po.flow===2){const away=vgpQcWhy(Object.assign({},po,{id:poId}),await vgpTxPasses(tx,poId,po),ls.total,recv.total);if(away)throw _phRefuse('at_vendor',away);}   // pieces still at a vendor cannot be received
        const seq=(r?r.lotCount:0)+1;
        let lotBundles=bnd;
        {const bx=typeof qcv1LotBundles==='function'?qcv1LotBundles(po,a.u,bnd,o.checks):null;if(bx){if(bx.error)throw _phRefuse('invalid',bx.error);lotBundles=bx.bundles;}}   // QC flow v1: the eight checks of each bundle, stored inside its item
        const lot=phQcBuildLot(poId,seq,ls.sizes,ls.total,ctx,{day:day,note:inp.note,src:'qc',bundles:lotBundles,idNow:idNow});
        if(lot.error)throw _phRefuse('invalid',lot.error);
        const h=phBuildHistoryRow({type:'qc_lot_added',from:r?r.status:'',to:'locked',reason:_phStr(inp.note,500),data:Object.assign({lotId:lot.id,seq:seq,total:ls.total,sizes:ls.sizes,lockedNow:!r},sg&&sg.employeeId?{employeeId:sg.employeeId}:{})},ctx);
        if(h.error)throw _phRefuse('invalid',h.error);
        let rec;
        if(r){
          const patch={lotCount:seq,lastLotAt:now,rev:r.rev+1,updatedAt:now,updatedBy:a.u,updatedByName:_phStr(a.name||a.u,60)};
          tx.update(rref,patch);rec=Object.assign({},r,patch);
        }else{
          rec=phQcBuildRecon(poId,lock,ctx,Object.assign({lotCount:1,lastLotAt:now},phQcTolFor(po,ctx.u)));
          tx.set(rref,rec);
        }
        const mirror=_phQcwMirror(lot.id,ls.sizes,1,ctx);
        const receipts=(Array.isArray(po.packingReceipts)?po.packingReceipts:[]).concat(mirror);
        tx.set(doc(db,'po_qc_lots',lot.id),lot.data);
        // QC Department Phase 1: the first lot of a flow:2 PO is "receiving started" too (and a PO still at 'bundling' is healed to 'qc').
        const ppatch={packingReceipts:receipts};
        // QC M3: a flow:2 save by QC ops also writes ONE entry document (js/qc-write.js), bound to qcEntryCount + 1 on the PO; its id is the lot's (same ms + rand)
        if(typeof qcwLogs==='function'&&qcwLogs(po,a.u)){
          const eid=qcwLotEntryId(lot.id);
          const eb=eid?qcwBuild(poId,po,{u:a.u,name:ctx.name,now:now},{type:'receive',id:eid,lotId:lot.id,sizes:ls.sizes,total:ls.total,bundles:sg&&!sg.error?lotBundles:undefined,note:sg&&sg.tag?sg.tag:undefined}):{error:'bad lot id'};
          if(eb.error)throw _phRefuse('invalid',eb.error);
          ppatch.qcEntryCount=qcwNextCount(po);
          tx.set(doc(db,'po_qc_entries',eid),eb.data);
        }
        if(po.flow===2){
          if(typeof po.qcStartedAt!=='number'){ppatch.qcStartedAt=now;ppatch.qcStartedBy=a.u;}
          if(po.currentStage==='bundling')ppatch.currentStage='qc';
        }
        tx.update(pref,ppatch);
        tx.set(doc(db,'pos',poId,'history',h.id),h.data);
        out={recon:rec,lot:lot,receipts:receipts,ppatch:ppatch,historyId:h.id,locked:!r};
      });
      if(out.already)return{ok:true,already:true,id:poId,lotId:out.lotId,seq:out.lot.seq,total:out.lot.total,rev:out.rev,locked:false,recon:out.recon,lot:out.lot};
      _phPatchLocal('recon',poId,out.recon);
      _phQcwPatchLots([out.lot]);
      _phQcwPatchPo(poId,out.ppatch);
      if(typeof phHistoryForget==='function')phHistoryForget(poId);
      _phLog('QC lot received',poId+' - lot #'+out.lot.data.seq+', '+out.lot.data.total+' pcs');
      return{ok:true,id:poId,lotId:out.lot.id,seq:out.lot.data.seq,total:out.lot.data.total,rev:out.recon.rev,locked:out.locked,recon:out.recon,lot:out.lot.data,historyId:out.historyId};
    });
  }catch(e){return _phFromError(e);}
}

// QC M0: what a lot void would leave behind. The void appends negative receipts, so per size the received total drops by the lot's
// pieces; if QC has already sorted (dispositioned) or transferred more than that, the books would hold a negative stock the screens
// hide. -> '' or a sentence naming the size, the live figures and what to undo first.
function _phQcwVoidDownstream(po,lotSizes,sw){
  const recv={},sorted={},moved={},INIT=['passed','rafu','washing','alteration','bstock'];
  (Array.isArray(po.packingReceipts)?po.packingReceipts:[]).forEach(function(e){if(e&&e.size)recv[e.size]=(recv[e.size]||0)+(Number(e.qty)||0);});
  (Array.isArray(po.qcDispositions)?po.qcDispositions:[]).forEach(function(e){if(e&&e.size&&INIT.indexOf(e.kind)>-1)sorted[e.size]=(sorted[e.size]||0)+(Number(e.qty)||0);});
  (Array.isArray(po.stockTransfers)?po.stockTransfers:[]).forEach(function(e){if(e&&e.size)moved[e.size]=(moved[e.size]||0)+(Number(e.qty)||0);});
  const keys=Object.keys(lotSizes||{});
  for(let i=0;i<keys.length;i++){
    const k=keys[i],after=(recv[k]||0)-(Number(lotSizes[k])||0);
    if((sorted[k]||0)>0&&after<sorted[k])return'QC has already sorted '+(sorted[k]||0)+' pcs of size '+k+'; voiding this lot would leave only '+after+' received. Void or undo those entries first (a manager can override with a reason).';
    if((moved[k]||0)>0&&after<moved[k])return(moved[k]||0)+' pcs of size '+k+' are already on a stock transfer; voiding this lot would leave only '+after+' received. '+(sw===true?'A transfer cannot be cancelled in the app yet, so this lot cannot be voided until more pieces of size '+k+' are counted, enough to cover what is on the transfer. Ask the QC manager.':'Undo the transfer first (a manager can override with a reason).');
  }
  return'';
}
/* Void a lot (it stays listed, struck through, with the reason). A manager any time; Faizan his OWN lot within 24 hours.
   reason: at least 3 characters. opts {expectedRev (optional: the reconciliation revision), now, actor}. Refused on a closed
   reconciliation (an owner reopens it first). */
async function phQcVoidLot(lotId,reason,opts){
  const o=opts||{},a=_phActor(o);
  const no=_phQcwNeedOps(a.u);if(no)return no;
  {const cr=typeof qcv1ClockReady==='function'?qcv1ClockReady(a.u):null;if(cr)await cr;}   // QC flow v1 (switch on): the server-synced clock is read before the time of this save is taken
  if(!PHQC_LOT_ID_RE.test(String(lotId)))return _phFail('invalid','Not a QC lot id: '+lotId);
  const why=_phStr(reason,500);
  if(why.length<PHQC_VOID_REASON_MIN)return _phFail('invalid','A reason of at least '+PHQC_VOID_REASON_MIN+' characters is needed to void a lot.');
  const poId=String(lotId).replace(/-[0-9]{13}-[A-Za-z0-9]{4}$/,'');
  if(_phOffline())return _phFail('offline','No connection. Voiding a lot is a transaction, which cannot be queued - nothing was changed.');
  try{
    return await _phSilent(false,async function(){
      const now=_phQcwNowOf(o,a.u),ctx={u:a.u,name:a.name,now:now,rand:o.rand};
      const lref=doc(db,'po_qc_lots',lotId),rref=doc(db,'po_qc_recon',poId),pref=doc(db,'pos',poId);
      let out=null;
      await runTransaction(db,async function(tx){
        out=null;
        const ls=await tx.get(lref);
        if(!ls||!ls.exists())throw _phRefuse('missing','QC lot '+lotId+' does not exist.');
        const L=ls.data()||{};
        if(L.poId!==poId)throw _phRefuse('refused','QC lot '+lotId+' does not belong to '+poId+'.');
        if(L.status!=='live')throw _phRefuse('refused','QC lot '+lotId+' is already void.');
        const r=_phQcwRecon(await tx.get(rref));
        if(!r)throw _phRefuse('missing','PO '+poId+' has no QC reconciliation.');
        if(!_phQcwOpenStatus(r))throw _phRefuse('refused','The QC reconciliation of '+poId+' is '+r.status+'. '+(r.status==='closed'?'An owner can reopen it first.':''));
        if(o.expectedRev!=null&&r.rev!==o.expectedRev)throw _phRefuse('stale','The QC reconciliation of '+poId+' was changed by someone else (revision '+r.rev+'). Reload it.',{rev:r.rev});
        const mv=phQcMoveProblem(r.status,r.status,'void',a.u);if(mv)throw _phRefuse('forbidden',mv);
        // QC flow v1 (switch on, review 3 item 4): the QC manager's chain (qcv1VoidAnyOk) may void a lot of a new-style PO whoever counted it; null with the switch off = as before
        const vAny=typeof qcv1VoidAnyOk==='function'?qcv1VoidAnyOk(a.u,o.pin,now):false;
        if(!phCanManage(a.u)&&!vAny){
          if(L.by!==a.u)throw _phRefuse('forbidden','Only a manager can void a lot someone else received.');
          if(now-(typeof L.at==='number'?L.at:0)>PHQC_VOID_WINDOW_MS)throw _phRefuse('forbidden','Your lot is more than 24 hours old; only a manager can void it now.');
        }
        const ps=await tx.get(pref);
        if(!ps||!ps.exists())throw _phRefuse('missing','PO '+poId+' does not exist.');
        const po=ps.data()||{};
        // QC flow v1 (switch off or an older PO = null, nothing changes): a void is a save too, so it needs the PIN of the person who does it (outside review 3, finding 7)
        const sg=typeof qcv1StampFor==='function'?qcv1StampFor(po,a.u,o.pin,now):null;
        if(sg){if(sg.error)throw _phRefuse('pin',sg.error);if(sg.byName)ctx.name=sg.byName;}
        if(vAny&&!phCanManage(a.u)&&!sg)throw _phRefuse('forbidden','Only a manager can void a lot of an older PO that someone else received.');
        // QC flow v1 (review 6): on a SHARED station login every checker is the same login (L.by === a.u), so that test cannot tell them apart; the PERSON of the PIN is judged. A checker's PIN takes
        // back only THEIR OWN count (byName carries the person, see the stamp); someone else's needs the QC manager's PIN (vAny) or an owner / the Operations Manager on their own login.
        if(sg&&sg.employeeId&&!phCanManage(a.u)&&!vAny&&L.byName!==sg.byName)throw _phRefuse('forbidden','Only the QC manager can void a count someone else made. Ask them.');
        // QC M3: the lot's entry document (flow:2 lots saved since M3) is voided in this same transaction
        let eref=null;
        if(po.flow===2&&typeof qcwLotEntryId==='function'){
          const eid=qcwLotEntryId(lotId);
          if(eid){const es=await tx.get(doc(db,'po_qc_entries',eid));if(es&&typeof es.exists==='function'&&es.exists()&&(es.data()||{}).status==='live')eref=doc(db,'po_qc_entries',eid);}
        }
        // QC M0: never take received below what QC has already sorted or transferred (the screens clamp a negative to 0 and hide it)
        let overridden=false;
        if(L.src!=='legacy'&&_phIsObj(L.sizes)){
          const dp=_phQcwVoidDownstream(po,L.sizes,typeof qcv1On==='function'&&qcv1On(a.u));
          if(dp){
            if(o.override===true&&phCanManage(a.u)&&why.length>=PHQC_REASON_MIN)overridden=true;
            else throw _phRefuse('refused',dp);
          }
        }
        // QC flow v1 (review 3 item 4): voiding ONE bundle (qcv1VoidBundle) is refused while pieces counted since are sorted or booked; the guard is null for an ordinary lot void and with the switch off
        {const bg=typeof qcv1VoidBundleGuard==='function'&&typeof o.qcvBundle==='string'?qcv1VoidBundleGuard(po,L,o.qcvBundle):null;if(bg)throw _phRefuse('refused',bg);}
        const hdata={lotId:lotId,seq:L.seq,total:L.total,sizes:_phIsObj(L.sizes)?L.sizes:{}};
        if(typeof o.qcvBundle==='string'&&o.qcvBundle&&typeof qcv1VoidBundleGuard==='function')hdata.bundle=o.qcvBundle.slice(0,40);
        if(overridden)hdata.override=true;
        if(sg&&sg.employeeId){hdata.employeeId=sg.employeeId;hdata.person=sg.byName;}
        const h=phBuildHistoryRow({type:'qc_lot_voided',from:r.status,to:r.status,reason:why,data:hdata},ctx);
        if(h.error)throw _phRefuse('invalid',h.error);
        const lpatch={status:'void',voidedAt:now,voidedBy:a.u,voidReason:why};
        const rpatch={voidCount:(typeof r.voidCount==='number'?r.voidCount:0)+1,rev:r.rev+1,updatedAt:now,updatedBy:a.u,updatedByName:_phStr(a.name||a.u,60)};
        tx.update(lref,lpatch);
        tx.update(rref,rpatch);
        if(eref)tx.update(eref,{status:'void',voidedAt:now,voidedBy:a.u,voidReason:why});
        let receipts=null;
        if(L.src!=='legacy'&&_phIsObj(L.sizes)){
          receipts=(Array.isArray(po.packingReceipts)?po.packingReceipts:[]).concat(_phQcwMirror(lotId,L.sizes,-1,ctx));
          tx.update(pref,{packingReceipts:receipts});
        }
        tx.set(doc(db,'pos',poId,'history',h.id),h.data);
        out={lot:Object.assign({},L,lpatch),recon:Object.assign({},r,rpatch),receipts:receipts,historyId:h.id};
      });
      _phPatchLocal('recon',poId,out.recon);
      _phQcwPatchLots([{id:lotId,data:out.lot}]);
      if(out.receipts)_phQcwPatchPo(poId,{packingReceipts:out.receipts});
      if(typeof phHistoryForget==='function')phHistoryForget(poId);
      _phLog('QC lot voided',poId+' - lot #'+out.lot.seq+' ('+lotId+'), '+out.lot.total+' pcs');
      return{ok:true,id:poId,lotId:lotId,rev:out.recon.rev,lot:out.lot,recon:out.recon,historyId:out.historyId};
    });
  }catch(e){return _phFromError(e);}
}

/* Close a PO's reconciliation. opts {expectedRev (required), reason, cause, now, actor, rand}.
   phase 'ready' (exact / within 2 % / over inside the allowance): QC Ops or a manager; the reason is optional.
   phase 'receiving' or 'short' (CHANGE FROM THE PLAN, owner decision 15 Oct 2026): a MANAGER only, with a reason of at least 5
   characters and a cause (PHQC_CLOSE_CAUSES); an overrides row, a qc_closed_short history row and bell rows to the other managers.
   'awaiting_qc' (nothing received yet) is refused for everyone. The PO must be at stitching or later (or completed). */
async function phQcClose(poId,opts){
  const o=opts||{},a=_phActor(o);
  const no=_phQcwNeedOps(a.u);if(no)return no;
  {const cr=typeof qcv1ClockReady==='function'?qcv1ClockReady(a.u):null;if(cr)await cr;}   // QC flow v1 (switch on): the server-synced clock is read before the time of this save is taken
  if(!PH_PO_ID_RE.test(String(poId)))return _phFail('invalid','Not a PO id: '+poId);
  const er=_phQcwRev(o.expectedRev);
  if(er===null||er<1)return _phFail('invalid','The reconciliation revision you are looking at is needed to close it. Reload and retry.');
  if(_phOffline())return _phFail('offline','No connection. Closing a PO is a transaction, which cannot be queued - nothing was changed.');
  try{
    return await _phSilent(false,async function(){
      const now=_phQcwNowOf(o,a.u),ctx={u:a.u,name:a.name,now:now,rand:o.rand};
      const lr=await _phQcwLotsFresh(poId);
      if(!lr.ok)return _phFail('unread',lr.error);
      // R1: the PO's bundles, read BEFORE the transaction (a transaction cannot query). A failed read does NOT stop the close; it
      // only means the classic Final QC fields are not written.
      const mp0=_phQcwMemPo(poId);
      const br=mp0&&mp0.flow===2?{ok:true,rows:[]}:await _phQcwBundlesFresh(poId);   // a new-style PO's close asks nothing of its bundles
      const pref=doc(db,'pos',poId),rref=doc(db,'po_qc_recon',poId);
      let out=null;
      await runTransaction(db,async function(tx){
        out=null;
        const ps=await tx.get(pref);
        if(!ps||!ps.exists())throw _phRefuse('missing','PO '+poId+' does not exist.');
        const po=Object.assign({},ps.data()||{},{id:poId});
        const r=_phQcwRecon(await tx.get(rref));
        if(!r)throw _phRefuse('missing','PO '+poId+' has no QC reconciliation: nothing has been received or locked.');
        if(r.status==='closed')throw _phRefuse('refused','The QC reconciliation of '+poId+' is already closed.');
        if(!_phQcwOpenStatus(r))throw _phRefuse('refused','The QC reconciliation of '+poId+' is '+r.status+'.');
        if(r.rev!==er)throw _phRefuse('stale','The QC reconciliation of '+poId+' was changed by someone else (revision '+r.rev+'). Reload it.',{rev:r.rev});
        const lc=_phQcwLotsCheck(lr.rows,r);if(lc)throw _phRefuse('stale',lc);
        if(!_phQcwStageOk(po))throw _phRefuse('refused','PO '+poId+' is at '+phStageOf(po)+'; a PO is closed at QC from stitching on.');
        // pieces still at a vendor stop the close, pieces lost there are not expected: judged on the passes as the server has them in this transaction
        let lost=0,lostWhy='',drop=[];
        if(po.flow===2){
          const l=await vgpTxPasses(tx,poId,po),away=vgpQcWhy(po,l,null);if(away)throw _phRefuse('at_vendor',away);
          // an outside job without a gate pass: only a manager closes the PO, and says why that job is dropped (o.drop = the jobs that person saw)
          drop=vgpUndone(po,l);const seen=Array.isArray(o.drop)?o.drop:[];
          if(drop.length&&!(phCanManage(a.u)&&drop.every(function(j){return seen.indexOf(j.kind)>-1;})))throw _phRefuse('job_undone',vgpUndoneWhy(po,l)+' If it is not needed, Afnan, Ammar or Mustafa can close the PO with a reason.');
          lost=vgpOutside(po,l).lost;lostWhy=vgpLostText(po,l);
        }
        const rc=phQcReconcile(po,r,lr.rows,{lost:lost});
        if(!rc.ok)throw _phRefuse('refused','The reconciliation of '+poId+' cannot be judged: '+rc.why+'.');
        let action,closeWho=null;const v1=typeof qcv1CloseOn==='function'&&qcv1CloseOn(po,r,a.u)&&(rc.phase==='ready'||rc.phase==='short'||rc.phase==='receiving');
        if(v1){const d=qcv1CloseDecide(po,rc,a.u,o,lostWhy);if(d.error)throw _phRefuse(d.code,d.error);action=d.action;const sgc=qcv1Who(a.u,o.pin,now);if(sgc.error)throw _phRefuse('pin',sgc.error);closeWho=sgc.employeeId?sgc:null;}   // QC flow v1: qcfCloseAuthority decides; a manager's own login need not bring a PIN stamp, one that is brought is kept
        else if(rc.lossClose){   // everything that can come is in, but the rules count the lost pieces as missing
          action='close_short';
          if(!phCanManage(a.u))throw _phRefuse('forbidden',lostWhy+'. The rest is in. Afnan, Ammar or Mustafa closes this PO.');
        }else if(rc.phase==='ready'){action='close';}
        else if(rc.phase==='receiving'||rc.phase==='short'){
          action='close_short';
          if(!phCanManage(a.u))throw _phRefuse('forbidden',rc.phase==='short'?'PO '+poId+' is outside the tolerance, short or over (2 % of the total, none under 40 units on a new-style PO; 2 % per size on an older one). Only a manager (Afnan, Ammar or Mustafa) can close it, with a reason.':'PO '+poId+' has not received its cut yet. Only a manager (Afnan, Ammar or Mustafa) can close it now, with a reason.');
        }else if(rc.phase==='awaiting_qc')throw _phRefuse('refused','Nothing has been received at QC on '+poId+' yet, so it cannot be closed.');
        else throw _phRefuse('refused','PO '+poId+' cannot be closed now ('+rc.phase+').');
        const reason=_phStr(o.reason,500)||(rc.lossClose?lostWhy:''),cause=o.cause||(rc.lossClose?'other':'');
        const without=vgpNames(drop);
        if(without&&reason.length<PHQC_REASON_MIN)throw _phRefuse('invalid','Write why '+without+' is not done, '+PHQC_REASON_MIN+' characters or more.');
        if(action==='close_short'){
          if(reason.length<PHQC_REASON_MIN)throw _phRefuse('invalid','A reason of at least '+PHQC_REASON_MIN+' characters is needed to close a PO outside the tolerance.');
          if(PHQC_CLOSE_CAUSES.indexOf(cause)<0)throw _phRefuse('invalid','Choose a cause: '+PHQC_CLOSE_CAUSES.join(', ')+'.');
          if((Array.isArray(r.overrides)?r.overrides.length:0)>=PHQC_OVERRIDES_MAX)throw _phRefuse('refused','This reconciliation has '+PHQC_OVERRIDES_MAX+' overrides already; no more can be recorded.');
        }
        const mv=v1&&phQcMoveWho(r.status,'closed',action)?null:phQcMoveProblem(r.status,'closed',action,a.u);   // v1: the authority above already decided who
        if(mv)throw _phRefuse('forbidden',mv);
        // R1: may the classic Final QC fields be written? Judged on the PO as read in THIS transaction; when the answer is yes, every
        // bundle is read again here (reads before writes) and judged again, so a bundle changed since the read is seen.
        let cls=phQcClassicDecision(po,br);
        if(cls.write&&!cls.flow2){
          const fresh=[];let gone=false;
          for(const row of br.rows){const bs=await tx.get(doc(db,'bundles',row._id));if(!bs||!bs.exists()){gone=true;break;}const bd=bs.data()||{};if(bd.poId!==poId){gone=true;break;}fresh.push(bd);}
          cls=gone?{write:false,why:'bundles changed while saving',failed:0}:phQcClassicDecision(po,{ok:true,rows:fresh});
        }
        const snap=phQcVerdictSnap(rc);
        {const vp=phQcCloseVerdictProblem(rc,snap,action,lr.rows);if(vp)throw _phRefuse('refused',vp);}
        if(without)Object.assign(snap,{dropped:drop.map(function(j){return{kind:j.kind,label:j.label,vendor:j.vendor};}),dropReason:reason});   // kept with the close
        const patch={status:'closed',closedAt:now,closedBy:a.u,closedByName:_phStr(a.name||a.u,60),closeVerdict:snap,rev:r.rev+1,updatedAt:now,updatedBy:a.u,updatedByName:_phStr(a.name||a.u,60)};
        if(action==='close_short')patch.overrides=(Array.isArray(r.overrides)?r.overrides:[]).concat([phQcBuildOverride('close_short',reason,ctx,{cause:cause})]);
        const pp=phQcClosePosPatch(po,rc,ctx,cls);
        if(without&&pp['stages.qc.notes'])pp['stages.qc.notes']+='; closed without '+without+': '+reason;
        const classic={written:cls.write===true&&'currentStage' in pp,why:cls.why};
        const h=phBuildHistoryRow({type:action==='close'||(v1&&!phCanManage(a.u))?'qc_closed':'qc_closed_short',from:r.status,to:'closed',reason:reason,
          data:Object.assign({state:snap.state,phase:snap.phase,cut:snap.total.cut,recv:snap.total.recv,diff:snap.total.diff,override:action==='close_short',cause:action==='close_short'?cause:'',dropped:without,
            classicWritten:classic.written,classicWhy:_phStr(classic.why,120)},closeWho?{employeeId:closeWho.employeeId,person:closeWho.byName}:{})},ctx);
        if(h.error)throw _phRefuse('invalid',h.error);
        const bells=v1?qcv1BellRows(poId,snap,action,cause,reason,ctx,po.qcStage):action==='close_short'?phQcBellRows('close',poId,'Closed outside 2 %: '+poId,(a.name||a.u)+' closed '+poId+' at QC with '+snap.total.recv+' of '+snap.total.cut+' received ('+snap.phase+', '+cause+'). Reason: '+reason,ctx)
          :without?phQcBellRows('close',poId,'Closed without '+without+': '+poId,(a.name||a.u)+' closed '+poId+' at QC with '+snap.total.recv+' of '+snap.total.cut+' received. Reason: '+reason,ctx):[];
        tx.update(rref,patch);
        tx.update(pref,pp);
        tx.set(doc(db,'pos',poId,'history',h.id),h.data);
        bells.forEach(function(b){tx.set(doc(db,'hrm_notifications',b.id),b.data);});
        out={recon:Object.assign({},r,patch),posPatch:pp,historyId:h.id,action:action,bells:bells.map(function(b){return b.data.forUser;}),phase:rc.phase,verdict:snap,classic:classic};
      });
      _phPatchLocal('recon',poId,out.recon);
      _phQcwPatchPo(poId,out.posPatch);
      if(typeof phHistoryForget==='function')phHistoryForget(poId);
      _phLog(out.action==='close'?'QC PO closed':'QC PO closed with shortfall',poId+' - '+out.verdict.total.recv+' of '+out.verdict.total.cut+' received; Final QC '+(out.classic.written?'marked complete':'not marked complete'));
      return{ok:true,id:poId,rev:out.recon.rev,action:out.action,phase:out.phase,verdict:out.verdict,recon:out.recon,posPatch:out.posPatch,classic:out.classic,told:out.bells,historyId:out.historyId};
    });
  }catch(e){return _phFromError(e);}
}

/* QC cannot close a PO that is short or over, so it asks the three managers. The live rules refuse a bell row (hrm_notifications) from the QC logins, so the question is kept on the PO itself:
   po.qcAsk {at,by,byName,recv,want,readBy}, and the managers' bell is drawn from it (phQcAskBells, used by js/hrm.js). It holds for the count it was asked about: after another receipt it is
   gone, and it can be asked again. One transaction, so two people cannot ask twice. n: {recv,want} as on the screen. */
const _phQcwAskRecv=function(po){return(Array.isArray(po.packingReceipts)?po.packingReceipts:[]).reduce(function(a,e){return a+(e&&Number(e.qty)||0);},0);};
function phQcAsked(po){const q=po&&po.flow===2&&po.currentStage!=='completed'&&po.poStatus!=='cancelled'?po.qcAsk:null;return _phIsObj(q)&&q.recv===_phQcwAskRecv(po)&&!(po.qcReopenedAt>q.at)?q:null;}
async function phQcAsk(poId,n,opts){
  const o=opts||{},a=_phActor(o),no=_phQcwNeedOps(a.u);if(no)return no;
  {const cr=typeof qcv1ClockReady==='function'?qcv1ClockReady(a.u):null;if(cr)await cr;}   // QC flow v1 (switch on): the server-synced clock is read before the time of this save is taken
  if(!PH_PO_ID_RE.test(String(poId)))return _phFail('invalid','Not a PO id: '+poId);
  if(_phOffline())return _phFail('offline','No connection. Nobody was asked.');
  if(typeof qcv1AskPin==='function'){const pe=qcv1AskPin(a.u,o.pin,_phQcwNowOf(o,a.u));if(pe)return _phFail('pin',pe);}   // QC flow v1: a checker brings a PIN stamp
  try{
    return await _phSilent(false,async function(){
      const pref=doc(db,'pos',poId);let q=null,already=false;
      await runTransaction(db,async function(tx){
        const ps=await tx.get(pref),po=ps&&ps.exists()?ps.data():null;
        if(!po||po.flow!==2)throw _phRefuse('missing','PO '+poId+' does not exist.');
        if(po.currentStage==='completed')throw _phRefuse('refused','PO '+poId+' is closed already.');
        const old=phQcAsked(po);already=!!old;if(old){q=old;return;}
        if(_phQcwAskRecv(po)!==n.recv)throw _phRefuse('stale','Somebody received more pieces of '+poId+'. Look at the count again.');
        q={at:_phQcwNowOf(o,a.u),by:a.u,byName:_phStr(a.name||a.u,60),recv:n.recv,want:n.want,readBy:[]};
        {const aw=typeof qcv1AskWho==='function'?qcv1AskWho(a.u,o.pin,_phQcwNowOf(o,a.u)):null;if(aw){q.byName=_phStr(aw.byName,60);q.employeeId=aw.employeeId;}}   // QC flow v1: the person who asked
        tx.update(pref,{qcAsk:q});
      });
      _phQcwPatchPo(poId,{qcAsk:q});
      if(!already)_phLog('QC asked to close',poId+' - '+q.recv+' of '+q.want);
      return{ok:true,already:already,ask:q};
    });
  }catch(e){return _phFromError(e);}
}
// The bell of a manager: one notice for every open question he did not dismiss. The shape is that of an hrm_notifications row.
function phQcAskBells(pos,u){
  return _phQcwAskBelled().indexOf(u)<0?[]:(pos||[]).filter(function(p){const q=phQcAsked(p);return q&&(q.readBy||[]).indexOf(u)<0;}).map(function(p){
    const q=p.qcAsk,id=p.id||p.fbKey,d=q.want-q.recv;
    return{_id:'qcask:'+id,type:'po_qc_ask',title:id+': QC asks you to close it',message:q.byName+' received '+q.recv+' of '+q.want+' pieces of '+(p.name||p.code||id)+', '+Math.abs(d)+(d>0?' short':' over')+'. Close it with a reason, or tell QC what to do.',
      forUser:u,createdAt:q.at,readBy:[],priority:'high',actionUrl:'qc-dept:'+id};
  });
}
async function phQcAskRead(poId){
  const u=_phActor({}).u,pref=doc(db,'pos',poId);let q=null;
  await runTransaction(db,async function(tx){const s=await tx.get(pref);q=s&&s.exists()&&s.data().qcAsk||null;if(q&&(q.readBy||[]).indexOf(u)<0){q=Object.assign({},q,{readBy:(q.readBy||[]).concat(u)});tx.update(pref,{qcAsk:q});}});
  if(q)_phQcwPatchPo(poId,{qcAsk:q});
}

/* An OWNER replaces the cut snapshot from the PO's recorded cut (a hand correction happened after the lock). Allowed ONLY when the
   PO's cut differs from the lock; nobody types a new cut here. reason >= 5 characters. opts {expectedRev (required), reason, now,
   actor}. One transaction: the reconciliation (cutLock + an overrides row with before/after), a history row qc_cut_relocked and bell
   rows to the other managers. */
async function phQcRelock(poId,opts){
  const o=opts||{},a=_phActor(o);
  if(!phIsOwner(a.u))return _phFail('forbidden','Only an owner (Afnan or Ammar) can replace the cut snapshot.');
  if(!PH_PO_ID_RE.test(String(poId)))return _phFail('invalid','Not a PO id: '+poId);
  const er=_phQcwRev(o.expectedRev);
  if(er===null||er<1)return _phFail('invalid','The reconciliation revision you are looking at is needed. Reload and retry.');
  const reason=_phStr(o.reason,500);
  if(reason.length<PHQC_REASON_MIN)return _phFail('invalid','A reason of at least '+PHQC_REASON_MIN+' characters is needed to replace the cut snapshot.');
  if(_phOffline())return _phFail('offline','No connection. Replacing the cut snapshot is a transaction, which cannot be queued - nothing was changed.');
  try{
    return await _phSilent(false,async function(){
      const now=_phQcwNowOf(o,a.u),ctx={u:a.u,name:a.name,now:now,rand:o.rand};
      const pref=doc(db,'pos',poId),rref=doc(db,'po_qc_recon',poId);
      let out=null;
      await runTransaction(db,async function(tx){
        out=null;
        const ps=await tx.get(pref);
        if(!ps||!ps.exists())throw _phRefuse('missing','PO '+poId+' does not exist.');
        const po=ps.data()||{};
        const r=_phQcwRecon(await tx.get(rref));
        if(!r)throw _phRefuse('missing','PO '+poId+' has no QC reconciliation, so there is no cut snapshot to replace.');
        if(!_phQcwOpenStatus(r))throw _phRefuse('refused','The QC reconciliation of '+poId+' is '+r.status+'. '+(r.status==='closed'?'Reopen it first.':''));
        if(r.rev!==er)throw _phRefuse('stale','The QC reconciliation of '+poId+' was changed by someone else (revision '+r.rev+'). Reload it.',{rev:r.rev});
        const mv=phQcMoveProblem(r.status,r.status,'relock',a.u);if(mv)throw _phRefuse('forbidden',mv);
        const exp=phQcExpected(po,r,{model:_phQcwModel(po)});
        if(!exp.ok)throw _phRefuse('refused','The cut snapshot of '+poId+' cannot be read: '+exp.why+'.');
        if(!exp.drift)throw _phRefuse('refused','The PO\'s cut is the same as the locked snapshot; there is nothing to replace.');
        const lk=phQcBuildLock(po,ctx,'relock');
        if(lk.error)throw _phRefuse('refused',lk.error);
        if((Array.isArray(r.overrides)?r.overrides.length:0)>=PHQC_OVERRIDES_MAX)throw _phRefuse('refused','This reconciliation has '+PHQC_OVERRIDES_MAX+' overrides already; no more can be recorded.');
        const before=r.cutLock&&_phIsObj(r.cutLock.sizes)?r.cutLock.sizes:{};
        const patch={cutLock:lk.lock,overrides:(Array.isArray(r.overrides)?r.overrides:[]).concat([phQcBuildOverride('relock',reason,ctx,{before:before,after:lk.lock.sizes})]),
          rev:r.rev+1,updatedAt:now,updatedBy:a.u,updatedByName:_phStr(a.name||a.u,60)};
        const h=phBuildHistoryRow({type:'qc_cut_relocked',from:r.status,to:r.status,reason:reason,data:{before:before,after:lk.lock.sizes}},ctx);
        if(h.error)throw _phRefuse('invalid',h.error);
        const changed=exp.drift.sizes.map(function(d){return d.size+' '+d.lock+' -> '+d.live;}).join(', ');
        const bells=phQcBellRows('relock',poId,'Cut snapshot replaced: '+poId,(a.name||a.u)+' replaced the locked cut of '+poId+' ('+changed+'). Reason: '+reason,ctx);
        tx.update(rref,patch);
        tx.set(doc(db,'pos',poId,'history',h.id),h.data);
        bells.forEach(function(b){tx.set(doc(db,'hrm_notifications',b.id),b.data);});
        out={recon:Object.assign({},r,patch),historyId:h.id,bells:bells.map(function(b){return b.data.forUser;}),drift:exp.drift};
      });
      _phPatchLocal('recon',poId,out.recon);
      if(typeof phHistoryForget==='function')phHistoryForget(poId);
      _phLog('QC cut relocked',poId+' - '+out.drift.sizes.length+' size'+(out.drift.sizes.length===1?'':'s')+' changed');
      return{ok:true,id:poId,rev:out.recon.rev,recon:out.recon,drift:out.drift,told:out.bells,historyId:out.historyId};
    });
  }catch(e){return _phFromError(e);}
}

/* An OWNER reopens a closed reconciliation (status reopened). The pos document is NOT touched: a PO the close marked completed
   stays completed until it is closed again. reason >= 5 characters. opts {expectedRev (required), reason, now, actor}. */
async function phQcReopen(poId,opts){
  const o=opts||{},a=_phActor(o);
  if(!phIsOwner(a.u))return _phFail('forbidden','Only an owner (Afnan or Ammar) can reopen a closed QC reconciliation.');
  if(!PH_PO_ID_RE.test(String(poId)))return _phFail('invalid','Not a PO id: '+poId);
  const er=_phQcwRev(o.expectedRev);
  if(er===null||er<1)return _phFail('invalid','The reconciliation revision you are looking at is needed. Reload and retry.');
  const reason=_phStr(o.reason,500);
  if(reason.length<PHQC_REASON_MIN)return _phFail('invalid','A reason of at least '+PHQC_REASON_MIN+' characters is needed to reopen a reconciliation.');
  if(_phOffline())return _phFail('offline','No connection. Reopening is a transaction, which cannot be queued - nothing was changed.');
  try{
    return await _phSilent(false,async function(){
      const now=_phQcwNowOf(o,a.u),ctx={u:a.u,name:a.name,now:now,rand:o.rand};
      const pref=doc(db,'pos',poId),rref=doc(db,'po_qc_recon',poId);
      let out=null;
      await runTransaction(db,async function(tx){
        out=null;
        const ps=await tx.get(pref);
        if(!ps||!ps.exists())throw _phRefuse('missing','PO '+poId+' does not exist.');
        const po=ps.data()||{};
        const r=_phQcwRecon(await tx.get(rref));
        if(!r)throw _phRefuse('missing','PO '+poId+' has no QC reconciliation.');
        if(r.status!=='closed')throw _phRefuse('refused','The QC reconciliation of '+poId+' is '+r.status+', not closed.');
        if(r.rev!==er)throw _phRefuse('stale','The QC reconciliation of '+poId+' was changed by someone else (revision '+r.rev+'). Reload it.',{rev:r.rev});
        const mv=phQcMoveProblem('closed','reopened','reopen',a.u);if(mv)throw _phRefuse('forbidden',mv);
        if((Array.isArray(r.overrides)?r.overrides.length:0)>=PHQC_OVERRIDES_MAX)throw _phRefuse('refused','This reconciliation has '+PHQC_OVERRIDES_MAX+' overrides already; no more can be recorded.');
        const patch={status:'reopened',overrides:(Array.isArray(r.overrides)?r.overrides:[]).concat([phQcBuildOverride('reopen',reason,ctx)]),
          rev:r.rev+1,updatedAt:now,updatedBy:a.u,updatedByName:_phStr(a.name||a.u,60)};
        const h=phBuildHistoryRow({type:'qc_reopened',from:'closed',to:'reopened',reason:reason},ctx);
        if(h.error)throw _phRefuse('invalid',h.error);
        tx.update(rref,patch);
        // QC Department Phase 1: reopening a NEW-STYLE PO that the close completed returns it to QC (a legacy PO's pos document is not touched).
        let pp=null;
        if(po.flow===2&&po.currentStage==='completed'){pp={currentStage:'qc','stages.qc.done':false,qcReopenedAt:now,qcReopenedBy:a.u};tx.update(pref,pp);}
        tx.set(doc(db,'pos',poId,'history',h.id),h.data);
        out={recon:Object.assign({},r,patch),historyId:h.id,posPatch:pp};
      });
      _phPatchLocal('recon',poId,out.recon);
      if(out.posPatch)_phQcwPatchPo(poId,{currentStage:'qc',qcReopenedAt:now,qcReopenedBy:a.u});
      if(typeof phHistoryForget==='function')phHistoryForget(poId);
      _phLog('QC PO reopened',poId+' - reconciliation revision '+out.recon.rev);
      return{ok:true,id:poId,rev:out.recon.rev,recon:out.recon,historyId:out.historyId,posPatch:out.posPatch};
    });
  }catch(e){return _phFromError(e);}
}

/* QC Department Phase 1 (16 Dec 2026): "Start receiving" on a NEW-STYLE (flow:2) PO. Stamps pos.qcStartedAt / qcStartedBy ONCE: a second
   call (or a double press, or the first lot having stamped it already) writes nothing and answers {ok:true, already:true}. A PO that is
   still at currentStage 'bundling' (made live before make-live sent it straight to QC) is moved to 'qc' by the same write. QC Ops
   (Faizan) and the managers; never Arfat or Kashif. One transaction: pos + a pos/{id}/history row qc_receiving_started (a row type the
   rules let the QC floor write). opts {now, actor, rand, pin}. Refused: a legacy PO (no flow key), a PO that is not live, a completed one. QC flow v1 (switch on): opts.pin = the PIN stamp of the person (qcv1GetPin), the history row then names the person (byName, data.employeeId); a station or checker login without a fitting stamp is refused (code pin) and nothing is written. */
async function phQcStartReceiving(poId,opts){
  const o=opts||{},a=_phActor(o);
  const no=_phQcwNeedOps(a.u);if(no)return no;
  {const cr=typeof qcv1ClockReady==='function'?qcv1ClockReady(a.u):null;if(cr)await cr;}   // QC flow v1 (switch on): the server-synced clock is read before the time of this save is taken
  if(!PH_PO_ID_RE.test(String(poId)))return _phFail('invalid','Not a PO id: '+poId);
  if(_phOffline())return _phFail('offline','No connection. Starting QC receiving is a transaction, which cannot be queued - nothing was saved.');
  try{
    return await _phSilent(false,async function(){
      const now=_phQcwNowOf(o,a.u),ctx={u:a.u,name:a.name,now:now,rand:o.rand};
      const pref=doc(db,'pos',poId);
      let out=null;
      await runTransaction(db,async function(tx){
        out=null;
        const ps=await tx.get(pref);
        if(!ps||!ps.exists())throw _phRefuse('missing','PO '+poId+' does not exist.');
        const po=ps.data()||{};
        if(po.flow!==2)throw _phRefuse('refused','PO '+poId+' is not a new-style PO; its QC is not started here.');
        const st=phStageOf(po);
        if(st==='completed')throw _phRefuse('refused','PO '+poId+' has completed QC already. An owner can reopen it.');
        if(st!=='qc')throw _phRefuse('refused','PO '+poId+' is '+st+', not live yet, so QC cannot start receiving it.');
        if(typeof po.qcStartedAt==='number'){out={already:true,qcStartedAt:po.qcStartedAt,qcStartedBy:po.qcStartedBy||''};return;}
        // QC flow v1 (switch off or an older PO = null, nothing changes): starting is stamped with the person who did it, like every other QC save (review 7, C4)
        const sg=typeof qcv1StampFor==='function'?qcv1StampFor(po,a.u,o.pin,now):null;
        if(sg){if(sg.error)throw _phRefuse('pin',sg.error);if(sg.byName)ctx.name=sg.byName;}
        const patch={qcStartedAt:now,qcStartedBy:a.u};
        if(po.currentStage==='bundling')patch.currentStage='qc';
        const hd={healedStage:po.currentStage==='bundling'};
        if(sg&&sg.employeeId){hd.employeeId=sg.employeeId;hd.person=sg.byName;}
        const h=phBuildHistoryRow({type:'qc_receiving_started',from:'live',to:'qc',reason:'',data:hd},ctx);
        if(h.error)throw _phRefuse('invalid',h.error);
        tx.update(pref,patch);
        tx.set(doc(db,'pos',poId,'history',h.id),h.data);
        out={already:false,patch:patch,historyId:h.id};
      });
      if(out.already)return{ok:true,id:poId,already:true,qcStartedAt:out.qcStartedAt,qcStartedBy:out.qcStartedBy};
      _phQcwPatchPo(poId,out.patch);
      if(typeof phHistoryForget==='function')phHistoryForget(poId);
      _phLog('QC receiving started',poId);
      return{ok:true,id:poId,already:false,posPatch:out.patch,historyId:out.historyId};
    });
  }catch(e){return _phFromError(e);}
}
