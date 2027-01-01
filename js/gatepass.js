/* Groovy Operations — gatepass.js
   Plain global JS (NO modules). Loaded via <script src>. Firebase globals
   (db, auth, rtdb, setDoc, doc, collection, query, ...) are provided on
   window by the bootstrap module in index.html before __bootApp() runs.
   Code is byte-identical to the original single-file index.html. */

// ════════════════════════════════════════════════════════════════════════
//  Gate Pass v2 — a pass is defined by WHAT leaves (type) × WHY (reason).
//  Everything here is ADDITIVE: legacy passes (gpType 'garments'/'fabric',
//  no gpReason) keep rendering + reconciling exactly as before. New optional
//  fields: gpReason, expectReturn, expectedBack, sourceVendor, assetItems[],
//  sale{}, returnedQty, returnStatus, closedAt.
// ════════════════════════════════════════════════════════════════════════
const GP_TYPE_OPTS=[['garments','Garments — by units (pcs)'],['fabric_kg','Fabric — by weight (kg)'],['fabric_m','Fabric — by length (meters)'],['item','Item / asset']];
const GP_REASON_OPTS={
  garments:[['process','For process — expect return'],['sale','Sale'],['other','Other / permanent out']],
  fabric_kg:[['process','For process (wash / dye) — expect return'],['return_vendor','Return to vendor'],['sale','Sale — walk-in'],['other','Other']],
  item:[['process','Sent out (repair) — expect return'],['other','Permanent out']]
};
const GP_REASON_LABEL={process:'For process',return_vendor:'Return to vendor',sale:'Sale',other:'Other'};
// "Will this come back?" is the FIRST, required choice on the Outward form (Phase 1,
// Dec 2026). The reason chips depend on it: a sale never comes back, a process always
// does, the rest are the person's choice. expectReturn is SET from this choice, never
// inferred from the reason (GP-300: reason "Other", purpose DYING, never returnable).
const GP_WILL_OPTS=[['yes','Will come back'],['no','Will not come back']];
const GP_REASON_BY_WILL={
  garments:{yes:[['process','For process (wash / dye / stitch / print)'],['other','Other, will come back']],no:[['sale','Sale'],['other','Other, will not come back']]},
  fabric:{yes:[['process','For process (wash / dye)'],['other','Other, will come back']],no:[['return_vendor','Return to vendor'],['sale','Sale, walk-in'],['other','Other, will not come back']]},
  item:{yes:[['process','Sent out (repair)'],['other','Other, will come back']],no:[['other','Permanent out']]}
};
// The people who may CLOSE SHORT, REOPEN, EDIT and turn return tracking ON for a
// pass (owner decision, Dec 2026): by USERNAME, never role-wide (Arfat shares
// Mustafa's manager role and gets none of it). Creating a pass needs no list.
// App-side only: firestore.rules does not enforce it yet.
const GP_MANAGE_USERS=['afnan','ammar','mustafa','abbas'];
function _gpCanManage(){
  try{const u=(typeof session!=='undefined'&&session&&session.u)?String(session.u).trim().toLowerCase():'';return !!u&&GP_MANAGE_USERS.indexOf(u)>=0;}catch(e){return false;}
}
const GP_RET_TOL={kg:0.02,pcs:0.01,qty:0};   // ±2% wash/dye · ±1% garments · exact items
let _gpType='garments',_gpReason='',_gpWillBack='',_gpItemIdx=0,_gpRetSelGp=null,_gpRetFind='';
let _gpOutMax=50,_gpRetMax=50;   // Stage 5: the Returns tab draws 50 cards / history rows, then "Show more"
// The LOCAL calendar day (YYYY-MM-DD) — the same convention as _fabRegDayStr
// (js/fabric.js) and _tbDay (js/theboard.js). NEVER use
// toISOString().split('T')[0] for a day this file writes: it is UTC, and in
// PKT (UTC+5) it names the PREVIOUS day between midnight and 5am. Accepts a
// Date, a millisecond timestamp, or nothing (= today). Returns '' for junk.
function _gpDayStr(d){
  const t=(d instanceof Date)?d:(d==null||d===''?new Date():new Date(d));
  if(isNaN(t.getTime()))return'';
  // Stage 5: the PKT day (js/gp-load.js), not the device's. The fallback below is the old
  // local-day code, kept only for a build without that file.
  if(typeof gplDayOfMs==='function')return gplDayOfMs(t.getTime());
  const p=n=>String(n).padStart(2,'0');
  return t.getFullYear()+'-'+p(t.getMonth()+1)+'-'+p(t.getDate());
}
function _gpTypeKind(t){return (t==='fabric_kg'||t==='fabric_m')?'fabric':(t==='item'?'item':'garments');}
// ── Unit spelling (read-only) ──────────────────────────────────────────────
// Metres are stored as 'm' (receipts, stock buckets, and an issue taken from
// one) and 'meters' (outward passes) — 'meter/metre/metres' can turn up by hand.
// The ONE reader is _fabUnitNorm (js/fabric.js, which loads after this file, so
// it is called at runtime); the inline copy only runs if that file is missing.
// 'm' = metres, 'kg' = kilos. It is for READING — labels, totals — and nothing
// stored is ever rewritten to match.
function _gpUnitNorm(u){
  if(typeof _fabUnitNorm==='function')return _fabUnitNorm(u);
  const v=String(u==null?'':u).trim().toLowerCase();
  if(!v||v==='kg'||v==='kgs')return'kg';
  if(v==='m'||v==='meter'||v==='meters'||v==='metre'||v==='metres')return'm';
  return v;
}
// ── Gate pass numbers ──────────────────────────────────────────────────────
// 'GP-012' <-> 12. The number is minted INSIDE the transaction that creates the
// pass (mintNextIdInTx, js/shared.js), floored at the highest number already on
// file, so a refused or failed pass spends nothing and a counter that lags
// behind can never aim at a pass that exists.
function _gpIdFor(n){return'GP-'+String(n).padStart(3,'0');}
function _gpNumberOf(id){const m=/^GP-0*(\d+)$/i.exec(String(id==null?'':id).trim());return m?parseInt(m[1],10):null;}
function _gpNumberFloor(){
  let max=0;
  (typeof allPasses!=='undefined'&&Array.isArray(allPasses)?allPasses:[]).forEach(p=>{const n=_gpNumberOf(p&&p.id);if(n&&n>max)max=n;});
  return max;
}
// The floor to mint above: the highest loaded pass. With NO list loaded, read the
// ids from the server once; if that cannot be trusted either (cache-only), refuse
// and say to reload — the same rule as _poFloorNow (js/pos.js).
async function _gpFloorNow(){
  const loaded=typeof allPasses!=='undefined'&&Array.isArray(allPasses)?allPasses:[];
  if(loaded.length)return _gpNumberFloor();
  let snap=null;
  try{snap=await getDocs(collection(db,'gatepasses'));}catch(e){snap=null;}
  if(!snap||(snap.metadata&&snap.metadata.fromCache===true)){
    throw new Error('The gate pass list did not load, so the next gate pass number cannot be checked. Reload the page first. Nothing was saved.');
  }
  let max=0;
  (snap.docs||[]).forEach(d=>{[d.id,(d.data()||{}).id].forEach(v=>{const n=_gpNumberOf(v);if(n&&n>max)max=n;});});
  return max;
}
// ── Return numbers ──────────────────────────────────────────────────────────
// 'RET-012' <-> 12. (A fabric roll re-added from a return is coded
// 'RET-<GP id>-R<n>' — that is a roll code, not a return id, and does not match.)
function _gpRetIdFor(n){return'RET-'+String(n).padStart(3,'0');}
function _gpRetNumberOf(id){const m=/^RET-0*(\d+)$/i.exec(String(id==null?'':id).trim());return m?parseInt(m[1],10):null;}
async function _gpRetFloorNow(){
  const loaded=(typeof allReturns!=='undefined'&&Array.isArray(allReturns)?allReturns:[]).map(r=>r&&r.id).filter(Boolean);
  return numberFloorNow({collection:'returns',loaded,numberOf:_gpRetNumberOf,what:'return'});
}
// The unit a PERSON reads: goods can be counted in kg or metres (qtyUnit). _gpRetUnitKey below stays the
// stored key of a return and picks the tolerance; it is never shown. Letters, digits and simple signs only.
function _gpUnitLabel(p){
  const u=p.gpType==='fabric'?(_gpUnitNorm(p.fabricUnit)||'kg'):(p.gpType==='item'?'units':(p.qtyUnit||'pcs'));
  return String(u).replace(/[<>&"'`]/g,'').slice(0,20);
}
// The unit of a saved return: its pass knows; without the pass, what the return itself says.
function _gpRetUnitLabel(r){
  const p=(typeof allPasses!=='undefined'&&Array.isArray(allPasses)?allPasses:[]).find(x=>x&&x.id===r.gpNum);
  return _gpUnitLabel(p||(r.unit==='qty'?{gpType:'item'}:{qtyUnit:r.unit}));
}
// Pieces come back whole; kg, metres and the units of item passes may be a fraction.
const _gpWhole=p=>_gpUnitLabel(p)==='pcs';
const GP_WHOLE_MSG='Pieces must be a whole number, like 12. Nothing was saved.';
function _gpRetUnitKey(p){return p.gpType==='fabric'?'kg':(p.gpType==='item'?'qty':'pcs');}
function _gpSentQtyForPass(p){
  if(p.gpType==='fabric')return parseFloat(p.fabricQty)||0;
  if(p.gpType==='item')return (p.assetItems||[]).filter(i=>i.returnable).reduce((s,i)=>s+(parseFloat(i.qty)||0),0);
  return parseFloat(p.totalUnits)||0;
}
// Pieces of a PO at an outside vendor (a pass with a PO, js/vendor-pass.js) are counted exactly: 99 back of 100 is not complete. A manager can close it short.
function _gpTolFor(p){if(p.poId&&p.gpReason==='process'&&p.gpType==='garments')return 0;const s=_gpSentQtyForPass(p);return +(s*(GP_RET_TOL[_gpRetUnitKey(p)]||0)).toFixed(2);}
// ── Returns correctness (Stage 4, Dec 2026) ────────────────────────────────
// ONE place decides what counts as "back" and what "fully back" means; the Returns
// tab, the Outstanding list, the Registry badge, the why-not card, the manager
// actions, the preview and every return write read these.
//   · A VOIDED return (r.voided) never counts. It stays on file, struck through.
//   · An OLD-SHAPE return (no `unit`: all 25 on file in Dec 2026, saved before the
//     cumulative / unit design) is shown as recorded and NEVER counted: some name
//     no pass, GP-026 returned more than it sent, GP-081 sent 0 and "got back" 207.
//     It cannot close or reopen anything; it only carries an "unverified old entry"
//     marker where its numbers contradict the pass.
//   · The tolerance is one rule: back >= sent - tol is "fully back", back > sent + tol
//     is over. Both edges are rounded to 2 places so a float sum cannot sit a hair
//     either side of the line.
const GP_OWNER_USERS=['afnan','ammar'];   // edit / void a return: USERNAMES, never a role (Arfat shares Mustafa's role); app-side only until Stage 9
function _gpIsOwnerUser(){
  try{const u=(typeof session!=='undefined'&&session&&session.u)?String(session.u).trim().toLowerCase():'';return !!u&&GP_OWNER_USERS.indexOf(u)>=0;}catch(e){return false;}
}
function _gpRound2(n){return +(+n||0).toFixed(2);}
function _gpRetIsVoid(r){return !!(r&&r.voided);}
function _gpRetIsLegacy(r){return !r||typeof r.unit!=='string'||r.unit.trim()==='';}
function _gpRetCounts(r){return !!r&&!_gpRetIsVoid(r)&&!_gpRetIsLegacy(r);}
function _gpBackSum(list){return _gpRound2((list||[]).filter(_gpRetCounts).reduce((s,r)=>s+(parseFloat(r.returnedQty)||0),0));}
function _gpReturnedSoFar(gpId){return _gpBackSum((typeof allReturns!=='undefined'&&Array.isArray(allReturns)?allReturns:[]).filter(r=>r&&r.gpNum===gpId));}
// What the old-shape returns on file say came back (history only, never counted).
function _gpLegacyBack(gpId){
  return _gpRound2((typeof allReturns!=='undefined'&&Array.isArray(allReturns)?allReturns:[]).filter(r=>r&&r.gpNum===gpId&&!_gpRetIsVoid(r)&&_gpRetIsLegacy(r)).reduce((s,r)=>s+(parseFloat(r.returnedQty)||0),0));
}
// The one verdict for (pass, back): {sent,tol,back,lo,hi,over,full,status,outstanding}.
function _gpBackState(p,back){
  const sent=_gpSentQtyForPass(p),tol=_gpTolFor(p),b=_gpRound2(back);
  const lo=_gpRound2(sent-tol),hi=_gpRound2(sent+tol);
  const over=b>hi,full=b>=lo;
  return{sent,tol,back:b,lo,hi,over,full,status:over?'Overage':(full?'Complete':(b>0?'Partial':'Open')),outstanding:_gpRound2(sent-b)};
}
function _gpDaysOut(p){const t=p.ts||0;if(!t)return 0;return Math.floor((Date.now()-t)/86400000);}
function _gpIsOverdue(p){
  if(!p.expectedBack)return false;
  if(typeof gplIsOverdue==='function')return gplIsOverdue(p.expectedBack);   // Stage 5: expected-back day is before today in PKT
  const d=new Date(p.expectedBack+'T23:59:59');return Date.now()>d.getTime();
}
// A pass is "outstanding" when it expects a return and isn't fully back yet.
function _gpIsOutstanding(p){
  if(p.voided)return false;   // a removed (void) pass is never waiting for anything (Stage 3)
  if(!p.expectReturn)return false;
  const sent=_gpSentQtyForPass(p);if(sent<=0)return false;
  return !_gpBackState(p,_gpReturnedSoFar(p.id)).full;
}
function _gpReturnStatus(p){
  if(_gpSentQtyForPass(p)<=0)return'No quantity';   // nothing was written as sent, so it can never read as "Complete"
  const st=_gpBackState(p,_gpReturnedSoFar(p.id));
  if(st.over)return'Overage';
  if(st.full)return'Complete';
  if(_gpIsOverdue(p))return'Overdue';
  return st.back>0?'Partial':'Open';
}
// Why an OLD-SHAPE return cannot be trusted, in words ('' when its numbers fit its pass).
function _gpLegacyProblem(r){
  if(!_gpRetIsLegacy(r)||_gpRetIsVoid(r))return'';
  const p=(typeof allPasses!=='undefined'&&Array.isArray(allPasses)?allPasses:[]).find(x=>x&&x.id===r.gpNum);
  const ret=parseFloat(r.returnedQty)||0;
  if(!r.gpNum||!p)return'it names a pass that is not on file';
  const sent=_gpSentQtyForPass(p);
  if(sent<=0&&ret>0)return'the pass shows nothing sent';
  if(_gpLegacyBack(p.id)>_gpRound2(sent+_gpTolFor(p)))return'more came back than was sent';
  return'';
}

// ════════════════════════════════════════════════════════════════════════
//  Returnability (Phase 1, Dec 2026) — why a pass is or is not waiting for a
//  return, the "Not tracked" list, and the manager-only actions on a pass:
//  Track return · Close short · Reopen. Everything here is ADDITIVE (new
//  optional fields willComeBack, trackedAt/By, closedShort, closedBy,
//  closeReason, reopenedAt/By, reopenReason, rev, log[]); nothing is rewritten
//  on load and no pass changes unless a person presses a button.
//  The gate is app-side only (_gpCanManage): firestore.rules is NOT changed.
// ════════════════════════════════════════════════════════════════════════
const GP_PROCESS_RE=/\b(?:dy(?:e|ing|eing)\w*|emb\w*|wash\w*|stitch\w*|print\w*|stone\w*|grind\w*|sublim\w*)/i;
function _gpSafeId(id){return String(id==null?'':id).replace(/[^A-Za-z0-9_-]/g,'');}
// A pass issued to a PO from the Fabric page (cutting issue): never tracked for return.
function _gpIsFabricIssue(p){return !!p&&p.gpType==='fabric'&&(!!p.poId||Array.isArray(p.fabrics));}
// Does the typed purpose read like process work (dyeing, embroidery, wash, stitch ...)?
function gpLooksLikeProcess(p){return !!p&&GP_PROCESS_RE.test(String(p.purpose||'')+' '+String(p.processKind||''));}
function _gpFmtQ(n){return String(+(+n||0).toFixed(2));}
// ONE explanation of the pass's return state, from the same fields the Returns tab
// reads. back = what _gpReturnedSoFar says (the caller may pass the live figure).
// {code,text,canTrack,canReopen}. 'outstanding' means it IS waiting for a return.
function gpWhyNotOutstanding(p,backIn){
  const out=(code,text,x)=>Object.assign({code,text,canTrack:false,canReopen:false},x||{});
  if(!p)return out('missing','Pass not found.');
  const sent=_gpSentQtyForPass(p);
  const back=(typeof backIn==='number')?backIn:_gpReturnedSoFar(p.id);
  const bs=_gpBackState(p,back);
  const uL=_gpUnitLabel(p);
  const of=_gpFmtQ(back)+' of '+_gpFmtQ(sent)+' '+uL;
  if(p.cancelled)return out('cancelled','Cancelled.');
  if(p.voided)return out('void','Removed (void)'+(p.voided.byName?' by '+p.voided.byName:'')+(p.voided.reason?': '+p.voided.reason:'')+'. It is not counted anywhere.');
  if(p.sale)return out('sale','Sale: the goods are not expected back.');
  if(_gpIsFabricIssue(p))return out('fabric-issue','Fabric issued to a PO: not tracked for return.');
  if(sent<=0){
    if(p.gpType==='item'&&!(p.assetItems||[]).some(i=>i&&i.returnable))return out('no-returnable','No returnable items on this pass.');
    if(p.gpType==='item')return out('zero-qty','A returnable item has no quantity, so nobody is reminded to get it back. Edit the pass and write the quantity.');
    return out('zero-qty','Sent quantity is 0.');
  }
  if(p.expectReturn){
    if(bs.full)return out('returned','Fully returned: back '+of+'.');
    return out('outstanding','Waiting for a return: back '+of+'.');
  }
  if(p.closedShort){
    const when=p.closedAt?_gpDayStr(p.closedAt):'';
    const who=p.closedByName||p.closedBy||'';
    return out('closed-short','Closed short'+(when?' on '+when:'')+(who?' by '+who:'')+(p.closeReason?': '+p.closeReason:'')+'. Back '+of+'.'+(_gpSplits(p)?vgpShortText(p,' ','.'):''),{canReopen:!bs.full});
  }
  if(back>0&&bs.full)return out('returned','Fully returned: back '+of+'.');
  if(back>0)return out('stopped-partial','Return tracking is off after a partial return: back '+of+'.',{canTrack:true});
  // Old-shape returns (history only, never counted): a pass they say is back stays out of the
  // Not tracked list exactly as before, and is told apart as an unverified old record.
  const old=(typeof backIn==='number')?0:_gpLegacyBack(p.id);
  if(old>0){
    const ol=_gpFmtQ(old)+' of '+_gpFmtQ(sent)+' '+uL;
    if(_gpBackState(p,old).full)return out('returned-old','Old record says back '+ol+' (unverified old entry).');
    return out('stopped-partial','Return tracking is off; an old record says back '+ol+' (unverified old entry).',{canTrack:true});
  }
  const lbl=GP_REASON_LABEL[p.gpReason];
  const base=lbl?('Reason is '+lbl+', not tracked for return.'):'Not tracked for return (no reason was recorded).';
  return out('not-tracked',base+(p.willComeBack===false?' It was issued as "Will not come back".':''),{canTrack:true});
}
// Old passes that look like process work but are not tracked: purpose text names a
// process, no return is expected, nothing came back, nothing was closed. Newest first.
// A pure read: nothing is changed.
function gpNotTrackedList(passes){
  return (passes||[]).filter(p=>{
    if(!p||p.expectReturn||p.closedAt||p.closedShort||p.returnStatus)return false;
    if(!gpLooksLikeProcess(p))return false;
    const w=gpWhyNotOutstanding(p);
    return w.code==='not-tracked';
  }).sort((a,b)=>(b.ts||0)-(a.ts||0));
}

// ── The three manager actions: ONE transaction each, live re-read, nothing deleted,
// no stock or roll touched (a closed pass does not move stock: returns already
// re-add fabric per load, so closing or reopening needs no stock step).
const GP_LOG_KEEP=50;
function _gpManageErr(code,msg){const e=new Error(msg);e.gpCode=code;return e;}
// Judges one action against the LIVE pass. Returns {patch} or throws a gpCode error.
function _gpJudgeManage(kind,live,back,now,who,reason,short){
  if(live.cancelled)throw _gpManageErr('cancelled',(live.id||'The pass')+' is cancelled.');
  if(live.voided)throw _gpManageErr('void',(live.id||'The pass')+' was removed (void).');
  if(live.sale)throw _gpManageErr('sale','A sale is not expected back.');
  if(_gpIsFabricIssue(live))throw _gpManageErr('fabric-issue','A fabric issue to a PO is not tracked for return.');
  const sent=_gpSentQtyForPass(live);
  const full=sent>0&&_gpBackState(live,back).full;
  let patch,split=null;
  if(kind==='track'){
    if(live.expectReturn)throw _gpManageErr('already','Return tracking is already on for this pass.');
    if(live.closedShort)throw _gpManageErr('closed-short','This pass was closed short. Use Reopen instead.');
    if(sent<=0)throw _gpManageErr('nothing-to-return',live.gpType==='item'?'No returnable items on this pass, so there is nothing to track.':'The sent quantity is 0, so there is nothing to track.');
    if(full)throw _gpManageErr('full','Already fully returned ('+_gpFmtQ(back)+' of '+_gpFmtQ(sent)+').');
    patch={expectReturn:true,trackedAt:now,trackedBy:who.u,trackedByName:who.name};
  }else if(kind==='close'){
    if(!live.expectReturn)throw _gpManageErr('not-outstanding','This pass is not waiting for a return, so there is nothing to close.');
    if(full)throw _gpManageErr('full','Fully returned ('+_gpFmtQ(back)+' of '+_gpFmtQ(sent)+'): nothing to close short.');
    if(_gpSplits(live)){const x=vgpSplit(_gpRound2(sent-back),short);if(x.error)throw _gpManageErr('split',x.error);split=x;}
    patch={expectReturn:false,closedAt:now,closedBy:who.u,closedByName:who.name,closeReason:reason,closedShort:true,returnStatus:'Closed short'};
  }else if(kind==='reopen'){
    if(live.expectReturn)throw _gpManageErr('already','This pass is already open for return.');
    if(!live.closedShort&&!live.closedAt)throw _gpManageErr('not-closed','This pass was not closed. If it should come back, use Track return.');
    if(sent<=0)throw _gpManageErr('nothing-to-return','There is nothing to expect back on this pass.');
    if(full)throw _gpManageErr('full','Fully returned ('+_gpFmtQ(back)+' of '+_gpFmtQ(sent)+'): reopening would change nothing.');
    patch={expectReturn:true,closedAt:null,closedShort:false,reopenedAt:now,reopenedBy:who.u,reopenedByName:who.name,reopenReason:reason,returnStatus:back>0?'Partial':'Open'};
  }else throw _gpManageErr('kind','Unknown action.');
  const entry={at:now,by:who.u,byName:who.name,action:kind==='track'?'track-return':(kind==='close'?'close-short':'reopen'),back:+(+back).toFixed(2),sent:+(+sent).toFixed(2)};
  if(split){entry.damaged=split.damaged;entry.missing=split.missing;}
  if(reason)entry.reason=reason;
  const log=(Array.isArray(live.log)?live.log:[]).concat([entry]).slice(-GP_LOG_KEEP);
  patch.log=log;patch.rev=(parseInt(live.rev,10)||0)+1;
  return{patch};
}
const _gpManageBusy={};
const GP_MANAGE_VERB={track:'Gate pass return tracked',close:'Gate pass closed short',reopen:'Gate pass reopened'};
// Pieces of a PO at an outside vendor: closing short also says how many are damaged and how many are missing (js/vendor-pass.js).
const _gpSplits=p=>typeof vgpKindOf==='function'&&!!vgpKindOf(p);
async function _gpManage(kind,gpId,reasonIn,short){
  const res=(ok,o)=>Object.assign({ok},o||{});
  if(!_gpCanManage())return res(false,{code:'forbidden',error:'Only Abbas, Mustafa and the owners can do this.'});
  const page=allPasses.find(x=>x&&x.id===gpId);
  if(!page)return res(false,{code:'missing',error:'Pass not found. Reload the page.'});
  const reason=String(reasonIn==null?'':reasonIn).trim().slice(0,300);
  if(kind!=='track'&&reason.length<3)return res(false,{code:'reason',error:'Write the reason (at least 3 characters).'});
  if(_gpManageBusy[gpId])return res(false,{code:'busy',error:'Already working on '+gpId+'. Wait a moment.'});
  _gpManageBusy[gpId]=true;
  try{
    const ref=doc(db,'gatepasses',gpId),pageRev=parseInt(page.rev,10)||0;
    const who={u:String(session.u||''),name:session.name||session.u||''};
    const now=Date.now();
    let patch=null;
    await runTransaction(db,async tx=>{
      const snap=await tx.get(ref);
      if(!snap||typeof snap.exists!=='function'||!snap.exists())throw _gpManageErr('missing',gpId+' no longer exists. Nothing was saved.');
      const live=snap.data()||{};
      if((parseInt(live.rev,10)||0)!==pageRev)throw _gpManageErr('stale',gpId+' was changed by someone else since this page loaded. Reload and look again. Nothing was saved.');
      const back=(typeof live.returnedQty==='number')?live.returnedQty:_gpReturnedSoFar(gpId);
      patch=_gpJudgeManage(kind,Object.assign({id:gpId},live),back,now,who,reason,short).patch;
      tx.update(ref,patch);
    });
    Object.assign(page,patch);   // the page's copy follows what was written
    try{await logActivity(GP_MANAGE_VERB[kind],gpId+(reason?' - '+reason:''));}catch(e){}
    return res(true,{patch});
  }catch(e){
    return res(false,{code:e&&e.gpCode?e.gpCode:'failed',error:(e&&e.gpCode)?e.message:'Could not save: '+(e&&e.message||e)+'. Nothing was saved.'});
  }finally{delete _gpManageBusy[gpId];}
}
window.gpTrackReturn=function(id){return _gpManage('track',id,'');};
window.gpCloseShort=function(id,reason,short){return _gpManage('close',id,reason,short);};
window.gpReopen=function(id,reason){return _gpManage('reopen',id,reason);};

// ── Buttons and the inline confirm panel (one open at a time, no native dialogs) ──
let _gpAct=null,_gpActN=0;     // {id,kind,err,reason,damaged,missing}. The panel can be on the page twice (the list and the open pass), so what is typed is kept here, never read back by id.
let _gpNtOpen=false,_gpNtMax=25;
const GP_ACT_LABEL={track:'Track return',close:'Close short',reopen:'Reopen'};
function _gpBtnStyle(danger){return `padding:6px 12px;min-height:34px;border:1px solid ${danger?'var(--accent-urgent)':'var(--border)'};border-radius:6px;background:var(--surface);color:${danger?'var(--accent-urgent)':'var(--text)'};font-size:13px;cursor:pointer;font-family:inherit`;}
function _gpActionsHtml(p){
  if(!_gpCanManage()||!p)return'';
  const w=gpWhyNotOutstanding(p),sid=_gpSafeId(p.id);
  const kinds=[];
  if(w.code==='outstanding')kinds.push('close');
  if(w.canReopen)kinds.push('reopen');
  if(w.canTrack)kinds.push('track');
  if(!kinds.length)return'';
  const open=_gpAct&&_gpAct.id===p.id?_gpAct:null;
  let h='<div class="gp-acts" onclick="event.stopPropagation()" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:8px">'+
    kinds.map(k=>`<button type="button" class="gp-act-btn" onclick="window.gpActStart('${sid}','${k}')" style="${_gpBtnStyle(false)}">${GP_ACT_LABEL[k]}</button>`).join('')+'</div>';
  if(open){
    const k=open.kind,n=++_gpActN,left=_gpRound2(_gpSentQtyForPass(p)-_gpReturnedSoFar(p.id));
    const num=(f,l)=>`<div class="field" style="margin:8px 0 0;flex:1 1 90px"><label for="gp-act-${f}-${n}">${l} *</label><input id="gp-act-${f}-${n}" type="text" inputmode="numeric" value="${_gpEsc(open[f])}" oninput="window.gpActType('${f}',this.value)" style="width:100%"></div>`;
    const split=k==='close'&&_gpSplits(p)?`<div style="font-size:13px;margin-top:8px;color:var(--text)">${_gpFmtQ(left)} pieces did not come back. How many are damaged, and how many are missing?</div><div style="display:flex;gap:8px">${num('damaged','Damaged')}${num('missing','Missing')}</div>`:'';
    const intro=k==='track'?`Turn return tracking on for <b>${_gpEsc(p.id)}</b>? It will appear in Outstanding until it is back. Nothing else changes.`
      :k==='close'?`Close <b>${_gpEsc(p.id)}</b> short: it stops waiting for a return. The reason is kept. Stock is not changed.`
      :`Reopen <b>${_gpEsc(p.id)}</b>: it goes back to waiting for a return. Stock is not changed.`;
    h+=`<div class="gp-act-panel" onclick="event.stopPropagation()" style="margin-top:8px;padding:10px 12px;border:1px solid var(--border);border-radius:9px;background:var(--soft)">
      <div style="font-size:13px;line-height:1.45;color:var(--text)">${intro}</div>
      ${k==='track'?'':`${split}<div class="field" style="margin:8px 0 0"><label for="gp-act-reason-${n}">Reason *</label><input id="gp-act-reason-${n}" class="gp-act-reason" maxlength="300" placeholder="Why?" value="${_gpEsc(open.reason)}" oninput="window.gpActType('reason',this.value)" style="width:100%"></div>`}
      ${open.err?`<div class="gp-act-err" style="margin-top:8px;font-size:13px;color:var(--accent-urgent)">${_gpEsc(open.err)}</div>`:''}
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">
        <button type="button" class="gp-act-go" onclick="window.gpActConfirm()" style="${_gpBtnStyle(k==='close')}">Confirm: ${GP_ACT_LABEL[k].toLowerCase()}</button>
        <button type="button" class="gp-act-cancel" onclick="window.gpActCancel()" style="${_gpBtnStyle(false)}">Cancel</button>
      </div></div>`;
  }
  return h;
}
function _gpRepaintManage(){
  if(typeof gpnRepaintAll==='function')gpnRepaintAll();   // Stage 7: Out now, the tab counts and an open pass detail
  if(typeof gpActiveTab!=='undefined'&&gpActiveTab==='returns'){_gpRenderOutstanding();renderReturnsList();}
  else if(typeof gpActiveTab!=='undefined'&&gpActiveTab==='registry')_gpRegRender();
  else renderGPPage();
}
window.gpActStart=function(id,kind){
  if(!_gpCanManage())return;
  if(!GP_ACT_LABEL[kind])return;
  _gpAct={id,kind,err:'',reason:'',damaged:'',missing:''};_gpRepaintManage();_gpActFocus();
};
// The last one on the page that is really shown: the open pass lies over the list.
function _gpActFocus(){
  const l=typeof document.querySelectorAll==='function'?[...document.querySelectorAll('.gp-act-reason')].filter(i=>i.offsetParent!==null):[],i=l[l.length-1];
  if(i&&typeof i.focus==='function')i.focus();
}
window.gpActType=function(f,v){if(_gpAct&&['reason','damaged','missing'].includes(f))_gpAct[f]=String(v==null?'':v);};
window.gpActCancel=function(){_gpAct=null;_gpRepaintManage();};
window.gpActConfirm=async function(){
  const a=_gpAct;if(!a)return;
  const r=await _gpManage(a.kind,a.id,a.reason,{damaged:a.damaged,missing:a.missing});
  if(r.ok){
    _gpAct=null;
    showToast(a.id+': '+(a.kind==='track'?'return tracking is on':(a.kind==='close'?'closed short':'reopened')));
  }else{
    _gpAct=Object.assign({},a,{err:r.error||'Not saved.'});
    showToast(r.error||'Not saved.',true);
  }
  _gpRepaintManage();
  if(!r.ok)_gpActFocus();
};

// ── Returns tab: "Not outstanding" under the find box, and the "Not tracked" list ──
function _gpWhyLineHtml(p,w){
  return `<div class="gp-why" style="font-size:13px;margin-top:6px;color:var(--text)">${_gpEsc(w.text)}</div>`;
}
function _gpRenderNotOut(){
  const host=document.getElementById('gp-notout');if(!host)return;
  const q=String(_gpRetFind||'').trim();
  if(!q){host.innerHTML='';return;}
  const hits=allPasses.filter(p=>p&&!_gpIsOutstanding(p)&&_gpRetMatches(p,q)).sort((a,b)=>(b.ts||0)-(a.ts||0));
  if(!hits.length){host.innerHTML='';return;}
  const shown=hits.slice(0,8);
  host.innerHTML=`<div style="margin-top:14px"><div style="font-size:12px;font-weight:700;text-transform:uppercase;color:var(--muted);margin-bottom:6px">Not outstanding (${hits.length}) <span style="font-weight:400;text-transform:none">· these match but are not waiting for a return</span></div>`+
    shown.map(p=>{const w=gpWhyNotOutstanding(p);
      return `<div class="gp-notout-card" style="border:1px solid var(--border);border-radius:11px;padding:11px 13px;margin-bottom:9px">
        <div><span style="font-weight:700;color:var(--red);font-size:13px">${_gpEsc(p.id)}</span> <span style="font-size:14px;font-weight:500">${_gpEsc(p.article||'')}</span><div style="font-size:12px;color:var(--muted);margin-top:1px">${_gpEsc(p.dest||'')}${p.date?' · '+_gpEsc(p.date):''}${p.purpose?' · '+_gpEsc(p.purpose):''}</div></div>
        ${_gpWhyLineHtml(p,w)}${_gpActionsHtml(p)}</div>`;}).join('')+
    (hits.length>shown.length?`<div style="font-size:12px;color:var(--muted)">${hits.length-shown.length} more match: type more of the number to narrow it.</div>`:'')+'</div>';
}
window.gpNtToggle=function(){_gpNtOpen=!_gpNtOpen;_gpRenderNotTracked();};
window.gpNtMore=function(){_gpNtMax+=25;_gpRenderNotTracked();};
function _gpRenderNotTracked(){
  const host=document.getElementById('gp-nottracked');if(!host)return;
  const list=gpNotTrackedList(allPasses);
  const cnt=document.getElementById('gp-nt-count');if(cnt)cnt.textContent='('+list.length+')';
  const btn=document.getElementById('gp-nt-toggle');if(btn)btn.textContent=_gpNtOpen?'Hide list':'Show list';
  if(!_gpNtOpen){host.innerHTML='';return;}
  if(!list.length){host.innerHTML='<div class="empty" style="padding:12px;text-align:center">No old passes look like untracked process work.</div>';return;}
  const can=_gpCanManage();
  host.innerHTML=list.slice(0,_gpNtMax).map(p=>{
    const sent=_gpSentQtyForPass(p),uL=_gpUnitLabel(p);
    return `<div class="gp-nt-row" style="border:1px solid var(--border);border-radius:11px;padding:11px 13px;margin-bottom:9px">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><div><span style="font-weight:700;color:var(--red);font-size:13px">${_gpEsc(p.id)}</span> <span style="font-size:14px;font-weight:500">${_gpEsc(p.article||'')}</span>
      <div style="font-size:12px;color:var(--muted);margin-top:1px">${_gpEsc(p.dest||'')}${p.date?' · '+_gpEsc(p.date):''} · purpose: ${_gpEsc(p.purpose||'')}</div></div>
      <div style="text-align:right"><span style="font-size:12px;font-weight:800;padding:2px 8px;border-radius:7px;background:var(--surface-2);color:var(--muted)">Not tracked</span><div style="font-size:12px;margin-top:3px;color:var(--muted)">${_gpFmtQ(sent)} ${uL}</div></div></div>
      ${_gpWhyLineHtml(p,gpWhyNotOutstanding(p))}
      ${can?_gpActionsHtml(p):'<div style="font-size:12px;color:var(--muted);margin-top:6px">Only Abbas, Mustafa and the owners can turn tracking on.</div>'}</div>`;
  }).join('')+(list.length>_gpNtMax?`<button type="button" class="btn-outline" style="font-size:13px;padding:6px 12px" onclick="window.gpNtMore()">Show more (${list.length-_gpNtMax} left)</button>`:'');
}

window.filterGPArticle=function(q){
  const dd=document.getElementById('gp-article-dd');if(!dd)return;
  q=(q||'').toLowerCase().trim();
  if(!q){dd.style.display='none';return;}
  const hits=PRODUCT_CATALOG.filter(p=>p.code.toLowerCase().includes(q)||p.name.toLowerCase().includes(q)).slice(0,18);
  if(!hits.length){dd.innerHTML='<div style="padding:10px 12px;font-size:13px;color:var(--muted)">No matches found</div>';dd.style.display='block';return;}
  dd.innerHTML=hits.map(p=>`<div class="prod-opt" data-code="${_gpEsc(p.code)}" data-name="${_gpEsc(p.name)}" style="padding:10px 12px;cursor:pointer;font-size:14px;border-bottom:1px solid #f3f4f6;display:flex;gap:10px;align-items:baseline"><span style="font-weight:700;color:var(--dark);min-width:80px;font-size:13px">${_gpEsc(p.code)}</span><span style="color:var(--text)">${_gpEsc(p.name)}</span></div>`).join('');
  dd.style.display='block';
  dd.querySelectorAll('.prod-opt').forEach(el=>el.addEventListener('mousedown',e=>{
    e.preventDefault();
    document.getElementById('gp-article').value=el.dataset.code+' — '+el.dataset.name;
    dd.style.display='none';
  }));
};

function renderGatePass(){
  if(typeof gpnPage==='function'){const h=gpnPage();if(typeof gpnAfterRender==='function')gpnAfterRender();return h;}   // Stage 7 (js/gp-nav.js): tabs with counts, Out now, find box
  if(typeof gppBoot==='function')gppBoot();   // Phase 6: reads gp_settings in the background (PDF one-page limit)
  return`<div class="page-head"><div class="page-title">Gate Pass</div><div id="gp-fresh" class="gpl-fresh">${typeof gplStripHtml==='function'?gplStripHtml():''}</div></div>
  <div id="gp-pending-approvals">${_renderGPPendingApprovals()}</div>
  <div class="gp-tabs">
    <button class="gp-tab" id="gptab-outward" onclick="window.switchGPTab('outward')">Outward</button>
    <button class="gp-tab" id="gptab-returns" onclick="window.switchGPTab('returns')">Returns</button>
    <button class="gp-tab" id="gptab-registry" onclick="window.switchGPTab('registry')">Registry</button>
    ${typeof gppRenderTab==='function'?'<button class="gp-tab" id="gptab-parties" onclick="window.switchGPTab(\'parties\')">Parties</button>':''}
    ${typeof gprTabButton==='function'?gprTabButton():''}
  </div>
  <div id="gp-tab-content"><div id="gp-pane-outward" class="gp-pane"></div><div id="gp-pane-returns" class="gp-pane" style="display:none"></div><div id="gp-pane-registry" class="gp-pane" style="display:none"></div><div id="gp-pane-other" class="gp-pane" style="display:none"></div></div>`;
}

function renderOutward(){
  return`<div class="card"><div class="card-title">Issue new pass</div>
    <div class="form-grid">
      <div class="field"><label for="gp-name">Person name</label><input id="gp-name" value="${_gpEsc(session.name)}" readonly style="background:var(--soft);cursor:default"></div>
      <div class="field"><label for="gp-date">Date</label><input id="gp-date" type="date" value="${_gpDayStr()}"${typeof gpnDateAttrs==='function'?gpnDateAttrs():''}>${typeof gpnDateHint==='function'?gpnDateHint():''}</div>
      <div class="field"><label for="gp-type">Pass type *</label>
        <select id="gp-type" onchange="window.onGPTypeChange()" style="padding:9px 11px;border:1px solid var(--border);border-radius:8px;font-size:14px;background:var(--surface-2);color:var(--text);font-family:inherit;outline:none;width:100%">
          ${GP_TYPE_OPTS.map(([v,l])=>`<option value="${v}"${v===_gpType?' selected':''}>${l}</option>`).join('')}
        </select>
      </div>
      <div class="field" id="gp-willback-field" style="grid-column:1/-1"><label>Will this come back? *</label>
        <div id="gp-willback-chips" style="display:flex;gap:6px;flex-wrap:wrap"></div>
      </div>
      <div class="field" id="gp-reason-field" style="grid-column:1/-1"><label>Reason *</label>
        <div id="gp-reason-chips" style="display:flex;gap:6px;flex-wrap:wrap"></div>
      </div>
      <div class="field" style="position:relative"><label for="gp-article">Article name *</label>
        <input id="gp-article" placeholder="Type to search e.g. GH001 or Black Hoodie…" autocomplete="off" oninput="window.filterGPArticle(this.value)" onfocus="window.filterGPArticle(this.value)">
        <div id="gp-article-dd" style="display:none;position:absolute;left:0;right:0;top:100%;z-index:300;background:var(--surface);border:1px solid var(--border);border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.13);max-height:220px;overflow-y:auto;margin-top:3px"></div>
      </div>
      <div class="field"><label for="gp-spec">Specification *</label>
        <input id="gp-spec" placeholder="e.g. color / GSM / lot / variant — required">
      </div>
      <div class="field gpn-party-field" style="position:relative"><label for="gp-dest">Party / destination *</label>
        ${typeof gpnPartyChipsHtml==='function'?gpnPartyChipsHtml():''}
        <input id="gp-dest" placeholder="Type the party name…" autocomplete="off" oninput="window.gpnPartyInput&&window.gpnPartyInput(this.value)" onfocus="window.gpnPartyInput&&window.gpnPartyInput(this.value)" onblur="setTimeout(function(){var d=document.getElementById('gpn-party-dd');if(d)d.style.display='none'},150)">
        <div id="gpn-party-dd" class="gpn-dd" style="display:none" role="listbox" aria-label="Matching parties"></div>
        <div id="gpn-party-hint" class="gpn-party-hint" aria-live="polite"></div>
      </div>
      <div class="field"><label for="gp-purpose">Purpose</label><input id="gp-purpose" placeholder="Reason for dispatch"></div>
      <div class="field"><label for="gp-time">Time</label><input id="gp-time" type="time" value="${typeof gplTimePkt==='function'?gplTimePkt():new Date().toTimeString().slice(0,5)}"></div>
      <div class="field" id="gp-vendor-field" style="display:none;grid-column:1/-1"><label for="gp-src-vendor">Purchased from — vendor to return to *</label><input id="gp-src-vendor" placeholder="Auto-suggested from the fabric's receipt — e.g. Gul Enterprises"></div>
      <div class="field" id="gp-expback-field" style="display:none"><label for="gp-exp-back">Expected back by</label><input id="gp-exp-back" type="date" oninput="window.gpnExpTouched&&window.gpnExpTouched(this)">
        <div style="font-size:11px;color:var(--muted);margin-top:3px">Flags the pass overdue if it hasn't fully returned by this date.</div></div>
    </div>
    <details class="gpn-more-details" id="gpn-transport"><summary>Transport and notes (optional)</summary>
      <div class="form-grid" style="margin-top:10px">
        <div class="field"><label for="gp-vehicle">Vehicle number</label><input id="gp-vehicle" maxlength="30" placeholder="e.g. LEA 1234"></div>
        <div class="field"><label for="gp-carrier">Carrier / driver</label><input id="gp-carrier" maxlength="80" placeholder="Optional"></div>
        <div class="field"><label for="gp-receiver">Receiver</label><input id="gp-receiver" maxlength="80" placeholder="Who receives it"></div>
        <div class="field" style="grid-column:1/-1"><label for="gp-notes">Notes (printed as Remarks)</label><input id="gp-notes" maxlength="500" placeholder="Optional"></div>
      </div>
    </details>
  </div>
  <div class="card" id="gp-garments-card"><div class="card-title">Units by size <span style="font-weight:400;color:var(--muted);font-size:12px">by bundle · one number per bundle (e.g. 9-8-6-7) · multiple bundles per size</span></div>
    <div class="field gpn-unit-field"><label for="gp-qty-unit">Counted in</label><select id="gp-qty-unit" onchange="window.gpRecalc()">${typeof gpnUnitOptionsHtml==='function'?gpnUnitOptionsHtml('pcs'):'<option value="pcs">pcs</option>'}</select></div>
    <div id="gp-sizes"></div>
    <button type="button" class="btn-outline" style="font-size:13px;padding:6px 12px;margin-top:8px" onclick="window.gpAddSize()">+ Add size</button>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-top:14px">
      <div style="background:var(--dark);border-radius:8px;padding:10px;text-align:center"><div style="font-size:11px;color:var(--on-dark);opacity:.6;text-transform:uppercase;letter-spacing:.06em">Total units</div><div id="gp-t-units" style="font-size:19px;font-weight:700;color:var(--on-dark)">0 pcs</div></div>
      <div style="background:var(--dark);border-radius:8px;padding:10px;text-align:center"><div style="font-size:11px;color:var(--on-dark);opacity:.6;text-transform:uppercase;letter-spacing:.06em">Total bundles</div><div id="gp-t-bundles" style="font-size:19px;font-weight:700;color:var(--on-dark)">0</div></div>
      <div style="background:var(--red);border-radius:8px;padding:10px;text-align:center"><div style="font-size:11px;color:var(--on-dark);opacity:.6;text-transform:uppercase;letter-spacing:.06em">Total boras</div><div><input id="gp-boras" type="number" min="0" placeholder="0" style="background:transparent;border:none;border-bottom:1px solid var(--on-dark);color:var(--on-dark);font-size:19px;font-weight:700;width:60px;text-align:center;padding:0;border-radius:0;outline:none"></div></div>
    </div>
  </div>
  <div class="card" id="gp-fabric-card" style="display:none"><div class="card-title">Fabric details</div>
    <div class="form-grid">
      <div class="field" style="grid-column:1/-1"><label>Pick from fabric stock *</label>
        <select id="gp-fab-stock" onchange="window.onGPFabStockPick()" style="padding:9px 11px;border:1px solid var(--border);border-radius:8px;font-size:14px;background:var(--surface-2);color:var(--text);font-family:inherit;outline:none;width:100%">
          <option value="">— pick a fabric in stock —</option>
        </select>
        <div style="font-size:12px;color:var(--muted);margin-top:4px">Choose specific rolls below to deduct from inventory.</div>
      </div>
      <div class="field" style="grid-column:1/-1" id="gp-fab-rolls-pick-wrap"></div>
      <div class="field"><label>Total <span id="gp-fab-unit-label">weight (kg)</span> *</label>
        <input id="gp-fab-qty" type="number" min="0" step="0.01" placeholder="0" readonly style="padding:9px 11px;border:1px solid var(--border);border-radius:8px;font-size:14px;background:var(--surface-2);color:var(--text);font-family:inherit;outline:none;width:100%;font-weight:700">
        <div style="font-size:11px;color:var(--muted);margin-top:3px">Auto-summed from selected rolls.</div>
      </div>
      <div class="field"><label>Roll count</label>
        <input id="gp-fab-rolls" type="number" min="0" placeholder="0" readonly style="padding:9px 11px;border:1px solid var(--border);border-radius:8px;font-size:14px;background:var(--surface-2);color:var(--text);font-family:inherit;outline:none;width:100%;font-weight:700">
      </div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px">
      <div style="background:var(--dark);border-radius:8px;padding:10px;text-align:center"><div style="font-size:11px;color:var(--on-dark);opacity:.6;text-transform:uppercase;letter-spacing:.06em">Total <span id="gp-fab-tot-label">weight</span></div><div id="gp-fab-tot-display" style="font-size:19px;font-weight:700;color:var(--on-dark)">0 kg</div></div>
      <div style="background:var(--dark);border-radius:8px;padding:10px;text-align:center"><div style="font-size:11px;color:var(--on-dark);opacity:.6;text-transform:uppercase;letter-spacing:.06em">Rolls</div><div id="gp-fab-rolls-display" style="font-size:19px;font-weight:700;color:var(--on-dark)">0</div></div>
    </div>
  </div>
  <div class="card" id="gp-item-card" style="display:none"><div class="card-title">Items / assets</div>
    <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:14px;min-width:300px">
      <thead><tr style="background:var(--dark)"><th style="padding:8px 10px;text-align:left;color:var(--on-dark);opacity:.65;font-size:11px;font-weight:500;text-transform:uppercase">Item</th><th style="padding:8px 10px;text-align:left;color:var(--on-dark);opacity:.65;font-size:11px;font-weight:500;text-transform:uppercase">Qty</th><th style="padding:8px 10px;text-align:center;color:var(--on-dark);opacity:.65;font-size:11px;font-weight:500;text-transform:uppercase">Returnable</th><th style="width:36px"></th></tr></thead>
      <tbody id="gp-item-body"></tbody>
    </table></div>
    <button onclick="window.addGPItemRow()" style="width:100%;padding:9px;background:none;border:none;border-top:1px solid var(--border);font-size:13px;color:var(--muted);cursor:pointer;font-family:inherit">+ Add item</button>
    <div style="font-size:12px;color:var(--muted);margin-top:8px">Tick <b>Returnable</b> for anything that must come back (e.g. a machine sent for repair) — it becomes an outstanding line in Returns. One-way items don't.</div>
  </div>
  <div class="card" id="gp-sale-card" style="display:none"><div class="card-title">Sale — walk-in customer</div>
    <div class="form-grid">
      <div class="field"><label>Customer name *</label><input id="gp-sale-cust" placeholder="Walk-in customer name"></div>
      <div class="field"><label>Phone</label><input id="gp-sale-phone" placeholder="Optional"></div>
      <div class="field"><label>Rate (Rs per <span id="gp-sale-unit">kg</span>) *</label><input id="gp-sale-rate" type="number" min="0" step="0.01" placeholder="0" oninput="window.gpSaleRecalc()"></div>
      <div class="field"><label>Payment received into *</label><select id="gp-sale-acc" style="padding:9px 11px;border:1px solid var(--border);border-radius:8px;font-size:14px;background:var(--surface-2);color:var(--text);font-family:inherit;outline:none;width:100%"></select></div>
    </div>
    <div style="background:var(--dark);border-radius:9px;padding:12px;margin-top:12px;display:flex;justify-content:space-between;align-items:center;color:var(--on-dark)">
      <div style="font-size:12px;color:var(--on-dark);opacity:.7;text-transform:uppercase;letter-spacing:.05em">Bill total</div>
      <div id="gp-sale-total" style="font-size:21px;font-weight:800">Rs 0</div>
    </div>
    <div style="font-size:12px;color:var(--muted);margin-top:8px">On submit: prints the bill, deducts the picked rolls, and posts the amount as income to the Store Cash Ledger under “Fabric sale”.</div>
  </div>
  <div class="gpn-submitbar"><button class="btn-primary" onclick="window.submitGP()" id="gp-submit-btn">Submit gate pass</button></div>
  <div style="height:90px"></div>`;
}

function renderReturnsTab(){
  return`<div class="card"><div class="card-title">Outstanding · awaiting return</div>
    <div style="font-size:13px;color:var(--muted);line-height:1.5;margin-bottom:12px">A pass sent <b>For process</b> (wash / dye / stitch) or a returnable item stays open until it's fully back — it can return in <b>several partial loads across days</b>. Tap one to record a load.</div>
    <div class="field" style="margin-bottom:12px"><label>Find by GP number</label><input id="ret-gp-find" placeholder="e.g. GP-124" oninput="window.gpFindReturn(this.value)"></div>
    <div id="gp-outstanding"></div>
    <div id="gp-notout"></div>
  </div>
  <div class="card" id="gp-nt-card"><div class="card-title">Not tracked <span id="gp-nt-count" style="font-weight:400;color:var(--muted);font-size:13px"></span></div>
    <div style="font-size:13px;color:var(--muted);line-height:1.5;margin-bottom:10px">Old passes whose purpose reads like process work (dyeing, embroidery, wash, stitch, print) but that were saved as <b>not coming back</b>, so they never show in Outstanding. Nothing changes by itself: Abbas, Mustafa or an owner can turn tracking on for one pass at a time.</div>
    <button type="button" id="gp-nt-toggle" class="btn-outline" style="font-size:13px;padding:6px 12px;margin-bottom:10px" onclick="window.gpNtToggle()">Show list</button>
    <div id="gp-nottracked"></div>
  </div>
  <div class="card" id="gp-ret-form-card" style="display:none"></div>
  <div class="card"><div class="card-title">Returns history</div><div id="ret-list-body"></div></div>
  <div style="height:80px"></div>`;
}
function _gpRenderOutstanding(){_gpRenderOutstandingList();_gpRenderNotOut();_gpRenderNotTracked();}
function _gpRenderOutstandingList(){
  const host=document.getElementById('gp-outstanding');if(!host)return;
  const failed=_gpLoadFailedNames(['gatepasses','returns']);
  if(failed.length){host.innerHTML=_gpLoadErrorHtml(failed);return;}
  const all=allPasses.filter(_gpIsOutstanding).sort((a,b)=>(a.ts||0)-(b.ts||0));
  if(!all.length){host.innerHTML='<div class="empty" style="padding:16px;text-align:center">Nothing outstanding: every pass that expects a return is back.</div>';return;}
  const open=all.filter(p=>_gpRetMatches(p,_gpRetFind));
  if(!open.length){host.innerHTML='<div class="empty" style="padding:16px;text-align:center">No pass matches “'+_gpEsc(String(_gpRetFind||'').trim())+'”.</div>';return;}
  host.innerHTML=open.slice(0,_gpOutMax).map(p=>{
    const sent=_gpSentQtyForPass(p),back=_gpReturnedSoFar(p.id),bal=+(sent-back).toFixed(2);
    const st=_gpReturnStatus(p);
    const stColor=st==='Overdue'?'#dc2626':(st==='Partial'?'#92400e':'#6b7280');
    const stBg=st==='Overdue'?'#fee2e2':(st==='Partial'?'#fef3c7':'#f3f4f6');
    const age=_gpIsOverdue(p)?'<span style="color:var(--accent-urgent);font-weight:700">overdue</span>':`<span style="color:var(--muted)">${_gpDaysOut(p)}d out</span>`;
    const pct=sent>0?Math.min(100,Math.round(back/sent*100)):0;
    const uL=p.gpType==='item'?'':(' '+_gpUnitLabel(p));
    return`<div onclick="window.gpPickReturn('${p.id}')" style="border:1px solid ${_gpRetSelGp===p.id?'#111':'var(--border)'};border-radius:11px;padding:11px 13px;margin-bottom:9px;cursor:pointer">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <div><span style="font-weight:700;color:var(--red);font-size:13px">${p.id}</span> <span style="font-size:14px;font-weight:500">${_gpEsc(p.article||'')}</span><div style="font-size:12px;color:var(--muted);margin-top:1px">${typeof gppDestHtml==='function'?gppDestHtml(p.dest,p):_gpEsc(p.dest||'')} · ${GP_REASON_LABEL[p.gpReason]||''}</div></div>
        <div style="text-align:right"><span style="font-size:12px;font-weight:800;padding:2px 8px;border-radius:7px;background:${stBg};color:${stColor}">${st}</span><div style="font-size:12px;margin-top:3px">${age}</div></div>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:13px;margin-top:9px;color:var(--muted)">
        <span>sent <b style="color:var(--text)">${sent}${uL}</b></span><span>back <b style="color:var(--text)">${back}${uL}</b></span><span>still out <b style="color:var(--accent-urgent)">${bal}${uL}</b></span>
      </div>
      <div style="height:7px;border-radius:5px;background:var(--soft);overflow:hidden;margin-top:8px"><div style="height:100%;width:${pct}%;background:var(--accent-success)"></div></div>
      ${_gpActionsHtml(p)}
    </div>`;
  }).join('')+(open.length>_gpOutMax?`<div style="text-align:center;padding:6px 0 2px"><button type="button" class="btn-outline" style="min-height:40px;padding:8px 16px" onclick="window.gpOutMore()">Show more (${open.length-_gpOutMax} more of ${open.length})</button></div>`:'');
}
window.gpOutMore=function(){_gpOutMax+=50;_gpRenderOutstandingList();};
// Search on the Returns tab. "GP-132", "gp132", "GP 132", "132" and "13" all find GP-132;
// the party / article text on the card is matched too. Case, spaces and dashes are ignored.
function _gpRetNorm(s){return String(s==null?'':s).toLowerCase().replace(/[\s\-_]+/g,'');}
function _gpRetMatches(p,q){
  const n=_gpRetNorm(q);if(!n)return true;
  const id=_gpRetNorm(p.id);
  if(id.indexOf(n)>=0)return true;
  const bare=n.replace(/^gp/,'');                       // "gp13" -> "13": digits of the number
  if(bare&&id.replace(/^gp/,'').indexOf(bare)>=0)return true;
  if(n.indexOf('po')===0&&_gpRetNorm(p.poId).indexOf(n)===0)return true;   // the PO barcode of a vendor pass
  return _gpRetNorm((p.article||'')+' '+(p.dest||'')).indexOf(n)>=0;
}
window.gpFindReturn=function(v){_gpRetFind=String(v==null?'':v);_gpRenderOutstanding();};
window.gpPickReturn=function(gpId){
  const p=allPasses.find(x=>x.id===gpId);if(!p){showToast('Pass not found.',true);return;}
  if(!p.expectReturn){showToast('This pass does not expect a return.',true);return;}
  _gpRetSelGp=gpId;_gpRenderOutstanding();
  const sent=_gpSentQtyForPass(p),back=_gpReturnedSoFar(gpId),bal=+(sent-back).toFixed(2),tol=_gpTolFor(p);
  const uL=_gpUnitLabel(p);
  const hist=allReturns.filter(r=>r&&r.gpNum===gpId).sort((a,b)=>(b.ts||0)-(a.ts||0));
  const histHtml=hist.length?`<div style="margin-top:12px"><div style="font-size:11px;font-weight:700;text-transform:uppercase;color:var(--muted);margin-bottom:5px">Return loads</div>${hist.map(h=>{const v=_gpRetIsVoid(h),lg=_gpRetIsLegacy(h);const st=v?'text-decoration:line-through;opacity:.7;':'';return`<div style="display:flex;justify-content:space-between;gap:8px;font-size:13px;padding:5px 0;border-bottom:1px solid var(--border)"><span style="color:var(--muted);${st}">${_gpEsc(h.date||'')} · ${_gpEsc(h.receivedBy||'')}${v?' · voided':''}${lg&&!v?' · old entry, not counted':''}</span><span style="font-weight:700;color:var(--accent-success);${st}">+${_gpEsc(h.returnedQty)} ${uL}</span></div>`;}).join('')}</div>`:'';
  const card=document.getElementById('gp-ret-form-card');if(!card)return;
  card.style.display='block';
  card.innerHTML=`<div class="card-title">Record return · ${p.id}</div>
    <div style="background:var(--soft);border-radius:9px;padding:11px 13px;font-size:13.5px;margin-bottom:12px">Sent <b>${sent} ${uL}</b> · already back <b>${back} ${uL}</b> · <b style="color:var(--accent-urgent)">${bal} ${uL}</b> still out. Tolerance ±${tol} ${uL}.</div>
    <div class="form-grid">
      <div class="field"><label for="ret2-date">Return date</label><input id="ret2-date" type="date" value="${_gpDayStr()}"></div>
      <div class="field"><label for="ret2-qty">This load (${uL}) *</label><input id="ret2-qty" type="number" min="0" ${_gpWhole(p)?'step="1" inputmode="numeric"':'step="0.01" inputmode="decimal"'} placeholder="0" oninput="window.gpRetPreview()">${bal>0?`<button type="button" class="gpn-btn gpn-allback" onclick="var q=document.getElementById('ret2-qty');q.value=${bal};window.gpRetPreview()">All back (${bal} ${uL})</button>`:''}</div>
    </div>
    <div id="ret2-preview" style="margin:8px 0"></div>
    <div class="field"><label for="ret2-notes">Notes</label><input id="ret2-notes" placeholder="Optional — e.g. first wash lot"></div>
    <button class="btn-primary" style="margin-top:10px" onclick="window.submitReturn()">Add return</button>
    ${histHtml}`;
  card.scrollIntoView({behavior:'smooth',block:'nearest'});
};
window.gpRetPreview=function(){
  const p=allPasses.find(x=>x.id===_gpRetSelGp);if(!p)return;
  const q=parseFloat(document.getElementById('ret2-qty')?.value)||0;
  const uL=_gpUnitLabel(p);const el=document.getElementById('ret2-preview');if(!el)return;
  if(!q){el.innerHTML='';return;}
  const now=_gpBackState(p,_gpReturnedSoFar(p.id)),ns=_gpBackState(p,now.back+q);
  if(ns.over)el.innerHTML=`<div style="background:var(--accent-urgent-soft);border-radius:8px;padding:9px 11px;font-size:13px;color:var(--accent-urgent)"><b>Too much</b> — only ${Math.max(0,now.outstanding)} ${uL} is outstanding (tolerance ±${ns.tol} ${uL}). This load is ${_gpFmtQ(ns.back-ns.sent)} ${uL} more than was sent, so it will be refused.</div>`;
  else if(ns.full)el.innerHTML=`<div style="background:var(--accent-success-soft);border-radius:8px;padding:9px 11px;font-size:13px;color:var(--accent-success)"><b>Will complete</b> — ${ns.back.toFixed(2)}/${ns.sent} ${uL} back, pass closes.</div>`;
  else el.innerHTML=`<div style="background:var(--accent-warning-soft);border-radius:8px;padding:9px 11px;font-size:13px;color:var(--accent-warning)"><b>Stays open</b> — ${_gpRound2(ns.sent-ns.back).toFixed(2)} ${uL} still out after this load.</div>`;
};

function renderGPPage(){
  const PER=15;
  const total=allPasses.length;
  const pages=Math.max(1,Math.ceil(total/PER));
  if(gpPage>pages)gpPage=pages;
  const slice=allPasses.slice((gpPage-1)*PER,gpPage*PER);
  const body=document.getElementById('gp-list-body');
  const pg=document.getElementById('gp-pagination');
  const lbl=document.getElementById('gp-count-lbl');
  if(!body)return;
  if(lbl)lbl.textContent=total?`(${total} total)`:'';
  const failedPasses=_gpLoadFailedNames(['gatepasses']);
  if(failedPasses.length){body.innerHTML=_gpLoadErrorHtml(failedPasses);if(pg)pg.innerHTML='';return;}
  body.innerHTML=slice.map(_gpPassRowHtml).join('')||'<div class="empty" style="padding:1rem">No gate passes yet.</div>';
  if(pg){
    if(pages<=1){pg.innerHTML='';return;}
    pg.innerHTML=`
      <button onclick="window.gpGotoPage(${gpPage-1})" ${gpPage===1?'disabled':''} style="padding:5px 12px;border:1px solid var(--border);border-radius:6px;background:var(--surface);cursor:pointer;font-size:13px;font-family:inherit;color:var(--text)">← Prev</button>
      <span style="font-size:13px;color:var(--muted)">Page ${gpPage} of ${pages}</span>
      <button onclick="window.gpGotoPage(${gpPage+1})" ${gpPage===pages?'disabled':''} style="padding:5px 12px;border:1px solid var(--border);border-radius:6px;background:var(--surface);cursor:pointer;font-size:13px;font-family:inherit;color:var(--text)">Next →</button>`;
  }
}
window.gpGotoPage=function(n){gpPage=n;renderGPPage();};

// Shared pass-row markup, reused by the Outward list and the Registry.
function _gpPassRowHtml(p){
  const pend=_gpPendingFor('gp',p.id);
  const pendBadge=pend?`<span title="${pend.action==='delete'?'Delete':'Edit'} pending approval" style="display:inline-block;background:var(--accent-warning-soft);color:var(--accent-warning);font-size:11px;font-weight:600;padding:2px 6px;border-radius:4px;margin-left:6px">${pend.action==='delete'?'Delete':'Edit'} pending</span>`:'';
  const isFab=p.gpType==='fabric',isItem=p.gpType==='item';
  const typeBadge=isFab?`<span style="display:inline-block;background:var(--soft);color:var(--cat-notes);font-size:11px;font-weight:600;padding:2px 6px;border-radius:4px;margin-left:6px">Fabric</span>`:(isItem?`<span style="display:inline-block;background:var(--soft);color:var(--cat-boards);font-size:11px;font-weight:600;padding:2px 6px;border-radius:4px;margin-left:6px">Item</span>`:'');
  const reasonBadge=p.gpReason&&p.gpReason!=='other'?`<span style="display:inline-block;background:var(--surface-2);color:var(--muted);font-size:11px;font-weight:600;padding:2px 6px;border-radius:4px;margin-left:6px">${_gpEsc(GP_REASON_LABEL[p.gpReason]||p.gpReason)}</span>`:'';
  const retBadge=p.expectReturn?(()=>{const st=_gpReturnStatus(p);const c=st==='Overdue'?'#dc2626':(st==='Partial'?'#92400e':'#6b7280');const b=st==='Overdue'?'#fee2e2':(st==='Partial'?'#fef3c7':'#f3f4f6');return `<span style="display:inline-block;background:${b};color:${c};font-size:11px;font-weight:700;padding:2px 6px;border-radius:4px;margin-left:6px">${st}</span>`;})():(p.returnStatus==='Complete'?`<span style="display:inline-block;background:var(--accent-success-soft);color:var(--accent-success);font-size:11px;font-weight:700;padding:2px 6px;border-radius:4px;margin-left:6px">Returned</span>`:(p.closedShort?`<span style="display:inline-block;background:var(--surface-2);color:var(--muted);font-size:11px;font-weight:700;padding:2px 6px;border-radius:4px;margin-left:6px">Closed short</span>`:''));
  const qtyLabel=isFab?`${p.fabricQty||0} ${_gpUnitLabel(p)}${p.rollsCount?` · ${p.rollsCount} rolls`:''}`:(isItem?`${(p.assetItems||[]).length} item${(p.assetItems||[]).length===1?'':'s'}`:`${p.totalUnits||0} ${_gpUnitLabel(p)}`);
  const voidBadge=p.voided?`<span class="gpe-chip-void">Void</span>`:'';
  return`<div class="gpe-row${p.voided?' gpe-void':''}" style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border);flex-wrap:wrap;gap:8px">
    <div class="gpe-main"${typeof gpnOpenAttr==='function'?gpnOpenAttr(p.id):''}><div style="font-weight:700;color:var(--red);font-size:12px">${p.id}${voidBadge}${typeBadge}${reasonBadge}${p.voided?'':retBadge}${pendBadge}</div><div style="font-size:14px;font-weight:500">${_gpEsc(p.article||'—')}${p.spec?` <span style="font-weight:400;color:var(--muted)">· ${_gpEsc(p.spec)}</span>`:''}</div><div style="font-size:12px;color:var(--muted)">${_gpEsc(p.name||'—')} · ${_gpEsc(p.date||'')}${p.time?' '+_gpEsc(p.time):''} · ${typeof gppDestHtml==='function'?gppDestHtml(p.dest,p):_gpEsc(p.dest||'—')}</div></div>
    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><div style="text-align:right;font-size:13px;color:var(--muted);font-weight:500">${qtyLabel}</div>
    ${p.voided?'':`<button class="btn-pdf" onclick="window.generateGPPdf('${p.id}')">${typeof gpnIcon==='function'?gpnIcon('printer',15):''}PDF</button>`}
    ${typeof gpeRowButtonsHtml==='function'?gpeRowButtonsHtml(p):(_gpCanManage()?`<button onclick="window.editGP('${p.id}')" style="padding:4px 10px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text);font-size:12px;cursor:pointer;font-family:inherit">Edit</button>`:'')}
    </div>
    ${typeof gpeVoidLineHtml==='function'&&p.voided?`<div style="flex-basis:100%">${gpeVoidLineHtml(p)}</div>`:''}
    ${(()=>{const a=_gpActionsHtml(p);return a?`<div style="flex-basis:100%">${a}</div>`:'';})()}
  </div>`;
}

// ── Registry: every pass in one searchable, filterable, exportable place ──
let _gpRegQ='',_gpRegType='all',_gpRegReason='all',_gpRegIssuer='all',_gpRegFrom='',_gpRegTo='',_gpRegPage=1,_gpRegPer=25;
function renderGPRegistry(){
  const issuers=[...new Set(allPasses.map(p=>p.issuer||p.name).filter(Boolean))].sort();
  return`<div class="card"><div class="card-title">Gate pass registry <span id="gp-reg-count" style="font-weight:400;color:var(--muted);font-size:13px"></span></div>
    <input id="gp-reg-search" value="${_gpRegQ.replace(/"/g,'&quot;')}" oninput="window.gpRegSearch(this.value)" placeholder="Search GP #, article, spec, PO, destination, person…" style="width:100%;padding:9px 12px;border:1px solid var(--border);border-radius:8px;font-size:14px;font-family:inherit;outline:none;margin-bottom:10px">
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
      <div class="field" style="margin:0;min-width:130px"><label>Type</label>
        <select onchange="window.gpRegSet('type',this.value)" style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;background:var(--surface-2);color:var(--text);font-family:inherit;width:100%">
          ${[['all','All types'],['fabric','Fabric'],['garments','Garments'],['item','Item / asset']].map(([v,l])=>`<option value="${v}"${_gpRegType===v?' selected':''}>${l}</option>`).join('')}
        </select></div>
      <div class="field" style="margin:0;min-width:150px"><label>Reason</label>
        <select onchange="window.gpRegSet('reason',this.value)" style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;background:var(--surface-2);color:var(--text);font-family:inherit;width:100%">
          ${[['all','All reasons'],['process','For process'],['return_vendor','Return to vendor'],['sale','Sale'],['other','Other']].map(([v,l])=>`<option value="${v}"${_gpRegReason===v?' selected':''}>${l}</option>`).join('')}
        </select></div>
      <div class="field" style="margin:0;min-width:150px"><label>Issued by</label>
        <select onchange="window.gpRegSet('issuer',this.value)" style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;background:var(--surface-2);color:var(--text);font-family:inherit;width:100%">
          <option value="all"${_gpRegIssuer==='all'?' selected':''}>Everyone</option>
          ${issuers.map(i=>`<option value="${_gpEsc(i)}"${_gpRegIssuer===i?' selected':''}>${_gpEsc(i)}</option>`).join('')}
        </select></div>
      <div class="field" style="margin:0;min-width:130px"><label>From date</label><input type="date" value="${_gpRegFrom}" onchange="window.gpRegSet('from',this.value)" style="padding:7px 9px;border:1px solid var(--border);border-radius:8px;font-size:13px;background:var(--surface-2);color:var(--text);font-family:inherit;width:100%"></div>
      <div class="field" style="margin:0;min-width:130px"><label>To date</label><input type="date" value="${_gpRegTo}" onchange="window.gpRegSet('to',this.value)" style="padding:7px 9px;border:1px solid var(--border);border-radius:8px;font-size:13px;background:var(--surface-2);color:var(--text);font-family:inherit;width:100%"></div>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
      <div style="display:flex;gap:8px;align-items:center">
        <button class="btn-outline" style="font-size:13px;padding:6px 12px" onclick="window.gpRegClear()">Clear filters</button>
        <label style="font-size:12px;color:var(--muted)">Per page
          <select onchange="window.gpRegSet('per',this.value)" style="margin-left:4px;padding:4px 6px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
            ${[25,50,100,200].map(n=>`<option value="${n}"${_gpRegPer===n?' selected':''}>${n}</option>`).join('')}
          </select></label>
      </div>
      <button class="btn-outline" style="font-size:13px;padding:6px 14px" onclick="window.gpRegExport()">⬇ Export Excel</button>
    </div>
    <div id="gp-reg-chips"></div>
    <div id="gp-reg-body"></div>
    <div id="gp-reg-pager" style="display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--border);margin-top:4px"></div>
  </div><div style="height:80px"></div>`;
}
function _gpRegFiltered(){
  const q=_gpRegQ.toLowerCase().trim();
  return allPasses.filter(p=>{
    if(_gpRegType!=='all'&&(p.gpType||'garments')!==_gpRegType)return false;
    if(_gpRegReason!=='all'&&(p.gpReason||'other')!==_gpRegReason)return false;
    if(_gpRegIssuer!=='all'&&(p.issuer||p.name)!==_gpRegIssuer)return false;
    if(_gpRegFrom&&(p.date||'')<_gpRegFrom)return false;
    if(_gpRegTo&&(p.date||'')>_gpRegTo)return false;
    if(q){const hay=`${p.id||''} ${p.article||''} ${p.spec||''} ${p.dest||''} ${p.name||''} ${p.issuer||''} ${p.poId||''} ${p.sourceVendor||''} ${GP_REASON_LABEL[p.gpReason]||''} ${p.gpType||''}`.toLowerCase();if(!hay.includes(q))return false;}
    return true;
  }).sort((a,b)=>(b.ts||0)-(a.ts||0));
}
function _gpRegRender(){
  const body=document.getElementById('gp-reg-body');if(!body)return;
  const chipHost=document.getElementById('gp-reg-chips');if(chipHost)chipHost.innerHTML=typeof gpnRegChipsHtml==='function'?gpnRegChipsHtml():'';
  const failedPasses=_gpLoadFailedNames(['gatepasses']);
  if(failedPasses.length){body.innerHTML=_gpLoadErrorHtml(failedPasses);const pg0=document.getElementById('gp-reg-pager');if(pg0)pg0.innerHTML='';return;}
  const all=_gpRegFiltered();
  const total=all.length;
  const pages=Math.max(1,Math.ceil(total/_gpRegPer));
  if(_gpRegPage>pages)_gpRegPage=pages;
  const slice=all.slice((_gpRegPage-1)*_gpRegPer,_gpRegPage*_gpRegPer);
  const cnt=document.getElementById('gp-reg-count');if(cnt)cnt.textContent=`(${total} match${total===1?'':'es'} of ${typeof gpnAllCount==='function'?gpnAllCount():allPasses.length})`;
  body.innerHTML=slice.map(_gpPassRowHtml).join('')||'<div class="empty" style="padding:20px;text-align:center">No passes match these filters.</div>';
  const pg=document.getElementById('gp-reg-pager');if(!pg)return;
  if(pages<=1){pg.innerHTML='';return;}
  const btn=(n,l,dis,cur)=>`<button onclick="window.gpRegGoto(${n})" ${dis?'disabled':''} style="padding:5px 11px;border:1px solid ${cur?'#111':'var(--border)'};border-radius:6px;background:${cur?'var(--dark)':'var(--surface)'};color:${cur?'var(--on-dark)':'var(--text)'};cursor:pointer;font-size:13px;font-family:inherit">${l}</button>`;
  let nums='';const from=Math.max(1,_gpRegPage-2),to=Math.min(pages,_gpRegPage+2);
  if(from>1)nums+=btn(1,'1',false,false)+(from>2?'<span style="color:var(--muted)">…</span>':'');
  for(let n=from;n<=to;n++)nums+=btn(n,String(n),false,n===_gpRegPage);
  if(to<pages)nums+=(to<pages-1?'<span style="color:var(--muted)">…</span>':'')+btn(pages,String(pages),false,false);
  pg.innerHTML=`${btn(_gpRegPage-1,'← Prev',_gpRegPage===1,false)}${nums}${btn(_gpRegPage+1,'Next →',_gpRegPage===pages,false)}
    <span style="font-size:13px;color:var(--muted);margin-left:6px">go to <input type="number" min="1" max="${pages}" value="${_gpRegPage}" onchange="window.gpRegGoto(parseInt(this.value)||1)" style="width:52px;padding:4px;border:1px solid var(--border);border-radius:6px;font-size:13px;text-align:center;font-family:inherit"></span>`;
}
let _gpRegTo2=null;
window.gpRegSearch=function(v){_gpRegQ=v||'';_gpRegPage=1;clearTimeout(_gpRegTo2);_gpRegTo2=setTimeout(()=>{_gpRegRender();const i=document.getElementById('gp-reg-search');if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length);}},160);};
window.gpRegSet=function(k,v){if(k==='type')_gpRegType=v;else if(k==='reason')_gpRegReason=v;else if(k==='issuer')_gpRegIssuer=v;else if(k==='from')_gpRegFrom=v;else if(k==='to')_gpRegTo=v;else if(k==='per')_gpRegPer=parseInt(v)||25;_gpRegPage=1;_gpRegRender();};
window.gpRegGoto=function(n){_gpRegPage=Math.max(1,n);_gpRegRender();};
window.gpRegClear=function(){_gpRegQ='';_gpRegType='all';_gpRegReason='all';_gpRegIssuer='all';_gpRegFrom='';_gpRegTo='';_gpRegPage=1;const el=document.getElementById('gp-pane-registry')||document.getElementById('gp-tab-content');if(el){el.innerHTML=renderGPRegistry();_gpRegRender();}};
window.gpRegExport=async function(){
  const rows=_gpRegFiltered();
  if(!rows.length){showToast('Nothing to export.',true);return;}
  const header=['Date','Time','GP','Type','Reason','Article','Spec','PO','Destination','Qty','Unit','Rolls','Boras','Expected back','Return status','Issued by','Status'];
  const aoa=[header,...rows.map(p=>{
    const isFab=p.gpType==='fabric',isItem=p.gpType==='item';
    const qty=isFab?(p.fabricQty||0):(isItem?(p.totalUnits||0):(p.totalUnits||0));
    const unit=isItem?'qty':_gpUnitLabel(p);
    const retSt=p.expectReturn?_gpReturnStatus(p):(p.returnStatus||'');
    return [p.date||'',p.time||'',p.id||'',p.gpType||'garments',GP_REASON_LABEL[p.gpReason]||p.gpReason||'',p.article||'',p.spec||'',p.poId||'',p.dest||'',qty,unit,p.rollsCount||'',p.boras||'',p.expectedBack||'',retSt,p.issuer||p.name||'',p.voided?'Void: '+(p.voided.reason||''):''];
  })];
  if(await _fabXlsx(aoa,'Gate Passes','gate-pass-registry'))showToast('Exported ✓');
};
window.setDest=function(v){document.getElementById('gp-dest').value=v;};
// Garments go out in BUNDLES (like cutting): per size, one number per bundle
// e.g. "9-8-6-7" → 4 bundles, 30 pcs. Same model as the fabric Issue.
let _gpSizes=[{size:'',bundles:''}];
function _gpParseBundles(str){return typeof _fabParseBundles==='function'?_fabParseBundles(str):String(str==null?'':str).split(/[^0-9.]+/).map(x=>parseFloat(x)).filter(x=>!isNaN(x)&&x>0);}
function _gpSyncSizesFromDOM(){
  const rows=document.querySelectorAll('#gp-sizes .gps-row');
  if(!rows.length)return;
  _gpSizes=Array.from(rows).map(r=>({size:r.querySelector('.gps-size')?.value||'',bundles:r.querySelector('.gps-bundles')?.value||''}));
}
function _gpRenderSizes(){
  const el=document.getElementById('gp-sizes');if(!el)return;
  if(!_gpSizes.length)_gpSizes=[{size:'',bundles:''}];
  el.innerHTML=`<div style="display:grid;grid-template-columns:1fr 2.2fr .8fr .9fr 32px;gap:8px;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);padding:0 2px 6px"><span>Size</span><span>Bundles</span><span style="text-align:center">Count</span><span style="text-align:right">Qty</span><span></span></div>`+
    _gpSizes.map((s,i)=>{const arr=_gpParseBundles(s.bundles);const q=arr.reduce((a,b)=>a+b,0);
      return`<div class="gps-row" style="display:grid;grid-template-columns:1fr 2.2fr .8fr .9fr 32px;gap:8px;align-items:center;margin-bottom:8px">
        <input class="gps-size" value="${_gpEsc(s.size)}" placeholder="e.g. M" oninput="window.gpRecalc()" style="margin:0;font-size:16px;padding:9px 10px;border:1px solid var(--border);border-radius:8px;box-sizing:border-box">
        <input class="gps-bundles" value="${_gpEsc(s.bundles)}" placeholder="9-8-6-7" oninput="window.gpRecalc()" style="margin:0;font-size:16px;padding:9px 10px;border:1px solid var(--border);border-radius:8px;box-sizing:border-box">
        <span class="gps-nb" style="text-align:center;font-weight:700;font-size:15px;color:var(--muted)">${arr.length||'—'}</span>
        <span class="gps-qty" style="text-align:right;font-weight:800;font-size:17px">${q?q.toLocaleString():'—'}</span>
        <button type="button" onclick="window.gpRemoveSize(${i})" title="Remove" aria-label="Remove this size" style="background:none;border:none;color:var(--accent-urgent);cursor:pointer;font-size:21px;padding:0;line-height:1;min-width:32px;min-height:34px">×</button>
      </div>`;}).join('');
  window.gpRecalc();
}
window.gpAddSize=function(){_gpSyncSizesFromDOM();_gpSizes.push({size:'',bundles:''});_gpRenderSizes();};
window.gpRemoveSize=function(i){_gpSyncSizesFromDOM();_gpSizes.splice(i,1);if(!_gpSizes.length)_gpSizes=[{size:'',bundles:''}];_gpRenderSizes();};
window.gpRecalc=function(){
  let tot=0,tb=0;
  document.querySelectorAll('#gp-sizes .gps-row').forEach(r=>{
    const arr=_gpParseBundles(r.querySelector('.gps-bundles')?.value);const q=arr.reduce((a,b)=>a+b,0);
    tot+=q;tb+=arr.length;
    const nc=r.querySelector('.gps-nb');if(nc)nc.textContent=arr.length||'—';
    const qc=r.querySelector('.gps-qty');if(qc)qc.textContent=q?q.toLocaleString():'—';
  });
  const tu=document.getElementById('gp-t-units');if(tu)tu.textContent=tot.toLocaleString()+' '+((document.getElementById('gp-qty-unit')||{}).value||'pcs');
  const tbd=document.getElementById('gp-t-bundles');if(tbd)tbd.textContent=tb.toLocaleString();
  if(window.gpSaleRecalc)window.gpSaleRecalc();
};

