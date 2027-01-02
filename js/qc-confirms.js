/* ─────────────────────────────────────────────────────────────────────────
   QC confirm dialogs (26 Dec 2026): the dialogs the QC Department (js/qc-dept.js) opens from a PO's detail to WRITE to its QC reconciliation:
   Lock cut now, Re-lock after cut drift ("Replace the cut snapshot…") and Adopt old receipts. They were written for Production Ops ▸ Afloat POs
   (removed 26 Dec 2026, with the dialogs only that page used: Close PO, Close with a shortfall…, Reopen…, Void a lot; the QC Department has its own
   close / void / reopen in js/qc-dept.js over js/qc-write.js). The writers are phQcLockCut, phQcRelock, phQcAdoptLegacy (js/ph-qc-write.js / js/ph-write.js).

   The seams:
     · phqcSetHost({paint, find, opened}): the screen that is showing a dialog says how to REPAINT itself, how to FIND the tile of a PO
       (the model row phqcModel makes: t.po, t.recon, t.rec, t.exp, t.lots, ...) and what to do when a dialog OPENS. _phqcPaint and
       _phqcFindTile call it; with no host they do nothing / find nothing.
     · phqcCutActions(t,u): which of the three cut actions a person is offered for a tile, and why one is drawn disabled. The QC Department's
       detail reads it.
   Dialog state (_phqcDlg, _phqcFlash, _phqcBusy, _phqcFocusId) is one set for the page that is showing: a screen that opens or closes a
   PO clears it.

   Load order: after js/qc-shared.js, before js/qc-dept.js. Globals keep their phqc / _phqc / PHAF_ prefixes.
   ─────────────────────────────────────────────────────────────────────────── */
let _phqcHost=null;     // the screen showing a dialog: {paint(), find(poId) -> tile|null, opened()}
function phqcSetHost(h){_phqcHost=h&&typeof h==='object'?h:null;}
function phqcIsManager(u){return typeof phCanManage==='function'&&phCanManage(_phqcUser(u))===true;}
// What "Adopt old receipts" would take (QC7): the SAME selection js/ph-write.js phQcAdoptLegacy makes -- every packingReceipts entry
// without src 'qc', with a size and a whole quantity above 0, whose id (e.id, else receiptId-size) is not already in recon.legacyIds,
// each id once. -> {ids, sizes:{size:units}, total, adopted (units already adopted)}. Pure; nothing is written here.
function phqcLegacyPlan(po,recon){
  const done=recon&&Array.isArray(recon.legacyIds)?recon.legacyIds:[];
  const sizes={},ids=[];let total=0,adopted=0;
  (po&&Array.isArray(po.packingReceipts)?po.packingReceipts:[]).forEach(function(e){
    if(!e||typeof e!=='object'||e.src==='qc'||typeof e.size!=='string'||!e.size)return;
    const id=typeof e.id==='string'&&e.id?e.id:(String(e.receiptId||'')+'-'+e.size);
    const q=typeof phWhole==='function'?phWhole(e.qty):(Number.isInteger(e.qty)?e.qty:null);
    if(done.indexOf(id)>-1){if(q!==null&&q>0)adopted+=q;return;}
    if(ids.indexOf(id)>-1)return;
    if(q===null||q<=0)return;
    ids.push(id);sizes[e.size]=(Object.prototype.hasOwnProperty.call(sizes,e.size)?sizes[e.size]:0)+q;total+=q;
  });
  return{ids:ids,sizes:sizes,total:total,adopted:adopted};
}

// Focus the element a step asked for (a sheet's first box, the confirm's button, the opener again), once, after the paint.
function _phqcFocusPending(){
  const id=_phqcFocusId;if(!id)return;
  _phqcFocusId='';
  try{const n=document.getElementById(id);if(n&&typeof n.focus==='function')n.focus();}catch(e){}
}
function _phqcBtn(cls,text,onclick,attrs){
  const b=phEl('button',cls,text);b.setAttribute('type','button');
  if(attrs)Object.keys(attrs).forEach(function(k){b.setAttribute(k,attrs[k]);});
  if(onclick)b.addEventListener('click',onclick);
  return b;
}
function _phqcFindTile(id){return _phqcHost&&typeof _phqcHost.find==='function'?_phqcHost.find(id)||null:null;}

function _phqcHas(o,k){return!!o&&Object.prototype.hasOwnProperty.call(o,k);}
let _phqcDlg=null;     // a confirm: {kind:'lock'|'relock'|'adopt', poId, reason, msg, opener}
let _phqcFlash=null;   // the line under the header after a write: {poId, text, tone:'ok'|'warn'}
let _phqcBusy=false;   // one write at a time (a double press saves once)
let _phqcFocusId='';   // the element to focus after the next paint