window.onGPTypeChange=function(){
  const t=document.getElementById('gp-type')?.value||'garments';
  _gpType=t;const kind=_gpTypeKind(t);
  const garmCard=document.getElementById('gp-garments-card');
  const fabCard=document.getElementById('gp-fabric-card');
  const itemCard=document.getElementById('gp-item-card');
  if(garmCard)garmCard.style.display=(kind==='garments')?'block':'none';
  if(fabCard)fabCard.style.display=(kind==='fabric')?'block':'none';
  if(itemCard)itemCard.style.display=(kind==='item')?'block':'none';
  if(kind==='fabric'){
    const unit=t==='fabric_m'?'meters':'kg';
    const lblEl=document.getElementById('gp-fab-unit-label');if(lblEl)lblEl.textContent=unit==='kg'?'weight (kg)':'length (meters)';
    const totLblEl=document.getElementById('gp-fab-tot-label');if(totLblEl)totLblEl.textContent=unit==='kg'?'weight':'length';
    if(!allFabricInventory.length&&_gpFabStock.state!=='ok')_gpLoadFabStock();
    _populateFabStockSelect(unit);
    _gpOutwardFabRolls=[];
    const w=document.getElementById('gp-fab-rolls-pick-wrap');if(w)w.innerHTML='';
    window.gpFabRecalc();
  }
  if(kind==='item'){const b=document.getElementById('gp-item-body');if(b&&!b.children.length){window.addGPItemRow();window.addGPItemRow();}}
  // Never fall back to a first reason: a reason that is not offered for this type
  // is cleared and the person chooses again (the old default "Other" is what made
  // returnable passes unreturnable).
  if(!_gpReasonOpts(t,_gpWillBack).some(o=>o[0]===_gpReason))_gpReason=_gpAutoReason(t,_gpWillBack);
  _gpRenderReasonChips();_gpApplyReasonFields();
};

// The reasons on offer for a pass type once "will it come back" is chosen ([] before).
function _gpReasonOpts(type,will){
  const kind=_gpTypeKind(type||_gpType);
  const by=GP_REASON_BY_WILL[kind]||GP_REASON_BY_WILL.garments;
  return (will==='yes'||will==='no')?by[will]:[];
}
// A choice with exactly one possible reason takes it; "Will come back" starts on
// "For process" (the common case, and the one that re-adds returned fabric to
// stock). "Will not come back" with several reasons makes the person pick.
function _gpAutoReason(type,will){
  const o=_gpReasonOpts(type,will);
  if(o.length===1)return o[0][0];
  if(will==='yes'&&o.some(x=>x[0]==='process'))return'process';
  return'';
}
function _gpChipHtml(on,onclick,label){
  return`<button type="button" onclick="${onclick}" aria-pressed="${on?'true':'false'}" style="border:1px solid ${on?'#111':'var(--border)'};background:${on?'var(--dark)':'var(--surface)'};color:${on?'var(--on-dark)':'var(--text)'};border-radius:999px;padding:7px 14px;font-size:13px;cursor:pointer;font-family:inherit;min-height:34px">${label}</button>`;
}
function _gpRenderReasonChips(){
  const wb=document.getElementById('gp-willback-chips');
  if(wb)wb.innerHTML=GP_WILL_OPTS.map(([v,l])=>_gpChipHtml(_gpWillBack===v,"window.gpSetWillBack('"+v+"')",l)).join('');
  const host=document.getElementById('gp-reason-chips');if(!host)return;
  const opts=_gpReasonOpts(_gpType,_gpWillBack);
  if(!opts.length){host.innerHTML='<span style="font-size:13px;color:var(--muted)">Choose whether it will come back first.</span>';return;}
  host.innerHTML=opts.map(([v,l])=>_gpChipHtml(_gpReason===v,"window.gpSetReason('"+v+"')",l)).join('');
}
window.gpSetWillBack=function(w){
  if(w!=='yes'&&w!=='no')return;
  _gpWillBack=w;
  if(!_gpReasonOpts(_gpType,w).some(o=>o[0]===_gpReason))_gpReason=_gpAutoReason(_gpType,w);
  const f=document.getElementById('gp-willback-field');if(f&&f.style)f.style.outline='';
  _gpRenderReasonChips();_gpApplyReasonFields();
};
window.gpSetReason=function(r){
  if(!_gpReasonOpts(_gpType,_gpWillBack).some(o=>o[0]===r))return;
  _gpReason=r;_gpRenderReasonChips();_gpApplyReasonFields();
};

function _gpApplyReasonFields(){
  const kind=_gpTypeKind(_gpType);
  const vend=document.getElementById('gp-vendor-field');
  const exp=document.getElementById('gp-expback-field');
  const sale=document.getElementById('gp-sale-card');
  if(vend)vend.style.display=(_gpReason==='return_vendor'&&kind==='fabric')?'block':'none';
  if(exp){
    exp.style.display=(_gpWillBack==='yes')?'block':'none';
    const inp=document.getElementById('gp-exp-back');
    if(inp&&_gpWillBack==='yes'&&!inp.value){if(typeof gplAddDays==='function')inp.value=gplAddDays(_gpDayStr(),7);else{const d=new Date();d.setDate(d.getDate()+7);inp.value=_gpDayStr(d);}}
  }
  const showSale=(_gpReason==='sale');
  if(sale){sale.style.display=showSale?'block':'none';if(showSale)_gpPopulateSaleAccounts();}
  const unitEl=document.getElementById('gp-sale-unit');if(unitEl)unitEl.textContent=(kind==='fabric')?(_gpType==='fabric_m'?'meter':'kg'):(kind==='item'?'item':'pc');
  const btn=document.getElementById('gp-submit-btn');if(btn)btn.textContent=showSale?'Submit pass + print bill':'Submit gate pass';
  if(window.gpSaleRecalc)window.gpSaleRecalc();
}

window.addGPItemRow=function(name='',qty='',returnable=false){
  _gpItemIdx++;const id='gpi'+_gpItemIdx;const tb=document.getElementById('gp-item-body');if(!tb)return;
  const tr=document.createElement('tr');tr.id=id;tr.style.borderBottom='1px solid #f5f5f5';
  tr.innerHTML=`<td style="padding:4px 8px"><input type="text" value="${_gpEsc(name)}" placeholder="e.g. Office table" style="width:100%;border:none;border-bottom:1px solid var(--border);padding:5px 4px;font-size:14px;background:transparent;color:var(--text);outline:none" oninput="window.gpSaleRecalc&&window.gpSaleRecalc()"></td>
    <td style="padding:4px 8px"><input type="number" min="0" value="${qty}" placeholder="1" style="width:70px;border:none;border-bottom:1px solid var(--border);padding:5px 4px;font-size:14px;background:transparent;color:var(--text);outline:none" oninput="window.gpSaleRecalc&&window.gpSaleRecalc()"></td>
    <td style="padding:4px 8px;text-align:center"><input type="checkbox" class="gp-item-ret" ${returnable?'checked':''} style="width:15px;height:15px;cursor:pointer"></td>
    <td><button onclick="document.getElementById('${id}').remove()" style="background:none;border:none;color:var(--muted);font-size:17px;cursor:pointer;padding:2px 6px">×</button></td>`;
  tb.appendChild(tr);
};

function _gpPopulateSaleAccounts(){
  const sel=document.getElementById('gp-sale-acc');if(!sel||sel.dataset.filled)return;
  // Store Accounts (js/store-accounts.js) holds Cash and several banks; a
  // fabric sale is offered the ones marked for sales (Cash, MCB) — the same two
  // as before the GROOVY MCB and UBL books were added (Oct 2026).
  const accs=(typeof _acctSaleAccounts==='function')?_acctSaleAccounts().map(a=>({_id:a.key,label:a.label})):[{_id:'cash',label:'Cash in hand'},{_id:'mcb',label:'MCB Bank'}];
  sel.innerHTML=accs.map(a=>`<option value="${a._id||a.key}">${_gpEsc(a.label||a.key)}</option>`).join('');
  sel.dataset.filled='1';
}