function _phqcModelOf(po){
  if(typeof phSizeModel!=='function'||typeof _phPoArt!=='function')return null;
  try{const a=phSizeModel(_phPoArt(po||{}));return a.source==='default'?null:a.model;}catch(e){return null;}
}
function _phqcOpenRecon(rc){return!!rc&&(rc.status==='locked'||rc.status==='reopened');}
function _phqcOffline(){try{return typeof navigator!=='undefined'&&!!navigator&&navigator.onLine===false;}catch(e){return false;}}
// "XL 20, M 5" -- what is still expected per size (cut minus received, sizes still short), largest first; '' when nothing.
function _phqcStillList(v){
  if(!v||!Array.isArray(v.order))return'';
  return v.order.map(function(k){return{k:k,n:-v.sizes[k].diff};}).filter(function(g){return g.n>0;}).map(function(g){return g.k+' '+g.n;}).join(' · ');
}
function _phqcPaint(){if(_phqcHost&&typeof _phqcHost.paint==='function')_phqcHost.paint();}
// What a PO now reads, after a write ("now exact: 120 of 120 — it can be closed", "still expected: XL 15 (15 pcs)").
function _phqcNowText(t){
  const r=t&&t.rec;
  if(!r||!r.ok||!r.verdict)return phI18nD('afloat.now_unknown');
  const tt=r.verdict.total;
  if(r.phase==='ready')return phI18nD('afloat.now_'+(r.verdict.state==='exact'?'exact':r.verdict.state==='over'?'over':'within'),{n:tt.recv,cut:tt.cut});
  if(r.phase==='receiving')return phI18nD('afloat.now_recv',{n:tt.recv,cut:tt.cut,list:_phqcStillList(r.verdict)});
  if(r.phase==='closed')return phI18nD('afloat.now_closed',{n:tt.recv,cut:tt.cut});
  return phI18nD('afloat.now_short',{n:tt.recv,cut:tt.cut});
}
function _phqcResMsg(res){
  if(!res)return phI18nD('afloat.err_unknown');
  if(res.code==='offline')return phI18nD('afloat.rx_offline');
  // Wave 2 (R3): a refusal is the writer's own sentence, VERBATIM -- it names the device clock (every QC write is refused when the
  // phone's date is more than two days off, and that reads exactly like "rules not published"). The short generic line only when
  // the writer gave none.
  if(res.code==='permission'){const w=_phqcStr(res.error);return w?phI18nD('afloat.err_permission_v',{why:w}):phI18nD('afloat.err_permission');}
  return _phqcStr(res.error)||phI18nD('afloat.err_unknown');
}
// One PO document, read fresh after a write (so the tile and its stage are current). NEVER rejects; a failed read keeps the old row.
async function _phqcRefreshPo(poId){
  try{
    if(typeof getDoc!=='function'||typeof doc!=='function')return false;
    const snap=await _phqcTimeout(getDoc(doc(db,'pos',poId)),PHAF_TIMEOUT_MS);
    if(!snap||(snap.metadata&&snap.metadata.fromCache===true)||!snap.exists())return false;
    const row=Object.assign({},snap.data(),{fbKey:poId});
    const rows=Array.isArray(_phqcPos.rows)?_phqcPos.rows.slice():[];
    const i=rows.findIndex(function(p){return p&&(p.fbKey===poId||p.id===poId);});
    if(i>-1)rows[i]=row;else rows.unshift(row);
    _phqcPos.rows=rows;
    return true;
  }catch(e){return false;}
}
// After a stale refusal: the reconciliations, the lots and that PO, read again.
async function _phqcReloadQc(poId){
  const ps=[_phqcRefreshPo(poId)];
  if(typeof phLoadStage==='function'){ps.push(phLoadStage('recon',{force:true}));ps.push(phLoadStage('lots',{force:true}));}
  try{await Promise.all(ps);}catch(e){}
}