window.gpSaleRecalc=function(){
  const kind=_gpTypeKind(_gpType);let qty=0;
  if(kind==='fabric')qty=parseFloat(document.getElementById('gp-fab-qty')?.value)||0;
  else if(kind==='garments')document.querySelectorAll('#gp-sizes .gps-row').forEach(r=>{qty+=_gpParseBundles(r.querySelector('.gps-bundles')?.value).reduce((a,b)=>a+b,0);});
  else document.querySelectorAll('#gp-item-body tr').forEach(r=>{const i=r.querySelectorAll('input');qty+=parseFloat(i[1]?.value)||0;});
  const rate=parseFloat(document.getElementById('gp-sale-rate')?.value)||0;
  const tot=Math.round(qty*rate);
  const el=document.getElementById('gp-sale-total');if(el)el.textContent='Rs '+tot.toLocaleString('en-US');
  return tot;
};

// Some logins never load the fabric stock at sign-in, and an empty copy read as "no fabric in stock".
// So the first time Fabric is chosen with nothing in hand, read it once; until then say what is happening.
let _gpFabStock={state:'',err:''};   // '' | 'loading' | 'ok' | 'error'
async function _gpLoadFabStock(){
  if(_gpFabStock.state==='loading')return;
  _gpFabStock={state:'loading',err:''};
  try{
    const snap=await getDocs(collection(db,'fabric_inventory'));
    if(snap.metadata&&snap.metadata.fromCache&&!snap.docs.length)throw new Error('no connection');
    allFabricInventory=snap.docs.map(d=>({...d.data(),_id:d.id}));
    _gpFabStock.state='ok';
  }catch(e){_gpFabStock={state:'error',err:String(e&&e.message||e)};showToast('The fabric stock could not be loaded: '+_gpFabStock.err+'. Choose the pass type again to retry.',true);}
  if(_gpTypeKind(_gpType)==='fabric'){const sel=document.getElementById('gp-fab-stock');if(sel&&!sel.value)_populateFabStockSelect(_gpType==='fabric_m'?'meters':'kg');}
}
function _populateFabStockSelect(unit){
  const sel=document.getElementById('gp-fab-stock');
  if(!sel)return;
  if(!allFabricInventory.length&&_gpFabStock.state!=='ok'){
    sel.innerHTML=`<option value="">${_gpFabStock.state==='error'?'Could not load the fabric stock. Choose the pass type again.':'Loading the fabric in stock…'}</option>`;
    return;
  }
  const stocks=allFabricInventory.filter(s=>_gpUnitNorm(s.unit)===_gpUnitNorm(unit)&&(s.totalWeight||0)>0);
  sel.innerHTML=`<option value="">— pick a fabric in stock —</option>`+
    stocks.map(s=>`<option value="${_gpEsc(s._id)}">${_gpEsc(s.fabType)} · ${_gpEsc(s.gsm||0)}gsm · ${_gpEsc(s.color)} — ${_gpEsc(s.totalWeight)} ${_gpEsc(s.unit||'kg')} · ${_gpEsc(s.rollsCount||0)} rolls</option>`).join('');
  if(!stocks.length){sel.innerHTML+=`<option disabled>No fabric in stock for this unit</option>`;}
}

window.onGPFabStockPick=function(){
  const key=document.getElementById('gp-fab-stock')?.value||'';
  const wrap=document.getElementById('gp-fab-rolls-pick-wrap');
  _gpOutwardFabRolls=[];
  if(!key||!wrap){if(wrap)wrap.innerHTML='';window.gpFabRecalc();return;}
  const stock=allFabricInventory.find(s=>s._id===key);
  if(!stock){wrap.innerHTML='';window.gpFabRecalc();return;}
  const inStock=(stock.rolls||[]).filter(r=>r.status==='in_stock');
  if(!inStock.length){wrap.innerHTML='<div style="font-size:13px;color:var(--muted);padding:8px">No in-stock rolls.</div>';window.gpFabRecalc();return;}
  wrap.innerHTML=`<label>Select rolls to issue (${inStock.length} in stock)</label>
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;max-height:240px;overflow-y:auto;padding:8px;background:var(--surface-2);border:1px solid var(--border);border-radius:8px">
      ${inStock.map(r=>`<label style="display:inline-flex;align-items:center;gap:6px;background:var(--surface);border:1px solid var(--border);border-radius:6px;padding:6px 10px;font-size:13px;cursor:pointer">
        <input type="checkbox" data-roll="${_gpEsc(r.rollCode)}" data-weight="${r.weight||0}" onchange="window.onGPFabRollToggle()" style="margin:0">
        <span style="font-weight:700;letter-spacing:.04em">${_gpEsc(r.rollCode)}</span>
        <span style="color:var(--muted)">${r.weight||0} ${_gpEsc(stock.unit||'kg')}</span>
      </label>`).join('')}
    </div>
    <div style="margin-top:6px;display:flex;gap:6px">
      <button type="button" onclick="window.gpFabRollSelectAll(true)" style="font-size:12px;padding:4px 10px;border:1px solid var(--border);border-radius:6px;background:var(--surface);cursor:pointer;font-family:inherit">Select all</button>
      <button type="button" onclick="window.gpFabRollSelectAll(false)" style="font-size:12px;padding:4px 10px;border:1px solid var(--border);border-radius:6px;background:var(--surface);cursor:pointer;font-family:inherit">Clear</button>
    </div>`;
  window.gpFabRecalc();
};

window.gpFabRollSelectAll=function(check){
  document.querySelectorAll('#gp-fab-rolls-pick-wrap input[type=checkbox]').forEach(cb=>{cb.checked=!!check;});
  window.onGPFabRollToggle();
};

window.onGPFabRollToggle=function(){
  _gpOutwardFabRolls=[];
  let totQty=0;
  document.querySelectorAll('#gp-fab-rolls-pick-wrap input[type=checkbox]:checked').forEach(cb=>{
    const code=cb.dataset.roll;const w=parseFloat(cb.dataset.weight)||0;
    _gpOutwardFabRolls.push({rollCode:code,weight:w});totQty+=w;
  });
  const qtyInp=document.getElementById('gp-fab-qty');if(qtyInp)qtyInp.value=totQty.toFixed(2);
  const rollsInp=document.getElementById('gp-fab-rolls');if(rollsInp)rollsInp.value=_gpOutwardFabRolls.length;
  window.gpFabRecalc();if(window.gpSaleRecalc)window.gpSaleRecalc();
};

window.gpFabRecalc=function(){
  const t=document.getElementById('gp-type')?.value||'garments';
  const unit=t==='fabric_m'?'meters':'kg';
  const qty=parseFloat(document.getElementById('gp-fab-qty')?.value)||0;
  const rolls=parseInt(document.getElementById('gp-fab-rolls')?.value)||0;
  const tot=document.getElementById('gp-fab-tot-display');
  const rollsDisp=document.getElementById('gp-fab-rolls-display');
  if(tot)tot.textContent=qty.toFixed(2)+' '+unit;
  if(rollsDisp)rollsDisp.textContent=String(rolls);
};

// ── Submit an outward gate pass ──────────────────────────────────────────
// window.submitGP() — signature unchanged (no parameters).
//   • ONE submit at a time (audit B4). The button is disabled and a second
//     tap / Enter while a pass is still being saved is ignored; it used to
//     mint a second number, write a second pass and post a sale to Store
//     Accounts twice. A 30s failsafe frees the guard if the network hangs.
//   • A FABRIC pass is committed ATOMICALLY with its stock decrement: the
//     pass document rides in the SAME Firestore transaction as the roll
//     removal (extraWrites), exactly as the Fabric Issue screen does. It used
//     to be setDoc(pass) THEN _fabInvUpsert(), so a failure between them left
//     a pass in the registry with its rolls still in stock. If any picked roll
//     is no longer issuable (someone issued it first) the transaction aborts —
//     no pass, no stock change, an error that names the rolls (audit B2/B4).
//   • The GP number is minted INSIDE the transaction that writes the pass (and,
//     for a fabric pass, takes the rolls) — mintNextIdInTx / createWithNextId
//     (js/shared.js), floored at the highest GP on file — so a form that is
//     refused, a roll that is gone, or a write that fails spends no number and
//     leaves counters/main unchanged (the audit's B12 shape, Oct 2026).
let _gpSubmitBusy=false,_gpSubmitTimer=null,_gpSubmitTok=0;
// Point at the field a refused submit is about (outline + scroll). Never throws.
function _gpFlagField(id){
  try{const f=document.getElementById(id);if(!f)return;if(f.style)f.style.outline='2px solid var(--accent-urgent)';if(typeof f.scrollIntoView==='function')f.scrollIntoView({behavior:'smooth',block:'center'});}catch(x){}
}
// Start a submit: returns a token, or 0 when one is already in flight. The
// token is what releases the guard, so a late finish of an OLD submit (after the
// failsafe freed it) can never free the guard of a newer one.
function _gpSubmitStart(){
  if(_gpSubmitBusy)return 0;
  _gpSubmitBusy=true;const tok=++_gpSubmitTok;
  const btn=document.getElementById('gp-submit-btn');if(btn)btn.disabled=true;
  clearTimeout(_gpSubmitTimer);
  _gpSubmitTimer=setTimeout(()=>_gpSubmitEnd(tok),30000);   // failsafe: a hung request must not strand the button forever
  return tok;
}
function _gpSubmitEnd(tok){
  if(tok!==_gpSubmitTok)return;
  _gpSubmitBusy=false;clearTimeout(_gpSubmitTimer);_gpSubmitTimer=null;
  const btn=document.getElementById('gp-submit-btn');if(btn)btn.disabled=!!_gpIssuedOpen();
}
// This form has just issued a pass and still shows it: a second press would make the same pass again (js/gp-nav.js).
const _gpIssuedOpen=()=>typeof gpnIssuedOpen==='function'?gpnIssuedOpen():'';
window.submitGP=async function(){
  const issued=_gpIssuedOpen();
  if(issued){showToast(issued+' is already issued. For one more pass press "Add another article".',true);return;}
  const tok=_gpSubmitStart();
  if(!tok)return;
  try{await _gpSubmitRun();}
  finally{_gpSubmitEnd(tok);}
};

async function _gpSubmitRun(){
  const article=document.getElementById('gp-article')?.value.trim(),dest=document.getElementById('gp-dest')?.value.trim();
  const spec=document.getElementById('gp-spec')?.value.trim()||'';
  const type=document.getElementById('gp-type')?.value||'garments';
  const kind=_gpTypeKind(type);
  // "Will this come back?" comes FIRST and is required: nothing is read, checked or
  // written until the person has answered it (expectReturn is set from it, below).
  const will=_gpWillBack;
  if(will!=='yes'&&will!=='no'){_gpFlagField('gp-willback-field');showToast('Choose whether this will come back: "Will come back" or "Will not come back".',true);return;}
  const reason=_gpReason;
  if(!_gpReasonOpts(type,will).some(o=>o[0]===reason)){_gpFlagField('gp-reason-field');showToast('Choose the reason for this pass.',true);return;}
  const comeBack=(will==='yes');
  const isSale=reason==='sale';
  const cust=document.getElementById('gp-sale-cust')?.value.trim()||'';
  if(!article){showToast('Article / description required.',true);return;}
  if(isSale){if(!cust){showToast('Customer name required for a sale.',true);return;}}
  else if(!dest){showToast('Destination required.',true);return;}
  if(kind!=='item'&&!spec){showToast('Specification is required.',true);return;}
  if(reason==='return_vendor'&&kind==='fabric'&&!(document.getElementById('gp-src-vendor')?.value.trim())){showToast('Enter the vendor to return to.',true);return;}
  // Stage 7: the date rule again at submit (the form's min / max only guide): anyone back to backdateDays, older only the party list, never future.
  const dateMsg=typeof gpnDateCheck==='function'?gpnDateCheck(document.getElementById('gp-date')?.value):'';
  if(dateMsg){_gpFlagField('gp-date');showToast(dateMsg,true);return;}
  try{
    // ── 1. read + validate the form. Nothing is written and no number is minted yet. ──
    const expectedBack=comeBack?(document.getElementById('gp-exp-back')?.value||''):'';
    const outDay=document.getElementById('gp-date')?.value||'';
    if(expectedBack&&outDay&&expectedBack<outDay){_gpFlagField('gp-expback-field');showToast('"Expected back" is before the day the pass goes out. Correct the date.',true);return;}
    const destFinal=isSale?(cust||dest):dest;
    const baseFields={ts:Date.now(),name:session.name,issuer:session.name,article,spec,dest:destFinal,date:document.getElementById('gp-date')?.value,time:document.getElementById('gp-time')?.value,purpose:document.getElementById('gp-purpose')?.value?.trim()||'',gpReason:reason,willComeBack:comeBack,expectedBack};
    // Stage 7 optional fields: written only when filled, so a pass without them is exactly the old shape.
    [['vehicleNo','gp-vehicle',30],['carrierName','gp-carrier',80],['receiverName','gp-receiver',80],['notes','gp-notes',500]].forEach(([k,id,max])=>{const v=(document.getElementById(id)?.value||'').trim().slice(0,max);if(v)baseFields[k]=v;});
    if(typeof gpnTripId==='function')baseFields.tripId=gpnTripId();
    if(typeof gpnPartyIdFor==='function'&&!(reason==='sale')){const pid=gpnPartyIdFor(destFinal);if(pid)baseFields.partyId=pid;}
    let kindFields,fab=null;
    if(kind==='fabric'){
      const fabUnit=type==='fabric_m'?'meters':'kg';
      const stockKey=document.getElementById('gp-fab-stock')?.value||'';
      if(!stockKey){showToast('Pick a fabric stock row.',true);return;}
      if(!_gpOutwardFabRolls.length){showToast('Select at least one roll.',true);return;}
      const stock=allFabricInventory.find(s=>s._id===stockKey);
      if(!stock){showToast('Fabric stock not found.',true);return;}
      const fabQty=parseFloat(document.getElementById('gp-fab-qty')?.value)||0;
      const rollCodes=_gpOutwardFabRolls.map(r=>r.rollCode);
      kindFields={gpType:'fabric',fabricUnit:fabUnit,fabricQty:fabQty,rollsCount:rollCodes.length,rollCodes,fabricType:stock.fabType,fabricGsm:stock.gsm,fabricColor:stock.color,inventoryKey:stockKey,boras:'0',items:[],totalUnits:0,totalWeight:_gpUnitNorm(fabUnit)==='kg'?fabQty:0,totalLength:_gpUnitNorm(fabUnit)==='m'?fabQty:0,expectReturn:comeBack};
      if(reason==='return_vendor')kindFields.sourceVendor=document.getElementById('gp-src-vendor')?.value.trim()||'';
      fab={stock,fabUnit,rollCodes};
    }else if(kind==='item'){
      const assetItems=[];let noName=0;document.querySelectorAll('#gp-item-body tr').forEach((r,n)=>{const i=r.querySelectorAll('input');const nm=i[0]?.value.trim();if(!nm&&parseFloat(i[1]?.value))noName=noName||n+1;if(nm)assetItems.push({name:nm,qty:parseFloat(i[1]?.value)||0,returnable:!!r.querySelector('.gp-item-ret')?.checked});});
      if(noName){showToast(`Item row ${noName} has a quantity but no name. Write the name, or remove the row. Nothing was saved.`,true);return;}
      if(!assetItems.length){showToast('Add at least one item.',true);return;}
      // A returnable line with no quantity would never be chased: there is nothing to wait for.
      const noQty=assetItems.find(i=>i.returnable?!(i.qty>0):i.qty<0);
      if(noQty){showToast(`Write how many of "${noQty.name}" ${noQty.returnable?'must come back':'are going out'}: the quantity must be above 0. Nothing was saved.`,true);return;}
      const anyRet=assetItems.some(i=>i.returnable);
      // The explicit choice and the per-line "Returnable" ticks must agree: a pass that
      // "will come back" with nothing ticked would have nothing to expect (sent = 0).
      if(comeBack&&!anyRet){showToast('You chose "Will come back": tick Returnable on the item(s) that must come back.',true);return;}
      if(!comeBack&&anyRet){showToast('An item is ticked Returnable but you chose "Will not come back". Untick it, or choose "Will come back".',true);return;}
      kindFields={gpType:'item',assetItems,boras:'0',items:[],totalUnits:assetItems.reduce((s,i)=>s+(i.qty||0),0),totalWeight:0,expectReturn:comeBack};
    }else{
      _gpSyncSizesFromDOM();
      // The total on screen counts every row, so a row left without a size name must never be dropped quietly.
      const noSize=_gpSizes.findIndex(z=>!(z.size||'').trim()&&_gpParseBundles(z.bundles).length);
      if(noSize>=0){_gpFlagField('gp-sizes');showToast(`Row ${noSize+1} has bundles (${_gpFmtQ(_gpParseBundles(_gpSizes[noSize].bundles).reduce((x,y)=>x+y,0))}) but no size. Write the size, or remove the row. Nothing was saved.`,true);return;}
      const items=_gpSizes.map(s=>({size:(s.size||'').trim(),bundles:_gpParseBundles(s.bundles)}))
        .filter(s=>s.size&&s.bundles.length)
        .map(s=>({...s,bundleCount:s.bundles.length,units:s.bundles.reduce((a,b)=>a+b,0)}));
      if(!items.length){showToast('Add at least one size with bundles.',true);return;}
      const totalBundles=items.reduce((s,r)=>s+r.bundleCount,0);
      kindFields={gpType:'garments',boras:document.getElementById('gp-boras')?.value||'0',totalUnits:items.reduce((s,r)=>s+r.units,0),totalBundles,totalWeight:0,items,expectReturn:comeBack,qtyUnit:(document.getElementById('gp-qty-unit')?.value||'pcs')};
    }
    let saleObj=null;
    if(isSale){
      const rate=parseFloat(document.getElementById('gp-sale-rate')?.value)||0;
      if(rate<=0){showToast('Enter a sale rate.',true);return;}
      const qtyForSale=(kind==='fabric')?(kindFields.fabricQty||0):(kindFields.totalUnits||0);
      saleObj={customer:cust,phone:document.getElementById('gp-sale-phone')?.value.trim()||'',rate,amount:Math.round(qtyForSale*rate),account:document.getElementById('gp-sale-acc')?.value||'',unit:(kind==='fabric')?(kindFields.fabricUnit||'kg'):(kindFields.qtyUnit||'pcs')};
    }
    // ── 2. everything is valid. The number is minted INSIDE the write that creates the pass ──
    // (mintNextIdInTx, js/shared.js) — never beforehand — so a refused or failed pass
    // leaves counters/main exactly as it was. The floor is the highest GP on file.
    const floor=await _gpFloorNow();
    const buildPass=(n,id)=>{
      const payload={id,...baseFields,...kindFields};
      if(saleObj){payload.sale=saleObj;payload.expectReturn=false;}
      return payload;
    };
    const mintDoc={field:'gatepasses',collection:'gatepasses',floor,idFor:_gpIdFor,build:buildPass};
    // ── 3. commit. A fabric pass, its number and its stock decrement are ONE transaction. ──
    let made;
    if(fab){
      const res=await _fabInvUpsert({fabType:fab.stock.fabType,gsm:fab.stock.gsm,color:fab.stock.color,unit:fab.stock.unit||fab.fabUnit,removeRollCodes:fab.rollCodes,reason,note:id=>`GP ${id} · ${GP_REASON_LABEL[reason]||reason} → ${destFinal}`,sourceCol:'gatepasses',mintDoc});
      made=res.minted;
    }else{
      made=await createWithNextId(mintDoc);
    }
    const gpId=made.id,payload=made.record;
    let notPosted=false;
    if(isSale&&saleObj&&saleObj.amount>0){
      // The sale's money lands in Store Accounts (js/store-accounts.js) as a
      // cash-in against the customer. typeof-guarded: a build without the
      // module still issues the pass, and says the sale was not recorded.
      try{
        if(typeof acctPostSale==='function'){
          const row=await acctPostSale({account:saleObj.account,amount:saleObj.amount,customer:saleObj.customer,ref:gpId,category:kind==='fabric'?'Fabric sale':(kind==='item'?'Item sale':'Garment sale'),note:`${article} · ${_gpFmtQ(kind==='fabric'?payload.fabricQty:payload.totalUnits)} ${_gpUnitLabel(payload)} @ ₨${saleObj.rate}`,date:baseFields.date||''});
          if(row&&row._id){await updateDoc(doc(db,'gatepasses',gpId),{cashLedgerId:row._id});payload.cashLedgerId=row._id;}
          else notPosted=true;
        }else notPosted=true;
      }catch(e){notPosted=true;console.warn('[gate pass] sale not posted',e);}
      if(notPosted)_gpSaleMissed.push({id:gpId,amount:saleObj.amount,customer:saleObj.customer});   // stays on screen until the person presses OK
    }
    await logActivity('Gate pass issued',`${gpId} — ${article} · ${GP_REASON_LABEL[reason]||reason} → ${destFinal}${kind==='fabric'?' (fabric · '+_gpOutwardFabRolls.length+' rolls)':''}${isSale?' · sale Rs '+(saleObj?saleObj.amount:0):''}`);
    // Stage 5: no loadData() here. The pass is already in hand (the transaction returned the record it
    // wrote) and the fabric engine has patched the stock it changed, so re-reading seven collections
    // (2,251 documents) bought nothing. Fallback to the old reload only if the helper is missing.
    if(!(typeof gplAfterIssue==='function'&&gplAfterIssue(payload)))await loadData();
    if(isSale&&typeof window.generateGPPdf==='function'){showToast(gpId+(notPosted?' issued, but the money is NOT in Store Accounts yet · printing bill':' issued ✓ · printing bill'),notPosted);window.generateGPPdf(gpId);}
    else showToast(gpId+' issued ✓');
    // Stage 7: stay on the form and offer "Add another article for <party>" (the pass is already in memory); else the old reload.
    if(!(typeof gpnAfterIssue==='function'&&gpnAfterIssue(payload)))window.showPage('gatepass');
    gpPaintUnposted();
  }catch(e){showToast('Error: '+e.message,true);}
}

// ── Sales that never reached Store Accounts ─────────────────────────────────
// Only an owner or the store may write the books (_acctCanEntry, and the rules), so a sale issued by
// anyone else is a pass and a bill with no money entry. Two things make that visible: a notice that stays
// for the person who issued it, and a list for the people who may record it. The list is DERIVED on every
// paint (nothing is stored): a sale pass with an amount, not removed, with no cashLedgerId and no Store
// Accounts entry that names the pass. Months already closed are not loaded, so they are left out and counted.
let _gpSaleMissed=[],_gpUnpostedHtml='',_gpPosting={};
function _gpCanPostSales(){return typeof _acctCanEntry==='function'&&typeof acctPostSale==='function'&&_acctCanEntry();}
function gpUnpostedSales(){
  const named=new Set();
  acctEntries.forEach(e=>{if(!e||e.status==='void')return;
    [e.saleRef,e.ref].forEach(x=>{const k=String(x||'').trim().toUpperCase();if(k)named.add(k);});
    if(e.type==='cash_in')(String((e.ref||'')+' '+(e.note||'')).match(/\bGP-\d+\b/gi)||[]).forEach(k=>named.add(k.toUpperCase()));   // written by hand: "GP-414 cash", or the number in the note
  });
  const all=(Array.isArray(allPasses)?allPasses:[]).filter(p=>p&&p.sale&&typeof p.sale==='object'&&Number(p.sale.amount)>0&&!p.cashLedgerId&&!p.voided&&!p.cancelled&&!named.has(String(p.id).toUpperCase()));
  const lastClosed=acctCloses.length?String(acctCloses[acctCloses.length-1].month):'';
  const closed=p=>!!lastClosed&&String(p.date||'').slice(0,7)<=lastClosed;
  return{open:all.filter(p=>!closed(p)).sort((a,b)=>(b.ts||0)-(a.ts||0)),older:all.filter(closed).length};
}
function _gpRs(n){return'Rs '+Math.round(Number(n)||0).toLocaleString('en-US');}
function gpUnpostedInner(){
  const box=(tone,inner)=>`<div class="card" role="${tone==='bad'?'alert':'region'}" style="border:1px solid var(--accent-${tone==='bad'?'urgent':'warning'});margin-bottom:12px">${inner}</div>`;
  let h='';
  if(_gpSaleMissed.length)h+=box('bad',_gpSaleMissed.map(m=>`<div style="font-size:14px;margin-bottom:4px"><b>${_gpEsc(m.id)}</b> is issued, but ${_gpRs(m.amount)} from ${_gpEsc(m.customer)} is <b>not in Store Accounts</b>.</div>`).join('')
    +`<div style="font-size:13px;color:var(--muted);margin:6px 0 10px">${_gpCanPostSales()?'Record it from the list below.':'Tell the store or an owner. They see it in a list on this page and can record it.'}</div><button type="button" class="btn-outline" style="min-height:40px;padding:8px 18px" onclick="window.gpSaleMissedOk()">OK, understood</button>`);
  if(!_gpCanPostSales()||!_acctLoaded)return h;
  if(_acctLoadErr)return h+box('warn','<div style="font-size:14px">Store Accounts could not be read, so sales without a money entry cannot be listed now.</div>');
  const u=gpUnpostedSales();
  if(!u.open.length)return h;
  const sum=u.open.reduce((n,p)=>n+(Number(p.sale.amount)||0),0);
  return h+box('warn',`<details${_gpSaleMissed.length?' open':''}><summary style="cursor:pointer;font-size:14px;font-weight:700;min-height:32px">${u.open.length} sale${u.open.length===1?'':'s'} not in Store Accounts · ${_gpRs(sum)}</summary>
    <div style="font-size:13px;color:var(--muted);margin:6px 0">The pass and the bill were given, but no money entry names the pass. If you wrote it by hand, put the pass number in that entry's reference or note and it leaves this list.${u.older?` ${u.older} older sale${u.older===1?' is':'s are'} in closed months and not checked here.`:''}</div>
    ${u.open.map(p=>`<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 0;border-top:1px solid var(--border)">
      <div style="min-width:0;font-size:14px;overflow-wrap:anywhere"><b>${_gpEsc(p.id)}</b> · ${_gpRs(p.sale.amount)} · ${_gpEsc(p.sale.customer||p.dest||'')}<div style="font-size:12px;color:var(--muted)">${_gpEsc(p.date||'')} · ${_gpEsc(p.article||'')} · issued by ${_gpEsc(p.issuer||p.name||'—')} · paid into ${_gpEsc(p.sale.account||'cash')}</div></div>
      <button type="button" class="btn-outline" style="min-height:40px;padding:8px 14px" onclick="window.gpPostSale('${_gpSafeId(p.id)}')">Record in Store Accounts</button>
    </div>`).join('')}</details>`);
}
function gpPaintUnposted(){
  const el=document.getElementById('gp-unposted');if(!el)return;
  if(_gpCanPostSales()&&!_acctLoaded&&!_acctLoading)loadAccountsData().then(gpPaintUnposted,()=>{});
  const h=gpUnpostedInner();
  if(h!==_gpUnpostedHtml||(h&&!el.innerHTML)){_gpUnpostedHtml=h;el.innerHTML=h;}   // unchanged = left alone, so an open list stays open
}
window.gpSaleMissedOk=function(){_gpSaleMissed=[];gpPaintUnposted();};
window.gpPostSale=async function(id){
  const p=allPasses.find(x=>x&&x.id===id);
  if(!p||!p.sale||!_gpCanPostSales()||_gpPosting[id])return;
  if(!confirm(`Record ${_gpRs(p.sale.amount)} from ${p.sale.customer||'the customer'} for ${id} in Store Accounts, dated ${p.date||'today'}?\n\nFirst make sure nobody wrote this sale there by hand, or it counts twice.`))return;
  _gpPosting[id]=true;
  try{
    // Look at the pass and the books as they are now: another person may have recorded it a minute ago.
    const s=await getDoc(doc(db,'gatepasses',id)),live=s.exists()?s.data():null;
    await loadAccountsData(true);
    if(_acctLoadErr)throw new Error('Store Accounts could not be read');
    if(live)Object.assign(p,live);
    if(!live||!gpUnpostedSales().open.some(x=>x.id===id)){showToast(id+' is already recorded or was removed. Nothing was added.',true);return;}
    const row=await acctPostSale({account:live.sale.account,amount:live.sale.amount,customer:live.sale.customer,ref:id,category:live.gpType==='fabric'?'Fabric sale':(live.gpType==='item'?'Item sale':'Garment sale'),note:`${live.article||''} · recorded later from the gate pass`,date:live.date||''});
    if(!row||!row._id)return;   // acctPostSale has said why
    try{await updateDoc(doc(db,'gatepasses',id),{cashLedgerId:row._id});p.cashLedgerId=row._id;}catch(e){console.warn('[gate pass] entry id not kept on the pass',e);}   // the entry names the pass, so it still leaves the list
    _gpSaleMissed=_gpSaleMissed.filter(m=>m.id!==id);
    showToast(id+' recorded in Store Accounts ✓');
  }catch(e){showToast('Not recorded: '+(e&&e.message||e),true);}
  finally{delete _gpPosting[id];gpPaintUnposted();}
};

// ── Gate Pass tab switcher ──
window.switchGPTab=function(tab){
  gpActiveTab=tab;
  document.querySelectorAll('.gp-tab').forEach(t=>t.classList.remove('active'));
  document.getElementById('gptab-'+tab)?.classList.add('active');
  const host=document.getElementById('gp-tab-content');
  if(!host)return;
  // Stage 5 (js/gp-load.js): each tab keeps its own pane. A tab already built is only shown again
  // (mode 'show'); when the data changed since it was built it is refreshed ('refresh'); a tab
  // that has never been opened is built ('build'). Without that file every call builds, as before.
  const pe=typeof gplPaneEnter==='function'?gplPaneEnter(tab):null;
  const el=pe?pe.el:host,mode=pe?pe.mode:'build';
  if(tab==='out'&&typeof gpnRenderOut==='function'){
    gpnRenderOut(el);
  }else if(tab==='outward'){
    if(mode==='build'){
      gpRowIdx=0;
      _gpWillBack='';_gpReason='';   // every new pass starts with no choice made
      el.innerHTML=renderOutward();
      _gpSizes=['XS','S','M','L','XL','2XL'].map(s=>({size:s,bundles:''}));_gpRenderSizes();
      window.onGPTypeChange();
      renderGPPage();
    }else if(mode==='refresh'){
      renderGPPage();   // the form (and what is typed in it) is left alone; only the list moved
    }
  }else if(tab==='returns'){
    if(mode!=='show'){
      _gpRetSelGp=null;_gpRetFind='';_gpAct=null;_gpNtOpen=false;_gpNtMax=25;_gpOutMax=50;_gpRetMax=50;
      el.innerHTML=renderReturnsTab();
      _gpRenderOutstanding();
      renderReturnsList();
    }
  }else if(tab==='registry'){
    if(mode!=='show'){
      el.innerHTML=renderGPRegistry();
      _gpRegRender();
    }
  }else if(tab==='parties'&&typeof gppRenderTab==='function'){
    gppRenderTab(el);
  }else if(tab==='reports'&&typeof gprRenderTab==='function'){
    gprRenderTab(el);   // Stage 8 (js/gp-reports.js): the Reports tab, managers only
  }
  if(pe)pe.commit();
  if(typeof gplTabShown==='function')gplTabShown(tab);
  if(typeof gpnTabShown==='function')gpnTabShown(tab);
};