/* ── the confirm: Lock cut now ───────────────────────────────────────────────────────────────────── */
function phqcLockAsk(poId,opener){
  const t=_phqcFindTile(poId);
  if(!t||!phqcIsManager(_phqcUser())||!t.exp||t.exp.source!=='live'||t.recon||!t.reconOk)return false;
  _phqcDlg={kind:'lock',poId:t.id,reason:'',msg:null,opener:opener||'phaf-lock-btn'};_phqcFocusId='phaf-dlg-go';_phqcPaint();return true;
}
function phqcDlgClose(){
  const d=_phqcDlg;if(!d)return false;
  _phqcDlg=null;_phqcFocusId=d.opener||'';_phqcPaint();return true;
}
function _phqcDlgNode(t,ctx){
  const d=_phqcDlg;void ctx;
  if(PHAF_OV_KINDS.indexOf(d.kind)>-1)return _phqcOvDlgNode(t,d);
  const back=phEl('div','phaf-dlg-back');back.id='phaf-dlg-back';
  const box=phEl('div','phaf-dlg');box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-labelledby','phaf-dlg-title');
  let lines=[];
  const titleKey='afloat.dl_lock_t',goKey='afloat.dl_lock_go';
  const e=t.exp,list=e.order.map(function(k){return k+' '+e.sizes[k];}).join(', ');
  lines.push(phI18nD('afloat.dl_lock_q',{po:t.id,n:e.total,list:list}));
  lines.push(phI18nD('afloat.dl_lock_final'));
  const h=phEl('h3','phaf-dlg-title',phI18nD(titleKey,{po:t.id}));h.id='phaf-dlg-title';box.appendChild(h);
  lines.forEach(function(l){box.appendChild(phEl('p','phaf-dlg-p',l));});
  const go=_phqcBtn('ph-btn ph-btn-primary phaf-dlg-go',phI18nD(_phqcBusy?'afloat.rx_saving':goKey),function(){phqcDlgGo();});go.id='phaf-dlg-go';
  if(_phqcBusy)go.setAttribute('aria-disabled','true');
  const msg=phEl('p','phaf-rx-msg');msg.id='phaf-dlg-msg';msg.setAttribute('role','alert');
  if(d.msg){phI18nSet(msg,d.msg);msg.classList.add('phaf-rx-msg-on');}
  box.appendChild(msg);
  const acts=phEl('div','phaf-dlg-acts');
  acts.appendChild(go);
  const no=_phqcBtn('ph-btn phaf-dlg-no',phI18nD('afloat.dl_no'),function(){phqcDlgClose();});no.id='phaf-dlg-no';
  acts.appendChild(no);
  box.appendChild(acts);
  box.addEventListener('keydown',function(e){if(e&&e.key==='Escape'){if(e.preventDefault)e.preventDefault();phqcDlgClose();return;}_phqcTrap(box,e);});
  back.appendChild(box);
  back.addEventListener('click',function(e){if(e&&e.target===back)phqcDlgClose();});
  return back;
}
// The controls Tab can reach inside a dialog (real DOM: HTMLCollection; tests/ph-dom.js: an array -- both through slice).
function _phqcFocusables(root){
  const out=[];
  (function w(n){Array.prototype.slice.call((n&&n.children)||[]).forEach(function(c){
    if(!c||c.nodeType!==1)return;
    if(/^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(String(c.tagName||''))&&!c.disabled&&c.getAttribute('disabled')===null)out.push(c);
    w(c);
  });})(root);
  return out;
}
// Focus trap (QC7, every confirm of this tab): Tab from the last control goes to the first, Shift+Tab from the first to the last.
function _phqcTrap(box,e){
  if(!e||e.key!=='Tab')return false;
  const f=_phqcFocusables(box);if(!f.length)return false;
  let a=null;try{a=document.activeElement;}catch(x){}
  const i=f.indexOf(a);
  let to=null;
  if(e.shiftKey){if(i<=0)to=f[f.length-1];}
  else if(i===-1||i===f.length-1)to=f[0];
  if(to){if(e.preventDefault)e.preventDefault();try{to.focus();}catch(x){}return true;}
  return false;
}
// The confirm's primary button (Lock cut now). One write at a time; the writer's refusal is printed IN the dialog.
async function phqcDlgGo(){
  const d=_phqcDlg;if(!d)return{ok:false,code:'no-dialog'};
  if(PHAF_OV_KINDS.indexOf(d.kind)>-1)return phqcOvGo();
  if(_phqcBusy)return{ok:false,code:'busy'};
  const t=_phqcFindTile(d.poId);if(!t){d.msg=phI18nD('afloat.rx_gone');_phqcPaint();return{ok:false,code:'gone'};}
  if(_phqcOffline()){d.msg=phI18nD('afloat.rx_offline');_phqcPaint();return{ok:false,code:'offline'};}
  if(typeof phQcLockCut!=='function'){d.msg=phI18nD('afloat.no_writer');_phqcPaint();return{ok:false,code:'no-writer'};}
  _phqcBusy=true;_phqcPaint();
  let res;
  try{
    // QC flow v1 (switch on, a station or checker login): the PIN of the person, asked now (review 7, C4). Anywhere else nothing is asked.
    const g=typeof qcsPinFor==='function'?await qcsPinFor('To lock the cut of '+t.id):{ok:true};
    if(!g.ok)res=g.code==='cancelled'?{ok:false,code:'cancelled',error:''}:{ok:false,code:g.code||'pin',error:g.error||'The PIN was not entered.'};
    else res=await phQcLockCut(t.id,g.pin?{expectedRev:0,pin:g.pin}:{expectedRev:0});
  }
  catch(e){res={ok:false,code:'failed',error:String(e&&e.message||e)};}
  _phqcBusy=false;
  if(res&&res.ok){
    _phqcDlg=null;
    await _phqcRefreshPo(t.id);
    const me=_phqcWho(_phqcUser());
    const text=phI18nD('afloat.ok_lock',{po:t.id,when:phqcStampBy(res.recon&&res.recon.cutLock?res.recon.cutLock.lockedAt:Date.now(),me)});
    _phqcFlash={poId:t.id,tone:'ok',text:text};
    if(typeof showToast==='function'){try{showToast(String(text));}catch(e){}}
    _phqcFocusId='phaf-flash';
    _phqcPaint();
    return res;
  }
  if(res&&res.code==='stale'){
    await _phqcReloadQc(t.id);
    _phqcDlg=null;
    _phqcFlash={poId:t.id,tone:'warn',text:phI18nD('afloat.dl_stale',{po:t.id})};
    _phqcFocusId='phaf-flash';
  }else{
    if(_phqcDlg===d){d.msg=_phqcResMsg(res);_phqcFocusId='phaf-dlg-msg';}
  }
  _phqcPaint();
  return res||{ok:false,code:'failed'};
}