// ── Returns: record, edit, void (Stage 4, Dec 2026) ─────────────────────────
// ONE path for all three, and it never trusts the page. Every figure that decides
// the outcome is read from the SERVER just before the write, and the write is
// ONE transaction that also proves nothing moved in between:
//   1. read the pass and ITS returns from the server (a cache answer is refused);
//   2. judge on those (what is outstanding, what the new total would be);
//   3. in the transaction re-read the pass (and the return being edited / voided):
//      if the fields every return write touches (returnedQty, returnStatus,
//      expectReturn, closedAt, closedShort, rev, cancelled) differ from step 1,
//      someone saved in between, so nothing is written and steps 1-3 run again
//      (three tries), then the person is shown the live figures.
// A transaction cannot query, so the return DOCUMENTS are read in step 1 and the pass
// document is the version stamp for them: every return write changes the pass in the
// same commit. For a fabric pass the stock roll joins the same commit (the engine's
// txReads / txWrites hooks), so a refused write leaves counters, stock and pass alone.
const GP_OWNER_ONLY_MSG='Only Afnan and Ammar can edit or void a return. Ask an owner.';
function _gpRetRollCode(retId,gpId){return String(retId)+'-'+String(gpId);}   // unique because a RET id is
function _gpReturnHadStock(p){return !!p&&p.gpType==='fabric'&&!!p.fabricType;}
function _gpPassStamp(p){
  if(!p)return'missing';
  return JSON.stringify([p.returnedQty==null?null:p.returnedQty,p.returnStatus==null?null:p.returnStatus,!!p.expectReturn,p.closedAt==null?null:p.closedAt,!!p.closedShort,parseInt(p.rev,10)||0,!!p.cancelled]);
}
function _gpRetStamp(r){
  if(!r)return'missing';
  return JSON.stringify([r.voided?1:0,parseInt(r.rev,10)||0,r.returnedQty==null?null:r.returnedQty,r.date||'',r.notes||'']);
}
// chain: also the PO and the other passes when these pieces go from vendor to vendor (js/vendor-pass.js), read first.
async function _gpReadLiveReturns(gpId,chain){
  let ps,rs,ch=null;
  try{
    ps=await getDoc(doc(db,'gatepasses',gpId));
    if(chain)ch=await _gpChainOf(ps.exists()?ps.data():null);
    rs=await getDocs(query(collection(db,'returns'),where('gpNum','==',gpId)));
  }catch(e){
    throw _gpManageErr('unread','Could not read '+gpId+' and its returns from the server ('+((e&&e.message)||e)+'). Check the connection and try again. Nothing was saved.');
  }
  if(!ps||!rs||(ps.metadata&&ps.metadata.fromCache===true)||(rs.metadata&&rs.metadata.fromCache===true))
    throw _gpManageErr('unread','Cannot confirm '+gpId+' against the server (you are offline, or the answer came from this device\'s copy). Reload the page first and try again when you are online. Nothing was saved.');
  const pass=(typeof ps.exists==='function'&&ps.exists())?ps.data():null;
  const returns=(rs.docs||[]).map(d=>d.data()).filter(r=>r&&r.gpNum===gpId);
  return{pass,returns,chain:ch};
}
async function _gpChainOf(p){return typeof vgpKindOf==='function'&&vgpKindOf(p)?vgpChain(p.poId):null;}
// After a return changes the pass: its total, its status, and whether it is open or closed.
// Closed short stays closed short. Closed by completion and no longer full: REOPENED.
function _gpRecountPatch(live,back,now,who,entry){
  const st=_gpBackState(live,back);
  const patch={returnedQty:st.back};
  let reopened=false;
  if(st.sent>0&&st.full){
    patch.returnStatus='Complete';patch.expectReturn=false;
    patch.closedAt=(live.closedAt&&!live.closedShort)?live.closedAt:now;
    if(live.closedShort)patch.closedShort=false;
  }else if(live.closedShort){
    // still closed short: only the total moves
  }else if(live.closedAt){
    patch.expectReturn=true;patch.closedAt=null;patch.returnStatus=st.back>0?'Partial':'Open';reopened=true;
  }else{
    patch.returnStatus=st.back>0?'Partial':'Open';
  }
  const e=Object.assign({at:now,by:who.u,byName:who.name},entry,{back:st.back,sent:_gpRound2(st.sent)});
  if(reopened)e.reopened=true;
  patch.log=(Array.isArray(live.log)?live.log:[]).concat([e]).slice(-GP_LOG_KEEP);
  patch.rev=(parseInt(live.rev,10)||0)+1;
  return{patch,reopened,state:st};
}
const _gpRetFigures=(p,st)=>{const uL=_gpUnitLabel(p);return'sent '+_gpFmtQ(st.sent)+' '+uL+', back '+_gpFmtQ(st.back)+' '+uL+', outstanding '+_gpFmtQ(Math.max(0,st.outstanding))+' '+uL+', tolerance ±'+_gpFmtQ(st.tol)+' '+uL;};
// Judges one operation against the LIVE data. Pure: throws gpCode errors, or returns the plan.
function _gpPlanReturn(kind,fresh,input,now,who){
  const E=_gpManageErr;
  const pass=fresh.pass,gpId=input.gpId;
  const counted=fresh.returns.filter(_gpRetCounts);
  if(kind==='record'){
    if(!pass)throw E('missing',gpId+' no longer exists, so the return was not recorded. Nothing was saved. Reload the page and check the gate pass.');
    if(pass.cancelled||pass.voided||pass.sale||_gpIsFabricIssue(pass)||!pass.expectReturn)
      throw E('not-outstanding',gpId+' is no longer waiting for a return (it was closed, or return tracking is off). Nothing was saved. Reload the page.');
    const qty=Number(input.qty);
    if(!(qty>0)||!isFinite(qty))throw E('qty','Enter the returned quantity.');
    if(_gpWhole(pass)&&!Number.isInteger(qty))throw E('whole',GP_WHOLE_MSG);
    const back0=_gpBackSum(fresh.returns),st=_gpBackState(pass,back0);
    const newBack=_gpRound2(back0+qty),ns=_gpBackState(pass,newBack);
    const uL=_gpUnitLabel(pass);
    if(ns.over)throw E('over','Not saved: this load of '+_gpFmtQ(qty)+' '+uL+' would make '+_gpFmtQ(newBack)+' back on '+gpId+', more than was sent. Live figures: '+_gpRetFigures(pass,st)+'. Nothing was saved.',{live:st});
    const status=ns.status,closed=ns.full;
    const unit=_gpRetUnitKey(pass),sent=ns.sent,date=input.date||'',notes=input.notes||'';
    return{kind,gpId,pass,newBack,status,closed,state:ns,stock:_gpReturnHadStock(pass)&&(pass.gpReason==='process'||pass.expectReturn)?{op:'add',weight:qty}:null,
      buildRet:(id)=>({id,ts:now,gpNum:pass.id,vendor:pass.dest||'',article:pass.article||'',unit,sentQty:sent,returnedQty:qty,cumulative:newBack,shortage:Math.max(0,+(sent-newBack).toFixed(2)),status,date,receivedBy:who.name,notes}),
      passPatch:{returnedQty:newBack,returnStatus:status,expectReturn:closed?false:true,closedAt:closed?now:null}};
  }
  // edit / void: owners only, a reason, an existing live return
  if(!_gpIsOwnerUser())throw E('forbidden',GP_OWNER_ONLY_MSG);
  const reason=String(input.reason==null?'':input.reason).trim().slice(0,300);
  if(reason.length<3)throw E('reason','Write the reason (at least 3 characters).');
  const r=fresh.returns.find(x=>x&&x.id===input.retId);
  if(!r)throw E('missing',String(input.retId)+' is not on file for '+gpId+'. Nothing was saved. Reload the page.');
  if(_gpRetIsVoid(r))throw E('void',r.id+' was already voided by '+(r.voided.byName||r.voided.by||'someone')+'. Nothing was saved.');
  const legacy=_gpRetIsLegacy(r);
  if(kind==='edit'&&legacy)throw E('legacy',r.id+' is an old entry. Old entries are kept as they were recorded and are not edited. If it is wrong, void it.');
  if(kind==='void'&&legacy){
    // An old entry was never counted and never touched stock: voiding it only marks it.
    const entry={at:now,by:who.u,byName:who.name,action:'void',reason};
    return{kind,gpId,pass:null,legacy:true,retId:r.id,newBack:null,stock:null,passPatch:null,
      retPatch:{voided:{at:now,by:who.u,byName:who.name,reason},rev:(parseInt(r.rev,10)||0)+1,log:(Array.isArray(r.log)?r.log:[]).concat([entry]).slice(-GP_LOG_KEEP)}};
  }
  if(!pass)throw E('missing',gpId+' no longer exists, so '+r.id+' cannot be changed here. Nothing was saved.');
  const others=counted.filter(x=>x.id!==r.id),backOthers=_gpBackSum(others);
  const chainStop=b=>{const t=fresh.chain?vgpReturnBlock(pass,b,fresh.chain.po,fresh.chain.passes):'';if(t)throw E('chain',t+' Nothing was saved.');};   // the next vendor has them already
  const hadStock=_gpReturnHadStock(pass);
  const rollCode=_gpRetRollCode(r.id,pass.id);
  if(kind==='void'){
    const newBack=backOthers;chainStop(newBack);
    const entry={action:'return-void',ret:r.id,reason,qty:_gpRound2(r.returnedQty)};
    const rc=_gpRecountPatch(pass,newBack,now,who,entry);
    const rentry={at:now,by:who.u,byName:who.name,action:'void',reason};
    return{kind,gpId,pass,retId:r.id,newBack,state:rc.state,reopened:rc.reopened,passPatch:rc.patch,
      stock:hadStock?{op:'delete',rollCode,weight:_gpRound2(r.returnedQty)}:null,
      retPatch:{voided:{at:now,by:who.u,byName:who.name,reason},rev:(parseInt(r.rev,10)||0)+1,log:(Array.isArray(r.log)?r.log:[]).concat([rentry]).slice(-GP_LOG_KEEP)}};
  }
  // edit
  const qty=Number(input.qty);
  if(!(qty>0)||!isFinite(qty))throw E('qty','Enter the returned quantity.');
  const date=String(input.date==null?'':input.date).trim(),notes=String(input.notes==null?'':input.notes).trim();
  const oldQty=parseFloat(r.returnedQty)||0;
  const changes=[];
  if(_gpRound2(qty)!==_gpRound2(oldQty)){if(_gpWhole(pass)&&!Number.isInteger(qty))throw E('whole',GP_WHOLE_MSG);changes.push({f:'returnedQty',from:oldQty,to:qty});}
  if(date!==String(r.date||''))changes.push({f:'date',from:r.date||'',to:date});
  if(notes!==String(r.notes||''))changes.push({f:'notes',from:r.notes||'',to:notes});
  if(!changes.length)throw E('nochange','Nothing was changed on '+r.id+'.');
  const newBack=_gpRound2(backOthers+qty),ns=_gpBackState(pass,newBack),st0=_gpBackState(pass,backOthers);
  if(ns.over)throw E('over','Not saved: '+_gpFmtQ(qty)+' on '+r.id+' would make '+_gpFmtQ(newBack)+' back on '+gpId+', more than was sent. Live figures without this return: '+_gpRetFigures(pass,st0)+'. Nothing was saved.',{live:st0});
  chainStop(newBack);
  // this return's own running total, in time order, and the status it had at that point
  const before=others.filter(x=>(x.ts||0)<(r.ts||0)||((x.ts||0)===(r.ts||0)&&String(x.id)<String(r.id)));
  const cum=_gpRound2(_gpBackSum(before)+qty),cs=_gpBackState(pass,cum);
  const entry={action:'return-edit',ret:r.id,reason,changes};
  const rc=_gpRecountPatch(pass,newBack,now,who,entry);
  const rentry={at:now,by:who.u,byName:who.name,action:'edit',reason,changes};
  const retPatch={returnedQty:qty,cumulative:cum,shortage:Math.max(0,_gpRound2(cs.sent-cum)),status:cs.over?'Overage':cs.status,date,notes,rev:(parseInt(r.rev,10)||0)+1,log:(Array.isArray(r.log)?r.log:[]).concat([rentry]).slice(-GP_LOG_KEEP)};
  return{kind,gpId,pass,retId:r.id,newBack,state:rc.state,reopened:rc.reopened,passPatch:rc.patch,retPatch,
    stock:hadStock&&_gpRound2(qty)!==_gpRound2(oldQty)?{op:'edit',rollCode,weight:qty}:null};
}
async function _gpCommitReturnOp(plan,fresh,floor){
  const gpId=plan.gpId,kind=plan.kind;
  const gpRef=doc(db,'gatepasses',gpId);
  const retRef=plan.retId?doc(db,'returns',plan.retId):null;
  const passStamp=_gpPassStamp(fresh.pass);
  const retStamp=plan.retId?_gpRetStamp(fresh.returns.find(x=>x&&x.id===plan.retId)):'';
  // Runs inside the transaction, before any write: nothing may have moved since the read.
  const reads=async tx=>{
    const ps=await tx.get(gpRef);
    const live=(ps&&typeof ps.exists==='function'&&ps.exists())?ps.data():null;
    if(_gpPassStamp(live)!==passStamp)throw _gpManageErr('moved',gpId+' was changed by someone else while this was being saved.');
    if(retRef){
      const rs=await tx.get(retRef);
      const rl=(rs&&typeof rs.exists==='function'&&rs.exists())?rs.data():null;
      if(_gpRetStamp(rl)!==retStamp)throw _gpManageErr('moved',plan.retId+' was changed by someone else while this was being saved.');
    }
    if(kind!=='record'&&fresh.chain&&!await vgpChainSame(tx,fresh.chain))throw _gpManageErr('moved','Another gate pass of this PO was made or changed while this was being saved.');
    return live;
  };
  const writes=(tx)=>{
    if(retRef)tx.update(retRef,plan.retPatch);
    if(plan.passPatch)tx.update(gpRef,plan.passPatch);
  };
  const pass=fresh.pass;
  const bucket=pass?{fabType:pass.fabricType,gsm:pass.fabricGsm,color:pass.fabricColor,unit:pass.fabricUnit||'kg'}:null;
  if(kind==='record'){
    const mintDoc={field:'returns',collection:'returns',floor,idFor:_gpRetIdFor,build:(n,id)=>plan.buildRet(id)};
    if(plan.stock){
      const res=await _fabInvUpsert(Object.assign({},bucket,{
        addRollsFn:m=>[{rollCode:_gpRetRollCode(m.id,gpId),weight:plan.stock.weight,gsm:pass.fabricGsm}],
        note:`Returned from ${pass.dest||'process'} · ${gpId}`,sourceCol:'gatepasses',sourceId:gpId,keepSourceId:true,
        mintDoc,txReads:reads,txWrites:tx=>{tx.update(gpRef,plan.passPatch);}}));
      return{record:res.minted.record,id:res.minted.id,rollCode:res.movCodes[0]||''};
    }
    const made=await createWithNextId(Object.assign({},mintDoc,{
      reads,writes:tx=>{tx.update(gpRef,plan.passPatch);}}));
    return{record:made.record,id:made.id};
  }
  if(plan.stock){
    const base=Object.assign({},bucket,{sourceCol:'gatepasses',sourceId:gpId,txReads:reads,txWrites:writes});
    if(plan.stock.op==='edit'){
      await _fabInvUpsert(Object.assign(base,{editRolls:[{rollCode:plan.stock.rollCode,weight:plan.stock.weight}],requireRolls:true,
        note:`Return ${plan.retId} corrected to ${plan.stock.weight} ${bucket.unit} · ${gpId}`}));
    }else{
      await _fabInvUpsert(Object.assign(base,{deleteRollCodes:[plan.stock.rollCode],refusePartlyUsed:true,requirePresent:true,
        note:`Return ${plan.retId} voided · ${gpId}`}));
    }
    return{id:plan.retId};
  }
  await runTransaction(db,async tx=>{await reads(tx);writes(tx);});
  return{id:plan.retId};
}
const _gpRetBusy={};let _gpRetLast=0;
// Did THIS try reach the server although its answer got lost? The save has one time (now) for all its tries, so its own return is told apart from everybody else's.
// Gives the result to report, or null. A lost answer must never be tried again as a new return: it would be counted twice.
function _gpRetLanded(kind,fresh,input,now,who){
  const p=fresh.pass,mine=r=>kind==='record'?r.ts===now&&r.receivedBy===who.name&&Number(r.returnedQty)===Number(input.qty)&&!_gpRetIsVoid(r)
    :r.id===input.retId&&(kind==='void'?!!r.voided&&r.voided.at===now&&r.voided.by===who.u:(r.log||[]).some(l=>l.action==='edit'&&l.at===now&&l.by===who.u));
  const r=p&&fresh.returns.find(mine);if(!r)return null;
  const state=_gpBackState(p,_gpBackSum(fresh.returns)),passPatch={};
  ['returnedQty','returnStatus','expectReturn','closedAt','closedShort','rev','log'].forEach(k=>{if(p[k]!==undefined)passPatch[k]=p[k];});
  return{plan:{kind,gpId:input.gpId,pass:p,retId:r.id,newBack:state.back,status:r.status,closed:state.full,state,reopened:false,legacy:_gpRetIsLegacy(r),stock:null,passPatch,retPatch:r},record:kind==='record'?r:null,id:r.id,reopened:false};
}
// kind: 'record' | 'edit' | 'void'. Resolves {ok,...} and never throws.
async function _gpReturnOp(kind,gpId,input){
  const res=(ok,o)=>Object.assign({ok},o||{});
  input=Object.assign({},input||{},{gpId});
  if(typeof session==='undefined'||!session||!session.u)return res(false,{code:'forbidden',error:'Sign in first.'});
  if(kind!=='record'&&!_gpIsOwnerUser())return res(false,{code:'forbidden',error:GP_OWNER_ONLY_MSG});
  if(_gpRetBusy[gpId])return res(false,{code:'busy',error:'Already saving a return on '+gpId+'. Wait a moment.'});
  _gpRetBusy[gpId]=true;
  const who={u:String(session.u||''),name:session.name||session.u||''};
  const now=Math.max(Date.now(),_gpRetLast+1);_gpRetLast=now;   // one time for all tries of this save
  try{
    for(let attempt=0;attempt<3;attempt++){
      const fresh=await _gpReadLiveReturns(gpId,kind!=='record');
      const had=attempt?_gpRetLanded(kind,fresh,input,now,who):null;if(had)return res(true,had);
      const plan=_gpPlanReturn(kind,fresh,input,now,who);
      let floor=0;
      if(kind==='record')floor=await _gpRetFloorNow();
      try{
        const out=await _gpCommitReturnOp(plan,fresh,floor);
        return res(true,{plan,record:out.record||null,id:out.id,reopened:!!plan.reopened});
      }catch(e){
        if(e&&e.gpCode==='moved'&&attempt<2)continue;
        const f2=e&&(e.gpCode&&e.gpCode!=='moved'||e.code==='fabric/rolls-unavailable')?null:await _gpReadLiveReturns(gpId).catch(()=>null);   // refused by name: it was not saved. Anything else: look
        const had=f2&&_gpRetLanded(kind,f2,input,now,who);if(had)return res(true,had);
        if(!f2&&!(e&&(e.gpCode||e.code==='fabric/rolls-unavailable')))throw _gpManageErr('unsure','The answer of the server was lost, so it is not known if this was saved. Reload and look at the returns of '+gpId+' before you try again.');
        if(e&&e.gpCode==='moved'){
          const live=f2&&f2.pass?_gpRetFigures(f2.pass,_gpBackState(f2.pass,_gpBackSum(f2.returns))):'';
          throw _gpManageErr('moved',gpId+' keeps changing: someone else is saving returns on it right now. '+(live?'Live figures: '+live+'. ':'')+'Nothing was saved. Look at the figures and try again.');
        }
        throw e;
      }
    }
    throw _gpManageErr('moved','Could not settle '+gpId+'. Nothing was saved.');
  }catch(e){
    let msg;
    if(e&&e.gpCode)msg=e.message;
    else if(e&&e.code==='fabric/rolls-unavailable')msg=_gpRollRefusal(kind,e);
    else msg='Not saved: '+((e&&e.message)||e)+'. Nothing was saved.';
    return res(false,{code:(e&&(e.gpCode||e.code))||'failed',error:msg,rollCodes:e&&e.rollCodes});
  }finally{delete _gpRetBusy[gpId];}
}
function _gpRollRefusal(kind,e){
  const codes=(e.rollCodes||[]).join(', ');
  if(kind==='void')return'Cannot void this return: the fabric it put back into stock ('+codes+') has already moved on, so taking it out again would be wrong. Put the stock right first (issue or receipt screens), then void. Nothing was saved.';
  if(kind==='edit')return'Cannot change this return: the fabric it put back into stock ('+codes+') is no longer a whole roll in stock. Nothing was saved.';
  return'Not saved: '+e.message;
}
window._gpReturnOp=_gpReturnOp;

// Applies a committed operation to the page's lists, so no reload is needed to see it.
function _gpApplyReturnOp(plan,out){
  const arr=Array.isArray(allReturns)?allReturns:(allReturns=[]);
  if(plan.kind==='record'){
    if(out.record&&!arr.some(r=>r&&r.id===out.record.id))arr.unshift(out.record);
  }else{
    const r=arr.find(x=>x&&x.id===plan.retId);
    if(r)Object.assign(r,plan.retPatch);
  }
  if(plan.passPatch){const p=allPasses.find(x=>x&&x.id===plan.gpId);if(p)Object.assign(p,plan.passPatch);}
}
function _gpRetDoneText(kind,plan,id,verb){
  if(kind==='record')return id+' saved ✓ · '+plan.status;
  const tail=plan.legacy?'':(plan.reopened?' '+plan.gpId+' is open again: '+_gpFmtQ(plan.state.back)+' of '+_gpFmtQ(plan.state.sent)+' back.':' '+plan.gpId+': '+_gpFmtQ(plan.state.back)+' of '+_gpFmtQ(plan.state.sent)+' back.');
  return id+(kind==='void'?' voided.':' updated.')+tail;
}

// Why a return cannot carry this day ('' = fine): not in the future, not before the goods went out. PKT days.
// An old pass can hold its date as free text (25/06/2025): that cannot be compared, so it stops nothing.
function _gpRetDateProblem(p,date){
  if(!date)return'';
  if(date>_gpDayStr())return'The return date is in the future. Choose the day the goods came back. Nothing was saved.';
  if(p&&/^\d{4}-\d\d-\d\d$/.test(p.date||'')&&date<p.date)return p.id+' went out on '+p.date+', so it cannot have come back before that day. Nothing was saved.';
  return'';
}
window.submitReturn=async function(){
  const p=allPasses.find(x=>x.id===_gpRetSelGp);
  if(!p){showToast('Pick an outstanding pass first.',true);return;}
  const qty=parseFloat(document.getElementById('ret2-qty')?.value)||0;
  if(qty<=0){showToast('Enter the returned quantity.',true);return;}
  const date=document.getElementById('ret2-date')?.value||_gpDayStr();
  const dateMsg=_gpRetDateProblem(p,date);if(dateMsg){showToast(dateMsg,true);return;}
  const notes=(document.getElementById('ret2-notes')?.value||'').trim();
  const r=await _gpReturnOp('record',p.id,{qty,date,notes});
  if(!r.ok){showToast(r.error||'Not saved.',true);return;}
  _gpApplyReturnOp(r.plan,r);
  try{await logActivity('Return recorded',`${r.id} — ${p.id} +${qty} ${_gpUnitLabel(p)} (${r.plan.newBack}/${r.plan.state.sent}) ${r.plan.status} by ${session.name}`);}catch(e){}
  showToast(_gpRetDoneText('record',r.plan,r.id));
  _gpRenderOutstanding();renderReturnsList();
  if(r.plan.closed){_gpRetSelGp=null;const c=document.getElementById('gp-ret-form-card');if(c)c.style.display='none';}
  else window.gpPickReturn(p.id);
};

// A failed read of passes or returns must never read as an empty list (Stage 4): the
// last loadData() recorded which hard reads failed (_posLoadFailed, js/pos.js).
function _gpLoadFailedNames(which){
  try{
    const f=(typeof _posLoadFailed!=='undefined'&&Array.isArray(_posLoadFailed))?_posLoadFailed:[];
    return f.filter(n=>which.indexOf(n)>=0);
  }catch(e){return[];}
}
function _gpLoadErrorHtml(names){
  return`<div class="gp-load-err" role="alert" style="padding:14px;border:1px solid var(--accent-urgent);background:var(--accent-urgent-soft);border-radius:10px;font-size:13.5px;line-height:1.5;color:var(--text)">
    <b style="color:var(--accent-urgent)">Could not load ${_gpEsc(names.join(' and '))}.</b> What is below may be missing or out of date, so it is not shown. Check the connection and try again.
    <div style="margin-top:10px"><button type="button" class="gp-retry-btn" onclick="window.gpRetryLoad()" style="padding:8px 14px;min-height:36px;border:1px solid var(--accent-urgent);border-radius:7px;background:var(--surface);color:var(--accent-urgent);font-size:13px;font-weight:600;cursor:pointer;font-family:inherit">Retry</button></div></div>`;
}
window.gpRetryLoad=async function(){
  try{if(typeof loadData==='function')await loadData();}catch(e){}
  if(typeof gpActiveTab!=='undefined'&&gpActiveTab==='returns'){_gpRenderOutstanding();renderReturnsList();}
  else if(typeof gpActiveTab!=='undefined'&&gpActiveTab==='registry'&&typeof _gpRegRender==='function')_gpRegRender();
  else renderGPPage();
};
function renderReturnsList(){
  const body=document.getElementById('ret-list-body');
  if(!body)return;
  const failed=_gpLoadFailedNames(['returns']);
  if(failed.length){body.innerHTML=_gpLoadErrorHtml(failed);return;}
  if(!allReturns.length){body.innerHTML='<div class="empty">No returns yet.</div>';return;}
  const sortedAll=[...allReturns].sort((a,b)=>(b.ts||0)-(a.ts||0));
  const sorted=sortedAll.slice(0,_gpRetMax);   // Stage 5: 50 rows, then "Show more"
  const owner=_gpIsOwnerUser();
  const chip=(t,tone)=>`<span class="gp-ret-chip" style="display:inline-block;font-size:11px;font-weight:700;padding:2px 7px;border-radius:5px;background:${tone==='bad'?'var(--accent-urgent-soft)':'var(--surface-2)'};color:${tone==='bad'?'var(--accent-urgent)':'var(--muted)'}">${t}</span>`;
  const note=`<div class="gp-ret-note" style="font-size:12.5px;color:var(--muted);line-height:1.45;margin-bottom:8px">${owner?'You can edit or void a return. A voided return stays on file, struck through, and stops counting.':'Anyone can record a return. Only Afnan and Ammar can edit or void one: ask an owner if a return is wrong.'}</div>`;
  body.innerHTML=note+sorted.map(r=>{
    const st=r.status||'';
    const isVoid=_gpRetIsVoid(r),legacy=_gpRetIsLegacy(r);
    const color=st==='Complete'?'#166534':(st==='Overage'?'#991b1b':(st==='Partial'?'#92400e':(st==='Incomplete Lot'?'#991b1b':'#6b7280')));
    const bg=st==='Complete'?'#dcfce7':(st==='Overage'?'#fee2e2':(st==='Partial'?'#fef3c7':(st==='Incomplete Lot'?'#fee2e2':'#f3f4f6')));
    const uL=r.unit==='qty'?'':(' '+_gpRetUnitLabel(r));
    const pend=_gpPendingFor('return',r.id);
    const pendBadge=pend?`<span title="${pend.action==='delete'?'Delete':'Edit'} pending approval" style="display:inline-block;background:var(--accent-warning-soft);color:var(--accent-warning);font-size:11px;font-weight:600;padding:2px 6px;border-radius:4px">${pend.action==='delete'?'Delete':'Edit'} pending</span>`:'';
    const cum=r.cumulative!=null?`${r.cumulative}/${r.sentQty||0}${uL}`:`${r.returnedQty||0}/${r.sentQty||0}${uL}`;
    const prob=legacy&&!isVoid?_gpLegacyProblem(r):'';
    const chips=(isVoid?chip('Voided','bad'):'')+(legacy&&!isVoid?chip('Old entry, not counted'):'')+(prob?chip('Unverified old entry','bad'):'')+(r.log&&r.log.some&&r.log.some(x=>x&&x.action==='edit')&&!isVoid?chip('Edited'):'');
    const strike=isVoid?'text-decoration:line-through;opacity:.7':'';
    const voidLine=isVoid&&r.voided?`<div class="gp-ret-voidline" style="font-size:12px;color:var(--accent-urgent);margin-top:2px">Voided${r.voided.byName?' by '+_gpEsc(r.voided.byName):''}${r.voided.at?' on '+_gpEsc(_gpDayStr(r.voided.at)):''}${r.voided.reason?': '+_gpEsc(r.voided.reason):''}</div>`:'';
    const probLine=prob?`<div class="gp-ret-probline" style="font-size:12px;color:var(--accent-urgent);margin-top:2px">Unverified: ${_gpEsc(prob)}. Shown as recorded; it is not used in any total.</div>`:'';
    const sid=_gpSafeId(r.id);
    const btns=(owner&&!isVoid)
      ?`<div style="display:flex;gap:6px">${legacy?'':`<button type="button" class="gp-ret-edit" onclick="window.gpRetEdit('${sid}')" style="padding:6px 12px;min-height:34px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text);font-size:12.5px;cursor:pointer;font-family:inherit">Edit</button>`}<button type="button" class="gp-ret-void" onclick="window.gpRetVoid('${sid}')" style="padding:6px 12px;min-height:34px;border:1px solid var(--accent-urgent);border-radius:6px;background:var(--surface);color:var(--accent-urgent);font-size:12.5px;cursor:pointer;font-family:inherit">Void</button></div>`
      :(!isVoid&&typeof gpeReturnReqBtn==='function'?gpeReturnReqBtn(r):'');
    return`<div class="gp-ret-row" style="display:flex;justify-content:space-between;align-items:flex-start;padding:10px 0;border-bottom:1px solid var(--border);gap:10px;flex-wrap:wrap">
      <div style="flex:1;min-width:0">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <span style="font-weight:700;color:var(--red);font-size:12px;${strike}">${_gpEsc(r.id)}</span>
          <span style="font-size:12px;font-weight:800;padding:2px 8px;border-radius:6px;background:${bg};color:${color};${strike}">${_gpEsc(st)}</span>
          ${chips}${pendBadge}
        </div>
        <div style="font-size:14px;font-weight:500;margin-top:2px;overflow-wrap:anywhere;${strike}">${_gpEsc(r.vendor||'')} · ${_gpEsc(r.article||'—')}</div>
        <div style="font-size:12px;color:var(--muted);${strike}">${_gpEsc(r.gpNum||'—')} · ${_gpEsc(r.date||'')} · ${_gpEsc(r.receivedBy||'—')}</div>
        ${r.reason?`<div style="font-size:12px;color:var(--accent-urgent);margin-top:2px">Reason: ${_gpEsc(r.reason)}</div>`:''}
        ${voidLine}${probLine}
      </div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;flex-shrink:0">
        <div style="text-align:right;font-size:13px;color:var(--muted);${strike}">
          <div style="font-weight:700;color:${isVoid?'var(--muted)':'var(--accent-success)'}">+${_gpEsc(r.returnedQty||0)}${uL}</div>
          <div style="font-size:11px">${_gpEsc(cum)}</div>
        </div>
        ${btns}
      </div>
    </div>`;
  }).join('')+(sortedAll.length>_gpRetMax?`<div style="text-align:center;padding:10px 0 2px"><button type="button" class="btn-outline" style="min-height:40px;padding:8px 16px" onclick="window.gpRetMore()">Show more (${sortedAll.length-_gpRetMax} more of ${sortedAll.length})</button></div>`:'');}
window.gpRetMore=function(){_gpRetMax+=50;renderReturnsList();};

// Fabric inventory engine — one operation per call. Recomputes totals from the
// roll array (self-correcting). Operations: addRolls (receipt) · removeRollCodes
// (issue; optional partialUse:{rollCode:weightUsed} draws only part of a roll —
// the SAME roll stays in stock at its reduced weight with a stale-label flag +
// consumptionLog) · relabelRollCodes (clear stale-label flag after a reprint) ·
// deleteRollCodes (hard remove) · reserveRollCodes (+reservePO) ·
// releaseRollCodes · returnRollCodes (whole vendor return) · returnPartial
// [{parentRollCode,weight}] (mint remnant + log consumed) ·
// supplierReturnRollCodes (+reason) · restockRollCodes (reverse an issue, see
// below). Runs in a Firestore transaction; callers
// can pass extraWrites:[{ref,data,merge}] and extraDeletes:[ref] to commit the
// receipt / gate-pass doc in the SAME atomic unit. See FABRIC_INVENTORY_PLAN.
//
// ── FAILING LOUDLY (audit B2 / B24) ─────────────────────────────────────────
// An operation that names rolls must be able to act on every one of them. If it
// cannot, the WHOLE transaction aborts — nothing is written, including the
// caller's extraWrites / extraDeletes (the gate-pass or receipt doc) — and the
// call rejects with an Error whose `.code` is 'fabric/rolls-unavailable' and
// whose `.rollCodes` lists the offending codes (the message names them too).
//   • removeRollCodes   every code must be in_stock or reserved. A roll already
//                       issued, used or gone used to be SKIPPED silently
//                       (`if(!r)continue`) while the caller still committed its
//                       gate-pass doc: two people issuing one roll from stale
//                       screens made two passes for one stock decrement.
//   • deleteRollCodes   a roll that EXISTS but is not in_stock (issued / reserved
//                       / returned) aborts. A roll already ABSENT is tolerated —
//                       the delete's end state already holds.
//   • restockRollCodes  see below.
// OPTIONAL PARAMETER  tolerateMissing:true  restores the old skip-silently
// behaviour for a caller that legitimately wants it; the codes it skipped come
// back in the result's `skipped`. Default false.
// Every OTHER operation keeps its old tolerance ON PURPOSE — releaseRollCodes,
// reserveRollCodes, relabelRollCodes, editRolls, returnRollCodes, returnPartial,
// supplierReturnRollCodes: a PO delete releases whatever is still reserved, the
// PO form reserves a best-effort list, … flipping them would break flows that
// rely on it. (Audit B23 asks for the reserve path to fail loudly too; that call
// site lives in js/fabric.js / js/pos.js.)
//
// ── restockRollCodes — the ONE way to reverse an issue (audit B5 / B6) ──────
//   restockRollCodes:[codes]          the rolls of ONE inventory bucket to put back
//   restockDraws:{rc:{weight,po,ts}}  rolls that were only PARTLY drawn — they
//                                     stayed in_stock, lighter, with the draw logged
//   sourceId                          the gate pass being reversed
// Per roll: issued to this pass → back to in_stock; partly drawn → the draw is
// found in the roll's own consumptionLog (an entry stamped `gp:<id>` — every draw
// since this change — else, for older entries, the same PO and the same weight
// nearest the pass's time), its weight is ADDED back and the entry removed, and a
// `drawsRestored` marker is kept so a retry is a no-op; a roll already back in
// stock, or issued to a different pass since, is left alone (reported, not an
// error). Idempotent: running it twice restores once. A roll that is missing from
// inventory, returned to the supplier, or whose draw cannot be located aborts
// (the rule above) — better a refused delete than a silent loss of weight.
// The bucket's stored `unit` is never rewritten by a restock.
//
// ── moreBuckets — ONE issue, ALL its fabrics, ONE transaction ───────────────
//   moreBuckets:[{fabType,gsm,color,unit,removeRollCodes,partialUse,reservePO,note}]
// Only with removeRollCodes. The call's own fabType/gsm/color is the first bucket;
// each entry here is another inventory doc (a 2-tone issue, the matching rib) taken
// in the SAME transaction as the first and as the caller's extraWrites (the gate
// pass). If a roll in ANY bucket is unavailable the whole call aborts with ONE
// error naming every such roll: no bucket is touched and the pass is not written.
// Two buckets must be different inventory docs (merge rolls of one fabric into one
// entry). RESULT gains `more:[{key,movCodes,movQty}]`, one per extra bucket.
//
// ── mintDoc — the pass's NUMBER is minted in the same transaction ───────────
//   mintDoc:{field:'gatepasses',collection:'gatepasses',idFor(n),floor,build(n,id)}
// For a call that CREATES a numbered document alongside the roll takes (a fabric
// issue or an outward fabric pass). counters/main is read and the id checked free
// inside the transaction (mintNextIdInTx, js/shared.js); the counter move and the
// record build(n,id) returns commit WITH the roll takes — or, if any roll is
// unavailable or the commit fails, not at all, so a refused issue spends no
// number. `floor` (the highest number already on file) lifts a counter that was
// reset or lags behind; a taken id aborts the call. `sourceId` is taken from the
// minted id, and `note` may be a function of it. RESULT gains `minted:{n,id,record}`.
//
// ── Stage 4 additions (Dec 2026; all optional, a call without them is unchanged) ────
//   addRollsFn(mint)         the rolls to add, built once the number is minted (a return's
//                            roll is coded from its own RET id)
//   allowDuplicateRolls      addRolls now REFUSES a roll code the bucket already holds (or
//                            the same code twice in one call) with fabric/rolls-unavailable;
//                            this opts out (nobody uses it)
//   requirePresent           deleteRollCodes: a code that is ABSENT is refused too (a return void)
//   requireRolls             editRolls: every roll must exist, be in stock and whole, else the
//                            call is refused by name (a return edit)
//   keepSourceId             with mintDoc: movements keep the caller's sourceId instead of the
//                            minted id (a return's stock move is stamped with the GATE PASS)
//   txReads(tx,mint)         extra reads the caller must make LIVE in this transaction (after
//                            the mint, before any write); the answer is the third argument of
//                            mintDoc.build and reaches txWrites
//   txWrites(tx,{mint,pre,sourceId})  the caller's other writes (the gate pass), same commit
// RESULT  {movCodes,movQty,skipped,restock}  (the first two as before; `restock`
// is null except for restockRollCodes: {returned,restoredPartial,alreadyInStock,
// elsewhere} — arrays of roll codes / {rollCode,weightBefore,restoredWeight,weightAfter}).
// ── PO flow Phase 3.0 additions (all opt-in; a call without them is byte-identical) ──
//   strictReserve        reserveRollCodes: every roll must be in stock (or already held for the same
//                        reservePO) or the whole call is refused by name; a roll in the wrong state is no
//                        longer skipped without a word
//   strictRelease        releaseRollCodes: every roll must be held (for requireReservedFor when given)
//   requireReservedFor   a PO id. removeRollCodes: every roll must be reserved for exactly this PO (an
//                        in-stock roll, or one held for another PO, is refused); releaseRollCodes with
//                        strictRelease: the same check
//   moreBuckets          also honoured with reserveRollCodes / releaseRollCodes: entries carrying
//                        reserveRollCodes / releaseRollCodes are the other fabrics of ONE hold, taken in the
//                        same transaction (before this the second bucket was silently ignored)
// Refusals are thrown as the usual fabric/rolls-unavailable error naming every roll, nothing is written.
//   oneUnit              addRolls: refused when the fabric still has rolls in the other unit (the
//                        fabric key holds no unit, and kg and metres are never added together)
const FAB_ROLLS_UNAVAILABLE='fabric/rolls-unavailable';
/* Only a unit that is written on a roll and is surely the other one refuses. A roll without one, an unknown spelling, or a fabric that has both already never does. */
function _fabUnitClash(stock,unit){
  const u=_fabUnitNorm(unit),other=u==='m'?'kg':'m',own=((stock||{}).rolls||[]).filter(r=>['in_stock','reserved','missing'].includes(r.status||'in_stock')&&Number(r.weight)>0&&String(r.unit||'').trim()).map(r=>_fabUnitNorm(r.unit)),say=x=>x==='m'?'metres':'kg';
  return own.includes(other)&&!own.includes(u)?`${stock.fabType} ${stock.gsm} gsm ${stock.color} is kept in ${say(other)}, and it has rolls in the app. Receive it in ${say(other)} too.`:'';
}
function _fabInvError(verb,items,why){
  const codes=items.map(i=>i.code);
  const list=items.map(i=>i.why?`${i.code} (${i.why})`:i.code).join(', ');
  const e=new Error(`Cannot ${verb} roll${codes.length>1?'s':''} ${list} — ${why} Nothing was saved. Refresh the page and try again.`);
  e.code=FAB_ROLLS_UNAVAILABLE;e.rollCodes=codes;
  return e;
}
// The index in r.consumptionLog of the draw a gate pass made, or -1.
function _fabFindDraw(r,gpId,d){
  const log=Array.isArray(r&&r.consumptionLog)?r.consumptionLog:[];
  if(gpId){for(let k=log.length-1;k>=0;k--){if(log[k]&&log[k].gp===gpId)return k;}}
  if(!d||d.weight==null)return -1;
  let best=-1,bestGap=Infinity;
  log.forEach((e,k)=>{
    if(!e||e.gp)return;                                    // stamped for some pass: only an exact `gp` match counts
    if(Math.abs((parseFloat(e.weight)||0)-d.weight)>0.005)return;
    if(d.po!=null&&(e.po||'')!==(d.po||''))return;
    const gap=Math.abs((e.ts||0)-(d.ts||0));
    if(gap<bestGap){bestGap=gap;best=k;}
  });
  return best;
}
function _fabDrawRestored(r,gpId,d){
  return (Array.isArray(r&&r.drawsRestored)?r.drawsRestored:[]).some(x=>x&&x.gp===gpId&&(d.weight==null||Math.abs((parseFloat(x.weight)||0)-d.weight)<=0.005));
}
async function _fabInvUpsert({fabType,gsm,color,unit,oneUnit,addRolls,addRollsFn,allowDuplicateRolls,requirePresent,requireRolls,keepSourceId,txReads,txWrites,strictReserve,strictRelease,requireReservedFor,removeRollCodes,partialUse,relabelRollCodes,deleteRollCodes,refusePartlyUsed,editRolls,reserveRollCodes,reservePO,releaseRollCodes,returnRollCodes,returnPartial,supplierReturnRollCodes,restockRollCodes,restockDraws,moreBuckets,mintDoc,tolerateMissing,reason,note:_noteIn,sourceCol,sourceId:_srcIn,extraWrites,extraDeletes}){
  const key=_fabInvKey(fabType,gsm,color);
  const invRef=doc(db,'fabric_inventory',key);
  const movRef=doc(collection(db,'fabric_movements'));  // stable id across tx retries
  // moreBuckets (issue only) — see the header: the other fabrics of ONE issue,
  // taken in this same transaction. Every bucket must be a different inventory doc.
  // PO flow Phase 3.0: the same list also carries the other buckets of a reserve or a release
  // (entries holding reserveRollCodes / releaseRollCodes). With removeRollCodes this is exactly as before.
  const _exKind=Array.isArray(removeRollCodes)?'removeRollCodes':(Array.isArray(reserveRollCodes)?'reserveRollCodes':(Array.isArray(releaseRollCodes)?'releaseRollCodes':null));
  const extras=(Array.isArray(moreBuckets)&&_exKind)?moreBuckets.filter(b=>b&&Array.isArray(b[_exKind])):[];
  // PO flow Phase 4 hardening (opt-in; a call that sets none of the strict options is untouched):
  //  * a strict / flow call must not silently drop a bucket: every moreBuckets entry has to be an object carrying the code list of
  //    the operation being done (removeRollCodes / reserveRollCodes / releaseRollCodes), or the call is refused before any read;
  //  * requireReservedFor, when PROVIDED as a key (even undefined, null or ''), must be a PO id: an empty one would turn the
  //    "held for exactly this PO" check off without saying so, so it fails closed. Absent key = old behaviour;
  //  * tolerateMissing would let a roll that is not held for the PO be skipped instead of refused, so the two cannot be combined.
  const _o0=arguments[0]||{};
  const _hasRRF=Object.prototype.hasOwnProperty.call(_o0,'requireReservedFor');
  const _flowCall=!!(strictReserve||strictRelease||_hasRRF);
  if(_hasRRF&&!(typeof requireReservedFor==='string'&&requireReservedFor.trim()!==''))throw new Error('requireReservedFor needs a PO id. Nothing was saved.');
  if(_hasRRF&&tolerateMissing)throw new Error('tolerateMissing cannot be combined with requireReservedFor: a roll not held for the PO must be refused, not skipped. Nothing was saved.');
  if(_flowCall&&moreBuckets!==undefined&&moreBuckets!==null){
    if(!Array.isArray(moreBuckets))throw new Error('moreBuckets must be a list of buckets. Nothing was saved.');
    if(!_exKind&&moreBuckets.length)throw new Error('moreBuckets was given but this call does not take or reserve or release rolls, so it would be ignored. Nothing was saved.');
    moreBuckets.forEach((b,i)=>{
      if(!b||typeof b!=='object'||!Array.isArray(b[_exKind]))throw new Error('moreBuckets entry '+(i+1)+' has no '+_exKind+' list, so it would be ignored. Nothing was saved.');
      if(Object.prototype.hasOwnProperty.call(b,'requireReservedFor')&&!(typeof b.requireReservedFor==='string'&&b.requireReservedFor.trim()!==''))throw new Error('requireReservedFor needs a PO id (moreBuckets entry '+(i+1)+'). Nothing was saved.');
    });
  }
  const exKeys=extras.map(b=>_fabInvKey(b.fabType,b.gsm,b.color));
  if(new Set([key,...exKeys]).size!==exKeys.length+1)throw new Error('An issue names the same fabric twice — merge its rolls into one entry.');
  const exRefs=exKeys.map(k=>doc(db,'fabric_inventory',k));
  const exMovRefs=extras.map(()=>doc(collection(db,'fabric_movements')));
  let outPayload=null,outMov=null,outSkipped=[],outRestock=null,outExtras=[],outMinted=null;
  // One Firestore transaction: read the LIVE inventory fresh (not stale local
  // memory) so concurrent receive/issue/return can't clobber each other
  // (last-write-wins), and commit the aggregate + movement + any caller docs
  // (receipt / gate pass) or deletes together so a mid-operation failure can't
  // split the books. Everything accumulated below is declared INSIDE the
  // callback: Firestore re-runs it on contention, and a retry must start clean.
  await runTransaction(db,async tx=>{
    const snap=await tx.get(invRef);
    // Every read comes before any write (a Firestore rule): the other buckets of a
    // multi-fabric issue are read here, right after the first.
    const exSnaps=[];for(const r of exRefs)exSnaps.push(await tx.get(r));
    // mintDoc: the new document's number is minted HERE, in this transaction, so
    // a refused or failed call never spends a number (see the header). The pass
    // id, once known, is the sourceId every roll draw and movement is stamped with.
    let mint=null;
    if(mintDoc){
      if(typeof mintNextIdInTx!=='function')throw new Error('The numbering service is not loaded — reload the page. Nothing was saved.');
      mint=await mintNextIdInTx(tx,mintDoc);
    }
    const sourceId=(mint&&!keepSourceId)?mint.id:_srcIn;
    const note=typeof _noteIn==='function'?_noteIn(sourceId):_noteIn;
    // Stage 4 hooks (additive; nothing that does not pass them changes). addRollsFn(mint)
    // builds the roll list once the number is known (a return's roll is coded from its
    // own RET id); txReads(tx,mint) reads whatever else the caller must judge LIVE (a
    // return reads its gate pass) after the mint and before the first write, and its
    // answer reaches mintDoc.build(n,id,pre) and txWrites(tx,{mint,pre,sourceId}),
    // which buffers the caller's other writes in this same commit.
    const addList=Array.isArray(addRolls)?addRolls:(typeof addRollsFn==='function'?addRollsFn(mint):null);
    const pre=typeof txReads==='function'?await txReads(tx,mint):undefined;
    const rolls=Array.isArray(snap.data()?.rolls)?snap.data().rolls.map(r=>({...r})):[];
    let movType='out',movSub='',movQty=0;const movCodes=[];let partialLog=null;
    let skipped=[],restock=null;
    const exWork=[];
    const findRoll=(rc,statuses)=>rolls.find(r=>r.rollCode===rc&&statuses.includes(r.status||'in_stock'));
    if(Array.isArray(addList)){
      if(oneUnit){const clash=_fabUnitClash(snap.data(),unit);if(clash)throw new Error(clash+' Nothing was saved.');}
      // A roll code names ONE roll. Adding a code the bucket already holds used to create a
      // second roll with the same code (and a second label); it is refused now, by name.
      if(!allowDuplicateRolls){
        const seenCodes=new Set(),dup=[];
        for(const r of addList){const c=r&&r.rollCode;if(rolls.some(x=>x.rollCode===c)||seenCodes.has(c))dup.push({code:c,why:'already in this fabric'});seenCodes.add(c);}
        if(dup.length)throw _fabInvError('add',dup,dup.length>1?'those codes are already used by other rolls.':'that code is already used by another roll.');
      }
      for(const r of addList){rolls.push({rollCode:r.rollCode,weight:r.weight,gsm:r.gsm||gsm||0,unit:r.unit||unit,status:'in_stock',sourceFabId:r.sourceFabId||sourceId,addedAt:r.addedAt!=null?r.addedAt:Date.now(),addedBy:session.name,...(r.count?{count:r.count}:{})});movQty+=r.weight||0;movCodes.push(r.rollCode);}
      movType='in';movSub='receipt';
    }else if(Array.isArray(removeRollCodes)){
      // Every named roll — in EVERY bucket of the issue — must be issuable BEFORE
      // the transaction may commit. All the work is on copies, so a refusal in the
      // second fabric leaves the first one untouched and writes nothing.
      const first=_fabApplyIssue(rolls,{removeRollCodes,partialUse,reservePO,tolerateMissing,sourceCol,sourceId,requireReservedFor});
      const gone=first.gone.slice();
      extras.forEach((b,i)=>{
        const xr=Array.isArray(exSnaps[i].data()?.rolls)?exSnaps[i].data().rolls.map(r=>({...r})):[];
        const res=_fabApplyIssue(xr,{removeRollCodes:b.removeRollCodes,partialUse:b.partialUse,reservePO:b.reservePO!=null?b.reservePO:reservePO,tolerateMissing,sourceCol,sourceId,requireReservedFor:b.requireReservedFor!=null?b.requireReservedFor:requireReservedFor});
        gone.push(...res.gone);exWork.push({b,i,rolls:xr,res});
      });
      if(gone.length&&!tolerateMissing){
        throw _fabInvError('issue',gone,
          gone.length>1?'they are no longer available in stock (already issued, used, or removed by someone else).':'it is no longer available in stock (already issued, used, or removed by someone else).');
      }
      skipped=first.skipped;movQty=first.movQty;movCodes.push(...first.movCodes);partialLog=first.partialLog;
      movType='out';movSub='issue';
    }else if(Array.isArray(relabelRollCodes)){
      // Barcode/label reprinted for a partially-used roll — same code, current
      // weight. Clears the stale-label flag; logged for the audit trail.
      for(const rc of relabelRollCodes){const r=findRoll(rc,['in_stock']);if(r){r.labelStale=false;r.relabeledAt=Date.now();r.relabeledBy=session.name;movQty+=r.weight||0;movCodes.push(rc);}}
      movType='adjust';movSub='relabel';
    }else if(Array.isArray(deleteRollCodes)){
      // Hard-remove an in-stock roll entered by mistake — physically splices it
      // out of inventory (NOT an issue/return). Only in_stock rolls qualify. A
      // roll that exists but is in use (issued / reserved / returned) aborts the
      // transaction — the caller's receipt doc must not be deleted while its
      // roll is still out there. A roll that is already absent is tolerated.
      // refusePartlyUsed:true (a RECEIPT delete) also refuses an in-stock roll that
      // production has already drawn from — its used weight is on a gate pass and
      // deleting the receipt would erase the record of where it went.
      const partlyUsed=r=>!!refusePartlyUsed&&(r.status||'in_stock')==='in_stock'&&(r.partiallyConsumed||(Array.isArray(r.consumptionLog)&&r.consumptionLog.length>0));
      const inUse=deleteRollCodes.map(rc=>rolls.find(r=>r.rollCode===rc)).filter(r=>r&&((r.status||'in_stock')!=='in_stock'||partlyUsed(r)));
      // requirePresent (Stage 4, a return void): a roll that is ABSENT is refused too. Taking
      // a returned roll back out of stock must find the roll it put there; if it is gone,
      // someone has already taken that stock out another way, and removing "nothing" would
      // leave the books a quantity short of what the void claims.
      const absent=requirePresent?deleteRollCodes.filter(rc=>!rolls.some(r=>r.rollCode===rc)).map(rc=>({code:rc,why:'not in inventory'})):[];
      if((inUse.length||absent.length)&&!tolerateMissing){
        const bad=inUse.map(r=>({code:r.rollCode,why:(r.status||'in_stock')==='in_stock'?'partly used':String(r.status).replace('_',' ')})).concat(absent);
        throw _fabInvError('delete',bad,
          bad.length>1?'they are in use, not in stock.':(absent.length?'it is not in inventory.':'it is in use, not in stock.'));
      }
      skipped=inUse.map(r=>r.rollCode);
      for(const rc of deleteRollCodes){const i=rolls.findIndex(r=>r.rollCode===rc&&(r.status||'in_stock')==='in_stock'&&!partlyUsed(r));if(i>=0){movQty+=rolls[i].weight||0;movCodes.push(rc);rolls.splice(i,1);}}
      movType='out';movSub='delete';
    }else if(Array.isArray(editRolls)){
      // Correct an in-stock roll's weight/gsm/QC in place (owner roll edit).
      // requireRolls (Stage 4, a return edit): every named roll must be there, in stock and
      // whole, or the whole call is refused by name (the default stays tolerant: a roll that
      // is not in stock is skipped, as before).
      if(requireRolls){
        const bad=[];
        for(const e of editRolls){
          const r=rolls.find(x=>x.rollCode===e.rollCode);
          if(!r){bad.push({code:e.rollCode,why:'not in inventory'});continue;}
          const stt=r.status||'in_stock';
          if(stt!=='in_stock')bad.push({code:e.rollCode,why:String(stt).replace('_',' ')});
          else if(r.partiallyConsumed||(Array.isArray(r.consumptionLog)&&r.consumptionLog.length>0))bad.push({code:e.rollCode,why:'partly used'});
        }
        if(bad.length)throw _fabInvError('edit',bad,bad.length>1?'they are not whole rolls in stock.':'it is not a whole roll in stock.');
      }
      for(const e of editRolls){const r=findRoll(e.rollCode,['in_stock']);if(r){if(e.weight!=null)r.weight=Number(e.weight)||0;if(e.gsm!=null)r.gsm=Number(e.gsm)||r.gsm;if(e.qcPassed!=null){r.qcPassed=!!e.qcPassed;r.qcBy=e.qcPassed?session.name:'';r.qcAt=e.qcPassed?Date.now():null;}movQty+=r.weight||0;movCodes.push(e.rollCode);}}
      movType='adjust';movSub='edit';
    }else if(Array.isArray(reserveRollCodes)){
      // strictReserve (PO flow Phase 3.0, opt-in): every named roll, in EVERY bucket, must be reserve-able
      // (in stock, or already held for this same PO) or the whole call is refused by name. Without it: as before.
      const first=_fabApplyReserve(rolls,{codes:reserveRollCodes,reservePO,strict:strictReserve});
      const gone=first.gone.slice();
      extras.forEach((b,i)=>{
        const xr=Array.isArray(exSnaps[i].data()?.rolls)?exSnaps[i].data().rolls.map(r=>({...r})):[];
        const res=_fabApplyReserve(xr,{codes:b.reserveRollCodes,reservePO:b.reservePO!=null?b.reservePO:reservePO,strict:strictReserve});
        gone.push(...res.gone);exWork.push({b,i,rolls:xr,res,type:'reserve',sub:'reserve'});
      });
      if(gone.length&&strictReserve)throw _fabInvError('reserve',gone,gone.length>1?'they cannot be held (not in stock, or held for another PO).':'it cannot be held (not in stock, or held for another PO).');
      movQty=first.movQty;movCodes.push(...first.movCodes);
      movType='reserve';movSub='reserve';
    }else if(Array.isArray(releaseRollCodes)){
      // strictRelease (opt-in): every named roll must be held (for requireReservedFor, when given) or the call is refused by name.
      const first=_fabApplyRelease(rolls,{codes:releaseRollCodes,strict:strictRelease,requireReservedFor});
      const gone=first.gone.slice();
      extras.forEach((b,i)=>{
        const xr=Array.isArray(exSnaps[i].data()?.rolls)?exSnaps[i].data().rolls.map(r=>({...r})):[];
        const res=_fabApplyRelease(xr,{codes:b.releaseRollCodes,strict:strictRelease,requireReservedFor:b.requireReservedFor!=null?b.requireReservedFor:requireReservedFor});
        gone.push(...res.gone);exWork.push({b,i,rolls:xr,res,type:'release',sub:'release'});
      });
      if(gone.length&&strictRelease)throw _fabInvError('release',gone,gone.length>1?'they are not held for this PO.':'it is not held for this PO.');
      movQty=first.movQty;movCodes.push(...first.movCodes);
      movType='release';movSub='release';
    }else if(Array.isArray(returnRollCodes)){
      for(const rc of returnRollCodes){const r=findRoll(rc,['issued']);if(r){r.status='in_stock';r.returnedAt=Date.now();r.returnedBy=session.name;delete r.issuedTo;movQty+=r.weight||0;movCodes.push(rc);}}
      movType='in';movSub='return_in';
    }else if(Array.isArray(returnPartial)){
      for(const p of returnPartial){
        const parent=findRoll(p.parentRollCode,['issued']);
        if(parent){
          const remCode=_nextRemnantCode(rolls,p.parentRollCode);
          const w=parseFloat(p.weight)||0;
          rolls.push({rollCode:remCode,weight:w,gsm:parent.gsm||gsm||0,unit:parent.unit||unit,status:'in_stock',remnant:true,parentRollCode:p.parentRollCode,sourceFabId:parent.sourceFabId,addedAt:Date.now(),addedBy:session.name});
          parent.consumedWeight=(parent.consumedWeight||0)+Math.max(0,(parent.weight||0)-w);
          parent.returnedRemnant=remCode;
          movQty+=w;movCodes.push(remCode);
        }
      }
      movType='in';movSub='return_in';
    }else if(Array.isArray(supplierReturnRollCodes)){
      for(const rc of supplierReturnRollCodes){const r=findRoll(rc,['in_stock']);if(r){r.status='returned_supplier';r.returnedToSupplierAt=Date.now();r.returnReason=reason||'';movQty+=r.weight||0;movCodes.push(rc);}}
      if(!movCodes.length)throw _fabInvError('return',supplierReturnRollCodes.map(rc=>({code:rc,why:String((rolls.find(r=>r.rollCode===rc)||{status:'not in inventory'}).status).replace('_',' ')})),'nothing of this is in stock any more.');
      movType='out';movSub='return_out';
    }else if(Array.isArray(restockRollCodes)){
      // Reverse an issue (see the header). Whole rolls flip issued → in_stock; a
      // partly drawn roll gets the weight of THIS pass's draw added back.
      const gpId=sourceId||'';
      const rs={returned:[],restoredPartial:[],alreadyInStock:[],elsewhere:[]};
      const bad=[];
      for(const rc of [...new Set(restockRollCodes)]){
        const r=rolls.find(x=>x.rollCode===rc);
        const d=restockDraws&&restockDraws[rc];
        if(!r){bad.push({code:rc,why:'not in inventory'});continue;}
        const st=r.status||'in_stock';
        if(st==='issued'){
          if(r.issuedTo&&gpId&&r.issuedTo!==gpId){
            // Issued to a DIFFERENT pass now: this pass's roll was returned and re-issued
            // since. A whole roll is simply not ours to touch; a part-draw cannot be put
            // back into a roll that has gone onward.
            if(d)bad.push({code:rc,why:`its leftover was issued onward on ${r.issuedTo}`});else rs.elsewhere.push(rc);
            continue;
          }
          r.status='in_stock';r.returnedAt=Date.now();r.returnedBy=session.name;delete r.issuedTo;
          movQty+=r.weight||0;movCodes.push(rc);rs.returned.push(rc);
        }else if(st==='returned_supplier'){
          bad.push({code:rc,why:'returned to the supplier'});
        }else if(st==='missing'&&d){
          bad.push({code:rc,why:'not found at the count: press Found for it in Fabric Inventory, Count, first'});
        }else{
          // in_stock / reserved: already back — or a partly drawn roll.
          if(!d){rs.alreadyInStock.push(rc);continue;}
          // Already restored by an earlier (retried) run? Ask THAT first: an older,
          // unstamped draw is matched by PO + weight, so with two equal draws a retry
          // would otherwise restore the OTHER pass's draw (phantom weight).
          const done=_fabDrawRestored(r,gpId,d);
          const i=done?-1:_fabFindDraw(r,gpId,d);
          if(done){
            rs.alreadyInStock.push(rc);
          }else if(i>=0){
            const e=r.consumptionLog[i];
            const back=parseFloat((parseFloat(e.weight)||0).toFixed(2));
            const wBefore=r.weight||0;
            r.consumptionLog=r.consumptionLog.slice();r.consumptionLog.splice(i,1);
            r.weight=parseFloat((wBefore+back).toFixed(2));
            r.drawsRestored=(Array.isArray(r.drawsRestored)?r.drawsRestored:[]).concat([{gp:gpId,po:e.po||'',weight:back,at:Date.now(),by:session.name}]);
            r.lastRestoreAt=Date.now();
            const whole=r.consumptionLog.length===0;
            r.partiallyConsumed=!whole;
            // The printed label is right again only if the roll is whole, never relabelled, and back at its original weight.
            r.labelStale=!(whole&&!r.relabeledAt&&r.originalWeight!=null&&Math.abs(r.weight-r.originalWeight)<=0.005);
            movQty+=back;movCodes.push(rc);
            rs.restoredPartial.push({rollCode:rc,weightBefore:wBefore,restoredWeight:back,weightAfter:r.weight});
          }else{
            bad.push({code:rc,why:'its partial draw is not in the roll history'});
          }
        }
      }
      if(bad.length&&!tolerateMissing){
        throw _fabInvError('restock',bad,bad.length>1?'they cannot be put back into stock.':'it cannot be put back into stock.');
      }
      skipped=bad.map(b=>b.code);restock=rs;
      movType='in';movSub='return_in';
    }
    // Aggregate: "stock" = AVAILABLE (in_stock) only, for BOTH weight and count,
    // so the two never disagree; reserved is tracked separately (it's spoken for).
    // A restock never changes what the bucket IS — keep its stored unit.
    const bucketUnit=(restock&&snap.exists()&&snap.data()&&snap.data().unit)||unit||'kg';
    const payload=_fabInvBucketPayload(key,fabType,gsm,color,bucketUnit,rolls);
    const movDoc={id:movRef.id,ts:Date.now(),type:movType,subtype:movSub,fabType,gsm:Number(gsm)||0,color,unit:bucketUnit,qty:parseFloat(movQty.toFixed(2)),rollCodes:movCodes,sourceCollection:sourceCol||'',sourceId:sourceId||'',by:session.name,note:note||''};
    if(partialLog)movDoc.partialRolls=partialLog;   // per-roll partial-usage detail for the log/reports
    if(restock&&restock.restoredPartial.length)movDoc.partialRestored=restock.restoredPartial;
    // A restock that found nothing to do (every roll already back) writes no
    // inventory or movement row; the caller's own writes / deletes still commit.
    const touched=!restock||movCodes.length>0;
    if(touched){tx.set(invRef,payload,{merge:true});tx.set(movRef,movDoc);}
    const exOut=[];
    exWork.forEach(w=>{
      const bk=exKeys[w.i],bu=w.b.unit||unit||'kg';
      const p=_fabInvBucketPayload(bk,w.b.fabType,w.b.gsm,w.b.color,bu,w.rolls);
      const m={id:exMovRefs[w.i].id,ts:Date.now(),type:w.type||'out',subtype:w.sub||'issue',fabType:w.b.fabType,gsm:Number(w.b.gsm)||0,color:w.b.color,unit:bu,qty:parseFloat(w.res.movQty.toFixed(2)),rollCodes:w.res.movCodes,sourceCollection:sourceCol||'',sourceId:sourceId||'',by:session.name,note:w.b.note||note||''};
      if(w.res.partialLog)m.partialRolls=w.res.partialLog;
      tx.set(exRefs[w.i],p,{merge:true});tx.set(exMovRefs[w.i],m);
      exOut.push({key:bk,payload:p,mov:m,ref:exMovRefs[w.i]});
      skipped=skipped.concat(w.res.skipped||[]);
    });
    if(mint){
      // The new document (and the counter move) join the same commit as the
      // roll takes above. build() is pure; it sees the number just minted.
      const record=typeof mintDoc.build==='function'?mintDoc.build(mint.n,mint.id,pre):{id:mint.id};
      mint.write(record);
      outMinted={n:mint.n,id:mint.id,record};
    }
    if(typeof txWrites==='function')txWrites(tx,{mint,pre,sourceId});
    if(Array.isArray(extraWrites))for(const w of extraWrites){if(w&&w.ref&&w.data){if(w.merge)tx.set(w.ref,w.data,{merge:true});else tx.set(w.ref,w.data);}}
    if(Array.isArray(extraDeletes))for(const dref of extraDeletes){if(dref)tx.delete(dref);}
    outPayload=touched?payload:null;outMov=touched?movDoc:null;outSkipped=skipped;outRestock=restock;outExtras=exOut;
  });
  // Sync in-memory caches to the committed state.
  if(outPayload){
    const existing=allFabricInventory.find(x=>x._id===key);
    if(existing)Object.assign(existing,outPayload);else allFabricInventory.push({...outPayload,_id:key});
  }
  if(outMov)allFabricMovements.unshift({...outMov,_id:movRef.id});
  for(const x of outExtras){
    const ex=allFabricInventory.find(v=>v._id===x.key);
    if(ex)Object.assign(ex,x.payload);else allFabricInventory.push({...x.payload,_id:x.key});
    allFabricMovements.unshift({...x.mov,_id:x.ref.id});
  }
  const result={movCodes:outMov?outMov.rollCodes:[],movQty:outMov?outMov.qty:0,skipped:outSkipped,restock:outRestock};
  if(outExtras.length)result.more=outExtras.map(x=>({key:x.key,movCodes:x.mov.rollCodes,movQty:x.mov.qty}));
  if(outMinted)result.minted=outMinted;
  return result;
}