/* ── QC7: the manager overrides -- Replace the cut snapshot… / Adopt old receipts ───────────────────────────────────────────────
   The owner's rules: the cut is FINAL once locked and a saved entry is NEVER edited. An override does not edit anything either: each one
   is a NEW row the writer appends to the reconciliation's overrides list (kind, who, when, cause, reason; before / after for a relock),
   with a pos/{id}/history row, in ONE transaction (js/ph-qc-write.js phQcRelock, js/ph-write.js phQcAdoptLegacy, each behind typeof).
   Who: Adopt = a MANAGER (afnan, ammar, mustafa); Replace the cut snapshot = an OWNER (afnan, ammar). Faizan never gets either.
   Every dialog has two steps -- 1: what is being accepted, in plain words, with the cause and reason boxes; 2: the final confirm with
   the cause and reason read back -- and nothing is written before the step-2 button. The revision the person confirmed is the one sent
   (a change underneath is refused as stale and the latest copy is read again). One write at a time (_phqcBusy); offline is refused out
   loud; Escape and "Not yet" close it; Tab stays inside it; focus goes back to the button that opened it.
   CODE OVER PLAN (and over the brief, said here so nobody re-derives it): phQcRelock takes NO typed sizes -- it replaces the snapshot with
   the cut recorded on the PO, only when the two differ, so "the new sizes" in this dialog are the PO's recorded cut, read-only; with
   none different there is no button (nothing to replace). The relock overrides row has no cause field, so the cause chosen here is written
   at the start of its reason ("Cause: Cutting miscount. …"). The relock bell rows go to the OTHER managers (PHQC_BELL_MANAGERS
   minus the person acting). ─────────────────── */