// The in-stock / reserved aggregate of one bucket — one definition for the main
// bucket and the other buckets of a multi-fabric issue.
function _fabInvBucketPayload(key,fabType,gsm,color,unit,rolls){
  const inStock=rolls.filter(r=>(r.status||'in_stock')==='in_stock');
  const reserved=rolls.filter(r=>r.status==='reserved');
  return{key,fabType,gsm:Number(gsm)||0,color,unit,rolls,
    totalWeight:parseFloat(inStock.reduce((s,r)=>s+(r.weight||0),0).toFixed(2)),
    reservedWeight:parseFloat(reserved.reduce((s,r)=>s+(r.weight||0),0).toFixed(2)),
    rollsCount:inStock.length,reservedCount:reserved.length,lastMovementAt:Date.now()};
}
// Take the named rolls out of ONE bucket's roll array (a working copy), for an
// issue. Returns {gone,skipped,movQty,movCodes,partialLog}. A roll that cannot be
// issued is listed in `gone` ({code,why}) and — unless tolerateMissing — NOTHING
// is touched; the caller decides whether to throw. Never reads or writes Firestore.
function _fabApplyIssue(rolls,{removeRollCodes,partialUse,reservePO,tolerateMissing,sourceCol,sourceId,requireReservedFor}){
  const findRoll=(rc,statuses)=>rolls.find(r=>r.rollCode===rc&&statuses.includes(r.status||'in_stock'));
  const want=[...new Set(removeRollCodes)];                // a code named twice is one roll, never drawn twice
  const goneCodes=want.filter(rc=>!findRoll(rc,['in_stock','reserved']));
  const gone=goneCodes.map(rc=>{const x=rolls.find(r=>r.rollCode===rc);return{code:rc,why:x?String(x.status||'in_stock').replace('_',' '):'not in inventory'};});
  // requireReservedFor (PO flow Phase 3.0, opt-in): a roll that IS issuable but is not held for exactly this PO is refused too.
  if(requireReservedFor!=null&&requireReservedFor!==''){
    for(const rc of want){
      const r=findRoll(rc,['in_stock','reserved']);
      if(r&&!(r.status==='reserved'&&r.reservedPO===requireReservedFor)){goneCodes.push(rc);gone.push({code:rc,why:r.status==='reserved'?'held for another PO':'not held for this PO'});}
    }
  }
  const out={gone,skipped:goneCodes,movQty:0,movCodes:[],partialLog:null};
  if(gone.length&&!tolerateMissing)return out;
  for(const rc of want){
    const r=findRoll(rc,['in_stock','reserved']);
    if(!r||goneCodes.indexOf(rc)>=0)continue;              // only reachable with tolerateMissing:true (a roll refused by requireReservedFor is never taken)
    const po=reservePO||r.reservedPO||'';
    const before=r.weight||0;
    let use=before;
    if(partialUse&&partialUse[rc]!=null){const v=parseFloat(partialUse[rc]);if(!isNaN(v))use=Math.max(0,Math.min(v,before));}
    const leftover=parseFloat((before-use).toFixed(2));
    if(leftover>0){
      // PARTIAL DRAW — only `use` went to production; the SAME roll stays in
      // stock at its reduced weight (one physical roll, one barcode). The
      // printed label weight is now stale → flag for reprint. A running
      // consumption log records every PO the roll has fed. Repeat draws just
      // shrink it further (40→20→5); no second code is ever minted.
      // The entry also names the gate pass that drew it (`gp`) so deleting
      // that pass can put exactly this weight back (restockRollCodes).
      r.originalWeight=r.originalWeight||before;
      r.weight=leftover;
      r.status='in_stock';delete r.reservedPO;
      r.partiallyConsumed=true;
      r.labelStale=true;
      r.consumptionLog=Array.isArray(r.consumptionLog)?r.consumptionLog.slice():[];
      r.consumptionLog.push({po,weight:use,ts:Date.now(),by:session.name,...((sourceCol==='gatepasses'&&sourceId)?{gp:sourceId}:{})});
      r.lastDrawAt=Date.now();
      (out.partialLog=out.partialLog||[]).push({rollCode:rc,weightBefore:before,usedWeight:use,weightAfter:leftover});
    }else{
      // Whole roll (or a sub-scrap leftover the caller rounded up) — the roll
      // leaves stock exactly as before.
      r.status='issued';r.issuedAt=Date.now();r.issuedBy=session.name;r.issuedTo=sourceId;r.issuedPO=po;delete r.reservedPO;
    }
    out.movQty+=use;out.movCodes.push(rc);
  }
  return out;
}

// PO flow Phase 3.0 — reserve / release on ONE bucket's working copy. Non-strict is the old loop, call for call
// (a roll in the wrong state is skipped without a word). strict:true lists every roll that cannot be acted on in
// `gone` ({code,why}) and touches nothing; the caller throws. Never reads or writes Firestore.
function _fabApplyReserve(rolls,{codes,reservePO,strict}){
  const findRoll=(rc,statuses)=>rolls.find(r=>r.rollCode===rc&&statuses.includes(r.status||'in_stock'));
  const out={gone:[],movQty:0,movCodes:[]};
  if(strict){
    for(const rc of [...new Set(codes)]){
      const x=rolls.find(r=>r.rollCode===rc);
      if(!x){out.gone.push({code:rc,why:'not in inventory'});continue;}
      const st=x.status||'in_stock';
      if(st==='in_stock')continue;
      if(st==='reserved'&&x.reservedPO===(reservePO||''))continue;   // already held for this PO: nothing to do
      out.gone.push({code:rc,why:st==='reserved'?'held for another PO':String(st).replace('_',' ')});
    }
    if(out.gone.length)return out;
  }
  for(const rc of codes){const r=findRoll(rc,['in_stock']);if(r){r.status='reserved';r.reservedPO=reservePO||'';r.reservedAt=Date.now();r.reservedBy=session.name;out.movQty+=r.weight||0;out.movCodes.push(rc);}}
  return out;
}
function _fabApplyRelease(rolls,{codes,strict,requireReservedFor}){
  const findRoll=(rc,statuses)=>rolls.find(r=>r.rollCode===rc&&statuses.includes(r.status||'in_stock'));
  const out={gone:[],movQty:0,movCodes:[]};
  const needPO=requireReservedFor!=null&&requireReservedFor!=='';
  if(strict){
    for(const rc of [...new Set(codes)]){
      const x=rolls.find(r=>r.rollCode===rc);
      if(!x){out.gone.push({code:rc,why:'not in inventory'});continue;}
      const st=x.status||'in_stock';
      if(st!=='reserved'){out.gone.push({code:rc,why:String(st).replace('_',' ')});continue;}
      if(needPO&&x.reservedPO!==requireReservedFor)out.gone.push({code:rc,why:'held for another PO'});
    }
    if(out.gone.length)return out;
  }
  for(const rc of codes){const r=findRoll(rc,['reserved']);if(r){r.status='in_stock';delete r.reservedPO;r.releasedAt=Date.now();out.movQty+=r.weight||0;out.movCodes.push(rc);}}
  return out;
}

// Next free remnant suffix (-A,-B,…) for a parent roll code.
function _nextRemnantCode(rolls,parentCode){
  const used=new Set(rolls.map(r=>r.rollCode));
  for(let i=0;i<26;i++){const c=`${parentCode}-${String.fromCharCode(65+i)}`;if(!used.has(c))return c;}
  return `${parentCode}-${Date.now().toString(36).toUpperCase()}`;
}

// ── Reverse a fabric issue / outward fabric pass (audit B5 / B6) ────────────
// _gpRestockIssue(g, opts) → Promise<{returned,restoredPartial,alreadyInStock,
//                                     elsewhere,skipped,rolls}>
//   g                       a gate-pass record with gpType 'fabric': a Fabric
//                           Issue (fabrics[] + rib*) or an outward fabric pass
//   opts.tolerateMissing    default false. When true, a roll that cannot be put
//                           back is skipped (listed in `skipped`) instead of
//                           aborting — see the engine header (_fabInvUpsert).
//   `rolls` = whole rolls returned + part-draws restored.
// THE single restock path: the Gate Pass registry's Delete and the approval of a
// delete request go through _gpDeleteGatePass below, and js/fabric.js's registry
// delete should call THIS instead of its own _fabRestockIssue (which swallows
// every failure, counts a roll as restocked regardless, cannot restore a partly
// drawn roll — it stays in_stock, so `returnRollCodes` never finds it — and lets
// its caller delete the pass anyway).
// It THROWS if any roll cannot be put back, naming the rolls; the caller must
// then NOT delete the pass. Each inventory bucket is its own transaction, so
// when a later fabric of a multi-fabric issue fails the earlier ones are
// already back — the error says so, and trying again is safe (idempotent).
function _gpIssueCombos(g){
  const combos=[];
  if(Array.isArray(g.fabrics)&&g.fabrics.length){
    for(const f of g.fabrics)combos.push({fabType:f.fabType,gsm:f.gsm,color:f.color,unit:f.unit||g.fabricUnit||'kg',codes:f.rollCodes||[]});
  }else if((g.rollCodes||[]).length){
    combos.push({fabType:g.fabricType,gsm:g.fabricGsm,color:g.fabricColor,unit:g.fabricUnit||'kg',codes:g.rollCodes||[]});
  }
  if((g.ribRollCodes||[]).length&&g.ribType){
    combos.push({fabType:g.ribType,gsm:g.ribGsm,color:g.ribColor,unit:'kg',codes:g.ribRollCodes});
  }
  return combos.filter(c=>c.codes.length&&c.fabType);
}
async function _gpRestockIssue(g,opts){
  opts=opts||{};
  // The role gate lives HERE (and in _gpDeleteGatePass), not only in the UI wrapper:
  // a console call with tolerateMissing must not bypass it.
  if(opts.tolerateMissing&&!_gpCanForceDelete())throw new Error('Only an owner (Afnan, Ammar) or Mustafa can delete a pass without restoring all its rolls.');
  // What the pass recorded as PARTLY drawn: {rollCode:{weight,po,ts}} — the
  // engine finds each in the roll's own consumptionLog.
  const partials={};
  (Array.isArray(g.partialRolls)?g.partialRolls:[]).forEach(p=>{if(p&&p.rollCode)partials[p.rollCode]={weight:parseFloat(p.usedWeight)||0,po:g.poId||'',ts:g.ts||0};});
  const out={returned:[],restoredPartial:[],alreadyInStock:[],elsewhere:[],skipped:[],rolls:0};
  const label=(g.gpType==='fabric'&&!g.gpReason)?'Issue':'Gate pass';
  for(const c of _gpIssueCombos(g)){
    const draws={};c.codes.forEach(rc=>{if(partials[rc])draws[rc]=partials[rc];});
    let res;
    try{
      res=await _fabInvUpsert({fabType:c.fabType,gsm:c.gsm,color:c.color,unit:c.unit,restockRollCodes:c.codes,restockDraws:draws,tolerateMissing:!!opts.tolerateMissing,note:`${label} ${g.id} deleted — returned to stock by ${session.name}`,sourceCol:'gatepasses',sourceId:g.id});
    }catch(e){
      const done=out.returned.length+out.restoredPartial.length;
      if(done&&e&&typeof e==='object')e.message=String(e.message).replace('Nothing was saved. ','')+` Some rolls (${done}) were already returned to stock; retrying is safe.`;
      throw e;
    }
    const r=res.restock||{};
    out.returned.push(...(r.returned||[]));
    out.restoredPartial.push(...(r.restoredPartial||[]));
    out.alreadyInStock.push(...(r.alreadyInStock||[]));
    out.elsewhere.push(...(r.elsewhere||[]));
    out.skipped.push(...(res.skipped||[]));
  }
  out.rolls=out.returned.length+out.restoredPartial.length;
  return out;
}
window._gpRestockIssue=_gpRestockIssue;

// Delete a gate pass for real. A FABRIC pass first puts its rolls back — whole
// rolls and partial draws — through _gpRestockIssue; if that fails NOTHING is
// deleted and the returned promise REJECTS with the reason. Used by the
// Registry's Delete AND by the approval of a delete request, so both take the
// same path (before, both just deleteDoc'd: the rolls stayed `issued` for ever).
//   opts.tolerateMissing  default false; skip rolls that cannot be put back
//             (returned in `skipped`) instead of refusing. Only the override
//             below passes it, after an owner has confirmed.
//   opts.gp   the pass record to use when it is no longer in memory (a delete
//             request carries a copy). With no record at all the doc is simply
//             deleted, as before.
// Resolves {rolls,returned,restoredPartial,…} (rolls = 0 for a non-fabric pass).
// The pieces already cut from a fabric issue's PO, read live: {pieces, po, stop}, or null when nothing is cut (or it is no issue to a PO).
// stop: a PO on the new flow gets its cut and its issue together, so while it runs the issue cannot be taken back.
async function _gpIssueCut(g){
  if(!g||g.gpType!=='fabric'||!g.poId||(typeof gpeFacts==='function'&&!gpeFacts(g).issue))return null;
  const mem=(typeof allPOs!=='undefined'&&allPOs||[]).find(p=>p&&p.id===g.poId),key=mem&&mem.fbKey||(/^PO-\d+$/.test(g.poId)?g.poId:null);
  if(!key)return null;
  const s=await getDoc(doc(db,'pos',key)),po=s&&s.exists()?s.data():null;if(!po)return null;
  const m=po.cutBySize&&typeof po.cutBySize==='object'?po.cutBySize:po.cutQty,pieces=Object.values(m&&typeof m==='object'?m:{}).reduce((a,n)=>a+(Number(n)||0),0);
  return pieces>0?{pieces,po,stop:po.flow===2&&po.poStatus!=='cancelled'}:null;
}
const _gpCutSay=(g,cut)=>`${g.poId} is already cut (${cut.pieces} pieces). Cut fabric cannot go back into stock as whole rolls.`;
const _gpDeleteBusy=new Set();
async function _gpDeleteGatePass(gpId,opts){
  opts=opts||{};
  if(opts.tolerateMissing&&!_gpCanForceDelete())throw new Error('Only an owner (Afnan, Ammar) or Mustafa can delete a pass without restoring all its rolls.');
  const gp=allPasses.find(p=>p.id===gpId)||opts.gp||null;
  if(_gpDeleteBusy.has(gpId))throw new Error(gpId+' is already being deleted.');
  _gpDeleteBusy.add(gpId);
  try{
    let out={rolls:0,returned:[],restoredPartial:[],alreadyInStock:[],elsewhere:[],skipped:[]};
    const cut=await _gpIssueCut(gp);
    if(cut&&(cut.stop||!opts.uncut))throw new Error(_gpCutSay(gp,cut)+(cut.stop?'':' If this fabric is really still uncut, delete the issue in Fabric, Issue Registry.'));
    if(gp&&gp.gpType==='fabric'&&_gpIssueCombos(gp).length){
      // A process pass that already has returns recorded: each return added NEW
      // rolls to stock, so putting the original rolls back as well would count
      // the same fabric twice.
      if((Array.isArray(allReturns)&&allReturns.some(r=>r&&r.gpNum===gpId&&!_gpRetIsVoid(r)))||(parseFloat(gp.returnedQty)||0)>0)
        throw new Error(`${gpId} has returns recorded — the returned fabric was already added to stock as new rolls, so putting its original rolls back would count it twice.`);
      out=await _gpRestockIssue(gp,{tolerateMissing:!!opts.tolerateMissing});
    }
    await deleteDoc(doc(db,'gatepasses',gpId));
    allPasses=allPasses.filter(p=>p.id!==gpId);
    return out;
  }finally{_gpDeleteBusy.delete(gpId);}
}
window._gpDeleteGatePass=_gpDeleteGatePass;

// The ESCAPE HATCH for a delete that is refused because rolls cannot be put back
// (a roll gone from inventory, a bucket missing, a draw that cannot be located —
// error code 'fabric/rolls-unavailable'). Same contract as _gpDeleteGatePass, but:
//   • only afnan / ammar / mustafa (by username) may go on; anyone else gets the
//     refusal with a line saying who can;
//   • they are first shown a confirm that NAMES the rolls and says exactly what
//     will not be restored; declining leaves everything untouched (rejects with
//     the original error);
//   • on yes it retries with tolerateMissing, and the activity log records every
//     roll that was skipped. Never silent. Result gets forced:true.
function _gpCanForceDelete(){return !!session&&['afnan','ammar','mustafa'].includes(session.u);}
async function _gpDeleteGatePassOverride(gpId,opts){
  const g=allPasses.find(p=>p.id===gpId)||(opts&&opts.gp),cut=await _gpIssueCut(g);
  if(cut&&!cut.stop){
    if(!confirm(`${_gpCutSay(g,cut)}\n\nIs the fabric of ${gpId} really still whole and uncut? Only then press OK: its rolls go back into stock at full weight.`))throw new Error(gpId+' was kept. Nothing was changed.');
    opts=Object.assign({},opts,{uncut:true});
    await logActivity('Fabric issue of a cut PO',`${session.name} said the fabric of ${gpId} (${g.poId}) is still uncut and is deleting the issue`);
  }
  try{return await _gpDeleteGatePass(gpId,opts);}
  catch(e){
    if(!(e&&e.code===FAB_ROLLS_UNAVAILABLE))throw e;
    if(!_gpCanForceDelete()){e.message+=' Only an owner (Afnan, Ammar) or Mustafa can delete it anyway.';throw e;}
    const codes=(e.rollCodes||[]).join(', ');
    if(!confirm(`${e.message}\n\nDelete ${gpId} anyway?\n\nIts other rolls will be returned to stock, but ${codes} — and any weight drawn from ${(e.rollCodes||[]).length>1?'them':'it'} — will NOT be restored. This cannot be undone.`))throw e;
    const res=await _gpDeleteGatePass(gpId,Object.assign({},opts,{tolerateMissing:true}));
    res.forced=true;
    await logActivity('Gate pass deleted — rolls NOT restored',`${gpId} deleted by ${session.name} after confirming · not restored: ${(res.skipped&&res.skipped.length?res.skipped:(e.rollCodes||[])).join(', ')} · ${res.rolls||0} roll(s) returned to stock`);
    return res;
  }
}
window._gpDeleteGatePassOverride=_gpDeleteGatePassOverride;