const PHAF_OV_KINDS=Object.freeze(['relock','adopt']);
const PHAF_CAUSES_FALLBACK=Object.freeze(['cutting_miscount','lost_in_line','damaged_before_qc','other']);
const PHAF_BELL_FALLBACK=Object.freeze(['afnan','ammar','mustafa']);
function phqcIsOwner(u){return typeof phIsOwner==='function'&&phIsOwner(_phqcUser(u))===true;}
function _phqcCauses(){return typeof PHQC_CLOSE_CAUSES!=='undefined'&&Array.isArray(PHQC_CLOSE_CAUSES)?PHQC_CLOSE_CAUSES:PHAF_CAUSES_FALLBACK;}
function _phqcReasonMin(){return typeof PHQC_REASON_MIN==='number'?PHQC_REASON_MIN:5;}
function _phqcOvMax(){return typeof PHQC_OVERRIDES_MAX==='number'?PHQC_OVERRIDES_MAX:20;}
function _phqcOvRoom(rc){return(rc&&Array.isArray(rc.overrides)?rc.overrides.length:0)<_phqcOvMax();}
function _phqcCauseText(c){return _phqcCauses().indexOf(c)>-1?phI18nD('afloat.cause_'+c):phI18nD('afloat.cause_unknown',{c:_phqcStr(c)||'—'});}
// "S 20 · M 38 · L 40 · XL 20"
function _phqcCutList(sizes,order){
  const sz=sizes&&typeof sizes==='object'?sizes:{};
  const keys=Array.isArray(order)?order:(typeof phQcSizeOrder==='function'?phQcSizeOrder(null,Object.keys(sz)):Object.keys(sz));
  return keys.map(function(k){return k+' '+(_phqcHas(sz,k)?sz[k]:0);}).join(' · ');
}
// The managers a decision's bell rows go to (js/ph-qc-write.js phQcBellRows: every OTHER manager), as names.
function _phqcToldNames(u){
  const l=typeof PHQC_BELL_MANAGERS!=='undefined'&&Array.isArray(PHQC_BELL_MANAGERS)?PHQC_BELL_MANAGERS:PHAF_BELL_FALLBACK;
  return l.filter(function(x){return x!==u;}).map(_phqcWho).join(', ');
}
// The PO's recorded cut (pos.cutQty once cutting is done) read as the core reads it, ignoring the lock; null when unreadable.
function _phqcLiveCutOf(t){
  try{const e=phQcExpected(Object.assign({},t.po),null,{model:_phqcModelOf(t.po)});return e&&e.ok&&e.source==='live'?e:null;}catch(x){return null;}
}
// Who may do what (each also checked again by the writer and by firestore.rules).
function phqcCanRelock(t,u){
  return phqcIsOwner(u)&&!!t&&t.reconOk&&t.lotsOk&&!!t.rec&&t.rec.ok&&_phqcOpenRecon(t.recon)&&!!t.exp&&t.exp.ok&&t.exp.source==='lock'&&!!t.exp.drift&&!!_phqcLiveCutOf(t)&&_phqcOvRoom(t.recon);
}
function phqcCanAdopt(t,u){
  if(!phqcIsManager(u)||!t||!t.reconOk||!t.lotsOk||!t.rec||!t.rec.ok)return false;
  if(t.recon&&!_phqcOpenRecon(t.recon))return false;
  if(!t.recon&&!(t.exp&&t.exp.ok&&t.exp.source==='live'))return false;
  return phqcLegacyPlan(t.po,t.recon).ids.length>0;
}
// The phase a verdict gives (the core's rule, phQcReconcile): nothing live = awaiting QC; total short = still receiving; exact / within /
// over = ready; anything else = short.
function _phqcPhaseOf(v,lotsLive){
  if(!v||!v.ok)return null;
  if(!lotsLive)return'awaiting_qc';
  if(v.total.state==='short')return'receiving';
  return(v.state==='exact'||v.state==='within'||v.state==='over')?'ready':'short';
}
// "is now exact: 118 of 118. It can be closed." / "has 0 of 120 received yet." for a {verdict, phase}
function _phqcPhaseText(v,phase){
  if(!v||!v.ok)return phI18nD('afloat.now_unknown');
  if(phase==='awaiting_qc')return phI18nD('afloat.now_awaiting',{cut:v.total.cut});
  return _phqcNowText({rec:{ok:true,verdict:v,phase:phase}});
}
// The relock preview: the locked cut beside the PO's recorded cut, per size, and the verdict before and after (pure over the tile;
// recomputed with phQcVerdict on the lots that are ALREADY received -- they are not changed). null when it cannot be judged.
function phqcRelockPreview(t){
  const live=_phqcLiveCutOf(t);
  if(!live||!t.rec||!t.rec.ok||!t.exp||!t.exp.ok||t.exp.source!=='lock')return null;
  const model=_phqcModelOf(t.po),lock=t.exp,recv=t.rec.recv?t.rec.recv.sizes:{};
  const keys=typeof phQcSizeOrder==='function'?phQcSizeOrder(model,Object.keys(lock.sizes).concat(Object.keys(live.sizes))):Object.keys(live.sizes);
  const rows=keys.map(function(k){return{size:k,lock:_phqcHas(lock.sizes,k)?lock.sizes[k]:0,live:_phqcHas(live.sizes,k)?live.sizes[k]:0};});
  const after=typeof phQcVerdict==='function'?phQcVerdict(live.sizes,recv,{model:model}):null;
  return{live:live,rows:rows,lockTotal:lock.total,liveTotal:live.total,
    before:{verdict:t.rec.verdict,phase:t.rec.phase},after:{verdict:after,phase:_phqcPhaseOf(after,t.rec.lotsLive)},
    lots:t.rec.lotsLive,pcs:t.rec.recv?t.rec.recv.total:0};
}
// The adoption preview: what would become one lot, the refusal the writer would give (null = it may), whether it locks the cut.
function phqcAdoptPreview(t){
  const plan=phqcLegacyPlan(t.po,t.recon),model=_phqcModelOf(t.po);
  const cut=t.rec&&t.rec.ok&&t.rec.cut?t.rec.cut.sizes:null,recv=t.rec&&t.rec.recv?t.rec.recv.sizes:{};
  const problem=!cut?phI18nT('afloat.rx_gone',null,'en'):(typeof phQcLotProblem==='function'?phQcLotProblem(cut,recv,plan.sizes,{model:model}):'the QC core is not loaded');
  const after={};
  if(cut){Object.keys(cut).forEach(function(k){after[k]=(_phqcHas(recv,k)?recv[k]:0);});Object.keys(recv).forEach(function(k){after[k]=recv[k];});
    Object.keys(plan.sizes).forEach(function(k){after[k]=(_phqcHas(after,k)?after[k]:0)+plan.sizes[k];});}
  const v=cut&&typeof phQcVerdict==='function'?phQcVerdict(cut,after,{model:model}):null;
  return{plan:plan,problem:problem,seq:(t.recon&&typeof t.recon.lotCount==='number'?t.recon.lotCount:0)+1,lockNow:!t.recon,
    cutList:cut?_phqcCutList(cut,t.rec.cut.order):'',after:{verdict:v,phase:_phqcPhaseOf(v,1)}};
}
function _phqcOvAllowed(t,kind,u){
  if(kind==='relock')return phqcCanRelock(t,u);
  if(kind==='adopt')return phqcCanAdopt(t,u);
  return false;
}
function _phqcOvOpen(kind,t,opener,first){
  _phqcDlg={kind:kind,poId:t.id,reason:'',cause:'',step:'form',msg:null,opener:opener||'',rev:null};
  _phqcFlash=null;if(_phqcHost&&typeof _phqcHost.opened==='function')_phqcHost.opened();_phqcFocusId=first;_phqcPaint();return true;
}
function phqcRelockAsk(poId,opener){const t=_phqcFindTile(poId);if(!t||!phqcCanRelock(t,_phqcUser()))return false;return _phqcOvOpen('relock',t,opener||'phaf-relock-btn','phaf-dlg-cause');}
function phqcAdoptAsk(poId,opener){const t=_phqcFindTile(poId);if(!t||!phqcCanAdopt(t,_phqcUser()))return false;return _phqcOvOpen('adopt',t,opener||'phaf-adopt-btn','phaf-dlg-reason');}
// Why the step-1 button may not go on (null = it may): a cause from the list (relock), a reason of PHQC_REASON_MIN+
// characters (every override), and for an adoption the writer's own refusal.
function _phqcOvProblem(t,d){
  if(d.kind==='relock'&&_phqcCauses().indexOf(d.cause)<0)return phI18nD('afloat.ov_cause_missing');
  if(_phqcStr(d.reason).trim().length<_phqcReasonMin())return phI18nD('afloat.ov_reason_short',{n:_phqcReasonMin()});
  if(d.kind==='adopt'){const p=phqcAdoptPreview(t);if(p.problem)return p.problem;}
  return null;
}
function _phqcOvTable(heads,rows,cls){
  const tb=document.createElement('table');tb.className='phaf-table phaf-ov-table'+(cls?' '+cls:'');
  const th0=document.createElement('thead'),tr0=document.createElement('tr');
  heads.forEach(function(h){const th=document.createElement('th');th.setAttribute('scope','col');phI18nSet(th,h);tr0.appendChild(th);});
  th0.appendChild(tr0);tb.appendChild(th0);
  const tbody=document.createElement('tbody');
  rows.forEach(function(r){const tr=document.createElement('tr');if(r.cls)tr.className=r.cls;r.cells.forEach(function(v,i){const td=document.createElement('td');td.className=i?'phaf-n':'phaf-k';phI18nSet(td,v);tr.appendChild(td);});tbody.appendChild(tr);});
  tb.appendChild(tbody);
  const w=phEl('div','phaf-tablewrap');w.appendChild(tb);return w;
}
// The override dialog (both steps). Every stored or typed string reaches the page through textContent.
function _phqcOvDlgNode(t,d){
  const me=_phqcUser(),told=_phqcToldNames(me);
  const back=phEl('div','phaf-dlg-back');back.id='phaf-dlg-back';
  const box=phEl('div','phaf-dlg phaf-dlg-ov phaf-dlg-'+d.kind);box.id='phaf-dlg';
  box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-labelledby','phaf-dlg-title');box.setAttribute('aria-describedby','phaf-dlg-lead');
  const titleKey={relock:'afloat.ov_relock_t',adopt:'afloat.ov_adopt_t'}[d.kind];
  const h=phEl('h3','phaf-dlg-title',phI18nD(titleKey,{po:t.id}));h.id='phaf-dlg-title';box.appendChild(h);
  box.appendChild(phEl('p','phaf-dlg-step',phI18nD(d.step==='confirm'?'afloat.ov_step_two':d.kind==='relock'?'afloat.ov_step_one':'afloat.ov_step_one_reason')));
  const P=function(x,cls,id){const p=phEl('p','phaf-dlg-p'+(cls?' '+cls:''),x);if(id)p.id=id;box.appendChild(p);return p;};
  let blocked=null;
  if(d.kind==='relock'){
    const pv=phqcRelockPreview(t);
    P(phI18nD('afloat.ov_relock_lead',{po:t.id}),null,'phaf-dlg-lead');
    if(!pv)blocked=phI18nD('afloat.now_unknown');
    else{
      const rows=pv.rows.map(function(x){const d2=x.live-x.lock;return{cls:d2?'phaf-ov-chg':'',cells:[x.size,String(x.lock),String(x.live),d2===0?'—':(d2>0?'+'+d2:'−'+(-d2))]};});
      const dt=pv.liveTotal-pv.lockTotal;
      rows.push({cls:'phaf-total',cells:[phI18nT('afloat.t_total',null,'en'),String(pv.lockTotal),String(pv.liveTotal),dt===0?'—':(dt>0?'+'+dt:'−'+(-dt))]});
      box.appendChild(_phqcOvTable([phI18nD('afloat.t_size'),phI18nD('afloat.ov_c_locked'),phI18nD('afloat.ov_c_recorded'),phI18nD('afloat.ov_c_change')],rows,'phaf-ov-relock'));
      P(phI18nD('afloat.ov_relock_before',{po:t.id,txt:_phqcPhaseText(pv.before.verdict,pv.before.phase)}),'phaf-ov-before','phaf-ov-before');
      P(phI18nD('afloat.ov_relock_after',{po:t.id,txt:_phqcPhaseText(pv.after.verdict,pv.after.phase)}),'phaf-ov-after','phaf-ov-after');
      P(phI18nD('afloat.ov_relock_lots',{n:pv.lots,pcs:pv.pcs}),'phaf-ov-warn');
      P(phI18nD('afloat.ov_relock_how'),'phaf-dlg-note');
      P(phI18nD('afloat.ov_relock_effect',{told:told||'—'}),'phaf-dlg-effect');
    }
  }else{
    const pv=phqcAdoptPreview(t);
    P(phI18nD('afloat.ov_adopt_lead',{po:t.id,n:pv.plan.total,seq:pv.seq}),null,'phaf-dlg-lead');
    const order=typeof phQcSizeOrder==='function'?phQcSizeOrder(_phqcModelOf(t.po),Object.keys(pv.plan.sizes)):Object.keys(pv.plan.sizes);
    box.appendChild(_phqcOvTable([phI18nD('afloat.t_size'),phI18nD('afloat.ov_c_adopt')],order.map(function(k){return{cells:[k,String(pv.plan.sizes[k])]};}).concat([{cls:'phaf-total',cells:[phI18nT('afloat.t_total',null,'en'),String(pv.plan.total)]}]),'phaf-ov-adopt'));
    P(phI18nD('afloat.ov_adopt_receipts',{k:pv.plan.ids.length}),'phaf-dlg-note');
    if(pv.lockNow)P(phI18nD('afloat.ov_adopt_lock',{po:t.id,list:pv.cutList}),'phaf-ov-warn');
    if(pv.problem)blocked=pv.problem;
    else P(phI18nD('afloat.ov_adopt_after',{po:t.id,txt:_phqcPhaseText(pv.after.verdict,pv.after.phase)}),'phaf-ov-after','phaf-ov-after');
    P(phI18nD('afloat.ov_adopt_final'),'phaf-ov-warn phaf-ov-final');
  }
  if(blocked){const b=phEl('p','phaf-rx-problem phaf-rx-problem-on phaf-ov-blocked');b.id='phaf-ov-blocked';b.setAttribute('role','status');phI18nSet(b,blocked);box.appendChild(b);}
  const needsCause=d.kind==='relock';
  const go=_phqcBtn('ph-btn ph-btn-primary phaf-dlg-go',phI18nD(_phqcBusy?'afloat.rx_saving':d.step==='confirm'?{relock:'afloat.ov_relock_go',adopt:'afloat.ov_adopt_go'}[d.kind]:'afloat.ov_continue',{po:t.id}),function(){phqcDlgGo();});go.id='phaf-dlg-go';
  const valid=function(){return!blocked&&!_phqcOvProblem(t,d);};
  const paintGo=function(){if(!valid()||_phqcBusy){go.setAttribute('aria-disabled','true');}else go.removeAttribute('aria-disabled');if(_phqcBusy)go.setAttribute('aria-busy','true');};
  if(d.step!=='confirm'){
    if(needsCause){
      const lab=phEl('label','phaf-field phaf-dlg-f');
      lab.appendChild(phEl('span','phaf-lab',phI18nD('afloat.ov_cause')));
      const sel=phEl('select','phaf-sel phaf-dlg-cause');sel.id='phaf-dlg-cause';
      [''].concat(_phqcCauses()).forEach(function(c){const op=document.createElement('option');op.value=c;op.textContent=phI18nAttr(c?_phqcCauseText(c):phI18nD('afloat.ov_cause_pick'));if(c===d.cause)op.setAttribute('selected','selected');sel.appendChild(op);});
      sel.value=d.cause||'';
      sel.addEventListener('change',function(){d.cause=sel.value;paintGo();});
      lab.appendChild(sel);box.appendChild(lab);
    }
    const lab=phEl('label','phaf-field phaf-dlg-f');
    lab.appendChild(phEl('span','phaf-lab',phI18nD('afloat.ov_reason',{n:_phqcReasonMin()})));
    const ta=phEl('textarea','phaf-dlg-reason');ta.id='phaf-dlg-reason';ta.setAttribute('maxlength','500');ta.setAttribute('rows','3');ta.value=d.reason||'';
    ta.addEventListener('input',function(){d.reason=ta.value;paintGo();});
    lab.appendChild(ta);box.appendChild(lab);
  }else{
    const sum=phEl('div','phaf-ov-sum');sum.id='phaf-ov-sum';
    if(needsCause)sum.appendChild(phEl('p','phaf-dlg-p',phI18nD('afloat.ov_sum_cause',{cause:_phqcCauseText(d.cause)})));
    const rs=phEl('p','phaf-dlg-p phaf-ov-sum-r');rs.textContent='“'+_phqcStr(d.reason).trim()+'”';sum.appendChild(rs);
    sum.appendChild(phEl('p','phaf-dlg-p phaf-noedit',phI18nD('afloat.ov_sum_final')));
    box.appendChild(sum);
  }
  const msg=phEl('p','phaf-rx-msg');msg.id='phaf-dlg-msg';msg.setAttribute('role','alert');msg.setAttribute('tabindex','-1');
  if(d.msg){phI18nSet(msg,d.msg);msg.classList.add('phaf-rx-msg-on');}
  box.appendChild(msg);
  paintGo();
  const acts=phEl('div','phaf-dlg-acts');
  acts.appendChild(go);
  const no=_phqcBtn('ph-btn phaf-dlg-no',phI18nD(d.step==='confirm'?'afloat.ov_back':'afloat.dl_no'),function(){
    if(d.step==='confirm'){if(_phqcBusy)return;d.step='form';d.msg=null;_phqcFocusId=needsCause?'phaf-dlg-cause':'phaf-dlg-reason';_phqcPaint();}
    else phqcDlgClose();
  });no.id='phaf-dlg-no';
  acts.appendChild(no);
  box.appendChild(acts);
  box.addEventListener('keydown',function(e){if(e&&e.key==='Escape'){if(e.preventDefault)e.preventDefault();phqcDlgClose();return;}_phqcTrap(box,e);});
  back.appendChild(box);
  back.addEventListener('click',function(e){if(e&&e.target===back)phqcDlgClose();});
  return back;
}
// The override dialog's primary button: step 1 -> step 2 (nothing written); step 2 -> the writer. One write at a time.
async function phqcOvGo(){
  const d=_phqcDlg;if(!d||PHAF_OV_KINDS.indexOf(d.kind)<0)return{ok:false,code:'no-dialog'};
  if(_phqcBusy)return{ok:false,code:'busy'};
  const me=_phqcUser();
  const t=_phqcFindTile(d.poId);
  if(!t||!_phqcOvAllowed(t,d.kind,me)){d.msg=phI18nD('afloat.ov_gone');_phqcFocusId='phaf-dlg-msg';_phqcPaint();return{ok:false,code:'gone'};}
  const pr=_phqcOvProblem(t,d);
  if(pr){d.step='form';d.msg=pr;_phqcFocusId='phaf-dlg-msg';_phqcPaint();return{ok:false,code:'invalid'};}
  if(d.step!=='confirm'){
    d.step='confirm';d.msg=null;d.rev=t.recon&&typeof t.recon.rev==='number'?t.recon.rev:0;_phqcFocusId='phaf-dlg-go';_phqcPaint();
    return{ok:false,code:'confirm'};
  }
  if(_phqcOffline()){d.msg=phI18nD('afloat.ov_offline');_phqcFocusId='phaf-dlg-msg';_phqcPaint();return{ok:false,code:'offline'};}
  const fn=d.kind==='relock'?(typeof phQcRelock==='function'?phQcRelock:null):(typeof phQcAdoptLegacy==='function'?phQcAdoptLegacy:null);
  if(!fn){d.msg=phI18nD('afloat.no_writer');_phqcFocusId='phaf-dlg-msg';_phqcPaint();return{ok:false,code:'no-writer'};}
  const why=_phqcStr(d.reason).trim(),rev=typeof d.rev==='number'?d.rev:0;
  const before=d.kind==='relock'?phqcRelockPreview(t):d.kind==='adopt'?phqcAdoptPreview(t):null;
  _phqcBusy=true;_phqcPaint();
  let res;
  try{
    if(d.kind==='relock')res=await phQcRelock(t.id,{expectedRev:rev,reason:phI18nT('afloat.ov_relock_reason',{cause:phI18nT('afloat.cause_'+d.cause,null,'en'),why:why},'en')});
    else res=await phQcAdoptLegacy(t.id,{expectedRev:rev,reason:why});
  }catch(e){res={ok:false,code:'failed',error:String(e&&e.message||e)};}
  _phqcBusy=false;
  if(res&&res.ok){
    _phqcDlg=null;
    await _phqcRefreshPo(t.id);
    const nt=_phqcFindTile(t.id);
    let text;
    if(d.kind==='relock'){
      const L=res.recon&&res.recon.cutLock;
      text=phI18nD('afloat.ok_relock',{po:t.id,when:phqcStampBy(L&&L.lockedAt?L.lockedAt:Date.now(),_phqcWho(me)),list:L?_phqcCutList(L.sizes):(before?_phqcCutList(before.live.sizes,before.live.order):'—'),n:L?L.total:'—',after:_phqcNowText(nt),
        told:(Array.isArray(res.told)?res.told.map(_phqcWho).join(', '):'')||'—'});
    }else{
      text=phI18nD('afloat.ok_adopt',{po:t.id,n:res.lot&&typeof res.lot.total==='number'?res.lot.total:(before?before.plan.total:'?'),seq:res.seq,when:phqcStampBy(res.lot&&res.lot.at?res.lot.at:Date.now(),_phqcWho(me)),after:_phqcNowText(nt)});
    }
    _phqcFlash={poId:t.id,tone:'ok',text:text};
    if(typeof showToast==='function'){try{showToast(String(text));}catch(e){}}
    _phqcFocusId='phaf-flash';
    _phqcPaint();
    return res;
  }
  if(res&&res.code==='stale'){
    await _phqcReloadQc(t.id);
    _phqcDlg=null;
    _phqcFlash={poId:t.id,tone:'warn',text:phI18nD('afloat.dl_stale',{po:t.id})};
    _phqcFocusId='phaf-flash';
  }else if(_phqcDlg===d){d.msg=_phqcResMsg(res);_phqcFocusId='phaf-dlg-msg';}
  _phqcPaint();
  return res||{ok:false,code:'failed'};
}

// Which of the three cut actions `u` is offered on tile `t`, each null (not drawn) or {on:true} (a live button) or {on:false,why:<i18n key>}
// (drawn disabled, with the reason beside it, so the person knows whom to ask). The rules are Afloat's own, unchanged: Lock cut now = a
// manager, only before any lot (no reconciliation) and with the PO's cut recorded; Replace the cut snapshot = an owner, only while the
// recorded cut differs from the lock (a manager who is not an owner sees it disabled then); Adopt old receipts = a manager, only while
// old Packing receipts are not adopted yet (its label carries the lot number, `seq`). Each is checked again by its writer and by the rules.
function phqcCutActions(t,u){
  const out={lock:null,relock:null,adopt:null};
  if(!t)return out;
  const rc=t.recon,mgr=phqcIsManager(u);
  if(mgr&&t.exp&&t.exp.ok&&t.exp.source==='live'&&t.reconOk&&!rc)out.lock={on:true};
  if(rc&&_phqcOpenRecon(rc)&&t.reconOk&&t.exp&&t.exp.ok&&t.exp.source==='lock'){
    if(phqcCanRelock(t,u))out.relock={on:true};
    else if(t.exp.drift&&phqcIsOwner(u))out.relock={on:false,why:'afloat.why_ov_full'};
    else if(t.exp.drift&&mgr)out.relock={on:false,why:'afloat.why_relock_owner'};
  }
  if(phqcCanAdopt(t,u))out.adopt={on:true,seq:(rc&&typeof rc.lotCount==='number'?rc.lotCount:0)+1};
  return out;
}