// ── Gate Pass / Returns / Fabric In: Edit & Delete with approval ──
function _gpCanApprove(){return session&&['owner','manager'].includes(session.role);}
function _gpPendingFor(type,targetId){
  return allGPEditRequests.find(r=>r&&r.status==='pending'&&r.type===type&&r.targetId===targetId);
}
function _gpEsc(s){return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
// A typed value as an argument inside an onclick="..." attribute (quotes included).
function _gpJsArg(v){return _gpEsc(JSON.stringify(String(v==null?'':v)));}

function _fabInvKey(fabType,gsm,color){
  const t=(fabType||'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');
  const c=(color||'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');
  return `${t}__${gsm||0}gsm__${c}`;
}
function _gpRefreshActiveTab(){
  if(gpActiveTab==='outward')renderGPPage();
  else if(gpActiveTab==='returns')renderReturnsList();
  const p=document.getElementById('gp-pending-approvals');
  if(p)p.innerHTML=_renderGPPendingApprovals();
}

async function _gpSubmitEditRequest({type,targetId,action,proposedData,currentData,reason}){
  const ref=doc(collection(db,'gatepass_edit_requests'));
  const payload={
    id:ref.id,
    ts:Date.now(),
    type,targetId,action,
    proposedData:proposedData||null,
    currentData:currentData||null,
    requestedBy:session?.u||'',
    requestedByName:session?.name||'',
    requestedByRole:session?.role||'',
    status:'pending',
    reason:reason||'',
    reviewedBy:'',reviewedByName:'',reviewedAt:0,reviewNote:''
  };
  await setDoc(ref,payload);
  allGPEditRequests.unshift(payload);
  const labelMap={gp:'Gate pass',return:'Return',fabric:'Fabric in'};
  const verb=action==='delete'?'delete':'edit';
  if(typeof _hrmNotify==='function'){
    await _hrmNotify({
      type:'gp_'+verb+'_request',
      title:`${labelMap[type]} ${verb} request: ${targetId}`,
      message:`${session?.name||'A user'} requested to ${verb} ${targetId}. Open the Gate Pass page to approve or reject.`,
      forRole:'owner_manager',
      relatedTo:ref.id,
      priority:'high',
      actionRequired:true,
      actionUrl:'gatepass'
    });
  }
  await logActivity(`${labelMap[type]} ${verb} requested`,`${targetId} by ${session?.name||'unknown'}`);
  return payload;
}

// ── Edit / remove a gate pass: moved to js/gp-edit.js (Stage 3) ──
// window.editGP, window.requestDeleteGP, the edit sheet, the request flow, void and the audit log live there (by username, one
// transaction each, module dialogs). The old edit form rewrote bundles and fabric quantities blind and the old delete had two native
// dialogs; both are gone. _gpSubmitEditRequest above is still used by the Fabric page for fabric-in requests.

// ── Edit / Void a return (Stage 4): OWNERS ONLY (Afnan, Ammar by username) ──
// Anyone can RECORD a return; changing or removing a wrong one is an owner's act, and the
// team's request flow comes in Stage 3. A voided return is never deleted: it stays on file,
// struck through, with who / when / why, and no longer counts.
function _gpCloseRetModal(){const m=document.getElementById('hrm-modal-back');if(m&&typeof m.remove==='function')m.remove();}
window._gpCloseRetModal=_gpCloseRetModal;
function _gpRetModalShell(title,sub,body){
  _gpCloseRetModal();
  const back=document.createElement('div');
  back.className='hrm-modal-back';back.id='hrm-modal-back';
  back.onclick=ev=>{if(ev.target===back)_gpCloseRetModal();};
  back.innerHTML=`<div class="hrm-modal gp-ret-modal" onclick="event.stopPropagation()">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
      <div style="min-width:0"><h3>${title}</h3><div class="sub" style="overflow-wrap:anywhere">${sub}</div></div>
      <button type="button" aria-label="Close" onclick="window._gpCloseRetModal()" style="background:none;border:none;font-size:25px;cursor:pointer;color:var(--muted);line-height:1;min-width:34px;min-height:34px">×</button>
    </div>
    ${body}
  </div>`;
  document.body.appendChild(back);
  return back;
}
function _gpRetModalState(r){
  const p=allPasses.find(x=>x&&x.id===r.gpNum);
  if(!p)return{p:null,text:'The pass '+_gpEsc(r.gpNum||'')+' is not loaded on this page. The save checks it on the server.'};
  const others=_gpBackSum(allReturns.filter(x=>x&&x.gpNum===p.id&&x.id!==r.id));
  const st=_gpBackState(p,others),uL=_gpUnitLabel(p);
  return{p,st,uL,text:`Sent <b>${_gpFmtQ(st.sent)} ${uL}</b> · back without this return <b>${_gpFmtQ(st.back)} ${uL}</b> · tolerance ±${_gpFmtQ(st.tol)} ${uL}. The save re-checks these on the server.`};
}
window.gpRetEdit=function(retId){
  if(!_gpIsOwnerUser())return showToast(GP_OWNER_ONLY_MSG,true);
  const r=allReturns.find(x=>x&&x.id===retId);
  if(!r)return showToast('Return not found.',true);
  if(_gpRetIsVoid(r))return showToast(retId+' is already voided.',true);
  if(_gpRetIsLegacy(r))return showToast(retId+' is an old entry. Old entries are kept as recorded and are not edited. If it is wrong, void it.',true);
  const ms=_gpRetModalState(r);
  _gpRetModalShell('Edit return',`${_gpEsc(r.id)} · ${_gpEsc(r.gpNum||'')} · ${_gpEsc(r.vendor||'')} · ${_gpEsc(r.article||'')}`,`
    <div style="background:var(--soft);border-radius:9px;padding:10px 12px;font-size:13px;margin:10px 0">${ms.text}</div>
    <div class="form-grid">
      <div class="field"><label for="rete-qty">This load${ms.uL?' ('+ms.uL+')':''} *</label><input id="rete-qty" type="number" min="0" step="${ms.p&&_gpWhole(ms.p)?1:0.01}" value="${_gpEsc(r.returnedQty==null?'':r.returnedQty)}"></div>
      <div class="field"><label for="rete-date">Return date</label><input id="rete-date" type="date" value="${_gpEsc(r.date||'')}"></div>
    </div>
    <div class="field"><label for="rete-notes">Notes</label><input id="rete-notes" value="${_gpEsc(r.notes||'')}"></div>
    <div class="field"><label for="rete-reason">Reason for the change *</label><input id="rete-reason" maxlength="300" placeholder="Why is this being changed?"></div>
    <div id="rete-err" class="gp-ret-err" role="alert" style="margin-top:8px;font-size:13px;color:var(--accent-urgent)"></div>
    <div style="display:flex;gap:8px;margin-top:14px;justify-content:flex-end;flex-wrap:wrap">
      <button type="button" class="btn-outline" onclick="window._gpCloseRetModal()">Cancel</button>
      <button type="button" class="btn-primary gp-ret-go" style="width:auto;padding:8px 16px;margin-top:0" onclick="window.gpRetModalGo('edit','${_gpSafeId(retId)}')">Save changes</button>
    </div>`);
};
window.gpRetVoid=function(retId){
  if(!_gpIsOwnerUser())return showToast(GP_OWNER_ONLY_MSG,true);
  const r=allReturns.find(x=>x&&x.id===retId);
  if(!r)return showToast('Return not found.',true);
  if(_gpRetIsVoid(r))return showToast(retId+' is already voided.',true);
  const legacy=_gpRetIsLegacy(r),ms=_gpRetModalState(r);
  const hadStock=!legacy&&_gpReturnHadStock(ms.p);
  const what=legacy
    ?'This is an old entry. It was never counted, so voiding it only marks it as voided; no pass and no stock change.'
    :`It stays on file, struck through, and stops counting. ${_gpEsc(r.gpNum||'The pass')} is recounted${hadStock?'; the '+_gpEsc(_gpFmtQ(r.returnedQty))+' '+_gpEsc((ms.p&&ms.p.fabricUnit)||'kg')+' of fabric this return put back into stock is taken out again':''}, and it opens again for return if it is no longer fully back. If that fabric has already been issued or used, the void is refused.`;
  _gpRetModalShell('Void return',`${_gpEsc(r.id)} · ${_gpEsc(r.gpNum||'')} · +${_gpEsc(_gpFmtQ(r.returnedQty))} · ${_gpEsc(r.vendor||'')}`,`
    <div style="background:var(--soft);border-radius:9px;padding:10px 12px;font-size:13px;line-height:1.45;margin:10px 0">${what}</div>
    <div class="field"><label for="retv-reason">Reason *</label><input id="retv-reason" maxlength="300" placeholder="Why is this return wrong?"></div>
    <div id="rete-err" class="gp-ret-err" role="alert" style="margin-top:8px;font-size:13px;color:var(--accent-urgent)"></div>
    <div style="display:flex;gap:8px;margin-top:14px;justify-content:flex-end;flex-wrap:wrap">
      <button type="button" class="btn-outline" onclick="window._gpCloseRetModal()">Cancel</button>
      <button type="button" class="btn-primary gp-ret-go" style="width:auto;padding:8px 16px;margin-top:0;background:var(--accent-urgent)" onclick="window.gpRetModalGo('void','${_gpSafeId(retId)}')">Void this return</button>
    </div>`);
};
window.gpRetModalGo=async function(kind,retId){
  const r=allReturns.find(x=>x&&x.id===retId);
  const err=document.getElementById('rete-err');
  const say=m=>{if(err)err.textContent=m||'';};
  if(!r){say('Return not found. Reload the page.');return;}
  const v=id=>document.getElementById(id)?document.getElementById(id).value:'';
  const input=kind==='void'
    ?{retId,reason:v('retv-reason')}
    :{retId,reason:v('rete-reason'),qty:parseFloat(v('rete-qty')),date:v('rete-date'),notes:v('rete-notes')};
  if(kind==='edit'&&input.date!==String(r.date||'')){const m=_gpRetDateProblem(allPasses.find(x=>x&&x.id===r.gpNum),input.date);if(m){say(m);return;}}
  say('');
  const res=await _gpReturnOp(kind,r.gpNum,input);
  if(!res.ok){say(res.error||'Not saved.');showToast(res.error||'Not saved.',true);return;}
  _gpApplyReturnOp(res.plan,res);
  try{await logActivity(kind==='void'?'Return removed (voided)':'Return edited',`${retId} — ${r.gpNum}${input.reason?' — '+input.reason:''} by ${session.name}`);}catch(e){}
  _gpCloseRetModal();
  showToast(_gpRetDoneText(kind,res.plan,retId));
  _gpRepaintManage();
};

// ── Pending Approvals UI (owners/managers only) ──
function _renderGPPendingApprovals(){
  if(typeof gpeRequestsHtml==='function')return gpeRequestsHtml();   // Stage 3: who may decide which request (js/gp-edit.js)
  if(!_gpCanApprove())return'';
  const pending=allGPEditRequests.filter(r=>r&&r.status==='pending');
  if(!pending.length)return'';
  const labelMap={gp:'Gate Pass',return:'Return',fabric:'Fabric In'};
  return`<div class="card" style="margin-bottom:14px;border:1px solid var(--accent-warning);background:var(--accent-warning-soft)">
    <div class="card-title" style="color:var(--accent-warning)">Pending approvals · ${pending.length}</div>
    ${pending.map(r=>{
      const verb=r.action==='delete'?'Delete':'Edit';
      const diffHTML=r.action==='edit'?_renderGPEditDiff(r):'';
      return`<div style="padding:10px 0;border-bottom:1px solid #fef3c7">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap">
          <div style="min-width:0;flex:1">
            <div style="font-weight:700;font-size:14px">${verb} · ${labelMap[r.type]||r.type} · <span style="color:var(--red)">${_gpEsc(r.targetId)}</span></div>
            <div style="font-size:12px;color:var(--muted);margin-top:2px">Requested by ${_gpEsc(r.requestedByName||r.requestedBy||'—')} · ${new Date(r.ts).toLocaleString()}</div>
            ${r.reason?`<div style="font-size:13px;color:var(--muted);margin-top:4px"><b>Reason:</b> ${_gpEsc(r.reason)}</div>`:''}
            ${diffHTML}
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0">
            <button onclick="window.gpApproveRequest('${r.id}')" style="padding:6px 12px;border:1px solid #16a34a;border-radius:6px;background:#16a34a;color:#fff;font-size:13px;cursor:pointer;font-family:inherit;font-weight:600">Approve</button>
            <button onclick="window.gpRejectRequest('${r.id}')" style="padding:6px 12px;border:1px solid #dc2626;border-radius:6px;background:var(--surface);color:var(--accent-urgent);font-size:13px;cursor:pointer;font-family:inherit;font-weight:600">Reject</button>
          </div>
        </div>
      </div>`;
    }).join('')}
  </div>`;
}

function _renderGPEditDiff(req){
  const cur=req.currentData||{},nu=req.proposedData||{};
  const keys=Array.from(new Set([...Object.keys(cur),...Object.keys(nu)]));
  const rows=keys.map(k=>{
    const a=cur[k],b=nu[k];
    const sa=typeof a==='object'?JSON.stringify(a):String(a==null?'':a);
    const sb=typeof b==='object'?JSON.stringify(b):String(b==null?'':b);
    if(sa===sb)return'';
    return`<tr><td style="padding:3px 6px;color:var(--muted);font-weight:600;vertical-align:top">${_gpEsc(k)}</td><td style="padding:3px 6px;color:var(--accent-urgent);text-decoration:line-through;vertical-align:top;word-break:break-word">${_gpEsc(sa.length>120?sa.slice(0,120)+'…':sa)}</td><td style="padding:3px 6px;color:var(--accent-success);vertical-align:top;word-break:break-word">${_gpEsc(sb.length>120?sb.slice(0,120)+'…':sb)}</td></tr>`;
  }).filter(Boolean).join('');
  if(!rows)return'<div style="font-size:12px;color:var(--muted);margin-top:4px">No effective changes detected.</div>';
  return`<div style="margin-top:6px;background:var(--surface);border:1px solid var(--border);border-radius:8px;overflow:hidden"><table style="width:100%;border-collapse:collapse;font-size:12px"><thead><tr style="background:var(--surface-2)"><th style="padding:4px 6px;text-align:left;font-weight:600">Field</th><th style="padding:4px 6px;text-align:left;font-weight:600;color:var(--accent-urgent)">Current</th><th style="padding:4px 6px;text-align:left;font-weight:600;color:var(--accent-success)">Proposed</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

// An OLD pending request to edit or delete a return (the request flow for returns is
// retired until Stage 3): approving it runs the SAME transaction as the owner buttons
// (recount, reopen, stock), never the blind updateDoc / deleteDoc it used to do.
async function _gpApproveReturnRequest(r){
  if(!_gpIsOwnerUser())throw new Error(GP_OWNER_ONLY_MSG);
  const known=allReturns.find(x=>x&&x.id===r.targetId)||{};
  const gpId=known.gpNum||(r.currentData&&r.currentData.gpNum)||'';
  if(!gpId)throw new Error('The pass of '+r.targetId+' is not known, so it cannot be changed here.');
  const reason=(r.reason||'Approved request '+r.id);
  let res;
  if(r.action==='delete')res=await _gpReturnOp('void',gpId,{retId:r.targetId,reason});
  else{
    const pd=r.proposedData||{};
    res=await _gpReturnOp('edit',gpId,{retId:r.targetId,reason,qty:pd.returnedQty,date:pd.date,notes:pd.notes});
  }
  if(!res.ok)throw new Error(res.error);
  _gpApplyReturnOp(res.plan,res);
}
window.gpApproveRequest=async function(reqId){
  if(!_gpCanApprove())return showToast('Owners/managers only.',true);
  const r=allGPEditRequests.find(x=>x.id===reqId);
  if(!r||r.status!=='pending')return;
  // Stage 3 (js/gp-edit.js): gate-pass requests and the new return-void requests are decided there, by username, in one transaction each.
  if(typeof gpeApproveGo==='function'&&(r.type==='gp'||r.kind==='return-void'))return gpeApproveGo(reqId);
  // Fabric deletions are owners-only — managers can approve gate-pass/return
  // requests but not delete fabric (matches firestore.rules delete: isOwner()).
  if(r.type==='fabric'&&r.action==='delete'&&!(session&&session.role==='owner'))
    return showToast('Only owners (Afnan, Ammar) can approve fabric deletions.',true);
  const collMap={gp:'gatepasses',return:'returns',fabric:'fabricin'};
  const arrMap={gp:allPasses,return:allReturns,fabric:allFabricIn};
  const collName=collMap[r.type];
  const arr=arrMap[r.type];
  if(!collName||!arr)return showToast('Unknown request type.',true);
  try{
    if(r.type==='return'){
      await _gpApproveReturnRequest(r);
    }else if(r.action==='delete'){
      if(r.type==='fabric'){
        // Use the shared receipt-delete so inventory rolls are removed too
        // (and it blocks if any roll has left stock). It also splices allFabricIn.
        await window._fabDeleteReceipt(r.targetId);
      }else if(r.type==='gp'){
        // The same delete the Registry button runs: a fabric pass puts its rolls
        // back first, and if that fails nothing is deleted (the request stays
        // pending and the failure is shown below).
        await _gpDeleteGatePassOverride(r.targetId,{gp:r.currentData});
      }else{
        await deleteDoc(doc(db,collName,r.targetId));
        const i=arr.findIndex(x=>x.id===r.targetId);
        if(i>=0)arr.splice(i,1);
      }
    }else{
      await updateDoc(doc(db,collName,r.targetId),{...r.proposedData,updatedAt:Date.now(),updatedBy:session.name});
      const i=arr.findIndex(x=>x.id===r.targetId);
      if(i>=0)Object.assign(arr[i],r.proposedData);
    }
    const update={status:'approved',reviewedBy:session.u,reviewedByName:session.name,reviewedAt:Date.now()};
    await updateDoc(doc(db,'gatepass_edit_requests',reqId),update);
    Object.assign(r,update);
    if(typeof _hrmNotify==='function'&&r.requestedBy){
      await _hrmNotify({
        type:'gp_request_approved',
        title:`${r.action==='delete'?'Delete':'Edit'} approved: ${r.targetId}`,
        message:`Your ${r.action} request for ${r.targetId} was approved by ${session.name}.`,
        forUser:r.requestedBy,
        relatedTo:reqId,
        priority:'normal'
      });
    }
    await logActivity('GP request approved',`${r.action} ${r.targetId} approved by ${session.name}`);
    showToast('Approved ✓');
    _gpRefreshActiveTab();
  }catch(e){showToast('Approve failed: '+e.message,true);}
};

window.gpRejectRequest=async function(reqId){
  const r0=allGPEditRequests.find(x=>x.id===reqId);
  if(typeof gpeOpenReject==='function'&&r0&&(r0.type==='gp'||r0.kind==='return-void'))return gpeOpenReject(reqId);   // Stage 3: a module dialog, by username
  if(!_gpCanApprove())return showToast('Owners/managers only.',true);
  const r=allGPEditRequests.find(x=>x.id===reqId);
  if(!r||r.status!=='pending')return;
  const note=typeof prompt==='function'?prompt('Reason for rejection (optional):',''):'';   // fabric-in requests only: the Fabric page owns that flow
  try{
    const update={status:'rejected',reviewedBy:session.u,reviewedByName:session.name,reviewedAt:Date.now(),reviewNote:(note||'').trim()};
    await updateDoc(doc(db,'gatepass_edit_requests',reqId),update);
    Object.assign(r,update);
    if(typeof _hrmNotify==='function'&&r.requestedBy){
      await _hrmNotify({
        type:'gp_request_rejected',
        title:`${r.action==='delete'?'Delete':'Edit'} rejected: ${r.targetId}`,
        message:`Your ${r.action} request for ${r.targetId} was rejected by ${session.name}.${update.reviewNote?' Reason: '+update.reviewNote:''}`,
        forUser:r.requestedBy,
        relatedTo:reqId,
        priority:'high'
      });
    }
    await logActivity('GP request rejected',`${r.action} ${r.targetId} rejected by ${session.name}`);
    showToast('Rejected.');
    _gpRefreshActiveTab();
  }catch(e){showToast('Reject failed: '+e.message,true);}
};

// ── PDF: gate pass ──
// The TRUE type travels to the print engine ('fabric' | 'item' | 'garments'):
// the engine picks its banner and items table from it. (Until Dec 2026 this
// overwrote gpType with 'fabric-in' / 'outward', so fabric passes lost their
// fabric rows and item passes their list.) English only: no Urdu level is asked.
function _gpPdfType(gp){
  const t=gp&&gp.gpType;
  if(t==='fabric'||t==='item'||t==='garments')return t;
  if(gp&&Array.isArray(gp.assetItems)&&gp.assetItems.length)return'item';
  if(gp&&((Array.isArray(gp.fabrics)&&gp.fabrics.length)||gp.fabricQty!=null||gp.fabricType))return'fabric';
  return'garments';
}
// Where a sale's money was posted, in words (read only; a stored key is never rewritten).
function _gpSaleAccountLabel(key){
  const k=String(key==null?'':key).trim();if(!k)return'';
  if(typeof ACCT_ACCOUNTS!=='undefined'&&Array.isArray(ACCT_ACCOUNTS)){const a=ACCT_ACCOUNTS.find(x=>x&&x.key===k);if(a&&(a.short||a.label||a.name))return a.short||a.label||a.name;}
  const m={cash:'Cash',mcb:'MCB',groovymcb:'GROOVY MCB',ubl:'UBL'};
  return m[k]||k;
}
window.generateGPPdf=async function(gpId){
  const gp=allPasses.find(p=>p.id===gpId);if(!gp){showToast('Gate pass not found.',true);return;}
  if(gp.voided){showToast(gpId+' was removed (void) and is not printed, so a removed pass cannot be mistaken for a valid one.',true);return;}   // Stage 3
  if(window.__usePrintEngine&&typeof window.printDocument==='function'){
    return window.printDocument({type:'gate-pass',data:Object.assign({},gp,{
      documentType:'Gate Pass',documentNumber:gp.id,id:gp.id,
      issuedBy:gp.issuer||gp.name||'',
      person:gp.name,destination:gp.dest,
      gpType:_gpPdfType(gp),
      saleAccountLabel:gp.sale?_gpSaleAccountLabel(gp.sale.account):'',
      urduLevel:'none'
    },typeof gpxPdfExtras==='function'?gpxPdfExtras(gp):{})});   // Stage 10: {} unless a settings owner switched an extra on
  }
  if(!window.jspdf&&!await gvLib('jspdf').catch(()=>null))return showToast('PDF library not loaded yet, retry in a moment.',true);
  const{jsPDF}=window.jspdf;const pdf=new jsPDF({unit:'mm',format:'a4'});
  const W=210,M=14;let y=18;
  // Header
  pdf.setFillColor(26,26,46);pdf.rect(0,0,W,28,'F');
  pdf.setTextColor(255,255,255);pdf.setFontSize(16);pdf.setFont(undefined,'bold');pdf.text('Groovy Studio',M,12);
  pdf.setFontSize(10);pdf.setFont(undefined,'normal');pdf.setTextColor(200,200,200);pdf.text('Gate Pass',M,20);
  pdf.setFontSize(18);pdf.setFont(undefined,'bold');pdf.setTextColor(233,69,96);pdf.text(gp.id,W-M,12,{align:'right'});
  pdf.setFontSize(9);pdf.setFont(undefined,'normal');pdf.setTextColor(200,200,200);pdf.text(`${gp.date||'—'} · ${gp.time||'—'}`,W-M,20,{align:'right'});
  y=36;pdf.setTextColor(26,26,46);

  // Info
  pdf.setFontSize(10);pdf.setFont(undefined,'normal');
  const rows=[[`Person: ${gp.name||'—'}`,`Issued by: ${gp.issuer||gp.name||'—'}`],[`Article: ${gp.article||'—'}`,`Specification: ${gp.spec||'—'}`],[`Destination: ${gp.dest||'—'}`,`Purpose: ${gp.purpose||'—'}`]];
  // A fabric issue names who cut it — the same rule the print engine follows:
  // it takes the (always empty) Purpose slot, so the page does not grow.
  const _cm=String(gp.cutMaster||'').trim();
  if(_cm){if(String(gp.purpose||'').trim())rows.push([`Cutting master: ${_cm}`,'']);else rows[2][1]=`Cutting master: ${_cm}`;}
  rows.forEach(row=>{pdf.text(row[0],M,y);if(row[1])pdf.text(row[1],W/2,y);y+=7;});
  y+=4;

  const isFabric=gp.gpType==='fabric';
  if(isFabric){
    // Fabric type label
    pdf.setFillColor(26,26,46);pdf.rect(M,y,W-M*2,10,'F');
    pdf.setTextColor(255,255,255);pdf.setFontSize(11);pdf.setFont(undefined,'bold');
    pdf.text(`Fabric Pass · ${gp.fabricUnit||'kg'}`,M+4,y+7);
    y+=14;
  }else{
    // Size table header
    pdf.setFillColor(26,26,46);pdf.rect(M,y,W-M*2,8,'F');
    pdf.setTextColor(255,255,255);pdf.setFontSize(9);pdf.setFont(undefined,'bold');
    pdf.text('Size',M+4,y+5);pdf.text(`Units (${_gpUnitLabel(gp)})`,M+40,y+5);pdf.text('Weight (kg)',M+90,y+5);
    y+=8;pdf.setDrawColor(229,229,231);pdf.setLineWidth(0.3);
    (gp.items||[]).forEach(item=>{
      pdf.setTextColor(26,26,46);pdf.setFont(undefined,'normal');pdf.setFontSize(10);
      pdf.text(item.size||'—',M+4,y+5);pdf.text(String(item.units||0),M+40,y+5);pdf.text(String(item.weight||0),M+90,y+5);
      pdf.line(M,y+8,W-M,y+8);y+=10;if(y>260){pdf.addPage();y=20;}
    });
  }

  // Totals
  y+=4;pdf.setFillColor(242,242,244);pdf.rect(M,y,W-M*2,24,'F');
  const bw=(W-M*2)/3;
  const tots=isFabric
    ?[[_gpUnitNorm(gp.fabricUnit)==='m'?'Total Length':'Total Weight',`${gp.fabricQty||0} ${gp.fabricUnit||'kg'}`],['Rolls',`${gp.rollsCount||0}`],['Type',`Fabric`]]
    :[['Total Units',`${gp.totalUnits||0} ${_gpUnitLabel(gp)}`],['Total Weight',`${gp.totalWeight||0} kg`],['Total Boras',`${gp.boras||0}`]];
  tots.forEach(([lbl,val],i)=>{
    pdf.setTextColor(107,114,128);pdf.setFontSize(8);pdf.setFont(undefined,'bold');pdf.text(lbl,M+bw*i+bw/2,y+8,{align:'center'});
    pdf.setTextColor(26,26,46);pdf.setFontSize(14);pdf.text(val,M+bw*i+bw/2,y+18,{align:'center'});
  });
  y+=32;

  // Signatures
  if(y>240){pdf.addPage();y=20;}
  y+=10;const sw=(W-M*2)/3;
  ['Issued By','Received By','Security Guard'].forEach((lbl,i)=>{
    const x=M+sw*i;pdf.setDrawColor(150,150,150);pdf.setLineWidth(0.3);pdf.line(x+4,y+20,x+sw-4,y+20);
    pdf.setTextColor(107,114,128);pdf.setFontSize(8);pdf.setFont(undefined,'normal');pdf.text(lbl,x+sw/2,y+26,{align:'center'});
  });

  pdf.save(`${gp.id}.pdf`);showToast('PDF downloaded ✓');
};

// ── PDF: Vendor Job Sheet (embroidery / sublimation outsourced jobs) ──
window.generateJobSheetPDF=async function(jobId){
  const j=allPrintingJobs.find(x=>x._id===jobId);
  if(!j){showToast('Job not found.',true);return;}
  const recipe=_embJobRecipe(j);
  const jt=inferJobType(j);
  const meta=JOB_TYPES[jt]||JOB_TYPES.printing;
  if(window.__usePrintEngine&&typeof window.printDocument==='function'){
    return window.printDocument({type:'generic',data:{
      documentType:'Vendor Job Sheet — '+meta.label,documentNumber:j.poNumber||'—',id:j.poNumber||j._id,
      title:'Vendor Job Sheet — '+meta.label,
      subtitle:[j.articleCode,j.articleName].filter(Boolean).join(' · '),
      bodyHtml:`<p>Article: ${j.articleCode||'—'} ${j.articleName||''}</p><p>Job Type: ${meta.label}</p><p>Total Qty: ${j.totalQty||0} pcs</p><p>Tier: ${j.complexityTier||'—'}</p><p>Vendor: ${j.vendorName||'—'}</p><p>Priority: ${(j.priority||'normal').toUpperCase()}</p>`
    }});
  }
  if(!window.jspdf&&!await gvLib('jspdf').catch(()=>null))return showToast('PDF library not loaded yet, retry in a moment.',true);
  const{jsPDF}=window.jspdf;const pdf=new jsPDF({unit:'mm',format:'a4'});
  const W=210,M=14;let y=18;
  // Header
  pdf.setFillColor(17,17,17);pdf.rect(0,0,W,28,'F');
  pdf.setTextColor(255,255,255);pdf.setFontSize(16);pdf.setFont(undefined,'bold');pdf.text('GRVY Operations',M,12);
  pdf.setFontSize(10);pdf.setFont(undefined,'normal');pdf.setTextColor(200,200,200);pdf.text('Vendor Job Sheet — '+meta.label,M,20);
  pdf.setFontSize(14);pdf.setFont(undefined,'bold');pdf.setTextColor(255,255,255);pdf.text(j.poNumber||'—',W-M,12,{align:'right'});
  pdf.setFontSize(9);pdf.setFont(undefined,'normal');pdf.setTextColor(200,200,200);pdf.text(`Issued: ${new Date().toLocaleDateString('en-GB')}`,W-M,20,{align:'right'});
  y=36;pdf.setTextColor(17,17,17);
  // Job details
  pdf.setFillColor(240,240,240);pdf.rect(M,y,W-M*2,7,'F');
  pdf.setFontSize(8);pdf.setFont(undefined,'bold');pdf.setTextColor(107,114,128);pdf.text('JOB DETAILS',M+2,y+5);
  y+=10;pdf.setTextColor(17,17,17);pdf.setFontSize(10);
  const rows=[
    [`Article Code: ${j.articleCode||'—'}`,                       `Article Name: ${j.articleName||'—'}`],
    [`Job Type: ${meta.icon} ${meta.label}`,                      `Process: ${(PROCESS_TYPES[j.processType]||{}).label||j.processType||'—'}`],
    [`Total Qty: ${j.totalQty||0} pcs`,                            `Tier: ${j.complexityTier||'—'} · Priority: ${(j.priority||'normal').toUpperCase()}`],
    [`Vendor: ${j.vendorName||'—'}`,                               `Recipe: ${recipe?recipe.articleCode+(recipe.status==='locked'?' (Locked)':' (Draft)'):'—'}`],
    [`Job Created: ${j.createdAt?new Date(j.createdAt).toLocaleDateString('en-GB'):'—'}`, `Created by: ${j.createdBy||'—'}`]
  ];
  rows.forEach(row=>{pdf.setFont(undefined,'normal');pdf.text(row[0],M,y);if(row[1])pdf.text(row[1],W/2,y);y+=6;});
  // Size breakdown
  y+=4;pdf.setFillColor(240,240,240);pdf.rect(M,y,W-M*2,7,'F');
  pdf.setFontSize(8);pdf.setFont(undefined,'bold');pdf.setTextColor(107,114,128);pdf.text('SIZE BREAKDOWN',M+2,y+5);
  y+=10;
  const szs=['XS','S','M','L','XL','2XL'];const colW=(W-M*2)/szs.length;
  pdf.setFillColor(17,17,17);pdf.rect(M,y,W-M*2,8,'F');
  szs.forEach((sz,i)=>{pdf.setTextColor(255,255,255);pdf.setFontSize(9);pdf.setFont(undefined,'bold');pdf.text(sz,M+colW*i+colW/2,y+5,{align:'center'});});
  y+=8;
  szs.forEach((sz,i)=>{pdf.setTextColor(17,17,17);pdf.setFont(undefined,'normal');pdf.setFontSize(12);pdf.text(String((j.sizeBreakdown||{})[sz]||0),M+colW*i+colW/2,y+7,{align:'center'});});
  y+=14;
  // Bundle / instructions
  if(j.bundleDetails){
    pdf.setFillColor(240,240,240);pdf.rect(M,y,W-M*2,7,'F');
    pdf.setFontSize(8);pdf.setFont(undefined,'bold');pdf.setTextColor(107,114,128);pdf.text('BUNDLE DETAILS / NOTES',M+2,y+5);
    y+=10;pdf.setTextColor(17,17,17);pdf.setFont(undefined,'normal');pdf.setFontSize(10);
    const lines=pdf.splitTextToSize(String(j.bundleDetails),W-M*2);
    pdf.text(lines,M,y);y+=lines.length*5+4;
  }
  // Recipe summary (if available)
  if(recipe&&recipe.printing){
    if(y>230){pdf.addPage();y=20;}
    pdf.setFillColor(240,240,240);pdf.rect(M,y,W-M*2,7,'F');
    pdf.setFontSize(8);pdf.setFont(undefined,'bold');pdf.setTextColor(107,114,128);pdf.text('RECIPE SUMMARY',M+2,y+5);
    y+=10;pdf.setTextColor(17,17,17);pdf.setFont(undefined,'normal');pdf.setFontSize(10);
    const pt=recipe.printing;
    const placements=(pt.placements||[]).map(p=>p.placementName||p.placementId||'').filter(Boolean).join(', ')||'—';
    pdf.text(`Placements: ${placements}`,M,y);y+=6;
    pdf.text(`Tier: ${pt.complexityTier||'—'} · Rate/pc: Rs.${pt.ratePerPiece||'—'}`,M,y);y+=6;
  }
  // Signature block
  if(y>240){pdf.addPage();y=20;}
  y+=10;const sw=(W-M*2)/2;
  ['Issued By (Groovy)','Received By (Vendor)'].forEach((lbl,i)=>{
    const x=M+sw*i;pdf.setDrawColor(150,150,150);pdf.setLineWidth(0.3);pdf.line(x+4,y+20,x+sw-4,y+20);
    pdf.setTextColor(107,114,128);pdf.setFontSize(8);pdf.setFont(undefined,'normal');pdf.text(lbl,x+sw/2,y+26,{align:'center'});
    pdf.text('Date / Signature',x+sw/2,y+31,{align:'center'});
  });
  // Footer
  pdf.setTextColor(107,114,128);pdf.setFontSize(8);pdf.setFont(undefined,'normal');
  pdf.text(`GRVY Operations · Job Sheet · ${j.poNumber||''} · Generated ${new Date().toLocaleDateString('en-GB')}`,W/2,288,{align:'center'});
  pdf.save(`JobSheet-${j.poNumber||j._id}.pdf`);showToast('Job sheet downloaded ✓');
};

// ── Activity log ──
